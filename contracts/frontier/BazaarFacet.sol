// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendNftCollection} from "../farms/libraries/LibSendNftCollection.sol";
import {
    LibFrBazaar,
    IBazaarEvents,
    BazaarStatus,
    BazaarQuoteView,
    BazaarBadCurrency,
    BazaarNotSellable,
    BazaarNotHolder,
    BazaarBadAmount,
    BazaarTooFew,
    BazaarNotSeller,
    BazaarPriceAboveMax,
    BazaarOwnListing,
    BazaarFeeTooHigh,
    BazaarZeroAddress,
    BazaarNothingToSweep
} from "./libraries/LibFrBazaar.sol";

/**
 * @title BazaarFacet
 * @notice The NFT bazaar: list any item at a fixed price in SEND or ETH: a
 *         hero, a gear piece or a drop NFT alone, or a lot of a stackable
 *         item, treasure or season item; a buyer pays it from the ledger (ETH
 *         sent with the call is credited first) and gets the whole lot at
 *         once. A platform fee (1% to start, at most 5%) comes out of the
 *         price: the buyer's referrer gets the referral registry's share of it
 *         when it qualifies, and the treasury the rest.
 * @dev    See LibFrBazaar for the referral read. The fee a listing pays is
 *         fixed when it is listed: the owner can lower it for standing
 *         listings but never raise it on them. Pause stops listing and
 *         buying; cancelling and repricing always work.
 */
contract BazaarFacet is Guarded, IBazaarEvents {
    bytes32 private constant MODULE = LibFrBazaar.MODULE;

    // ------------------------------------------------------------------
    // sellers
    // ------------------------------------------------------------------

    /// @notice Escrows one item you hold and lists it at `price` of `currency`
    ///         (1 = ETH, 2 = SEND): a hero, gear piece or drop NFT, or a lot of
    ///         one stackable item, treasure or season item.
    function bazaarList(uint256 tokenId, uint256 currency, uint256 price)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 listingId)
    {
        return _list(tokenId, 1, currency, price);
    }

    /// @notice Escrows `amount` of `tokenId` and lists them as one lot at
    ///         `price` of `currency` (1 = ETH, 2 = SEND) for the whole lot: a
    ///         stackable item, treasure or season item (a unique item takes
    ///         amount 1). A buyer takes the whole lot.
    function bazaarListLot(uint256 tokenId, uint256 amount, uint256 currency, uint256 price)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 listingId)
    {
        return _list(tokenId, amount, currency, price);
    }

    /// @notice Takes an unsold listing back, the whole lot. Works while paused.
    function bazaarCancel(uint256 listingId) external nonReentrant(MODULE) {
        LibFrBazaar.Listing storage l = LibFrBazaar.openListing(listingId);
        if (msg.sender != l.seller) revert BazaarNotSeller(listingId, msg.sender);
        uint256 amount = _close(l, listingId, BazaarStatus.Cancelled, address(0));
        LibLedger.move(LibFrBazaar.escrow(), msg.sender, l.tokenId, amount);
        emit BazaarCancelled(listingId, msg.sender);
    }

    /// @notice Changes an open listing's price (same currency). Works while paused.
    function bazaarUpdatePrice(uint256 listingId, uint256 newPrice) external nonReentrant(MODULE) {
        LibFrBazaar.Listing storage l = LibFrBazaar.openListing(listingId);
        if (msg.sender != l.seller) revert BazaarNotSeller(listingId, msg.sender);
        LibFrBazaar.checkPrice(newPrice);
        emit BazaarPriceUpdated(listingId, l.price, newPrice);
        l.price = newPrice;
    }

    // ------------------------------------------------------------------
    // buyers
    // ------------------------------------------------------------------

    /// @notice Buys listing `listingId` (the whole lot) for its price, paid
    ///         from your ledger SEND or ETH (ETH sent with the call is credited
    ///         first). Fails if the price is above `maxPrice`.
    /// @return referralCut what your referrer got out of the fee
    function bazaarBuy(uint256 listingId, uint256 maxPrice)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 referralCut)
    {
        LibLedger.wrapValue();
        LibFrBazaar.Listing storage l = LibFrBazaar.openListing(listingId);
        address seller = l.seller;
        if (msg.sender == seller) revert BazaarOwnListing(listingId);
        if (l.price > maxPrice) revert BazaarPriceAboveMax(l.price, maxPrice);
        BazaarQuoteView memory q = LibFrBazaar.quote(l, msg.sender);
        referralCut = q.referralCut;

        uint256 amount = _close(l, listingId, BazaarStatus.Sold, msg.sender);
        l.referrer = q.referrer;
        l.referralCut = referralCut;
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        st.sales += 1;
        if (q.currency == LibLedger.SEND) {
            st.volumeSend += q.price;
            st.feesSend += q.fee;
            st.referralSend += referralCut;
        } else {
            st.volumeEth += q.price;
            st.feesEth += q.fee;
            st.referralEth += referralCut;
        }

        if (referralCut != 0) LibLedger.move(msg.sender, q.referrer, q.currency, referralCut);
        if (q.toTreasury != 0) LibLedger.move(msg.sender, LibGuard.treasury(), q.currency, q.toTreasury);
        LibLedger.move(msg.sender, seller, q.currency, q.sellerGets);
        LibLedger.move(LibFrBazaar.escrow(), msg.sender, l.tokenId, amount);
        emit BazaarSold(listingId, msg.sender, seller, q.price, q.fee, q.referrer, referralCut);
        LibSendPower.earn(msg.sender, LibSendPower.BAZAAR_BUY, LibSendPower.ref1(listingId));
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Sets the platform fee for new listings (at most 5%). Standing
    ///         listings pay the lower of this and their own.
    function bazaarSetFee(uint256 feeBps) external onlyOwner {
        if (feeBps > LibFrBazaar.MAX_FEE_BPS) revert BazaarFeeTooHigh(feeBps, LibFrBazaar.MAX_FEE_BPS);
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        emit BazaarFeeSet(st.feeBps, feeBps);
        st.feeBps = uint16(feeBps);
    }

    /// @notice Sends what reached the escrow outside the listings (a plain
    ///         ledger transfer) to `to`: a unique item with no open listing,
    ///         what the escrow holds of a stackable id beyond its open lots, or
    ///         any SEND, ETH or other id. A listed item can never be swept.
    function bazaarSweepStranded(uint256 id, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert BazaarZeroAddress();
        address esc = LibFrBazaar.escrow();
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        amount = LibLedger.balanceOf(esc, id) - st.escrowed[id];
        if (amount == 0 || st.openListingOf[id] != 0) revert BazaarNothingToSweep(id);
        LibLedger.move(esc, to, id, amount);
        emit BazaarSwept(id, amount, to);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev Checks and escrows a listing of `amount` of `tokenId`: a unique item alone (the single-listing rule
    ///      by `openListingOf`), a stackable one as a lot counted in `escrowed`.
    function _list(uint256 tokenId, uint256 amount, uint256 currency, uint256 price) private returns (uint256 listingId) {
        if (!LibLedger.isCurrency(currency)) revert BazaarBadCurrency(currency);
        LibFrBazaar.checkPrice(price);
        if (!LibFrBazaar.sellable(tokenId)) revert BazaarNotSellable(tokenId);
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        bool lot = LibFrBazaar.isLotKind(LibLedger.kindOf(tokenId));
        if (lot) {
            if (amount == 0) revert BazaarBadAmount(tokenId, amount);
            uint256 held = LibLedger.balanceOf(msg.sender, tokenId);
            if (held == 0) revert BazaarNotHolder(tokenId, msg.sender);
            if (held < amount) revert BazaarTooFew(tokenId, held, amount);
        } else {
            if (amount != 1) revert BazaarBadAmount(tokenId, amount);
            if (LibLedger.ownerOf(tokenId) != msg.sender) revert BazaarNotHolder(tokenId, msg.sender);
            LibSendNftCollection.enforceIdleIfHero(tokenId);
        }

        listingId = ++st.listingCount;
        LibFrBazaar.Listing storage l = st.listings[listingId];
        l.seller = msg.sender;
        l.listedAt = uint64(block.timestamp);
        l.feeBps = st.feeBps;
        l.status = BazaarStatus.Open;
        l.tokenId = tokenId;
        l.currency = currency;
        l.price = price;
        if (lot) {
            l.amount = amount;
            st.escrowed[tokenId] += amount;
        } else {
            st.openListingOf[tokenId] = listingId;
        }
        LibFrBazaar.addOpen(listingId);

        LibLedger.move(msg.sender, LibFrBazaar.escrow(), tokenId, amount);
        emit BazaarListed(listingId, msg.sender, tokenId, currency, price, l.feeBps);
        if (lot) emit BazaarLotListed(listingId, tokenId, amount);
    }

    /// @return amount how many of its item the listing held (a lot's amount, else 1)
    function _close(LibFrBazaar.Listing storage l, uint256 listingId, BazaarStatus status, address buyer) private returns (uint256 amount) {
        l.status = status;
        l.buyer = buyer;
        l.closedAt = uint64(block.timestamp);
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        amount = l.amount;
        if (amount == 0) {
            amount = 1;
            delete st.openListingOf[l.tokenId];
        } else {
            st.escrowed[l.tokenId] -= amount;
        }
        LibFrBazaar.removeOpen(listingId);
    }
}
