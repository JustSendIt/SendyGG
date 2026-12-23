// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./libraries/LibSendling.sol";
import "./libraries/LibSendlingStats.sol";
import {LibWardrobe, WardrobeType} from "./libraries/LibWardrobe.sol";

/// @notice Everything the stats module says of one adopted Sendling (contracts/sendlings/SENDLINGSTATS.md).
struct SendlingStatsView {
    uint256 id;
    uint256 level;
    uint256 xp;
    uint256 baseLevel; // the level it started at (or kept at the move): sets its base Shine
    uint256 startXp; // XP its start gave it (a Send-off passes on only what it earned)
    uint256 baseShine; // base rarity score
    uint256 shine; // base Shine plus the Shine of what it wears
    uint256 pats; // pat points now (sendlingFriendshipOf)
    uint64 lastPat;
    uint256 nextPatAt; // when it may be patted again (12 hours after the last pat)
    uint256 nextPointAt; // when a pat next earns a point (the next UTC day)
    uint256 fallsFrom; // when its points start to fall, a point every 24 hours, without a pat: a week after the last
    bool falling; // they are falling now
    uint256[13] skills; // every skill: the base plus what it wears raises
    uint256[13] boosts; // what it wears raises, by skill
    uint8[16] pieceSkill; // the skill the piece in each slot raises (255: nothing there, or a further slot of a piece)
    uint8[16] pieceBoost; // and by how much
}

/// @notice The stats' rules (`sendlingStatsRules`).
struct SendlingStatsRules {
    string[13] names; // the skills, in order (0 Attack .. 12 Spirit)
    uint256 baseSkill; // every skill of every Sendling starts here
    uint256[6] tierBoost; // what a worn piece adds to its skill, common .. cosmic
    uint256 shineFloor; // base Shine = shineFloor + shinePerLevel × base level
    uint256 shinePerLevel;
    uint256 startLevels; // a new Sendling starts at a level from 1 to this
    uint256 patGap; // seconds between pats
    uint256 patGrace; // seconds after the last pat before pat points start to fall
}

/// @title SendlingStatsViewFacet
/// @notice Reads of every Sendling's stats: the Sendlands' thirteen skills with what its wearables add, its level and
///         base level, its base Shine (base rarity score), its pat points and their clock, the start levels a box's ten
///         choices rolled, and the skill each wardrobe type raises.
contract SendlingStatsViewFacet {
    uint256 private constant TYPES_MAX = 500;

    /// @notice Sendling `id`'s stats (an adopted Sendling: `SendlingBadStatus` otherwise).
    function sendlingStatsOf(uint256 id) external view returns (SendlingStatsView memory v) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        v.id = id;
        v.xp = r.xp;
        v.level = LibSendling.levelOf(r.xp);
        v.baseLevel = LibSendling.baseLevelOf(id, r);
        v.startXp = LibSendlingStats.s().stats[id].startXp;
        v.baseShine = LibSendlingStats.baseShineOf(v.baseLevel);
        v.shine = LibSendling.shineOf(id, r);
        v.pats = LibSendling.friendshipOf(r);
        v.lastPat = r.lastPat;
        v.nextPatAt = uint256(r.lastPat) + LibSendling.PAT_GAP;
        v.nextPointAt = LibSendling.nextPointAt(r.lastPat);
        v.fallsFrom = uint256(r.lastPat) + LibSendling.PAT_GRACE;
        v.falling = block.timestamp > v.fallsFrom && v.pats != 0;
        (v.skills, v.boosts, v.pieceSkill, v.pieceBoost) = _skills(id);
    }

    /// @notice Sendling `id`'s thirteen skills (the base plus what it wears raises) and what its wearables add to each.
    ///         Any id reads: one that wears nothing has every skill at the base.
    function sendlingSkillsOf(uint256 id) external view returns (uint256[13] memory skills, uint256[13] memory boosts) {
        (skills, boosts,,) = _skills(id);
    }

    /// @notice The start level each of opened box `id`'s ten choices rolled (1–10) and the base Shine it sets
    ///         (`sendlingChoices` shows the rest; status SL_OPENED, or SL_ADOPTED to see what it was chosen from).
    function sendlingStatsChoicesOf(uint256 id) external view returns (uint8[10] memory levels, uint256[10] memory baseShine) {
        SendlingRecord storage r = LibSendling.record(id);
        if (r.status != SL_OPENED && r.status != SL_ADOPTED) revert SendlingBadStatus(id, r.status, SL_OPENED);
        for (uint256 i; i < SL_CHOICES; ++i) {
            uint256 level = LibSendlingStats.startLevelOf(r.seed, i);
            levels[i] = uint8(level);
            baseShine[i] = LibSendlingStats.baseShineOf(level);
        }
    }

    /// @notice The rules: the skills' names (in order), the base every skill starts at, what a worn piece adds by tier
    ///         (common .. cosmic), base Shine = `shineFloor` + `shinePerLevel` × base level, the start levels' top, and
    ///         the pat clock (`patGap` between pats, `patGrace` before points fall).
    function sendlingStatsRules() external pure returns (SendlingStatsRules memory r) {
        for (uint256 i; i < LibSendlingStats.SKILLS; ++i) r.names[i] = LibSendlingStats.skillName(i);
        for (uint256 t; t < 6; ++t) r.tierBoost[t] = LibSendlingStats.boostOfTier(t);
        r.baseSkill = LibSendlingStats.BASE_SKILL;
        r.shineFloor = LibSendlingStats.SHINE_FLOOR;
        r.shinePerLevel = LibSendlingStats.SHINE_PER_LEVEL;
        r.startLevels = LibSendlingStats.START_LEVELS;
        r.patGap = LibSendling.PAT_GAP;
        r.patGrace = LibSendling.PAT_GRACE;
    }

    /// @notice The skill wardrobe type `typeId` raises, what a worn copy adds to it (by its tier), and whether the
    ///         owner set it (false: its slot's default, `LibSendlingStats.skillOfType`). `SendlingStatsNoSuchType` for a
    ///         type the diamond doesn't have.
    function wardrobeTypeSkillOf(uint256 typeId) external view returns (uint8 skill, uint256 boost, bool set) {
        if (!LibWardrobe.exists(typeId)) revert SendlingStatsNoSuchType(typeId);
        WardrobeType storage t = LibWardrobe.s().types[typeId];
        return (LibSendlingStats.skillOfType(typeId, t.slots), LibSendlingStats.boostOfTier(t.tier), LibSendlingStats.s().typeSkill[typeId] != 0);
    }

    /// @notice The skill, boost and whether the owner set it, of up to 500 wardrobe types from `fromType` on (the game
    ///         reads the catalogue's in a few calls); the lists end at the last type.
    function wardrobeTypeSkillsOf(uint256 fromType, uint256 count) external view returns (uint8[] memory skills, uint8[] memory boosts, bool[] memory set) {
        uint256 last = LibWardrobe.s().typeCount;
        if (fromType == 0) fromType = 1;
        if (count > TYPES_MAX) count = TYPES_MAX;
        uint256 n = fromType > last ? 0 : last - fromType + 1;
        if (n > count) n = count;
        skills = new uint8[](n);
        boosts = new uint8[](n);
        set = new bool[](n);
        for (uint256 i; i < n; ++i) {
            WardrobeType storage t = LibWardrobe.s().types[fromType + i];
            skills[i] = LibSendlingStats.skillOfType(fromType + i, t.slots);
            boosts[i] = uint8(LibSendlingStats.boostOfTier(t.tier));
            set[i] = LibSendlingStats.s().typeSkill[fromType + i] != 0;
        }
    }

    /// @notice What the one-time move did on this world: whether it ran, the adopted Sendlings it moved, how many of them
    ///         it raised to a higher start level, and the wardrobe types whose skill the owner has set.
    function sendlingStatsMigration() external view returns (bool migrated, uint256 moved, uint256 raised, uint256 typesSet) {
        LibSendlingStats.Storage storage st = LibSendlingStats.s();
        return (st.migrated, st.moved, st.raised, st.typesSet);
    }

    /// @dev Every skill at the base, plus each counted worn piece's boost to its skill: a wardrobe copy once however
    ///      many slots it fills (a pair in both hands twice), by its tier; a Season Hall item by its Shine, to its slot's
    ///      skill. What counts is the wardrobe's own rule (`wornOf`: a borrowed copy stops at its loan's expiry).
    function _skills(uint256 id)
        private
        view
        returns (uint256[13] memory skills, uint256[13] memory boosts, uint8[16] memory pieceSkill, uint8[16] memory pieceBoost)
    {
        (uint256[16] memory counted,) = LibWardrobe.wornOf(id);
        uint256[16] memory types = LibWardrobe.typesOf(counted);
        for (uint256 slot; slot < 16; ++slot) {
            pieceSkill[slot] = LibSendlingStats.NO_SKILL;
            uint256 p = counted[slot];
            if (p == 0) continue;
            uint8 skill;
            uint256 boost;
            if (LibWardrobe.isSeason(p)) {
                (bool ok, uint256 at, uint256 shine) = LibWardrobe.seasonInfo(p);
                if (!ok) continue;
                skill = LibSendlingStats.skillOfSeasonSlot(at);
                boost = LibSendlingStats.boostOfShine(shine);
            } else {
                if (types[slot] == 0) continue; // a further slot of a piece that fills several
                WardrobeType storage t = LibWardrobe.s().types[types[slot]];
                skill = LibSendlingStats.skillOfType(types[slot], t.slots);
                boost = LibSendlingStats.boostOfTier(t.tier);
            }
            pieceSkill[slot] = skill;
            pieceBoost[slot] = uint8(boost);
            boosts[skill] += boost;
        }
        for (uint256 k; k < LibSendlingStats.SKILLS; ++k) skills[k] = LibSendlingStats.BASE_SKILL + boosts[k];
    }
}
