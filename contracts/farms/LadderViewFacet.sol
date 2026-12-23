// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {
    LibSendLadder,
    LadderPosition,
    LadderPoolView,
    LadderAccountView,
    LadderExitPreview,
    LadderConfigView,
    LadderNoSuchPool
} from "./libraries/LibSendLadder.sol";

/**
 * @title LadderViewFacet
 * @notice Read side of the ladder module for the game UI: pools with their
 *         live reward numbers, positions by id and by account, what an
 *         account has earned and can be paid now, exit previews, the ladder
 *         itself (`ladderBoostFor`) and the module constants.
 * @dev    Ported from the original `LighthouseLadder` (totalSupply, balanceOf,
 *         totalBoosted, boostedBalanceOf, rewardSurplus, rewardsOutstanding,
 *         fundableBudget, lastTimeRewardApplicable, rewardPerToken, earned,
 *         getRewardForDuration, boostFor, positionsOf) and :378-390 (penaltyFor).
 */
contract LadderViewFacet {
    function ladderPoolCount() external view returns (uint256) {
        return LibSendLadder.s().poolCount;
    }

    function ladderPool(uint256 poolId) public view returns (LadderPoolView memory v) {
        LibSendLadder.Pool storage p = LibSendLadder.pool(poolId);
        v.id = poolId;
        v.distributor = p.distributor;
        v.exitRule = p.exitRule;
        v.periodFinish = p.periodFinish;
        v.rewardRate = p.rewardRate;
        v.rewardsDuration = LibSendLadder.REWARDS_DURATION;
        v.lastUpdateTime = p.lastUpdateTime;
        v.rewardPerToken = LibSendLadder.rewardPerToken(p);
        v.rewardsEmitted = p.rewardsEmitted;
        v.rewardsPaid = p.rewardsPaid;
        v.totalSupply = p.totalSupply;
        v.totalBoosted = p.totalBoosted;
        v.rewardPot = p.rewardPot;
        v.rewardsOutstanding = LibSendLadder.rewardsOutstanding(p);
        v.fundableBudget = LibSendLadder.fundableBudget(p);
        v.rewardForDuration = p.rewardRate * LibSendLadder.REWARDS_DURATION;
        v.totalFunded = p.totalFunded;
        v.totalPenalties = p.totalPenalties;
        v.openPositions = p.openPositions;
        v.createdAt = p.createdAt;
    }

    /// @notice The pool at index `i` (0-based), i.e. pool id `i + 1`.
    function ladderPoolAt(uint256 i) external view returns (LadderPoolView memory) {
        if (i >= LibSendLadder.s().poolCount) revert LadderNoSuchPool(i + 1);
        return ladderPool(i + 1);
    }

    /// @notice Position ids issued so far (closed ones read back as id 0).
    function ladderPositionCount() external view returns (uint256) {
        return LibSendLadder.s().positionCount;
    }

    /// @notice An open position; a closed or unknown one returns id 0.
    function ladderPosition(uint256 positionId) external view returns (LadderPosition memory) {
        return LibSendLadder.positionView(positionId);
    }

    function ladderPositionsOf(uint256 poolId, address account) external view returns (uint256[] memory) {
        return LibSendLadder.s().accounts[poolId][account].ids;
    }

    function ladderPositionDetailsOf(uint256 poolId, address account)
        external
        view
        returns (LadderPosition[] memory positions)
    {
        uint256[] storage ids = LibSendLadder.s().accounts[poolId][account].ids;
        positions = new LadderPosition[](ids.length);
        for (uint256 i = 0; i < ids.length; ++i) {
            positions[i] = LibSendLadder.positionView(ids[i]);
        }
    }

    function ladderAccount(uint256 poolId, address account) external view returns (LadderAccountView memory v) {
        LibSendLadder.Pool storage p = LibSendLadder.pool(poolId);
        LibSendLadder.Account storage a = LibSendLadder.s().accounts[poolId][account];
        v.balance = a.balance;
        v.boosted = a.boosted;
        v.earned = LibSendLadder.earned(p, a);
        v.payableNow = v.earned < p.rewardPot ? v.earned : p.rewardPot;
        v.positionCount = a.ids.length;
    }

    function ladderEarned(uint256 poolId, address account) external view returns (uint256) {
        LibSendLadder.Pool storage p = LibSendLadder.pool(poolId);
        return LibSendLadder.earned(p, LibSendLadder.s().accounts[poolId][account]);
    }

    function ladderRewardPerToken(uint256 poolId) external view returns (uint256) {
        return LibSendLadder.rewardPerToken(LibSendLadder.pool(poolId));
    }

    function ladderLastTimeRewardApplicable(uint256 poolId) external view returns (uint256) {
        return LibSendLadder.lastTimeRewardApplicable(LibSendLadder.pool(poolId));
    }

    /// @notice Boost in bps for a lock of `duration` (4,000 to 40,000).
    function ladderBoostFor(uint256 duration) external pure returns (uint256) {
        return LibSendLadder.boostFor(duration);
    }

    /// @notice What leaving pool `poolId` now would cost `amount` locked until `lockEnd`.
    function ladderPenaltyFor(uint256 poolId, uint256 amount, uint64 lockEnd) external view returns (uint256) {
        return LibSendLadder.penaltyFor(LibSendLadder.pool(poolId), amount, lockEnd);
    }

    /// @notice What closing `positionId` now would pay its owner.
    function ladderExitPreview(uint256 positionId) external view returns (LadderExitPreview memory v) {
        LibSendLadder.Position storage pos = LibSendLadder.s().positions[positionId];
        if (pos.owner == address(0)) return v;
        LibSendLadder.Pool storage p = LibSendLadder.s().pools[pos.poolId];
        v.matured = block.timestamp >= pos.lockEnd;
        v.timeLeft = v.matured ? 0 : pos.lockEnd - block.timestamp;
        v.penalty = LibSendLadder.penaltyFor(p, pos.amount, pos.lockEnd);
        v.principalOut = pos.amount - v.penalty;
        uint256 owed = LibSendLadder.earned(p, LibSendLadder.s().accounts[pos.poolId][pos.owner]);
        v.rewardsPayable = owed < p.rewardPot ? owed : p.rewardPot;
    }

    /// @notice SEND principal and pots of all pools, as held in the escrow.
    function ladderHeld() external view returns (uint256) {
        return LibSendLadder.s().held;
    }

    function ladderConfig() external pure returns (LadderConfigView memory c) {
        c.minLockDuration = LibSendLadder.MIN_LOCK_DURATION;
        c.maxLockDuration = LibSendLadder.MAX_LOCK_DURATION;
        c.minBoostBps = LibSendLadder.MIN_BOOST_BPS;
        c.maxBoostBps = LibSendLadder.MAX_BOOST_BPS;
        c.minStake = LibSendLadder.MIN_STAKE;
        c.minBoost = LibSendLadder.MIN_BOOST;
        c.maxEarlyExitPenaltyBps = LibSendLadder.MAX_EARLY_EXIT_PENALTY_BPS;
        c.livePoolsFlatPenaltyBps = LibSendLadder.LIVE_FLAT_PENALTY_BPS;
        c.maxPositions = LibSendLadder.MAX_POSITIONS;
        c.rewardsDuration = LibSendLadder.REWARDS_DURATION;
        c.escrow = LibSendLadder.escrow();
    }
}
