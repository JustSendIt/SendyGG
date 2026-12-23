// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendGrant} from "../libraries/LibSendGrant.sol";

/// @notice The grant module has been initialised already.
error GrantAlreadyInitialized();

/// @title GrantInit
/// @notice Run once, with delegatecall, in the cut that adds the grant
///         facets. The pot starts empty; every number is a constant in
///         LibSendGrant, so there is nothing else to set.
contract GrantInit {
    address private immutable SELF = address(this);

    function initGrant() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendGrant.Storage storage st = LibSendGrant.s();
        if (st.initialized) revert GrantAlreadyInitialized();
        st.initialized = true;
    }
}
