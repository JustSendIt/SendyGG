// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./RhPointsFixture.sol";
import {RhStanding, RhWeekView, RhStackView} from "../../contracts/sendrh/RhPointsViewFacet.sol";

/// @dev The Biggest Sender weekly race (server.js:12853-12954) and the
///      all-time board (allTimeTop, server.js:13804-13814).
contract RhPointsBoardsTest is RhPointsFixture {
    uint256[] internal acct; // acct[i] is Send ID i + 1: lower is older

    function setUp() public {
        setUpPoints();
        for (uint256 i; i < 22; ++i) {
            (uint256 id,) = open(string(abi.encodePacked("player", vm.toString(i + 1))));
            acct.push(id);
            assertEq(id, i + 1);
        }
    }

    uint256 private nonce;

    /// @dev Base points into this week's race (call_x: uncapped, outside the social budget).
    function score(uint256 account, uint256 base) internal {
        pay(account, RH_CALL_X, base, r("race", ++nonce));
    }

    function _standing(RhStanding memory s, uint256 account, uint256 points, uint256 rank) internal pure {
        assertEq(s.account, account, "account");
        assertEq(s.score, points, "score");
        assertEq(s.rank, rank, "rank");
    }

    uint256 internal constant WEEK0_START = DAY0 * 1 days;
    uint256 internal constant WEEK0_END = WEEK0_START + 7 days;

    // ------------------------------------------------------------------
    // the weekly top ten
    // ------------------------------------------------------------------

    function test_TheRaceWeekIsTheIsoWeek() public view {
        (uint256 week, uint256 startsAt, uint256 endsAt) = views.rhRaceWeek();
        assertEq(week, WEEK0);
        assertEq(startsAt, WEEK0_START, "Monday 00:00 UTC");
        assertEq(endsAt, WEEK0_END);
    }

    function test_TheTopTenIsKeptOnEveryAward() public {
        for (uint256 i; i < 12; ++i) score(acct[i], 100 * (i + 1));
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        assertEq(v.standings.length, 10);
        for (uint256 i; i < 10; ++i) _standing(v.standings[i], acct[11 - i], 100 * (12 - i), i + 1);
        assertFalse(v.settled);
        // the oldest account climbs from outside to the top
        score(acct[0], 1_150);
        v = views.rhBiggestSender(WEEK0);
        _standing(v.standings[0], acct[0], 1_250, 1);
        _standing(v.standings[1], acct[11], 1_200, 2);
        _standing(v.standings[9], acct[3], 400, 10);
        assertEq(views.rhWeekScoreOf(WEEK0, acct[2]), 300, "the evicted one keeps its score");
        // and a later award brings it back in when it beats the last place
        score(acct[2], 101);
        v = views.rhBiggestSender(WEEK0);
        _standing(v.standings[9], acct[2], 401, 10);
    }

    function test_TiesGoToTheOlderAccountAndShareARank() public {
        score(acct[2], 500);
        score(acct[0], 500);
        score(acct[1], 400);
        score(acct[3], 500);
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        _standing(v.standings[0], acct[0], 500, 1);
        _standing(v.standings[1], acct[2], 500, 1);
        _standing(v.standings[2], acct[3], 500, 1);
        _standing(v.standings[3], acct[1], 400, 4);
    }

    function test_ATieAtTheEdgeGoesToTheOlderAccount() public {
        for (uint256 i; i < 9; ++i) score(acct[i], 1_000 + i);
        score(acct[10], 100); // the eleventh account takes the tenth place first
        score(acct[9], 100); // the tenth, older, ties it and takes the place
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        _standing(v.standings[9], acct[9], 100, 10);
        for (uint256 i; i < 10; ++i) assertTrue(v.standings[i].account != acct[10]);
    }

    function test_TheRaceRanksBasePointsNotBoostedPay() public {
        t.rhPointsTestLiveCommunity(acct[0], true);
        assertEq(pay(acct[0], RH_POST, 75, r("p", 1)), 750);
        score(acct[1], 100);
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        _standing(v.standings[0], acct[1], 100, 1);
        _standing(v.standings[1], acct[0], 75, 2);
        RhStanding[] memory top = views.rhAllTimeTop();
        _standing(top[0], acct[0], 750, 1);
        _standing(top[1], acct[1], 100, 2);
    }

    function test_ZeroRowsCountButXpAndDecayDoNot() public {
        t.rhPointsTestLiveCommunity(acct[0], true);
        pay(acct[0], RH_COMMUNITY_FOUNDER, 15_000, r("f", 1)); // fills the social budget
        assertEq(pay(acct[0], RH_POST, 75, r("p", 1)), 0);
        assertEq(views.rhWeekScoreOf(WEEK0, acct[0]), 15_075, "the squeezed post still counts at its base");
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        _standing(v.standings[0], acct[0], 15_075, 1);
        pay(acct[1], RH_COMMXP, 50_000, r("cx", 1));
        assertEq(views.rhWeekScoreOf(WEEK0, acct[1]), 0);
        assertEq(views.rhBiggestSender(WEEK0).standings.length, 1);
    }

    // ------------------------------------------------------------------
    // settling a week
    // ------------------------------------------------------------------

    function _eleven() internal {
        uint256[11] memory pts11 = [uint256(1_000), 900, 900, 800, 700, 600, 500, 400, 300, 200, 200];
        for (uint256 i; i < 11; ++i) score(acct[i], pts11[i]);
    }

    function test_SettlingAWeekPaysTheLadderByRank() public {
        _eleven();
        vm.warp(WEEK0_END + 1 hours);
        uint256 until = WEEK0_END + 7 days;
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[0], 1, 1_000, 500, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[1], 2, 900, 450, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekPrize(WEEK0, acct[2], 2, 900, 450, until, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhWeekSettled(WEEK0, 10, until);
        vm.prank(stranger); // anyone may settle a finished week
        assertEq(pts.rhSettleWeek(WEEK0), 10);

        // WEEK_PRIZES = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.75, 1.5, 1.25], tied ranks sharing a rung
        uint256[10] memory prize = [uint256(500), 450, 450, 350, 300, 250, 200, 175, 150, 125];
        for (uint256 i; i < 10; ++i) {
            RhStackView memory s = views.rhBoostStack(acct[i]);
            assertEq(s.weekly100, prize[i]);
            assertEq(s.weeklyUntil, until);
            assertEq(s.weeklyWeek, WEEK0);
        }
        assertEq(views.rhBoostStack(acct[10]).weekly100, 100, "the tie at the edge went to the older account");

        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        assertTrue(v.settled);
        assertEq(v.settledAt, WEEK0_END + 1 hours);
        assertEq(v.until, until);
        for (uint256 i; i < 10; ++i) assertEq(v.standings[i].boost100, prize[i]);
        RhWeekView memory last = views.rhLastBiggestSender();
        assertEq(last.week, WEEK0);
        assertEq(last.standings.length, 10);

        // the prize adds to the stack: 5× → +4
        assertEq(pay(acct[0], RH_POST, 75, r("p", 1)), 375);
        // and never to the race: the new week counts the base
        assertEq(views.rhWeekScoreOf(WEEK0 + 1, acct[0]), 75);
        // it runs out with the week it covers
        vm.warp(until);
        assertEq(views.rhBoostStack(acct[0]).total100, 100);
        assertEq(pay(acct[0], RH_POST, 75, r("p", 2)), 75);
    }

    function test_SettleRefusals() public {
        score(acct[0], 100);
        vm.expectRevert(abi.encodeWithSelector(RhWeekNotOver.selector, WEEK0, WEEK0_END));
        pts.rhSettleWeek(WEEK0);
        vm.warp(WEEK0_END);
        vm.expectRevert(abi.encodeWithSelector(RhWeekNotOpen.selector, WEEK0 - 1, WEEK0));
        pts.rhSettleWeek(WEEK0 - 1);
        assertEq(pts.rhSettleWeek(WEEK0), 1);
        vm.expectRevert(abi.encodeWithSelector(RhWeekAlreadySettled.selector, WEEK0));
        pts.rhSettleWeek(WEEK0);
        assertEq(views.rhLastBiggestSender().week, WEEK0);
        assertEq(views.rhBiggestSender(WEEK0 + 5).standings.length, 0);
    }

    function test_AnEmptyWeekSettlesWithNoWinners() public {
        vm.warp(WEEK0_END + 7 days);
        assertEq(pts.rhSettleWeek(WEEK0 + 1), 0);
        assertTrue(views.rhBiggestSender(WEEK0 + 1).settled);
    }

    function test_AWeekSettlesOnlyDuringTheWeekAfter() public {
        score(acct[0], 100);
        // the last second of the following week still settles, and the prize runs to its end
        vm.warp(WEEK0_END + 7 days - 1);
        assertEq(views.rhBiggestSender(WEEK0).settleClosesAt, WEEK0_END + 7 days);
        pts.rhSettleWeek(WEEK0);
        assertEq(views.rhBoostStack(acct[0]).weeklyUntil, WEEK0_END + 7 days);
    }

    function test_AWeekNeverPaysAfterTheWeekAfter() public {
        score(acct[0], 100);
        // a second past the following week the window is shut: no retroactive prize, as on the site
        vm.warp(WEEK0_END + 7 days);
        vm.expectRevert(abi.encodeWithSelector(RhWeekSettleClosed.selector, WEEK0, WEEK0_END + 7 days));
        pts.rhSettleWeek(WEEK0);
        vm.warp(WEEK0_END + 15 days); // two weeks late, in WEEK0 + 3
        vm.expectRevert(abi.encodeWithSelector(RhWeekSettleClosed.selector, WEEK0, WEEK0_END + 7 days));
        pts.rhSettleWeek(WEEK0);
        assertEq(views.rhBoostStack(acct[0]).weeklyUntil, 0, "never paid");
    }

    function test_EachWeekPaysInTurnAndANewerPrizeReplacesTheOlder() public {
        score(acct[0], 1_000);
        score(acct[2], 500);
        vm.warp(WEEK0_END + 1 hours);
        pts.rhSettleWeek(WEEK0);
        assertEq(views.rhBoostStack(acct[0]).weekly100, 500);
        assertEq(views.rhBoostStack(acct[0]).weeklyUntil, WEEK0_END + 7 days);
        score(acct[1], 1_000);
        score(acct[0], 500);
        vm.warp(WEEK0_END + 7 days + 1 hours);
        pts.rhSettleWeek(WEEK0 + 1);
        RhStackView memory s = views.rhBoostStack(acct[0]);
        assertEq(s.weekly100, 450, "the newer week's prize replaces the older");
        assertEq(s.weeklyWeek, WEEK0 + 1);
        assertEq(s.weeklyUntil, WEEK0_END + 14 days);
        assertEq(views.rhLastBiggestSender().week, WEEK0 + 1);
    }

    function test_TheWeekBoardStopsAtTheWeeksEnd() public {
        score(acct[0], 100);
        vm.warp(WEEK0_END);
        score(acct[1], 500);
        RhWeekView memory v = views.rhBiggestSender(WEEK0);
        assertEq(v.standings.length, 1);
        _standing(v.standings[0], acct[0], 100, 1);
        _standing(views.rhBiggestSender(WEEK0 + 1).standings[0], acct[1], 500, 1);
    }

    // ------------------------------------------------------------------
    // the all-time board
    // ------------------------------------------------------------------

    function test_TheAllTimeTopTwenty() public {
        for (uint256 i; i < 22; ++i) score(acct[i], 1_000 + 10 * i);
        RhStanding[] memory top = views.rhAllTimeTop();
        assertEq(top.length, 20);
        for (uint256 i; i < 20; ++i) {
            _standing(top[i], acct[21 - i], 1_000 + 10 * (21 - i), i + 1);
            assertEq(top[i].level, views.rhLevelForXp(top[i].score));
        }
        assertEq(views.rhAllTimePlace(acct[0]), 0);
        assertEq(views.rhAllTimePlace(acct[1]), 0);
        assertEq(views.rhAllTimePlace(acct[21]), 1);
        // a tie with the leader goes to the older account
        score(acct[0], 210);
        top = views.rhAllTimeTop();
        _standing(top[0], acct[0], 1_210, 1);
        _standing(top[1], acct[21], 1_210, 1);
        assertEq(views.rhAllTimePlace(acct[2]), 0, "the last place was evicted");
    }

    /// @dev Send Power above the 73,762 event cap, in pieces.
    function give(uint256 account, uint256 amount) internal {
        while (amount > 0) {
            uint256 piece = amount > 50_000 ? 50_000 : amount;
            score(account, piece);
            amount -= piece;
        }
    }

    function test_DecayMovesAnAccountDownTheBoard() public {
        give(acct[0], 200_000);
        give(acct[1], 150_000);
        uint256 a1 = acct[1];
        address a1w = makeAddr("player2");
        for (uint256 d; d <= 18; ++d) {
            warpDay(d, 12 hours);
            vm.prank(a1w);
            pts.rhCheckIn();
        }
        // not settled yet: the view nets out the decay owed and already ranks them truly
        RhStanding[] memory top = views.rhAllTimeTop();
        _standing(top[0], a1, 151_140, 1);
        _standing(top[1], acct[0], 147_043, 2);
        assertEq(views.rhAllTimePlace(acct[0]), 1, "stored order before the settle");
        pts.rhSettleDecay(acct[0]);
        assertEq(views.rhAllTimePlace(acct[0]), 2);
        assertEq(views.rhAllTimePlace(a1), 1);
    }

    function test_AnOutsiderPassingADecayedMemberIsSettledIn() public {
        for (uint256 i; i < 20; ++i) score(acct[i], 11_000 + 1_000 * i);
        score(acct[20], 10_000);
        assertEq(views.rhAllTimePlace(acct[20]), 0);
        // eight days later everyone on the board has decayed; acct[20] checked in daily
        address w = makeAddr("player21");
        for (uint256 d; d <= 8; ++d) {
            warpDay(d, 12 hours);
            vm.prank(w);
            pts.rhCheckIn();
        }
        pts.rhSettleDecay(acct[0]);
        assertLt(t.rhPointsTestStored(acct[0]), t.rhPointsTestStored(acct[20]));
        assertEq(views.rhAllTimePlace(acct[0]), 20, "a decayed member stays until someone passes it");
        pts.rhSettleDecay(acct[20]);
        assertEq(views.rhAllTimePlace(acct[20]), 20);
        assertEq(views.rhAllTimePlace(acct[0]), 0);
    }
}
