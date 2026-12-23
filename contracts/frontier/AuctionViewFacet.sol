// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrAuction,
    AuctionStatus,
    AuctionView,
    AuctionLotItem,
    AuctionBidView,
    AuctionConfigView,
    AuctionNoSuchAuction
} from "./libraries/LibFrAuction.sol";

/**
 * @title AuctionViewFacet
 * @notice Read side of the auction house for the game: auctions with their
 *         live price, the price at any moment (to draw the falling curve),
 *         each lot's items and buyers, a buyer's payments and rebate, open
 *         lots, the escrow books and the constants.
 */
contract AuctionViewFacet {
    /// @notice Auctions ever put up; ids run from 1 to this.
    function auctionCount() external view returns (uint256) {
        return LibFrAuction.s().count;
    }

    /// @notice One auction with its live price (id 0 when there is none).
    function auctionGet(uint256 auctionId) external view returns (AuctionView memory) {
        return LibFrAuction.toView(auctionId);
    }

    /// @notice The price `auctionId` asks at unix time `t`.
    function auctionPriceAt(uint256 auctionId, uint256 t) external view returns (uint256) {
        return LibFrAuction.priceAt(LibFrAuction.auction(auctionId), t);
    }

    /// @notice Every item of the lot, with its buyer (0 while unsold) and price.
    function auctionLot(uint256 auctionId) external view returns (AuctionLotItem[] memory lot) {
        LibFrAuction.Storage storage st = LibFrAuction.s();
        if (st.auctions[auctionId].status == AuctionStatus.NONE) revert AuctionNoSuchAuction(auctionId);
        uint256[] storage items = st.items[auctionId];
        lot = new AuctionLotItem[](items.length);
        for (uint256 i; i < items.length; ++i) {
            uint256 id = items[i];
            lot[i] = AuctionLotItem(id, st.buyerOf[auctionId][id], st.paidFor[auctionId][id]);
        }
    }

    /// @notice A buyer's payments in one auction and what they may claim back now.
    function auctionBidOf(uint256 auctionId, address buyer) external view returns (AuctionBidView memory v) {
        LibFrAuction.Auction storage a = LibFrAuction.auction(auctionId);
        LibFrAuction.Bid storage b = LibFrAuction.s().bids[auctionId][buyer];
        v.paid = b.paid;
        v.count = b.count;
        v.rebated = b.rebated;
        v.rebateNow = LibFrAuction.rebateOf(a, b);
    }

    /// @notice Ids of the live lots, oldest first.
    function auctionOpen() external view returns (uint256[] memory ids) {
        LibFrAuction.Storage storage st = LibFrAuction.s();
        uint256 n;
        for (uint256 i = 1; i <= st.count; ++i) {
            if (st.auctions[i].status == AuctionStatus.LIVE) ++n;
        }
        ids = new uint256[](n);
        n = 0;
        for (uint256 i = 1; i <= st.count; ++i) {
            if (st.auctions[i].status == AuctionStatus.LIVE) ids[n++] = i;
        }
    }

    /// @notice Every auction `seller` has put up.
    function auctionsOfSeller(address seller) external view returns (uint256[] memory) {
        return LibFrAuction.s().bySeller[seller];
    }

    /// @notice Every auction `buyer` has bought in.
    function auctionsOfBuyer(address buyer) external view returns (uint256[] memory) {
        return LibFrAuction.s().byBuyer[buyer];
    }

    /// @notice The live auction an item waits in, 0 when it is in none.
    function auctionOfItem(uint256 itemId) external view returns (uint256) {
        return LibFrAuction.s().lotOf[itemId];
    }

    /// @notice SEND or ETH the escrow owes out (rebates and unsettled
    ///         payments), next to what it holds.
    function auctionHeld(uint256 currency) external view returns (uint256 owed, uint256 escrowBalance) {
        owed = LibFrAuction.s().held[currency];
        escrowBalance = LibLedger.balanceOf(LibFrAuction.escrow(), currency);
    }

    function auctionConfig() external view returns (AuctionConfigView memory c) {
        c.feeBps = LibFrAuction.s().feeBps;
        c.maxFeeBps = LibFrAuction.MAX_FEE_BPS;
        c.defaultFeeBps = LibFrAuction.DEFAULT_FEE_BPS;
        c.maxLot = LibFrAuction.MAX_LOT;
        c.minDecay = LibFrAuction.MIN_DECAY;
        c.maxDecay = LibFrAuction.MAX_DECAY;
        c.maxStartDelay = LibFrAuction.MAX_START_DELAY;
        c.minStartPriceSend = LibFrAuction.MIN_START_PRICE_SEND;
        c.maxStartPriceSend = LibFrAuction.MAX_START_PRICE_SEND;
        c.minStartPriceEth = LibFrAuction.MIN_START_PRICE_ETH;
        c.maxStartPriceEth = LibFrAuction.MAX_START_PRICE_ETH;
        c.escrow = LibFrAuction.escrow();
    }
}
