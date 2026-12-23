// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibSendSchedule} from "../../farms/libraries/LibSendSchedule.sol";
import {StakePositionView} from "../../farms/libraries/LibSendStaking.sol";
import {RestakingDepositView, RestakingConfig} from "./LibFrRestaking.sol";

// ---------------------------------------------------------------------------
// Errors of the stream module (the Revenue Stream).
// ---------------------------------------------------------------------------

error StreamAlreadyInitialized();
error StreamZeroAmount();
/// @notice A new period needs at least `minimum` wei of fresh ETH.
error StreamNotifyTooSmall(uint256 amount, uint256 minimum);
/// @notice Periods start at most once a day; the next may start at `readyAt`.
error StreamNotifyCooldown(uint256 readyAt);
/// @notice The rewards duration is 1 to 90 days.
error StreamDurationOutOfRange(uint256 duration);
/// @notice The duration only changes between periods.
error StreamPeriodActive(uint256 periodFinish);
/// @notice Nothing has accrued to the positions claimed.
error StreamNothingToClaim();
/// @notice Only a position's holder (its ledger holder, or whoever handed it
///         to the Compounding Shrine) claims what it earned.
error StreamNotClaimer(uint256 positionId, address caller);
/// @notice One call takes at most `max` positions.
error StreamBatchTooLarge(uint256 count, uint256 max);
/// @notice More lock ends passed since the last update than one transaction
///         processes: call `streamCatchUp` (anyone may), then retry.
error StreamCatchUpNeeded();

/// @notice Events of the stream module.
interface IStreamEvents {
    event StreamFunded(address indexed funder, uint256 amount);
    event StreamNotified(address indexed caller, uint256 newEth, uint256 rewardRate, uint256 periodFinish);
    event StreamSynced(uint256 indexed positionId, uint256 oldWeight, uint256 newWeight, uint256 until);
    event StreamClaimed(address indexed account, uint256 amount, uint256 positions);
    /// @notice A closed position's unclaimed share went back into the pot.
    event StreamRecycled(uint256 indexed positionId, uint256 amount);
    /// @notice The stream ran over seconds with no position counted: that ETH
    ///         stays in the pot and is spread again by the next period.
    event StreamIdle(uint256 amount);
    event StreamDurationSet(uint256 oldDuration, uint256 newDuration);
}

/// @notice Everything the game shows about one staking position in the stream.
struct StreamPositionView {
    uint256 id;
    bool exists; // the staking position is open
    address owner; // its ledger holder
    address claimer; // who claims its share (the shrine's depositor while it rests there)
    uint256 weight; // what the stream counts for it now
    uint256 until; // when that count drops by itself (its lock end as last synced)
    uint256 liveWeight; // what a sync would count now
    uint256 liveUntil;
    bool synced; // the count matches the live weight
    uint256 earned; // ETH accrued to it and not yet claimed
    uint256 flowPerSecond; // wei per second flowing to it now
    uint256 syncedAt;
}

/// @notice An account's positions in the stream, added up.
struct StreamAccountView {
    uint256 positions; // positions it may claim for
    uint256 counted; // their counted weight now
    uint256 livePower; // their live weight
    bool synced; // every one of them is synced
    uint256 earned;
    uint256 flowPerSecond;
}

struct StreamStats {
    uint256 rewardRate; // wei per second, the whole stream
    uint256 periodFinish;
    uint256 rewardsDuration;
    uint256 lastNotify;
    uint256 nextNotifyAt;
    uint256 totalCounted; // counted weight of running positions now (the stream's denominator)
    uint256 pot; // ETH promised to the period, not streamed yet (now)
    uint256 reserved; // ETH streamed and not yet claimed (now)
    uint256 unscheduled; // ETH in the escrow beyond pot and reserved: the next period's
    uint256 totalFunded;
    uint256 totalStreamed; // net of what was recycled from closed positions
    uint256 totalClaimed;
    uint256 totalRecycled;
    uint256 lastUpdate;
}

struct StreamConfig {
    uint256 minNotifyAmount;
    uint256 notifyCooldown;
    uint256 minDuration;
    uint256 maxDuration;
    uint256 defaultDuration;
    uint256 maxBatch;
    address escrow;
}

/// @dev The staking views the stream reads through the diamond.
interface IStreamStakeViews {
    function stakePosition(uint256 positionId) external view returns (StakePositionView memory);
    function stakePositionsOf(address account) external view returns (uint256[] memory);
}

/// @dev The Compounding Shrine's views, when it is cut in.
interface IStreamShrine {
    function restakingDepositOf(uint256 positionId) external view returns (RestakingDepositView memory);
    function restakingDepositsOf(address holder) external view returns (uint256[] memory);
    function restakingConfig() external view returns (RestakingConfig memory);
}

/**
 * @title LibFrStream
 * @notice Storage and maths of the Revenue Stream: ETH that flows to veSEND
 *         second by second. A funded period streams `rewardRate` per second
 *         over the counted weight of the staking positions (a reward-per-token
 *         accumulator), and each position's holder claims what accrued to it.
 * @dev    The stream counts POSITIONS, not accounts. A position's count is its
 *         veSEND weight (amount x boost while its lock runs), so one position
 *         is counted exactly once however it moves: a ledger transfer, a sale,
 *         a market listing or a stay in the Compounding Shrine change who may
 *         claim its share (its holder at claim time, the shrine's depositor
 *         while it rests there), never how much it is counted. What it earned
 *         travels with it, like its staking reward does.
 *
 *         Anti-gaming rules:
 *         - A count never applies retroactively: a sync settles the position
 *           under its old count first, then sets the new one, so weight that
 *           appears at time t earns from t on, and a same-second sync and claim
 *           pay 0. A position opened in this very block counts for nothing yet.
 *         - A count leaves the stream by itself at the position's lock end
 *           (LibSendSchedule). Anyone may sync any position (in batches of up
 *           to 100), which brings a stale count (a closed position, a lock
 *           re-rated by a top-up) to what it really weighs now; a claim syncs
 *           every position it claims for. A closed position's unclaimed share
 *           goes back into the pot for everyone else.
 *         - A new period starts at most once a day and needs at least 1 ETH of
 *           fresh ETH, so nobody can cheaply re-stretch a running period; it
 *           spreads everything the escrow holds beyond what was already
 *           streamed over a fresh 1-to-90-day duration.
 *         - Nothing leaves the escrow except a holder's own claim.
 *         Positions are read through the staking module's views with external
 *         self-calls; the shrine's depositor through the shrine's views.
 */
library LibFrStream {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.stream")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x76fd129442d8c4ac87477a0ebad44c9181f00016c9e6ae50cef9dccfb80c5c00;

    bytes32 internal constant MODULE = "frontier.stream";

    uint256 internal constant ACC_PRECISION = 1e18;
    uint256 internal constant MIN_NOTIFY_AMOUNT = 1 ether;
    uint256 internal constant NOTIFY_COOLDOWN = 24 hours;
    uint256 internal constant MIN_DURATION = 1 days;
    uint256 internal constant MAX_DURATION = 90 days;
    uint256 internal constant DEFAULT_DURATION = 7 days;
    /// @dev Positions one sync or claim takes.
    uint256 internal constant MAX_BATCH = 100;
    /// @dev Lock ends one transaction's accrual processes.
    uint256 internal constant MAX_ACCRUE_STEPS = 128;
    uint256 internal constant MAX_SIMULATE_STEPS = 1024;

    struct Count {
        uint256 weight; // counted weight (0 once it dropped at `until`)
        uint64 until;
        uint64 syncedAt;
        uint256 rptPaid;
        uint256 rewards; // settled, not yet claimed
    }

    /// @custom:storage-location erc7201:send.frontier.stream
    struct Storage {
        bool initialized;
        uint256 rewardRate;
        uint256 periodFinish;
        uint256 rewardsDuration;
        uint256 lastNotify;
        uint256 lastUpdate;
        uint256 rpt; // ETH per counted weight, 1e18 precision
        uint256 totalCounted; // counted weight still running at lastUpdate
        uint256 pot; // promised to the period, not streamed
        uint256 reserved; // streamed, not claimed
        uint256 inbox; // funded since the last period started
        uint256 totalFunded;
        uint256 totalStreamed;
        uint256 totalClaimed;
        uint256 totalRecycled;
        LibSendSchedule.Schedule ends;
        mapping(uint256 => Count) counts; // staking position id => its count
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
    // the accumulator
    // ------------------------------------------------------------------

    struct Walk {
        uint256 cursor;
        uint256 rpt;
        uint256 total;
        uint256 pot;
        uint256 idle;
        uint256 steps;
    }

    function accrueFull(Storage storage st) internal {
        if (!accrue(st, MAX_ACCRUE_STEPS)) revert StreamCatchUpNeeded();
    }

    /// @notice Brings the stream forward over at most `maxSteps` lock ends:
    ///         `rewardRate` per second until the period ends, over the counted
    ///         weight of each segment, out of the pot; each count leaving at its end.
    function accrue(Storage storage st, uint256 maxSteps) internal returns (bool done) {
        uint256 nowTs = block.timestamp;
        Walk memory w = Walk(st.lastUpdate, st.rpt, st.totalCounted, st.pot, 0, 0);
        if (nowTs <= w.cursor) return true;
        uint256 potBefore = w.pot;
        uint256 rate = st.rewardRate;
        uint256 pf = st.periodFinish;
        done = true;
        while (true) {
            uint256 t = LibSendSchedule.next(st.ends, w.cursor, nowTs);
            if (t != 0 && w.steps == maxSteps) {
                done = false;
                break;
            }
            uint256 end = t == 0 ? nowTs : t;
            uint256 inc;
            uint256 idle;
            (inc, w.pot, idle) = _emit(rate, pf, w.total, w.pot, w.cursor, end);
            w.rpt += inc;
            w.idle += idle;
            w.cursor = end;
            if (t == 0) break;
            w.total -= st.ends.dropAt[t];
            st.ends.valueAt[t] = w.rpt;
            LibSendSchedule.pop(st.ends, t);
            ++w.steps;
        }
        uint256 streamed = potBefore - w.pot;
        st.rpt = w.rpt;
        st.totalCounted = w.total;
        st.pot = w.pot;
        st.reserved += streamed;
        st.totalStreamed += streamed;
        st.lastUpdate = w.cursor;
        if (w.idle != 0) emit IStreamEvents.StreamIdle(w.idle);
    }

    /// @notice The stream as it would stand at `target`, without writing.
    function simulate(Storage storage st, uint256 target)
        internal
        view
        returns (uint256 rpt, uint256 total, uint256 pot)
    {
        uint256 cursor = st.lastUpdate;
        rpt = st.rpt;
        total = st.totalCounted;
        pot = st.pot;
        if (target <= cursor) return (rpt, total, pot);
        uint256 rate = st.rewardRate;
        uint256 pf = st.periodFinish;
        uint256 steps;
        while (true) {
            uint256 t = LibSendSchedule.next(st.ends, cursor, target);
            uint256 end = t == 0 ? target : t;
            uint256 inc;
            (inc, pot,) = _emit(rate, pf, total, pot, cursor, end);
            rpt += inc;
            if (t == 0) break;
            if (++steps > MAX_SIMULATE_STEPS) revert StreamCatchUpNeeded();
            total -= st.ends.dropAt[t];
            cursor = t;
        }
    }

    /// @dev The segment [a, b): `rate` per second up to the period's end,
    ///      over `total`, capped to the pot. With nothing counted it streams
    ///      nothing and reports what it would have (`idle`).
    function _emit(uint256 rate, uint256 pf, uint256 total, uint256 pot, uint256 a, uint256 b)
        private
        pure
        returns (uint256 inc, uint256 potLeft, uint256 idle)
    {
        potLeft = pot;
        uint256 stop = b < pf ? b : pf;
        if (stop <= a) return (0, potLeft, 0);
        uint256 r = (stop - a) * rate;
        if (r > potLeft) r = potLeft;
        if (total == 0) return (0, potLeft, r);
        inc = (r * ACC_PRECISION) / total;
        if (inc == 0) return (0, potLeft, 0);
        potLeft -= r;
    }

    /// @notice Moves what the position earned under its current count into
    ///         `rewards` (after `accrue`); a count whose lock end passed is
    ///         settled at the value it stopped at and dropped.
    function settle(Storage storage st, Count storage c) internal {
        uint256 w = c.weight;
        if (w != 0) {
            uint256 end = c.until;
            bool ended = end <= st.lastUpdate;
            uint256 r = ended ? st.ends.valueAt[end] : st.rpt;
            if (r > c.rptPaid) c.rewards += (w * (r - c.rptPaid)) / ACC_PRECISION;
            if (ended) {
                c.weight = 0;
                c.until = 0;
            }
        }
        c.rptPaid = st.rpt;
    }

    /// @notice What the position has earned as of now, without writing.
    function earned(Storage storage st, Count storage c) internal view returns (uint256 owed) {
        owed = c.rewards;
        uint256 w = c.weight;
        if (w == 0) return owed;
        uint256 end = c.until;
        uint256 r;
        if (end <= st.lastUpdate) {
            r = st.ends.valueAt[end];
        } else {
            (r,,) = simulate(st, end < block.timestamp ? end : block.timestamp);
        }
        if (r > c.rptPaid) owed += (w * (r - c.rptPaid)) / ACC_PRECISION;
    }

    /// @notice Sets a settled position's count to `weight` until `until`.
    function setCount(Storage storage st, Count storage c, uint256 weight, uint256 until) internal {
        uint256 old = c.weight;
        if (old != 0) {
            st.totalCounted -= old;
            LibSendSchedule.remove(st.ends, c.until, old);
        }
        if (weight != 0 && until > block.timestamp) {
            st.totalCounted += weight;
            LibSendSchedule.add(st.ends, until, weight);
            c.weight = weight;
            c.until = uint64(until);
        } else {
            c.weight = 0;
            c.until = 0;
        }
        c.syncedAt = uint64(block.timestamp);
        c.rptPaid = st.rpt;
    }

    // ------------------------------------------------------------------
    // positions, through the diamond
    // ------------------------------------------------------------------

    /// @notice A position as the stream sees it now: whether it is open, its
    ///         ledger holder, and the weight and lock end a sync counts (its
    ///         amount x boost while the lock runs; nothing for a position
    ///         opened in this very block).
    function live(uint256 positionId)
        internal
        view
        returns (bool exists, address owner, uint256 weight, uint256 until)
    {
        StakePositionView memory p = IStreamStakeViews(address(this)).stakePosition(positionId);
        if (!p.exists) return (false, address(0), 0, 0);
        exists = true;
        owner = p.owner;
        until = p.lockEnd;
        if (p.lockEnd > block.timestamp && p.stakeTimestamp < block.timestamp) weight = p.boostedAmount;
    }

    /// @notice Whether the Compounding Shrine is cut into this diamond.
    function shrineInstalled() internal view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[IStreamShrine.restakingDepositOf.selector]
            .facetAddress != address(0);
    }

    /// @notice Who claims a position held by `owner`: `owner`, or the shrine's
    ///         depositor while the shrine holds it.
    function claimerOf(uint256 positionId, address owner) internal view returns (address) {
        if (owner == address(0) || !shrineInstalled()) return owner;
        if (owner != IStreamShrine(address(this)).restakingConfig().escrow) return owner;
        RestakingDepositView memory d = IStreamShrine(address(this)).restakingDepositOf(positionId);
        return d.held ? d.holder : owner;
    }

    /// @notice Settles position `positionId` and re-counts it (after `accrue`).
    ///         A closed position's unclaimed share goes back into the pot.
    /// @return exists whether the position is open
    /// @return owner its ledger holder
    function sync(Storage storage st, uint256 positionId) internal returns (bool exists, address owner) {
        Count storage c = st.counts[positionId];
        settle(st, c);
        uint256 old = c.weight;
        uint256 weight;
        uint256 until;
        (exists, owner, weight, until) = live(positionId);
        if (!exists && c.rewards != 0) {
            uint256 back = c.rewards < st.reserved ? c.rewards : st.reserved;
            c.rewards = 0;
            st.reserved -= back;
            st.pot += back;
            st.totalStreamed -= back;
            st.totalRecycled += back;
            emit IStreamEvents.StreamRecycled(positionId, back);
        }
        setCount(st, c, weight, until);
        emit IStreamEvents.StreamSynced(positionId, old, c.weight, c.until);
    }
}

