// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdPot} from "./LibKdPot.sol";

/// @notice Gold quests last at most `max` seconds.
error QuestTimeTooLong(uint256 time, uint256 max);

/// @notice Events of the quest module, emitted qualified.
interface IKdQuestEvents {
    event QuestGoldCreated(uint256 indexed questId, uint256 reward, uint256 maxReward, uint256 level, uint256 damage, uint256 time, string name);
    event QuestGoldEdited(uint256 indexed questId);
    event QuestGoldStarted(address indexed account, uint256 indexed heroId, uint256 indexed questId);
    /// @dev `reward` is what the quest owed; `paid` what the pot could pay (less when it ran dry).
    event QuestGoldEnded(
        address indexed account, uint256 indexed heroId, uint256 indexed questId, uint256 reward, uint256 paid, uint256 damage
    );
    event QuestGemStarted(address indexed account, uint256 indexed heroId);
    /// @dev `schemaId` 0 means no gem treasure is configured and nothing was minted.
    event QuestGemEnded(address indexed account, uint256 indexed heroId, uint256 schemaId, uint256 amount);
    event QuestGemTreasureSet(uint256 schemaId);
}

/**
 * @title LibKdQuest
 * @notice Storage of the quest module: owner-made gold quests (reward,
 *         budget, level, damage, duration), the gem quest's treasure, and
 *         per-hero quest timers.
 * @dev    Ported from Omni-Kingdoms QuestFacet.sol:40-82 (`GoldQuestSchema`,
 *         `QuestStorage`). "Gold quest" keeps Omni's name, but the diamond's
 *         only token is SEND: rewards are SEND paid from the Kingdom reward
 *         pot (LibKdPot), and a gem quest yields one "Gem" treasure instead of
 *         Omni's GEM coin. The unused `totemQuest`/`diamondQuest` timers and
 *         Omni's own coin balances (`CoinStorage`) are not kept.
 */
library LibKdQuest {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.quest")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x4b3f054a120b286e38995e9094279ed3e2e01e31aea88eff6c33dfc0e48cd200;

    /// @dev QuestFacet.sol:178: a gold quest lasts `time + 10 - agility`, or
    ///      `time` once agility reaches `time`.
    uint256 internal constant GOLD_AGILITY_BONUS = 10;
    /// @dev QuestFacet.sol:198: a gem quest lasts `610 - agility`, at least 300 seconds.
    uint256 internal constant GEM_BASE_TIME = 610;
    uint256 internal constant GEM_MIN_TIME = 300;
    /// @dev QuestFacet.sol:218: one gem per quest (a "Gem" treasure here).
    uint256 internal constant GEM_REWARD = 1;
    /// @dev Longest gold quest the owner may create or edit to.
    uint256 internal constant MAX_GOLD_TIME = 7 days;

    struct GoldQuest {
        uint256 id;
        uint256 reward; // SEND (wei) paid from the pot per completed quest
        uint256 maxReward; // SEND this quest may still pay out (reserved at start)
        uint256 level; // minimum hero level
        uint256 damage; // health lost (less defense, at least 1)
        uint256 time; // base duration in seconds
        string name;
    }

    /// @custom:storage-location erc7201:send.kingdoms.quest
    struct Storage {
        uint256 goldQuestCount;
        mapping(uint256 => GoldQuest) goldQuests;
        mapping(uint256 => mapping(uint256 => uint256)) goldStart; // questId => heroId => start
        mapping(uint256 => uint256) currentQuest; // heroId => gold quest in progress
        mapping(uint256 => uint256) gemStart; // heroId => start
        mapping(uint256 => uint256) gemCooldown; // heroId => when its last gem quest ended
        mapping(uint256 => uint256) reserved; // heroId => SEND reserved for its gold quest
        uint256 gemTreasure; // treasure schema a gem quest yields, 0 = none
        bool initialized;
        // appended: each gold run's numbers, fixed when it starts, so an
        // owner edit only changes runs that start after it
        mapping(uint256 => uint256) goldReadyAt; // heroId => when its gold quest may end
        mapping(uint256 => uint256) goldDamage; // heroId => health its gold quest costs
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function goldTime(uint256 questTime, uint256 agility) internal pure returns (uint256) {
        return agility >= questTime ? questTime : questTime + GOLD_AGILITY_BONUS - agility;
    }

    function gemTime(uint256 agility) internal pure returns (uint256) {
        return agility >= GEM_MIN_TIME ? GEM_MIN_TIME : GEM_BASE_TIME - agility;
    }

    /// @notice Health a quest of `damage` takes from a hero with `defense`.
    /// @dev    QuestFacet.sol:182.
    function goldDamage(uint256 damage, uint256 defense) internal pure returns (uint256) {
        return defense >= damage ? 1 : damage - defense;
    }

    /// @notice Reverts unless a gold quest's reward and duration are within
    ///         bounds (10,000,000 SEND, 7 days).
    function checkGold(uint256 reward, uint256 time) internal pure {
        LibKdPot.checkReward(reward);
        if (time > MAX_GOLD_TIME) revert QuestTimeTooLong(time, MAX_GOLD_TIME);
    }

    /// @dev Shared by the facet and the init (QuestFacet.sol:128-139).
    function createGold(uint256 reward, uint256 maxReward, uint256 level, uint256 damage, uint256 time, string memory name)
        internal
        returns (uint256 questId)
    {
        checkGold(reward, time);
        Storage storage st = s();
        questId = ++st.goldQuestCount;
        st.goldQuests[questId] = GoldQuest({
            id: questId,
            reward: reward,
            maxReward: maxReward,
            level: level,
            damage: damage,
            time: time,
            name: name
        });
        emit IKdQuestEvents.QuestGoldCreated(questId, reward, maxReward, level, damage, time, name);
    }
}
