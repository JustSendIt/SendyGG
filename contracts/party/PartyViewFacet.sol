// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibRhCommunity, RhCommunity, RH_COMM_LIVE, RH_COMM_OFFICIAL} from "../sendrh/libraries/LibRhCommunity.sol";
import "./libraries/LibParty.sol";

/**
 * @title PartyViewFacet
 * @notice Read side of AirDrop Parties: a party, the open ones (the game server reads them every few seconds),
 *         which drops are taken, what a Send ID collected, its in-game wallet and what that is worth, the price
 *         the floor is checked against, whether a Send ID may host, and the module's numbers.
 */
contract PartyViewFacet {
    uint8 private constant HOST_OK = 0;
    uint8 private constant HOST_NO_ACCOUNT = 1;
    uint8 private constant HOST_READ_ONLY = 2;
    uint8 private constant HOST_BUSY = 3;
    uint8 private constant HOST_NOT_FOUNDER = 4;
    uint8 private constant HOST_NOT_LIVE = 5;

    /// @notice Party ids issued so far (ids run from 1).
    function partyCount() external view returns (uint256) {
        return LibParty.s().count;
    }

    /// @notice Party `id` (all zero for an id never issued).
    function partyGet(uint256 id) external view returns (PartyView memory) {
        return LibParty.info(id);
    }

    /// @notice Every open party (at most 64): starting soon, falling now, or in its grace.
    function partyOpen() external view returns (PartyView[] memory out) {
        uint256[] storage ids = LibParty.s().open;
        out = new PartyView[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            out[i] = LibParty.info(ids[i]);
        }
    }

    /// @notice Which of party `id`'s drops are taken: bit `d & 255` of word `d >> 8`.
    function partyTaken(uint256 id) external view returns (uint256[] memory words) {
        LibParty.Party storage p = LibParty.s().parties[id];
        words = new uint256[]((uint256(p.drops) + 255) >> 8);
        for (uint256 i; i < words.length; ++i) {
            words[i] = p.takenBits[i];
        }
    }

    /// @notice How many of party `id`'s drops Send ID `account` collected.
    function partyCollectedBy(uint256 id, uint256 account) external view returns (uint256) {
        return LibParty.s().parties[id].collectedBy[account];
    }

    /// @notice The open party Send ID `account` hosts (0 for none).
    function partyHostedBy(uint256 account) external view returns (uint256) {
        return LibParty.s().hostOpen[account];
    }

    /// @notice Send ID `account`'s in-game wallet: what it collected, its worth in WETH, the floor and whether
    ///         it can be redeemed now.
    function partyWalletOf(uint256 account) external view returns (PartyWalletView memory) {
        return LibParty.wallet(account);
    }

    /// @notice What starting a party of `total` SEND costs now: `fee` SEND wei on top of `total`, at `bps` basis
    ///         points of it (the owner's rate; 100 = 1%). Paid once, when the party starts, never refunded. A
    ///         client shows it before the host confirms.
    function partyStartFee(uint256 total) external view returns (uint256 fee, uint256 bps) {
        bps = LibParty.startFeeBps();
        fee = LibParty.startFeeOf(total, bps);
    }

    /// @notice The way out with no price: how long a wallet's SEND waits (`wait`, seconds) and when Send ID
    ///         `account`'s wallet may be redeemed without a price and the floor (`opensAt`; 0 for an empty
    ///         wallet). It applies only while `partyPrice` has no usable price.
    function partyRedeemEscape(uint256 account) external view returns (uint256 opensAt, uint32 wait) {
        wait = LibParty.REDEEM_ESCAPE;
        if (LibParty.s().balance[account] != 0) opensAt = LibParty.escapeAt(account);
    }

    /// @notice The price the redeem floor is checked against, and why there is none when there is none.
    function partyPrice() external view returns (PartyPriceView memory) {
        return LibParty.price();
    }

    /// @notice What `amount` SEND is worth in wei of WETH at that price (0 with no price).
    function partyWorth(uint256 amount) external view returns (uint256 valueWeth, bool priced) {
        PartyPriceView memory pv = LibParty.price();
        priced = pv.ok;
        if (priced) valueWeth = LibParty.worth(amount, pv.price);
    }

    /// @notice Whether Send ID `account` may start a party now (`community` 0 for its own), and if not why:
    ///         1 no such Send ID, 2 read-only, 3 already hosting one, 4 not the community's founder, 5 the
    ///         community is not live. (The wallet that signs must be linked to it, and hold the SEND.)
    function partyCanHost(uint256 account, uint256 community) external view returns (bool ok, uint8 why) {
        if (!LibRhAccounts.exists(account)) return (false, HOST_NO_ACCOUNT);
        if (LibRhAccounts.isReadOnly(account)) return (false, HOST_READ_ONLY);
        if (LibParty.s().hostOpen[account] != 0) return (false, HOST_BUSY);
        if (community != 0) {
            RhCommunity storage c = LibRhCommunity.s().communities[community];
            if (c.token == address(0) || (c.founder != 0 && c.founder != account)) return (false, HOST_NOT_FOUNDER);
            if (c.flags & (RH_COMM_LIVE | RH_COMM_OFFICIAL) == 0) return (false, HOST_NOT_LIVE);
        }
        return (true, HOST_OK);
    }

    /// @notice SEND the open parties still hold, SEND owed to Send IDs' wallets, the escrow's balance, and the
    ///         all-time totals collected and redeemed.
    function partyTotals()
        external
        view
        returns (uint256 held, uint256 owed, uint256 escrowBalance, uint256 collected, uint256 redeemed)
    {
        LibParty.Storage storage st = LibParty.s();
        return (st.held, st.owed, LibLedger.balanceOf(LibParty.escrow(), LibLedger.SEND), st.collected, st.redeemed);
    }

    function partyConfig() external view returns (PartyConfigView memory c) {
        LibParty.Storage storage st = LibParty.s();
        c.minDrops = LibParty.MIN_DROPS;
        c.maxDrops = st.maxDrops == 0 ? LibParty.DEFAULT_MAX_DROPS : st.maxDrops;
        c.minDuration = LibParty.MIN_DURATION;
        c.maxDuration = st.maxDuration == 0 ? LibParty.DEFAULT_MAX_DURATION : st.maxDuration;
        c.grace = LibParty.GRACE;
        c.maxLead = LibParty.MAX_LEAD;
        c.maxOpen = LibParty.MAX_OPEN;
        c.batchMax = LibParty.BATCH_MAX;
        c.minDrop = st.minDrop == 0 ? LibParty.DEFAULT_MIN_DROP : st.minDrop;
        c.redeemFloor = LibParty.redeemFloor();
        c.maxPriceAge = uint32(LibParty.maxPriceAge());
        c.pricePair = st.pricePair;
        c.escrow = LibParty.escrow();
        c.openCount = st.open.length;
    }
}
