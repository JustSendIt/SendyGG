// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdTrain, IKdTrainEvents} from "./libraries/LibKdTrain.sol";

/// @notice Health training needs the hero below its maximum health.
error TrainHealthFull(uint256 heroId);
/// @notice Mana training needs the hero below its maximum mana.
error TrainManaFull(uint256 heroId);
/// @notice The hero is not in the training this call ends (status codes per LibKdHero).
error TrainNotTraining(uint256 heroId, uint256 status);
/// @notice The session ends at `readyAt`.
error TrainTooEarly(uint256 heroId, uint256 readyAt);
/// @notice The next mana session may start at `readyAt`.
error TrainCoolingDown(uint256 heroId, uint256 readyAt);

/**
 * @title TrainFacet
 * @notice Rest a hero to recover health (+3 per session, 10-30 seconds by
 *         agility) or train its mana (+1 per 5-minute session). A training
 *         hero is busy (status 1 or 3) until its holder ends the session.
 * @dev    Ported from Omni-Kingdoms TrainFacet.sol. Starting is blocked while
 *         the module is paused; ending never is.
 */
contract TrainFacet is Guarded {
    bytes32 internal constant MODULE = "kingdoms.train";

    /// @notice Everything the UI needs to draw a hero's training.
    struct TrainView {
        uint256 status; // LibKdHero status code
        uint256 healthStart; // 0 unless health training
        uint256 healthReadyAt; // when health training may end
        uint256 manaStart; // 0 unless mana training
        uint256 manaReadyAt; // when mana training may end
        uint256 nextManaAt; // earliest start of the next mana session
        uint256 healthTime; // seconds a health session takes for this hero
    }

    struct TrainConfig {
        uint256 healthBaseTime;
        uint256 healthMinTime;
        uint256 healthGain;
        uint256 manaTime;
        uint256 manaGain;
        uint256 manaCooldown;
    }

    /// @notice Starts a health session for an idle hero below full health.
    /// @dev    Ported from TrainFacet.sol:56-65.
    function trainStartHealth(uint256 heroId) external whenNotPaused(MODULE) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        if (h.health <= h.currentHealth) revert TrainHealthFull(heroId);
        h.status = LibKdHero.HEALTH_TRAIN;
        LibKdTrain.Storage storage t = LibKdTrain.s();
        t.healthStart[heroId] = block.timestamp;
        delete t.cooldown[heroId];
        emit IKdTrainEvents.TrainHealthStarted(msg.sender, heroId);
    }

    /// @notice Ends a health session: +3 current health, capped at the maximum.
    /// @dev    Ported from TrainFacet.sol:67-83. Omni's else-branch set the
    ///         MAXIMUM health down to the current one when the hero was less
    ///         than 3 short of full (`health = currentHealth`), so the last
    ///         session cost the hero max health; here it heals to full.
    function trainEndHealth(uint256 heroId) external {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        if (h.status != LibKdHero.HEALTH_TRAIN) revert TrainNotTraining(heroId, h.status);
        LibKdTrain.Storage storage t = LibKdTrain.s();
        uint256 readyAt = t.healthStart[heroId] + LibKdTrain.healthTime(h.agility);
        if (block.timestamp < readyAt) revert TrainTooEarly(heroId, readyAt);
        h.status = LibKdHero.IDLE;
        delete t.healthStart[heroId];
        // Gear can change max health mid-session, so never assume health > currentHealth.
        if (h.health > h.currentHealth && h.health - h.currentHealth >= LibKdTrain.HEALTH_GAIN) {
            h.currentHealth += LibKdTrain.HEALTH_GAIN;
        } else {
            h.currentHealth = h.health;
        }
        emit IKdTrainEvents.TrainHealthEnded(msg.sender, heroId, h.currentHealth);
        LibSendPower.earn(msg.sender, LibSendPower.TRAIN_SESSION, 0);
    }

    /// @notice Starts a 300-second mana session for an idle hero below full mana.
    /// @dev    Ported from TrainFacet.sol:85-95. The full-mana check is new: Omni
    ///         checked it only when the session ENDED, so a hero that started
    ///         at full mana could never end its session and stayed busy forever.
    function trainStartMana(uint256 heroId) external whenNotPaused(MODULE) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        if (h.mana >= h.maxMana) revert TrainManaFull(heroId);
        LibKdTrain.Storage storage t = LibKdTrain.s();
        uint256 readyAt = t.cooldown[heroId] + LibKdTrain.MANA_COOLDOWN;
        if (block.timestamp < readyAt) revert TrainCoolingDown(heroId, readyAt);
        h.status = LibKdHero.MANA_TRAIN;
        t.manaStart[heroId] = block.timestamp;
        delete t.cooldown[heroId];
        emit IKdTrainEvents.TrainManaStarted(msg.sender, heroId);
    }

    /// @notice Ends a mana session: +1 mana, capped at the maximum.
    /// @dev    Ported from TrainFacet.sol:97-108.
    function trainEndMana(uint256 heroId) external {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        if (h.status != LibKdHero.MANA_TRAIN) revert TrainNotTraining(heroId, h.status);
        LibKdTrain.Storage storage t = LibKdTrain.s();
        uint256 readyAt = t.manaStart[heroId] + LibKdTrain.MANA_TIME;
        if (block.timestamp < readyAt) revert TrainTooEarly(heroId, readyAt);
        h.status = LibKdHero.IDLE;
        delete t.manaStart[heroId];
        t.cooldown[heroId] = block.timestamp;
        if (h.mana < h.maxMana) h.mana += LibKdTrain.MANA_GAIN;
        emit IKdTrainEvents.TrainManaEnded(msg.sender, heroId, h.mana);
        LibSendPower.earn(msg.sender, LibSendPower.TRAIN_SESSION, 0);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice When the hero's health session started (Omni `getHealthStart`), 0 if none.
    function trainHealthStart(uint256 heroId) external view returns (uint256) {
        return LibKdTrain.s().healthStart[heroId];
    }

    /// @notice When the hero's mana session started (Omni `getManaStart`), 0 if none.
    function trainManaStart(uint256 heroId) external view returns (uint256) {
        return LibKdTrain.s().manaStart[heroId];
    }

    /// @notice The hero's training state with every timer resolved.
    function trainPreview(uint256 heroId) external view returns (TrainView memory v) {
        LibKdHero.Hero storage h = LibKdHero.hero(heroId);
        LibKdTrain.Storage storage t = LibKdTrain.s();
        v.status = h.status;
        v.healthTime = LibKdTrain.healthTime(h.agility);
        v.healthStart = t.healthStart[heroId];
        if (v.healthStart != 0) v.healthReadyAt = v.healthStart + v.healthTime;
        v.manaStart = t.manaStart[heroId];
        if (v.manaStart != 0) v.manaReadyAt = v.manaStart + LibKdTrain.MANA_TIME;
        v.nextManaAt = t.cooldown[heroId] + LibKdTrain.MANA_COOLDOWN;
    }

    function trainConfig() external pure returns (TrainConfig memory) {
        return TrainConfig({
            healthBaseTime: LibKdTrain.HEALTH_BASE_TIME,
            healthMinTime: LibKdTrain.HEALTH_MIN_TIME,
            healthGain: LibKdTrain.HEALTH_GAIN,
            manaTime: LibKdTrain.MANA_TIME,
            manaGain: LibKdTrain.MANA_GAIN,
            manaCooldown: LibKdTrain.MANA_COOLDOWN
        });
    }
}
