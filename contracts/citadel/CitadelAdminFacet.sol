// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibCitadel.sol";

/**
 * @title CitadelAdminFacet
 * @notice The owner's desk for the Sendlands (contracts/citadel/CITADEL.md): the catalogue, the shops, the quests and
 *         the XP cap. An added type's skill, tier, level, kind, slot, stats and name never change; its value, daily
 *         cap and bound flag may. Nothing here moves a player's items, XP or quests.
 */
contract CitadelAdminFacet is Guarded, ICitadelEvents {
    /// @notice Adds one item type (ids run on: the catalogue's position + 1).
    function citadelAddType(CitadelType calldata t) external onlyOwner returns (uint256) {
        return LibCitadel.addType(t);
    }

    /// @notice Adds item types in order (the seed's batches); returns the first new id.
    function citadelAddTypes(CitadelType[] calldata ts) external onlyOwner returns (uint256 first) {
        first = LibCitadel.s().typeCount + 1;
        for (uint256 i; i < ts.length; ++i) LibCitadel.addType(ts[i]);
    }

    /// @notice A type's Sparks value (above 0), its daily bank cap and whether it is bound. Nothing else changes.
    function citadelSetType(uint16 id, uint64 value, uint32 dailyCap, bool bound) external onlyOwner {
        CitadelType storage t = LibCitadel.typeOf(id);
        if (value == 0) revert CitadelBadType();
        t.value = value;
        t.dailyCap = dailyCap;
        t.bound = bound;
        emit CitadelTypeSet(id, value, dailyCap, bound);
    }

    /// @notice Opens or closes shop `shop` and sets its whole stock (at most 64 types, none bound). The next id
    ///         (the shop count + 1) adds a shop.
    function citadelSetShop(uint16 shop, bool open, uint16[] calldata stock) external onlyOwner {
        LibCitadel.Storage storage st = LibCitadel.s();
        if (shop == 0 || shop > st.shopCount + 1) revert CitadelNoShop(shop);
        if (stock.length > LibCitadel.MAX_STOCK) revert CitadelBadLines();
        if (shop > st.shopCount) st.shopCount = shop;
        LibCitadel.Shop storage sh = st.shops[shop];
        for (uint256 i; i < sh.stock.length; ++i) delete st.stocked[shop][sh.stock[i]];
        for (uint256 i; i < stock.length; ++i) {
            if (LibCitadel.typeOf(stock[i]).bound) revert CitadelBound(stock[i]);
            st.stocked[shop][stock[i]] = true;
        }
        sh.open = open;
        sh.stock = stock;
        emit CitadelShopSet(shop, open, stock);
    }

    /// @notice Sets quests (the seed's batch): each id's points and whether it is a daily quest.
    function citadelSetQuests(uint16[] calldata questIds, uint16[] calldata points, bool[] calldata daily) external onlyOwner {
        uint256 n = questIds.length;
        if (n != points.length || n != daily.length) revert CitadelBadLines();
        for (uint256 i; i < n; ++i) LibCitadel.setQuest(questIds[i], points[i], daily[i]);
    }

    /// @notice Whether quest `questId` (already set) is a daily quest, recorded once each UTC day.
    function citadelSetDaily(uint16 questId, bool daily) external onlyOwner {
        LibCitadel.Quest storage q = LibCitadel.questOf(questId);
        LibCitadel.setQuest(questId, q.points, daily);
    }

    /// @notice The most XP the operator may record a Send ID in one skill a UTC day (1 to 100,000,000).
    function citadelSetXpCap(uint256 cap) external onlyOwner {
        if (cap == 0 || cap > LibCitadel.MAX_XP_CAP) revert CitadelBadConfig();
        LibCitadel.s().xpCap = cap;
        emit CitadelXpCapSet(cap);
    }
}
