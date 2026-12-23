// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./LibSendling.sol";
import {LibSendlingStats} from "./LibSendlingStats.sol";

/// @notice Elemental gear tiers come every 10 levels: tier `tier` needs level `level`.
error SendlingElementTierLocked(uint256 id, uint256 tier, uint256 level);
/// @notice A tier's branch is picked once, for good.
error SendlingElementTierPicked(uint256 id, uint256 tier);
/// @notice Tiers are 1–9 and branches 0 or 1.
error SendlingElementBadPick(uint256 tier, uint256 branch);

interface ISendlingElementEvents {
    /// @notice Sendling `id`'s `element` gear took branch `branch` of tier `tier` of its skill tree.
    event SendlingElementPicked(uint256 indexed id, uint8 element, uint8 tier, uint8 branch);
}

/**
 * @title  LibSendlingElements
 * @notice Elemental Sendlings (the owner, 2026-12-05: "give each sendling an element … a base set of wearables that
 *         upgrade in look and power towards all of their skill levels starting with them doing nothing at level one
 *         … skill trees and options for the users to pick from to upgrade their wearables at each level upgrade which
 *         is each 10 sendling levels"). Module `sendlingElements`, storage `send.sendlings.elements`
 *         (contracts/sendlings/ELEMENTS.md).
 *
 *         Nothing about a Sendling needs migrating: its **element** is its box's (`elementOf(seed, choice)`, one of six,
 *         as fixed as its traits), its gear's **tier** is its level's (tier = level / 10, at most 9: tier 0, levels 1–9,
 *         does nothing), and only the **skill-tree picks** a player makes are stored. At each tier from 1 to 9 the holder
 *         picks one of two branches; a picked tier adds 1 to every skill and `tier` more to its branch's skill (branch 0
 *         the element's first affinity, branch 1 its second), so the gear's power grows toward all the skills and most
 *         toward the element's. The element gear is bound to the Sendling (never a ledger item, never in a wardrobe
 *         slot), so nothing it wears is touched.
 */
library LibSendlingElements {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.elements")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x45d406117153901b06b2c2f64ed063115ecf3e4f670d54f7999def2384733a00;

    uint256 internal constant ELEMENTS = 6;
    uint8 internal constant FIRE = 0;
    uint8 internal constant WATER = 1;
    uint8 internal constant EARTH = 2;
    uint8 internal constant AIR = 3;
    uint8 internal constant LIGHTNING = 4;
    uint8 internal constant ICE = 5;
    uint256 internal constant TIERS = 9; // tiers 1–9 (tier 0, levels 1–9, is the plain base set)
    uint256 internal constant LEVELS_PER_TIER = 10;

    /// @custom:storage-location erc7201:send.sendlings.elements
    struct Storage {
        mapping(uint256 => uint32) picks; // Sendling => 2 bits a tier from tier 1: bit 2(t-1) picked, bit 2(t-1)+1 branch
        uint64 pickCount; // picks made, all time
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The element of choice `choice` of a box with seed `seed`: 0 Fire, 1 Water, 2 Earth, 3 Air, 4 Lightning,
    ///         5 Ice, each as likely.
    function elementOf(bytes32 seed, uint256 choice) internal pure returns (uint8) {
        return uint8(uint256(keccak256(abi.encode(seed, choice, "sendling.element"))) % ELEMENTS);
    }

    /// @notice The gear tier of level `level`: one every 10 levels, at most 9 (levels 1–9: tier 0).
    function tierOf(uint256 level) internal pure returns (uint256) {
        uint256 t = level / LEVELS_PER_TIER;
        return t > TIERS ? TIERS : t;
    }

    /// @notice The two skills element `element` hones: [branch 0's, branch 1's].
    function affinities(uint256 element) internal pure returns (uint8 first, uint8 second) {
        if (element == FIRE) return (LibSendlingStats.ATTACK, LibSendlingStats.FORGING);
        if (element == WATER) return (LibSendlingStats.FISHING, LibSendlingStats.VITALITY);
        if (element == EARTH) return (LibSendlingStats.DEFENCE, LibSendlingStats.FARMING);
        if (element == AIR) return (LibSendlingStats.BRIDGING, LibSendlingStats.TRADING);
        if (element == LIGHTNING) return (LibSendlingStats.HASHING, LibSendlingStats.VALIDATING);
        return (LibSendlingStats.WARDING, LibSendlingStats.MAGIC);
    }

    function elementName(uint256 element) internal pure returns (string memory) {
        return ["Fire", "Water", "Earth", "Air", "Lightning", "Ice"][element];
    }

    /// @notice Whether tier `tier` is picked in `mask`, and its branch.
    function pickOf(uint32 mask, uint256 tier) internal pure returns (bool picked, uint8 branch) {
        uint256 at = 2 * (tier - 1);
        picked = (mask >> at) & 1 == 1;
        branch = uint8((mask >> (at + 1)) & 1);
    }

    /// @notice The element and tier of adopted Sendling `id`, and its picks.
    function stateOf(uint256 id) internal view returns (uint8 element, uint256 tier, uint32 mask) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        element = elementOf(r.seed, r.choice);
        tier = tierOf(LibSendling.levelOf(r.xp));
        mask = s().picks[id];
    }

    /// @notice What Sendling `id`'s element gear adds to each skill: every picked tier (up to its tier now) +1 to all
    ///         thirteen, and `tier` more to the skill of the branch it took. Tier 0 and unpicked tiers add nothing.
    function boostsOf(uint256 id) internal view returns (uint256[13] memory boosts) {
        (uint8 element, uint256 tier, uint32 mask) = stateOf(id);
        (uint8 first, uint8 second) = affinities(element);
        for (uint256 t = 1; t <= tier; ++t) {
            (bool picked, uint8 branch) = pickOf(mask, t);
            if (!picked) continue;
            for (uint256 k; k < LibSendlingStats.SKILLS; ++k) boosts[k] += 1;
            boosts[branch == 0 ? first : second] += t;
        }
    }

    /// @notice Takes branch `branch` (0 or 1) of tier `tier` (1–9) for Sendling `id`: its tier must be reached (its level
    ///         at least 10 × tier) and not picked yet; picks are for good.
    function pick(uint256 id, uint256 tier, uint256 branch) internal returns (uint8 element) {
        if (tier == 0 || tier > TIERS || branch > 1) revert SendlingElementBadPick(tier, branch);
        uint256 have;
        uint32 mask;
        (element, have, mask) = stateOf(id);
        if (tier > have) revert SendlingElementTierLocked(id, tier, tier * LEVELS_PER_TIER);
        (bool picked,) = pickOf(mask, tier);
        if (picked) revert SendlingElementTierPicked(id, tier);
        uint256 at = 2 * (tier - 1);
        s().picks[id] = uint32(uint256(mask) | (1 << at) | (branch << (at + 1)));
        s().pickCount += 1;
        emit ISendlingElementEvents.SendlingElementPicked(id, element, uint8(tier), uint8(branch));
    }
}
