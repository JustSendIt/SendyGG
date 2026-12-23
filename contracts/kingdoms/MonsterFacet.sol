// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdTreasure} from "./libraries/LibKdTreasure.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";
import {LibKdMonster, IKdMonsterEvents} from "./libraries/LibKdMonster.sol";
import {MonsterNoSuchMonster} from "./MonsterAdminFacet.sol";

/// @notice The hero's fighting stat is below the monster's hp.
error MonsterTooStrong(uint256 heroId, uint256 power, uint256 hp);
/// @notice The hero's current health must exceed the damage it would take.
error MonsterNotEnoughHealth(uint256 heroId, uint256 currentHealth, uint256 damage);
/// @notice The hero lacks the mana a magic monster costs.
error MonsterNotEnoughMana(uint256 heroId, uint256 mana, uint256 cost);
/// @notice The hero may fight this monster again at `readyAt`.
error MonsterCoolingDown(uint256 heroId, uint256 readyAt);
/// @notice The hero has no SEND staked.
error MonsterNoStake(uint256 heroId);
/// @notice The hero's stake can be withdrawn from `unlockAt` (7 days after its last stake).
error MonsterStakeLocked(uint256 heroId, uint256 unlockAt);

/**
 * @title MonsterFacet
 * @notice Fight the owner's monsters for xp (and SEND from the Kingdom
 *         reward pot where a monster pays it). Basic and treasure monsters
 *         fall to strength or magic, magic monsters to magic plus mana; every
 *         fight costs health and starts a per-hero, per-monster cooldown that
 *         agility shortens. Treasure monsters also fill a per-hero luck
 *         meter by their drop chance and drop a treasure each time it
 *         reaches 100. Staking 1,000,000 SEND per unit adds 1 xp to every magic
 *         fight; a hero's stake unlocks 7 days after its last stake. SEND
 *         rewards count against the hero's daily cap (LibKdPot).
 * @dev    Ported from Omni-Kingdoms MonsterFacet.sol. Every fight is
 *         deterministic: basic and magic fights as in the source, and the
 *         treasure drop is a luck meter instead of a roll. Omni's `_random`
 *         hashed `block.prevrandao` (the constant 1 on Robinhood Chain), and
 *         any roll the caller can see in its own transaction can be forced
 *         by reverting the misses. Fights and stakes are blocked while the
 *         module is paused; unstaking never is.
 */
contract MonsterFacet is Guarded {
    bytes32 internal constant MODULE = "kingdoms.monster";

    /// @notice Whether and when a hero can fight a monster, for the UI.
    struct FightView {
        uint256 kind; // 0 basic, 1 magic, 2 treasure
        uint256 power; // the hero stat compared with hp
        uint256 hp;
        uint256 damage; // health the hero would lose
        uint256 manaCost;
        uint256 wait; // cooldown for this hero, after agility
        uint256 readyAt;
        uint256 xp; // xp a win pays (magic: plus the stake)
        uint256 reward; // SEND a win pays, before the pot's cap
        uint256 pot; // SEND the reward pot holds now
        uint256 dropChance; // percent, treasure monsters only
        bool idle;
        bool strongEnough;
        bool healthy;
        bool enoughMana;
        bool ready;
    }

    // ------------------------------------------------------------------
    // fights
    // ------------------------------------------------------------------

    /// @notice Fights basic monster `monsterId`.
    /// @dev    Ported from MonsterFacet.sol:235-252.
    function monsterFightBasic(uint256 heroId, uint256 monsterId) external whenNotPaused(MODULE) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.basicCount) revert MonsterNoSuchMonster(LibKdMonster.BASIC, monsterId);
        LibKdMonster.BasicMonster storage m = st.basics[monsterId];
        uint256 damage = _engage(h, heroId, _power(h), m.hp, m.damage, m.cooldown, st.basicLastFight[monsterId]);
        h.xp += m.xpReward;
        uint256 paid = LibKdPot.payHero(heroId, msg.sender, m.sendReward);
        emit IKdMonsterEvents.MonsterFought(
            LibKdMonster.BASIC, monsterId, heroId, m.xpReward, m.sendReward, paid, damage, 0
        );
        LibSendPower.earn(msg.sender, LibSendPower.MONSTER_FIGHT, 0);
    }

    /// @notice Fights magic monster `monsterId`, spending its mana cost.
    /// @dev    Ported from MonsterFacet.sol:254-271. Omni checked the magic
    ///         cooldown but wrote the time into the BASIC monster cooldown of
    ///         the same id (line 270), so magic monsters never cooled down and
    ///         fighting one blocked the basic monster sharing its id.
    function monsterFightMagic(uint256 heroId, uint256 monsterId) external whenNotPaused(MODULE) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.magicCount) revert MonsterNoSuchMonster(LibKdMonster.MAGIC, monsterId);
        LibKdMonster.MagicMonster storage m = st.magics[monsterId];
        if (h.mana < m.cost) revert MonsterNotEnoughMana(heroId, h.mana, m.cost);
        uint256 damage = _engage(h, heroId, h.magic, m.hp, m.damage, m.cooldown, st.magicLastFight[monsterId]);
        uint256 xp = m.xpReward + st.stake[heroId];
        h.xp += xp;
        h.mana -= m.cost;
        uint256 paid = LibKdPot.payHero(heroId, msg.sender, m.sendReward);
        emit IKdMonsterEvents.MonsterFought(LibKdMonster.MAGIC, monsterId, heroId, xp, m.sendReward, paid, damage, 0);
        LibSendPower.earn(msg.sender, LibSendPower.MONSTER_FIGHT, 0);
    }

    /// @notice Fights treasure monster `monsterId`. Each win adds the
    ///         monster's `dropChance` to this hero's luck meter for it; when
    ///         the meter reaches 100 it drops one treasure and loses 100.
    /// @dev    Omni stored treasure monsters (MonsterFacet.sol:81-92, :292-316)
    ///         but never shipped their fight; this one is a basic fight plus the
    ///         drop of Omni's (commented-out) dragon quest (MonsterFacet.sol:
    ///         319-344, 5% for a rank-2 "Dscale"). Omni rolled for the drop;
    ///         a roll the caller sees in its own transaction can be forced by
    ///         reverting every miss, so the drop is a meter with the same
    ///         average rate (a 5% monster drops every 20th win) and nothing to
    ///         force.
    ///         Omni's monsters also named a required equipment schema and
    ///         slot; gear schemas live in another module, so that requirement
    ///         is not enforced (see PORTING-KA.md).
    function monsterFightTreasure(uint256 heroId, uint256 monsterId) external whenNotPaused(MODULE) returns (bool dropped) {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.treasureCount) revert MonsterNoSuchMonster(LibKdMonster.TREASURE, monsterId);
        LibKdMonster.TreasureMonster storage m = st.treasures[monsterId];
        uint256 damage = _engage(h, heroId, _power(h), m.hp, m.damage, m.cooldown, st.treasureLastFight[monsterId]);
        h.xp += m.xpReward;
        uint256 paid = LibKdPot.payHero(heroId, msg.sender, m.sendReward);
        uint256 luck = st.treasureLuck[monsterId][heroId] + m.dropChance;
        // A hero that changed hands less than a day ago keeps its luck but
        // drops nothing yet, so a hero rented out of an NFT pool for one
        // transaction cannot be cashed in for its next drop.
        dropped = luck >= LibKdMonster.LUCK_PER_DROP && block.timestamp >= LibKdPot.settledAt(heroId);
        if (dropped) luck -= LibKdMonster.LUCK_PER_DROP;
        st.treasureLuck[monsterId][heroId] = luck;
        if (dropped) LibKdTreasure.mint(msg.sender, m.treasureSchemaId, 1);
        emit IKdMonsterEvents.MonsterFought(
            LibKdMonster.TREASURE, monsterId, heroId, m.xpReward, m.sendReward, paid, damage, dropped ? 1 : 0
        );
        LibSendPower.earn(msg.sender, LibSendPower.MONSTER_FIGHT, 0);
    }

    // ------------------------------------------------------------------
    // stake
    // ------------------------------------------------------------------

    /// @notice Locks 1,000,000 of the caller's SEND (1,000 GOLD) for one more stake unit on the hero.
    /// @dev    Ported from MonsterFacet.sol:398-405 (1,000 GOLD there; anyone
    ///         could stake for any hero). The SEND sits in this module's escrow.
    function monsterStake(uint256 heroId) external whenNotPaused(MODULE) {
        LibKdHero.enforceOwner(heroId);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        LibLedger.move(msg.sender, LibLedger.escrow(MODULE), LibLedger.SEND, LibKdMonster.STAKE_SEND);
        st.stakedSend += LibKdMonster.STAKE_SEND;
        st.lastStakeAt[heroId] = block.timestamp;
        uint256 stake = ++st.stake[heroId];
        emit IKdMonsterEvents.MonsterStaked(heroId, msg.sender, stake);
        // locked 7 days, so a stake and its refund can't be looped; once per hero and stake count
        LibSendPower.earn(msg.sender, LibSendPower.MONSTER_STAKE, LibSendPower.ref2(heroId, stake));
    }

    /// @notice Removes one stake unit and returns its 1,000,000 SEND to the
    ///         hero's holder, from 7 days after the hero's last stake.
    /// @dev    Ported from MonsterFacet.sol:406-413, which CHARGED another 1,000
    ///         GOLD to unstake instead of refunding the stake, and let anyone
    ///         unstake any hero. The lock is new: without it a stake could be
    ///         added and refunded around a single fight, buying its xp for
    ///         nothing.
    function monsterUnstake(uint256 heroId) external {
        LibKdHero.enforceOwner(heroId);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (st.stake[heroId] == 0) revert MonsterNoStake(heroId);
        uint256 unlockAt = st.lastStakeAt[heroId] + LibKdMonster.STAKE_LOCK;
        if (block.timestamp < unlockAt) revert MonsterStakeLocked(heroId, unlockAt);
        uint256 stake = --st.stake[heroId];
        st.stakedSend -= LibKdMonster.STAKE_SEND;
        LibLedger.move(LibLedger.escrow(MODULE), msg.sender, LibLedger.SEND, LibKdMonster.STAKE_SEND);
        emit IKdMonsterEvents.MonsterUnstaked(heroId, msg.sender, stake);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function monsterBasicCount() external view returns (uint256) {
        return LibKdMonster.s().basicCount;
    }

    function monsterBasicAt(uint256 monsterId) external view returns (LibKdMonster.BasicMonster memory) {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.basicCount) revert MonsterNoSuchMonster(LibKdMonster.BASIC, monsterId);
        return st.basics[monsterId];
    }

    function monsterMagicCount() external view returns (uint256) {
        return LibKdMonster.s().magicCount;
    }

    function monsterMagicAt(uint256 monsterId) external view returns (LibKdMonster.MagicMonster memory) {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.magicCount) revert MonsterNoSuchMonster(LibKdMonster.MAGIC, monsterId);
        return st.magics[monsterId];
    }

    function monsterTreasureCount() external view returns (uint256) {
        return LibKdMonster.s().treasureCount;
    }

    function monsterTreasureAt(uint256 monsterId) external view returns (LibKdMonster.TreasureMonster memory) {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.treasureCount) revert MonsterNoSuchMonster(LibKdMonster.TREASURE, monsterId);
        return st.treasures[monsterId];
    }

    /// @notice When the hero last fought monster `monsterId` of `kind` (0 if never).
    function monsterLastFight(uint256 kind, uint256 heroId, uint256 monsterId) external view returns (uint256) {
        return _lastFight(kind, monsterId)[heroId];
    }

    /// @notice The hero's stake units (1,000,000 SEND and +1 magic xp each).
    function monsterStakeOf(uint256 heroId) external view returns (uint256) {
        return LibKdMonster.s().stake[heroId];
    }

    /// @notice All SEND staked in this module's escrow.
    function monsterStakedSend() external view returns (uint256) {
        return LibKdMonster.s().stakedSend;
    }

    /// @notice When the hero's stake can be withdrawn (7 days after its last
    ///         stake; 0 when it has none).
    function monsterStakeUnlockAt(uint256 heroId) external view returns (uint256) {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (st.stake[heroId] == 0) return 0;
        return st.lastStakeAt[heroId] + LibKdMonster.STAKE_LOCK;
    }

    /// @notice The hero's luck meter against treasure monster `monsterId`
    ///         (percent; the next win that brings it to 100 drops a treasure).
    function monsterTreasureLuck(uint256 heroId, uint256 monsterId) external view returns (uint256) {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (monsterId == 0 || monsterId > st.treasureCount) revert MonsterNoSuchMonster(LibKdMonster.TREASURE, monsterId);
        return st.treasureLuck[monsterId][heroId];
    }

    /// @notice SEND (wei) per stake unit.
    function monsterStakeUnit() external pure returns (uint256) {
        return LibKdMonster.STAKE_SEND;
    }

    /// @notice Whether and when `heroId` can fight monster `monsterId` of
    ///         `kind` (0 basic, 1 magic, 2 treasure), with what it would cost and pay.
    function monsterPreview(uint256 kind, uint256 heroId, uint256 monsterId) external view returns (FightView memory v) {
        LibKdHero.Hero storage h = LibKdHero.hero(heroId);
        LibKdMonster.Storage storage st = LibKdMonster.s();
        uint256 cooldown;
        uint256 monsterDamage;
        v.kind = kind;
        if (kind == LibKdMonster.BASIC) {
            if (monsterId == 0 || monsterId > st.basicCount) revert MonsterNoSuchMonster(kind, monsterId);
            LibKdMonster.BasicMonster storage m = st.basics[monsterId];
            (v.power, v.hp, monsterDamage, cooldown, v.xp, v.reward) = (_power(h), m.hp, m.damage, m.cooldown, m.xpReward, m.sendReward);
        } else if (kind == LibKdMonster.MAGIC) {
            if (monsterId == 0 || monsterId > st.magicCount) revert MonsterNoSuchMonster(kind, monsterId);
            LibKdMonster.MagicMonster storage m = st.magics[monsterId];
            (v.power, v.hp, monsterDamage, cooldown, v.reward) = (h.magic, m.hp, m.damage, m.cooldown, m.sendReward);
            v.xp = m.xpReward + st.stake[heroId];
            v.manaCost = m.cost;
        } else {
            if (kind != LibKdMonster.TREASURE || monsterId == 0 || monsterId > st.treasureCount) {
                revert MonsterNoSuchMonster(kind, monsterId);
            }
            LibKdMonster.TreasureMonster storage m = st.treasures[monsterId];
            (v.power, v.hp, monsterDamage, cooldown, v.xp, v.reward) = (_power(h), m.hp, m.damage, m.cooldown, m.xpReward, m.sendReward);
            v.dropChance = m.dropChance;
        }
        v.damage = LibKdMonster.hit(monsterDamage, h.defense);
        v.wait = LibKdMonster.wait(cooldown, h.agility);
        v.readyAt = _lastFight(kind, monsterId)[heroId] + v.wait;
        v.idle = h.status == LibKdHero.IDLE;
        v.strongEnough = v.power >= v.hp;
        v.healthy = h.currentHealth > v.damage;
        v.enoughMana = h.mana >= v.manaCost;
        v.ready = block.timestamp >= v.readyAt;
        v.pot = LibKdPot.balance();
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev MonsterFacet.sol:241: basic (and treasure) fights use the better of strength and magic.
    function _power(LibKdHero.Hero storage h) private view returns (uint256) {
        return h.strength >= h.magic ? h.strength : h.magic;
    }

    /// @dev The shared checks and effects of MonsterFacet.sol:242-251: damage
    ///      less defense (at least 1) must leave the hero alive, the
    ///      agility-shortened cooldown must have passed, the hero's stat must
    ///      reach the monster's hp. Applies the damage and stamps the fight.
    function _engage(
        LibKdHero.Hero storage h,
        uint256 heroId,
        uint256 power,
        uint256 hp,
        uint256 monsterDamage,
        uint256 cooldown,
        mapping(uint256 => uint256) storage lastFight
    ) private returns (uint256 damage) {
        damage = LibKdMonster.hit(monsterDamage, h.defense);
        if (h.currentHealth <= damage) revert MonsterNotEnoughHealth(heroId, h.currentHealth, damage);
        uint256 readyAt = lastFight[heroId] + LibKdMonster.wait(cooldown, h.agility);
        if (block.timestamp < readyAt) revert MonsterCoolingDown(heroId, readyAt);
        if (power < hp) revert MonsterTooStrong(heroId, power, hp);
        h.currentHealth -= damage;
        lastFight[heroId] = block.timestamp;
    }

    function _lastFight(uint256 kind, uint256 monsterId) private view returns (mapping(uint256 => uint256) storage) {
        LibKdMonster.Storage storage st = LibKdMonster.s();
        if (kind == LibKdMonster.BASIC) return st.basicLastFight[monsterId];
        if (kind == LibKdMonster.MAGIC) return st.magicLastFight[monsterId];
        if (kind == LibKdMonster.TREASURE) return st.treasureLastFight[monsterId];
        revert MonsterNoSuchMonster(kind, monsterId);
    }
}
