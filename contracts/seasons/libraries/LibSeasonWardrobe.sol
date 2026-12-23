// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibWardrobe, WardrobeType} from "../../sendlings/libraries/LibWardrobe.sol";
import {LibSeasons, SEASON_WEEKS, SeasonBadItem} from "./LibSeasons.sol";

// The first Season Hall item idx that is a wardrobe piece (idx 0–3 are Season Hall's own head, face, back and trail).
uint256 constant SEASON_PIECE_MIN_IDX = 4;
// How many wardrobe-piece slots a week has: idx 4 body, 5 face (eyes until 2026-12-02), 6 left hand, 7 right hand, 8 pet,
// 9 Vehicle wrap.
uint256 constant SEASON_PIECES = 6;

/// @notice A week's wardrobe piece names a type that doesn't exist or doesn't go in its slot.
error SeasonPieceBadType(uint256 idx, uint256 typeId);
/// @notice More weeks than the season has, from `firstWeek`.
error SeasonPieceBadWeeks(uint256 firstWeek, uint256 count);

interface ISeasonPieceEvents {
    event SeasonPiecesSet(uint256 indexed season, uint256 indexed week, uint16[6] types);
    event SeasonPieceDelivered(uint256 indexed account, uint256 indexed itemId, uint256 indexed typeId, address to);
}

/// @title Season Hall's wardrobe pieces: the six Sendling slots its own items don't fill
/// @notice Each week of a season names one wardrobe type (contracts/sendlings/WARDROBE.md) for each of item idx 4–9
///         (body, face, left hand, right hand, pet, Vehicle wrap; 0: none that week). Claiming such an item
///         (seasonClaimItem, with the same week, XP and once-per-account rules as Season Hall's own) mints one copy of
///         that type through the wardrobe's diamond-only path (MINT_HOOK, within the type's supply cap) where Season
///         Hall's own items land, so a Sendling wears it at the Fitting Room like any wardrobe copy. Season Hall's own
///         items, their ledger ids and the account look are unchanged.
library LibSeasonWardrobe {
    bytes32 internal constant STORAGE_POSITION = 0x7f650197a0ed73c3044f2cfc4d9b78ed5f0d81c5aab6436f26927b9a8c6b4900;

    /// @custom:storage-location erc7201:send.seasons.wardrobe
    struct Storage {
        mapping(uint256 => mapping(uint256 => uint256)) pieces; // season => week => six 16-bit type ids, idx 4 lowest
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The wardrobe type item `idx` (4–9) of `season`'s `week` mints, or 0 (none named).
    function typeAt(uint256 season, uint256 week, uint256 idx) internal view returns (uint256) {
        if (idx < SEASON_PIECE_MIN_IDX || idx >= SEASON_PIECE_MIN_IDX + SEASON_PIECES) return 0;
        return (s().pieces[season][week] >> (16 * (idx - SEASON_PIECE_MIN_IDX))) & 0xffff;
    }

    /// @notice `season`'s pieces, week by week (weeks 1–13 at 0–12).
    function weeksOf(uint256 season) internal view returns (uint16[6][13] memory out) {
        for (uint256 w; w < SEASON_WEEKS; ++w) {
            uint256 v = s().pieces[season][w + 1];
            for (uint256 k; k < SEASON_PIECES; ++k) out[w][k] = uint16(v >> (16 * k));
        }
    }

    /// @notice Names the pieces of `season`'s weeks `firstWeek`, `firstWeek + 1`, … (each a type that goes in its
    ///         slot, or 0).
    function set(uint256 season, uint256 firstWeek, uint16[6][] calldata byWeek) internal {
        if (firstWeek == 0 || byWeek.length == 0 || firstWeek + byWeek.length - 1 > SEASON_WEEKS) revert SeasonPieceBadWeeks(firstWeek, byWeek.length);
        for (uint256 i; i < byWeek.length; ++i) {
            uint256 v;
            for (uint256 k; k < SEASON_PIECES; ++k) {
                uint256 t = byWeek[i][k];
                if (t != 0 && !fits(SEASON_PIECE_MIN_IDX + k, t)) revert SeasonPieceBadType(SEASON_PIECE_MIN_IDX + k, t);
                v |= t << (16 * k);
            }
            s().pieces[season][firstWeek + i] = v;
            emit ISeasonPieceEvents.SeasonPiecesSet(season, firstWeek + i, byWeek[i]);
        }
    }

    /// @notice Does wardrobe type `typeId` go in item `idx`'s slot? One slot only (a two-handed toy never); an
    ///         either-hand type in either hand.
    function fits(uint256 idx, uint256 typeId) internal view returns (bool) {
        if (!LibWardrobe.exists(typeId)) return false;
        WardrobeType storage t = LibWardrobe.typeOf(typeId);
        uint16 right = LibWardrobe.bit(LibWardrobe.SLOT_HAND_RIGHT);
        if (idx == 6) return t.slots == LibWardrobe.bit(LibWardrobe.SLOT_HAND_LEFT) || (t.eitherHand && t.slots == right);
        if (idx == 7) return t.slots == right;
        uint256 slot = idx == 4 ? LibWardrobe.SLOT_BODY : idx == 5 ? LibWardrobe.SLOT_FACE : idx == 8 ? LibWardrobe.SLOT_PET : LibWardrobe.SLOT_BACKDROP;
        return !t.eitherHand && t.slots == LibWardrobe.bit(slot);
    }

    /// @notice Mints `account`'s claim of item `itemId` (idx 4–9): the wardrobe type its week names there (none: no such
    ///         item, SeasonBadItem).
    function deliverClaim(uint256 account, uint256 itemId) internal {
        uint256 typeId = typeAt(itemId >> 16, (itemId >> 8) & 0xff, itemId & 0xff);
        if (typeId == 0) revert SeasonBadItem(itemId);
        deliver(account, itemId, typeId);
    }

    /// @notice Mints `account`'s claim of item `itemId`: one copy of wardrobe type `typeId`, where Season Hall's own
    ///         items land (the calling wallet, else the account's first linked wallet, else its vault). Refused while
    ///         the wardrobe is paused.
    function deliver(uint256 account, uint256 itemId, uint256 typeId) internal {
        LibGuard.enforceNotPaused(LibWardrobe.MODULE);
        address to = LibSeasons.deliveryOf(account);
        LibWardrobe.mint(to, typeId, 1, LibWardrobe.MINT_HOOK);
        emit ISeasonPieceEvents.SeasonPieceDelivered(account, itemId, typeId, to);
    }
}
