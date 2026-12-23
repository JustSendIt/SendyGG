// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IDiamond} from "./IDiamond.sol";

/**
 * @title IDiamondCut
 * @notice Upgrade interface of an ERC-2535 diamond. Only required when the
 *         diamond allows its functions to change after deployment.
 * @dev    ERC-165 interface id: 0x1f931c1c
 */
interface IDiamondCut is IDiamond {
    /// @notice Add/replace/remove any number of functions and optionally execute
    ///         a function with delegatecall
    /// @param _diamondCut Contains the facet addresses and function selectors
    /// @param _init The address of the contract or facet to execute _calldata
    /// @param _calldata A function call, including function selector and arguments
    ///                  _calldata is executed with delegatecall on _init
    function diamondCut(FacetCut[] calldata _diamondCut, address _init, bytes calldata _calldata) external;
}
