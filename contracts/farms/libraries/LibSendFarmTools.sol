// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice A ladder lock that has already ended can't be extended (withdraw it, then stake again: that is free).
error FarmToolsLockEnded(uint256 positionId, uint64 lockEnd);
/// @notice An extension must end later than the lock does now.
error FarmToolsLockNotLater(uint256 newLockEnd, uint64 lockEnd);
/// @notice An extension may never lower the position's reward weight.
error FarmToolsBoostWouldDrop(uint256 boosted, uint256 newBoosted);

/// @notice What extending a ladder position would do now, for the game UI.
struct FarmToolsRelockView {
    bool allowed; // the extension passes every check below
    uint64 lockEnd; // the position's end now
    uint64 newLockEnd; // now + duration
    uint256 boosted; // its reward weight now
    uint256 newBoosted; // amount x boostFor(duration)
    uint256 penaltyNow; // what leaving early costs now
    uint256 penaltyAfter; // what leaving early would cost right after extending
}

/// @notice What funding the staking pot over four years would do now.
struct FarmToolsStakeFundView {
    uint256 potAfter; // funded, not yet emitted, after `amount`
    uint256 rate; // SEND per second the pot would then pay: potAfter / 4 years, at most the staking cap
    uint256 rateNow;
    uint256 runsFor; // seconds the pot lasts at `rate` while anyone is locked
}

/// @notice Events of the farmTools module (the staking and AMM moves it makes also emit those modules' events).
interface IFarmToolsEvents {
    event LadderLockExtended(
        uint256 indexed poolId,
        address indexed user,
        uint256 indexed positionId,
        uint64 oldLockEnd,
        uint64 newLockEnd,
        uint256 oldBoosted,
        uint256 newBoosted
    );
    event StakeFundedOverFourYears(address indexed funder, uint256 amount, uint256 pot, uint256 rewardRate);
}

/**
 * @title LibSendFarmTools
 * @notice Constants of the farmTools module: Send Farms moves that came upstream after the first port and are cut
 *         into a running world as one optional module, acting on the ladder, staking and AMM modules' own storage
 *         under those modules' own locks and pause switches (the way the Frontier's restaking acts on staking).
 * @dev    It keeps no storage of its own. Its pause key `farms.farmTools` stops all three tools at once.
 */
library LibSendFarmTools {
    bytes32 internal constant MODULE = "farms.farmTools";
    /// @dev Upstream's staking release (branch of 2026-10-18): the reward pot is paid out over four years, the
    ///      rate being (new funds + what is left) / 4 years, set only when the pot is funded.
    uint256 internal constant STAKE_FUND_DURATION = 4 * 365 days;
}
