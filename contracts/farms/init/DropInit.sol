// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendDrop} from "../libraries/LibSendDrop.sol";

/// @notice The drop module has been initialised already.
error DropAlreadyInitialized();

/// @title DropInit
/// @notice Run once, with delegatecall, in the cut that adds the drop
///         facets. Sets the launchpad's platform fee to the 5% it was
///         deployed with on Ethereum (DeployLaunchpadV2.s.sol:20).
contract DropInit {
    address private immutable SELF = address(this);

    function initDrop() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendDrop.Storage storage st = LibSendDrop.s();
        if (st.initialized) revert DropAlreadyInitialized();
        st.initialized = true;
        st.platformFeeBps = LibSendDrop.DEFAULT_PLATFORM_FEE_BPS;
    }
}
