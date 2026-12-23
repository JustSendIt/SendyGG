// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdHeroMint, IKdHeroEvents, HeroBadClass} from "./libraries/LibKdHeroMint.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";

/// @notice All 8,000 heroes of the paid mint exist.
error HeroSoldOut(uint256 cap);
/// @notice The hero needs `needed` xp (10 per level) to level up.
error HeroNotEnoughXp(uint256 heroId, uint256 xp, uint256 needed);
/// @notice Level-up stats are 0 strength, 1 health, 2 agility, 3 magic, 4 defense, 5 max mana, 6 luck.
error HeroBadStat(uint256 stat);

/**
 * @title HeroFacet
 * @notice Kingdoms heroes: mint one (0.016 ETH to the treasury), level it up
 *         with the xp it earns, and rename it. Also the owner's door to the
 *         Kingdom reward pot (`heroFundPot`), the SEND that quests, monsters
 *         and the arena pay their rewards from.
 * @dev    Ported from Omni-Kingdoms PlayerFacet.sol, ERC721Facet.sol,
 *         ERC721FacetInternal.sol and PlayerSlotLib.sol. A hero is the unique
 *         ledger id `LibKdHero.ledgerId(heroId)`: ownership, transfers and
 *         approvals are the ledger's ERC-6909 functions, which replace the
 *         reference's ERC-721 copy. Views are in HeroViewFacet.
 */
contract HeroFacet is Guarded {
    bytes32 internal constant MODULE = "kingdoms.hero";

    /// @notice Mints a level-1 hero of `heroClass` (0 warrior, 1 assassin,
    ///         2 mage) named `name` (3-10 bytes, unique) to `to`.
    /// @dev    Ported from PlayerFacet.sol:294-307. The 0.016 ETH price is taken
    ///         from the caller's ledger ETH after `msg.value` is credited, so a
    ///         caller may pay from an earlier deposit; anything sent above the
    ///         price stays the caller's ledger ETH (Omni forwarded all of
    ///         `msg.value` to a hard-coded fee address).
    function heroMint(string calldata name, bool male, uint256 heroClass, address to)
        external
        payable
        whenNotPaused(MODULE)
        returns (uint256 heroId)
    {
        LibLedger.wrapValue();
        if (heroClass > LibKdHero.MAGE) revert HeroBadClass(heroClass);
        if (LibKdHero.s().heroCount >= LibKdHeroMint.MINT_CAP) revert HeroSoldOut(LibKdHeroMint.MINT_CAP);
        LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.ETH, LibKdHeroMint.MINT_PRICE);
        heroId = LibKdHeroMint.mint(to, name, male, heroClass);
        LibSendPower.earn(msg.sender, LibSendPower.HERO_MINT, LibSendPower.ref1(heroId)); // the payer, once per hero
    }

    /// @notice Spends `level * 10` xp to gain a level, one point of `stat`
    ///         and full health.
    /// @dev    Ported from PlayerFacet.sol:242-272. `stat` uses the one stat
    ///         table of LibKdHero, shared with gear: 0 strength, 1 health,
    ///         2 agility, 3 magic, 4 defense, 5 max mana (mana refilled),
    ///         6 luck. Omni's level-up had 5 luck and 6 mana, the reverse of
    ///         its own gear table. Omni let anyone level up anyone's hero and
    ///         pick the stat, and read any value above 5 as mana; here only
    ///         the holder can, and values above 6 revert.
    function heroLevelUp(uint256 heroId, uint256 stat) external {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        if (stat > LibKdHero.STAT_LUCK) revert HeroBadStat(stat);
        uint256 needed = h.level * LibKdHeroMint.XP_PER_LEVEL;
        if (h.xp < needed) revert HeroNotEnoughXp(heroId, h.xp, needed);
        if (stat == LibKdHero.STAT_STRENGTH) h.strength++;
        else if (stat == LibKdHero.STAT_HEALTH) h.health++;
        else if (stat == LibKdHero.STAT_AGILITY) h.agility++;
        else if (stat == LibKdHero.STAT_MAGIC) h.magic++;
        else if (stat == LibKdHero.STAT_DEFENSE) h.defense++;
        else if (stat == LibKdHero.STAT_MAX_MANA) h.mana = ++h.maxMana;
        else h.luck++;
        h.currentHealth = h.health;
        h.xp -= needed;
        uint256 level = ++h.level;
        emit IKdHeroEvents.HeroLeveledUp(heroId, stat, level);
        LibSendPower.earn(msg.sender, LibSendPower.HERO_LEVEL_UP, LibSendPower.ref2(heroId, level));
    }

    /// @notice Renames the caller's hero (4-9 bytes, unique); the old name is freed.
    /// @dev    Ported from PlayerFacet.sol:192-204 and :313-316 (free). The
    ///         reference's paid twin `changeNameFee` (PlayerDropFacet.sol:328,
    ///         10 wei kept by the diamond) is not ported.
    function heroChangeName(uint256 heroId, string calldata newName) external {
        LibKdHero.Hero storage h = LibKdHero.enforceOwner(heroId);
        bytes32 key = LibKdHeroMint.checkName(newName, LibKdHeroMint.RENAME_MIN, LibKdHeroMint.RENAME_MAX);
        LibKdHero.Storage storage hs = LibKdHero.s();
        delete hs.usedNames[keccak256(bytes(h.name))];
        hs.usedNames[key] = true;
        h.name = newName;
        LibLedger.setMeta(LibKdHero.ledgerId(heroId), newName, "HERO", 0);
        emit IKdHeroEvents.HeroNameChanged(msg.sender, heroId, newName);
    }

    /// @notice Moves `amount` of the owner's ledger SEND into the Kingdom
    ///         reward pot (see LibKdPot). There is no way to take it back out
    ///         except as rewards.
    /// @dev    New: Omni-Kingdoms minted its rewards (and paid gold quests from
    ///         a hard-coded fee wallet); Send never mints SEND.
    function heroFundPot(uint256 amount) external onlyOwner {
        LibKdPot.fund(msg.sender, amount);
    }

    /// @notice Sets the SEND one hero may draw from the pot per UTC day
    ///         through gold quests and monster rewards (at most 10,000,000
    ///         SEND; 200,000 SEND until set). The arena's daily reward has its
    ///         own rule.
    function heroSetDailyCap(uint256 cap) external onlyOwner {
        LibKdPot.setHeroDailyCap(cap);
    }
}
