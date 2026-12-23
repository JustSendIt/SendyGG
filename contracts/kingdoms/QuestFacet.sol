// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdTreasure, KdNoSuchTreasure} from "./libraries/LibKdTreasure.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";
import {LibKdQuest, IKdQuestEvents} from "./libraries/LibKdQuest.sol";

/// @notice No gold quest with this id exists.
error QuestNoSuchGoldQuest(uint256 questId);
/// @notice The quest's remaining budget cannot pay another reward.
error QuestBudgetSpent(uint256 questId, uint256 maxReward, uint256 reward);
/// @notice The hero's current health must exceed the quest's damage.
error QuestNotEnoughHealth(uint256 heroId, uint256 currentHealth, uint256 damage);
/// @notice The hero is below the quest's level.
error QuestLevelTooLow(uint256 heroId, uint256 level, uint256 needed);
/// @notice The hero is not on the kind of quest this call ends (status codes per LibKdHero).
error QuestNotQuesting(uint256 heroId, uint256 status);
/// @notice The hero is on gold quest `current`, not `questId`.
error QuestWrongQuest(uint256 heroId, uint256 current, uint256 questId);
/// @notice The quest ends at `readyAt`.
error QuestTooEarly(uint256 heroId, uint256 readyAt);
/// @notice The hero's next gem quest may start at `readyAt`.
error QuestCoolingDown(uint256 heroId, uint256 readyAt);

/**
 * @title QuestFacet
 * @notice Send a hero on a gold quest (owner-made: SEND reward, budget,
 *         minimum level, damage, duration) or a gem quest (one "Gem" treasure,
 *         about 5-10 minutes by agility, then a cooldown as long as the quest).
 *         Gold quest rewards are SEND paid from the Kingdom reward pot,
 *         capped by the hero's daily cap (LibKdPot) and by what the pot
 *         holds. A run keeps the end time, damage and reward fixed at its
 *         start; rewards are at most 10,000,000 SEND and runs at most 7 days.
 * @dev    Ported from Omni-Kingdoms QuestFacet.sol. Starting is blocked while
 *         the module is paused; ending (claiming the reward) never is.
 */
contract QuestFacet is Guarded {
    bytes32 internal constant MODULE = "kingdoms.quest";

    /// @notice A hero's quest state with every timer resolved.
    struct QuestView {
        uint256 status; // LibKdHero status code
        uint256 goldQuestId; // gold quest in progress, 0 if none
        uint256 goldStart;
        uint256 goldReadyAt;
        uint256 gemStart; // 0 unless gem questing
        uint256 gemReadyAt;
        uint256 nextGemAt; // earliest start of the next gem quest
        uint256 gemTime; // seconds a gem quest takes for this hero
    }

    struct QuestConfig {
        uint256 goldAgilityBonus;
        uint256 gemBaseTime;
        uint256 gemMinTime;
        uint256 gemReward; // treasures per gem quest
        uint256 gemTreasure; // their schema id, 0 = none
        uint256 pot; // SEND the reward pot holds now
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Creates a gold quest paying `reward` SEND (wei) per run, at
    ///         most `maxReward` SEND in total, from the reward pot.
    /// @dev    Ported from QuestFacet.sol:277-284 (there gated to a hard-coded EOA).
    function questCreateGold(
        uint256 reward,
        uint256 maxReward,
        uint256 level,
        uint256 damage,
        uint256 time,
        string calldata name
    ) external onlyOwner returns (uint256 questId) {
        questId = LibKdQuest.createGold(reward, maxReward, level, damage, time, name);
    }

    /// @notice Rewrites a gold quest (e.g. to refill its budget). Heroes
    ///         already on it finish under the numbers they started with (end
    ///         time, damage and reserved reward are fixed at the start). The
    ///         reward is at most 10,000,000 SEND and the duration at most 7 days.
    function questEditGold(
        uint256 questId,
        uint256 reward,
        uint256 maxReward,
        uint256 level,
        uint256 damage,
        uint256 time,
        string calldata name
    ) external onlyOwner {
        LibKdQuest.GoldQuest storage q = _quest(questId);
        LibKdQuest.checkGold(reward, time);
        q.reward = reward;
        q.maxReward = maxReward;
        q.level = level;
        q.damage = damage;
        q.time = time;
        q.name = name;
        emit IKdQuestEvents.QuestGoldEdited(questId);
    }

    /// @notice Sets the treasure schema a gem quest yields (0: none).
    function questSetGemTreasure(uint256 schemaId) external onlyOwner {
        if (schemaId != 0 && !LibKdTreasure.s().schemas[schemaId].exists) revert KdNoSuchTreasure(schemaId);
        LibKdQuest.s().gemTreasure = schemaId;
        emit IKdQuestEvents.QuestGemTreasureSet(schemaId);
    }

    // ------------------------------------------------------------------
    // gold quests
    // ------------------------------------------------------------------

    /// @notice Starts gold quest `questId` with an idle hero of at least the
    ///         quest's level whose current health exceeds the quest's damage.
    /// @dev    Ported from QuestFacet.sol:141-155. The reward is reserved from
    ///         the budget now: Omni subtracted it at the end, so a quest whose
    ///         budget ran short (or two heroes racing for its last reward)
    ///         reverted `endQuestGold` forever and left the hero stuck. Omni
    ///         also paid rewards out of a hard-coded fee wallet's GOLD and
    ///         required it to hold 10,000 + reward at the start; here the
    ///         reward pot pays at the end, capped to what it holds.
    function questStartGold(uint256 heroId, uint256 questId) external whenNotPaused(MODULE) {
        LibKdQuest.GoldQuest storage q = _quest(questId);
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        if (q.maxReward < q.reward) revert QuestBudgetSpent(questId, q.maxReward, q.reward);
        if (h.currentHealth <= q.damage) revert QuestNotEnoughHealth(heroId, h.currentHealth, q.damage);
        if (h.level < q.level) revert QuestLevelTooLow(heroId, h.level, q.level);
        q.maxReward -= q.reward;
        LibKdQuest.Storage storage st = LibKdQuest.s();
        st.goldStart[questId][heroId] = block.timestamp;
        st.currentQuest[heroId] = questId;
        st.reserved[heroId] = q.reward;
        // Fixed now: a later owner edit cannot strand or retune this run.
        st.goldReadyAt[heroId] = block.timestamp + LibKdQuest.goldTime(q.time, h.agility);
        st.goldDamage[heroId] = LibKdQuest.goldDamage(q.damage, h.defense);
        h.status = LibKdHero.GOLD_QUEST;
        emit IKdQuestEvents.QuestGoldStarted(msg.sender, heroId, questId);
    }

    /// @notice Ends the hero's gold quest: the hero takes the quest's damage
    ///         less its defense (at least 1, both as they were at the start)
    ///         and the caller gets the reward from the pot, capped to what is
    ///         left of the hero's daily cap and to the pot; any shortfall goes
    ///         back to the quest's budget.
    /// @dev    Ported from QuestFacet.sol:170-190.
    function questEndGold(uint256 heroId, uint256 questId) external {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        if (h.status != LibKdHero.GOLD_QUEST) revert QuestNotQuesting(heroId, h.status);
        LibKdQuest.Storage storage st = LibKdQuest.s();
        uint256 current = st.currentQuest[heroId];
        if (current != questId) revert QuestWrongQuest(heroId, current, questId);
        LibKdQuest.GoldQuest storage q = st.goldQuests[questId];
        uint256 readyAt = st.goldReadyAt[heroId];
        if (block.timestamp < readyAt) revert QuestTooEarly(heroId, readyAt);

        h.status = LibKdHero.IDLE;
        uint256 damage = st.goldDamage[heroId];
        // Gear can lower health mid-quest; a hero at 0 health still comes home.
        h.currentHealth = h.currentHealth > damage ? h.currentHealth - damage : 0;
        uint256 reward = st.reserved[heroId];
        delete st.currentQuest[heroId];
        delete st.goldStart[questId][heroId];
        delete st.reserved[heroId];
        delete st.goldReadyAt[heroId];
        delete st.goldDamage[heroId];
        uint256 paid = LibKdPot.payHero(heroId, msg.sender, reward);
        if (paid < reward) q.maxReward += reward - paid;
        emit IKdQuestEvents.QuestGoldEnded(msg.sender, heroId, questId, reward, paid, damage);
        LibSendPower.earn(msg.sender, LibSendPower.QUEST_GOLD, LibSendPower.ref2(heroId, readyAt)); // once per run
    }

    // ------------------------------------------------------------------
    // gem quests
    // ------------------------------------------------------------------

    /// @notice Starts a gem quest. It lasts `610 - agility` seconds (at least
    ///         300), and the next one may start that long after the last ended.
    /// @dev    Ported from QuestFacet.sol:192-202.
    function questStartGem(uint256 heroId) external whenNotPaused(MODULE) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdQuest.Storage storage st = LibKdQuest.s();
        uint256 readyAt = st.gemCooldown[heroId] + LibKdQuest.gemTime(h.agility);
        if (block.timestamp < readyAt) revert QuestCoolingDown(heroId, readyAt);
        h.status = LibKdHero.GEM_QUEST;
        st.gemStart[heroId] = block.timestamp;
        emit IKdQuestEvents.QuestGemStarted(msg.sender, heroId);
    }

    /// @notice Ends a gem quest and mints the caller one "Gem" treasure.
    /// @dev    Ported from QuestFacet.sol:204-220, where it minted one GEM coin;
    ///         SEND is the diamond's only token, so the gem is an item.
    function questEndGem(uint256 heroId) external {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        if (h.status != LibKdHero.GEM_QUEST) revert QuestNotQuesting(heroId, h.status);
        LibKdQuest.Storage storage st = LibKdQuest.s();
        uint256 readyAt = st.gemStart[heroId] + LibKdQuest.gemTime(h.agility);
        if (block.timestamp < readyAt) revert QuestTooEarly(heroId, readyAt);
        h.status = LibKdHero.IDLE;
        delete st.gemStart[heroId];
        st.gemCooldown[heroId] = block.timestamp;
        uint256 schemaId = st.gemTreasure;
        uint256 amount = schemaId == 0 ? 0 : LibKdQuest.GEM_REWARD;
        if (amount != 0) LibKdTreasure.mint(msg.sender, schemaId, amount);
        emit IKdQuestEvents.QuestGemEnded(msg.sender, heroId, schemaId, amount);
        LibSendPower.earn(msg.sender, LibSendPower.QUEST_GEM, LibSendPower.ref2(heroId, readyAt)); // once per run
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function questGoldCount() external view returns (uint256) {
        return LibKdQuest.s().goldQuestCount;
    }

    /// @notice Gold quest `questId` (reverts for an unknown id).
    function questGoldAt(uint256 questId) external view returns (LibKdQuest.GoldQuest memory) {
        return _quest(questId);
    }

    /// @notice Every gold quest, ids 1..questGoldCount().
    function questGoldAll() external view returns (LibKdQuest.GoldQuest[] memory quests) {
        LibKdQuest.Storage storage st = LibKdQuest.s();
        quests = new LibKdQuest.GoldQuest[](st.goldQuestCount);
        for (uint256 i; i < quests.length; ++i) {
            quests[i] = st.goldQuests[i + 1];
        }
    }

    /// @notice When `heroId` started gold quest `questId` (Omni `getGoldStart`), 0 if not on it.
    function questGoldStart(uint256 heroId, uint256 questId) external view returns (uint256) {
        return LibKdQuest.s().goldStart[questId][heroId];
    }

    /// @notice When the hero started its gem quest (Omni `getGemStart`), 0 if none.
    function questGemStart(uint256 heroId) external view returns (uint256) {
        return LibKdQuest.s().gemStart[heroId];
    }

    /// @notice When the hero's last gem quest ended (Omni `getCooldown`).
    function questGemCooldown(uint256 heroId) external view returns (uint256) {
        return LibKdQuest.s().gemCooldown[heroId];
    }

    /// @notice How long gold quest `questId` takes for this hero.
    function questGoldTime(uint256 heroId, uint256 questId) external view returns (uint256) {
        return LibKdQuest.goldTime(_quest(questId).time, LibKdHero.hero(heroId).agility);
    }

    /// @notice Health gold quest `questId` would cost this hero.
    function questGoldDamage(uint256 heroId, uint256 questId) external view returns (uint256) {
        return LibKdQuest.goldDamage(_quest(questId).damage, LibKdHero.hero(heroId).defense);
    }

    /// @notice The hero's quest state with every timer resolved.
    function questPreview(uint256 heroId) external view returns (QuestView memory v) {
        LibKdHero.Hero storage h = LibKdHero.hero(heroId);
        LibKdQuest.Storage storage st = LibKdQuest.s();
        v.status = h.status;
        v.goldQuestId = st.currentQuest[heroId];
        if (v.goldQuestId != 0) {
            v.goldStart = st.goldStart[v.goldQuestId][heroId];
            v.goldReadyAt = st.goldReadyAt[heroId];
        }
        v.gemTime = LibKdQuest.gemTime(h.agility);
        v.gemStart = st.gemStart[heroId];
        if (v.gemStart != 0) v.gemReadyAt = v.gemStart + v.gemTime;
        v.nextGemAt = st.gemCooldown[heroId] + v.gemTime;
    }

    function questConfig() external view returns (QuestConfig memory) {
        return QuestConfig({
            goldAgilityBonus: LibKdQuest.GOLD_AGILITY_BONUS,
            gemBaseTime: LibKdQuest.GEM_BASE_TIME,
            gemMinTime: LibKdQuest.GEM_MIN_TIME,
            gemReward: LibKdQuest.GEM_REWARD,
            gemTreasure: LibKdQuest.s().gemTreasure,
            pot: LibKdPot.balance()
        });
    }

    function _quest(uint256 questId) private view returns (LibKdQuest.GoldQuest storage) {
        if (questId == 0 || questId > LibKdQuest.s().goldQuestCount) revert QuestNoSuchGoldQuest(questId);
        return LibKdQuest.s().goldQuests[questId];
    }
}
