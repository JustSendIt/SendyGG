// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhArcadeFixture} from "./RhArcadeFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhReadOnly, RhNotModerator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhArcadeFacet} from "../../contracts/sendrh/RhArcadeFacet.sol";
import "../../contracts/sendrh/libraries/LibRhArcade.sol";

contract RhArcadeBoardTest is RhArcadeFixture {
    function setUp() public {
        setUpArcade();
    }

    function _up(address wallet) internal {
        vm.prank(wallet);
        rocket.rhRocketBoard(true, 0);
    }

    function _pilot(uint256 i) internal returns (address wallet, uint256 id) {
        wallet = makeAddr(string(abi.encodePacked("pilot", vm.toString(i))));
        id = acct.rhArcadeTestOpen(wallet);
    }

    function _accounts(RhBoardLine[] memory lines) internal pure returns (uint256[] memory a) {
        a = new uint256[](lines.length);
        for (uint256 i; i < lines.length; ++i) a[i] = lines[i].account;
    }

    // ------------------------------------------------------------------
    // opt-in
    // ------------------------------------------------------------------

    function test_TheBoardIsOptInForAFlightCashedOutToday() public {
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotCashedToday.selector, aliceId));
        _up(alice);
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(10) + 1, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotCashedToday.selector, aliceId));
        _up(alice); // still flying
        vm.warp(T0 + 10);
        cashOut(alice);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotCashedToday.selector, aliceId));
        _up(alice); // the result is not in yet
        reveal(id, seed);
        assertEq(views.rhArcadeToday().entrants, 0, "a win alone lists nobody");
        assertFalse(views.rhArcadeState(aliceId).onBoard);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketBoardSet(DAY0, aliceId, true);
        _up(alice);
        (uint256 entrants, RhBoardLine[] memory top) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 1);
        assertEq(top.length, 1);
        assertEq(top[0].rank, 1);
        assertEq(top[0].account, aliceId);
        assertEq(top[0].flightId, id);
        assertEq(top[0].x, x(10));
        assertEq(top[0].at, T0 + 10, "the time of the cash-out, not of the reveal");
        assertTrue(views.rhArcadeState(aliceId).onBoard);
        _up(alice); // again: no second line
        (entrants,) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 1);

        // a bust never goes up
        (uint256 bid, bytes32 bseed) = launchWithCrash(bob, bobId, 1e18, x(2));
        vm.warp(block.timestamp + 5);
        cashOut(bob);
        reveal(bid, bseed);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotCashedToday.selector, bobId));
        _up(bob);
    }

    function test_TakingTheLineDownAndPuttingItBack() public {
        winFlight(alice, aliceId, 10);
        _up(alice);
        vm.prank(alice);
        rocket.rhRocketBoard(false, 0);
        (uint256 entrants,) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 0);
        assertFalse(views.rhArcadeState(aliceId).onBoard);
        vm.prank(alice);
        rocket.rhRocketBoard(false, 0); // already down: nothing to do
        _up(alice);
        (entrants,) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 1);
    }

    // ------------------------------------------------------------------
    // ordering: best x first, ties to the earlier cash-out
    // ------------------------------------------------------------------

    address[6] internal pw;
    uint256[6] internal pa;

    function _tiedFlights() internal {
        for (uint256 i = 1; i <= 5; ++i) (pw[i], pa[i]) = _pilot(i);
        // p1 and p2 take off together and cash out together at 12 s: a full tie, the earlier flight first
        (uint256 f1, bytes32 s1) = launchWithCrash(pw[1], pa[1], x(20), type(uint256).max);
        (uint256 f2, bytes32 s2) = launchWithCrash(pw[2], pa[2], x(20), type(uint256).max);
        // p3 takes off 3 s later and also cashes out at 12 s: the same x, a later cash-out
        vm.warp(T0 + 3);
        (uint256 f3, bytes32 s3) = launchWithCrash(pw[3], pa[3], x(20), type(uint256).max);
        vm.warp(T0 + 12);
        cashOut(pw[2]);
        cashOut(pw[1]);
        vm.warp(T0 + 15);
        cashOut(pw[3]);
        reveal(f1, s1);
        reveal(f2, s2);
        reveal(f3, s3);
        // p4 the best, p5 the worst
        winFlight(pw[4], pa[4], 30);
        winFlight(pw[5], pa[5], 4);
    }

    function test_BestFirstThenTheEarlierCashOutThenTheEarlierLaunch() public {
        _tiedFlights();
        (address p1, address p2, address p3, address p4, address p5) = (pw[1], pw[2], pw[3], pw[4], pw[5]);
        (uint256 a1, uint256 a3, uint256 a4) = (pa[1], pa[3], pa[4]);
        // they go up in a jumbled order
        _up(p5);
        _up(p3);
        _up(p2);
        _up(p4);
        _up(p1);
        (uint256 entrants, RhBoardLine[] memory top) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 5);
        uint256[] memory want = new uint256[](5);
        want[0] = a4;
        want[1] = a1;
        want[2] = pa[2];
        want[3] = a3;
        want[4] = pa[5];
        assertEq(_accounts(top), want);
        for (uint256 i; i < 5; ++i) assertEq(top[i].rank, i + 1);
        assertEq(top[1].x, top[3].x, "a tie on x");
        assertEq(top[1].at, top[2].at, "and on the cash-out time");
        assertLt(top[2].at, top[3].at);
        // taking a middle line out closes the gap
        vm.prank(p2);
        rocket.rhRocketBoard(false, 0);
        (, top) = views.rhArcadeBoard(DAY0);
        assertEq(top.length, 4);
        assertEq(top[1].account, a1);
        assertEq(top[2].account, a3);
        (bool on, RhBoardLine memory line) = views.rhArcadeRiderOf(DAY0, a3);
        assertTrue(on);
        assertEq(line.rank, 3);
        (on, line) = views.rhArcadeRiderOf(DAY0, pa[2]);
        assertFalse(on);
        assertEq(line.account, 0);
        // the hub shows the top three
        RhArcadeTotals memory t = views.rhArcadeToday();
        assertEq(t.entrants, 4);
        assertEq(t.riders.length, 3);
        assertEq(t.riders[0].account, a4);
        assertEq(t.riders[2].account, a3);
    }

    // ------------------------------------------------------------------
    // the top twenty, bounded inserts, hints
    // ------------------------------------------------------------------

    function test_TheTopTwentyOfAnyNumberOfEntrants() public {
        uint256[] memory ids = new uint256[](25);
        for (uint256 i; i < 25; ++i) {
            (address w, uint256 a) = _pilot(i);
            ids[i] = a;
            winFlight(w, a, 1 + (i * 7) % 25); // seconds 1..25 in a scrambled order
            _up(w);
        }
        (uint256 entrants, RhBoardLine[] memory top) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 25);
        assertEq(top.length, 20);
        for (uint256 i; i < 20; ++i) {
            assertEq(top[i].rank, i + 1);
            assertEq(top[i].x, x(25 - i), "best first");
        }
        // the rest, a page at a time
        RhBoardLine[] memory rest = views.rhArcadeBoardPage(DAY0, top[19].account, 100);
        assertEq(rest.length, 5);
        assertEq(rest[0].x, x(5));
        assertEq(rest[4].x, x(1));
        assertEq(rest[4].rank, 0, "pages leave the counting to the reader");
        RhBoardLine[] memory first = views.rhArcadeBoardPage(DAY0, 0, 3);
        assertEq(first.length, 3);
        assertEq(first[0].account, top[0].account);
        // a line below the twentieth has no rank in the view
        (bool on, RhBoardLine memory line) = views.rhArcadeRiderOf(DAY0, rest[0].account);
        assertTrue(on);
        assertEq(line.rank, 0);
        assertEq(line.x, x(5));
    }

    function test_AnInsertWalksAtMost32LinesAndAHintTakesItFurther() public {
        // equal x, so each later cash-out ranks under all before it: 32 is as far as a hint-less insert walks
        for (uint256 i; i < 33; ++i) {
            (address w, uint256 a) = _pilot(i);
            winFlight(w, a, 40);
            _up(w);
        }
        // a newcomer below all 33: from the top it would walk 33 lines
        (address late, uint256 lateId) = _pilot(99);
        uint256 f = winFlight(late, lateId, 2);
        vm.expectRevert(abi.encodeWithSelector(RhRocketBoardHint.selector, 0));
        _up(late);
        (uint256 hint, bool complete) = views.rhArcadeBoardHint(DAY0, f, 0);
        assertTrue(complete);
        RhBoardLine[] memory page = views.rhArcadeBoardPage(DAY0, 0, 100);
        assertEq(page.length, 33);
        assertEq(hint, page[32].account, "under the last line");
        vm.prank(late);
        rocket.rhRocketBoard(true, hint);
        (uint256 entrants,) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 34);
        page = views.rhArcadeBoardPage(DAY0, hint, 10);
        assertEq(page.length, 1);
        assertEq(page[0].account, lateId);
    }

    function test_AStaleOrWrongHintIsRefused() public {
        winFlight(alice, aliceId, 5);
        _up(alice);
        winFlight(bob, bobId, 30);
        // alice ranks below bob's line, so she is no hint for it
        vm.expectRevert(abi.encodeWithSelector(RhRocketBoardHint.selector, aliceId));
        vm.prank(bob);
        rocket.rhRocketBoard(true, aliceId);
        // carol is not on the board
        vm.expectRevert(abi.encodeWithSelector(RhRocketBoardHint.selector, carolId));
        vm.prank(bob);
        rocket.rhRocketBoard(true, carolId);
        vm.expectRevert(abi.encodeWithSelector(RhRocketBoardHint.selector, carolId));
        views.rhArcadeBoardHint(DAY0, 1, carolId);
        vm.expectRevert(abi.encodeWithSelector(RhRocketBoardHint.selector, carolId));
        views.rhArcadeBoardPage(DAY0, carolId, 5);
        // a hint above the line, however far, is fine
        winFlight(carol, carolId, 1);
        vm.prank(carol);
        rocket.rhRocketBoard(true, aliceId);
        _up(bob);
        (, RhBoardLine[] memory top) = views.rhArcadeBoard(DAY0);
        assertEq(top[0].account, bobId);
        assertEq(top[1].account, aliceId);
        assertEq(top[2].account, carolId);
    }

    // ------------------------------------------------------------------
    // moderation, the closed board, read-only, pause, relay
    // ------------------------------------------------------------------

    function test_AModeratorTakedownHoldsForTheRestOfTheDay() public {
        winFlight(alice, aliceId, 10);
        _up(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, alice));
        vm.prank(alice);
        rocket.rhRocketBoardHide(DAY0, aliceId);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketBoardHidden(DAY0, aliceId, moderator);
        vm.prank(moderator);
        rocket.rhRocketBoardHide(DAY0, aliceId);
        (uint256 entrants,) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 0);
        assertTrue(views.rhArcadeState(aliceId).boardOff);
        vm.expectRevert(abi.encodeWithSelector(RhRocketBoardTakenDown.selector, aliceId, DAY0));
        _up(alice);
        vm.prank(alice);
        rocket.rhRocketBoard(false, 0); // taking it down is always fine
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotOnBoard.selector, DAY0, aliceId));
        vm.prank(moderator);
        rocket.rhRocketBoardHide(DAY0, aliceId);
        // tomorrow is a new board
        vm.warp(T0 + 1 days);
        assertFalse(views.rhArcadeState(aliceId).boardOff);
        winFlight(alice, aliceId, 10);
        _up(alice);
        (entrants,) = views.rhArcadeBoard(DAY0 + 1);
        assertEq(entrants, 1);
    }

    function test_YesterdaysBoardHasClosed() public {
        vm.warp((DAY0 + 1) * 1 days - 30); // 23:59:30
        winFlight(alice, aliceId, 10);
        vm.warp((DAY0 + 1) * 1 days); // midnight
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotCashedToday.selector, aliceId));
        _up(alice);
        // a moderator can still clean a past board
        vm.warp((DAY0 + 1) * 1 days - 1);
        _up(alice);
        vm.warp((DAY0 + 1) * 1 days + 60);
        vm.prank(moderator);
        rocket.rhRocketBoardHide(DAY0, aliceId);
        (uint256 entrants,) = views.rhArcadeBoard(DAY0);
        assertEq(entrants, 0);
        assertFalse(views.rhArcadeState(aliceId).boardOff, "today's line is not blocked by yesterday's takedown");
    }

    function test_ReadOnlyAndPauseStopTheToggle() public {
        winFlight(alice, aliceId, 10);
        acct.rhArcadeTestSetReadOnly(aliceId, uint64(T0 + 1 hours));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(T0 + 1 hours)));
        _up(alice);
        acct.rhArcadeTestSetReadOnly(aliceId, 0);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        _up(alice);
        admin.adminSetPaused(MODULE, false);
        _up(alice);
    }

    function test_TwentyTogglesPerTenMinutesAsOnTheSite() public {
        winFlight(alice, aliceId, 10);
        uint256 start = block.timestamp;
        uint256 windowEnd = (start / 10 minutes + 1) * 10 minutes;
        for (uint256 i; i < 20; ++i) {
            vm.prank(alice);
            rocket.rhRocketBoard(i % 2 == 0, 0);
        }
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, bytes32("arcade-board"), windowEnd));
        _up(alice);
        vm.warp(windowEnd);
        _up(alice);
        assertTrue(views.rhArcadeState(aliceId).onBoard);
    }

    function test_TheToggleIsRelayable() public {
        winFlight(alice, aliceId, 10);
        vm.prank(operator);
        acct.rhArcadeTestRelay(aliceId, abi.encodeCall(RhArcadeFacet.rhRocketBoard, (true, 0)));
        assertTrue(views.rhArcadeState(aliceId).onBoard);
    }
}
