// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice No hero with this id has been minted.
error KdNoSuchHero(uint256 heroId);
/// @notice The caller does not hold the hero (heroes in a module's escrow, e.g.
///         staked as a boost or pledged for a loan, cannot act).
error KdNotHeroOwner(uint256 heroId, address caller);
/// @notice The hero is busy (training, questing, in the arena, listed).
error KdHeroBusy(uint256 heroId, uint256 status);

/**
 * @title LibKdHero
 * @notice The hero record shared by every Kingdoms facet: the Omni-Kingdoms
 *         `PlayerSlotLib.Player`, kept in ONE namespaced struct instead of
 *         being pasted into each facet file (the reference's central flaw).
 * @dev    A hero is ledger id `LibLedger.makeId(KIND_HERO, heroId)` with
 *         supply 1; whoever holds that id owns the hero. Facets take the small
 *         `heroId` (1, 2, 3, ...) as their argument.
 *
 *         Status codes keep Omni-Kingdoms' numbering. Stats are plain
 *         integers; equipment adds to and removes from them directly, as in
 *         the reference, so combat reads one set of numbers.
 */
library LibKdHero {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.hero")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xcee564f59aecf1560c0013135b0daec06972a787c14a571d8c2fb477cd382700;

    uint256 internal constant IDLE = 0;
    uint256 internal constant HEALTH_TRAIN = 1;
    uint256 internal constant GOLD_QUEST = 2;
    uint256 internal constant MANA_TRAIN = 3;
    uint256 internal constant ARENA = 4;
    uint256 internal constant GEM_QUEST = 5;
    uint256 internal constant LISTED = 99;

    // Equipment slots, indexes into Hero.gear.
    uint256 internal constant SLOT_HEAD = 0;
    uint256 internal constant SLOT_BODY = 1;
    uint256 internal constant SLOT_LEFT_HAND = 2;
    uint256 internal constant SLOT_RIGHT_HAND = 3;
    uint256 internal constant SLOT_PANTS = 4;
    uint256 internal constant SLOT_FEET = 5;
    uint256 internal constant SLOT_NECK = 6;

    // Stat codes: ONE table for level-up (HeroFacet) and gear (LibKdEquip),
    // Omni-Kingdoms' "stat/equipment" numbering (PlayerSlotLib.sol:48-56).
    // Omni's own level-up swapped 5 and 6 (PlayerFacet.sol:263-270); the port
    // uses this table everywhere.
    uint256 internal constant STAT_STRENGTH = 0;
    uint256 internal constant STAT_HEALTH = 1;
    uint256 internal constant STAT_AGILITY = 2;
    uint256 internal constant STAT_MAGIC = 3;
    uint256 internal constant STAT_DEFENSE = 4;
    uint256 internal constant STAT_MAX_MANA = 5;
    uint256 internal constant STAT_LUCK = 6;

    // Classes (Omni-Kingdoms: 0 warrior, 1 assassin, 2 mage).
    uint256 internal constant WARRIOR = 0;
    uint256 internal constant ASSASSIN = 1;
    uint256 internal constant MAGE = 2;

    struct Hero {
        uint256 level;
        uint256 xp;
        uint256 status;
        uint256 strength;
        uint256 health;
        uint256 currentHealth;
        uint256 magic;
        uint256 mana;
        uint256 maxMana;
        uint256 agility;
        uint256 luck;
        uint256 wisdom;
        uint256 haki;
        uint256 perception;
        uint256 defense;
        string name;
        string uri;
        bool male;
        uint256 heroClass;
        uint256[7] gear; // gear sub-id per slot (LibLedger KIND_GEAR), 0 = empty
        uint256 bornAt;
    }

    /// @custom:storage-location erc7201:send.kingdoms.hero
    struct Storage {
        uint256 heroCount;
        mapping(uint256 => Hero) heroes;
        mapping(bytes32 => bool) usedNames; // keccak256(bytes(name))
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function ledgerId(uint256 heroId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_HERO, heroId);
    }

    function exists(uint256 heroId) internal view returns (bool) {
        return heroId != 0 && heroId <= s().heroCount;
    }

    function hero(uint256 heroId) internal view returns (Hero storage h) {
        if (!exists(heroId)) revert KdNoSuchHero(heroId);
        h = s().heroes[heroId];
    }

    function ownerOf(uint256 heroId) internal view returns (address) {
        return LibLedger.ownerOf(ledgerId(heroId));
    }

    /// @notice Reverts unless `msg.sender` holds the hero.
    function enforceOwner(uint256 heroId) internal view returns (Hero storage h) {
        h = hero(heroId);
        if (LibLedger.ownerOf(ledgerId(heroId)) != msg.sender) revert KdNotHeroOwner(heroId, msg.sender);
    }

    /// @notice Reverts unless `msg.sender` holds the hero and it is idle.
    function enforceIdleOwner(uint256 heroId) internal view returns (Hero storage h) {
        h = enforceOwner(heroId);
        if (h.status != IDLE) revert KdHeroBusy(heroId, h.status);
    }
}
