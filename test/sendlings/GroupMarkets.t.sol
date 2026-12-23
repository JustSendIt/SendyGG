// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import "../../contracts/frontier/libraries/LibFrOffers.sol";
import {
    LibSendNftLoan,
    NftLoanSendlingChanged,
    NftLoanSendlingNeedsPin,
    NftLoanSendlingNeedsToken
} from "../../contracts/farms/libraries/LibSendNftLoan.sol";
import {NftLoanBoxOpening} from "../../contracts/farms/NftLoanFacet.sol";

/// @dev Bazaar Offers and NFT loans on the real sendling, wardrobe and pocket modules (fixverify #10, #17, #18,
///      #40, #41, #43): what a mock answered before is the real module's answer here, every self-call included.
contract GroupMarketsTest is GroupFixture {
    uint256 internal constant SEND_ID = LibLedger.SEND;
    uint256 internal constant PRICE = 1_000e18;

    function setUp() public {
        setUpGroup();
        giveSend(carol, 1_000_000e18);
    }

    function later() internal view returns (uint64) {
        return uint64(block.timestamp + 7 days);
    }

    /// @dev The stage a bidder looking now is shown (offersPlaceItem's last argument, V19). Read it before a vm.prank: as a
    ///      view call it would take the prank meant for the bid.
    function stageShown(uint256 tokenId) internal view returns (uint8) {
        return slv.sendlingStageOf(tokenId);
    }

    function bid(uint256 tokenId, OffersCondition memory c) internal returns (uint256 id) {
        uint8 atStage = stageShown(tokenId);
        vm.prank(bob);
        id = offers.offersPlaceItem(tokenId, SEND_ID, PRICE, later(), c, atStage);
    }

    // ------------------------------------------------------------------
    // Bazaar Offers
    // ------------------------------------------------------------------

    /// @dev #10: the minShine condition read through a mock before; here the real kept-Shine chain (the sendling
    ///      module's self-call to the wardrobe's kept bonus) answers: a borrowed copy lifts the Shine a Sendling shows,
    ///      never the Shine it carries to a buyer, so an offer asking the shown Shine is refused.
    function test_10_ABorrowedCopyNeverMeetsAMinShine() public {
        uint256 s = adopt(alice, 0);
        give(carol, CROWN, 1);
        vm.prank(carol);
        uint256 loanId = wlend.wardrobeLend(CROWN, 1, aliceId, uint64(block.timestamp + 30 days), false, 0);
        vm.prank(alice);
        wlend.wardrobeTakeFreeLoan(loanId);
        wear(alice, s, HEAD, CROWN);
        uint256 shown = slv.sendlingShineOf(s);
        uint256 kept = slv.sendlingKeptShineOf(s);
        assertLt(kept, shown, "the borrowed crown lifts only the shown Shine");
        OffersCondition memory c;
        c.minShine = shown;
        uint256 id = bid(s, c);
        (bool readable, bool met) = ov.offersConditionMet(id);
        assertTrue(readable);
        assertFalse(met);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, s, SEND_ID, PRICE);
    }

    /// @dev #17 and #18 on the real module: a sealed-box offer stops holding once the real sendlingOpen makes it stage
    ///      2 and once the real settle makes it stage 3, and a box being opened (its seed may be known) takes no offer
    ///      at all, nor is ever sold into one.
    function test_17_18_ABoxBeingOpenedTakesNoOffer() public {
        uint256 box = claim(alice);
        OffersCondition memory none;
        uint256 sealedBid = bid(box, none);
        assertEq(slv.sendlingStageOf(box), 1);
        vm.prank(alice);
        sl.sendlingOpen(box);
        assertEq(slv.sendlingStageOf(box), 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersStageChanged.selector, sealedBid, 1, 2));
        offers.offersAccept(sealedBid, box, SEND_ID, PRICE);
        // a bid while it is being opened is refused, fresh or replacing
        uint8 atStage = stageShown(box);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersBoxOpening.selector, box));
        offers.offersPlaceItem(box, SEND_ID, PRICE, later(), none, atStage);
        uint8 atStage2 = stageShown(box);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersBoxOpening.selector, box));
        offers.offersPlaceItem(box, SEND_ID, PRICE * 2, later(), none, atStage2);
        (, bool met) = ov.offersConditionMet(sealedBid);
        assertFalse(met);
        // settled: stage 3, its ten choices public; the sealed bid still doesn't hold, a new one may
        vm.roll(block.number + 2);
        sl.sendlingSettle(box);
        assertEq(slv.sendlingStageOf(box), 3);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersStageChanged.selector, sealedBid, 1, 3));
        offers.offersAccept(sealedBid, box, SEND_ID, PRICE);
        uint8 atStage3 = stageShown(box);
        vm.prank(carol);
        uint256 openedBid = offers.offersPlaceItem(box, SEND_ID, PRICE, later(), none, atStage3);
        (, met) = ov.offersConditionMet(openedBid);
        assertTrue(met, "an opened box's offer holds");
    }

    /// @dev V19 of the 27fd58f check, on the real modules: a bidder who looked at a sealed box tops up their ledger
    ///      (the page's approve and ledgerDepositSend, a wallet pop-up each on the testnet) before the bid; meanwhile its
    ///      holder opens it, it settles and its ten choices show, and the holder adopts one. The bid carries the stage the
    ///      bidder was shown and is refused at every later stage; before, it landed and recorded the stage it found.
    function test_V19_AStageThatMovesDuringTheDepositIsNeverBidOn() public {
        uint256 box = claim(alice);
        OffersCondition memory none;
        uint8 seen = stageShown(box); // "What goes with it": a sealed box
        assertEq(seen, 1);
        // Carol's top-up: her own wallet $SEND, approved and deposited, two moves before the bid
        sendToken.transfer(carol, PRICE);
        vm.prank(carol);
        sendToken.approve(diamond, PRICE);
        vm.prank(alice);
        sl.sendlingOpen(box); // between the approve and the deposit
        vm.prank(carol);
        ledger.ledgerDepositSend(PRICE);
        vm.roll(block.number + 2);
        sl.sendlingSettle(box); // settled: its ten choices show
        assertEq(slv.sendlingStageOf(box), 3);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersStageNotShown.selector, box, uint8(1), uint8(3)));
        offers.offersPlaceItem(box, SEND_ID, PRICE, later(), none, seen);
        vm.prank(alice);
        sl.sendlingAdopt(box, 0); // the holder keeps the one they like least for the bid
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersStageNotShown.selector, box, uint8(1), uint8(4)));
        offers.offersPlaceItem(box, SEND_ID, PRICE, later(), none, seen);
        // a fresh look shows the Sendling, and that bid lands at the stage it showed
        seen = stageShown(box);
        vm.prank(carol);
        uint256 id = offers.offersPlaceItem(box, SEND_ID, PRICE, later(), none, seen);
        assertEq(ov.offersGet(id).stage, 4);
    }

    // ------------------------------------------------------------------
    // NFT loans
    // ------------------------------------------------------------------

    /// @dev A loan-ready Sendling: adopted, Fuel above its stake, a kept cap on, a pocket token in.
    function readySendling() internal returns (uint256 s) {
        s = adopt(alice, 0);
        vm.prank(alice);
        fuel.sendlingFuel(s, 10_000e18);
        give(alice, CAP, 1);
        wear(alice, s, HEAD, CAP);
        vm.prank(alice);
        pk.sendlingPocketDeposit(s, address(token), 100 ether);
        loanAdm.nftLoanSetCollection(LibSendlingIds.sendlingId(0) & ~uint256(type(uint64).max), true);
    }

    function collectionOf(uint256 s) internal pure returns (uint256) {
        return s & ~uint256(type(uint64).max);
    }

    function offerPinned(uint256 s, bytes32 pin, uint256 minFuel) internal returns (uint256 id) {
        vm.deal(carol, 10 ether);
        vm.prank(carol);
        id = loans.nftLoanCreateOfferPinned{value: 1 ether}(collectionOf(s), s, 1 ether, 1_000, 7 days, uint64(block.timestamp + 2 days), pin, minFuel);
    }

    /// @dev #41: the pin's hash is the real one (stage, kept outfit, pocket; the wardrobe's and pocket's self-calls
    ///      under the loan facet's 1.5M-gas budget): taking Fuel out below the floor, the kept cap off or a pocket token
    ///      out each makes the borrower's accept fail; the untouched Sendling is accepted.
    function test_41_APinnedLoanOfferHoldsForTheRealSendling() public {
        uint256 s = readySendling();
        (bool readable, bytes32 hash, uint256 fuelNow) = slv.sendlingTravelHashOf(s);
        assertTrue(readable);
        uint256 id = offerPinned(s, hash, fuelNow);
        (bytes32 pin, uint256 floor) = loans.nftLoanOfferPin(id);
        assertEq(pin, hash);
        assertEq(floor, fuelNow);
        uint256 snap = vm.snapshotState();

        vm.prank(alice);
        fuel.sendlingUnfuel(s, 1_000e18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, id, s));
        loans.nftLoanAccept(id, s);
        vm.revertToState(snap);

        takeOff(alice, s, HEAD);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, id, s));
        loans.nftLoanAccept(id, s);
        vm.revertToState(snap);

        vm.prank(alice);
        pk.sendlingPocketWithdraw(s, address(token), 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, id, s));
        loans.nftLoanAccept(id, s);
        vm.revertToState(snap);

        uint256 g = gasleft();
        vm.prank(alice);
        uint256 loanId = loans.nftLoanAccept(id, s);
        assertGt(loanId, 0, "the untouched Sendling is accepted");
        assertLt(g - gasleft(), 1_500_000);
        assertEq(ledger.balanceOf(LibLedger.escrow("farms.nftLoan"), s), 1, "pledged");
    }

    /// @dev #43: Fuel is a floor, never in the hash: a stranger's one-wei top-up (anyone may fuel any Sendling) no
    ///      longer breaks the offer.
    function test_43_AStrangersTopUpNeverBreaksAPinnedOffer() public {
        uint256 s = readySendling();
        (, bytes32 hash, uint256 fuelNow) = slv.sendlingTravelHashOf(s);
        uint256 id = offerPinned(s, hash, fuelNow);
        vm.prank(bob);
        fuel.sendlingFuel(s, 1);
        (, bytes32 after_,) = slv.sendlingTravelHashOf(s);
        assertEq(after_, hash, "Fuel isn't in the hash");
        vm.prank(alice);
        assertGt(loans.nftLoanAccept(id, s), 0);
    }

    /// @dev #40: the lender commits to what it was shown: a holder who strips the Sendling before the offer lands gets
    ///      no offer at all (the pin no longer matches), and an offer on a Sendling is always pinned (never the plain
    ///      create, never the whole collection).
    function test_40_TheLenderCommitsToTheSendlingItWasShown() public {
        uint256 s = readySendling();
        (, bytes32 shown, uint256 shownFuel) = slv.sendlingTravelHashOf(s);
        takeOff(alice, s, HEAD); // stripped before the lender's offer lands
        vm.deal(carol, 10 ether);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, 0, s));
        loans.nftLoanCreateOfferPinned{value: 1 ether}(collectionOf(s), s, 1 ether, 1_000, 7 days, uint64(block.timestamp + 2 days), shown, shownFuel);
        vm.prank(carol);
        vm.expectRevert(NftLoanSendlingNeedsPin.selector);
        loans.nftLoanCreateOffer{value: 1 ether}(collectionOf(s), s, 1 ether, 1_000, 7 days, uint64(block.timestamp + 2 days));
        vm.prank(carol);
        vm.expectRevert(NftLoanSendlingNeedsToken.selector);
        loans.nftLoanCreateOfferPinned{value: 1 ether}(collectionOf(s), 0, 1 ether, 1_000, 7 days, uint64(block.timestamp + 2 days), shown, shownFuel);
        // a floor above what it carries is refused at once too
        (, bytes32 now_, uint256 fuelNow) = slv.sendlingTravelHashOf(s);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftLoanSendlingChanged.selector, 0, s));
        loans.nftLoanCreateOfferPinned{value: 1 ether}(collectionOf(s), s, 1 ether, 1_000, 7 days, uint64(block.timestamp + 2 days), now_, fuelNow + 1);
    }

    /// @dev The storage slot of offer `offerId`'s pin (`LibSendNftLoan.Storage.pinOf`, its 20th member).
    function pinSlot(uint256 offerId) internal pure returns (bytes32) {
        return keccak256(abi.encode(offerId, uint256(LibSendNftLoan.STORAGE_POSITION) + 19));
    }

    /// @dev R19 (#17 for NFT loans): a Toy Box being opened (stage 2: from the block after next its holder can read
    ///      its ten choices) takes no pinned loan offer and is never pledged into one, as Bazaar Offers refuses it
    ///      (test_17_18). Before, the lender could pin the stage-2 hash, and the holder accepted only once the choices
    ///      turned out poor. A sealed box and an opened one (choices fixed and public) may still be pinned and pledged.
    function test_R19_ABoxBeingOpenedTakesNoLoanOffer() public {
        uint256 box = claim(alice);
        loanAdm.nftLoanSetCollection(collectionOf(box), true);
        (bool readable, bytes32 sealedPin, uint256 f1) = slv.sendlingTravelHashOf(box);
        assertTrue(readable);
        uint256 offer = offerPinned(box, sealedPin, f1); // a sealed box may be pinned
        uint256 planted = offerPinned(box, sealedPin, f1);
        assertEq(vm.load(diamond, pinSlot(planted)), sealedPin, "the pin's slot");
        vm.prank(alice);
        sl.sendlingOpen(box);
        assertEq(slv.sendlingStageOf(box), 2);
        (bool readable2, bytes32 openingPin, uint256 f2) = slv.sendlingTravelHashOf(box);
        assertTrue(readable2, "the hash reads at stage 2 too");
        // the lender can't pin it while it is being opened
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBoxOpening.selector, box));
        loans.nftLoanCreateOfferPinned{value: 1 ether}(collectionOf(box), box, 1 ether, 1_000, 7 days, uint64(block.timestamp + 2 days), openingPin, f2);
        // nor can the holder pledge it into any offer once the seed is fixed and the choices can be read: one holding
        // the stage-2 hash (planted, as an offer made before this check would hold it), or the sealed pin
        vm.store(diamond, pinSlot(planted), openingPin);
        vm.roll(block.number + 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBoxOpening.selector, box));
        loans.nftLoanAccept(planted, box);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftLoanBoxOpening.selector, box));
        loans.nftLoanAccept(offer, box);
        assertEq(ledger.balanceOf(alice, box), 1, "still Alice's");
        // settled: stage 3, its ten choices public: it may be pinned and pledged again
        sl.sendlingSettle(box);
        (, bytes32 openedPin, uint256 f3) = slv.sendlingTravelHashOf(box);
        uint256 opened = offerPinned(box, openedPin, f3);
        vm.prank(alice);
        assertGt(loans.nftLoanAccept(opened, box), 0, "an opened box may be pledged");
    }

    /// @dev #8: the loan offer's struct and every NFT-loan view keep the shape the live world's facets return (the pin
    ///      lives in its own storage, read by `nftLoanOfferPin`).
    function test_8_TheOfferViewKeepsItsLiveShape() public {
        uint256 s = readySendling();
        (, bytes32 hash, uint256 fuelNow) = slv.sendlingTravelHashOf(s);
        uint256 id = offerPinned(s, hash, fuelNow);
        (bool ok, bytes memory ret) = diamond.staticcall(abi.encodeWithSignature("nftLoanOfferAt(uint256)", 0));
        assertTrue(ok);
        assertEq(ret.length, 14 * 32, "fourteen words, as the live NftLoanViewFacet returns");
        assertEq(loanv.nftLoanOffer(id).tokenId, s);
    }
}
