// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrF4Fixture} from "./FrF4Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused, ReentrantCall} from "../../contracts/libraries/LibGuard.sol";
import {
    StakePositionView, StakeStats, StakeNotPositionOwner
} from "../../contracts/farms/libraries/LibSendStaking.sol";
import {RestakingInit} from "../../contracts/frontier/init/RestakingInit.sol";
import "../../contracts/frontier/libraries/LibFrRestaking.sol";

contract RestakingTest is FrF4Fixture {
    bytes32 internal constant MODULE = "frontier.restaking";
    bytes32 internal constant STAKING = "farms.staking";
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant RATE = 8_243_000_000_000_000_000; // staking's launch rate, SEND/s

    function setUp() public {
        setUpF4();
        fundStaking(500_000_000 ether);
        giveEth(owner, 100 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.restaking");
    }

    function stakingEsc() internal pure returns (address) {
        return LibLedger.escrow("farms.staking");
    }

    function deposit(address who, uint256 id) internal {
        vm.prank(who);
        shrine.restakingDeposit(id);
    }

    function harvest(address who, uint256 id)
        internal
        returns (uint256 harvested, uint256 compounded, uint256 paidOut, uint256 bonus)
    {
        vm.prank(who);
        return shrine.restakingHarvest(id);
    }

    function pos(uint256 id) internal view returns (StakePositionView memory) {
        return stakeView.stakePosition(id);
    }

    /// @dev The shrine's escrow holds exactly its books, and the staking
    ///      module's escrow exactly its principal, pot and reserved rewards.
    function assertBooks() internal view {
        RestakingStats memory r = shrineView.restakingStats();
        assertEq(bal(esc(), ETH), r.bonusPot + r.bonusReserved, "shrine ETH = pot + reserved");
        assertEq(bal(esc(), SEND), r.banked, "shrine SEND = banked");
        StakeStats memory s = stakeView.stakeStats();
        assertEq(bal(stakingEsc(), SEND), s.totalStaked + s.rewardPot + s.rewardsReserved, "staking SEND books");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitStartsTheBonusStreamEmpty() public view {
        RestakingConfig memory c = shrineView.restakingConfig();
        assertEq(c.maxDepositsPerHolder, 20);
        assertEq(c.maxBonusRate, 0.01 ether);
        assertEq(c.defaultBonusRate, 1e13);
        assertEq(c.minCompound, 1_000 ether);
        assertEq(c.maxAccrueSteps, 128);
        assertEq(c.escrow, esc());
        RestakingStats memory s = shrineView.restakingStats();
        assertEq(s.bonusRate, 1e13);
        assertEq(s.bonusPot, 0);
        assertEq(s.deposits, 0);
        assertEq(shrineView.restakingCount(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RestakingInit again = new RestakingInit();
        vm.expectRevert(RestakingAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RestakingInit.initRestaking, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRestaking();
    }

    // ------------------------------------------------------------------
    // deposits
    // ------------------------------------------------------------------

    function test_DepositHandsThePositionToTheShrine() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        uint256 boosted = (100_000 ether * boostFor(YEAR)) / 10_000;
        assertEq(stakeView.stakeVotingPower(alice), boosted);
        deposit(alice, id);

        assertEq(ledger.ledgerOwnerOf(stakeId(id)), esc(), "the shrine holds it");
        assertEq(stakeView.stakeVotingPower(alice), 0, "it left alice's voting record");
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 0);
        (uint256 power, uint256 until) = shrineView.restakingPowerOf(alice);
        assertEq(power, 0, "a deposit made this second counts from the next one");
        vm.warp(block.timestamp + 1);
        (power, until) = shrineView.restakingPowerOf(alice);
        assertEq(power, boosted);
        assertEq(until, pos(id).lockEnd);

        RestakingDepositView memory d = shrineView.restakingDepositOf(id);
        assertTrue(d.held);
        assertEq(d.holder, alice);
        assertEq(d.depositedAt, block.timestamp - 1);
        assertFalse(d.payout, "compounds by default");
        assertEq(d.amount, 100_000 ether);
        assertEq(d.boosted, boosted);
        assertEq(d.weight, boosted);
        assertEq(shrineView.restakingDepositsOf(alice).length, 1);
        assertEq(shrineView.restakingDepositViewsOf(alice)[0].positionId, id);
        assertEq(shrineView.restakingCount(), 1);
        assertEq(shrineView.restakingAt(0).positionId, id);
        assertEq(shrineView.restakingStats().totalWeight, boosted);
        assertBooks();
    }

    function test_DepositRefusals() public {
        uint256 id = lockAs(alice, 10_000 ether, 30 days);
        vm.expectRevert(abi.encodeWithSelector(RestakingNoPosition.selector, 99));
        deposit(alice, 99);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotPositionOwner.selector, id, bob));
        deposit(bob, id);

        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        deposit(alice, id);
        admin.adminSetPaused(MODULE, false);

        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(abi.encodeWithSelector(RestakingLockExpired.selector, id));
        deposit(alice, id);

        uint256 id2 = lockAs(alice, 10_000 ether, 30 days);
        deposit(alice, id2);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotPositionOwner.selector, id2, alice));
        deposit(alice, id2); // the shrine holds it now

        uint256 id3 = lockAs(bob, 10_000 ether, 30 days);
        stakeAdmin.stakeDeclareEmergency();
        vm.expectRevert(RestakingStakingEmergency.selector);
        deposit(bob, id3);
    }

    function test_AHolderKeepsAtMostTwentyPositionsHere() public {
        for (uint256 i; i < 20; ++i) {
            deposit(alice, lockAs(alice, 1_000 ether, 30 days));
        }
        uint256 extra = lockAs(alice, 1_000 ether, 30 days);
        vm.expectRevert(abi.encodeWithSelector(RestakingTooManyDeposits.selector, alice, 20));
        deposit(alice, extra);
        assertEq(shrineView.restakingDepositsOf(alice).length, 20);
    }

    function test_TheShrinesPositionsAreOutOfTheHoldersReach() public {
        uint256 id = lockAs(alice, 10_000 ether, YEAR);
        deposit(alice, id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(StakeNotPositionOwner.selector, id, alice));
        stake.stakeClaim(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotHolder.selector, id, bob));
        shrine.restakingHarvest(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotHolder.selector, id, bob));
        shrine.restakingWithdraw(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotHolder.selector, id, bob));
        shrine.restakingSetPayout(id, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotDeposited.selector, 77));
        shrine.restakingHarvest(77);
        // anyone may sync it: nothing changes, nobody adopts it
        vm.prank(bob);
        assertFalse(stake.stakeSync(id));
        assertEq(stakeView.stakeVotingPower(bob), 0);
    }

    // ------------------------------------------------------------------
    // harvesting and compounding
    // ------------------------------------------------------------------

    function test_HarvestCompoundsTheRewardIntoThePosition() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        uint256 lockEnd = pos(id).lockEnd;
        vm.warp(block.timestamp + 1 days);

        RestakingProjection memory pj = shrineView.restakingProjection(id);
        assertApproxEqAbs(pj.pendingReward, RATE * 1 days, 1e6, "sole staker earns the whole stream");
        assertEq(uint8(pj.blocker), uint8(RestakingBlocker.None));
        assertEq(pj.compoundable, pj.pendingReward);
        assertEq(pj.amountAfter, 100_000 ether + pj.pendingReward);
        uint256 reRated = boostFor(lockEnd - block.timestamp);
        assertEq(pj.boostNow, boostFor(YEAR));
        assertEq(pj.boostAfter, reRated, "a top-up re-rates the whole position to the time left");
        assertEq(pj.boostedAfter, (pj.amountAfter * reRated) / 10_000);
        assertEq(pj.lockEndAfter, lockEnd);

        uint256 aliceSend = bal(alice, SEND);
        uint256 stakedBefore = stakeView.stakeStats().totalStaked;
        (uint256 harvested, uint256 compounded, uint256 paidOut,) = harvest(alice, id);
        assertEq(harvested, pj.pendingReward);
        assertEq(compounded, harvested);
        assertEq(paidOut, 0);
        assertEq(bal(alice, SEND), aliceSend, "nothing paid out in compound mode");
        StakePositionView memory p = pos(id);
        assertEq(p.amount, pj.amountAfter);
        assertEq(p.boostBps, reRated);
        assertEq(p.boostedAmount, pj.boostedAfter);
        assertEq(p.pendingReward, 0);
        assertEq(stakeView.stakeStats().totalStaked, stakedBefore + compounded);
        RestakingDepositView memory d = shrineView.restakingDepositOf(id);
        assertEq(d.banked, 0);
        assertEq(d.harvested, harvested);
        assertEq(d.compounded, compounded);
        assertEq(d.weight, p.boostedAmount, "the bonus weight follows the new boost");
        RestakingStats memory s = shrineView.restakingStats();
        assertEq(s.totalHarvested, harvested);
        assertEq(s.totalCompounded, compounded);
        assertEq(s.totalWeight, p.boostedAmount);
        assertBooks();
    }

    function test_SmallHarvestsAreBankedUntilTheyReachTheStakingFloor() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        vm.warp(block.timestamp + 60); // ~494.6 SEND, under the 1,000 SEND top-up floor
        assertEq(uint8(shrineView.restakingProjection(id).blocker), uint8(RestakingBlocker.BelowMinimum));
        (uint256 harvested, uint256 compounded,,) = harvest(alice, id);
        assertGt(harvested, 0);
        assertEq(compounded, 0);
        assertEq(shrineView.restakingDepositOf(id).banked, harvested);
        assertEq(pos(id).amount, 100_000 ether);
        assertBooks();

        vm.warp(block.timestamp + 120);
        (uint256 h2, uint256 c2,,) = harvest(alice, id);
        assertEq(c2, harvested + h2, "the banked SEND joins the next top-up");
        assertEq(pos(id).amount, 100_000 ether + c2);
        assertEq(shrineView.restakingDepositOf(id).banked, 0);
        assertBooks();
    }

    function test_PayoutModePaysTheHolderInstead() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        vm.warp(block.timestamp + 60);
        harvest(alice, id); // banked
        uint256 banked = shrineView.restakingDepositOf(id).banked;
        uint256 before = bal(alice, SEND);
        vm.prank(alice);
        shrine.restakingSetPayout(id, true);
        assertEq(bal(alice, SEND), before + banked, "switching to payout pays the banked SEND");
        assertEq(uint8(shrineView.restakingProjection(id).blocker), uint8(RestakingBlocker.PayoutMode));

        vm.warp(block.timestamp + 1 days);
        (uint256 harvested, uint256 compounded, uint256 paidOut,) = harvest(alice, id);
        assertEq(compounded, 0);
        assertEq(paidOut, harvested);
        assertEq(bal(alice, SEND), before + banked + harvested);
        assertEq(pos(id).amount, 100_000 ether);
        assertTrue(shrineView.restakingDepositOf(id).payout);
        assertEq(shrineView.restakingStats().totalPaidOut, banked + harvested);
        vm.prank(alice);
        shrine.restakingSetPayout(id, false);
        assertFalse(shrineView.restakingDepositOf(id).payout);
        assertBooks();
    }

    function test_TopUpsFollowTheStakingModulesPauseAndOwnPause() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        vm.warp(block.timestamp + 1 days);
        admin.adminSetPaused(STAKING, true);
        assertEq(uint8(shrineView.restakingProjection(id).blocker), uint8(RestakingBlocker.StakingPaused));
        (uint256 h, uint256 c,,) = harvest(alice, id); // claims work while staking is paused
        assertGt(h, 0);
        assertEq(c, 0);
        assertEq(shrineView.restakingDepositOf(id).banked, h);
        admin.adminSetPaused(STAKING, false);

        admin.adminSetPaused(MODULE, true);
        assertEq(uint8(shrineView.restakingProjection(id).blocker), uint8(RestakingBlocker.ShrinePaused));
        (, c,,) = harvest(alice, id);
        assertEq(c, 0);
        admin.adminSetPaused(MODULE, false);

        (uint256 h2, uint256 c2,,) = harvest(alice, id);
        assertEq(c2, h + h2, "everything banked compounds once both reopen");
        assertBooks();
    }

    function test_AnEndedLockBanksAndAnEmergencyBlocksTopUps() public {
        uint256 id = lockAs(alice, 100_000 ether, 30 days);
        deposit(alice, id);
        vm.warp(block.timestamp + 31 days);
        assertEq(uint8(shrineView.restakingProjection(id).blocker), uint8(RestakingBlocker.LockEnded));
        (uint256 h, uint256 c,,) = harvest(alice, id);
        assertGt(h, 0, "the reward up to the lock end is collected");
        assertEq(c, 0);
        assertEq(shrineView.restakingDepositOf(id).weight, 0, "an ended lock earns no bonus");

        uint256 id2 = lockAs(bob, 100_000 ether, YEAR);
        deposit(bob, id2);
        vm.warp(block.timestamp + 1 days);
        stakeAdmin.stakeDeclareEmergency();
        assertEq(uint8(shrineView.restakingProjection(id2).blocker), uint8(RestakingBlocker.StakingEmergency));
        (, c,,) = harvest(bob, id2);
        assertEq(c, 0);
        assertBooks();
    }

    function test_TheStakingCapsLimitTopUps() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        stakeAdmin.stakeSetMaxStakePerPosition(100_500 ether); // 500 SEND of room, under the floor
        vm.warp(block.timestamp + 1 days);
        assertEq(uint8(shrineView.restakingProjection(id).blocker), uint8(RestakingBlocker.CapReached));
        (uint256 h, uint256 c,,) = harvest(alice, id);
        assertEq(c, 0);
        stakeAdmin.stakeSetMaxStakePerPosition(150_000 ether); // 50,000 of room: a partial top-up
        (, c,,) = harvest(alice, id);
        assertEq(c, 50_000 ether);
        assertEq(pos(id).amount, 150_000 ether);
        assertEq(shrineView.restakingDepositOf(id).banked, h - 50_000 ether);
        assertBooks();
    }

    function test_AutoMaxLockPositionsReExtendAndKeepFourX() public {
        uint256 id = lockAs(alice, 100_000 ether, 30 days);
        vm.prank(alice);
        stake.stakeToggleAutoMaxLock(id);
        assertEq(pos(id).boostBps, 40_000);
        deposit(alice, id);
        vm.warp(block.timestamp + 10 days);
        RestakingProjection memory pj = shrineView.restakingProjection(id);
        assertEq(pj.boostAfter, 40_000);
        assertEq(pj.lockEndAfter, block.timestamp + MAX_LOCK);
        harvest(alice, id);
        StakePositionView memory p = pos(id);
        assertEq(p.lockEnd, block.timestamp + MAX_LOCK, "the harvest's claim re-extended it");
        assertEq(p.boostBps, 40_000);
        assertEq(p.amount, pj.amountAfter);
        assertEq(shrineView.restakingDepositOf(id).weight, p.boostedAmount);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // the ETH bonus stream
    // ------------------------------------------------------------------

    function test_TheBonusStreamSplitsByWeightAndStopsAtEachLockEnd() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, 30 days);
        deposit(alice, a);
        deposit(bob, b);
        shrine.restakingFundBonus(40 ether); // 40 days at the default rate is 34.56 ETH
        uint256 wa = pos(a).boostedAmount;
        uint256 wb = pos(b).boostedAmount;
        uint256 t0 = block.timestamp;

        vm.warp(t0 + 1 days);
        uint256 total = 1e13 * 1 days;
        assertApproxEqAbs(shrineView.restakingPendingBonus(a), (total * wa) / (wa + wb), 1e6);
        assertApproxEqAbs(shrineView.restakingPendingBonus(b), (total * wb) / (wa + wb), 1e6);

        // bob's lock ends at 30 days: from then on alice earns it all
        vm.warp(t0 + 40 days);
        uint256 bobShare = (1e13 * 30 days * wb) / (wa + wb);
        assertApproxEqAbs(shrineView.restakingPendingBonus(b), bobShare, 1e7);
        uint256 aliceShare = (1e13 * 30 days * wa) / (wa + wb) + 1e13 * 10 days;
        assertApproxEqAbs(shrineView.restakingPendingBonus(a), aliceShare, 1e7);
        assertEq(shrineView.restakingStats().totalWeight, wa);

        uint256 before = bal(bob, ETH);
        (,,, uint256 bonus) = harvest(bob, b);
        assertApproxEqAbs(bonus, bobShare, 1e7);
        assertEq(bal(bob, ETH), before + bonus);
        assertEq(shrineView.restakingPendingBonus(b), 0);
        assertEq(shrineView.restakingStats().totalBonusPaid, bonus);
        assertBooks();
    }

    function test_TheBonusNeverPaysMoreThanWasFunded() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, a);
        shrine.restakingFundBonus(0.1 ether); // 10,000 s at the default rate
        vm.warp(block.timestamp + 1 days);
        assertLe(shrineView.restakingPendingBonus(a), 0.1 ether, "capped to the pot");
        assertApproxEqAbs(shrineView.restakingPendingBonus(a), 0.1 ether, 1e6);
        (,,, uint256 bonus) = harvest(alice, a);
        assertLe(bonus, 0.1 ether);
        assertApproxEqAbs(bonus, 0.1 ether, 1e6);
        assertEq(shrineView.restakingStats().bonusPot, 0);
        assertBooks();
        // a refill resumes it
        shrine.restakingFundBonus(1 ether);
        vm.warp(block.timestamp + 100);
        assertApproxEqAbs(shrineView.restakingPendingBonus(a), 1e13 * 100, 1e6);
    }

    function test_FundingWrapsEthAndIsRefusedWhenPausedOrZero() public {
        vm.deal(carol, 2 ether);
        vm.prank(carol);
        shrine.restakingFundBonus{value: 2 ether}(1.5 ether);
        assertEq(bal(carol, ETH), 0.5 ether, "the unused value stays in carol's ledger");
        RestakingStats memory s = shrineView.restakingStats();
        assertEq(s.bonusPot, 1.5 ether);
        assertEq(s.totalBonusFunded, 1.5 ether);
        vm.prank(carol);
        vm.expectRevert(RestakingZeroAmount.selector);
        shrine.restakingFundBonus(0);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        shrine.restakingFundBonus(1 ether);
    }

    // ------------------------------------------------------------------
    // withdrawals
    // ------------------------------------------------------------------

    function test_WithdrawReturnsThePositionBankedSendAndBonus() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        shrine.restakingFundBonus(1 ether);
        vm.warp(block.timestamp + 60);
        harvest(alice, id); // ~494 SEND banked
        vm.warp(block.timestamp + 1 days);
        uint256 banked = shrineView.restakingDepositOf(id).banked;
        uint256 bonusDue = shrineView.restakingPendingBonus(id);
        uint256 pending = pos(id).pendingReward;
        uint256 sendBefore = bal(alice, SEND);
        uint256 ethBefore = bal(alice, ETH);

        admin.adminSetPaused(MODULE, true); // withdrawals work while paused
        vm.prank(alice);
        (uint256 bankedPaid, uint256 bonus) = shrine.restakingWithdraw(id);
        assertEq(bankedPaid, banked);
        assertEq(bonus, bonusDue);
        assertEq(bal(alice, SEND), sendBefore + banked);
        assertEq(bal(alice, ETH), ethBefore + bonus);
        assertEq(ledger.ledgerOwnerOf(stakeId(id)), alice);
        assertEq(stakeView.stakeVotingPower(alice), pos(id).boostedAmount, "back in alice's voting record");
        assertEq(pos(id).pendingReward, pending, "the staking reward travels with the position");
        assertFalse(shrineView.restakingDepositOf(id).held);
        assertEq(shrineView.restakingCount(), 0);
        assertEq(shrineView.restakingDepositsOf(alice).length, 0);
        assertEq(shrineView.restakingStats().totalWeight, 0);
        (uint256 power,) = shrineView.restakingPowerOf(alice);
        assertEq(power, 0);
        assertBooks();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RestakingNotDeposited.selector, id));
        shrine.restakingWithdraw(id);
        // alice can claim it herself again
        vm.prank(alice);
        assertEq(stake.stakeClaim(id), pending);
    }

    function test_WithdrawWorksInAnEmergencySoThePositionCanExit() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        stakeAdmin.stakeDeclareEmergency();
        vm.prank(alice);
        shrine.restakingWithdraw(id);
        uint256 before = bal(alice, SEND);
        vm.prank(alice);
        stakeExit.stakeEmergencyWithdraw(id);
        assertEq(bal(alice, SEND), before + 100_000 ether);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerSetsTheBonusRateWithinItsCap() public {
        shrine.restakingSetBonusRate(0.01 ether);
        assertEq(shrineView.restakingStats().bonusRate, 0.01 ether);
        vm.expectRevert(abi.encodeWithSelector(RestakingRateTooHigh.selector, 0.01 ether + 1, 0.01 ether));
        shrine.restakingSetBonusRate(0.01 ether + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shrine.restakingSetBonusRate(1);
    }

    function test_TheStreamUpToARateChangeIsPaidAtTheOldRate() public {
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, a);
        shrine.restakingFundBonus(50 ether);
        vm.warp(block.timestamp + 1000);
        shrine.restakingSetBonusRate(2e13);
        vm.warp(block.timestamp + 1000);
        assertApproxEqAbs(shrineView.restakingPendingBonus(a), 1e13 * 1000 + 2e13 * 1000, 1e6);
    }

    function test_OwnerSweepsOnlyStrandedValue() public {
        uint256 id = lockAs(alice, 100_000 ether, YEAR);
        deposit(alice, id);
        shrine.restakingFundBonus(1 ether);
        vm.warp(block.timestamp + 60);
        harvest(alice, id); // some SEND banked
        vm.expectRevert(abi.encodeWithSelector(RestakingNothingToSweep.selector, ETH));
        shrine.restakingSweepStranded(ETH, carol);
        vm.expectRevert(abi.encodeWithSelector(RestakingNothingToSweep.selector, SEND));
        shrine.restakingSweepStranded(SEND, carol);
        // plain transfers into the escrow
        giveSend(bob, 7 ether);
        vm.prank(bob);
        ledger.transfer(esc(), SEND, 7 ether);
        giveEth(bob, 3 ether);
        vm.prank(bob);
        ledger.transfer(esc(), ETH, 3 ether);
        assertEq(shrine.restakingSweepStranded(SEND, carol), 7 ether);
        assertEq(shrine.restakingSweepStranded(ETH, carol), 3 ether);
        assertEq(bal(carol, SEND), 7 ether);
        assertEq(bal(carol, ETH), 3 ether);
        assertBooks();
        // a position handed in is on the books: never swept
        vm.expectRevert(abi.encodeWithSelector(RestakingNothingToSweep.selector, stakeId(id)));
        shrine.restakingSweepStranded(stakeId(id), carol);
        // a position sent straight to the escrow is not: it goes to `to`, into its veSEND
        uint256 stray = lockAs(bob, 10_000 ether, YEAR);
        vm.prank(bob);
        ledger.transfer(esc(), stakeId(stray), 1);
        assertEq(shrine.restakingSweepStranded(stakeId(stray), carol), 1);
        assertEq(ledger.ledgerOwnerOf(stakeId(stray)), carol);
        assertEq(stakeView.stakeVotingPower(carol), pos(stray).boostedAmount, "adopted into carol's record");
        assertEq(stakeView.stakeVotingPower(bob), 0);
        // anything else sent there
        uint256 lpLike = LibLedger.makeId(LibLedger.KIND_LP, 7);
        mintTo(esc(), lpLike, 3);
        assertEq(shrine.restakingSweepStranded(lpLike, carol), 3);
        vm.expectRevert(RestakingZeroAddress.selector);
        shrine.restakingSweepStranded(SEND, address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shrine.restakingSweepStranded(SEND, alice);
    }

    // ------------------------------------------------------------------
    // the stream's bookkeeping
    // ------------------------------------------------------------------

    function test_CatchUpWalksALongBacklogOfLockEnds() public {
        shrine.restakingFundBonus(10 ether);
        for (uint256 i; i < 20; ++i) {
            deposit(alice, lockAs(alice, 1_000 ether, 8 days + i * 1 hours));
        }
        vm.warp(block.timestamp + 30 days);
        assertFalse(shrine.restakingCatchUp(5));
        assertTrue(shrine.restakingCatchUp(100));
        assertEq(shrineView.restakingStats().totalWeight, 0);
        assertBooks();
    }

    function test_ValueIsConservedOverAMixedStory() public {
        shrine.restakingFundBonus(5 ether);
        uint256 a = lockAs(alice, 200_000 ether, 2 * YEAR);
        uint256 b = lockAs(bob, 50_000 ether, 60 days);
        uint256 c = lockAs(carol, 75_000 ether, YEAR);
        deposit(alice, a);
        deposit(bob, b);
        vm.prank(bob);
        shrine.restakingSetPayout(b, true);
        for (uint256 i; i < 6; ++i) {
            vm.warp(block.timestamp + 11 days);
            harvest(alice, a);
            harvest(bob, b);
            if (i == 2) deposit(carol, c);
            if (i > 2) harvest(carol, c);
            assertBooks();
        }
        vm.prank(bob);
        shrine.restakingWithdraw(b);
        vm.prank(alice);
        shrine.restakingWithdraw(a);
        assertBooks();
        RestakingStats memory s = shrineView.restakingStats();
        assertEq(s.totalBonusFunded, 5 ether);
        assertLe(s.totalBonusPaid + s.bonusPot + s.bonusReserved, 5 ether);
        assertEq(s.totalBonusPaid + s.bonusPot + s.bonusReserved, 5 ether, "funded = paid + pot + reserved");
        // the staking lock is free again after every shrine call
        lockAs(alice, 1_000 ether, 30 days);
    }

    function test_TheStakingLockGuardsTheShrine() public {
        // the shrine enters the staking module's lock; with it held, it refuses
        uint256 id = lockAs(alice, 10_000 ether, YEAR);
        vm.store(diamond, _lockSlot(STAKING), bytes32(uint256(2)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ReentrantCall.selector, STAKING));
        shrine.restakingDeposit(id);
    }

    /// @dev LibGuard's `locks[lock]` slot.
    function _lockSlot(bytes32 lock) internal pure returns (bytes32) {
        bytes32 base = 0x6e9efacf0660a71df75c3da84d46067813e7f1db77fe8357c46ce3aa01354f00;
        return keccak256(abi.encode(lock, base));
    }
}
