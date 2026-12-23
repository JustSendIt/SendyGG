// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KdWorldFixture} from "./KdWorldFixture.sol";
import {ArenaFacet, ArenaSettleTooEarly} from "../../contracts/kingdoms/ArenaFacet.sol";
import {MonsterFacet, MonsterStakeLocked, MonsterNotEnoughMana} from "../../contracts/kingdoms/MonsterFacet.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdEquip} from "../../contracts/kingdoms/libraries/LibKdEquip.sol";
import {LibKdPot, KdRewardTooHigh} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {QuestTimeTooLong, IKdQuestEvents} from "../../contracts/kingdoms/libraries/LibKdQuest.sol";

/// @dev A challenger that never accepts a losing roll: it fights from its own
///      address, looks at the outcome and reverts the whole transaction when
///      it lost. Against the old one-step arena it won every fight it kept.
contract RerollChallenger {
    ArenaFacet internal immutable arena;
    MonsterFacet internal immutable monster;

    constructor(address diamond) {
        arena = ArenaFacet(diamond);
        monster = MonsterFacet(diamond);
    }

    function fightBasicOrUndo(uint256 heroId, uint256 arenaId) external {
        arena.arenaFightBasic(heroId, arenaId);
        (uint256 winner,) = arena.arenaSettleBasic(arenaId);
        require(winner == heroId, "lost: undo");
    }

    function fightHillOrUndo(uint256 heroId, uint256 hillId) external {
        arena.arenaFightHill(heroId, hillId);
        (uint256 winner,) = arena.arenaSettleHill(hillId);
        require(winner == heroId, "lost: undo");
    }

    function challengeBasic(uint256 heroId, uint256 arenaId) external {
        arena.arenaFightBasic(heroId, arenaId);
    }

    function fightTreasureOrUndo(uint256 heroId, uint256 monsterId) external {
        require(monster.monsterFightTreasure(heroId, monsterId), "no drop: undo");
    }
}

/// @dev Regression tests for the adversarial review of the Kingdoms modules
///      (reviewer R2, 2026-10-24). Each one failed on the code it fixed.
contract KdRegressionTest is KdWorldFixture {
    uint256 internal constant RING = 2; // basic: 100 SEND, wait 1800 s at agility 10
    uint256 internal constant HILL_ID = 1; // hill: 50 SEND
    uint256 internal constant ERRANDS = 1; // 10 SEND, 600 s, damage 2
    uint256 internal constant DRAGON = 3; // treasure monster: 5% Dragon Scale
    uint256 internal constant WISP = 1; // magic monster: 1 mana

    RerollChallenger internal cheater;
    uint256 internal hostHero; // alice's warrior (str 11, def 11, hp 12)
    uint256 internal cheatHero; // the contract's mage (str 10, def 10, hp 10): ~13.8% honest win chance

    function setUp() public {
        setUpWorld();
        cheater = new RerollChallenger(diamond);
        hostHero = mintHero(alice, "Arthur", 0);
        cheatHero = mintHeroTo(bob, address(cheater), "Cheat", 2);
        giveSend(alice, 10_000 * GOLD);
        giveSend(address(cheater), 1_000 * GOLD);
    }

    // ------------------------------------------------------------------
    // F1: arena fights settle from a later block's hash
    // ------------------------------------------------------------------

    /// Was: a contract challenger read the winner inside its own transaction
    /// and reverted every loss, winning 10/10 fights at ~14% odds. Now the
    /// outcome does not exist inside the challenge: settling in the same
    /// transaction reverts, and the committed fight plays out honestly.
    function test_RegressionArenaLosingRollsCannotBeReverted() public {
        vm.prank(alice);
        arena.arenaEnterBasic(hostHero, RING);
        vm.expectRevert(abi.encodeWithSelector(ArenaSettleTooEarly.selector, 0, RING, block.number + 1));
        cheater.fightBasicOrUndo(cheatHero, RING);
        vm.prank(alice);
        arena.arenaLeaveBasic(hostHero, RING);

        uint256 wins;
        for (uint256 round; round < 10; round++) {
            setStat(hostHero, F_CUR_HEALTH, 12);
            setStat(cheatHero, F_CUR_HEALTH, 10);
            vm.prank(alice);
            arena.arenaEnterBasic(hostHero, RING);
            cheater.challengeBasic(cheatHero, RING);
            vm.roll(block.number + 1);
            (uint256 winner,) = arena.arenaSettleBasic(RING);
            if (winner == cheatHero) wins++;
            vm.warp(block.timestamp + 1801);
        }
        assertLt(wins, 10, "a ~14% challenger still won every fight");
        assertEq(bal(address(cheater), SEND) + bal(alice, SEND), 11_000 * GOLD); // SEND only changed hands
    }

    function test_RegressionHillStakeCannotBeTakenRiskFree() public {
        vm.prank(alice);
        arena.arenaEnterHill(hostHero, HILL_ID);
        vm.expectRevert(abi.encodeWithSelector(ArenaSettleTooEarly.selector, 1, HILL_ID, block.number + 1));
        cheater.fightHillOrUndo(cheatHero, HILL_ID);
        assertEq(arena.arenaHillAt(HILL_ID).hostId, hostHero);
    }

    /// A challenger that sees a losing hash cannot wait for the 256-block
    /// window to close and re-roll: the expired challenge goes to the host.
    function test_RegressionChallengerCannotWaitOutALosingHash() public {
        vm.prank(alice);
        arena.arenaEnterBasic(hostHero, RING);
        cheater.challengeBasic(cheatHero, RING);
        vm.roll(block.number + 300);
        assertTrue(arena.arenaChallengeOf(0, RING).expired);
        (uint256 winner,) = arena.arenaSettleBasic(RING);
        assertEq(winner, hostHero);
        assertEq(bal(address(cheater), SEND), 900 * GOLD);
        assertEq(bal(alice, SEND), 10_100 * GOLD);
    }

    // ------------------------------------------------------------------
    // F2: treasure drops are a luck meter
    // ------------------------------------------------------------------

    /// Was: reverting every miss turned the Dragon's 5% into 5 scales in 5
    /// kept fights. Now nothing can be forced: the meter only fills by wins.
    function test_RegressionTreasureDropCannotBeForced() public {
        setStat(cheatHero, F_STRENGTH, 20);
        setStat(cheatHero, F_DEFENSE, 29);
        setStat(cheatHero, F_HEALTH, 100);
        setStat(cheatHero, F_CUR_HEALTH, 100);
        for (uint256 attempt; attempt < 200; attempt++) {
            try cheater.fightTreasureOrUndo(cheatHero, DRAGON) {
                revert("forced a drop");
            } catch {
                vm.warp(block.timestamp + 1);
            }
        }
        assertEq(bal(address(cheater), treasureId(2)), 0);
        assertEq(monster.monsterTreasureLuck(cheatHero, DRAGON), 0);
    }

    /// A hero that just changed hands keeps building its luck meter but drops
    /// nothing until it has settled in, so a hero rented out of an NFT pool
    /// with a nearly full meter cannot be cashed in for the drop.
    function test_RegressionTreasureDropWaitsForAHeroToSettleIn() public {
        uint256 goblin = 1; // treasure monster: Goblin Chief, 50 luck a win, drops a Goblin Ear
        setStat(hostHero, F_STRENGTH, 20);
        setStat(hostHero, F_DEFENSE, 29);
        setStat(hostHero, F_HEALTH, 100);
        setStat(hostHero, F_CUR_HEALTH, 100);
        vm.prank(alice);
        monster.monsterFightTreasure(hostHero, goblin);
        assertEq(monster.monsterTreasureLuck(hostHero, goblin), 50);

        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(hostHero), 1);
        vm.warp(block.timestamp + 2 hours); // past the monster's cooldown, still settling in
        vm.prank(bob);
        assertFalse(monster.monsterFightTreasure(hostHero, goblin), "no drop while settling in");
        assertEq(monster.monsterTreasureLuck(hostHero, goblin), 100, "the luck is kept");
        assertEq(bal(bob, treasureId(3)), 0);

        vm.warp(block.timestamp + LibKdPot.SETTLE_IN);
        vm.prank(bob);
        assertTrue(monster.monsterFightTreasure(hostHero, goblin));
        assertEq(bal(bob, treasureId(3)), 1);
        assertEq(monster.monsterTreasureLuck(hostHero, goblin), 50);
    }

    // ------------------------------------------------------------------
    // F3: a per-hero daily cap on quest and monster SEND
    // ------------------------------------------------------------------

    /// Was: one fresh warrior took 12,700 SEND from the pot in 24 hours on
    /// Village Errands. Now Errands takes 10 minutes and the hero's quest and
    /// monster SEND is capped at 200 a UTC day; the rest stays in the pot.
    function test_RegressionOneHeroCannotDrainThePot() public {
        fundPot(100_000 * GOLD);
        uint256 end = block.timestamp + 1 days;
        vm.startPrank(alice);
        while (block.timestamp + 600 <= end) {
            LibKdHero.Hero memory s = heroView.heroGet(hostHero);
            if (s.currentHealth <= 2) {
                while (heroView.heroGet(hostHero).currentHealth < s.health) {
                    train.trainStartHealth(hostHero);
                    vm.warp(block.timestamp + 20);
                    train.trainEndHealth(hostHero);
                }
                continue;
            }
            quest.questStartGold(hostHero, ERRANDS);
            vm.warp(block.timestamp + 600);
            quest.questEndGold(hostHero, ERRANDS);
        }
        vm.stopPrank();
        uint256 earned = bal(alice, SEND) - 10_000 * GOLD;
        assertLe(earned, 2 * LibKdPot.DEFAULT_HERO_DAILY_CAP, "capped per UTC day (the run spans two)");
        assertGe(earned, LibKdPot.DEFAULT_HERO_DAILY_CAP);
    }

    function test_RegressionCappedRewardsReportWhatWasPaid() public {
        fundPot(1_000 * GOLD);
        vm.warp((block.timestamp / 1 days + 1) * 1 days); // start of a UTC day
        uint256 q = quest.questCreateGold(150 * GOLD, 1_000 * GOLD, 1, 0, 0, "Big");
        vm.startPrank(alice);
        quest.questStartGold(hostHero, q);
        quest.questEndGold(hostHero, q);
        (uint256 left, uint256 resetsAt) = heroView.heroDailyCapLeft(hostHero);
        assertEq(left, 50 * GOLD);
        assertEq(resetsAt, block.timestamp + 1 days);
        quest.questStartGold(hostHero, q);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldEnded(alice, hostHero, q, 150 * GOLD, 50 * GOLD, 1);
        quest.questEndGold(hostHero, q);
        vm.stopPrank();
        assertEq(quest.questGoldAt(q).maxReward, 1_000 * GOLD - 200 * GOLD); // the unpaid 100 went back
        (left,) = heroView.heroDailyCapLeft(hostHero);
        assertEq(left, 0);
        vm.warp(block.timestamp + 1 days);
        (left,) = heroView.heroDailyCapLeft(hostHero);
        assertEq(left, 200 * GOLD);
    }

    /// @dev A hero that changes hands earns no pot SEND for a day, so nobody
    ///      can buy one, cash its instant rewards and sell it straight back
    ///      (R4: a pooled hero rented for one transaction).
    function test_RegressionAHeroThatChangedHandsSettlesInBeforeEarning() public {
        fundPot(1_000 * GOLD);
        uint256 q = quest.questCreateGold(50 * GOLD, 1_000 * GOLD, 1, 0, 0, "Quick");
        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(hostHero), 1);
        uint256 settled = block.timestamp + LibKdPot.SETTLE_IN;
        assertEq(heroView.heroSettledAt(hostHero), settled);
        (uint256 left, uint256 resetsAt) = heroView.heroDailyCapLeft(hostHero);
        assertEq(left, 0);
        assertEq(resetsAt, settled);

        vm.startPrank(bob);
        quest.questStartGold(hostHero, q);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldEnded(bob, hostHero, q, 50 * GOLD, 0, 1);
        quest.questEndGold(hostHero, q); // the run happens, the pot pays nothing yet
        vm.warp(settled);
        quest.questStartGold(hostHero, q);
        quest.questEndGold(hostHero, q);
        vm.stopPrank();
        assertEq(bal(bob, SEND), 50 * GOLD, "paid once it settled in");
    }

    function test_RegressionDailyCapIsOwnerSetAndBounded() public {
        assertEq(heroView.heroDailyCap(), 200 * GOLD);
        vm.prank(alice);
        vm.expectRevert();
        hero.heroSetDailyCap(1);
        vm.expectRevert(abi.encodeWithSelector(KdRewardTooHigh.selector, 10_000 * GOLD + 1, 10_000 * GOLD));
        hero.heroSetDailyCap(10_000 * GOLD + 1);
        hero.heroSetDailyCap(0);
        assertEq(heroView.heroDailyCap(), 0);
        hero.heroSetDailyCap(10_000 * GOLD);
        assertEq(heroView.heroDailyCap(), 10_000 * GOLD);
    }

    // ------------------------------------------------------------------
    // F4: a stake unlocks 7 days after the hero's last stake
    // ------------------------------------------------------------------

    /// Was: 100,000 SEND staked for zero seconds bought 100 xp for nothing.
    function test_RegressionStakeCannotBeRefundedAroundOneFight() public {
        uint256 mage = mintHero(carol, "Merlin", 2);
        giveSend(carol, 100_000 * GOLD);
        vm.startPrank(carol);
        for (uint256 i; i < 100; i++) monster.monsterStake(mage);
        monster.monsterFightMagic(mage, WISP);
        vm.expectRevert(abi.encodeWithSelector(MonsterStakeLocked.selector, mage, block.timestamp + 7 days));
        monster.monsterUnstake(mage);
        vm.stopPrank();
        assertEq(bal(carol, SEND), 0);
        assertEq(monster.monsterStakeUnlockAt(mage), block.timestamp + 7 days);
    }

    // ------------------------------------------------------------------
    // F5: a gold run keeps the numbers it started with
    // ------------------------------------------------------------------

    /// Was: an owner edit to a huge duration stranded a questing hero (and
    /// its worn gear) for good. Durations are bounded and a run keeps its
    /// end time and damage.
    function test_RegressionOwnerEditCannotStrandHeroesOnAQuest() public {
        giveSend(alice, 60 * GOLD);
        vm.startPrank(alice);
        shop.shopBuy(4, 1, type(uint256).max); // a Sword
        equip.equipPutOn(hostHero, 1);
        quest.questStartGold(hostHero, ERRANDS);
        vm.stopPrank();
        uint256 readyAt = block.timestamp + 600;

        vm.expectRevert(abi.encodeWithSelector(QuestTimeTooLong.selector, type(uint256).max, 7 days));
        quest.questEditGold(ERRANDS, 10 * GOLD, 100_000 * GOLD, 1, 2, type(uint256).max, "Village Errands");
        quest.questEditGold(ERRANDS, 10 * GOLD, 100_000 * GOLD, 1, 50, 7 days, "Village Errands");

        vm.warp(readyAt);
        vm.startPrank(alice);
        quest.questEndGold(hostHero, ERRANDS);
        equip.equipTakeOff(hostHero, 1);
        vm.stopPrank();
        assertEq(heroView.heroGet(hostHero).status, LibKdHero.IDLE);
        assertEq(heroView.heroGet(hostHero).currentHealth, 11); // the old damage 2 - defense 11: 1
        assertEq(ledger.ledgerOwnerOf(gearLid(1)), alice);
    }

    // ------------------------------------------------------------------
    // F6: the owner's reward settings are bounded
    // ------------------------------------------------------------------

    /// The owner can still point pot SEND at its own heroes through rewards
    /// (documented), but at most 10,000 SEND per run and the daily cap per
    /// hero per day.
    function test_RegressionOwnerPotSweepIsBounded() public {
        giveSend(alice, 480 * GOLD);
        vm.prank(alice);
        shop.shopBuy(3, 6, type(uint256).max); // six Armors, 480 SEND into the pot
        vm.expectRevert(abi.encodeWithSelector(KdRewardTooHigh.selector, 10_000 * GOLD + 1, 10_000 * GOLD));
        quest.questCreateGold(10_000 * GOLD + 1, 10_000 * GOLD + 1, 1, 0, 0, "Sweep");
        uint256 mine = mintHero(owner, "Boss", 0);
        uint256 q = quest.questCreateGold(480 * GOLD, 480 * GOLD, 1, 0, 0, "Sweep");
        quest.questStartGold(mine, q);
        quest.questEndGold(mine, q);
        assertEq(bal(owner, SEND), 200 * GOLD); // the hero's daily cap
        assertEq(potBalance(), 280 * GOLD);
    }

    // ------------------------------------------------------------------
    // F7: gear raises maximums only
    // ------------------------------------------------------------------

    /// Was: taking Sorcerer Shoes off at 0 mana cost nothing and putting
    /// them back on added 3 mana, so a mage spent 24 mana it never had. Now
    /// the shoes raise max mana only: 12 owned mana is all it can spend.
    function test_RegressionGearCyclingCannotMintMana() public {
        uint256 mage = mintHero(carol, "Merlin", 2); // mana 12/12
        giveSend(carol, 66 * GOLD);
        vm.startPrank(carol);
        shop.shopBuy(7, 1, type(uint256).max); // Sorcerer Shoes
        uint256 shoes = equip.equipCount();
        equip.equipPutOn(mage, shoes);
        assertEq(heroView.heroGet(mage).mana, 12);
        assertEq(heroView.heroGet(mage).maxMana, 15);
        for (uint256 i; i < 3; i++) craft.craftMake(5, 0, mage); // 4 mana each
        assertEq(heroView.heroGet(mage).mana, 0);
        equip.equipTakeOff(mage, shoes);
        equip.equipPutOn(mage, shoes);
        assertEq(heroView.heroGet(mage).mana, 0);
        vm.expectRevert(abi.encodeWithSelector(MonsterNotEnoughMana.selector, mage, 0, 1));
        monster.monsterFightMagic(mage, WISP);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // one stat table
    // ------------------------------------------------------------------

    /// Was: level-up read 5 as luck and 6 as max mana, gear the reverse.
    function test_RegressionLevelUpAndGearShareOneStatTable() public {
        assertEq(LibKdEquip.STAT_MAX_MANA, LibKdHero.STAT_MAX_MANA);
        assertEq(LibKdEquip.STAT_LUCK, LibKdHero.STAT_LUCK);
        setStat(hostHero, F_XP, 100);
        vm.startPrank(alice);
        hero.heroLevelUp(hostHero, LibKdHero.STAT_MAX_MANA);
        hero.heroLevelUp(hostHero, LibKdHero.STAT_LUCK);
        vm.stopPrank();
        LibKdHero.Hero memory h = heroView.heroGet(hostHero);
        assertEq(h.maxMana, 11);
        assertEq(h.mana, 11);
        assertEq(h.luck, 2);
        assertEq(armoury.equipSchema(7).stat, LibKdHero.STAT_MAX_MANA); // Sorcerer Shoes
        assertEq(armoury.equipSchema(5).stat, LibKdHero.STAT_LUCK); // Guitar
    }
}
