// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/**
 * @title IDiamond
 * @notice Core ERC-2535 types. Every diamond implements this interface: the
 *         `DiamondCut` event MUST be emitted whenever functions are added,
 *         replaced or removed, including the functions added at deployment.
 * @dev    https://eips.ethereum.org/EIPS/eip-2535
 */
interface IDiamond {
    /// @dev Add = 0, Replace = 1, Remove = 2
    enum FacetCutAction {
        Add,
        Replace,
        Remove
    }

    struct FacetCut {
        address facetAddress;
        FacetCutAction action;
        bytes4[] functionSelectors;
    }

    event DiamondCut(FacetCut[] _diamondCut, address _init, bytes _calldata);
}
