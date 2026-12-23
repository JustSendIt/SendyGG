// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "./LibDiamond.sol";
import {LibGuard} from "./LibGuard.sol";

/// @title Guarded
/// @notice Modifiers shared by Send's module facets. It declares no state
///         variables, so inheriting it never touches the diamond's storage.
abstract contract Guarded {
    /// @dev Admin functions: only the diamond's ERC-173 owner.
    modifier onlyOwner() {
        LibDiamond.enforceIsContractOwner();
        _;
    }

    modifier nonReentrant(bytes32 lock) {
        LibGuard.enter(lock);
        _;
        LibGuard.exit(lock);
    }

    modifier whenNotPaused(bytes32 module) {
        LibGuard.enforceNotPaused(module);
        _;
    }
}
