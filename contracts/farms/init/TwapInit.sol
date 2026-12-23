// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendTwap} from "../libraries/LibSendTwap.sol";

/// @notice The TWAP module has been initialised already.
error TwapAlreadyInitialized();

/// @title TwapInit
/// @notice Run once, with delegatecall, in the cut that adds TwapFacet.
/// @dev    Leaves the update fee unconfigured, so updates cost the source's
///         MIN_UPDATE_FEE of 1e14 wei until the owner sets one
///         (the original `TWAP`,517).
contract TwapInit {
    address private immutable SELF = address(this);

    function initTwap() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendTwap.Storage storage st = LibSendTwap.s();
        if (st.initialized) revert TwapAlreadyInitialized();
        st.initialized = true;
    }
}
