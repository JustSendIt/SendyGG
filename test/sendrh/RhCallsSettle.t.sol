// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Vm} from "forge-std/Vm.sol";
import "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";
import {MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";
import {RhCallsFixture, RhCallsMockSquadsFacet} from "./RhCallsFixture.sol";

/// @dev A token that can wipe a balance: stands in for whatever empties a pool.
contract RhCallsDrainToken {
    string public constant name = "Drain";
    string public constant symbol = "DRN";
    uint8 public constant decimals = 18;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(uint256 supply) {
        balanceOf[msg.sender] = supply;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function drain(address who) external {
        balanceOf[who] = 0;
    }
}

/// @dev Observations (C3), the TWAP entry, lazy settlement of the X ladder
///      and the hold bonus (C4), manipulation, depth, dead and rugged pools,
///      the crew, the budgets and the daily judgement (C2).
contract RhCallsSettleTest is RhCallsFixture {
    uint256 internal P; // MEME's price in WETH, UQ112x112

    function setUp() public {
        setUpCalls();
        _warmUp(pair); // observations 0..4, T0 .. T0 + 60 min
        P = _spot(pair);
    }

    // ------------------------------------------------------------------
    // observations
    // ------------------------------------------------------------------

    function test_ObservationsKeepCumulativesAveragesAndTheHour() public {
        RhObservationView memory o0 = views.rhObservation(address(pair), 0);
        assertEq(o0.timestamp, T0);
        assertEq(o0.interval, 0);
        assertEq(o0.average, 0);
        assertEq(o0.flags, LibRhCalls.OBS_FIRST | LibRhCalls.OBS_CARRIED_K, "minted in that second");

        RhObservationView memory o1 = views.rhObservation(address(pair), 1);
        assertEq(o1.interval, 15 minutes);
        assertEq(o1.average, P);
        assertEq(o1.credited, 0, "no observation an hour back yet");
        assertEq(o1.flags, LibRhCalls.OBS_NO_HOUR);
        assertEq(o1.rootK, 1e22, "sqrt(10e18 * 10e24)");
        assertEq(o1.poolValue, 0, "k at the start of the interval was not known");

        RhObservationView memory o4 = views.rhObservation(address(pair), 4);
        assertEq(o4.timestamp, T0 + 1 hours);
        assertEq(o4.average, P);
        assertEq(o4.credited, P, "min(interval, hour) of a flat price");
        assertTrue(o4.creditable);
        assertEq(o4.flags, LibRhCalls.OBS_CREDITABLE);
        assertApproxEqRel(o4.poolValue, 20 ether, 1e9, "2 x the WETH side");
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(o4.price0Cumulative, ((uint256(r1) << 112) / r0) * 1 hours);
        assertEq(o4.price1Cumulative, ((uint256(r0) << 112) / r1) * 1 hours);

        RhPairView memory info = views.rhPairInfo(address(pair));
        assertEq(info.count, 5);
        assertEq(info.oldestSeq, 0);
        assertEq(info.nextObserveAt, T0 + 75 minutes);
        assertEq(info.latest.seq, 4);
        assertEq(views.rhObservation(address(pair), 5).timestamp, 0, "not recorded yet");

        vm.warp(T0 + 75 minutes - 1);
        vm.expectRevert(abi.encodeWithSelector(RhCallsTooSoon.selector, address(pair), T0 + 75 minutes));
        settle.rhObserve(address(pair));
    }

    function test_AnyoneObservesAndBatchesSkipWhatIsTooSoon() public {
        vm.warp(T0 + 75 minutes);
        vm.prank(stranger);
        assertTrue(settle.rhObserve(address(pair)), "no account and no tip needed");
        (, MockV2Pair p2) = _newToken("T2");
        address[] memory list = new address[](2);
        list[0] = address(pair);
        list[1] = address(p2);
        vm.prank(stranger);
        assertEq(settle.rhObserveMany(list), 1, "the pair was just observed; the new one is registered and observed");
        assertEq(views.rhPairInfo(address(p2)).count, 1);
        assertEq(views.rhPairInfo(address(pair)).count, 6);

        address[] memory many = new address[](33);
        vm.expectRevert(abi.encodeWithSelector(RhCallsTooMany.selector, 33, 32));
        settle.rhObserveMany(many);
    }

    function test_LongGapsAndSpikesAreNotCredited() public {
        vm.warp(T0 + 1 hours + 2 hours + 1);
        settle.rhObserve(address(pair));
        RhObservationView memory g = _last(pair);
        assertEq(g.interval, 2 hours + 1);
        assertTrue(g.flags & LibRhCalls.OBS_GAP_TOO_LONG != 0);
        assertFalse(g.creditable, "an unobserved gap is never back-paid");
        _tick();
        assertTrue(_last(pair).creditable, "the next 15 minutes are");

        // ten times the price in one step: the interval runs above 3x the hour
        _ticks(4);
        _scale(10, 1);
        _tick();
        RhObservationView memory s = _last(pair);
        assertTrue(s.flags & LibRhCalls.OBS_SPIKE != 0);
        assertFalse(s.creditable);
        assertEq(s.credited, (3 * 15 minutes * P + 15 minutes * _spot(pair)) / 1 hours, "the hour average");
    }

    function test_ATradeInTheObservingSecondMovesNothing() public {
        vm.warp(T0 + 75 minutes);
        _approveTrader();
        vm.prank(trader);
        uint256 got = pair.swapExactIn(address(weth), 90 ether, 0, trader); // ~100x the price
        settle.rhObserve(address(pair));
        RhObservationView memory o = _last(pair);
        assertEq(o.average, P, "same-second trades add no time to the cumulative");
        assertTrue(o.flags & LibRhCalls.OBS_CARRIED_K != 0, "and the reserves of that second are not trusted");
        assertEq(o.rootK, 1e22, "k carried from the last observation");
        vm.prank(trader);
        pair.swapExactIn(address(meme), got, 0, trader);
    }

    // ------------------------------------------------------------------
    // the entry
    // ------------------------------------------------------------------

    function test_TheEntryIsTheAverageOverTheFifteenMinutesAfterTheCall() public {
        vm.warp(T0 + 65 minutes);
        _call(alice); // the pair was observed 5 minutes ago: no new observation
        uint256 p1 = _spot(pair);
        vm.warp(T0 + 70 minutes);
        _scale(2, 1);
        uint256 p2 = _spot(pair);
        vm.warp(T0 + 75 minutes);
        settle.rhObserve(address(pair)); // only 10 minutes after the call
        assertEq(settle.rhSettleCall(1), 0);
        assertFalse(views.rhCallInfo(1).entryFixed, "the window closes at the first observation 15 minutes on");

        vm.warp(T0 + 90 minutes);
        settle.rhObserve(address(pair));
        uint256 entry = (5 minutes * p1 + 20 minutes * p2) / 25 minutes;
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallEntry(1, 0, entry, T0 + 90 minutes, false);
        assertEq(settle.rhSettleCall(1), 0, "nothing after the entry yet");
        RhCallView memory v = views.rhCallInfo(1);
        assertTrue(v.entryFixed);
        assertEq(v.entry, entry);
        assertEq(v.entryAt, T0 + 90 minutes);
        assertEq(v.peak, entry);
        assertEq(v.lastPrice, entry);
        assertEq(v.nowX, 0);
        assertEq(v.peakX, 0);
        assertEq(v.grade, bytes1("E"));
        assertEq(v.pendingSteps, 0);
    }

    function test_AnEntryTheRingDroppedIsTheHigherOfItsAverages() public {
        _call(alice); // T0 + 60 min, anchored at observation 5
        _tick(); // 5 closes the window, but nobody settles
        _scale(2, 1);
        _ticks(97); // 103 observations: the ring keeps 7 .. 102, and 5 is gone
        assertEq(views.rhPairInfo(address(pair)).oldestSeq, 7);
        RhObservationView memory o7 = views.rhObservation(address(pair), 7);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallEntry(1, 0, o7.average, o7.timestamp, true);
        assertEq(settle.rhSettleCall(1), 95);
        RhCallView memory v = views.rhCallInfo(1);
        assertEq(v.entry, o7.average, "waiting never lowers an entry");
        assertEq(v.entry, _spot(pair));
        assertEq(v.awardedX, 0);
        assertEq(v.holdX, 0);
    }

    // ------------------------------------------------------------------
    // the X ladder
    // ------------------------------------------------------------------

    function test_TheLadderPaysEachNewWholeXOnceWhenSustained() public {
        _call(alice);
        _tick(); // entry P
        _scale(3, 1);
        _ticks(4); // the hour average climbs 1.5P, 2P, 2.5P, 3P
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallRung(1, 1, 170);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallRung(1, 2, 187);
        assertEq(settle.rhSettleCall(1), 4);
        RhCallView memory v = views.rhCallInfo(1);
        assertEq(v.entry, P);
        assertEq(v.awardedX, 2);
        assertEq(v.ladderPaid, 357, "170 + 187");
        assertTrue(acct.rhCallsTestRefSpent(LibRhCalls.ref(LibRhCalls.TAG_CALLX, 1, 1)));
        assertTrue(acct.rhCallsTestRefSpent(LibRhCalls.ref(LibRhCalls.TAG_CALLX, 1, 2)));
        assertFalse(acct.rhCallsTestRefSpent(LibRhCalls.ref(LibRhCalls.TAG_CALLX, 1, 3)));
        assertEq(v.peak, _spot(pair));
        assertEq(v.grade, bytes1("C"), "peak 2x");
        _checkHold(1, 100);
        assertEq(_points(aliceId), 120 + 357 + v.holdPaid);
        assertEq(v.pointsPaid, 120 + 357 + v.holdPaid);

        // back down and up again: rungs already paid never pay twice
        _scale(1, 3);
        _ticks(4);
        settle.rhSettleCall(1);
        assertEq(views.rhCallInfo(1).awardedX, 2);
        _scale(5, 1);
        _ticks(5);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallRung(1, 3, 204);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallRung(1, 4, 221);
        settle.rhSettleCall(1);
        assertEq(views.rhCallInfo(1).awardedX, 4);
        assertEq(views.rhCallInfo(1).ladderPaid, 357 + 204 + 221);
    }

    function test_AFifteenMinuteSpikePaysNoRung() public {
        _call(alice);
        _tick();
        _scale(3, 1);
        _tick(); // one interval at 3x
        _scale(1, 3);
        _ticks(5);
        settle.rhSettleCall(1);
        RhCallView memory v = views.rhCallInfo(1);
        assertEq(v.awardedX, 0, "a level must hold across two observations and the hour");
        assertEq(v.ladderPaid, 0);
        assertEq(v.peak, views.rhObservation(address(pair), 6).average, "the peak is the raw interval average");
    }

    function test_AOneBlockPumpDoesNotPay() public {
        _call(alice);
        _ticks(4); // entry P, then a flat hour
        _approveTrader();
        uint256 t = block.timestamp + GAP;
        vm.warp(t - 1);
        vm.prank(trader);
        uint256 got = pair.swapExactIn(address(weth), 90 ether, 0, trader); // ~100x for one second
        assertGt(_spot(pair), 90 * P);
        vm.warp(t);
        settle.rhObserve(address(pair));
        vm.prank(trader);
        pair.swapExactIn(address(meme), got, 0, trader); // and back, in the same second
        _ticks(6);
        settle.rhSettleCall(1);
        RhCallView memory v = views.rhCallInfo(1);
        assertEq(v.awardedX, 0, "no rung");
        assertEq(v.ladderPaid, 0);
        assertEq(v.holdPaid, 0, "nothing owed worth paying");
        assertEq(_points(aliceId), 120, "only the opening award");
        assertLt(v.peak, (P * 12) / 10, "one second weighs 1/900 of the interval");
    }

    function test_TheDepthCapLimitsRungsAndHold() public {
        settle.rhCallsSetFloors(0.74 ether, 0.037 ether, 1 ether); // one X per WETH of pool
        TestMemeToken t2 = new TestMemeToken("Thin", "THN", 18, 1e40, address(this));
        MockV2Pair p2 = _newPool(t2, 0.5 ether, 500_000 ether); // a 1-WETH pool
        vm.warp(block.timestamp + 1);
        _warmUp(p2);
        _call(alice, address(t2), address(p2));
        _tick(p2); // entry
        uint256 entry = _spot(p2);
        // a real buy (k stays put): ~4.2x the price, so ~2 WETH of pool
        t2.transfer(trader, 1e30);
        vm.startPrank(trader);
        weth.approve(address(p2), type(uint256).max);
        p2.swapExactIn(address(weth), 0.525 ether, 0, trader);
        vm.stopPrank();
        assertGt(_spot(p2), 4 * entry);
        for (uint256 i; i < 6; ++i) _tick(p2);
        settle.rhSettleCall(1);
        RhCallView memory v = views.rhCallInfo(1);
        assertGe(v.peakX, 3e18, "the price ran past 3x");
        assertEq(v.awardedX, 2, "but the pool could only have paid 2x");
        assertEq(views.rhObservation(address(p2), views.rhPairInfo(address(p2)).count - 1).poolValue / 1 ether, 2);
        _checkHoldOn(p2, 1, 100);
    }

    // ------------------------------------------------------------------
    // the hold bonus
    // ------------------------------------------------------------------

    function test_TheHoldBonusFollowsTheSitesCurve() public {
        _call(alice);
        _tick();
        for (uint256 i; i < 3; ++i) {
            _scale(2, 1); // 2P, 4P, 8P: never a spike
            _tick();
        }
        _ticks(16);
        settle.rhSettleCall(1);
        RhCallView memory v = views.rhCallInfo(1);
        assertGt(v.holdPaid, 200, "holding in profit is the main event");
        assertEq(v.awardedX, 7, "8x the entry, sustained");
        _checkHold(1, 100);
        assertEq(_points(aliceId), v.pointsPaid);
        assertEq(v.pointsPaid, 120 + v.ladderPaid + v.holdPaid, "at 1x the stack pays the base");
    }

    function test_AnIntervalCreditsAtMostHalfAnHour() public {
        _call(alice);
        _tick();
        _scale(2, 1);
        _ticks(5); // a full hour at 2P: the credited price is 2P
        settle.rhSettleCall(1);
        uint256 before = views.rhCallInfo(1).holdX;
        _tick();
        settle.rhSettleCall(1);
        uint256 quarter = views.rhCallInfo(1).holdX - before;
        assertApproxEqAbs(quarter, 0.25e18, 1e6, "15 minutes at 1x");
        vm.warp(block.timestamp + 1 hours);
        settle.rhObserve(address(pair));
        settle.rhSettleCall(1);
        uint256 half = views.rhCallInfo(1).holdX - before - quarter;
        assertApproxEqAbs(half, 0.5e18, 1e6, "an hour credits 30 minutes (HOLD_DT_CAP_H)");
    }

    function test_FundedSendersInProfitRaiseTheCallersHold() public {
        (TestMemeToken t2, MockV2Pair p2) = _newToken("TWIN"); // the same pool, no Senders
        vm.warp(block.timestamp + 1);
        settle.rhObserve(address(p2));
        for (uint256 i; i < 4; ++i) _tick2(p2);
        _call(alice);
        _call(alice, address(t2), address(p2));
        uint256 daveId = acct.rhCallsTestOpen(dave);
        uint256 erinId = acct.rhCallsTestOpen(makeAddr("erin"));
        // crew seats need a holding worth the crew minimum (0.0074 WETH, the site's $20): 10,000 MEME is 0.01 WETH
        meme.transfer(bob, 9_000 ether);
        meme.transfer(carol, 10_000 ether);
        meme.transfer(dave, 10_000 ether);
        _hop(bob, 1);
        _hop(carol, 1);
        _hop(dave, 1);
        vm.prank(makeAddr("erin"));
        hops.rhHop(1); // holds nothing: not crew
        assertTrue(views.rhHopInfo(1, daveId).funded);
        assertFalse(views.rhHopInfo(1, erinId).funded);
        _tick2(p2);
        for (uint256 i; i < 3; ++i) {
            _scale(pair, 2, 1);
            _scale(p2, 2, 1);
            _tick2(p2);
        }
        for (uint256 i; i < 8; ++i) _tick2(p2);
        settle.rhSettleCall(1);
        settle.rhSettleCall(2);
        RhCallView memory crewed = views.rhCallInfo(1);
        RhCallView memory alone = views.rhCallInfo(2);
        assertEq(crewed.holdX, alone.holdX, "the integral is the same");
        assertGt(crewed.holdPaid, alone.holdPaid, "three funded Senders in profit: 1.3x");
        _checkHold(1, 130);
        _checkHoldOn(p2, 2, 100);
    }

    function _tick2(MockV2Pair p2) internal {
        vm.warp(block.timestamp + GAP);
        settle.rhObserve(address(pair));
        settle.rhObserve(address(p2));
    }

    // ------------------------------------------------------------------
    // budgets
    // ------------------------------------------------------------------

    function test_BudgetsCapEveryPayoutAndTheWholeCall() public {
        acct.rhCallsTestSetArcadeBoost(aliceId, 100_000, uint64(T0 + 365 days)); // a 1,000x stack
        _call(alice);
        assertEq(_points(aliceId), 1200, "the opening award stops at 10x its base");
        _tick();
        for (uint256 i; i < 3; ++i) {
            _scale(2, 1);
            _tick();
        }
        vm.recordLogs();
        for (uint256 round; round < 6; ++round) {
            _ticks(8);
            settle.rhSettleCall(1);
        }
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 rungs;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != diamond) continue;
            if (logs[i].topics[0] == IRhCallsEvents.RhCallRung.selector) {
                assertLe(abi.decode(logs[i].data, (uint256)), 73_762, "a tenth of the budget per payout");
                ++rungs;
            } else if (logs[i].topics[0] == IRhCallsEvents.RhCallHold.selector) {
                (, uint256 paid) = abi.decode(logs[i].data, (uint256, uint256));
                assertLe(paid, 73_762);
            }
        }
        RhCallView memory v = views.rhCallInfo(1);
        assertGt(rungs, 3);
        assertLe(v.ladderPaid, 221_288, "the ladder's 30% slice");
        assertEq(v.pointsPaid, 737_627, "one call is worth at most Level 70");
        assertEq(_points(aliceId), 737_627);
        // spent: holding still advances, nothing more is paid, nothing retries forever
        uint256 paidBefore = v.holdPaid;
        _ticks(4);
        settle.rhSettleCall(1);
        assertGt(views.rhCallInfo(1).holdPaid, paidBefore);
        assertEq(_points(aliceId), 737_627);
    }

    // ------------------------------------------------------------------
    // rugged and dead
    // ------------------------------------------------------------------

    function test_ARugMarksTheCallOnceAndCutsTheDailyLimitByTwo() public {
        _call(alice);
        _tick();
        pair.removeLiquidity(pair.balanceOf(address(this)), address(this)); // the liquidity is pulled
        vm.warp(block.timestamp + GAP);
        vm.expectEmit(true, true, false, false, diamond);
        emit IRhCallsEvents.RhCallPairRugReading(address(pair), 6, 0);
        settle.rhObserve(address(pair));
        assertEq(views.rhPairInfo(address(pair)).lastRugAt, block.timestamp);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallRugged(1, aliceId, 3);
        settle.rhSettleCall(1);
        assertTrue(views.rhCallInfo(1).rugged);
        assertEq(views.rhCallAllowance(aliceId).earned, 3);
        _tick();
        settle.rhSettleCall(1);
        assertEq(views.rhCallAllowance(aliceId).earned, 3, "once");

        // liquidity back: a new call is not rugged by the old reading
        _approveTrader();
        vm.startPrank(trader);
        (uint256 rw, uint256 rt) = _reserves(pair);
        uint256 scale = 10 ether / (rw == 0 ? 1 : rw);
        (uint256 a0, uint256 a1) = pair.token0() == address(weth) ? (rw * scale, rt * scale) : (rt * scale, rw * scale);
        pair.addLiquidity(a0, a1, trader);
        vm.stopPrank();
        _ticks(5);
        _call(bob);
        _ticks(2);
        settle.rhSettleCall(2);
        assertFalse(views.rhCallInfo(2).rugged);
        assertEq(views.rhCallAllowance(bobId).earned, 5);
    }

    function test_LiquidityAddedToAThinPoolIsNoRug() public {
        TestMemeToken t2 = new TestMemeToken("New", "NEW", 18, 1e40, address(this));
        MockV2Pair p2 = _newPool(t2, 0.01 ether, 10_000 ether); // a 0.02-WETH pool: under the rug floor
        vm.warp(block.timestamp + 1);
        settle.rhObserve(address(p2));
        _tick(p2);
        uint256 thinAt = block.timestamp;
        assertEq(views.rhPairInfo(address(p2)).lastRugAt, thinAt, "a genuinely thin pool reads as rugged");
        // the launch: real liquidity, then a call
        weth.approve(address(p2), 10 ether);
        t2.approve(address(p2), 10_000_000 ether);
        (uint256 a0, uint256 a1) =
            p2.token0() == address(weth) ? (uint256(10 ether), uint256(10_000_000 ether)) : (uint256(10_000_000 ether), uint256(10 ether));
        p2.addLiquidity(a0, a1, address(this));
        vm.warp(block.timestamp + 1);
        _call(alice, address(t2), address(p2));
        _tick(p2);
        _tick(p2);
        assertEq(views.rhPairInfo(address(p2)).lastRugAt, thinAt, "the deeper pool is read as it stands");
        RhObservationView memory first = views.rhObservation(address(p2), 2);
        assertLt(first.poolValue, 0.74 ether, "the interval across the deposit is not credited");
        settle.rhSettleCall(1);
        assertFalse(views.rhCallInfo(1).rugged);
        assertEq(views.rhCallAllowance(aliceId).earned, 5);
    }

    function test_AnEmptyPoolIsDeadUntilItHoldsAgain() public {
        RhCallsDrainToken d = new RhCallsDrainToken(1e40);
        acct.rhCallsTestList(address(d), true);
        MockV2Pair dp = MockV2Pair(factory.createPair(address(d), address(weth)));
        weth.approve(address(dp), 10 ether);
        d.approve(address(dp), 10_000_000 ether);
        (uint256 a0, uint256 a1) =
            dp.token0() == address(weth) ? (uint256(10 ether), uint256(10_000_000 ether)) : (uint256(10_000_000 ether), uint256(10 ether));
        dp.addLiquidity(a0, a1, address(this));

        // alice's UTC day (T0 is 08:00): a call at T0 + 1 h (judged then), then one on the drain token 13 hours on
        _call(alice);
        vm.warp(T0 + 14 hours);
        _call(alice, address(d), address(dp));
        uint256 id = 2;
        vm.warp(T0 + 15 hours);
        d.drain(address(dp));
        dp.sync();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallPairDead(address(dp), true);
        assertFalse(settle.rhObserve(address(dp)), "nothing to observe");
        assertTrue(views.rhPairInfo(address(dp)).dead);
        assertTrue(views.rhCallInfo(id).dead);

        // a dead call matures at once: the next day's judgement takes it though it is 11 hours old
        vm.warp(T0 + 1 hours + 1 days);
        (TestMemeToken t3, MockV2Pair p3) = _newToken("T3");
        _call(alice, address(t3), address(p3));
        assertTrue(views.rhCallInfo(id).scored);
        assertTrue(views.rhCallInfo(1).scored);

        d.transfer(address(dp), 10_000_000 ether);
        dp.sync();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallPairDead(address(dp), false);
        assertTrue(settle.rhObserve(address(dp)));
        assertFalse(views.rhCallInfo(id).dead);
    }

    // ------------------------------------------------------------------
    // settlement itself
    // ------------------------------------------------------------------

    function test_SettlementSkipsWhatTheRingDroppedAndIsPermissionless() public {
        _call(alice);
        _tick();
        vm.prank(stranger);
        assertEq(settle.rhSettleCall(1), 0, "fixes the entry");
        assertEq(views.rhCallInfo(1).entryAt, T0 + 75 minutes);
        _ticks(100); // observations 6 .. 105; the ring keeps 10 .. 105
        assertEq(views.rhCallInfo(1).pendingSteps, 96);
        vm.expectEmit(true, false, false, false, diamond);
        emit IRhCallsEvents.RhCallSettled(1, 10, 106, 0, 0, 0, 0);
        vm.prank(stranger);
        assertEq(settle.rhSettleCall(1), 96, "observations 6 .. 9 are gone: never back-paid");
        assertEq(views.rhCallInfo(1).pendingSteps, 0);
        assertEq(settle.rhSettleCall(1), 0, "idempotent");
        vm.expectRevert(abi.encodeWithSelector(RhCallsUnknownCall.selector, 9));
        settle.rhSettleCall(9);
    }

    function test_ASquadCallPaysItsLadderAndHoldToTheSquad() public {
        cutSquads();
        RhCallsMockSquadsFacet sq = RhCallsMockSquadsFacet(diamond);
        sq.rhCallsTestSetMember(7, aliceId, true);
        vm.prank(alice);
        calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        _tick();
        for (uint256 i; i < 3; ++i) {
            _scale(2, 1);
            _tick();
        }
        _ticks(6);
        settle.rhSettleCall(1);
        RhCallView memory v = views.rhCallInfo(1);
        (uint256 xp,) = sq.rhCallsTestSquadXp(7);
        assertGt(v.ladderPaid, 0);
        assertGt(v.holdPaid, 0);
        assertEq(xp, v.pointsPaid, "every credit went to the squad");
        assertEq(xp, 120 + v.ladderPaid + v.holdPaid, "flat: no personal stack");
        assertEq(_points(aliceId), 0);
    }

    // ------------------------------------------------------------------
    // the daily judgement (C2)
    // ------------------------------------------------------------------

    function test_AWinnerRaisesTheLimitADudLowersItOnceADay() public {
        acct.rhCallsTestSetEarned(aliceId, 3);
        acct.rhCallsTestSetEarned(bobId, 3);
        (TestMemeToken t2, MockV2Pair p2) = _newToken("T2");
        (TestMemeToken t3, MockV2Pair p3) = _newToken("T3");
        (TestMemeToken t4, MockV2Pair p4) = _newToken("T4");
        vm.warp(block.timestamp + 1);
        settle.rhObserve(address(p2));
        _call(alice); // a winner
        _call(bob, address(t2), address(p2)); // a dud
        vm.warp(block.timestamp + GAP);
        settle.rhObserve(address(p2));
        settle.rhObserve(address(pair));
        _scale(3, 1);
        _ticks(5);
        settle.rhSettleCall(1);
        settle.rhSettleCall(2);
        assertGe(views.rhCallInfo(1).peak, 2 * views.rhCallInfo(1).entry, "peaked at 1x or more");

        vm.warp(views.rhCallInfo(1).createdAt + 1 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallLimitJudged(aliceId, 4, true);
        _call(alice, address(t3), address(p3));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallLimitJudged(bobId, 2, false);
        _call(bob, address(t3), address(p3));
        assertTrue(views.rhCallInfo(1).scored);
        assertTrue(views.rhCallInfo(2).scored);

        // judged at most once a day
        vm.recordLogs();
        vm.warp(block.timestamp + 23 hours);
        _call(bob, address(t4), address(p4));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].topics[0] != IRhCallsEvents.RhCallLimitJudged.selector);
        }
        assertEq(views.rhCallAllowance(bobId).earned, 2);
    }

    function test_AnUnsettledWinnerIsJudgedOnItsLastSettlement() public {
        acct.rhCallsTestSetEarned(aliceId, 3);
        (TestMemeToken t2, MockV2Pair p2) = _newToken("T2");
        _call(alice);
        _tick();
        _scale(3, 1);
        _ticks(5); // a winner on the chain, but nobody settles it
        vm.warp(T0 + 1 hours + 1 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallLimitJudged(aliceId, 2, false);
        _call(alice, address(t2), address(p2));
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function _approveTrader() internal {
        vm.startPrank(trader);
        weth.approve(address(pair), type(uint256).max);
        meme.approve(address(pair), type(uint256).max);
        vm.stopPrank();
    }

    function _seqAt(MockV2Pair p, uint256 t) internal view returns (uint256) {
        RhPairView memory info = views.rhPairInfo(address(p));
        for (uint256 s = info.oldestSeq; s < info.count; ++s) {
            if (views.rhObservation(address(p), s).timestamp == t) return s;
        }
        revert("no observation at that time");
    }

    function _checkHold(uint256 id, uint256 bonus100) internal view {
        _checkHoldOn(pair, id, bonus100);
    }

    /// @dev Replays the site's hold integral over the call's settled observations.
    function _checkHoldOn(MockV2Pair p, uint256 id, uint256 bonus100) internal view {
        RhCallView memory v = views.rhCallInfo(id);
        RhCallsConfigView memory c = views.rhCallsConfig();
        uint256 holdX;
        uint256 paid;
        uint256 from = _seqAt(p, v.entryAt) + 1;
        uint256 to = views.rhPairInfo(address(p)).count - v.pendingSteps;
        for (uint256 s = from; s < to; ++s) {
            RhObservationView memory o = views.rhObservation(address(p), s);
            if (!o.creditable || o.poolValue < c.minLiquidity) continue;
            holdX = refAccrue(holdX, o.credited, v.entry, o.poolValue / c.depthPerX, o.interval);
            uint256 owed = refOwed(holdX, bonus100);
            if (owed >= paid + 20) paid = owed;
        }
        assertEq(v.holdX, holdX, "hold integral");
        assertEq(v.holdPaid, paid, "hold paid");
    }
}
