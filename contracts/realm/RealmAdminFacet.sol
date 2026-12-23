// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibRealm.sol";

/**
 * @title RealmAdminFacet
 * @notice The owner's desk for the Kingdom Realm (contracts/realm/REALM.md): the catalogue (gear, materials,
 *         recipes), prices and the plots. Added gear and recipes never change what they make or need; a price,
 *         the for-sale flag, a material's daily cap and a recipe's on/off switch may. Nothing here moves a
 *         player's copies, materials or lease.
 */
contract RealmAdminFacet is Guarded, IRealmEvents {
    /// @notice Adds a gear type: slot 0 head .. 6 pet, rarity 0 common .. 3 legendary, stats hp, atk, def, mag,
    ///         spd (each within ±100), a price in SEND wei, a supply cap and the for-sale flag. A common is free
    ///         for every hero (no price, no supply, not for sale); anything else needs a supply.
    function realmAddItem(uint8 slot, uint8 rarity, int16[5] calldata stats, uint256 price, uint32 supply, bool forSale, string calldata name)
        external
        onlyOwner
        returns (uint256)
    {
        return LibRealm.addItem(slot, rarity, stats, price, supply, forSale, name);
    }

    /// @notice A gear type's price (SEND wei) and whether it is for sale (a common never is).
    function realmSetItemSale(uint256 itemId, uint256 price, bool forSale) external onlyOwner {
        LibRealm.Item storage it = LibRealm.item(itemId);
        if (it.rarity == LibRealm.COMMON || price > type(uint128).max) revert RealmBadConfig();
        it.price = uint128(price);
        it.forSale = forSale;
        emit RealmItemSaleSet(itemId, price, forSale);
    }

    /// @notice Adds a material with the most the operator may grant one Send ID of it in a UTC day.
    function realmAddMaterial(uint32 dailyCap, string calldata name) external onlyOwner returns (uint256) {
        return LibRealm.addMaterial(dailyCap, name);
    }

    function realmSetMaterialCap(uint256 materialId, uint32 dailyCap) external onlyOwner {
        LibRealm.material(materialId).dailyCap = dailyCap;
        emit RealmMaterialCapSet(materialId, dailyCap);
    }

    /// @notice Adds a recipe: up to six distinct materials and a SEND fee make one copy of non-common gear `outItem`.
    function realmAddRecipe(uint16 outItem, uint256 fee, uint16[] calldata materials, uint32[] calldata amounts) external onlyOwner returns (uint256) {
        return LibRealm.addRecipe(outItem, fee, materials, amounts);
    }

    function realmSetRecipeActive(uint256 recipeId, bool active) external onlyOwner {
        LibRealm.recipe(recipeId).active = active;
        emit RealmRecipeActiveSet(recipeId, active);
    }

    /// @notice The number of farm plots (1 to 64; fewer never ends a live lease, the plots above it just can't be
    ///         leased again) and the lease length (1 to 90 days).
    function realmSetConfig(uint32 plots, uint32 leaseSecs) external onlyOwner {
        if (plots == 0 || plots > LibRealm.MAX_PLOTS || leaseSecs < 1 days || leaseSecs > 90 days) revert RealmBadConfig();
        LibRealm.Storage storage st = LibRealm.s();
        st.plots = plots;
        st.leaseSecs = leaseSecs;
        emit RealmConfigSet(plots, leaseSecs);
    }
}
