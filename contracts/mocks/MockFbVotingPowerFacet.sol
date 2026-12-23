// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {Guarded} from "../libraries/Guarded.sol";

/// @dev Test-only veSEND voting power WITH history, for the revenue tests
///      that need `stakeVotingPowerAt` to answer for the past (a holder who
///      unstakes after a snapshot still had power at it). MockVotingPowerFacet
///      answers every timestamp with the current power, so it cannot show
///      that. Never cut into a real diamond: its selectors are StakingFacet's.
library LibMockTbVotingPower {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.mock.tb.votingpower")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x8c19bc761ec6fe74ce3eabfc5a46adfff34a5d45bb26276aa99585cd948e2d00;

    struct Checkpoint {
        uint256 timestamp;
        uint256 power;
    }

    /// @custom:storage-location erc7201:send.mock.tb.votingpower
    struct Storage {
        mapping(address => Checkpoint[]) history;
        uint256 total;
        Checkpoint[] totals;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function current(address account) internal view returns (uint256) {
        Checkpoint[] storage h = s().history[account];
        return h.length == 0 ? 0 : h[h.length - 1].power;
    }
}

contract MockFbVotingPowerFacet is IVotingPower, Guarded {
    /// @dev Records `account`'s power from now on (same-second writes overwrite).
    function mockTbSetVotingPower(address account, uint256 power) external onlyOwner {
        LibMockTbVotingPower.Storage storage st = LibMockTbVotingPower.s();
        st.total = st.total - LibMockTbVotingPower.current(account) + power;
        LibMockTbVotingPower.Checkpoint[] storage h = st.history[account];
        if (h.length != 0 && h[h.length - 1].timestamp == block.timestamp) h[h.length - 1].power = power;
        else h.push(LibMockTbVotingPower.Checkpoint(block.timestamp, power));
        LibMockTbVotingPower.Checkpoint[] storage t = st.totals;
        if (t.length != 0 && t[t.length - 1].timestamp == block.timestamp) t[t.length - 1].power = st.total;
        else t.push(LibMockTbVotingPower.Checkpoint(block.timestamp, st.total));
    }

    function stakeVotingPower(address account) external view returns (uint256) {
        return LibMockTbVotingPower.current(account);
    }

    /// @dev Power of the latest checkpoint at or before `timestamp`.
    function stakeVotingPowerAt(address account, uint256 timestamp) external view returns (uint256) {
        LibMockTbVotingPower.Checkpoint[] storage h = LibMockTbVotingPower.s().history[account];
        for (uint256 i = h.length; i > 0; --i) {
            if (h[i - 1].timestamp <= timestamp) return h[i - 1].power;
        }
        return 0;
    }

    function stakeTotalVotingPower() external view returns (uint256) {
        return LibMockTbVotingPower.s().total;
    }

    /// @dev Total of the latest checkpoint at or before `timestamp`.
    function stakeTotalVotingPowerAt(uint256 timestamp) external view returns (uint256) {
        LibMockTbVotingPower.Checkpoint[] storage t = LibMockTbVotingPower.s().totals;
        for (uint256 i = t.length; i > 0; --i) {
            if (t[i - 1].timestamp <= timestamp) return t[i - 1].power;
        }
        return 0;
    }
}
