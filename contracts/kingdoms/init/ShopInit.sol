// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {NotDelegatecalled} from "../../libraries/LibDiamond.sol";
import {LibKdEquip} from "../libraries/LibKdEquip.sol";
import {LibKdShop, ShopAlreadyInitialized} from "../libraries/LibKdShop.sol";
import {LibKdPot} from "../libraries/LibKdPot.sol";

/// @title ShopInit
/// @notice Run once, with delegatecall, in the cut that adds the shop. Seeds
///         the default stock, finding each entry in the armoury by name
///         (seeding the armoury first if the equip module has not):
///
///         | offer | sells          | GOLD |   | offer | sells          | GOLD |
///         |-------|----------------|------|---|-------|----------------|------|
///         | 1     | Helmet         | 50   |   | 6     | Leather Pants  | 40   |
///         | 2     | Wizard Hat     | 50   |   | 7     | Sorcerer Shoes | 60   |
///         | 3     | Armor          | 80   |   | 8     | Amulet         | 70   |
///         | 4     | Sword          | 60   |   | 9     | Health Potion  | 10   |
///         | 5     | Guitar         | 60   |   | 10    | Mana Potion    | 10   |
///
///         The greater potions are craft-only. Omni-Kingdoms shipped no stock
///         (its GOLD prices were set by admin calls), so these prices are the
///         port's, in GOLD of 1,000 SEND each (`LibKdPot.GOLD`): a Helmet is
///         50,000 SEND, a potion 10,000.
contract ShopInit {
    address private immutable SELF = address(this);

    /// @dev 1 GOLD = 1,000 SEND (LibKdPot.GOLD); this unit was 1 SEND.
    uint256 internal constant GOLD = LibKdPot.GOLD;

    function initShop() external {
        if (address(this) == SELF) revert NotDelegatecalled();
        LibKdShop.Storage storage st = LibKdShop.s();
        if (st.initialized) revert ShopAlreadyInitialized();
        st.initialized = true;
        LibKdEquip.ensureCatalogue();

        _gear("Helmet", 50 * GOLD);
        _gear("Wizard Hat", 50 * GOLD);
        _gear("Armor", 80 * GOLD);
        _gear("Sword", 60 * GOLD);
        _gear("Guitar", 60 * GOLD);
        _gear("Leather Pants", 40 * GOLD);
        _gear("Sorcerer Shoes", 60 * GOLD);
        _gear("Amulet", 70 * GOLD);
        _item("Health Potion", 10 * GOLD);
        _item("Mana Potion", 10 * GOLD);
    }

    function _gear(string memory name, uint256 price) private {
        uint256 id = LibKdEquip.schemaByName(name);
        if (id != 0) LibKdShop.createOffer(LibKdShop.KIND_GEAR, id, price);
    }

    function _item(string memory name, uint256 price) private {
        uint256 id = LibKdEquip.itemByName(name);
        if (id != 0) LibKdShop.createOffer(LibKdShop.KIND_ITEM, id, price);
    }
}
