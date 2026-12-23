// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibRhAccounts, RhNotOperator} from "./libraries/LibRhAccounts.sol";
import {
    LibRhArcade,
    IRhArcadeEvents,
    RH_FLIGHT_FLYING,
    RH_FLIGHT_CASHED,
    RH_FLIGHT_WON,
    RH_FLIGHT_BUSTED,
    RhRocketNoSeed,
    RhRocketFlownToday,
    RhRocketNoFlight,
    RhRocketOver,
    RhRocketNotOpen,
    RhRocketWrongSeed,
    RhRocketStillFlying,
    RhRocketRevealClosed,
    RhRocketRevealPending,
    RhRocketCommitBatch,
    RhRocketZeroCommitment,
    RhRocketDiscardTooMany,
    RhRocketRevealWindowOutOfRange,
    RhRocketNotCashedToday,
    RhRocketBoardTakenDown,
    RhRocketNotOnBoard,
    RhRocketOperatorBehind,
    RhRocketStillInAir
} from "./libraries/LibRhArcade.sol";

/**
 * @title RhArcadeFacet
 * @notice SendRH.com's Rocket Run, with a sealed seed and a live cash-out.
 *
 *         1. The operator (the game server) commits seed hashes ahead of
 *            time: `rhRocketCommit`.
 *         2. The player launches (`rhRocketLaunch(playerSalt)`, once per UTC
 *            day) with a random salt of their own. The flight takes the next
 *            commitment, so the operator's half of the crash was sealed before
 *            it took off and the player's half was unknown until it did:
 *            r = keccak256(seed, playerSalt, account, flightId), the crash
 *            1/(1 − r) capped at 50×.
 *         3. The player cashes out in real time (`rhRocketCashOut`). The
 *            multiplier is e^(0.06 · t), t the whole seconds from the launch
 *            block's time to the cash-out block's time.
 *         4. The operator reveals the seed (`rhRocketReveal`): straight after a
 *            cash-out, or at the crash moment when there was none (the
 *            "auto-end"). A cash-out before the crash wins, one at or after it
 *            busts, and no cash-out busts.
 *         5. No reveal by the flight's deadline: `rhRocketClaim` (anyone)
 *            settles it in the player's favour, a win at the cash-out
 *            multiplier.
 *
 *         Rocket Run pauses itself while the operator is behind: a launch is
 *         refused while any flight is still unrevealed 120 s past its second
 *         66 (`RhRocketOperatorBehind`), until the operator reveals it or the
 *         deadline passes and anyone claims it. A launch also waits while the
 *         account's last flight is still climbing, so a flight launched just
 *         before midnight is never stranded by the next day's.
 *
 *         A win is worth a Send Power boost of 1 + (x − 1)/4, at most 5×, for
 *         24 h, which goes into the points stack. Nothing is at stake: no
 *         SEND or ETH enters the arcade, and nothing here is an ERC-6909 item.
 *
 *         Plus the Rocket Riders board: opt-in, one line per account per day,
 *         best cash-out first, ties to the earlier cash-out; a moderator can
 *         take a line down for the rest of the day.
 * @dev    Launch, cash-out and the board toggle are relayable (RhArcadeInit
 *         marks them), so the game server can send the cash-out the instant
 *         the player presses the button, with no wallet pop-up. Commit and
 *         reveal are the operator's own and never relayed. Pause (key
 *         `sendrh.arcade`) stops launches and the board toggle; a flight in
 *         the air can always cash out, be revealed and be claimed. There are
 *         no external calls, so no reentrancy lock is needed.
 */
contract RhArcadeFacet is Guarded {
    bytes32 private constant MODULE = LibRhArcade.MODULE;
    bytes32 private constant RATE_BOARD = "arcade-board";
    uint256 private constant RATE_BOARD_MAX = 20;
    uint256 private constant RATE_WINDOW = 10 minutes;

    // ------------------------------------------------------------------
    // the operator's seeds
    // ------------------------------------------------------------------

    /// @notice Queues sealed seeds: each hash is keccak256(abi.encode(seed)).
    ///         Launches take them in order.
    /// @return firstIndex the queue index of `hashes[0]`
    function rhRocketCommit(bytes32[] calldata hashes) external returns (uint256 firstIndex) {
        LibRhAccounts.requireOperator();
        uint256 n = hashes.length;
        if (n == 0 || n > LibRhArcade.COMMIT_BATCH_MAX) revert RhRocketCommitBatch(n, LibRhArcade.COMMIT_BATCH_MAX);
        LibRhArcade.Storage storage st = LibRhArcade.s();
        firstIndex = st.commitTail;
        for (uint256 i; i < n; ++i) {
            if (hashes[i] == bytes32(0)) revert RhRocketZeroCommitment(firstIndex + i);
            st.commits[firstIndex + i] = hashes[i];
        }
        st.commitTail = uint64(firstIndex + n);
        emit IRhArcadeEvents.RhRocketCommitted(firstIndex, n, msg.sender);
    }

    /// @notice Skips `count` commitments no flight has taken yet (seeds the
    ///         server lost, or that may have leaked). The operator or the owner.
    function rhRocketDiscard(uint256 count) external {
        if (!LibRhAccounts.isOperator(msg.sender) && msg.sender != LibDiamond.contractOwner()) {
            revert RhNotOperator(msg.sender);
        }
        LibRhArcade.Storage storage st = LibRhArcade.s();
        uint256 head = st.commitHead;
        uint256 pending = st.commitTail - head;
        if (count == 0 || count > pending) revert RhRocketDiscardTooMany(count, pending);
        st.commitHead = uint64(head + count);
        emit IRhArcadeEvents.RhRocketDiscarded(head, count, msg.sender);
    }

    // ------------------------------------------------------------------
    // the flight (launch and cash-out are relayable)
    // ------------------------------------------------------------------

    /// @notice Today's flight: takes off now, on the next sealed seed and the player's own salt.
    /// @param playerSalt 32 random bytes the player's client picks (crypto.getRandomValues): mixed into the
    ///        crash, so an operator who sealed the seed cannot have chosen it for this flight
    function rhRocketLaunch(bytes32 playerSalt) external whenNotPaused(MODULE) returns (uint256 flightId) {
        uint256 account = LibRhAccounts.activeActor();
        LibRhArcade.Storage storage st = LibRhArcade.s();
        uint256 day = LibRhArcade.today();
        LibRhArcade.Pilot storage p = st.pilots[account];
        if (p.lastDay1 == day + 1) revert RhRocketFlownToday(account, LibRhArcade.resetsAt(day));
        _requireClearSky(st, p.lastFlight);
        uint256 index = st.commitHead;
        if (index == st.commitTail) revert RhRocketNoSeed();
        st.commitHead = uint64(index + 1);
        flightId = ++st.lastFlight;
        uint256 deadline = block.timestamp + st.revealWindow;
        st.flights[flightId] = LibRhArcade.Flight({
            account: uint64(account),
            launchedAt: uint40(block.timestamp),
            deadline: uint40(deadline),
            settledAt: 0,
            status: RH_FLIGHT_FLYING,
            cashSecond: 0,
            cashed: false,
            byClaim: false,
            commitIndex: uint40(index),
            crashX: 0,
            boost100: 0,
            salt: playerSalt
        });
        p.lastDay1 = uint32(day + 1); // the daily go is spent at takeoff
        p.lastFlight = uint64(flightId);
        st.dayStats[day].flights++;
        _launched(st, flightId);
    }

    /// @dev A launch waits while the account's last flight still climbs (so midnight never strands it), and
    ///      Rocket Run pauses while the operator is behind: the oldest flight waiting for a result is
    ///      unrevealed 120 s past its second 66.
    function _requireClearSky(LibRhArcade.Storage storage st, uint256 prev) private {
        if (prev != 0) {
            LibRhArcade.Flight storage pf = st.flights[prev];
            if (pf.status == RH_FLIGHT_FLYING && block.timestamp - pf.launchedAt <= LibRhArcade.LAST_SECOND) {
                revert RhRocketStillInAir(prev);
            }
        }
        uint256 behind = LibRhArcade.oldestOpen(st);
        if (behind != 0) {
            uint256 overdueAt = LibRhArcade.overdueAt(st.flights[behind]);
            if (block.timestamp > overdueAt) revert RhRocketOperatorBehind(behind, overdueAt);
        }
    }

    function _launched(LibRhArcade.Storage storage st, uint256 flightId) private {
        LibRhArcade.Flight storage f = st.flights[flightId];
        emit IRhArcadeEvents.RhRocketLaunched(
            flightId,
            f.account,
            uint256(f.launchedAt) / 1 days,
            f.launchedAt,
            f.deadline,
            f.commitIndex,
            st.commits[f.commitIndex],
            f.salt
        );
    }

    /// @notice Cashes out the account's flight at this block's time.
    /// @return flightId the flight
    /// @return cashedX  e^(0.06 · seconds flown), 1e18 = 1×; it wins if the crash is above it
    function rhRocketCashOut() external returns (uint256 flightId, uint256 cashedX) {
        uint256 account = LibRhAccounts.actor(); // a read-only account may still land its flight, as on the site
        LibRhArcade.Storage storage st = LibRhArcade.s();
        flightId = st.pilots[account].lastFlight;
        if (flightId == 0) revert RhRocketNoFlight(account);
        LibRhArcade.Flight storage f = st.flights[flightId];
        uint256 sec = block.timestamp - f.launchedAt;
        if (f.status != RH_FLIGHT_FLYING || sec > LibRhArcade.LAST_SECOND) revert RhRocketOver(flightId);
        f.status = RH_FLIGHT_CASHED;
        f.cashed = true;
        f.cashSecond = uint8(sec);
        cashedX = LibRhArcade.xAt(sec);
        emit IRhArcadeEvents.RhRocketCashedOut(flightId, account, sec, cashedX);
    }

    // ------------------------------------------------------------------
    // the result
    // ------------------------------------------------------------------

    /// @notice The operator's reveal: settles the flight from its sealed seed.
    ///         After a cash-out it may come at once; without one, not before
    ///         the crash moment (an early reveal would end a flight that was
    ///         still climbing).
    function rhRocketReveal(uint256 flightId, bytes32 seed) external {
        LibRhAccounts.requireOperator();
        LibRhArcade.Storage storage st = LibRhArcade.s();
        LibRhArcade.Flight storage f = st.flights[flightId];
        uint8 status = f.status;
        if (status != RH_FLIGHT_FLYING && status != RH_FLIGHT_CASHED) revert RhRocketNotOpen(flightId);
        if (block.timestamp > f.deadline) revert RhRocketRevealClosed(flightId, f.deadline);
        if (LibRhArcade.commitmentOf(seed) != st.commits[f.commitIndex]) revert RhRocketWrongSeed(flightId);
        uint256 crashX = LibRhArcade.crashFor(seed, f.salt, f.account, flightId);
        bool won;
        if (status == RH_FLIGHT_CASHED) {
            won = LibRhArcade.xAt(f.cashSecond) < crashX;
        } else if (block.timestamp < uint256(f.launchedAt) + LibRhArcade.crashSecond(crashX)) {
            revert RhRocketStillFlying(flightId);
        }
        _settle(st, flightId, won, false, crashX, block.timestamp);
    }

    /// @notice A flight the operator did not reveal by its deadline counts in
    ///         the player's favour: a cash-out wins at its multiplier, with a
    ///         24 h boost from this claim's block. A flight never cashed out is
    ///         a bust whatever the seed, since every crash comes by second 66.
    ///         Anyone may send it.
    function rhRocketClaim(uint256 flightId) external {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        LibRhArcade.Flight storage f = st.flights[flightId];
        uint8 status = f.status;
        if (status != RH_FLIGHT_FLYING && status != RH_FLIGHT_CASHED) revert RhRocketNotOpen(flightId);
        if (block.timestamp <= f.deadline) revert RhRocketRevealPending(flightId, f.deadline);
        _settle(st, flightId, status == RH_FLIGHT_CASHED, true, 0, block.timestamp);
    }

    /// @dev Writes the result, the day totals and, for a win, the boost
    ///      (24 h from `finalAt`: the reveal's or the claim's block), and moves
    ///      the pointer to the oldest flight still waiting for a result.
    function _settle(LibRhArcade.Storage storage st, uint256 flightId, bool won, bool byClaim, uint256 crashX, uint256 finalAt) private {
        LibRhArcade.Flight storage f = st.flights[flightId];
        uint256 account = f.account;
        uint256 cashedX = f.cashed ? LibRhArcade.xAt(f.cashSecond) : 0;
        uint256 boost100;
        f.status = won ? RH_FLIGHT_WON : RH_FLIGHT_BUSTED;
        f.byClaim = byClaim;
        f.settledAt = uint40(block.timestamp);
        f.crashX = uint96(crashX);
        if (won) {
            boost100 = LibRhArcade.boostFor(cashedX);
            f.boost100 = uint16(boost100);
            LibRhArcade.DayStats storage d = st.dayStats[uint256(f.launchedAt) / 1 days];
            d.cashed++;
            if (cashedX > d.bestX) d.bestX = uint72(cashedX);
            if (boost100 > d.bestBoost100) d.bestBoost100 = uint16(boost100);
        }
        emit IRhArcadeEvents.RhRocketSettled(flightId, account, won, byClaim, cashedX, crashX, boost100);
        if (flightId == st.oldestOpen) LibRhArcade.oldestOpen(st);
        if (won && boost100 > 100) {
            uint256 until = finalAt + LibRhArcade.BOOST_LIFE;
            emit IRhArcadeEvents.RhRocketBoost(account, boost100, until, LibRhArcade.applyBoost(account, boost100, until));
        }
    }

    // ------------------------------------------------------------------
    // the Rocket Riders board (the toggle is relayable)
    // ------------------------------------------------------------------

    /// @notice Puts the account's line on today's board (`on`) or takes it
    ///         down. Only a flight launched today and cashed out before the
    ///         crash goes up. `hint` is an account on the board that ranks
    ///         above this line (`rhArcadeBoardHint`), or 0 to search from the
    ///         top; a stale hint reverts. At most 20 toggles per 10 minutes,
    ///         the site's limit.
    function rhRocketBoard(bool on, uint256 hint) external whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        LibRhAccounts.rateLimit(account, RATE_BOARD, RATE_BOARD_MAX, RATE_WINDOW); // arcboardset: 20 per 10 min
        LibRhArcade.Storage storage st = LibRhArcade.s();
        uint256 day = LibRhArcade.today();
        LibRhArcade.Pilot storage p = st.pilots[account];
        uint256 flightId = p.lastFlight;
        LibRhArcade.Flight storage f = st.flights[flightId];
        if (flightId == 0 || uint256(f.launchedAt) / 1 days != day || f.status != RH_FLIGHT_WON) {
            revert RhRocketNotCashedToday(account);
        }
        bool isOn = st.lines[day][account].on;
        if (on) {
            if (p.boardOffDay1 == day + 1) revert RhRocketBoardTakenDown(account, day);
            if (!isOn) LibRhArcade.boardInsert(day, account, flightId, hint);
        } else if (isOn) {
            LibRhArcade.boardRemove(day, account);
        }
        emit IRhArcadeEvents.RhRocketBoardSet(day, account, on);
    }

    /// @notice A moderator takes a line off a day's board; on today's board it
    ///         stays off for the rest of the day.
    function rhRocketBoardHide(uint256 day, uint256 account) external {
        LibRhAccounts.requireModerator();
        LibRhArcade.Storage storage st = LibRhArcade.s();
        if (!st.lines[day][account].on) revert RhRocketNotOnBoard(day, account);
        LibRhArcade.boardRemove(day, account);
        if (day == LibRhArcade.today()) st.pilots[account].boardOffDay1 = uint32(day + 1);
        emit IRhArcadeEvents.RhRocketBoardHidden(day, account, msg.sender);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice How long after launch the operator has to reveal: 2 minutes to
    ///         1 day. Flights already in the air keep the deadline they took off with.
    function rhRocketSetRevealWindow(uint256 window) external onlyOwner {
        LibRhArcade.Storage storage st = LibRhArcade.s();
        if (window < LibRhArcade.MIN_REVEAL_WINDOW || window > LibRhArcade.MAX_REVEAL_WINDOW) {
            revert RhRocketRevealWindowOutOfRange(window, LibRhArcade.MIN_REVEAL_WINDOW, LibRhArcade.MAX_REVEAL_WINDOW);
        }
        emit IRhArcadeEvents.RhRocketRevealWindowSet(st.revealWindow, window);
        st.revealWindow = uint32(window);
    }
}
