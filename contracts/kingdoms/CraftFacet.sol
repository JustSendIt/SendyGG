// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdTreasure} from "./libraries/LibKdTreasure.sol";
import {LibKdEquip} from "./libraries/LibKdEquip.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";
import {
    LibKdCraft,
    IKdCraftEvents,
    CraftRecipeClosed,
    CraftWrongGear,
    CraftNotEnoughMana
} from "./libraries/LibKdCraft.sol";

/**
 * @title CraftFacet
 * @notice Crafting: pick a recipe, bring the gear piece it names (if any) and
 *         a hero with mana (for mana recipes), pay its costs, and get the
 *         upgraded piece, a new piece or a stack of potions.
 * @dev    Ported from Omni-Kingdoms CraftFacet.sol:240-283 (`_basicCraft`,
 *         `_advancedCraft`). Costs: SEND is paid into the Kingdom reward pot
 *         (the source burned GEM, but the diamond has no GEM and never burns
 *         SEND, whose $SEND backing would be stranded); treasures, items and
 *         a consumed gear piece are burned (the source deducted treasures
 *         with no recipient). The gear piece must
 *         be held by the caller, which also means it is not equipped (worn
 *         gear sits in the equip escrow), matching the source's
 *         `!isEquiped` check. Fixed: `_advancedCraft` never checked that the
 *         player owned the equipment (CraftFacet.sol:262-283), so anyone
 *         could upgrade, re-slot and re-stat another player's piece. Pause
 *         blocks crafting.
 */
contract CraftFacet is Guarded, IKdCraftEvents {
    /// @notice Crafts recipe `recipeId`. `gearId` is the caller's piece the
    ///         recipe names (ignored when it names none); `heroId` is the
    ///         caller's idle hero that pays a mana cost (ignored when there
    ///         is none). Returns the gear id upgraded or minted, or the item
    ///         type minted.
    function craftMake(uint256 recipeId, uint256 gearId, uint256 heroId)
        external
        whenNotPaused(LibKdCraft.MODULE)
        returns (uint256 resultId)
    {
        LibKdCraft.Recipe storage r = LibKdCraft.recipe(recipeId);
        if (!r.active) revert CraftRecipeClosed(recipeId);
        bool usesGear = bytes(r.gear).length != 0;
        if (usesGear) {
            LibKdEquip.Gear storage g = LibKdEquip.enforceGearHolder(gearId);
            if (keccak256(bytes(g.name)) != keccak256(bytes(r.gear))) revert CraftWrongGear(gearId, r.gear);
        } else {
            gearId = 0;
        }
        if (r.cost.mana == 0) heroId = 0;
        _pay(r.cost, heroId);
        resultId = _deliver(r, gearId);
        r.crafted++;
        LibKdCraft.s().totalCrafted++;
        emit CraftCrafted(msg.sender, recipeId, gearId, heroId, resultId);
        LibSendPower.earn(msg.sender, LibSendPower.CRAFT_MAKE, 0);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function craftCount() external view returns (uint256) {
        return LibKdCraft.s().recipeCount;
    }

    /// @notice Recipe number `index` (0-based: index 0 is recipe id 1).
    function craftAt(uint256 index) external view returns (LibKdCraft.Recipe memory) {
        return LibKdCraft.recipe(index + 1);
    }

    function craftRecipe(uint256 recipeId) external view returns (LibKdCraft.Recipe memory) {
        return LibKdCraft.recipe(recipeId);
    }

    function craftRecipes() external view returns (LibKdCraft.Recipe[] memory list) {
        LibKdCraft.Storage storage st = LibKdCraft.s();
        list = new LibKdCraft.Recipe[](st.recipeCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = st.recipes[i + 1];
        }
    }

    /// @notice Times any recipe has been crafted.
    function craftTotal() external view returns (uint256) {
        return LibKdCraft.s().totalCrafted;
    }

    /// @notice The gear piece the recipe would produce: `gearId` after the
    ///         upgrade, or a fresh rank-1 piece of the minted schema (id 0).
    ///         Empty for item results.
    function craftPreview(uint256 recipeId, uint256 gearId) external view returns (LibKdEquip.Gear memory g) {
        LibKdCraft.Recipe storage r = LibKdCraft.recipe(recipeId);
        LibKdCraft.Result storage out = r.result;
        if (out.kind == LibKdCraft.RESULT_UPGRADE) {
            g = LibKdEquip.gear(gearId);
            g.rank++;
            if (r.book != LibKdCraft.BOOK_MANA) g.value = out.value;
            if (r.book != LibKdCraft.BOOK_BASIC) g.slot = out.slot;
            if (r.book == LibKdCraft.BOOK_ADVANCED) g.stat = out.stat;
            g.name = out.name;
            g.uri = out.uri;
        } else if (out.kind == LibKdCraft.RESULT_GEAR) {
            LibKdEquip.Schema storage sc = LibKdEquip.schema(out.ref);
            g = LibKdEquip.Gear(0, sc.id, sc.slot, 1, sc.stat, sc.value, 0, sc.name, sc.uri);
        }
    }

    /// @notice What `account` still lacks to craft the recipe with `gearId`
    ///         and `heroId`.
    function craftCheck(uint256 recipeId, address account, uint256 gearId, uint256 heroId)
        external
        view
        returns (LibKdCraft.Check memory c)
    {
        LibKdCraft.Recipe storage r = LibKdCraft.recipe(recipeId);
        LibKdCraft.Cost storage cost = r.cost;
        c.open = r.active && !LibGuard.s().paused[LibKdCraft.MODULE];
        c.gearOk = bytes(r.gear).length == 0 || _holdsNamedGear(account, gearId, r.gear);
        c.heroOk = true;
        if (cost.mana != 0) {
            c.heroOk = LibKdHero.exists(heroId) && LibKdHero.ownerOf(heroId) == account
                && LibKdHero.s().heroes[heroId].status == LibKdHero.IDLE;
            uint256 mana = LibKdHero.exists(heroId) ? LibKdHero.s().heroes[heroId].mana : 0;
            c.manaShort = _short(mana, cost.mana);
        }
        c.sendShort = _short(LibLedger.balanceOf(account, LibLedger.SEND), cost.send);
        if (cost.treasureAmount != 0) {
            c.treasureShort =
                _short(LibLedger.balanceOf(account, LibKdTreasure.ledgerId(cost.treasureId)), cost.treasureAmount);
        }
        if (cost.itemAmount != 0) {
            c.itemShort = _short(LibLedger.balanceOf(account, LibKdEquip.itemLedgerId(cost.itemId)), cost.itemAmount);
        }
        c.ready = c.open && c.gearOk && c.heroOk && c.sendShort == 0 && c.manaShort == 0
            && c.treasureShort == 0 && c.itemShort == 0;
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _pay(LibKdCraft.Cost storage cost, uint256 heroId) private {
        if (cost.mana != 0) {
            LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
            if (h.mana < cost.mana) revert CraftNotEnoughMana(heroId, h.mana, cost.mana);
            h.mana -= cost.mana;
        }
        if (cost.send != 0) LibKdPot.fund(msg.sender, cost.send);
        if (cost.treasureAmount != 0) LibKdTreasure.burn(msg.sender, cost.treasureId, cost.treasureAmount);
        if (cost.itemAmount != 0) LibKdEquip.burnItem(msg.sender, cost.itemId, cost.itemAmount);
    }

    /// @dev Upgrades ported from CraftFacet.sol:255-259 (basic: value, name,
    ///      uri) and 276-281 (advanced: value, slot, stat, name, uri); mana
    ///      upgrades set slot, name and uri, the fields of `ManaCraft`.
    function _deliver(LibKdCraft.Recipe storage r, uint256 gearId) private returns (uint256) {
        LibKdCraft.Result storage out = r.result;
        if (out.kind == LibKdCraft.RESULT_UPGRADE) {
            LibKdEquip.Gear storage g = LibKdEquip.gear(gearId);
            g.rank++;
            if (r.book != LibKdCraft.BOOK_MANA) g.value = out.value;
            if (r.book != LibKdCraft.BOOK_BASIC) g.slot = out.slot;
            if (r.book == LibKdCraft.BOOK_ADVANCED) g.stat = out.stat;
            g.name = out.name;
            g.uri = out.uri;
            LibLedger.setMeta(LibKdEquip.gearLedgerId(gearId), out.name, "GEAR", 0);
            return gearId;
        }
        if (gearId != 0) LibKdEquip.burnGear(msg.sender, gearId);
        if (out.kind == LibKdCraft.RESULT_GEAR) return LibKdEquip.mintGear(msg.sender, out.ref);
        LibKdEquip.mintItem(msg.sender, out.ref, out.amount);
        return out.ref;
    }

    function _holdsNamedGear(address account, uint256 gearId, string storage name) private view returns (bool) {
        if (gearId == 0 || gearId > LibKdEquip.s().gearCount) return false;
        if (LibLedger.ownerOf(LibKdEquip.gearLedgerId(gearId)) != account) return false;
        return keccak256(bytes(LibKdEquip.s().gear[gearId].name)) == keccak256(bytes(name));
    }

    function _short(uint256 have, uint256 need) private pure returns (uint256) {
        return have >= need ? 0 : need - have;
    }
}
