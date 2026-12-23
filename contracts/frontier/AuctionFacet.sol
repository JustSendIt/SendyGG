// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrAuction,
    IAuctionEvents,
    AuctionStatus,
    AuctionBadLotSize,
    AuctionBadStart,
    AuctionNotStarted,
    AuctionItemNotInLot,
    AuctionPriceAboveMax,
    AuctionSellerCannotBuy,
    AuctionNotSeller,
    AuctionAlreadySold,
    AuctionNothingSold,
    AuctionNothingToRebate,
    AuctionFeeTooHigh,
    AuctionZeroAddress,
    AuctionNothingToSweep,
    AuctionNotCurrency
} from "./libraries/LibFrAuction.sol";

/**
 * @title AuctionFacet
 * @notice The auction house: Dutch auctions of heroes, gear and drop NFTs for
 *         SEND or ETH. A seller puts up a lot; its price falls from a start
 *         price to a floor; whoever buys pays the price of that moment, and
 *         in a lot of several items every buyer ends up paying the clearing
 *         price (the lowest sale), claiming back what they paid above it.
 * @dev    Pause (key `frontier.auction`) stops new lots and purchases.
 *         Cancelling, settling and rebate claims stay open, so nothing
 *         anyone is owed can be held back by a pause.
 */
contract AuctionFacet is Guarded {
    bytes32 private constant MODULE = LibFrAuction.MODULE;

    // ------------------------------------------------------------------
    // sellers
    // ------------------------------------------------------------------

    /// @notice Puts `items` up as one lot. The price starts at `startPrice`
    ///         at `startAt` (0 for now) and falls to `endPrice` over `decay`
    ///         seconds, every second (`step` 0 or 1) or in whole steps of
    ///         `step` seconds; then it rests at `endPrice`.
    /// @param items 1 to 20 heroes (idle), gear or drop NFTs the caller holds
    /// @param currency ledger id 1 (ETH) or 2 (SEND)
    function auctionCreate(
        uint256[] calldata items,
        uint256 currency,
        uint256 startPrice,
        uint256 endPrice,
        uint64 startAt,
        uint64 decay,
        uint64 step
    ) external whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 auctionId) {
        uint256 n = items.length;
        if (n == 0 || n > LibFrAuction.MAX_LOT) revert AuctionBadLotSize(n);
        LibFrAuction.checkTerms(currency, startPrice, endPrice, decay, step);
        if (startAt == 0) startAt = uint64(block.timestamp);
        if (startAt < block.timestamp || startAt > block.timestamp + LibFrAuction.MAX_START_DELAY) {
            revert AuctionBadStart(startAt);
        }

        LibFrAuction.Storage storage st = LibFrAuction.s();
        auctionId = ++st.count;
        _takeLot(auctionId, items);
        LibFrAuction.Auction storage a = st.auctions[auctionId];
        a.seller = msg.sender;
        a.status = AuctionStatus.LIVE;
        a.feeBps = uint16(st.feeBps);
        a.lotSize = uint16(n);
        a.startAt = startAt;
        a.decay = decay;
        a.step = step;
        a.createdAt = uint64(block.timestamp);
        a.currency = currency;
        a.startPrice = startPrice;
        a.endPrice = endPrice;
        st.bySeller[msg.sender].push(auctionId);
        _announce(auctionId, a);
    }

    /// @notice Takes a lot down before anything has sold: every item goes
    ///         back to the seller and nobody has paid anything.
    function auctionCancel(uint256 auctionId) external nonReentrant(MODULE) {
        LibFrAuction.Auction storage a = LibFrAuction.live(auctionId);
        if (a.seller != msg.sender) revert AuctionNotSeller(auctionId, msg.sender);
        if (a.sold != 0) revert AuctionAlreadySold(auctionId);
        a.status = AuctionStatus.CANCELLED;
        a.settledAt = uint64(block.timestamp);
        LibFrAuction.returnUnsold(auctionId, msg.sender);
        emit IAuctionEvents.AuctionCancelled(auctionId, msg.sender, a.lotSize);
    }

    /// @notice Ends a lot after at least one sale: unsold items go back to
    ///         the seller, who is paid the clearing price for every item sold
    ///         (less the house fee). A lot that sells out settles by itself.
    function auctionSettle(uint256 auctionId) external nonReentrant(MODULE) {
        LibFrAuction.Auction storage a = LibFrAuction.live(auctionId);
        if (a.seller != msg.sender) revert AuctionNotSeller(auctionId, msg.sender);
        if (a.sold == 0) revert AuctionNothingSold(auctionId);
        LibFrAuction.settle(auctionId, a, LibGuard.treasury());
    }

    // ------------------------------------------------------------------
    // buyers
    // ------------------------------------------------------------------

    /// @notice Buys `itemId` from the lot at the current price, if it is at
    ///         most `maxPrice`. `msg.value` is credited to the caller's ledger
    ///         ETH first, and whatever the price does not use stays there.
    function auctionBuy(uint256 auctionId, uint256 itemId, uint256 maxPrice)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 price)
    {
        LibLedger.wrapValue();
        LibFrAuction.Auction storage a = LibFrAuction.live(auctionId);
        if (block.timestamp < a.startAt) revert AuctionNotStarted(auctionId, a.startAt);
        if (msg.sender == a.seller) revert AuctionSellerCannotBuy(auctionId);
        LibFrAuction.Storage storage st = LibFrAuction.s();
        if (st.lotOf[itemId] != auctionId) revert AuctionItemNotInLot(auctionId, itemId);
        price = LibFrAuction.priceAt(a, block.timestamp);
        if (price > maxPrice) revert AuctionPriceAboveMax(price, maxPrice);

        address esc = LibFrAuction.escrow();
        LibLedger.move(msg.sender, esc, a.currency, price);
        st.held[a.currency] += price;
        LibFrAuction.Bid storage b = st.bids[auctionId][msg.sender];
        if (b.count == 0) st.byBuyer[msg.sender].push(auctionId);
        b.paid += price;
        b.count += 1;
        a.raised += price;
        a.lastPrice = price;
        a.sold += 1;
        delete st.lotOf[itemId];
        st.buyerOf[auctionId][itemId] = msg.sender;
        st.paidFor[auctionId][itemId] = price;
        LibLedger.move(esc, msg.sender, itemId, 1);
        emit IAuctionEvents.AuctionBought(auctionId, msg.sender, itemId, price, a.sold);
        if (a.sold == a.lotSize) LibFrAuction.settle(auctionId, a, LibGuard.treasury());
        LibSendPower.earn(msg.sender, LibSendPower.AUCTION_BUY, LibSendPower.ref2(auctionId, itemId));
    }

    /// @notice Pays the caller what they paid above the clearing price so
    ///         far. Open at any time: the clearing price only falls, so a
    ///         later sale can only add to a rebate, never take one back.
    function auctionClaimRebate(uint256 auctionId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibFrAuction.Auction storage a = LibFrAuction.auction(auctionId);
        LibFrAuction.Storage storage st = LibFrAuction.s();
        LibFrAuction.Bid storage b = st.bids[auctionId][msg.sender];
        amount = LibFrAuction.rebateOf(a, b);
        if (amount == 0) revert AuctionNothingToRebate(auctionId, msg.sender);
        b.rebated += amount;
        a.rebated += amount;
        st.held[a.currency] -= amount;
        LibLedger.move(LibFrAuction.escrow(), msg.sender, a.currency, amount);
        emit IAuctionEvents.AuctionRebated(auctionId, msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Sets the house fee on lots put up from now on (at most 10%).
    ///         A live lot keeps the fee it was put up with.
    function auctionSetFee(uint256 feeBps) external onlyOwner {
        if (feeBps > LibFrAuction.MAX_FEE_BPS) revert AuctionFeeTooHigh(feeBps, LibFrAuction.MAX_FEE_BPS);
        LibFrAuction.Storage storage st = LibFrAuction.s();
        emit IAuctionEvents.AuctionFeeSet(st.feeBps, feeBps);
        st.feeBps = feeBps;
    }

    /// @notice Sends SEND or ETH that reached the escrow outside any auction
    ///         (a plain ledger transfer) to `to`. What buyers and sellers are
    ///         owed is never touched.
    function auctionSweepStranded(uint256 currency, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert AuctionZeroAddress();
        if (!LibLedger.isCurrency(currency)) revert AuctionNotCurrency(currency);
        address esc = LibFrAuction.escrow();
        uint256 balance = LibLedger.balanceOf(esc, currency);
        uint256 owed = LibFrAuction.s().held[currency];
        if (balance <= owed) revert AuctionNothingToSweep(currency);
        amount = balance - owed;
        LibLedger.move(esc, to, currency, amount);
        emit IAuctionEvents.AuctionStrandedSwept(currency, to, amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev Moves each item into the escrow; a duplicate fails on its second
    ///      move (the first already took the only one).
    function _takeLot(uint256 auctionId, uint256[] calldata items) private {
        LibFrAuction.Storage storage st = LibFrAuction.s();
        address esc = LibFrAuction.escrow();
        for (uint256 i; i < items.length; ++i) {
            uint256 id = items[i];
            LibFrAuction.checkItem(id);
            LibLedger.move(msg.sender, esc, id, 1);
            st.lotOf[id] = auctionId;
            st.items[auctionId].push(id);
        }
    }

    function _announce(uint256 auctionId, LibFrAuction.Auction storage a) private {
        emit IAuctionEvents.AuctionCreated(
            auctionId, a.seller, a.currency, a.lotSize, a.startPrice, a.endPrice, a.startAt, a.decay, a.step
        );
    }
}
