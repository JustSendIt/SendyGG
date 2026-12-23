// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {OffersFixture} from "./OffersFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount, RhUnknownAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/frontier/libraries/LibFrOffers.sol";
import "../../contracts/frontier/libraries/LibFrBazaar.sol";

/// @dev The buying conveniences on the Bazaar's own listings (part of a lot, several at once, for another Send ID),
///      and the proof that the deployed Bazaar facets behave exactly as before on the listings these touch: its
///      own buy, cancel, reprice, sweep and views on the rest of a lot, and on listings closed this way.
contract OffersBuyTest is OffersFixture {
    uint256 internal constant LOT_PRICE = 1_000 ether; // 10 potions, 100 SEND each

    function setUp() public {
        setUpOffers();
    }

    function _stacks() internal view returns (uint256[] memory ids) {
        ids = new uint256[](2);
        ids[0] = potion;
        ids[1] = gem;
    }

    function part(address who, uint256 listingId, uint256 amount, uint256 maxUnit) internal returns (uint256 cost) {
        vm.prank(who);
        cost = obuy.offersBuyPart(listingId, amount, maxUnit);
    }

    // ------------------------------------------------------------------
    // part of a lot
    // ------------------------------------------------------------------

    function test_BuyPartLeavesTheRestListedProRata() public {
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        OffersPartQuoteView memory q = oview.offersQuotePart(l, 3, carol);
        assertEq(q.cost, 300 ether);
        assertEq(q.unitPrice, 100 ether);
        assertEq(q.fee, 3 ether);
        assertEq(q.sellerGets, 297 ether);
        assertEq(q.restAmount, 7);
        assertEq(q.restPrice, 700 ether);
        uint256 a0 = bal(alice, SEND);
        uint256 t0 = bal(treasury, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit IBazaarEvents.BazaarPriceUpdated(l, LOT_PRICE, 700 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersPartBought(l, carol, alice, 3, q);
        assertEq(part(carol, l, 3, 100 ether), 300 ether);
        assertEq(bal(carol, potion), 3);
        assertEq(bal(alice, SEND) - a0, 297 ether);
        assertEq(bal(treasury, SEND) - t0, 3 ether);

        // the Bazaar's own views read the rest
        BazaarListingView memory v = bazaarView.bazaarListing(l);
        assertEq(uint8(v.status), uint8(BazaarStatus.Open));
        assertEq(v.amount, 7);
        assertEq(v.price, 700 ether, "the cut price reads back");
        assertEq(v.feeBps, 100);
        assertEq(v.buyer, address(0));
        assertEq(bazaarView.bazaarEscrowed(potion), 7);
        assertEq(bazaarView.bazaarQuote(l, bob).price, 700 ether);
        (BazaarListingView[] memory page,) = bazaarView.bazaarOpenListingsOfToken(potion, 0, 10);
        assertEq(page.length, 1);
        assertEq(page[0].amount, 7);
        assertEq(bazaarView.bazaarListingsOf(alice).length, 1);
        BazaarConfigView memory c = bazaarView.bazaarConfig();
        assertEq(c.sales, 1, "a part-buy is a sale in the Bazaar's books");
        assertEq(c.volumeSend, 300 ether);
        assertEq(c.feesSend, 3 ether);
        assertEq(oview.offersConfig().partBuys, 1);
        assertEq(spPower(C), 15, "game.offers.buy");
        assertBazaarBalanced(_stacks());
    }

    function test_TheBazaarsOwnBuyTakesTheRestAtItsCutPrice() public {
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        part(carol, l, 3, 100 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceAboveMax.selector, 700 ether, 699 ether));
        bazaar.bazaarBuy(l, 699 ether);
        uint256 a0 = bal(alice, SEND);
        uint256 d0 = bal(dave, SEND);
        vm.prank(bob);
        uint256 cut = bazaar.bazaarBuy(l, 700 ether);
        assertEq(cut, 7 ether / 5, "bob's referrer: its share of the fee on the cut price");
        assertEq(bal(dave, SEND) - d0, cut);
        assertEq(bal(alice, SEND) - a0, 693 ether);
        assertEq(bal(bob, potion), 7, "the rest, all of it");
        BazaarListingView memory v = bazaarView.bazaarListing(l);
        assertEq(uint8(v.status), uint8(BazaarStatus.Sold));
        assertEq(v.buyer, bob);
        assertEq(bazaarView.bazaarEscrowed(potion), 0);
        assertEq(bazaarView.bazaarOpenCount(), 0);
        assertEq(bazaarView.bazaarConfig().sales, 2);
        assertEq(bazaarView.bazaarConfig().volumeSend, LOT_PRICE, "the two sales add up to the lot's price");
        assertBazaarBalanced(_stacks());
    }

    function test_TheBazaarsOwnRepriceAndCancelWorkOnTheRest() public {
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        part(carol, l, 3, 100 ether);
        vm.prank(alice);
        bazaar.bazaarUpdatePrice(l, 1_400 ether);
        assertEq(bazaarView.bazaarListing(l).price, 1_400 ether, "the reprice reads back");
        assertEq(part(carol, l, 1, 200 ether), 200 ether, "the next part at the new price");
        assertEq(bazaarView.bazaarListing(l).price, 1_200 ether);
        vm.prank(alice);
        bazaar.bazaarCancel(l);
        assertEq(bal(alice, potion), 6, "the cancel gives back what is left");
        assertEq(uint8(bazaarView.bazaarListing(l).status), uint8(BazaarStatus.Cancelled));
        assertEq(bazaarView.bazaarEscrowed(potion), 0);
        assertBazaarBalanced(_stacks());
    }

    function test_TheBazaarsSweepNeverTakesTheRest() public {
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        part(carol, l, 3, 100 ether);
        vm.expectRevert(abi.encodeWithSelector(BazaarNothingToSweep.selector, potion));
        bazaar.bazaarSweepStranded(potion, address(this));
        vm.prank(carol);
        ledger.transfer(besc(), potion, 2);
        assertEq(bazaar.bazaarSweepStranded(potion, carol), 2, "only the stray");
        assertEq(bal(besc(), potion), 7);
        assertBazaarBalanced(_stacks());
    }

    /// @dev The rest keeps its exact share of the price rounded down, so the buyer pays the pro-rata cost rounded
    ///      up and the parts always add up to the lot's price: the seller never loses a wei to rounding.
    function test_PartsRoundForTheSellerAndAddUpToThePrice() public {
        uint256 l = lot(alice, potion, 3, 10);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersUnitPriceAboveMax.selector, 4, 3));
        obuy.offersBuyPart(l, 1, 3);
        uint256 a0 = bal(alice, SEND);
        uint256 c0 = bal(carol, SEND);
        assertEq(part(carol, l, 1, 4), 4);
        assertEq(bazaarView.bazaarListing(l).price, 6);
        assertEq(part(carol, l, 1, 3), 3);
        assertEq(part(carol, l, 1, 3), 3, "the last unit: the whole rest");
        assertEq(uint8(bazaarView.bazaarListing(l).status), uint8(BazaarStatus.Sold));
        assertEq(c0 - bal(carol, SEND), 10, "the parts add up to the price");
        assertEq(bal(alice, SEND) - a0, 10, "under the fee's smallest unit, the seller gets it all");

        uint256 l2 = lot(alice, potion, 3, 2);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersRestTooCheap.selector, l2));
        obuy.offersBuyPart(l2, 2, 2);
    }

    function test_BuyingAWholeLotInPartsIsABazaarBuy() public {
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        vm.expectEmit(true, true, true, true, diamond);
        emit IBazaarEvents.BazaarSold(l, bob, alice, LOT_PRICE, 10 ether, dave, 2 ether);
        part(bob, l, 10, 100 ether);
        BazaarListingView memory v = bazaarView.bazaarListing(l);
        assertEq(uint8(v.status), uint8(BazaarStatus.Sold));
        assertEq(v.buyer, bob);
        assertEq(v.referrer, dave);
        assertEq(v.referralCut, 2 ether);
        assertEq(v.amount, 10);
        assertEq(bal(bob, potion), 10);
        assertBazaarBalanced(_stacks());
    }

    function test_BuyPartInEthWithAReferrer() public {
        vm.prank(alice);
        uint256 l = bazaar.bazaarListLot(gem, 4, ETH, 1 ether);
        uint256 b0 = bal(bob, ETH);
        uint256 d0 = bal(dave, ETH);
        vm.deal(bob, 0.25 ether);
        vm.prank(bob);
        obuy.offersBuyPart{value: 0.25 ether}(l, 1, 0.25 ether);
        assertEq(bal(bob, ETH), b0, "the ETH sent paid it");
        assertEq(bal(dave, ETH) - d0, 0.0005 ether, "20% of the 1% fee");
        assertEq(bazaarView.bazaarListing(l).price, 0.75 ether);
        assertEq(bazaarView.bazaarConfig().volumeEth, 0.25 ether);
        assertEq(bazaarView.bazaarConfig().referralEth, 0.0005 ether);
        assertBazaarBalanced(_stacks());
    }

    function test_BuyPartChecksTheListing() public {
        uint256 single = list(alice, knight, PRICE);
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        vm.startPrank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersNotALot.selector, single));
        obuy.offersBuyPart(single, 1, PRICE);
        vm.expectRevert(OffersBadAmount.selector);
        obuy.offersBuyPart(l, 0, 100 ether);
        vm.expectRevert(OffersBadAmount.selector);
        obuy.offersBuyPart(l, 11, 100 ether);
        vm.stopPrank();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarOwnListing.selector, l));
        obuy.offersBuyPart(l, 1, 100 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        obuy.offersBuyPart(l, 1, 100 ether);
        vm.prank(alice);
        bazaar.bazaarCancel(l);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, l));
        obuy.offersBuyPart(l, 1, 100 ether);
    }

    // ------------------------------------------------------------------
    // several at once
    // ------------------------------------------------------------------

    function test_BuyManyBuysEachAsABazaarBuy() public {
        uint256[] memory ids = new uint256[](3);
        uint256[] memory maxes = new uint256[](3);
        ids[0] = list(alice, knight, PRICE);
        ids[1] = list(alice, sword, PRICE);
        ids[2] = lot(alice, potion, 5, 500 ether);
        maxes[0] = PRICE;
        maxes[1] = PRICE;
        maxes[2] = 500 ether;
        uint256 a0 = bal(alice, SEND);
        uint256 c0 = bal(carol, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit IBazaarEvents.BazaarSold(ids[0], carol, alice, PRICE, FEE, address(0), 0);
        vm.prank(carol);
        obuy.offersBuyMany(ids, maxes);
        assertEq(c0 - bal(carol, SEND), 2 * PRICE + 500 ether);
        assertEq(bal(alice, SEND) - a0, 2 * (PRICE - FEE) + 495 ether);
        assertEq(bal(carol, knight), 1);
        assertEq(bal(carol, sword), 1);
        assertEq(bal(carol, potion), 5);
        for (uint256 i; i < 3; ++i) {
            BazaarListingView memory v = bazaarView.bazaarListing(ids[i]);
            assertEq(uint8(v.status), uint8(BazaarStatus.Sold));
            assertEq(v.buyer, carol);
            assertEq(v.closedAt, block.timestamp);
        }
        assertEq(bazaarView.bazaarConfig().sales, 3);
        assertEq(bazaarView.bazaarListingOfToken(knight), 0);
        assertEq(oview.offersConfig().batchBuys, 1);
        assertEq(spPower(C), 15, "earned once for the batch");
        assertBazaarBalanced(_stacks());
    }

    function test_BuyManyIsAllOrNone() public {
        uint256[] memory ids = new uint256[](2);
        uint256[] memory maxes = new uint256[](2);
        ids[0] = list(alice, knight, PRICE);
        ids[1] = list(alice, sword, PRICE);
        maxes[0] = PRICE;
        maxes[1] = PRICE;
        vm.prank(bob);
        bazaar.bazaarBuy(ids[1], PRICE);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, ids[1]));
        obuy.offersBuyMany(ids, maxes);
        assertEq(uint8(bazaarView.bazaarListing(ids[0]).status), uint8(BazaarStatus.Open), "nothing was bought");

        ids[1] = ids[0];
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, ids[0]));
        obuy.offersBuyMany(ids, maxes);

        uint256[] memory one = new uint256[](1);
        one[0] = ids[0];
        uint256[] memory low = new uint256[](1);
        low[0] = PRICE - 1;
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceAboveMax.selector, PRICE, PRICE - 1));
        obuy.offersBuyMany(one, low);
        vm.prank(carol);
        vm.expectRevert(OffersLengthMismatch.selector);
        obuy.offersBuyMany(one, maxes);
        vm.prank(carol);
        vm.expectRevert(OffersLengthMismatch.selector);
        obuy.offersBuyMany(new uint256[](0), new uint256[](0));
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersBatchTooLarge.selector, 11, 10));
        obuy.offersBuyMany(new uint256[](11), new uint256[](11));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarOwnListing.selector, ids[0]));
        obuy.offersBuyMany(one, _one(PRICE));
    }

    /// @dev Upstream lesson 1: a path that sells an item closes the buyer's own open claim on it in the same call.
    function test_BuyManyClosesTheBuyersOwnOfferOnTheItem() public {
        uint256 offerId = bid(carol, knight, PRICE / 2);
        uint256[] memory ids = new uint256[](1);
        ids[0] = list(alice, knight, PRICE);
        uint256 c0 = bal(carol, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersClosed(offerId, OFFER_REFUNDED, PRICE / 2, carol);
        vm.prank(carol);
        obuy.offersBuyMany(ids, _one(PRICE));
        assertEq(c0 - bal(carol, SEND), PRICE - PRICE / 2, "paid the price, got the bid back");
        assertEq(oview.offersGet(offerId).status, OFFER_REFUNDED);
        assertEq(bal(oesc(), SEND), 0);
        assertOffersBalanced();
    }

    function _one(uint256 v) internal pure returns (uint256[] memory a) {
        a = new uint256[](1);
        a[0] = v;
    }

    // ------------------------------------------------------------------
    // for another Send ID
    // ------------------------------------------------------------------

    function test_BuyForDeliversToTheSendIdsWallet() public {
        uint256 l = list(alice, sword, PRICE);
        uint256 b0 = bal(bob, SEND);
        uint256 p0 = spPower(B);
        vm.expectEmit(true, true, true, true, diamond);
        emit IBazaarEvents.BazaarSold(l, bob, alice, PRICE, FEE, dave, CUT);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersBoughtFor(l, bob, F, frank);
        vm.prank(bob);
        assertEq(obuy.offersBuyFor(l, PRICE, F), frank);
        assertEq(bal(frank, sword), 1, "delivered to the recipient's wallet");
        assertEq(bal(bob, sword), 0);
        assertEq(b0 - bal(bob, SEND), PRICE, "the payer paid");
        assertEq(bal(frank, SEND), 0);
        BazaarListingView memory v = bazaarView.bazaarListing(l);
        assertEq(v.buyer, bob, "the Bazaar's buyer is the payer");
        assertEq(v.referrer, dave, "the payer's referrer");
        assertEq(oview.offersConfig().giftBuys, 1);
        assertEq(spPower(B) - p0, 15, "game.offers.buy, to the payer");
        assertEq(spPower(F), 0);
    }

    /// @dev Upstream L-5: the change of a gift stays with the payer, never the recipient.
    function test_BuyForKeepsTheChangeWithThePayer() public {
        vm.prank(alice);
        uint256 l = bazaar.bazaarList(art, ETH, 0.5 ether);
        uint256 b0 = bal(bob, ETH);
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        obuy.offersBuyFor{value: 1 ether}(l, 0.5 ether, F);
        assertEq(bal(bob, ETH), b0 + 0.5 ether, "the change stays in the payer's ledger");
        assertEq(bal(frank, ETH), 0);
        assertEq(bal(frank, art), 1);
    }

    function test_BuyForChecksTheRecipient() public {
        uint256 l = list(alice, sword, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 999));
        obuy.offersBuyFor(l, PRICE, 999);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersNoWallet.selector, E));
        obuy.offersBuyFor(l, PRICE, E);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceAboveMax.selector, PRICE, PRICE - 1));
        obuy.offersBuyFor(l, PRICE - 1, F);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarOwnListing.selector, l));
        obuy.offersBuyFor(l, PRICE, F);
    }

    function test_BuyForClosesTheRecipientsOwnOffer() public {
        giveSend(frank, 1);
        uint256 offerId = bid(frank, sword, 1);
        assertEq(oview.offersGet(offerId).status, OFFER_OPEN);
        uint256 l = list(alice, sword, PRICE);
        vm.prank(bob);
        obuy.offersBuyFor(l, PRICE, F);
        assertEq(oview.offersGet(offerId).status, OFFER_REFUNDED, "frank holds it now: his bid is moot");
        assertOffersBalanced();
    }

    // ------------------------------------------------------------------
    // the Bazaar's own facets on listings these closed
    // ------------------------------------------------------------------

    function test_TheBazaarTreatsListingsClosedHereAsItsOwnSales() public {
        uint256 l = list(alice, knight, PRICE);
        uint256 keep = list(alice, sword, PRICE);
        vm.prank(carol);
        obuy.offersBuyMany(_ids(l), _one(PRICE));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, l));
        bazaar.bazaarCancel(l);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, l));
        bazaar.bazaarBuy(l, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, l));
        bazaar.bazaarUpdatePrice(l, 1);
        uint256[] memory open = bazaarView.bazaarListingsOf(alice);
        assertEq(open.length, 1);
        assertEq(open[0], keep);
        // the new holder lists it again, and the Bazaar sells it as any other
        uint256 relisted = list(carol, knight, 2 * PRICE);
        assertEq(bazaarView.bazaarListingOfToken(knight), relisted);
        vm.prank(bob);
        bazaar.bazaarBuy(relisted, 2 * PRICE);
        assertEq(bal(bob, knight), 1);
        assertEq(bazaarView.bazaarConfig().sales, 2);
        assertBazaarBalanced(_stacks());
    }

    function _ids(uint256 v) internal pure returns (uint256[] memory) {
        return _one(v);
    }

    // ------------------------------------------------------------------
    // both pauses
    // ------------------------------------------------------------------

    function test_TheBuysRespectTheirPauseAndTheBazaars() public {
        uint256 l = lot(alice, potion, 10, LOT_PRICE);
        uint256 single = list(alice, sword, PRICE);
        bytes[2] memory why = [abi.encodeWithSelector(ModulePaused.selector, OFFERS), abi.encodeWithSelector(ModulePaused.selector, BAZAAR)];
        bytes32[2] memory keys = [OFFERS, BAZAAR];
        for (uint256 k; k < 2; ++k) {
            admin.adminSetPaused(keys[k], true);
            vm.prank(carol);
            vm.expectRevert(why[k]);
            obuy.offersBuyPart(l, 1, 100 ether);
            vm.prank(carol);
            vm.expectRevert(why[k]);
            obuy.offersBuyMany(_one(single), _one(PRICE));
            vm.prank(carol);
            vm.expectRevert(why[k]);
            obuy.offersBuyFor(single, PRICE, F);
            admin.adminSetPaused(keys[k], false);
        }
        part(carol, l, 1, 100 ether);
    }
}
