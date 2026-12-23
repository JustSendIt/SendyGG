// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhArcadeFixture} from "./RhArcadeFixture.sol";
import "../../contracts/sendrh/libraries/LibRhArcade.sol";
import {RhArcadeFacet} from "../../contracts/sendrh/RhArcadeFacet.sol";

/**
 * @dev Regressions for the reviews of Rocket Run (2026-10-28): the operator
 *      health gate (security #8), the claim's boost (fidelity #5), the
 *      player's salt (fidelity #7) and the flight still in the air at
 *      midnight (fidelity #8). Proofs: review-fid/arcade/ArcadeFid.t.sol.txt.
 */
contract RhArcadeRegressionTest is RhArcadeFixture {
    function setUp() public {
        setUpArcade();
    }

    // ------------------------------------------------------------------
    // fidelity #8: midnight never strands a climbing flight
    // ------------------------------------------------------------------

    /// @dev Proof F8: a flight launched at 23:59:30 was stranded by the next day's launch at 00:00, since a
    ///      cash-out always takes the account's last flight. The new launch now waits for the old one.
    function test_MidnightNeverStrandsAFlightStillClimbing() public {
        vm.warp((DAY0 + 1) * 1 days - 30); // 23:59:30
        (uint256 a, bytes32 seedA) = launchWithCrash(alice, aliceId, 20e18, type(uint256).max);
        vm.warp((DAY0 + 1) * 1 days); // 00:00, flight A at second 30, still climbing
        commitSeed(keccak256("next day"));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhRocketStillInAir.selector, a));
        rocket.rhRocketLaunch(SALT);
        vm.warp((DAY0 + 1) * 1 days + 5); // A at second 35
        (uint256 cashedId,) = cashOut(alice);
        assertEq(cashedId, a, "the tap lands on the flight in the air");
        reveal(a, seedA);
        assertEq(views.rhRocketFlight(a).status, RH_FLIGHT_WON, "a 20x crash beats a cash-out at 8.2x");
        vm.prank(alice);
        assertEq(rocket.rhRocketLaunch(SALT), a + 1, "today's go, once the old flight is down");
    }

    /// @dev A flight never cashed out stops blocking its pilot after second 65, whatever the reveal.
    function test_AnUncashedFlightStopsBlockingAfterSecondSixtyFive() public {
        vm.warp((DAY0 + 1) * 1 days - 30);
        (uint256 a,) = launchWithCrash(alice, aliceId, 20e18, type(uint256).max);
        commitSeed(keccak256("next day"));
        vm.warp(uint256(views.rhRocketFlight(a).launchedAt) + 65);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhRocketStillInAir.selector, a));
        rocket.rhRocketLaunch(SALT);
        vm.warp(uint256(views.rhRocketFlight(a).launchedAt) + 66);
        vm.prank(alice);
        rocket.rhRocketLaunch(SALT);
    }

    // ------------------------------------------------------------------
    // fidelity #5: a claim's boost runs 24 h from the claim
    // ------------------------------------------------------------------

    /// @dev Proof F5: a claim sent more than a day after the deadline paid no boost at all. The boost now
    ///      starts at the claim's block, so a won flight always gets its full 24 h.
    function test_ALateClaimStillPaysTheFullBoost() public {
        (uint256 id,) = launchWithCrash(alice, aliceId, x(20), x(25));
        vm.warp(T0 + 30);
        cashOut(alice);
        uint256 deadline = views.rhRocketFlight(id).deadline;
        vm.warp(deadline + 1 days + 1);
        rocket.rhRocketClaim(id);
        assertEq(views.rhRocketFlight(id).status, RH_FLIGHT_WON);
        (uint256 m, uint256 until) = acct.rhArcadeTestBoost(aliceId);
        assertEq(m, 226, "the win's 2.26x");
        assertEq(until, deadline + 2 days + 1, "24 h from the claim's block");
        assertEq(acct.rhArcadeTestStack(aliceId), 226, "in the stack now");
    }

    // ------------------------------------------------------------------
    // fidelity #7: the player's salt
    // ------------------------------------------------------------------

    /// @dev Proof F7: knowing (seed, account, flightId) before the launch, the operator could discard its
    ///      way to a seed that busts a wallet launch in the first second. The crash now also takes the
    ///      salt the player picks at launch, which the operator cannot know for a wallet-signed launch.
    function test_AnOperatorCannotPreArrangeABustForAWalletLaunch() public {
        uint256 next = nextFlightId();
        bytes32 guess = bytes32(0); // the operator has to guess the salt
        bytes32[] memory h = new bytes32[](256);
        bytes32[] memory seeds = new bytes32[](256);
        uint256 bad = type(uint256).max;
        for (uint256 i; i < 256; ++i) {
            seeds[i] = keccak256(abi.encode("operator-seed", i));
            h[i] = keccak256(abi.encode(seeds[i]));
            if (bad == type(uint256).max && LibRhArcade.crashFor(seeds[i], guess, aliceId, next) < x(1)) bad = i;
        }
        assertTrue(bad != type(uint256).max, "with a known salt some seed busts alice in the first second");
        vm.startPrank(operator);
        rocket.rhRocketCommit(h);
        if (bad > 0) rocket.rhRocketDiscard(bad);
        vm.stopPrank();

        // alice's client picks its own salt; for this test, one under which that seed does not bust early
        bytes32 salt;
        for (uint256 i; i < 1000; ++i) {
            salt = keccak256(abi.encode("alice's random bytes", i));
            if (LibRhArcade.crashFor(seeds[bad], salt, aliceId, next) >= x(2)) break;
        }
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhArcadeEvents.RhRocketLaunched(next, aliceId, DAY0, T0, T0 + 1 hours, bad, h[bad], salt);
        vm.prank(alice);
        uint256 id = rocket.rhRocketLaunch(salt);
        assertEq(views.rhRocketFlight(id).playerSalt, salt);
        vm.warp(block.timestamp + 1);
        cashOut(alice); // 1.06x
        vm.prank(operator);
        rocket.rhRocketReveal(id, seeds[bad]);
        RhFlightView memory f = views.rhRocketFlight(id);
        assertEq(f.status, RH_FLIGHT_WON, "the pre-arranged bust missed: the salt moved the crash");
        (uint256 crash,) = views.rhRocketCrashFor(seeds[bad], salt, aliceId, id);
        assertEq(f.crashX, crash, "anyone checks the reveal with the salt");
    }

    // ------------------------------------------------------------------
    // security #8: Rocket Run pauses while the operator is behind
    // ------------------------------------------------------------------

    function test_LaunchesPauseWhileARevealIsOverdueAndResumeWhenTheOperatorCatchesUp() public {
        (uint256 a, bytes32 seedA) = launchWithCrash(alice, aliceId, 2e18, 3e18);
        commitSeed(keccak256("bob"));
        commitSeed(keccak256("carol"));
        // within 66 s + 120 s the operator may still be on its way
        vm.warp(T0 + 186);
        (uint256 oldest, uint256 overdueAt, bool paused) = views.rhRocketBacklog();
        assertEq(oldest, a);
        assertEq(overdueAt, T0 + 186);
        assertFalse(paused);
        vm.prank(bob);
        uint256 b = rocket.rhRocketLaunch(SALT);
        // a second later the reveal is overdue: every launch is refused
        vm.warp(T0 + 187);
        (,, paused) = views.rhRocketBacklog();
        assertTrue(paused);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhRocketOperatorBehind.selector, a, T0 + 186));
        rocket.rhRocketLaunch(SALT);
        // the operator catches up: the oldest open flight is now bob's, not overdue yet
        reveal(a, seedA);
        (oldest,,) = views.rhRocketBacklog();
        assertEq(oldest, b);
        vm.prank(carol);
        rocket.rhRocketLaunch(SALT);
    }

    /// @dev A withheld reveal still counts for the player: once the deadline passes anyone claims it, and the
    ///      claim unpauses Rocket Run too.
    function test_AClaimAfterTheDeadlineAlsoUnpauses() public {
        (uint256 a,) = launchWithCrash(alice, aliceId, 2e18, 3e18);
        vm.warp(T0 + 10);
        cashOut(alice);
        commitSeed(keccak256("bob"));
        vm.warp(T0 + 1 hours + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhRocketOperatorBehind.selector, a, T0 + 186));
        rocket.rhRocketLaunch(SALT);
        rocket.rhRocketClaim(a);
        assertEq(views.rhRocketFlight(a).status, RH_FLIGHT_WON, "the cash-out wins: the operator withheld");
        vm.prank(bob);
        rocket.rhRocketLaunch(SALT);
        (uint256 oldest,,) = views.rhRocketBacklog();
        assertEq(oldest, a + 1);
    }
}
