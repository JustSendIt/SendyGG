// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibCitadel.sol";

/// @title CitadelViewFacet
/// @notice What the Sendlands hold (contracts/citadel/CITADEL.md): the catalogue, the shops and quests, a Send ID's
///         holdings, XP, levels and quests, and what the operator may still bank today.
contract CitadelViewFacet {
    /// @notice Types, shops and the highest quest id set, and the XP cap per skill per Send ID per UTC day.
    function citadelConfig() external view returns (uint256 types, uint256 shops, uint256 questMax, uint256 xpCap) {
        LibCitadel.Storage storage st = LibCitadel.s();
        return (st.typeCount, st.shopCount, st.questMax, st.xpCap);
    }

    function citadelType(uint16 id) external view returns (CitadelType memory) {
        return LibCitadel.typeOf(id);
    }

    function citadelTypes() external view returns (CitadelType[] memory list) {
        uint256 n = LibCitadel.s().typeCount;
        list = new CitadelType[](n);
        for (uint256 i; i < n; ++i) list[i] = LibCitadel.s().types[i + 1];
    }

    function citadelTypeCount() external view returns (uint256) {
        return LibCitadel.s().typeCount;
    }

    /// @notice The ledger id of type `id`: `makeId(KIND_ITEM, 4 << 200 | id)`.
    function citadelItemId(uint16 id) external pure returns (uint256) {
        return LibCitadel.itemId(id);
    }

    /// @notice Copies of each type in `ids` the Send ID holds, its vault and every linked wallet together.
    function citadelHeldOf(uint256 account, uint16[] calldata ids) external view returns (uint256[] memory held) {
        held = new uint256[](ids.length);
        for (uint256 i; i < ids.length; ++i) held[i] = LibCitadel.held(account, ids[i]);
    }

    /// @notice A Send ID's citadel vault (its bound items, and everything while it has no wallet), and where banks land.
    function citadelVaultOf(uint256 account) external view returns (address vault, address delivery) {
        return (LibCitadel.vaultOf(account), LibCitadel.deliveryOf(account));
    }

    /// @notice A Send ID's XP in each of the 13 skills, by skill index.
    function citadelXpOf(uint256 account) external view returns (uint256[13] memory xp) {
        LibCitadel.Hero storage h = LibCitadel.s().heroes[account];
        for (uint256 i; i < LibCitadel.SKILLS; ++i) xp[i] = h.xp[i];
    }

    /// @notice A Send ID's level (1 to 99) in each of the 13 skills, by skill index.
    function citadelLevelsOf(uint256 account) external view returns (uint8[13] memory levels) {
        LibCitadel.Hero storage h = LibCitadel.s().heroes[account];
        for (uint256 i; i < LibCitadel.SKILLS; ++i) levels[i] = uint8(LibCitadel.levelOf(h.xp[i]));
    }

    /// @notice The XP table: the total XP to reach each level, 0 to 99 (the catalogue's `xp`).
    function citadelXpTable() external pure returns (uint256[100] memory table) {
        for (uint256 l; l <= LibCitadel.MAX_LEVEL; ++l) table[l] = LibCitadel.xpFor(l);
    }

    /// @notice The level `xp` total XP reaches (1 to 99).
    function citadelLevelOf(uint256 xp) external pure returns (uint256) {
        return LibCitadel.levelOf(xp);
    }

    /// @notice A Send ID's quests done (quest id q is bit q % 256 of word q / 256) and its quest points.
    function citadelQuestsOf(uint256 account) external view returns (uint256[] memory bits, uint256 points) {
        LibCitadel.Storage storage st = LibCitadel.s();
        bits = new uint256[]((st.questMax >> 8) + 1);
        for (uint256 w; w < bits.length; ++w) bits[w] = st.questBits[account][w];
        points = st.heroes[account].questPoints;
    }

    /// @notice A quest as the owner set it: whether it exists, whether it is daily, and its points.
    function citadelQuestInfo(uint16 questId) external view returns (bool set, bool daily, uint16 points) {
        LibCitadel.Quest storage q = LibCitadel.s().quests[questId];
        return (q.set, q.daily, q.points);
    }

    /// @notice The UTC day (days since 1970) a Send ID last did daily quest `questId`, or the largest uint for never.
    function citadelQuestDayOf(uint256 account, uint16 questId) external view returns (uint256) {
        uint256 d = LibCitadel.s().questDay[account][questId];
        return d == 0 ? type(uint256).max : d - 1;
    }

    function citadelShop(uint16 shop) external view returns (CitadelShopView memory) {
        return LibCitadel.shopView(shop);
    }

    function citadelShops() external view returns (CitadelShopView[] memory list) {
        uint256 n = LibCitadel.s().shopCount;
        list = new CitadelShopView[](n);
        for (uint256 i; i < n; ++i) list[i] = LibCitadel.shopView(i + 1);
    }

    /// @notice What the operator banked a Send ID of type `id` today (UTC) against the daily cap, and what is left of it.
    function citadelBankedToday(uint256 account, uint16 id) external view returns (uint256 banked, uint256 left) {
        uint32 cap = LibCitadel.typeOf(id).dailyCap;
        banked = LibCitadel.s().banked[account][LibCitadel.utcDay()][id];
        left = banked >= cap ? 0 : cap - banked;
    }

    /// @notice A Send ID's re-bank allowance of type `id` (what its deposits took out, banked again outside the caps).
    function citadelAllowance(uint256 account, uint16 id) external view returns (uint256) {
        return LibCitadel.s().allowance[account][id];
    }

    /// @notice For each type in `ids`, the most one bank may carry for the Send ID now: allowance plus today's cap left.
    function citadelBankRoomOf(uint256 account, uint16[] calldata ids) external view returns (uint256[] memory room) {
        room = new uint256[](ids.length);
        for (uint256 i; i < ids.length; ++i) room[i] = LibCitadel.bankRoom(account, ids[i]);
    }

    function citadelBatchUsed(bytes32 batch) external view returns (bool) {
        return LibCitadel.s().batchUsed[batch];
    }
}
