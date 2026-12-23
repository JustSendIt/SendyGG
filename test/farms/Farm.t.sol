// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FaBase} from "./FaBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {FarmInit} from "../../contracts/farms/init/FarmInit.sol";
import {
    ITgFarmEvents,
    FarmView,
    FarmStakeView,
    FarmConfig,
    FarmAlreadyInitialized,
    FarmZeroAmount,
    FarmStakeBelowMinimum,
    FarmInsufficientBalance,
    FarmNoSuchFarm,
    FarmInactive,
    FarmNotLp,
    FarmTooMany,
    FarmAllocationTooHigh,
    FarmNotifyTooSmall,
    FarmDurationOutOfRange,
    FarmNotifyCooldown,
    FarmRateTooHigh,
    FarmRewardTooHigh,
    FarmPeriodActive,
    FarmNothingToReclaim,
    FarmCatchUpNeeded
} from "../../contracts/farms/libraries/LibSendFarm.sol";

contract FarmTest is FaBase {
    uint256 internal constant RATE = 1e17; // 60,480 SEND over 7 days
    address internal treasury = makeAddr("treasury");
    uint256 internal f1;

    function setUp() public {
        setUpStaking();
        cutFarm();
        admin.adminSetTreasury(treasury);
        f1 = farmAdmin.farmAdd(lpId(1), 100);
    }

    function farmEscrow() internal pure returns (address) {
        return LibLedger.escrow("farms.farm");
    }

    function per(uint256 dt, uint256 total, uint256 w) internal pure returns (uint256) {
        return (w * ((dt * RATE * 1e18) / total)) / 1e18;
    }

    function assertSolvent() internal view {
        FarmConfig memory c = farmView.farmConfig();
        assertEq(bal(farmEscrow(), SEND), c.rewardReserve, "escrow SEND = reserve");
    }

    // ------------------------------------------------------------------
    // init, registry, access
    // ------------------------------------------------------------------

    function test_InitSetsTheSevenDayPeriod() public view {
        FarmConfig memory c = farmView.farmConfig();
        assertEq(c.rewardsDuration, 7 days);
        assertEq(c.minStake, 1000 ether);
        assertEq(c.minNotifyAmount, 10_000 ether);
        assertEq(c.maxRewardRate, 10 ether);
        assertEq(c.minRewardsDuration, 1 days);
        assertEq(c.maxRewardsDuration, 90 days);
        assertEq(c.notifyCooldown, 24 hours);
        assertEq(c.boostCeilingBps, 45000);
        assertEq(c.maxFarms, 50);
        assertEq(c.escrow, farmEscrow());
        assertEq(c.farmCount, 1);
        assertEq(c.totalAllocPoints, 100);
    }

    function test_InitRunsOnceAndOnlyThroughACut() public {
        FarmInit again = new FarmInit();
        vm.expectRevert(FarmAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(FarmInit.initFarm, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initFarm();
    }

    function test_FarmsAreLpIdsTheOwnerRegisters() public {
        vm.expectRevert(abi.encodeWithSelector(FarmNotLp.selector, SEND));
        farmAdmin.farmAdd(SEND, 1);
        vm.expectRevert(abi.encodeWithSelector(FarmAllocationTooHigh.selector, 1e30 + 1, 1e30));
        farmAdmin.farmAdd(lpId(1), 1e30 + 1);
        vm.expectRevert(abi.encodeWithSelector(FarmAllocationTooHigh.selector, 1e30 + 1, 1e30));
        farmAdmin.farmSetAllocation(f1, 1e30 + 1);
        vm.expectEmit(true, true, false, true, diamond);
        emit ITgFarmEvents.FarmAdded(2, lpId(1), 300);
        uint256 f2 = farmAdmin.farmAdd(lpId(1), 300); // the one SEND/ETH pool may back several farms
        assertEq(f2, 2);
        uint256[] memory ids = farmView.farmIdsOfLp(lpId(1));
        assertEq(ids.length, 2);
        assertEq(farmView.farmCount(), 2);
        assertEq(farmView.farmAt(1).id, 2);
        assertEq(farmView.farmList().length, 2);
        assertEq(farmView.farmInfo(1).shareBps, 2500);
        assertEq(farmView.farmInfo(2).shareBps, 7500);
        for (uint256 i = 3; i <= 50; ++i) {
            farmAdmin.farmAdd(lpId(i), 1);
        }
        vm.expectRevert(FarmTooMany.selector);
        farmAdmin.farmAdd(lpId(51), 1);
    }

    function test_AdminIsForTheOwner() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        farmAdmin.farmAdd(lpId(2), 1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        farmAdmin.farmSetAllocation(f1, 1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        farmAdmin.farmSetActive(f1, false);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        farmAdmin.farmNotifyReward(10_000 ether, 7 days);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        farmAdmin.farmSetRewardsDuration(1 days);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        farmAdmin.farmReclaim();
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(FarmNoSuchFarm.selector, 9));
        farmAdmin.farmSetAllocation(9, 1);
        vm.expectRevert(abi.encodeWithSelector(FarmNoSuchFarm.selector, 0));
        farmAdmin.farmSetActive(0, true);
    }

    // ------------------------------------------------------------------
    // funding
    // ------------------------------------------------------------------

    function test_NotifyStreamsTheBudgetEvenly() public {
        depositOwnerSend(60_480 ether);
        vm.expectEmit(false, false, false, true, diamond);
        emit ITgFarmEvents.FarmRewardAdded(60_480 ether, 7 days, RATE, block.timestamp + 7 days);
        farmAdmin.farmNotifyReward(60_480 ether, 7 days);
        FarmConfig memory c = farmView.farmConfig();
        assertEq(c.rewardRate, RATE);
        assertEq(c.periodFinish, block.timestamp + 7 days);
        assertEq(c.rewardReserve, 60_480 ether);
        assertEq(farmView.farmRewardForDuration(), 60_480 ether);
        assertSolvent();

        // a top-up a day later rolls the leftover into a new 7-day period
        vm.warp(block.timestamp + 1 days);
        fundFarms(60_480 ether, 7 days);
        assertEq(farmView.farmConfig().rewardRate, (60_480 ether + 6 days * RATE) / 7 days);
    }

    function test_NotifyRejectsBadInput() public {
        depositOwnerSend(1_000_000_000 ether);
        vm.expectRevert(abi.encodeWithSelector(FarmNotifyTooSmall.selector, 9990 ether, 10_000 ether));
        farmAdmin.farmNotifyReward(9990 ether, 7 days);
        vm.expectRevert(abi.encodeWithSelector(FarmDurationOutOfRange.selector, 1 days - 1));
        farmAdmin.farmNotifyReward(10_000 ether, 1 days - 1);
        vm.expectRevert(abi.encodeWithSelector(FarmDurationOutOfRange.selector, 91 days));
        farmAdmin.farmNotifyReward(10_000 ether, 91 days);
        vm.expectRevert(abi.encodeWithSelector(FarmDurationOutOfRange.selector, 8 days));
        farmAdmin.farmNotifyReward(10_000 ether, 8 days); // must match the set duration
        vm.expectRevert(abi.encodeWithSelector(FarmRateTooHigh.selector, 10_000_000 ether / uint256(7 days), 10 ether));
        farmAdmin.farmNotifyReward(10_000_000 ether, 7 days);
        farmAdmin.farmNotifyReward(10_000 ether, 7 days);
        vm.expectRevert(abi.encodeWithSelector(FarmNotifyCooldown.selector, block.timestamp + 24 hours));
        farmAdmin.farmNotifyReward(10_000 ether, 7 days);
        vm.expectRevert(abi.encodeWithSelector(FarmPeriodActive.selector, block.timestamp + 7 days));
        farmAdmin.farmSetRewardsDuration(30 days);
        vm.warp(block.timestamp + 7 days);
        vm.expectRevert(abi.encodeWithSelector(FarmDurationOutOfRange.selector, 0));
        farmAdmin.farmSetRewardsDuration(0);
        farmAdmin.farmSetRewardsDuration(30 days);
        assertEq(farmView.farmConfig().rewardsDuration, 30 days);
    }

    // ------------------------------------------------------------------
    // staking LP
    // ------------------------------------------------------------------

    function test_StakeEarnsTheStreamAtOneXWithoutALock() public {
        fundFarms(60_480 ether, 7 days);
        giveLp(alice, 1, 10_000 ether);
        vm.prank(alice);
        vm.expectEmit(true, true, false, true, diamond);
        emit ITgFarmEvents.FarmStaked(alice, f1, 10_000 ether, 10_000 ether);
        farm.farmStake(f1, 10_000 ether);
        assertEq(bal(farmEscrow(), lpId(1)), 10_000 ether);
        vm.warp(block.timestamp + 100);
        assertEq(farmView.farmPending(f1, alice), 10 ether);
        vm.prank(alice);
        assertEq(farm.farmClaim(f1), 10 ether);
        assertEq(bal(alice, SEND), 10 ether);
        FarmStakeView memory v = farmView.farmStakeOf(f1, alice);
        assertEq(v.staked, 10_000 ether);
        assertEq(v.effective, 10_000 ether);
        assertEq(v.boostBps, 10000);
        assertEq(v.pending, 0);
        assertSolvent();
    }

    function test_LocksBoostLpUpToFourAndAHalf() public {
        fundFarms(60_480 ether, 7 days);
        lockAs(alice, 10_000 ether, MAX_LOCK); // 4.0x
        stakeLp(alice, f1, 10_000 ether);
        stakeLp(bob, f1, 10_000 ether); // no lock: 1.0x
        assertEq(farmView.farmStakeOf(f1, alice).effective, 40_000 ether);
        vm.warp(block.timestamp + 1000);
        assertEq(farmView.farmPending(f1, alice), per(1000, 50_000 ether, 40_000 ether));
        assertEq(farmView.farmPending(f1, bob), per(1000, 50_000 ether, 10_000 ether));

        // a hero on top reaches the 4.5x ceiling
        mintTo(carol, heroLedgerId(1), 1);
        giveSend(carol, 10_000 ether);
        vm.prank(carol);
        stake.stakeLockWithHero(10_000 ether, MAX_LOCK, 1);
        stakeLp(carol, f1, 10_000 ether);
        assertEq(farmView.farmStakeOf(f1, carol).effective, 45_000 ether);
        assertEq(farmView.farmStakeOf(f1, carol).boostUntil, block.timestamp + MAX_LOCK);
    }

    function test_StakeRejectsBadInput() public {
        giveLp(alice, 1, 10_000 ether);
        vm.startPrank(alice);
        vm.expectRevert(FarmZeroAmount.selector);
        farm.farmStake(f1, 0);
        vm.expectRevert(abi.encodeWithSelector(FarmStakeBelowMinimum.selector, 990 ether, 1000 ether));
        farm.farmStake(f1, 990 ether);
        vm.expectRevert(abi.encodeWithSelector(FarmNoSuchFarm.selector, 2));
        farm.farmStake(2, 1000 ether);
        vm.stopPrank();
        farmAdmin.farmSetActive(f1, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FarmInactive.selector, f1));
        farm.farmStake(f1, 1000 ether);
    }

    function test_WithdrawExitAndEmergency() public {
        fundFarms(60_480 ether, 7 days);
        stakeLp(alice, f1, 10_000 ether);
        vm.warp(block.timestamp + 100);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(FarmInsufficientBalance.selector, 10_000 ether, 10_010 ether));
        farm.farmWithdraw(f1, 10_010 ether);
        vm.expectRevert(FarmZeroAmount.selector);
        farm.farmWithdraw(f1, 0);
        farm.farmWithdraw(f1, 4000 ether);
        assertEq(bal(alice, lpId(1)), 4000 ether);
        assertEq(farmView.farmPending(f1, alice), 10 ether, "reward stays claimable");
        vm.warp(block.timestamp + 100);
        assertEq(farm.farmExit(f1), 10 ether + per(100, 6000 ether, 6000 ether));
        assertEq(bal(alice, lpId(1)), 10_000 ether);
        assertEq(farmView.farmInfo(f1).stakerCount, 0);
        vm.stopPrank();

        stakeLp(bob, f1, 10_000 ether);
        vm.warp(block.timestamp + 100);
        vm.prank(bob);
        vm.expectEmit(true, true, false, true, diamond);
        emit ITgFarmEvents.FarmEmergencyWithdrawn(bob, f1, 10_000 ether, 10 ether);
        farm.farmEmergencyWithdraw(f1);
        assertEq(bal(bob, SEND), 0);
        assertEq(farmView.farmInfo(f1).forfeited, 10 ether);
        vm.prank(bob);
        vm.expectRevert(FarmZeroAmount.selector);
        farm.farmEmergencyWithdraw(f1);
        assertSolvent();
    }

    function test_PauseStopsStakingOnly() public {
        fundFarms(60_480 ether, 7 days);
        stakeLp(alice, f1, 10_000 ether);
        admin.adminSetPaused(FARM, true);
        giveLp(bob, 1, 1000 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, FARM));
        farm.farmStake(f1, 1000 ether);
        vm.warp(block.timestamp + 100);
        vm.startPrank(alice);
        assertEq(farm.farmClaim(f1), 10 ether);
        farm.farmWithdraw(f1, 5000 ether);
        farm.farmRefreshBoost(f1, alice);
        farm.farmEmergencyWithdraw(f1);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // the split
    // ------------------------------------------------------------------

    function test_AllocationSplitsTheStreamWithoutAGauge() public {
        uint256 f2 = farmAdmin.farmAdd(lpId(2), 300);
        fundFarms(60_480 ether, 7 days);
        stakeLp(alice, f1, 10_000 ether);
        stakeLp(bob, f2, 10_000 ether);
        vm.warp(block.timestamp + 1000);
        assertEq(farmView.farmPending(f1, alice), 25 ether);
        assertEq(farmView.farmPending(f2, bob), 75 ether);
        (uint256 bps, bool fromGauge) = farmView.farmShareAt(f2, block.timestamp);
        assertEq(bps, 7500);
        assertFalse(fromGauge);

        // re-weighting settles everyone at the old split first
        farmAdmin.farmSetAllocation(f2, 100);
        vm.warp(block.timestamp + 1000);
        assertEq(farmView.farmPending(f1, alice), 25 ether + 50 ether);
        assertEq(farmView.farmPending(f2, bob), 75 ether + 50 ether);

        // a closed farm drops out of the allocation
        farmAdmin.farmSetActive(f2, false);
        vm.warp(block.timestamp + 1000);
        assertEq(farmView.farmPending(f1, alice), 75 ether + 100 ether);
        assertEq(farmView.farmPending(f2, bob), 125 ether);
        farmAdmin.farmSetActive(f2, true);
        assertEq(farmView.farmConfig().totalAllocPoints, 200);
    }

    /// @dev Regression for the original `LPFarming`: emission during a
    ///      period with nothing staked was forfeited with only an event, and
    ///      recoverERC20 refused the reward token, so it was stuck for good.
    function test_RegressionEmissionIntoAnEmptyFarmIsReclaimable() public {
        fundFarms(60_480 ether, 7 days);
        vm.warp(block.timestamp + 1 days); // nobody staked
        stakeLp(alice, f1, 10_000 ether);
        vm.warp(block.timestamp + 6 days);
        uint256 claimed = farmView.farmPending(f1, alice);
        assertEq(claimed, 6 days * RATE);
        vm.prank(alice);
        farm.farmClaim(f1);
        uint256 got = farmAdmin.farmReclaim();
        assertEq(got, 1 days * RATE, "the empty day goes to the treasury");
        assertEq(bal(treasury, SEND), 1 days * RATE);
        vm.expectRevert(FarmNothingToReclaim.selector);
        farmAdmin.farmReclaim();
        assertSolvent();
    }

    function test_ReclaimNeverTouchesWhatIsOwedOrStillStreaming() public {
        fundFarms(60_480 ether, 7 days);
        stakeLp(alice, f1, 10_000 ether);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(FarmNothingToReclaim.selector);
        farmAdmin.farmReclaim();
        // an emergency exit forfeits a day's reward: that much is reclaimable
        vm.prank(alice);
        farm.farmEmergencyWithdraw(f1);
        assertEq(farmAdmin.farmReclaim(), 1 days * RATE);
        // the rest of the period is still promised to the farm until it ends
        vm.warp(block.timestamp + 6 days);
        assertEq(farmAdmin.farmReclaim(), 6 days * RATE);
        assertEq(farmView.farmConfig().rewardReserve, 0);
    }

    /// @dev Regression for the original `LPFarming`: a farm boost was
    ///      re-read only on interaction, so an expired lock kept boosting LP.
    ///      Here nobody touches the farm across the lock's end.
    function test_RegressionABoostLapsesWhenItsLockEndsWithoutAKick() public {
        uint256 t0 = block.timestamp;
        lockAs(alice, 10_000 ether, 365 days); // 1.2869x
        stakeLp(alice, f1, 10_000 ether);
        stakeLp(bob, f1, 10_000 ether);
        assertEq(farmView.farmStakeOf(f1, alice).effective, 12_869 ether);
        uint256 lockEnd = t0 + 365 days;
        vm.warp(lockEnd - 2 days);
        fundFarms(60_480 ether, 7 days);
        uint256 n = block.timestamp;
        vm.warp(lockEnd + 3 days);
        uint256 inc1 = ((lockEnd - n) * RATE * 1e18) / 22_869 ether;
        uint256 inc2 = (3 days * RATE * 1e18) / 20_000 ether;
        assertEq(farmView.farmPending(f1, alice), (12_869 ether * inc1 + 10_000 ether * inc2) / 1e18);
        assertEq(farmView.farmPending(f1, bob), (10_000 ether * (inc1 + inc2)) / 1e18);
        FarmStakeView memory v = farmView.farmStakeOf(f1, alice);
        assertEq(v.effective, 10_000 ether);
        assertEq(v.boostUntil, 0);
        assertEq(farmView.farmInfo(f1).totalEffective, 20_000 ether);
        // the same numbers once settled in storage
        vm.prank(bob);
        farm.farmClaim(f1);
        vm.prank(alice);
        assertEq(farm.farmClaim(f1), (12_869 ether * inc1 + 10_000 ether * inc2) / 1e18);
        assertSolvent();
    }

    function test_AnyoneCanDowngradeAStaleBoost() public {
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        stakeLp(alice, f1, 10_000 ether);
        assertEq(farmView.farmStakeOf(f1, alice).effective, 40_000 ether);
        vm.prank(alice);
        stakeExit.stakeEarlyWithdraw(id); // the lock behind the boost is gone
        assertEq(farmView.farmStakeOf(f1, alice).liveBoostBps, 10000);
        vm.prank(stranger);
        vm.expectEmit(true, true, false, true, diamond);
        emit ITgFarmEvents.FarmBoostUpdated(alice, f1, 40_000 ether, 10_000 ether);
        assertTrue(farm.farmRefreshBoost(f1, alice));
        assertEq(farmView.farmStakeOf(f1, alice).effective, 10_000 ether);
        assertEq(farmView.farmInfo(f1).totalEffective, 10_000 ether);
    }

    /// @dev Review finding: a third party could re-read someone's boost to
    ///      move its lapse time. Others may now only bring a boost down.
    function test_OnlyTheStakerCanRaiseItsBoost() public {
        uint256 id = lockAs(bob, 10_000 ether, 365 days);
        stakeLp(bob, f1, 10_000 ether);
        assertEq(farmView.farmStakeOf(f1, bob).effective, 12_869 ether);
        vm.prank(bob);
        stake.stakeExtendLock(id, MAX_LOCK);
        vm.prank(stranger);
        assertFalse(farm.farmRefreshBoost(f1, bob));
        assertEq(farmView.farmStakeOf(f1, bob).effective, 12_869 ether);
        assertEq(farmView.farmStakeOf(f1, bob).liveBoostBps, 40000);
        vm.prank(bob);
        assertTrue(farm.farmRefreshBoost(f1, bob));
        assertEq(farmView.farmStakeOf(f1, bob).effective, 40_000 ether);
        assertEq(farmView.farmStakeOf(f1, bob).boostUntil, block.timestamp + MAX_LOCK);
        vm.prank(stranger);
        assertFalse(farm.farmRefreshBoost(f1, stranger));
    }

    /// @dev Review finding: refreshing at the same lapse time listed it again
    ///      each time, so a permissionless loop could make the farm's walk
    ///      exceed the block gas limit. A time is listed once.
    function test_RegressionRepeatedRefreshesListALapseOnce() public {
        fundFarms(60_480 ether, 7 days);
        lockAs(alice, 10_000 ether, 365 days);
        stakeLp(alice, f1, 10_000 ether);
        for (uint256 i; i < 300; ++i) {
            vm.prank(alice);
            farm.farmRefreshBoost(f1, alice);
        }
        vm.warp(block.timestamp + 366 days);
        uint256 g = gasleft();
        vm.prank(alice);
        farm.farmClaim(f1);
        assertLt(g - gasleft(), 1_000_000);
        assertEq(farmView.farmStakeOf(f1, alice).effective, 10_000 ether);
    }

    function test_ALongIdleFarmIsWalkedInSteps() public {
        cutGauge(); // weekly epochs: one segment each
        fundFarms(60_480 ether, 7 days);
        stakeLp(alice, f1, 10_000 ether);
        uint256 pending = 60_480 ether;
        vm.warp(block.timestamp + 300 weeks);
        assertApproxEqAbs(farmView.farmPending(f1, alice), pending, 1e6);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FarmCatchUpNeeded.selector, f1));
        farm.farmClaim(f1);
        vm.prank(stranger);
        assertFalse(farm.farmCatchUp(f1, 200));
        vm.prank(stranger);
        assertTrue(farm.farmCatchUp(f1, 200));
        vm.prank(alice);
        assertApproxEqAbs(farm.farmClaim(f1), pending, 1e6);
        vm.expectRevert(abi.encodeWithSelector(FarmNoSuchFarm.selector, 7));
        farm.farmCatchUp(7, 1);
    }

    function test_StakesOfListsAnAccountsFarms() public {
        uint256 f2 = farmAdmin.farmAdd(lpId(2), 100);
        farmAdmin.farmAdd(lpId(3), 100);
        stakeLp(alice, f1, 1000 ether);
        stakeLp(alice, f2, 2000 ether);
        FarmStakeView[] memory list = farmView.farmStakesOf(alice);
        assertEq(list.length, 2);
        stakeLp(bob, f2, 1000 ether);
        assertEq(farmView.farmStakersOf(f2).length, 2);
        vm.prank(alice);
        farm.farmExit(f2);
        address[] memory stakers = farmView.farmStakersOf(f2);
        assertEq(stakers.length, 1);
        assertEq(stakers[0], bob);
        assertEq(farmView.farmInfo(f2).stakerCount, 1);
        assertEq(list[0].farmId, f1);
        assertEq(list[1].staked, 2000 ether);
        farm.farmUpdateAll();
    }

    // ------------------------------------------------------------------
    // fuzz: the reserve always covers what the farms owe
    // ------------------------------------------------------------------

    function testFuzz_FarmsStaySolvent(uint256 seed) public {
        uint256 f2 = farmAdmin.farmAdd(lpId(2), 1 + (seed % 500));
        lockAs(carol, 10_000 ether, 200 days + (seed % 600 days));
        fundFarms(500_000 ether, 7 days);
        address[3] memory who = [alice, bob, carol];
        for (uint256 i; i < 12; ++i) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            vm.warp(block.timestamp + (r % 3 days));
            address w = who[r % 3];
            uint256 fid = (r >> 8) % 2 == 0 ? f1 : f2;
            uint256 staked = farmView.farmStakeOf(fid, w).staked;
            uint256 action = (r >> 16) % 4;
            if (action == 0 || staked == 0) {
                stakeLp(w, fid, 1000 ether + ((r >> 24) % 10_000 ether));
            } else if (action == 1) {
                vm.prank(w);
                farm.farmWithdraw(fid, 1 + ((r >> 24) % staked));
            } else if (action == 2) {
                vm.prank(w);
                farm.farmClaim(fid);
            } else {
                vm.prank(w);
                farm.farmEmergencyWithdraw(fid);
            }
            assertSolvent();
        }
        vm.warp(block.timestamp + 30 days);
        uint256 sum = farmView.farmPending(f1, alice) + farmView.farmPending(f1, bob) + farmView.farmPending(f1, carol)
            + farmView.farmPending(f2, alice) + farmView.farmPending(f2, bob) + farmView.farmPending(f2, carol);
        assertLe(sum, farmView.farmConfig().rewardReserve);
        for (uint256 i; i < 3; ++i) {
            vm.startPrank(who[i]);
            farm.farmExit(f1);
            farm.farmExit(f2);
            vm.stopPrank();
        }
        try farmAdmin.farmReclaim() {} catch {}
        FarmConfig memory c = farmView.farmConfig();
        assertLe(c.rewardReserve, 1e9, "only dust is left");
        assertSolvent();
    }
}
