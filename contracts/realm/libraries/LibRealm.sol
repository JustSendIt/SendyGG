// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";

error RealmAlreadyInitialized();
error RealmBadClass(uint256 cls);
error RealmBadLook(uint256 skin, uint256 hairStyle, uint256 hairColor);
error RealmBadName();
error RealmNoHero(uint256 account);
error RealmNoItem(uint256 itemId);
error RealmBadSlot(uint256 slot);
error RealmBadRarity(uint256 rarity);
error RealmBadStat(int256 value);
error RealmItemDoesNotFit(uint256 itemId, uint256 slot);
error RealmNotHeld(uint256 itemId, uint256 need, uint256 held);
error RealmNotForSale(uint256 itemId);
error RealmBadAmount(uint256 amount, uint256 max);
error RealmPriceAbove(uint256 itemId, uint256 price, uint256 maxPrice);
error RealmSoldOut(uint256 itemId, uint256 left);
error RealmNoMaterial(uint256 materialId);
error RealmNoRecipe(uint256 recipeId);
error RealmRecipeOff(uint256 recipeId);
error RealmBadRecipe();
error RealmFeeAbove(uint256 recipeId, uint256 fee, uint256 maxFee);
error RealmBadPlot(uint256 plot);
error RealmPlotTaken(uint256 plot, uint256 holder, uint256 until);
error RealmHasPlot(uint256 account, uint256 plot);
error RealmNoPlot(uint256 account);
error RealmRenewTooEarly(uint256 opensAt);
error RealmBadGrant();
error RealmBatchUsed(bytes32 batch);
error RealmNoAccount(uint256 account);
error RealmNotYourWallet(address wallet, uint256 account);
error RealmBadConfig();

/// @notice One gear type of the catalogue as the game reads it.
struct RealmItemView {
    uint256 id;
    uint256 ledgerId; // 0 for a common (free, never on the ledger)
    uint8 slot; // 0 head, 1 eyes, 2 body, 3 right hand, 4 left hand, 5 feet, 6 pet
    uint8 rarity; // 0 common, 1 uncommon, 2 rare, 3 legendary
    int16[5] stats; // hp, atk, def, mag, spd
    uint256 price; // SEND wei a copy
    uint32 supply; // most copies that may ever be minted (0 for a common)
    uint32 minted;
    bool forSale;
    string name;
}

/// @notice One material (a monster drop or a fossil) as the game reads it.
struct RealmMaterialView {
    uint256 id;
    uint256 ledgerId;
    uint32 dailyCap; // the most the operator may grant one Send ID in a UTC day
    string name;
}

/// @notice One recipe: materials and a SEND fee make one copy of `outItem`.
struct RealmRecipeView {
    uint256 id;
    uint16 outItem;
    bool active;
    uint256 fee; // SEND wei
    uint16[] materials;
    uint32[] amounts;
}

/// @notice A Send ID's Realm hero.
struct RealmHeroView {
    uint256 account;
    bool joined;
    uint8 cls; // 0 knight, 1 mage, 2 ranger, 3 rogue
    uint8 skin; // 0..4
    uint8 hairStyle; // 0 short, 1 long, 2 bald
    uint8 hairColor; // 0..5
    uint64 joinedAt;
    string name;
}

interface IRealmEvents {
    event RealmJoined(uint256 indexed account, uint8 cls, uint8 skin, uint8 hairStyle, uint8 hairColor, string name, bool first);
    event RealmEquipped(uint256 indexed account, uint16[7] items);
    event RealmBought(uint256 indexed account, address indexed wallet, uint256 indexed itemId, uint256 amount, uint256 paid);
    event RealmCrafted(uint256 indexed account, address indexed wallet, uint256 indexed recipeId, uint256 itemId, uint256 fee);
    event RealmGranted(uint256 indexed account, address indexed to, bytes32 indexed batch, uint256[] materials, uint256[] amounts);
    event RealmWithdrawn(uint256 indexed account, address indexed wallet, uint256 indexed materialId, uint256 amount);
    event RealmPlotLeased(uint256 indexed account, uint256 indexed plot, uint256 until, bool renewed);
    event RealmPlotLeft(uint256 indexed account, uint256 indexed plot);
    event RealmItemAdded(uint256 indexed itemId, uint8 slot, uint8 rarity, int16[5] stats, uint256 price, uint32 supply, bool forSale, string name);
    event RealmItemSaleSet(uint256 indexed itemId, uint256 price, bool forSale);
    event RealmMaterialAdded(uint256 indexed materialId, uint32 dailyCap, string name);
    event RealmMaterialCapSet(uint256 indexed materialId, uint32 dailyCap);
    event RealmRecipeAdded(uint256 indexed recipeId, uint16 outItem, uint256 fee, uint16[] materials, uint32[] amounts);
    event RealmRecipeActiveSet(uint256 indexed recipeId, bool active);
    event RealmConfigSet(uint32 plots, uint32 leaseSecs);
}

/**
 * @title LibRealm
 * @notice The Kingdom Realm (contracts/realm/REALM.md): the on-chain half of the Kingdom's 3D action realm.
 *         Heroes, what they wear, the gear catalogue and its copies, materials, recipes and the farm plots'
 *         leases live here; walking, fighting, coins, bags, crops and blocks are the game server's.
 * @dev    Ledger ids live in `KIND_ITEM` with `REALM_BASE` set in the sub-id (the Sendlings group holds 1 << 200 and
 *         2 << 200, Kingdoms' own items small sub-ids): a gear copy is `REALM_BASE | itemId`, a material
 *         `REALM_BASE | MATERIAL_BIT | materialId`. Commons are free for every hero and never minted.
 */
library LibRealm {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.realm")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x5941b6a81e4759ebc2c29baa9a7ed81a0bcd71284b2d139c66b4e60c1612b100;

    /// @dev Pause key (and reentrancy lock) of the module.
    bytes32 internal constant MODULE = "kingdoms.realm";

    uint256 internal constant REALM_BASE = 3 << 200;
    uint256 internal constant MATERIAL_BIT = 1 << 16;

    uint256 internal constant SLOTS = 7;
    uint256 internal constant SLOT_RHAND = 3;
    uint256 internal constant SLOT_LHAND = 4;
    uint256 internal constant CLASSES = 4;
    uint8 internal constant COMMON = 0;
    uint8 internal constant LEGENDARY = 3;
    int256 internal constant MAX_STAT = 100;
    uint256 internal constant MAX_ITEM_NAME = 32;
    uint256 internal constant MAX_HERO_NAME = 16;
    uint256 internal constant MAX_BUY = 100;
    uint256 internal constant MAX_GRANT_LINES = 16;
    uint256 internal constant MAX_RECIPE_LINES = 6;
    uint256 internal constant MAX_PLOTS = 64;
    uint32 internal constant DEFAULT_PLOTS = 6;
    uint32 internal constant DEFAULT_LEASE = 7 days;
    uint256 internal constant RENEW_WINDOW = 2 days;

    struct Item {
        uint8 slot;
        uint8 rarity;
        bool forSale;
        uint32 supply;
        uint32 minted;
        uint128 price;
        int16[5] stats;
        string name;
    }

    struct Material {
        uint32 dailyCap;
        string name;
    }

    struct Recipe {
        uint16 outItem;
        bool active;
        uint128 fee;
        uint16[] materials;
        uint32[] amounts;
    }

    struct Hero {
        bool joined;
        uint8 cls;
        uint8 skin;
        uint8 hairStyle;
        uint8 hairColor;
        uint64 joinedAt;
        string name;
    }

    /// @custom:storage-location erc7201:send.kingdoms.realm
    struct Storage {
        bool initialized;
        uint32 plots;
        uint32 leaseSecs;
        uint256 itemCount;
        uint256 materialCount;
        uint256 recipeCount;
        uint256 heroCount;
        uint256 sendPaid; // SEND wei paid to the treasury (buys and fees)
        uint256 crafted;
        mapping(uint256 => Item) items;
        mapping(uint256 => Material) materials;
        mapping(uint256 => Recipe) recipes;
        mapping(uint256 => Hero) heroes; // by Send ID
        mapping(uint256 => uint16[7]) worn; // by Send ID
        mapping(uint256 => uint256) plotHolder; // plot -> Send ID
        mapping(uint256 => uint64) plotUntil; // plot -> lease end
        mapping(uint256 => uint256) plotOf; // Send ID -> plot (0 = none)
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) granted; // Send ID -> UTC day -> material -> granted
        mapping(bytes32 => bool) batchUsed;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // ids and the catalogue
    // ------------------------------------------------------------------

    function gearId(uint256 itemId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, REALM_BASE | (itemId & 0xffff));
    }

    function materialId(uint256 materialId_) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, REALM_BASE | MATERIAL_BIT | (materialId_ & 0xffff));
    }

    function item(uint256 itemId) internal view returns (Item storage it) {
        if (itemId == 0 || itemId > s().itemCount) revert RealmNoItem(itemId);
        it = s().items[itemId];
    }

    function material(uint256 id) internal view returns (Material storage m) {
        if (id == 0 || id > s().materialCount) revert RealmNoMaterial(id);
        m = s().materials[id];
    }

    function recipe(uint256 id) internal view returns (Recipe storage r) {
        if (id == 0 || id > s().recipeCount) revert RealmNoRecipe(id);
        r = s().recipes[id];
    }

    /// @notice The base stats of a class (hp, atk, def, mag, spd): knight, mage, ranger, rogue.
    function base(uint256 cls) internal pure returns (int256[5] memory b) {
        if (cls == 0) return [int256(120), 10, 10, 2, 4];
        if (cls == 1) return [int256(80), 3, 3, 12, 5];
        if (cls == 2) return [int256(95), 9, 5, 3, 8];
        if (cls == 3) return [int256(90), 9, 4, 2, 10];
        revert RealmBadClass(cls);
    }

    /// @notice A hand item goes in either hand; anything else only in its own slot.
    function fits(uint256 itemSlot, uint256 slot) internal pure returns (bool) {
        if (itemSlot == slot) return true;
        bool hand = itemSlot == SLOT_RHAND || itemSlot == SLOT_LHAND;
        return hand && (slot == SLOT_RHAND || slot == SLOT_LHAND);
    }

    function addItem(uint8 slot, uint8 rarity, int16[5] memory stats, uint256 price, uint32 supply, bool forSale, string memory name)
        internal
        returns (uint256 itemId)
    {
        if (slot >= SLOTS) revert RealmBadSlot(slot);
        if (rarity > LEGENDARY) revert RealmBadRarity(rarity);
        uint256 len = bytes(name).length;
        if (len == 0 || len > MAX_ITEM_NAME) revert RealmBadName();
        for (uint256 i; i < 5; ++i) if (stats[i] > MAX_STAT || stats[i] < -MAX_STAT) revert RealmBadStat(stats[i]);
        // a common is free for every hero: no price, no copies
        if (rarity == COMMON && (price != 0 || supply != 0 || forSale)) revert RealmBadConfig();
        if (rarity != COMMON && supply == 0) revert RealmBadConfig();
        if (price > type(uint128).max) revert RealmBadConfig();
        Storage storage st = s();
        itemId = ++st.itemCount;
        if (itemId > 0xffff) revert RealmBadConfig();
        Item storage it = st.items[itemId];
        it.slot = slot;
        it.rarity = rarity;
        it.stats = stats;
        it.price = uint128(price);
        it.supply = supply;
        it.forSale = forSale;
        it.name = name;
        if (rarity != COMMON) LibLedger.setMeta(gearId(itemId), name, "REALM", 0);
        emit IRealmEvents.RealmItemAdded(itemId, slot, rarity, stats, price, supply, forSale, name);
    }

    function addMaterial(uint32 dailyCap, string memory name) internal returns (uint256 id) {
        uint256 len = bytes(name).length;
        if (len == 0 || len > MAX_ITEM_NAME) revert RealmBadName();
        Storage storage st = s();
        id = ++st.materialCount;
        if (id > 0xffff) revert RealmBadConfig();
        st.materials[id] = Material(dailyCap, name);
        LibLedger.setMeta(materialId(id), name, "REALM", 0);
        emit IRealmEvents.RealmMaterialAdded(id, dailyCap, name);
    }

    function addRecipe(uint16 outItem, uint256 fee, uint16[] memory materials, uint32[] memory amounts) internal returns (uint256 id) {
        Item storage out = item(outItem);
        if (out.rarity == COMMON) revert RealmBadRecipe(); // a common is free already
        uint256 n = materials.length;
        if (n == 0 || n > MAX_RECIPE_LINES || n != amounts.length || fee > type(uint128).max) revert RealmBadRecipe();
        for (uint256 i; i < n; ++i) {
            material(materials[i]);
            if (amounts[i] == 0) revert RealmBadRecipe();
            for (uint256 j; j < i; ++j) if (materials[j] == materials[i]) revert RealmBadRecipe();
        }
        Storage storage st = s();
        id = ++st.recipeCount;
        Recipe storage r = st.recipes[id];
        r.outItem = outItem;
        r.active = true;
        r.fee = uint128(fee);
        r.materials = materials;
        r.amounts = amounts;
        emit IRealmEvents.RealmRecipeAdded(id, outItem, fee, materials, amounts);
    }

    // ------------------------------------------------------------------
    // holdings and stats
    // ------------------------------------------------------------------

    /// @notice How many copies of `itemId` a Send ID holds across its linked wallets (a common: as many as it likes).
    function held(uint256 account, uint256 itemId) internal view returns (uint256 n) {
        Item storage it = item(itemId);
        if (it.rarity == COMMON) return type(uint256).max;
        uint256 id = gearId(itemId);
        address[] storage wallets = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < wallets.length; ++i) n += LibLedger.balanceOf(wallets[i], id);
    }

    /// @notice What a Send ID wears now: a piece it no longer holds enough copies of reads as empty.
    function loadout(uint256 account) internal view returns (uint16[7] memory out) {
        uint16[7] memory w = s().worn[account];
        for (uint256 i; i < SLOTS; ++i) {
            uint16 id = w[i];
            if (id == 0) continue;
            uint256 want;
            for (uint256 j; j < SLOTS; ++j) if (w[j] == id) ++want;
            if (held(account, id) >= want) out[i] = id;
        }
    }

    /// @notice A hero's stats: its class's base plus what it wears and holds (each at least 0).
    function stats(uint256 account) internal view returns (uint256[5] memory out) {
        Hero storage h = s().heroes[account];
        if (!h.joined) revert RealmNoHero(account);
        int256[5] memory b = base(h.cls);
        uint16[7] memory w = loadout(account);
        for (uint256 i; i < SLOTS; ++i) {
            if (w[i] == 0) continue;
            int16[5] storage st = s().items[w[i]].stats;
            for (uint256 k; k < 5; ++k) b[k] += st[k];
        }
        for (uint256 k; k < 5; ++k) out[k] = b[k] > 0 ? uint256(b[k]) : 0;
    }

    // ------------------------------------------------------------------
    // minting
    // ------------------------------------------------------------------

    function mintGear(address to, uint256 itemId, uint256 amount) internal {
        Item storage it = item(itemId);
        if (it.rarity == COMMON) revert RealmBadConfig();
        uint256 left = uint256(it.supply) - it.minted;
        if (amount > left) revert RealmSoldOut(itemId, left);
        it.minted += uint32(amount);
        LibLedger.mint(to, gearId(itemId), amount);
    }

    /// @notice One line of an operator grant: `amount` of material `m` to `to`, within the Send ID's cap for `day`
    ///         (a material named twice in one grant counts twice against it).
    function grant(uint256 account, address to, uint256 day, uint256 m, uint256 amount) internal {
        uint32 cap = material(m).dailyCap;
        uint256 total = s().granted[account][day][m] + amount;
        if (amount == 0 || total > cap) revert RealmBadGrant();
        s().granted[account][day][m] = total;
        LibLedger.mint(to, materialId(m), amount);
    }

    /// @notice The keyless ledger account that keeps a Send ID's granted materials while it has no linked wallet (as
    ///         Season Hall's vault). Only that Send ID's crafting and `realmWithdraw` move them out.
    function vaultOf(uint256 account) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encode("send.kingdoms.realm.vault", account)))));
    }

    /// @notice Where a grant to `account` lands: its first linked wallet, else its vault.
    function deliveryOf(uint256 account) internal view returns (address) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : vaultOf(account);
    }

    function utcDay() internal view returns (uint256) {
        return block.timestamp / 1 days;
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function itemView(uint256 itemId) internal view returns (RealmItemView memory v) {
        Item storage it = item(itemId);
        v = RealmItemView(itemId, it.rarity == COMMON ? 0 : gearId(itemId), it.slot, it.rarity, it.stats, it.price, it.supply, it.minted, it.forSale, it.name);
    }

    function materialView(uint256 id) internal view returns (RealmMaterialView memory v) {
        Material storage m = material(id);
        v = RealmMaterialView(id, materialId(id), m.dailyCap, m.name);
    }

    function recipeView(uint256 id) internal view returns (RealmRecipeView memory v) {
        Recipe storage r = recipe(id);
        v = RealmRecipeView(id, r.outItem, r.active, r.fee, r.materials, r.amounts);
    }

    function heroView(uint256 account) internal view returns (RealmHeroView memory v) {
        Hero storage h = s().heroes[account];
        v = RealmHeroView(account, h.joined, h.cls, h.skin, h.hairStyle, h.hairColor, h.joinedAt, h.name);
    }
}
