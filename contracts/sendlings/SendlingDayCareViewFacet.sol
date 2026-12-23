// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import "./libraries/LibSendlingDayCare.sol";

/// @title SendlingDayCareViewFacet
/// @notice What the game reads of the Sendling Day Care (contracts/sendlings/DAYCARE.md).
contract SendlingDayCareViewFacet {
    /// @notice Sendling `id`'s stay (all zero when it has none), with the pats a tend would give now, the Friendship
    ///         that leaves, and what an early check-out would refund now.
    function dayCareOf(uint256 id) external view returns (DayCareView memory v) {
        DayCareStay storage st = LibSendlingDayCare.s().stays[id];
        if (st.until == 0) return v;
        SendlingRecord storage r = LibSendling.s().sendlings[id];
        v.staying = block.timestamp < st.until;
        v.from = st.from;
        v.until = st.until;
        v.nextPat = st.nextPat;
        v.pats = st.pats;
        v.hours_ = st.hours_;
        v.paid = st.paid;
        v.held = st.held;
        v.account = st.account;
        v.refundNow = LibSendlingDayCare.refundOf(st);
        if (r.status != SL_ADOPTED) {
            v.ended = true;
            return v;
        }
        (uint256 next, uint256 owed) = LibSendlingDayCare.owedOf(st, r);
        v.nextPat = uint64(next); // the first slot not given yet: due now when `owed` is not 0
        v.owed = uint32(owed);
        (uint256 f, uint256 at) = LibSendlingDayCare.friendshipAfter(r, next, owed);
        uint256 away = block.timestamp > at ? (block.timestamp - at) / 1 days : 0;
        v.friendship = f > away ? f - away : 0;
        v.ended = !v.staying;
    }

    /// @notice The stays on offer (hours, strictly rising) and their prices (SEND wei, strictly rising), the share of a
    ///         payment held for an early check-out's refund, the longest a Sendling may have paid ahead, and whether
    ///         check-ins are paused.
    function dayCarePrices() external view returns (uint32[] memory hours_, uint128[] memory prices, uint16 refundBps, uint32 maxStayHours, bool paused) {
        LibSendlingDayCare.Storage storage ds = LibSendlingDayCare.s();
        LibGuard.Storage storage g = LibGuard.s();
        return (ds.hours_, ds.prices, ds.refundBps, uint32(LibSendlingDayCare.MAX_STAY / 1 hours), g.paused[LibSendlingDayCare.MODULE] || g.paused[LibSendling.MODULE]);
    }

    /// @notice What checking Sendling `id` in for `hours_` would cost now and when its paid time would then end
    ///         (reverts as the check-in would for a stay not on the list or past 30 days ahead).
    function dayCareQuote(uint256 id, uint32 hours_) external view returns (uint256 price, uint64 until) {
        price = LibSendlingDayCare.priceOf(hours_);
        until = uint64(LibSendlingDayCare.untilAfter(LibSendlingDayCare.s().stays[id], hours_));
    }

    /// @notice A page of the guests (Sendlings with a stay booked, staying or ended and not yet tended), and how many.
    function dayCareGuests(uint256 start, uint256 limit) external view returns (uint256[] memory ids, uint256 total) {
        uint256[] storage g = LibSendlingDayCare.s().guests;
        total = g.length;
        uint256 n = start >= total ? 0 : total - start;
        if (n > limit) n = limit;
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) ids[i] = g[start + i];
    }

    /// @notice All-time check-ins, day-care pats and SEND paid, the guests now, and the refundable SEND held.
    function dayCareTotals() external view returns (uint256 checkIns, uint256 pats, uint256 paid, uint256 guests, uint256 held) {
        LibSendlingDayCare.Storage storage ds = LibSendlingDayCare.s();
        return (ds.checkIns, ds.patsGiven, ds.paidTotal, ds.guests.length, ds.heldTotal);
    }
}
