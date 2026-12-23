// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendStaking} from "../farms/libraries/LibSendStaking.sol";
import {
    LibFrPositionMarket,
    IPositionMarketEvents,
    PositionMarketStatus,
    PositionMarketBadCurrency,
    PositionMarketNotHolder,
    PositionMarketNotSeller,
    PositionMarketPriceAboveMax,
    PositionMarketOwnOrder,
    PositionMarketFeeTooHigh,
    PositionMarketZeroAddress,
    PositionMarketNothingToSweep
} from "./libraries/LibFrPositionMarket.sol";

/// @dev The one staking call the exchange makes as a self-call.
interface IPositionMarketStaking {
    function stakeSync(uint256 positionId) external returns (bool changed);
}

/**
 * @title PositionMarketFacet
 * @notice The relic exchange: sell a locked veSEND staking position before
 *         its lock ends, or buy one. The seller escrows the position at a
 *         price in SEND or ETH; the buyer pays it from the ledger (ETH sent
 *         with the call is credited first) and gets the position at once. A
 *         fee (1% to start, at most 2.5%) goes to the treasury; the rest to
 *         the seller, with the reward the position earned up to the sale.
 * @dev    See LibFrPositionMarket for how votes and rewards move. The fee an
 *         order pays is fixed when it is listed: the owner can lower it for
 *         standing orders but never raise it on them.
 */
contract PositionMarketFacet is Guarded, IPositionMarketEvents {
    bytes32 private constant MODULE = LibFrPositionMarket.MODULE;

    // ------------------------------------------------------------------
    // sellers
    // ------------------------------------------------------------------

    /// @notice Escrows staking position `positionId` (yours on the ledger)
    ///         and lists it at `price` of `currency` (1 = ETH, 2 = SEND).
    ///         Your voting record of it is dropped at once.
    function positionMarketList(uint256 positionId, uint256 currency, uint256 price)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 orderId)
    {
        if (!LibLedger.isCurrency(currency)) revert PositionMarketBadCurrency(currency);
        LibFrPositionMarket.checkPrice(price);
        uint256 lid = LibSendStaking.ledgerId(positionId);
        if (LibLedger.ownerOf(lid) != msg.sender) revert PositionMarketNotHolder(positionId, msg.sender);

        LibFrPositionMarket.Storage storage st = LibFrPositionMarket.s();
        orderId = ++st.orderCount;
        LibFrPositionMarket.Order storage o = st.orders[orderId];
        o.seller = msg.sender;
        o.listedAt = uint64(block.timestamp);
        o.feeBps = st.feeBps;
        o.status = PositionMarketStatus.Open;
        o.positionId = positionId;
        o.currency = currency;
        o.price = price;
        st.openOrderOf[positionId] = orderId;
        LibFrPositionMarket.addOpen(orderId);

        LibLedger.move(msg.sender, LibFrPositionMarket.escrow(), lid, 1);
        // the seller no longer holds it: drop its voting record now
        IPositionMarketStaking(address(this)).stakeSync(positionId);
        emit PositionMarketListed(orderId, msg.sender, positionId, currency, price, o.feeBps);
    }

    /// @notice Takes an unsold listing back; the position returns to you,
    ///         recorded for your votes again. Works while paused.
    function positionMarketCancel(uint256 orderId) external nonReentrant(MODULE) {
        LibFrPositionMarket.Order storage o = LibFrPositionMarket.openOrder(orderId);
        if (msg.sender != o.seller) revert PositionMarketNotSeller(orderId, msg.sender);
        _close(o, orderId, PositionMarketStatus.Cancelled, address(0));
        LibFrPositionMarket.handOver(o.positionId, msg.sender, address(0));
        emit PositionMarketCancelled(orderId, msg.sender);
    }

    /// @notice Changes an open listing's price (same currency). Works while paused.
    function positionMarketUpdatePrice(uint256 orderId, uint256 newPrice) external nonReentrant(MODULE) {
        LibFrPositionMarket.Order storage o = LibFrPositionMarket.openOrder(orderId);
        if (msg.sender != o.seller) revert PositionMarketNotSeller(orderId, msg.sender);
        LibFrPositionMarket.checkPrice(newPrice);
        emit PositionMarketPriceUpdated(orderId, o.price, newPrice);
        o.price = newPrice;
    }

    // ------------------------------------------------------------------
    // buyers
    // ------------------------------------------------------------------

    /// @notice Buys order `orderId` for its price, paid from your ledger
    ///         SEND or ETH (ETH sent with the call is credited first). The
    ///         call fails if the price is above `maxPrice`, so a seller's
    ///         reprice can never charge you more than you saw.
    /// @return rewardToSeller the position's unclaimed reward, paid to the seller
    function positionMarketBuy(uint256 orderId, uint256 maxPrice)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 rewardToSeller)
    {
        LibLedger.wrapValue();
        LibFrPositionMarket.Order storage o = LibFrPositionMarket.openOrder(orderId);
        address seller = o.seller;
        if (msg.sender == seller) revert PositionMarketOwnOrder(orderId);
        uint256 price = o.price;
        if (price > maxPrice) revert PositionMarketPriceAboveMax(price, maxPrice);
        uint256 fee = (price * LibFrPositionMarket.feeBpsOf(o)) / LibFrPositionMarket.BPS;
        uint256 currency = o.currency;

        _close(o, orderId, PositionMarketStatus.Sold, msg.sender);
        LibFrPositionMarket.Storage storage st = LibFrPositionMarket.s();
        st.sales += 1;
        if (currency == LibLedger.SEND) {
            st.volumeSend += price;
            st.feesSend += fee;
        } else {
            st.volumeEth += price;
            st.feesEth += fee;
        }

        if (fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), currency, fee);
        LibLedger.move(msg.sender, seller, currency, price - fee);
        rewardToSeller = LibFrPositionMarket.handOver(o.positionId, msg.sender, seller);
        st.rewardsToSellers += rewardToSeller;
        emit PositionMarketSold(orderId, msg.sender, seller, price, fee, rewardToSeller);
        LibSendPower.earn(msg.sender, LibSendPower.POSITION_MARKET_BUY, LibSendPower.ref1(orderId));
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Sets the sale fee for new listings (at most 2.5%). Standing
    ///         listings pay the lower of this and their own.
    function positionMarketSetFee(uint256 feeBps) external onlyOwner {
        if (feeBps > LibFrPositionMarket.MAX_FEE_BPS) {
            revert PositionMarketFeeTooHigh(feeBps, LibFrPositionMarket.MAX_FEE_BPS);
        }
        LibFrPositionMarket.Storage storage st = LibFrPositionMarket.s();
        emit PositionMarketFeeSet(st.feeBps, feeBps);
        st.feeBps = uint16(feeBps);
    }

    /// @notice Sends what reached the escrow outside the order book (a plain
    ///         ledger transfer) to `to`: a position with no open order, or
    ///         any SEND or ETH (the exchange never keeps either there). A
    ///         listed position can never be swept.
    function positionMarketSweepStranded(uint256 id, address to)
        external
        onlyOwner
        nonReentrant(MODULE)
        returns (uint256 amount)
    {
        if (to == address(0)) revert PositionMarketZeroAddress();
        address esc = LibFrPositionMarket.escrow();
        amount = LibLedger.balanceOf(esc, id);
        if (amount == 0) revert PositionMarketNothingToSweep(id);
        if (LibLedger.kindOf(id) == LibLedger.KIND_STAKE) {
            uint256 positionId = LibLedger.subOf(id);
            if (LibFrPositionMarket.s().openOrderOf[positionId] != 0) revert PositionMarketNothingToSweep(id);
            LibFrPositionMarket.handOver(positionId, to, address(0));
        } else {
            LibLedger.move(esc, to, id, amount);
        }
        emit PositionMarketSwept(id, amount, to);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _close(LibFrPositionMarket.Order storage o, uint256 orderId, PositionMarketStatus status, address buyer)
        private
    {
        o.status = status;
        o.buyer = buyer;
        o.closedAt = uint64(block.timestamp);
        delete LibFrPositionMarket.s().openOrderOf[o.positionId];
        LibFrPositionMarket.removeOpen(orderId);
    }
}
