// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {PremiumFacet} from "../../contracts/farms/PremiumFacet.sol";
import {PremiumViewFacet} from "../../contracts/farms/PremiumViewFacet.sol";
import {PremiumInit, PremiumAlreadyInitialized} from "../../contracts/farms/init/PremiumInit.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import "../../contracts/farms/libraries/LibSendPremium.sol";

contract FcPremiumTest is FcBase {
    PremiumFacet internal p;
    PremiumViewFacet internal pv;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant MONTH_PRICE = 100_000 ether; // 10,000 tokens a month, x10 (Robinhood calibration)
    uint256 internal constant ALICE_SEND = 20_000_000 ether;
    bytes32 internal constant KEY = "farms.premium";

    // pass collection: launchpad drop 3
    uint256 internal passKey = LibLedger.makeId(LibLedger.KIND_DROP, uint256(3) << 64);
    uint256 internal pass1 = LibLedger.makeId(LibLedger.KIND_DROP, (uint256(3) << 64) | 1);
    uint256 internal otherDrop = LibLedger.makeId(LibLedger.KIND_DROP, (uint256(4) << 64) | 1);

    function setUp() public {
        setUpTc();
        cutPremium();
        p = PremiumFacet(diamond);
        pv = PremiumViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        giveSend(alice, ALICE_SEND);
        giveSend(bob, 10_000_000 ether);
    }

    function _sub(address who, uint256 days_) internal returns (uint256 expiresAt) {
        vm.prank(who);
        expiresAt = p.premiumSubscribe(days_, false, type(uint256).max);
    }

    // ------------------------------------------------------------------
    // subscribing
    // ------------------------------------------------------------------

    function test_SubscribeForAMonth() public {
        uint256 exp = _sub(alice, 30);
        assertEq(exp, START + 30 days);
        assertEq(bal(alice, SEND), ALICE_SEND - MONTH_PRICE);
        assertEq(bal(pv.premiumEscrow(), SEND), MONTH_PRICE);
        assertTrue(pv.premiumIsActive(alice));
        assertTrue(pv.premiumHasSubscription(alice));
        LibSendPremium.Subscription memory s = pv.premiumSubscriptionOf(alice);
        assertEq(s.startedAt, START);
        assertEq(s.escrowSend, MONTH_PRICE);
        PremiumViewFacet.PremiumStats memory st = pv.premiumStats();
        assertEq(st.grossSend, MONTH_PRICE);
        assertEq(st.activeSubscribers, 1);
        assertEq(st.subscribers, 1);
        assertEq(pv.premiumSubscriberAt(0), alice);
        (uint256 paidSend,) = pv.premiumPaidBy(alice);
        assertEq(paidSend, MONTH_PRICE);
        vm.warp(START + 30 days);
        assertFalse(pv.premiumIsActive(alice));
    }

    /// @dev Regression, `totalRevenue` counted gross sales: a fresh
    ///      subscription has realised nothing yet; a cancel realises only the
    ///      used share.
    function test_RevenueCountsOnlyWhatWasEarned() public {
        _sub(alice, 30);
        assertEq(pv.premiumStats().realisedSend, 0);
        vm.warp(START + 6 days);
        vm.prank(alice);
        p.premiumCancel();
        PremiumViewFacet.PremiumStats memory st = pv.premiumStats();
        assertEq(st.grossSend, MONTH_PRICE);
        assertEq(st.realisedSend, 20_000 ether);
        assertEq(st.refundedSend, 80_000 ether);
    }

    function test_DaysArePricedProRataRoundedUp() public {
        assertEq(pv.premiumQuote(7, false), (MONTH_PRICE * 7 + 29) / 30);
        assertEq(pv.premiumQuote(360, false), MONTH_PRICE * 12);
        uint256 before = bal(alice, SEND);
        _sub(alice, 7);
        assertEq(before - bal(alice, SEND), (MONTH_PRICE * 7 + 29) / 30);
        assertEq(pv.premiumSubscriptionOf(alice).expiresAt, START + 7 days);
    }

    function test_PayInEth() public {
        vm.prank(alice);
        vm.expectRevert(PremiumPriceNotSet.selector);
        p.premiumSubscribe(30, true, 1 ether);
        p.premiumSetPrices(MONTH_PRICE, 0.01 ether);
        vm.deal(alice, 0.01 ether);
        vm.prank(alice);
        p.premiumSubscribe{value: 0.01 ether}(30, true, 0.01 ether);
        assertEq(pv.premiumSubscriptionOf(alice).escrowEth, 0.01 ether);
        assertEq(bal(pv.premiumEscrow(), ETH), 0.01 ether);
        assertEq(pv.premiumStats().grossEth, 0.01 ether);
    }

    function test_SubscribeGuards() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(PremiumBadDuration.selector, 0));
        p.premiumSubscribe(0, false, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(PremiumBadDuration.selector, 3601));
        p.premiumSubscribe(3601, false, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(PremiumCostAboveMax.selector, MONTH_PRICE, MONTH_PRICE - 1));
        p.premiumSubscribe(30, false, MONTH_PRICE - 1);
        p.premiumSubscribe(3600, false, MONTH_PRICE * 120); // 120 months is the cap
        vm.expectRevert(abi.encodeWithSelector(PremiumTooSoonToExtend.selector, START + 1 days));
        p.premiumSubscribe(30, false, type(uint256).max);
        vm.stopPrank();
    }

    function test_ExtensionCarriesTheUnusedShare() public {
        _sub(alice, 30);
        vm.warp(START + 10 days);
        _sub(alice, 30);
        LibSendPremium.Subscription memory s = pv.premiumSubscriptionOf(alice);
        uint256 keep = (MONTH_PRICE * 20 days) / 30 days;
        assertEq(s.escrowSend, keep + MONTH_PRICE);
        assertEq(s.startedAt, START + 10 days);
        assertEq(s.expiresAt, START + 60 days);
        assertEq(pv.premiumStats().earnedSend, MONTH_PRICE - keep);
        // cancel a day later: 49 of the 50 days in the new period are unused
        vm.warp(START + 11 days);
        uint256 before = bal(alice, SEND);
        vm.prank(alice);
        (uint256 refund,) = p.premiumCancel();
        assertEq(refund, ((keep + MONTH_PRICE) * 49 days) / 50 days);
        assertEq(bal(alice, SEND) - before, refund);
        assertFalse(pv.premiumIsActive(alice));
    }

    function test_ResubscribeAfterExpiryReleasesTheOldEscrow() public {
        _sub(alice, 30);
        vm.warp(START + 40 days);
        _sub(alice, 30);
        assertEq(pv.premiumStats().earnedSend, MONTH_PRICE);
        assertEq(pv.premiumSubscriptionOf(alice).expiresAt, START + 70 days);
        assertEq(pv.premiumStats().subscribers, 1);
    }

    function test_MixedAssetsRefundInWhatWasPaid() public {
        p.premiumSetPrices(MONTH_PRICE, 0.03 ether);
        _sub(alice, 30);
        vm.warp(START + 15 days);
        giveEth(alice, 0.03 ether);
        vm.prank(alice);
        p.premiumSubscribe(30, true, 0.03 ether);
        // new period: START+15d .. START+60d (45 days); keep half the SEND
        LibSendPremium.Subscription memory s = pv.premiumSubscriptionOf(alice);
        assertEq(s.escrowSend, MONTH_PRICE / 2);
        assertEq(s.escrowEth, 0.03 ether);
        vm.warp(START + 30 days); // 30 of 45 days left
        vm.prank(alice);
        (uint256 rs, uint256 re) = p.premiumCancel();
        assertEq(rs, (MONTH_PRICE / 2 * 30 days) / 45 days);
        assertEq(re, (0.03 ether * 30 days) / 45 days);
        assertEq(bal(alice, ETH), re);
    }

    // ------------------------------------------------------------------
    // cancel, reconcile, withdraw
    // ------------------------------------------------------------------

    function test_CancelRefundsTheUnusedShare() public {
        _sub(alice, 30);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PremiumMinHoldingNotMet.selector, START + 1 days));
        p.premiumCancel();
        vm.warp(START + 6 days);
        vm.prank(alice);
        (uint256 refund,) = p.premiumCancel();
        assertEq(refund, 80_000 ether);
        assertEq(bal(alice, SEND), ALICE_SEND - 20_000 ether);
        assertFalse(pv.premiumIsActive(alice));
        assertEq(pv.premiumStats().activeSubscribers, 0);
        assertEq(pv.premiumStats().escrowSend, 0);
        vm.prank(alice);
        vm.expectRevert(PremiumNoSubscription.selector);
        p.premiumCancel();
    }

    function test_ReconcileReleasesExpiredEscrow() public {
        _sub(alice, 30);
        _sub(bob, 60);
        p.premiumReconcile(alice); // still running: nothing happens
        assertEq(pv.premiumStats().earnedSend, 0);
        vm.warp(START + 31 days);
        address[] memory users = new address[](2);
        users[0] = alice;
        users[1] = bob;
        vm.prank(makeAddr("keeper"));
        p.premiumReconcileMany(users);
        PremiumViewFacet.PremiumStats memory st = pv.premiumStats();
        assertEq(st.earnedSend, MONTH_PRICE);
        assertEq(st.escrowSend, 2 * MONTH_PRICE, "bob's running escrow stays");
        assertEq(st.activeSubscribers, 1);
        p.premiumReconcile(alice); // idempotent
        assertEq(pv.premiumStats().earnedSend, MONTH_PRICE);
    }

    function test_WithdrawSendsOnlyEarnedRevenue() public {
        vm.expectRevert(PremiumNothingToWithdraw.selector);
        p.premiumWithdrawToTreasury();
        _sub(alice, 30);
        _sub(bob, 30);
        vm.warp(START + 6 days);
        vm.prank(alice);
        p.premiumCancel();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        p.premiumWithdrawToTreasury();
        p.premiumWithdrawToTreasury();
        assertEq(bal(treasury, SEND), 20_000 ether);
        assertEq(bal(pv.premiumEscrow(), SEND), MONTH_PRICE, "bob's escrow is untouched");
        assertEq(pv.premiumStats().realisedSend, 20_000 ether);
        assertEq(pv.premiumStats().earnedSend, 0);
    }

    function test_SetPrices() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        p.premiumSetPrices(1, 1);
        vm.expectRevert(PremiumZeroFee.selector);
        p.premiumSetPrices(0, 1);
        _sub(alice, 30);
        p.premiumSetPrices(200_000 ether, 0.02 ether);
        assertEq(pv.premiumConfig().sendPerMonth, 200_000 ether);
        assertEq(pv.premiumSubscriptionOf(alice).escrowSend, MONTH_PRICE, "a running subscription keeps its price");
    }

    // ------------------------------------------------------------------
    // passes
    // ------------------------------------------------------------------

    function test_SetPassValidatesTheCollectionKey() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        p.premiumSetPass(passKey);
        vm.expectRevert(abi.encodeWithSelector(PremiumBadPassKey.selector, SEND));
        p.premiumSetPass(SEND);
        vm.expectRevert(abi.encodeWithSelector(PremiumBadPassKey.selector, pass1));
        p.premiumSetPass(pass1); // a token, not a collection
        uint256 heroKind = LibLedger.makeId(LibLedger.KIND_HERO, 0);
        p.premiumSetPass(heroKind);
        p.premiumSetPass(passKey);
        assertEq(pv.premiumConfig().passKey, passKey);
        assertTrue(pv.premiumIsPass(pass1));
        assertFalse(pv.premiumIsPass(otherDrop));
        p.premiumSetPass(0);
        assertFalse(pv.premiumIsPass(pass1));
    }

    function test_LockedPassGivesFreeAccess() public {
        mintTo(alice, pass1, 1);
        vm.prank(alice);
        vm.expectRevert(PremiumNoPass.selector);
        p.premiumLockPass(pass1);
        p.premiumSetPass(passKey);
        mintTo(alice, otherDrop, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PremiumNotAPass.selector, otherDrop));
        p.premiumLockPass(otherDrop);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PremiumNotPassHolder.selector, pass1));
        p.premiumLockPass(pass1);

        vm.prank(alice);
        p.premiumLockPass(pass1);
        assertEq(ledger.ledgerOwnerOf(pass1), pv.premiumEscrow());
        assertFalse(pv.premiumIsActive(alice), "15 s activation delay");
        vm.warp(START + 15);
        assertFalse(pv.premiumIsActive(alice));
        vm.warp(START + 16);
        assertTrue(pv.premiumIsActive(alice));
        assertFalse(pv.premiumHasSubscription(alice), "paid access only");
        PremiumViewFacet.PremiumStatus memory st = pv.premiumStatusOf(alice);
        assertTrue(st.passActive);
        assertEq(st.passActiveAt, START + 16);
        assertEq(pv.premiumStats().passesLocked, 1);

        mintTo(alice, LibLedger.makeId(LibLedger.KIND_DROP, (uint256(3) << 64) | 2), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PremiumPassAlreadyLocked.selector, pass1));
        p.premiumLockPass(LibLedger.makeId(LibLedger.KIND_DROP, (uint256(3) << 64) | 2));

        vm.prank(alice);
        p.premiumUnlockPass();
        assertEq(ledger.ledgerOwnerOf(pass1), alice);
        assertFalse(pv.premiumIsActive(alice));
        vm.prank(alice);
        vm.expectRevert(PremiumNoPassLocked.selector);
        p.premiumUnlockPass();
    }

    /// @dev Regression, the NFT-boost path was a live balance check with a sticky
    ///      stamp: access survived selling the NFT, buying it back reused the
    ///      old stamp, and a pass held for one transaction could count. Now
    ///      access lasts exactly while the pass is locked, and every lock
    ///      restarts the 15 s delay.
    function test_PassAccessEndsWithCustodyAndRestartsOnRelock() public {
        p.premiumSetPass(passKey);
        mintTo(alice, pass1, 1);
        vm.prank(alice);
        p.premiumLockPass(pass1);
        vm.warp(START + 100);
        assertTrue(pv.premiumIsActive(alice));
        // unlock and hand the pass to bob: alice's access ends at once
        vm.startPrank(alice);
        p.premiumUnlockPass();
        ledger.transfer(bob, pass1, 1);
        vm.stopPrank();
        assertFalse(pv.premiumIsActive(alice));
        // bob gives it back; alice re-locks: the old stamp is not reused
        vm.prank(bob);
        ledger.transfer(alice, pass1, 1);
        vm.prank(alice);
        p.premiumLockPass(pass1);
        assertFalse(pv.premiumIsActive(alice));
        assertEq(pv.premiumPassOf(alice).lockedAt, START + 100);
        // a pass locked and unlocked in one transaction never counts
        vm.startPrank(alice);
        p.premiumUnlockPass();
        p.premiumLockPass(pass1);
        bool during = pv.premiumIsActive(alice);
        p.premiumUnlockPass();
        vm.stopPrank();
        assertFalse(during);
    }

    /// @dev A hero on a quest cannot move into the premium vault.
    function test_ABusyHeroCannotBeLocked() public {
        p.premiumSetPass(LibLedger.makeId(LibLedger.KIND_HERO, 0));
        uint256 heroToken = LibLedger.makeId(LibLedger.KIND_HERO, 1);
        mintTo(alice, heroToken, 1);
        bytes32 pos = LibKdHero.STORAGE_POSITION;
        vm.store(diamond, pos, bytes32(uint256(1))); // heroCount = 1
        bytes32 heroSlot = keccak256(abi.encode(uint256(1), uint256(pos) + 1));
        vm.store(diamond, bytes32(uint256(heroSlot) + 2), bytes32(LibKdHero.GOLD_QUEST)); // status
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.GOLD_QUEST));
        p.premiumLockPass(heroToken);
        vm.store(diamond, bytes32(uint256(heroSlot) + 2), bytes32(LibKdHero.IDLE));
        vm.prank(alice);
        p.premiumLockPass(heroToken);
        assertEq(ledger.ledgerOwnerOf(heroToken), pv.premiumEscrow());
    }

    function test_ChangingThePassStopsOldPasses() public {
        p.premiumSetPass(passKey);
        mintTo(alice, pass1, 1);
        vm.prank(alice);
        p.premiumLockPass(pass1);
        vm.warp(START + 20);
        assertTrue(pv.premiumIsActive(alice));
        p.premiumSetPass(LibLedger.makeId(LibLedger.KIND_DROP, uint256(4) << 64));
        assertFalse(pv.premiumIsActive(alice));
        vm.prank(alice);
        p.premiumUnlockPass(); // can always get it back
        assertEq(ledger.ledgerOwnerOf(pass1), alice);
    }

    // ------------------------------------------------------------------
    // pause, init
    // ------------------------------------------------------------------

    function test_PauseBlocksEntriesOnly() public {
        p.premiumSetPass(passKey);
        mintTo(alice, pass1, 1);
        _sub(bob, 30);
        vm.prank(alice);
        p.premiumLockPass(pass1);
        admin.adminSetPaused(KEY, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        p.premiumSubscribe(30, false, type(uint256).max);
        mintTo(bob, LibLedger.makeId(LibLedger.KIND_DROP, (uint256(3) << 64) | 9), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        p.premiumLockPass(LibLedger.makeId(LibLedger.KIND_DROP, (uint256(3) << 64) | 9));
        vm.warp(START + 2 days);
        vm.prank(bob);
        p.premiumCancel();
        vm.prank(alice);
        p.premiumUnlockPass();
        p.premiumReconcile(bob);
        p.premiumWithdrawToTreasury();
        assertGt(bal(treasury, SEND), 0);
    }

    function test_InitRunsOnce() public {
        PremiumInit again = new PremiumInit();
        vm.expectRevert(PremiumAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(PremiumInit.initPremium, ()));
        PremiumViewFacet.PremiumConfig memory c = pv.premiumConfig();
        assertEq(c.sendPerMonth, MONTH_PRICE);
        assertEq(c.ethPerMonth, 0);
        assertEq(c.month, 30 days);
        assertEq(c.maxDays, 3600);
        assertEq(c.minHoldingPeriod, 1 days);
        assertEq(c.passActivationDelay, 15);
    }

    function test_SubscriberPages() public {
        _sub(alice, 30);
        _sub(bob, 30);
        address[] memory page = pv.premiumSubscribers(0, 10);
        assertEq(page.length, 2);
        assertEq(page[1], bob);
        assertEq(pv.premiumSubscribers(1, 1)[0], bob);
        assertEq(pv.premiumSubscribers(5, 1).length, 0);
        assertEq(pv.premiumSubscriberCount(), 2);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev A cancel splits the payment exactly into refund + earned, the
    ///      refund is the unused share, and the counters match the escrow.
    function testFuzz_CancelSplitsThePayment(uint16 days_, uint32 elapsed) public {
        uint256 d = bound(days_, 2, 3600);
        uint256 cost = (MONTH_PRICE * d + 29) / 30;
        _sub(alice, d);
        uint256 e = bound(elapsed, 1 days, d * 1 days - 1);
        vm.warp(START + e);
        vm.prank(alice);
        (uint256 refund,) = p.premiumCancel();
        assertEq(refund, (cost * (d * 1 days - e)) / (d * 1 days));
        PremiumViewFacet.PremiumStats memory st = pv.premiumStats();
        assertEq(refund + st.earnedSend, cost);
        assertEq(bal(pv.premiumEscrow(), SEND), st.escrowSend + st.earnedSend);
        assertEq(bal(alice, SEND), ALICE_SEND - cost + refund);
    }
}
