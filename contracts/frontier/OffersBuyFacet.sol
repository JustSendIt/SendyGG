// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {
    LibFrBazaar,
    IBazaarEvents,
    BazaarStatus,
    BazaarQuoteView,
    BazaarPriceAboveMax,
    BazaarOwnListing
} from "./libraries/LibFrBazaar.sol";
import "./libraries/LibFrOffers.sol";

/**
 * @title OffersBuyFacet
 * @notice Buying conveniences on the Bazaar's own listings (contracts/frontier/OFFERS.md), with no change to any
 *         Bazaar facet:
 *         - `offersBuyPart`: part of a lot. The rest stays listed, its amount and total price cut pro rata, so the
 *           Bazaar's own buy, cancel, reprice and views go on with the rest exactly as with a lot listed that way;
 *         - `offersBuyMany`: several listings in one call, each exactly a `bazaarBuy`, all or none;
 *         - `offersBuyFor`: a listing bought for another Send ID, delivered to its wallet; the change stays with
 *           the payer.
 *         Each pays what `bazaarBuy` pays (the listing's fee, the payer's referrer its share, the treasury the
 *         rest, the seller the remainder) and records the sale in the Bazaar's books as `bazaarBuy` does.
 * @dev    These write the Bazaar's listing records through LibFrBazaar inside the Bazaar's own lock key (as
 *         restaking and the relic exchange do with staking's) and respect both pauses: this module's and the
 *         Bazaar's. Money is signed by a wallet (`walletActor`).
 */
contract OffersBuyFacet is Guarded, IOffersEvents, IBazaarEvents {
    bytes32 private constant MODULE = LibFrOffers.MODULE;
    bytes32 private constant BAZAAR = LibFrBazaar.MODULE;

    /// @notice Buys `amount` of Bazaar lot `listingId` (all of it, or part) for the lot's price cut pro rata
    ///         (the rest keeps its exact share rounded down, so the buyer pays the pro-rata cost rounded up), paid
    ///         from the calling wallet's ledger (ETH sent with the call is credited first). Fails if the cost per
    ///         unit, rounded up, is above `maxUnitPrice`, or if the part left would cost nothing. Earns Send Power
    ///         once per listing (`game.offers.buy`).
    /// @return cost what the buyer paid
    function offersBuyPart(uint256 listingId, uint256 amount, uint256 maxUnitPrice)
        external
        payable
        whenNotPaused(MODULE)
        whenNotPaused(BAZAAR)
        nonReentrant(MODULE)
        nonReentrant(BAZAAR)
        returns (uint256 cost)
    {
        LibLedger.wrapValue();
        LibRhAccounts.walletActor(); // a Send ID buys; the Bazaar's books are by wallet
        LibFrBazaar.Listing storage l = LibFrBazaar.openListing(listingId);
        if (msg.sender == l.seller) revert BazaarOwnListing(listingId);
        OffersPartQuoteView memory q = LibFrOffers.partQuote(listingId, l, amount, msg.sender);
        if (q.unitPrice > maxUnitPrice) revert OffersUnitPriceAboveMax(q.unitPrice, maxUnitPrice);
        cost = q.cost;
        LibFrOffers.s().partBuys += 1;
        if (q.restAmount == 0) _buyWhole(listingId, l, msg.sender);
        else _buyPart(listingId, l, amount, q);
        LibSendPower.earn(msg.sender, LibSendPower.OFFERS_BUY, LibSendPower.ref1(listingId));
    }

    /// @notice Buys every listing in `listingIds` (at most 10), each exactly as `bazaarBuy` would at no more than
    ///         its `maxPrices` entry: the whole lot or the unique item, to the calling wallet. All or none. Earns
    ///         Send Power once (`game.offers.buy`).
    function offersBuyMany(uint256[] calldata listingIds, uint256[] calldata maxPrices)
        external
        payable
        whenNotPaused(MODULE)
        whenNotPaused(BAZAAR)
        nonReentrant(MODULE)
        nonReentrant(BAZAAR)
    {
        LibLedger.wrapValue();
        uint256 buyer = LibRhAccounts.walletActor();
        uint256 n = listingIds.length;
        if (n == 0 || n != maxPrices.length) revert OffersLengthMismatch();
        if (n > LibFrOffers.MAX_BATCH) revert OffersBatchTooLarge(n, LibFrOffers.MAX_BATCH);
        for (uint256 i; i < n; ++i) {
            LibFrBazaar.Listing storage l = LibFrBazaar.openListing(listingIds[i]);
            if (l.price > maxPrices[i]) revert BazaarPriceAboveMax(l.price, maxPrices[i]);
            _buyWhole(listingIds[i], l, msg.sender);
            _closeMoot(buyer, l.tokenId);
        }
        LibFrOffers.s().batchBuys += 1;
        LibSendPower.earn(msg.sender, LibSendPower.OFFERS_BUY, LibSendPower.ref1(listingIds[0]));
    }

    /// @notice Buys Bazaar listing `listingId` (as `bazaarBuy` would, at no more than `maxPrice`) for Send ID
    ///         `toAccount`: the item goes to its primary wallet; the calling wallet pays, and any change (ETH sent
    ///         with the call beyond the price) stays in the caller's ledger. Earns Send Power once per listing
    ///         (`game.offers.buy`).
    function offersBuyFor(uint256 listingId, uint256 maxPrice, uint256 toAccount)
        external
        payable
        whenNotPaused(MODULE)
        whenNotPaused(BAZAAR)
        nonReentrant(MODULE)
        nonReentrant(BAZAAR)
        returns (address to)
    {
        LibLedger.wrapValue();
        LibRhAccounts.walletActor();
        LibRhAccounts.requireExists(toAccount);
        to = LibRhAccounts.s().accounts[toAccount].primary;
        if (to == address(0)) revert OffersNoWallet(toAccount);
        LibFrBazaar.Listing storage l = LibFrBazaar.openListing(listingId);
        if (l.price > maxPrice) revert BazaarPriceAboveMax(l.price, maxPrice);
        _buyWhole(listingId, l, to);
        _closeMoot(toAccount, l.tokenId);
        LibFrOffers.s().giftBuys += 1;
        emit OffersBoughtFor(listingId, msg.sender, toAccount, to);
        LibSendPower.earn(msg.sender, LibSendPower.OFFERS_BUY, LibSendPower.ref1(listingId));
    }

    // ------------------------------------------------------------------
    // internals: the Bazaar's own sale, written through LibFrBazaar
    // ------------------------------------------------------------------

    /// @dev `bazaarBuy` exactly, paid by the calling wallet and delivered to `to`: the listing closed as sold
    ///      (to the payer), its sale in the Bazaar's totals, the fee, the cut and the seller paid, the item last.
    function _buyWhole(uint256 listingId, LibFrBazaar.Listing storage l, address to) private {
        address seller = l.seller;
        if (msg.sender == seller) revert BazaarOwnListing(listingId);
        BazaarQuoteView memory q = LibFrBazaar.quote(l, msg.sender);

        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        l.status = BazaarStatus.Sold;
        l.buyer = msg.sender;
        l.closedAt = uint64(block.timestamp);
        uint256 amount = l.amount;
        if (amount == 0) {
            amount = 1;
            delete st.openListingOf[l.tokenId];
        } else {
            st.escrowed[l.tokenId] -= amount;
        }
        LibFrBazaar.removeOpen(listingId);
        l.referrer = q.referrer;
        l.referralCut = q.referralCut;
        _book(q.currency, q.price, q.fee, q.referralCut);

        _pay(q.currency, q.referrer, q.referralCut, q.toTreasury, seller, q.sellerGets);
        LibLedger.move(LibFrBazaar.escrow(), to, l.tokenId, amount);
        emit BazaarSold(listingId, msg.sender, seller, q.price, q.fee, q.referrer, q.referralCut);
    }

    /// @dev Part of a lot: the rest stays open with its amount and price cut, the escrowed count with it.
    function _buyPart(uint256 listingId, LibFrBazaar.Listing storage l, uint256 amount, OffersPartQuoteView memory q) private {
        address seller = l.seller;
        uint256 oldPrice = l.price;
        uint256 currency = l.currency;
        l.amount = q.restAmount;
        l.price = q.restPrice;
        LibFrBazaar.s().escrowed[l.tokenId] -= amount;
        _book(currency, q.cost, q.fee, q.referralCut);

        _pay(currency, q.referrer, q.referralCut, q.toTreasury, seller, q.sellerGets);
        LibLedger.move(LibFrBazaar.escrow(), msg.sender, l.tokenId, amount);
        emit BazaarPriceUpdated(listingId, oldPrice, q.restPrice);
        emit OffersPartBought(listingId, msg.sender, seller, amount, q);
    }

    /// @dev The sale in the Bazaar's totals, as `bazaarBuy` books it.
    function _book(uint256 currency, uint256 price, uint256 fee, uint256 cut) private {
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        st.sales += 1;
        if (currency == LibLedger.SEND) {
            st.volumeSend += price;
            st.feesSend += fee;
            st.referralSend += cut;
        } else {
            st.volumeEth += price;
            st.feesEth += fee;
            st.referralEth += cut;
        }
    }

    function _pay(uint256 currency, address referrer, uint256 cut, uint256 toTreasury, address seller, uint256 sellerGets) private {
        if (cut != 0) LibLedger.move(msg.sender, referrer, currency, cut);
        if (toTreasury != 0) LibLedger.move(msg.sender, LibGuard.treasury(), currency, toTreasury);
        LibLedger.move(msg.sender, seller, currency, sellerGets);
    }

    /// @dev Once `account` holds unique item `tokenId`, its own live offer on it is moot: refunded to its wallet.
    function _closeMoot(uint256 account, uint256 tokenId) private {
        if (!LibLedger.isUnique(tokenId)) return;
        uint256 id = LibFrOffers.s().liveItem[account][tokenId];
        if (id != 0) LibFrOffers.close(id, OFFER_REFUNDED, msg.sender);
    }
}
