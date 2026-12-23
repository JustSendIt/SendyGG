// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {OffersFixture} from "./OffersFixture.sol";
import {MockSendlingFacet, MockSendlingSelectors, MockPocketFacet} from "../sendlings/MockSendlings.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {OffersInit} from "../../contracts/frontier/init/OffersInit.sol";
import {RentalTerms, RentalNotHolder} from "../../contracts/sendlings/libraries/LibRental.sol";
import "../../contracts/frontier/libraries/LibFrOffers.sol";
import "../../contracts/frontier/libraries/LibFrBazaar.sol";

/// @dev Bazaar Offers' bids: item offers (with conditions) and stack offers, accepting, cancelling, refunding, the
///      owner's levers, the pause, and the lessons of the upstream buy orders' findings (inventory-markets.md 7.6)
///      as checks.
contract OffersTest is OffersFixture {
    function setUp() public {
        setUpOffers();
    }

    function _hero(uint256 n, uint256 level, uint256 firstGear) internal {
        LibKdHero.Hero memory h;
        h.name = "Test hero";
        h.level = level;
        h.gear[0] = firstGear;
        kd.mockTdSetHero(n, h);
    }

    function _rentTerms() internal pure returns (RentalTerms memory t) {
        t.period = 1 days;
        t.split = [uint8(100), 0, 0];
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitRunsOnce() public {
        OffersInit again = new OffersInit();
        vm.expectRevert(OffersAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(OffersInit.initOffers, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initOffers();
        OffersConfigView memory c = oview.offersConfig();
        assertEq(c.escrow, oesc());
        assertEq(c.feeBps, 100, "the Bazaar's fee");
        assertEq(c.maxOpenPerBidder, 50);
        assertEq(c.maxBatch, 10);
    }

    // ------------------------------------------------------------------
    // placing item offers
    // ------------------------------------------------------------------

    function test_PlaceItemEscrowsTheBid() public {
        uint64 exp = later();
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersItemPlaced(1, B, knight, SEND, PRICE, exp, none(), 0);
        uint256 id = bid(bob, knight, PRICE);
        assertEq(id, 1);
        assertEq(bal(oesc(), SEND), PRICE, "the bid waits in the escrow");
        OfferView memory v = oview.offersGet(id);
        assertEq(v.kind, OFFER_ITEM);
        assertEq(v.status, OFFER_OPEN);
        assertEq(v.bidder, B);
        assertEq(v.wallet, bob);
        assertEq(v.tokenId, knight);
        assertEq(v.currency, SEND);
        assertEq(v.price, PRICE);
        assertEq(v.amount, 1);
        assertEq(v.held, PRICE);
        assertEq(v.feeBps, 100);
        assertEq(v.placedAt, block.timestamp);
        assertEq(v.expiresAt, exp);
        assertFalse(v.expired);
        assertEq(oview.offersLiveItemOffer(B, knight), id);
        assertEq(oview.offersOpenOfTokenCount(knight), 1);
        assertEq(oview.offersOpenOfToken(knight, 0, 10)[0].id, id);
        assertEq(oview.offersOpenOfBidder(B)[0].id, id);
        assertEq(oview.offersOpenCount(), 1);
        assertEq(oview.offersCount(), 1);
        assertEq(oview.offersGet(9).status, 0);
        assertOffersBalanced();
    }

    function test_PlaceItemInEthCreditsTheValueFirst() public {
        vm.deal(carol, 2 ether);
        uint8 atStage = stageShown(sword);
        vm.prank(carol);
        uint256 id = offers.offersPlaceItem{value: 2 ether}(sword, ETH, 2 ether, later(), none(), atStage);
        assertEq(bal(oesc(), ETH), 2 ether);
        assertEq(bal(carol, ETH), 0);
        assertEq(oview.offersConfig().heldEth, 2 ether);
        uint256 a0 = bal(alice, ETH);
        vm.prank(alice);
        offers.offersAccept(id, sword, ETH, 2 ether);
        assertEq(bal(alice, ETH) - a0, 2 ether - 0.02 ether, "paid in ETH, less the Bazaar's 1%");
        assertEq(bal(carol, sword), 1);
        assertEq(oview.offersConfig().volumeEth, 2 ether);
        assertEq(oview.offersConfig().feesEth, 0.02 ether);
        assertOffersBalanced();
    }

    function test_PlaceItemRefusesWhatIsNotAnItem() public {
        vm.startPrank(bob);
        uint8 atStage = stageShown(knight);
        vm.expectRevert(abi.encodeWithSelector(BazaarBadCurrency.selector, 3));
        offers.offersPlaceItem(knight, 3, PRICE, later(), none(), atStage);
        uint8 atStage2 = stageShown(knight);
        vm.expectRevert(BazaarZeroPrice.selector);
        offers.offersPlaceItem(knight, SEND, 0, later(), none(), atStage2);
        uint8 atStage3 = stageShown(knight);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceTooHigh.selector, LibFrBazaar.MAX_PRICE + 1, LibFrBazaar.MAX_PRICE));
        offers.offersPlaceItem(knight, SEND, LibFrBazaar.MAX_PRICE + 1, later(), none(), atStage3);
        uint256 position = stakeId(1);
        uint8 atStage4 = stageShown(position);
        vm.expectRevert(abi.encodeWithSelector(OffersNotAnItem.selector, position));
        offers.offersPlaceItem(position, SEND, PRICE, later(), none(), atStage4);
        uint8 atStage5 = stageShown(potion);
        vm.expectRevert(abi.encodeWithSelector(OffersNotAnItem.selector, potion));
        offers.offersPlaceItem(potion, SEND, PRICE, later(), none(), atStage5);
        uint8 atStage6 = stageShown(SEND);
        vm.expectRevert(abi.encodeWithSelector(OffersNotAnItem.selector, SEND));
        offers.offersPlaceItem(SEND, SEND, PRICE, later(), none(), atStage6);
        uint256 ghost = heroId(99);
        uint8 atStage7 = stageShown(ghost);
        vm.expectRevert(abi.encodeWithSelector(OffersNoSuchItem.selector, ghost));
        offers.offersPlaceItem(ghost, SEND, PRICE, later(), none(), atStage7);
        uint8 atStage8 = stageShown(knight);
        vm.expectRevert(abi.encodeWithSelector(OffersBadExpiry.selector, uint64(block.timestamp)));
        offers.offersPlaceItem(knight, SEND, PRICE, uint64(block.timestamp), none(), atStage8);
        uint64 tooFar = uint64(block.timestamp + 366 days);
        uint8 atStage9 = stageShown(knight);
        vm.expectRevert(abi.encodeWithSelector(OffersBadExpiry.selector, tooFar));
        offers.offersPlaceItem(knight, SEND, PRICE, tooFar, none(), atStage9);
        vm.stopPrank();
        // a bid on what one of the bidder's own wallets holds
        uint256 cap = gearId(7);
        mintTo(bob2, cap, 1);
        uint8 atStage10 = stageShown(cap);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersOwnItem.selector, cap));
        offers.offersPlaceItem(cap, SEND, PRICE, later(), none(), atStage10);
        // no Send ID, or a read-only one
        uint8 atStage11 = stageShown(knight);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        offers.offersPlaceItem(knight, SEND, PRICE, later(), none(), atStage11);
        uint64 until = uint64(block.timestamp + 1 days);
        sl.mockSendlingSetReadOnly(B, until);
        uint8 atStage12 = stageShown(knight);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, B, until));
        offers.offersPlaceItem(knight, SEND, PRICE, later(), none(), atStage12);
    }

    function test_PlaceItemTakesAConditionOnlyAHeroOrASendlingCanCarry() public {
        OffersCondition memory c;
        c.minLevel = 2;
        vm.startPrank(bob);
        uint8 atStage = stageShown(sword);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(sword, SEND, PRICE, later(), c, atStage);
        uint8 atStage2 = stageShown(art);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(art, SEND, PRICE, later(), c, atStage2);
        c.minShine = 10;
        uint8 atStage3 = stageShown(knight);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(knight, SEND, PRICE, later(), c, atStage3);
        c.minShine = 0;
        c.gearHash = keccak256("gear");
        uint8 atStage4 = stageShown(buddy);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage4);
        uint8 atStage5 = stageShown(knight);
        uint256 h = offers.offersPlaceItem(knight, SEND, PRICE, later(), c, atStage5); // a level and gear: a hero's
        c.gearHash = 0;
        c.minShine = 10;
        c.minFriendship = 5;
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersItemPlaced(2, B, buddy, SEND, PRICE, later(), c, 0);
        uint8 atStage6 = stageShown(buddy);
        uint256 s = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage6);
        vm.stopPrank();
        OffersCondition memory read = oview.offersGet(s).condition;
        assertEq(read.minLevel, 2);
        assertEq(read.minShine, 10);
        assertEq(read.minFriendship, 5);
        assertEq(oview.offersGet(h).condition.gearHash, keccak256("gear"));
    }

    /// @dev One live offer per (Send ID, item): a new one replaces the old and refunds it in the same call, to the
    ///      wallet that paid it, even once it has expired (upstream M-2 orphaned expired buy orders).
    function test_ANewOfferReplacesAndRefundsTheOld() public {
        uint256 first = bid(bob, knight, 100 ether);
        uint256 b0 = bal(bob, SEND);
        vm.warp(block.timestamp + 8 days); // the first has expired
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersClosed(first, OFFER_REPLACED, 100 ether, bob2);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersItemPlaced(2, B, knight, SEND, 200 ether, later(), none(), first);
        uint256 second = bid(bob2, knight, 200 ether);
        assertEq(bal(bob, SEND) - b0, 100 ether, "refunded to the wallet that paid it");
        assertEq(oview.offersGet(first).status, OFFER_REPLACED);
        assertEq(oview.offersGet(first).held, 0);
        assertEq(oview.offersLiveItemOffer(B, knight), second);
        assertEq(oview.offersOpenOfTokenCount(knight), 1);
        assertEq(oview.offersGet(second).wallet, bob2);
        assertEq(bal(oesc(), SEND), 200 ether);
        assertOffersBalanced();
    }

    function test_ABidderKeepsAtMostFiftyOpen() public {
        for (uint256 i; i < 50; ++i) {
            uint256 g = gearId(100 + i);
            mintTo(alice, g, 1);
            bid(bob, g, 1 ether);
        }
        uint256 extra = gearId(200);
        mintTo(alice, extra, 1);
        uint8 atStage = stageShown(extra);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersTooManyOpen.selector, B, 50));
        offers.offersPlaceItem(extra, SEND, 1 ether, later(), none(), atStage);
        assertEq(oview.offersOpenOfBidder(B).length, 50);
        vm.prank(bob);
        offers.offersCancel(1);
        bid(bob, extra, 1 ether);
    }

    // ------------------------------------------------------------------
    // cancelling and refunding
    // ------------------------------------------------------------------

    function test_CancelRefundsTheBiddersWallet() public {
        uint256 id = bid(bob, knight, PRICE);
        uint256 b0 = bal(bob, SEND);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersNotBidder.selector, id, C));
        offers.offersCancel(id);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersClosed(id, OFFER_CANCELLED, PRICE, bob2);
        vm.prank(bob2); // any wallet of the bidder's Send ID
        assertEq(offers.offersCancel(id), PRICE);
        assertEq(bal(bob, SEND) - b0, PRICE, "to the wallet that paid");
        OfferView memory v = oview.offersGet(id);
        assertEq(v.status, OFFER_CANCELLED);
        assertEq(v.closedAt, block.timestamp);
        assertEq(oview.offersLiveItemOffer(B, knight), 0);
        assertEq(oview.offersOpenOfTokenCount(knight), 0);
        assertEq(oview.offersOpenOfBidder(B).length, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersNotOpen.selector, id));
        offers.offersCancel(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersNoSuchOffer.selector, 9));
        offers.offersCancel(9);
        assertOffersBalanced();
    }

    /// @dev Upstream M-2: an expired bid is refundable by anyone, and always to the bidder.
    function test_AnyoneRefundsAnExpiredOfferToTheBidder() public {
        uint256 id = bid(bob, knight, PRICE);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(OffersNotRefundable.selector, id));
        offers.offersRefund(id);
        vm.warp(later());
        uint256 b0 = bal(bob, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersClosed(id, OFFER_REFUNDED, PRICE, stranger);
        vm.prank(stranger);
        offers.offersRefund(id);
        assertEq(bal(bob, SEND) - b0, PRICE, "the bidder's, not the caller's");
        assertEq(bal(stranger, SEND), 0);
        assertTrue(oview.offersGet(id).expired);
        assertEq(oview.offersGet(id).status, OFFER_REFUNDED);
    }

    function test_AnyoneRefundsAnOfferWhoseBidderHoldsTheItem() public {
        uint256 id = bid(bob, knight, PRICE);
        uint256 listingId = list(alice, knight, PRICE);
        vm.prank(bob2);
        bazaar.bazaarBuy(listingId, PRICE); // bob's Send ID buys it at the Bazaar itself
        vm.prank(stranger);
        offers.offersRefund(id);
        assertEq(oview.offersGet(id).status, OFFER_REFUNDED);
    }

    // ------------------------------------------------------------------
    // accepting item offers
    // ------------------------------------------------------------------

    /// @dev An accept pays exactly what a Bazaar buy of the same price pays, to the same parties: the Bazaar's fee,
    ///      the bidder's referrer its cut of it, the treasury the rest, the seller the remainder (and nothing else:
    ///      no royalty path exists on either, so none can be bypassed).
    function test_AcceptPaysExactlyWhatABazaarBuyPays() public {
        uint256 listingId = list(alice, sword, PRICE);
        uint256 a0 = bal(alice, SEND);
        uint256 t0 = bal(treasury, SEND);
        uint256 d0 = bal(dave, SEND);
        vm.prank(bob);
        bazaar.bazaarBuy(listingId, PRICE);
        uint256 sellerByBuy = bal(alice, SEND) - a0;
        uint256 treasuryByBuy = bal(treasury, SEND) - t0;
        uint256 cutByBuy = bal(dave, SEND) - d0;
        assertEq(sellerByBuy, PRICE - FEE);
        assertEq(cutByBuy, CUT);

        uint256 id = bid(bob, knight, PRICE);
        OffersQuoteView memory q = oview.offersQuoteAccept(id, 0);
        assertEq(q.fee, FEE);
        assertEq(q.referrer, dave);
        assertEq(q.referralCut, CUT);
        a0 = bal(alice, SEND);
        t0 = bal(treasury, SEND);
        d0 = bal(dave, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersAccepted(id, alice, bob, 1, PRICE, FEE, dave, CUT, 0);
        accept(alice, id, knight, PRICE);
        assertEq(bal(alice, SEND) - a0, sellerByBuy, "the seller, as a Bazaar buy");
        assertEq(bal(treasury, SEND) - t0, treasuryByBuy, "the treasury, as a Bazaar buy");
        assertEq(bal(dave, SEND) - d0, cutByBuy, "the referrer, as a Bazaar buy");
        assertEq(sellerByBuy + treasuryByBuy + cutByBuy, PRICE, "the price, all of it, to those three");
        assertEq(bal(bob, knight), 1, "the item to the wallet that paid the bid");
        assertEq(bal(oesc(), SEND), 0);
        OfferView memory v = oview.offersGet(id);
        assertEq(v.status, OFFER_FILLED);
        assertEq(v.filled, 1);
        assertEq(v.amount, 0);
        assertEq(oview.offersLiveItemOffer(B, knight), 0);
        assertEq(oview.offersConfig().fills, 1);
        assertEq(oview.offersConfig().volumeSend, PRICE);
        assertEq(oview.offersConfig().feesSend, FEE);
        assertEq(spPower(A), 15, "game.offers.accept");
        assertOffersBalanced();
    }

    function test_AcceptRestatesTheOffer() public {
        uint256 id = bid(bob, knight, PRICE);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersTermsChanged.selector, id));
        offers.offersAccept(id, sword, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(OffersTermsChanged.selector, id));
        offers.offersAccept(id, knight, ETH, PRICE);
        vm.expectRevert(abi.encodeWithSelector(OffersTermsChanged.selector, id));
        offers.offersAccept(id, knight, SEND, PRICE + 1);
        vm.stopPrank();
        vm.prank(carol);
        uint256 stack = offers.offersPlaceStack(potion, 2, SEND, 1 ether, later());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersTermsChanged.selector, stack));
        offers.offersAccept(stack, potion, SEND, 1 ether);
        vm.warp(later());
        uint64 exp = oview.offersGet(id).expiresAt;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersExpired.selector, id, exp));
        offers.offersAccept(id, knight, SEND, PRICE);
    }

    /// @dev Upstream H-1/H-2: only the holder's own balance sells. An item listed at the Bazaar or listed for rent
    ///      sits in that module's escrow, so no offer can sell it from under the listing; once the listing is
    ///      closed, the offer is accepted as usual.
    function test_AcceptSellsOnlyFromTheHoldersOwnBalance() public {
        uint256 id = bid(bob, knight, PRICE);
        uint256 listingId = list(alice, knight, PRICE * 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersNotHolder.selector, knight, alice));
        offers.offersAccept(id, knight, SEND, PRICE);
        BazaarListingView memory l = bazaarView.bazaarListing(listingId);
        assertEq(uint8(l.status), uint8(BazaarStatus.Open), "the listing is untouched");
        vm.prank(alice);
        bazaar.bazaarCancel(listingId);
        accept(alice, id, knight, PRICE);
        assertEq(bal(bob, knight), 1);

        // a Sendling listed for rent, then rented
        uint256 sid = bid(bob, buddy, PRICE);
        vm.prank(alice);
        uint256 rid = rental.rentalList(buddy, _rentTerms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersNotHolder.selector, buddy, alice));
        offers.offersAccept(sid, buddy, SEND, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotHolder.selector, buddy, alice));
        bazaar.bazaarList(buddy, SEND, PRICE);
        vm.prank(carol);
        rental.rentalTake(rid, _rentTerms());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersNotHolder.selector, buddy, alice));
        offers.offersAccept(sid, buddy, SEND, PRICE);
        vm.prank(carol);
        rental.rentalEnd(rid);
        accept(alice, sid, buddy, PRICE);
        assertEq(bal(bob, buddy), 1, "sold once the rental ended");

        // and a Bazaar-listed Sendling can't be listed for rent
        uint256 other = sl.mockSendlingMint(alice, 2);
        list(alice, other, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RentalNotHolder.selector, other, alice));
        rental.rentalList(other, _rentTerms());
    }

    function test_AcceptRefusesTheBiddersOwnSendId() public {
        uint256 id = bid(bob, knight, PRICE);
        vm.prank(alice);
        ledger.transfer(bob2, knight, 1); // bob's other wallet now holds it
        vm.prank(bob2);
        vm.expectRevert(abi.encodeWithSelector(OffersOwnOffer.selector, id));
        offers.offersAccept(id, knight, SEND, PRICE);
        vm.prank(stranger);
        offers.offersRefund(id); // moot: anyone may refund it
    }

    function test_AcceptNeedsAnIdleHero() public {
        uint256 id = bid(bob, knight, PRICE);
        kd.mockTdSetHeroStatus(1, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, 2));
        offers.offersAccept(id, knight, SEND, PRICE);
        kd.mockTdSetHeroStatus(1, 0);
        accept(alice, id, knight, PRICE);
    }

    function test_AcceptChecksAHerosLevelAndGear() public {
        OffersCondition memory c;
        c.minLevel = 3;
        c.gearHash = oview.offersGearHash(1); // as it wears now: nothing
        uint8 atStage = stageShown(knight);
        vm.prank(bob);
        uint256 id = offers.offersPlaceItem(knight, SEND, PRICE, later(), c, atStage);
        (bool readable, bool met) = oview.offersConditionMet(id);
        assertTrue(readable);
        assertFalse(met);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, knight, SEND, PRICE);
        _hero(1, 3, 5); // level 3, but wearing gear 5 now
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, knight, SEND, PRICE);
        _hero(1, 4, 0);
        (, met) = oview.offersConditionMet(id);
        assertTrue(met);
        accept(alice, id, knight, PRICE);
    }

    function test_AcceptChecksASendlingsLevelShineAndFriendship() public {
        OffersCondition memory c;
        c.minLevel = 5;
        c.minShine = 100;
        c.minFriendship = 50;
        uint8 atStage = stageShown(buddy);
        vm.prank(bob);
        uint256 id = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage);
        uint256[3][3] memory shortOf = [[uint256(4), 100, 50], [uint256(5), 99, 50], [uint256(5), 100, 49]];
        for (uint256 i; i < 3; ++i) {
            sl.mockSendlingSetStats(buddy, shortOf[i][0], shortOf[i][1], shortOf[i][2]);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
            offers.offersAccept(id, buddy, SEND, PRICE);
        }
        sl.mockSendlingSetStats(buddy, 5, 100, 50);
        // the Sendlings module gone: the condition can't be read
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, MockSendlingSelectors.module());
        cutIn(cuts, address(0), "");
        (bool readable,) = oview.offersConditionMet(id);
        assertFalse(readable);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionUnreadable.selector, id));
        offers.offersAccept(id, buddy, SEND, PRICE);
        // an offer with no condition needs no Sendlings module to be accepted
        uint256 plain = bid(carol, buddy, PRICE);
        accept(alice, plain, buddy, PRICE);
        assertEq(bal(carol, buddy), 1);
    }

    /// @dev Worn wardrobe items travel with a Sendling (owner decision 4), so a bid may pin the outfit exactly, and
    ///      ask a minimum of Fuel (its SEND stake). Pins are only for what the holder alone changes; what grows
    ///      (level from XP, Fuel) is a minimum, so nobody can break the sale by adding to it.
    function test_AcceptPinsASendlingsOutfitAndAMinimumOfFuel() public {
        uint256 hat = LibLedger.makeId(LibLedger.KIND_ITEM, (1 << 200) | 7);
        uint256 cape = LibLedger.makeId(LibLedger.KIND_ITEM, (1 << 200) | 9);
        wardrobe.mockWardrobeWear(buddy, 3, hat); // head
        giveSend(address(this), 1_000 ether);
        sl.mockSendlingCredit(buddy, 500 ether);
        sl.mockSendlingSetStats(buddy, 3, 0, 0);
        (bool readable, bytes32 outfit) = oview.offersOutfitHash(buddy);
        assertTrue(readable);
        uint256[16] memory worn;
        worn[3] = hat;
        assertEq(outfit, keccak256(abi.encode(worn)), "the hash of the ten worn ids");

        OffersCondition memory c;
        c.minLevel = 3;
        c.outfitHash = outfit;
        c.minFuel = 400 ether;
        uint8 atStage = stageShown(buddy);
        vm.prank(bob);
        uint256 id = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage);
        OffersCondition memory read = oview.offersGet(id).condition;
        assertEq(read.outfitHash, outfit);
        assertEq(read.minFuel, 400 ether);
        (, bool met) = oview.offersConditionMet(id);
        assertTrue(met);

        // the holder changes the outfit: the pin no longer holds
        wardrobe.mockWardrobeWear(buddy, 6, cape);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, buddy, SEND, PRICE);
        wardrobe.mockWardrobeWear(buddy, 6, 0);
        // the holder takes Fuel out below the minimum
        vm.prank(alice);
        sl.mockSendlingFuelOut(buddy, 200 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, buddy, SEND, PRICE);
        // anyone adding to what only grows never breaks it: more Fuel, more XP (a higher level)
        sl.mockSendlingCredit(buddy, 300 ether);
        sl.mockSendlingSetStats(buddy, 9, 0, 0);
        (, met) = oview.offersConditionMet(id);
        assertTrue(met);
        accept(alice, id, buddy, PRICE);
        assertEq(bal(bob, buddy), 1);
    }

    function test_AnOutfitOrFuelConditionNeedsItsModuleToAnswer() public {
        wardrobe.mockWardrobeWear(buddy, 0, 5);
        (, bytes32 outfit) = oview.offersOutfitHash(buddy);
        OffersCondition memory c;
        c.outfitHash = outfit;
        uint8 atStage = stageShown(buddy);
        vm.prank(bob);
        uint256 pinned = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage);
        c.outfitHash = 0;
        c.minFuel = 1;
        uint8 atStage2 = stageShown(buddy);
        vm.prank(carol);
        uint256 fuelled = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage2);
        giveSend(address(this), 1 ether);
        sl.mockSendlingCredit(buddy, 1 ether);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, MockSendlingSelectors.wardrobe());
        cutIn(cuts, address(0), "");
        (bool readable,) = oview.offersOutfitHash(buddy);
        assertFalse(readable, "no wardrobe: unreadable, never read as an empty outfit");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionUnreadable.selector, pinned));
        offers.offersAccept(pinned, buddy, SEND, PRICE);

        bytes4[] memory fuelView = new bytes4[](1);
        fuelView[0] = MockSendlingFacet.sendlingFuelOf.selector;
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, fuelView);
        cutIn(cuts, address(0), "");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionUnreadable.selector, fuelled));
        offers.offersAccept(fuelled, buddy, SEND, PRICE);
    }

    function test_AHeroCarriesNoOutfitOrFuelCondition() public {
        OffersCondition memory c;
        c.outfitHash = keccak256("outfit");
        uint8 atStage = stageShown(knight);
        vm.prank(bob);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(knight, SEND, PRICE, later(), c, atStage);
        c.outfitHash = 0;
        c.minFuel = 1;
        uint8 atStage2 = stageShown(knight);
        vm.prank(bob);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(knight, SEND, PRICE, later(), c, atStage2);
        uint8 atStage3 = stageShown(sword);
        vm.prank(bob);
        vm.expectRevert(OffersBadCondition.selector);
        offers.offersPlaceItem(sword, SEND, PRICE, later(), c, atStage3);
    }

    /// @dev The fee is the Bazaar's: an accept pays the lower of the Bazaar's fee when the offer was placed and
    ///      today's, exactly as a listing keeps its fee snapshot.
    function test_AnOfferKeepsTheLowerOfItsFeeAndTodays() public {
        uint256 id = bid(bob, knight, PRICE);
        bazaar.bazaarSetFee(300);
        assertEq(oview.offersGet(id).feeBps, 100, "a later rise does not apply");
        uint256 t0 = bal(treasury, SEND);
        accept(alice, id, knight, PRICE);
        assertEq(bal(treasury, SEND) - t0, FEE - CUT);

        uint256 id2 = bid(bob, sword, PRICE);
        assertEq(oview.offersGet(id2).feeBps, 300);
        bazaar.bazaarSetFee(50);
        assertEq(oview.offersGet(id2).feeBps, 50, "a later cut applies");
        uint256 a0 = bal(alice, SEND);
        accept(alice, id2, sword, PRICE);
        assertEq(bal(alice, SEND) - a0, PRICE - PRICE / 200);
    }

    // ------------------------------------------------------------------
    // stack offers
    // ------------------------------------------------------------------

    function test_AStackOfferFillsInPartsFromAnyHolder() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersStackPlaced(1, C, potion, 8, SEND, 1_000 ether, later());
        vm.prank(carol);
        uint256 id = offers.offersPlaceStack(potion, 8, SEND, 1_000 ether, later());
        assertEq(bal(oesc(), SEND), 8_000 ether);
        uint256 a0 = bal(alice, SEND);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersAccepted(id, alice, carol, 3, 3_000 ether, 30 ether, address(0), 0, 5);
        vm.prank(alice);
        offers.offersAcceptStack(id, 3, 1_000 ether);
        assertEq(bal(alice, SEND) - a0, 2_970 ether);
        assertEq(bal(carol, potion), 3);
        OfferView memory v = oview.offersGet(id);
        assertEq(v.status, OFFER_OPEN);
        assertEq(v.amount, 5);
        assertEq(v.filled, 3);
        assertEq(v.held, 5_000 ether);
        OffersQuoteView memory q = oview.offersQuoteAccept(id, 5);
        assertEq(q.price, 5_000 ether);
        assertEq(q.fee, 50 ether);

        mintTo(frank, potion, 5);
        vm.prank(frank);
        offers.offersAcceptStack(id, 5, 1_000 ether);
        v = oview.offersGet(id);
        assertEq(v.status, OFFER_FILLED);
        assertEq(v.amount, 0);
        assertEq(v.filled, 8);
        assertEq(bal(carol, potion), 8);
        assertEq(bal(oesc(), SEND), 0);
        assertEq(spPower(A), 15);
        assertEq(spPower(F), 15);
        assertEq(oview.offersConfig().fills, 2);
        assertOffersBalanced();
    }

    function test_AStackOfferPaysOncePerOfferInSendPower() public {
        vm.prank(carol);
        uint256 id = offers.offersPlaceStack(potion, 8, SEND, 1_000 ether, later());
        vm.prank(alice);
        offers.offersAcceptStack(id, 1, 1_000 ether);
        vm.prank(alice);
        offers.offersAcceptStack(id, 1, 1_000 ether);
        assertEq(spPower(A), 15, "one offer pays its seller once");
    }

    function test_AStackOfferRefundsWhatIsLeft() public {
        vm.prank(carol);
        uint256 id = offers.offersPlaceStack(potion, 8, SEND, 1_000 ether, later());
        vm.prank(alice);
        offers.offersAcceptStack(id, 3, 1_000 ether);
        uint256 c0 = bal(carol, SEND);
        vm.prank(carol);
        assertEq(offers.offersCancel(id), 5_000 ether);
        assertEq(bal(carol, SEND) - c0, 5_000 ether);
        assertEq(oview.offersGet(id).filled, 3);
        assertOffersBalanced();
    }

    function test_AStackOfferChecksItsTerms() public {
        vm.startPrank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersNotAStack.selector, knight));
        offers.offersPlaceStack(knight, 1, SEND, 1 ether, later());
        vm.expectRevert(OffersBadAmount.selector);
        offers.offersPlaceStack(potion, 0, SEND, 1 ether, later());
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceTooHigh.selector, type(uint256).max, LibFrBazaar.MAX_PRICE));
        offers.offersPlaceStack(potion, 11, SEND, LibFrBazaar.MAX_PRICE / 10, later());
        uint256 id = offers.offersPlaceStack(gem, 4, SEND, 1 ether, later());
        vm.stopPrank();
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersTermsChanged.selector, id));
        offers.offersAcceptStack(id, 1, 2 ether);
        vm.expectRevert(OffersBadAmount.selector);
        offers.offersAcceptStack(id, 0, 1 ether);
        vm.expectRevert(OffersBadAmount.selector);
        offers.offersAcceptStack(id, 5, 1 ether);
        vm.stopPrank();
        mintTo(carol, gem, 1);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(OffersOwnOffer.selector, id));
        offers.offersAcceptStack(id, 1, 1 ether);
        vm.prank(frank); // holds none
        vm.expectRevert(abi.encodeWithSelector(OffersNotHolder.selector, gem, frank));
        offers.offersAcceptStack(id, 1, 1 ether);
        uint256 item = bid(bob, knight, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersTermsChanged.selector, item));
        offers.offersAcceptStack(item, 1, PRICE);
        vm.warp(later());
        uint64 exp = oview.offersGet(id).expiresAt;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersExpired.selector, id, exp));
        offers.offersAcceptStack(id, 1, 1 ether);
    }

    // ------------------------------------------------------------------
    // the owner's levers
    // ------------------------------------------------------------------

    /// @dev Upstream M-4: the owner's take-down restores exactly what the bidder's own cancel restores.
    function test_AdminCancelRefundsExactlyAsTheBiddersCancel() public {
        uint256 one = bid(bob, knight, PRICE);
        uint256 two = bid(bob, sword, PRICE);
        uint256 b0 = bal(bob, SEND);
        vm.prank(bob);
        offers.offersCancel(one);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        oadmin.offersAdminCancel(two);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersClosed(two, OFFER_CANCELLED, PRICE, owner);
        oadmin.offersAdminCancel(two);
        assertEq(bal(bob, SEND) - b0, 2 * PRICE, "both refunded to the bidder");
        OfferView memory a = oview.offersGet(one);
        OfferView memory b = oview.offersGet(two);
        assertEq(a.status, b.status);
        assertEq(a.held, b.held);
        assertEq(a.closedAt, b.closedAt);
        assertEq(oview.offersLiveItemOffer(B, knight), 0);
        assertEq(oview.offersLiveItemOffer(B, sword), 0);
        assertEq(oview.offersOpenOfBidder(B).length, 0);
        assertEq(oview.offersOpenCount(), 0);
        vm.expectRevert(abi.encodeWithSelector(OffersNotOpen.selector, two));
        oadmin.offersAdminCancel(two);
        assertOffersBalanced();
    }

    function test_SweepTakesOnlyStrays() public {
        bid(bob, knight, PRICE);
        vm.expectRevert(abi.encodeWithSelector(OffersNothingToSweep.selector, SEND));
        oadmin.offersSweepStranded(SEND, address(this));
        vm.prank(carol);
        ledger.transfer(oesc(), SEND, 7 ether);
        vm.prank(alice);
        ledger.transfer(oesc(), sword, 1);
        vm.expectRevert(OffersZeroAddress.selector);
        oadmin.offersSweepStranded(SEND, address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        oadmin.offersSweepStranded(SEND, alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit OffersSwept(SEND, 7 ether, carol);
        assertEq(oadmin.offersSweepStranded(SEND, carol), 7 ether);
        assertEq(oadmin.offersSweepStranded(sword, alice), 1);
        assertEq(bal(oesc(), SEND), PRICE, "the open bid stays");
        assertOffersBalanced();
    }

    // ------------------------------------------------------------------
    // the relay: nothing here answers it
    // ------------------------------------------------------------------

    /// @dev Inside `rhRelay` (or any module's self-call) the sender is the diamond itself: every function that
    ///      moves SEND or ETH resolves its Send ID with `walletActor`, which refuses that, so none can be played
    ///      for a player by the game server even if marked relayable by mistake. The module has no diamond-only
    ///      hook of its own.
    function test_NoMoneyMoveAnswersARelayOrASelfCall() public {
        uint256 id = bid(bob, knight, PRICE);
        uint256 l = lot(alice, potion, 10, LOT_PRICE_FOR_RELAY);
        bytes4 walletOnly = LibRhAccounts.RhWalletOnly.selector;
        vm.startPrank(diamond);
        uint8 atStage = stageShown(sword);
        vm.expectRevert(walletOnly);
        offers.offersPlaceItem(sword, SEND, PRICE, later(), none(), atStage);
        vm.expectRevert(walletOnly);
        offers.offersPlaceStack(potion, 1, SEND, 1 ether, later());
        vm.expectRevert(walletOnly);
        offers.offersAccept(id, knight, SEND, PRICE);
        vm.expectRevert(walletOnly);
        offers.offersAcceptStack(id, 1, PRICE);
        vm.expectRevert(walletOnly);
        offers.offersCancel(id);
        vm.expectRevert(walletOnly);
        obuy.offersBuyPart(l, 1, type(uint256).max);
        vm.expectRevert(walletOnly);
        obuy.offersBuyMany(new uint256[](1), new uint256[](1));
        vm.expectRevert(walletOnly);
        obuy.offersBuyFor(l, type(uint256).max, F);
        vm.stopPrank();
    }

    uint256 internal constant LOT_PRICE_FOR_RELAY = 1_000 ether;

    // ------------------------------------------------------------------
    // pause: placing and accepting stop; cancelling and refunding never do
    // ------------------------------------------------------------------

    function test_PauseStopsPlacingAndAcceptingOnly() public {
        uint256 id = bid(bob, knight, PRICE);
        vm.prank(carol);
        uint256 stack = offers.offersPlaceStack(potion, 4, SEND, 1 ether, later());
        uint256 other = bid(carol, sword, PRICE);
        admin.adminSetPaused(OFFERS, true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, OFFERS);
        uint8 atStage = stageShown(art);
        vm.prank(bob);
        vm.expectRevert(paused);
        offers.offersPlaceItem(art, SEND, PRICE, later(), none(), atStage);
        vm.prank(bob);
        vm.expectRevert(paused);
        offers.offersPlaceStack(potion, 1, SEND, 1 ether, later());
        vm.prank(alice);
        vm.expectRevert(paused);
        offers.offersAccept(id, knight, SEND, PRICE);
        vm.prank(alice);
        vm.expectRevert(paused);
        offers.offersAcceptStack(stack, 1, 1 ether);
        vm.prank(bob);
        offers.offersCancel(id);
        vm.warp(later());
        vm.prank(stranger);
        offers.offersRefund(stack);
        vm.prank(stranger);
        offers.offersRefund(other);
        assertEq(bal(oesc(), SEND), 0, "every bid went back while paused");
        // the Bazaar's pause is the Bazaar's: bids carry on
        admin.adminSetPaused(OFFERS, false);
        admin.adminSetPaused(BAZAAR, true);
        uint256 again = bid(bob, knight, PRICE);
        accept(alice, again, knight, PRICE);
    }

    // ------------------------------------------------------------------
    // audit of 78d93b3: a condition sees only what travels with the item
    // ------------------------------------------------------------------

    /// @dev S1: minShine reads the Shine of what travels (sendlingKeptShineOf): a borrowed copy lifting the shown
    ///      Shine never meets a bid's minimum. Before the fix it read sendlingShineOf, borrowed copies included.
    function test_S1_MinShineCountsOnlyWhatTravels() public {
        sl.mockSendlingSetStats(buddy, 1, 500, 0); // shown: 500, with a borrowed piece
        sl.mockSendlingSetKeptShine(buddy, 300); // what travels: 300
        OffersCondition memory c;
        c.minShine = 400;
        uint8 atStage = stageShown(buddy);
        vm.prank(bob);
        uint256 id = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, buddy, SEND, PRICE);
        sl.mockSendlingSetKeptShine(buddy, 450);
        accept(alice, id, buddy, PRICE);
        assertEq(bal(bob, buddy), 1);
    }

    /// @dev S1: the outfit pin hashes wardrobeKeptOf (a borrowed slot reads 0).
    function test_S1_TheOutfitPinLeavesOutABorrowedCopy() public {
        uint256 hat = LibLedger.makeId(LibLedger.KIND_ITEM, (1 << 200) | 7);
        uint256 cape = LibLedger.makeId(LibLedger.KIND_ITEM, (1 << 200) | 9);
        wardrobe.mockWardrobeWear(buddy, 3, hat);
        wardrobe.mockWardrobeWearBorrowed(buddy, 6, cape);
        (, bytes32 pin) = oview.offersOutfitHash(buddy);
        uint256[16] memory kept;
        kept[3] = hat;
        assertEq(pin, keccak256(abi.encode(kept)), "the hat travels, the borrowed cape doesn't");
    }

    /// @dev S6: a bid may pin a Sendling's pocket exactly. Before the fix a seller emptied the pocket (or filled it
    ///      with junk) between the bid and the accept, and the condition still passed.
    function test_S6_APocketPinRefusesAnEmptiedOrJunkedPocket() public {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        MockPocketFacet pf = new MockPocketFacet();
        cuts[0] = IDiamond.FacetCut(address(pf), ADD, pf.selectors());
        cutIn(cuts, address(0), "");
        MockPocketFacet pocket = MockPocketFacet(diamond);
        address usdc = makeAddr("usdc");
        pocket.mockPocketSet(buddy, usdc, 5_000e6);
        (bool readable, bytes32 pin) = oview.offersPocketHash(buddy);
        assertTrue(readable);
        OffersCondition memory c;
        c.pocketHash = pin;
        uint8 atStage = stageShown(buddy);
        vm.prank(bob);
        uint256 id = offers.offersPlaceItem(buddy, SEND, PRICE, later(), c, atStage);
        // the seller takes the tokens out first
        pocket.mockPocketSet(buddy, usdc, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, buddy, SEND, PRICE);
        // or plants junk beside them
        pocket.mockPocketSet(buddy, usdc, 5_000e6);
        pocket.mockPocketSet(buddy, makeAddr("junk"), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersConditionNotMet.selector, id));
        offers.offersAccept(id, buddy, SEND, PRICE);
        pocket.mockPocketSet(buddy, makeAddr("junk"), 0);
        accept(alice, id, buddy, PRICE);
        assertEq(bal(bob, buddy), 1);
    }

    /// @dev S10: an offer on a Toy Box pins the stage it was placed at: the holder can't open it, read the ten, and
    ///      sell only a bad roll into a standing bid. Before the fix nothing pinned it.
    function test_S10_AnOfferOnASealedBoxNeedsItStillSealed() public {
        sl.mockSendlingSetStage(buddy, 1); // sealed
        uint256 id = bid(bob, buddy, PRICE);
        assertEq(oview.offersGet(id).stage, 1);
        sl.mockSendlingSetStage(buddy, 3); // opened: its ten are shown
        (bool readable, bool met) = oview.offersConditionMet(id);
        assertTrue(readable);
        assertFalse(met, "the view says so too, before anyone tries");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersStageChanged.selector, id, uint8(1), uint8(3)));
        offers.offersAccept(id, buddy, SEND, PRICE);
        sl.mockSendlingSetStage(buddy, 4); // adopted
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OffersStageChanged.selector, id, uint8(1), uint8(4)));
        offers.offersAccept(id, buddy, SEND, PRICE);
        sl.mockSendlingSetStage(buddy, 1);
        (, met) = oview.offersConditionMet(id);
        assertTrue(met);
        accept(alice, id, buddy, PRICE);
        assertEq(bal(bob, buddy), 1);
    }
    /// @dev V19 of the 27fd58f check: the bid names the stage its bidder was shown, and lands only at that stage. An
    ///      opened box adopted while the bidder topped up their ledger is refused; an item that is no Toy Box or
    ///      Sendling is bid on at stage 0 only.
    function test_V19_ABidLandsOnlyAtTheStageItsBidderWasShown() public {
        sl.mockSendlingSetStage(buddy, 3); // opened: its ten are shown
        uint8 seen = stageShown(buddy);
        assertEq(seen, 3);
        giveSend(bob, PRICE); // the top-up, between the look and the bid
        sl.mockSendlingSetStage(buddy, 4); // Alice adopts meanwhile
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersStageNotShown.selector, buddy, uint8(3), uint8(4)));
        offers.offersPlaceItem(buddy, SEND, PRICE, later(), none(), seen);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(OffersStageNotShown.selector, knight, uint8(1), uint8(0)));
        offers.offersPlaceItem(knight, SEND, PRICE, later(), none(), 1);
        uint256 id = bid(bob, buddy, PRICE); // a fresh look: the Sendling
        assertEq(oview.offersGet(id).stage, 4);
        accept(alice, id, buddy, PRICE);
        assertEq(bal(bob, buddy), 1);
    }
}
