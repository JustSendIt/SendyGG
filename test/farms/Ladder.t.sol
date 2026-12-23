// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "./FarmsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LadderFacet} from "../../contracts/farms/LadderFacet.sol";
import {LadderViewFacet} from "../../contracts/farms/LadderViewFacet.sol";
import {LadderInit} from "../../contracts/farms/init/LadderInit.sol";
import "../../contracts/farms/libraries/LibSendLadder.sol";

contract LadderTest is FarmsFixture {
    LadderFacet internal ladder;
    LadderViewFacet internal views;
    bytes32 internal constant MODULE = "farms.ladder";

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant FOUR_YEARS = 4 * 365 days;
    /// @dev 60 days at exactly 1 SEND per second.
    uint256 internal constant PERIOD_REWARD = 51_840_000 ether;

    function setUp() public {
        setUpTd();
        cutLadder();
        ladder = LadderFacet(diamond);
        views = LadderViewFacet(diamond);
        vm.warp(T0);
        giveSend(alice, 100_000 ether);
        giveSend(bob, 100_000 ether);
        giveSend(owner, PERIOD_REWARD * 3);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("farms.ladder");
    }

    function stake(address who, uint256 poolId, uint256 amount, uint256 duration) internal returns (uint256 id) {
        vm.prank(who);
        id = ladder.ladderStake(poolId, amount, duration);
    }

    /// @dev The owner (pool 1's distributor) funds and starts a 1 SEND/s period.
    function fundAndNotify(uint256 poolId) internal {
        ladder.ladderFund(poolId, PERIOD_REWARD);
        ladder.ladderNotifyRewardAmount(poolId, PERIOD_REWARD);
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitOpensASendPoolForTheOwner() public view {
        assertEq(views.ladderPoolCount(), 1);
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.id, 1);
        assertEq(p.distributor, owner);
        assertEq(uint8(p.exitRule), uint8(LadderExitRule.SCHEDULE));
        assertEq(p.rewardsDuration, 60 days);
        assertGt(p.createdAt, 0);
        assertEq(views.ladderPoolAt(0).id, 1);
        LadderConfigView memory c = views.ladderConfig();
        assertEq(c.minLockDuration, 7 days);
        assertEq(c.maxLockDuration, FOUR_YEARS);
        assertEq(c.minBoostBps, 4_000);
        assertEq(c.maxBoostBps, 40_000);
        assertEq(c.minStake, 1000 ether);
        assertEq(c.minBoost, 400 ether);
        assertEq(c.maxEarlyExitPenaltyBps, 7_500);
        assertEq(c.livePoolsFlatPenaltyBps, 2_500);
        assertEq(c.maxPositions, 20);
        assertEq(c.escrow, esc());
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        LadderInit again = new LadderInit();
        vm.expectRevert(LadderAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(LadderInit.initLadder, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initLadder();
    }

    function test_BoostLadderEndpointsAndMidpoint() public view {
        assertEq(views.ladderBoostFor(0), 4_000);
        assertEq(views.ladderBoostFor(7 days), 4_000);
        assertEq(views.ladderBoostFor(FOUR_YEARS), 40_000);
        assertEq(views.ladderBoostFor(10 * YEAR), 40_000);
        assertEq(views.ladderBoostFor(7 days + (FOUR_YEARS - 7 days) / 2), 22_000);
        assertEq(views.ladderBoostFor(YEAR), 4_000 + ((YEAR - 7 days) * 36_000) / (FOUR_YEARS - 7 days));
    }

    // ------------------------------------------------------------------
    // staking and rewards, exact numbers
    // ------------------------------------------------------------------

    function test_StakeOpensAPosition() public {
        uint256 id = stake(alice, 1, 10_000 ether, FOUR_YEARS);
        assertEq(id, 1);
        LadderPosition memory p = views.ladderPosition(1);
        assertEq(p.id, 1);
        assertEq(p.poolId, 1);
        assertEq(p.owner, alice);
        assertEq(p.startedAt, T0);
        assertEq(p.lockEnd, T0 + FOUR_YEARS);
        assertEq(p.amount, 10_000 ether);
        assertEq(p.boosted, 40_000 ether);
        assertEq(views.ladderPositionsOf(1, alice), one(1));
        assertEq(views.ladderPositionDetailsOf(1, alice)[0].boosted, 40_000 ether);
        assertEq(views.ladderPositionCount(), 1);
        LadderAccountView memory a = views.ladderAccount(1, alice);
        assertEq(a.balance, 10_000 ether);
        assertEq(a.boosted, 40_000 ether);
        assertEq(a.positionCount, 1);
        LadderPoolView memory pool = views.ladderPool(1);
        assertEq(pool.totalSupply, 10_000 ether);
        assertEq(pool.totalBoosted, 40_000 ether);
        assertEq(pool.openPositions, 1);
        assertEq(bal(alice, SEND), 90_000 ether);
        assertEq(bal(esc(), SEND), 10_000 ether);
        assertEq(views.ladderHeld(), 10_000 ether);
    }

    function test_SoleStakerEarnsTheWholeEmission() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.rewardRate, 10 ether);
        assertEq(p.periodFinish, T0 + 60 days);
        assertEq(p.rewardPot, PERIOD_REWARD);
        assertEq(p.totalFunded, PERIOD_REWARD);
        // nothing emitted yet: a re-notify may re-spread all of it (reward + leftover ≤ budget)
        assertEq(p.fundableBudget, PERIOD_REWARD);
        assertEq(p.rewardForDuration, PERIOD_REWARD);
        vm.warp(T0 + 1 days);
        assertEq(views.ladderEarned(1, alice), 864_000 ether);
        assertEq(views.ladderRewardPerToken(1), 21.6e18);
        assertEq(views.ladderPool(1).rewardsOutstanding, 864_000 ether);
        vm.prank(alice);
        assertEq(ladder.ladderGetReward(1), 864_000 ether);
        assertEq(bal(alice, SEND), 90_000 ether + 864_000 ether);
        p = views.ladderPool(1);
        assertEq(p.rewardsPaid, 864_000 ether);
        assertEq(p.rewardPot, PERIOD_REWARD - 864_000 ether);
        assertEq(views.ladderHeld(), 10_000 ether + PERIOD_REWARD - 864_000 ether);
        assertEq(bal(esc(), SEND), views.ladderHeld());
    }

    function test_WeightNotPrincipalSplitsTheRewards() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS); // 4,000 weight
        stake(bob, 1, 10_000 ether, 7 days); // 400 weight
        fundAndNotify(1);
        vm.warp(T0 + 1 days);
        uint256 rpt = (uint256(864_000 ether) * 1e18) / 44_000 ether;
        assertEq(views.ladderRewardPerToken(1), rpt);
        assertEq(views.ladderEarned(1, alice), (40_000 ether * rpt) / 1e18);
        assertEq(views.ladderEarned(1, bob), (4000 ether * rpt) / 1e18);
        assertEq(views.ladderEarned(1, alice), 10 * views.ladderEarned(1, bob));
    }

    function test_EmissionStopsAtPeriodFinish() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 90 days);
        assertEq(views.ladderLastTimeRewardApplicable(1), T0 + 60 days);
        assertEq(views.ladderEarned(1, alice), PERIOD_REWARD);
        vm.prank(alice);
        ladder.ladderGetReward(1);
        assertEq(views.ladderPool(1).rewardPot, 0);
    }

    function test_WithdrawAfterTheLockPaysPrincipalAndRewards() public {
        uint256 id = stake(alice, 1, 10_000 ether, 7 days);
        fundAndNotify(1);
        vm.warp(T0 + 7 days - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderStillLocked.selector, id, uint64(T0 + 7 days)));
        ladder.ladderWithdraw(id);
        vm.warp(T0 + 7 days);
        vm.prank(alice);
        ladder.ladderWithdraw(id);
        assertEq(bal(alice, SEND), 100_000 ether + 7 days * 10 ether);
        assertEq(views.ladderPosition(id).id, 0); // deleted
        assertEq(views.ladderPositionsOf(1, alice).length, 0);
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.totalSupply, 0);
        assertEq(p.totalBoosted, 0);
        assertEq(p.openPositions, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderNotYourPosition.selector, id));
        ladder.ladderWithdraw(id);
    }

    // ------------------------------------------------------------------
    // exits: the source's 75% schedule and the live pools' flat 25%
    // ------------------------------------------------------------------

    function test_EarlyExitScheduleCapsAtSeventyFivePercent() public {
        uint256 id = stake(alice, 1, 10_000 ether, FOUR_YEARS);
        LadderExitPreview memory e = views.ladderExitPreview(id);
        assertFalse(e.matured);
        assertEq(e.timeLeft, FOUR_YEARS);
        assertEq(e.penalty, 7500 ether); // four years left: 100%, capped at 75%
        assertEq(e.principalOut, 2500 ether);
        vm.prank(alice);
        assertEq(ladder.ladderEarlyExit(id), 7500 ether);
        assertEq(bal(alice, SEND), 92_500 ether);
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.rewardPot, 7500 ether); // the penalty stays as reward budget
        assertEq(p.totalPenalties, 7500 ether);
        assertEq(p.fundableBudget, 7500 ether);
        assertEq(views.ladderHeld(), 7500 ether);
    }

    function test_EarlyExitScheduleOneYearLeftIsTwentyFivePercent() public {
        uint256 id = stake(alice, 1, 10_000 ether, FOUR_YEARS);
        vm.warp(T0 + 3 * YEAR);
        assertEq(views.ladderPenaltyFor(1, 10_000 ether, uint64(T0 + FOUR_YEARS)), 2500 ether);
        vm.prank(alice);
        assertEq(ladder.ladderEarlyExit(id), 2500 ether);
    }

    function test_EarlyExitScheduleSevenDaysLeftIsAboutHalfAPercent() public {
        uint256 id = stake(alice, 1, 10_000 ether, 7 days);
        // 7 / 1460 of the principal, the ratio floored at 1e18 first
        uint256 ratio = (7 days * 1e18) / FOUR_YEARS;
        assertEq(ratio, 4794520547945205);
        vm.prank(alice);
        assertEq(ladder.ladderEarlyExit(id), 47945205479452050000);
    }

    function test_EarlyExitFlatTwentyFivePercentLikeTheLivePools() public {
        ladder.ladderCreatePool(owner, LadderExitRule.FLAT_25);
        uint256 a = stake(alice, 2, 10_000 ether, 7 days);
        uint256 b = stake(bob, 2, 10_000 ether, FOUR_YEARS);
        vm.prank(alice);
        assertEq(ladder.ladderEarlyExit(a), 2500 ether);
        vm.warp(T0 + FOUR_YEARS - 1);
        vm.prank(bob);
        assertEq(ladder.ladderEarlyExit(b), 2500 ether);
        assertEq(views.ladderPool(2).rewardPot, 5000 ether);
    }

    function test_EarlyExitAfterTheLockIsRefused() public {
        uint256 id = stake(alice, 1, 10_000 ether, 7 days);
        vm.warp(T0 + 7 days);
        assertTrue(views.ladderExitPreview(id).matured);
        assertEq(views.ladderExitPreview(id).penalty, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderUseWithdraw.selector, id));
        ladder.ladderEarlyExit(id);
    }

    function test_EarlyExitPaysRewardsFirst() public {
        uint256 id = stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        assertEq(ladder.ladderEarlyExit(id), 7500 ether); // 4 years − 1 day left: still capped
        assertEq(bal(alice, SEND), 90_000 ether + 864_000 ether + 2500 ether);
    }

    function test_EmergencyWithdrawKeepsRewardsOwed() public {
        uint256 id = stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        assertEq(ladder.ladderEmergencyWithdraw(id), 7500 ether);
        assertEq(bal(alice, SEND), 92_500 ether); // no reward transfer
        assertEq(views.ladderEarned(1, alice), 864_000 ether); // still owed
        vm.prank(alice);
        assertEq(ladder.ladderGetReward(1), 864_000 ether);
    }

    function test_EmergencyWithdrawAfterTheLockIsFree() public {
        uint256 id = stake(alice, 1, 10_000 ether, 7 days);
        vm.warp(T0 + 8 days);
        vm.prank(alice);
        assertEq(ladder.ladderEmergencyWithdraw(id), 0);
        assertEq(bal(alice, SEND), 100_000 ether);
    }

    // ------------------------------------------------------------------
    // the reward pot and notify
    // ------------------------------------------------------------------

    function test_PayoutIsCappedAtThePotAndTheRestStaysOwed() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 1 days);
        // the pot shrinks below what is owed (simulated: storage, since no
        // in-module path can promise more than the pot holds)
        bytes32 potSlot = _poolSlot(1, 9);
        vm.store(diamond, potSlot, bytes32(uint256(400_000 ether)));
        vm.expectEmit(diamond);
        emit ILadderEvents.LadderRewardPaid(1, alice, 400_000 ether, 464_000 ether);
        vm.prank(alice);
        assertEq(ladder.ladderGetReward(1), 400_000 ether);
        assertEq(views.ladderEarned(1, alice), 464_000 ether);
        assertEq(views.ladderAccount(1, alice).payableNow, 0);
        vm.expectEmit(diamond);
        emit ILadderEvents.LadderRewardPaid(1, alice, 0, 464_000 ether);
        vm.prank(alice);
        assertEq(ladder.ladderGetReward(1), 0); // nothing payable: deferred, not forfeited
        ladder.ladderFund(1, 464_000 ether);
        vm.prank(alice);
        assertEq(ladder.ladderGetReward(1), 464_000 ether);
    }

    function test_NotifyIsDistributorOnlyAndBackedByThePot() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderNotDistributor.selector, 1, alice));
        ladder.ladderNotifyRewardAmount(1, 0);
        vm.expectRevert(abi.encodeWithSelector(LadderRewardTooHigh.selector, 10 ether, 0));
        ladder.ladderNotifyRewardAmount(1, PERIOD_REWARD);
        ladder.ladderFund(1, PERIOD_REWARD);
        vm.expectRevert(abi.encodeWithSelector(LadderRewardTooHigh.selector, 20 ether, 10 ether));
        ladder.ladderNotifyRewardAmount(1, 2 * PERIOD_REWARD);
        ladder.ladderNotifyRewardAmount(1, PERIOD_REWARD);
    }

    function test_NotifyMidPeriodRollsTheLeftoverIn() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 30 days);
        ladder.ladderFund(1, PERIOD_REWARD);
        ladder.ladderNotifyRewardAmount(1, PERIOD_REWARD);
        // leftover 30 days × 1/s + 60 days' worth, over 60 days
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.rewardRate, (PERIOD_REWARD + 30 days * 10 ether) / 60 days);
        assertEq(p.periodFinish, T0 + 90 days);
    }

    function test_EmptyPoolEmissionStaysInThePot() public {
        fundAndNotify(1);
        vm.warp(T0 + 10 days);
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.rewardsOutstanding, 0);
        assertEq(p.rewardPot, PERIOD_REWARD);
        // a staker arriving now earns only from now on
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        vm.warp(T0 + 11 days);
        assertEq(views.ladderEarned(1, alice), 864_000 ether);
    }

    function test_FundIsOpenToAnyoneButNeedsTheTokens() public {
        vm.prank(alice);
        ladder.ladderFund(1, 1000 ether);
        assertEq(views.ladderPool(1).rewardPot, 1000 ether);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, SEND, 0, 10 ether));
        ladder.ladderFund(1, 10 ether);
        vm.expectRevert(LadderZeroAmount.selector);
        ladder.ladderFund(1, 0);
        vm.expectRevert(abi.encodeWithSelector(LadderNoSuchPool.selector, 2));
        ladder.ladderFund(2, 10 ether);
    }

    // ------------------------------------------------------------------
    // limits and access
    // ------------------------------------------------------------------

    function test_StakeLimits() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderLockTooShort.selector, 7 days - 1));
        ladder.ladderStake(1, 1000 ether, 7 days - 1);
        vm.expectRevert(abi.encodeWithSelector(LadderLockTooLong.selector, FOUR_YEARS + 1));
        ladder.ladderStake(1, 1000 ether, FOUR_YEARS + 1);
        vm.expectRevert(abi.encodeWithSelector(LadderNoSuchPool.selector, 9));
        ladder.ladderStake(9, 1000 ether, 7 days);
        for (uint256 i = 0; i < 20; ++i) {
            ladder.ladderStake(1, 1000 ether, 7 days);
        }
        vm.expectRevert(abi.encodeWithSelector(LadderTooManyPositions.selector, alice));
        ladder.ladderStake(1, 1000 ether, 7 days);
        vm.stopPrank();
        // the cap is per pool
        ladder.ladderCreatePool(owner, LadderExitRule.SCHEDULE);
        stake(alice, 2, 1000 ether, 7 days);
    }

    function test_OnlyTheOwnerOfAPositionCanCloseIt() public {
        uint256 id = stake(alice, 1, 10_000 ether, 7 days);
        vm.warp(T0 + 7 days);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(LadderNotYourPosition.selector, id));
        ladder.ladderWithdraw(id);
        vm.expectRevert(abi.encodeWithSelector(LadderNotYourPosition.selector, id));
        ladder.ladderEarlyExit(id);
        vm.expectRevert(abi.encodeWithSelector(LadderNotYourPosition.selector, id));
        ladder.ladderEmergencyWithdraw(id);
        vm.stopPrank();
    }

    function test_OwnerFunctions() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        ladder.ladderCreatePool(alice, LadderExitRule.SCHEDULE);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        ladder.ladderSetDistributor(1, alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        ladder.ladderSweepStranded(alice);
        vm.stopPrank();
        vm.expectRevert(LadderZeroAddress.selector);
        ladder.ladderCreatePool(address(0), LadderExitRule.SCHEDULE);
        vm.expectRevert(LadderZeroAddress.selector);
        ladder.ladderSetDistributor(1, address(0));
        vm.expectRevert(abi.encodeWithSelector(LadderNoSuchPool.selector, 2));
        ladder.ladderSetDistributor(2, alice);
        assertEq(ladder.ladderCreatePool(carol, LadderExitRule.FLAT_25), 2);
        ladder.ladderSetDistributor(1, carol);
        assertEq(views.ladderPool(1).distributor, carol);
        vm.expectRevert(abi.encodeWithSelector(LadderNotDistributor.selector, 1, owner));
        ladder.ladderNotifyRewardAmount(1, 0);
        vm.prank(carol);
        ladder.ladderNotifyRewardAmount(1, 0);
    }

    function test_PauseBlocksStakeAndFundOnly() public {
        uint256 a = stake(alice, 1, 10_000 ether, 7 days);
        uint256 b = stake(bob, 1, 10_000 ether, FOUR_YEARS);
        uint256 c = stake(bob, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        ladder.ladderStake(1, 1000 ether, 7 days);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        ladder.ladderFund(1, 10 ether);
        vm.warp(T0 + 7 days);
        ladder.ladderNotifyRewardAmount(1, 0);
        vm.prank(alice);
        ladder.ladderWithdraw(a);
        vm.startPrank(bob);
        ladder.ladderEarlyExit(b);
        ladder.ladderEmergencyWithdraw(c);
        ladder.ladderGetReward(1);
        vm.stopPrank();
    }

    function test_ViewsOfUnknownThings() public {
        vm.expectRevert(abi.encodeWithSelector(LadderNoSuchPool.selector, 0));
        views.ladderPool(0);
        vm.expectRevert(abi.encodeWithSelector(LadderNoSuchPool.selector, 2));
        views.ladderPoolAt(1);
        assertEq(views.ladderPosition(42).id, 0);
        LadderExitPreview memory e = views.ladderExitPreview(42);
        assertEq(e.principalOut, 0);
    }

    // ------------------------------------------------------------------
    // regressions for the explainer's issues
    // ------------------------------------------------------------------

    /// @dev Explainer "the solvency rule needs this contract's own balance"
    ///      (the original `LighthouseLadder`, the C1 class): pool 2's principal
    ///      sits in the same escrow as pool 1's pot, yet pool 1 cannot promise
    ///      or pay a wei of it.
    function test_Regression_OnePoolNeverSpendsAnotherPoolsPrincipal() public {
        ladder.ladderCreatePool(owner, LadderExitRule.SCHEDULE);
        stake(bob, 2, 50_000 ether, FOUR_YEARS);
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        assertEq(bal(esc(), SEND), 60_000 ether);
        // the source's rule would see 6,000 − 1,000 = 5,000 of "surplus" for pool 1
        assertEq(views.ladderPool(1).fundableBudget, 0);
        vm.expectRevert(abi.encodeWithSelector(LadderRewardTooHigh.selector, uint256(50_000 ether) / 60 days, 0));
        ladder.ladderNotifyRewardAmount(1, 50_000 ether);
        // even a staker owed rewards beyond pool 1's pot is paid only from that pot
        ladder.ladderFund(1, 1000 ether);
        ladder.ladderNotifyRewardAmount(1, 1000 ether);
        vm.warp(T0 + 120 days);
        vm.store(diamond, _poolSlot(1, 9), bytes32(uint256(100 ether))); // a pot short of what is owed
        vm.prank(alice);
        assertEq(ladder.ladderGetReward(1), 100 ether);
        vm.warp(T0 + FOUR_YEARS);
        vm.prank(bob);
        ladder.ladderWithdraw(1);
        assertEq(bal(bob, SEND), 100_000 ether); // pool 2's principal intact
    }

    /// @dev Tokens sent straight to the escrow are not reward budget (the
    ///      source counted any transfer in as surplus); the owner can return them.
    function test_Regression_StraySendIsNotBudgetAndCanBeSwept() public {
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, carol, owner));
        ladder.ladderSweepStranded(carol);
        vm.prank(alice);
        ledger.transfer(esc(), SEND, 5000 ether);
        assertEq(views.ladderPool(1).fundableBudget, 0);
        vm.expectRevert(LadderZeroAddress.selector);
        ladder.ladderSweepStranded(address(0));
        assertEq(ladder.ladderSweepStranded(alice), 5000 ether);
        assertEq(bal(alice, SEND), 100_000 ether);
        vm.expectRevert(LadderNothingToSweep.selector);
        ladder.ladderSweepStranded(alice);
    }

    /// @dev AUDIT C2 (kept): rewards already owed are reserved, so a notify
    ///      cannot promise the same tokens twice.
    function test_Regression_OwedRewardsAreNotFundedTwice() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 30 days);
        // pot 51,840,000, owed 25,920,000, leftover promise 25,920,000: nothing spare
        assertEq(views.ladderPool(1).fundableBudget, PERIOD_REWARD / 2);
        ladder.ladderNotifyRewardAmount(1, 0); // re-spreading the leftover is fine
        vm.expectRevert(abi.encodeWithSelector(LadderRewardTooHigh.selector, 5e18 + 1, 5e18));
        ladder.ladderNotifyRewardAmount(1, 60 days); // one more wei per second is not
    }

    /// @dev AUDIT C3 (kept): an emergency exit checkpoints first, so it never
    ///      reprices the others' accrual and the leaver keeps theirs.
    function test_Regression_EmergencyExitDoesNotRepriceOthers() public {
        stake(alice, 1, 10_000 ether, FOUR_YEARS);
        uint256 b = stake(bob, 1, 10_000 ether, FOUR_YEARS);
        fundAndNotify(1);
        vm.warp(T0 + 1 days);
        uint256 aliceBefore = views.ladderEarned(1, alice);
        vm.prank(bob);
        ladder.ladderEmergencyWithdraw(b);
        assertEq(views.ladderEarned(1, alice), aliceBefore);
        assertEq(views.ladderEarned(1, bob), 432_000 ether);
    }

    /// @dev The dust floor (the original `LighthouseLadder`): no position under 100 SEND.
    function test_Regression_DustPositionsAreRefused() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderStakeBelowMinimum.selector, 1000 ether - 1));
        ladder.ladderStake(1, 1000 ether - 1, FOUR_YEARS);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Both rules never charge more than their cap, and the schedule is
    ///      exactly amount × min(timeLeft / 4 years, 75%).
    function testFuzz_PenaltyFollowsTheLaw(uint256 amount, uint256 duration, uint256 elapsed) public {
        amount = bound(amount, 1000 ether, 100_000 ether);
        duration = bound(duration, 7 days, FOUR_YEARS);
        elapsed = bound(elapsed, 0, duration + 30 days);
        uint256 id = stake(alice, 1, amount, duration);
        vm.warp(T0 + elapsed);
        uint256 penalty = views.ladderExitPreview(id).penalty;
        uint256 timeLeft = elapsed >= duration ? 0 : duration - elapsed;
        uint256 ratio = (timeLeft * 1e18) / FOUR_YEARS;
        if (ratio > 0.75e18) ratio = 0.75e18;
        assertEq(penalty, (amount * ratio) / 1e18);
        assertLe(penalty, (amount * 7_500) / 10_000);
        vm.prank(alice);
        ladder.ladderEmergencyWithdraw(id);
        assertEq(bal(alice, SEND), 100_000 ether - penalty);
        assertEq(views.ladderPool(1).rewardPot, penalty);
    }

    /// @dev Whatever two stakers do, rewards paid never exceed what was
    ///      funded, everyone's principal comes back (less any penalty), and
    ///      the module's counters match the escrow to the wei.
    function testFuzz_RewardsNeverExceedThePot(
        uint256 a1,
        uint256 d1,
        uint256 a2,
        uint256 d2,
        uint256 t,
        uint256 funded,
        bool early
    ) public {
        a1 = bound(a1, 1000 ether, 100_000 ether);
        a2 = bound(a2, 1000 ether, 100_000 ether);
        d1 = bound(d1, 7 days, FOUR_YEARS);
        d2 = bound(d2, 7 days, FOUR_YEARS);
        t = bound(t, 1, 200 days);
        funded = bound(funded, 60 days, PERIOD_REWARD);
        uint256 p1 = stake(alice, 1, a1, d1);
        uint256 p2 = stake(bob, 1, a2, d2);
        ladder.ladderFund(1, funded);
        ladder.ladderNotifyRewardAmount(1, funded);
        vm.warp(T0 + t);
        uint256 pen1 = views.ladderExitPreview(p1).penalty;
        uint256 pen2 = views.ladderExitPreview(p2).penalty;
        vm.prank(alice);
        ladder.ladderEmergencyWithdraw(p1);
        vm.prank(alice);
        ladder.ladderGetReward(1);
        vm.prank(bob);
        if (early && pen2 != 0) {
            ladder.ladderEarlyExit(p2);
        } else {
            ladder.ladderEmergencyWithdraw(p2);
        }
        vm.prank(bob);
        ladder.ladderGetReward(1);
        uint256 rewardsOut = bal(alice, SEND) + bal(bob, SEND) + pen1 + pen2 - 200_000 ether;
        assertEq(rewardsOut, views.ladderPool(1).rewardsPaid);
        assertLe(rewardsOut, funded);
        LadderPoolView memory p = views.ladderPool(1);
        assertEq(p.totalSupply, 0);
        assertEq(p.rewardPot, funded + pen1 + pen2 - p.rewardsPaid);
        assertEq(bal(esc(), SEND), views.ladderHeld());
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    /// @dev Storage slot of field `field` of `pools[poolId]` (pools is slot 2
    ///      of the namespace; distributor and exitRule share the struct's
    ///      first slot, so rewardPot is slot 9 of the struct).
    function _poolSlot(uint256 poolId, uint256 field) internal pure returns (bytes32) {
        bytes32 base = keccak256(abi.encode(poolId, uint256(LibSendLadder.STORAGE_POSITION) + 2));
        return bytes32(uint256(base) + field);
    }
}
