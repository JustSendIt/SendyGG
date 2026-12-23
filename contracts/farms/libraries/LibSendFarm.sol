// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendSchedule} from "./LibSendSchedule.sol";
import {LibSendStaking} from "./LibSendStaking.sol";
import {LibSendGauge} from "./LibSendGauge.sol";

// ---------------------------------------------------------------------------
// Errors of the farm module (the original `LPFarming`, ported).
// ---------------------------------------------------------------------------

/// @notice The farm module has been initialised already.
error FarmAlreadyInitialized();
/// @notice The amount is zero.
error FarmZeroAmount();
/// @notice A stake is at least `minimum` LP (1,000).
error FarmStakeBelowMinimum(uint256 amount, uint256 minimum);
/// @notice You have `staked` LP in this farm, less than `amount`.
error FarmInsufficientBalance(uint256 staked, uint256 amount);
/// @notice No farm has this id.
error FarmNoSuchFarm(uint256 farmId);
/// @notice The farm is closed to new stakes and votes.
error FarmInactive(uint256 farmId);
/// @notice Farms stake AMM LP shares (ledger kind LP).
error FarmNotLp(uint256 lpId);
/// @notice At most 50 farms (GaugeController's MAX_TOTAL_GAUGES).
error FarmTooMany();
/// @notice Allocation points are at most `max` (keeps the share maths from overflowing).
error FarmAllocationTooHigh(uint256 allocPoints, uint256 max);
/// @notice Reward top-ups are at least `minimum` SEND (10,000).
error FarmNotifyTooSmall(uint256 amount, uint256 minimum);
/// @notice Reward periods run 1 to 90 days and must match the set duration.
error FarmDurationOutOfRange(uint256 duration);
/// @notice One top-up per 24 hours; the next is allowed from `readyAt`.
error FarmNotifyCooldown(uint256 readyAt);
/// @notice The farms may stream at most 10 SEND per second.
error FarmRateTooHigh(uint256 rate, uint256 max);
/// @notice The reserve cannot cover the new period.
error FarmRewardTooHigh(uint256 needed, uint256 available);
/// @notice The reward period runs until `periodFinish`.
error FarmPeriodActive(uint256 periodFinish);
/// @notice Nothing in the reserve is beyond what the farms owe and will stream.
error FarmNothingToReclaim();
/// @notice The farm has more epochs and boost lapses to process than one
///         transaction does: call `farmCatchUp` (anyone may), then retry.
error FarmCatchUpNeeded(uint256 farmId);
/// @notice The owner's stake minimum is 1..MIN_STAKE LP (the testnet plays with less).
error FarmMinStakeOutOfRange(uint256 minimum);

/// @notice Events of the farm module, emitted as `ITgFarmEvents.<Name>`.
interface ITgFarmEvents {
    event FarmAdded(uint256 indexed farmId, uint256 indexed lpId, uint256 allocPoints);
    event FarmAllocationSet(uint256 indexed farmId, uint256 allocPoints);
    event FarmActiveSet(uint256 indexed farmId, bool active);
    event FarmStaked(address indexed account, uint256 indexed farmId, uint256 amount, uint256 effective);
    event FarmWithdrawn(address indexed account, uint256 indexed farmId, uint256 amount);
    event FarmRewardPaid(address indexed account, uint256 indexed farmId, uint256 amount);
    event FarmEmergencyWithdrawn(address indexed account, uint256 indexed farmId, uint256 amount, uint256 forfeited);
    event FarmBoostUpdated(address indexed account, uint256 indexed farmId, uint256 oldEffective, uint256 newEffective);
    event FarmRewardAdded(uint256 amount, uint256 duration, uint256 rewardRate, uint256 periodFinish);
    event FarmRewardsDurationSet(uint256 duration);
    event FarmReclaimed(address indexed to, uint256 amount);
    event FarmMinStakeSet(uint256 minimum);
}

/// @notice Everything the game shows about one farm.
struct FarmView {
    uint256 id;
    uint256 lpId;
    uint256 allocPoints;
    bool active;
    uint256 totalStaked; // raw LP
    uint256 totalEffective; // boosted LP the rewards split over
    uint256 stakerCount;
    uint256 shareBps; // this farm's share of the stream now (gauge vote or allocation)
    bool shareFromGauge; // true when the share comes from last epoch's gauge vote
    uint256 rewardPerSecond; // SEND per second flowing to the farm now
    uint256 emitted; // SEND accrued to the farm so far
    uint256 paid; // SEND paid out of it
    uint256 forfeited; // SEND given up by emergency withdrawals
}

/// @notice One account's stake in one farm.
struct FarmStakeView {
    uint256 farmId;
    uint256 staked; // raw LP
    uint256 effective; // boosted LP now
    uint256 boostBps; // effective / staked
    uint256 boostUntil; // when the boost falls back to 1.0x by itself (0 = none)
    uint256 liveBoostBps; // what a refresh would set from the account's locks now
    uint256 pending;
}

/// @notice The stream and the module's settings.
struct FarmConfig {
    uint256 farmCount;
    uint256 totalAllocPoints;
    uint256 rewardRate;
    uint256 periodFinish;
    uint256 rewardsDuration;
    uint256 lastNotifyTime;
    uint256 rewardReserve; // SEND held for rewards
    uint256 totalFunded;
    uint256 totalReclaimed;
    uint256 minStake;
    uint256 minNotifyAmount;
    uint256 maxRewardRate;
    uint256 minRewardsDuration;
    uint256 maxRewardsDuration;
    uint256 notifyCooldown;
    uint256 boostCeilingBps;
    uint256 maxFarms;
    address escrow;
}

/**
 * @title LibSendFarm
 * @notice Storage and reward maths of the farm module: Synthetix-style
 *         farms of AMM LP shares earning SEND, each staker's LP weighted by
 *         their veSEND lock boost (1.0x to 4.5x). One owner-funded stream is
 *         split between the farms by last epoch's gauge vote when it met
 *         quorum, else by the owner's allocation points.
 * @dev    Ported from the original `LPFarming`. What changed:
 *         - Many farms in one module, one stream split by share (MasterChef
 *           style); each farm accrues lazily over the epochs it skipped,
 *           reading each epoch's final gauge weights. The farm's emission
 *           epoch E runs from gauge epoch E's start + 5 min (when E-1's
 *           reveals close) and pays by E-1's votes, so a share never changes
 *           after it was used.
 *         - Emission into a farm nobody is staked in stays in the reserve
 *           (reclaimable) instead of being stranded (fix of :224-238).
 *         - A boost lapses to 1.0x by itself when the earliest lock behind it
 *           ends (LibSendSchedule), not when someone pokes it (fix of :337-350).
 */
library LibSendFarm {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.farm")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xfe59e33094557c895d9203f501b9e22624390e0e95bbd6585ab20fca2e849b00;

    bytes32 internal constant MODULE = "farms.farm";

    // Ported from the original `LPFarming`.
    // Robinhood calibration: tokens amounts x10 (same share of supply).
    uint256 internal constant MAX_REWARD_RATE = 10e18; // source 1 tokens/s
    uint256 internal constant MAX_REWARDS_DURATION = 90 days;
    uint256 internal constant MIN_REWARDS_DURATION = 1 days;
    uint256 internal constant MIN_NOTIFY_AMOUNT = 10_000e18; // source 1,000 tokens
    uint256 internal constant BOOST_PRECISION = 10000;
    uint256 internal constant BASE_BOOST_BPS = 10000; // 1.0x
    uint256 internal constant MIN_STAKE = 1_000e18; // LP units; source 100, x10 with the rest
    uint256 internal constant NOTIFY_COOLDOWN = 24 hours;
    uint256 internal constant MAX_BOOST_BPS_CEILING = 45000; // 4.5x
    // the original deploy script-day periods.
    uint256 internal constant DEFAULT_REWARDS_DURATION = 7 days;
    // the original `GaugeController` MAX_TOTAL_GAUGES, one gauge per farm.
    uint256 internal constant MAX_FARMS = 50;
    uint256 internal constant MAX_ALLOC_POINTS = 1e30;
    uint256 internal constant ACC_PRECISION = 1e18;
    /// @dev Segments (epoch changes and boost lapses) one transaction's
    ///      accrual of one farm walks; a longer backlog goes to `farmCatchUp`.
    uint256 internal constant MAX_ACCRUE_STEPS = 256;
    /// @dev Segments a read-only simulation walks before giving up.
    uint256 internal constant MAX_SIMULATE_STEPS = 2048;

    struct Stake {
        uint256 raw;
        uint256 effective;
        uint256 rptPaid;
        uint256 rewards; // settled, not yet paid
        uint64 boostUntil; // effective falls to raw at this time (0 = no boost)
    }

    struct Farm {
        uint256 lpId;
        uint256 allocPoints;
        bool active;
        uint64 lastUpdate;
        uint256 rpt; // reward per effective LP, 1e18 precision
        uint256 totalRaw;
        uint256 totalEffective;
        uint256 emitted;
        uint256 paid;
        uint256 forfeited;
        uint256 stakerCount;
        LibSendSchedule.Schedule boostEnds;
        mapping(address => Stake) stakes;
        address[] stakers;
        mapping(address => uint256) stakerSlot; // index + 1 in stakers
    }

    /// @custom:storage-location erc7201:send.farms.farm
    struct Storage {
        bool initialized;
        uint256 farmCount;
        mapping(uint256 => Farm) farms;
        mapping(uint256 => uint256[]) farmsOfLp;
        uint256 totalAllocPoints; // active farms only
        uint256 rewardRate;
        uint256 periodFinish;
        uint256 rewardsDuration;
        uint256 lastNotifyTime;
        uint256 rewardReserve;
        uint256 totalFunded;
        uint256 totalReclaimed;
        uint256 minStakeSet; // the owner's stake minimum (0 = MIN_STAKE)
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

    /// @notice The smallest stake: MIN_STAKE, or the owner's lower minimum (the testnet's, whose players
    ///         can't reach 1,000 LP at its pool price).
    function minStake() internal view returns (uint256 m) {
        m = s().minStakeSet;
        if (m == 0) m = MIN_STAKE;
    }

    // ------------------------------------------------------------------
    // the stream and its split
    // ------------------------------------------------------------------

    /// @notice Farm `farmId`'s share of the stream at time `t` as num/den,
    ///         and the end of the emission epoch it holds for.
    function shareAt(Storage storage st, Farm storage f, uint256 farmId, uint256 t)
        internal
        view
        returns (uint256 end, uint256 num, uint256 den, bool fromGauge)
    {
        LibSendGauge.Storage storage g = LibSendGauge.s();
        uint256 genesis = g.genesis;
        end = type(uint256).max;
        if (genesis != 0) {
            uint256 first = genesis + LibSendGauge.EPOCH_DURATION + LibSendGauge.REVEAL_GRACE;
            if (t < first) {
                end = first;
            } else {
                uint256 k = (t - genesis - LibSendGauge.REVEAL_GRACE) / LibSendGauge.EPOCH_DURATION;
                end = genesis + (k + 1) * LibSendGauge.EPOCH_DURATION + LibSendGauge.REVEAL_GRACE;
                if (LibSendGauge.quorumMet(g, k - 1)) {
                    return (end, LibSendGauge.relativeWeight(g, k - 1, farmId), LibSendGauge.BPS, true);
                }
            }
        }
        if (f.active && st.totalAllocPoints != 0) return (end, f.allocPoints, st.totalAllocPoints, false);
        return (end, 0, 1, false);
    }

    /// @dev SEND the whole stream pays over [a, b).
    function streamed(Storage storage st, uint256 a, uint256 b) internal view returns (uint256) {
        uint256 pf = st.periodFinish;
        if (a >= pf) return 0;
        return ((b < pf ? b : pf) - a) * st.rewardRate;
    }

    /// @dev One segment from `cursor`: to the epoch end, the next boost lapse
    ///      or `limit`, whichever is first; `dropT` is the lapse, if it ends it.
    function _segmentEnd(Storage storage st, Farm storage f, uint256 farmId, uint256 cursor, uint256 limit)
        private
        view
        returns (uint256 end, uint256 dropT)
    {
        (uint256 epochEnd,,,) = shareAt(st, f, farmId, cursor);
        end = epochEnd < limit ? epochEnd : limit;
        dropT = LibSendSchedule.next(f.boostEnds, cursor, end);
        if (dropT != 0) end = dropT;
    }

    /// @dev The farm's emission over [cursor, end) and what it adds per effective LP.
    function _segmentReward(Storage storage st, Farm storage f, uint256 farmId, uint256 cursor, uint256 end, uint256 eff)
        private
        view
        returns (uint256 inc, uint256 reward)
    {
        if (eff == 0) return (0, 0);
        (, uint256 num, uint256 den,) = shareAt(st, f, farmId, cursor);
        if (num == 0) return (0, 0);
        uint256 r = (streamed(st, cursor, end) * num) / den;
        inc = (r * ACC_PRECISION) / eff;
        if (inc != 0) reward = r;
    }

    /// @notice Brings one farm up to now, or reverts `FarmCatchUpNeeded`.
    function accrueFull(Storage storage st, uint256 farmId) internal {
        if (!accrue(st, farmId, MAX_ACCRUE_STEPS)) revert FarmCatchUpNeeded(farmId);
    }

    /// @notice Brings one farm forward by at most `maxSteps` segments.
    /// @dev Ported from the original `LPFarming` and :281-286 (updateReward
    ///      / rewardPerToken), walked per epoch share and per boost lapse.
    ///      Stopping early leaves a consistent state at a segment boundary.
    /// @return done whether the farm reached now
    function accrue(Storage storage st, uint256 farmId, uint256 maxSteps) internal returns (bool done) {
        Farm storage f = st.farms[farmId];
        uint256 nowTs = block.timestamp;
        // cursor, rpt, effective supply, emitted, steps
        uint256[5] memory w = [uint256(f.lastUpdate), f.rpt, f.totalEffective, 0, 0];
        if (nowTs <= w[0]) return true;
        while (w[0] < nowTs && w[4] < maxSteps) {
            (uint256 end, uint256 dropT) = _segmentEnd(st, f, farmId, w[0], nowTs);
            (uint256 inc, uint256 reward) = _segmentReward(st, f, farmId, w[0], end, w[2]);
            w[1] += inc;
            w[3] += reward;
            if (dropT != 0) {
                w[2] -= f.boostEnds.dropAt[dropT];
                f.boostEnds.valueAt[dropT] = w[1];
                LibSendSchedule.pop(f.boostEnds, dropT);
            }
            w[0] = end;
            ++w[4];
        }
        f.rpt = w[1];
        f.totalEffective = w[2];
        f.emitted += w[3];
        f.lastUpdate = uint64(w[0]);
        done = w[0] == nowTs;
    }

    /// @notice The farm's accumulator and effective supply at `target` (≥ its
    ///         last update), without writing.
    function simulate(Storage storage st, uint256 farmId, uint256 target)
        internal
        view
        returns (uint256 rpt, uint256 eff)
    {
        Farm storage f = st.farms[farmId];
        uint256 cursor = f.lastUpdate;
        rpt = f.rpt;
        eff = f.totalEffective;
        uint256 steps;
        while (cursor < target) {
            if (++steps > MAX_SIMULATE_STEPS) revert FarmCatchUpNeeded(farmId);
            (uint256 end, uint256 dropT) = _segmentEnd(st, f, farmId, cursor, target);
            (uint256 inc,) = _segmentReward(st, f, farmId, cursor, end, eff);
            rpt += inc;
            if (dropT != 0) eff -= f.boostEnds.dropAt[dropT];
            cursor = end;
        }
    }

    function accrueAll(Storage storage st) internal {
        uint256 n = st.farmCount;
        for (uint256 id = 1; id <= n; ++id) {
            accrueFull(st, id);
        }
    }

    /// @notice SEND the farms owe stakers (accrued, not paid or forfeited).
    function owed(Storage storage st) internal view returns (uint256 total) {
        uint256 n = st.farmCount;
        for (uint256 id = 1; id <= n; ++id) {
            Farm storage f = st.farms[id];
            total += f.emitted - f.paid - f.forfeited;
        }
    }

    // ------------------------------------------------------------------
    // stakers
    // ------------------------------------------------------------------

    /// @notice Moves an account's accrued reward into `rewards` (after `accrue`).
    /// @dev Ported from the original `LPFarming` / :289-293 (earned), with
    ///      the boost lapse applied at its exact time.
    function settle(Farm storage f, address account) internal {
        Stake storage u = f.stakes[account];
        uint256 bu = u.boostUntil;
        uint256 rpt = f.rpt;
        uint256 earned;
        if (bu != 0 && bu <= f.lastUpdate) {
            uint256 vb = f.boostEnds.valueAt[bu];
            earned = (u.effective * (vb - u.rptPaid) + u.raw * (rpt - vb)) / ACC_PRECISION;
            u.effective = u.raw;
            u.boostUntil = 0;
        } else {
            earned = (u.effective * (rpt - u.rptPaid)) / ACC_PRECISION;
        }
        u.rewards += earned;
        u.rptPaid = rpt;
    }

    /// @notice The account's boost from its running locks: the source's
    ///         `aggregateActiveBoostBps`, floored at 1.0x and capped at 4.5x,
    ///         and when the earliest of those locks ends.
    /// @dev Ported from the original `LPFarming` (_getEffectiveBalance).
    function boostOf(address account) internal view returns (uint256 bps, uint256 until) {
        (bps, until) = LibSendStaking.activeBoostOf(LibSendStaking.s(), account);
        if (bps <= BASE_BOOST_BPS) return (BASE_BOOST_BPS, 0);
        if (bps > MAX_BOOST_BPS_CEILING) bps = MAX_BOOST_BPS_CEILING;
    }

    /// @notice Sets a settled account's raw stake and re-reads its boost.
    /// @dev Ported from the original `LPFarming` / :351-361 (refreshBoost);
    ///      the boosted part is scheduled to leave when the boost lapses.
    function setRaw(Farm storage f, uint256 farmId, address account, uint256 newRaw) internal returns (uint256 eff) {
        Stake storage u = f.stakes[account];
        uint256 oldEff = u.effective;
        uint256 oldRaw = u.raw;
        if (u.boostUntil != 0) LibSendSchedule.remove(f.boostEnds, u.boostUntil, oldEff - oldRaw);
        (uint256 bps, uint256 until) = boostOf(account);
        eff = (newRaw * bps) / BOOST_PRECISION;
        u.raw = newRaw;
        u.effective = eff;
        if (eff > newRaw) {
            u.boostUntil = uint64(until);
            LibSendSchedule.add(f.boostEnds, until, eff - newRaw);
        } else {
            u.boostUntil = 0;
        }
        f.totalEffective = f.totalEffective - oldEff + eff;
        f.totalRaw = f.totalRaw - oldRaw + newRaw;
        if (oldRaw == 0 && newRaw != 0) addStaker(f, account);
        if (oldRaw != 0 && newRaw == 0) removeStaker(f, account);
        if (oldEff != eff) emit ITgFarmEvents.FarmBoostUpdated(account, farmId, oldEff, eff);
    }

    function addStaker(Farm storage f, address account) internal {
        f.stakers.push(account);
        f.stakerSlot[account] = f.stakers.length;
        ++f.stakerCount;
    }

    function removeStaker(Farm storage f, address account) internal {
        uint256 slot = f.stakerSlot[account];
        address last = f.stakers[f.stakers.length - 1];
        f.stakers[slot - 1] = last;
        f.stakerSlot[last] = slot;
        f.stakers.pop();
        delete f.stakerSlot[account];
        --f.stakerCount;
    }

    /// @notice Pays an account's settled reward.
    /// @dev Ported from the original `LPFarming`.
    function pay(Storage storage st, Farm storage f, uint256 farmId, address account) internal returns (uint256 amount) {
        Stake storage u = f.stakes[account];
        amount = u.rewards;
        if (amount == 0) return 0;
        u.rewards = 0;
        uint256 left = f.emitted - f.paid - f.forfeited;
        if (amount > left) amount = left; // rounding guard
        if (amount == 0) return 0;
        f.paid += amount;
        st.rewardReserve -= amount;
        LibLedger.move(escrow(), account, LibLedger.SEND, amount);
        emit ITgFarmEvents.FarmRewardPaid(account, farmId, amount);
    }
}
