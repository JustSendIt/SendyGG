// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import "./RhPointsFixture.sol";
import {RhPointsView, RhDecayView} from "../../contracts/sendrh/RhPointsViewFacet.sol";

/// @dev Decay (server.js:21287-21472), applied lazily: the site's daily sweep
///      replayed for every UTC day since the account was last touched.
///      Reference numbers come from the site's rule run day by day.
contract RhPointsDecayTest is RhPointsFixture {
    uint256 internal alice;
    address internal aliceW;
    uint256 internal bob;
    address internal bobW;

    bytes32 internal constant DECAYED = keccak256("RhPointsDecayed(uint256,uint256,bytes32,uint256,uint256,uint256)");

    function setUp() public {
        setUpPoints();
        (alice, aliceW) = open("alice");
        (bob, bobW) = open("bob");
    }

    uint256 private nonce;

    /// @dev Pays `amount` of uncapped, non-social Send Power (call_x) in pieces under the event cap.
    function fund(uint256 account, uint256 amount) internal {
        while (amount > 0) {
            uint256 piece = amount > 50_000 ? 50_000 : amount;
            assertEq(pay(account, RH_CALL_X, piece, r("fund", ++nonce)), piece);
            amount -= piece;
        }
    }

    function streakOf(uint256 account) internal view returns (uint256) {
        return t.rhPointsTestPresence(account).streak;
    }

    // ------------------------------------------------------------------
    // the daily percentages
    // ------------------------------------------------------------------

    function test_IdleDaysDecayAtTheSitesPercentages() public {
        fund(alice, 100_000);
        warpDay(12, 1 hours);
        vm.recordLogs();
        assertEq(pts.rhSettleDecay(alice), 12_276);
        assertEq(stored(alice), 87_724);
        // two days of grace, then 0.4 %, 0.6 %, … of the balance as it stands each day
        uint256[10] memory drains = [uint256(400), 597, 792, 982, 1_166, 1_344, 1_515, 1_677, 1_830, 1_973];
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 n;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != DECAYED) continue;
            uint256 d = uint256(logs[i].topics[2]);
            assertEq(d, DAY0 + 3 + n, "days 3 to 12");
            assertEq(uint256(logs[i].topics[1]), alice);
            assertEq(logs[i].topics[3], LibRhPoints.ref(RH_DECAY, alice, d), "ref decay:<account>:<day>");
            (uint256 amount, uint256 pct10, uint256 streak) = abi.decode(logs[i].data, (uint256, uint256, uint256));
            assertEq(amount, drains[n]);
            assertEq(pct10, 4 + 2 * n);
            assertEq(streak, 3 + n);
            ++n;
        }
        assertEq(n, 10);
        RhPresence memory p = t.rhPointsTestPresence(alice);
        assertEq(p.decayDay, DAY0 + 12);
        assertEq(p.streak, 12);
        // settled for today: a second call takes nothing
        assertEq(pts.rhSettleDecay(alice), 0);
    }

    function test_TheFirstChargedDayCarriesTheSitesRef() public {
        fund(alice, 100_000);
        warpDay(3, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsDecayed(alice, DAY0 + 3, LibRhPoints.ref(RH_DECAY, alice, DAY0 + 3), 400, 4, 3);
        vm.prank(stranger); // anyone may settle
        pts.rhSettleDecay(alice);
        assertEq(views.rhPointRef(RH_DECAY, alice, DAY0 + 3), LibRhPoints.ref(RH_DECAY, alice, DAY0 + 3));
    }

    function test_SettlingLazilyEqualsSettlingDaily() public {
        fund(alice, 100_000);
        fund(bob, 100_000);
        for (uint256 d = 1; d <= 60; ++d) {
            warpDay(d, 7 hours);
            pts.rhSettleDecay(alice);
        }
        pts.rhSettleDecay(bob); // sixty days at once
        assertEq(stored(alice), 13_331);
        assertEq(stored(bob), 13_331);
        assertEq(streakOf(alice), 60);
        assertEq(streakOf(bob), 60);
    }

    function test_TheChargeIsCappedAtFourPercentADay() public {
        t.rhPointsTestSetReadOnly(alice, RH_PERMANENT_FOR_TEST);
        fund(alice, 1);
        t.rhPointsTestSetPoints(alice, 100_000_000);
        warpDay(25, 0);
        vm.recordLogs();
        pts.rhSettleDecay(alice);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 last;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] != DECAYED) continue;
            (, uint256 pct10,) = abi.decode(logs[i].data, (uint256, uint256, uint256));
            assertLe(pct10, 40);
            last = pct10;
        }
        assertEq(last, 40, "4 % away + 1 % read-only, capped at 4 %");
    }

    // ------------------------------------------------------------------
    // the floor
    // ------------------------------------------------------------------

    function test_TheFloorIsNeverCrossed() public {
        fund(alice, 5_100);
        fund(bob, 5_000);
        warpDay(6, 0);
        pts.rhSettleDecay(alice);
        assertEq(stored(alice), 5_000, "20, 30, 40, then the last 10 down to the floor");
        assertEq(streakOf(alice), 6);
        warpDay(100, 0);
        pts.rhSettleDecay(alice);
        pts.rhSettleDecay(bob);
        assertEq(stored(alice), 5_000);
        assertEq(stored(bob), 5_000, "5,000 is never touched");
        assertEq(streakOf(alice), 0, "at the floor the streak clears every day");
        assertEq(streakOf(bob), 0);
        assertEq(t.rhPointsTestPresence(bob).decayDay, DAY0 + 100);
    }

    function test_ALongAbsenceStopsAtTheFloor() public {
        fund(alice, 1_000_000);
        warpDay(400, 0);
        vm.recordLogs();
        assertEq(pts.rhSettleDecay(alice), 995_000);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 n;
        for (uint256 i; i < logs.length; ++i) if (logs[i].topics[0] == DECAYED) ++n;
        assertEq(n, 139, "days 3 to 141; the floor holds every day after");
        assertEq(stored(alice), 5_000);
        assertEq(t.rhPointsTestPresence(alice).decayDay, DAY0 + 400);
        assertEq(streakOf(alice), 0);
    }

    function test_ALongAbsenceSettlesAtMost366DaysACall() public {
        fund(alice, 1);
        t.rhPointsTestSetPoints(alice, 1e15);
        warpDay(500, 0);
        (uint256 previewed,, uint256 previewDrained, uint256 through) = _preview(alice);
        assertEq(through, DAY0 + 366);
        uint256 drained = pts.rhSettleDecay(alice);
        assertEq(drained, previewDrained);
        assertEq(stored(alice), previewed);
        assertEq(t.rhPointsTestPresence(alice).decayDay, DAY0 + 366);
        assertEq(streakOf(alice), 366);
        assertGt(stored(alice), RH_DECAY_FLOOR);
        // the next touch carries on from there
        pts.rhSettleDecay(alice);
        assertEq(t.rhPointsTestPresence(alice).decayDay, DAY0 + 500);
        assertEq(streakOf(alice), 500);
    }

    function _preview(uint256 account) internal view returns (uint256 points, uint256 streak, uint256 drained, uint256 through) {
        RhDecayView memory v = views.rhDecayForecast(account);
        return (v.points, v.streak, v.pending, v.settledThrough);
    }

    function test_PointsAreNeverNegative() public {
        fund(alice, 1);
        warpDay(30, 0);
        pts.rhSettleDecay(alice);
        assertEq(stored(alice), 1);
        assertEq(views.rhPointsOf(alice), 1);
    }

    // ------------------------------------------------------------------
    // showing up
    // ------------------------------------------------------------------

    function test_CheckingInHoldsTheStreakAtZero() public {
        fund(alice, 100_000);
        for (uint256 d; d <= 10; ++d) {
            warpDay(d, 12 hours);
            (bool checkedIn,,) = checkIn(aliceW);
            assertTrue(checkedIn);
        }
        assertEq(stored(alice), 100_660, "eleven check-ins, nothing taken");
        assertEq(streakOf(alice), 0);
        // then away: day 11 still sees day 10's tap, days 12 and 13 are grace, day 14 costs 0.4 %
        warpDay(14, 1 hours);
        assertEq(pts.rhSettleDecay(alice), 402);
        assertEq(stored(alice), 100_258);
        assertEq(streakOf(alice), 3);
        // one check-in resets it
        checkIn(aliceW);
        warpDay(15, 1 hours);
        pts.rhSettleDecay(alice);
        assertEq(streakOf(alice), 0);
        assertEq(stored(alice), 100_318);
    }

    function test_ARefusedTapCountsAsShowingUp() public {
        fund(alice, 100_000);
        fund(bob, 100_000);
        warpDay(0, 1 hours);
        checkIn(aliceW);
        checkIn(bobW);
        warpDay(0, 1 days - 10 minutes);
        (bool checkedIn,,) = checkIn(aliceW); // the same UTC day: refused, but the visit is stamped
        assertFalse(checkedIn);
        warpDay(4, 1 hours);
        pts.rhSettleDecay(alice);
        pts.rhSettleDecay(bob);
        assertEq(streakOf(alice), 2, "away since day 3 only");
        assertEq(stored(alice), 100_060);
        assertEq(streakOf(bob), 3);
        assertEq(stored(bob), 100_060 - 400);
    }

    function test_TheSweepAllowsFifteenMinutesOfSlack() public {
        fund(alice, 100_000);
        fund(bob, 100_000);
        warpDay(0, 1 days - 20 minutes);
        checkIn(bobW); // 23:40
        warpDay(0, 1 days - 10 minutes);
        checkIn(aliceW); // 23:50
        warpDay(2, 1 hours);
        pts.rhSettleDecay(alice);
        pts.rhSettleDecay(bob);
        assertEq(streakOf(alice), 0, "24 h 10 min before day 2's sweep: still present");
        assertEq(streakOf(bob), 1, "24 h 20 min: away");
    }

    function test_ACheckInSqueezedToZeroStillCountsAsShowingUp() public {
        fund(alice, 100_000);
        t.rhPointsTestLiveCommunity(alice, true);
        for (uint256 d; d <= 5; ++d) {
            warpDay(d, 12 hours);
            pay(alice, RH_COMMUNITY_FOUNDER, 15_000, r("founder", d)); // fills the day's social budget
            (bool checkedIn, uint256 awarded,) = checkIn(aliceW);
            assertTrue(checkedIn);
            assertEq(awarded, 0, "the budget is full");
        }
        assertEq(streakOf(alice), 0, "the stamp, not the payout, is what decay reads");
    }

    // ------------------------------------------------------------------
    // read-only
    // ------------------------------------------------------------------

    uint64 internal constant RH_PERMANENT_FOR_TEST = 32_503_680_000;

    function test_ReadOnlyAddsOnePercent() public {
        t.rhPointsTestSetReadOnly(alice, RH_PERMANENT_FOR_TEST);
        fund(alice, 100_000); // the first touch sees the sanction
        warpDay(3, 0);
        pts.rhSettleDecay(alice);
        assertEq(stored(alice), 96_638, "1 %, 1 %, then 1.4 %");
    }

    function test_ReadOnlyIsChargedEvenWhileCheckingIn() public {
        t.rhPointsTestSetReadOnly(alice, RH_PERMANENT_FOR_TEST);
        checkIn(aliceW);
        fund(alice, 100_000);
        warpDay(1, 12 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsDecayed(alice, DAY0 + 1, LibRhPoints.ref(RH_DECAY, alice, DAY0 + 1), 1_000, 10, 0);
        checkIn(aliceW);
    }

    function test_ASanctionCountsFromTheSettleThatSawIt() public {
        fund(alice, 100_000);
        fund(bob, 100_000);
        // a moderator restricts both at day 2 noon, and settles bob's account straight after
        warpDay(2, 12 hours);
        t.rhPointsTestSetReadOnly(alice, RH_PERMANENT_FOR_TEST);
        t.rhPointsTestSetReadOnly(bob, RH_PERMANENT_FOR_TEST);
        pts.rhSettleDecay(bob);
        warpDay(5, 1 hours);
        pts.rhSettleDecay(alice);
        assertEq(stored(alice), 98_211, "the sanction's start is unknown: days 3 to 5 are charged as away only");
        warpDay(6, 1 hours);
        pts.rhSettleDecay(alice);
        assertEq(stored(alice), 96_247, "from the settle that saw it: 1 % away + 1 % read-only");
        pts.rhSettleDecay(bob);
        assertEq(stored(bob), 93_372, "seen on day 2: days 3 to 6 at 1.4, 1.6, 1.8 and 2 %");
    }

    function test_ALiftedSanctionStopsCosting() public {
        t.rhPointsTestSetReadOnly(alice, uint64((DAY0 + 2) * 1 days + 12 hours));
        fund(alice, 100_000);
        checkIn(aliceW);
        for (uint256 d = 1; d <= 4; ++d) {
            warpDay(d, 12 hours);
            checkIn(aliceW);
        }
        // days 1 and 2 at 1 % (read-only, present); from day 3 the sanction has ended
        assertEq(stored(alice), 100_060 - 1_000 + 60 - 991 + 60 + 60 + 60);
    }

    // ------------------------------------------------------------------
    // awards and decay
    // ------------------------------------------------------------------

    function test_AnAwardIsNeverChargedForTheDaysBeforeIt() public {
        fund(alice, 100_000);
        fund(bob, 100_000);
        warpDay(5, 12 hours);
        pts.rhSettleDecay(bob);
        // alice is touched first by the award itself: decay settles before it is credited
        fund(alice, 50_000);
        fund(bob, 50_000);
        assertEq(stored(alice), 148_211);
        assertEq(stored(bob), 148_211);
        assertEq(t.rhPointsTestPresence(alice).decayDay, DAY0 + 5);
    }

    function test_ThePointsViewIsNetOfDecayNotSettledYet() public {
        fund(alice, 100_000);
        warpDay(12, 1 hours);
        assertEq(stored(alice), 100_000);
        assertEq(views.rhPointsOf(alice), 87_724);
        RhPointsView memory v = views.rhPoints(alice);
        assertEq(v.points, 87_724);
        assertEq(v.stored, 100_000);
        assertEq(v.pendingDecay, 12_276);
        assertEq(v.level, views.rhLevelForXp(87_724));
    }

    function test_TheForecastIsTheNextSweep() public {
        fund(alice, 100_000);
        warpDay(4, 13 hours);
        pts.rhSettleDecay(alice);
        RhDecayView memory v = views.rhDecayForecast(alice);
        assertEq(v.points, 99_003);
        assertEq(v.pending, 0);
        assertFalse(v.showedUp);
        assertEq(v.streak, 5);
        assertEq(v.awayPct10, 8);
        assertEq(v.readOnlyPct10, 0);
        assertEq(v.pct10, 8);
        assertEq(v.drain, 792);
        assertFalse(v.protectedByFloor);
        assertEq(v.nextSweepAt, (DAY0 + 5) * 1 days);
        warpDay(5, 0);
        assertEq(pts.rhSettleDecay(alice), 792, "the forecast is the charge");

        // with days not settled yet, the forecast starts from them
        warpDay(7, 5 hours);
        v = views.rhDecayForecast(alice);
        assertEq(v.pending, 982 + 1_166);
        assertEq(v.points, 98_211 - 982 - 1_166);
        assertEq(v.settledThrough, DAY0 + 7);
        assertEq(v.streak, 8);
        assertEq(v.pct10, 14);

        // showing up holds the next sweep at zero
        checkIn(aliceW);
        v = views.rhDecayForecast(alice);
        assertTrue(v.showedUp);
        assertEq(v.streak, 0);
        assertEq(v.drain, 0);
    }

    function test_TheForecastProtectsTheFloor() public {
        fund(alice, 5_000);
        warpDay(30, 0);
        RhDecayView memory v = views.rhDecayForecast(alice);
        assertTrue(v.protectedByFloor);
        assertEq(v.drain, 0);
        assertEq(v.points, 5_000);
    }
}
