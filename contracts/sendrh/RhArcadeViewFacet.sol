// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhPoints, RhBoosts} from "./libraries/LibRhPoints.sol";
import {
    LibRhArcade,
    LibRhSpin,
    RhFlightView,
    RhPilotView,
    RhBoardLine,
    RhArcadeTotals,
    RhRocketConfig,
    RhSpinView,
    RH_FLIGHT_FLYING,
    RH_FLIGHT_CASHED,
    RH_FLIGHT_WON,
    RhRocketNoSuchFlight,
    RhRocketBoardHint
} from "./libraries/LibRhArcade.sol";

/**
 * @title RhArcadeViewFacet
 * @notice Read side of the arcade: flights, a pilot's state, the Rocket
 *         Riders board and the day totals (the arcade hub), Rocket Run's
 *         curve and crash rule as pure functions anyone can check, and Just
 *         Spin It, which is only a pure function: the game runs it as a free
 *         `eth_call`, so the machine's rules are on-chain while a spin stays
 *         free, unlimited, private and worth nothing.
 */
contract RhArcadeViewFacet {
    // ------------------------------------------------------------------
    // Rocket Run
    // ------------------------------------------------------------------

    function rhRocketFlight(uint256 flightId) external view returns (RhFlightView memory v) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        if (flightId == 0 || flightId > st.lastFlight) revert RhRocketNoSuchFlight(flightId);
        LibRhArcade.Flight storage f = st.flights[flightId];
        v.id = flightId;
        v.account = f.account;
        v.day = uint256(f.launchedAt) / 1 days;
        v.launchedAt = f.launchedAt;
        v.deadline = f.deadline;
        v.status = f.status;
        v.cashed = f.cashed;
        if (f.cashed) {
            v.cashSecond = f.cashSecond;
            v.cashedAt = uint256(f.launchedAt) + f.cashSecond;
            v.cashedX = LibRhArcade.xAt(f.cashSecond);
        }
        v.crashX = f.crashX;
        v.boost100 = f.boost100;
        v.settledAt = f.settledAt;
        v.byClaim = f.byClaim;
        bool open = f.status == RH_FLIGHT_FLYING || f.status == RH_FLIGHT_CASHED;
        v.over = !open || (f.status == RH_FLIGHT_FLYING && block.timestamp > uint256(f.launchedAt) + LibRhArcade.LAST_SECOND);
        v.claimable = open && block.timestamp > f.deadline;
        v.commitment = st.commits[f.commitIndex];
        v.playerSalt = f.salt;
    }

    /// @notice Is Rocket Run paused because the operator is behind? The oldest flight still waiting for a
    ///         result (0 = none), when its reveal is overdue (second 66 + 120 s), and whether a launch is
    ///         refused now (`RhRocketOperatorBehind`). Looks at most 1,000 flights past the stored pointer.
    function rhRocketBacklog() external view returns (uint256 oldestOpen, uint256 overdueAt, bool paused) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        uint256 id = st.oldestOpen;
        if (id == 0) id = 1;
        uint256 last = st.lastFlight;
        for (uint256 i; id <= last && i < LibRhArcade.BOARD_SCAN; ++i) {
            LibRhArcade.Flight storage f = st.flights[id];
            if (LibRhArcade.isOpen(f)) {
                overdueAt = LibRhArcade.overdueAt(f);
                return (id, overdueAt, block.timestamp > overdueAt);
            }
            ++id;
        }
    }

    /// @notice What the arcade page shows `account`: its live boost, whether
    ///         it flew today, and its line on today's board.
    function rhArcadeState(uint256 account) external view returns (RhPilotView memory v) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        uint256 day = LibRhArcade.today();
        RhBoosts storage b = LibRhPoints.s().boosts[account];
        if (b.arcade100 > 100 && b.arcadeUntil > block.timestamp) {
            v.boost100 = b.arcade100;
            v.boostUntil = b.arcadeUntil;
        } else {
            v.boost100 = 100;
        }
        LibRhArcade.Pilot storage p = st.pilots[account];
        v.playedToday = p.lastDay1 == day + 1;
        v.lastFlight = p.lastFlight;
        LibRhArcade.Flight storage f = st.flights[p.lastFlight];
        v.cashedToday = p.lastFlight != 0 && uint256(f.launchedAt) / 1 days == day && f.status == RH_FLIGHT_WON;
        v.onBoard = st.lines[day][account].on;
        v.boardOff = p.boardOffDay1 == day + 1;
        v.resetsAt = LibRhArcade.resetsAt(day);
    }

    /// @notice The commitment queue: the index the next launch takes, how many
    ///         were committed, how many wait, and the reveal window.
    function rhRocketQueue() external view returns (uint256 next, uint256 committed, uint256 pending, uint256 revealWindow) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        next = st.commitHead;
        committed = st.commitTail;
        pending = committed - next;
        revealWindow = st.revealWindow;
    }

    function rhRocketCommitment(uint256 index) external view returns (bytes32) {
        return LibRhArcade.s().commits[index];
    }

    function rhRocketFlightCount() external view returns (uint256) {
        return LibRhArcade.s().lastFlight;
    }

    /// @notice The rocket's curve: x at `second` (1e18 = 1×; past 66 s it stays
    ///         at 52.5×, beyond every crash) and the boost a cash-out there earns.
    function rhRocketCurve(uint256 second) external pure returns (uint256 x, uint256 boost100) {
        x = LibRhArcade.xAt(second);
        boost100 = LibRhArcade.boostFor(x);
    }

    /// @notice The boost a cash-out at `x` (1e18 = 1×) earns, in hundredths.
    function rhRocketBoostFor(uint256 x) external pure returns (uint256) {
        return LibRhArcade.boostFor(x);
    }

    /// @notice The crash point a seed and the player's salt give a flight, and
    ///         the whole second the rocket blows at: anyone can check a reveal
    ///         with it (the salt is in `rhRocketFlight` and `RhRocketLaunched`).
    function rhRocketCrashFor(bytes32 seed, bytes32 playerSalt, uint256 account, uint256 flightId)
        external
        pure
        returns (uint256 crashX, uint256 crashSecond)
    {
        crashX = LibRhArcade.crashFor(seed, playerSalt, account, flightId);
        crashSecond = LibRhArcade.crashSecond(crashX);
    }

    /// @notice The hash the operator commits for `seed`.
    function rhRocketCommitmentOf(bytes32 seed) external pure returns (bytes32) {
        return LibRhArcade.commitmentOf(seed);
    }

    function rhRocketConfig() external view returns (RhRocketConfig memory c) {
        c.growthE18 = LibRhArcade.GROWTH_E18;
        c.maxX = LibRhArcade.MAX_X;
        c.maxBoost100 = LibRhArcade.MAX_BOOST100;
        c.boostLife = LibRhArcade.BOOST_LIFE;
        c.lastSecond = LibRhArcade.LAST_SECOND;
        c.rollScale = LibRhArcade.ROLL_SCALE;
        c.revealWindow = LibRhArcade.s().revealWindow;
        c.minRevealWindow = LibRhArcade.MIN_REVEAL_WINDOW;
        c.maxRevealWindow = LibRhArcade.MAX_REVEAL_WINDOW;
        c.boardMax = LibRhArcade.BOARD_MAX;
        c.boardWalk = LibRhArcade.BOARD_WALK;
        c.commitBatchMax = LibRhArcade.COMMIT_BATCH_MAX;
        c.revealGrace = LibRhArcade.REVEAL_GRACE;
    }

    // ------------------------------------------------------------------
    // the Rocket Riders board and the hub
    // ------------------------------------------------------------------

    /// @notice A day's board (day = block.timestamp / 1 days): how many lines
    ///         are up, and the top twenty.
    function rhArcadeBoard(uint256 day) external view returns (uint256 entrants, RhBoardLine[] memory top) {
        entrants = LibRhArcade.s().dayStats[day].entrants;
        top = LibRhArcade.boardTop(day, LibRhArcade.BOARD_MAX);
    }

    /// @notice Up to `count` (at most 100) lines after `after` (0 = from the
    ///         top), for reading a long board. Ranks are 0: count them from
    ///         where you started.
    function rhArcadeBoardPage(uint256 day, uint256 after_, uint256 count) external view returns (RhBoardLine[] memory lines) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        if (count > LibRhArcade.BOARD_PAGE_MAX) count = LibRhArcade.BOARD_PAGE_MAX;
        uint256 at;
        if (after_ == 0) {
            at = st.dayStats[day].head;
        } else {
            if (!st.lines[day][after_].on) revert RhRocketBoardHint(after_);
            at = st.lines[day][after_].next;
        }
        RhBoardLine[] memory buf = new RhBoardLine[](count);
        uint256 n;
        for (; n < count && at != 0; ++n) {
            buf[n] = LibRhArcade.lineView(st, day, at, 0);
            at = st.lines[day][at].next;
        }
        lines = new RhBoardLine[](n);
        for (uint256 i; i < n; ++i) lines[i] = buf[i];
    }

    /// @notice One account's line: whether it is up, and its rank (0 when
    ///         below the top twenty or not up).
    function rhArcadeRiderOf(uint256 day, uint256 account) external view returns (bool on, RhBoardLine memory line) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        on = st.lines[day][account].on;
        if (!on) return (false, line);
        uint256 at = st.dayStats[day].head;
        uint256 rank;
        for (uint256 i; i < LibRhArcade.BOARD_MAX && at != 0; ++i) {
            if (at == account) {
                rank = i + 1;
                break;
            }
            at = st.lines[day][at].next;
        }
        line = LibRhArcade.lineView(st, day, account, rank);
    }

    /// @notice The `hint` for `rhRocketBoard`: the line `flightId` would sit
    ///         under, searching at most 1,000 lines from `from` (0 = the top).
    ///         `complete` false means the board goes on: call again from `hint`.
    function rhArcadeBoardHint(uint256 day, uint256 flightId, uint256 from) external view returns (uint256 hint, bool complete) {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        uint256 next;
        if (from == 0) {
            next = st.dayStats[day].head;
        } else {
            if (!st.lines[day][from].on) revert RhRocketBoardHint(from);
            next = st.lines[day][from].next;
        }
        hint = from;
        for (uint256 i; i < LibRhArcade.BOARD_SCAN; ++i) {
            if (next == 0 || LibRhArcade.ranksAbove(st, flightId, st.lines[day][next].flightId)) return (hint, true);
            hint = next;
            next = st.lines[day][next].next;
        }
    }

    /// @notice A day's Rocket Run in aggregate, as the arcade hub shows it:
    ///         counts and the best cash-out, never who flew, plus the top three
    ///         of the board (only names their pilots put up).
    function rhArcadeTotals(uint256 day) external view returns (RhArcadeTotals memory) {
        return _totals(day);
    }

    /// @notice `rhArcadeTotals` for today.
    function rhArcadeToday() external view returns (RhArcadeTotals memory) {
        return _totals(LibRhArcade.today());
    }

    function _totals(uint256 day) private view returns (RhArcadeTotals memory t) {
        LibRhArcade.DayStats storage d = LibRhArcade.s().dayStats[day];
        t.day = day;
        t.resetsAt = LibRhArcade.resetsAt(day);
        t.flights = d.flights;
        t.cashed = d.cashed;
        t.bestX = d.bestX;
        t.bestBoost100 = d.bestBoost100;
        t.entrants = d.entrants;
        t.riders = LibRhArcade.boardTop(day, LibRhArcade.HUB_RIDERS);
    }

    // ------------------------------------------------------------------
    // Just Spin It
    // ------------------------------------------------------------------

    /// @notice One spin from the player's own random `seed`. Pure: the game
    ///         runs it as an `eth_call`, nothing is sent, stored or paid.
    function rhSpin(bytes32 seed) external pure returns (RhSpinView memory) {
        return LibRhSpin.spin(seed);
    }

    /// @notice What three reel stops (0…19 each) pay.
    function rhSpinStops(uint8[3] calldata stops) external pure returns (RhSpinView memory) {
        return LibRhSpin.settle(stops);
    }

    /// @notice The machine: the strip (symbol ids), the reels' turns, and the
    ///         paytable with how many of the 8,000 outcomes each line pays.
    function rhSpinPaytable()
        external
        pure
        returns (uint8[20] memory strip, uint8[3] memory offsets, uint256[10] memory points, uint256[10] memory hits, uint256 wins, uint256 outcomes)
    {
        for (uint256 i; i < LibRhSpin.STOPS; ++i) strip[i] = LibRhSpin.symbolAt(0, i);
        offsets = [uint8(0), 7, 13];
        for (uint256 i; i < 10; ++i) points[i] = LibRhSpin.pointsOf(uint8(i + 1));
        hits = [uint256(8), 8, 27, 27, 27, 27, 64, 216, 256, 1264];
        wins = LibRhSpin.WINS;
        outcomes = LibRhSpin.OUTCOMES;
    }
}
