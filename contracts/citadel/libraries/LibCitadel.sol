// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";

error CitadelAlreadyInitialized();
error CitadelNoType(uint256 id);
error CitadelBadType();
error CitadelBadName();
error CitadelBadLines();
error CitadelBadAmount(uint256 amount);
error CitadelBatchUsed(bytes32 batch);
error CitadelNoAccount(uint256 account);
error CitadelOverCap(uint256 id, uint256 amount, uint256 room);
error CitadelBound(uint256 id);
error CitadelNotYourWallet(address wallet, uint256 account);
error CitadelNoShop(uint256 shop);
error CitadelShopClosed(uint256 shop);
error CitadelNotStocked(uint256 shop, uint256 id);
error CitadelLevelTooLow(uint256 id, uint256 need, uint256 have);
error CitadelTooLittle(uint256 given, uint256 wanted);
error CitadelBadSkill(uint256 skill);
error CitadelXpOverCap(uint256 skill, uint256 amount, uint256 room);
error CitadelNoQuest(uint256 questId);
error CitadelQuestRepeat(uint256 account, uint256 questId);
error CitadelBadConfig();

/// @notice One item type of the Sendlands catalogue (game/public/meta/citadel-catalogue.json), as added and as read.
struct CitadelType {
    uint8 skill; // the skill index: attack 0 .. spirit 12 (SPEC.md "Shared sources")
    uint8 tier; // 1 Spark .. 10
    uint8 level; // the level in `skill` it needs (to wear, or to barter for with Trading)
    uint8 kind; // 0 material, 1 tool, 2 gear, 3 supply, 4 relic, 5 key
    uint8 slot; // 0 none, 1 rhand, 2 lhand, 3 head, 4 body, 5 feet, 6 relic, 7 tool
    bool bound; // never tradeable: banked into the vault, never withdrawn, given or taken at a shop
    int16 atk;
    int16 def;
    int16 mag;
    int16 hp;
    uint16 bonusBps; // a tool's or relic's bonus
    uint64 value; // Sparks: the world value an NPC barter weighs
    uint32 dailyCap; // the most the operator may bank one Send ID in a UTC day (past its re-bank allowance)
    string name;
}

/// @notice An NPC shop of Barter Row (or a merchant outside the walls) and what it stocks.
struct CitadelShopView {
    uint256 id;
    bool open;
    uint16[] stock;
}

interface ICitadelEvents {
    event CitadelTypeAdded(uint256 indexed id, CitadelType t);
    event CitadelTypeSet(uint256 indexed id, uint64 value, uint32 dailyCap, bool bound);
    event CitadelShopSet(uint256 indexed shop, bool open, uint16[] stock);
    event CitadelQuestSet(uint256 indexed questId, uint16 points, bool daily);
    event CitadelXpCapSet(uint256 cap);
    event CitadelBanked(uint256 indexed account, address indexed to, bytes32 indexed batch, uint16[] ids, uint256[] amounts);
    event CitadelDeposited(uint256 indexed account, uint16[] ids, uint256[] amounts, address indexed holder);
    event CitadelWithdrawn(uint256 indexed account, address indexed wallet, uint256 indexed id, uint256 amount);
    event CitadelBartered(
        uint256 indexed account,
        uint256 indexed shop,
        address indexed holder,
        uint16[] giveIds,
        uint256[] giveAmounts,
        uint16 wantId,
        uint256 wantAmount,
        uint256 given,
        uint256 taken
    );
    event CitadelXpRecorded(uint256 indexed account, bytes32 indexed batch, uint8[] skills, uint256[] xp);
    event CitadelLeveled(uint256 indexed account, uint256 indexed skill, uint256 from, uint256 to);
    event CitadelQuestDone(uint256 indexed account, uint256 indexed questId, uint256 points, uint256 day);
}

/**
 * @title LibCitadel
 * @notice The Sendlands (contracts/citadel/CITADEL.md): the on-chain half of the open world around the Citadel. Item
 *         types and their copies, the operator's capped banking, the re-bank allowance deposits earn, NPC barter by
 *         Sparks, skill XP and levels, and quests live here; the pack, positions, fights, nodes, graves and the world
 *         state are the game server's.
 * @dev    Ledger ids live in `KIND_ITEM` with `CITADEL_BASE` (4 << 200) in the sub-id: item `id` is
 *         `CITADEL_BASE | id` (the Sendlings group holds 1 << 200 and 2 << 200, the Kingdom Realm 3 << 200).
 */
library LibCitadel {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.universe.citadel")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x515ec15ab3d06173a2c2ad0013080a70980c70f929eabb71767da1ca363b0200;

    /// @dev Pause key (and reentrancy lock) of the module.
    bytes32 internal constant MODULE = "universe.citadel";

    uint256 internal constant CITADEL_BASE = 4 << 200;

    uint256 internal constant SKILLS = 13;
    uint256 internal constant TRADING = 8;
    uint256 internal constant MAX_LEVEL = 99;
    uint256 internal constant MAX_TIER = 10;
    uint256 internal constant KINDS = 6;
    uint256 internal constant SLOTS = 8;
    uint256 internal constant MAX_NAME = 32;
    uint256 internal constant MAX_BPS = 10_000;
    /// @dev Lines in one bank, deposit, barter or XP record (a pack has 28 slots).
    uint256 internal constant MAX_LINES = 32;
    /// @dev The most of one line: below 2^64, so value (uint64) × amount stays below 2^128 and a barter's sum of
    ///      at most MAX_LINES of them can't overflow.
    uint256 internal constant MAX_AMOUNT = type(uint64).max;
    uint256 internal constant MAX_STOCK = 64;
    uint256 internal constant DEFAULT_XP_CAP = 2_000_000;
    uint256 internal constant MAX_XP_CAP = 100_000_000;
    /// @dev The most `game.citadel.level` earns one XP record pays (each earn needs its own allowance of gas).
    uint256 internal constant MAX_LEVEL_EARNS = 4;

    /// @dev xp[L] for L = 0..99, three bytes each: the total XP to reach level L (catalogue `xp`, written by
    ///      game/tools/citadel-catalogue.mjs). xp[99] is 13,034,431.
    bytes internal constant XP_TABLE =
        hex"0000000000000000530000ae00011400018400020000028a0003210003c900048200054e00063000072900083b00096b000aba000c2b000dc3000f8500117600139a0015f8001893001b74001ea2002224002602002a48002eff0034330039f1004048004747004f000057860060ef006b510076c800837000916800a0d300b1d900c4a300d96100f04801098f012577014446016649018bd501b54901e30c021592024d58028aec02cee80319f6036cd203c84e042d4e049cd00517ec059fd70635e706db9407927e085c71093b680a31930b415b0c6d6d0db8b90f267f10ba5612783514647b1683fd18dc101b72981e4e142175b224f15f28c9da2d08cd31b8e236e5e03c9cc642ebf049e33751941c5a11ef6372056dcbed7939a685d7e693c661a32815b423a6c6e3bf";

    struct Shop {
        bool open;
        uint16[] stock;
    }

    struct Quest {
        bool set;
        bool daily;
        uint16 points;
    }

    struct Hero {
        uint64[13] xp; // by skill index
        uint32 questPoints;
    }

    /// @custom:storage-location erc7201:send.universe.citadel
    struct Storage {
        bool initialized;
        uint256 xpCap; // XP per skill per Send ID per UTC day
        uint256 typeCount;
        uint256 shopCount;
        uint256 questMax; // the highest quest id set
        mapping(uint256 => CitadelType) types;
        mapping(uint256 => Shop) shops;
        mapping(uint256 => mapping(uint256 => bool)) stocked; // shop -> type -> stocked
        mapping(uint256 => Quest) quests;
        mapping(uint256 => Hero) heroes; // by Send ID
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) banked; // Send ID -> UTC day -> type -> banked
        mapping(uint256 => mapping(uint256 => uint256)) allowance; // Send ID -> type -> re-bank allowance
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint256))) xpToday; // Send ID -> UTC day -> skill -> XP
        mapping(uint256 => mapping(uint256 => uint256)) questBits; // Send ID -> word -> bits (quest id q at bit q)
        mapping(uint256 => mapping(uint256 => uint256)) questDay; // Send ID -> quest -> UTC day + 1 last recorded
        mapping(bytes32 => bool) batchUsed; // banks and XP records together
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

    function itemId(uint256 id) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, CITADEL_BASE | (id & 0xffff));
    }

    function typeOf(uint256 id) internal view returns (CitadelType storage t) {
        if (id == 0 || id > s().typeCount) revert CitadelNoType(id);
        t = s().types[id];
    }

    function addType(CitadelType calldata t) internal returns (uint256 id) {
        if (t.skill >= SKILLS || t.tier == 0 || t.tier > MAX_TIER || t.level == 0 || t.level > MAX_LEVEL) revert CitadelBadType();
        if (t.kind >= KINDS || t.slot >= SLOTS || t.bonusBps > MAX_BPS || t.value == 0) revert CitadelBadType();
        uint256 len = bytes(t.name).length;
        if (len == 0 || len > MAX_NAME) revert CitadelBadName();
        Storage storage st = s();
        id = ++st.typeCount;
        if (id > 0xffff) revert CitadelBadConfig();
        st.types[id] = t;
        LibLedger.setMeta(itemId(id), t.name, "CITADEL", 0);
        emit ICitadelEvents.CitadelTypeAdded(id, t);
    }

    function shopOf(uint256 shop) internal view returns (Shop storage sh) {
        if (shop == 0 || shop > s().shopCount) revert CitadelNoShop(shop);
        sh = s().shops[shop];
    }

    function questOf(uint256 questId) internal view returns (Quest storage q) {
        q = s().quests[questId];
        if (!q.set) revert CitadelNoQuest(questId);
    }

    function setQuest(uint256 questId, uint16 points, bool daily) internal {
        if (questId == 0 || questId > 0xffff) revert CitadelNoQuest(questId);
        Storage storage st = s();
        st.quests[questId] = Quest(true, daily, points);
        if (questId > st.questMax) st.questMax = questId;
        emit ICitadelEvents.CitadelQuestSet(questId, points, daily);
    }

    // ------------------------------------------------------------------
    // XP and levels
    // ------------------------------------------------------------------

    /// @notice The total XP to reach `level` (0 to 99).
    function xpFor(uint256 level) internal pure returns (uint256) {
        if (level > MAX_LEVEL) revert CitadelBadConfig();
        return _at(XP_TABLE, level);
    }

    /// @notice The highest level L (1 to 99) with xpFor(L) <= xp.
    function levelOf(uint256 xp) internal pure returns (uint256 lo) {
        bytes memory t = XP_TABLE;
        lo = 1;
        uint256 hi = MAX_LEVEL;
        while (lo < hi) {
            uint256 mid = (lo + hi + 1) / 2;
            if (_at(t, mid) <= xp) lo = mid;
            else hi = mid - 1;
        }
    }

    function _at(bytes memory t, uint256 level) private pure returns (uint256) {
        uint256 i = level * 3;
        return (uint256(uint8(t[i])) << 16) | (uint256(uint8(t[i + 1])) << 8) | uint256(uint8(t[i + 2]));
    }

    function levelIn(uint256 account, uint256 skill) internal view returns (uint256) {
        return levelOf(s().heroes[account].xp[skill]);
    }

    /// @notice Adds `amount` XP to `skill` within today's cap (an amount past what is left is refused, never trimmed).
    /// @return from the level before, `to` the level after
    function addXp(uint256 account, uint256 day, uint256 skill, uint256 amount) internal returns (uint256 from, uint256 to) {
        if (skill >= SKILLS) revert CitadelBadSkill(skill);
        Storage storage st = s();
        uint256 today = st.xpToday[account][day][skill];
        uint256 room = st.xpCap > today ? st.xpCap - today : 0;
        if (amount == 0 || amount > room) revert CitadelXpOverCap(skill, amount, room);
        st.xpToday[account][day][skill] = today + amount;
        Hero storage h = st.heroes[account];
        uint256 xp = h.xp[skill];
        from = levelOf(xp);
        xp += amount; // at most MAX_XP_CAP a day: uint64 holds billions of years of it
        h.xp[skill] = uint64(xp);
        to = levelOf(xp);
    }

    // ------------------------------------------------------------------
    // holdings, banking and spending
    // ------------------------------------------------------------------

    /// @notice The keyless ledger account that keeps a Send ID's citadel items while it has no linked wallet, and its
    ///         bound items always. Only that Send ID's deposits, barters and `citadelWithdraw` move them out.
    function vaultOf(uint256 account) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encode("send.universe.citadel.vault", account)))));
    }

    /// @notice Where a bank to `account` lands: its first linked wallet, else its vault.
    function deliveryOf(uint256 account) internal view returns (address) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : vaultOf(account);
    }

    /// @notice The holder a move by `account` spends from and pays to: its vault inside a relay, else the wallet
    ///         that signed (`actor()` already refused a self-call that isn't a relay).
    function source(uint256 account) internal view returns (address) {
        return msg.sender == address(this) ? vaultOf(account) : msg.sender;
    }

    /// @notice Copies of type `id` a Send ID holds: its vault and every linked wallet together.
    function held(uint256 account, uint256 id) internal view returns (uint256 n) {
        uint256 lid = itemId(id);
        n = LibLedger.balanceOf(vaultOf(account), lid);
        address[] storage wallets = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < wallets.length; ++i) n += LibLedger.balanceOf(wallets[i], lid);
    }

    /// @notice What the operator may bank of type `id` for a Send ID today: its re-bank allowance and the cap left.
    function bankRoom(uint256 account, uint256 id) internal view returns (uint256) {
        Storage storage st = s();
        uint256 cap = typeOf(id).dailyCap;
        uint256 done = st.banked[account][utcDay()][id];
        return st.allowance[account][id] + (done >= cap ? 0 : cap - done);
    }

    function useBatch(bytes32 batch) internal {
        Storage storage st = s();
        if (st.batchUsed[batch]) revert CitadelBatchUsed(batch);
        st.batchUsed[batch] = true;
    }

    function checkAmount(uint256 amount) internal pure {
        if (amount == 0 || amount > MAX_AMOUNT) revert CitadelBadAmount(amount);
    }

    /// @notice One line of a bank: the allowance first, then the type's daily cap; minted to `to` (a bound type: to
    ///         the vault). A type named twice in one bank counts twice.
    function bank(uint256 account, uint256 day, uint256 id, uint256 amount, address to) internal {
        CitadelType storage t = typeOf(id);
        checkAmount(amount);
        Storage storage st = s();
        uint256 allow = st.allowance[account][id];
        uint256 fromAllow = amount < allow ? amount : allow;
        if (fromAllow != 0) st.allowance[account][id] = allow - fromAllow;
        uint256 rest = amount - fromAllow;
        if (rest != 0) {
            uint256 done = st.banked[account][day][id];
            if (done + rest > t.dailyCap) revert CitadelOverCap(id, amount, fromAllow + (done >= t.dailyCap ? 0 : t.dailyCap - done));
            st.banked[account][day][id] = done + rest;
        }
        LibLedger.mint(t.bound ? vaultOf(account) : to, itemId(id), amount);
    }

    /// @notice Burns `amount` of type `id`: from the vault first, then from `holder` (a relayed move's holder is the
    ///         vault itself).
    function take(address vault, address holder, uint256 id, uint256 amount) internal {
        uint256 lid = itemId(id);
        uint256 fromVault = LibLedger.balanceOf(vault, lid);
        if (fromVault > amount || holder == vault) fromVault = amount;
        if (fromVault != 0) LibLedger.burn(vault, lid, fromVault);
        if (amount > fromVault) LibLedger.burn(holder, lid, amount - fromVault);
    }

    /// @notice A barter's wanted side: the shop open and stocking `wantId`, the type not bound, the Send ID's level in
    ///         its skill or in Trading at least the type's level. Returns the Sparks it costs.
    function wanted(uint256 account, uint256 shop, uint256 wantId, uint256 wantAmount) internal view returns (uint256) {
        if (!shopOf(shop).open) revert CitadelShopClosed(shop);
        if (!s().stocked[shop][wantId]) revert CitadelNotStocked(shop, wantId);
        CitadelType storage want = typeOf(wantId);
        if (want.bound) revert CitadelBound(wantId);
        checkAmount(wantAmount);
        uint256 lvl = levelIn(account, want.skill);
        uint256 trading = levelIn(account, TRADING);
        if (trading > lvl) lvl = trading;
        if (lvl < want.level) revert CitadelLevelTooLow(wantId, want.level, lvl);
        return uint256(want.value) * wantAmount;
    }

    /// @notice A barter's give lines: each burned (vault first, then `holder`); returns their Sparks.
    function give(address vault, address holder, uint16[] calldata ids, uint256[] calldata amounts, uint256 wantId) internal returns (uint256 given) {
        uint256 n = ids.length;
        if (n == 0 || n > MAX_LINES || n != amounts.length) revert CitadelBadLines();
        for (uint256 i; i < n; ++i) {
            uint256 id = ids[i];
            CitadelType storage t = typeOf(id);
            if (t.bound) revert CitadelBound(id);
            if (id == wantId) revert CitadelBadLines();
            checkAmount(amounts[i]);
            given += uint256(t.value) * amounts[i];
            take(vault, holder, id, amounts[i]);
        }
    }

    function utcDay() internal view returns (uint256) {
        return block.timestamp / 1 days;
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function shopView(uint256 shop) internal view returns (CitadelShopView memory v) {
        Shop storage sh = shopOf(shop);
        v = CitadelShopView(shop, sh.open, sh.stock);
    }
}
