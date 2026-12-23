// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrF4Fixture} from "./FrF4Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {StreamInit} from "../../contracts/frontier/init/StreamInit.sol";
import "../../contracts/frontier/libraries/LibFrStream.sol";

contract StreamTest is FrF4Fixture {
    bytes32 internal constant MODULE = "frontier.stream";
    uint256 internal constant YEAR = 365 days;

    function setUp() public {
        setUpF4();
        giveEth(owner, 1_000 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.stream");
    }

    function sync(uint256 id) internal {
        stream.streamSync(id);
    }

    function ids(uint256 a) internal pure returns (uint256[] memory r) {
        r = new uint256[](1);
        r[0] = a;
    }

    function ids(uint256 a, uint256 b) internal pure returns (uint256[] memory r) {
        r = new uint256[](2);
        r[0] = a;
        r[1] = b;
    }

    function claim(address who, uint256 id) internal returns (uint256) {
        vm.prank(who);
        return stream.streamClaim(ids(id));
    }

    /// @dev Funds `amount` and starts a period.
    function start(uint256 amount) internal returns (uint256 rate) {
        stream.streamFund(amount);
        rate = stream.streamNotify();
    }

    function power(uint256 amount, uint256 duration) internal pure returns (uint256) {
        return (amount * boostFor(duration)) / 10_000;
    }

    /// @dev The escrow holds what was promised, what streamed and is unclaimed,
    ///      and what waits for the next period; claims never exceed the stream.
    function assertBooks() internal view {
        StreamStats memory s = streamView.streamStats();
        assertEq(bal(esc(), ETH), s.pot + s.reserved + s.unscheduled, "escrow = pot + reserved + waiting");
        assertEq(s.totalFunded, s.totalStreamed + s.pot + s.unscheduled, "funded = streamed + promised + waiting");
        assertLe(s.totalClaimed, s.totalStreamed);
    }

    function claimIfAny(address who) internal {
        if (streamView.streamEarned(who) == 0) return;
        uint256[] memory mine = streamView.streamPositionsOf(who);
        vm.prank(who);
        stream.streamClaim(mine);
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsSevenDayPeriods() public view {
        StreamConfig memory c = streamView.streamConfig();
        assertEq(c.minNotifyAmount, 1 ether);
        assertEq(c.notifyCooldown, 24 hours);
        assertEq(c.minDuration, 1 days);
        assertEq(c.maxDuration, 90 days);
        assertEq(c.defaultDuration, 7 days);
        assertEq(c.maxBatch, 100);
        assertEq(c.escrow, esc());
        StreamStats memory s = streamView.streamStats();
        assertEq(s.rewardsDuration, 7 days);
        assertEq(s.rewardRate, 0);
        assertEq(s.periodFinish, 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        StreamInit again = new StreamInit();
        vm.expectRevert(StreamAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(StreamInit.initStream, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initStream();
    }

    // ------------------------------------------------------------------
    // funding and periods
    // ------------------------------------------------------------------

    function test_FundingAndStartingAPeriod() public {
        vm.deal(carol, 3 ether);
        vm.prank(carol);
        stream.streamFund{value: 3 ether}(2 ether);
        assertEq(bal(carol, ETH), 1 ether, "unused value stays in carol's ledger");
        assertEq(streamView.streamStats().unscheduled, 2 ether);
        vm.prank(carol);
        uint256 rate = stream.streamNotify(); // anyone may
        assertEq(rate, uint256(2 ether) / 7 days);
        StreamStats memory s = streamView.streamStats();
        assertEq(s.rewardRate, rate);
        assertEq(s.periodFinish, block.timestamp + 7 days);
        assertEq(s.lastNotify, block.timestamp);
        assertEq(s.nextNotifyAt, block.timestamp + 1 days);
        assertEq(s.pot, 2 ether);
        assertEq(s.unscheduled, 0);
        assertEq(s.totalFunded, 2 ether);
        assertBooks();
    }

    function test_NotifyNeedsOneFreshEthAndADayBetweenPeriods() public {
        stream.streamFund(0.5 ether);
        vm.expectRevert(abi.encodeWithSelector(StreamNotifyTooSmall.selector, 0.5 ether, 1 ether));
        stream.streamNotify();
        stream.streamFund(0.5 ether);
        stream.streamNotify();
        stream.streamFund(5 ether);
        vm.expectRevert(abi.encodeWithSelector(StreamNotifyCooldown.selector, block.timestamp + 1 days));
        stream.streamNotify();
        vm.warp(block.timestamp + 1 days);
        stream.streamNotify();
        vm.expectRevert(StreamZeroAmount.selector);
        stream.streamFund(0);
    }

    function test_ARenotifySpreadsTheRestOfThePeriodWithTheNewEth() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        sync(a);
        start(7 ether); // 1 ETH a day
        vm.warp(block.timestamp + 1 days);
        stream.streamFund(6 ether);
        uint256 rate = stream.streamNotify();
        // 6 ETH left of the old period + 6 new, over a fresh 7 days
        assertApproxEqAbs(rate, uint256(12 ether) / 7 days, 1e6);
        assertEq(streamView.streamStats().periodFinish, block.timestamp + 7 days);
        assertApproxEqAbs(streamView.streamEarned(alice), 1 ether, 1e9);
        assertBooks();
    }

    function test_DonationsToTheEscrowJoinTheNextPeriod() public {
        giveEth(bob, 2 ether);
        vm.prank(bob);
        ledger.transfer(esc(), ETH, 2 ether);
        assertEq(streamView.streamStats().unscheduled, 2 ether);
        uint256 rate = stream.streamNotify();
        assertEq(rate, uint256(2 ether) / 7 days);
    }

    // ------------------------------------------------------------------
    // accrual and its anti-gaming rules
    // ------------------------------------------------------------------

    function test_APositionOpenedThisBlockCountsForNothing() public {
        start(7 ether);
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        (uint256 p,) = streamView.streamPowerOf(alice);
        assertEq(p, 0, "a position opened this very second counts from the next one");
        sync(a);
        assertEq(streamView.streamPosition(a).weight, 0);
        vm.expectRevert(StreamNothingToClaim.selector);
        claim(alice, a);
        vm.warp(block.timestamp + 1);
        (p,) = streamView.streamPowerOf(alice);
        assertEq(p, power(100_000 ether, YEAR));
        assertFalse(streamView.streamIsSynced(alice));
        assertFalse(streamView.streamPosition(a).synced);
    }

    function test_PositionsEarnInProportionToTheirWeight() public {
        uint256 a = lockAs(alice, 200_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));
        assertTrue(streamView.streamIsSynced(alice));
        uint256 pa = power(200_000 ether, YEAR);
        uint256 pb = power(100_000 ether, YEAR);
        StreamPositionView memory va = streamView.streamPosition(a);
        assertTrue(va.exists);
        assertEq(va.owner, alice);
        assertEq(va.claimer, alice);
        assertEq(va.weight, pa);
        assertEq(va.until, stakeView.stakePosition(a).lockEnd);
        assertTrue(va.synced);
        uint256 rate = start(7 ether);
        assertEq(streamView.streamPosition(a).flowPerSecond, (rate * pa) / (pa + pb));
        StreamAccountView memory acc = streamView.streamAccountOf(alice);
        assertEq(acc.positions, 1);
        assertEq(acc.counted, pa);
        assertEq(acc.livePower, pa);
        assertTrue(acc.synced);
        assertEq(streamView.streamPositionsOf(alice), ids(a));

        vm.warp(block.timestamp + 1 days);
        uint256 dayOut = rate * 1 days;
        assertApproxEqAbs(streamView.streamEarned(alice), (dayOut * pa) / (pa + pb), 1e6);
        assertApproxEqAbs(streamView.streamEarned(bob), (dayOut * pb) / (pa + pb), 1e6);

        uint256 before = bal(alice, ETH);
        uint256 due = streamView.streamEarned(alice);
        uint256 paid = claim(alice, a);
        assertEq(paid, due);
        assertEq(bal(alice, ETH), before + paid);
        assertEq(streamView.streamEarned(alice), 0);
        assertBooks();
    }

    function test_SyncingIsNeverRetroactive() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 c = lockAs(carol, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        sync(a);
        start(7 ether);
        vm.warp(block.timestamp + 2 days);
        assertEq(streamView.streamEarned(carol), 0, "unsynced earns nothing");
        assertFalse(streamView.streamIsSynced(carol));
        vm.prank(bob);
        stream.streamSync(c); // anyone may sync any position
        assertEq(streamView.streamEarned(carol), 0, "from now on only");
        vm.expectRevert(StreamNothingToClaim.selector);
        claim(carol, c); // same block: nothing has streamed to it yet
        vm.warp(block.timestamp + 1 days);
        uint256 rate = streamView.streamStats().rewardRate;
        assertApproxEqAbs(streamView.streamEarned(carol), (rate * 1 days) / 2, 1e6);
        assertApproxEqAbs(streamView.streamEarned(alice), rate * 2 days + (rate * 1 days) / 2, 1e6);
        assertBooks();
    }

    function test_ACountLeavesByItselfAtItsLockEnd() public {
        stream.streamSetDuration(30 days);
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, 10 days);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));
        uint256 rate = start(30 ether);
        uint256 t0 = block.timestamp;
        uint256 bobEnd = stakeView.stakePosition(b).lockEnd;
        uint256 pa = power(100_000 ether, YEAR);
        uint256 pb = power(100_000 ether, 10 days);

        vm.warp(t0 + 20 days); // nobody touched the stream
        uint256 bobDue = (rate * (bobEnd - t0) * pb) / (pa + pb);
        assertApproxEqAbs(streamView.streamEarned(bob), bobDue, 1e7, "bob stopped at his lock end");
        uint256 aliceDue = (rate * (bobEnd - t0) * pa) / (pa + pb) + rate * (t0 + 20 days - bobEnd);
        assertApproxEqAbs(streamView.streamEarned(alice), aliceDue, 1e7, "alice took it all after");
        assertEq(streamView.streamPosition(b).weight, 0);
        assertEq(streamView.streamStats().totalCounted, pa);
        assertApproxEqAbs(claim(bob, b), bobDue, 1e7);
        assertBooks();
    }

    function test_AnIdleStretchStaysInThePotForTheNextPeriod() public {
        start(7 ether);
        vm.warp(block.timestamp + 2 days); // nothing counted
        StreamStats memory s = streamView.streamStats();
        assertEq(s.pot, 7 ether, "nothing streamed to nobody");
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        sync(a);
        stream.streamFund(1 ether);
        uint256 rate = stream.streamNotify();
        assertEq(rate, uint256(8 ether) / 7 days, "the idle ETH is spread again");
        vm.warp(block.timestamp + 7 days);
        assertApproxEqAbs(streamView.streamEarned(alice), 8 ether, 1e9);
        claim(alice, a);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // a position is counted once, however it moves
    // ------------------------------------------------------------------

    function test_WhatAPositionEarnedTravelsWithItAndIsCountedOnce() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));
        start(7 ether);
        vm.warp(block.timestamp + 1 days);
        uint256 accrued = streamView.streamPosition(a).earned;
        vm.prank(alice);
        ledger.transfer(carol, stakeId(a), 1); // sold the position
        sync(a); // anyone may: the count stays one count
        assertEq(streamView.streamStats().totalCounted, 2 * power(100_000 ether, YEAR));
        assertEq(streamView.streamPosition(a).claimer, carol);
        vm.expectRevert(abi.encodeWithSelector(StreamNotClaimer.selector, a, alice));
        claim(alice, a);
        assertEq(claim(carol, a), accrued, "what it earned went with it, like its staking reward");
        assertEq(streamView.streamEarned(alice), 0);
        assertBooks();
    }

    function test_AClosedPositionsShareGoesBackToEveryoneElse() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));
        start(7 ether);
        vm.warp(block.timestamp + 1 days);
        uint256 left = streamView.streamPosition(a).earned;
        assertGt(left, 0);
        vm.prank(alice);
        stakeExit.stakeEarlyWithdraw(a); // closed without claiming the stream
        sync(a); // anyone may: its count leaves and its unclaimed share is recycled
        StreamPositionView memory v = streamView.streamPosition(a);
        assertFalse(v.exists);
        assertEq(v.weight, 0);
        assertEq(v.earned, 0);
        assertEq(streamView.streamStats().totalRecycled, left);
        assertEq(streamView.streamStats().totalCounted, power(100_000 ether, YEAR));
        vm.warp(block.timestamp + 7 days);
        uint256 got = claim(bob, b);
        assertApproxEqAbs(got, 7 ether - left, 1e9, "the period paid bob his share");
        assertApproxEqAbs(streamView.streamStats().pot, left, 1e9, "the recycled share waits in the pot");
        stream.streamFund(1 ether);
        stream.streamNotify(); // the next period spreads it with the fresh ETH
        vm.warp(block.timestamp + 7 days);
        got += claim(bob, b);
        assertApproxEqAbs(got, 8 ether, 1e9, "bob, the only one left, gets everything, the recycled share included");
        assertBooks();
    }

    function test_PositionsInTheShrineAreClaimedByTheirDepositor() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        sync(a);
        vm.prank(alice);
        shrine.restakingDeposit(a);
        assertEq(stakeView.stakeVotingPower(alice), 0);
        sync(a);
        StreamPositionView memory v = streamView.streamPosition(a);
        assertEq(v.weight, power(100_000 ether, YEAR), "a stay in the shrine changes nothing in the count");
        assertEq(v.owner, shrineView.restakingConfig().escrow);
        assertEq(v.claimer, alice);
        assertEq(streamView.streamPositionsOf(alice), ids(a));
        start(7 ether);
        vm.warp(block.timestamp + 1 days);
        assertApproxEqAbs(streamView.streamEarned(alice), 1 ether, 1e9);
        assertApproxEqAbs(claim(alice, a), 1 ether, 1e9);
        // withdrawn from the shrine, it is alice's to claim on the ledger
        vm.prank(alice);
        shrine.restakingWithdraw(a);
        vm.warp(block.timestamp + 1 days);
        assertApproxEqAbs(claim(alice, a), 1 ether, 1e9);
        assertBooks();
    }

    function test_BatchLimits() public {
        uint256[] memory many = new uint256[](101);
        vm.expectRevert(abi.encodeWithSelector(StreamBatchTooLarge.selector, 101, 100));
        stream.streamSyncMany(many);
        vm.expectRevert(abi.encodeWithSelector(StreamBatchTooLarge.selector, 101, 100));
        stream.streamClaim(many);
        stream.streamSyncMany(ids(0, 99)); // positions that never existed count for nothing
        assertEq(streamView.streamStats().totalCounted, 0);
        vm.expectRevert(abi.encodeWithSelector(StreamNotClaimer.selector, 99, alice));
        claim(alice, 99);
    }

    function test_PauseStopsFundingButNeverClaims() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        sync(a);
        start(7 ether);
        vm.warp(block.timestamp + 1 days);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        stream.streamFund(1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        stream.streamNotify();
        sync(a);
        assertGt(claim(alice, a), 0);
        assertBooks();
    }

    function test_CatchUpWalksALongBacklogOfLockEnds() public {
        stream.streamSetDuration(90 days);
        uint256[] memory all = new uint256[](10);
        for (uint256 i; i < 10; ++i) {
            all[i] = lockAs(address(uint160(5000 + i)), 1_000 ether, 8 days + i * 1 hours);
        }
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(all);
        start(9 ether);
        vm.warp(block.timestamp + 20 days);
        assertFalse(stream.streamCatchUp(3));
        assertTrue(stream.streamCatchUp(50));
        assertEq(streamView.streamStats().totalCounted, 0);
        uint256 rpt = streamView.streamRewardPerToken();
        assertGt(rpt, 0);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_TheDurationChangesOnlyBetweenPeriodsAndWithinBounds() public {
        stream.streamSetDuration(1 days);
        stream.streamSetDuration(90 days);
        vm.expectRevert(abi.encodeWithSelector(StreamDurationOutOfRange.selector, 1 days - 1));
        stream.streamSetDuration(1 days - 1);
        vm.expectRevert(abi.encodeWithSelector(StreamDurationOutOfRange.selector, 90 days + 1));
        stream.streamSetDuration(90 days + 1);
        stream.streamSetDuration(3 days);
        start(3 ether);
        vm.expectRevert(abi.encodeWithSelector(StreamPeriodActive.selector, block.timestamp + 3 days));
        stream.streamSetDuration(5 days);
        vm.warp(block.timestamp + 3 days);
        stream.streamSetDuration(5 days);
        assertEq(streamView.streamStats().rewardsDuration, 5 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        stream.streamSetDuration(7 days);
    }

    function test_ValueIsConservedOverAMixedStory() public {
        uint256 a = lockAs(alice, 300_000 ether, 2 * YEAR);
        uint256 b = lockAs(bob, 100_000 ether, 20 days);
        uint256 c = lockAs(carol, 50_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));
        start(10 ether);
        for (uint256 i; i < 8; ++i) {
            vm.warp(block.timestamp + 3 days + 7);
            if (i == 1) sync(c);
            if (i % 2 == 0) claimIfAny(alice);
            if (i == 3) {
                stream.streamFund(4 ether);
                stream.streamNotify();
            }
            assertBooks();
        }
        vm.warp(block.timestamp + 30 days); // the period is over
        claimIfAny(bob);
        claimIfAny(carol);
        claimIfAny(alice);
        StreamStats memory s = streamView.streamStats();
        assertEq(s.totalFunded, 14 ether);
        assertLe(s.totalClaimed, s.totalStreamed);
        assertApproxEqAbs(s.totalClaimed, s.totalStreamed, 1e9, "only rounding dust is left unclaimed");
        assertBooks();
    }
}
