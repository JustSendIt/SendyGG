// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrTradeFixture} from "./FrTradeFixture.sol";
import {SendPowerProbe} from "../base/SendPowerProbe.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {OffersFacet} from "../../contracts/frontier/OffersFacet.sol";
import {OffersBuyFacet} from "../../contracts/frontier/OffersBuyFacet.sol";
import {OffersViewFacet} from "../../contracts/frontier/OffersViewFacet.sol";
import {OffersAdminFacet} from "../../contracts/frontier/OffersAdminFacet.sol";
import {OffersInit} from "../../contracts/frontier/init/OffersInit.sol";
import {RentalFacet} from "../../contracts/sendlings/RentalFacet.sol";
import {RentalViewFacet} from "../../contracts/sendlings/RentalViewFacet.sol";
import {RentalAdminFacet} from "../../contracts/sendlings/RentalAdminFacet.sol";
import {RentalInit} from "../../contracts/sendlings/init/RentalInit.sol";
import {MockSendlingFacet, MockWardrobeFacet, MockSendlingSelectors} from "../sendlings/MockSendlings.sol";
import "../../contracts/frontier/libraries/LibFrOffers.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import "../../contracts/frontier/libraries/LibFrBazaar.sol";

/**
 * @dev Base of the Bazaar Offers tests: the trade fixture (the REAL bazaar, referral, staking, amm and the hero
 *      records' test facet), the REAL rhPoints (Send Power and Send IDs, SendPowerProbe), a mock of the `sendling`
 *      module (Sendlings and their level, Shine and Friendship for conditions), the offers module cut in with
 *      OffersInit as lib/world.json lists it, and the rental module (a rented Sendling is in its escrow).
 *
 *      Send IDs: alice (A) holds and sells, bob (B, wallets bob and bob2) and carol (C) bid, frank (F) is a gift's
 *      recipient, erin (E) has no wallet. dave refers bob (he holds veSEND, so the referral registry pays him its
 *      share of the fee). `stranger` has no Send ID.
 */
abstract contract OffersFixture is FrTradeFixture, SendPowerProbe, IOffersEvents {
    bytes32 internal constant OFFERS = "frontier.offers";
    bytes32 internal constant BAZAAR = "frontier.bazaar";
    uint256 internal constant PRICE = 1_000_000 ether;
    uint256 internal constant FEE = PRICE / 100; // the bazaar's 1%
    uint256 internal constant CUT = FEE / 5; // the referral registry's 20% of it

    OffersFacet internal offers;
    OffersBuyFacet internal obuy;
    OffersViewFacet internal oview;
    OffersAdminFacet internal oadmin;
    RentalFacet internal rental;
    MockSendlingFacet internal sl;
    MockWardrobeFacet internal wardrobe;

    address internal bob2 = makeAddr("bob2");
    address internal dave = makeAddr("dave");
    address internal frank = makeAddr("frank");

    uint256 internal A;
    uint256 internal B;
    uint256 internal C;
    uint256 internal E;
    uint256 internal F;

    uint256 internal knight; // alice's hero 1
    uint256 internal sword; // alice's gear 4
    uint256 internal art; // alice's drop NFT
    uint256 internal buddy; // alice's Sendling
    uint256 internal potion = LibLedger.makeId(LibLedger.KIND_ITEM, 1);
    uint256 internal gem = LibLedger.makeId(LibLedger.KIND_TREASURE, 1);

    function setUpOffers() internal {
        setUpTrade();
        cutSendPower();
        IDiamond.FacetCut[] memory mocks = new IDiamond.FacetCut[](2);
        bytes4[] memory m = MockSendlingSelectors.module();
        bytes4[] memory l = MockSendlingSelectors.levers();
        bytes4[] memory both = new bytes4[](m.length + l.length);
        for (uint256 i; i < m.length; ++i) both[i] = m[i];
        for (uint256 i; i < l.length; ++i) both[m.length + i] = l[i];
        mocks[0] = IDiamond.FacetCut(address(new MockSendlingFacet()), ADD, both);
        mocks[1] = IDiamond.FacetCut(address(new MockWardrobeFacet()), ADD, MockSendlingSelectors.wardrobe());
        cutIn(mocks, address(0), "");
        sl = MockSendlingFacet(diamond);
        wardrobe = MockWardrobeFacet(diamond);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = IDiamond.FacetCut(address(new OffersFacet()), ADD, offersSelectors());
        cuts[1] = IDiamond.FacetCut(address(new OffersBuyFacet()), ADD, offersBuySelectors());
        cuts[2] = IDiamond.FacetCut(address(new OffersViewFacet()), ADD, offersViewSelectors());
        cuts[3] = IDiamond.FacetCut(address(new OffersAdminFacet()), ADD, offersAdminSelectors());
        cutIn(cuts, address(new OffersInit()), abi.encodeCall(OffersInit.initOffers, ()));
        offers = OffersFacet(diamond);
        obuy = OffersBuyFacet(diamond);
        oview = OffersViewFacet(diamond);
        oadmin = OffersAdminFacet(diamond);

        IDiamond.FacetCut[] memory r = new IDiamond.FacetCut[](3);
        r[0] = IDiamond.FacetCut(address(new RentalFacet()), ADD, rentalSelectors());
        r[1] = IDiamond.FacetCut(address(new RentalViewFacet()), ADD, _one(RentalViewFacet.rentalGet.selector));
        r[2] = IDiamond.FacetCut(address(new RentalAdminFacet()), ADD, _one(RentalAdminFacet.rentalSetConfig.selector));
        cutIn(r, address(new RentalInit()), abi.encodeCall(RentalInit.initRental, ()));
        rental = RentalFacet(diamond);

        A = spOpen(alice);
        B = spOpen(bob);
        sl.mockSendlingLink(B, bob2);
        C = spOpen(carol);
        F = spOpen(frank);
        E = sl.mockSendlingOpenVouched();

        knight = hero(alice, 1, 0);
        sword = gearId(4);
        mintTo(alice, sword, 1);
        art = dropId(3, 17);
        mintTo(alice, art, 1);
        buddy = sl.mockSendlingMint(alice, 1);
        mintTo(alice, potion, 10);
        mintTo(alice, gem, 5);
        giveSend(bob, 10 * PRICE);
        giveSend(bob2, 10 * PRICE);
        giveSend(carol, 10 * PRICE);
        giveEth(bob, 10 ether);
        lockAs(dave, 100_000 ether, YEAR); // over the registry's 10,000 veSEND bar
        vm.prank(bob);
        referral.referralSet(dave);
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    function none() internal pure returns (OffersCondition memory c) {}

    /// @dev The stage a bidder looking now is shown (offersPlaceItem's last argument, V19): a Toy Box's or Sendling's
    ///      sendlingStageOf, 0 for anything else. Read it before a vm.prank: as a
    ///      view call it would take the prank meant for the bid.
    function stageShown(uint256 tokenId) internal view returns (uint8) {
        if (!LibSendlingIds.isSendling(tokenId)) return 0;
        try sl.sendlingStageOf(tokenId) returns (uint8 st) {
            return st;
        } catch {
            return 0; // no Sendlings module: the facet reads 0 too
        }
    }

    function later() internal view returns (uint64) {
        return uint64(block.timestamp + 7 days);
    }

    function bid(address who, uint256 tokenId, uint256 price) internal returns (uint256 id) {
        uint8 atStage = stageShown(tokenId);
        vm.prank(who);
        id = offers.offersPlaceItem(tokenId, SEND, price, later(), none(), atStage);
    }

    function accept(address who, uint256 id, uint256 tokenId, uint256 price) internal {
        vm.prank(who);
        offers.offersAccept(id, tokenId, SEND, price);
    }

    function list(address who, uint256 id, uint256 price) internal returns (uint256 listingId) {
        vm.prank(who);
        listingId = bazaar.bazaarList(id, SEND, price);
    }

    function lot(address who, uint256 id, uint256 amount, uint256 price) internal returns (uint256 listingId) {
        vm.prank(who);
        listingId = bazaar.bazaarListLot(id, amount, SEND, price);
    }

    function oesc() internal pure returns (address) {
        return LibLedger.escrow(OFFERS);
    }

    function besc() internal pure returns (address) {
        return LibLedger.escrow(BAZAAR);
    }

    /// @dev The offers escrow holds exactly what the open offers hold, and never an item.
    function assertOffersBalanced() internal view {
        OffersConfigView memory c = oview.offersConfig();
        assertEq(bal(oesc(), SEND), c.heldSend, "SEND held == open offers'");
        assertEq(bal(oesc(), ETH), c.heldEth, "ETH held == open offers'");
    }

    /// @dev The bazaar escrow holds exactly the open listings' items (a lot's amount) and no currency.
    function assertBazaarBalanced(uint256[] memory stackIds) internal view {
        BazaarListingView[] memory open = bazaarView.bazaarOpenListings(0, 100);
        assertEq(open.length, bazaarView.bazaarOpenCount());
        for (uint256 k; k < stackIds.length; ++k) {
            uint256 sum;
            for (uint256 i; i < open.length; ++i) if (open[i].tokenId == stackIds[k]) sum += open[i].amount;
            assertEq(bal(besc(), stackIds[k]), sum, "a stack's lots");
            assertEq(bazaarView.bazaarEscrowed(stackIds[k]), sum, "escrowed == the lots");
        }
        for (uint256 i; i < open.length; ++i) {
            if (!LibFrBazaar.isLotKind(open[i].kind)) assertEq(bal(besc(), open[i].tokenId), 1, "a unique item alone");
        }
        assertEq(bal(besc(), SEND), 0, "no SEND kept");
        assertEq(bal(besc(), ETH), 0, "no ETH kept");
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function offersSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = OffersFacet.offersPlaceItem.selector;
        s[1] = OffersFacet.offersPlaceStack.selector;
        s[2] = OffersFacet.offersCancel.selector;
        s[3] = OffersFacet.offersRefund.selector;
        s[4] = OffersFacet.offersAccept.selector;
        s[5] = OffersFacet.offersAcceptStack.selector;
    }

    function offersBuySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = OffersBuyFacet.offersBuyPart.selector;
        s[1] = OffersBuyFacet.offersBuyMany.selector;
        s[2] = OffersBuyFacet.offersBuyFor.selector;
    }

    function offersViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[12] = OffersViewFacet.offersOutfitHash.selector;
        s[13] = OffersViewFacet.offersPocketHash.selector;
        s[0] = OffersViewFacet.offersCount.selector;
        s[1] = OffersViewFacet.offersOpenCount.selector;
        s[2] = OffersViewFacet.offersGet.selector;
        s[3] = OffersViewFacet.offersOpenOfTokenCount.selector;
        s[4] = OffersViewFacet.offersOpenOfToken.selector;
        s[5] = OffersViewFacet.offersOpenOfBidder.selector;
        s[6] = OffersViewFacet.offersLiveItemOffer.selector;
        s[7] = OffersViewFacet.offersQuoteAccept.selector;
        s[8] = OffersViewFacet.offersQuotePart.selector;
        s[9] = OffersViewFacet.offersConditionMet.selector;
        s[10] = OffersViewFacet.offersGearHash.selector;
        s[11] = OffersViewFacet.offersConfig.selector;
    }

    function offersAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = OffersAdminFacet.offersAdminCancel.selector;
        s[1] = OffersAdminFacet.offersSweepStranded.selector;
    }

    function rentalSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = RentalFacet.rentalList.selector;
        s[1] = RentalFacet.rentalCancel.selector;
        s[2] = RentalFacet.rentalExtendOffer.selector;
        s[3] = RentalFacet.rentalTake.selector;
        s[4] = RentalFacet.rentalExtendAccept.selector;
        s[5] = RentalFacet.rentalClaim.selector;
        s[6] = RentalFacet.rentalEnd.selector;
        s[7] = RentalFacet.rentalCollect.selector;
    }
}
