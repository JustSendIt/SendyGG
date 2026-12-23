// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KdWorldFixture} from "./KdWorldFixture.sol";
import {LibKdPot, KdRewardTooHigh} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {LibKdArena} from "../../contracts/kingdoms/libraries/LibKdArena.sol";
import {LibKdMonster} from "../../contracts/kingdoms/libraries/LibKdMonster.sol";
import {LibKdQuest} from "../../contracts/kingdoms/libraries/LibKdQuest.sol";

/// @dev The Kingdom's SEND amounts against Robinhood Chain's real $SEND
///      (10,000,000,000 supply, ~13.2M SEND per ETH on 2026-10-24). Omni's
///      GOLD amounts are counted in GOLD of 1,000 SEND (about $0.30); ETH
///      amounts (the 0.016 ETH hero) never changed.
contract KdRobinhoodFitTest is KdWorldFixture {
    /// @dev The calibration's round rate for ETH-equivalent amounts.
    uint256 internal constant SEND_PER_ETH = 10_000_000;

    function setUp() public {
        setUpWorld();
    }

    function test_KingdomAmountsAreInGoldOfAThousandSend() public view {
        assertEq(LibKdPot.GOLD, 1_000 ether);
        assertEq(LibKdPot.MAX_REWARD, 10_000_000 ether);
        assertEq(LibKdPot.DEFAULT_HERO_DAILY_CAP, 200_000 ether);
        assertEq(LibKdPot.MAX_HERO_DAILY_CAP, 10_000_000 ether);
        assertEq(heroView.heroDailyCap(), 200_000 ether);
        assertEq(arena.arenaConfig().dailyReward, 100_000 ether);
        assertEq(LibKdArena.DEFAULT_DAILY_REWARD, 100_000 ether);
        assertEq(monster.monsterStakeUnit(), 1_000_000 ether);
        assertEq(LibKdMonster.STAKE_SEND, 1_000_000 ether);

        LibKdQuest.GoldQuest memory errands = quest.questGoldAt(1);
        assertEq(errands.reward, 10_000 ether);
        assertEq(errands.maxReward, 100_000_000 ether);
        assertEq(quest.questGoldAt(2).reward, 30_000 ether);
        assertEq(quest.questGoldAt(3).reward, 100_000 ether);

        assertEq(arena.arenaBasicAt(1).cost, 10_000 ether);
        assertEq(arena.arenaBasicAt(2).cost, 100_000 ether);
        assertEq(arena.arenaHillAt(1).cost, 50_000 ether);

        assertEq(monster.monsterTreasureAt(1).sendReward, 10_000 ether);
        assertEq(monster.monsterTreasureAt(2).sendReward, 15_000 ether);
        assertEq(monster.monsterTreasureAt(3).sendReward, 50_000 ether);

        assertEq(shop.shopOffer(1).offer.price, 50_000 ether); // Helmet
        assertEq(shop.shopOffer(9).offer.price, 10_000 ether); // Health Potion
        assertEq(craft.craftRecipe(1).cost.send, 15_000 ether); // a basic craft
        assertEq(craft.craftRecipe(8).cost.send, 100_000 ether); // Dragon Scale Armor

        assertEq(heroView.heroConfig().mintPrice, 0.016 ether); // ETH is unchanged
    }

    /// The owner can set rewards in the millions of SEND (it could not go
    /// past 10,000 SEND, about $3, before), up to 10,000,000 per run.
    function test_OwnerCanSetMillionSendRewards() public {
        uint256 million = 1_000_000 ether;
        uint256 q = quest.questCreateGold(million, 2 * million, 1, 0, 60, "Royal Errand");
        quest.questEditGold(q, LibKdPot.MAX_REWARD, LibKdPot.MAX_REWARD, 1, 0, 60, "Royal Errand");
        vm.expectRevert(abi.encodeWithSelector(KdRewardTooHigh.selector, LibKdPot.MAX_REWARD + 1, LibKdPot.MAX_REWARD));
        quest.questEditGold(q, LibKdPot.MAX_REWARD + 1, LibKdPot.MAX_REWARD, 1, 0, 60, "Royal Errand");
        quest.questEditGold(q, million, 2 * million, 1, 0, 60, "Royal Errand");
        arena.arenaSetDailyReward(million);
        hero.heroSetDailyCap(million);

        fundPot(2 * million);
        uint256 h = mintHero(alice, "Arthur", 0);
        vm.prank(alice);
        quest.questStartGold(h, q);
        vm.warp(block.timestamp + 60);
        vm.prank(alice);
        quest.questEndGold(h, q);
        assertEq(bal(alice, SEND), million);
        vm.prank(alice);
        arena.arenaDailyReward(h);
        assertEq(bal(alice, SEND), 2 * million);
    }

    /// A newcomer who swaps 0.2 ETH (2,000,000 SEND at 10M per ETH; ~2.6M at
    /// the measured price) can gear up, take a seat in the big arena and
    /// stake one monster unit.
    function test_TwoTenthsOfAnEthOfSendPlaysTheKingdom() public {
        uint256 budget = (2 * SEND_PER_ETH / 10) * 1 ether;
        giveSend(alice, budget);
        uint256 h = mintHero(alice, "Arthur", 0);
        vm.startPrank(alice);
        shop.shopBuy(4, 1, type(uint256).max); // a Sword, 60,000 SEND
        shop.shopBuy(9, 5, type(uint256).max); // five Health Potions, 50,000 SEND
        arena.arenaEnterBasic(h, 2); // Champion's Ring, 100,000 SEND
        monster.monsterStake(h); // one stake unit, 1,000,000 SEND
        vm.stopPrank();
        assertEq(bal(alice, SEND), budget - 1_210_000 ether);
    }
}
