// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice How leaving before the lock ends is charged. SCHEDULE is the
///         source's law (time left over four years, capped at 75%);
///         FLAT_25 is what the six deployed pools charge (a flat 25%).
enum LadderExitRule {
    SCHEDULE,
    FLAT_25
}

/// @notice One open ladder position (closed positions are deleted).
struct LadderPosition {
    uint256 id;
    uint256 poolId;
    address owner;
    uint64 startedAt;
    uint64 lockEnd;
    uint256 amount; // principal
    uint256 boosted; // reward weight: amount × boostFor(duration) / 10,000
}

/// @notice Everything the UI shows about one pool, with the live reward
///         numbers already computed.
struct LadderPoolView {
    uint256 id;
    address distributor;
    LadderExitRule exitRule;
    uint256 periodFinish;
    uint256 rewardRate; // tokens per second
    uint256 rewardsDuration;
    uint256 lastUpdateTime;
    uint256 rewardPerToken; // live
    uint256 rewardsEmitted;
    uint256 rewardsPaid;
    uint256 totalSupply; // principal staked
    uint256 totalBoosted; // reward weight
    uint256 rewardPot; // tokens held for rewards (the explicit "surplus")
    uint256 rewardsOutstanding; // emitted, not yet paid
    uint256 fundableBudget; // pot − outstanding: what a new period may promise
    uint256 rewardForDuration;
    uint256 totalFunded;
    uint256 totalPenalties;
    uint256 openPositions;
    uint256 createdAt;
}

struct LadderAccountView {
    uint256 balance; // principal
    uint256 boosted;
    uint256 earned; // live accrued rewards
    uint256 payableNow; // min(earned, rewardPot)
    uint256 positionCount;
}

/// @notice What closing a position now would do.
struct LadderExitPreview {
    bool matured;
    uint256 timeLeft;
    uint256 penalty;
    uint256 principalOut;
    uint256 rewardsPayable; // paid by withdraw/earlyExit, kept owed by emergencyWithdraw
}

struct LadderConfigView {
    uint256 minLockDuration;
    uint256 maxLockDuration;
    uint256 minBoostBps;
    uint256 maxBoostBps;
    uint256 minStake;
    uint256 minBoost;
    uint256 maxEarlyExitPenaltyBps;
    uint256 livePoolsFlatPenaltyBps;
    uint256 maxPositions;
    uint256 rewardsDuration;
    address escrow;
}

error LadderAlreadyInitialized();
error LadderNoSuchPool(uint256 poolId);
error LadderZeroAddress();
error LadderLockTooShort(uint256 duration);
error LadderLockTooLong(uint256 duration);
error LadderTooManyPositions(address account);
/// @notice Every position needs at least 1,000e18 (the dust floor).
error LadderStakeBelowMinimum(uint256 amount);
error LadderNotYourPosition(uint256 positionId);
error LadderStillLocked(uint256 positionId, uint64 lockEnd);
/// @notice The lock has ended: withdraw for free instead of exiting early.
error LadderUseWithdraw(uint256 positionId);
error LadderNotDistributor(uint256 poolId, address caller);
/// @notice The new rate would promise more than the pot can back.
error LadderRewardTooHigh(uint256 rewardRate, uint256 maxRate);
error LadderZeroAmount();
error LadderNothingToSweep();

/// @notice Events of the ladder module.
interface ILadderEvents {
    event LadderPoolCreated(uint256 indexed poolId, address indexed distributor, LadderExitRule exitRule);
    event LadderDistributorSet(uint256 indexed poolId, address indexed oldDistributor, address indexed newDistributor);
    event LadderStaked(
        uint256 indexed poolId,
        address indexed user,
        uint256 indexed positionId,
        uint256 amount,
        uint256 duration,
        uint256 boosted
    );
    event LadderWithdrawn(
        uint256 indexed poolId, address indexed user, uint256 indexed positionId, uint256 amount, uint256 penalty
    );
    event LadderEmergencyWithdrawn(
        uint256 indexed poolId, address indexed user, uint256 indexed positionId, uint256 amount, uint256 penalty
    );
    /// @dev `stillOwed` is what the pot could not cover (0 normally); it stays
    ///      owed and is paid once the pot is topped up.
    event LadderRewardPaid(uint256 indexed poolId, address indexed user, uint256 reward, uint256 stillOwed);
    event LadderFunded(uint256 indexed poolId, address indexed funder, uint256 amount);
    event LadderRewardAdded(uint256 indexed poolId, uint256 reward, uint256 rewardRate, uint256 periodFinish);
    event LadderStrandedSwept(address indexed to, uint256 amount);
}

/**
 * @title LibSendLadder
 * @notice State and reward engine of the ladder module: the original *         LighthouseLadder (a Synthetix StakingRewards fork with a lock
 *         ladder), one record per pool instead of one contract per pool.
 *         Every pool stakes SEND and pays SEND (the diamond's only token;
 *         the source took any ERC-20 as long as stake and reward matched).
 * @dev    Ported from the original `LighthouseLadder`. FIX (explainer "the solvency rule
 *         needs this contract's own balance"): the source capped every reward
 *         at `rewardsToken.balanceOf(this) − _totalSupply` (:239-242). In a
 *         diamond that balance is shared by every SEND pool and by anything
 *         else sent to the escrow, so one pool's "surplus" would include
 *         another pool's principal: the C1 bug class. Each pool keeps an
 *         explicit `rewardPot` instead (funded + penalties − paid), and
 *         `held` tracks what all pools hold in the escrow.
 */
library LibSendLadder {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.ladder")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x731514ac2ff979a0f5ba321a3bcdfa8acd2d82178f5410168345b071f2a93300;

    bytes32 internal constant MODULE = "farms.ladder";

    // the original `LighthouseLadder`
    uint256 internal constant MIN_LOCK_DURATION = 7 days;
    uint256 internal constant MAX_LOCK_DURATION = 4 * 365 days;
    uint256 internal constant MIN_BOOST_BPS = 4_000; // 0.4x at 7 days
    uint256 internal constant MAX_BOOST_BPS = 40_000; // 4.0x at 4 years
    uint256 internal constant BPS = 10_000;
    uint256 internal constant MIN_STAKE = 1_000e18; // source 100e18, x10 for $SEND's supply
    uint256 internal constant MIN_BOOST = (MIN_STAKE * MIN_BOOST_BPS) / BPS;
    uint256 internal constant MAX_EARLY_EXIT_PENALTY_BPS = 7_500;
    uint256 internal constant PENALTY_SCALE = 1e18;
    uint256 internal constant MAX_PENALTY_RATIO = (PENALTY_SCALE * MAX_EARLY_EXIT_PENALTY_BPS) / BPS;
    uint256 internal constant MAX_POSITIONS = 20;
    uint256 internal constant REWARDS_DURATION = 60 days;
    /// @dev The deployed pools' flat exit (docs/LADDER_EXIT_75_REDEPLOY.md:21-34, :52-59).
    uint256 internal constant LIVE_FLAT_PENALTY_BPS = 2_500;

    struct Pool {
        address distributor;
        LadderExitRule exitRule;
        uint256 periodFinish;
        uint256 rewardRate;
        uint256 lastUpdateTime;
        uint256 rewardPerTokenStored;
        uint256 rewardsEmitted;
        uint256 rewardsPaid;
        uint256 totalSupply;
        uint256 totalBoosted;
        uint256 rewardPot;
        uint256 totalFunded;
        uint256 totalPenalties;
        uint256 openPositions;
        uint256 createdAt;
    }

    struct Account {
        uint256 balance;
        uint256 boosted;
        uint256 rewardPerTokenPaid;
        uint256 rewards;
        uint256[] ids;
    }

    struct Position {
        uint256 poolId;
        address owner;
        uint64 startedAt;
        uint64 lockEnd;
        uint256 amount;
        uint256 boosted;
    }

    /// @custom:storage-location erc7201:send.farms.ladder
    struct Storage {
        bool initialized;
        uint256 poolCount;
        mapping(uint256 => Pool) pools;
        mapping(uint256 => mapping(address => Account)) accounts;
        uint256 positionCount; // ids issued; positions[id] is deleted on close
        mapping(uint256 => Position) positions;
        mapping(uint256 => uint256) idIndex; // position id => index in its account's ids
        uint256 held; // SEND principal + pots of all pools, in the escrow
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

    function pool(uint256 poolId) internal view returns (Pool storage p) {
        Storage storage st = s();
        if (poolId == 0 || poolId > st.poolCount) revert LadderNoSuchPool(poolId);
        p = st.pools[poolId];
    }

    // ---------------------------------------------------------------
    // reward engine (Synthetix, boosted)
    // ---------------------------------------------------------------

    /// @dev Ported from the original `LighthouseLadder`.
    function lastTimeRewardApplicable(Pool storage p) internal view returns (uint256) {
        return block.timestamp < p.periodFinish ? block.timestamp : p.periodFinish;
    }

    /// @dev Ported from the original `LighthouseLadder`: boosted weight is the
    ///      divisor, and below MIN_BOOST of weight the interval is not
    ///      converted (its emission stays in the pot).
    function rewardPerToken(Pool storage p) internal view returns (uint256) {
        if (p.totalBoosted < MIN_BOOST) return p.rewardPerTokenStored;
        return p.rewardPerTokenStored
            + ((lastTimeRewardApplicable(p) - p.lastUpdateTime) * p.rewardRate * 1e18) / p.totalBoosted;
    }

    /// @dev Ported from the original `LighthouseLadder`: boosted weight is the multiplier.
    function earned(Pool storage p, Account storage a) internal view returns (uint256) {
        return (a.boosted * (rewardPerToken(p) - a.rewardPerTokenPaid)) / 1e18 + a.rewards;
    }

    /// @dev Ported from the original `LighthouseLadder` (AUDIT C2, live window included).
    function rewardsOutstanding(Pool storage p) internal view returns (uint256) {
        uint256 emitted = p.rewardsEmitted + ((rewardPerToken(p) - p.rewardPerTokenStored) * p.totalBoosted) / 1e18;
        return emitted > p.rewardsPaid ? emitted - p.rewardsPaid : 0;
    }

    /// @dev Ported from the original `LighthouseLadder`, with the pot as the surplus.
    function fundableBudget(Pool storage p) internal view returns (uint256) {
        uint256 owed = rewardsOutstanding(p);
        return p.rewardPot > owed ? p.rewardPot - owed : 0;
    }

    /// @notice Checkpoints the pool and, unless `account` is 0, the account.
    /// @dev Ported from the original `LighthouseLadder` (`updateReward`).
    function update(uint256 poolId, address account) internal returns (Pool storage p) {
        p = pool(poolId);
        uint256 rpt = rewardPerToken(p);
        p.rewardsEmitted += ((rpt - p.rewardPerTokenStored) * p.totalBoosted) / 1e18;
        p.rewardPerTokenStored = rpt;
        p.lastUpdateTime = lastTimeRewardApplicable(p);
        if (account != address(0)) {
            Account storage a = s().accounts[poolId][account];
            a.rewards = earned(p, a);
            a.rewardPerTokenPaid = rpt;
        }
    }

    /// @notice Boost in bps for a lock of `duration`: 0.4x at 7 days to 4.0x
    ///         at 4 years, linear in between.
    /// @dev Ported from the original `LighthouseLadder`.
    function boostFor(uint256 duration) internal pure returns (uint256) {
        if (duration <= MIN_LOCK_DURATION) return MIN_BOOST_BPS;
        if (duration >= MAX_LOCK_DURATION) return MAX_BOOST_BPS;
        return MIN_BOOST_BPS
            + ((duration - MIN_LOCK_DURATION) * (MAX_BOOST_BPS - MIN_BOOST_BPS)) / (MAX_LOCK_DURATION - MIN_LOCK_DURATION);
    }

    /// @notice What leaving now costs a position of `amount` locked until `lockEnd`.
    /// @dev SCHEDULE is ported from the original `LighthouseLadder`:
    ///      amount × min(timeLeft / 4 years, 75%), the ratio floored at 1e18
    ///      first. FLAT_25 is the deployed pools' flat 25% before the lock ends.
    function penaltyFor(Pool storage p, uint256 amount, uint64 lockEnd) internal view returns (uint256) {
        if (block.timestamp >= lockEnd) return 0;
        if (p.exitRule == LadderExitRule.FLAT_25) return (amount * LIVE_FLAT_PENALTY_BPS) / BPS;
        uint256 timeLeft = lockEnd - block.timestamp;
        if (timeLeft > MAX_LOCK_DURATION) timeLeft = MAX_LOCK_DURATION;
        uint256 ratio = (timeLeft * PENALTY_SCALE) / MAX_LOCK_DURATION;
        if (ratio > MAX_PENALTY_RATIO) ratio = MAX_PENALTY_RATIO;
        return (amount * ratio) / PENALTY_SCALE;
    }

    /// @notice Pays `account` what it is owed, at most the pool's pot; the
    ///         rest stays owed for a later top-up. An empty pot pays 0 and the
    ///         event says how much is still owed.
    /// @dev Ported from the original `LighthouseLadder`.
    function payRewards(uint256 poolId, Pool storage p, address account) internal returns (uint256 paid) {
        Account storage a = s().accounts[poolId][account];
        uint256 owed = a.rewards;
        if (owed == 0) return 0;
        paid = owed < p.rewardPot ? owed : p.rewardPot;
        if (paid != 0) {
            a.rewards = owed - paid;
            p.rewardsPaid += paid;
            p.rewardPot -= paid;
            s().held -= paid;
            LibLedger.move(escrow(), account, LibLedger.SEND, paid);
        }
        emit ILadderEvents.LadderRewardPaid(poolId, account, paid, owed - paid);
    }

    /// @notice The one close path: deletes the position and floors every
    ///         decrement so a desynchronised record can never block principal.
    /// @dev Ported from the original `LighthouseLadder`.
    function close(uint256 positionId, Position memory pos) internal {
        Storage storage st = s();
        Account storage a = st.accounts[pos.poolId][pos.owner];
        uint256 idx = st.idIndex[positionId];
        uint256 last = a.ids[a.ids.length - 1];
        a.ids[idx] = last;
        st.idIndex[last] = idx;
        a.ids.pop();
        delete st.idIndex[positionId];
        delete st.positions[positionId];

        Pool storage p = st.pools[pos.poolId];
        p.openPositions -= 1;
        uint256 amt = pos.amount > a.balance ? a.balance : pos.amount;
        a.balance -= amt;
        p.totalSupply -= amt > p.totalSupply ? p.totalSupply : amt;
        uint256 b = pos.boosted > a.boosted ? a.boosted : pos.boosted;
        a.boosted -= b;
        p.totalBoosted -= b > p.totalBoosted ? p.totalBoosted : b;
    }

    /// @notice A position owned by the caller, or a revert.
    /// @dev Ported from the original `LighthouseLadder`.
    function owned(uint256 positionId) internal view returns (Position memory pos) {
        pos = s().positions[positionId];
        if (pos.owner != msg.sender || pos.amount == 0) revert LadderNotYourPosition(positionId);
    }

    function positionView(uint256 positionId) internal view returns (LadderPosition memory v) {
        Position storage pos = s().positions[positionId];
        v.id = pos.owner == address(0) ? 0 : positionId;
        v.poolId = pos.poolId;
        v.owner = pos.owner;
        v.startedAt = pos.startedAt;
        v.lockEnd = pos.lockEnd;
        v.amount = pos.amount;
        v.boosted = pos.boosted;
    }
}
