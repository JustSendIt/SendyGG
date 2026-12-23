// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import "./RhPointsGameFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {LibRhAccounts} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhOnlyDiamond} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhGameKindView} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {SendPowerKind} from "../../contracts/libraries/LibSendPower.sol";
import {console} from "forge-std/console.sol";

/// @dev Send Power from the game: rhAwardGame's door (the diamond only, wallets to Send IDs, the relay),
///      the registered table, each kind's cap and ref, the game's day budget, the race and the pause.
contract RhPointsGameTest is RhPointsGameFixture {
    uint256 internal alice;
    address internal aliceW;
    uint256 internal bob;
    address internal bobW;

    bytes32 internal constant AWARDED = keccak256("RhPointsAwarded(uint256,bytes32,bytes32,uint256,uint256,uint256)");

    function setUp() public {
        setUpGame();
        (alice, aliceW) = open("alice");
        (bob, bobW) = open("bob");
    }

    // ------------------------------------------------------------------
    // the table
    // ------------------------------------------------------------------

    function test_InitRegistersEveryGameKindOfTheTable() public view {
        SendPowerKind[] memory k = LibSendPower.kinds();
        (bytes32[] memory kinds, RhPointKind[] memory cfg) = views.rhPointKinds();
        for (uint256 i; i < k.length; ++i) {
            assertEq(bytes5(k[i].kind), bytes5("game."), "a game kind");
            for (uint256 j; j < i; ++j) assertTrue(k[j].kind != k[i].kind, "each kind once");
            bool found;
            for (uint256 j; j < kinds.length; ++j) {
                if (kinds[j] != k[i].kind) continue;
                found = true;
                assertTrue(cfg[j].known);
                assertFalse(cfg[j].social, "outside the social budget");
                assertFalse(cfg[j].race, "outside the weekly race");
                assertFalse(cfg[j].ledgerOnly, "Send Power");
                assertEq(cfg[j].dailyCap, k[i].dailyCap, "its cap");
            }
            assertTrue(found, string(abi.encodePacked("registered: ", k[i].kind)));
            assertEq(gt.gameTestBase(k[i].kind), k[i].base, "its base");
            // switched off at base 0: the XP rule (contracts/sendlings/DAYCARE.md); every other kind pays
            if (k[i].kind == LibSendPower.SENDLING_SETTLE_XP) assertEq(k[i].base, 0, "game.sendling.settleXp is switched off");
            else assertGt(k[i].base, 0);
            assertGt(k[i].dailyCap, 0, "every game kind has a daily count cap");
        }
        RhGameKindView[] memory list = game.rhGameKinds(alice);
        assertEq(list.length, k.length);
        (uint256 used, uint256 budget) = game.rhGameToday(alice);
        assertEq(used, 0);
        assertEq(budget, RH_GAME_DAY_BUDGET);
    }

    // ------------------------------------------------------------------
    // who earns
    // ------------------------------------------------------------------

    function test_AWalletWithNoSendIdEarnsNothingAndTheActionStands() public {
        address nobody = makeAddr("nobody");
        vm.recordLogs();
        vm.prank(nobody);
        assertEq(host.mockHostAct(LibSendPower.QUEST_GOLD, 0), 1);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) assertTrue(logs[i].topics[0] != AWARDED, "nobody was paid");
    }

    function test_EveryWalletOfAnAccountEarnsForThatAccount() public {
        address second = makeAddr("alice-second");
        gt.gameTestLink(alice, second);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20);
        assertEq(act(second, alice, LibSendPower.QUEST_GOLD, 0), 20);
        assertEq(stored(bob), 0);
    }

    function test_ARelayedActionEarnsForTheRelayedAccount() public {
        gt.gameTestForceRelayable(MockSendPowerHostFacet.mockHostAct.selector);
        vm.prank(operator);
        t.rhPointsTestRelay(alice, abi.encodeCall(MockSendPowerHostFacet.mockHostAct, (LibSendPower.QUEST_GOLD, bytes32(0))));
        assertEq(stored(alice), 20);
        assertEq(stored(bob), 0);
    }

    function test_AModulesSelfCallOutsideARelayEarnsNothing() public {
        // another module reaching the host: the host's sender is the diamond, which is nobody's wallet
        vm.prank(aliceW);
        host.mockHostSelfCall(LibSendPower.QUEST_GOLD);
        assertEq(host.mockHostActs(), 1);
        assertEq(stored(alice), 0);
    }

    function test_AnActionMayPayTheOtherPlayerItRewards() public {
        // a bounty completed by anyone pays its winner
        vm.prank(aliceW);
        host.mockHostActFor(bobW, LibSendPower.BOUNTY_WIN, LibSendPower.REGISTERED_BASE, bytes32(uint256(1)));
        assertEq(stored(bob), 60);
        assertEq(stored(alice), 0);
    }

    function test_AReadOnlyAccountEarnsNothingWhileItLasts() public {
        t.rhPointsTestSetReadOnly(alice, uint64(block.timestamp + 1 days));
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 0);
        assertEq(host.mockHostActs(), 1, "the action stands");
        vm.warp(block.timestamp + 1 days);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20);
    }

    // ------------------------------------------------------------------
    // the door
    // ------------------------------------------------------------------

    function test_OnlyTheDiamondItselfMayAward() public {
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(RhOnlyDiamond.selector, aliceW));
        game.rhAwardGame(aliceW, LibSendPower.QUEST_GOLD, 20, 0);
        vm.expectRevert(abi.encodeWithSelector(RhOnlyDiamond.selector, owner));
        game.rhAwardGame(aliceW, LibSendPower.QUEST_GOLD, 20, 0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhOnlyDiamond.selector, operator));
        game.rhAwardGame(aliceW, LibSendPower.QUEST_GOLD, 20, 0);
        assertEq(stored(alice), 0);
    }

    function test_TheAwardCanNeverBeMarkedRelayable() public {
        assertTrue(LibRhAccounts.diamondOnly(LibSendPower.AWARD_GAME_SELECTOR));
        assertEq(LibSendPower.AWARD_GAME_SELECTOR, RhPointsGameFacet.rhAwardGame.selector);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, LibSendPower.AWARD_GAME_SELECTOR));
        gt.gameTestSetRelayable(LibSendPower.AWARD_GAME_SELECTOR, true);
    }

    function test_OnlyGameKindsPayThroughTheGamesDoor() public {
        // a site kind through the game's door is refused inside rhAwardGame; the action stands
        assertEq(act(aliceW, alice, RH_POST, 0), 0);
        assertEq(host.mockHostActs(), 1);
        // a game kind nobody registered pays nothing
        assertEq(act(aliceW, alice, bytes32("game.nothing.here"), 0), 0);
        vm.expectRevert(abi.encodeWithSelector(RhNotGameKind.selector, RH_POST));
        game.rhSetGameKind(RH_POST, 75, 40);
    }

    // ------------------------------------------------------------------
    // caps, refs and the day budget
    // ------------------------------------------------------------------

    function test_AKindsDailyCountCapStopsIt() public {
        for (uint256 i; i < 4; ++i) assertEq(act(aliceW, alice, LibSendPower.TRAIN_SESSION, 0), 5);
        assertEq(act(aliceW, alice, LibSendPower.TRAIN_SESSION, 0), 0, "four sessions a day");
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20, "other kinds still pay");
        warpDay(1, 0);
        assertEq(act(aliceW, alice, LibSendPower.TRAIN_SESSION, 0), 5, "a new UTC day");
    }

    function test_ARefPaysAnAccountOncePerKind() public {
        bytes32 position = bytes32(uint256(7));
        assertEq(act(aliceW, alice, LibSendPower.STAKING_LOCK, position), 50);
        assertEq(act(aliceW, alice, LibSendPower.STAKING_LOCK, position), 0, "the same position again");
        warpDay(1, 0);
        assertEq(act(aliceW, alice, LibSendPower.STAKING_LOCK, position), 0, "or on another day");
        assertEq(act(bobW, bob, LibSendPower.STAKING_LOCK, position), 50, "scoped to the account");
        assertEq(act(aliceW, alice, LibSendPower.LADDER_STAKE, position), 25, "and to the kind");
        assertTrue(views.rhRefSpent(game.rhGameRef(LibSendPower.STAKING_LOCK, alice, position)));
        assertFalse(views.rhRefSpent(game.rhGameRef(LibSendPower.STAKING_LOCK, alice, bytes32(uint256(8)))));
    }

    function test_TheBaseIsAtMostTheRegisteredOne() public {
        vm.prank(aliceW);
        host.mockHostActFor(aliceW, LibSendPower.QUEST_GOLD, 1_000, 0);
        assertEq(stored(alice), 20, "asking more pays the registered base");
        vm.prank(aliceW);
        host.mockHostActFor(aliceW, LibSendPower.QUEST_GOLD, 7, 0);
        assertEq(stored(alice), 27, "asking less pays what was asked");
        game.rhSetGameKind(LibSendPower.QUEST_GOLD, 0, 8);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 0, "switched off");
        game.rhSetGameKind(LibSendPower.QUEST_GOLD, 40, 8);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 40, "re-tuned");
    }

    function test_TheWholeGameSharesOneDayBudget() public {
        game.rhSetGameBudget(110);
        for (uint256 i; i < 5; ++i) assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20);
        assertEq(act(aliceW, alice, LibSendPower.HERO_LEVEL_UP, bytes32(uint256(1))), 10, "the last award is trimmed");
        assertEq(act(aliceW, alice, LibSendPower.HERO_LEVEL_UP, bytes32(uint256(2))), 0, "then nothing");
        (uint256 used,) = game.rhGameToday(alice);
        assertEq(used, 110);
        // an award the budget held back spends no ref and no cap: its object pays another day
        assertFalse(views.rhRefSpent(game.rhGameRef(LibSendPower.HERO_LEVEL_UP, alice, bytes32(uint256(2)))));
        assertEq(act(bobW, bob, LibSendPower.QUEST_GOLD, 0), 20, "each account has its own");
        warpDay(1, 0);
        assertEq(act(aliceW, alice, LibSendPower.HERO_LEVEL_UP, bytes32(uint256(2))), 25);
        game.rhSetGameBudget(0);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 0, "a zero budget stops the game paying");
    }

    function test_ADayOfEverythingPaysTheBudgetAndNotAPointMore() public {
        SendPowerKind[] memory k = LibSendPower.kinds();
        uint256 total;
        for (uint256 i; i < k.length; ++i) {
            for (uint256 j; j <= k[i].dailyCap; ++j) total += act(aliceW, alice, k[i].kind, bytes32(j + 1));
        }
        assertEq(total, RH_GAME_DAY_BUDGET);
        assertEq(stored(alice), RH_GAME_DAY_BUDGET);
    }

    function test_TheBoostStackMultipliesWhatTheBudgetCountsAsBase() public {
        t.rhPointsTestLiveCommunity(alice, true); // 10x
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 200);
        (uint256 used,) = game.rhGameToday(alice);
        assertEq(used, 20, "the budget counts base points");
    }

    function test_GameKindsStayOutOfTheRaceAndTheSocialBudget() public {
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20);
        (uint256 w,,) = views.rhRaceWeek();
        assertEq(views.rhWeekScoreOf(w, alice), 0, "not in the Biggest Sender race");
        (uint256 social,) = views.rhSocialToday(alice);
        assertEq(social, 0, "not in the social budget");
        assertEq(views.rhAllTimePlace(alice), 1, "but on the all-time board");
        assertEq(views.rhPointsOf(alice), 20);
        // and the site's kinds keep their own room
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 75);
        assertEq(views.rhWeekScoreOf(w, alice), 75);
    }

    // ------------------------------------------------------------------
    // Season Hall, and the earn's gas
    // ------------------------------------------------------------------

    function test_AGameActionEarnsSendPowerAndSeasonXp() public {
        cutSeasonHall();
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20);
        assertEq(seasonXpNow(alice), 20, "the award's Send Power counts as season XP");
        t.rhPointsTestLiveCommunity(alice, true);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 200);
        assertEq(seasonXpNow(alice), 220, "what was paid, boosts included");
        assertEq(act(bobW, bob, LibSendPower.TRAIN_SESSION, 0), 5);
        assertEq(seasonXpNow(bob), 5);
    }

    function test_TheDearestEarnFitsItsAllowance() public {
        cutSeasonHall();
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20); // starts alice's decay clock
        t.rhPointsTestSetPoints(alice, 1_000_000_000);
        warpDay(400, 0); // 400 days away: the award settles 366 of them, one event each, then the boards
        uint256 before = stored(alice);
        uint256 g = gasleft();
        vm.prank(aliceW);
        host.mockHostAct(LibSendPower.QUEST_GOLD, 0);
        uint256 used = g - gasleft();
        console.log("gas of the dearest earning action (366 days of decay, boards, season credit):", used);
        assertGt(stored(alice), 0);
        assertTrue(stored(alice) != before, "the award ran");
        assertEq(seasonXpNow(alice), 20, "and its season credit");
        assertLt(used, LibSendPower.EARN_GAS, "within the allowance");
    }

    function test_ATypicalEarnUsesAFractionOfItsAllowance() public {
        cutSeasonHall();
        act(aliceW, alice, LibSendPower.QUEST_GOLD, 0);
        uint256 g = gasleft();
        vm.prank(aliceW);
        host.mockHostAct(LibSendPower.MONSTER_FIGHT, 0);
        uint256 used = g - gasleft();
        console.log("gas of a typical earning action (a later award of the day, with its season credit):", used);
        assertEq(seasonXpNow(alice), 30);
        assertLt(used, 250_000);
    }

    // ------------------------------------------------------------------
    // the owner's dials
    // ------------------------------------------------------------------

    function test_OnlyTheOwnerTunesTheGame() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        game.rhSetGameKind(LibSendPower.QUEST_GOLD, 1, 1);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        game.rhSetGameBudget(1);
        vm.expectEmit(diamond);
        emit IRhPointEvents.RhGameKindSet(LibSendPower.QUEST_GOLD, 30, 4);
        game.rhSetGameKind(LibSendPower.QUEST_GOLD, 30, 4);
        vm.expectEmit(diamond);
        emit IRhPointEvents.RhGameBudgetSet(500);
        game.rhSetGameBudget(500);
    }

    function test_PausingTheGameStopsItsAwardsAndNothingElse() public {
        admin.adminSetPaused("sendrh.game", true);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 0);
        assertEq(host.mockHostActs(), 1, "the action stands");
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 75, "the site's kinds still pay");
        admin.adminSetPaused("sendrh.game", false);
        assertEq(act(aliceW, alice, LibSendPower.QUEST_GOLD, 0), 20);
    }
}
