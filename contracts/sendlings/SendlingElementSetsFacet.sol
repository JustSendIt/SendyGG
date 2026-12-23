// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {IWearablesEvents} from "./libraries/LibWearables.sol";
import "./libraries/LibSendlingElementSets.sol";

/// @notice One Sendling's element set (`sendlingElementSetOf`).
struct SendlingElementSetView {
    uint256 id;
    uint8 element; // 0 Fire, 1 Water, 2 Earth, 3 Air, 4 Lightning, 5 Ice
    bool given; // its holder got the set
    bool ready; // the element's types are set, so it can be given
    uint32[11] types; // the set's wardrobe types, by slot: body, face, eyes, head, left hand, right hand, back, trail, pet, wrap, feet
}

/// @title SendlingElementSetsFacet
/// @notice The element sets (contracts/sendlings/ELEMENTS.md "The element sets"): each Sendling's holder gets one copy of
///         each of its element's eleven wardrobe pieces, once per Sendling, given by the operator (the game server, as a
///         Sendling is adopted) or the diamond's owner (the live upgrade, for the Sendlings already adopted). Never
///         relayable; moves no SEND; puts nothing on.
contract SendlingElementSetsFacet is Guarded, IWearablesEvents {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Gives adopted Sendling `id`'s holder its element's set (one copy of each of its eleven pieces), once.
    ///         The operator or the diamond's owner; refused while the sendling module or the wardrobe is paused, while
    ///         no Send ID holds the Sendling (listed or lent: it waits), or before its element's types are set.
    function sendlingElementSetGive(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        if (!LibRhAccounts.isOperator(msg.sender) && msg.sender != LibDiamond.contractOwner()) revert SendlingElementSetNotOperator(msg.sender);
        LibGuard.enforceNotPaused(LibWardrobe.MODULE);
        (uint8 element,, address to) = LibSendlingElementSets.give(id);
        uint32[11] storage types = LibSendlingElementSets.s().types[element];
        uint256[] memory ids = new uint256[](LibSendlingElementSets.PIECES);
        uint256[] memory ones = new uint256[](LibSendlingElementSets.PIECES);
        for (uint256 k; k < LibSendlingElementSets.PIECES; ++k) (ids[k], ones[k]) = (LibWardrobe.ledgerId(types[k]), 1);
        emit TransferBatch(msg.sender, address(0), to, ids, ones);
    }

    /// @notice Sets element `element`'s eleven wardrobe types (body .. feet), once: the owner.
    function sendlingElementSetsAdminSetTypes(uint8 element, uint32[11] calldata types) external {
        LibDiamond.enforceIsContractOwner();
        LibSendlingElementSets.setTypes(element, types);
    }

    /// @notice Sendling `id`'s element, its set's types, whether they are set and whether its holder got the set.
    function sendlingElementSetOf(uint256 id) external view returns (SendlingElementSetView memory v) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendlingElementSets.Storage storage st = LibSendlingElementSets.s();
        v.id = id;
        v.element = LibSendlingElements.elementOf(r.seed, r.choice);
        v.given = st.given[id];
        v.ready = st.typesSet & (1 << v.element) != 0;
        v.types = st.types[v.element];
    }

    /// @notice Whether each of Sendlings `ids` got its set (false for one that is no adopted Sendling).
    function sendlingElementSetsGiven(uint256[] calldata ids) external view returns (bool[] memory given) {
        given = new bool[](ids.length);
        for (uint256 i; i < ids.length; ++i) given[i] = LibSendlingElementSets.s().given[ids[i]];
    }

    /// @notice Each element's eleven types (0 where not set), a bit per element whose types are set, and how many sets
    ///         have been given, all time.
    function sendlingElementSetsInfo() external view returns (uint32[11][6] memory types, uint8 typesSet, uint256 givenCount) {
        LibSendlingElementSets.Storage storage st = LibSendlingElementSets.s();
        for (uint256 e; e < 6; ++e) types[e] = st.types[e];
        typesSet = st.typesSet;
        givenCount = st.givenCount;
    }
}
