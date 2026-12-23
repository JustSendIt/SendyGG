// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrontierF1Fixture} from "./FrontierF1Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LockVaultFacet} from "../../contracts/frontier/LockVaultFacet.sol";
import {LockVaultViewFacet} from "../../contracts/frontier/LockVaultViewFacet.sol";
import {LockVaultInit} from "../../contracts/frontier/init/LockVaultInit.sol";
import "../../contracts/frontier/libraries/LibFrLockVault.sol";

contract LockVaultTest is FrontierF1Fixture {
    LockVaultFacet internal vault;
    LockVaultViewFacet internal views;
    bytes32 internal constant MODULE = "frontier.lockVault";

    uint64 internal constant DAY = 1 days;
    uint256 internal constant AMT = 5_000_000 ether;
    uint256 internal LP;

    function setUp() public {
        setUpSend();
        cutLockVault();
        vault = LockVaultFacet(diamond);
        views = LockVaultViewFacet(diamond);
        vm.warp(T0);
        LP = LibLedger.makeId(LibLedger.KIND_LP, 1);
        giveSend(alice, 100_000_000 ether);
        giveSend(bob, 100_000_000 ether);
        mintTo(alice, LP, 1_000 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function lockAs(address who, uint256 item, uint256 amount, uint256 secs) internal returns (uint256 id) {
        vm.prank(who);
        id = vault.lockVaultLock(item, amount, uint64(block.timestamp + secs));
    }

    function assertBooks(uint256 item) internal view {
        assertEq(bal(esc(), item), views.lockVaultTotalLocked(item), "escrow = books");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaults() public view {
        LockVaultConfigView memory c = views.lockVaultConfig();
        assertEq(c.minLockDuration, 1 days);
        assertEq(c.maxLockDuration, 3650 days);
        assertEq(c.maxLockDurationCap, 3650 days);
        assertEq(c.lockFee, 0);
        assertEq(c.maxLockFee, 0.02 ether);
        assertEq(c.escrow, esc());
        assertEq(views.lockVaultCount(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        LockVaultInit again = new LockVaultInit();
        vm.expectRevert(LockVaultAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(LockVaultInit.initLockVault, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initLockVault();
    }

    function test_OnlyAmountsCanBeLocked() public view {
        assertTrue(views.lockVaultLockable(SEND));
        assertTrue(views.lockVaultLockable(ETH));
        assertTrue(views.lockVaultLockable(LP));
        assertTrue(views.lockVaultLockable(LibLedger.makeId(LibLedger.KIND_ITEM, 3)));
        assertTrue(views.lockVaultLockable(LibLedger.makeId(LibLedger.KIND_TREASURE, 2)));
        assertFalse(views.lockVaultLockable(3)); // kind 0 holds only the two currencies
        assertFalse(views.lockVaultLockable(0));
        assertFalse(views.lockVaultLockable(LibLedger.makeId(LibLedger.KIND_HERO, 1)));
        assertFalse(views.lockVaultLockable(LibLedger.makeId(LibLedger.KIND_GEAR, 1)));
        assertFalse(views.lockVaultLockable(LibLedger.makeId(LibLedger.KIND_STAKE, 1)));
        assertFalse(views.lockVaultLockable(LibLedger.makeId(LibLedger.KIND_DROP, 1 << 64 | 1)));
    }

    // ------------------------------------------------------------------
    // the happy path
    // ------------------------------------------------------------------

    function test_LockSendThenWithdrawItAfterTheUnlockTime() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultLocked(1, alice, SEND, AMT, uint64(T0 + 30 * DAY));
        uint256 id = lockAs(alice, SEND, AMT, 30 * DAY);
        assertEq(id, 1);
        LockVaultLockView memory v = views.lockVaultGet(id);
        assertEq(v.id, 1);
        assertEq(v.owner, alice);
        assertEq(v.pendingOwner, address(0));
        assertEq(v.item, SEND);
        assertEq(v.amount, AMT);
        assertEq(v.lockedAt, T0);
        assertEq(v.unlockAt, T0 + 30 * DAY);
        assertFalse(v.withdrawn);
        assertFalse(v.matured);
        assertEq(v.timeLeft, 30 * DAY);
        assertEq(views.lockVaultLocksOf(alice)[0], id);
        assertEq(views.lockVaultLockDetailsOf(alice)[0].amount, AMT);
        assertEq(views.lockVaultTotalLocked(SEND), AMT);
        assertEq(bal(alice, SEND), 100_000_000 ether - AMT);
        assertBooks(SEND);

        vm.warp(T0 + 30 * DAY - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotMatured.selector, id, uint64(T0 + 30 * DAY)));
        vault.lockVaultWithdraw(id);
        vm.warp(T0 + 30 * DAY);
        assertTrue(views.lockVaultGet(id).matured);
        assertEq(views.lockVaultGet(id).timeLeft, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotOwner.selector, id, bob));
        vault.lockVaultWithdraw(id);
        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultWithdrawn(id, alice, SEND, AMT);
        assertEq(vault.lockVaultWithdraw(id), AMT);
        assertEq(bal(alice, SEND), 100_000_000 ether);
        v = views.lockVaultGet(id);
        assertTrue(v.withdrawn);
        assertEq(v.amount, 0);
        assertEq(views.lockVaultLocksOf(alice).length, 0);
        assertEq(views.lockVaultTotalLocked(SEND), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultAlreadyWithdrawn.selector, id));
        vault.lockVaultWithdraw(id);
        assertBooks(SEND);
    }

    function test_LpSharesAndEthLockToo() public {
        uint256 a = lockAs(alice, LP, 400 ether, 365 days);
        giveEth(bob, 2 ether);
        uint256 b = lockAs(bob, ETH, 1 ether, 10 * DAY);
        assertEq(bal(alice, LP), 600 ether);
        assertEq(views.lockVaultTotalLocked(LP), 400 ether);
        assertEq(views.lockVaultTotalLocked(ETH), 1 ether);
        assertBooks(LP);
        assertBooks(ETH);
        vm.warp(T0 + 365 days);
        vm.prank(alice);
        vault.lockVaultWithdraw(a);
        vm.prank(bob);
        vault.lockVaultWithdraw(b);
        assertEq(bal(alice, LP), 1_000 ether);
        assertEq(bal(bob, ETH), 2 ether);
        assertBooks(LP);
        assertBooks(ETH);
    }

    // ------------------------------------------------------------------
    // lock refusals
    // ------------------------------------------------------------------

    function test_LockRefusals() public {
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 1);
        mintTo(alice, hero, 1);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultItemNotLockable.selector, hero));
        vault.lockVaultLock(hero, 1, uint64(T0 + 10 * DAY));
        vm.expectRevert(abi.encodeWithSelector(LockVaultItemNotLockable.selector, 7));
        vault.lockVaultLock(7, 1, uint64(T0 + 10 * DAY));
        vm.expectRevert(LockVaultZeroAmount.selector);
        vault.lockVaultLock(SEND, 0, uint64(T0 + 10 * DAY));
        vm.expectRevert(
            abi.encodeWithSelector(LockVaultInvalidUnlock.selector, uint64(T0 + DAY - 1), uint64(T0 + DAY), uint64(T0 + 3650 days))
        );
        vault.lockVaultLock(SEND, AMT, uint64(T0 + DAY - 1));
        vm.expectRevert(
            abi.encodeWithSelector(
                LockVaultInvalidUnlock.selector, uint64(T0 + 3650 days + 1), uint64(T0 + DAY), uint64(T0 + 3650 days)
            )
        );
        vault.lockVaultLock(SEND, AMT, uint64(T0 + 3650 days + 1));
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, LP, 1_000 ether, 1_001 ether));
        vault.lockVaultLock(LP, 1_001 ether, uint64(T0 + 10 * DAY));
        // the boundaries themselves are fine
        vault.lockVaultLock(SEND, 1, uint64(T0 + DAY));
        vault.lockVaultLock(SEND, 1, uint64(T0 + 3650 days));
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // increase and extend
    // ------------------------------------------------------------------

    function test_IncreaseAddsUnderTheSameUnlockTime() public {
        uint256 id = lockAs(alice, SEND, AMT, 30 * DAY);
        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultIncreased(id, 1_000 ether, AMT + 1_000 ether);
        vault.lockVaultIncrease(id, 1_000 ether);
        assertEq(views.lockVaultGet(id).amount, AMT + 1_000 ether);
        assertEq(views.lockVaultGet(id).unlockAt, T0 + 30 * DAY);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotOwner.selector, id, bob));
        vault.lockVaultIncrease(id, 1 ether);
        vm.prank(alice);
        vm.expectRevert(LockVaultZeroAmount.selector);
        vault.lockVaultIncrease(id, 0);
        // after the unlock time too (the same as withdrawing and locking again)
        vm.warp(T0 + 40 * DAY);
        vm.prank(alice);
        vault.lockVaultIncrease(id, 1 ether);
        vm.prank(alice);
        assertEq(vault.lockVaultWithdraw(id), AMT + 1_001 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultAlreadyWithdrawn.selector, id));
        vault.lockVaultIncrease(id, 1 ether);
        assertBooks(SEND);
    }

    function test_ExtendOnlyEverMovesTheUnlockLater() public {
        uint256 id = lockAs(alice, SEND, AMT, 30 * DAY);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotExtended.selector, id, uint64(T0 + 30 * DAY), uint64(T0 + 30 * DAY)));
        vault.lockVaultExtend(id, uint64(T0 + 30 * DAY));
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotExtended.selector, id, uint64(T0 + 30 * DAY), uint64(T0 + DAY)));
        vault.lockVaultExtend(id, uint64(T0 + DAY));
        vm.expectRevert(
            abi.encodeWithSelector(
                LockVaultInvalidUnlock.selector, uint64(T0 + 3650 days + 1), uint64(T0 + 30 * DAY), uint64(T0 + 3650 days)
            )
        );
        vault.lockVaultExtend(id, uint64(T0 + 3650 days + 1));
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultExtended(id, uint64(T0 + 30 * DAY), uint64(T0 + 90 * DAY));
        vault.lockVaultExtend(id, uint64(T0 + 90 * DAY));
        vm.stopPrank();
        assertEq(views.lockVaultGet(id).unlockAt, T0 + 90 * DAY);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotOwner.selector, id, bob));
        vault.lockVaultExtend(id, uint64(T0 + 100 * DAY));
        // a matured lock can be renewed without a withdrawal
        vm.warp(T0 + 100 * DAY);
        vm.prank(alice);
        vault.lockVaultExtend(id, uint64(T0 + 200 * DAY));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotMatured.selector, id, uint64(T0 + 200 * DAY)));
        vault.lockVaultWithdraw(id);
    }

    // ------------------------------------------------------------------
    // hand-over
    // ------------------------------------------------------------------

    function test_TwoStepHandOver() public {
        uint256 id = lockAs(alice, LP, 100 ether, 30 * DAY);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotOwner.selector, id, bob));
        vault.lockVaultProposeOwner(id, bob);
        vm.prank(alice);
        vm.expectRevert(LockVaultZeroAddress.selector);
        vault.lockVaultProposeOwner(id, address(0));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoPendingOwner.selector, id));
        vault.lockVaultAcceptOwner(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoPendingOwner.selector, id));
        vault.lockVaultCancelOwner(id);

        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultOwnerProposed(id, alice, carol);
        vault.lockVaultProposeOwner(id, carol);
        assertEq(views.lockVaultGet(id).pendingOwner, carol);
        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultOwnerCancelled(id, carol);
        vault.lockVaultCancelOwner(id);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoPendingOwner.selector, id));
        vault.lockVaultAcceptOwner(id);

        vm.prank(alice);
        vault.lockVaultProposeOwner(id, bob);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotPendingOwner.selector, id, carol));
        vault.lockVaultAcceptOwner(id);
        vm.prank(bob);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultOwnerTransferred(id, alice, bob);
        vault.lockVaultAcceptOwner(id);
        LockVaultLockView memory v = views.lockVaultGet(id);
        assertEq(v.owner, bob);
        assertEq(v.pendingOwner, address(0));
        assertEq(v.unlockAt, T0 + 30 * DAY, "the unlock time goes with it");
        assertEq(views.lockVaultLocksOf(alice).length, 0);
        assertEq(views.lockVaultLocksOf(bob)[0], id);

        vm.warp(T0 + 30 * DAY);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNotOwner.selector, id, alice));
        vault.lockVaultWithdraw(id);
        vm.prank(bob);
        vault.lockVaultWithdraw(id);
        assertEq(bal(bob, LP), 100 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultAlreadyWithdrawn.selector, id));
        vault.lockVaultProposeOwner(id, carol);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LockVaultAlreadyWithdrawn.selector, id));
        vault.lockVaultAcceptOwner(id);
        assertBooks(LP);
    }

    function test_WithdrawingClearsAPendingHandOver() public {
        uint256 id = lockAs(alice, SEND, AMT, DAY);
        vm.prank(alice);
        vault.lockVaultProposeOwner(id, bob);
        vm.warp(T0 + DAY);
        vm.prank(alice);
        vault.lockVaultWithdraw(id);
        assertEq(views.lockVaultGet(id).pendingOwner, address(0));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LockVaultAlreadyWithdrawn.selector, id));
        vault.lockVaultAcceptOwner(id);
    }

    // ------------------------------------------------------------------
    // reading an item's locks
    // ------------------------------------------------------------------

    function test_ItemListsAndSummariesPageThroughEveryLock() public {
        uint256 a = lockAs(alice, SEND, 1_000 ether, 10 * DAY);
        lockAs(bob, SEND, 2_000 ether, 20 * DAY);
        lockAs(alice, SEND, 3_000 ether, 5 * DAY);
        lockAs(alice, LP, 10 ether, 40 * DAY);
        (uint256[] memory page, uint256 total) = views.lockVaultLocksOfItem(SEND, 0, 2);
        assertEq(total, 3);
        assertEq(page.length, 2);
        assertEq(page[1], 2);
        (page, total) = views.lockVaultLocksOfItem(SEND, 2, 5);
        assertEq(page.length, 1);
        assertEq(page[0], 3);
        (page,) = views.lockVaultLocksOfItem(SEND, 3, 5);
        assertEq(page.length, 0);

        LockVaultItemSummary memory s1 = views.lockVaultItemSummary(SEND, 0, 2);
        assertEq(s1.amountLocked, 3_000 ether);
        assertEq(s1.activeCount, 2);
        assertEq(s1.earliestUnlock, T0 + 10 * DAY);
        assertEq(s1.latestUnlock, T0 + 20 * DAY);
        assertEq(s1.next, 2);
        LockVaultItemSummary memory s2 = views.lockVaultItemSummary(SEND, s1.next, 2);
        assertEq(s2.amountLocked, 3_000 ether);
        assertEq(s2.next, 0);
        assertEq(views.lockVaultItemSummary(SEND, 0, 0).activeCount, 0);
        assertEq(views.lockVaultItemSummary(SEND, 9, 2).activeCount, 0);

        // a withdrawn lock stays in the item's list but no longer counts
        vm.warp(T0 + 10 * DAY);
        vm.prank(alice);
        vault.lockVaultWithdraw(a);
        LockVaultItemSummary memory s3 = views.lockVaultItemSummary(SEND, 0, 10);
        assertEq(s3.amountLocked, 5_000 ether);
        assertEq(s3.activeCount, 2);
        assertEq(s3.earliestUnlock, T0 + 5 * DAY);
        (, total) = views.lockVaultLocksOfItem(SEND, 0, 10);
        assertEq(total, 3);
        assertEq(views.lockVaultLocksOf(alice).length, 2);
        assertEq(views.lockVaultCount(), 4);
        assertBooks(SEND);
        assertBooks(LP);
    }

    function test_ViewsOfUnknownThings() public {
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoSuchLock.selector, 0));
        views.lockVaultGet(0);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoSuchLock.selector, 1));
        views.lockVaultGet(1);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoSuchLock.selector, 1));
        vault.lockVaultWithdraw(1);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNoSuchLock.selector, 1));
        vault.lockVaultAcceptOwner(1);
        assertEq(views.lockVaultLocksOf(alice).length, 0);
        assertEq(views.lockVaultLockDetailsOf(alice).length, 0);
    }

    // ------------------------------------------------------------------
    // the diamond owner: limits and fees, and no path to any lock
    // ------------------------------------------------------------------

    function test_OwnerSettersAreOwnerOnlyAndBounded() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vault.lockVaultSetMaxDuration(365 days);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vault.lockVaultSetFee(0.01 ether);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        vault.lockVaultSweepStranded(SEND, alice);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(LockVaultDurationOutOfRange.selector, DAY - 1, DAY, uint64(3650 days)));
        vault.lockVaultSetMaxDuration(DAY - 1);
        vm.expectRevert(abi.encodeWithSelector(LockVaultDurationOutOfRange.selector, uint64(3650 days + 1), DAY, uint64(3650 days)));
        vault.lockVaultSetMaxDuration(3650 days + 1);
        vm.expectRevert(abi.encodeWithSelector(LockVaultFeeAboveCap.selector, 0.02 ether + 1, 0.02 ether));
        vault.lockVaultSetFee(0.02 ether + 1);

        uint256 id = lockAs(alice, SEND, AMT, 300 days);
        vault.lockVaultSetMaxDuration(100 days);
        assertEq(views.lockVaultConfig().maxLockDuration, 100 days);
        assertEq(views.lockVaultGet(id).unlockAt, T0 + 300 days, "existing locks never change");
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(LockVaultInvalidUnlock.selector, uint64(T0 + 101 days), uint64(T0 + DAY), uint64(T0 + 100 days))
        );
        vault.lockVaultLock(SEND, 1, uint64(T0 + 101 days));
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(LockVaultInvalidUnlock.selector, uint64(T0 + 301 days), uint64(T0 + 300 days), uint64(T0 + 100 days))
        );
        vault.lockVaultExtend(id, uint64(T0 + 301 days));
    }

    function test_TheLockFeeGoesToTheTreasuryInLedgerEth() public {
        vault.lockVaultSetFee(0.005 ether);
        assertEq(views.lockVaultConfig().lockFee, 0.005 ether);
        admin.adminSetTreasury(dave);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, ETH, 0, 0.005 ether));
        vault.lockVaultLock(SEND, AMT, uint64(T0 + DAY));
        giveEth(alice, 1 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultFeePaid(alice, dave, 0.005 ether);
        uint256 id = lockAs(alice, SEND, AMT, DAY);
        assertEq(bal(dave, ETH), 0.005 ether);
        vm.prank(alice);
        vault.lockVaultIncrease(id, 1 ether); // top-ups pay nothing
        assertEq(bal(alice, ETH), 0.995 ether);
    }

    function test_PauseStopsNewLocksAndTopUpsButNeverWithdrawals() public {
        uint256 id = lockAs(alice, SEND, AMT, DAY);
        admin.adminSetPaused(MODULE, true);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vault.lockVaultLock(SEND, AMT, uint64(T0 + DAY));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vault.lockVaultIncrease(id, 1);
        vault.lockVaultExtend(id, uint64(T0 + 2 * DAY));
        vault.lockVaultProposeOwner(id, bob);
        vault.lockVaultCancelOwner(id);
        vm.warp(T0 + 2 * DAY);
        assertEq(vault.lockVaultWithdraw(id), AMT);
        vm.stopPrank();
    }

    function test_StrayItemsCanBeSweptAndNothingElse() public {
        lockAs(alice, LP, 100 ether, DAY);
        vm.expectRevert(abi.encodeWithSelector(LockVaultNothingToSweep.selector, LP));
        vault.lockVaultSweepStranded(LP, dave);
        vm.prank(alice);
        ledger.transfer(esc(), LP, 5 ether);
        vm.expectRevert(LockVaultZeroAddress.selector);
        vault.lockVaultSweepStranded(LP, address(0));
        uint256 hero = LibLedger.makeId(LibLedger.KIND_HERO, 1);
        vm.expectRevert(abi.encodeWithSelector(LockVaultItemNotLockable.selector, hero));
        vault.lockVaultSweepStranded(hero, dave);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILockVaultEvents.LockVaultStrandedSwept(LP, dave, 5 ether);
        assertEq(vault.lockVaultSweepStranded(LP, dave), 5 ether);
        assertEq(bal(dave, LP), 5 ether);
        assertBooks(LP);
    }

    // ------------------------------------------------------------------
    // value conservation
    // ------------------------------------------------------------------

    function testFuzz_EveryLockComesBackWhole(uint96 a, uint96 b, uint96 c, uint32 wait) public {
        uint256 x = bound(uint256(a), 1, 30_000_000 ether);
        uint256 y = bound(uint256(b), 1, 30_000_000 ether);
        uint256 z = bound(uint256(c), 1, 1_000 ether);
        uint256 i1 = lockAs(alice, SEND, x, 10 * DAY);
        uint256 i2 = lockAs(bob, SEND, y, 20 * DAY);
        uint256 i3 = lockAs(alice, LP, z, 30 * DAY);
        vm.prank(bob);
        vault.lockVaultIncrease(i2, x);
        assertBooks(SEND);
        assertBooks(LP);
        vm.warp(T0 + 30 * DAY + bound(uint256(wait), 0, 365 days));
        vm.startPrank(alice);
        assertEq(vault.lockVaultWithdraw(i1), x);
        assertEq(vault.lockVaultWithdraw(i3), z);
        vm.stopPrank();
        vm.prank(bob);
        assertEq(vault.lockVaultWithdraw(i2), x + y);
        assertEq(bal(alice, SEND), 100_000_000 ether);
        assertEq(bal(bob, SEND), 100_000_000 ether);
        assertEq(bal(alice, LP), 1_000 ether);
        assertEq(bal(esc(), SEND), 0);
        assertEq(bal(esc(), LP), 0);
        assertBooks(SEND);
        assertBooks(LP);
    }
}
