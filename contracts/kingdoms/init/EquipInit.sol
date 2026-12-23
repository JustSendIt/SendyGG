// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdEquip, EquipAlreadyInitialized} from "../libraries/LibKdEquip.sol";

/// @title EquipInit
/// @notice Run once, with delegatecall, in the cut that adds the equip
///         module. Seeds the default armoury (8 gear schemas, 4 potions; see
///         `LibKdEquip.ensureCatalogue`) unless another Kingdoms initialiser
///         already has.
contract EquipInit {
    address private immutable SELF = address(this);

    function initEquip() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdEquip.Storage storage st = LibKdEquip.s();
        if (st.initialized) revert EquipAlreadyInitialized();
        st.initialized = true;
        LibKdEquip.ensureCatalogue();
    }
}
