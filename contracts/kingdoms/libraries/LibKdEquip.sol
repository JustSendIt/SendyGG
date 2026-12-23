// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "./LibKdHero.sol";

/// @notice No gear schema with this id exists.
error EquipNoSuchSchema(uint256 schemaId);
/// @notice No gear piece with this id has been minted.
error EquipNoSuchGear(uint256 gearId);
/// @notice No item type with this id exists.
error EquipNoSuchItem(uint256 itemId);
/// @notice Slots run 0 (head) to 6 (neck), see LibKdHero.
error EquipBadSlot(uint256 slot);
/// @notice Stats run 0 (strength) to 6 (luck), see LibKdEquip.
error EquipBadStat(uint256 stat);
/// @notice Item effects are 0 (none), 1 (heal) or 2 (mana).
error EquipBadEffect(uint256 effect);
/// @notice Names cannot be empty (recipes match gear by name).
error EquipEmptyName();
/// @notice Every piece of this schema has been minted.
error EquipSoldOut(uint256 schemaId, uint256 supply);
/// @notice A schema's supply cannot drop below what is already minted.
error EquipSupplyBelowMinted(uint256 schemaId, uint256 supply, uint256 minted);
/// @notice The caller does not hold this gear piece (equipped gear sits in the equip escrow).
error EquipNotGearHolder(uint256 gearId, address caller);
/// @notice The slot the gear goes in is already filled.
error EquipSlotTaken(uint256 heroId, uint256 slot, uint256 gearId);
/// @notice The hero is not wearing this gear piece.
error EquipNotEquipped(uint256 heroId, uint256 gearId);
/// @notice `initEquip` has run already.
error EquipAlreadyInitialized();

/// @notice Events of the equip module (the armoury catalogue and equipping).
interface IKdEquipEvents {
    event EquipSchemaCreated(uint256 indexed schemaId, uint256 slot, uint256 stat, uint256 value, uint256 supply, string name);
    event EquipSchemaUpdated(uint256 indexed schemaId, uint256 slot, uint256 stat, uint256 value, uint256 supply, string name);
    event EquipItemCreated(uint256 indexed itemId, uint256 effect, uint256 value, string name);
    event EquipGearMinted(uint256 indexed gearId, uint256 indexed schemaId, address indexed to);
    event EquipPutOn(address indexed account, uint256 indexed heroId, uint256 indexed gearId, uint256 slot);
    event EquipTakenOff(address indexed account, uint256 indexed heroId, uint256 indexed gearId, uint256 slot);
}

/**
 * @title LibKdEquip
 * @notice The Kingdoms armoury: gear schemas (Omni-Kingdoms
 *         `BasicEquipmentSchema`), the gear pieces minted from them
 *         (`Equipment`), the stackable item types (potions, Omni-Kingdoms
 *         `BasicPotionSchema`) and the rules for wearing gear. The equip,
 *         shop and craft modules all read and write it through this library.
 * @dev    A gear piece is the unique ledger id `makeId(KIND_GEAR, gearId)`
 *         held by an account, not bound to a hero as in Omni-Kingdoms
 *         (`Equipment.owner` was a player id). While a hero wears it, it sits
 *         in this module's escrow and `Gear.heroId` records the hero, so it
 *         can be neither traded nor crafted. An item type N is the fungible
 *         ledger id `makeId(KIND_ITEM, N)` with 0 decimals.
 *
 *         Stat codes keep Omni-Kingdoms' "stat/equipment" numbering
 *         (PlayerSlotLib.sol:48-56). Stats are copied into each piece when it
 *         is minted, so a later schema update never changes gear already in
 *         play.
 */
library LibKdEquip {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.equip")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xcaa22465fe4e0fc1584529044c1895bf0cede01fcb634a16c007daaf1de9cc00;

    /// @dev Pause key and escrow name of the equip module.
    bytes32 internal constant MODULE = "kingdoms.equip";

    // The stat codes are LibKdHero's one table, shared with level-up.
    uint256 internal constant STAT_STRENGTH = LibKdHero.STAT_STRENGTH;
    uint256 internal constant STAT_HEALTH = LibKdHero.STAT_HEALTH; // max health only
    uint256 internal constant STAT_AGILITY = LibKdHero.STAT_AGILITY;
    uint256 internal constant STAT_MAGIC = LibKdHero.STAT_MAGIC;
    uint256 internal constant STAT_DEFENSE = LibKdHero.STAT_DEFENSE;
    uint256 internal constant STAT_MAX_MANA = LibKdHero.STAT_MAX_MANA; // max mana only
    uint256 internal constant STAT_LUCK = LibKdHero.STAT_LUCK;

    uint256 internal constant EFFECT_NONE = 0; // a material
    uint256 internal constant EFFECT_HEAL = 1; // restores currentHealth up to health
    uint256 internal constant EFFECT_MANA = 2; // restores mana up to maxMana

    struct Schema {
        uint256 id;
        uint256 slot;
        uint256 stat;
        uint256 value;
        uint256 supply; // most pieces that may ever be minted; 0 = unlimited
        uint256 minted;
        string name;
        string uri;
    }

    struct Gear {
        uint256 id;
        uint256 schemaId;
        uint256 slot;
        uint256 rank; // 1 when minted, +1 per crafting upgrade
        uint256 stat;
        uint256 value;
        uint256 heroId; // hero wearing it, 0 = not equipped
        string name;
        string uri;
    }

    struct Item {
        uint256 id;
        uint256 effect;
        uint256 value;
        string name;
        string uri;
    }

    /// @notice A gear piece as the UI shows it: ledger id and holder (the
    ///         equip escrow while a hero wears it, address(0) once burned).
    struct GearView {
        uint256 ledgerId;
        address holder;
        Gear gear;
    }

    struct ItemView {
        uint256 ledgerId;
        Item item;
    }

    /// @custom:storage-location erc7201:send.kingdoms.equip
    struct Storage {
        bool initialized;
        uint256 schemaCount;
        mapping(uint256 => Schema) schemas;
        uint256 gearCount;
        mapping(uint256 => Gear) gear;
        uint256 itemCount;
        mapping(uint256 => Item) items;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function gearLedgerId(uint256 gearId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_GEAR, gearId);
    }

    function itemLedgerId(uint256 itemId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, itemId);
    }

    // ------------------------------------------------------------------
    // lookups
    // ------------------------------------------------------------------

    function schema(uint256 schemaId) internal view returns (Schema storage sc) {
        Storage storage st = s();
        if (schemaId == 0 || schemaId > st.schemaCount) revert EquipNoSuchSchema(schemaId);
        sc = st.schemas[schemaId];
    }

    function gear(uint256 gearId) internal view returns (Gear storage g) {
        Storage storage st = s();
        if (gearId == 0 || gearId > st.gearCount) revert EquipNoSuchGear(gearId);
        g = st.gear[gearId];
    }

    function item(uint256 itemId) internal view returns (Item storage it) {
        Storage storage st = s();
        if (itemId == 0 || itemId > st.itemCount) revert EquipNoSuchItem(itemId);
        it = st.items[itemId];
    }

    /// @notice Reverts unless `msg.sender` holds the gear piece. Equipped
    ///         gear is held by the escrow, so this also means "not equipped".
    function enforceGearHolder(uint256 gearId) internal view returns (Gear storage g) {
        g = gear(gearId);
        if (LibLedger.ownerOf(gearLedgerId(gearId)) != msg.sender) revert EquipNotGearHolder(gearId, msg.sender);
    }

    function gearView(uint256 gearId) internal view returns (GearView memory v) {
        Gear storage g = gear(gearId);
        v.ledgerId = gearLedgerId(gearId);
        v.holder = LibLedger.ownerOf(v.ledgerId);
        v.gear = g;
    }

    /// @notice Id of the first schema called `name`, or 0.
    function schemaByName(string memory name) internal view returns (uint256) {
        Storage storage st = s();
        bytes32 h = keccak256(bytes(name));
        for (uint256 i = 1; i <= st.schemaCount; i++) {
            if (keccak256(bytes(st.schemas[i].name)) == h) return i;
        }
        return 0;
    }

    /// @notice Id of the first item type called `name`, or 0.
    function itemByName(string memory name) internal view returns (uint256) {
        Storage storage st = s();
        bytes32 h = keccak256(bytes(name));
        for (uint256 i = 1; i <= st.itemCount; i++) {
            if (keccak256(bytes(st.items[i].name)) == h) return i;
        }
        return 0;
    }

    // ------------------------------------------------------------------
    // catalogue writes
    // ------------------------------------------------------------------

    function checkSlot(uint256 slot) internal pure {
        if (slot > LibKdHero.SLOT_NECK) revert EquipBadSlot(slot);
    }

    function checkStat(uint256 stat) internal pure {
        if (stat > STAT_LUCK) revert EquipBadStat(stat);
    }

    /// @dev Ported from CraftFacet.sol:156-171 (`_createBasicEquipment`). The
    ///      price moved to the shop's offers; slot and stat are validated
    ///      (Omni-Kingdoms silently ignored an unknown slot when equipping and
    ///      treated any unknown stat as luck, EquipFacet.sol:141,206).
    function createSchema(
        uint256 slot,
        uint256 stat,
        uint256 value,
        uint256 supply,
        string memory name,
        string memory uri
    ) internal returns (uint256 schemaId) {
        checkSlot(slot);
        checkStat(stat);
        if (bytes(name).length == 0) revert EquipEmptyName();
        Storage storage st = s();
        schemaId = ++st.schemaCount;
        st.schemas[schemaId] = Schema(schemaId, slot, stat, value, supply, 0, name, uri);
        emit IKdEquipEvents.EquipSchemaCreated(schemaId, slot, stat, value, supply, name);
    }

    /// @dev Ported from CraftFacet.sol:285-301 (`_updateBasicEquipmentScehma`).
    ///      Pieces already minted keep their own copy of the stats.
    function updateSchema(
        uint256 schemaId,
        uint256 slot,
        uint256 stat,
        uint256 value,
        uint256 supply,
        string memory name,
        string memory uri
    ) internal {
        Schema storage sc = schema(schemaId);
        checkSlot(slot);
        checkStat(stat);
        if (bytes(name).length == 0) revert EquipEmptyName();
        if (supply != 0 && supply < sc.minted) revert EquipSupplyBelowMinted(schemaId, supply, sc.minted);
        sc.slot = slot;
        sc.stat = stat;
        sc.value = value;
        sc.supply = supply;
        sc.name = name;
        sc.uri = uri;
        emit IKdEquipEvents.EquipSchemaUpdated(schemaId, slot, stat, value, supply, name);
    }

    /// @dev Ported from ShopFacet.sol:82-93 (`_createBasicPotion`): `isHealth`
    ///      became `effect` so materials (no effect) fit the same catalogue.
    function createItem(uint256 effect, uint256 value, string memory name, string memory uri)
        internal
        returns (uint256 itemId)
    {
        if (effect > EFFECT_MANA) revert EquipBadEffect(effect);
        if (bytes(name).length == 0) revert EquipEmptyName();
        Storage storage st = s();
        itemId = ++st.itemCount;
        st.items[itemId] = Item(itemId, effect, value, name, uri);
        LibLedger.setMeta(itemLedgerId(itemId), name, "ITEM", 0);
        emit IKdEquipEvents.EquipItemCreated(itemId, effect, value, name);
    }

    // ------------------------------------------------------------------
    // minting
    // ------------------------------------------------------------------

    /// @notice Mints a new rank-1 piece of `schemaId` to `to`.
    /// @dev Ported from CraftFacet.sol:173-195 (`_purchaseBasicEquipment`):
    ///      supply cap, rank 1, stats copied from the schema. The piece goes
    ///      to an account instead of a player id.
    function mintGear(address to, uint256 schemaId) internal returns (uint256 gearId) {
        Schema storage sc = schema(schemaId);
        if (sc.supply != 0 && sc.minted >= sc.supply) revert EquipSoldOut(schemaId, sc.supply);
        sc.minted++;
        Storage storage st = s();
        gearId = ++st.gearCount;
        st.gear[gearId] = Gear(gearId, schemaId, sc.slot, 1, sc.stat, sc.value, 0, sc.name, sc.uri);
        uint256 id = gearLedgerId(gearId);
        LibLedger.setMeta(id, sc.name, "GEAR", 0);
        LibLedger.mint(to, id, 1);
        emit IKdEquipEvents.EquipGearMinted(gearId, schemaId, to);
    }

    /// @notice Burns a gear piece the caller holds (crafting consumes it).
    function burnGear(address from, uint256 gearId) internal {
        LibLedger.burn(from, gearLedgerId(gearId), 1);
    }

    function mintItem(address to, uint256 itemId, uint256 amount) internal {
        item(itemId);
        LibLedger.mint(to, itemLedgerId(itemId), amount);
    }

    function burnItem(address from, uint256 itemId, uint256 amount) internal {
        item(itemId);
        LibLedger.burn(from, itemLedgerId(itemId), amount);
    }

    // ------------------------------------------------------------------
    // hero stats
    // ------------------------------------------------------------------

    /// @dev Ported from EquipFacet.sol:116-145 (`_increaseStats`). Health
    ///      and mana gear raise only the MAXIMUM: Omni-Kingdoms also added
    ///      the value to currentHealth and mana, and since taking gear off
    ///      cannot take back what was already spent, every off/on cycle
    ///      minted health or mana. Train or drink to fill the new room.
    function addStats(LibKdHero.Hero storage h, uint256 stat, uint256 value) internal {
        if (stat == STAT_STRENGTH) {
            h.strength += value;
        } else if (stat == STAT_HEALTH) {
            h.health += value;
        } else if (stat == STAT_AGILITY) {
            h.agility += value;
        } else if (stat == STAT_MAGIC) {
            h.magic += value;
        } else if (stat == STAT_DEFENSE) {
            h.defense += value;
        } else if (stat == STAT_MAX_MANA) {
            h.maxMana += value;
        } else {
            h.luck += value;
        }
    }

    /// @dev Ported from EquipFacet.sol:147-184 (`_decreaseStats`). Every
    ///      stat floors at 0, so taking gear off can never revert, and
    ///      lowering a maximum clamps the current value to it.
    function removeStats(LibKdHero.Hero storage h, uint256 stat, uint256 value) internal {
        if (stat == STAT_STRENGTH) {
            h.strength = _sub(h.strength, value);
        } else if (stat == STAT_HEALTH) {
            h.health = _sub(h.health, value);
            if (h.currentHealth > h.health) h.currentHealth = h.health;
        } else if (stat == STAT_AGILITY) {
            h.agility = _sub(h.agility, value);
        } else if (stat == STAT_MAGIC) {
            h.magic = _sub(h.magic, value);
        } else if (stat == STAT_DEFENSE) {
            h.defense = _sub(h.defense, value);
        } else if (stat == STAT_MAX_MANA) {
            h.maxMana = _sub(h.maxMana, value);
            if (h.mana > h.maxMana) h.mana = h.maxMana;
        } else {
            h.luck = _sub(h.luck, value);
        }
    }

    function _sub(uint256 a, uint256 b) private pure returns (uint256) {
        return a > b ? a - b : 0;
    }

    // ------------------------------------------------------------------
    // default catalogue
    // ------------------------------------------------------------------

    /// @notice Seeds the default armoury when the catalogue is empty, so the
    ///         equip, shop and craft initialisers work in any order. A
    ///         catalogue that already has entries is left alone.
    /// @dev    Omni-Kingdoms shipped no catalogue (its content was created
    ///         by admin calls after deployment); the names come from its
    ///         `TokenTypes` (PlayerSlotLib.sol:78-92) and the numbers are
    ///         sized to its starting hero (10 in every main stat,
    ///         PlayerFacet.sol:99-160). Ids: schemas 1 Helmet, 2 Wizard Hat,
    ///         3 Armor, 4 Sword, 5 Guitar, 6 Leather Pants, 7 Sorcerer Shoes,
    ///         8 Amulet; items 1 Health Potion, 2 Mana Potion, 3 Greater
    ///         Health Potion, 4 Greater Mana Potion.
    function ensureCatalogue() internal {
        Storage storage st = s();
        if (st.schemaCount != 0 || st.itemCount != 0) return;
        createSchema(LibKdHero.SLOT_HEAD, STAT_DEFENSE, 2, 1000, "Helmet", "");
        createSchema(LibKdHero.SLOT_HEAD, STAT_MAGIC, 2, 1000, "Wizard Hat", "");
        createSchema(LibKdHero.SLOT_BODY, STAT_HEALTH, 3, 1000, "Armor", "");
        createSchema(LibKdHero.SLOT_LEFT_HAND, STAT_STRENGTH, 2, 1000, "Sword", "");
        createSchema(LibKdHero.SLOT_RIGHT_HAND, STAT_LUCK, 2, 1000, "Guitar", "");
        createSchema(LibKdHero.SLOT_PANTS, STAT_AGILITY, 1, 1000, "Leather Pants", "");
        createSchema(LibKdHero.SLOT_FEET, STAT_MAX_MANA, 3, 1000, "Sorcerer Shoes", "");
        createSchema(LibKdHero.SLOT_NECK, STAT_DEFENSE, 1, 1000, "Amulet", "");
        createItem(EFFECT_HEAL, 5, "Health Potion", "");
        createItem(EFFECT_MANA, 5, "Mana Potion", "");
        createItem(EFFECT_HEAL, 20, "Greater Health Potion", "");
        createItem(EFFECT_MANA, 20, "Greater Mana Potion", "");
    }
}
