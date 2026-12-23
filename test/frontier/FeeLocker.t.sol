// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {FbSelectors} from "../farms/base/FbSelectors.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {AmmFacet} from "../../contracts/farms/AmmFacet.sol";
import {AmmViewFacet} from "../../contracts/farms/AmmViewFacet.sol";
import {AmmAdminFacet} from "../../contracts/farms/AmmAdminFacet.sol";
import {AmmInit} from "../../contracts/farms/init/AmmInit.sol";
import {AmmPoolView, AmmInsufficientAAmount} from "../../contracts/farms/libraries/LibSendAmm.sol";
import {FeeLockerFacet} from "../../contracts/frontier/FeeLockerFacet.sol";
import {FeeLockerViewFacet} from "../../contracts/frontier/FeeLockerViewFacet.sol";
import {FeeLockerInit} from "../../contracts/frontier/init/FeeLockerInit.sol";
import "../../contracts/frontier/libraries/LibFrFeeLocker.sol";

contract FeeLockerTest is SendFixture, FbSelectors {
    FeeLockerFacet internal locker;
    FeeLockerViewFacet internal views;
    AmmFacet internal amm;
    /// @dev What opening the SEND/ETH pool costs its opener (LibSendAmm.OPENING_FEE).
    uint256 internal constant OPENING_FEE = 0.006 ether;
    AmmViewFacet internal ammView;
    AmmAdminFacet internal ammAdmin;

    bytes32 internal constant MODULE = "frontier.feeLocker";
    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant LP1 = (uint256(LibLedger.KIND_LP) << 248) | 1;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal seeder = makeAddr("seeder");
    address internal trader = makeAddr("trader");
    address internal treasury = makeAddr("treasury");

    function setUp() public {
        vm.warp(T0);
        setUpSend();
        IDiamond.FacetCut[] memory c3 = new IDiamond.FacetCut[](3);
        c3[0] = IDiamond.FacetCut(address(new AmmFacet()), ADD, ammFacetSelectors());
        c3[1] = IDiamond.FacetCut(address(new AmmViewFacet()), ADD, ammViewFacetSelectors());
        c3[2] = IDiamond.FacetCut(address(new AmmAdminFacet()), ADD, ammAdminFacetSelectors());
        cutIn(c3, address(new AmmInit()), abi.encodeCall(AmmInit.initAmm, ()));
        IDiamond.FacetCut[] memory c2 = new IDiamond.FacetCut[](2);
        c2[0] = IDiamond.FacetCut(address(new FeeLockerFacet()), ADD, feeLockerSelectors());
        c2[1] = IDiamond.FacetCut(address(new FeeLockerViewFacet()), ADD, feeLockerViewSelectors());
        cutIn(c2, address(new FeeLockerInit()), abi.encodeCall(FeeLockerInit.initFeeLocker, ()));
        locker = FeeLockerFacet(diamond);
        views = FeeLockerViewFacet(diamond);
        amm = AmmFacet(diamond);
        ammView = AmmViewFacet(diamond);
        ammAdmin = AmmAdminFacet(diamond);
        admin.adminSetTreasury(treasury);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.feeLocker");
    }

    /// @dev A 10 ETH / 132M SEND pool (about 13.2M SEND per ETH).
    function seed() internal {
        addLp(seeder, 132_000_000 ether, 10 ether);
    }

    function addLp(address who, uint256 sendAmount, uint256 ethAmount) internal returns (uint256 liquidity) {
        giveSend(who, sendAmount);
        giveEth(who, ethAmount);
        if (amm.ammPoolOf(SEND, ETH) == 0) giveEth(who, OPENING_FEE); // the first add opens the pool
        vm.prank(who);
        (,, liquidity) = amm.ammAddLiquidity(SEND, ETH, sendAmount, ethAmount, 0, 0, who, type(uint256).max);
    }

    function path(uint256 a, uint256 b) internal pure returns (uint256[] memory p) {
        p = new uint256[](2);
        (p[0], p[1]) = (a, b);
    }

    /// @dev The trader swaps `eth` ETH in and every SEND it got straight back,
    ///      `rounds` times: 0.6% of the volume stays in the pool as fees.
    function churn(uint256 rounds, uint256 eth) internal {
        for (uint256 i; i < rounds; ++i) {
            giveEth(trader, eth);
            vm.startPrank(trader);
            uint256 got = amm.ammSwapExactIn(path(ETH, SEND), eth, 0, trader, type(uint256).max);
            amm.ammSwapExactIn(path(SEND, ETH), got, 0, trader, type(uint256).max);
            vm.stopPrank();
        }
    }

    function lockFor(address who, uint256 lp, uint64 unlockAt) internal returns (uint256 id) {
        vm.prank(who);
        id = locker.feeLockerLock(lp, unlockAt, new address[](0), new uint256[](0));
    }

    /// @dev √k and the LP supply after the pending protocol fee, as the module reads them.
    function poolNow() internal view returns (uint256 rootK, uint256 supply) {
        AmmPoolView memory v = ammView.ammPool(1);
        rootK = LibSendMath.sqrt(v.reserve0 * v.reserve1);
        supply = v.totalSupply + v.pendingProtocolFeeLp;
    }

    function valueNow(uint256 lp) internal view returns (uint256) {
        (uint256 rootK, uint256 supply) = poolNow();
        return (lp * rootK) / supply;
    }

    function assertBooks() internal view {
        FeeLockerTotalsView memory t = views.feeLockerTotals();
        assertEq(bal(esc(), LP1), t.lockedLp, "escrow LP == locked LP");
        assertEq(bal(esc(), SEND), 0, "no SEND waits in the escrow");
        assertEq(bal(esc(), ETH), 0, "no ETH waits in the escrow");
        assertEq(bal(diamond, LP1), 0, "nothing left on the diamond's own account");
    }

    /// @dev The heart of the module: the LP left in a lock is worth at least its principal.
    function assertPrincipalKept(uint256 id) internal view {
        FeeLockerLockView memory v = views.feeLockerGet(id);
        assertGe(valueNow(v.lp), v.principal, "locked liquidity never drops below the principal");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaults() public view {
        FeeLockerConfigView memory c = views.feeLockerConfig();
        assertEq(c.minLockDuration, 1 days);
        assertEq(c.defaultMinLockDuration, 1 days);
        assertEq(c.maxMinLockDuration, 365 days);
        assertEq(c.maxLockDuration, 10 * 365 days);
        assertEq(c.maxPayees, 5);
        assertEq(c.minLockLp, 1e18);
        assertEq(c.escrow, esc());
        assertEq(views.feeLockerCount(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        FeeLockerInit again = new FeeLockerInit();
        vm.expectRevert(FeeLockerAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(FeeLockerInit.initFeeLocker, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initFeeLocker();
    }

    function test_NothingWorksWithoutThePool() public {
        vm.prank(alice);
        vm.expectRevert(FeeLockerNoPool.selector);
        locker.feeLockerLock(1e18, 0, new address[](0), new uint256[](0));
        vm.expectRevert(FeeLockerNoPool.selector);
        views.feeLockerGrowth();
        assertEq(views.feeLockerTotals().poolId, 0);
    }

    // ------------------------------------------------------------------
    // locking
    // ------------------------------------------------------------------

    function test_LockRecordsThePrincipalInRootKUnits() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        (uint256 rootK, uint256 supply) = poolNow();
        uint256 expected = (lp * rootK + supply - 1) / supply;
        (uint256 quoted, uint256 sendAmt, uint256 ethAmt) = views.feeLockerQuote(lp);
        assertEq(quoted, expected);
        assertApproxEqAbs(sendAmt, 13_200_000 ether, 1e6);
        assertApproxEqAbs(ethAmt, 1 ether, 1e6);
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerLocked(1, alice, lp, expected, uint64(T0 + 30 days));
        uint256 id = lockFor(alice, lp, uint64(T0 + 30 days));
        assertEq(id, 1);
        assertEq(bal(alice, LP1), 0);
        assertEq(bal(esc(), LP1), lp);
        FeeLockerLockView memory v = views.feeLockerGet(id);
        assertEq(v.id, 1);
        assertEq(v.owner, alice);
        assertTrue(v.open);
        assertFalse(v.forever);
        assertFalse(v.unlockable);
        assertEq(v.lockedAt, T0);
        assertEq(v.unlockAt, T0 + 30 days);
        assertEq(v.lp, lp);
        assertEq(v.principal, expected);
        assertEq(v.value, (lp * rootK) / supply);
        assertEq(v.pendingLp, 0);
        assertEq(v.payees.length, 1);
        assertEq(v.payees[0], alice, "no split: every fee to the owner");
        assertEq(v.sharesBps[0], 10_000);
        assertEq(views.feeLockerLocksOf(alice)[0], 1);
        FeeLockerTotalsView memory t = views.feeLockerTotals();
        assertEq(t.locks, 1);
        assertEq(t.openLocks, 1);
        assertEq(t.lockedLp, lp);
        assertEq(t.foreverLp, 0);
        assertEq(t.poolId, 1);
        assertEq(t.lpId, LP1);
        assertEq(t.growthE18, (rootK * 1e18) / supply);
        assertEq(views.feeLockerGet(9).id, 0);
        assertBooks();
    }

    function test_LockRefusesDustTermsAndLpItDoesNotHold() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerBelowMinimum.selector, 1e18 - 1, 1e18));
        locker.feeLockerLock(1e18 - 1, 0, new address[](0), new uint256[](0));
        vm.expectRevert(abi.encodeWithSelector(FeeLockerUnlockTooSoon.selector, T0 + 1 days - 1, T0 + 1 days));
        locker.feeLockerLock(lp, uint64(T0 + 1 days - 1), new address[](0), new uint256[](0));
        vm.expectRevert(abi.encodeWithSelector(FeeLockerUnlockTooLate.selector, T0 + 3651 days, T0 + 3650 days));
        locker.feeLockerLock(lp, uint64(T0 + 3651 days), new address[](0), new uint256[](0));
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, LP1, lp, lp + 1));
        locker.feeLockerLock(lp + 1, 0, new address[](0), new uint256[](0));
        vm.stopPrank();
    }

    function test_LockRefusesABrokenFeeSplit() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        (address a, address b) = bob < carol ? (bob, carol) : (carol, bob);
        address[] memory two = new address[](2);
        uint256[] memory sh = new uint256[](2);
        (two[0], two[1]) = (a, b);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerPayeesMismatch.selector, 2, 1));
        locker.feeLockerLock(lp, 0, two, new uint256[](1));
        vm.expectRevert(abi.encodeWithSelector(FeeLockerTooManyPayees.selector, 6, 5));
        locker.feeLockerLock(lp, 0, new address[](6), new uint256[](6));
        (sh[0], sh[1]) = (5_000, 5_000);
        two[0] = address(0);
        vm.expectRevert(FeeLockerZeroAddress.selector);
        locker.feeLockerLock(lp, 0, two, sh);
        (two[0], two[1]) = (b, a);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerDuplicateOrUnsortedPayee.selector, a));
        locker.feeLockerLock(lp, 0, two, sh);
        (two[0], two[1]) = (a, a);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerDuplicateOrUnsortedPayee.selector, a));
        locker.feeLockerLock(lp, 0, two, sh);
        (two[0], two[1]) = (a, b);
        (sh[0], sh[1]) = (0, 10_000);
        vm.expectRevert(FeeLockerZeroShare.selector);
        locker.feeLockerLock(lp, 0, two, sh);
        (sh[0], sh[1]) = (5_000, 4_999);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerSharesMustSumToBps.selector, 9_999));
        locker.feeLockerLock(lp, 0, two, sh);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // fees
    // ------------------------------------------------------------------

    function test_NoSwapsNoFees() public {
        seed();
        uint256 id = lockFor(alice, addLp(alice, 13_200_000 ether, 1 ether), 0);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNothingToCollect.selector, id));
        locker.feeLockerCollect(id, 0, 0);
        // other LPs coming and going is not a fee either
        uint256 more = addLp(bob, 26_400_000 ether, 2 ether);
        vm.prank(bob);
        amm.ammRemoveLiquidity(SEND, ETH, more, 0, 0, bob, type(uint256).max);
        FeeLockerPreview memory p = views.feeLockerPending(id);
        assertEq(p.lpOut, 0);
        assertEq(p.sendOut, 0);
        assertPrincipalKept(id);
    }

    function test_CollectPaysExactlyTheFeeGrowthAndKeepsThePrincipal() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, uint64(T0 + 30 days));
        uint256 principal = views.feeLockerGet(id).principal;
        churn(20, 1 ether);

        (uint256 rootK, uint256 supply) = poolNow();
        uint256 value = (lp * rootK) / supply;
        assertGt(value, principal, "fees grew the locked share");
        uint256 keep = (principal * supply + rootK - 1) / rootK;
        uint256 lpOut = lp - keep;
        FeeLockerPreview memory p = views.feeLockerPending(id);
        assertEq(p.lpOut, lpOut);
        assertEq(p.value, value);
        assertEq(p.principal, principal);
        assertEq(p.feeValue, value - principal);
        (uint256 qs, uint256 qe) = ammView.ammQuoteRemoveLiquidity(SEND, ETH, lpOut);
        assertEq(p.sendOut, qs, "the preview is the AMM's own burn quote");
        assertEq(p.ethOut, qe);

        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerCollected(id, bob, lpOut, qs, qe);
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerPaid(id, alice, qs, qe);
        vm.prank(bob); // anyone may collect; only the payees are paid
        (uint256 s, uint256 e) = locker.feeLockerCollect(id, qs, qe);
        assertEq(s, qs);
        assertEq(e, qe);
        assertEq(bal(alice, SEND), qs);
        assertEq(bal(alice, ETH), qe);
        assertEq(bal(bob, SEND), 0);
        // what left is worth no more than the fee growth, in the same units
        assertLe((lpOut * rootK) / supply, value - principal, "a collect never exceeds the fee growth");
        FeeLockerLockView memory v = views.feeLockerGet(id);
        assertEq(v.lp, keep);
        assertEq(v.principal, principal, "the principal never changes");
        assertEq(v.collects, 1);
        assertEq(v.collectedSend, qs);
        assertEq(v.collectedEth, qe);
        assertEq(v.lastCollectAt, T0);
        assertPrincipalKept(id);
        assertBooks();
        // and nothing is left to collect until more trading happens
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNothingToCollect.selector, id));
        locker.feeLockerCollect(id, 0, 0);
        FeeLockerTotalsView memory t = views.feeLockerTotals();
        assertEq(t.collects, 1);
        assertEq(t.collectedSend, qs);
        assertEq(t.collectedEth, qe);
    }

    function test_FeesAreAboutTheLockersShareOfTheLpFee() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, 0);
        (, uint256 supply) = poolNow();
        churn(50, 1 ether);
        (uint256 s, uint256 e) = locker.feeLockerCollect(id, 0, 0);
        // 100 ETH of volume each way at 0.25% to LPs, about a 1/11 share:
        // roughly 0.0227 ETH-worth per side of the swap (SEND side and ETH side)
        uint256 ethWorth = e + (s * 1 ether) / 13_200_000 ether;
        uint256 expected = (100 ether * 25) / 10_000 * lp / supply;
        assertApproxEqRel(ethWorth, expected, 0.1e18);
    }

    function test_FeesSplitByTheLocksSharesAndTheLastPayeeTakesTheRemainder() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        address[] memory payees = new address[](3);
        (payees[0], payees[1], payees[2]) = sorted3(alice, bob, carol);
        uint256[] memory sh = new uint256[](3);
        (sh[0], sh[1], sh[2]) = (5_000, 3_000, 2_000);
        vm.prank(alice);
        uint256 id = locker.feeLockerLock(lp, 0, payees, sh);
        churn(20, 1 ether);
        (uint256 s, uint256 e) = locker.feeLockerCollect(id, 0, 0);
        uint256 s0 = (s * 5_000) / 10_000;
        uint256 s1 = (s * 3_000) / 10_000;
        uint256 e0 = (e * 5_000) / 10_000;
        uint256 e1 = (e * 3_000) / 10_000;
        assertEq(bal(payees[0], SEND), s0);
        assertEq(bal(payees[1], SEND), s1);
        assertEq(bal(payees[2], SEND), s - s0 - s1);
        assertEq(bal(payees[0], ETH), e0);
        assertEq(bal(payees[1], ETH), e1);
        assertEq(bal(payees[2], ETH), e - e0 - e1);
        assertBooks();
    }

    function test_CollectMinimumsBindTheBurn() public {
        seed();
        uint256 id = lockFor(alice, addLp(alice, 13_200_000 ether, 1 ether), 0);
        churn(10, 1 ether);
        FeeLockerPreview memory p = views.feeLockerPending(id);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientAAmount.selector, p.sendOut, p.sendOut + 1));
        locker.feeLockerCollect(id, p.sendOut + 1, 0);
    }

    function test_CollectWorksOnADisabledPoolAndAPausedMarket() public {
        seed();
        uint256 id = lockFor(alice, addLp(alice, 13_200_000 ether, 1 ether), 0);
        churn(10, 1 ether);
        ammAdmin.ammSetPoolDisabled(1, true);
        admin.adminSetPaused("farms.amm", true);
        admin.adminSetPaused(MODULE, true);
        (uint256 s,) = locker.feeLockerCollect(id, 0, 0);
        assertGt(s, 0);
        assertPrincipalKept(id);
    }

    // ------------------------------------------------------------------
    // the principal stays until the unlock date
    // ------------------------------------------------------------------

    function test_UnlockOnlyAfterTheDateAndPaysWaitingFeesFirst() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, uint64(T0 + 30 days));
        churn(10, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerStillLocked.selector, id, uint64(T0 + 30 days)));
        locker.feeLockerUnlock(id);
        vm.warp(T0 + 30 days);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotLockOwner.selector, id, bob));
        locker.feeLockerUnlock(id);
        assertTrue(views.feeLockerGet(id).unlockable);
        FeeLockerPreview memory p = views.feeLockerPending(id);
        assertGt(p.lpOut, 0);
        uint256 principal = views.feeLockerGet(id).principal;
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerUnlocked(id, alice, lp - p.lpOut);
        vm.prank(alice);
        assertEq(locker.feeLockerUnlock(id), lp - p.lpOut);
        assertEq(bal(alice, LP1), lp - p.lpOut, "the principal's LP comes back");
        assertEq(bal(alice, SEND), p.sendOut, "the fees went to the payee first");
        FeeLockerLockView memory v = views.feeLockerGet(id);
        assertFalse(v.open);
        assertEq(v.lp, 0);
        assertEq(v.collects, 1);
        assertEq(views.feeLockerLocksOf(alice).length, 0);
        assertEq(views.feeLockerTotals().openLocks, 0);
        assertEq(views.feeLockerTotals().lockedLp, 0);
        assertBooks();
        // the LP that came back is still worth the principal
        vm.prank(alice);
        (uint256 s, uint256 e) = amm.ammRemoveLiquidity(SEND, ETH, lp - p.lpOut, 0, 0, alice, type(uint256).max);
        assertGe(LibSendMath.sqrt((s + 1) * (e + 1)), principal);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNoSuchLock.selector, id));
        locker.feeLockerUnlock(id);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNoSuchLock.selector, id));
        locker.feeLockerCollect(id, 0, 0);
    }

    function test_AForeverLockNeverOpensButKeepsPayingFees() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, 0);
        assertTrue(views.feeLockerGet(id).forever);
        assertEq(views.feeLockerTotals().foreverLp, lp);
        vm.warp(T0 + 100 * 365 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerLockedForever.selector, id));
        locker.feeLockerUnlock(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerLockedForever.selector, id));
        locker.feeLockerExtend(id, uint64(block.timestamp + 1 days));
        assertFalse(views.feeLockerGet(id).unlockable);
        churn(5, 1 ether);
        locker.feeLockerCollect(id, 0, 0);
        FeeLockerLockView memory v = views.feeLockerGet(id);
        assertEq(views.feeLockerTotals().foreverLp, v.lp);
        assertPrincipalKept(id);
        assertBooks();
    }

    function test_TheSweepNeverReachesLockedLp() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        lockFor(alice, lp, 0);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNothingToSweep.selector, LP1));
        locker.feeLockerSweepStranded(LP1, owner);
        uint256 stray = addLp(bob, 1_320_000 ether, 0.1 ether);
        vm.prank(bob);
        ledger.transfer(esc(), LP1, stray);
        giveSend(bob, 7 ether);
        vm.prank(bob);
        ledger.transfer(esc(), SEND, 7 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        locker.feeLockerSweepStranded(LP1, alice);
        vm.expectRevert(FeeLockerZeroAddress.selector);
        locker.feeLockerSweepStranded(LP1, address(0));
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNothingToSweep.selector, 77));
        locker.feeLockerSweepStranded(77, owner);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNothingToSweep.selector, ETH));
        locker.feeLockerSweepStranded(ETH, owner);
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerStrandedSwept(LP1, owner, stray);
        assertEq(locker.feeLockerSweepStranded(LP1, owner), stray);
        assertEq(locker.feeLockerSweepStranded(SEND, owner), 7 ether);
        assertEq(bal(esc(), LP1), lp);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // top-ups, extensions and hand-overs
    // ------------------------------------------------------------------

    function test_AddingLpLeavesTheWaitingFeesAsTheyWere() public {
        seed();
        uint256 id = lockFor(alice, addLp(alice, 13_200_000 ether, 1 ether), uint64(T0 + 30 days));
        churn(10, 1 ether);
        FeeLockerPreview memory before = views.feeLockerPending(id);
        uint256 more = addLp(alice, 6_600_000 ether, 0.5 ether);
        (uint256 rootK, uint256 supply) = poolNow();
        uint256 added = (more * rootK + supply - 1) / supply;
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerAdded(id, alice, more, added);
        vm.prank(alice);
        locker.feeLockerAdd(id, more);
        FeeLockerPreview memory afterAdd = views.feeLockerPending(id);
        assertLe(afterAdd.feeValue, before.feeValue, "a top-up adds no fees");
        assertApproxEqAbs(afterAdd.lpOut, before.lpOut, 2);
        assertEq(views.feeLockerGet(id).principal, before.principal + added);
        assertPrincipalKept(id);
        assertBooks();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotLockOwner.selector, id, bob));
        locker.feeLockerAdd(id, 1);
        vm.prank(alice);
        vm.expectRevert(FeeLockerZeroAmount.selector);
        locker.feeLockerAdd(id, 0);
    }

    function test_ExtendOnlyLengthensAndCanMakeALockForever() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, uint64(T0 + 30 days));
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerMustLengthen.selector, T0 + 30 days, T0 + 30 days));
        locker.feeLockerExtend(id, uint64(T0 + 30 days));
        vm.expectRevert(abi.encodeWithSelector(FeeLockerUnlockTooLate.selector, T0 + 3651 days, T0 + 3650 days));
        locker.feeLockerExtend(id, uint64(T0 + 3651 days));
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerExtended(id, uint64(T0 + 30 days), uint64(T0 + 60 days));
        locker.feeLockerExtend(id, uint64(T0 + 60 days));
        assertEq(views.feeLockerGet(id).unlockAt, T0 + 60 days);
        locker.feeLockerExtend(id, 0);
        vm.stopPrank();
        assertTrue(views.feeLockerGet(id).forever);
        assertEq(views.feeLockerTotals().foreverLp, lp);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotLockOwner.selector, id, bob));
        locker.feeLockerExtend(id, 0);
    }

    function test_TransferHandsTheLockButNotTheFees() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, uint64(T0 + 30 days));
        vm.prank(alice);
        vm.expectRevert(FeeLockerZeroAddress.selector);
        locker.feeLockerTransfer(id, address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerSameOwner.selector, id));
        locker.feeLockerTransfer(id, alice);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotLockOwner.selector, id, bob));
        locker.feeLockerTransfer(id, bob);
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerTransferred(id, alice, bob);
        vm.prank(alice);
        locker.feeLockerTransfer(id, bob);
        assertEq(views.feeLockerGet(id).owner, bob);
        assertEq(views.feeLockerLocksOf(alice).length, 0);
        assertEq(views.feeLockerLocksOf(bob)[0], id);
        assertEq(bal(esc(), LP1), lp, "no LP moved");
        churn(5, 1 ether);
        locker.feeLockerCollect(id, 0, 0);
        assertGt(bal(alice, SEND), 0, "the fee split stays with its payee");
        assertEq(bal(bob, SEND), 0);
        vm.warp(T0 + 30 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotLockOwner.selector, id, alice));
        locker.feeLockerUnlock(id);
        vm.prank(bob);
        locker.feeLockerUnlock(id);
        assertGt(bal(bob, LP1), 0);
    }

    function test_OnlyAPayeeMovesItsOwnShare() public {
        seed();
        uint256 id = lockFor(alice, addLp(alice, 13_200_000 ether, 1 ether), 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotPayee.selector, id, bob));
        locker.feeLockerMovePayee(id, bob);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerAlreadyPayee.selector, id, alice));
        locker.feeLockerMovePayee(id, alice);
        vm.prank(alice);
        vm.expectRevert(FeeLockerZeroAddress.selector);
        locker.feeLockerMovePayee(id, address(0));
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerPayeeMoved(id, alice, carol);
        vm.prank(alice);
        locker.feeLockerMovePayee(id, carol);
        assertEq(views.feeLockerGet(id).payees[0], carol);
        assertEq(views.feeLockerGet(id).owner, alice, "the lock's owner is unchanged");
        churn(5, 1 ether);
        locker.feeLockerCollect(id, 0, 0);
        assertGt(bal(carol, SEND), 0);
        assertEq(bal(alice, SEND), 0);
        // the owner who gave the share away cannot take it back
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerNotPayee.selector, id, alice));
        locker.feeLockerMovePayee(id, alice);
    }

    // ------------------------------------------------------------------
    // pause and owner
    // ------------------------------------------------------------------

    function test_PauseStopsNewLocksAndTopUpsOnly() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp / 2, uint64(T0 + 2 days));
        churn(5, 1 ether);
        admin.adminSetPaused(MODULE, true);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        locker.feeLockerLock(lp / 2, 0, new address[](0), new uint256[](0));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        locker.feeLockerAdd(id, 1e18);
        locker.feeLockerCollect(id, 0, 0);
        locker.feeLockerExtend(id, uint64(T0 + 3 days));
        vm.warp(T0 + 3 days);
        locker.feeLockerUnlock(id);
        vm.stopPrank();
        assertBooks();
    }

    function test_OwnerSetsTheShortestLockWithinItsCap() public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        locker.feeLockerSetMinLockDuration(0);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerMinDurationTooLong.selector, 366 days, 365 days));
        locker.feeLockerSetMinLockDuration(366 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit IFeeLockerEvents.FeeLockerMinLockDurationSet(1 days, 30 days);
        locker.feeLockerSetMinLockDuration(30 days);
        assertEq(views.feeLockerConfig().minLockDuration, 30 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeLockerUnlockTooSoon.selector, T0 + 29 days, T0 + 30 days));
        locker.feeLockerLock(lp, uint64(T0 + 29 days), new address[](0), new uint256[](0));
        locker.feeLockerSetMinLockDuration(0);
        lockFor(alice, lp, uint64(T0));
    }

    // ------------------------------------------------------------------
    // fuzz: the principal survives any trading, and no collect exceeds the fee growth
    // ------------------------------------------------------------------

    function testFuzz_PrincipalKeptAndCollectsBoundedByFeeGrowth(uint96[8] memory flows, uint8 mask) public {
        seed();
        uint256 lp = addLp(alice, 13_200_000 ether, 1 ether);
        uint256 id = lockFor(alice, lp, uint64(T0 + 365 days));
        uint256 principal = views.feeLockerGet(id).principal;
        uint256 bobLp;
        for (uint256 i; i < flows.length; ++i) {
            uint256 f = uint256(flows[i]);
            uint256 op = (uint256(mask) >> (i % 8)) & 1;
            if (i % 3 == 0) {
                // a one-way swap of up to 2 ETH (price moves, k grows by the fee)
                uint256 eth = 1e15 + (f % 2 ether);
                giveEth(trader, eth);
                vm.prank(trader);
                amm.ammSwapExactIn(path(ETH, SEND), eth, 0, trader, type(uint256).max);
            } else if (i % 3 == 1) {
                uint256 send = 1e22 + (f % 20_000_000 ether);
                giveSend(trader, send);
                vm.prank(trader);
                amm.ammSwapExactIn(path(SEND, ETH), send, 0, trader, type(uint256).max);
            } else if (op == 1) {
                bobLp += addLp(bob, 1e24 + (f % 1e25), 0.1 ether + (f % 1 ether));
            } else if (bobLp > 0) {
                vm.prank(bob);
                amm.ammRemoveLiquidity(SEND, ETH, bobLp / 2, 0, 0, bob, type(uint256).max);
                bobLp -= bobLp / 2;
            }
            if (i == 4) {
                vm.warp(block.timestamp + 6 minutes);
                try ammAdmin.ammHarvest(1) {} catch {}
            }
            // collect whenever there is something, checking the bound each time
            FeeLockerPreview memory p = views.feeLockerPending(id);
            if (p.lpOut != 0) {
                (uint256 rootK, uint256 supply) = poolNow();
                uint256 paidValue = (p.lpOut * rootK) / supply;
                assertLe(paidValue, p.value - principal, "collect <= fee growth");
                locker.feeLockerCollect(id, 0, 0);
            }
            assertPrincipalKept(id);
            assertEq(views.feeLockerGet(id).principal, principal);
            assertBooks();
        }
        vm.warp(T0 + 365 days);
        vm.prank(alice);
        uint256 back = locker.feeLockerUnlock(id);
        vm.prank(alice);
        (uint256 s, uint256 e) = amm.ammRemoveLiquidity(SEND, ETH, back, 0, 0, alice, type(uint256).max);
        assertGe(LibSendMath.sqrt((s + 1) * (e + 1)), principal, "the whole principal comes back at unlock");
    }

    // ------------------------------------------------------------------
    // selector lists and small helpers
    // ------------------------------------------------------------------

    function sorted3(address a, address b, address c) internal pure returns (address, address, address) {
        if (a > b) (a, b) = (b, a);
        if (b > c) (b, c) = (c, b);
        if (a > b) (a, b) = (b, a);
        return (a, b, c);
    }

    function feeLockerSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = FeeLockerFacet.feeLockerLock.selector;
        s[1] = FeeLockerFacet.feeLockerAdd.selector;
        s[2] = FeeLockerFacet.feeLockerCollect.selector;
        s[3] = FeeLockerFacet.feeLockerExtend.selector;
        s[4] = FeeLockerFacet.feeLockerUnlock.selector;
        s[5] = FeeLockerFacet.feeLockerTransfer.selector;
        s[6] = FeeLockerFacet.feeLockerMovePayee.selector;
        s[7] = FeeLockerFacet.feeLockerSetMinLockDuration.selector;
        s[8] = FeeLockerFacet.feeLockerSweepStranded.selector;
    }

    function feeLockerViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = FeeLockerViewFacet.feeLockerCount.selector;
        s[1] = FeeLockerViewFacet.feeLockerGet.selector;
        s[2] = FeeLockerViewFacet.feeLockerPending.selector;
        s[3] = FeeLockerViewFacet.feeLockerLocksOf.selector;
        s[4] = FeeLockerViewFacet.feeLockerQuote.selector;
        s[5] = FeeLockerViewFacet.feeLockerGrowth.selector;
        s[6] = FeeLockerViewFacet.feeLockerTotals.selector;
        s[7] = FeeLockerViewFacet.feeLockerConfig.selector;
    }
}
