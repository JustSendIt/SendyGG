// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibSendRevenue} from "../libraries/LibSendRevenue.sol";

/// @notice The revenue module has been initialised already.
error RevenueAlreadyInitialized();

/// @title RevenueInit
/// @notice Run once, with delegatecall, in the cut that adds RevenueFacet.
/// @dev    Nothing to default: the source's `_totalETHReceivedRaw = 1`
///         sentinel (the original `RevenueDistributor`,420-422) is replaced by a
///         plain `totalReceived` counter that starts at 0.
contract RevenueInit {
    address private immutable SELF = address(this);

    function initRevenue() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        if (st.initialized) revert RevenueAlreadyInitialized();
        st.initialized = true;
    }
}
