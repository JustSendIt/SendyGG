// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture, KaSchemaSeeder} from "./KaFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdQuest, IKdQuestEvents} from "../../contracts/kingdoms/libraries/LibKdQuest.sol";
import {KdNoSuchTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {IKdPotEvents} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {
    QuestFacet,
    QuestNoSuchGoldQuest,
    QuestBudgetSpent,
    QuestNotEnoughHealth,
    QuestLevelTooLow,
    QuestNotQuesting,
    QuestWrongQuest,
    QuestTooEarly,
    QuestCoolingDown
} from "../../contracts/kingdoms/QuestFacet.sol";
import {QuestInit, QuestAlreadyInitialized} from "../../contracts/kingdoms/init/QuestInit.sol";

contract QuestTest is KaFixture {
    bytes32 internal constant MODULE = "kingdoms.quest";
    uint256 internal id;

    function setUp() public {
        setUpKa();
        cutQuest();
        fundPot(1_000 * GOLD);
        id = mintHero(alice, "Arthur", 0); // warrior: health 12, agility 10, defense 11
    }

    function test_InitSeedsThreeGoldQuestsAndTheGemTreasureOnce() public {
        assertEq(quest.questGoldCount(), 3);
        LibKdQuest.GoldQuest[] memory all = quest.questGoldAll();
        assertEq(all.length, 3);
        _assertQuest(all[0], 1, 10 * GOLD, 100_000 * GOLD, 1, 2, 600, "Village Errands");
        _assertQuest(all[1], 2, 30 * GOLD, 100_000 * GOLD, 3, 8, 600, "Bandit Camp");
        _assertQuest(all[2], 3, 100 * GOLD, 100_000 * GOLD, 5, 14, 3600, "Haunted Mine");
        assertEq(quest.questConfig().gemTreasure, 1);
        assertEq(ledger.name(treasureId(1)), "Gem");
        assertEq(ledger.name(treasureId(2)), "Dragon Scale");
        assertEq(ledger.name(treasureId(3)), "Goblin Ear");
        assertEq(ledger.name(treasureId(4)), "Wisp Essence");
        assertEq(ledger.symbol(treasureId(1)), "TREASURE");
        QuestInit again = new QuestInit();
        vm.expectRevert(QuestAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(QuestInit.initQuest, ()));
    }

    function test_CreateAndEditAreOwnerOnly() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        quest.questCreateGold(1, 1, 1, 1, 1, "Mine");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        quest.questEditGold(1, 1, 1, 1, 1, 1, "Mine");

        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldCreated(4, 7, 70, 2, 3, 120, "Herbs");
        assertEq(quest.questCreateGold(7, 70, 2, 3, 120, "Herbs"), 4);
        quest.questEditGold(4, 8, 80, 1, 4, 100, "More Herbs");
        _assertQuest(quest.questGoldAt(4), 4, 8, 80, 1, 4, 100, "More Herbs");
        vm.expectRevert(abi.encodeWithSelector(QuestNoSuchGoldQuest.selector, 5));
        quest.questEditGold(5, 1, 1, 1, 1, 1, "x");
    }

    function test_GoldQuestPaysRewardAndCostsHealth() public {
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldStarted(alice, id, 1);
        vm.prank(alice);
        quest.questStartGold(id, 1);
        assertEq(heroOf(id).status, LibKdHero.GOLD_QUEST);
        assertEq(quest.questGoldStart(id, 1), T0);
        assertEq(quest.questGoldAt(1).maxReward, 100_000 * GOLD - 10 * GOLD); // reserved at start

        // agility 10 < time 600: 600 + 10 - 10 = 600 seconds
        vm.warp(T0 + 599);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestTooEarly.selector, id, T0 + 600));
        quest.questEndGold(id, 1);
        vm.warp(T0 + 600);
        vm.expectEmit(diamond);
        emit IKdPotEvents.HeroPotPaid(alice, 10 * GOLD, 990 * GOLD);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldEnded(alice, id, 1, 10 * GOLD, 10 * GOLD, 1);
        vm.prank(alice);
        quest.questEndGold(id, 1);
        assertEq(bal(alice, SEND), 10 * GOLD);
        assertEq(potBalance(), 990 * GOLD);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.currentHealth, 11); // defense 11 >= damage 2: 1 damage
        assertEq(h.status, LibKdHero.IDLE);
        assertEq(quest.questGoldStart(id, 1), 0);
        assertEq(quest.questPreview(id).goldQuestId, 0);
    }

    function test_GoldQuestDamageIsDamageLessDefense() public {
        quest.questCreateGold(5, 100, 1, 11 + 6, 30, "Ambush");
        setStat(id, F_HEALTH, 30);
        setStat(id, F_CUR_HEALTH, 30);
        assertEq(quest.questGoldDamage(id, 4), 6);
        assertEq(quest.questGoldTime(id, 4), 30); // agility 10 < 30: 30 + 10 - 10
        vm.prank(alice);
        quest.questStartGold(id, 4);
        vm.warp(T0 + 30);
        vm.prank(alice);
        quest.questEndGold(id, 4);
        assertEq(heroOf(id).currentHealth, 24);
    }

    function test_GoldQuestTimerWithHighAgility() public {
        setStat(id, F_AGILITY, 600);
        assertEq(quest.questGoldTime(id, 1), 600); // agility >= time: time
        setStat(id, F_AGILITY, 550);
        assertEq(quest.questGoldTime(id, 1), 60); // 600 + 10 - 550
    }

    function test_GoldQuestRequirements() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestLevelTooLow.selector, id, 1, 3));
        quest.questStartGold(id, 2);
        setStat(id, F_CUR_HEALTH, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestNotEnoughHealth.selector, id, 2, 2));
        quest.questStartGold(id, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestNoSuchGoldQuest.selector, 4));
        quest.questStartGold(id, 4);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestNoSuchGoldQuest.selector, 0));
        quest.questStartGold(id, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, id, bob));
        quest.questStartGold(id, 1);
    }

    function test_GoldQuestEndChecks() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestNotQuesting.selector, id, 0));
        quest.questEndGold(id, 1);
        vm.prank(alice);
        quest.questStartGold(id, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, id, LibKdHero.GOLD_QUEST));
        quest.questStartGem(id);
        vm.warp(T0 + 60);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestWrongQuest.selector, id, 1, 2));
        quest.questEndGold(id, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestNotQuesting.selector, id, LibKdHero.GOLD_QUEST));
        quest.questEndGem(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, id, bob));
        quest.questEndGold(id, 1);
    }

    /// @dev Regression: Omni subtracted the reward from `maxReward` only at the
    ///      END, so with a budget for one more reward two heroes could start
    ///      and the second `endQuestGold` underflowed forever (hero stuck).
    function test_BudgetIsReservedAtStart() public {
        uint256 q = quest.questCreateGold(100, 150, 1, 1, 10, "Scarce");
        uint256 other = mintHero(bob, "Bobby", 0);
        vm.prank(alice);
        quest.questStartGold(id, q);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(QuestBudgetSpent.selector, q, 50, 100));
        quest.questStartGold(other, q);
        vm.warp(T0 + 10);
        vm.prank(alice);
        quest.questEndGold(id, q);
        assertEq(bal(alice, SEND), 100);
        assertEq(quest.questGoldAt(q).maxReward, 50);
    }

    /// @dev Rewards are never minted: an empty pot pays 0, a low pot what it
    ///      holds, and the unpaid part goes back to the quest's budget.
    function test_RewardIsCappedToThePot() public {
        hero.heroSetDailyCap(10_000 * GOLD); // the per-hero cap is not under test here
        uint256 q = quest.questCreateGold(2_000 * GOLD, 10_000 * GOLD, 1, 1, 10, "Rich");
        uint256 supply = ledger.totalSupply(SEND);
        vm.prank(alice);
        quest.questStartGold(id, q);
        vm.warp(T0 + 10);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldEnded(alice, id, q, 2_000 * GOLD, 1_000 * GOLD, 1);
        vm.prank(alice);
        quest.questEndGold(id, q);
        assertEq(bal(alice, SEND), 1_000 * GOLD);
        assertEq(potBalance(), 0);
        assertEq(quest.questGoldAt(q).maxReward, 10_000 * GOLD - 1_000 * GOLD);
        assertEq(ledger.totalSupply(SEND), supply);

        vm.prank(alice);
        quest.questStartGold(id, q);
        vm.warp(T0 + 20);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGoldEnded(alice, id, q, 2_000 * GOLD, 0, 1);
        vm.prank(alice);
        quest.questEndGold(id, q);
        assertEq(bal(alice, SEND), 1_000 * GOLD);
        assertEq(quest.questGoldAt(q).maxReward, 10_000 * GOLD - 1_000 * GOLD);
        assertEq(heroOf(id).status, LibKdHero.IDLE); // the hero still comes home
    }

    function test_EditMidQuestPaysTheReservedReward() public {
        vm.prank(alice);
        quest.questStartGold(id, 1);
        quest.questEditGold(1, 500, 1_000_000, 1, 2, 60, "Village Errands");
        vm.warp(T0 + 599); // the run keeps the 600 seconds it started with
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestTooEarly.selector, id, T0 + 600));
        quest.questEndGold(id, 1);
        vm.warp(T0 + 600);
        vm.prank(alice);
        quest.questEndGold(id, 1);
        assertEq(bal(alice, SEND), 10 * GOLD);
    }

    function test_GoldQuestEndsAtZeroHealthIfGearDroppedIt() public {
        vm.prank(alice);
        quest.questStartGold(id, 1);
        setStat(id, F_CUR_HEALTH, 0);
        vm.warp(T0 + 600);
        vm.prank(alice);
        quest.questEndGold(id, 1);
        assertEq(heroOf(id).currentHealth, 0);
        assertEq(bal(alice, SEND), 10 * GOLD);
    }

    function test_GemQuestYieldsOneGemTreasureThenCoolsDown() public {
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGemStarted(alice, id);
        vm.prank(alice);
        quest.questStartGem(id);
        assertEq(heroOf(id).status, LibKdHero.GEM_QUEST);
        assertEq(quest.questGemStart(id), T0);
        // agility 10 < 300: 610 - 10 = 600 seconds
        vm.warp(T0 + 599);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestTooEarly.selector, id, T0 + 600));
        quest.questEndGem(id);
        vm.warp(T0 + 600);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGemEnded(alice, id, 1, 1);
        vm.prank(alice);
        quest.questEndGem(id);
        assertEq(bal(alice, treasureId(1)), 1);
        assertEq(potBalance(), 1_000 * GOLD); // gems cost the pot nothing
        assertEq(heroOf(id).status, LibKdHero.IDLE);
        assertEq(quest.questGemCooldown(id), T0 + 600);
        assertEq(quest.questGemStart(id), 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QuestCoolingDown.selector, id, T0 + 1200));
        quest.questStartGem(id);
        vm.warp(T0 + 1200);
        vm.prank(alice);
        quest.questStartGem(id);
    }

    function test_SetGemTreasure() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        quest.questSetGemTreasure(2);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 9));
        quest.questSetGemTreasure(9);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGemTreasureSet(2);
        quest.questSetGemTreasure(2);
        vm.prank(alice);
        quest.questStartGem(id);
        vm.warp(T0 + 600);
        vm.prank(alice);
        quest.questEndGem(id);
        assertEq(bal(alice, treasureId(2)), 1);

        quest.questSetGemTreasure(0);
        vm.warp(T0 + 1200);
        vm.prank(alice);
        quest.questStartGem(id);
        vm.warp(T0 + 1800);
        vm.expectEmit(diamond);
        emit IKdQuestEvents.QuestGemEnded(alice, id, 0, 0);
        vm.prank(alice);
        quest.questEndGem(id);
    }

    function test_GemQuestTakesThreeHundredSecondsFromAgility300() public {
        setStat(id, F_AGILITY, 300);
        QuestFacet.QuestView memory v = quest.questPreview(id);
        assertEq(v.gemTime, 300);
        setStat(id, F_AGILITY, 299);
        assertEq(quest.questPreview(id).gemTime, 311);
    }

    function test_PauseBlocksStartsNotEnds() public {
        vm.startPrank(alice);
        quest.questStartGold(id, 1);
        uint256 other = _mintAs(alice, "Second");
        quest.questStartGem(other);
        vm.stopPrank();
        admin.adminSetPaused(MODULE, true);
        vm.warp(T0 + 600);
        vm.startPrank(alice);
        quest.questEndGold(id, 1);
        quest.questEndGem(other);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        quest.questStartGold(id, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        quest.questStartGem(id);
        vm.stopPrank();
    }

    function test_PreviewAndConfig() public {
        vm.prank(alice);
        quest.questStartGold(id, 1);
        QuestFacet.QuestView memory v = quest.questPreview(id);
        assertEq(v.status, LibKdHero.GOLD_QUEST);
        assertEq(v.goldQuestId, 1);
        assertEq(v.goldStart, T0);
        assertEq(v.goldReadyAt, T0 + 600);
        assertEq(v.gemStart, 0);
        assertEq(v.nextGemAt, 600);
        QuestFacet.QuestConfig memory c = quest.questConfig();
        assertEq(c.goldAgilityBonus, 10);
        assertEq(c.gemBaseTime, 610);
        assertEq(c.gemMinTime, 300);
        assertEq(c.gemReward, 1);
        assertEq(c.gemTreasure, 1);
        assertEq(c.pot, 1_000 * GOLD);
    }

    /// @dev SEND paid plus budget left always equals the budget the owner set.
    function testFuzz_GoldQuestMaths(uint256 reward, uint256 runs, uint256 damage, uint256 defense, uint256 agility, uint256 time)
        public
    {
        reward = bound(reward, 0, 2_500 * GOLD);
        runs = bound(runs, 1, 4);
        damage = bound(damage, 0, 1e6);
        defense = bound(defense, 0, 1e6);
        agility = bound(agility, 0, 1e6);
        time = bound(time, 0, 7 days);
        fundPot(1e25);
        hero.heroSetDailyCap(10_000 * GOLD); // four runs fit in one day's cap
        uint256 budget = reward * 3 + 1;
        uint256 q = quest.questCreateGold(reward, budget, 1, damage, time, "Fuzz");
        setStat(id, F_HEALTH, 1e18);
        setStat(id, F_CUR_HEALTH, 1e18);
        setStat(id, F_DEFENSE, defense);
        setStat(id, F_AGILITY, agility);
        uint256 hit = defense >= damage ? 1 : damage - defense;
        uint256 wait = agility >= time ? time : time + 10 - agility;
        uint256 paid;
        for (uint256 i; i < runs; ++i) {
            if (!_runGold(q, reward, wait)) break;
            paid += reward;
            assertEq(heroOf(id).currentHealth, 1e18 - hit * (i + 1));
        }
        assertEq(bal(alice, SEND), paid);
        assertEq(paid + quest.questGoldAt(q).maxReward, budget);
    }

    /// @dev One run of gold quest `q`, or the budget revert when it is spent.
    function _runGold(uint256 q, uint256 reward, uint256 wait) internal returns (bool ran) {
        uint256 left = quest.questGoldAt(q).maxReward;
        vm.prank(alice);
        if (left < reward) {
            vm.expectRevert(abi.encodeWithSelector(QuestBudgetSpent.selector, q, left, reward));
            quest.questStartGold(id, q);
            return false;
        }
        quest.questStartGold(id, q);
        vm.warp(block.timestamp + wait);
        vm.prank(alice);
        quest.questEndGold(id, q);
        return true;
    }

    function _mintAs(address who, string memory name) internal returns (uint256 heroId) {
        vm.deal(who, who.balance + PRICE);
        heroId = hero.heroMint{value: PRICE}(name, true, 0, who);
    }

    function _assertQuest(
        LibKdQuest.GoldQuest memory q,
        uint256 qid,
        uint256 reward,
        uint256 maxReward,
        uint256 level,
        uint256 damage,
        uint256 time,
        string memory name
    ) internal pure {
        assertEq(q.id, qid);
        assertEq(q.reward, reward);
        assertEq(q.maxReward, maxReward);
        assertEq(q.level, level);
        assertEq(q.damage, damage);
        assertEq(q.time, time);
        assertEq(q.name, name);
    }
}

/// @dev Another module filled the treasure catalogue before QuestInit ran.
contract QuestAfterOtherSchemasTest is KaFixture {
    function setUp() public {
        setUpKa();
        cutIn(new IDiamond.FacetCut[](0), address(new KaSchemaSeeder()), abi.encodeCall(KaSchemaSeeder.seed, ()));
        cutQuest();
    }

    function test_GemQuestsYieldNothingUntilTheOwnerPicksATreasure() public {
        assertEq(quest.questConfig().gemTreasure, 0);
        uint256 id = mintHero(alice, "Arthur", 0);
        vm.prank(alice);
        quest.questStartGem(id);
        vm.warp(T0 + 600);
        vm.prank(alice);
        quest.questEndGem(id);
        assertEq(bal(alice, treasureId(1)), 0);
        quest.questSetGemTreasure(1);
        assertEq(quest.questConfig().gemTreasure, 1);
    }
}
