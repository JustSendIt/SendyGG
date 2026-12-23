// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendSchedule} from "./LibSendSchedule.sol";

// ---------------------------------------------------------------------------
// Errors of the staking module (the original `Staking`, ported).
// ---------------------------------------------------------------------------

/// @notice The amount is zero.
error StakeZeroAmount();
/// @notice Stakes and top-ups need at least `minimum` SEND (1,000).
error StakeTooSmall(uint256 amount, uint256 minimum);
/// @notice Locks run for at least 7 days.
error StakeLockTooShort(uint256 duration);
/// @notice Locks run for at most 4 years.
error StakeLockTooLong(uint256 duration);
/// @notice `holder` already has 50 positions recorded for voting.
error StakeTooManyPositions(address holder);
/// @notice A position may hold at most `cap` SEND.
error StakePositionCapExceeded(uint256 amount, uint256 cap);
/// @notice The module may hold at most `cap` SEND of principal.
error StakeTotalCapExceeded(uint256 total, uint256 cap);
/// @notice Only the ledger holder of the position may do this.
error StakeNotPositionOwner(uint256 positionId, address caller);
/// @notice No live position has this id.
error StakeNoPosition(uint256 positionId);
/// @notice The lock has already ended.
error StakeLockExpired(uint256 positionId);
/// @notice The lock ends at `lockEnd`; use `stakeEarlyWithdraw` before then.
error StakeLockNotExpired(uint256 positionId, uint256 lockEnd);
/// @notice The lock has ended; `stakeWithdraw` returns everything without a penalty.
error StakeMustUseWithdraw(uint256 positionId);
/// @notice A new lock end must be later than the current one.
error StakeLockNotExtended(uint256 newLockEnd, uint256 lockEnd);
/// @notice The hero id is zero.
error StakeZeroHero();
/// @notice Only the hero's holder can deposit it as a boost.
error StakeNotHeroOwner(uint256 heroId, address caller);
/// @notice A hero that is training, questing, fighting or listed cannot be staked.
error StakeHeroBusy(uint256 heroId, uint256 status);
/// @notice The boost does not fit in 16 bits.
error StakeBoostOverflow(uint256 boostBps);
/// @notice The reward rate may be at most 10 SEND per second.
error StakeRateTooHigh(uint256 rate, uint256 max);
/// @notice Reward top-ups are at least `minimum` SEND (10,000).
error StakeNotifyTooSmall(uint256 amount, uint256 minimum);
/// @notice Only the owner or an allow-listed notifier may fund rewards.
error StakeNotNotifier(address caller);
/// @notice Caps cannot be zero.
error StakeCapZero();
/// @notice The owner has declared an emergency: the module only lets money out.
error StakeEmergencyActive();
/// @notice `stakeEmergencyWithdraw` needs a declared emergency.
error StakeNotEmergency();
/// @notice Voting power can only be read at or before now.
error StakeFutureLookup(uint256 timestamp);
/// @notice The staking module has been initialised already.
error StakeAlreadyInitialized();
/// @notice The escrow holds nothing of `id` beyond what the module owes.
error StakeNothingToSweep(uint256 id);
/// @notice Unique ids (positions, heroes) cannot be swept.
error StakeCannotSweepUnique(uint256 id);
/// @notice More lock ends passed since the last update than one transaction
///         processes: call `stakeCatchUp` (anyone may), then retry.
error StakeCatchUpNeeded();

/// @notice Events of the staking module, emitted as `ITgStakingEvents.<Name>`.
interface ITgStakingEvents {
    event StakeLocked(
        address indexed owner,
        uint256 indexed positionId,
        uint256 amount,
        uint256 lockDuration,
        uint256 boostBps,
        uint256 heroId
    );
    event StakeAmountIncreased(uint256 indexed positionId, uint256 added, uint256 newAmount, uint256 boostBps);
    event StakeLockExtended(uint256 indexed positionId, uint256 lockDuration, uint256 lockEnd, uint256 boostBps);
    event StakeAutoMaxLockToggled(uint256 indexed positionId, bool enabled);
    event StakeRewardPaid(address indexed to, uint256 indexed positionId, uint256 amount);
    event StakeWithdrawn(address indexed owner, uint256 indexed positionId, uint256 amount);
    event StakeEarlyWithdrawn(address indexed owner, uint256 indexed positionId, uint256 received, uint256 penalty);
    event StakeEmergencyWithdrawn(address indexed owner, uint256 indexed positionId, uint256 amount);
    event StakeSynced(uint256 indexed positionId, address indexed from, address indexed to);
    event StakeRewardAdded(address indexed funder, uint256 amount);
    /// @notice The pot ran dry: `unpaid` SEND of the rate was not emitted
    ///         (nothing is minted; the stream resumes when the pot is refilled).
    event StakePotShortfall(uint256 unpaid);
    event StakeRewardRateSet(uint256 rate);
    event StakeMaxStakePerPositionSet(uint256 cap);
    event StakeMaxTotalStakedSet(uint256 cap);
    event StakeNotifierSet(address indexed notifier, bool enabled);
    event StakeEmergencyDeclared();
    event StakeSwept(uint256 indexed id, uint256 amount, address indexed to);
}

/// @notice Everything the game shows about one position.
struct StakePositionView {
    uint256 id;
    uint256 ledgerId; // the KIND_STAKE ledger id that carries the position
    bool exists;
    address owner; // ledger holder: controls the position
    address votingHolder; // the account the position votes for (0 = not adopted by its holder yet)
    uint256 amount;
    uint256 boostBps; // 4,000-40,000, +5,000 with a hero
    uint256 boostedAmount; // amount x boost: reward weight and voting power while locked
    uint256 lockEnd;
    uint256 lockDuration;
    uint256 stakeTimestamp;
    bool autoMaxLock;
    uint256 heroId; // Kingdoms hero held as the boost, 0 = none
    bool expired;
    uint256 timeLeft;
    uint256 pendingReward;
    uint256 votingPower;
    uint256 earlyExitPenalty; // what stakeEarlyWithdraw would send to the treasury now
    bool canWithdraw; // lock over: stakeWithdraw pays principal back in full
}

/// @notice Module totals.
struct StakeStats {
    uint256 positionCount;
    uint256 totalStaked;
    uint256 totalBoosted; // active weight now (expired locks already left)
    uint256 rewardRate;
    uint256 rewardPot; // funded, not yet emitted
    uint256 rewardsReserved; // emitted, not yet paid
    uint256 totalRewardsFunded;
    uint256 totalRewardsPaid;
    uint256 totalPenalties;
    uint256 lastUpdate;
    bool emergency;
}

/// @notice The module's constants and settings.
struct StakeConfig {
    uint256 minLockDuration;
    uint256 maxLockDuration;
    uint256 minBoostBps;
    uint256 maxBoostBps;
    uint256 heroBonusBps;
    uint256 earlyWithdrawalPenaltyBps;
    uint256 minStake;
    uint256 minNotifyAmount;
    uint256 maxRewardRate;
    uint256 maxPositionsPerHolder;
    uint256 maxStakePerPosition;
    uint256 maxTotalStaked;
    uint256 rewardRate;
    address escrow;
    address treasury;
}

/**
 * @title LibSendStaking
 * @notice Storage and shared logic of the staking module: SEND locked for 7
 *         days to 4 years in positions that are KIND_STAKE ledger ids,
 *         boosted 0.4x-4.0x (+0.5x for a deposited Kingdoms hero), earning a
 *         fixed-rate SEND stream and carrying veSEND voting power.
 * @dev    Ported from the original `Staking`, the original `StakingRewardLib` and
 *         the original `StakingViewLib`. What changed in the maths:
 *         - Rewards are reserved when they are emitted: each second's
 *           emission leaves `rewardPot` for `rewardsReserved`, so it can never
 *           be offered twice (fix of the original `StakingRewardLib`). Claims are
 *           therefore always paid in full and the IOU ledger is gone.
 *         - A lock that ends stops earning and voting at `lockEnd` exactly:
 *           its weight is scheduled to leave `totalBoosted` then (LibSendSchedule)
 *           and settlement reads the accumulator at `lockEnd`. No kick.
 *         - Voting power keeps per-account checkpoints of the positions behind
 *           it with their lock ends, so history drops at `lockEnd` too.
 */
library LibSendStaking {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.staking")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x5590247944019c6639a1344eacd67a5d0b928a0cbb4e4c1393088ba00d1c6100;

    /// @dev Pause key and escrow name.
    bytes32 internal constant MODULE = "farms.staking";

    // Ported from the original `Staking` and :345-361.
    uint256 internal constant MIN_LOCK_DURATION = 7 days;
    uint256 internal constant MAX_LOCK_DURATION = 4 * 365 days;
    uint256 internal constant MIN_BOOST_BPS = 4000; // 0.4x
    uint256 internal constant MAX_BOOST_BPS = 40000; // 4.0x
    uint256 internal constant BOOST_PRECISION = 10000;
    uint256 internal constant EARLY_WITHDRAWAL_PENALTY_BPS = 2500; // 25%
    uint256 internal constant HERO_BONUS_BPS = 5000; // +0.5x (the source's NFT bonus)
    uint256 internal constant BPS = 10000;
    uint256 internal constant ACC_PRECISION = 1e18;
    // Robinhood calibration: the source's tokens amounts x10, the same share
    // of $SEND's 10,000,000,000 supply as of the original token's 1,000,000,000.
    uint256 internal constant MIN_STAKE = 1_000e18; // source 100 tokens
    uint256 internal constant MIN_NOTIFY_AMOUNT = 10_000e18; // source 1,000 tokens
    uint256 internal constant MAX_REWARD_RATE = 10e18; // source 1 tokens/s
    uint256 internal constant MAX_POSITIONS_PER_HOLDER = 50;
    // Launch rate from the original deploy script (0.8243 tokens/s), x10.
    uint256 internal constant DEFAULT_REWARD_RATE = 8_243_000_000_000_000_000; // ~8.243 SEND/s
    // Launch caps sized for Robinhood Chain's $SEND (the original deploy script's were 50,000
    // and 5,000,000 tokens): 1% and 20% of the 10,000,000,000 supply.
    uint256 internal constant DEFAULT_MAX_STAKE_PER_POSITION = 100_000_000e18;
    uint256 internal constant DEFAULT_MAX_TOTAL_STAKED = 2_000_000_000e18;
    /// @dev Lock ends one transaction's accrual processes (about 60k gas
    ///      each); a longer backlog is cleared with `stakeCatchUp`.
    uint256 internal constant MAX_ACCRUE_STEPS = 128;
    /// @dev Lock ends a read-only simulation walks before giving up.
    uint256 internal constant MAX_SIMULATE_STEPS = 1024;

    struct Position {
        uint128 amount;
        uint128 boosted; // amount * boostBps / 10_000 (weight while lockEnd > now)
        uint64 lockEnd;
        uint32 lockDuration;
        uint16 boostBps;
        bool autoMaxLock;
        uint64 stakeTimestamp;
        address holder; // the account the position is recorded (and votes) for
        uint96 heroId; // Kingdoms hero held in escrow as the boost (0 = none)
        uint256 rptPaid; // reward per weight already settled
    }

    /// @dev `len` entries of `entries` starting at `start`: the positions
    ///      behind an account's power from `ts` on.
    struct PowerCheckpoint {
        uint48 ts;
        uint64 start;
        uint32 len;
    }

    struct TotalCheckpoint {
        uint48 ts;
        uint208 total;
    }

    /// @custom:storage-location erc7201:send.farms.staking
    struct Storage {
        bool initialized;
        bool emergency;
        uint256 positionCount;
        mapping(uint256 => Position) positions;
        // voting index: positions recorded per account (repaired lazily)
        mapping(address => uint256[]) held;
        mapping(uint256 => uint256) heldSlot; // position id => index + 1 in held[holder]
        // reward stream
        uint256 rewardRate;
        uint256 lastUpdate;
        uint256 rpt; // reward per boosted weight, 1e18 precision
        uint256 totalBoosted; // weight of the locks still running at lastUpdate
        uint256 totalStaked;
        uint256 rewardPot;
        uint256 rewardsReserved;
        uint256 totalRewardsFunded;
        uint256 totalRewardsPaid;
        uint256 totalPenalties;
        uint256 maxStakePerPosition;
        uint256 maxTotalStaked;
        mapping(address => bool) notifiers;
        LibSendSchedule.Schedule expiries;
        // voting power history
        mapping(address => PowerCheckpoint[]) powerCps;
        uint256[] entries; // boosted << 64 | lockEnd
        TotalCheckpoint[] totalCps;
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

    function ledgerId(uint256 positionId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_STAKE, positionId);
    }

    /// @notice Lock boost in bps: 0.4x at 7 days rising linearly to 4.0x at 4 years.
    /// @dev Ported from the original `Staking`.
    function calculateBoost(uint256 duration) internal pure returns (uint256) {
        if (duration <= MIN_LOCK_DURATION) return MIN_BOOST_BPS;
        if (duration >= MAX_LOCK_DURATION) return MAX_BOOST_BPS;
        return MIN_BOOST_BPS
            + ((duration - MIN_LOCK_DURATION) * (MAX_BOOST_BPS - MIN_BOOST_BPS)) / (MAX_LOCK_DURATION - MIN_LOCK_DURATION);
    }

    // ------------------------------------------------------------------
    // reward stream
    // ------------------------------------------------------------------

    /// @dev Walk state, in memory to keep the stack shallow.
    struct Walk {
        uint256 cursor;
        uint256 rpt;
        uint256 total;
        uint256 pot;
        uint256 wanted;
        uint256 steps;
    }

    /// @notice Brings the stream up to now, or reverts `StakeCatchUpNeeded`
    ///         when more than `MAX_ACCRUE_STEPS` lock ends wait.
    function accrueFull(Storage storage st) internal {
        if (!accrue(st, MAX_ACCRUE_STEPS)) revert StakeCatchUpNeeded();
    }

    /// @notice Brings the stream forward, processing at most `maxSteps` lock
    ///         ends: emits `rewardRate` per second over the weight really
    ///         locked in each segment, capped to the pot, and drops each
    ///         expiring lock's weight at its `lockEnd`.
    /// @dev Ported from the original `StakingRewardLib`, with the emission moved
    ///      out of the pot as it is made (reserved) and the expiry schedule.
    ///      Stopping early leaves a consistent state as of the last lock end
    ///      processed.
    /// @return done whether the stream reached now
    function accrue(Storage storage st, uint256 maxSteps) internal returns (bool done) {
        uint256 nowTs = block.timestamp;
        Walk memory w = Walk(st.lastUpdate, st.rpt, st.totalBoosted, st.rewardPot, 0, 0);
        if (nowTs <= w.cursor) return true;
        uint256 potBefore = w.pot;
        uint256 rate = st.rewardRate;
        done = true;
        while (true) {
            uint256 t = LibSendSchedule.next(st.expiries, w.cursor, nowTs);
            if (t != 0 && w.steps == maxSteps) {
                done = false;
                break;
            }
            uint256 end = t == 0 ? nowTs : t;
            if (w.total != 0) w.wanted += (end - w.cursor) * rate;
            uint256 inc;
            (inc, w.pot) = _emit(rate, w.total, w.pot, end - w.cursor);
            w.rpt += inc;
            w.cursor = end;
            if (t == 0) break;
            w.total -= st.expiries.dropAt[t];
            st.expiries.valueAt[t] = w.rpt;
            pushTotal(st, t, w.total);
            LibSendSchedule.pop(st.expiries, t);
            ++w.steps;
        }
        uint256 emitted = potBefore - w.pot;
        st.rpt = w.rpt;
        st.totalBoosted = w.total;
        st.rewardPot = w.pot;
        st.rewardsReserved += emitted;
        st.lastUpdate = w.cursor;
        if (w.wanted > emitted && w.pot == 0) emit ITgStakingEvents.StakePotShortfall(w.wanted - emitted);
    }

    /// @notice The stream as it would stand at `target` (≥ lastUpdate):
    ///         accumulator, active weight and pot, without writing.
    function simulate(Storage storage st, uint256 target)
        internal
        view
        returns (uint256 rpt, uint256 total, uint256 pot)
    {
        uint256 cursor = st.lastUpdate;
        rpt = st.rpt;
        total = st.totalBoosted;
        pot = st.rewardPot;
        if (target <= cursor) return (rpt, total, pot);
        uint256 rate = st.rewardRate;
        uint256 steps;
        while (true) {
            uint256 t = LibSendSchedule.next(st.expiries, cursor, target);
            uint256 end = t == 0 ? target : t;
            uint256 inc;
            (inc, pot) = _emit(rate, total, pot, end - cursor);
            rpt += inc;
            if (t == 0) break;
            if (++steps > MAX_SIMULATE_STEPS) revert StakeCatchUpNeeded();
            total -= st.expiries.dropAt[t];
            cursor = t;
        }
    }

    /// @dev One segment of emission: `rate * dt` over `total`, capped to `pot`.
    ///      Nothing leaves the pot when nobody is locked or the share rounds
    ///      to zero.
    function _emit(uint256 rate, uint256 total, uint256 pot, uint256 dt)
        private
        pure
        returns (uint256 inc, uint256 potLeft)
    {
        potLeft = pot;
        if (total == 0 || dt == 0) return (0, potLeft);
        uint256 r = dt * rate;
        if (r > potLeft) r = potLeft;
        inc = (r * ACC_PRECISION) / total;
        if (inc == 0) return (0, potLeft);
        potLeft -= r;
    }

    /// @notice Pays a position's settled reward to `to` (after `accrue`).
    /// @dev Ported from the original `StakingRewardLib` (getReward), without the
    ///      pool cap and IOU routing: what was emitted was reserved.
    function settle(Storage storage st, uint256 id, Position storage p, address to) internal returns (uint256 paid) {
        uint256 end = p.lockEnd;
        uint256 r = end <= st.lastUpdate ? st.expiries.valueAt[end] : st.rpt;
        uint256 before = p.rptPaid;
        if (r <= before) return 0;
        p.rptPaid = r;
        paid = (uint256(p.boosted) * (r - before)) / ACC_PRECISION;
        uint256 reserved = st.rewardsReserved;
        if (paid > reserved) paid = reserved; // rounding guard: never pay what was not emitted
        if (paid == 0) return 0;
        st.rewardsReserved = reserved - paid;
        st.totalRewardsPaid += paid;
        LibLedger.move(escrow(), to, LibLedger.SEND, paid);
        emit ITgStakingEvents.StakeRewardPaid(to, id, paid);
    }

    /// @notice Unpaid reward of a position as the stream stood at its last update.
    function settledPending(Storage storage st, Position storage p) internal view returns (uint256) {
        uint256 end = p.lockEnd;
        uint256 r = end <= st.lastUpdate ? st.expiries.valueAt[end] : st.rpt;
        uint256 before = p.rptPaid;
        return r > before ? (uint256(p.boosted) * (r - before)) / ACC_PRECISION : 0;
    }

    /// @notice Re-rates a settled position: new boost and lock end. Moves its
    ///         weight in and out of the active total and the expiry schedule.
    /// @dev Ported from the original `Staking` (_applyNewBoost); the
    ///      residual carry is unnecessary because the caller settled first.
    function setWeight(Storage storage st, Position storage p, uint256 boostBps, uint256 lockEnd) internal {
        uint256 nowTs = block.timestamp;
        if (boostBps > type(uint16).max) revert StakeBoostOverflow(boostBps);
        uint256 oldEnd = p.lockEnd;
        if (oldEnd > nowTs) {
            st.totalBoosted -= p.boosted;
            LibSendSchedule.remove(st.expiries, oldEnd, p.boosted);
        }
        uint256 weight = (uint256(p.amount) * boostBps) / BOOST_PRECISION;
        p.boostBps = uint16(boostBps);
        p.boosted = uint128(weight);
        p.lockEnd = uint64(lockEnd);
        if (lockEnd > nowTs) {
            st.totalBoosted += weight;
            LibSendSchedule.add(st.expiries, lockEnd, weight);
            p.rptPaid = st.rpt;
        }
        pushTotal(st, nowTs, st.totalBoosted);
    }

    function pushTotal(Storage storage st, uint256 ts, uint256 total) internal {
        TotalCheckpoint[] storage cps = st.totalCps;
        uint256 n = cps.length;
        if (n != 0 && cps[n - 1].ts == ts) {
            cps[n - 1].total = uint208(total);
        } else {
            cps.push(TotalCheckpoint(uint48(ts), uint208(total)));
        }
    }

    // ------------------------------------------------------------------
    // voting index (owner -> positions), repaired lazily
    // ------------------------------------------------------------------

    /// @notice Records `id` for `account`; false (and nothing recorded) when
    ///         the account already has 50.
    function attach(Storage storage st, uint256 id, address account) internal returns (bool) {
        uint256[] storage list = st.held[account];
        if (list.length >= MAX_POSITIONS_PER_HOLDER) return false;
        list.push(id);
        st.heldSlot[id] = list.length;
        st.positions[id].holder = account;
        return true;
    }

    function detach(Storage storage st, uint256 id) internal returns (address from) {
        Position storage p = st.positions[id];
        from = p.holder;
        if (from == address(0)) return from;
        uint256[] storage list = st.held[from];
        uint256 slot = st.heldSlot[id];
        uint256 lastId = list[list.length - 1];
        list[slot - 1] = lastId;
        st.heldSlot[lastId] = slot;
        list.pop();
        delete st.heldSlot[id];
        p.holder = address(0);
    }

    /// @notice Drops a stale record: the recorded holder no longer holds the
    ///         position on the ledger. The new holder adopts it with
    ///         `stakeSync` or by acting on it; nobody can push a position
    ///         into someone else's record.
    /// @return from the account whose record was dropped (0 = none was stale)
    function release(Storage storage st, uint256 id) internal returns (address from) {
        address recorded = st.positions[id].holder;
        if (recorded == address(0) || LibLedger.ownerOf(ledgerId(id)) == recorded) return address(0);
        detach(st, id);
        checkpoint(st, recorded);
        emit ITgStakingEvents.StakeSynced(id, recorded, address(0));
        return recorded;
    }

    /// @notice Records position `id` for `account`, its ledger holder (the
    ///         caller), after dropping any stale record. False when the
    ///         account already has 50 records: it stays unrecorded.
    function adopt(Storage storage st, uint256 id, address account) internal returns (bool) {
        if (st.positions[id].holder == account) return true;
        release(st, id);
        if (!attach(st, id, account)) return false;
        checkpoint(st, account);
        emit ITgStakingEvents.StakeSynced(id, address(0), account);
        return true;
    }

    /// @notice Drops every record `account` holds for a position it no
    ///         longer holds on the ledger.
    function repair(Storage storage st, address account) internal {
        uint256[] storage list = st.held[account];
        for (uint256 i = list.length; i > 0; --i) {
            release(st, list[i - 1]);
        }
    }

    // ------------------------------------------------------------------
    // voting power
    // ------------------------------------------------------------------

    /// @notice Writes `account`'s power from now on: the weight and lock end
    ///         of each running position it holds.
    function checkpoint(Storage storage st, address account) internal {
        if (account == address(0)) return;
        uint256 nowTs = block.timestamp;
        uint256[] storage list = st.held[account];
        uint256[] storage entries = st.entries;
        uint256 start = entries.length;
        uint256 n;
        for (uint256 i; i < list.length; ++i) {
            uint256 id = list[i];
            Position storage p = st.positions[id];
            if (p.lockEnd > nowTs && LibLedger.ownerOf(ledgerId(id)) == account) {
                entries.push((uint256(p.boosted) << 64) | p.lockEnd);
                ++n;
            }
        }
        PowerCheckpoint[] storage cps = st.powerCps[account];
        uint256 len = cps.length;
        if (len != 0 && cps[len - 1].ts == nowTs) {
            cps[len - 1].start = uint64(start);
            cps[len - 1].len = uint32(n);
        } else {
            cps.push(PowerCheckpoint(uint48(nowTs), uint64(start), uint32(n)));
        }
    }

    /// @notice Live power: running positions recorded for `account` that it
    ///         still holds on the ledger.
    /// @dev Ported from the original `StakingViewLib`.
    function votingPower(Storage storage st, address account) internal view returns (uint256 power) {
        uint256[] storage list = st.held[account];
        uint256 nowTs = block.timestamp;
        for (uint256 i; i < list.length; ++i) {
            uint256 id = list[i];
            Position storage p = st.positions[id];
            if (p.lockEnd > nowTs && LibLedger.ownerOf(ledgerId(id)) == account) power += p.boosted;
        }
    }

    /// @notice Power at a past `ts` from the checkpoints, each lock counting
    ///         only while `ts < lockEnd`.
    function votingPowerAt(Storage storage st, address account, uint256 ts) internal view returns (uint256 power) {
        PowerCheckpoint[] storage cps = st.powerCps[account];
        uint256 lo;
        uint256 hi = cps.length;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            if (cps[mid].ts > ts) hi = mid;
            else lo = mid + 1;
        }
        if (lo == 0) return 0;
        PowerCheckpoint storage c = cps[lo - 1];
        uint256 end = uint256(c.start) + c.len;
        for (uint256 i = c.start; i < end; ++i) {
            uint256 e = st.entries[i];
            if (uint64(e) > ts) power += e >> 64;
        }
    }

    /// @notice Sum of all running locks' weight at `ts` (≤ now).
    function totalPowerAt(Storage storage st, uint256 ts) internal view returns (uint256) {
        if (ts >= st.lastUpdate) {
            (, uint256 total,) = simulate(st, ts);
            return total;
        }
        TotalCheckpoint[] storage cps = st.totalCps;
        uint256 lo;
        uint256 hi = cps.length;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            if (cps[mid].ts > ts) hi = mid;
            else lo = mid + 1;
        }
        return lo == 0 ? 0 : cps[lo - 1].total;
    }

    /// @notice `account`'s average lock boost over its running positions,
    ///         rounded up, and the earliest lock end among them (when the
    ///         average stops being true).
    /// @dev Ported from the original `StakingViewLib` (aggregateActiveBoostBps).
    function activeBoostOf(Storage storage st, address account) internal view returns (uint256 bps, uint256 until) {
        uint256[] storage list = st.held[account];
        uint256 nowTs = block.timestamp;
        uint256 totalAmount;
        uint256 weighted;
        for (uint256 i; i < list.length; ++i) {
            uint256 id = list[i];
            Position storage p = st.positions[id];
            uint256 end = p.lockEnd;
            if (end <= nowTs || LibLedger.ownerOf(ledgerId(id)) != account) continue;
            totalAmount += p.amount;
            weighted += uint256(p.amount) * p.boostBps;
            if (until == 0 || end < until) until = end;
        }
        if (totalAmount == 0) return (0, 0);
        bps = (weighted + totalAmount - 1) / totalAmount;
    }
}
