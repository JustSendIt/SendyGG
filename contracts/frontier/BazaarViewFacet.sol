// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrBazaar,
    BazaarListingView,
    BazaarQuoteView,
    BazaarConfigView
} from "./libraries/LibFrBazaar.sol";

/**
 * @title BazaarViewFacet
 * @notice Reads of the NFT bazaar for the game: listings, the open stalls
 *         page by page (all of them, one kind's, or one item's lots), each
 *         seller's open listings, what a buy would pay to whom (seller, the
 *         buyer's referrer, the treasury), and the settings and totals.
 */
contract BazaarViewFacet {
    /// @dev The most open stalls one filtered page looks at: a page may come back short, and `next` says where
    ///      to go on.
    uint256 private constant SCAN_MAX = 1_000;

    function bazaarListingCount() external view returns (uint256) {
        return LibFrBazaar.s().listingCount;
    }

    function bazaarOpenCount() external view returns (uint256) {
        return LibFrBazaar.s().open.length;
    }

    /// @notice Listing `listingId` (ids run from 1).
    function bazaarListing(uint256 listingId) public view returns (BazaarListingView memory v) {
        LibFrBazaar.Listing storage l = LibFrBazaar.listing(listingId);
        v.id = listingId;
        v.status = l.status;
        v.seller = l.seller;
        v.buyer = l.buyer;
        v.tokenId = l.tokenId;
        v.kind = LibLedger.kindOf(l.tokenId);
        v.currency = l.currency;
        v.price = l.price;
        v.feeBps = LibFrBazaar.feeBpsOf(l);
        v.listedAt = l.listedAt;
        v.closedAt = l.closedAt;
        v.referrer = l.referrer;
        v.referralCut = l.referralCut;
        v.amount = LibFrBazaar.amountOf(l);
    }

    /// @notice Up to `limit` open listings, from position `offset` of the stalls.
    function bazaarOpenListings(uint256 offset, uint256 limit) external view returns (BazaarListingView[] memory page) {
        uint256[] storage open = LibFrBazaar.s().open;
        uint256 n = open.length;
        if (offset >= n) return page;
        uint256 end = offset + limit < n ? offset + limit : n;
        page = new BazaarListingView[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = bazaarListing(open[i]);
        }
    }

    /// @notice Up to `limit` open listings of ledger kind `kind` (3 heroes, 4 items, 5 gear, 6 drops,
    ///         8 treasures, 9 season items), looking at the stalls from position `offset`, at most 1,000 of
    ///         them a call. Go on from `next`; the stalls are done when `next` is bazaarOpenCount().
    function bazaarOpenListingsOfKind(uint8 kind, uint256 offset, uint256 limit)
        external
        view
        returns (BazaarListingView[] memory page, uint256 next)
    {
        return _scan(true, kind, offset, limit);
    }

    /// @notice Up to `limit` open listings of ledger id `tokenId` (a unique item's one stall, or every lot of
    ///         a stackable item, treasure or season item), looking at the stalls from position `offset`, at
    ///         most 1,000 of them a call. Go on from `next`, as bazaarOpenListingsOfKind.
    function bazaarOpenListingsOfToken(uint256 tokenId, uint256 offset, uint256 limit)
        external
        view
        returns (BazaarListingView[] memory page, uint256 next)
    {
        return _scan(false, tokenId, offset, limit);
    }

    /// @notice The open listing of unique item `tokenId`, 0 if none. A stackable id may have many lots at once:
    ///         bazaarOpenListingsOfToken lists them.
    function bazaarListingOfToken(uint256 tokenId) external view returns (uint256) {
        return LibFrBazaar.s().openListingOf[tokenId];
    }

    /// @notice How many of stackable id `id` the escrow holds for open lots (the sweep never touches them).
    function bazaarEscrowed(uint256 id) external view returns (uint256) {
        return LibFrBazaar.s().escrowed[id];
    }

    /// @notice Ids of `seller`'s open listings (scans the open stalls).
    function bazaarListingsOf(address seller) external view returns (uint256[] memory ids) {
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        uint256 n = st.open.length;
        uint256[] memory buf = new uint256[](n);
        uint256 k;
        for (uint256 i; i < n; ++i) {
            uint256 id = st.open[i];
            if (st.listings[id].seller == seller) buf[k++] = id;
        }
        ids = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            ids[i] = buf[i];
        }
    }

    /// @dev Open listings from `offset` whose kind (`byKind`) or ledger id equals `key`: at most `limit` of
    ///      them, looking at most SCAN_MAX stalls.
    function _scan(bool byKind, uint256 key, uint256 offset, uint256 limit) private view returns (BazaarListingView[] memory page, uint256 next) {
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        uint256[] storage open = st.open;
        uint256 n = open.length;
        if (offset >= n) return (page, n);
        uint256 end = n - offset > SCAN_MAX ? offset + SCAN_MAX : n;
        uint256[] memory hits = new uint256[](limit < end - offset ? limit : end - offset);
        uint256 k;
        next = offset;
        while (next < end && k < hits.length) {
            uint256 id = open[next++];
            uint256 tokenId = st.listings[id].tokenId;
            if (byKind ? LibLedger.kindOf(tokenId) == key : tokenId == key) hits[k++] = id;
        }
        page = new BazaarListingView[](k);
        for (uint256 i; i < k; ++i) page[i] = bazaarListing(hits[i]);
    }

    /// @notice How `buyer` buying `listingId` now would split the price.
    function bazaarQuote(uint256 listingId, address buyer) external view returns (BazaarQuoteView memory) {
        return LibFrBazaar.quote(LibFrBazaar.openListing(listingId), buyer);
    }

    function bazaarConfig() external view returns (BazaarConfigView memory c) {
        LibFrBazaar.Storage storage st = LibFrBazaar.s();
        c.feeBps = st.feeBps;
        c.maxFeeBps = LibFrBazaar.MAX_FEE_BPS;
        c.maxPrice = LibFrBazaar.MAX_PRICE;
        c.escrow = LibFrBazaar.escrow();
        c.treasury = LibGuard.treasury();
        c.listingCount = st.listingCount;
        c.openCount = st.open.length;
        c.sales = st.sales;
        c.volumeSend = st.volumeSend;
        c.volumeEth = st.volumeEth;
        c.feesSend = st.feesSend;
        c.feesEth = st.feesEth;
        c.referralSend = st.referralSend;
        c.referralEth = st.referralEth;
    }
}
