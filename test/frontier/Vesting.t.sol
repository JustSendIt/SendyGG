// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrontierF1Fixture} from "./FrontierF1Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {VestingFacet} from "../../contracts/frontier/VestingFacet.sol";
import {VestingViewFacet} from "../../contracts/frontier/VestingViewFacet.sol";
import {VestingInit} from "../../contracts/frontier/init/VestingInit.sol";
import "../../contracts/frontier/libraries/LibFrVesting.sol";

contract VestingTest is FrontierF1Fixture {
    VestingFacet internal vest;
    VestingViewFacet internal views;
    bytes32 internal constant MODULE = "frontier.vesting";

    uint64 internal constant DAY = 1 days;
    uint256 internal constant AMT = 1_000_000 ether;

    function setUp() public {
        setUpSend();
        cutVesting();
        vest = VestingFacet(diamond);
        views = VestingViewFacet(diamond);
        vm.warp(T0);
        giveSend(alice, 100_000_000 ether);
        giveSend(bob, 100_000_000 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    /// @dev Alice puts AMT into a schedule for `to`: start now, `cliff` then `duration`.
    function create(address to, uint64 cliff, uint64 duration) internal returns (uint256 id) {
        vm.prank(alice);
        id = vest.vestingCreate(to, AMT, uint64(block.timestamp), cliff, duration);
    }

    function assertBooks() internal view {
        VestingTotalsView memory t = views.vestingTotals();
        assertEq(bal(esc(), SEND), t.held, "escrow = books");
        assertEq(t.held, t.deposited - t.released);
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaults() public view {
        VestingConfigView memory c = views.vestingConfig();
        assertEq(c.minDuration, 1 days);
        assertEq(c.maxDuration, 4 * 365 days);
        assertEq(c.maxDurationCap, 3650 days);
        assertEq(c.maxStartDelay, 365 days);
        assertEq(c.maxBackdate, 30 days);
        assertEq(c.minAmount, 100_000 ether);
        assertEq(c.maxPerBeneficiary, 20);
        assertEq(c.maxPerBeneficiaryCap, 100);
        assertEq(c.createFee, 0);
        assertEq(c.maxCreateFee, 0.02 ether);
        assertEq(c.escrow, esc());
        assertEq(views.vestingCount(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        VestingInit again = new VestingInit();
        vm.expectRevert(VestingAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(VestingInit.initVesting, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initVesting();
    }

    // ------------------------------------------------------------------
    // the happy path
    // ------------------------------------------------------------------

    function test_CreateMovesSendIntoEscrowAndListsTheSchedule() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IVestingEvents.VestingCreated(1, alice, carol, AMT, uint64(T0), uint64(T0 + 10 * DAY), uint64(T0 + 100 * DAY));
        uint256 id = create(carol, 10 * DAY, 100 * DAY);
        assertEq(id, 1);
        VestingScheduleView memory v = views.vestingSchedule(1);
        assertEq(v.id, 1);
        assertEq(v.creator, alice);
        assertEq(v.beneficiary, carol);
        assertEq(v.start, T0);
        assertEq(v.cliff, T0 + 10 * DAY);
        assertEq(v.end, T0 + 100 * DAY);
        assertEq(v.amount, AMT);
        assertEq(v.released, 0);
        assertEq(v.vested, 0);
        assertEq(v.releasable, 0);
        assertEq(v.locked, AMT);
        assertFalse(v.cliffReached);
        assertFalse(v.fullyVested);
        assertFalse(v.finished);
        assertEq(views.vestingSchedulesOf(carol).length, 1);
        assertEq(views.vestingScheduleDetailsOf(carol)[0].amount, AMT);
        (uint256[] memory page, uint256 total) = views.vestingCreatedBy(alice, 0, 10);
        assertEq(total, 1);
        assertEq(page[0], 1);
        assertEq(bal(alice, SEND), 100_000_000 ether - AMT);
        assertEq(bal(esc(), SEND), AMT);
        VestingTotalsView memory t = views.vestingTotals();
        assertEq(t.schedules, 1);
        assertEq(t.deposited, AMT);
        assertEq(t.held, AMT);
        assertBooks();
    }

    function test_NothingBeforeTheCliffThenLinearFromTheStart() public {
        uint256 id = create(carol, 10 * DAY, 100 * DAY);
        vm.warp(T0 + 10 * DAY - 1);
        assertEq(views.vestingSchedule(id).vested, 0);
        vm.expectRevert(abi.encodeWithSelector(VestingCliffNotReached.selector, id, uint64(T0 + 10 * DAY)));
        vest.vestingRelease(id);
        // at the cliff, the tenth that built up behind it is payable at once
        vm.warp(T0 + 10 * DAY);
        assertEq(views.vestingSchedule(id).releasable, AMT / 10);
        assertTrue(views.vestingSchedule(id).cliffReached);
        vm.prank(dave); // anyone may crank it; it pays the beneficiary
        assertEq(vest.vestingRelease(id), AMT / 10);
        assertEq(bal(carol, SEND), AMT / 10);
        assertEq(bal(dave, SEND), 0);
        vm.expectRevert(abi.encodeWithSelector(VestingNothingToRelease.selector, id));
        vest.vestingRelease(id);
        vm.warp(T0 + 55 * DAY);
        assertEq(vest.vestingRelease(id), (AMT * 55) / 100 - AMT / 10);
        assertEq(bal(carol, SEND), (AMT * 55) / 100);
        assertEq(views.vestingVestedAt(id, uint64(T0 + 75 * DAY)), (AMT * 75) / 100);
        assertEq(views.vestingVestedAt(id, uint64(T0)), 0);
        assertEq(views.vestingVestedAt(id, uint64(T0 + 1000 * DAY)), AMT);
        assertBooks();
    }

    function test_TheLastReleaseFinishesTheScheduleAndUnlistsIt() public {
        uint256 id = create(carol, 0, 30 * DAY);
        vm.warp(T0 + 30 * DAY);
        vm.expectEmit(true, true, true, true, diamond);
        emit IVestingEvents.VestingReleased(id, carol, address(this), AMT, true);
        assertEq(vest.vestingRelease(id), AMT);
        VestingScheduleView memory v = views.vestingSchedule(id);
        assertTrue(v.finished);
        assertTrue(v.fullyVested);
        assertEq(v.released, AMT);
        assertEq(v.locked, 0);
        assertEq(views.vestingSchedulesOf(carol).length, 0);
        assertEq(bal(carol, SEND), AMT);
        assertEq(bal(esc(), SEND), 0);
        vm.expectRevert(abi.encodeWithSelector(VestingNothingToRelease.selector, id));
        vest.vestingRelease(id);
        assertBooks();
    }

    function test_ReleaseAllPaysEveryRipeScheduleAndSkipsTheRest() public {
        uint256 a = create(carol, 0, 10 * DAY); // linear, no cliff
        uint256 b = create(carol, 20 * DAY, 40 * DAY); // cliff not reached at day 10
        uint256 c = create(carol, 0, 5 * DAY); // finished by day 10
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(VestingNothingToRelease.selector, 0));
        vest.vestingReleaseAll(carol);
        vm.warp(T0 + 10 * DAY);
        vm.prank(dave);
        assertEq(vest.vestingReleaseAll(carol), 2 * AMT);
        assertEq(bal(carol, SEND), 2 * AMT);
        uint256[] memory open = views.vestingSchedulesOf(carol);
        assertEq(open.length, 1);
        assertEq(open[0], b);
        assertTrue(views.vestingSchedule(a).finished);
        assertTrue(views.vestingSchedule(c).finished);
        vm.warp(T0 + 30 * DAY);
        assertEq(vest.vestingReleaseAll(carol), (AMT * 30) / 40);
        assertBooks();
    }

    function test_BackdatingUpToAMonthIsAllowedAndPartlyVestedAtOnce() public {
        vm.prank(alice);
        uint256 id = vest.vestingCreate(carol, AMT, uint64(T0 - 30 * DAY), 0, 60 * DAY);
        assertEq(views.vestingSchedule(id).releasable, AMT / 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VestingInvalidStart.selector, uint64(T0 - 30 * DAY - 1)));
        vest.vestingCreate(carol, AMT, uint64(T0 - 30 * DAY - 1), 0, 60 * DAY);
    }

    function test_AFutureStartVestsNothingUntilItComes() public {
        vm.prank(alice);
        uint256 id = vest.vestingCreate(carol, AMT, uint64(T0 + 365 days), 0, 10 * DAY);
        vm.warp(T0 + 365 days - 1);
        assertEq(views.vestingSchedule(id).vested, 0);
        vm.warp(T0 + 365 days + 5 * DAY);
        assertEq(views.vestingSchedule(id).releasable, AMT / 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VestingInvalidStart.selector, uint64(block.timestamp + 365 days + 1)));
        vest.vestingCreate(carol, AMT, uint64(block.timestamp + 365 days + 1), 0, 10 * DAY);
    }

    // ------------------------------------------------------------------
    // no revoke: nothing but the beneficiary ever receives a schedule's SEND
    // ------------------------------------------------------------------

    function test_TheCreatorCannotTakeAScheduleBack() public {
        uint256 id = create(carol, 0, 10 * DAY);
        vm.warp(T0 + 5 * DAY);
        uint256 before = bal(alice, SEND);
        vm.prank(alice);
        vest.vestingRelease(id); // the creator can crank it, but carol is paid
        assertEq(bal(alice, SEND), before);
        assertEq(bal(carol, SEND), AMT / 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VestingNotBeneficiary.selector, id, alice));
        vest.vestingTransfer(id, alice);
        // and the diamond owner has no path either: the sweep never touches held SEND
        vm.expectRevert(VestingNothingToSweep.selector);
        vest.vestingSweepStranded(owner);
    }

    // ------------------------------------------------------------------
    // hand-over
    // ------------------------------------------------------------------

    function test_TheBeneficiaryHandsAScheduleOn() public {
        uint256 id = create(carol, 0, 10 * DAY);
        vm.warp(T0 + 2 * DAY);
        vm.prank(carol);
        vm.expectEmit(true, true, true, true, diamond);
        emit IVestingEvents.VestingTransferred(id, carol, bob);
        vest.vestingTransfer(id, bob);
        assertEq(views.vestingSchedulesOf(carol).length, 0);
        assertEq(views.vestingSchedulesOf(bob)[0], id);
        vest.vestingRelease(id);
        assertEq(bal(bob, SEND), 100_000_000 ether + AMT / 5);
        assertEq(bal(carol, SEND), 0);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(VestingNotBeneficiary.selector, id, carol));
        vest.vestingTransfer(id, carol);
    }

    function test_HandOverRefusals() public {
        uint256 id = create(carol, 0, 10 * DAY);
        vm.startPrank(carol);
        vm.expectRevert(VestingZeroAddress.selector);
        vest.vestingTransfer(id, address(0));
        vm.expectRevert(abi.encodeWithSelector(VestingBadBeneficiary.selector, esc()));
        vest.vestingTransfer(id, esc());
        vm.expectRevert(abi.encodeWithSelector(VestingBadBeneficiary.selector, carol));
        vest.vestingTransfer(id, carol);
        vm.expectRevert(abi.encodeWithSelector(VestingNoSuchSchedule.selector, 9));
        vest.vestingTransfer(9, bob);
        vm.stopPrank();
        vm.warp(T0 + 10 * DAY);
        vest.vestingRelease(id);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(VestingFinished.selector, id));
        vest.vestingTransfer(id, bob);
        // the receiver's limit holds for hand-overs too
        vest.vestingSetLimits(365 days, 1);
        create(dave, 0, 10 * DAY);
        uint256 y = create(carol, 0, 10 * DAY); // carol's first schedule is finished: her slot is free
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(VestingTooManySchedules.selector, dave, 1));
        vest.vestingTransfer(y, dave);
    }

    // ------------------------------------------------------------------
    // every refusal of create
    // ------------------------------------------------------------------

    function test_CreateRefusals() public {
        vm.startPrank(alice);
        uint64 t = uint64(T0);
        vm.expectRevert(VestingZeroAddress.selector);
        vest.vestingCreate(address(0), AMT, t, 0, 10 * DAY);
        vm.expectRevert(abi.encodeWithSelector(VestingBadBeneficiary.selector, esc()));
        vest.vestingCreate(esc(), AMT, t, 0, 10 * DAY);
        vm.expectRevert(abi.encodeWithSelector(VestingAmountTooSmall.selector, 100_000 ether - 1, 100_000 ether));
        vest.vestingCreate(carol, 100_000 ether - 1, t, 0, 10 * DAY);
        vm.expectRevert(abi.encodeWithSelector(VestingInvalidDuration.selector, DAY - 1, DAY, uint64(4 * 365 days)));
        vest.vestingCreate(carol, AMT, t, 0, DAY - 1);
        vm.expectRevert(
            abi.encodeWithSelector(VestingInvalidDuration.selector, uint64(4 * 365 days + 1), DAY, uint64(4 * 365 days))
        );
        vest.vestingCreate(carol, AMT, t, 0, 4 * 365 days + 1);
        vm.expectRevert(abi.encodeWithSelector(VestingInvalidCliff.selector, 10 * DAY + 1, 10 * DAY));
        vest.vestingCreate(carol, AMT, t, 10 * DAY + 1, 10 * DAY);
        vm.expectRevert(
            abi.encodeWithSelector(
                LedgerInsufficientBalance.selector, alice, SEND, 100_000_000 ether, 100_000_001 ether
            )
        );
        vest.vestingCreate(carol, 100_000_001 ether, t, 0, 10 * DAY);
        // the boundaries themselves are fine
        vest.vestingCreate(carol, 100_000 ether, t, DAY, DAY);
        vest.vestingCreate(carol, AMT, t, 0, 4 * 365 days);
        vm.stopPrank();
    }

    function test_EachBeneficiaryHasALimitAndAFinishedScheduleFreesASlot() public {
        vest.vestingSetLimits(365 days, 2);
        create(carol, 0, DAY);
        create(carol, 0, 10 * DAY);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VestingTooManySchedules.selector, carol, 2));
        vest.vestingCreate(carol, AMT, uint64(T0), 0, DAY);
        vm.warp(T0 + DAY);
        vest.vestingRelease(1);
        assertEq(create(carol, 0, DAY), 3);
        assertEq(views.vestingCount(), 3);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerSettersAreOwnerOnlyAndBounded() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vest.vestingSetLimits(365 days, 5);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vest.vestingSetCreateFee(0.01 ether);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vest.vestingSweepStranded(alice);
        vm.stopPrank();

        vm.expectRevert(abi.encodeWithSelector(VestingLimitOutOfRange.selector, DAY - 1, DAY, 3650 days));
        vest.vestingSetLimits(DAY - 1, 5);
        vm.expectRevert(abi.encodeWithSelector(VestingLimitOutOfRange.selector, 3650 days + 1, DAY, 3650 days));
        vest.vestingSetLimits(3650 days + 1, 5);
        vm.expectRevert(abi.encodeWithSelector(VestingLimitOutOfRange.selector, 0, 1, 100));
        vest.vestingSetLimits(365 days, 0);
        vm.expectRevert(abi.encodeWithSelector(VestingLimitOutOfRange.selector, 101, 1, 100));
        vest.vestingSetLimits(365 days, 101);
        vm.expectRevert(abi.encodeWithSelector(VestingFeeAboveCap.selector, 0.02 ether + 1, 0.02 ether));
        vest.vestingSetCreateFee(0.02 ether + 1);
        vm.expectRevert(VestingZeroAddress.selector);
        vest.vestingSweepStranded(address(0));

        vest.vestingSetLimits(3650 days, 100);
        VestingConfigView memory c = views.vestingConfig();
        assertEq(c.maxDuration, 3650 days);
        assertEq(c.maxPerBeneficiary, 100);
        // ten years is now allowed; existing schedules never change
        vm.prank(alice);
        vest.vestingCreate(carol, AMT, uint64(T0), 0, 3650 days);
    }

    function test_TheCreateFeeGoesToTheTreasuryInLedgerEth() public {
        vest.vestingSetCreateFee(0.01 ether);
        admin.adminSetTreasury(dave);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, ETH, 0, 0.01 ether));
        vest.vestingCreate(carol, AMT, uint64(T0), 0, DAY);
        giveEth(alice, 1 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit IVestingEvents.VestingCreateFeePaid(alice, dave, 0.01 ether);
        create(carol, 0, DAY);
        assertEq(bal(dave, ETH), 0.01 ether);
        assertEq(bal(alice, ETH), 0.99 ether);
        assertEq(views.vestingConfig().createFee, 0.01 ether);
    }

    function test_PauseStopsNewSchedulesOnly() public {
        uint256 id = create(carol, 0, 10 * DAY);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vest.vestingCreate(carol, AMT, uint64(T0), 0, DAY);
        vm.warp(T0 + 5 * DAY);
        vest.vestingRelease(id);
        vm.warp(T0 + 6 * DAY);
        assertEq(vest.vestingReleaseAll(carol), AMT / 10);
        vm.prank(carol);
        vest.vestingTransfer(id, bob);
        assertEq(bal(carol, SEND), (AMT * 6) / 10);
    }

    function test_StraySendCanBeSweptAndNothingElse() public {
        create(carol, 0, 10 * DAY);
        vm.prank(bob);
        ledger.transfer(esc(), SEND, 7 ether);
        assertEq(vest.vestingSweepStranded(dave), 7 ether);
        assertEq(bal(dave, SEND), 7 ether);
        vm.expectRevert(VestingNothingToSweep.selector);
        vest.vestingSweepStranded(dave);
        assertBooks();
    }

    function test_ViewsOfUnknownThings() public {
        vm.expectRevert(abi.encodeWithSelector(VestingNoSuchSchedule.selector, 0));
        views.vestingSchedule(0);
        vm.expectRevert(abi.encodeWithSelector(VestingNoSuchSchedule.selector, 1));
        views.vestingVestedAt(1, uint64(T0));
        vm.expectRevert(abi.encodeWithSelector(VestingNoSuchSchedule.selector, 1));
        vest.vestingRelease(1);
        assertEq(views.vestingSchedulesOf(carol).length, 0);
        (uint256[] memory page, uint256 total) = views.vestingCreatedBy(alice, 0, 5);
        assertEq(page.length, 0);
        assertEq(total, 0);
    }

    function test_CreatedByPagesThroughACreatorsSchedules() public {
        for (uint256 i = 0; i < 5; ++i) create(carol, 0, DAY);
        (uint256[] memory page, uint256 total) = views.vestingCreatedBy(alice, 1, 3);
        assertEq(total, 5);
        assertEq(page.length, 3);
        assertEq(page[0], 2);
        assertEq(page[2], 4);
        (page,) = views.vestingCreatedBy(alice, 4, 10);
        assertEq(page.length, 1);
        assertEq(page[0], 5);
        (page,) = views.vestingCreatedBy(alice, 5, 10);
        assertEq(page.length, 0);
    }

    // ------------------------------------------------------------------
    // value conservation
    // ------------------------------------------------------------------

    function testFuzz_ReleasesNeverExceedTheAmountAndAllOfItArrives(
        uint96 amount,
        uint32 cliff,
        uint32 duration,
        uint32 step1,
        uint32 step2
    ) public {
        uint256 a = bound(uint256(amount), 100_000 ether, 50_000_000 ether);
        uint64 d = uint64(bound(uint256(duration), 1 days, 4 * 365 days));
        uint64 c = uint64(bound(uint256(cliff), 0, d));
        vm.prank(alice);
        uint256 id = vest.vestingCreate(carol, a, uint64(T0), c, d);
        uint256 last;
        uint256 t = T0;
        uint32[2] memory steps = [step1, step2];
        for (uint256 i = 0; i < 2; ++i) {
            t += bound(uint256(steps[i]), 0, d);
            vm.warp(t);
            uint256 v = views.vestingVestedAt(id, uint64(t));
            assertGe(v, last, "vesting never goes backwards");
            assertLe(v, a);
            last = v;
            if (views.vestingSchedule(id).releasable != 0) vest.vestingRelease(id);
            assertEq(bal(carol, SEND), v);
            assertBooks();
        }
        vm.warp(T0 + d);
        if (views.vestingSchedule(id).releasable != 0) vest.vestingRelease(id);
        assertEq(bal(carol, SEND), a, "everything arrives by the end");
        assertEq(bal(esc(), SEND), 0);
        assertBooks();
    }
}
