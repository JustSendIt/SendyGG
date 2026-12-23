// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibSendlingDayCare.sol";

/// @title SendlingDayCareInit
/// @notice Run once, with delegatecall, in the cut that adds the Sendling Day Care: its default price list (12 hours
///         to 30 days) and no refunds. The owner changes either with SendlingDayCareAdminFacet.
contract SendlingDayCareInit {
    address private immutable SELF = address(this);

    function initDayCare() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSendlingDayCare.Storage storage ds = LibSendlingDayCare.s();
        if (ds.initialized) revert DayCareAlreadyInitialized();
        ds.initialized = true;
        uint32[] memory h = new uint32[](6);
        uint128[] memory p = new uint128[](6);
        (h[0], h[1], h[2], h[3], h[4], h[5]) = (12, 24, 72, 168, 336, 720);
        (p[0], p[1], p[2], p[3], p[4], p[5]) = (2_500e18, 4_000e18, 10_000e18, 20_000e18, 35_000e18, 60_000e18);
        LibSendlingDayCare.setPrices(h, p);
    }
}
