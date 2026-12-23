// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "./LibDiamond.sol";

/// @notice A function guarded by `lock` was re-entered.
error ReentrantCall(bytes32 lock);
/// @notice The owner has paused `module`.
error ModulePaused(bytes32 module);

/**
 * @title LibGuard
 * @notice Cross-facet safety switches: per-module reentrancy locks, per-module
 *         pause flags, and the treasury address that module fees go to.
 * @dev    Locks are per module, not global, so one module may call another
 *         through the diamond (an external self-call) without tripping its
 *         own lock. Module keys are short ASCII names such as
 *         `bytes32("farms.staking")`.
 */
library LibGuard {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.guard")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x6e9efacf0660a71df75c3da84d46067813e7f1db77fe8357c46ce3aa01354f00;

    uint256 private constant UNLOCKED = 1;
    uint256 private constant LOCKED = 2;

    /// @custom:storage-location erc7201:send.guard
    struct Storage {
        mapping(bytes32 => uint256) locks;
        mapping(bytes32 => bool) paused;
        address treasury;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function enter(bytes32 lock) internal {
        Storage storage st = s();
        if (st.locks[lock] == LOCKED) revert ReentrantCall(lock);
        st.locks[lock] = LOCKED;
    }

    function exit(bytes32 lock) internal {
        s().locks[lock] = UNLOCKED;
    }

    function enforceNotPaused(bytes32 module) internal view {
        if (s().paused[module]) revert ModulePaused(module);
    }

    function setPaused(bytes32 module, bool paused) internal {
        s().paused[module] = paused;
    }

    /// @notice Where module fees and penalties go: the configured treasury,
    ///         or the diamond owner while none is set.
    function treasury() internal view returns (address) {
        address t = s().treasury;
        return t == address(0) ? LibDiamond.contractOwner() : t;
    }
}
