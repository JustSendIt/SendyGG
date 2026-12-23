// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhArcadeFixture, RhArcadeTestNotRelayable} from "./RhArcadeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled, NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount, RhReadOnly, RhNotOperator, IRhAccountEvents} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhArcadeFacet} from "../../contracts/sendrh/RhArcadeFacet.sol";
import {RhArcadeInit} from "../../contracts/sendrh/init/RhArcadeInit.sol";
import "../../contracts/sendrh/libraries/LibRhArcade.sol";

contract RhArcadeTest is RhArcadeFixture {
    function setUp() public {
        setUpArcade();
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitMarksThePlayersTapsRelayableAndSetsTheWindow() public view {
        assertTrue(acct.rhArcadeTestRelayable(RhArcadeFacet.rhRocketLaunch.selector));
        assertTrue(acct.rhArcadeTestRelayable(RhArcadeFacet.rhRocketCashOut.selector));
        assertTrue(acct.rhArcadeTestRelayable(RhArcadeFacet.rhRocketBoard.selector));
        assertFalse(acct.rhArcadeTestRelayable(RhArcadeFacet.rhRocketReveal.selector), "the operator's own");
        assertFalse(acct.rhArcadeTestRelayable(RhArcadeFacet.rhRocketCommit.selector), "the operator's own");
        assertFalse(acct.rhArcadeTestRelayable(RhArcadeFacet.rhRocketClaim.selector), "anyone may send it");
        RhRocketConfig memory c = views.rhRocketConfig();
        assertEq(c.revealWindow, 1 hours);
        assertEq(c.growthE18, 0.06e18);
        assertEq(c.maxX, 50e18);
        assertEq(c.maxBoost100, 500);
        assertEq(c.boostLife, 24 hours);
        assertEq(c.lastSecond, 65);
        assertEq(c.rollScale, 1e9);
        assertEq(c.boardMax, 20);
        (uint256 next, uint256 committed, uint256 pending, uint256 window) = views.rhRocketQueue();
        assertEq(next + committed + pending, 0, "no seeds until the operator commits");
        assertEq(window, 1 hours);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RhArcadeInit again = new RhArcadeInit();
        vm.expectRevert(RhArcadeAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RhArcadeInit.initRhArcade, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRhArcade();
    }

    // ------------------------------------------------------------------
    // the operator's seeds
    // ------------------------------------------------------------------

    function test_CommitIsTheOperatorsAndBounded() public {
        bytes32[] memory h = new bytes32[](2);
        h[0] = keccak256("a");
        h[1] = keccak256("b");
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        vm.prank(alice);
        rocket.rhRocketCommit(h);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, owner));
        rocket.rhRocketCommit(h);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketCommitted(0, 2, operator);
        vm.prank(operator);
        assertEq(rocket.rhRocketCommit(h), 0);
        vm.prank(operator);
        assertEq(rocket.rhRocketCommit(h), 2, "a second batch queues behind the first");
        assertEq(views.rhRocketCommitment(3), keccak256("b"));
        (uint256 next, uint256 committed, uint256 pending,) = views.rhRocketQueue();
        assertEq(next, 0);
        assertEq(committed, 4);
        assertEq(pending, 4);

        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhRocketCommitBatch.selector, 0, 256));
        rocket.rhRocketCommit(new bytes32[](0));
        vm.expectRevert(abi.encodeWithSelector(RhRocketCommitBatch.selector, 257, 256));
        rocket.rhRocketCommit(new bytes32[](257));
        bytes32[] memory z = new bytes32[](2);
        z[0] = keccak256("c");
        vm.expectRevert(abi.encodeWithSelector(RhRocketZeroCommitment.selector, 5));
        rocket.rhRocketCommit(z);
        rocket.rhRocketCommit(_many(256));
        vm.stopPrank();
        (, committed,,) = views.rhRocketQueue();
        assertEq(committed, 260);
    }

    function _many(uint256 n) internal pure returns (bytes32[] memory h) {
        h = new bytes32[](n);
        for (uint256 i; i < n; ++i) h[i] = keccak256(abi.encode(i));
    }

    function test_DiscardSkipsSeedsNoFlightTookYet() public {
        vm.prank(operator);
        rocket.rhRocketCommit(_many(5));
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        vm.prank(alice);
        rocket.rhRocketDiscard(1);
        vm.expectRevert(abi.encodeWithSelector(RhRocketDiscardTooMany.selector, 6, 5));
        vm.prank(operator);
        rocket.rhRocketDiscard(6);
        vm.expectRevert(abi.encodeWithSelector(RhRocketDiscardTooMany.selector, 0, 5));
        vm.prank(operator);
        rocket.rhRocketDiscard(0);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketDiscarded(0, 2, operator);
        vm.prank(operator);
        rocket.rhRocketDiscard(2);
        rocket.rhRocketDiscard(1); // the owner too (a leaked seed store, a lost operator key)
        vm.prank(alice);
        uint256 id = rocket.rhRocketLaunch(SALT);
        assertEq(views.rhRocketFlight(id).commitment, keccak256(abi.encode(uint256(3))), "the flight took the first seed left");
        (uint256 next,, uint256 pending,) = views.rhRocketQueue();
        assertEq(next, 4);
        assertEq(pending, 1);
    }

    // ------------------------------------------------------------------
    // launching
    // ------------------------------------------------------------------

    function test_LaunchNeedsAnAccountASeedAndAnActiveAccount() public {
        vm.expectRevert(RhRocketNoSeed.selector);
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
        vm.prank(operator);
        rocket.rhRocketCommit(_many(3));
        address stranger = makeAddr("stranger");
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        vm.prank(stranger);
        rocket.rhRocketLaunch(SALT);
        acct.rhArcadeTestSetReadOnly(aliceId, uint64(T0 + 1 days));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(T0 + 1 days)));
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
    }

    function test_OneLaunchPerUtcDaySpentAtTakeoff() public {
        vm.prank(operator);
        rocket.rhRocketCommit(_many(10));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketLaunched(1, aliceId, DAY0, T0, T0 + 1 hours, 0, keccak256(abi.encode(uint256(0))), SALT);
        vm.prank(alice);
        assertEq(rocket.rhRocketLaunch(SALT), 1);
        RhPilotView memory p = views.rhArcadeState(aliceId);
        assertTrue(p.playedToday);
        assertEq(p.lastFlight, 1);
        assertEq(p.resetsAt, (DAY0 + 1) * 1 days);

        // the go is spent even though the flight is still in the air, and still after it ends
        vm.expectRevert(abi.encodeWithSelector(RhRocketFlownToday.selector, aliceId, (DAY0 + 1) * 1 days));
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
        vm.warp((DAY0 + 1) * 1 days - 1); // 23:59:59
        vm.expectRevert(abi.encodeWithSelector(RhRocketFlownToday.selector, aliceId, (DAY0 + 1) * 1 days));
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
        // flight 1 was never revealed: Rocket Run waits for the operator (or the claim once its window closes)
        vm.warp((DAY0 + 1) * 1 days); // 00:00 UTC
        vm.expectRevert(abi.encodeWithSelector(RhRocketOperatorBehind.selector, 1, T0 + 66 + 120));
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
        rocket.rhRocketClaim(1); // never cashed out: a bust
        vm.prank(alice);
        assertEq(rocket.rhRocketLaunch(SALT), 2);
        assertEq(views.rhRocketFlight(2).day, DAY0 + 1);
        // each account has its own go
        vm.prank(bob);
        assertEq(rocket.rhRocketLaunch(SALT), 3);
        assertEq(views.rhArcadeTotals(DAY0).flights, 1);
        assertEq(views.rhArcadeTotals(DAY0 + 1).flights, 2);
    }

    function test_PauseStopsLaunchesButNeverAFlightInTheAir() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, 3e18, 4e18);
        admin.adminSetPaused(MODULE, true);
        commitSeed(keccak256("bob"));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vm.prank(bob);
        rocket.rhRocketLaunch(SALT);
        vm.warp(T0 + 10);
        cashOut(alice);
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_WON);
    }

    /// @notice Rocket Run as it was retired (2026-12-13, lib/seeds/rocket.ts): the module paused for good.
    function test_RetiredNothingStartsAndEverythingInFlightFinishes() public {
        acct.rhArcadeTestSetKind("post", true, true, 0);
        uint256 won = winFlight(alice, aliceId, 48); // 17.8x: a 5x boost, still running
        (uint256 up, bytes32 seed) = launchWithCrash(bob, bobId, 3e18, 4e18); // in the air
        (uint256 lost,) = launchWithCrash(carol, carolId, 3e18, 4e18); // its seed will never be revealed
        uint256 boostEnds = views.rhArcadeState(aliceId).boostUntil;
        admin.adminSetPaused(MODULE, true);
        commitSeed(keccak256("never flown"));

        // nobody launches: not today, not on any later day, not through the game server's relay
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, MODULE);
        bytes memory launch = abi.encodeCall(RhArcadeFacet.rhRocketLaunch, (SALT));
        vm.expectRevert(paused);
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
        vm.expectRevert(paused);
        vm.prank(operator);
        acct.rhArcadeTestRelay(aliceId, launch);
        // and no line goes onto the Rocket Riders board
        vm.expectRevert(paused);
        vm.prank(alice);
        rocket.rhRocketBoard(true, 0);

        // a flight in the air lands and wins, and one whose seed never comes is claimed for the player
        vm.warp(block.timestamp + 5);
        cashOut(bob);
        reveal(up, seed);
        assertEq(views.rhRocketFlight(up).status, RH_FLIGHT_WON);
        assertGt(views.rhArcadeState(bobId).boost100, 100);
        cashOut(carol);
        vm.warp(views.rhRocketFlight(lost).deadline + 1);
        rocket.rhRocketClaim(lost);
        assertEq(views.rhRocketFlight(lost).status, RH_FLIGHT_WON);

        // the boost won before lasts out its 24 hours, then it is over, and the points it earned stay
        vm.warp(boostEnds - 1);
        assertEq(acct.rhArcadeTestStack(aliceId), 500);
        assertEq(acct.rhArcadeTestAward(aliceId, "post", 100, "p1"), 500);
        vm.warp(boostEnds);
        assertEq(acct.rhArcadeTestStack(aliceId), 100);
        assertEq(acct.rhArcadeTestPoints(aliceId), 500);
        vm.expectRevert(paused);
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);

        // past flights read as they did, and Just Spin It plays on
        assertEq(views.rhRocketFlight(won).status, RH_FLIGHT_WON);
        assertEq(views.rhArcadeTotals(DAY0).flights, 3);
        views.rhSpin(keccak256("a spin"));
        views.rhSpinPaytable();
    }

    // ------------------------------------------------------------------
    // the whole flight
    // ------------------------------------------------------------------

    function test_AWholeFlightCommitLaunchCashOutRevealWin() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(20) + 1, x(21));
        RhFlightView memory v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_FLYING);
        assertEq(v.account, aliceId);
        assertEq(v.launchedAt, T0);
        assertEq(v.deadline, T0 + 1 hours);
        assertEq(v.crashX, 0, "the crash point is sealed while it flies");
        assertFalse(v.over);
        assertEq(v.commitment, keccak256(abi.encode(seed)));

        vm.warp(T0 + 20);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketCashedOut(id, aliceId, 20, x(20));
        (uint256 cid, uint256 cx) = cashOut(alice);
        assertEq(cid, id);
        assertEq(cx, 3_320_116_922_736_547_490, "e^1.2");
        v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_CASHED);
        assertEq(v.cashSecond, 20);
        assertEq(v.cashedAt, T0 + 20);
        assertEq(v.crashX, 0, "still sealed until the reveal");

        vm.warp(T0 + 21);
        uint256 crash = LibRhArcade.crashFor(seed, SALT, aliceId, id);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketSettled(id, aliceId, true, false, x(20), crash, 158);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketBoost(aliceId, 158, T0 + 21 + 1 days, true);
        reveal(id, seed);

        v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_WON);
        assertEq(v.crashX, crash);
        assertEq(v.boost100, 158, "1 + (3.32 - 1)/4 = 1.58");
        assertEq(v.settledAt, T0 + 21);
        assertTrue(v.over);
        assertFalse(v.byClaim);
        (uint256 m, uint256 until) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 158);
        assertEq(until, T0 + 21 + 1 days);
        RhPilotView memory p = views.rhArcadeState(aliceId);
        assertEq(p.boost100, 158);
        assertEq(p.boostUntil, T0 + 21 + 1 days);
        assertTrue(p.cashedToday);

        // a settled flight takes nothing more
        vm.expectRevert(abi.encodeWithSelector(RhRocketOver.selector, id));
        cashOut(alice);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotOpen.selector, id));
        reveal(id, seed);
    }

    function test_ACashOutAtOrAfterTheCrashBusts() public {
        // crash in (x(9), x(10)]: the rocket blows at second 10
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(9) + 1, x(10) + 1);
        assertEq(LibRhArcade.crashSecond(LibRhArcade.crashFor(seed, SALT, aliceId, id)), 10);
        vm.warp(T0 + 10);
        cashOut(alice);
        vm.expectEmit(true, true, true, false, diamond);
        emit IRhArcadeEvents.RhRocketSettled(id, aliceId, false, false, x(10), 0, 0);
        reveal(id, seed);
        RhFlightView memory v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_BUSTED);
        assertEq(v.boost100, 0);
        (uint256 m,) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 0, "a bust earns nothing");
        assertEq(views.rhArcadeTotals(DAY0).cashed, 0, "a bust is not a cash-out in the totals");

        // the same crash second, one second earlier: a win
        vm.warp(T0 + 1 days);
        (id, seed) = launchWithCrash(alice, aliceId, x(9) + 1, x(10) + 1);
        vm.warp(block.timestamp + 9);
        cashOut(alice);
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_WON);
        assertEq(views.rhRocketFlight(id).boost100, 118);
    }

    function test_NoCashOutTheRevealComesAtTheCrashMoment() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(14) + 1, x(15));
        uint256 crash = LibRhArcade.crashFor(seed, SALT, aliceId, id);
        (uint256 cx, uint256 sec) = views.rhRocketCrashFor(seed, SALT, aliceId, id);
        assertEq(cx, crash);
        assertEq(sec, 15);
        // one second early it is still climbing: a reveal would end a live flight
        vm.warp(T0 + 14);
        vm.expectRevert(abi.encodeWithSelector(RhRocketStillFlying.selector, id));
        reveal(id, seed);
        // at the crash moment the operator ends it (the site's auto-end)
        vm.warp(T0 + 15);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketSettled(id, aliceId, false, false, 0, crash, 0);
        reveal(id, seed);
        RhFlightView memory v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_BUSTED);
        assertEq(v.crashX, crash);
        assertFalse(v.cashed);
        vm.expectRevert(abi.encodeWithSelector(RhRocketOver.selector, id));
        cashOut(alice);
    }

    function test_RevealRefusesAWrongSeedAStrangerAndASecondReveal() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, 2e18, 3e18);
        vm.warp(T0 + 5);
        cashOut(alice);
        vm.expectRevert(abi.encodeWithSelector(RhRocketWrongSeed.selector, id));
        reveal(id, keccak256("not the seed"));
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        vm.prank(alice);
        rocket.rhRocketReveal(id, seed);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotOpen.selector, 99));
        reveal(99, seed);
        reveal(id, seed);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotOpen.selector, id));
        reveal(id, seed);
    }

    function test_AMissingRevealCountsInThePlayersFavour() public {
        // a seed that would bust a 30-second cash-out: the crash is below x(30)
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(20), x(25));
        vm.warp(T0 + 30);
        cashOut(alice);
        vm.warp(T0 + 1 hours);
        vm.expectRevert(abi.encodeWithSelector(RhRocketRevealPending.selector, id, T0 + 1 hours));
        rocket.rhRocketClaim(id);
        RhFlightView memory v = views.rhRocketFlight(id);
        assertFalse(v.claimable);
        assertFalse(v.over, "waiting for the reveal");

        vm.warp(T0 + 1 hours + 1);
        v = views.rhRocketFlight(id);
        assertTrue(v.claimable);
        // too late: the operator can no longer turn it into a bust
        vm.expectRevert(abi.encodeWithSelector(RhRocketRevealClosed.selector, id, T0 + 1 hours));
        reveal(id, seed);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketSettled(id, aliceId, true, true, x(30), 0, 226);
        vm.warp(T0 + 2 hours); // a claim that comes later still runs its full 24 h from its own block
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketBoost(aliceId, 226, T0 + 2 hours + 1 days, true);
        vm.prank(makeAddr("anyone"));
        rocket.rhRocketClaim(id);
        v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_WON);
        assertTrue(v.byClaim);
        assertEq(v.crashX, 0, "never revealed");
        (uint256 m, uint256 until) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 226);
        assertEq(until, T0 + 2 hours + 1 days, "the full 24 h, from the claim's block");
        assertEq(views.rhArcadeTotals(DAY0).cashed, 1);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNotOpen.selector, id));
        rocket.rhRocketClaim(id);
    }

    function test_AFlightNeverCashedOutClaimsAsABust() public {
        (uint256 id,) = launchWithCrash(alice, aliceId, 40e18, 50e18 + 1);
        vm.warp(T0 + 66);
        assertTrue(views.rhRocketFlight(id).over, "past second 65 every rocket has blown");
        vm.warp(T0 + 2 hours);
        rocket.rhRocketClaim(id);
        RhFlightView memory v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_BUSTED);
        assertTrue(v.byClaim);
        (uint256 m,) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 0);
    }

    function test_TheRevealWindowIsTheOwnersAndTakenAtLaunch() public {
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, operator, owner));
        vm.prank(operator);
        rocket.rhRocketSetRevealWindow(10 minutes);
        vm.expectRevert(abi.encodeWithSelector(RhRocketRevealWindowOutOfRange.selector, 119, 120, 1 days));
        rocket.rhRocketSetRevealWindow(119);
        vm.expectRevert(abi.encodeWithSelector(RhRocketRevealWindowOutOfRange.selector, 1 days + 1, 120, 1 days));
        rocket.rhRocketSetRevealWindow(1 days + 1);
        (uint256 id,) = launchWithCrash(alice, aliceId, 1e18, 2e18);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketRevealWindowSet(1 hours, 2 minutes);
        rocket.rhRocketSetRevealWindow(2 minutes);
        assertEq(views.rhRocketFlight(id).deadline, T0 + 1 hours, "a flight in the air keeps its deadline");
        (uint256 id2,) = launchWithCrash(bob, bobId, 1e18, 2e18);
        assertEq(views.rhRocketFlight(id2).deadline, T0 + 2 minutes);
    }

    // ------------------------------------------------------------------
    // the clock: whole seconds, the last second, the launch second
    // ------------------------------------------------------------------

    function test_TheCashOutWindowEndsAtSecond65() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, 50e18, 50e18 + 1); // the 2% that reach the cap
        vm.warp(T0 + 65);
        (, uint256 cx) = cashOut(alice);
        assertEq(cx, 49_402_449_105_530_173_880, "e^3.9 = 49.4x, still under 50x");
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_WON);
        assertEq(views.rhRocketFlight(id).boost100, 500);

        vm.warp(T0 + 1 days);
        (id,) = launchWithCrash(alice, aliceId, 50e18, 50e18 + 1);
        vm.warp(T0 + 1 days + 66);
        vm.expectRevert(abi.encodeWithSelector(RhRocketOver.selector, id));
        cashOut(alice);
    }

    function test_ACashOutInTheLaunchSecondIsOneX() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, 1e18 + 1, 2e18);
        (, uint256 cx) = cashOut(alice);
        assertEq(cx, 1e18);
        reveal(id, seed);
        RhFlightView memory v = views.rhRocketFlight(id);
        assertEq(v.status, RH_FLIGHT_WON, "1.00x beats any crash above 1x, as on the site");
        assertEq(v.boost100, 100, "and is worth no boost");
        (uint256 m,) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 0, "nothing written for a 1x boost");
        assertEq(views.rhArcadeTotals(DAY0).cashed, 1);
    }

    function test_ACrashOfExactlyOneXBustsEvenAtTheLaunchSecond() public pure {
        assertEq(LibRhArcade.crashFromRoll(0), 1e18);
        assertEq(LibRhArcade.crashSecond(1e18), 0, "x(0) = 1 is already at the crash");
    }

    // ------------------------------------------------------------------
    // the exp table and the boost curve
    // ------------------------------------------------------------------

    function test_TheExpTableAtItsEdges() public pure {
        assertEq(x(0), 1e18);
        assertEq(x(1), 1_061_836_546_545_359_622);
        assertEq(x(2), 1_127_496_851_579_375_671);
        assertEq(x(10), 1_822_118_800_390_508_975);
        assertEq(x(17), 2_773_194_763_964_297_917);
        assertEq(x(30), 6_049_647_464_412_946_084);
        assertEq(x(47), 16_776_850_672_139_873_396);
        assertEq(x(48), 17_814_273_179_612_198_540);
        assertEq(x(60), 36_598_234_443_677_987_753);
        assertEq(x(65), 49_402_449_105_530_173_880);
        assertEq(x(66), 52_457_325_949_099_050_312);
        assertEq(x(67), x(66), "past 66 s it stays above every crash");
        assertEq(x(type(uint256).max), x(66));
        // every step is e^0.06, to the table's rounding
        for (uint256 k; k < 66; ++k) {
            uint256 ratio = (x(k + 1) * 1e18) / x(k);
            assertApproxEqAbs(ratio, 1_061_836_546_545_359_622, 3, "one second is +6.18%");
        }
        // and x(a)·x(b) = x(a + b)
        for (uint256 a = 1; a < 33; a += 4) {
            for (uint256 b = 1; a + b <= 66; b += 7) {
                assertApproxEqRel(x(a) * x(b) / 1e18, x(a + b), 10, "e^(0.06a) e^(0.06b)");
            }
        }
    }

    function test_TheBoostCurveIsTheSites() public view {
        // the page's boost-curve table (arcade.js 417-441) at 5/10/15/20/30/45/60 s
        uint256[7] memory secs = [uint256(5), 10, 15, 20, 30, 45, 60];
        uint256[7] memory boosts = [uint256(109), 121, 136, 158, 226, 447, 500];
        for (uint256 i; i < 7; ++i) {
            (uint256 cx, uint256 b) = views.rhRocketCurve(secs[i]);
            assertEq(cx, x(secs[i]));
            assertEq(b, boosts[i]);
        }
        // the site's own comment: 2x -> 1.25x, 9x -> 3x, 17x+ -> the 5x cap
        assertEq(views.rhRocketBoostFor(2e18), 125);
        assertEq(views.rhRocketBoostFor(9e18), 300);
        assertEq(views.rhRocketBoostFor(17e18), 500);
        assertEq(views.rhRocketBoostFor(50e18), 500);
        assertEq(views.rhRocketBoostFor(1e18), 100);
        assertEq(views.rhRocketBoostFor(0), 100);
        // rounded to 0.01 like Math.round: 1.0618x -> 1.0155 -> 1.02
        assertEq(views.rhRocketBoostFor(x(1)), 102);
        // on whole seconds the cap comes at 48 s (17.8x); 47 s is 4.94x
        (, uint256 b47) = views.rhRocketCurve(47);
        (, uint256 b48) = views.rhRocketCurve(48);
        assertEq(b47, 494);
        assertEq(b48, 500);
    }

    // ------------------------------------------------------------------
    // the crash point
    // ------------------------------------------------------------------

    function test_TheFiftyXCapAndTheRollGrid() public pure {
        assertEq(LibRhArcade.crashFromRoll(0), 1e18);
        assertEq(LibRhArcade.crashFromRoll(500_000_000), 2e18);
        assertEq(LibRhArcade.crashFromRoll(900_000_000), 10e18);
        assertEq(LibRhArcade.crashFromRoll(980_000_000), 50e18, "1/(1 - 0.98) = 50 exactly");
        assertEq(LibRhArcade.crashFromRoll(979_999_999), 49_999_997_500_000_124_999, "just under the cap");
        assertEq(LibRhArcade.crashFromRoll(999_999_999), 50e18, "1e9x, capped");
        assertEq(LibRhArcade.crashSecond(50e18), 66, "a 50x rocket blows at 65.2 s, so in second 66");
        assertEq(LibRhArcade.crashSecond(x(65)), 65);
        assertEq(LibRhArcade.crashSecond(x(65) + 1), 66);
        assertEq(LibRhArcade.crashSecond(x(10)), 10);
        assertEq(LibRhArcade.crashSecond(x(10) - 1), 10);
        assertEq(LibRhArcade.crashSecond(x(9) + 1), 10);
        assertEq(LibRhArcade.crashSecond(1e18 + 1), 1);
    }

    function test_CrashPointsFallAsOneOverX() public pure {
        uint256 n = 10_000;
        uint256[6] memory levels = [uint256(x(1)), 2e18, 5e18, 10e18, 17e18, 50e18];
        uint256[6] memory hits;
        for (uint256 i; i < n; ++i) {
            uint256 c = LibRhArcade.crashFor(keccak256(abi.encode("distribution", i)), SALT, i % 97 + 1, i + 1);
            assertGe(c, 1e18);
            assertLe(c, 50e18);
            for (uint256 j; j < 6; ++j) if (c >= levels[j]) hits[j]++;
        }
        // P(crash >= x) = 1/x; tolerance is five standard deviations of a binomial at n = 10,000
        assertApproxEqAbs(hits[0], 9418, 118, "about 5.8% blow inside the first second");
        assertApproxEqAbs(hits[1], 5000, 250, "half reach 2x");
        assertApproxEqAbs(hits[2], 2000, 200, "a fifth reach 5x");
        assertApproxEqAbs(hits[3], 1000, 150, "a tenth reach 10x");
        assertApproxEqAbs(hits[4], 588, 118, "5.9% reach 17x, the boost cap");
        assertApproxEqAbs(hits[5], 200, 70, "2% reach the 50x cap");
    }

    function test_TheCrashIsBoundToTheSaltTheAccountAndTheFlight() public pure {
        bytes32 seed = keccak256("one seed");
        uint256 a = LibRhArcade.crashFor(seed, SALT, 1, 1);
        assertTrue(a != LibRhArcade.crashFor(seed, SALT, 2, 1) || a != LibRhArcade.crashFor(seed, SALT, 1, 2), "seed, account and flight all count");
        assertTrue(a != LibRhArcade.crashFor(seed, keccak256("another salt"), 1, 1) || a != LibRhArcade.crashFor(seed, bytes32(0), 1, 1), "and the player's salt");
        assertEq(
            a,
            LibRhArcade.crashFromRoll(uint256(keccak256(abi.encode(seed, SALT, uint256(1), uint256(1)))) % 1e9),
            "r = keccak256(seed, playerSalt, account, flightId) on the 1e9 grid"
        );
    }

    // ------------------------------------------------------------------
    // the boost into the stack
    // ------------------------------------------------------------------

    function test_TheBoostGoesIntoThePointsStack() public {
        acct.rhArcadeTestSetKind("post", true, true, 0);
        assertEq(acct.rhArcadeTestStack(aliceId), 100);
        assertEq(acct.rhArcadeTestAward(aliceId, "post", 100, "p1"), 100);
        winFlight(alice, aliceId, 48); // 17.8x: the 5x cap
        assertEq(acct.rhArcadeTestStack(aliceId), 500);
        assertEq(acct.rhArcadeTestAward(aliceId, "post", 100, "p2"), 500, "a 5x day");
        // boosts add, they do not multiply: a live community's +9 and the arcade's +4
        acct.rhArcadeTestLiveCommunity(aliceId, true);
        assertEq(acct.rhArcadeTestStack(aliceId), 1400);
        assertEq(acct.rhArcadeTestAward(aliceId, "post", 100, "p3"), 1400);
        // 24 h later it is gone
        vm.warp(block.timestamp + 1 days);
        assertEq(acct.rhArcadeTestStack(aliceId), 1000);
        assertEq(views.rhArcadeState(aliceId).boost100, 100);
        assertEq(views.rhArcadeState(aliceId).boostUntil, 0);
        assertEq(acct.rhArcadeTestPoints(aliceId), 100 + 500 + 1400);
    }

    function test_AFlightNeverTakesAwayAHigherBoost() public {
        winFlight(alice, aliceId, 48); // day 0, 10:00: 5x until day 1, 10:00:48
        // day 1, 02:00, inside that 5x day: an equal boost takes the later end
        vm.warp(T0 + 16 hours);
        winFlight(alice, aliceId, 50);
        (uint256 m, uint256 until) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 500);
        assertEq(until, block.timestamp + 1 days);
        uint256 bigUntil = until;

        // day 2, 00:01, the 5x still running: a small win does not overwrite it
        vm.warp((DAY0 + 2) * 1 days + 1 minutes);
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(10) + 1, type(uint256).max);
        vm.warp(block.timestamp + 10);
        cashOut(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketBoost(aliceId, 121, block.timestamp + 1 days, false);
        reveal(id, seed);
        (m, until) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 500, "the site would overwrite it with 1.21x; here a flight can only add");
        assertEq(until, bigUntil);
        assertEq(views.rhRocketFlight(id).boost100, 121, "the flight still records what it earned");

        // day 3: the 5x has run out, so a smaller win is written
        vm.warp((DAY0 + 3) * 1 days + 10 hours);
        winFlight(alice, aliceId, 20);
        (m, until) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 158);
        assertEq(until, block.timestamp + 1 days);
        // day 4, while the 1.58x runs: a bigger win replaces it
        vm.warp((DAY0 + 4) * 1 days + 9 hours);
        assertEq(acct.rhArcadeTestStack(aliceId), 158, "still live");
        winFlight(alice, aliceId, 30);
        (m,) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 226);
    }

    function test_ABustLeavesTheRunningBoostAlone() public {
        winFlight(alice, aliceId, 30);
        (uint256 m0, uint256 u0) = acct.rhArcadeTestBoost(aliceId);
        vm.warp(T0 + 1 days);
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, 1e18, x(3));
        vm.warp(block.timestamp + 5);
        cashOut(alice);
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_BUSTED);
        (uint256 m, uint256 u) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, m0);
        assertEq(u, u0);
    }

    // ------------------------------------------------------------------
    // the relay
    // ------------------------------------------------------------------

    function test_TheGameServerRelaysLaunchAndCashOut() public {
        uint256 mailId = acct.rhArcadeTestOpenVouched(); // an email account: no wallet at all
        uint256 id = nextFlightId();
        bytes32 seed = seedFor(mailId, id, x(12) + 1, type(uint256).max);
        commitSeed(seed);
        vm.prank(operator);
        bytes memory ret = acct.rhArcadeTestRelay(mailId, abi.encodeCall(RhArcadeFacet.rhRocketLaunch, (SALT)));
        assertEq(abi.decode(ret, (uint256)), id);
        assertEq(views.rhRocketFlight(id).account, mailId);
        // the player presses the button 12 s in; the server sends it at once
        vm.warp(T0 + 12);
        vm.prank(operator);
        ret = acct.rhArcadeTestRelay(mailId, abi.encodeCall(RhArcadeFacet.rhRocketCashOut, ()));
        (uint256 cid, uint256 cx) = abi.decode(ret, (uint256, uint256));
        assertEq(cid, id);
        assertEq(cx, x(12));
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_WON);
        (uint256 m,) = acct.rhArcadeTestBoost(mailId);
        assertEq(m, 126, "12 s = 2.05x = 1.26x");
    }

    function test_OnlyThePlayersTapsCanBeRelayed() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, 2e18, 3e18);
        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhArcadeTestNotRelayable.selector, RhArcadeFacet.rhRocketReveal.selector));
        acct.rhArcadeTestRelay(aliceId, abi.encodeCall(RhArcadeFacet.rhRocketReveal, (id, seed)));
        vm.expectRevert(abi.encodeWithSelector(RhArcadeTestNotRelayable.selector, RhArcadeFacet.rhRocketCommit.selector));
        acct.rhArcadeTestRelay(aliceId, abi.encodeCall(RhArcadeFacet.rhRocketCommit, (_many(1))));
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, bob));
        vm.prank(bob);
        acct.rhArcadeTestRelay(aliceId, abi.encodeCall(RhArcadeFacet.rhRocketCashOut, ()));
        // a relayed call acts for the relayed account only: bob's cash-out is not alice's
        commitSeed(keccak256("bob"));
        vm.prank(bob);
        rocket.rhRocketLaunch(SALT);
        vm.warp(T0 + 3);
        vm.prank(operator);
        acct.rhArcadeTestRelay(bobId, abi.encodeCall(RhArcadeFacet.rhRocketCashOut, ()));
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_FLYING, "alice is still in the air");
        // outside a relay the diamond is nobody
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, diamond));
        vm.prank(diamond);
        rocket.rhRocketCashOut();
    }

    function test_AReadOnlyAccountCannotLaunchButLandsItsFlight() public {
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(8) + 1, type(uint256).max);
        acct.rhArcadeTestSetReadOnly(aliceId, uint64(T0 + 3 days));
        vm.warp(T0 + 8);
        cashOut(alice);
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_WON);
        vm.warp(T0 + 1 days);
        commitSeed(keccak256("x"));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(T0 + 3 days)));
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
    }

    // ------------------------------------------------------------------
    // the day totals
    // ------------------------------------------------------------------

    function test_TheDayTotalsCountFlightsAndCashOutsNeverWhoFlew() public {
        winFlight(alice, aliceId, 20);
        winFlight(bob, bobId, 30);
        (uint256 id, bytes32 seed) = launchWithCrash(carol, carolId, 1e18, x(2));
        vm.warp(block.timestamp + 4);
        cashOut(carol);
        reveal(id, seed);
        RhArcadeTotals memory t = views.rhArcadeToday();
        assertEq(t.day, DAY0);
        assertEq(t.resetsAt, (DAY0 + 1) * 1 days);
        assertEq(t.flights, 3);
        assertEq(t.cashed, 2);
        assertEq(t.bestX, x(30));
        assertEq(t.bestBoost100, 226);
        assertEq(t.entrants, 0, "nobody is listed just for flying");
        assertEq(t.riders.length, 0);
        RhArcadeTotals memory none = views.rhArcadeTotals(DAY0 + 1);
        assertEq(none.flights + none.cashed + none.bestX + none.bestBoost100, 0);
    }

    function test_AFlightBelongsToItsLaunchDay() public {
        vm.warp((DAY0 + 1) * 1 days - 5); // 23:59:55
        (uint256 id, bytes32 seed) = launchWithCrash(alice, aliceId, x(10) + 1, type(uint256).max);
        vm.warp((DAY0 + 1) * 1 days + 5); // 00:00:05, ten seconds up
        cashOut(alice);
        reveal(id, seed);
        assertEq(views.rhRocketFlight(id).day, DAY0);
        assertEq(views.rhArcadeTotals(DAY0).cashed, 1);
        assertEq(views.rhArcadeTotals(DAY0 + 1).cashed, 0);
        assertFalse(views.rhArcadeState(aliceId).cashedToday, "yesterday's flight");
        // and today's go is still there
        commitSeed(keccak256("today"));
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
    }

    function test_FlightViewOfAnUnknownFlight() public {
        vm.expectRevert(abi.encodeWithSelector(RhRocketNoSuchFlight.selector, 0));
        views.rhRocketFlight(0);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNoSuchFlight.selector, 1));
        views.rhRocketFlight(1);
        vm.expectRevert(abi.encodeWithSelector(RhRocketNoFlight.selector, aliceId));
        cashOut(alice);
        assertEq(views.rhRocketCommitmentOf(bytes32(uint256(7))), keccak256(abi.encode(bytes32(uint256(7)))));
    }

    /// @dev The operator pays for relayed taps and for every reveal: keep them cheap.
    function test_GasOfTheLiveTaps() public {
        winFlight(bob, bobId, 5); // warm the day's totals and the guard slots, as on a live day
        uint256 id = nextFlightId();
        bytes32 seed = seedFor(aliceId, id, x(30), type(uint256).max);
        commitSeed(seed);
        vm.prank(alice);
        uint256 g = gasleft();
        rocket.rhRocketLaunch(SALT);
        uint256 launchGas = g - gasleft();
        vm.warp(block.timestamp + 20);
        vm.prank(alice);
        g = gasleft();
        rocket.rhRocketCashOut();
        uint256 cashGas = g - gasleft();
        vm.prank(operator);
        g = gasleft();
        rocket.rhRocketReveal(id, seed);
        uint256 revealGas = g - gasleft();
        emit log_named_uint("launch", launchGas);
        emit log_named_uint("cash-out", cashGas);
        emit log_named_uint("reveal (win, boost written)", revealGas);
        assertLt(launchGas, 120_000);
        assertLt(cashGas, 40_000);
        assertLt(revealGas, 100_000);
    }

    function test_NothingIsAtStake() public {
        uint256 sendBefore = sendToken.balanceOf(diamond);
        uint256 ethBefore = diamond.balance;
        winFlight(alice, aliceId, 25);
        assertEq(sendToken.balanceOf(diamond), sendBefore);
        assertEq(diamond.balance, ethBefore);
        assertEq(bal(alice, 1) + bal(alice, 2), 0, "no ledger balance appears");
        // no arcade function is payable: the same launch fails with ETH and lands without it
        vm.warp(T0 + 1 days);
        commitSeed(keccak256("tomorrow"));
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        (bool ok,) = diamond.call{value: 1}(abi.encodeCall(RhArcadeFacet.rhRocketLaunch, (SALT)));
        assertFalse(ok, "launch takes no ETH");
        vm.prank(alice);
        (ok,) = diamond.call(abi.encodeCall(RhArcadeFacet.rhRocketLaunch, (SALT)));
        assertTrue(ok);
    }
}
