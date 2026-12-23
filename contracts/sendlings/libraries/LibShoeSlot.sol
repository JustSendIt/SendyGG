// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibWardrobe, WardrobeType} from "./LibWardrobe.sol";
import {
    LibSeasons,
    SeasonRules,
    SEASON_WEEKS,
    SEASON_CLAIM_GRACE,
    SeasonBadItem,
    SeasonItemNotReleased,
    SeasonClaimsClosed,
    SeasonAlreadyOwned,
    SeasonNotEnoughXp
} from "../../seasons/libraries/LibSeasons.sol";
import {LibSeasonWardrobe} from "../../seasons/libraries/LibSeasonWardrobe.sol";

/// @notice A week's shoes name a type that doesn't exist or doesn't go on the feet alone.
error ShoeSlotBadType(uint256 week, uint256 typeId);
/// @notice More weeks than a season has, from `firstWeek`.
error ShoeSlotBadWeeks(uint256 firstWeek, uint256 count);

interface IShoeSlotEvents {
    /// @notice Week `week` of `season` hands out one copy of wardrobe type `typeId`, a pair of shoes (0: none that week).
    event ShoeSlotShoesSet(uint256 indexed season, uint256 indexed week, uint256 typeId);
    /// @notice Send ID `account` claimed shoes item `itemId` (`season << 16 | week << 8 | 10`): one copy of `typeId`,
    ///         delivered where Season Hall's items land (Season Hall's SeasonPieceDelivered says where).
    event ShoeSlotClaimed(uint256 indexed account, uint256 indexed itemId, uint256 indexed typeId);
}

/**
 * @title  LibShoeSlot
 * @notice The Sendling's shoe slot (the owner, 2026-12-04: "a shoe slot", shoes "claimable in Send Season Hall"). Slot
 *         10, a spare one, is the feet's (`LibWardrobe.SLOT_FEET`): a wardrobe type whose mask is that slot alone is a
 *         pair of shoes, worn like any wardrobe copy (the wardrobe needs no change: a type's mask already says where it
 *         goes). Season Hall hands out a pair a week as it hands out its other wardrobe pieces (SEASONS.md "Wardrobe
 *         pieces"): the owner names each week's shoes (`seasonSetShoes`), and a Send ID claims them once, as item
 *         `season << 16 | week << 8 | 10` (idx 10, after Season Hall's 0–9), on Season Hall's terms: the week has
 *         opened, the account's season XP reaches `xpNeeded(week, 10)`, the season ended no more than 14 days ago. The
 *         claim mints one copy through Season Hall's own path (`LibSeasonWardrobe.deliver`: the wardrobe's diamond-only
 *         mint, within the type's supply cap, where Season Hall's items land). Season Hall itself is unchanged: its
 *         items, claim bits, ledger ids and views; this module keeps its own record of the shoes claimed.
 */
library LibShoeSlot {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.shoeslot")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x3ece5cf076f5c4a44f17f637ca9c948046c73c0384c5a8c89adbbb3173ed1200;
    /// @dev Shoes are Season Hall's item idx 10 (its own are 0–3, its wardrobe pieces 4–9, its crowns 252–255).
    uint256 internal constant SHOES_IDX = 10;

    /// @custom:storage-location erc7201:send.sendlings.shoeslot
    struct Storage {
        mapping(uint256 => uint256) shoes; // season => thirteen 16-bit type ids, week 1 lowest
        mapping(uint256 => mapping(uint256 => uint256)) claimed; // account => season => a bit per week (week 1 bit 0)
        uint256 claims;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice Is wardrobe type `typeId` a pair of shoes: there, and filling the feet slot alone?
    function fits(uint256 typeId) internal view returns (bool) {
        if (!LibWardrobe.exists(typeId)) return false;
        WardrobeType storage t = LibWardrobe.typeOf(typeId);
        return !t.eitherHand && t.slots == LibWardrobe.bit(LibWardrobe.SLOT_FEET);
    }

    /// @notice The shoes week `week` (1–13) of `season` hands out, or 0.
    function typeAt(uint256 season, uint256 week) internal view returns (uint256) {
        if (week == 0 || week > SEASON_WEEKS) return 0;
        return (s().shoes[season] >> (16 * (week - 1))) & 0xffff;
    }

    /// @notice `season`'s shoes, weeks 1–13 at 0–12.
    function weeksOf(uint256 season) internal view returns (uint16[13] memory out) {
        uint256 v = s().shoes[season];
        for (uint256 w; w < SEASON_WEEKS; ++w) out[w] = uint16(v >> (16 * w));
    }

    /// @notice Names the shoes of `season`'s weeks `firstWeek`, `firstWeek + 1`, … (each a pair of shoes, or 0).
    function set(uint256 season, uint256 firstWeek, uint16[] calldata types) internal {
        if (firstWeek == 0 || types.length == 0 || firstWeek + types.length - 1 > SEASON_WEEKS) revert ShoeSlotBadWeeks(firstWeek, types.length);
        uint256 v = s().shoes[season];
        for (uint256 i; i < types.length; ++i) {
            uint256 week = firstWeek + i;
            uint256 t = types[i];
            if (t != 0 && !fits(t)) revert ShoeSlotBadType(week, t);
            uint256 at = 16 * (week - 1);
            v = (v & ~(uint256(0xffff) << at)) | (t << at);
            emit IShoeSlotEvents.ShoeSlotShoesSet(season, week, t);
        }
        s().shoes[season] = v;
    }

    /// @notice `account` claims shoes item `itemId` on Season Hall's terms, once; one copy lands where its items do.
    function claim(uint256 account, uint256 itemId) internal {
        (uint256 season, uint256 week, uint256 idx) = LibSeasons.split(itemId);
        if (idx != SHOES_IDX) revert SeasonBadItem(itemId);
        uint256 typeId = typeAt(season, week);
        if (typeId == 0) revert SeasonBadItem(itemId);
        uint256 releasedAt = LibSeasons.weekStart(season, week);
        if (block.timestamp < releasedAt) revert SeasonItemNotReleased(itemId, releasedAt);
        uint256 closesAt = LibSeasons.endOf(season) + SEASON_CLAIM_GRACE;
        if (block.timestamp >= closesAt) revert SeasonClaimsClosed(season, closesAt);
        Storage storage st = s();
        uint256 bit = 1 << (week - 1);
        if (st.claimed[account][season] & bit != 0) revert SeasonAlreadyOwned(itemId);
        (SeasonRules memory r,) = LibSeasons.rulesFor(season);
        uint256 needed = LibSeasons.xpNeeded(r, week, SHOES_IDX);
        uint256 xp = LibSeasons.s().xp[season][account];
        if (xp < needed) revert SeasonNotEnoughXp(itemId, xp, needed);
        st.claimed[account][season] |= bit;
        ++st.claims;
        emit IShoeSlotEvents.ShoeSlotClaimed(account, itemId, typeId);
        LibSeasonWardrobe.deliver(account, itemId, typeId);
    }
}
