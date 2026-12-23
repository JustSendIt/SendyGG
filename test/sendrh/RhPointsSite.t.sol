// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import "./RhPointsGameFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNotOperator, RhUnknownAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {
    RhSiteAwardIn,
    RhSiteKindView,
    IRhSiteEvents,
    RhSiteNoRef,
    RhSiteKindClosed,
    RhSiteBaseOutOfRange,
    RhSiteBatchTooLong,
    RhSiteImportState,
    RhSiteImportBadTerms,
    RhSiteImportTwice,
    RhSiteImportOverCap,
    RhSiteImportOverTotal
} from "../../contracts/sendrh/RhPointsSiteFacet.sol";

/// @dev The diamond's side of the Send Power bridge: the operator posting SendRH.com's awards (only kinds
///      opened to it, under every cap, once per site event) and the owner's one-time import.
contract RhPointsSiteTest is RhPointsGameFixture {
    uint256 internal alice;
    address internal aliceW;
    uint256 internal bob;
    address internal bobW;

    bytes32 internal constant SNAPSHOT = keccak256("sendrh.com balances, published");
    bytes32 internal constant POSTED = keccak256("RhSiteAwarded(uint256,bytes32,bytes32,uint256,uint256)");

    function setUp() public {
        setUpGame();
        (alice, aliceW) = open("alice");
        (bob, bobW) = open("bob");
    }

    /// @dev The site's event id for points_events row `n`.
    function ev(uint256 n) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("sendrh.com:points_events:", n));
    }

    function post(uint256 account, bytes32 kind, uint256 base, bytes32 siteRef) internal returns (uint256) {
        vm.prank(operator);
        return site.rhSiteAward(account, kind, base, siteRef);
    }

    // ------------------------------------------------------------------
    // posting
    // ------------------------------------------------------------------

    function test_InitOpensTheSitesKindsAtTheirBases() public view {
        RhSiteKindView[] memory list = site.rhSiteKinds();
        assertEq(list.length, 20, "every Send Power kind the site pays; not the ledger-only ones, not the game's");
        for (uint256 i; i < list.length; ++i) {
            assertFalse(LibRhPoints.isGameKind(list[i].kind));
            if (list[i].kind == RH_POST) assertEq(list[i].maxBase, 75);
            if (list[i].kind == RH_SEND_CALL) assertEq(list[i].maxBase, 1_200, "10x a call's size");
            if (list[i].kind == RH_CALL_X) assertEq(list[i].maxBase, RH_EVENT_CAP);
            assertTrue(list[i].kind != RH_COMMXP && list[i].kind != RH_DECAY);
        }
        (uint256 posted, uint256 budget) = site.rhSiteToday(alice);
        assertEq(posted, 0);
        assertEq(budget, 2 * RH_SOCIAL_DAY_CAP);
    }

    function test_OnlyTheOperatorPosts() public {
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, owner));
        site.rhSiteAward(alice, RH_POST, 75, ev(1));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        site.rhSiteAward(alice, RH_POST, 75, ev(1));
        RhSiteAwardIn[] memory batch = new RhSiteAwardIn[](1);
        batch[0] = RhSiteAwardIn(alice, RH_POST, 75, ev(1));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        site.rhSiteAwardBatch(batch);
    }

    function test_APostPaysThroughTheSameRulesAndIsRecorded() public {
        vm.expectEmit(diamond);
        emit IRhSiteEvents.RhSiteAwarded(alice, RH_POST, ev(1), 75, 75);
        assertEq(post(alice, RH_POST, 75, ev(1)), 75);
        assertEq(stored(alice), 75);
        assertTrue(site.rhSiteRefSeen(ev(1)));
        assertTrue(views.rhRefSpent(views.rhPointRef("site", uint256(ev(1)), 0)));
        (uint256 w,,) = views.rhRaceWeek();
        assertEq(views.rhWeekScoreOf(w, alice), 75, "a site kind counts in the race, as on the site");
        (uint256 posted,) = site.rhSiteToday(alice);
        assertEq(posted, 75);
        // the stack applies as to every award
        t.rhPointsTestLiveCommunity(bob, true);
        assertEq(post(bob, RH_COMMENT, 24, ev(2)), 240);
    }

    function test_EachSiteEventIsTakenOnce() public {
        assertEq(post(alice, RH_POST, 75, ev(1)), 75);
        vm.recordLogs();
        assertEq(post(alice, RH_POST, 75, ev(1)), 0, "a retry after a lost receipt changes nothing");
        assertEq(post(bob, RH_POST, 75, ev(1)), 0, "nor does the same event for someone else");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 0);
        assertEq(stored(alice), 75);
        assertEq(stored(bob), 0);
    }

    function test_TheKindsCountCapHoldsASitePostBack() public {
        for (uint256 i; i < 40; ++i) assertEq(post(alice, RH_POST, 75, ev(i + 1)), 75);
        vm.expectEmit(diamond);
        emit IRhSiteEvents.RhSiteAwarded(alice, RH_POST, ev(41), 75, 0);
        assertEq(post(alice, RH_POST, 75, ev(41)), 0, "the 41st post of the day");
        assertTrue(site.rhSiteRefSeen(ev(41)), "taken, and recorded as paying 0");
    }

    function test_TheSitesDayBudgetBoundsWhatTheOperatorCanPost() public {
        site.rhSetSiteBudget(100);
        assertEq(post(alice, RH_POST, 75, ev(1)), 75);
        assertEq(post(alice, RH_POST, 75, ev(2)), 25, "trimmed to what is left");
        assertEq(post(alice, RH_CALL_X, 170, ev(3)), 0, "an uncapped kind is held back too");
        assertEq(stored(alice), 100);
        assertEq(post(bob, RH_POST, 75, ev(4)), 75, "per account");
        warpDay(1, 0);
        assertEq(post(alice, RH_POST, 75, ev(5)), 75, "a new UTC day");
    }

    function test_OnlyOpenKindsAndInRangeBasesArePosted() public {
        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhSiteKindClosed.selector, LibSendPower.QUEST_GOLD));
        site.rhSiteAward(alice, LibSendPower.QUEST_GOLD, 20, ev(1));
        vm.expectRevert(abi.encodeWithSelector(RhSiteKindClosed.selector, RH_COMMXP));
        site.rhSiteAward(alice, RH_COMMXP, 10, ev(1));
        vm.expectRevert(abi.encodeWithSelector(RhSiteKindClosed.selector, bytes32("swap")));
        site.rhSiteAward(alice, "swap", 450, ev(1));
        vm.expectRevert(abi.encodeWithSelector(RhSiteBaseOutOfRange.selector, RH_POST, 76, 75));
        site.rhSiteAward(alice, RH_POST, 76, ev(1));
        vm.expectRevert(abi.encodeWithSelector(RhSiteBaseOutOfRange.selector, RH_POST, 0, 75));
        site.rhSiteAward(alice, RH_POST, 0, ev(1));
        vm.expectRevert(RhSiteNoRef.selector);
        site.rhSiteAward(alice, RH_POST, 75, 0);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        site.rhSiteAward(99, RH_POST, 75, ev(1));
        vm.stopPrank();
        assertFalse(site.rhSiteRefSeen(ev(1)), "a refused post takes nothing");
    }

    function test_TheOwnerOpensAndClosesKindsToTheSite() public {
        site.rhSetSiteKind(RH_POST, 0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhSiteKindClosed.selector, RH_POST));
        site.rhSiteAward(alice, RH_POST, 75, ev(1));
        vm.expectRevert(abi.encodeWithSelector(RhSiteKindClosed.selector, LibSendPower.QUEST_GOLD));
        site.rhSetSiteKind(LibSendPower.QUEST_GOLD, 20);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownPointKind.selector, bytes32("swap")));
        site.rhSetSiteKind("swap", 450);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        site.rhSetSiteKind(RH_POST, 75);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        site.rhSetSiteBudget(1);
    }

    function test_ABatchPostsEachAwardOnce() public {
        RhSiteAwardIn[] memory batch = new RhSiteAwardIn[](3);
        batch[0] = RhSiteAwardIn(alice, RH_POST, 75, ev(1));
        batch[1] = RhSiteAwardIn(bob, RH_COMMENT, 24, ev(2));
        batch[2] = RhSiteAwardIn(alice, RH_POST, 75, ev(1));
        vm.prank(operator);
        assertEq(site.rhSiteAwardBatch(batch), 99);
        assertEq(stored(alice), 75);
        assertEq(stored(bob), 24);
        RhSiteAwardIn[] memory tooMany = new RhSiteAwardIn[](101);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhSiteBatchTooLong.selector, 101, 100));
        site.rhSiteAwardBatch(tooMany);
    }

    function test_PausingTheBridgeStopsPosting() public {
        admin.adminSetPaused("sendrh.site", true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.site")));
        site.rhSiteAward(alice, RH_POST, 75, ev(1));
        admin.adminSetPaused("sendrh.site", false);
        assertEq(post(alice, RH_POST, 75, ev(1)), 75);
    }

    // ------------------------------------------------------------------
    // the one-time import
    // ------------------------------------------------------------------

    function test_TheImportOpensOnceAndOnlyOnSoundTerms() public {
        vm.expectRevert(RhSiteImportBadTerms.selector);
        site.rhSiteImportOpen(0, 100_000, 1_000_000);
        vm.expectRevert(RhSiteImportBadTerms.selector);
        site.rhSiteImportOpen(SNAPSHOT, 0, 1_000_000);
        vm.expectRevert(RhSiteImportBadTerms.selector);
        site.rhSiteImportOpen(SNAPSHOT, RH_IMPORT_ACCOUNT_CEILING + 1, RH_IMPORT_TOTAL_CEILING);
        vm.expectRevert(RhSiteImportBadTerms.selector);
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 99_999);
        vm.expectRevert(RhSiteImportBadTerms.selector);
        site.rhSiteImportOpen(SNAPSHOT, 100_000, RH_IMPORT_TOTAL_CEILING + 1);
        vm.expectEmit(diamond);
        emit IRhSiteEvents.RhSiteImportOpened(SNAPSHOT, 100_000, 150_000);
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportState.selector, RH_IMPORT_OPEN));
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        RhSiteImport memory im = site.rhSiteImportState();
        assertEq(im.state, RH_IMPORT_OPEN);
        assertEq(im.snapshot, SNAPSHOT);
    }

    function test_EachAccountIsImportedOnceWithinTheCaps() public {
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        uint256[] memory a = new uint256[](1);
        uint256[] memory n = new uint256[](1);
        a[0] = alice;
        n[0] = 100_000;
        vm.expectEmit(diamond);
        emit IRhSiteEvents.RhSiteImported(alice, 100_000);
        site.rhSiteImport(a, n);
        assertEq(stored(alice), 100_000, "a carried-over balance, not an award: no event clamp");
        assertEq(site.rhSiteImported(alice), 100_000);
        assertEq(views.rhAllTimePlace(alice), 1);
        (uint256 w,,) = views.rhRaceWeek();
        assertEq(views.rhWeekScoreOf(w, alice), 0, "and no race score");
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportTwice.selector, alice));
        site.rhSiteImport(a, n);
        a[0] = bob;
        n[0] = 100_001;
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportOverCap.selector, bob, 100_001, 100_000));
        site.rhSiteImport(a, n);
        n[0] = 0;
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportOverCap.selector, bob, 0, 100_000));
        site.rhSiteImport(a, n);
        n[0] = 60_000;
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportOverTotal.selector, 160_000, 150_000));
        site.rhSiteImport(a, n);
        n[0] = 50_000;
        site.rhSiteImport(a, n);
        a[0] = 99;
        n[0] = 1;
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        site.rhSiteImport(a, n);
        RhSiteImport memory im = site.rhSiteImportState();
        assertEq(im.total, 150_000);
        assertEq(im.accounts, 2);
        uint256[] memory two = new uint256[](2);
        vm.expectRevert(RhLengthMismatch.selector);
        site.rhSiteImport(two, n);
        vm.expectRevert(abi.encodeWithSelector(RhSiteBatchTooLong.selector, 201, 200));
        site.rhSiteImport(new uint256[](201), new uint256[](201));
    }

    function test_TheImportSettlesDecayOnTheOldBalanceFirst() public {
        pay(alice, RH_POST, 75, r("p", 1)); // starts the decay clock
        t.rhPointsTestSetPoints(alice, 20_000);
        warpDay(10, 0);
        uint256 net = views.rhPointsOf(alice);
        assertLt(net, 20_000, "ten days away cost something");
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        uint256[] memory a = new uint256[](1);
        uint256[] memory n = new uint256[](1);
        a[0] = alice;
        n[0] = 1_000;
        site.rhSiteImport(a, n);
        assertEq(stored(alice), net + 1_000);
    }

    function test_TheImportClosesForGood() public {
        uint256[] memory a = new uint256[](1);
        uint256[] memory n = new uint256[](1);
        a[0] = alice;
        n[0] = 1;
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportState.selector, RH_IMPORT_NEVER));
        site.rhSiteImport(a, n);
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        site.rhSiteImport(a, n);
        vm.expectEmit(diamond);
        emit IRhSiteEvents.RhSiteImportClosed(1, 1);
        site.rhSiteImportClose();
        a[0] = bob;
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportState.selector, RH_IMPORT_CLOSED));
        site.rhSiteImport(a, n);
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportState.selector, RH_IMPORT_CLOSED));
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportState.selector, RH_IMPORT_CLOSED));
        site.rhSiteImportClose();
    }

    function test_TheImportCanBeRenouncedBeforeItEverOpens() public {
        site.rhSiteImportClose();
        vm.expectRevert(abi.encodeWithSelector(RhSiteImportState.selector, RH_IMPORT_CLOSED));
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
    }

    function test_OnlyTheOwnerRunsTheImport() public {
        uint256[] memory a = new uint256[](1);
        uint256[] memory n = new uint256[](1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, operator, owner));
        site.rhSiteImportOpen(SNAPSHOT, 100_000, 150_000);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, operator, owner));
        site.rhSiteImport(a, n);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, operator, owner));
        site.rhSiteImportClose();
    }
}
