// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibSunken.sol";

/// @title SunkenInit
/// @notice Run once, with delegatecall, in the cut that adds the Sunken Treasure. Its chests and pieces come from the
///         seed (lib/seeds/sunken.ts).
contract SunkenInit {
    address private immutable SELF = address(this);

    function initSunken() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibSunken.Storage storage st = LibSunken.s();
        if (st.initialized) revert SunkenAlreadyInitialized();
        st.initialized = true;
    }
}
