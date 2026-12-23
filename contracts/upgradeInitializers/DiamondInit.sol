// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond, NotDelegatecalled} from "../libraries/LibDiamond.sol";

/// @title DiamondInit
/// @notice Run once, with delegatecall, from the Send constructor (or a later
///         `diamondCut`) to initialise diamond state. Because it is
///         delegatecalled, `LibDiamond.diamondStorage()` here is the diamond's
///         own storage.
/// @dev    The ERC-165 answers for ERC-165, IDiamondCut, IDiamondLoupe and
///         ERC-173 are derived live by DiamondLoupeFacet from the registered
///         selectors, so nothing needs registering here for the standard set.
///         Add arguments to `init`, set your own facets' state and register
///         your own interface ids here, or write a separate initialiser per
///         upgrade. `init` is `payable` so the diamond can be funded in its
///         constructor: the initialiser runs with the constructor's
///         `msg.value` and a non-payable function would reject it. It refuses
///         direct calls, so ETH can never be sent to this contract by mistake.
contract DiamondInit {
    address private immutable SELF = address(this);

    function init() external payable {
        // Under delegatecall address(this) is the diamond, never this contract.
        if (address(this) == SELF) {
            revert NotDelegatecalled();
        }
        // Add your own state variables and interface ids here, e.g.
        // LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        // ds.supportedInterfaces[type(IMyFacet).interfaceId] = true;
        // LibSend.sendStorage().someValue = 1;
    }
}
