// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibFrBazaar} from "./libraries/LibFrBazaar.sol";
import "./libraries/LibFrOffers.sol";

/**
 * @title OffersViewFacet
 * @notice Reads of Bazaar Offers for the game: an offer, the open offers on an item and a Send ID's, a Send ID's
 *         live offer on an item, what accepting one would pay to whom, what a part-buy of a Bazaar lot would cost,
 *         whether an item meets an offer's condition now, a hero's gear hash and a Sendling's outfit hash for a condition,
 *         and the totals.
 */
contract OffersViewFacet {
    function offersCount() external view returns (uint256) {
        return LibFrOffers.s().count;
    }

    function offersOpenCount() external view returns (uint256) {
        return LibFrOffers.s().openCount;
    }

    /// @notice Offer `id` (ids run from 1); an id never issued reads as status 0.
    function offersGet(uint256 id) external view returns (OfferView memory) {
        return LibFrOffers.info(id);
    }

    function offersOpenOfTokenCount(uint256 tokenId) external view returns (uint256) {
        return LibFrOffers.s().openOfToken[tokenId].length;
    }

    /// @notice Up to `limit` (at most 200) open offers on `tokenId`, from position `offset`, expired ones included
    ///         (they read `expired`: anyone may refund them).
    function offersOpenOfToken(uint256 tokenId, uint256 offset, uint256 limit) external view returns (OfferView[] memory page) {
        uint256[] storage ids = LibFrOffers.s().openOfToken[tokenId];
        uint256 n = ids.length;
        if (offset >= n) return page;
        if (limit > 200) limit = 200;
        uint256 end = offset + limit < n ? offset + limit : n;
        page = new OfferView[](end - offset);
        for (uint256 i = offset; i < end; ++i) page[i - offset] = LibFrOffers.info(ids[i]);
    }

    /// @notice Send ID `account`'s open offers (at most 50).
    function offersOpenOfBidder(uint256 account) external view returns (OfferView[] memory page) {
        uint256[] storage ids = LibFrOffers.s().openOfBidder[account];
        page = new OfferView[](ids.length);
        for (uint256 i; i < ids.length; ++i) page[i] = LibFrOffers.info(ids[i]);
    }

    /// @notice Send ID `account`'s live item offer on `tokenId` (0 = none).
    function offersLiveItemOffer(uint256 account, uint256 tokenId) external view returns (uint256) {
        return LibFrOffers.s().liveItem[account][tokenId];
    }

    /// @notice How accepting open offer `id` now would split the money: an item offer whole (`amount` is ignored),
    ///         a stack offer for `amount` units.
    function offersQuoteAccept(uint256 id, uint256 amount) external view returns (OffersQuoteView memory) {
        LibFrOffers.Offer storage o = LibFrOffers.openOffer(id);
        uint256 price = o.kind == OFFER_ITEM ? o.price : o.price * amount;
        return LibFrOffers.quote(o, price);
    }

    /// @notice How buying `amount` of Bazaar lot `listingId` now would go for `buyer`: the cost, the cost per unit
    ///         rounded up (what `maxUnitPrice` must reach), the split, and what stays listed at what price.
    function offersQuotePart(uint256 listingId, uint256 amount, address buyer) external view returns (OffersPartQuoteView memory) {
        return LibFrOffers.partQuote(listingId, LibFrBazaar.openListing(listingId), amount, buyer);
    }

    /// @notice Does the item meet offer `id`'s condition now? `readable` is false when a Sendling's module
    ///         can't answer.
    function offersConditionMet(uint256 id) external view returns (bool readable, bool met) {
        LibFrOffers.Offer storage o = LibFrOffers.offer(id);
        if (o.stage != 0) {
            // a Toy Box or Sendling must still be at the stage the offer was placed at (offersAccept checks it first)
            (bool ok, uint8 stage) = LibFrOffers.stageOf(o.tokenId);
            if (!ok) return (false, false);
            if (stage != o.stage) return (true, false);
        }
        if (LibSendlingIds.isSendling(o.tokenId)) {
            (bool ok, uint8 stage) = LibFrOffers.stageOf(o.tokenId);
            if (ok && stage == LibFrOffers.STAGE_OPENING) return (true, false); // a box being opened is never sold
        }
        return LibFrOffers.conditionMet(o);
    }

    /// @notice Hero `heroId`'s worn gear as an offer condition's `gearHash`.
    function offersGearHash(uint256 heroId) external view returns (bytes32) {
        return LibFrOffers.gearHashOf(heroId);
    }

    /// @notice Sendling `sendlingId`'s outfit as an offer condition's `outfitHash`: what travels with it (its own
    ///         pieces and Season items, never a borrowed copy; `readable` false without a
    ///         wardrobe that answers).
    function offersOutfitHash(uint256 sendlingId) external view returns (bool readable, bytes32 hash) {
        return LibFrOffers.outfitHashOf(sendlingId);
    }

    /// @notice Sendling `sendlingId`'s pocket as an offer condition's `pocketHash` (`readable` false without the
    ///         sendlingPocket module); an empty pocket has a hash too, so a bid can ask for one.
    function offersPocketHash(uint256 sendlingId) external view returns (bool readable, bytes32 hash) {
        return LibFrOffers.pocketHashOf(sendlingId);
    }

    function offersConfig() external view returns (OffersConfigView memory c) {
        LibFrOffers.Storage storage st = LibFrOffers.s();
        c.escrow = LibFrOffers.escrow();
        c.feeBps = LibFrBazaar.s().feeBps;
        c.maxLife = LibFrOffers.MAX_LIFE;
        c.maxOpenPerBidder = LibFrOffers.MAX_OPEN_PER_BIDDER;
        c.maxBatch = LibFrOffers.MAX_BATCH;
        c.count = st.count;
        c.openCount = st.openCount;
        c.heldSend = st.held[LibLedger.SEND];
        c.heldEth = st.held[LibLedger.ETH];
        c.fills = st.fills;
        c.volumeSend = st.volumeSend;
        c.volumeEth = st.volumeEth;
        c.feesSend = st.feesSend;
        c.feesEth = st.feesEth;
        c.partBuys = st.partBuys;
        c.batchBuys = st.batchBuys;
        c.giftBuys = st.giftBuys;
    }
}
