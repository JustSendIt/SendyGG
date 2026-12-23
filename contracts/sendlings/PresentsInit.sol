// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../libraries/LibDiamond.sol";
import "./libraries/LibPresents.sol";

/// @title PresentsInit
/// @notice Run once, with delegatecall, in the cut that adds Sendy's Present Hunt. Its hunts and their pieces come
///         from the seed (lib/seeds/presents.ts).
contract PresentsInit {
    address private immutable SELF = address(this);

    function initPresents() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibPresents.Storage storage st = LibPresents.s();
        if (st.initialized) revert PresentsAlreadyInitialized();
        st.initialized = true;
    }
}
