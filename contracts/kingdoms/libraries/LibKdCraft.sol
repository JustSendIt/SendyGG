// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdTreasure, KdNoSuchTreasure} from "./LibKdTreasure.sol";
import {LibKdEquip, EquipEmptyName} from "./LibKdEquip.sol";

/// @notice No recipe with this id exists.
error CraftNoSuchRecipe(uint256 recipeId);
/// @notice The owner has closed this recipe.
error CraftRecipeClosed(uint256 recipeId);
/// @notice Recipe books are 0 (basic), 1 (mana) and 2 (advanced).
error CraftBadBook(uint256 book);
/// @notice The recipe's costs do not fit its book: basic recipes cost SEND
///         and no mana or treasure, mana recipes cost hero mana and no
///         treasure, advanced recipes cost treasure.
error CraftBookCost(uint256 book);
/// @notice Results are 0 (upgrade the gear piece), 1 (mint gear), 2 (mint items).
error CraftBadResult(uint256 kind);
/// @notice An upgrade recipe must name the gear piece it upgrades.
error CraftUpgradeNeedsGear();
/// @notice An item result must mint at least one item.
error CraftZeroAmount();
/// @notice The gear piece is not the one the recipe takes.
error CraftWrongGear(uint256 gearId, string expected);
/// @notice The hero has less mana than the recipe costs.
error CraftNotEnoughMana(uint256 heroId, uint256 mana, uint256 needed);
/// @notice `initCraft` has run already.
error CraftAlreadyInitialized();

/// @notice Events of the craft module.
interface IKdCraftEvents {
    event CraftRecipeCreated(uint256 indexed recipeId, uint256 book, uint256 resultKind, string name);
    event CraftRecipeActiveSet(uint256 indexed recipeId, bool active);
    event CraftCrafted(
        address indexed account, uint256 indexed recipeId, uint256 gearId, uint256 heroId, uint256 resultId
    );
}

/**
 * @title LibKdCraft
 * @notice The recipe book. A recipe takes an optional gear piece (matched by
 *         name, as in Omni-Kingdoms), costs any mix of SEND, hero mana, a
 *         treasure and an item, and either upgrades the gear piece in place
 *         or mints a new gear piece or a stack of items (potions).
 * @dev    The three books are Omni-Kingdoms' three recipe structs:
 *         - BASIC   `BasicCraft` (CraftFacet.sol:31-39): cost GEM in the
 *                   source; the diamond has no GEM, so it costs SEND, paid
 *                   into the Kingdom reward pot. The upgrade sets value,
 *                   name and uri (slot and stat stay).
 *         - MANA    `ManaCraft` (CraftFacet.sol:41-48, EquipFacet.sol:40-46):
 *                   declared but never implemented in the source. Its fields
 *                   are slot, cost, names and uri, so here it costs the
 *                   hero's mana and the upgrade moves the piece to `slot`
 *                   (value and stat stay).
 *         - ADVANCED `AdvancedCraft` (CraftFacet.sol:50-60): costs a
 *                   treasure; the upgrade sets slot, stat, value, name, uri.
 *         Every upgrade adds 1 to the piece's rank (CraftFacet.sol:256,276).
 *         SEND on mana and advanced recipes, items, and the mint results are
 *         the port's extension of the same book, so potions and fresh gear
 *         can be crafted too.
 */
library LibKdCraft {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.craft")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x6b07fb79994347704e4aeefd13756fbdc971749824c004e8b81557429dba5d00;

    /// @dev Pause key of the craft module.
    bytes32 internal constant MODULE = "kingdoms.craft";

    uint256 internal constant BOOK_BASIC = 0;
    uint256 internal constant BOOK_MANA = 1;
    uint256 internal constant BOOK_ADVANCED = 2;

    uint256 internal constant RESULT_UPGRADE = 0;
    uint256 internal constant RESULT_GEAR = 1;
    uint256 internal constant RESULT_ITEM = 2;

    struct Cost {
        uint256 send; // SEND (wei), paid into the Kingdom reward pot
        uint256 mana; // spent by the hero named in the call
        uint256 treasureId;
        uint256 treasureAmount; // burned
        uint256 itemId;
        uint256 itemAmount; // burned
    }

    struct Result {
        uint256 kind; // RESULT_UPGRADE, RESULT_GEAR or RESULT_ITEM
        uint256 ref; // gear schema (RESULT_GEAR) or item type (RESULT_ITEM)
        uint256 amount; // items minted (RESULT_ITEM)
        uint256 slot; // upgrade: new slot (mana, advanced)
        uint256 stat; // upgrade: new stat (advanced)
        uint256 value; // upgrade: new value (basic, advanced)
        string name; // upgrade: the piece's new name; otherwise the recipe's display name
        string uri; // upgrade: the piece's new uri
    }

    struct Recipe {
        uint256 id;
        uint256 book;
        bool active;
        uint256 crafted; // times made
        string gear; // name of the gear piece taken (upgraded, or consumed by a mint); "" = none
        Cost cost;
        Result result;
    }

    /// @notice What stands between an account and a recipe (UI preview).
    struct Check {
        bool open; // recipe active and module not paused
        bool gearOk; // the account holds the named gear piece (or none is needed)
        bool heroOk; // the account holds the hero and it is idle (or no mana is needed)
        uint256 sendShort;
        uint256 manaShort;
        uint256 treasureShort;
        uint256 itemShort;
        bool ready; // everything above is satisfied
    }

    /// @custom:storage-location erc7201:send.kingdoms.craft
    struct Storage {
        bool initialized;
        uint256 recipeCount;
        mapping(uint256 => Recipe) recipes;
        uint256 totalCrafted;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function recipe(uint256 recipeId) internal view returns (Recipe storage r) {
        Storage storage st = s();
        if (recipeId == 0 || recipeId > st.recipeCount) revert CraftNoSuchRecipe(recipeId);
        r = st.recipes[recipeId];
    }

    /// @dev Ported from CraftFacet.sol:201-238 (`_createBasicCraft`,
    ///      `_createAdvancedCraft`), which anyone could call: a recipe that
    ///      upgrades a Sword to strength 1,000,000 for free was one open
    ///      transaction away. Recipes are created by the owner only (the
    ///      facet's `onlyOwner`) and validated here.
    function create(uint256 book, string memory gear, Cost memory cost, Result memory result)
        internal
        returns (uint256 recipeId)
    {
        _checkBook(book, cost);
        if (cost.treasureAmount != 0 && !LibKdTreasure.s().schemas[cost.treasureId].exists) {
            revert KdNoSuchTreasure(cost.treasureId);
        }
        if (cost.itemAmount != 0) LibKdEquip.item(cost.itemId);
        if (bytes(result.name).length == 0) revert EquipEmptyName();
        if (result.kind == RESULT_UPGRADE) {
            if (bytes(gear).length == 0) revert CraftUpgradeNeedsGear();
            LibKdEquip.checkSlot(result.slot);
            LibKdEquip.checkStat(result.stat);
        } else if (result.kind == RESULT_GEAR) {
            LibKdEquip.schema(result.ref);
        } else if (result.kind == RESULT_ITEM) {
            LibKdEquip.item(result.ref);
            if (result.amount == 0) revert CraftZeroAmount();
        } else {
            revert CraftBadResult(result.kind);
        }
        Storage storage st = s();
        recipeId = ++st.recipeCount;
        st.recipes[recipeId] = Recipe(recipeId, book, true, 0, gear, cost, result);
        emit IKdCraftEvents.CraftRecipeCreated(recipeId, book, result.kind, result.name);
    }

    function _checkBook(uint256 book, Cost memory cost) private pure {
        if (book == BOOK_BASIC) {
            if (cost.send == 0 || cost.mana != 0 || cost.treasureAmount != 0) revert CraftBookCost(book);
        } else if (book == BOOK_MANA) {
            if (cost.mana == 0 || cost.treasureAmount != 0) revert CraftBookCost(book);
        } else if (book == BOOK_ADVANCED) {
            if (cost.treasureAmount == 0) revert CraftBookCost(book);
        } else {
            revert CraftBadBook(book);
        }
    }
}
