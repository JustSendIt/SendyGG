// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond, NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibWearables.sol";

/// @title WearablesInit
/// @notice Run once, with delegatecall, in the cut that adds Wearables: the diamond answers ERC-165 for ERC-1155 and
///         its metadata URI extension. The URI and the gifts come from the seed (lib/seeds/wearables.ts).
contract WearablesInit {
    address private immutable SELF = address(this);

    function initWearables() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibWearables.Storage storage st = LibWearables.s();
        if (st.initialized) revert WearablesAlreadyInitialized();
        st.initialized = true;
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        ds.supportedInterfaces[LibWearables.ERC1155_ID] = true;
        ds.supportedInterfaces[LibWearables.ERC1155_METADATA_ID] = true;
    }
}
