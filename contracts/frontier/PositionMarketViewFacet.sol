// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {StakePositionView} from "../farms/libraries/LibSendStaking.sol";
import {
    LibFrPositionMarket,
    PositionMarketOrderView,
    PositionMarketConfigView
} from "./libraries/LibFrPositionMarket.sol";

/// @dev The staking read the hall makes, as a self-call.
interface IPositionMarketStakingView {
    function stakePosition(uint256 positionId) external view returns (StakePositionView memory);
}

/**
 * @title PositionMarketViewFacet
 * @notice Reads of the relic exchange for the game: orders with the live
 *         position behind each (lock, boost, pending reward), the open book
 *         page by page, each seller's open orders, a buy quote, and the
 *         settings and totals.
 */
contract PositionMarketViewFacet {
    function positionMarketOrderCount() external view returns (uint256) {
        return LibFrPositionMarket.s().orderCount;
    }

    function positionMarketOpenCount() external view returns (uint256) {
        return LibFrPositionMarket.s().open.length;
    }

    /// @notice Order `orderId` (ids run from 1), with its position read live.
    function positionMarketOrder(uint256 orderId) public view returns (PositionMarketOrderView memory v) {
        LibFrPositionMarket.Order storage o = LibFrPositionMarket.order(orderId);
        v.id = orderId;
        v.status = o.status;
        v.seller = o.seller;
        v.buyer = o.buyer;
        v.positionId = o.positionId;
        v.currency = o.currency;
        v.price = o.price;
        v.feeBps = LibFrPositionMarket.feeBpsOf(o);
        v.fee = (o.price * v.feeBps) / LibFrPositionMarket.BPS;
        v.sellerGets = o.price - v.fee;
        v.listedAt = o.listedAt;
        v.closedAt = o.closedAt;
        try IPositionMarketStakingView(address(this)).stakePosition(o.positionId) returns (StakePositionView memory p) {
            v.position = p;
        } catch {}
    }

    /// @notice Up to `limit` open orders, from position `offset` of the book.
    function positionMarketOpenOrders(uint256 offset, uint256 limit)
        external
        view
        returns (PositionMarketOrderView[] memory page)
    {
        uint256[] storage open = LibFrPositionMarket.s().open;
        uint256 n = open.length;
        if (offset >= n) return page;
        uint256 end = offset + limit < n ? offset + limit : n;
        page = new PositionMarketOrderView[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            page[i - offset] = positionMarketOrder(open[i]);
        }
    }

    /// @notice The open order escrowing position `positionId`, 0 if none.
    function positionMarketOrderOfPosition(uint256 positionId) external view returns (uint256) {
        return LibFrPositionMarket.s().openOrderOf[positionId];
    }

    /// @notice Ids of `seller`'s open orders (scans the open book).
    function positionMarketOrdersOf(address seller) external view returns (uint256[] memory ids) {
        LibFrPositionMarket.Storage storage st = LibFrPositionMarket.s();
        uint256 n = st.open.length;
        uint256[] memory buf = new uint256[](n);
        uint256 k;
        for (uint256 i; i < n; ++i) {
            uint256 id = st.open[i];
            if (st.orders[id].seller == seller) buf[k++] = id;
        }
        ids = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            ids[i] = buf[i];
        }
    }

    /// @notice What buying `orderId` now costs and pays out.
    function positionMarketQuote(uint256 orderId)
        external
        view
        returns (uint256 currency, uint256 price, uint256 fee, uint256 sellerGets)
    {
        LibFrPositionMarket.Order storage o = LibFrPositionMarket.openOrder(orderId);
        currency = o.currency;
        price = o.price;
        fee = (price * LibFrPositionMarket.feeBpsOf(o)) / LibFrPositionMarket.BPS;
        sellerGets = price - fee;
    }

    function positionMarketConfig() external view returns (PositionMarketConfigView memory c) {
        LibFrPositionMarket.Storage storage st = LibFrPositionMarket.s();
        c.feeBps = st.feeBps;
        c.maxFeeBps = LibFrPositionMarket.MAX_FEE_BPS;
        c.maxPrice = LibFrPositionMarket.MAX_PRICE;
        c.escrow = LibFrPositionMarket.escrow();
        c.treasury = LibGuard.treasury();
        c.orderCount = st.orderCount;
        c.openCount = st.open.length;
        c.sales = st.sales;
        c.volumeSend = st.volumeSend;
        c.volumeEth = st.volumeEth;
        c.feesSend = st.feesSend;
        c.feesEth = st.feesEth;
        c.rewardsToSellers = st.rewardsToSellers;
    }
}
