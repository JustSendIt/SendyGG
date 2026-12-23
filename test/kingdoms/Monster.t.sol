// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture, KaSchemaSeeder} from "./KaFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {KdNoSuchTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {LibKdMonster, IKdMonsterEvents, MonsterBadDropChance} from "../../contracts/kingdoms/libraries/LibKdMonster.sol";
import {MonsterNoSuchMonster} from "../../contracts/kingdoms/MonsterAdminFacet.sol";
import {
    MonsterFacet,
    MonsterTooStrong,
    MonsterNotEnoughHealth,
    MonsterNotEnoughMana,
    MonsterCoolingDown,
    MonsterNoStake,
    MonsterStakeLocked
} from "../../contracts/kingdoms/MonsterFacet.sol";
import {KdRewardTooHigh} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {MonsterInit, MonsterAlreadyInitialized} from "../../contracts/kingdoms/init/MonsterInit.sol";

contract MonsterTest is KaFixture {
    bytes32 internal constant MODULE = "kingdoms.monster";
    uint256 internal constant BASIC = 0;
    uint256 internal constant MAGIC = 1;
    uint256 internal constant TREASURE = 2;

    uint256 internal warrior; // str 11, health 12, magic 10, mana 10, agility 10, defense 11
    uint256 internal mage; // str 10, health 10, magic 12, mana 12, agility 10, defense 10

    function setUp() public {
        setUpKa();
        cutMonster();
        fundPot(1_000 * GOLD);
        warrior = mintHero(alice, "Arthur", 0);
        mage = mintHero(alice, "Merlin", 2);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSeedsTheRoster() public view {
        assertEq(monster.monsterBasicCount(), 4);
        assertEq(monster.monsterMagicCount(), 3);
        assertEq(monster.monsterTreasureCount(), 3);
        LibKdMonster.BasicMonster memory b = monster.monsterBasicAt(2);
        assertEq(b.id, 2);
        assertEq(b.xpReward, 3);
        assertEq(b.sendReward, 0);
        assertEq(b.damage, 13);
        assertEq(b.hp, 11);
        assertEq(b.cooldown, 300);
        assertEq(b.name, "Goblin");
        LibKdMonster.MagicMonster memory m = monster.monsterMagicAt(3);
        assertEq(m.id, 3);
        assertEq(m.xpReward, 15);
        assertEq(m.cost, 4);
        assertEq(m.cooldown, 3600);
        assertEq(m.name, "Lich");
        LibKdMonster.TreasureMonster memory t = monster.monsterTreasureAt(3);
        assertEq(t.id, 3);
        assertEq(t.xpReward, 1);
        assertEq(t.sendReward, 50 * GOLD);
        assertEq(t.cooldown, 43200);
        assertEq(t.treasureSchemaId, 2);
        assertEq(t.dropChance, 5);
        assertEq(t.name, "Dragon");
        assertEq(ledger.name(treasureId(1)), "Gem");
        assertEq(ledger.name(treasureId(2)), "Dragon Scale");
        assertEq(ledger.name(treasureId(3)), "Goblin Ear");
        assertEq(ledger.name(treasureId(4)), "Wisp Essence");
        assertEq(monster.monsterTreasureAt(1).treasureSchemaId, 3);
        assertEq(monster.monsterTreasureAt(2).treasureSchemaId, 4);
    }

    function test_InitRunsOnce() public {
        MonsterInit again = new MonsterInit();
        vm.expectRevert(MonsterAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(MonsterInit.initMonster, ()));
    }

    // ------------------------------------------------------------------
    // basic monsters
    // ------------------------------------------------------------------

    function test_FightSlime() public {
        vm.expectEmit(diamond);
        emit IKdMonsterEvents.MonsterFought(BASIC, 1, warrior, 1, 0, 0, 1, 0);
        vm.prank(alice);
        monster.monsterFightBasic(warrior, 1);
        LibKdHero.Hero memory h = heroOf(warrior);
        assertEq(h.xp, 1);
        assertEq(h.currentHealth, 11); // defense 11 >= damage 1: 1
        assertEq(monster.monsterLastFight(BASIC, warrior, 1), T0);

        // cooldown 60, agility 10 < 30: 60 - 10 + 10 = 60
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterCoolingDown.selector, warrior, T0 + 60));
        monster.monsterFightBasic(warrior, 1);
        vm.warp(T0 + 60);
        vm.prank(alice);
        monster.monsterFightBasic(warrior, 1);
        assertEq(heroOf(warrior).xp, 2);
    }

    function test_BasicFightUsesTheBetterOfStrengthAndMagic() public {
        vm.prank(alice);
        monster.monsterFightBasic(mage, 2); // Goblin hp 11: magic 12 wins
        LibKdHero.Hero memory h = heroOf(mage);
        assertEq(h.xp, 3);
        assertEq(h.currentHealth, 7); // 13 - defense 10
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterTooStrong.selector, warrior, 11, 14));
        monster.monsterFightBasic(warrior, 3); // Orc Brute hp 14
    }

    function test_FightNeedsHealthIdleAndHolder() public {
        setStat(warrior, F_CUR_HEALTH, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterNotEnoughHealth.selector, warrior, 1, 1));
        monster.monsterFightBasic(warrior, 1);
        setStat(warrior, F_STATUS, LibKdHero.GEM_QUEST);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, warrior, LibKdHero.GEM_QUEST));
        monster.monsterFightBasic(warrior, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, mage, bob));
        monster.monsterFightBasic(mage, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, BASIC, 9));
        monster.monsterFightBasic(mage, 9);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, MAGIC, 0));
        monster.monsterFightMagic(mage, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, TREASURE, 4));
        monster.monsterFightTreasure(mage, 4);
    }

    function test_AgilityHalvesTheCooldownAtMost() public {
        assertEq(monster.monsterPreview(BASIC, warrior, 2).wait, 300); // 300 - 10 + 10
        setStat(warrior, F_AGILITY, 149);
        assertEq(monster.monsterPreview(BASIC, warrior, 2).wait, 161); // 300 - 149 + 10
        setStat(warrior, F_AGILITY, 150);
        assertEq(monster.monsterPreview(BASIC, warrior, 2).wait, 150); // half
    }

    // ------------------------------------------------------------------
    // magic monsters
    // ------------------------------------------------------------------

    function test_FightWispSpendsMana() public {
        vm.expectEmit(diamond);
        emit IKdMonsterEvents.MonsterFought(MAGIC, 1, mage, 2, 0, 0, 1, 0);
        vm.prank(alice);
        monster.monsterFightMagic(mage, 1);
        LibKdHero.Hero memory h = heroOf(mage);
        assertEq(h.xp, 2);
        assertEq(h.mana, 11);
        assertEq(h.currentHealth, 9); // defense 10 >= damage 5: 1
        assertEq(monster.monsterLastFight(MAGIC, mage, 1), T0);
    }

    function test_MagicNeedsManaAndMagic() public {
        setStat(mage, F_MANA, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterNotEnoughMana.selector, mage, 0, 1));
        monster.monsterFightMagic(mage, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterTooStrong.selector, warrior, 10, 12));
        monster.monsterFightMagic(warrior, 2); // Shade needs magic 12; strength does not count
    }

    /// @dev Regression: Omni checked the magic cooldown but stamped the BASIC
    ///      monster cooldown of the same id, so magic monsters never cooled
    ///      down and a magic fight blocked the basic monster sharing its id.
    function test_MagicCooldownIsItsOwn() public {
        vm.prank(alice);
        monster.monsterFightMagic(mage, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterCoolingDown.selector, mage, T0 + 300));
        monster.monsterFightMagic(mage, 1);
        assertEq(monster.monsterLastFight(BASIC, mage, 1), 0);
        vm.prank(alice);
        monster.monsterFightBasic(mage, 1); // the Slime is not blocked
    }

    // ------------------------------------------------------------------
    // stake
    // ------------------------------------------------------------------

    function test_StakeAddsMagicXpAndUnstakeRefunds() public {
        giveSend(alice, 2_500 * GOLD);
        address escrow = ledger.ledgerEscrowOf(MODULE);
        vm.expectEmit(diamond);
        emit IKdMonsterEvents.MonsterStaked(mage, alice, 1);
        vm.prank(alice);
        monster.monsterStake(mage);
        assertEq(bal(alice, SEND), 1_500 * GOLD);
        assertEq(bal(escrow, SEND), 1_000 * GOLD);
        assertEq(monster.monsterStakedSend(), 1_000 * GOLD);
        assertEq(monster.monsterStakeOf(mage), 1);
        assertEq(monster.monsterStakeUnit(), 1_000 * GOLD);

        vm.prank(alice);
        monster.monsterFightMagic(mage, 1);
        assertEq(heroOf(mage).xp, 3); // 2 + 1 stake

        // the stake unlocks 7 days after the hero's last stake
        assertEq(monster.monsterStakeUnlockAt(mage), T0 + 7 days);
        vm.warp(T0 + 7 days - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterStakeLocked.selector, mage, T0 + 7 days));
        monster.monsterUnstake(mage);
        vm.warp(T0 + 7 days);
        vm.prank(alice);
        monster.monsterUnstake(mage);
        assertEq(bal(alice, SEND), 2_500 * GOLD);
        assertEq(bal(escrow, SEND), 0);
        assertEq(monster.monsterStakedSend(), 0);
        assertEq(monster.monsterStakeOf(mage), 0);
        assertEq(monster.monsterStakeUnlockAt(mage), 0);
    }

    /// @dev Each new stake unit restarts the hero's 7-day lock.
    function test_EveryStakeRestartsTheLock() public {
        giveSend(alice, 2_000 * GOLD);
        vm.prank(alice);
        monster.monsterStake(mage);
        vm.warp(T0 + 6 days);
        vm.prank(alice);
        monster.monsterStake(mage);
        vm.warp(T0 + 7 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterStakeLocked.selector, mage, T0 + 13 days));
        monster.monsterUnstake(mage);
        vm.warp(T0 + 13 days);
        vm.startPrank(alice);
        monster.monsterUnstake(mage);
        monster.monsterUnstake(mage);
        vm.stopPrank();
        assertEq(bal(alice, SEND), 2_000 * GOLD);
    }

    /// @dev Regression: Omni's `unstakeMonsterGoldBasic` CHARGED another 1,000
    ///      instead of refunding, and let anyone unstake any hero.
    function test_UnstakeRefundsOnlyTheHolder() public {
        giveSend(alice, 1_000 * GOLD);
        vm.prank(alice);
        monster.monsterStake(mage);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, mage, bob));
        monster.monsterUnstake(mage);
        vm.warp(T0 + 7 days);
        vm.prank(alice);
        monster.monsterUnstake(mage); // alice now holds no SEND and still gets her stake back
        assertEq(bal(alice, SEND), 1_000 * GOLD);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoStake.selector, mage));
        monster.monsterUnstake(mage);
    }

    function test_StakeNeedsSendAndTheHero() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 0, 1_000 * GOLD));
        monster.monsterStake(mage);
        giveSend(bob, 1_000 * GOLD);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, mage, bob));
        monster.monsterStake(mage);
    }

    // ------------------------------------------------------------------
    // treasure monsters
    // ------------------------------------------------------------------

    function test_TreasureMonsterPaysXpSendAndMaybeATreasure() public {
        _setDrop(1, 100);
        vm.expectEmit(diamond);
        emit IKdMonsterEvents.MonsterFought(TREASURE, 1, mage, 4, 10 * GOLD, 10 * GOLD, 4, 1);
        vm.prank(alice);
        bool dropped = monster.monsterFightTreasure(mage, 1); // Goblin Chief hp 12
        assertTrue(dropped);
        assertEq(bal(alice, treasureId(3)), 1);
        assertEq(bal(alice, SEND), 10 * GOLD);
        assertEq(potBalance(), 990 * GOLD);
        LibKdHero.Hero memory h = heroOf(mage);
        assertEq(h.xp, 4);
        assertEq(h.currentHealth, 6); // 14 - defense 10

        _setDrop(1, 0);
        vm.warp(T0 + 3600);
        setStat(mage, F_CUR_HEALTH, 10);
        vm.prank(alice);
        assertFalse(monster.monsterFightTreasure(mage, 1));
        assertEq(bal(alice, treasureId(3)), 1);
    }

    /// @dev Rewards are never minted: an empty pot pays 0 and the fight still counts.
    function test_EmptyPotPaysNothing() public {
        uint256 other = mintHero(bob, "Bobby", 2);
        _drainPot();
        uint256 supply = ledger.totalSupply(SEND);
        _setDrop(1, 0);
        vm.expectEmit(diamond);
        emit IKdMonsterEvents.MonsterFought(TREASURE, 1, other, 4, 10 * GOLD, 0, 4, 0);
        vm.prank(bob);
        monster.monsterFightTreasure(other, 1);
        assertEq(bal(bob, SEND), 0);
        assertEq(heroOf(other).xp, 4);
        assertEq(ledger.totalSupply(SEND), supply);
    }

    /// @dev Regression for Omni's prevrandao fights (prevrandao is 1 on
    ///      Robinhood Chain), and for any roll the caller could see and
    ///      revert: the drop is a deterministic luck meter. After n wins at
    ///      chance c the hero has n*c/100 treasures and n*c%100 on the meter,
    ///      whatever the time, prevrandao or caller.
    function testFuzz_TreasureDropIsTheLuckMeter(uint8 chance, uint8 wins, uint256 prevrandao) public {
        chance = uint8(bound(chance, 0, 100));
        wins = uint8(bound(wins, 1, 25));
        _setDrop(1, chance);
        vm.prevrandao(bytes32(prevrandao));
        uint256 drops;
        for (uint256 i; i < wins; ++i) {
            setStat(mage, F_CUR_HEALTH, 10);
            vm.prank(alice);
            if (monster.monsterFightTreasure(mage, 1)) drops++;
            vm.warp(block.timestamp + 3600);
        }
        uint256 total = uint256(wins) * chance;
        assertEq(drops, total / 100);
        assertEq(bal(alice, treasureId(3)), total / 100);
        assertEq(monster.monsterTreasureLuck(mage, 1), total % 100);
    }

    /// @dev The Dragon's 5% is every 20th win, never earlier.
    function test_DragonDropsOnEveryTwentiethWin() public {
        setStat(mage, F_STRENGTH, 20);
        setStat(mage, F_DEFENSE, 29);
        setStat(mage, F_HEALTH, 100);
        for (uint256 i = 1; i <= 20; ++i) {
            setStat(mage, F_CUR_HEALTH, 100);
            vm.prank(alice);
            bool dropped = monster.monsterFightTreasure(mage, 3);
            assertEq(dropped, i == 20);
            assertEq(monster.monsterTreasureLuck(mage, 3), i == 20 ? 0 : i * 5);
            vm.warp(block.timestamp + 43_200);
        }
        assertEq(bal(alice, treasureId(2)), 1);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, TREASURE, 4));
        monster.monsterTreasureLuck(mage, 4);
    }

    /// @dev Monster SEND rewards are at most 10,000 SEND per win.
    function test_SendRewardIsBounded() public {
        bytes memory err = abi.encodeWithSelector(KdRewardTooHigh.selector, 10_000 * GOLD + 1, 10_000 * GOLD);
        vm.expectRevert(err);
        monsterAdmin.monsterCreateBasic(LibKdMonster.BasicMonster(0, 1, 10_000 * GOLD + 1, 1, 1, 1, "Gold Rat", ""));
        vm.expectRevert(err);
        monsterAdmin.monsterEditMagic(1, LibKdMonster.MagicMonster(0, 1, 10_000 * GOLD + 1, 1, 1, 1, 1, "Gold Wisp", ""));
        LibKdMonster.TreasureMonster memory t = monster.monsterTreasureAt(1);
        t.sendReward = 10_000 * GOLD + 1;
        vm.expectRevert(err);
        monsterAdmin.monsterEditTreasure(1, t);
        monsterAdmin.monsterEditBasic(1, LibKdMonster.BasicMonster(0, 1, 10_000 * GOLD, 1, 5, 60, "Slime", ""));
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_AdminIsOwnerOnly() public {
        LibKdMonster.BasicMonster memory b = LibKdMonster.BasicMonster(0, 1, 0, 1, 1, 1, "Rat", "");
        LibKdMonster.MagicMonster memory m = LibKdMonster.MagicMonster(0, 1, 0, 1, 1, 1, 1, "Imp", "");
        LibKdMonster.TreasureMonster memory t = LibKdMonster.TreasureMonster(0, 1, 0, 1, 1, 1, 1, 1, "Mimic", "");
        vm.startPrank(alice);
        bytes memory err = abi.encodeWithSelector(NotContractOwner.selector, alice, owner);
        vm.expectRevert(err);
        monsterAdmin.monsterCreateBasic(b);
        vm.expectRevert(err);
        monsterAdmin.monsterEditBasic(1, b);
        vm.expectRevert(err);
        monsterAdmin.monsterCreateMagic(m);
        vm.expectRevert(err);
        monsterAdmin.monsterEditMagic(1, m);
        vm.expectRevert(err);
        monsterAdmin.monsterCreateTreasure(t);
        vm.expectRevert(err);
        monsterAdmin.monsterEditTreasure(1, t);
        vm.stopPrank();
    }

    /// @dev Regression: Omni stored magic monsters with the BASIC counter as
    ///      their id and treasure monsters under the basic counter's key.
    function test_CreateUsesEachKindsOwnIds() public {
        assertEq(monsterAdmin.monsterCreateBasic(LibKdMonster.BasicMonster(77, 1, 0, 1, 1, 1, "Rat", "")), 5);
        assertEq(monster.monsterBasicAt(5).id, 5);
        assertEq(monsterAdmin.monsterCreateMagic(LibKdMonster.MagicMonster(77, 1, 0, 1, 1, 1, 1, "Imp", "")), 4);
        assertEq(monster.monsterMagicAt(4).id, 4);
        assertEq(monster.monsterMagicAt(4).name, "Imp");
        assertEq(
            monsterAdmin.monsterCreateTreasure(LibKdMonster.TreasureMonster(77, 1, 0, 1, 1, 1, 1, 10, "Mimic", "")), 4
        );
        assertEq(monster.monsterTreasureAt(4).id, 4);
        assertEq(monster.monsterTreasureAt(4).name, "Mimic");
        assertEq(monster.monsterBasicAt(4).name, "Troll"); // untouched
    }

    function test_EditChecks() public {
        LibKdMonster.BasicMonster memory b = LibKdMonster.BasicMonster(0, 9, 2 * GOLD, 3, 4, 5, "Big Slime", "u");
        vm.expectEmit(diamond);
        emit IKdMonsterEvents.MonsterEdited(BASIC, 1);
        monsterAdmin.monsterEditBasic(1, b);
        LibKdMonster.BasicMonster memory got = monster.monsterBasicAt(1);
        assertEq(got.id, 1);
        assertEq(got.xpReward, 9);
        assertEq(got.sendReward, 2 * GOLD);
        assertEq(got.name, "Big Slime");
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, BASIC, 5));
        monsterAdmin.monsterEditBasic(5, b);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, MAGIC, 4));
        monsterAdmin.monsterEditMagic(4, LibKdMonster.MagicMonster(0, 1, 0, 1, 1, 1, 1, "Imp", ""));
        LibKdMonster.TreasureMonster memory t = LibKdMonster.TreasureMonster(0, 1, 0, 1, 1, 1, 1, 10, "Mimic", "");
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, TREASURE, 4));
        monsterAdmin.monsterEditTreasure(4, t);
        t.dropChance = 101;
        vm.expectRevert(abi.encodeWithSelector(MonsterBadDropChance.selector, 101));
        monsterAdmin.monsterCreateTreasure(t);
        vm.expectRevert(abi.encodeWithSelector(MonsterBadDropChance.selector, 101));
        monsterAdmin.monsterEditTreasure(1, t);
        t.dropChance = 100;
        t.treasureSchemaId = 9;
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 9));
        monsterAdmin.monsterCreateTreasure(t);
    }

    function test_BasicSendRewardComesFromThePot() public {
        monsterAdmin.monsterEditBasic(1, LibKdMonster.BasicMonster(0, 1, 3 * GOLD, 1, 5, 60, "Slime", ""));
        vm.prank(alice);
        monster.monsterFightBasic(warrior, 1);
        assertEq(bal(alice, SEND), 3 * GOLD);
        assertEq(potBalance(), 997 * GOLD);
    }

    // ------------------------------------------------------------------
    // pause, views, fuzz
    // ------------------------------------------------------------------

    function test_PauseBlocksFightsAndStakesNotUnstakes() public {
        giveSend(alice, 1_000 * GOLD);
        vm.prank(alice);
        monster.monsterStake(mage);
        admin.adminSetPaused(MODULE, true);
        bytes memory err = abi.encodeWithSelector(ModulePaused.selector, MODULE);
        vm.startPrank(alice);
        vm.expectRevert(err);
        monster.monsterFightBasic(warrior, 1);
        vm.expectRevert(err);
        monster.monsterFightMagic(mage, 1);
        vm.expectRevert(err);
        monster.monsterFightTreasure(mage, 1);
        vm.expectRevert(err);
        monster.monsterStake(mage);
        vm.warp(T0 + 7 days);
        monster.monsterUnstake(mage);
        vm.stopPrank();
    }

    function test_Preview() public {
        MonsterFacet.FightView memory v = monster.monsterPreview(TREASURE, mage, 3); // Dragon
        assertEq(v.kind, TREASURE);
        assertEq(v.power, 12);
        assertEq(v.hp, 20);
        assertEq(v.damage, 20); // 30 - 10
        assertEq(v.wait, 43200 - 10 + 10);
        assertEq(v.readyAt, 43200);
        assertEq(v.xp, 1);
        assertEq(v.reward, 50 * GOLD);
        assertEq(v.pot, 1_000 * GOLD);
        assertEq(v.dropChance, 5);
        assertTrue(v.idle);
        assertFalse(v.strongEnough);
        assertFalse(v.healthy);
        assertTrue(v.enoughMana);
        assertTrue(v.ready);

        v = monster.monsterPreview(MAGIC, mage, 1);
        assertEq(v.manaCost, 1);
        assertEq(v.xp, 2);
        assertTrue(v.strongEnough && v.healthy && v.enoughMana);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, 3, 1));
        monster.monsterPreview(3, mage, 1);
        vm.expectRevert(abi.encodeWithSelector(MonsterNoSuchMonster.selector, 3, 1));
        monster.monsterLastFight(3, mage, 1);
    }

    function testFuzz_BasicFightMaths(uint256 damage, uint256 defense, uint256 cooldown, uint256 agility) public {
        damage = bound(damage, 0, 1e9);
        defense = bound(defense, 0, 1e9);
        cooldown = bound(cooldown, 0, 1e9);
        agility = bound(agility, 0, 1e9);
        monsterAdmin.monsterEditBasic(1, LibKdMonster.BasicMonster(0, 7, 0, damage, 0, cooldown, "Fuzz", ""));
        setStat(warrior, F_HEALTH, 2e9);
        setStat(warrior, F_CUR_HEALTH, 2e9);
        setStat(warrior, F_DEFENSE, defense);
        setStat(warrior, F_AGILITY, agility);
        uint256 hit = defense >= damage ? 1 : damage - defense;
        uint256 wait = agility >= cooldown / 2 ? cooldown / 2 : cooldown - agility + 10;
        vm.prank(alice);
        monster.monsterFightBasic(warrior, 1);
        assertEq(heroOf(warrior).currentHealth, 2e9 - hit);
        assertEq(heroOf(warrior).xp, 7);
        if (wait > 0) {
            vm.warp(T0 + wait - 1);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(MonsterCoolingDown.selector, warrior, T0 + wait));
            monster.monsterFightBasic(warrior, 1);
        }
        vm.warp(T0 + wait);
        vm.prank(alice);
        monster.monsterFightBasic(warrior, 1);
        assertEq(heroOf(warrior).currentHealth, 2e9 - 2 * hit);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function _setDrop(uint256 monsterId, uint256 chance) internal {
        LibKdMonster.TreasureMonster memory t = monster.monsterTreasureAt(monsterId);
        t.dropChance = chance;
        monsterAdmin.monsterEditTreasure(monsterId, t);
    }

    /// @dev Empties the pot through rewards (the only way out).
    function _drainPot() internal {
        hero.heroSetDailyCap(10_000 * GOLD); // one win may take the whole pot
        uint256 drainer = mintHero(carol, "Drainer", 2);
        monsterAdmin.monsterEditBasic(1, LibKdMonster.BasicMonster(0, 0, 1_000 * GOLD, 0, 0, 0, "Pinata", ""));
        vm.prank(carol);
        monster.monsterFightBasic(drainer, 1);
        assertEq(potBalance(), 0);
    }
}

/// @dev Another module filled the treasure catalogue before MonsterInit ran.
contract MonsterAfterOtherSchemasTest is KaFixture {
    function setUp() public {
        setUpKa();
        cutIn(new IDiamond.FacetCut[](0), address(new KaSchemaSeeder()), abi.encodeCall(KaSchemaSeeder.seed, ()));
        cutMonster();
    }

    function test_NoTreasureMonstersAreSeeded() public view {
        assertEq(monster.monsterBasicCount(), 4);
        assertEq(monster.monsterMagicCount(), 3);
        assertEq(monster.monsterTreasureCount(), 0);
        assertEq(ledger.name(treasureId(1)), "Other Module's Relic");
        assertEq(ledger.name(treasureId(2)), "Treasure"); // no schema 2
    }
}

/// @dev QuestInit ran first and created KA's schemas; MonsterInit reuses them.
contract MonsterAfterQuestTest is KaFixture {
    function setUp() public {
        setUpKa();
        cutQuest();
        cutMonster();
    }

    function test_TreasureMonstersUseTheSameSchemas() public view {
        assertEq(monster.monsterTreasureCount(), 3);
        assertEq(monster.monsterTreasureAt(3).treasureSchemaId, 2);
        assertEq(ledger.name(treasureId(2)), "Dragon Scale");
        assertEq(ledger.name(treasureId(5)), "Treasure"); // nothing created twice
    }
}
