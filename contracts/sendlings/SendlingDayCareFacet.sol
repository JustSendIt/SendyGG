// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSendlingDayCare.sol";

/**
 * @title SendlingDayCareFacet
 * @notice The Sendling Day Care on Sendling Isle (contracts/sendlings/DAYCARE.md): check a Sendling in for one of the
 *         owner's stays, paid in SEND, and it is patted every 12 hours until the paid time ends, as its player would pat
 *         it; check it out early; and the tend that gives the pats (anyone's; the game server's keeper does it).
 *         Checking in and out move SEND, so they are the holder's wallet's own calls (`walletActor`, never relayed).
 * @dev    The XP rule: nothing here grants XP, settles the ride-along, earns Send Power or extends the pat streak. A
 *         day-care pat is Friendship and the pat clock only (LibSendlingDayCare.tend).
 */
contract SendlingDayCareFacet is Guarded {
    bytes32 private constant MODULE = LibSendlingDayCare.MODULE;

    /// @notice Checks Sendling `id` in for a stay of `hours_` (one on the price list) at its price, at most `maxPrice`,
    ///         from the calling wallet's ledger SEND: to the treasury, but for the refundable share the owner set (0 by
    ///         default), held for an early check-out. A Sendling already staying has the hours added to its paid time
    ///         (never more than 30 days ahead). The first pat comes at once when one is due, then every 12 hours. By its
    ///         holder's Send ID, from its own wallet, never while rented out.
    /// @return until when the paid time ends
    function dayCareCheckIn(uint256 id, uint32 hours_, uint256 maxPrice) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint64 until) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        if (LibSendlingDayCare.sendlingsPaused()) revert DayCareSendlingsPaused();
        uint256 price = LibSendlingDayCare.priceOf(hours_);
        if (price > maxPrice) revert DayCarePriceAbove(price, maxPrice);
        LibSendlingDayCare.tend(id, true); // a stay whose time is over closes first
        LibSendlingDayCare.Storage storage ds = LibSendlingDayCare.s();
        DayCareStay storage st = ds.stays[id];
        until = uint64(LibSendlingDayCare.untilAfter(st, hours_));
        uint256 keep = (price * ds.refundBps) / LibSendlingDayCare.MAX_REFUND_BPS;
        if (price - keep != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, price - keep);
        if (keep != 0) LibLedger.move(msg.sender, LibSendlingDayCare.escrow(), LibLedger.SEND, keep);
        if (st.until == 0) {
            uint256 next = uint256(r.lastPat) + LibSendling.PAT_GAP;
            st.from = uint64(block.timestamp);
            st.nextPat = uint64(next > block.timestamp ? next : block.timestamp);
            LibSendlingDayCare.addGuest(id);
        }
        st.until = until;
        st.hours_ += hours_;
        st.paid += uint128(price);
        st.held += uint128(keep);
        st.account = uint64(account);
        ds.heldTotal += keep;
        ds.checkIns += 1;
        ds.paidTotal += price;
        emit IDayCareEvents.DayCareCheckedIn(id, account, hours_, price, until, st.nextPat);
        LibSendlingDayCare.tend(id, true);
    }

    /// @notice Checks Sendling `id` out before its paid time ends: the pats owed so far are given first (unless the Day
    ///         Care or the Sendlings are paused), then the stay ends. The refundable share held for it (0 unless the
    ///         owner allows refunds) is handed back for the paid time left, to the calling wallet; the rest of it goes
    ///         to the treasury. By its holder's Send ID, from its own wallet, never while rented out. Open while paused,
    ///         so a pause never holds a refund.
    /// @return refund the SEND handed back
    function dayCareCheckOut(uint256 id) external nonReentrant(MODULE) returns (uint256 refund) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        LibSendlingDayCare.Storage storage ds = LibSendlingDayCare.s();
        if (ds.stays[id].until <= block.timestamp) revert DayCareNotStaying(id);
        LibSendlingDayCare.tend(id, !LibSendlingDayCare.sendlingsPaused());
        refund = LibSendlingDayCare.refundOf(ds.stays[id]);
        uint256 toTreasury = LibSendlingDayCare.close(id, refund, msg.sender);
        emit IDayCareEvents.DayCareCheckedOut(id, account, refund, toTreasury);
    }

    /// @notice Gives Sendling `id` the day-care pats due by now (each at the slot it was due, so Friendship ends as
    ///         punctual pats would leave it), and closes its stay once the paid time is over, its held SEND to the
    ///         treasury. Anyone may; the game server's keeper does it for every guest. It pays nobody anything.
    /// @return pats the pats given
    function dayCareTend(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 pats) {
        if (LibGuard.s().paused[LibSendling.MODULE]) revert DayCareSendlingsPaused();
        if (LibSendlingDayCare.s().stays[id].until == 0) revert DayCareNotStaying(id);
        return LibSendlingDayCare.tend(id, true);
    }
}
