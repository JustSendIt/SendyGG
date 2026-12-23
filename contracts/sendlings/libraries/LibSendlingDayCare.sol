// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import "./LibSendling.sol";

error DayCareAlreadyInitialized();
error DayCareBadPrices();
error DayCareBadRefund(uint256 bps);
error DayCareNoSuchStay(uint256 hours_);
error DayCarePriceAbove(uint256 price, uint256 maxPrice);
error DayCareTooLong(uint256 seconds_, uint256 max);
error DayCareNotStaying(uint256 id);
error DayCareSendlingsPaused();

/// @notice A Sendling's stay at the Day Care: the paid time, the auto-pats given in it, and the SEND it holds.
struct DayCareStay {
    uint64 from; // when this stay began (its first check-in; extensions keep it)
    uint64 until; // when the paid time ends
    uint64 nextPat; // the next day-care pat's time (a pat by hand moves it on)
    uint32 pats; // day-care pats given in this stay
    uint32 hours_; // hours bought in this stay (extensions add)
    uint128 paid; // SEND paid for this stay, all of it
    uint128 held; // the refundable share of what was paid, held in the module's escrow until the stay ends
    uint64 account; // the Send ID that last paid for it
}

/// @notice A stay as the game reads it, with what a tend or an early check-out would do now.
struct DayCareView {
    bool staying; // checked in and its paid time not over
    bool ended; // its paid time is over and nobody has tended it since (a tend closes it)
    uint64 from;
    uint64 until;
    uint64 nextPat; // the next day-care pat (pats come every 12 hours while it stays)
    uint32 pats; // day-care pats given so far
    uint32 owed; // pats due now that a tend gives
    uint32 hours_;
    uint128 paid;
    uint128 held;
    uint256 account;
    uint256 friendship; // its Friendship once the owed pats are given (what a tend now leaves)
    uint256 refundNow; // what an early check-out would hand back now (0 unless the owner allows refunds)
}

interface IDayCareEvents {
    event DayCareCheckedIn(uint256 indexed id, uint256 indexed account, uint32 hours_, uint256 price, uint64 until, uint64 nextPat);
    event DayCarePatted(uint256 indexed id, uint32 pats, uint256 friendship, uint64 lastPat);
    event DayCareCheckedOut(uint256 indexed id, uint256 indexed account, uint256 refund, uint256 toTreasury);
    event DayCareEnded(uint256 indexed id, uint256 toTreasury);
    event DayCarePricesSet(uint32[] hours_, uint128[] prices);
    event DayCareRefundSet(uint16 bps);
}

/**
 * @title LibSendlingDayCare
 * @notice The Sendling Day Care on Sendling Isle (contracts/sendlings/DAYCARE.md): a Sendling's holder pays SEND to
 *         check it in for one of the owner's stays (hours or days; a longer stay always costs more), and while it stays
 *         it is patted every 12 hours, exactly as its player would pat it by hand: a pat point for the first pat of a UTC day,
 *         and the 12-hour pat clock moves on. The pats are given lazily, at the slot times they were due, by whoever
 *         tends it (the game server's keeper does): the same Friendship as punctual pats, whenever the tend lands.
 * @dev    The XP rule (owner, 2026-12-01): a Sendling earns XP only from real play. A day-care pat is only Friendship:
 *         no XP, no ride-along settle, no Send Power (which would ride along as XP) and no pat-streak Prize Ticket.
 *         Proceeds go to `LibGuard.treasury()` at payment, as every Sendlings sink does; only the refundable share the
 *         owner set (`refundBps`, 0 by default) is held in the escrow until the stay ends, for an early check-out.
 */
library LibSendlingDayCare {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.daycare")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xc0b201d174eaf3d1249a578b068f8fb5b769dffa746d215c8be1bd76894f1b00;
    /// @dev Pause key, reentrancy lock and escrow name.
    bytes32 internal constant MODULE = "sendlings.dayCare";
    uint256 internal constant MAX_STAYS = 8; // stays on the price list
    uint256 internal constant MAX_STAY = 30 days; // the longest a Sendling may have paid ahead, extensions included
    uint256 internal constant MAX_PRICE = 10_000_000e18; // the most one stay may cost
    uint256 internal constant MAX_REFUND_BPS = 10_000;
    uint256 internal constant MAX_PATS_A_TEND = 64; // a 30-day stay has 61 slots; the rest wait for the next tend

    struct Storage {
        bool initialized;
        uint16 refundBps; // the share of a payment held back for an early check-out's refund (0: none)
        uint32[] hours_; // the stays on offer, strictly rising
        uint128[] prices; // their prices, strictly rising (a longer stay always costs more)
        mapping(uint256 => DayCareStay) stays;
        uint256[] guests; // Sendlings with a stay booked (staying, or ended and not yet tended)
        mapping(uint256 => uint256) guestAt; // Sendling => its place in guests, from 1
        uint256 heldTotal; // Σ held: what the escrow owes the stays
        uint64 checkIns; // all-time check-ins (extensions included)
        uint64 patsGiven; // all-time day-care pats
        uint256 paidTotal; // all-time SEND paid
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    // ------------------------------------------------------------------
    // prices
    // ------------------------------------------------------------------

    /// @notice Sets the stays on offer: 1 to MAX_STAYS, hours strictly rising (1 h to MAX_STAY), prices strictly
    ///         rising (more than 0, at most MAX_PRICE). Stays already paid for keep their terms.
    function setPrices(uint32[] memory hours_, uint128[] memory prices) internal {
        uint256 n = hours_.length;
        if (n == 0 || n > MAX_STAYS || prices.length != n) revert DayCareBadPrices();
        for (uint256 i; i < n; ++i) {
            if (hours_[i] == 0 || uint256(hours_[i]) * 1 hours > MAX_STAY || prices[i] == 0 || prices[i] > MAX_PRICE) revert DayCareBadPrices();
            if (i != 0 && (hours_[i] <= hours_[i - 1] || prices[i] <= prices[i - 1])) revert DayCareBadPrices();
        }
        Storage storage st = s();
        st.hours_ = hours_;
        st.prices = prices;
        emit IDayCareEvents.DayCarePricesSet(hours_, prices);
    }

    function setRefund(uint16 bps) internal {
        if (bps > MAX_REFUND_BPS) revert DayCareBadRefund(bps);
        s().refundBps = bps;
        emit IDayCareEvents.DayCareRefundSet(bps);
    }

    /// @notice The price of a stay of `hours_` (one on the list, else DayCareNoSuchStay).
    function priceOf(uint256 hours_) internal view returns (uint256) {
        Storage storage st = s();
        for (uint256 i; i < st.hours_.length; ++i) if (st.hours_[i] == hours_) return st.prices[i];
        revert DayCareNoSuchStay(hours_);
    }

    /// @notice When a stay of `hours_` bought now would end: after the paid time left, else from now; refused past
    ///         MAX_STAY ahead.
    function untilAfter(DayCareStay storage st, uint256 hours_) internal view returns (uint256 until) {
        uint256 now_ = block.timestamp;
        until = (st.until > now_ ? st.until : now_) + hours_ * 1 hours;
        if (until - now_ > MAX_STAY) revert DayCareTooLong(until - now_, MAX_STAY);
    }

    // ------------------------------------------------------------------
    // the pats
    // ------------------------------------------------------------------

    /// @notice The day-care pats due now for a stay: one at each 12-hour slot from its next pat up to now, inside its
    ///         paid time (a slot at or after `until` is not paid for: a 12-hour stay gives one pat, a day two), a slot
    ///         never sooner than 12 hours after the Sendling's last pat (by hand or here). Returns that first slot.
    function owedOf(DayCareStay storage st, SendlingRecord storage r) internal view returns (uint256 next, uint256 owed) {
        next = st.nextPat;
        uint256 byHand = uint256(r.lastPat) + LibSendling.PAT_GAP;
        if (byHand > next) next = byHand;
        uint256 end_ = block.timestamp < st.until ? block.timestamp : st.until - 1;
        if (next > end_) return (next, 0);
        owed = (end_ - next) / LibSendling.PAT_GAP + 1;
        if (owed > MAX_PATS_A_TEND) owed = MAX_PATS_A_TEND;
    }

    /// @notice Frenship after `owed` day-care slots from `next`: each slot is care, not play, so it adds nothing (the
    ///         owner, 2026-12-05: a point comes only from playing), but it holds the play clock, so nothing falls while the
    ///         Sendling stays; each slot first loses what was due to fall since the points were last banked
    ///         (LibSendling.patDecay). Returns the points and when they are banked.
    function friendshipAfter(SendlingRecord storage r, uint256 next, uint256 owed) internal view returns (uint256 f, uint256 at) {
        f = r.friendship;
        at = r.friendAt;
        uint256 last = r.lastPat;
        for (uint256 i; i < owed; ++i) {
            uint256 t = next + i * LibSendling.PAT_GAP;
            if (t > at) {
                uint256 lost = LibSendling.patDecay(last, at, t);
                f = f > lost ? f - lost : 0;
                at = t;
            }
            last = t; // care holds the play clock: no point (Frenship comes from playing), and none falls while it stays
        }
    }

    /// @notice Gives Sendling `id` its owed day-care pats (when `pats`), then closes a stay whose paid time is over (its
    ///         held SEND to the treasury), or whose Sendling was sent off. No XP, no ride settle, no Send Power, no
    ///         streak: Friendship and the pat clock only.
    /// @return given the pats given
    function tend(uint256 id, bool pats) internal returns (uint256 given) {
        Storage storage ds = s();
        DayCareStay storage st = ds.stays[id];
        if (st.until == 0) return 0;
        SendlingRecord storage r = LibSendling.s().sendlings[id];
        if (r.status != SL_ADOPTED) {
            emit IDayCareEvents.DayCareEnded(id, close(id, 0, address(0))); // sent off: what it held goes to the treasury
            return 0;
        }
        if (pats) {
            (uint256 next, uint256 owed) = owedOf(st, r);
            if (owed != 0) {
                (uint256 f, uint256 at) = friendshipAfter(r, next, owed);
                uint256 last = next + (owed - 1) * LibSendling.PAT_GAP;
                r.friendship = uint32(f);
                r.friendAt = uint64(at);
                r.lastPat = uint64(last);
                next = last + LibSendling.PAT_GAP;
                st.pats += uint32(owed);
                ds.patsGiven += uint64(owed);
                given = owed;
                emit IDayCareEvents.DayCarePatted(id, uint32(owed), f, uint64(last));
            }
            if (next != st.nextPat) st.nextPat = uint64(next);
        }
        // over: closed now (a stay is never more than 30 days ahead of a tend, so its slots never pass the per-tend cap)
        if (block.timestamp >= st.until) emit IDayCareEvents.DayCareEnded(id, close(id, 0, address(0)));
    }

    /// @notice Ends a stay: `refund` of its held SEND to `to`, the rest to the treasury; the Sendling leaves the guest
    ///         list. The caller says why (DayCareEnded or DayCareCheckedOut).
    function close(uint256 id, uint256 refund, address to) internal returns (uint256 toTreasury) {
        Storage storage ds = s();
        uint256 held = ds.stays[id].held;
        toTreasury = held - refund;
        ds.heldTotal -= held;
        delete ds.stays[id];
        uint256 at = ds.guestAt[id];
        if (at != 0) {
            uint256 lastId = ds.guests[ds.guests.length - 1];
            ds.guests[at - 1] = lastId;
            ds.guestAt[lastId] = at;
            ds.guests.pop();
            delete ds.guestAt[id];
        }
        if (refund != 0) LibLedger.move(escrow(), to, LibLedger.SEND, refund);
        if (toTreasury != 0) LibLedger.move(escrow(), LibGuard.treasury(), LibLedger.SEND, toTreasury);
    }

    /// @notice What an early check-out hands back now: the held share × the paid time left / the whole stay.
    function refundOf(DayCareStay storage st) internal view returns (uint256) {
        uint256 now_ = block.timestamp;
        if (st.held == 0 || now_ >= st.until || st.until <= st.from) return 0;
        return (uint256(st.held) * (st.until - now_)) / (st.until - st.from);
    }

    function addGuest(uint256 id) internal {
        Storage storage ds = s();
        if (ds.guestAt[id] != 0) return;
        ds.guests.push(id);
        ds.guestAt[id] = ds.guests.length;
    }

    function sendlingsPaused() internal view returns (bool) {
        LibGuard.Storage storage g = LibGuard.s();
        return g.paused[LibSendling.MODULE] || g.paused[MODULE];
    }
}
