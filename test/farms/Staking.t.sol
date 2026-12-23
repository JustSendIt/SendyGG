// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FaBase} from "./FaBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {StakingInit} from "../../contracts/farms/init/StakingInit.sol";
import {
    ITgStakingEvents,
    StakePositionView,
    StakeStats,
    StakeConfig,
    StakeZeroAmount,
    StakeTooSmall,
    StakeLockTooShort,
    StakeLockTooLong,
    StakeTooManyPositions,
    StakePositionCapExceeded,
    StakeTotalCapExceeded,
    StakeNotPositionOwner,
    StakeNoPosition,
    StakeLockExpired,
    StakeLockNotExpired,
    StakeMustUseWithdraw,
    StakeLockNotExtended,
    StakeZeroHero,
    StakeNotHeroOwner,
    StakeHeroBusy,
    StakeRateTooHigh,
    StakeNotifyTooSmall,
    StakeNotNotifier,
    StakeCapZero,
    StakeEmergencyActive,
    StakeNotEmergency,
    StakeFutureLookup,
    StakeAlreadyInitialized,
    StakeNothingToSweep,
    StakeCannotSweepUnique,
    StakeCatchUpNeeded
} from "../../contracts/farms/libraries/LibSendStaking.sol";

contract StakingTest is FaBase {
    uint256 internal constant RATE = 8243000000000000000; // 8.243 SEND/s (Robinhood calibration)
    address internal treasury = makeAddr("treasury");

    function setUp() public {
        setUpStaking();
        admin.adminSetTreasury(treasury);
    }

    /// @dev Reward a weight `w` earns over `dt` seconds with total weight `total` (no pot cap).
    function share(uint256 rate, uint256 dt, uint256 total, uint256 w) internal pure returns (uint256) {
        return (w * ((dt * rate * 1e18) / total)) / 1e18;
    }

    function assertSolvent() internal view {
        StakeStats memory st = stakeView.stakeStats();
        assertEq(bal(stakingEscrow(), SEND), st.totalStaked + st.rewardPot + st.rewardsReserved, "escrow = owed");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheLaunchParameters() public view {
        StakeConfig memory c = stakeView.stakeConfig();
        assertEq(c.rewardRate, RATE);
        assertEq(c.maxStakePerPosition, 100_000_000 ether); // 1% of $SEND's supply
        assertEq(c.maxTotalStaked, 2_000_000_000 ether); // 20%
        assertEq(c.minLockDuration, 7 days);
        assertEq(c.maxLockDuration, 4 * 365 days);
        assertEq(c.minBoostBps, 4000);
        assertEq(c.maxBoostBps, 40000);
        assertEq(c.heroBonusBps, 5000);
        assertEq(c.earlyWithdrawalPenaltyBps, 2500);
        assertEq(c.minStake, 1000 ether);
        assertEq(c.minNotifyAmount, 10_000 ether);
        assertEq(c.maxRewardRate, 10 ether);
        assertEq(c.maxPositionsPerHolder, 50);
        assertEq(c.escrow, ledger.ledgerEscrowOf(STAKING));
        assertEq(c.treasury, treasury);
        StakeStats memory s = stakeView.stakeStats();
        assertEq(s.rewardPot, 0);
        assertEq(s.lastUpdate, block.timestamp);
    }

    function test_InitRunsOnceAndOnlyThroughACut() public {
        StakingInit again = new StakingInit();
        vm.expectRevert(StakeAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(StakingInit.initStaking, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initStaking();
    }

    function test_BoostCurveMatchesTheSource() public view {
        assertEq(stakeView.stakeCalculateBoost(0), 4000);
        assertEq(stakeView.stakeCalculateBoost(7 days), 4000);
        assertEq(stakeView.stakeCalculateBoost(4 * 365 days), 40000);
        assertEq(stakeView.stakeCalculateBoost(10 * 365 days), 40000);
        // about 0.83x at 182 days and 1.29x at a year (explainer, :809-816)
        assertEq(stakeView.stakeCalculateBoost(182 days), boostFor(182 days));
        assertEq(stakeView.stakeCalculateBoost(182 days), 8335);
        assertEq(stakeView.stakeCalculateBoost(365 days), 12869);
    }

    function testFuzz_BoostIsMonotonicAndBounded(uint256 a, uint256 b) public view {
        a = bound(a, 0, 5 * 365 days);
        b = bound(b, a, 5 * 365 days);
        uint256 ba = stakeView.stakeCalculateBoost(a);
        uint256 bb = stakeView.stakeCalculateBoost(b);
        assertLe(ba, bb);
        assertGe(ba, 4000);
        assertLe(bb, 40000);
        assertEq(ba, boostFor(a));
    }

    // ------------------------------------------------------------------
    // opening positions
    // ------------------------------------------------------------------

    function test_LockOpensAPositionOnTheLedger() public {
        giveSend(alice, 10_000 ether);
        vm.expectEmit(true, true, false, true, diamond);
        emit ITgStakingEvents.StakeLocked(alice, 1, 10_000 ether, 365 days, 12869, 0);
        vm.prank(alice);
        uint256 id = stake.stakeLock(10_000 ether, 365 days);

        assertEq(id, 1);
        assertEq(ledger.ledgerOwnerOf(stakeId(1)), alice);
        assertEq(bal(alice, stakeId(1)), 1);
        assertEq(bal(alice, SEND), 0);
        assertEq(bal(stakingEscrow(), SEND), 10_000 ether);
        assertEq(stakeView.stakeLedgerId(1), stakeId(1));

        StakePositionView memory v = stakeView.stakePosition(1);
        assertTrue(v.exists);
        assertEq(v.owner, alice);
        assertEq(v.votingHolder, alice);
        assertEq(v.amount, 10_000 ether);
        assertEq(v.boostBps, 12869);
        assertEq(v.boostedAmount, 12_869 ether);
        assertEq(v.lockEnd, block.timestamp + 365 days);
        assertEq(v.lockDuration, 365 days);
        assertEq(v.timeLeft, 365 days);
        assertEq(v.votingPower, 12_869 ether);
        assertEq(v.earlyExitPenalty, 2500 ether);
        assertFalse(v.canWithdraw);
        assertFalse(v.expired);

        assertEq(stakeView.stakeVotingPower(alice), 12_869 ether);
        assertEq(stakeView.stakeTotalVotingPower(), 12_869 ether);
        assertEq(stakeView.stakeCount(), 1);
        assertEq(stakeView.stakeAt(0).id, 1);
        StakeStats memory s = stakeView.stakeStats();
        assertEq(s.totalStaked, 10_000 ether);
        assertEq(s.totalBoosted, 12_869 ether);
        uint256[] memory ids = stakeView.stakePositionsOf(alice);
        assertEq(ids.length, 1);
        assertEq(ids[0], 1);
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 1);
    }

    function test_LockRejectsBadInput() public {
        giveSend(alice, 100_000_010 ether);
        vm.startPrank(alice);
        vm.expectRevert(StakeZeroAmount.selector);
        stake.stakeLock(0, 30 days);
        vm.expectRevert(abi.encodeWithSelector(StakeTooSmall.selector, 990 ether, 1000 ether));
        stake.stakeLock(990 ether, 30 days);
        vm.expectRevert(abi.encodeWithSelector(StakeLockTooShort.selector, 7 days - 1));
        stake.stakeLock(1000 ether, 7 days - 1);
        vm.expectRevert(abi.encodeWithSelector(StakeLockTooLong.selector, MAX_LOCK + 1));
        stake.stakeLock(1000 ether, MAX_LOCK + 1);
        vm.expectRevert(abi.encodeWithSelector(StakePositionCapExceeded.selector, 100_000_010 ether, 100_000_000 ether));
        stake.stakeLock(100_000_010 ether, 30 days);
        vm.stopPrank();
    }

    function test_LockRespectsTheTotalCap() public {
        stakeAdmin.stakeSetMaxTotalStaked(15_000 ether);
        lockAs(alice, 10_000 ether, 30 days);
        giveSend(bob, 6000 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(StakeTotalCapExceeded.selector, 16_000 ether, 15_000 ether));
        stake.stakeLock(6000 ether, 30 days);
    }

    function test_AHolderRecordsAtMostFiftyPositions() public {
        giveSend(alice, 51_000 ether);
        vm.startPrank(alice);
        for (uint256 i; i < 50; ++i) {
            stake.stakeLock(1000 ether, 30 days);
        }
        vm.expectRevert(abi.encodeWithSelector(StakeTooManyPositions.selector, alice));
        stake.stakeLock(1000 ether, 30 days);
        vm.stopPrank();
        assertEq(stakeView.stakePositionsOf(alice).length, 50);
    }

    // ------------------------------------------------------------------
    // the hero boost (the NFT boost, ported)
    // ------------------------------------------------------------------

    function test_HeroAddsHalfABoostAndComesBackOnExit() public {
        mintTo(alice, heroLedgerId(7), 1);
        giveSend(alice, 10_000 ether);
        vm.prank(alice);
        uint256 id = stake.stakeLockWithHero(10_000 ether, 4 * 365 days, 7);
        assertEq(ledger.ledgerOwnerOf(heroLedgerId(7)), stakingEscrow());
        StakePositionView memory v = stakeView.stakePosition(id);
        assertEq(v.boostBps, 45000);
        assertEq(v.boostedAmount, 45_000 ether);
        assertEq(v.heroId, 7);

        // the position is sold: the hero goes to whoever closes it
        vm.warp(block.timestamp + 2 days);
        vm.prank(alice);
        ledger.transfer(bob, stakeId(id), 1);
        vm.prank(bob);
        stakeExit.stakeEarlyWithdraw(id);
        assertEq(ledger.ledgerOwnerOf(heroLedgerId(7)), bob);
        assertEq(bal(bob, SEND), 7500 ether);
    }

    function test_HeroBoostChecksTheHero() public {
        giveSend(alice, 10_000 ether);
        vm.startPrank(alice);
        vm.expectRevert(StakeZeroHero.selector);
        stake.stakeLockWithHero(10_000 ether, 30 days, 0);
        vm.expectRevert(abi.encodeWithSelector(StakeNotHeroOwner.selector, 3, alice));
        stake.stakeLockWithHero(10_000 ether, 30 days, 3);
        vm.stopPrank();

        mintTo(bob, heroLedgerId(3), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeNotHeroOwner.selector, 3, alice));
        stake.stakeLockWithHero(10_000 ether, 30 days, 3);

        mintTo(alice, heroLedgerId(4), 1);
        heroMock.mockTaSetHeroStatus(4, LibKdHero.GOLD_QUEST);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeHeroBusy.selector, 4, LibKdHero.GOLD_QUEST));
        stake.stakeLockWithHero(10_000 ether, 30 days, 4);
    }

    function test_HeroBonusSurvivesExtendAndAutoMaxLock() public {
        mintTo(alice, heroLedgerId(1), 1);
        giveSend(alice, 10_000 ether);
        vm.startPrank(alice);
        uint256 id = stake.stakeLockWithHero(10_000 ether, 30 days, 1);
        assertEq(stakeView.stakePosition(id).boostBps, boostFor(30 days) + 5000);
        stake.stakeExtendLock(id, 365 days);
        assertEq(stakeView.stakePosition(id).boostBps, 12869 + 5000);
        stake.stakeToggleAutoMaxLock(id);
        assertEq(stakeView.stakePosition(id).boostBps, 45000);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // rewards
    // ------------------------------------------------------------------

    function test_ASingleStakerEarnsTheWholeRate() public {
        fundStaking(100_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, 365 days);
        vm.warp(block.timestamp + 1000);
        uint256 expected = share(RATE, 1000, 12_869 ether, 12_869 ether);
        assertApproxEqAbs(expected, 8243 ether, 1e6);
        assertEq(stakeView.stakePending(id), expected);
        vm.prank(alice);
        uint256 got = stake.stakeClaim(id);
        assertEq(got, expected);
        assertEq(bal(alice, SEND), expected);
        assertEq(stakeView.stakePending(id), 0);
        assertSolvent();
    }

    function test_RewardsSplitByBoostedAmount() public {
        fundStaking(100_000 ether);
        uint256 a = lockAs(alice, 10_000 ether, MAX_LOCK); // 4.0x -> 4000
        uint256 b = lockAs(bob, 10_000 ether, 7 days); // 0.4x -> 400
        vm.warp(block.timestamp + 100);
        assertEq(stakeView.stakePending(a), share(RATE, 100, 44_000 ether, 40_000 ether));
        assertEq(stakeView.stakePending(b), share(RATE, 100, 44_000 ether, 4000 ether));
        assertApproxEqAbs(stakeView.stakePending(a), 749.36363636363636363 ether, 1e6);
    }

    function test_NotifyIsForTheOwnerAndNotifiers() public {
        giveSend(stranger, 50_000 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakeNotNotifier.selector, stranger));
        stakeAdmin.stakeNotifyReward(10_000 ether);

        stakeAdmin.stakeSetNotifier(stranger, true);
        assertTrue(stakeView.stakeIsNotifier(stranger));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakeNotifyTooSmall.selector, 9990 ether, 10_000 ether));
        stakeAdmin.stakeNotifyReward(9990 ether);
        vm.prank(stranger);
        vm.expectEmit(true, false, false, true, diamond);
        emit ITgStakingEvents.StakeRewardAdded(stranger, 10_000 ether);
        stakeAdmin.stakeNotifyReward(10_000 ether);
        assertEq(stakeView.stakeStats().rewardPot, 10_000 ether);
        assertEq(stakeView.stakeStats().totalRewardsFunded, 10_000 ether);
    }

    function test_ADirectTransferToTheEscrowIsNotFunding() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        giveSend(stakingEscrow(), 50_000 ether); // a mistake, not a notify
        vm.warp(block.timestamp + 1 days);
        assertEq(stakeView.stakePending(id), 0);
        // the owner can send it on to the treasury, never the principal
        uint256 swept = stakeAdmin.stakeSweep(SEND);
        assertEq(swept, 50_000 ether);
        assertEq(bal(treasury, SEND), 50_000 ether);
        vm.expectRevert(abi.encodeWithSelector(StakeNothingToSweep.selector, SEND));
        stakeAdmin.stakeSweep(SEND);
        vm.expectRevert(abi.encodeWithSelector(StakeCannotSweepUnique.selector, stakeId(id)));
        stakeAdmin.stakeSweep(stakeId(id));
        assertSolvent();
    }

    /// @dev Regression for the original `StakingRewardLib`: the source capped each
    ///      tick to `balance - staked - IOUs` without subtracting rewards already
    ///      accrued, so three stakers were all promised the same 1,000 SEND;
    ///      the first claimant took it and the others got IOUs that paid 0
    ///      until someone topped up the whole deficit.
    function test_RegressionEmittedRewardsAreReservedNotPromisedTwice() public {
        stakeAdmin.stakeSetRewardRate(10 ether);
        fundStaking(10_000 ether);
        uint256 a = lockAs(alice, 10_000 ether, 30 days);
        uint256 b = lockAs(bob, 10_000 ether, 30 days);
        uint256 c = lockAs(carol, 10_000 ether, 30 days);
        vm.warp(block.timestamp + 10_000); // 10,000 SEND of rate, 1,000 in the pot

        uint256 pa = stakeView.stakePending(a);
        uint256 pb = stakeView.stakePending(b);
        uint256 pc = stakeView.stakePending(c);
        assertLe(pa + pb + pc, 10_000 ether, "never more than was funded");
        assertApproxEqAbs(pa + pb + pc, 10_000 ether, 1e4); // floor dust only
        assertEq(pa, pb);
        assertEq(pb, pc);

        vm.prank(alice);
        vm.expectEmit(false, false, false, true, diamond);
        emit ITgStakingEvents.StakePotShortfall(90_000 ether); // nothing is minted
        assertEq(stake.stakeClaim(a), pa);
        vm.prank(bob);
        assertEq(stake.stakeClaim(b), pb, "the second claimant is paid in full");
        vm.prank(carol);
        assertEq(stake.stakeClaim(c), pc, "and the third");
        assertSolvent();
        assertEq(stakeView.stakeStats().rewardPot, 0);

        // the stream simply pauses until the pot is topped up: no deadlock
        vm.warp(block.timestamp + 100);
        assertEq(stakeView.stakePending(a), 0);
        fundStaking(10_000 ether);
        vm.warp(block.timestamp + 30);
        uint256 w = (10_000 ether * boostFor(30 days)) / 10000;
        assertEq(stakeView.stakePending(a), share(10 ether, 30, 3 * w, w));
        assertSolvent();
    }

    /// @dev Regression for the original `Staking` / the original `StakingRewardLib`:
    ///      an expired lock kept its full boost (rewards and voting power) until
    ///      someone kicked it. Here nobody touches anything for 30 days.
    function test_RegressionAnExpiredLockStopsEarningAndVotingWithoutAKick() public {
        fundStaking(30_000_000 ether); // more than 30 days of the rate
        uint256 t0 = block.timestamp;
        uint256 a = lockAs(alice, 10_000 ether, 7 days); // 400 weight
        uint256 b = lockAs(bob, 10_000 ether, MAX_LOCK); // 4000 weight
        vm.warp(t0 + 30 days);

        uint256 inc1 = (7 days * RATE * 1e18) / 44_000 ether;
        uint256 inc2 = (23 days * RATE * 1e18) / 40_000 ether;
        assertEq(stakeView.stakePending(a), (4000 ether * inc1) / 1e18, "alice earns for 7 days only");
        assertEq(stakeView.stakePending(b), (40_000 ether * (inc1 + inc2)) / 1e18, "bob earns everything after");

        assertEq(stakeView.stakeVotingPower(alice), 0);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 7 days - 1), 4000 ether);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 7 days), 0);
        assertEq(stakeView.stakeTotalVotingPower(), 40_000 ether);
        assertEq(stakeView.stakeTotalVotingPowerAt(t0 + 7 days - 1), 44_000 ether);
        assertEq(stakeView.stakeTotalVotingPowerAt(t0 + 7 days), 40_000 ether);
        assertEq(stakeView.stakeStats().totalBoosted, 40_000 ether);

        // once something touches the stream the same history is in storage
        vm.prank(bob);
        stake.stakeClaim(b);
        assertEq(stakeView.stakeTotalVotingPowerAt(t0 + 7 days - 1), 44_000 ether);
        assertEq(stakeView.stakeTotalVotingPowerAt(t0 + 7 days), 40_000 ether);
        assertEq(stakeView.stakeTotalVotingPowerAt(t0 + 20 days), 40_000 ether);
        vm.prank(alice);
        assertEq(stake.stakeClaim(a), (4000 ether * inc1) / 1e18);
        vm.prank(alice);
        stakeExit.stakeWithdraw(a);
        assertEq(bal(alice, SEND), 10_000 ether + (4000 ether * inc1) / 1e18);
        assertSolvent();
    }

    function test_ExpiryInsideOneDayIsOrderedExactly() public {
        fundStaking(10_000_000 ether);
        uint256 t0 = block.timestamp;
        uint256 a = lockAs(alice, 10_000 ether, 7 days); // ends t0+7d
        vm.warp(t0 + 1 hours);
        uint256 b = lockAs(bob, 10_000 ether, 7 days); // ends t0+7d+1h
        vm.warp(t0 + 30 days);
        // [t0, t0+1h): alice alone (400); [t0+1h, t0+7d): both (800);
        // [t0+7d, t0+7d+1h): bob alone (400); then nobody
        uint256 i1 = (1 hours * RATE * 1e18) / 4000 ether;
        uint256 i2 = ((7 days - 1 hours) * RATE * 1e18) / 8000 ether;
        uint256 i3 = (1 hours * RATE * 1e18) / 4000 ether;
        assertEq(stakeView.stakePending(a), (4000 ether * (i1 + i2)) / 1e18);
        assertEq(stakeView.stakePending(b), (4000 ether * (i2 + i3)) / 1e18);
        // emission stops with nobody locked: the pot keeps the rest
        assertEq(stakeView.stakeStats().totalBoosted, 0);
    }

    function test_RewardRateIsBoundedAndForTheOwner() public {
        vm.expectRevert(abi.encodeWithSelector(StakeRateTooHigh.selector, 10 ether + 1, 10 ether));
        stakeAdmin.stakeSetRewardRate(10 ether + 1);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        stakeAdmin.stakeSetRewardRate(1);

        fundStaking(100_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        vm.warp(block.timestamp + 100);
        stakeAdmin.stakeSetRewardRate(5 ether); // settles the old rate first
        vm.warp(block.timestamp + 100);
        uint256 expected = share(RATE, 100, 40_000 ether, 40_000 ether) + share(5 ether, 100, 40_000 ether, 40_000 ether);
        assertApproxEqAbs(stakeView.stakePending(id), expected, 1);
    }

    // ------------------------------------------------------------------
    // top-ups, extensions, auto-max-lock
    // ------------------------------------------------------------------

    function test_IncreaseReRatesTheWholePositionToTheTimeLeft() public {
        fundStaking(1_000_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        vm.warp(block.timestamp + MAX_LOCK - 182 days); // 182 days left
        uint256 pending = stakeView.stakePending(id);
        giveSend(alice, 10_000 ether);
        vm.prank(alice);
        stake.stakeIncreaseAmount(id, 10_000 ether);
        StakePositionView memory v = stakeView.stakePosition(id);
        assertEq(v.amount, 20_000 ether);
        assertEq(v.boostBps, 8335, "the whole position drops to the 182-day boost");
        assertEq(v.boostedAmount, 16_670 ether);
        assertEq(bal(alice, SEND), pending, "claimed first");
        assertEq(stakeView.stakeVotingPower(alice), 16_670 ether);
        assertSolvent();
    }

    function test_IncreaseNeverRaisesTheBoost() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        giveSend(alice, 10_000 ether);
        vm.prank(alice);
        stake.stakeIncreaseAmount(id, 10_000 ether);
        assertEq(stakeView.stakePosition(id).boostBps, boostFor(30 days));
    }

    function test_IncreaseRejectsBadInput() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        giveSend(alice, 100_000_000 ether);
        vm.startPrank(alice);
        vm.expectRevert(StakeZeroAmount.selector);
        stake.stakeIncreaseAmount(id, 0);
        vm.expectRevert(abi.encodeWithSelector(StakeTooSmall.selector, 10 ether, 1000 ether));
        stake.stakeIncreaseAmount(id, 10 ether);
        vm.expectRevert(abi.encodeWithSelector(StakePositionCapExceeded.selector, 100_000_000 ether + 10_000 ether, 100_000_000 ether));
        stake.stakeIncreaseAmount(id, 100_000_000 ether);
        vm.expectRevert(abi.encodeWithSelector(StakeNoPosition.selector, 9));
        stake.stakeIncreaseAmount(9, 1000 ether);
        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(abi.encodeWithSelector(StakeLockExpired.selector, id));
        stake.stakeIncreaseAmount(id, 1000 ether);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(StakeNotPositionOwner.selector, id, bob));
        stake.stakeIncreaseAmount(id, 1000 ether);
    }

    function test_ExtendRestartsTheLockAtTheNewBoost() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        vm.warp(block.timestamp + 10 days);
        vm.prank(alice);
        vm.expectEmit(true, false, false, true, diamond);
        emit ITgStakingEvents.StakeLockExtended(id, 365 days, block.timestamp + 365 days, 12869);
        stake.stakeExtendLock(id, 365 days);
        StakePositionView memory v = stakeView.stakePosition(id);
        assertEq(v.lockEnd, block.timestamp + 365 days);
        assertEq(v.boostBps, 12869);
        assertEq(stakeView.stakeTotalVotingPower(), 12_869 ether);
        // the old end no longer drops anything
        vm.warp(block.timestamp + 25 days);
        assertEq(stakeView.stakeTotalVotingPower(), 12_869 ether);
    }

    function test_ExtendRejectsBadInput() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        uint256 end = block.timestamp + 30 days;
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeLockNotExtended.selector, end, end));
        stake.stakeExtendLock(id, 30 days);
        vm.expectRevert(abi.encodeWithSelector(StakeLockTooLong.selector, MAX_LOCK + 1));
        stake.stakeExtendLock(id, MAX_LOCK + 1);
        vm.warp(end);
        vm.expectRevert(abi.encodeWithSelector(StakeLockExpired.selector, id));
        stake.stakeExtendLock(id, 30 days);
        vm.stopPrank();
    }

    function test_AutoMaxLockCommitsFourYearsAndOffDoesNotShortenIt() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        vm.prank(alice);
        stake.stakeToggleAutoMaxLock(id);
        StakePositionView memory v = stakeView.stakePosition(id);
        assertTrue(v.autoMaxLock);
        assertEq(v.boostBps, 40000);
        assertEq(v.lockEnd, block.timestamp + MAX_LOCK);
        uint256 end = v.lockEnd;

        vm.warp(block.timestamp + 100 days);
        vm.prank(alice);
        stake.stakeClaim(id); // every claim re-extends
        assertEq(stakeView.stakePosition(id).lockEnd, block.timestamp + MAX_LOCK);
        end = block.timestamp + MAX_LOCK;

        vm.prank(alice);
        stake.stakeToggleAutoMaxLock(id);
        v = stakeView.stakePosition(id);
        assertFalse(v.autoMaxLock);
        assertEq(v.lockEnd, end, "turning it off keeps the 4-year lock");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeLockNotExpired.selector, id, end));
        stakeExit.stakeWithdraw(id);
    }

    function test_AutoMaxLockClaimRestoresAnExpiredPosition() public {
        fundStaking(10_000_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        vm.prank(alice);
        stake.stakeToggleAutoMaxLock(id);
        vm.warp(block.timestamp + MAX_LOCK + 10 days); // nobody claimed for over 4 years
        assertEq(stakeView.stakeVotingPower(alice), 0);
        vm.prank(alice);
        stake.stakeClaim(id);
        StakePositionView memory v = stakeView.stakePosition(id);
        assertEq(v.boostBps, 40000);
        assertEq(v.lockEnd, block.timestamp + MAX_LOCK);
        assertEq(stakeView.stakeVotingPower(alice), 40_000 ether);
        assertEq(stakeView.stakeTotalVotingPower(), 40_000 ether);
        // the pot ran dry over the four years; refilled, it earns again from now on
        assertEq(stakeView.stakePending(id), 0);
        fundStaking(10_000 ether);
        vm.warp(block.timestamp + 10);
        assertEq(stakeView.stakePending(id), share(RATE, 10, 40_000 ether, 40_000 ether));
    }

    function test_AutoMaxLockCannotStartOnAnExpiredLock() public {
        uint256 id = lockAs(alice, 10_000 ether, 7 days);
        vm.warp(block.timestamp + 7 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeLockExpired.selector, id));
        stake.stakeToggleAutoMaxLock(id);
    }

    // ------------------------------------------------------------------
    // exits
    // ------------------------------------------------------------------

    function test_WithdrawAfterTheLockReturnsEverything() public {
        fundStaking(100_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, 7 days);
        vm.warp(block.timestamp + 7 days - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeLockNotExpired.selector, id, block.timestamp + 1));
        stakeExit.stakeWithdraw(id);
        vm.warp(block.timestamp + 1);
        uint256 pending = stakeView.stakePending(id);
        assertGt(pending, 0);
        vm.prank(alice);
        assertEq(stakeExit.stakeWithdraw(id), 10_000 ether);
        assertEq(bal(alice, SEND), 10_000 ether + pending);
        assertEq(bal(alice, stakeId(id)), 0);
        assertEq(ledger.totalSupply(stakeId(id)), 0);
        assertFalse(stakeView.stakePosition(id).exists);
        assertEq(stakeView.stakePositionsOf(alice).length, 0);
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 0);
        assertEq(stakeView.stakeStats().totalStaked, 0);
        assertSolvent();
    }

    function test_EarlyWithdrawPaysAFlatQuarterToTheTreasury() public {
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        vm.warp(block.timestamp + MAX_LOCK - 1); // one second before the end: still 25%
        vm.prank(alice);
        vm.expectEmit(true, true, false, true, diamond);
        emit ITgStakingEvents.StakeEarlyWithdrawn(alice, id, 7500 ether, 2500 ether);
        (uint256 received, uint256 penalty) = stakeExit.stakeEarlyWithdraw(id);
        assertEq(received, 7500 ether);
        assertEq(penalty, 2500 ether);
        assertEq(bal(treasury, SEND), 2500 ether);
        assertEq(stakeView.stakeStats().totalPenalties, 2500 ether);
        assertEq(stakeView.stakeTotalVotingPower(), 0);
        assertSolvent();
    }

    function test_EarlyWithdrawAfterTheLockMustUseWithdraw() public {
        uint256 id = lockAs(alice, 10_000 ether, 7 days);
        vm.warp(block.timestamp + 7 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeMustUseWithdraw.selector, id));
        stakeExit.stakeEarlyWithdraw(id);
    }

    function test_ExitsAreForTheLedgerHolderOnly() public {
        uint256 id = lockAs(alice, 10_000 ether, 7 days);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(StakeNotPositionOwner.selector, id, bob));
        stakeExit.stakeEarlyWithdraw(id);
        vm.expectRevert(abi.encodeWithSelector(StakeNotPositionOwner.selector, id, bob));
        stake.stakeClaim(id);
        vm.expectRevert(abi.encodeWithSelector(StakeNoPosition.selector, 99));
        stakeExit.stakeWithdraw(99);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // pause and emergency
    // ------------------------------------------------------------------

    function test_PauseBlocksEntriesButNotClaimsOrExits() public {
        fundStaking(100_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        giveSend(alice, 10_000 ether);
        admin.adminSetPaused(STAKING, true);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        stake.stakeLock(1000 ether, 30 days);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        stake.stakeLockWithHero(1000 ether, 30 days, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        stake.stakeIncreaseAmount(id, 1000 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        stake.stakeExtendLock(id, 60 days);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        stake.stakeToggleAutoMaxLock(id);
        vm.warp(block.timestamp + 1 days);
        assertGt(stake.stakeClaim(id), 0);
        stake.stakeSync(id);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        stakeAdmin.stakeNotifyReward(10_000 ether);
        vm.prank(alice);
        (uint256 received,) = stakeExit.stakeEarlyWithdraw(id);
        assertEq(received, 7500 ether);
    }

    /// @dev Regression for the original `Staking`: pausing opened a
    ///      penalty-free exit for every position (the owner's included).
    function test_RegressionPausingDoesNotOpenAPenaltyFreeExit() public {
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        admin.adminSetPaused(STAKING, true);
        vm.prank(alice);
        vm.expectRevert(StakeNotEmergency.selector);
        stakeExit.stakeEmergencyWithdraw(id);
        vm.prank(alice);
        (uint256 received, uint256 penalty) = stakeExit.stakeEarlyWithdraw(id);
        assertEq(received, 7500 ether);
        assertEq(penalty, 2500 ether);
    }

    uint256 internal bobsLock;
    uint256 internal carolsLock;

    /// @dev Positions opened before the emergency, picked up after it.
    function lockAsBefore(address who) internal view returns (uint256) {
        return who == bob ? bobsLock : carolsLock;
    }

    function test_EmergencyIsDeliberateOneWayAndLetsEveryoneOut() public {
        fundStaking(100_000 ether);
        uint256 a = lockAs(alice, 10_000 ether, MAX_LOCK);
        bobsLock = lockAs(bob, 10_000 ether, MAX_LOCK);
        carolsLock = lockAs(carol, 10_000 ether, MAX_LOCK);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        stakeAdmin.stakeDeclareEmergency();

        vm.expectEmit(false, false, false, true, diamond);
        emit ITgStakingEvents.StakeEmergencyDeclared();
        stakeAdmin.stakeDeclareEmergency();
        vm.expectRevert(StakeEmergencyActive.selector);
        stakeAdmin.stakeDeclareEmergency();

        giveSend(dave, 10_000 ether);
        vm.prank(dave);
        vm.expectRevert(StakeEmergencyActive.selector);
        stake.stakeLock(10_000 ether, 30 days);
        vm.prank(alice);
        vm.expectRevert(StakeEmergencyActive.selector);
        stake.stakeExtendLock(a, MAX_LOCK);
        vm.prank(alice);
        vm.expectRevert(StakeEmergencyActive.selector);
        stake.stakeToggleAutoMaxLock(a);
        StakePositionView memory v = stakeView.stakePosition(a);
        assertTrue(v.canWithdraw);
        assertEq(v.earlyExitPenalty, 0);

        vm.warp(block.timestamp + 1 days);
        uint256 pending = stakeView.stakePending(a);
        vm.prank(alice);
        assertEq(stakeExit.stakeEmergencyWithdraw(a), 10_000 ether);
        assertEq(bal(alice, SEND), 10_000 ether + pending);
        assertEq(bal(treasury, SEND), 0);

        // the ordinary exits agree with the view: no penalty, no lock check
        uint256 b = lockAsBefore(bob);
        uint256 c = lockAsBefore(carol);
        vm.prank(bob);
        assertEq(stakeExit.stakeWithdraw(b), 10_000 ether);
        vm.prank(carol);
        (uint256 received, uint256 penalty) = stakeExit.stakeEarlyWithdraw(c);
        assertEq(received, 10_000 ether);
        assertEq(penalty, 0);
        assertEq(bal(treasury, SEND), 0);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakeNoPosition.selector, 99));
        stakeExit.stakeEmergencyWithdraw(99);
        assertSolvent();
    }

    // ------------------------------------------------------------------
    // ledger transfers, the index and voting power
    // ------------------------------------------------------------------

    function test_ATransferredPositionIsControlledByItsNewHolder() public {
        fundStaking(100_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        vm.warp(block.timestamp + 100);
        uint256 pending = stakeView.stakePending(id);
        vm.prank(alice);
        ledger.transfer(bob, stakeId(id), 1);

        // scan-based list is exact at once
        assertEq(stakeView.stakePositionsOf(alice).length, 0);
        assertEq(stakeView.stakePositionsOf(bob)[0], id);
        // live power re-checks the ledger: alice loses it at once, bob gets it on sync
        assertEq(stakeView.stakeVotingPower(alice), 0);
        assertEq(stakeView.stakeVotingPower(bob), 0);
        assertEq(stakeView.stakePosition(id).votingHolder, alice);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeNotPositionOwner.selector, id, alice));
        stake.stakeClaim(id);

        // the unclaimed reward went with the position
        vm.prank(bob);
        assertEq(stake.stakeClaim(id), pending + share(RATE, 0, 1, 0));
        assertEq(bal(bob, SEND), pending);
        assertEq(stakeView.stakeVotingPower(bob), 40_000 ether);
        assertEq(stakeView.stakePosition(id).votingHolder, bob);
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 0);
        assertEq(stakeView.stakeVotingPositionsOf(bob)[0], id);
    }

    function test_AnyoneDropsAStaleRecordOnlyTheHolderAdopts() public {
        uint256 id = lockAs(alice, 10_000 ether, MAX_LOCK);
        uint256 t1 = block.timestamp;
        vm.warp(t1 + 10);
        vm.prank(alice);
        ledger.transfer(bob, stakeId(id), 1);
        vm.warp(t1 + 20);
        vm.expectEmit(true, true, true, false, diamond);
        emit ITgStakingEvents.StakeSynced(id, alice, address(0));
        vm.prank(stranger);
        assertTrue(stake.stakeSync(id), "the stale record goes");
        vm.prank(stranger);
        assertFalse(stake.stakeSync(id), "but a stranger cannot record it for bob");
        assertEq(stakeView.stakePosition(id).votingHolder, address(0));
        assertEq(stakeView.stakeVotingPower(bob), 0);
        vm.warp(t1 + 30);
        vm.expectEmit(true, true, true, false, diamond);
        emit ITgStakingEvents.StakeSynced(id, address(0), bob);
        vm.prank(bob);
        assertTrue(stake.stakeSync(id));
        vm.prank(bob);
        assertFalse(stake.stakeSync(id));
        assertEq(stakeView.stakeVotingPower(bob), 40_000 ether);
        assertEq(stakeView.stakeVotingPowerAt(bob, t1 + 29), 0);
        assertEq(stakeView.stakeVotingPowerAt(bob, t1 + 30), 40_000 ether);
        assertEq(stakeView.stakeVotingPowerAt(alice, t1 + 5), 40_000 ether);
        assertEq(stakeView.stakeVotingPowerAt(alice, t1 + 20), 0);
        vm.expectRevert(abi.encodeWithSelector(StakeNoPosition.selector, 42));
        stake.stakeSync(42);
    }

    /// @dev Review finding: a position gifted to someone and recorded for them
    ///      by a third party could dilute their boost and fill their 50 slots.
    ///      Gifts now count only once the holder adopts them.
    function test_AGiftedPositionCountsOnlyOnceAdopted() public {
        lockAs(alice, 10_000 ether, MAX_LOCK); // alice's own 4.0x lock
        uint256 gift = lockAs(carol, 1000 ether, 7 days); // 0.4x
        vm.prank(carol);
        ledger.transfer(alice, stakeId(gift), 1);
        lockAs(carol, 1000 ether, 7 days); // carol's own action drops her stale record
        vm.prank(stranger);
        stake.stakeSync(gift);
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 1);
        (uint256 bps,) = stakeView.stakeBoostOf(alice);
        assertEq(bps, 40000, "alice's boost is untouched");
        assertEq(stakeView.stakePositionsOf(alice).length, 2, "but she holds it");
    }

    function test_SyncRefusesAHolderWithFiftyRecords() public {
        giveSend(bob, 50_000 ether);
        vm.startPrank(bob);
        for (uint256 i; i < 50; ++i) {
            stake.stakeLock(1000 ether, 30 days);
        }
        vm.stopPrank();
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        vm.prank(alice);
        ledger.transfer(bob, stakeId(id), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(StakeTooManyPositions.selector, bob));
        stake.stakeSync(id);
        // alice's own next action drops her stale record: unrecorded, never stuck
        lockAs(alice, 1000 ether, 30 days);
        assertEq(stakeView.stakePosition(id).votingHolder, address(0));
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 1);
        // bob can still use it, and record it once he has room
        vm.startPrank(bob);
        stakeExit.stakeEarlyWithdraw(1);
        stake.stakeSync(id);
        vm.stopPrank();
        assertEq(stakeView.stakePosition(id).votingHolder, bob);
    }

    function test_VotingHistoryFollowsEveryChange() public {
        uint256 t0 = block.timestamp;
        uint256 id = lockAs(alice, 10_000 ether, 30 days); // 400 + boost
        uint256 w1 = (10_000 ether * boostFor(30 days)) / 10000;
        vm.warp(t0 + 1 days);
        vm.prank(alice);
        stake.stakeExtendLock(id, MAX_LOCK);
        vm.warp(t0 + 2 days);
        lockAs(alice, 5000 ether, 7 days);
        vm.warp(t0 + 3 days);

        assertEq(stakeView.stakeVotingPowerAt(alice, t0 - 1), 0);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0), w1);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 1 days - 1), w1);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 1 days), 40_000 ether);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 2 days), 42_000 ether);
        assertEq(stakeView.stakeVotingPower(alice), 42_000 ether);
        assertEq(stakeView.stakeNumCheckpoints(alice), 3);
        (uint256 bps, uint256 until) = stakeView.stakeBoostOf(alice);
        assertEq(bps, 28000);
        assertEq(until, t0 + 9 days);
        // the 7-day lock leaves the history at its end, untouched
        vm.warp(t0 + 10 days);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 9 days - 1), 42_000 ether);
        assertEq(stakeView.stakeVotingPowerAt(alice, t0 + 9 days), 40_000 ether);
        assertEq(stakeView.stakeVotingPower(alice), 40_000 ether);
        vm.expectRevert(abi.encodeWithSelector(StakeFutureLookup.selector, block.timestamp + 1));
        stakeView.stakeVotingPowerAt(alice, block.timestamp + 1);
        vm.expectRevert(abi.encodeWithSelector(StakeFutureLookup.selector, block.timestamp + 1));
        stakeView.stakeTotalVotingPowerAt(block.timestamp + 1);
    }

    // ------------------------------------------------------------------
    // the expiry schedule stays cheap to walk (review findings)
    // ------------------------------------------------------------------

    /// @dev Review finding: every one-second extension used to leave a dead
    ///      time in the schedule, and re-adding the same time listed it again,
    ///      so a cheap loop could make the walk exceed the block gas limit.
    ///      A time is now listed only while weight ends there.
    function test_RegressionMovingALockLeavesNothingBehind() public {
        fundStaking(10_000_000 ether);
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        vm.startPrank(alice);
        for (uint256 i = 1; i <= 300; ++i) {
            stake.stakeExtendLock(id, 30 days + i); // a new end every time
        }
        vm.stopPrank();
        uint256 a2 = lockAs(bob, 10_000 ether, MAX_LOCK);
        vm.prank(bob);
        stake.stakeToggleAutoMaxLock(a2);
        for (uint256 i; i < 300; ++i) {
            vm.prank(bob);
            stake.stakeClaim(a2); // the same end re-added each time
        }
        vm.warp(block.timestamp + 31 days);
        uint256 g = gasleft();
        vm.prank(bob);
        stake.stakeClaim(a2);
        assertLt(g - gasleft(), 1_000_000, "one real lock end to process");
    }

    function test_ALongBacklogIsWalkedInSteps() public {
        fundStaking(10_000_000 ether);
        address[3] memory who = [alice, bob, carol];
        uint256 n;
        for (uint256 k; k < 3; ++k) {
            giveSend(who[k], 50 * 1000 ether);
            vm.startPrank(who[k]);
            for (uint256 i; i < 50 && n < 140; ++i) {
                stake.stakeLock(1000 ether, 7 days + n); // 140 different lock ends
                ++n;
            }
            vm.stopPrank();
        }
        uint256 keep = lockAs(dave, 10_000 ether, MAX_LOCK);
        vm.warp(block.timestamp + 8 days);
        uint256 pending = stakeView.stakePending(keep);
        vm.prank(dave);
        vm.expectRevert(StakeCatchUpNeeded.selector);
        stake.stakeClaim(keep);
        vm.prank(stranger);
        assertFalse(stake.stakeCatchUp(100));
        vm.prank(stranger);
        assertTrue(stake.stakeCatchUp(100));
        assertEq(stakeView.stakePending(keep), pending, "stepping changes nothing");
        vm.prank(dave);
        assertEq(stake.stakeClaim(keep), pending);
        assertSolvent();
    }

    // ------------------------------------------------------------------
    // access control on the remaining setters
    // ------------------------------------------------------------------

    function test_SettersAreForTheOwner() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        stakeAdmin.stakeSetMaxStakePerPosition(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        stakeAdmin.stakeSetMaxTotalStaked(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        stakeAdmin.stakeSetNotifier(stranger, true);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        stakeAdmin.stakeSweep(SEND);
        vm.stopPrank();
        vm.expectRevert(StakeCapZero.selector);
        stakeAdmin.stakeSetMaxStakePerPosition(0);
        vm.expectRevert(StakeCapZero.selector);
        stakeAdmin.stakeSetMaxTotalStaked(0);
        stakeAdmin.stakeSetMaxStakePerPosition(70 ether);
        stakeAdmin.stakeSetMaxTotalStaked(80 ether);
        assertEq(stakeView.stakeConfig().maxStakePerPosition, 70 ether);
        assertEq(stakeView.stakeConfig().maxTotalStaked, 80 ether);
    }

    // ------------------------------------------------------------------
    // fuzz: the books always balance and nobody is paid more than was funded
    // ------------------------------------------------------------------

    function testFuzz_StakingStaysSolvent(uint256 seed) public {
        stakeAdmin.stakeSetRewardRate(bound(seed, 1, 10 ether));
        fundStaking(50_000 ether);
        address[4] memory who = [alice, bob, carol, dave];
        uint256[] memory ids = new uint256[](8);
        uint256 n;
        for (uint256 i; i < 8; ++i) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            vm.warp(block.timestamp + (r % 20 days));
            address w = who[r % 4];
            uint256 amount = 1000 ether + ((r >> 8) % 50_000 ether);
            uint256 duration = 7 days + ((r >> 16) % (MAX_LOCK - 7 days));
            ids[n++] = lockAs(w, amount, duration);
            if ((r >> 24) % 3 == 0) {
                uint256 pick = ids[(r >> 32) % n];
                address holder = ledger.ledgerOwnerOf(stakeId(pick));
                vm.prank(holder);
                stake.stakeClaim(pick);
            }
            assertSolvent();
        }
        vm.warp(block.timestamp + 5 * 365 days);
        uint256 sumPending;
        for (uint256 i; i < n; ++i) {
            sumPending += stakeView.stakePending(ids[i]);
        }
        StakeStats memory s = stakeView.stakeStats();
        assertLe(sumPending, s.rewardsReserved, "pending is covered");
        for (uint256 i; i < n; ++i) {
            address holder = ledger.ledgerOwnerOf(stakeId(ids[i]));
            vm.prank(holder);
            stakeExit.stakeWithdraw(ids[i]);
        }
        s = stakeView.stakeStats();
        assertEq(s.totalStaked, 0);
        assertEq(s.totalBoosted, 0);
        assertLe(s.totalRewardsPaid, 50_000 ether);
        assertEq(s.totalRewardsPaid + s.rewardPot + s.rewardsReserved, 50_000 ether);
        assertSolvent();
    }
}
