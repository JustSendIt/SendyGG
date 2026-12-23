// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture} from "./KaFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {IKdTrainEvents} from "../../contracts/kingdoms/libraries/LibKdTrain.sol";
import {
    TrainFacet,
    TrainHealthFull,
    TrainManaFull,
    TrainNotTraining,
    TrainTooEarly,
    TrainCoolingDown
} from "../../contracts/kingdoms/TrainFacet.sol";

contract TrainTest is KaFixture {
    bytes32 internal constant MODULE = "kingdoms.train";
    uint256 internal id;

    function setUp() public {
        setUpKa();
        cutTrain();
        id = mintHero(alice, "Arthur", 0); // warrior: health 12, mana 10/10, agility 10
    }

    // ------------------------------------------------------------------
    // health
    // ------------------------------------------------------------------

    function test_HealthSessionGivesThreeAfterThirtyMinusAgility() public {
        setStat(id, F_CUR_HEALTH, 5);
        vm.expectEmit(diamond);
        emit IKdTrainEvents.TrainHealthStarted(alice, id);
        vm.prank(alice);
        train.trainStartHealth(id);
        assertEq(heroOf(id).status, LibKdHero.HEALTH_TRAIN);
        assertEq(train.trainHealthStart(id), T0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainTooEarly.selector, id, T0 + 20));
        train.trainEndHealth(id);

        vm.warp(T0 + 20);
        vm.expectEmit(diamond);
        emit IKdTrainEvents.TrainHealthEnded(alice, id, 8);
        vm.prank(alice);
        train.trainEndHealth(id);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.currentHealth, 8);
        assertEq(h.health, 12);
        assertEq(h.status, LibKdHero.IDLE);
        assertEq(train.trainHealthStart(id), 0);
    }

    function test_HealthSessionTakesTenSecondsFromAgilityTwenty() public {
        setStat(id, F_CUR_HEALTH, 5);
        setStat(id, F_AGILITY, 20);
        vm.prank(alice);
        train.trainStartHealth(id);
        vm.warp(T0 + 9);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainTooEarly.selector, id, T0 + 10));
        train.trainEndHealth(id);
        vm.warp(T0 + 10);
        vm.prank(alice);
        train.trainEndHealth(id);
        assertEq(heroOf(id).currentHealth, 8);
    }

    /// @dev Regression: Omni's else-branch set MAX health to the current one
    ///      (`health = currentHealth`), costing the hero max health whenever
    ///      it was 1-2 short of full. Here it heals to full and max stays.
    function test_LastHealthSessionHealsToFullWithoutLosingMaxHealth() public {
        setStat(id, F_CUR_HEALTH, 11);
        vm.prank(alice);
        train.trainStartHealth(id);
        vm.warp(T0 + 20);
        vm.prank(alice);
        train.trainEndHealth(id);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.health, 12);
        assertEq(h.currentHealth, 12);
    }

    function test_HealthSessionSurvivesGearLoweringMaxHealth() public {
        setStat(id, F_CUR_HEALTH, 10);
        vm.prank(alice);
        train.trainStartHealth(id);
        setStat(id, F_HEALTH, 8); // e.g. armour taken off mid-session
        vm.warp(T0 + 20);
        vm.prank(alice);
        train.trainEndHealth(id);
        assertEq(heroOf(id).currentHealth, 8);
    }

    function test_HealthNeedsDamageIdleAndHolder() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainHealthFull.selector, id));
        train.trainStartHealth(id);
        setStat(id, F_CUR_HEALTH, 5);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, id, bob));
        train.trainStartHealth(id);
        vm.prank(alice);
        train.trainStartHealth(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, id, LibKdHero.HEALTH_TRAIN));
        train.trainStartHealth(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, id, LibKdHero.HEALTH_TRAIN));
        train.trainStartMana(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainNotTraining.selector, id, LibKdHero.HEALTH_TRAIN));
        train.trainEndMana(id);
        vm.warp(T0 + 20);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, id, bob));
        train.trainEndHealth(id);
    }

    function test_NewHolderEndsTheSession() public {
        setStat(id, F_CUR_HEALTH, 5);
        vm.prank(alice);
        train.trainStartHealth(id);
        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(id), 1);
        vm.warp(T0 + 20);
        vm.prank(bob);
        train.trainEndHealth(id);
        assertEq(heroOf(id).currentHealth, 8);
    }

    // ------------------------------------------------------------------
    // mana
    // ------------------------------------------------------------------

    function test_ManaSessionGivesOneAfterFiveMinutes() public {
        setStat(id, F_MANA, 5);
        vm.prank(alice);
        train.trainStartMana(id);
        assertEq(heroOf(id).status, LibKdHero.MANA_TRAIN);
        assertEq(train.trainManaStart(id), T0);
        vm.warp(T0 + 299);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainTooEarly.selector, id, T0 + 300));
        train.trainEndMana(id);
        vm.warp(T0 + 300);
        vm.expectEmit(diamond);
        emit IKdTrainEvents.TrainManaEnded(alice, id, 6);
        vm.prank(alice);
        train.trainEndMana(id);
        assertEq(heroOf(id).mana, 6);
        assertEq(heroOf(id).status, LibKdHero.IDLE);

        // the next session may start one second later
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainCoolingDown.selector, id, T0 + 301));
        train.trainStartMana(id);
        vm.warp(T0 + 301);
        vm.prank(alice);
        train.trainStartMana(id);
    }

    /// @dev Regression: Omni checked full mana only when the session ended, so
    ///      a hero that started at full mana could never end it (busy forever).
    function test_ManaAtFullCannotStart() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainManaFull.selector, id));
        train.trainStartMana(id);
    }

    function test_ManaSessionEndsEvenIfGearFilledTheBar() public {
        setStat(id, F_MANA, 9);
        vm.prank(alice);
        train.trainStartMana(id);
        setStat(id, F_MAX_MANA, 9);
        vm.warp(T0 + 300);
        vm.prank(alice);
        train.trainEndMana(id);
        assertEq(heroOf(id).mana, 9);
        assertEq(heroOf(id).status, LibKdHero.IDLE);
    }

    function test_EndWithoutTraining() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainNotTraining.selector, id, 0));
        train.trainEndHealth(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TrainNotTraining.selector, id, 0));
        train.trainEndMana(id);
    }

    function test_PauseBlocksStartsNotEnds() public {
        setStat(id, F_CUR_HEALTH, 5);
        setStat(id, F_MANA, 5);
        vm.prank(alice);
        train.trainStartHealth(id);
        admin.adminSetPaused(MODULE, true);
        vm.warp(T0 + 20);
        vm.prank(alice);
        train.trainEndHealth(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        train.trainStartHealth(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        train.trainStartMana(id);
    }

    function test_PreviewAndConfig() public {
        setStat(id, F_MANA, 5);
        vm.prank(alice);
        train.trainStartMana(id);
        TrainFacet.TrainView memory v = train.trainPreview(id);
        assertEq(v.status, LibKdHero.MANA_TRAIN);
        assertEq(v.manaStart, T0);
        assertEq(v.manaReadyAt, T0 + 300);
        assertEq(v.healthStart, 0);
        assertEq(v.healthReadyAt, 0);
        assertEq(v.healthTime, 20);
        assertEq(v.nextManaAt, 1);
        TrainFacet.TrainConfig memory c = train.trainConfig();
        assertEq(c.healthBaseTime, 30);
        assertEq(c.healthMinTime, 10);
        assertEq(c.healthGain, 3);
        assertEq(c.manaTime, 300);
        assertEq(c.manaGain, 1);
        assertEq(c.manaCooldown, 1);
    }

    function testFuzz_HealthSession(uint256 health, uint256 current, uint256 agility) public {
        health = bound(health, 1, 1e30);
        current = bound(current, 0, health - 1);
        agility = bound(agility, 0, 1e30);
        setStat(id, F_HEALTH, health);
        setStat(id, F_CUR_HEALTH, current);
        setStat(id, F_AGILITY, agility);
        vm.prank(alice);
        train.trainStartHealth(id);
        uint256 time = agility >= 20 ? 10 : 30 - agility;
        if (time > 0) {
            vm.warp(T0 + time - 1);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(TrainTooEarly.selector, id, T0 + time));
            train.trainEndHealth(id);
        }
        vm.warp(T0 + time);
        vm.prank(alice);
        train.trainEndHealth(id);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.currentHealth, current + 3 <= health ? current + 3 : health);
        assertEq(h.health, health);
    }
}
