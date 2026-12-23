// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @title veSEND voting power (SEND locked in the staking module)
/// @notice Served by the StakingFacet. Gauges, bribes, grants and meme
///         bounties read it with an external self-call
///         (`IVotingPower(address(this))`), so they never depend on the
///         staking module's storage layout.
interface IVotingPower {
    /// @notice `account`'s voting power now.
    function stakeVotingPower(address account) external view returns (uint256);

    /// @notice `account`'s voting power at `timestamp` (≤ now), for votes that
    ///         snapshot power when they open.
    function stakeVotingPowerAt(address account, uint256 timestamp) external view returns (uint256);

    /// @notice Sum of every account's voting power now.
    function stakeTotalVotingPower() external view returns (uint256);

    /// @notice Sum of every account's voting power at `timestamp` (≤ now): the
    ///         denominator for anything that also reads `stakeVotingPowerAt`
    ///         at that moment, so shares of one snapshot add up to at most 100%.
    function stakeTotalVotingPowerAt(uint256 timestamp) external view returns (uint256);
}
