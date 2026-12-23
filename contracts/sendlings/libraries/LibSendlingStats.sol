// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice What the stats module keeps of one Sendling: the level it started at (its base Shine's level) and the XP
///         that start gave it (never passed on by a Send-off: only XP it earned is).
struct SendlingStat {
    uint8 baseLevel; // 1–10 for a Sendling adopted since the module (rolled from its box), the kept level for one before
    uint64 startXp; // XP it was given to stand at its start level (0 for a Sendling that earned all its XP)
}

error SendlingStatsAlreadyMigrated();
/// @notice A skill is 0–12 (`LibSendlingStats.SKILLS`).
error SendlingStatsBadSkill(uint256 skill);
/// @notice Not a wardrobe type the diamond has.
error SendlingStatsNoSuchType(uint256 typeId);
/// @notice A wardrobe type's skill is set once and fixed for good: a copy someone holds never changes what it raises.
error SendlingStatsSkillFixed(uint256 typeId, uint8 skill);
/// @notice The two lists differ in length, or hold none or more than `LibSendlingStats.SET_MAX`.
error SendlingStatsBadList();

interface ISendlingStatsEvents {
    /// @notice Sendling `id` was adopted at level `level` (`xp` XP), rolled 1–10 from its box: its base Shine is `baseShine`.
    event SendlingStartLevel(uint256 indexed id, uint8 level, uint256 xp, uint256 baseShine);
    /// @notice The one-time move to the stats (SendlingStatsInit): Sendling `id`'s pat points went to 0, its level is
    ///         `level` (`raisedXp` XP added to reach a start level above the one it had; 0 when it kept its own), its
    ///         base Shine `baseShine`.
    event SendlingStatsMigrated(uint256 indexed id, uint8 level, uint256 raisedXp, uint256 baseShine);
    /// @notice The move is done: `sendlings` adopted Sendlings moved, `raised` of them to a higher start level.
    event SendlingStatsMigrationDone(uint256 sendlings, uint256 raised);
    /// @notice Wearing wardrobe type `typeId` raises skill `skill` (fixed for good).
    event SendlingStatsTypeSkill(uint256 indexed typeId, uint8 skill);
}

/**
 * @title  LibSendlingStats
 * @notice Every Sendling's stats (the owner, 2026-12-05): the Sendlands' thirteen skills, the same for every Sendling
 *         and from the same base; each wearable raises one of them, more the rarer it is; a level from 1 to 10 rolled
 *         at adoption, which sets its base Shine (its base rarity score); and pat points (Friendship, LibSendling)
 *         that a pat a day raises. Module `sendlingStats`, storage `send.sendlings.stats` (contracts/sendlings/
 *         SENDLINGSTATS.md). The maths here is pure, so the sendling module's own code reads it too.
 */
library LibSendlingStats {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.stats")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x8b448d7e6294f10ccd5dbb743c386ecce1cf5b4ad66ab40fc217f10dd8d91d00;

    /// @dev The Sendlands' skills, in its catalogue's order (game/public/meta/citadel-catalogue.json `skills`).
    uint256 internal constant SKILLS = 13;
    uint8 internal constant ATTACK = 0;
    uint8 internal constant DEFENCE = 1;
    uint8 internal constant MAGIC = 2;
    uint8 internal constant VITALITY = 3;
    uint8 internal constant HASHING = 4;
    uint8 internal constant FARMING = 5;
    uint8 internal constant FISHING = 6;
    uint8 internal constant FORGING = 7;
    uint8 internal constant TRADING = 8;
    uint8 internal constant WARDING = 9;
    uint8 internal constant VALIDATING = 10;
    uint8 internal constant BRIDGING = 11;
    uint8 internal constant SPIRIT = 12;
    /// @dev Every skill of every Sendling starts here.
    uint256 internal constant BASE_SKILL = 10;
    /// @dev A new Sendling's level is rolled from 1 to START_LEVELS.
    uint256 internal constant START_LEVELS = 10;
    /// @dev Base Shine = SHINE_FLOOR + SHINE_PER_LEVEL × its base level: 330 at level 1 to 600 at level 10, the
    ///      span the six traits' rarity covered, so the stake bands (under 450, 450–525, 526–580, 581 up) split the
    ///      ten levels 4, 3, 2 and 1.
    uint256 internal constant SHINE_FLOOR = 300;
    uint256 internal constant SHINE_PER_LEVEL = 30;
    /// @dev The most wardrobe types one owner call sets.
    uint256 internal constant SET_MAX = 200;
    uint8 internal constant NO_SKILL = 255;

    /// @custom:storage-location erc7201:send.sendlings.stats
    struct Storage {
        bool migrated; // the one-time move ran (SendlingStatsInit)
        uint32 moved; // adopted Sendlings it moved
        uint32 raised; // of them, raised to a start level above the level they had
        uint32 typesSet; // wardrobe types whose skill the owner set
        mapping(uint256 => SendlingStat) stats; // Sendling => its start
        mapping(uint256 => uint8) typeSkill; // wardrobe type => skill + 1 (0: not set, `skillOfType` falls back)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The level choice `choice` of a box with seed `seed` starts at: 1–10, each as likely.
    function startLevelOf(bytes32 seed, uint256 choice) internal pure returns (uint256) {
        return 1 + (uint256(keccak256(abi.encode(seed, choice, "sendling.level"))) % START_LEVELS);
    }

    /// @notice The base Shine (base rarity score) of base level `level`: 300 + 30 per level (level 0 reads as 1).
    function baseShineOf(uint256 level) internal pure returns (uint256) {
        return SHINE_FLOOR + SHINE_PER_LEVEL * (level == 0 ? 1 : level);
    }

    /// @notice What a worn piece of Shine `shine` adds to its skill: a common 1, uncommon 2, rare 3, epic 5,
    ///         legendary 8, cosmic 13 (a wardrobe tier's Shine 1, 2, 5, 10, 20, 50; Season Hall's items and crowns by
    ///         the same Shine). Any other Shine adds nothing.
    function boostOfShine(uint256 shine) internal pure returns (uint256) {
        if (shine == 1) return 1;
        if (shine == 2) return 2;
        if (shine == 5) return 3;
        if (shine == 10) return 5;
        if (shine == 20) return 8;
        if (shine == 50) return 13;
        return 0;
    }

    /// @notice What a wardrobe copy of tier `tier` (0 common .. 5 cosmic) adds to its skill.
    function boostOfTier(uint256 tier) internal pure returns (uint256) {
        return tier < 6 ? [uint256(1), 2, 3, 5, 8, 13][tier] : 0;
    }

    /// @notice The skill wardrobe type `typeId` raises: the owner's (fixed once set), else its default by the slot it
    ///         fills first (`slots`, the type's mask): body Defence, face and eyes Warding, head Magic, a hand Attack
    ///         (the left Trading), back Bridging, trail Spirit, pet Spirit, vehicle wrap Bridging, feet Vitality,
    ///         spare slots Spirit.
    function skillOfType(uint256 typeId, uint16 slots) internal view returns (uint8) {
        uint8 set = s().typeSkill[typeId];
        if (set != 0) return set - 1;
        return defaultSkillOfSlots(slots);
    }

    function defaultSkillOfSlots(uint16 slots) internal pure returns (uint8) {
        uint256 slot;
        while (slot < 16 && uint256(slots) & (1 << slot) == 0) ++slot;
        if (slot >= 11) return SPIRIT;
        // body, face, eyes, head, left hand, right hand, back, trail, pet, wrap, feet
        return [DEFENCE, WARDING, WARDING, MAGIC, TRADING, ATTACK, BRIDGING, SPIRIT, SPIRIT, BRIDGING, VITALITY][slot];
    }

    /// @notice The skill a Season Hall item raises, by the wardrobe slot it is worn in: a head item or crown Magic,
    ///         eyewear Warding, a back piece Bridging, a trail Spirit.
    function skillOfSeasonSlot(uint256 slot) internal pure returns (uint8) {
        if (slot == 3) return MAGIC;
        if (slot == 1 || slot == 2) return WARDING;
        if (slot == 6) return BRIDGING;
        return SPIRIT;
    }

    function skillName(uint256 skill) internal pure returns (string memory) {
        return ["Attack", "Defence", "Magic", "Vitality", "Hashing", "Farming", "Fishing", "Forging", "Trading", "Warding", "Validating", "Bridging", "Spirit"][skill];
    }
}
