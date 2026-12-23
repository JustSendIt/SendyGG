// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdTreasure, KdNoSuchTreasure} from "./LibKdTreasure.sol";
import {LibKdPot} from "./LibKdPot.sol";

/// @notice A treasure monster's drop chance is a percentage, 0 to 100.
error MonsterBadDropChance(uint256 dropChance);

/// @notice Events of the monster module, emitted qualified.
interface IKdMonsterEvents {
    event MonsterCreated(uint256 indexed kind, uint256 indexed monsterId, string name);
    event MonsterEdited(uint256 indexed kind, uint256 indexed monsterId);
    /// @dev `reward` is the monster's SEND reward; `paid` what the pot could pay.
    event MonsterFought(
        uint256 indexed kind,
        uint256 indexed monsterId,
        uint256 indexed heroId,
        uint256 xp,
        uint256 reward,
        uint256 paid,
        uint256 damage,
        uint256 treasures
    );
    event MonsterStaked(uint256 indexed heroId, address indexed account, uint256 stake);
    event MonsterUnstaked(uint256 indexed heroId, address indexed account, uint256 stake);
}

/**
 * @title LibKdMonster
 * @notice Storage of the monster module: the owner's basic, magic and
 *         treasure monsters, each hero's last fight against each monster, and
 *         the SEND heroes stake for bonus magic xp.
 * @dev    Ported from Omni-Kingdoms MonsterFacet.sol:60-138 (`BasicMonster`,
 *         `MagicMonster`, `TreasureMonster`, `MonsterStorage`) and
 *         MonsterLib.sol (whose only content, a class enum, is LibKdHero's
 *         class constants). `sendReward` is new (a SEND reward paid from
 *         the Kingdom reward pot; the seeded basic and magic monsters keep
 *         Omni's xp-only 0) and so is `dropChance`; Omni's per-chain `admin` list is replaced by the
 *         diamond owner.
 */
library LibKdMonster {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.monster")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xd01508bcfffa1e192d04261e2c5900673b8d26b1ae82f238284d04b6fbec6d00;

    uint256 internal constant BASIC = 0;
    uint256 internal constant MAGIC = 1;
    uint256 internal constant TREASURE = 2;

    /// @dev MonsterFacet.sol:401-404: each stake unit costs 1,000 GOLD
    ///      (1,000,000 SEND here) and adds 1 xp per magic fight.
    uint256 internal constant STAKE_SEND = 1_000 * LibKdPot.GOLD;
    /// @dev MonsterFacet.sol:246: the cooldown shrinks by agility, plus 10, down to half.
    uint256 internal constant AGILITY_BONUS = 10;
    /// @dev A hero's stake can be withdrawn this long after its last stake.
    uint256 internal constant STAKE_LOCK = 7 days;
    /// @dev The treasure luck meter drops one treasure each time it reaches this.
    uint256 internal constant LUCK_PER_DROP = 100;

    struct BasicMonster {
        uint256 id;
        uint256 xpReward;
        uint256 sendReward; // SEND (wei) paid from the reward pot per win
        uint256 damage; // health lost (less defense, at least 1)
        uint256 hp; // max(strength, magic) needed to win
        uint256 cooldown; // seconds between fights, before agility
        string name;
        string uri;
    }

    struct MagicMonster {
        uint256 id;
        uint256 xpReward; // plus the hero's stake units
        uint256 sendReward; // SEND (wei) paid from the reward pot per win
        uint256 damage;
        uint256 hp; // magic needed to win
        uint256 cooldown;
        uint256 cost; // mana spent per fight
        string name;
        string uri;
    }

    struct TreasureMonster {
        uint256 id;
        uint256 xpReward;
        uint256 sendReward; // SEND (wei) paid from the reward pot per win
        uint256 damage;
        uint256 hp; // max(strength, magic) needed to win
        uint256 cooldown;
        uint256 treasureSchemaId; // LibKdTreasure schema dropped
        uint256 dropChance; // percent added to the hero's luck meter per win (one treasure per 100)
        string name;
        string uri;
    }

    /// @custom:storage-location erc7201:send.kingdoms.monster
    struct Storage {
        uint256 basicCount;
        uint256 magicCount;
        uint256 treasureCount;
        mapping(uint256 => BasicMonster) basics;
        mapping(uint256 => MagicMonster) magics;
        mapping(uint256 => TreasureMonster) treasures;
        mapping(uint256 => mapping(uint256 => uint256)) basicLastFight; // monsterId => heroId => time
        mapping(uint256 => mapping(uint256 => uint256)) magicLastFight;
        mapping(uint256 => mapping(uint256 => uint256)) treasureLastFight;
        mapping(uint256 => uint256) stake; // heroId => stake units
        uint256 stakedSend; // staked SEND held in this module's escrow
        bool initialized;
        // appended
        mapping(uint256 => mapping(uint256 => uint256)) treasureLuck; // monsterId => heroId => drop meter (percent)
        mapping(uint256 => uint256) lastStakeAt; // heroId => when its last stake unit was added
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice Seconds a hero with `agility` waits between fights.
    /// @dev    MonsterFacet.sol:246 and :264.
    function wait(uint256 cooldown, uint256 agility) internal pure returns (uint256) {
        uint256 half = cooldown / 2;
        return agility >= half ? half : cooldown - agility + AGILITY_BONUS;
    }

    /// @notice Health a monster dealing `damage` takes from a hero with `defense`.
    /// @dev    MonsterFacet.sol:243.
    function hit(uint256 damage, uint256 defense) internal pure returns (uint256) {
        return defense >= damage ? 1 : damage - defense;
    }

    // Creation, shared by MonsterAdminFacet and MonsterInit
    // (MonsterFacet.sol:208-233 and :292-316, which stored magic monsters
    // under the basic counter's id and treasure monsters under the basic
    // counter's key).

    function createBasic(BasicMonster memory m) internal returns (uint256 id) {
        LibKdPot.checkReward(m.sendReward);
        Storage storage st = s();
        id = ++st.basicCount;
        m.id = id;
        st.basics[id] = m;
        emit IKdMonsterEvents.MonsterCreated(BASIC, id, m.name);
    }

    function createMagic(MagicMonster memory m) internal returns (uint256 id) {
        LibKdPot.checkReward(m.sendReward);
        Storage storage st = s();
        id = ++st.magicCount;
        m.id = id;
        st.magics[id] = m;
        emit IKdMonsterEvents.MonsterCreated(MAGIC, id, m.name);
    }

    function createTreasure(TreasureMonster memory m) internal returns (uint256 id) {
        checkTreasure(m);
        Storage storage st = s();
        id = ++st.treasureCount;
        m.id = id;
        st.treasures[id] = m;
        emit IKdMonsterEvents.MonsterCreated(TREASURE, id, m.name);
    }

    function checkTreasure(TreasureMonster memory m) internal view {
        LibKdPot.checkReward(m.sendReward);
        if (m.dropChance > LUCK_PER_DROP) revert MonsterBadDropChance(m.dropChance);
        if (!LibKdTreasure.s().schemas[m.treasureSchemaId].exists) revert KdNoSuchTreasure(m.treasureSchemaId);
    }
}
