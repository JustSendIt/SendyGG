// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {Guarded} from "../libraries/Guarded.sol";

/// @dev Test-only stand-in for the StakingFacet's voting power, so
///      modules that read veSEND (gauges, bribes, revenue, grants, bounties)
///      can be tested without the staking module. Never cut into a real
///      diamond: its selectors are StakingFacet's.
library LibMockVotingPower {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.mock.votingpower")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x32abe3d6fbb66cce53a9145407dc4e05b3cf1631657bf5bf9e8989d138f38f00;

    /// @custom:storage-location erc7201:send.mock.votingpower
    struct Storage {
        mapping(address => uint256) power;
        uint256 total;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}

contract MockVotingPowerFacet is IVotingPower, Guarded {
    function mockSetVotingPower(address account, uint256 power) external onlyOwner {
        LibMockVotingPower.Storage storage st = LibMockVotingPower.s();
        st.total = st.total - st.power[account] + power;
        st.power[account] = power;
    }

    function stakeVotingPower(address account) external view returns (uint256) {
        return LibMockVotingPower.s().power[account];
    }

    /// @dev The mock has no history: it answers with the current power.
    function stakeVotingPowerAt(address account, uint256) external view returns (uint256) {
        return LibMockVotingPower.s().power[account];
    }

    function stakeTotalVotingPower() external view returns (uint256) {
        return LibMockVotingPower.s().total;
    }

    /// @dev No history here either: the current total.
    function stakeTotalVotingPowerAt(uint256) external view returns (uint256) {
        return LibMockVotingPower.s().total;
    }
}
