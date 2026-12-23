// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendFarm,
    ITgFarmEvents,
    FarmNoSuchFarm,
    FarmNotLp,
    FarmTooMany,
    FarmAllocationTooHigh,
    FarmNotifyTooSmall,
    FarmDurationOutOfRange,
    FarmNotifyCooldown,
    FarmRateTooHigh,
    FarmRewardTooHigh,
    FarmPeriodActive,
    FarmNothingToReclaim,
    FarmMinStakeOutOfRange
} from "./libraries/LibSendFarm.sol";

/**
 * @title FarmAdminFacet
 * @notice The owner's side of LP farming: register farms (each is also a
 *         gauge), set their allocation points, open and close them, fund
 *         reward periods and send unowed SEND back to the treasury.
 * @dev    Ported from the original `LPFarming`. The 24 h / 48 h
 *         timelocks on the rewards duration and the treasury are dropped
 *         (the treasury is LibGuard's), and so is `recoverERC20`, which in a
 *         diamond could pull any module's tokens. Every change that moves a
 *         share brings all farms up to date first.
 */
contract FarmAdminFacet is Guarded {
    bytes32 private constant MODULE = LibSendFarm.MODULE;

    /// @notice Registers ledger LP id `lpId` as a new farm (and gauge) with
    ///         `allocPoints` of the stream's fallback allocation. The same LP
    ///         may back several farms: the world has one AMM pool (SEND/ETH).
    function farmAdd(uint256 lpId, uint256 allocPoints) external onlyOwner returns (uint256 farmId) {
        if (LibLedger.kindOf(lpId) != LibLedger.KIND_LP) revert FarmNotLp(lpId);
        _checkPoints(allocPoints);
        LibSendFarm.Storage storage st = LibSendFarm.s();
        if (st.farmCount >= LibSendFarm.MAX_FARMS) revert FarmTooMany();
        LibSendFarm.accrueAll(st);
        farmId = ++st.farmCount;
        LibSendFarm.Farm storage f = st.farms[farmId];
        f.lpId = lpId;
        f.allocPoints = allocPoints;
        f.active = true;
        f.lastUpdate = uint64(block.timestamp);
        st.farmsOfLp[lpId].push(farmId);
        st.totalAllocPoints += allocPoints;
        emit ITgFarmEvents.FarmAdded(farmId, lpId, allocPoints);
    }

    /// @notice A farm's share of the stream when no gauge vote applies.
    function farmSetAllocation(uint256 farmId, uint256 allocPoints) external onlyOwner {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        _checkPoints(allocPoints);
        LibSendFarm.accrueAll(st);
        if (f.active) st.totalAllocPoints = st.totalAllocPoints - f.allocPoints + allocPoints;
        f.allocPoints = allocPoints;
        emit ITgFarmEvents.FarmAllocationSet(farmId, allocPoints);
    }

    /// @notice Opens or closes a farm to new stakes and gauge votes. A closed
    ///         farm drops out of the allocation; votes it already got still
    ///         pay it for their epoch. Stakers can always leave.
    function farmSetActive(uint256 farmId, bool active) external onlyOwner {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Farm storage f = _farm(st, farmId);
        if (f.active == active) return;
        LibSendFarm.accrueAll(st);
        f.active = active;
        if (active) st.totalAllocPoints += f.allocPoints;
        else st.totalAllocPoints -= f.allocPoints;
        emit ITgFarmEvents.FarmActiveSet(farmId, active);
    }

    /// @notice Funds a reward period: `amount` SEND (at least 10,000) from the
    ///         owner plus what is left of the current period, streamed evenly
    ///         over `duration` (the set rewards duration, 7 days at launch).
    /// @dev Ported from the original `LPFarming` (notifyRewardAmount): 24 h
    ///      cooldown, ≤ 10 SEND/s, the reserve must cover the whole period.
    function farmNotifyReward(uint256 amount, uint256 duration) external onlyOwner nonReentrant(MODULE) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        if (amount < LibSendFarm.MIN_NOTIFY_AMOUNT) revert FarmNotifyTooSmall(amount, LibSendFarm.MIN_NOTIFY_AMOUNT);
        if (duration < LibSendFarm.MIN_REWARDS_DURATION || duration > LibSendFarm.MAX_REWARDS_DURATION) {
            revert FarmDurationOutOfRange(duration);
        }
        uint256 last = st.lastNotifyTime;
        if (last != 0 && block.timestamp < last + LibSendFarm.NOTIFY_COOLDOWN) {
            revert FarmNotifyCooldown(last + LibSendFarm.NOTIFY_COOLDOWN);
        }
        if (st.rewardsDuration != 0 && duration != st.rewardsDuration) revert FarmDurationOutOfRange(duration);
        LibSendFarm.accrueAll(st);

        LibLedger.move(msg.sender, LibSendFarm.escrow(), LibLedger.SEND, amount);
        st.rewardReserve += amount;
        st.totalFunded += amount;
        uint256 budget = amount;
        if (block.timestamp < st.periodFinish) budget += (st.periodFinish - block.timestamp) * st.rewardRate;
        uint256 rate = budget / duration; // the residue stays in the reserve, reclaimable
        if (rate > LibSendFarm.MAX_REWARD_RATE) revert FarmRateTooHigh(rate, LibSendFarm.MAX_REWARD_RATE);
        uint256 free = st.rewardReserve - LibSendFarm.owed(st);
        if (rate * duration > free) revert FarmRewardTooHigh(rate * duration, free);

        st.rewardRate = rate;
        st.rewardsDuration = duration;
        st.periodFinish = block.timestamp + duration;
        st.lastNotifyTime = block.timestamp;
        emit ITgFarmEvents.FarmRewardAdded(amount, duration, rate, block.timestamp + duration);
    }

    /// @notice Sets the smallest stake, 1 to 1,000 LP (MIN_STAKE, the default; 0 restores it). The testnet
    ///         lowers it: at its pool price 1,000 LP costs tens of millions of SEND against a 10,000,000-a-day
    ///         faucet. Stakes already in are untouched.
    function farmSetMinStake(uint256 minimum) external onlyOwner {
        if (minimum > LibSendFarm.MIN_STAKE) revert FarmMinStakeOutOfRange(minimum);
        LibSendFarm.s().minStakeSet = minimum;
        emit ITgFarmEvents.FarmMinStakeSet(minimum == 0 ? LibSendFarm.MIN_STAKE : minimum);
    }

    /// @notice Sets the reward period length (1 to 90 days) between periods.
    /// @dev Ported from the original `LPFarming`, without the 24 h timelock.
    function farmSetRewardsDuration(uint256 duration) external onlyOwner {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        if (block.timestamp < st.periodFinish) revert FarmPeriodActive(st.periodFinish);
        if (duration < LibSendFarm.MIN_REWARDS_DURATION || duration > LibSendFarm.MAX_REWARDS_DURATION) {
            revert FarmDurationOutOfRange(duration);
        }
        st.rewardsDuration = duration;
        emit ITgFarmEvents.FarmRewardsDurationSet(duration);
    }

    /// @notice Sends the SEND in the reserve that nobody is owed and the
    ///         running period will not stream to the treasury: forfeits,
    ///         emission into empty farms, unvoted shares, rounding residue.
    /// @dev Ported from the original `LPFarming` (reclaimForfeitedRewards),
    ///      widened to everything unowed, so nothing is stranded.
    function farmReclaim() external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.accrueAll(st);
        uint256 future = block.timestamp < st.periodFinish ? (st.periodFinish - block.timestamp) * st.rewardRate : 0;
        uint256 locked = LibSendFarm.owed(st) + future;
        if (st.rewardReserve <= locked) revert FarmNothingToReclaim();
        amount = st.rewardReserve - locked;
        st.rewardReserve -= amount;
        st.totalReclaimed += amount;
        address to = LibGuard.treasury();
        LibLedger.move(LibSendFarm.escrow(), to, LibLedger.SEND, amount);
        emit ITgFarmEvents.FarmReclaimed(to, amount);
    }

    function _checkPoints(uint256 allocPoints) private pure {
        if (allocPoints > LibSendFarm.MAX_ALLOC_POINTS) {
            revert FarmAllocationTooHigh(allocPoints, LibSendFarm.MAX_ALLOC_POINTS);
        }
    }

    function _farm(LibSendFarm.Storage storage st, uint256 farmId) private view returns (LibSendFarm.Farm storage f) {
        if (farmId == 0 || farmId > st.farmCount) revert FarmNoSuchFarm(farmId);
        f = st.farms[farmId];
    }
}
