// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhCalls} from "../sendrh/libraries/LibRhCalls.sol";
import "./libraries/LibParty.sol";

/**
 * @title PartyAdminFacet
 * @notice The owner's dials for AirDrop Parties: the size and length limits, the smallest drop, the redeem
 *         floor in WETH and how fresh its price must be, the SEND/WETH pair the floor is priced on, the rate
 *         of the fee a host pays to start a party, calling off a party that has not started (all of its SEND
 *         back to its funder; never the start fee), and SEND that reached the escrow outside any party.
 */
contract PartyAdminFacet is Guarded, IPartyEvents {
    bytes32 private constant MODULE = LibParty.MODULE;

    /// @notice `maxDrops` (5 to 1,000), `maxDuration` (5 minutes to a day), `minDrop` (SEND wei per drop, above
    ///         0), `redeemFloor` (wei of WETH, above 0) and `maxPriceAge` (an hour to a day). Parties already
    ///         started keep their own numbers; the floor and price age apply to every redeem from now on.
    function partySetConfig(uint32 maxDrops, uint32 maxDuration, uint96 minDrop, uint96 redeemFloor, uint32 maxPriceAge)
        external
        onlyOwner
    {
        if (maxDrops < LibParty.MIN_DROPS || maxDrops > LibParty.MAX_DROPS_CAP) revert PartyBadConfig();
        if (maxDuration < LibParty.MIN_DURATION || maxDuration > LibParty.MAX_DURATION_CAP) revert PartyBadConfig();
        if (minDrop == 0 || redeemFloor == 0) revert PartyBadConfig();
        if (maxPriceAge < 1 hours || maxPriceAge > LibParty.MAX_PRICE_AGE_CAP) revert PartyBadConfig();
        LibParty.Storage storage st = LibParty.s();
        st.maxDrops = maxDrops;
        st.maxDuration = maxDuration;
        st.minDrop = minDrop;
        st.redeemFloor = redeemFloor;
        st.maxPriceAge = maxPriceAge;
        emit PartyConfigSet(maxDrops, maxDuration, minDrop, redeemFloor, maxPriceAge);
    }

    /// @notice What starting a party costs, in basis points of the SEND the host puts into it (100 = 1%, where
    ///         it starts; 0 turns it off; at most 500 = 5%, since a host signs `partyStart` without naming the
    ///         fee). A party pays the rate in force when it starts; one already started is not touched.
    function partySetStartFeeBps(uint16 bps) external onlyOwner {
        if (bps > LibParty.MAX_START_FEE_BPS) revert PartyFeeTooHigh(bps, LibParty.MAX_START_FEE_BPS);
        LibParty.Storage storage st = LibParty.s();
        st.startFeeChosen = true;
        st.startFeeBps = bps;
        emit PartyStartFeeSet(bps);
    }

    /// @notice Names the SEND/WETH v2 pair the redeem floor is priced on. rhCalls must have registered it (any
    ///         `rhObserve` of it does), so its factory is one the owner named and WETH is its other side.
    function partySetPricePair(address pair) external onlyOwner {
        if (pair == address(0)) revert PartyZeroAddress();
        LibRhCalls.Pair storage p = LibRhCalls.s().pairs[pair];
        if (!p.registered || p.token != LibLedger.s().sendToken) revert PartyBadPricePair(pair);
        LibParty.s().pricePair = pair;
        emit PartyPricePairSet(pair);
    }

    /// @notice Calls off party `id` before it starts (a squatted slot, a mistake): all of it goes back to its
    ///         funder. A party whose drops are falling is never touched.
    function partyAdminCancel(uint256 id) external onlyOwner nonReentrant(MODULE) returns (uint256 refund) {
        LibParty.Party storage p = LibParty.party(id);
        if (p.state != LibParty.PARTY_OPEN) revert PartyNotOpen(id);
        if (block.timestamp >= p.startsAt) revert PartyAlreadyStarted(id, p.startsAt);
        refund = LibParty.finish(id, LibParty.PARTY_CANCELLED);
        emit PartyCancelled(id, refund);
    }

    /// @notice Sends SEND that reached the escrow outside any party (a plain ledger transfer) to `to`. What
    ///         open parties hold and what the Send IDs' wallets are owed is never touched.
    function partySweepStranded(address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert PartyZeroAddress();
        LibParty.Storage storage st = LibParty.s();
        address esc = LibParty.escrow();
        uint256 balance = LibLedger.balanceOf(esc, LibLedger.SEND);
        uint256 kept = st.held + st.owed;
        if (balance <= kept) revert PartyNothingToSweep();
        amount = balance - kept;
        LibLedger.move(esc, to, LibLedger.SEND, amount);
        emit PartyStrandedSwept(to, amount);
    }
}
