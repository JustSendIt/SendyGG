// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibPrizeDraw.sol";

/**
 * @title PrizeDrawAdminFacet
 * @notice The owner's side of the Prize Draw, each lever bounded:
 *         - creating a draw: up to 20 prize lines (500 units in all) of any ledger items, moved from the owner's
 *           own balance into the escrow; an entry window of an hour to 90 days starting within 90 days; a claim
 *           deadline a week to a year after the window;
 *         - granting tickets: at most 100 to a Send ID a call, 50 Send IDs a call, 5,000 a UTC day in all;
 *         - the daily cap on tickets earned by play (1 to 50 per Send ID);
 *         - taking back what nobody can win (a draw nobody entered, once its window closed) or nobody claimed
 *           (after claims close);
 *         - anything that reached the escrow outside the books, to the treasury.
 *         Nothing here can choose a seed or a winner, or take a prize someone has won before claims close.
 */
contract PrizeDrawAdminFacet is Guarded, IPrizeDrawEvents {
    bytes32 private constant MODULE = LibPrizeDraw.MODULE;

    /// @notice Creates a draw of `prizes`, moved from the owner's ledger balance into the escrow. Entries run from
    ///         `startsAt` (0 = now) to `endsAt`; winners claim until `claimDeadline` (or a week after the settle,
    ///         if that is later). A unique id (a Sendling, a hero) is one unit of one.
    function prizeDrawCreate(PrizeDrawPrize[] calldata prizes, uint64 startsAt, uint64 endsAt, uint64 claimDeadline)
        external
        onlyOwner
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 drawId)
    {
        if (startsAt == 0) startsAt = uint64(block.timestamp);
        _checkWindow(startsAt, endsAt, claimDeadline);
        if (prizes.length == 0 || prizes.length > LibPrizeDraw.MAX_PRIZE_LINES) revert PrizeDrawBadPrizes();
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        drawId = ++st.count;
        LibPrizeDraw.Draw storage d = st.draws[drawId];
        d.state = LibPrizeDraw.DRAW_OPEN;
        d.startsAt = startsAt;
        d.endsAt = endsAt;
        d.claimDeadline = claimDeadline;
        uint256 units;
        for (uint256 i; i < prizes.length; ++i) units += _addPrize(d, drawId, i, prizes[i]);
        if (units > LibPrizeDraw.MAX_UNITS) revert PrizeDrawBadPrizes();
        d.totalUnits = uint32(units);
        emit PrizeDrawCreated(drawId, startsAt, endsAt, claimDeadline, prizes.length, units);
    }

    /// @notice Grants Prize Tickets: `tickets[i]` (1 to 100) to Send ID `accounts[i]`, at most 50 a call and 5,000
    ///         a UTC day in all.
    function prizeDrawGrant(uint256[] calldata accounts, uint256[] calldata tickets, bytes32 reason)
        external
        onlyOwner
        whenNotPaused(MODULE)
    {
        if (accounts.length != tickets.length) revert PrizeDrawLengthMismatch();
        if (accounts.length == 0 || accounts.length > LibPrizeDraw.MAX_GRANT_BATCH) {
            revert PrizeDrawBatchTooLarge(accounts.length, LibPrizeDraw.MAX_GRANT_BATCH);
        }
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        uint256 sum;
        for (uint256 i; i < accounts.length; ++i) {
            uint256 n = tickets[i];
            if (n == 0 || n > LibPrizeDraw.MAX_GRANT_EACH) revert PrizeDrawGrantTooLarge(n, LibPrizeDraw.MAX_GRANT_EACH);
            LibRhAccounts.requireExists(accounts[i]);
            sum += n;
            st.granted[accounts[i]] += n;
            LibPrizeDraw.credit(accounts[i], n);
            emit PrizeDrawGranted(accounts[i], n, reason);
        }
        uint256 today = LibPrizeDraw.day(block.timestamp);
        uint256 used = st.grantedOn[today];
        uint256 left = used >= LibPrizeDraw.GRANT_DAY_BUDGET ? 0 : LibPrizeDraw.GRANT_DAY_BUDGET - used;
        if (sum > left) revert PrizeDrawGrantBudget(sum, left);
        st.grantedOn[today] = used + sum;
    }

    /// @notice The most tickets a Send ID earns by playing in a UTC day (1 to 50).
    function prizeDrawSetEarnCap(uint256 perDay) external onlyOwner {
        if (perDay == 0 || perDay > LibPrizeDraw.MAX_DAILY_EARN) revert PrizeDrawBadConfig();
        LibPrizeDraw.s().dailyEarnCap = uint16(perDay);
        emit PrizeDrawEarnCapSet(perDay);
    }

    /// @notice Takes back to the owner what draw `drawId` can no longer give: all of it once the window closed with
    ///         nobody in, or every unclaimed unit once claims have closed. The draw is closed for good.
    function prizeDrawReclaim(uint256 drawId) external onlyOwner nonReentrant(MODULE) returns (uint256 units) {
        LibPrizeDraw.Draw storage d = LibPrizeDraw.draw(drawId);
        bool empty = d.state == LibPrizeDraw.DRAW_OPEN && d.totalEntered == 0 && block.timestamp >= d.endsAt;
        bool over = d.state == LibPrizeDraw.DRAW_SETTLED && block.timestamp >= LibPrizeDraw.claimsCloseAt(d);
        if (!empty && !over) revert PrizeDrawNotReclaimable(drawId);
        d.state = LibPrizeDraw.DRAW_CLOSED;
        LibPrizeDraw.Storage storage st = LibPrizeDraw.s();
        address esc = LibPrizeDraw.escrow();
        for (uint256 i; i < d.prizes.length; ++i) {
            LibPrizeDraw.Prize storage p = d.prizes[i];
            uint256 left = p.units - p.claimed;
            if (left == 0) continue;
            units += left;
            uint256 amount = left * p.amountEach;
            st.booked[p.id] -= amount;
            LibLedger.move(esc, msg.sender, p.id, amount);
        }
        emit PrizeDrawReclaimed(drawId, msg.sender, units);
    }

    /// @notice Sends what of ledger id `id` reached the escrow outside any draw (a plain transfer) to the treasury.
    function prizeDrawSweepStranded(uint256 id) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        address esc = LibPrizeDraw.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 booked = LibPrizeDraw.s().booked[id];
        if (balance <= booked) revert PrizeDrawNothingToSweep(id);
        amount = balance - booked;
        address to = LibGuard.treasury();
        LibLedger.move(esc, to, id, amount);
        emit PrizeDrawStrandedSwept(id, to, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _checkWindow(uint64 startsAt, uint64 endsAt, uint64 claimDeadline) private view {
        uint256 nowT = block.timestamp;
        if (startsAt < nowT || startsAt > nowT + LibPrizeDraw.MAX_LEAD) revert PrizeDrawBadWindow();
        if (endsAt < uint256(startsAt) + LibPrizeDraw.MIN_WINDOW || endsAt > uint256(startsAt) + LibPrizeDraw.MAX_WINDOW) {
            revert PrizeDrawBadWindow();
        }
        if (
            claimDeadline < uint256(endsAt) + LibPrizeDraw.MIN_CLAIM_WINDOW
                || claimDeadline > uint256(endsAt) + LibPrizeDraw.MAX_CLAIM_WINDOW
        ) revert PrizeDrawBadWindow();
    }

    /// @dev One prize line: checked, recorded, and its whole amount moved from the owner into the escrow.
    function _addPrize(LibPrizeDraw.Draw storage d, uint256 drawId, uint256 index, PrizeDrawPrize calldata p)
        private
        returns (uint256 units)
    {
        units = p.units;
        if (p.id == 0 || units == 0 || units > LibPrizeDraw.MAX_UNITS_PER_LINE) revert PrizeDrawBadPrizes();
        if (p.amountEach == 0 || p.amountEach > type(uint128).max) revert PrizeDrawBadPrizes();
        if (LibLedger.isUnique(p.id) && (p.amountEach != 1 || units != 1)) revert PrizeDrawBadPrizes();
        d.prizes.push(LibPrizeDraw.Prize({id: p.id, amountEach: uint128(p.amountEach), units: uint32(units), claimed: 0}));
        uint256 total = p.amountEach * units;
        LibPrizeDraw.s().booked[p.id] += total;
        LibLedger.move(msg.sender, LibPrizeDraw.escrow(), p.id, total);
        emit PrizeDrawPrizeAdded(drawId, index, p.id, p.amountEach, units);
    }
}
