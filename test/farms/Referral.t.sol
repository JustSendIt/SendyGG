// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./base/FbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IVotingPower} from "../../contracts/interfaces/IVotingPower.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {ReferralInit, ReferralAlreadyInitialized} from "../../contracts/farms/init/ReferralInit.sol";
import {
    ITgReferralEvents,
    ReferralInfoView,
    ReferralConfigView,
    ReferralSelfReferral,
    ReferralZeroAddress,
    ReferralAlreadyReferred,
    ReferralNoReferrerSet,
    ReferralSameReferrer,
    ReferralBanned,
    ReferralCircular,
    ReferralCooldown,
    ReferralAgeTooRecent,
    ReferralNothingToClaim,
    ReferralFeeOutOfRange,
    ReferralForfeitureConditionsNotMet,
    ReferralForfeitGracePending,
    ReferralNotBanned,
    ReferralAlreadyBanned,
    ReferralNotMarked,
    ReferralStillBelowThreshold,
    ReferralNotBelowThreshold,
    ReferralNotArmed
} from "../../contracts/farms/libraries/LibSendReferral.sol";

contract ReferralTest is FbFixture {
    bytes32 internal constant REF = "farms.referral";
    address internal carol = makeAddr("carol");

    function setUp() public {
        setUpTb(false);
        seedPool(1_000_000 ether, 100 ether);
        setPower(bob, 10_000 ether);
    }

    /// @dev `who` swaps `eth` ETH for SEND through the fee router (fee 0.5%).
    function _swap(address who, uint256 eth) internal {
        giveEth(who, eth);
        vm.prank(who);
        router.feeRouterSwap(ethToSend(), eth, 0, who, 50);
    }

    // ------------------------------------------------------------------
    // setting a referrer
    // ------------------------------------------------------------------

    function test_SetReferrerOnce() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralReferrerSet(alice, bob);
        vm.prank(alice);
        referral.referralSet(bob);
        ReferralInfoView memory a = referral.referralInfo(alice);
        assertEq(a.referrer, bob);
        assertEq(a.lastReferrerChange, START);
        assertEq(a.nextReferrerChangeAt, START + 30 days);
        ReferralInfoView memory b = referral.referralInfo(bob);
        assertEq(b.totalReferred, 1);
        assertEq(b.registeredAt, START);
        assertEq(b.claimableAt, START + 7 days);
        assertEq(b.lastClaimTime, START, "the forfeiture clock starts at the first referral");
        assertTrue(b.qualified);
        assertEq(b.votingPower, 10_000 ether);
        address[] memory list = referral.referralRefereesOf(bob);
        assertEq(list.length, 1);
        assertEq(list[0], alice);
        assertEq(referral.referralCount(), 1);
        assertEq(referral.referralAt(0).account, bob);

        vm.startPrank(alice);
        vm.expectRevert(ReferralAlreadyReferred.selector);
        referral.referralSet(carol);
        vm.expectRevert(ReferralSelfReferral.selector);
        referral.referralSet(alice);
        vm.expectRevert(ReferralZeroAddress.selector);
        referral.referralSet(address(0));
        vm.stopPrank();
    }

    function test_CyclesAreRefused() public {
        vm.prank(alice);
        referral.referralSet(bob);
        vm.prank(bob);
        referral.referralSet(carol);
        vm.prank(carol);
        vm.expectRevert(ReferralCircular.selector);
        referral.referralSet(alice); // carol -> alice -> bob -> carol
        vm.prank(carol);
        vm.expectRevert(ReferralCircular.selector);
        referral.referralSet(bob); // carol -> bob -> carol
    }

    function test_UpdateAfterThirtyDays() public {
        vm.prank(alice);
        vm.expectRevert(ReferralNoReferrerSet.selector);
        referral.referralUpdate(bob);
        vm.prank(alice);
        referral.referralSet(bob);
        vm.prank(alice);
        vm.expectRevert(ReferralSameReferrer.selector);
        referral.referralUpdate(bob);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ReferralCooldown.selector, START + 30 days));
        referral.referralUpdate(carol);
        vm.warp(START + 30 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralReferrerUpdated(alice, bob, carol);
        vm.prank(alice);
        referral.referralUpdate(carol);
        assertEq(referral.referralInfo(alice).referrer, carol);
        assertEq(referral.referralInfo(bob).totalReferred, 0);
        assertEq(referral.referralRefereesOf(bob).length, 0);
        assertEq(referral.referralRefereesOf(carol)[0], alice);
        assertEq(referral.referralInfo(carol).registeredAt, START + 30 days);
        assertEq(referral.referralCount(), 2);
    }

    function test_RefereeListStaysConsistent() public {
        address[4] memory users = [alice, carol, makeAddr("u3"), makeAddr("u4")];
        for (uint256 i; i < 4; ++i) {
            vm.prank(users[i]);
            referral.referralSet(bob);
        }
        vm.warp(START + 30 days);
        vm.prank(carol);
        referral.referralUpdate(stranger);
        address[] memory list = referral.referralRefereesOf(bob);
        assertEq(list.length, 3);
        assertEq(list[0], alice);
        assertEq(list[1], users[3], "swap-and-pop");
        assertEq(list[2], users[2]);
        vm.prank(users[3]);
        referral.referralUpdate(stranger);
        list = referral.referralRefereesOf(bob);
        assertEq(list.length, 2);
        assertEq(list[1], users[2]);
    }

    function test_PauseBlocksNewReferralsNotClaims() public {
        vm.prank(alice);
        referral.referralSet(bob);
        _swap(alice, 1 ether);
        admin.adminSetPaused(REF, true);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, REF));
        referral.referralSet(bob);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, REF));
        referral.referralUpdate(carol);
        vm.warp(START + 7 days);
        vm.prank(bob);
        assertEq(referral.referralClaim(), 0.001 ether, "claims stay open");
    }

    // ------------------------------------------------------------------
    // earning and claiming
    // ------------------------------------------------------------------

    function test_ReferrerEarnsTwentyPercentAndClaimsAfterSevenDays() public {
        vm.prank(alice);
        referral.referralSet(bob);
        assertEq(referral.referralPreviewShare(alice, 0.005 ether), 0.001 ether);
        giveEth(alice, 1 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralFeeRecorded(alice, bob, 0.005 ether, 0.001 ether);
        vm.prank(alice);
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 50);
        _swap(alice, 2 ether);
        ReferralInfoView memory b = referral.referralInfo(bob);
        assertEq(b.pending, 0.003 ether);
        assertEq(b.totalEarned, 0.003 ether);
        assertEq(referral.referralConfig().totalPendingETH, 0.003 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ReferralAgeTooRecent.selector, START + 7 days));
        referral.referralClaim();
        vm.warp(START + 7 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralClaimed(bob, 0.003 ether);
        vm.prank(bob);
        referral.referralClaim();
        assertEq(bal(bob, ETH), 0.003 ether);
        assertEq(referral.referralInfo(bob).pending, 0);
        assertEq(referral.referralInfo(bob).lastClaimTime, START + 7 days);
        vm.prank(bob);
        vm.expectRevert(ReferralNothingToClaim.selector);
        referral.referralClaim();
        vm.prank(carol); // never named as anyone's referrer: nothing earned, not "too recent"
        vm.expectRevert(ReferralNothingToClaim.selector);
        referral.referralClaim();
        assertEscrowsBalanced();
    }

    function test_FeeShareIsConfigurable() public {
        vm.expectRevert(abi.encodeWithSelector(ReferralFeeOutOfRange.selector, 0));
        referral.referralSetFeeBps(0);
        vm.expectRevert(abi.encodeWithSelector(ReferralFeeOutOfRange.selector, 3001));
        referral.referralSetFeeBps(3001);
        referral.referralSetFeeBps(3000);
        assertEq(referral.referralConfig().referralFeeBps, 3000);
        vm.prank(alice);
        referral.referralSet(bob);
        _swap(alice, 1 ether);
        assertEq(referral.referralInfo(bob).pending, 0.0015 ether, "30% of 0.005 ETH");
    }

    function test_BannedOrUnderStakeReferrersEarnNothing() public {
        vm.prank(alice);
        referral.referralSet(bob);
        referral.referralSetBanned(bob, true);
        _swap(alice, 1 ether);
        assertEq(referral.referralInfo(bob).pending, 0);
        assertFalse(referral.referralInfo(bob).qualified);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(ReferralBanned.selector, bob));
        referral.referralSet(bob);
        referral.referralSetBanned(bob, false);
        setPower(bob, 9_999 ether);
        _swap(alice, 1 ether);
        assertEq(referral.referralInfo(bob).pending, 0);
        assertEq(routerAdmin.feeRouterStats().accumulatedETHFees, 0.01 ether, "the share stayed with the stakers");
    }

    /// @dev The referrer check is fail-closed and never reverts a swap: with
    ///      no staking module in the diamond, swaps run and pay no share.
    function test_MissingStakingModuleNeverBreaksASwap() public {
        vm.prank(alice);
        referral.referralSet(bob);
        bytes4[] memory sels = new bytes4[](1);
        sels[0] = IVotingPower.stakeVotingPower.selector;
        IDiamond.FacetCut[] memory cut = new IDiamond.FacetCut[](1);
        cut[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, sels);
        cutter.diamondCut(cut, address(0), "");
        _swap(alice, 1 ether);
        assertEq(referral.referralInfo(bob).pending, 0);
        assertEq(referral.referralInfo(bob).votingPower, 0);
    }

    // ------------------------------------------------------------------
    // marks, bans and forfeiture
    // ------------------------------------------------------------------

    function test_ForfeitStaleReferrerAfterTheSourcesClocks() public {
        address treasury = makeAddr("treasury");
        admin.adminSetTreasury(treasury);
        vm.prank(alice);
        referral.referralSet(bob);
        _swap(alice, 1 ether);
        setPower(bob, 0);
        vm.expectRevert(ReferralForfeitureConditionsNotMet.selector);
        referral.referralForfeit(bob);
        vm.prank(stranger);
        referral.referralMarkBelowStake(bob);
        assertEq(referral.referralInfo(bob).belowStakeMarkedAt, START);
        referral.referralArmForfeiture(bob);
        vm.warp(START + 7 days);
        vm.expectRevert(ReferralForfeitureConditionsNotMet.selector);
        referral.referralForfeit(bob); // not 90 days since the last claim yet
        vm.warp(START + 90 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralRewardsForfeited(bob, treasury, 0.001 ether);
        assertEq(referral.referralForfeit(bob), 0.001 ether);
        assertEq(bal(treasury, ETH), 0.001 ether);
        assertEq(referral.referralInfo(bob).totalForfeited, 0.001 ether);
        assertEq(referral.referralConfig().totalForfeited, 0.001 ether);
        vm.expectRevert(ReferralNothingToClaim.selector);
        referral.referralForfeit(bob);
        assertEscrowsBalanced();
    }

    function test_ForfeitNeedsTheReferrerStillUnderStake() public {
        vm.prank(alice);
        referral.referralSet(bob);
        _swap(alice, 1 ether);
        setPower(bob, 0);
        referral.referralMarkBelowStake(bob);
        referral.referralArmForfeiture(bob);
        setPower(bob, 10_000 ether);
        vm.expectRevert(ReferralNotBelowThreshold.selector);
        referral.referralArmForfeiture(bob);
        vm.warp(START + 90 days);
        vm.expectRevert(ReferralForfeitureConditionsNotMet.selector);
        referral.referralForfeit(bob);
        // back over the minimum: the owner may clear the mark
        referral.referralClearBelowStakeMark(bob);
        assertEq(referral.referralInfo(bob).belowStakeMarkedAt, 0);
        vm.expectRevert(ReferralNotMarked.selector);
        referral.referralClearBelowStakeMark(bob);
        setPower(bob, 0);
        referral.referralMarkBelowStake(bob);
        vm.expectRevert(ReferralStillBelowThreshold.selector);
        referral.referralClearBelowStakeMark(bob);
        vm.expectRevert(ReferralZeroAddress.selector);
        referral.referralArmForfeiture(address(0));
    }

    /// @dev Regression, R3 (low, owner-only, inherited from the source): an
    ///      arm set during one dip stayed live after the referrer recovered,
    ///      so the next one-block dip (a lock lapsing before its re-lock)
    ///      could be forfeited at once, with none of the 7-day grace the owner
    ///      arm exists for. Now anyone disarms a recovered referrer.
    function test_RegressionStaleArmCannotSkipTheGrace() public {
        vm.prank(alice);
        referral.referralSet(bob);
        _swap(alice, 10 ether);
        // episode 1: a short dip; anyone marks, the owner arms
        setPower(bob, 0);
        referral.referralMarkBelowStake(bob);
        referral.referralArmForfeiture(bob);
        // bob re-stakes the same day and disarms (anyone could)
        setPower(bob, 10_000 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralForfeitureDisarmed(bob);
        vm.prank(bob);
        referral.referralDisarm(bob);
        assertEq(referral.referralInfo(bob).forfeitureArmedAt, 0);
        vm.warp(block.timestamp + 100 days);
        // episode 2: a momentary dip is not forfeitable at once
        setPower(bob, 0);
        vm.expectRevert(ReferralForfeitureConditionsNotMet.selector);
        referral.referralForfeit(bob);
        // the documented rule still works: a fresh arm, then 7 days
        referral.referralArmForfeiture(bob);
        vm.warp(block.timestamp + 7 days);
        assertGt(referral.referralForfeit(bob), 0);
        assertEscrowsBalanced();
    }

    function test_DisarmNeedsAnArmAndTheMinimum() public {
        vm.expectRevert(ReferralNotArmed.selector);
        referral.referralDisarm(bob);
        setPower(bob, 0);
        referral.referralArmForfeiture(bob);
        vm.prank(stranger);
        vm.expectRevert(ReferralStillBelowThreshold.selector);
        referral.referralDisarm(bob);
        setPower(bob, 10_000 ether);
        vm.prank(stranger);
        referral.referralDisarm(bob);
        assertEq(referral.referralInfo(bob).forfeitureArmedAt, 0);
        vm.expectRevert(ReferralNotArmed.selector);
        referral.referralDisarm(bob);
    }

    /// @dev Regression, R3: clearing the below-stake mark clears the arm too.
    function test_RegressionClearingTheMarkClearsTheArm() public {
        setPower(bob, 0);
        referral.referralMarkBelowStake(bob);
        referral.referralArmForfeiture(bob);
        setPower(bob, 10_000 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgReferralEvents.ReferralForfeitureDisarmed(bob);
        referral.referralClearBelowStakeMark(bob);
        assertEq(referral.referralInfo(bob).forfeitureArmedAt, 0);
        assertEq(referral.referralInfo(bob).belowStakeMarkedAt, 0);
    }

    function test_BannedReferrerForfeitsSevenDaysAfterTheBan() public {
        vm.prank(alice);
        referral.referralSet(bob);
        _swap(alice, 1 ether);
        referral.referralSetBanned(bob, true);
        assertEq(referral.referralInfo(bob).bannedAt, START);
        vm.expectRevert(ReferralAlreadyBanned.selector);
        referral.referralSetBanned(bob, true);
        vm.warp(START + 7 days);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ReferralBanned.selector, bob));
        referral.referralClaim();
        vm.warp(START + 7 days - 1);
        vm.expectRevert(abi.encodeWithSelector(ReferralForfeitGracePending.selector, START + 7 days));
        referral.referralForfeit(bob);
        vm.warp(START + 7 days);
        assertEq(referral.referralForfeit(bob), 0.001 ether);
        referral.referralSetBanned(bob, false);
        vm.expectRevert(ReferralNotBanned.selector);
        referral.referralSetBanned(bob, false);
        vm.expectRevert(ReferralZeroAddress.selector);
        referral.referralSetBanned(address(0), true);
    }

    function test_OnlyTheOwnerAdministers() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        referral.referralArmForfeiture(bob);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        referral.referralForfeit(bob);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        referral.referralSetBanned(bob, true);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        referral.referralClearBelowStakeMark(bob);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        referral.referralSetFeeBps(100);
        vm.stopPrank();
    }

    function test_ConfigAndInit() public {
        ReferralConfigView memory c = referral.referralConfig();
        assertEq(c.referralFeeBps, 2000);
        assertEq(c.maxReferralFeeBps, 3000);
        assertEq(c.minReferralStakePower, 10_000e18);
        assertEq(c.referrerCooldown, 30 days);
        assertEq(c.minReferralAge, 7 days);
        assertEq(c.forfeiturePeriod, 90 days);
        assertEq(c.belowStakeGracePeriod, 7 days);
        assertEq(c.banForfeitGrace, 7 days);
        assertEq(c.escrow, LibLedger.escrow(REF));
        ReferralInit again = new ReferralInit();
        vm.expectRevert(ReferralAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(ReferralInit.initReferral, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initReferral();
    }

    /// @dev The share is exactly fee * bps / 10,000 for any fee and bps.
    function testFuzz_ShareMath(uint96 eth, uint16 bps) public {
        uint256 b = bound(bps, 1, 3000);
        referral.referralSetFeeBps(b);
        vm.prank(alice);
        referral.referralSet(bob);
        uint256 amount = bound(eth, 1e10, 50 ether);
        _swap(alice, amount);
        uint256 fee = (amount * 50) / 10_000;
        if (fee == 0) fee = 1;
        assertEq(referral.referralInfo(bob).pending, (fee * b) / 10_000);
        assertEscrowsBalanced();
    }
}
