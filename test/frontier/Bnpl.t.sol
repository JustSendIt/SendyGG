// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "../farms/FarmsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {Guarded} from "../../contracts/libraries/Guarded.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdMonster} from "../../contracts/kingdoms/libraries/LibKdMonster.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {BnplFacet} from "../../contracts/frontier/BnplFacet.sol";
import {BnplViewFacet} from "../../contracts/frontier/BnplViewFacet.sol";
import {BnplInit} from "../../contracts/frontier/init/BnplInit.sol";
import "../../contracts/frontier/libraries/LibFrBnpl.sol";

/// @dev Test-only: gives a Kingdoms hero a monster stake.
contract MockFrBnplMonsterFacet is Guarded {
    function mockFrBnplSetStake(uint256 heroId, uint256 units) external onlyOwner {
        LibKdMonster.s().stake[heroId] = units;
    }
}

contract BnplTest is FarmsFixture {
    BnplFacet internal shop;
    BnplViewFacet internal views;
    address internal treasury = makeAddr("treasury");
    address internal dave = makeAddr("dave");
    bytes32 internal constant MODULE = "frontier.bnpl";

    uint256 internal constant T0 = 1_700_000_000;
    uint64 internal constant EXPIRY = uint64(T0 + 7 days);
    uint256 internal constant PRICE = 1 ether;
    uint256 internal constant DOWN = 0.25 ether;
    uint256 internal constant SEND_PRICE = 20_000_000e18; // about 1.5 ETH of $SEND

    function setUp() public {
        setUpTd();
        cutBnpl();
        cutIn(address(new MockFrBnplMonsterFacet()), _one(MockFrBnplMonsterFacet.mockFrBnplSetStake.selector), address(0), "");
        shop = BnplFacet(diamond);
        views = BnplViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        vm.warp(T0);
        mintTo(alice, heroId(1), 1);
        mintTo(alice, gearId(1), 1);
        mintTo(alice, dropId(1, 1), 1);
        giveEth(bob, 10 ether);
        giveEth(dave, 10 ether);
        giveSend(bob, 100_000_000e18);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function cutBnpl() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new BnplFacet()), ADD, shopSelectors());
        cuts[1] = IDiamond.FacetCut(address(new BnplViewFacet()), ADD, viewSelectors());
        cutIn(cuts, address(new BnplInit()), abi.encodeCall(BnplInit.initBnpl, ()));
    }

    function shopSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = BnplFacet.bnplList.selector;
        s[1] = BnplFacet.bnplCancel.selector;
        s[2] = BnplFacet.bnplOpen.selector;
        s[3] = BnplFacet.bnplPay.selector;
        s[4] = BnplFacet.bnplPayOff.selector;
        s[5] = BnplFacet.bnplForfeit.selector;
        s[6] = BnplFacet.bnplGiveUp.selector;
        s[7] = BnplFacet.bnplSetSaleFee.selector;
        s[8] = BnplFacet.bnplSetMinDown.selector;
        s[9] = BnplFacet.bnplSweepStranded.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = BnplViewFacet.bnplListingCount.selector;
        s[1] = BnplViewFacet.bnplListing.selector;
        s[2] = BnplViewFacet.bnplPlanCount.selector;
        s[3] = BnplViewFacet.bnplPlan.selector;
        s[4] = BnplViewFacet.bnplListingsOf.selector;
        s[5] = BnplViewFacet.bnplPlansOf.selector;
        s[6] = BnplViewFacet.bnplSalesOf.selector;
        s[7] = BnplViewFacet.bnplSchedule.selector;
        s[8] = BnplViewFacet.bnplOfToken.selector;
        s[9] = BnplViewFacet.bnplQuote.selector;
        s[10] = BnplViewFacet.bnplConfig.selector;
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.bnpl");
    }

    /// @dev alice lists hero 1 for 1 ETH: 0.25 down, then 3 installments over 30 days.
    function listHero() internal returns (uint256) {
        vm.prank(alice);
        return shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
    }

    function openHero() internal returns (uint256 planId) {
        listHero();
        vm.prank(bob);
        planId = shop.bnplOpen(1);
    }

    /// @dev The escrow holds no money, and exactly the NFTs of open listings
    ///      and active plans.
    function checkBooks(uint256[] memory ids) internal view {
        assertEq(bal(esc(), ETH), 0, "no ETH in escrow");
        assertEq(bal(esc(), SEND), 0, "no SEND in escrow");
        uint256 held;
        for (uint256 i; i < ids.length; ++i) {
            (uint256 listingId, uint256 planId) = views.bnplOfToken(ids[i]);
            bool inEscrow = ledger.ledgerOwnerOf(ids[i]) == esc();
            assertEq(inEscrow, listingId != 0 || planId != 0, "escrowed iff a listing or plan holds it");
            if (listingId != 0) assertTrue(views.bnplListing(listingId).active);
            if (planId != 0) assertEq(uint256(views.bnplPlan(planId).status), uint256(BnplPlanStatus.ACTIVE));
            if (inEscrow) ++held;
        }
        assertEq(views.bnplConfig().nftsHeld, held, "nftsHeld");
    }

    function allIds() internal pure returns (uint256[] memory r) {
        r = new uint256[](3);
        r[0] = LibLedger.makeId(LibLedger.KIND_HERO, 1);
        r[1] = LibLedger.makeId(LibLedger.KIND_GEAR, 1);
        r[2] = LibLedger.makeId(LibLedger.KIND_DROP, (uint256(1) << 64) | 1);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSetsTheMinimumDownPayment() public view {
        BnplConfigView memory c = views.bnplConfig();
        assertEq(c.saleFeeBps, 0);
        assertEq(c.minDownBps, 2_000);
        assertEq(c.maxSaleFeeBps, 100);
        assertEq(c.minDownFloorBps, 2_000);
        assertEq(c.maxDownBps, 8_000);
        assertEq(c.maxInstallments, 12);
        assertEq(c.minInterval, 1 days);
        assertEq(c.maxPlanDuration, 365 days);
        assertEq(c.paymentGrace, 3 days);
        assertEq(c.maxListingValidity, 30 days);
        assertEq(c.minPriceEth, 0.05 ether);
        assertEq(c.maxPriceEth, 1_000 ether);
        assertEq(c.minPriceSend, 500_000e18);
        assertEq(c.maxPriceSend, 10_000_000_000e18);
        assertEq(c.escrow, esc());
        assertEq(c.treasury, treasury);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        BnplInit again = new BnplInit();
        vm.expectRevert(BnplAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(BnplInit.initBnpl, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initBnpl();
    }

    // ------------------------------------------------------------------
    // listing
    // ------------------------------------------------------------------

    function test_ListEscrowsTheNftWithItsTerms() public {
        uint256 id = listHero();
        assertEq(id, 1);
        BnplListing memory l = views.bnplListing(1);
        assertEq(l.id, 1);
        assertEq(l.seller, alice);
        assertEq(l.tokenId, heroId(1));
        assertEq(l.currency, ETH);
        assertEq(l.price, PRICE);
        assertEq(l.downPayment, DOWN);
        assertEq(l.installments, 3);
        assertEq(l.planDuration, 30 days);
        assertEq(l.saleFeeBps, 0);
        assertEq(l.expiry, EXPIRY);
        assertTrue(l.active);
        assertEq(l.planId, 0);
        assertEq(l.createdAt, T0);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
        assertEq(views.bnplListingCount(), 1);
        assertEq(views.bnplListingsOf(alice), one(1));
        (uint256 lid, uint256 pid) = views.bnplOfToken(heroId(1));
        assertEq(lid, 1);
        assertEq(pid, 0);
        checkBooks(allIds());
    }

    function test_ListRefusesBadTerms() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(BnplBadCurrency.selector, 3));
        shop.bnplList(heroId(1), 3, PRICE, DOWN, 3, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplPriceOutOfRange.selector, 0.05 ether - 1, 0.05 ether, 1_000 ether));
        shop.bnplList(heroId(1), ETH, 0.05 ether - 1, 0.02 ether, 3, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplPriceOutOfRange.selector, 1_000 ether + 1, 0.05 ether, 1_000 ether));
        shop.bnplList(heroId(1), ETH, 1_000 ether + 1, 500 ether, 3, 30 days, EXPIRY);
        vm.expectRevert(
            abi.encodeWithSelector(BnplPriceOutOfRange.selector, 500_000e18 - 1, 500_000e18, 10_000_000_000e18)
        );
        shop.bnplList(heroId(1), SEND, 500_000e18 - 1, 200_000e18, 3, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplDownPaymentOutOfRange.selector, 0.2 ether - 1, 0.2 ether, 0.8 ether));
        shop.bnplList(heroId(1), ETH, PRICE, 0.2 ether - 1, 3, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplDownPaymentOutOfRange.selector, 0.8 ether + 1, 0.2 ether, 0.8 ether));
        shop.bnplList(heroId(1), ETH, PRICE, 0.8 ether + 1, 3, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplBadInstallments.selector, 0));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 0, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplBadInstallments.selector, 13));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 13, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplBadPlanDuration.selector, 3 days - 1));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 3 days - 1, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplBadPlanDuration.selector, 365 days + 1));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 365 days + 1, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplBadExpiry.selector, uint64(T0)));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 30 days, uint64(T0));
        vm.expectRevert(abi.encodeWithSelector(BnplBadExpiry.selector, uint64(T0 + 30 days + 1)));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 30 days, uint64(T0 + 30 days + 1));
        vm.stopPrank();
        // the edges are accepted
        vm.prank(alice);
        shop.bnplList(heroId(1), ETH, 0.05 ether, 0.04 ether, 12, 12 days, uint64(T0 + 30 days));
        vm.prank(alice);
        shop.bnplList(gearId(1), SEND, 10_000_000_000e18, 2_000_000_000e18, 1, 365 days, EXPIRY);
    }

    function test_ListRefusesWhatCannotGoOnLayaway() public {
        // not the owner
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplNotTokenOwner.selector, heroId(1), bob));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        // not an NFT
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplNotAnNft.selector, SEND));
        shop.bnplList(SEND, ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        // a staking position
        uint256 stake = LibLedger.makeId(LibLedger.KIND_STAKE, 1);
        mintTo(alice, stake, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BnplStakeRefused.selector, stake));
        shop.bnplList(stake, ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        // a hero wearing gear, a busy hero, a hero with a monster stake
        seedHero(7, "Geared", 0, 2);
        mintTo(alice, heroId(7), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BnplHeroNotBare.selector, 7));
        shop.bnplList(heroId(7), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        kd.mockTdSetHeroStatus(7, LibKdHero.ARENA);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 7, LibKdHero.ARENA));
        shop.bnplList(heroId(7), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        LibKdHero.Hero memory h = heroTemplate("Bare", 0, 2);
        h.gear[0] = 0;
        h.gear[3] = 0;
        kd.mockTdSetHero(8, h);
        mintTo(alice, heroId(8), 1);
        MockFrBnplMonsterFacet(diamond).mockFrBnplSetStake(8, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BnplHeroNotBare.selector, 8));
        shop.bnplList(heroId(8), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        MockFrBnplMonsterFacet(diamond).mockFrBnplSetStake(8, 0);
        vm.prank(alice);
        shop.bnplList(heroId(8), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
    }

    function test_CancelReturnsTheNftToTheSellerOnly() public {
        listHero();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplNotSeller.selector, 1, bob));
        shop.bnplCancel(1);
        admin.adminSetPaused(MODULE, true);
        vm.warp(EXPIRY + 1 days);
        vm.prank(alice);
        shop.bnplCancel(1);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), alice);
        assertFalse(views.bnplListing(1).active);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BnplListingInactive.selector, 1));
        shop.bnplCancel(1);
        vm.expectRevert(abi.encodeWithSelector(BnplNoSuchListing.selector, 2));
        shop.bnplCancel(2);
        checkBooks(allIds());
    }

    // ------------------------------------------------------------------
    // a plan
    // ------------------------------------------------------------------

    function test_OpenPaysTheDownPaymentToTheSeller() public {
        bnplSetFee(100); // 1%
        listHero();
        vm.deal(bob, 0.25 ether);
        vm.prank(bob);
        uint256 planId = shop.bnplOpen{value: 0.25 ether}(1);
        assertEq(planId, 1);
        BnplPlan memory p = views.bnplPlan(1);
        assertEq(p.id, 1);
        assertEq(p.listingId, 1);
        assertEq(p.buyer, bob);
        assertEq(p.seller, alice);
        assertEq(p.tokenId, heroId(1));
        assertEq(p.currency, ETH);
        assertEq(p.price, PRICE);
        assertEq(p.downPayment, DOWN);
        assertEq(p.installments, 3);
        assertEq(p.installmentsPaid, 0);
        assertEq(p.interval, 10 days);
        assertEq(p.paid, DOWN);
        assertEq(p.feesPaid, 0.0025 ether);
        assertEq(p.saleFeeBps, 100);
        assertEq(p.startedAt, T0);
        assertEq(p.deadline, T0 + 30 days);
        assertEq(uint256(p.status), uint256(BnplPlanStatus.ACTIVE));
        assertEq(bal(alice, ETH), 0.2475 ether);
        assertEq(bal(treasury, ETH), 0.0025 ether);
        assertEq(bal(bob, ETH), 10 ether, "msg.value wrapped, then the down payment taken");
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
        BnplListing memory l = views.bnplListing(1);
        assertFalse(l.active);
        assertEq(l.planId, 1);
        assertEq(views.bnplPlansOf(bob), one(1));
        assertEq(views.bnplSalesOf(alice), one(1));
        assertEq(views.bnplPlanCount(), 1);
        (uint256 lid, uint256 pid) = views.bnplOfToken(heroId(1));
        assertEq(lid, 0);
        assertEq(pid, 1);
        BnplSchedule memory sch = views.bnplSchedule(1);
        assertEq(sch.nextDueAt, T0 + 10 days);
        assertEq(sch.nextAmount, 0.25 ether);
        assertEq(sch.remaining, 0.75 ether);
        assertEq(sch.installmentsLeft, 3);
        assertEq(sch.forfeitableAt, T0 + 13 days + 1);
        assertFalse(sch.forfeitable);
        checkBooks(allIds());
    }

    function bnplSetFee(uint256 bps) internal {
        shop.bnplSetSaleFee(bps);
    }

    function test_OpenRefusals() public {
        listHero();
        vm.prank(alice);
        vm.expectRevert(BnplSelfPurchase.selector);
        shop.bnplOpen(1);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        shop.bnplOpen(1);
        admin.adminSetPaused(MODULE, false);
        vm.warp(EXPIRY + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplListingExpired.selector, 1, EXPIRY));
        shop.bnplOpen(1);
        vm.warp(EXPIRY);
        address poor = makeAddr("poor");
        vm.prank(poor);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, poor, ETH, 0, DOWN));
        shop.bnplOpen(1);
        vm.prank(bob);
        shop.bnplOpen(1); // the last second of the listing
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(BnplListingInactive.selector, 1));
        shop.bnplOpen(1);
        vm.expectRevert(abi.encodeWithSelector(BnplNoSuchListing.selector, 0));
        shop.bnplOpen(0);
    }

    function test_InstallmentsSumExactlyAndTheLastHandsOverTheNft() public {
        // 1 ETH, 0.3 down: 0.7 over 3 → 0.2333…, 0.2333…, 0.2333…+remainder
        vm.prank(alice);
        shop.bnplList(heroId(1), ETH, PRICE, 0.3 ether, 3, 30 days, EXPIRY);
        (uint256 per, uint256 last) = views.bnplQuote(PRICE, 0.3 ether, 3);
        assertEq(per, uint256(0.7 ether) / 3);
        assertEq(last, 0.7 ether - 2 * (uint256(0.7 ether) / 3));
        vm.prank(bob);
        uint256 planId = shop.bnplOpen(1);
        vm.prank(bob);
        assertEq(shop.bnplPay(planId), per);
        vm.warp(T0 + 15 days);
        // anyone may pay for the buyer
        vm.prank(dave);
        assertEq(shop.bnplPay(planId), per);
        assertEq(views.bnplSchedule(planId).nextAmount, last);
        assertEq(views.bnplSchedule(planId).nextDueAt, T0 + 30 days);
        vm.prank(bob);
        assertEq(shop.bnplPay(planId), last);
        BnplPlan memory p = views.bnplPlan(planId);
        assertEq(uint256(p.status), uint256(BnplPlanStatus.COMPLETED));
        assertEq(p.paid, PRICE);
        assertEq(p.installmentsPaid, 3);
        assertEq(p.closedAt, T0 + 15 days);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob, "the NFT goes to the buyer, not the payer");
        assertEq(bal(alice, ETH), PRICE);
        assertEq(bal(bob, ETH) + bal(dave, ETH), 20 ether - PRICE);
        BnplSchedule memory sch = views.bnplSchedule(planId);
        assertEq(sch.nextDueAt, 0);
        assertFalse(sch.forfeitable);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplPlanClosed.selector, planId));
        shop.bnplPay(planId);
        checkBooks(allIds());
    }

    function test_PayOffClearsThePlanAtOnce() public {
        uint256 planId = openHero();
        vm.prank(bob);
        shop.bnplPay(planId);
        vm.prank(bob);
        assertEq(shop.bnplPayOff(planId), 0.5 ether);
        BnplPlan memory p = views.bnplPlan(planId);
        assertEq(uint256(p.status), uint256(BnplPlanStatus.COMPLETED));
        assertEq(p.installmentsPaid, 3);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertEq(bal(alice, ETH), PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplPlanClosed.selector, planId));
        shop.bnplPayOff(planId);
        checkBooks(allIds());
    }

    function test_ALatePaymentIsTakenUntilSomeoneForfeits() public {
        uint256 planId = openHero();
        vm.warp(T0 + 20 days); // first installment 10 days late
        assertTrue(views.bnplSchedule(planId).forfeitable);
        vm.prank(bob);
        shop.bnplPay(planId);
        // the next due date is day 20 → forfeitable after day 23
        assertFalse(views.bnplSchedule(planId).forfeitable);
        assertEq(views.bnplSchedule(planId).forfeitableAt, T0 + 23 days + 1);
    }

    function test_ForfeitAfterGraceReturnsTheNftAndTheSellerKeepsThePayments() public {
        uint256 planId = openHero();
        vm.prank(bob);
        shop.bnplPay(planId); // 0.5 paid
        // second installment due on day 20; grace runs to day 23
        vm.warp(T0 + 23 days);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(BnplPlanCurrent.selector, planId, T0 + 23 days + 1));
        shop.bnplForfeit(planId);
        vm.warp(T0 + 23 days + 1);
        vm.prank(dave); // anyone may forfeit
        shop.bnplForfeit(planId);
        BnplPlan memory p = views.bnplPlan(planId);
        assertEq(uint256(p.status), uint256(BnplPlanStatus.FORFEITED));
        assertEq(ledger.ledgerOwnerOf(heroId(1)), alice);
        assertEq(bal(alice, ETH), 0.5 ether, "the seller keeps what was paid");
        assertEq(bal(bob, ETH), 9.5 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BnplPlanClosed.selector, planId));
        shop.bnplPay(planId);
        vm.expectRevert(abi.encodeWithSelector(BnplPlanClosed.selector, planId));
        shop.bnplForfeit(planId);
        checkBooks(allIds());
        // the seller can list it again
        vm.prank(alice);
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 30 days, uint64(block.timestamp + 1 days));
    }

    function test_TheBuyerMayGiveUp() public {
        uint256 planId = openHero();
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(BnplNotBuyer.selector, planId, dave));
        shop.bnplGiveUp(planId);
        vm.prank(bob);
        shop.bnplGiveUp(planId);
        assertEq(uint256(views.bnplPlan(planId).status), uint256(BnplPlanStatus.GIVEN_UP));
        assertEq(ledger.ledgerOwnerOf(heroId(1)), alice);
        assertEq(bal(alice, ETH), DOWN);
        vm.expectRevert(abi.encodeWithSelector(BnplNoSuchPlan.selector, 2));
        shop.bnplGiveUp(2);
        checkBooks(allIds());
    }

    function test_SendPlansAndPausedPayments() public {
        vm.prank(alice);
        shop.bnplList(dropId(1, 1), SEND, SEND_PRICE, 5_000_000e18, 2, 14 days, EXPIRY);
        vm.prank(bob);
        uint256 planId = shop.bnplOpen(1);
        assertEq(bal(alice, SEND), 5_000_000e18);
        // a pause stops new plans, never payments
        admin.adminSetPaused(MODULE, true);
        admin.adminSetPaused(LibLedger.MODULE, true);
        vm.prank(bob);
        assertEq(shop.bnplPay(planId), 7_500_000e18);
        vm.prank(bob);
        assertEq(shop.bnplPay(planId), 7_500_000e18);
        assertEq(ledger.ledgerOwnerOf(dropId(1, 1)), bob);
        assertEq(bal(alice, SEND), SEND_PRICE);
        assertEq(bal(bob, SEND), 100_000_000e18 - SEND_PRICE);
        checkBooks(allIds());
    }

    function test_TheSaleFeeIsFixedWhenListed() public {
        listHero(); // listed at 0%
        bnplSetFee(100);
        vm.prank(alice);
        shop.bnplList(gearId(1), ETH, PRICE, DOWN, 1, 1 days, EXPIRY); // listed at 1%
        vm.startPrank(bob);
        shop.bnplOpen(1);
        shop.bnplOpen(2);
        shop.bnplPayOff(1);
        shop.bnplPayOff(2);
        vm.stopPrank();
        assertEq(views.bnplPlan(1).feesPaid, 0);
        assertEq(views.bnplPlan(2).feesPaid, 0.01 ether);
        assertEq(bal(treasury, ETH), 0.01 ether);
        assertEq(bal(alice, ETH), 2 ether - 0.01 ether);
        checkBooks(allIds());
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerSettersAreBoundedAndOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shop.bnplSetSaleFee(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shop.bnplSetMinDown(3_000);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shop.bnplSweepStranded(ETH, alice);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(BnplFeeTooHigh.selector, 101));
        shop.bnplSetSaleFee(101);
        vm.expectRevert(abi.encodeWithSelector(BnplBadMinDown.selector, 1_999));
        shop.bnplSetMinDown(1_999);
        vm.expectRevert(abi.encodeWithSelector(BnplBadMinDown.selector, 8_001));
        shop.bnplSetMinDown(8_001);
        shop.bnplSetSaleFee(100);
        shop.bnplSetMinDown(5_000);
        assertEq(views.bnplConfig().saleFeeBps, 100);
        assertEq(views.bnplConfig().minDownBps, 5_000);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BnplDownPaymentOutOfRange.selector, DOWN, 0.5 ether, 0.8 ether));
        shop.bnplList(heroId(1), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
    }

    function test_SweepReturnsOnlyStrays() public {
        uint256 planId = openHero();
        vm.prank(alice);
        shop.bnplList(gearId(1), ETH, PRICE, DOWN, 3, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(BnplNothingToSweep.selector, heroId(1)));
        shop.bnplSweepStranded(heroId(1), owner);
        vm.expectRevert(abi.encodeWithSelector(BnplNothingToSweep.selector, gearId(1)));
        shop.bnplSweepStranded(gearId(1), owner);
        vm.expectRevert(abi.encodeWithSelector(BnplNothingToSweep.selector, ETH));
        shop.bnplSweepStranded(ETH, owner);
        vm.expectRevert(BnplZeroAddress.selector);
        shop.bnplSweepStranded(ETH, address(0));
        vm.prank(bob);
        ledger.transfer(esc(), SEND, 1_000e18);
        vm.prank(alice);
        ledger.transfer(esc(), dropId(1, 1), 1);
        assertEq(shop.bnplSweepStranded(SEND, bob), 1_000e18);
        assertEq(shop.bnplSweepStranded(dropId(1, 1), alice), 1);
        assertEq(ledger.ledgerOwnerOf(dropId(1, 1)), alice);
        assertEq(uint256(views.bnplPlan(planId).status), uint256(BnplPlanStatus.ACTIVE));
        checkBooks(allIds());
    }

    function test_QuoteRefusesBadInstallments() public {
        vm.expectRevert(abi.encodeWithSelector(BnplBadInstallments.selector, 0));
        views.bnplQuote(PRICE, DOWN, 0);
        vm.expectRevert(abi.encodeWithSelector(BnplBadInstallments.selector, 13));
        views.bnplQuote(PRICE, DOWN, 13);
    }

    // ------------------------------------------------------------------
    // value conservation
    // ------------------------------------------------------------------

    function testFuzz_EveryPaymentReachesTheSellerOrTheTreasury(
        uint96 rawPrice,
        uint16 rawDown,
        uint8 rawCount,
        uint8 rawPaid,
        uint8 fee
    ) public {
        uint256 price = bound(uint256(rawPrice), 0.05 ether, 5 ether);
        uint256 count = bound(uint256(rawCount), 1, 12);
        uint256 down = (price * bound(uint256(rawDown), 2_000, 8_000)) / 10_000 + 1;
        if (down > (price * 8_000) / 10_000) down = (price * 8_000) / 10_000;
        shop.bnplSetSaleFee(bound(uint256(fee), 0, 100));
        vm.prank(alice);
        shop.bnplList(heroId(1), ETH, price, down, count, count * 2 days, EXPIRY);
        vm.prank(bob);
        uint256 planId = shop.bnplOpen(1);
        uint256 paidCount = bound(uint256(rawPaid), 0, count);
        for (uint256 i; i < paidCount; ++i) {
            vm.prank(bob);
            shop.bnplPay(planId);
        }
        BnplPlan memory p = views.bnplPlan(planId);
        assertEq(bal(bob, ETH), 10 ether - p.paid);
        assertEq(bal(alice, ETH) + bal(treasury, ETH), p.paid);
        assertEq(bal(treasury, ETH), p.feesPaid);
        if (paidCount == count) {
            assertEq(p.paid, price);
            assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        } else {
            assertEq(views.bnplSchedule(planId).remaining, price - p.paid);
        }
        checkBooks(allIds());
    }
}
