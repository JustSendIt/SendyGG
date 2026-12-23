// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdEquip, IKdEquipEvents} from "./libraries/LibKdEquip.sol";

/**
 * @title EquipAdminFacet
 * @notice The armoury catalogue: gear schemas and item types (potions and
 *         materials). The owner defines them; the shop sells them and
 *         recipes craft them.
 * @dev    Ported from Omni-Kingdoms CraftFacet.sol:360-394
 *         (`createBasicEquipment`, `updateBasicEquipmentScehma`) and
 *         ShopFacet.sol:169-175 (`createBasicPotion`). The hard-coded admin
 *         EOA (`0x434d…1244`) became the diamond owner. Prices left the
 *         schemas for the shop's offers.
 */
contract EquipAdminFacet is Guarded, IKdEquipEvents {
    /// @notice Adds a gear schema. `supply` caps how many pieces may ever be
    ///         minted from it (0 = unlimited).
    function equipCreateSchema(
        uint256 slot,
        uint256 stat,
        uint256 value,
        uint256 supply,
        string calldata name,
        string calldata uri
    ) external onlyOwner returns (uint256 schemaId) {
        schemaId = LibKdEquip.createSchema(slot, stat, value, supply, name, uri);
    }

    /// @notice Changes a schema for pieces minted from now on.
    function equipUpdateSchema(
        uint256 schemaId,
        uint256 slot,
        uint256 stat,
        uint256 value,
        uint256 supply,
        string calldata name,
        string calldata uri
    ) external onlyOwner {
        LibKdEquip.updateSchema(schemaId, slot, stat, value, supply, name, uri);
    }

    /// @notice Adds an item type: effect 0 = material, 1 = heals
    ///         currentHealth by `value`, 2 = restores mana by `value`.
    function equipCreateItem(uint256 effect, uint256 value, string calldata name, string calldata uri)
        external
        onlyOwner
        returns (uint256 itemId)
    {
        itemId = LibKdEquip.createItem(effect, value, name, uri);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function equipSchemaCount() external view returns (uint256) {
        return LibKdEquip.s().schemaCount;
    }

    /// @notice Schema number `index` (0-based: index 0 is schema id 1).
    function equipSchemaAt(uint256 index) external view returns (LibKdEquip.Schema memory) {
        return LibKdEquip.schema(index + 1);
    }

    function equipSchema(uint256 schemaId) external view returns (LibKdEquip.Schema memory) {
        return LibKdEquip.schema(schemaId);
    }

    function equipSchemas() external view returns (LibKdEquip.Schema[] memory list) {
        LibKdEquip.Storage storage st = LibKdEquip.s();
        list = new LibKdEquip.Schema[](st.schemaCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = st.schemas[i + 1];
        }
    }

    function equipItemCount() external view returns (uint256) {
        return LibKdEquip.s().itemCount;
    }

    /// @notice Item type number `index` (0-based: index 0 is item id 1).
    function equipItemAt(uint256 index) external view returns (LibKdEquip.ItemView memory) {
        return _itemView(index + 1);
    }

    function equipItem(uint256 itemId) external view returns (LibKdEquip.ItemView memory) {
        return _itemView(itemId);
    }

    function equipItems() external view returns (LibKdEquip.ItemView[] memory list) {
        list = new LibKdEquip.ItemView[](LibKdEquip.s().itemCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = _itemView(i + 1);
        }
    }

    /// @notice How many of each item type `account` holds; entry i is item id i + 1.
    function equipItemBalancesOf(address account) external view returns (uint256[] memory balances) {
        balances = new uint256[](LibKdEquip.s().itemCount);
        for (uint256 i = 0; i < balances.length; i++) {
            balances[i] = LibLedger.balanceOf(account, LibKdEquip.itemLedgerId(i + 1));
        }
    }

    function _itemView(uint256 itemId) private view returns (LibKdEquip.ItemView memory v) {
        v.item = LibKdEquip.item(itemId);
        v.ledgerId = LibKdEquip.itemLedgerId(itemId);
    }
}
