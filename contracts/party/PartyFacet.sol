// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibFees} from "../libraries/LibFees.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibRhCommunity, RhCommunity, RH_COMM_LIVE, RH_COMM_OFFICIAL} from "../sendrh/libraries/LibRhCommunity.sol";
import "./libraries/LibParty.sol";

/**
 * @title PartyFacet
 * @notice AirDrop Parties (contracts/party/PARTY.md). A Send ID puts ledger SEND into a party that splits into
 *         equal drops; the game server lets them fall into Sendy's Universe over the party's time, and every
 *         drop a player reaches is credited to that player's Send ID here, its in-game wallet. Once a wallet is
 *         worth the owner's floor (about $10, in WETH at the SEND/WETH pair's credited average), any wallet
 *         linked to the Send ID redeems it as ledger SEND. Drops nobody collected go back to the funder.
 *
 *         Money is never relayed: starting a party and redeeming are signed by the player's own wallet
 *         (`walletActor`). Collections come from an rhAccounts operator (the game server, which saw the
 *         player reach the drop), bounded per party by its drops and by the host's per-player cap.
 *
 *         Pause (key `party`) stops new parties and collections. Cancelling, closing and redeeming stay open:
 *         a pause never traps anyone's SEND. Nor does a missing price: a wallet that has waited REDEEM_ESCAPE
 *         (14 days) redeems without one.
 *
 *         The open list holds 64 parties, one per host. So that throwaway hosts cannot sit on it (the audit of
 *         2026-12-08): parties set for later take at most half of it, and while it is full a party that started
 *         half an hour ago with not one drop collected makes room for the next host (it closes, all of its SEND
 *         back to its funder).
 *
 *         Starting a party costs a share of the SEND put into it (`partyStartFee`: the owner's rate, 1% to
 *         begin with, 5% at most), paid on top once, at the start, through LibFees. It is never refunded: a
 *         cancel, a close and a displaced party return the party's own SEND, not the fee.
 */
contract PartyFacet is Guarded, IPartyEvents {
    bytes32 private constant MODULE = LibParty.MODULE;

    /// @dev partyStart's arguments, in memory (one stack slot).
    struct Plan {
        uint256 total;
        uint32 drops;
        uint32 perPlayer;
        uint64 startsAt;
        uint32 duration;
        uint256 community;
    }

    // ------------------------------------------------------------------
    // hosts
    // ------------------------------------------------------------------

    /// @notice Starts an AirDrop Party with `total` of the caller's ledger SEND, split into `drops` equal drops
    ///         falling from `startsAt` (0 = now; at most a day ahead) for `duration` seconds. One Send ID
    ///         collects at most `perPlayer` of them. `community` 0 is the host's own party; otherwise the caller
    ///         must be the founder of that live (or official) community. A host has one open party at a time.
    ///         Hosting at least 1,000 SEND earns Send Power (`game.party.host`, once a day). On top of `total`
    ///         the caller pays the start fee, a share of `total` at the owner's rate (`partyStartFee(total)`, 1%
    ///         to begin with), in ledger SEND through LibFees to the fee sink (the treasury): it does not come
    ///         back on a cancel or a close. A party set for later needs
    ///         one of the 32 waiting slots (`PartyTooManyScheduled`). When all 64 slots are taken, a finished
    ///         party, or one nobody collected from in its first half hour, is closed to make room; with none,
    ///         `PartyTooManyOpen`.
    function partyStart(uint256 total, uint32 drops, uint32 perPlayer, uint64 startsAt, uint32 duration, uint256 community)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        id = _start(Plan(total, drops, perPlayer, startsAt, duration, community));
    }

    /// @notice The host calls off a party that has not started yet: all of its SEND goes back to the funder.
    ///         The start fee was paid outside the party's books and is not part of the refund.
    function partyCancel(uint256 id) external nonReentrant(MODULE) returns (uint256 refund) {
        LibParty.Party storage p = LibParty.party(id);
        uint256 account = LibRhAccounts.walletActor();
        if (p.state != LibParty.PARTY_OPEN) revert PartyNotOpen(id);
        if (account != p.host) revert PartyNotHost(id, account);
        if (block.timestamp >= p.startsAt) revert PartyAlreadyStarted(id, p.startsAt);
        refund = LibParty.finish(id, LibParty.PARTY_CANCELLED);
        emit PartyCancelled(id, refund);
    }

    /// @notice Closes a party once its drops have had their grace on the ground, or every drop was collected.
    ///         Anyone may: what was not collected (and the split's remainder) goes back to the funder. While
    ///         the open list is full, a party that started half an hour ago (LibParty.IDLE_CLOSE) with not one
    ///         drop collected may be closed too: nobody came, and a host is waiting for a slot.
    function partyClose(uint256 id) external nonReentrant(MODULE) returns (uint256 refund) {
        LibParty.Party storage p = LibParty.party(id);
        if (p.state != LibParty.PARTY_OPEN) revert PartyNotOpen(id);
        if (!LibParty.closable(p, LibParty.listFull())) revert PartyNotOver(id, LibParty.closesAt(p));
        uint32 taken = p.taken;
        refund = LibParty.finish(id, LibParty.PARTY_CLOSED);
        emit PartyClosed(id, taken, refund);
    }

    // ------------------------------------------------------------------
    // collectors
    // ------------------------------------------------------------------

    /// @notice Redeems the caller's Send ID's whole in-game wallet to the calling wallet, as ledger SEND, once it
    ///         is worth the floor at the price pair's fresh credited average. The Ledger Bank's
    ///         `ledgerWithdrawSend` then takes it out as $SEND.
    /// @dev The way out with no price (the audit of 2026-12-08): while there is no usable price, a wallet whose
    ///      balance has waited REDEEM_ESCAPE redeems without the price and the floor (`PartyRedeemed` then says
    ///      a value of 0). With a usable price the floor always stands.
    function partyRedeem() external nonReentrant(MODULE) returns (uint256 amount) {
        uint256 account = LibRhAccounts.walletActor();
        LibParty.Storage storage st = LibParty.s();
        amount = st.balance[account];
        if (amount == 0) revert PartyNothingToRedeem(account);
        PartyPriceView memory pv = LibParty.price();
        uint256 value;
        if (pv.ok) {
            value = LibParty.worth(amount, pv.price);
            uint256 floor = LibParty.redeemFloor();
            if (value < floor) revert PartyBelowFloor(account, value, floor);
        } else if (block.timestamp < LibParty.escapeAt(account)) {
            revert PartyNoPrice(pv.reason);
        }
        st.balance[account] = 0;
        delete st.waitingSince[account];
        st.owed -= amount;
        st.redeemed += amount;
        LibLedger.move(LibParty.escrow(), msg.sender, LibLedger.SEND, amount);
        emit PartyRedeemed(account, msg.sender, amount, value);
    }

    // ------------------------------------------------------------------
    // the game server
    // ------------------------------------------------------------------

    /// @notice An operator credits drops of party `id`: drop `drops[i]` to Send ID `accounts[i]` (at most 64).
    ///         A drop already taken, a Send ID past the per-player cap, the host, an unknown or read-only Send ID
    ///         is skipped with `PartyCollectSkipped`, so one stale entry never sinks the batch.
    /// @return credited how many drops were credited
    function partyCollect(uint256 id, uint256[] calldata accounts, uint32[] calldata drops)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 credited)
    {
        LibRhAccounts.requireOperator();
        if (accounts.length != drops.length) revert PartyLengthMismatch(accounts.length, drops.length);
        if (accounts.length > LibParty.BATCH_MAX) revert PartyBatchTooLarge(accounts.length, LibParty.BATCH_MAX);
        LibParty.Party storage p = LibParty.party(id);
        {
            uint64 closes = LibParty.closesAt(p);
            if (p.state != LibParty.PARTY_OPEN || block.timestamp < p.startsAt || block.timestamp >= closes) {
                revert PartyNotRunning(id, p.startsAt, closes);
            }
        }
        for (uint256 i; i < accounts.length; ++i) {
            if (_credit(id, p, accounts[i], drops[i])) ++credited;
        }
        if (credited != 0) {
            p.taken += uint32(credited);
            uint256 sum = p.dropAmount * credited;
            LibParty.Storage storage st = LibParty.s();
            st.held -= sum;
            st.owed += sum;
            st.collected += sum;
        }
    }

    /// @dev One collection: credited to the Send ID's wallet, or skipped with its reason.
    function _credit(uint256 id, LibParty.Party storage p, uint256 account, uint32 drop) private returns (bool) {
        uint8 why = _skip(p, account, drop);
        if (why != 0) {
            emit PartyCollectSkipped(id, account, drop, why);
            return false;
        }
        LibParty.markTaken(p, drop);
        p.collectedBy[account] += 1;
        LibParty.Storage storage st = LibParty.s();
        // the wait for the no-price way out runs from the first SEND of this balance
        if (st.balance[account] == 0) st.waitingSince[account] = uint64(block.timestamp);
        st.balance[account] += p.dropAmount;
        emit PartyCollected(id, account, drop, p.dropAmount);
        return true;
    }

    /// @dev The owner's limits on a new party; returns the drop size.
    function _checkShape(uint256 total, uint32 drops, uint32 perPlayer, uint64 startsAt, uint32 duration)
        private
        view
        returns (uint256 dropAmount)
    {
        LibParty.Storage storage st = LibParty.s();
        uint32 maxDrops = st.maxDrops == 0 ? LibParty.DEFAULT_MAX_DROPS : st.maxDrops;
        if (drops < LibParty.MIN_DROPS || drops > maxDrops) revert PartyBadDrops(drops, LibParty.MIN_DROPS, maxDrops);
        uint32 maxDuration = st.maxDuration == 0 ? LibParty.DEFAULT_MAX_DURATION : st.maxDuration;
        if (duration < LibParty.MIN_DURATION || duration > maxDuration) {
            revert PartyBadDuration(duration, LibParty.MIN_DURATION, maxDuration);
        }
        if (perPlayer == 0 || perPlayer > drops) revert PartyBadPerPlayer(perPlayer, drops);
        uint64 nowT = uint64(block.timestamp);
        if (startsAt < nowT || startsAt > nowT + LibParty.MAX_LEAD) {
            revert PartyBadStart(startsAt, nowT, nowT + LibParty.MAX_LEAD);
        }
        dropAmount = total / drops;
        uint256 minDrop = st.minDrop == 0 ? LibParty.DEFAULT_MIN_DROP : st.minDrop;
        if (dropAmount < minDrop) revert PartyDropTooSmall(dropAmount, minDrop);
    }

    /// @dev A new party: who hosts, the owner's limits, the record, the SEND in, the Send Power.
    function _start(Plan memory pl) private returns (uint256 id) {
        uint256 host = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(host);
        LibParty.Storage storage st = LibParty.s();
        if (st.hostOpen[host] != 0) revert PartyHostBusy(host, st.hostOpen[host]);
        if (pl.community != 0) _requireCommunityHost(host, pl.community);
        if (pl.startsAt == 0) pl.startsAt = uint64(block.timestamp);
        uint256 dropAmount = _checkShape(pl.total, pl.drops, pl.perPlayer, pl.startsAt, pl.duration);
        _makeRoom(pl.startsAt);
        id = ++st.count;
        LibParty.Party storage p = st.parties[id];
        p.host = uint64(host);
        p.community = uint64(pl.community);
        p.drops = pl.drops;
        p.perPlayer = pl.perPlayer;
        p.state = LibParty.PARTY_OPEN;
        p.funder = msg.sender;
        p.startsAt = pl.startsAt;
        p.endsAt = pl.startsAt + pl.duration;
        p.total = pl.total;
        p.dropAmount = dropAmount;
        st.hostOpen[host] = id;
        st.held += pl.total;
        LibParty.addOpen(id);
        LibLedger.move(msg.sender, LibParty.escrow(), LibLedger.SEND, pl.total);
        _payStartFee(id, pl.total);
        _announce(id);
        if (pl.total >= LibSendPower.DUST_SEND) LibSendPower.earn(msg.sender, LibSendPower.PARTY_HOST, LibSendPower.ref1(id));
    }

    /// @dev A slot on the open list for a party starting at `startsAt` (the audit of 2026-12-08). A party set
    ///      for later: at most MAX_SCHEDULED of the open parties may be waiting to start. A full list: one party
    ///      that may be closed is closed, as `partyClose` would (a finished one first; else one nobody collected
    ///      from IDLE_CLOSE after its start), its SEND back to its funder; with none, `PartyTooManyOpen`. A
    ///      party set for later, and a running one with a drop collected, are never displaced. Both loops read
    ///      at most MAX_OPEN parties.
    function _makeRoom(uint64 startsAt) private {
        LibParty.Storage storage st = LibParty.s();
        uint256 n = st.open.length;
        if (startsAt > block.timestamp) {
            uint256 waiting;
            for (uint256 i; i < n; ++i) {
                if (st.parties[st.open[i]].startsAt > block.timestamp) ++waiting;
            }
            if (waiting >= LibParty.MAX_SCHEDULED) revert PartyTooManyScheduled(LibParty.MAX_SCHEDULED);
        }
        if (n < LibParty.MAX_OPEN) return;
        uint256 pick;
        for (uint256 i; i < n; ++i) {
            uint256 id = st.open[i];
            LibParty.Party storage p = st.parties[id];
            if (LibParty.closable(p, false)) {
                pick = id;
                break;
            }
            if (pick == 0 && LibParty.closable(p, true)) pick = id;
        }
        if (pick == 0) revert PartyTooManyOpen(LibParty.MAX_OPEN);
        uint32 taken = st.parties[pick].taken;
        emit PartyClosed(pick, taken, LibParty.finish(pick, LibParty.PARTY_CLOSED));
    }

    /// @dev The start fee: a share of the party's SEND at the rate in force now, from the host's ledger SEND to
    ///      the fee sink through LibFees. It is outside the party's books (`held`, `owed`), so no cancel, close,
    ///      displacement or sweep ever gives it back.
    function _payStartFee(uint256 id, uint256 total) private {
        uint256 bps = LibParty.startFeeBps();
        uint256 fee = LibParty.startFeeOf(total, bps);
        if (fee == 0) return;
        LibFees.collect(msg.sender, LibLedger.SEND, fee, LibParty.FEE_START);
        emit PartyStartFeePaid(id, msg.sender, fee, bps);
    }

    function _announce(uint256 id) private {
        LibParty.Party storage p = LibParty.s().parties[id];
        emit PartyStarted(
            id, p.host, p.community, p.funder, p.total, p.drops, p.dropAmount, p.perPlayer, p.startsAt, p.endsAt
        );
    }

    function _skip(LibParty.Party storage p, uint256 account, uint32 drop) private view returns (uint8) {
        if (drop >= p.drops || LibParty.isTaken(p, drop)) return LibParty.COLLECT_TAKEN;
        if (!LibRhAccounts.exists(account)) return LibParty.COLLECT_NO_ACCOUNT;
        if (account == p.host) return LibParty.COLLECT_HOST;
        if (LibRhAccounts.isReadOnly(account)) return LibParty.COLLECT_READ_ONLY;
        if (p.collectedBy[account] >= p.perPlayer) return LibParty.COLLECT_CAP;
        return 0;
    }

    /// @dev A community party: the caller's Send ID founded it, or it is one of the site's own (founder 0) and
    ///      the caller is a moderator or the diamond's owner. It must be live or official.
    function _requireCommunityHost(uint256 host, uint256 community) private view {
        RhCommunity storage c = LibRhCommunity.s().communities[community];
        if (c.token == address(0)) revert PartyNotFounder(host, community);
        if (c.founder == 0) {
            if (msg.sender != LibDiamond.contractOwner() && !LibRhAccounts.isModerator(msg.sender)) {
                revert PartyNotFounder(host, community);
            }
        } else if (c.founder != host) {
            revert PartyNotFounder(host, community);
        }
        if (c.flags & (RH_COMM_LIVE | RH_COMM_OFFICIAL) == 0) revert PartyCommunityNotLive(community);
    }
}
