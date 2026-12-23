// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {IPrizeDrawHooks} from "./interfaces/ISendlings.sol";
import "./libraries/LibPrizeDraw.sol";

/**
 * @title PrizeDrawFacet
 * @notice The Prize Draw for players (contracts/sendlings/PRIZEDRAW.md): entering earned Prize Tickets, the commit
 *         and the settle that fix the seed, and claiming what a Send ID won. Also the diamond-only hook through
 *         which other modules pay tickets for play.
 *
 *         Tickets are only ever earned, never sold (the owner's decision: no lottery). Entering spends them for
 *         good: they are the draw's, whatever it brings. The seed is the hash of the block after the commit, and
 *         the commit can only come after the window has closed, so nobody entering knows it and nobody (the owner
 *         included) chooses it. Unit `n` of prize line `p` goes to ticket `keccak(seed, draw, p, n) % totalEntered`.
 *
 *         A roll from a block hash alone can be rolled again by whoever may re-arm a lapsed draw (the audit of
 *         2026-12-08). So the keeper may commit a secret for a draw before its entries close
 *         (`prizeDrawCommitSecret`): the seed is then keccak(secret, that block hash, draw). Anyone keeps the block
 *         hash while it can be read (`prizeDrawSettle`), and a draw whose hash lapsed unkept rolls from the secret
 *         alone, never from a fresh block: however late the secret comes, there is one result and no second roll.
 *
 *         Entering and claiming items are relayable (they move no SEND or ETH); a SEND or ETH prize is claimed by
 *         the winner's own wallet. The pause (key `sendlings.prizeDraw`) stops entering and earning for everyone;
 *         commits, settles and claims stay open, so a pause never traps a prize.
 */
contract PrizeDrawFacet is Guarded, IPrizeDrawEvents, IPrizeDrawHooks {
    bytes32 private constant MODULE = LibPrizeDraw.MODULE;

    /// @notice Enters `tickets` of the caller's Send ID's Prize Tickets into draw `drawId` while its window runs.
    ///         Relayable. The tickets are spent.
    /// @return firstTicket the number of the first ticket entered (the entry holds it and the next ones)
    function prizeDrawEnter(uint256 drawId, uint256 tickets)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 firstTicket)
    {
        uint256 account = LibRhAccounts.activeActor();
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        if (d.state != LibPrizeDraw.DRAW_OPEN || block.timestamp < d.startsAt || block.timestamp >= d.endsAt) {
            revert PrizeDrawNotEntering(drawId, d.startsAt, d.endsAt);
        }
        if (tickets == 0) revert PrizeDrawZeroTickets();
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        uint256 balance = st.tickets[account];
        if (balance < tickets) revert PrizeDrawNotEnoughTickets(account, balance, tickets);
        st.tickets[account] = balance - tickets;
        st.enteredAll[account] += tickets;
        firstTicket = d.totalEntered;
        uint256 n = d.entries.length;
        // a Send ID entering twice in a row extends its own entry
        if (n == 0 || d.entries[n - 1].account != account) d.entries.push(LibPrizeDraw.Entry(uint64(account), uint64(firstTicket)));
        if (d.entered[account] == 0) d.entrants += 1;
        d.entered[account] += tickets;
        d.totalEntered = uint64(firstTicket + tickets);
        emit PrizeDrawEntered(drawId, account, tickets, firstTicket);
        LibSendPower.earn(msg.sender, LibSendPower.PRIZE_DRAW_ENTER, LibSendPower.ref1(drawId));
    }

    /// @notice Commits draw `drawId` once its window has closed with tickets in it (anyone): the seed will be the
    ///         hash of the next block.
    function prizeDrawCommit(uint256 drawId) external nonReentrant(MODULE) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        if (d.state != LibPrizeDraw.DRAW_OPEN) revert PrizeDrawBadState(drawId, d.state);
        if (block.timestamp < d.endsAt) revert PrizeDrawNotOver(drawId, d.endsAt);
        if (d.totalEntered == 0) revert PrizeDrawNothingEntered(drawId);
        d.state = LibPrizeDraw.DRAW_COMMITTED;
        d.commitBlock = uint64(block.number);
        emit PrizeDrawCommitted(drawId, d.commitBlock);
    }

    /// @notice The keeper (the game's operator, or the owner) fixes draw `drawId`'s secret before its entries
    ///         close: `commitment` is `keccak256(abi.encode(drawId, secret))`. Once, and never changed. The draw then
    ///         rolls at `prizeDrawReveal`, from the secret and the hash of the block after the commit together:
    ///         whoever makes the block does not know the secret, and whoever holds the secret fixed it before the
    ///         block existed.
    function prizeDrawCommitSecret(uint256 drawId, bytes32 commitment) external nonReentrant(MODULE) {
        if (!LibRhAccounts.isOperator(msg.sender) && msg.sender != LibDiamond.contractOwner()) revert PrizeDrawNotKeeper(msg.sender);
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        if (d.state != LibPrizeDraw.DRAW_OPEN || block.timestamp >= d.endsAt) {
            revert PrizeDrawNotEntering(drawId, d.startsAt, d.endsAt);
        }
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        if (commitment == bytes32(0) || st.secretHash[drawId] != bytes32(0)) revert PrizeDrawSecretFixed(drawId);
        st.secretHash[drawId] = commitment;
        emit PrizeDrawSecretCommitted(drawId, commitment);
    }

    /// @notice Settles committed draw `drawId` (anyone, from the commit block + 2): the seed is the hash of the
    ///         block after the commit. Past 256 blocks that hash is gone and the draw re-arms from a fresh block, which
    ///         only the game's operator (the server's keeper, which does it automatically) or the owner may do
    ///         (`PrizeDrawLapsed` for anyone else). So a draw whose roll was missed (a keeper outage of more than 256
    ///         blocks) IS rolled again with a new seed, and an entrant who saw the missed roll gets that new roll too;
    ///         entrants just can't trigger the re-arm themselves. On the practice world the game server settles every
    ///         due roll before it mines any visitor move, so no visitor can make a roll lapse there.
    ///
    ///         A draw with a committed secret does not settle here while the secret is awaited: this call only
    ///         keeps the block hash (`PrizeDrawAnchored`, returning false), which anyone should do inside the 256
    ///         blocks, and it never re-arms. From `revealBy` (three days after the entries closed) a secret that
    ///         never came no longer holds the draw: it settles here from the kept hash, or as a draw without a secret.
    /// @return settled false when it re-armed, or only kept the block hash
    function prizeDrawSettle(uint256 drawId) external nonReentrant(MODULE) returns (bool settled) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        if (d.state != LibPrizeDraw.DRAW_COMMITTED) revert PrizeDrawBadState(drawId, d.state);
        uint256 from = uint256(d.commitBlock) + 2;
        if (block.number < from) revert PrizeDrawTooEarly(drawId, from);
        bytes32 seed = blockhash(uint256(d.commitBlock) + 1);
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        if (st.secretHash[drawId] != bytes32(0)) {
            bytes32 kept = st.anchor[drawId];
            uint64 revealBy = LibPrizeDraw.revealBy(d);
            if (kept == bytes32(0) && seed != bytes32(0)) {
                st.anchor[drawId] = kept = seed;
                emit PrizeDrawAnchored(drawId, seed);
                if (block.timestamp < revealBy) return false;
            } else if (block.timestamp < revealBy) {
                revert PrizeDrawNeedsSecret(drawId, revealBy);
            }
            // the secret never came: the kept hash is the seed, or (none kept) the plain roll below
            if (kept != bytes32(0)) seed = kept;
        }
        if (seed == bytes32(0)) {
            if (!LibRhAccounts.isOperator(msg.sender) && msg.sender != LibDiamond.contractOwner()) revert PrizeDrawLapsed(drawId);
            d.commitBlock = uint64(block.number);
            d.rearms += 1;
            emit PrizeDrawRearmed(drawId, d.commitBlock, d.rearms);
            return false;
        }
        _settled(d, drawId, seed);
        return true;
    }

    /// @notice Settles committed draw `drawId` with the secret its keeper committed (anyone who holds it, from the
    ///         commit block + 2): the seed is keccak(secret, anchor, drawId), where the anchor is the hash of the
    ///         block after the commit, kept by `prizeDrawSettle` or read here while it still can be. If that hash
    ///         lapsed with nobody keeping it, the anchor is 0 and the seed is the secret's alone: fixed before the
    ///         entries closed, the same whenever this is called, so a missed roll is never a second roll.
    function prizeDrawReveal(uint256 drawId, bytes32 secret) external nonReentrant(MODULE) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        if (d.state != LibPrizeDraw.DRAW_COMMITTED) revert PrizeDrawBadState(drawId, d.state);
        uint256 from = uint256(d.commitBlock) + 2;
        if (block.number < from) revert PrizeDrawTooEarly(drawId, from);
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        bytes32 commitment = st.secretHash[drawId];
        if (commitment == bytes32(0) || LibPrizeDraw.commitmentOf(drawId, secret) != commitment) revert PrizeDrawBadSecret(drawId);
        bytes32 anchor = st.anchor[drawId];
        // (a re-armed draw's fresh block is never read here: the holder of the secret would be rolling again)
        if (anchor == bytes32(0) && d.rearms == 0) anchor = blockhash(uint256(d.commitBlock) + 1);
        emit PrizeDrawRevealed(drawId, secret, anchor);
        _settled(d, drawId, keccak256(abi.encode(secret, anchor, drawId)));
    }

    function _settled(LibPrizeDraw.Draw storage d, uint256 drawId, bytes32 seed) private {
        d.seed = seed;
        d.state = LibPrizeDraw.DRAW_SETTLED;
        d.settledAt = uint64(block.timestamp);
        emit PrizeDrawSettled(drawId, seed, LibPrizeDraw.claimsCloseAt(d));
    }

    /// @notice Claims prize units the caller's Send ID won in draw `drawId`: unit `units[i]` of line `prizes[i]`
    ///         (at most 50; `prizeDrawWinsOf` lists them), to `to`, a wallet linked to the Send ID. Relayable for
    ///         items; a SEND or ETH prize needs the winner's own wallet. Open until claims close, even while paused.
    function prizeDrawClaim(uint256 drawId, uint256[] calldata prizes, uint256[] calldata units, address to)
        external
        nonReentrant(MODULE)
    {
        uint256 account = LibRhAccounts.actor();
        if (prizes.length != units.length) revert PrizeDrawLengthMismatch();
        if (prizes.length == 0 || prizes.length > LibPrizeDraw.MAX_CLAIM_BATCH) {
            revert PrizeDrawBatchTooLarge(prizes.length, LibPrizeDraw.MAX_CLAIM_BATCH);
        }
        if (to == address(0) || LibRhAccounts.accountOf(to) != account) revert PrizeDrawNotYourWallet(to);
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        if (d.state != LibPrizeDraw.DRAW_SETTLED) revert PrizeDrawBadState(drawId, d.state);
        uint64 closes = LibPrizeDraw.claimsCloseAt(d);
        if (block.timestamp >= closes) revert PrizeDrawClaimsClosed(drawId, closes);
        for (uint256 i; i < prizes.length; ++i) _claimOne(d, drawId, account, prizes[i], units[i], to);
    }

    /// @notice Diamond only, never relayable: Prize Tickets `account` earned by playing (`reason` names how). At
    ///         most 5 a call and the owner's daily cap (10 by default) per Send ID per UTC day; what is over is
    ///         simply not paid. Stops while the module is paused, and while its selector is marked relayable (as
    ///         the Sendling's and the Wardrobe's hooks do: a relayed call's sender is the diamond too).
    function prizeDrawEarn(uint256 account, uint256 tickets, bytes32 reason) external whenNotPaused(MODULE) {
        if (msg.sender != address(this)) revert PrizeDrawOnlyDiamond(msg.sender);
        if (LibRhAccounts.s().relayable[msg.sig]) revert PrizeDrawHookRelayable(msg.sig);
        LibRhAccounts.requireExists(account);
        uint256 asked = tickets;
        if (tickets > LibPrizeDraw.MAX_EARN_PER_CALL) tickets = LibPrizeDraw.MAX_EARN_PER_CALL;
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        uint256 today = LibPrizeDraw.day(block.timestamp);
        uint256 used = st.earnedOn[account][today];
        uint256 cap = LibPrizeDraw.dailyCap();
        uint256 room = used >= cap ? 0 : cap - used;
        if (tickets > room) tickets = room;
        if (tickets != 0) {
            st.earnedOn[account][today] = used + tickets;
            st.earned[account] += tickets;
            LibPrizeDraw.credit(account, tickets);
        }
        emit PrizeDrawEarned(account, tickets, asked, reason);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _claimOne(LibPrizeDraw.Draw storage d, uint256 drawId, uint256 account, uint256 prize, uint256 unit, address to)
        private
    {
        if (prize >= d.prizes.length) revert PrizeDrawBadPrize(prize, unit);
        LibPrizeDraw.Prize storage p = d.prizes[prize];
        if (unit >= p.units) revert PrizeDrawBadPrize(prize, unit);
        if (LibPrizeDraw.isClaimed(d, prize, unit)) revert PrizeDrawAlreadyClaimed(prize, unit);
        uint256 winner = LibPrizeDraw.winnerOf(d, drawId, prize, unit);
        if (winner != account) revert PrizeDrawNotWinner(prize, unit, winner);
        if (LibLedger.isCurrency(p.id) && msg.sender == address(this)) revert PrizeDrawWalletOnly(prize);
        LibPrizeDraw.markClaimed(d, prize, unit);
        p.claimed += 1;
        uint256 amount = p.amountEach;
        LibPrizeDraw.s().booked[p.id] -= amount;
        LibLedger.move(LibPrizeDraw.escrow(), to, p.id, amount);
        emit PrizeDrawClaimed(drawId, account, to, prize, unit, p.id, amount);
    }
}
