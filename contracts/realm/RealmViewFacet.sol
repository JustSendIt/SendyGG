// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibRealm.sol";

/// @title RealmViewFacet
/// @notice What the Kingdom Realm holds (contracts/realm/REALM.md): the catalogue, heroes, what they wear and their
///         stats, the plots' leases and the operator's grants today.
contract RealmViewFacet {
    /// @notice The plot count, the lease length (seconds), heroes made, SEND paid and copies crafted.
    function realmConfig()
        external
        view
        returns (uint32 plots, uint32 leaseSecs, uint256 items, uint256 materials, uint256 recipes, uint256 heroes, uint256 sendPaid, uint256 crafted)
    {
        LibRealm.Storage storage st = LibRealm.s();
        return (st.plots, st.leaseSecs, st.itemCount, st.materialCount, st.recipeCount, st.heroCount, st.sendPaid, st.crafted);
    }

    function realmItem(uint256 itemId) external view returns (RealmItemView memory) {
        return LibRealm.itemView(itemId);
    }

    function realmItems() external view returns (RealmItemView[] memory list) {
        uint256 n = LibRealm.s().itemCount;
        list = new RealmItemView[](n);
        for (uint256 i; i < n; ++i) list[i] = LibRealm.itemView(i + 1);
    }

    function realmMaterial(uint256 materialId) external view returns (RealmMaterialView memory) {
        return LibRealm.materialView(materialId);
    }

    function realmMaterials() external view returns (RealmMaterialView[] memory list) {
        uint256 n = LibRealm.s().materialCount;
        list = new RealmMaterialView[](n);
        for (uint256 i; i < n; ++i) list[i] = LibRealm.materialView(i + 1);
    }

    function realmRecipe(uint256 recipeId) external view returns (RealmRecipeView memory) {
        return LibRealm.recipeView(recipeId);
    }

    function realmRecipes() external view returns (RealmRecipeView[] memory list) {
        uint256 n = LibRealm.s().recipeCount;
        list = new RealmRecipeView[](n);
        for (uint256 i; i < n; ++i) list[i] = LibRealm.recipeView(i + 1);
    }

    /// @notice The ledger id of a gear copy (`REALM_BASE | itemId`) and of a material.
    function realmGearId(uint256 itemId) external pure returns (uint256) {
        return LibRealm.gearId(itemId);
    }

    function realmMaterialId(uint256 materialId) external pure returns (uint256) {
        return LibRealm.materialId(materialId);
    }

    function realmHeroOf(uint256 account) external view returns (RealmHeroView memory) {
        return LibRealm.heroView(account);
    }

    /// @notice What a Send ID's hero wears now, slot by slot (a piece it no longer holds reads 0).
    function realmLoadoutOf(uint256 account) external view returns (uint16[7] memory) {
        return LibRealm.loadout(account);
    }

    /// @notice A hero's stats: hp, atk, def, mag, spd (its class's base plus what it wears).
    function realmStatsOf(uint256 account) external view returns (uint256[5] memory) {
        return LibRealm.stats(account);
    }

    /// @notice Copies of gear `itemId` the Send ID's wallets hold (a common: the largest uint).
    function realmHeldOf(uint256 account, uint256 itemId) external view returns (uint256) {
        return LibRealm.held(account, itemId);
    }

    /// @notice Copies of every gear type the Send ID's wallets hold, by item id - 1 (a common reads 0: it is free).
    function realmOwnedOf(uint256 account) external view returns (uint256[] memory held) {
        uint256 n = LibRealm.s().itemCount;
        held = new uint256[](n);
        for (uint256 i; i < n; ++i) if (LibRealm.s().items[i + 1].rarity != LibRealm.COMMON) held[i] = LibRealm.held(account, i + 1);
    }

    /// @notice Every material the Send ID holds, its wallets and its realm vault together, by material id - 1.
    function realmMaterialsOf(uint256 account) external view returns (uint256[] memory held) {
        uint256 n = LibRealm.s().materialCount;
        held = new uint256[](n);
        address[] storage wallets = LibRhAccounts.walletsOf(account);
        address vault = LibRealm.vaultOf(account);
        for (uint256 i; i < n; ++i) {
            uint256 id = LibRealm.materialId(i + 1);
            held[i] = LibLedger.balanceOf(vault, id);
            for (uint256 w; w < wallets.length; ++w) held[i] += LibLedger.balanceOf(wallets[w], id);
        }
    }

    /// @notice A Send ID's realm vault (granted materials wait there while it has no wallet), and where grants land.
    function realmVaultOf(uint256 account) external view returns (address vault, address delivery) {
        return (LibRealm.vaultOf(account), LibRealm.deliveryOf(account));
    }

    /// @notice Who leases plot `plot` and until when (an ended lease still reads its last holder).
    function realmPlot(uint256 plot) external view returns (uint256 holder, uint64 until, bool live) {
        LibRealm.Storage storage st = LibRealm.s();
        holder = st.plotHolder[plot];
        until = st.plotUntil[plot];
        live = holder != 0 && until > block.timestamp;
    }

    /// @notice The plot a Send ID leases now (0 = none or ended) and its lease end.
    function realmPlotOf(uint256 account) external view returns (uint256 plot, uint64 until) {
        LibRealm.Storage storage st = LibRealm.s();
        plot = st.plotOf[account];
        if (plot == 0 || st.plotHolder[plot] != account || st.plotUntil[plot] <= block.timestamp) return (0, 0);
        until = st.plotUntil[plot];
    }

    /// @notice What the operator granted a Send ID of `materialId` today (UTC), and what is left of its cap.
    function realmGrantedToday(uint256 account, uint256 materialId) external view returns (uint256 granted, uint256 left) {
        uint32 cap = LibRealm.material(materialId).dailyCap;
        granted = LibRealm.s().granted[account][LibRealm.utcDay()][materialId];
        left = granted >= cap ? 0 : cap - granted;
    }

    function realmBatchUsed(bytes32 batch) external view returns (bool) {
        return LibRealm.s().batchUsed[batch];
    }
}
