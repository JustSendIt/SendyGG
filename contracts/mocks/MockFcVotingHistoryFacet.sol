// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {Guarded} from "../libraries/Guarded.sol";

/// @dev Test-only storage of MockFcVotingHistoryFacet.
library LibMockTcVotingHistory {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.mock.votinghistory")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x5bd1f9139775495a9de2c1e8723288ad03f6016ad080dd782575af23bde18e00;

    struct Checkpoint {
        uint256 timestamp;
        uint256 power;
    }

    /// @custom:storage-location erc7201:send.mock.votinghistory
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
}

/// @dev Test-only veSEND with history, so tests can tell a snapshot reading
///      from a live one (MockVotingPowerFacet answers both with the current
///      power). Never cut into a real diamond: its selectors are StakingFacet's.
contract MockFcVotingHistoryFacet is IVotingPower, Guarded {
    /// @dev Records `power` for `account` from now on.
    function mockTcSetPower(address account, uint256 power) external onlyOwner {
        LibMockTcVotingHistory.Storage storage st = LibMockTcVotingHistory.s();
        st.total = st.total - _latest(account) + power;
        st.history[account].push(LibMockTcVotingHistory.Checkpoint(block.timestamp, power));
        st.totals.push(LibMockTcVotingHistory.Checkpoint(block.timestamp, st.total));
    }

    function stakeVotingPower(address account) external view returns (uint256) {
        return _latest(account);
    }

    function stakeVotingPowerAt(address account, uint256 timestamp) external view returns (uint256 power) {
        LibMockTcVotingHistory.Checkpoint[] storage h = LibMockTcVotingHistory.s().history[account];
        for (uint256 i = h.length; i > 0; --i) {
            if (h[i - 1].timestamp <= timestamp) return h[i - 1].power;
        }
    }

    function stakeTotalVotingPower() external view returns (uint256) {
        return LibMockTcVotingHistory.s().total;
    }

    function stakeTotalVotingPowerAt(uint256 timestamp) external view returns (uint256 power) {
        LibMockTcVotingHistory.Checkpoint[] storage t = LibMockTcVotingHistory.s().totals;
        for (uint256 i = t.length; i > 0; --i) {
            if (t[i - 1].timestamp <= timestamp) return t[i - 1].power;
        }
    }

    function _latest(address account) private view returns (uint256) {
        LibMockTcVotingHistory.Checkpoint[] storage h = LibMockTcVotingHistory.s().history[account];
        return h.length == 0 ? 0 : h[h.length - 1].power;
    }
}
