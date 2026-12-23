// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./RhPointsFixture.sol";
import {RhWeekView, RhStackView} from "../../contracts/sendrh/RhPointsViewFacet.sol";

/**
 * @dev Regression for the security review's weeks finding (#6): any old
 *      week could be settled at any time, and its prize then ran to the end
 *      of the current week, so a race won long ago could be cashed in as a
 *      boost whenever it suited (retro-pay). The site settles only the week
 *      just ended; now a week settles only during the week after it.
 */
contract RhPointsRegressionTest is RhPointsFixture {
    uint256 internal constant WEEK0_END = DAY0 * 1 days + 7 days;
    uint256 internal a;
    uint256 internal b;

    function setUp() public {
        setUpPoints();
        (a,) = open("winner");
        (b,) = open("runner-up");
    }

    function test_AnOldWeeksPrizeCanNeverBeCashedInLater() public {
        pay(a, RH_CALL_X, 1_000, r("race", 1));
        pay(b, RH_CALL_X, 500, r("race", 2));
        // nobody settles WEEK0 in its week; a month on, its winner tries to start the 5x now
        vm.warp(WEEK0_END + 30 days);
        vm.expectRevert(abi.encodeWithSelector(RhWeekSettleClosed.selector, WEEK0, WEEK0_END + 7 days));
        pts.rhSettleWeek(WEEK0);
        RhStackView memory s = views.rhBoostStack(a);
        assertEq(s.weeklyUntil, 0, "no retroactive prize");
        assertEq(s.total100, 100);
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        assertFalse(v.settled);
        assertEq(v.settleClosesAt, WEEK0_END + 7 days);
        // the standings are still there to read; only the prize is gone, as on the site
        assertEq(v.standings.length, 2);
        assertEq(v.standings[0].account, a);
    }

    function test_TheWeekJustEndedSettlesAndItsPrizeRunsOneWeek() public {
        pay(a, RH_CALL_X, 1_000, r("race", 1));
        vm.warp(WEEK0_END + 3 days);
        pts.rhSettleWeek(WEEK0);
        RhStackView memory s = views.rhBoostStack(a);
        assertEq(s.weekly100, 500);
        assertEq(s.weeklyUntil, WEEK0_END + 7 days, "max(end + 7 days, end of the current week)");
    }
}
