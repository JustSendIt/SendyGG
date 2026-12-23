// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond, NotPendingOwner} from "../libraries/LibDiamond.sol";
import {IERC173} from "../interfaces/IERC173.sol";
import {IERC173TwoStep} from "../interfaces/IERC173TwoStep.sol";

/// @title OwnershipFacet
/// @notice Two-step ERC-173 ownership of the Send diamond. The owner is the
///         only account allowed to call `diamondCut`.
/// @dev    `transferOwnership` only nominates the next owner. The nominee calls
///         `acceptOwnership` to take over, so a mistyped address cannot take
///         the upgrade key: it simply never accepts. Until then `owner()` keeps
///         reporting the current owner, who can re-nominate or cancel.
///
///         Renouncing is a separate, deliberate call (`renounceOwnership`).
///         After it no one can cut the diamond again, which makes it immutable.
contract OwnershipFacet is IERC173TwoStep {
    /// @notice Nominates `_newOwner` as the next owner. Ownership moves only
    ///         when `_newOwner` calls `acceptOwnership`.
    /// @dev    Owner only. Replaces any earlier nomination; address(0) cancels
    ///         it. Unlike single-step ERC-173 this never renounces: use
    ///         `renounceOwnership` for that.
    /// @param  _newOwner The account that may accept ownership.
    function transferOwnership(address _newOwner) external override {
        LibDiamond.enforceIsContractOwner();
        LibDiamond.setPendingOwner(_newOwner);
    }

    /// @inheritdoc IERC173TwoStep
    function acceptOwnership() external override {
        address pending = LibDiamond.pendingOwner();
        if (msg.sender != pending) {
            revert NotPendingOwner(msg.sender, pending);
        }
        LibDiamond.setContractOwner(pending);
    }

    /// @inheritdoc IERC173TwoStep
    function renounceOwnership() external override {
        LibDiamond.enforceIsContractOwner();
        LibDiamond.setContractOwner(address(0));
    }

    /// @inheritdoc IERC173
    function owner() external view override returns (address owner_) {
        owner_ = LibDiamond.contractOwner();
    }

    /// @inheritdoc IERC173TwoStep
    function pendingOwner() external view override returns (address pendingOwner_) {
        pendingOwner_ = LibDiamond.pendingOwner();
    }
}
