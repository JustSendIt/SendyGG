// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSendlingElements.sol";

/// @notice One Sendling's element and its gear (`sendlingElementOf`).
struct SendlingElementView {
    uint256 id;
    uint8 element; // 0 Fire, 1 Water, 2 Earth, 3 Air, 4 Lightning, 5 Ice
    string name;
    uint256 level;
    uint8 tier; // its gear's tier: level / 10, at most 9 (0: the plain base set, which does nothing)
    uint256 nextTierAt; // the level the next tier needs (0 at tier 9)
    bool[9] picked; // tiers 1–9: a branch taken
    uint8[9] branch; // and which (0: the element's first affinity, 1: its second)
    uint8 toPick; // tiers reached with no branch taken yet
    uint8 first; // the skills it hones (LibSendlingStats order)
    uint8 second;
    uint256[13] boosts; // what its gear adds to each skill now
}

/// @notice The elements' rules (`sendlingElementRules`).
struct SendlingElementRules {
    string[6] names; // 0 Fire, 1 Water, 2 Earth, 3 Air, 4 Lightning, 5 Ice
    uint8[6] first; // the skill each element's branch 0 hones
    uint8[6] second; // and its branch 1
    uint256 levelsPerTier;
    uint256 tiers;
    uint256 picks; // skill-tree picks made, all time
}

/// @title SendlingElementsFacet
/// @notice Elemental Sendlings (contracts/sendlings/ELEMENTS.md): every Sendling's element (its box's), its element
///         gear's tier (one every 10 levels) and the skill tree its holder picks through, one branch a tier.
contract SendlingElementsFacet is Guarded {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Takes branch `branch` (0 or 1) of tier `tier` (1–9) of Sendling `id`'s skill tree, for good: the tier must
    ///         be reached (level 10 × tier). By its holder's Send ID, not while rented out. Relayable.
    function sendlingElementPick(uint256 id, uint8 tier, uint8 branch) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        LibSendlingElements.pick(id, tier, branch);
    }

    /// @notice Sendling `id`'s element, gear tier, skill-tree picks and what its gear adds to each skill.
    function sendlingElementOf(uint256 id) external view returns (SendlingElementView memory v) {
        (uint8 element, uint256 tier, uint32 mask) = LibSendlingElements.stateOf(id);
        v.id = id;
        v.element = element;
        v.name = LibSendlingElements.elementName(element);
        v.level = LibSendling.levelOf(LibSendling.s().sendlings[id].xp);
        v.tier = uint8(tier);
        v.nextTierAt = tier < LibSendlingElements.TIERS ? (tier + 1) * LibSendlingElements.LEVELS_PER_TIER : 0;
        for (uint256 t = 1; t <= LibSendlingElements.TIERS; ++t) {
            (v.picked[t - 1], v.branch[t - 1]) = LibSendlingElements.pickOf(mask, t);
            if (t <= tier && !v.picked[t - 1]) ++v.toPick;
        }
        (v.first, v.second) = LibSendlingElements.affinities(element);
        v.boosts = LibSendlingElements.boostsOf(id);
    }

    /// @notice The element each of opened box `id`'s ten choices would have.
    function sendlingElementChoicesOf(uint256 id) external view returns (uint8[10] memory elements) {
        SendlingRecord storage r = LibSendling.record(id);
        if (r.status != SL_OPENED && r.status != SL_ADOPTED) revert SendlingBadStatus(id, r.status, SL_OPENED);
        for (uint256 i; i < SL_CHOICES; ++i) elements[i] = LibSendlingElements.elementOf(r.seed, i);
    }

    /// @notice The six elements' names and the two skills each hones, the levels a tier takes, the top tier, and the
    ///         skill-tree picks made, all time.
    function sendlingElementRules() external view returns (SendlingElementRules memory r) {
        for (uint256 e; e < LibSendlingElements.ELEMENTS; ++e) {
            r.names[e] = LibSendlingElements.elementName(e);
            (r.first[e], r.second[e]) = LibSendlingElements.affinities(e);
        }
        r.levelsPerTier = LibSendlingElements.LEVELS_PER_TIER;
        r.tiers = LibSendlingElements.TIERS;
        r.picks = LibSendlingElements.s().pickCount;
    }
}
