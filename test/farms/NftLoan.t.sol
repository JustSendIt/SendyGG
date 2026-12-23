// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "./FarmsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NftLoanFacet, NftLoanBoxOpening} from "../../contracts/farms/NftLoanFacet.sol";
import {NftLoanAdminFacet} from "../../contracts/farms/NftLoanAdminFacet.sol";
import {NftLoanViewFacet} from "../../contracts/farms/NftLoanViewFacet.sol";
import {NftLoanInit} from "../../contracts/farms/init/NftLoanInit.sol";
import "../../contracts/farms/libraries/LibSendNftLoan.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {MockSendlingFacet} from "../sendlings/MockSendlings.sol";

contract NftLoanTest is FarmsFixture {
    NftLoanFacet internal loans;
    NftLoanAdminFacet internal loanAdmin;
    NftLoanViewFacet internal views;
    address internal treasury = makeAddr("treasury");
    bytes32 internal constant MODULE = "farms.nftLoan";

    uint256 internal constant T0 = 1_700_000_000;
    uint64 internal constant EXPIRY = uint64(T0 + 7 days);

    function setUp() public {
        setUpTd();
        cutNftLoan();
        loans = NftLoanFacet(diamond);
        loanAdmin = NftLoanAdminFacet(diamond);
        views = NftLoanViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        vm.warp(T0);
        mintTo(bob, heroId(1), 1);
        mintTo(bob, heroId(2), 1);
        giveEth(alice, 10 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("farms.nftLoan");
    }

    /// @dev alice offers 1 ETH at 10% APR for 30 days against hero 1.
    function offer() internal returns (uint256) {
        vm.prank(alice);
        return loans.nftLoanCreateOffer(HEROES, heroId(1), 1 ether, 1_000, 30 days, EXPIRY);
    }

    function offerAndAccept() internal returns (uint256 loanId) {
        offer();
        vm.prank(bob);
        loanId = loans.nftLoanAccept(1, heroId(1));
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSetsFeesAndWhitelistsTheGameCollections() public view {
        NftLoanConfigView memory c = views.nftLoanConfig();
        assertEq(c.protocolFeeBps, 500);
        assertEq(c.originationFeeBps, 0);
        assertEq(c.minAprBps, 0);
        assertEq(c.maxProtocolFeeBps, 1_000);
        assertEq(c.maxOriginationFeeBps, 200);
        assertEq(c.maxMinAprBps, 1_000);
        assertEq(c.maxAprBps, 50_000);
        assertEq(c.minPrincipal, 0.001 ether);
        assertEq(c.maxPrincipal, 1_000 ether);
        assertEq(c.minDuration, 1 days);
        assertEq(c.maxDuration, 365 days);
        assertEq(c.minOfferValidity, 1 hours);
        assertEq(c.maxOfferValidity, 90 days);
        assertEq(c.maxOffersPerLender, 100);
        assertEq(c.gracePeriod, 1 hours);
        assertEq(c.treasury, treasury);
        assertEq(c.escrow, esc());
        (uint256[] memory keys, bool[] memory on) = views.nftLoanCollections();
        assertEq(keys.length, 3);
        assertEq(keys[0], HEROES);
        assertEq(keys[1], GEARS);
        assertEq(keys[2], STAKES);
        assertTrue(on[0] && on[1] && on[2]);
        assertFalse(views.nftLoanIsWhitelisted(dropCollection(1)));
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        NftLoanInit again = new NftLoanInit();
        vm.expectRevert(NftLoanAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(NftLoanInit.initNftLoan, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initNftLoan();
    }

    // ------------------------------------------------------------------
    // offer, accept, repay: exact numbers
    // ------------------------------------------------------------------

    function test_CreateOfferEscrowsThePrincipal() public {
        uint256 id = offer();
        assertEq(id, 1);
        NftLoanOffer memory o = views.nftLoanOffer(1);
        assertEq(o.lender, alice);
        assertEq(o.collection, HEROES);
        assertEq(o.tokenId, heroId(1));
        assertEq(o.principal, 1 ether);
        assertEq(o.originationFee, 0);
        assertEq(o.feeTo, treasury);
        assertEq(o.aprBps, 1_000);
        assertEq(o.duration, 30 days);
        assertEq(o.expiry, EXPIRY);
        assertEq(o.protocolFeeBps, 500);
        assertTrue(o.active);
        assertEq(o.createdAt, T0);
        assertEq(bal(alice, ETH), 9 ether);
        assertEq(bal(esc(), ETH), 1 ether);
        assertEq(views.nftLoanOfferCount(), 1);
        assertEq(views.nftLoanOfferAt(0).lender, alice);
        assertEq(views.nftLoanOffersOf(alice), one(1));
        assertEq(views.nftLoanOpenOffersOf(alice), 1);
        assertEq(views.nftLoanConfig().openOffers, 1);
        assertEq(views.nftLoanConfig().ethHeld, 1 ether);
    }

    /// @dev Index-based views take a 0-based index; the structs they return
    ///      carry the 1-based id (Send Farms panel / R4 batch).
    function test_IndexViewsCarryTheId() public {
        offer();
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, heroId(2), 1 ether, 1_000, 30 days, EXPIRY);
        vm.prank(bob);
        loans.nftLoanAccept(2, heroId(2));
        assertEq(views.nftLoanOffer(1).id, 1);
        assertEq(views.nftLoanOfferAt(0).id, 1);
        assertEq(views.nftLoanOfferAt(1).id, 2);
        assertEq(views.nftLoanAt(0).id, 1);
        assertEq(views.nftLoanAt(0).offerId, 2);
        assertEq(views.nftLoanGet(1).id, 1);
    }

    function test_CreateOfferWrapsMsgValue() public {
        vm.deal(carol, 2 ether);
        vm.prank(carol);
        loans.nftLoanCreateOffer{value: 2 ether}(HEROES, 0, 1.5 ether, 1_000, 30 days, EXPIRY);
        assertEq(bal(carol, ETH), 0.5 ether);
        assertEq(views.nftLoanOffer(1).principal, 1.5 ether);
    }

    function test_AcceptEscrowsTheNftAndPaysThePrincipal() public {
        uint256 loanId = offerAndAccept();
        assertEq(loanId, 1);
        NftLoan memory l = views.nftLoanGet(1);
        assertEq(l.offerId, 1);
        assertEq(l.borrower, bob);
        assertEq(l.lender, alice);
        assertEq(l.tokenId, heroId(1));
        assertEq(l.collection, HEROES);
        assertEq(l.principal, 1 ether);
        assertEq(l.aprBps, 1_000);
        assertEq(l.protocolFeeBps, 500);
        assertEq(l.startTime, T0);
        assertEq(l.deadline, T0 + 30 days);
        assertEq(uint8(l.status), uint8(NftLoanStatus.ACTIVE));
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
        assertEq(bal(bob, ETH), 1 ether);
        assertEq(bal(esc(), ETH), 0);
        assertFalse(views.nftLoanOffer(1).active);
        assertEq(views.nftLoanOffer(1).loanId, 1);
        assertEq(views.nftLoanOfToken(heroId(1)), 1);
        assertEq(views.nftLoanActiveLoansOf(HEROES), 1);
        assertEq(views.nftLoansOfBorrower(bob), one(1));
        assertEq(views.nftLoansOfLender(alice), one(1));
        assertEq(views.nftLoanCount(), 1);
        assertEq(views.nftLoanAt(0).borrower, bob);
        assertEq(views.nftLoanOpenOffersOf(alice), 0);
    }

    function test_RepayAfterFifteenDaysExactNumbers() public {
        offerAndAccept();
        vm.warp(T0 + 15 days);
        // ceil(1e18 × 1000 × 15 days / (10,000 × 365 days)) = 4109589041095891
        NftLoanDue memory d = views.nftLoanDue(1);
        assertEq(d.interest, 4109589041095891);
        assertEq(d.protocolFee, 205479452054794); // 5% of the interest
        assertEq(d.total, 1 ether + 4109589041095891);
        assertEq(d.lenderReceives, 1 ether + 4109589041095891 - 205479452054794);
        assertEq(d.repayBy, T0 + 30 days + 1 hours);
        assertEq(d.timeLeft, 15 days + 1 hours);
        assertFalse(d.defaulted);

        giveEth(bob, 0.01 ether);
        vm.prank(bob);
        uint256 total = loans.nftLoanRepay(1);
        assertEq(total, 1 ether + 4109589041095891);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertEq(bal(alice, ETH), 9 ether + 1 ether + 4109589041095891 - 205479452054794);
        assertEq(bal(treasury, ETH), 205479452054794);
        assertEq(bal(bob, ETH), 1.01 ether - total);
        NftLoan memory l = views.nftLoanGet(1);
        assertEq(uint8(l.status), uint8(NftLoanStatus.REPAID));
        assertEq(l.interestPaid, 4109589041095891);
        assertEq(l.protocolFeePaid, 205479452054794);
        assertEq(l.closedAt, T0 + 15 days);
        assertEq(views.nftLoanOfToken(heroId(1)), 0);
        assertEq(views.nftLoanActiveLoansOf(HEROES), 0);
        assertEq(views.nftLoanDue(1).total, 0);
    }

    function test_RepayPayableKeepsTheChangeInTheLedger() public {
        offerAndAccept();
        vm.warp(T0 + 15 days);
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        uint256 total = loans.nftLoanRepay{value: 1 ether}(1);
        assertEq(bal(bob, ETH), 2 ether - total);
    }

    function test_MinimumInterestIsFiveBpsOrOneDay() public {
        offerAndAccept();
        giveEth(bob, 0.01 ether);
        vm.warp(T0 + 1);
        // one day at 10% = 0.000273972602739727 ETH < 5 bps = 0.0005 ETH
        assertEq(views.nftLoanDue(1).interest, 0.0005 ether);
        vm.prank(bob);
        assertEq(loans.nftLoanRepay(1), 1.0005 ether);

        // at 500% APR one day (0.013698630136986302 ETH) is the larger floor
        mintTo(bob, heroId(3), 1);
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, heroId(3), 1 ether, 50_000, 30 days, EXPIRY);
        vm.prank(bob);
        loans.nftLoanAccept(2, heroId(3));
        vm.warp(T0 + 2);
        assertEq(views.nftLoanDue(2).interest, 13698630136986302);
    }

    function test_RepayGuards() public {
        offerAndAccept();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanTooRecent.selector, 1));
        loans.nftLoanRepay(1);
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotBorrower.selector, 1, alice));
        loans.nftLoanRepay(1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNoSuchLoan.selector, 2));
        loans.nftLoanRepay(2);
        // bob holds 1 ETH; 1 ETH + interest is more than that
        vm.prank(bob);
        vm.expectPartialRevert(LedgerInsufficientBalance.selector);
        loans.nftLoanRepay(1);
    }

    function test_RepayWindowEndsOneHourAfterTheDeadline() public {
        offerAndAccept();
        giveEth(bob, 1 ether);
        uint256 snap = vm.snapshotState();
        vm.warp(T0 + 30 days + 1 hours);
        vm.prank(bob);
        loans.nftLoanRepay(1);
        vm.revertToState(snap);
        vm.warp(T0 + 30 days + 1 hours + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanRepayWindowClosed.selector, 1, T0 + 30 days + 1 hours));
        loans.nftLoanRepay(1);
    }

    function test_ClaimDefaultAfterTheGraceHour() public {
        offerAndAccept();
        vm.warp(T0 + 30 days + 1 hours);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotDefaulted.selector, 1, T0 + 30 days + 1 hours + 1));
        loans.nftLoanClaimDefault(1);
        vm.warp(T0 + 30 days + 1 hours + 1);
        assertTrue(views.nftLoanDue(1).defaulted);
        assertEq(views.nftLoanDue(1).timeLeft, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotLender.selector, 1, bob));
        loans.nftLoanClaimDefault(1);
        vm.prank(alice);
        loans.nftLoanClaimDefault(1);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), alice);
        NftLoan memory l = views.nftLoanGet(1);
        assertEq(uint8(l.status), uint8(NftLoanStatus.DEFAULTED));
        assertEq(l.closedAt, T0 + 30 days + 1 hours + 1);
        assertEq(views.nftLoanActiveLoansOf(HEROES), 0);
        assertEq(views.nftLoanOfToken(heroId(1)), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotActive.selector, 1));
        loans.nftLoanClaimDefault(1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotActive.selector, 1));
        loans.nftLoanRepay(1);
    }

    // ------------------------------------------------------------------
    // collection-wide offers
    // ------------------------------------------------------------------

    function test_CollectionOfferTakesAnyTokenOfTheCollection() public {
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 30 days, EXPIRY);
        mintTo(bob, gearId(1), 1);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanWrongCollection.selector, gearId(1), HEROES));
        loans.nftLoanAccept(1, gearId(1));
        vm.expectRevert(abi.encodeWithSelector(NftLoanWrongCollection.selector, 0, HEROES));
        loans.nftLoanAccept(1, 0);
        loans.nftLoanAccept(1, heroId(2));
        vm.stopPrank();
        assertEq(views.nftLoanGet(1).tokenId, heroId(2));
    }

    function test_SingleTokenOfferTakesOnlyThatToken() public {
        offer();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanWrongToken.selector, 1, heroId(2)));
        loans.nftLoanAccept(1, heroId(2));
    }

    /// @dev S25: before the fix an offer on a Sendling couldn't pin what travels with it; the holder unfuelled
    ///      it, emptied its pocket and took its pieces off before accepting, then defaulted, and the lender got a
    ///      stripped Sendling. Now an offer names one Sendling, made with `nftLoanCreateOfferPinned` (the lender
    ///      commits to the travel hash and Fuel it was shown; #40), and is accepted only while it carries exactly that
    ///      hash and at least that Fuel (#43); a plain or collection-wide offer on Sendlings is refused, and so is a
    ///      Toy Box being opened (stage 2, R19). The real Sendling module's answers are in
    ///      test/sendlings/GroupMarkets.t.sol (#41, R19).
    function test_S25_AnOfferOnASendlingPinsWhatTravelsWithIt() public {
        uint256 sendlings = LibSendlingIds.sendlingId(0);
        uint256 sid = LibSendlingIds.sendlingId(5);
        mintTo(bob, sid, 1);
        loanAdmin.nftLoanSetCollection(sendlings, true);
        // the plain create never takes a Sendling
        vm.prank(alice);
        vm.expectRevert(NftLoanSendlingNeedsPin.selector);
        loans.nftLoanCreateOffer(sendlings, sid, 1 ether, 1_000, 30 days, EXPIRY);
        // without the Sendlings module nothing can be pinned: refused
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, 0, sid));
        loans.nftLoanCreateOfferPinned(sendlings, sid, 1 ether, 1_000, 30 days, EXPIRY, bytes32(uint256(1)), 0);
        bytes4[] memory sel = new bytes4[](3);
        sel[0] = MockSendlingFacet.sendlingTravelHashOf.selector;
        sel[1] = MockSendlingFacet.mockSendlingSetStage.selector;
        sel[2] = MockSendlingFacet.sendlingStageOf.selector;
        cutIn(address(new MockSendlingFacet()), sel, address(0), "");
        MockSendlingFacet sl = MockSendlingFacet(diamond);
        // a box being opened takes no offer, whatever it pins (R19)
        sl.mockSendlingSetStage(sid, 2);
        (, bytes32 opening, uint256 fuelOpening) = sl.sendlingTravelHashOf(sid);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBoxOpening.selector, sid));
        loans.nftLoanCreateOfferPinned(sendlings, sid, 1 ether, 1_000, 30 days, EXPIRY, opening, fuelOpening);
        sl.mockSendlingSetStage(sid, 4);
        (, bytes32 pin, uint256 fuelNow) = sl.sendlingTravelHashOf(sid);

        vm.prank(alice);
        vm.expectRevert(NftLoanSendlingNeedsToken.selector);
        loans.nftLoanCreateOfferPinned(sendlings, 0, 1 ether, 1_000, 30 days, EXPIRY, pin, fuelNow);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, 0, sid));
        loans.nftLoanCreateOfferPinned(sendlings, sid, 1 ether, 1_000, 30 days, EXPIRY, keccak256("not what it carries"), fuelNow);
        vm.prank(alice);
        uint256 offerId = loans.nftLoanCreateOfferPinned(sendlings, sid, 1 ether, 1_000, 30 days, EXPIRY, pin, fuelNow);
        (bytes32 kept, uint256 floor) = loans.nftLoanOfferPin(offerId);
        assertEq(kept, pin);
        assertEq(floor, fuelNow);
        sl.mockSendlingSetStage(sid, 5); // what travels with it changed
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, offerId, sid));
        loans.nftLoanAccept(offerId, sid);
        sl.mockSendlingSetStage(sid, 4); // back as it was offered
        vm.prank(bob);
        loans.nftLoanAccept(offerId, sid);
        assertEq(ledger.ledgerOwnerOf(sid), esc());
    }

    function test_DropCollectionsNeedTheOwnersWhitelist() public {
        uint256 drop = dropCollection(3);
        mintTo(bob, dropId(3, 9), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanCollectionNotWhitelisted.selector, drop));
        loans.nftLoanCreateOffer(drop, 0, 1 ether, 1_000, 30 days, EXPIRY);
        loanAdmin.nftLoanSetCollection(drop, true);
        vm.prank(alice);
        loans.nftLoanCreateOffer(drop, dropId(3, 9), 1 ether, 1_000, 30 days, EXPIRY);
        vm.prank(bob);
        loans.nftLoanAccept(1, dropId(3, 9));
        (uint256[] memory keys,) = views.nftLoanCollections();
        assertEq(keys.length, 4);
        assertEq(keys[3], drop);
    }

    // ------------------------------------------------------------------
    // origination fee and treasury snapshot
    // ------------------------------------------------------------------

    function test_OriginationFeeGoesToTheTreasuryOfTheOffer() public {
        loanAdmin.nftLoanSetOriginationFee(200);
        offer(); // 2% of 1 ETH escrowed as the fee, 0.98 ETH principal
        NftLoanOffer memory o = views.nftLoanOffer(1);
        assertEq(o.principal, 0.98 ether);
        assertEq(o.originationFee, 0.02 ether);
        address newTreasury = makeAddr("newTreasury");
        admin.adminSetTreasury(newTreasury);
        vm.prank(bob);
        loans.nftLoanAccept(1, heroId(1));
        assertEq(bal(bob, ETH), 0.98 ether);
        assertEq(bal(treasury, ETH), 0.02 ether); // the treasury when the offer was made
        vm.warp(T0 + 15 days);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        loans.nftLoanRepay(1);
        // interest on 0.98 ETH; its protocol share goes to the live treasury
        uint256 interest = (uint256(0.98 ether) * 1_000 * 15 days + 10_000 * 365 days - 1) / (10_000 * 365 days);
        assertEq(bal(newTreasury, ETH), interest * 500 / 10_000);
    }

    function test_OriginationRateCutAppliesRiseIsIgnored() public {
        loanAdmin.nftLoanSetOriginationFee(200);
        offer(); // offer 1 escrows a 2% fee
        loanAdmin.nftLoanSetOriginationFee(100);
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, heroId(2), 1 ether, 1_000, 30 days, EXPIRY); // offer 2: 1%
        // offer 1, rate cut from 2% to 1% before acceptance: the cut applies
        vm.prank(bob);
        loans.nftLoanAccept(1, heroId(1));
        assertEq(views.nftLoanGet(1).principal, 0.99 ether);
        assertEq(bal(treasury, ETH), 0.01 ether);
        // offer 2, rate rise from 1% to 2% before acceptance: ignored
        loanAdmin.nftLoanSetOriginationFee(200);
        vm.prank(bob);
        loans.nftLoanAccept(2, heroId(2));
        assertEq(views.nftLoanGet(2).principal, 0.99 ether);
        assertEq(bal(treasury, ETH), 0.02 ether);
    }

    function test_CancelRefundsPrincipalAndFee() public {
        loanAdmin.nftLoanSetOriginationFee(200);
        offer();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotLender.selector, 1, bob));
        loans.nftLoanCancelOffer(1);
        vm.warp(EXPIRY + 1); // works after expiry
        vm.prank(alice);
        loans.nftLoanCancelOffer(1);
        assertEq(bal(alice, ETH), 10 ether);
        assertEq(views.nftLoanConfig().ethHeld, 0);
        assertEq(views.nftLoanOpenOffersOf(alice), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanOfferNotActive.selector, 1));
        loans.nftLoanCancelOffer(1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNoSuchOffer.selector, 2));
        loans.nftLoanCancelOffer(2);
    }

    // ------------------------------------------------------------------
    // offer and accept validation
    // ------------------------------------------------------------------

    function test_CreateOfferValidation() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBadExpiry.selector, uint64(T0 + 1 hours - 1)));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 30 days, uint64(T0 + 1 hours - 1));
        vm.expectRevert(abi.encodeWithSelector(NftLoanBadExpiry.selector, uint64(T0 + 90 days + 1)));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 30 days, uint64(T0 + 90 days + 1));
        vm.expectRevert(abi.encodeWithSelector(NftLoanPrincipalTooSmall.selector, 0.001 ether - 1));
        loans.nftLoanCreateOffer(HEROES, 0, 0.001 ether - 1, 1_000, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(NftLoanPrincipalTooLarge.selector, 1_000 ether + 1));
        loans.nftLoanCreateOffer(HEROES, 0, 1_000 ether + 1, 1_000, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(NftLoanAprTooHigh.selector, 50_001));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 50_001, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(NftLoanDurationTooShort.selector, 1 days - 1));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 1 days - 1, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(NftLoanDurationTooLong.selector, 365 days + 1));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 365 days + 1, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(NftLoanWrongCollection.selector, gearId(1), HEROES));
        loans.nftLoanCreateOffer(HEROES, gearId(1), 1 ether, 1_000, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNoSuchToken.selector, heroId(77)));
        loans.nftLoanCreateOffer(HEROES, heroId(77), 1 ether, 1_000, 30 days, EXPIRY);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, ETH, 10 ether, 11 ether));
        loans.nftLoanCreateOffer(HEROES, 0, 11 ether, 1_000, 30 days, EXPIRY);
        vm.stopPrank();
        loanAdmin.nftLoanSetMinApr(500);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanAprTooLow.selector, 499, 500));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 499, 30 days, EXPIRY);
    }

    function test_HundredOpenOffersPerLender() public {
        giveEth(alice, 1 ether);
        vm.startPrank(alice);
        for (uint256 i = 0; i < 100; ++i) {
            loans.nftLoanCreateOffer(HEROES, 0, 0.001 ether, 1_000, 30 days, EXPIRY);
        }
        vm.expectRevert(abi.encodeWithSelector(NftLoanTooManyOffers.selector, alice));
        loans.nftLoanCreateOffer(HEROES, 0, 0.001 ether, 1_000, 30 days, EXPIRY);
        loans.nftLoanCancelOffer(1);
        loans.nftLoanCreateOffer(HEROES, 0, 0.001 ether, 1_000, 30 days, EXPIRY);
        vm.stopPrank();
    }

    function test_AcceptValidation() public {
        offer();
        vm.prank(alice);
        vm.expectRevert(NftLoanSelfDeal.selector);
        loans.nftLoanAccept(1, heroId(1));
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNotTokenOwner.selector, heroId(1), carol));
        loans.nftLoanAccept(1, heroId(1));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNoSuchOffer.selector, 0));
        loans.nftLoanAccept(0, heroId(1));
        // busy hero
        seedHero(1, "Busy", LibKdHero.MAGE, 2);
        kd.mockTdSetHeroStatus(1, LibKdHero.ARENA);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.ARENA));
        loans.nftLoanAccept(1, heroId(1));
        kd.mockTdSetHeroStatus(1, LibKdHero.IDLE);
        // a collection removed after the offer
        loanAdmin.nftLoanSetCollection(HEROES, false);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanCollectionNotWhitelisted.selector, HEROES));
        loans.nftLoanAccept(1, heroId(1));
        loanAdmin.nftLoanSetCollection(HEROES, true);
        // expired
        vm.warp(EXPIRY + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanOfferExpired.selector, 1, EXPIRY));
        loans.nftLoanAccept(1, heroId(1));
    }

    function test_AcceptedOfferCannotBeAcceptedAgain() public {
        offerAndAccept();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftLoanOfferNotActive.selector, 1));
        loans.nftLoanAccept(1, heroId(2));
    }

    // ------------------------------------------------------------------
    // pause
    // ------------------------------------------------------------------

    function test_PauseBlocksOffersAndAcceptancesOnly() public {
        offerAndAccept();
        giveEth(bob, 0.01 ether);
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, heroId(2), 1 ether, 1_000, 30 days, EXPIRY);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 30 days, EXPIRY);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        loans.nftLoanAccept(2, heroId(2));
        // exits stay open
        vm.warp(T0 + 1 days);
        vm.prank(bob);
        loans.nftLoanRepay(1);
        vm.prank(alice);
        loans.nftLoanCancelOffer(2);
    }

    // ------------------------------------------------------------------
    // admin
    // ------------------------------------------------------------------

    function test_AdminSettersAreOwnerOnlyAndCapped() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        loanAdmin.nftLoanSetCollection(HEROES, false);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        loanAdmin.nftLoanSetProtocolFee(100);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        loanAdmin.nftLoanSetOriginationFee(100);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        loanAdmin.nftLoanSetMinApr(100);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        loanAdmin.nftLoanSweepStranded(ETH, alice);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(NftLoanFeeTooHigh.selector, 1_001));
        loanAdmin.nftLoanSetProtocolFee(1_001);
        vm.expectRevert(abi.encodeWithSelector(NftLoanOriginationFeeTooHigh.selector, 201));
        loanAdmin.nftLoanSetOriginationFee(201);
        vm.expectRevert(abi.encodeWithSelector(NftLoanMinAprTooHigh.selector, 1_001));
        loanAdmin.nftLoanSetMinApr(1_001);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBadCollection.selector, SEND));
        loanAdmin.nftLoanSetCollection(SEND, true);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBadCollection.selector, heroId(1)));
        loanAdmin.nftLoanSetCollection(heroId(1), true);
        loanAdmin.nftLoanSetProtocolFee(1_000);
        loanAdmin.nftLoanSetOriginationFee(200);
        loanAdmin.nftLoanSetMinApr(1_000);
        NftLoanConfigView memory c = views.nftLoanConfig();
        assertEq(c.protocolFeeBps, 1_000);
        assertEq(c.originationFeeBps, 200);
        assertEq(c.minAprBps, 1_000);
    }

    function test_ProtocolFeeIsSnapshottedWithTheOffer() public {
        offer(); // 5%
        loanAdmin.nftLoanSetProtocolFee(1_000);
        vm.prank(bob);
        loans.nftLoanAccept(1, heroId(1));
        assertEq(views.nftLoanGet(1).protocolFeeBps, 500);
    }

    function test_CollectionWithActiveLoansCannotBeRemoved() public {
        offerAndAccept();
        giveEth(bob, 0.01 ether);
        vm.expectRevert(abi.encodeWithSelector(NftLoanActiveLoans.selector, HEROES, 1));
        loanAdmin.nftLoanSetCollection(HEROES, false);
        vm.warp(T0 + 1 days);
        vm.prank(bob);
        loans.nftLoanRepay(1);
        loanAdmin.nftLoanSetCollection(HEROES, false);
        assertFalse(views.nftLoanIsWhitelisted(HEROES));
        (uint256[] memory keys, bool[] memory on) = views.nftLoanCollections();
        assertEq(keys.length, 3); // listed once
        assertFalse(on[0]);
    }

    function test_SweepNeverTouchesCollateralOrOfferEth() public {
        offerAndAccept();
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, 0, 2 ether, 1_000, 30 days, EXPIRY);
        // strays
        mintTo(carol, heroId(60), 1);
        giveEth(carol, 0.5 ether);
        vm.startPrank(carol);
        ledger.transfer(esc(), heroId(60), 1);
        ledger.transfer(esc(), ETH, 0.5 ether);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(NftLoanNothingToSweep.selector, heroId(1)));
        loanAdmin.nftLoanSweepStranded(heroId(1), carol);
        vm.expectRevert(NftLoanZeroAddress.selector);
        loanAdmin.nftLoanSweepStranded(heroId(60), address(0));
        assertEq(loanAdmin.nftLoanSweepStranded(heroId(60), carol), 1);
        assertEq(loanAdmin.nftLoanSweepStranded(ETH, carol), 0.5 ether);
        assertEq(bal(esc(), ETH), 2 ether);
        vm.expectRevert(abi.encodeWithSelector(NftLoanNothingToSweep.selector, ETH));
        loanAdmin.nftLoanSweepStranded(ETH, carol);
    }

    // ------------------------------------------------------------------
    // regressions for the explainer's issues
    // ------------------------------------------------------------------

    /// @dev Explainer "griefable global offer cap" (the original `NFTLending`,
    ///      :710): 10,000 open offers no longer block anyone. The counter is
    ///      set to 10,000 directly (as 100 griefers × 100 offers would).
    function test_Regression_NoGlobalOfferCap() public {
        bytes32 openOffersSlot = bytes32(uint256(LibSendNftLoan.STORAGE_POSITION) + 13);
        vm.store(diamond, openOffersSlot, bytes32(uint256(10_000)));
        assertEq(views.nftLoanConfig().openOffers, 10_000);
        offer();
        assertEq(views.nftLoanConfig().openOffers, 10_001);
        // and a lender at its own cap does not block another lender
        giveEth(carol, 1 ether);
        vm.startPrank(carol);
        for (uint256 i = 0; i < 100; ++i) {
            loans.nftLoanCreateOffer(HEROES, 0, 0.001 ether, 1_000, 30 days, EXPIRY);
        }
        vm.stopPrank();
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, 0, 1 ether, 1_000, 30 days, EXPIRY);
    }

    /// @dev Explainer "unbounded pauseHistory loop" (:1678-1717): pausing no
    ///      longer feeds any loop. Two hundred pause cycles leave repay's gas,
    ///      interest and deadline exactly as they were.
    function test_Regression_PauseCyclesCannotFreezeLoans() public {
        offerAndAccept();
        giveEth(bob, 1 ether);
        vm.warp(T0 + 10 days);
        uint256 snap = vm.snapshotState();
        vm.prank(bob);
        uint256 g0 = gasleft();
        uint256 plain = loans.nftLoanRepay(1);
        uint256 gasPlain = g0 - gasleft();
        vm.revertToState(snap);
        for (uint256 i = 0; i < 200; ++i) {
            admin.adminSetPaused(MODULE, true);
            vm.warp(block.timestamp + 1);
            admin.adminSetPaused(MODULE, false);
        }
        vm.warp(T0 + 10 days);
        assertEq(views.nftLoanGet(1).deadline, T0 + 30 days); // deadlines never move
        vm.prank(bob);
        g0 = gasleft();
        uint256 cycled = loans.nftLoanRepay(1);
        uint256 gasCycled = g0 - gasleft();
        assertEq(cycled, plain);
        assertLe(gasCycled, gasPlain + 5_000);
    }

    /// @dev The source blocked `claimDefault` while paused until 7 days of
    ///      pause had built up (:1130-1135) and needed an L2 sequencer feed
    ///      (:1145). In Send a default can always be claimed.
    function test_Regression_DefaultClaimableWhilePausedWithoutAFeed() public {
        offerAndAccept();
        admin.adminSetPaused(MODULE, true);
        vm.warp(T0 + 30 days + 1 hours + 1);
        vm.prank(alice);
        loans.nftLoanClaimDefault(1);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), alice);
    }

    /// @dev Pause no longer stops interest (the owner cannot hand borrowers an
    ///      interest-free extension paid by lenders).
    function test_Regression_PauseDoesNotStopInterest() public {
        offerAndAccept();
        admin.adminSetPaused(MODULE, true);
        vm.warp(T0 + 15 days);
        assertEq(views.nftLoanDue(1).interest, 4109589041095891);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Interest matches the source's formula and floor for any terms,
    ///      and the borrower's payment splits exactly between lender and treasury.
    function testFuzz_RepaymentMatchesTheFormula(uint256 principal, uint256 apr, uint256 duration, uint256 elapsed)
        public
    {
        principal = bound(principal, 0.001 ether, 1_000 ether);
        apr = bound(apr, 0, 50_000);
        duration = bound(duration, 1 days, 365 days);
        elapsed = bound(elapsed, 1, duration + 1 hours);
        giveEth(alice, principal);
        vm.prank(alice);
        loans.nftLoanCreateOffer(HEROES, heroId(1), principal, apr, duration, EXPIRY);
        vm.prank(bob);
        loans.nftLoanAccept(1, heroId(1));
        vm.warp(T0 + elapsed);

        uint256 den = 10_000 * 365 days;
        uint256 interest = (principal * apr * elapsed + den - 1) / den;
        uint256 floor = (principal * apr * 1 days + den - 1) / den;
        if (floor < principal * 5 / 10_000) floor = principal * 5 / 10_000;
        if (interest < floor) interest = floor;
        uint256 fee = interest * 500 / 10_000;

        giveEth(bob, interest);
        uint256 lenderBefore = bal(alice, ETH);
        vm.prank(bob);
        uint256 total = loans.nftLoanRepay(1);
        assertEq(total, principal + interest);
        assertEq(bal(alice, ETH) - lenderBefore, principal + interest - fee);
        assertEq(bal(treasury, ETH), fee);
        assertEq(bal(bob, ETH), 0);
        assertEq(bal(esc(), ETH), 0);
    }
}
