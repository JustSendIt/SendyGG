// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./LibSendling.sol";
import {LibSendlingElements} from "./LibSendlingElements.sol";
import {LibWardrobe, WardrobeType} from "./LibWardrobe.sol";
import {LibWearables} from "./LibWearables.sol";

/// @notice Element `element`'s set has no wardrobe types yet (`sendlingElementSetsAdminSetTypes`).
error SendlingElementSetNoTypes(uint8 element);
/// @notice A Sendling gets its element's set once.
error SendlingElementSetGiven(uint256 id);
/// @notice Nobody's Send ID holds Sendling `id` now (it sits in an escrow: listed or lent): its set waits.
error SendlingElementSetNoHolder(uint256 id);
/// @notice An element's types are set once, each the wardrobe type of its slot.
error SendlingElementSetBadTypes(uint8 element, uint256 index);
/// @notice Only the operator or the diamond's owner gives a set.
error SendlingElementSetNotOperator(address caller);

interface ISendlingElementSetEvents {
    /// @notice Element `element`'s eleven wardrobe types, one a slot (body .. feet), are `types`.
    event SendlingElementSetTypesSet(uint8 indexed element, uint32[11] types);
    /// @notice Sendling `id`'s holder (Send ID `account`) got its element's set: one copy of each type, at `to`.
    event SendlingElementSetGivenTo(uint256 indexed id, uint8 element, uint256 indexed account, address to);
}

/**
 * @title  LibSendlingElementSets
 * @notice The element sets (the owner, 2026-12-06: "Show the element wearables in the users inventory so they can put
 *         them on if they want, make sure there is one item for each slot per element"). Module `sendlingElementSets`,
 *         storage `send.sendlings.elementsets` (contracts/sendlings/ELEMENTS.md "The element sets").
 *
 *         Each element has eleven wardrobe types, one for each named slot (body, face, eyes, head, left hand, right
 *         hand, back, trail, pet, Vehicle wrap, feet): ordinary wardrobe copies, common, never sold. Each Sendling's
 *         holder gets one copy of each of its element's eleven, once per Sendling, minted to the holder's Send ID's
 *         first linked wallet, else its vault (as gifts are), so two Fire Sendlings mean two Fire sets. Nothing is put
 *         on: wearing a piece is the player's choice, and nothing a Sendling wears is touched.
 */
library LibSendlingElementSets {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.elementsets")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xd7033753de307ecc0aa7b5ef03c290c6c32455e58b02ea8ab19d43b4ad23bc00;

    uint256 internal constant PIECES = 11; // slots 0..10: body, face, eyes, head, left hand, right hand, back, trail, pet, wrap, feet

    /// @custom:storage-location erc7201:send.sendlings.elementsets
    struct Storage {
        mapping(uint256 => uint32[11]) types; // element => its eleven wardrobe types, by slot (0: not set)
        uint8 typesSet; // a bit per element whose types are set
        mapping(uint256 => bool) given; // Sendling => its set given
        uint64 givenCount; // sets given, all time
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The slot mask piece `k` of a set must fill: slot k alone (the right hand's: an either-hand piece).
    function maskOf(uint256 k) internal pure returns (uint16) {
        return uint16(1 << k);
    }

    /// @notice Sets element `element`'s eleven types, once: each an existing wardrobe type filling its slot alone (the
    ///         right hand's an either-hand piece), common, never for sale.
    function setTypes(uint8 element, uint32[11] memory types) internal {
        Storage storage st = s();
        if (element >= LibSendlingElements.ELEMENTS || st.typesSet & (1 << element) != 0) revert SendlingElementSetBadTypes(element, PIECES);
        for (uint256 k; k < PIECES; ++k) {
            if (!LibWardrobe.exists(types[k])) revert SendlingElementSetBadTypes(element, k);
            WardrobeType storage t = LibWardrobe.typeOf(types[k]);
            if (t.slots != maskOf(k) || t.eitherHand != (k == 5) || t.tier != 0 || t.forSale) revert SendlingElementSetBadTypes(element, k);
        }
        st.types[element] = types;
        st.typesSet |= uint8(1 << element);
        emit ISendlingElementSetEvents.SendlingElementSetTypesSet(element, types);
    }

    /// @notice Gives adopted Sendling `id`'s holder its element's set, once: one copy of each of the eleven types, to the
    ///         holder's Send ID's first linked wallet, else its vault.
    function give(uint256 id) internal returns (uint8 element, uint256 account, address to) {
        Storage storage st = s();
        if (st.given[id]) revert SendlingElementSetGiven(id);
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        element = LibSendlingElements.elementOf(r.seed, r.choice);
        if (st.typesSet & (1 << element) == 0) revert SendlingElementSetNoTypes(element);
        account = LibSendling.holderAccountOf(id);
        if (account == 0) revert SendlingElementSetNoHolder(id);
        to = LibWearables.deliveryOf(account);
        st.given[id] = true;
        st.givenCount += 1;
        uint32[11] storage types = st.types[element];
        for (uint256 k; k < PIECES; ++k) LibWardrobe.mint(to, types[k], 1, LibWardrobe.MINT_HOOK);
        emit ISendlingElementSetEvents.SendlingElementSetGivenTo(id, element, account, to);
    }
}
