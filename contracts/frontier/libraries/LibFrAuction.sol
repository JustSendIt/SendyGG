// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../../kingdoms/libraries/LibKdHero.sol";

/// @notice Where an auction stands. A lot sold out, or ended by its seller
///         after a sale, is SETTLED; one ended before any sale is CANCELLED.
enum AuctionStatus {
    NONE,
    LIVE,
    SETTLED,
    CANCELLED
}

/// @notice Everything the UI shows about one auction, with the live price.
struct AuctionView {
    uint256 id;
    address seller;
    AuctionStatus status;
    uint256 currency; // ledger id 1 (ETH) or 2 (SEND)
    uint256 startPrice;
    uint256 endPrice; // the floor: the price never falls below it
    uint64 startAt;
    uint64 decay; // seconds from startPrice to endPrice
    uint64 step; // 0: falls every second; otherwise falls in steps this long
    uint64 floorAt; // startAt + decay
    uint256 price; // the price a buyer pays now
    bool started;
    uint256 lotSize;
    uint256 sold;
    uint256 lastPrice; // the latest sale's price: the clearing price so far
    uint256 raised; // every buyer's payments
    uint256 rebated; // paid back to buyers above the clearing price
    uint256 proceeds; // paid to the seller at settlement
    uint256 fee; // paid to the treasury at settlement
    uint256 feeBps;
    uint64 createdAt;
    uint64 settledAt;
}

/// @notice One item of a lot: who bought it (0 while unsold) and for how much.
struct AuctionLotItem {
    uint256 id;
    address buyer;
    uint256 price;
}

/// @notice A buyer's standing in one auction.
struct AuctionBidView {
    uint256 paid;
    uint256 count;
    uint256 rebated;
    uint256 rebateNow; // paid − count × clearing price − rebated
}

struct AuctionConfigView {
    uint256 feeBps;
    uint256 maxFeeBps;
    uint256 defaultFeeBps;
    uint256 maxLot;
    uint256 minDecay;
    uint256 maxDecay;
    uint256 maxStartDelay;
    uint256 minStartPriceSend;
    uint256 maxStartPriceSend;
    uint256 minStartPriceEth;
    uint256 maxStartPriceEth;
    address escrow;
}

error AuctionAlreadyInitialized();
error AuctionNoSuchAuction(uint256 auctionId);
/// @notice A lot holds 1 to `MAX_LOT` items.
error AuctionBadLotSize(uint256 size);
/// @notice Only heroes, gear and drop NFTs are auctioned (not staking
///         positions, currencies or stackable items).
error AuctionNotAuctionable(uint256 id);
error AuctionNotCurrency(uint256 currency);
/// @notice The start price must sit above the floor and fall at least one
///         wei a second over the decay.
error AuctionBadPrices(uint256 startPrice, uint256 endPrice);
error AuctionStartPriceOutOfRange(uint256 startPrice, uint256 min, uint256 max);
error AuctionBadDecay(uint256 decay);
error AuctionBadStep(uint256 step);
error AuctionBadStart(uint256 startAt);
error AuctionNotLive(uint256 auctionId);
error AuctionNotStarted(uint256 auctionId, uint64 startAt);
error AuctionItemNotInLot(uint256 auctionId, uint256 itemId);
error AuctionPriceAboveMax(uint256 price, uint256 maxPrice);
error AuctionSellerCannotBuy(uint256 auctionId);
error AuctionNotSeller(uint256 auctionId, address caller);
/// @notice A lot that has sold something is settled, not cancelled.
error AuctionAlreadySold(uint256 auctionId);
/// @notice A lot that has sold nothing is cancelled, not settled.
error AuctionNothingSold(uint256 auctionId);
error AuctionNothingToRebate(uint256 auctionId, address buyer);
error AuctionFeeTooHigh(uint256 feeBps, uint256 maxFeeBps);
error AuctionZeroAddress();
error AuctionNothingToSweep(uint256 currency);

/// @notice Events of the auction module.
interface IAuctionEvents {
    event AuctionCreated(
        uint256 indexed auctionId,
        address indexed seller,
        uint256 indexed currency,
        uint256 lotSize,
        uint256 startPrice,
        uint256 endPrice,
        uint64 startAt,
        uint64 decay,
        uint64 step
    );
    event AuctionBought(uint256 indexed auctionId, address indexed buyer, uint256 indexed itemId, uint256 price, uint256 sold);
    event AuctionSettled(
        uint256 indexed auctionId, address indexed seller, uint256 clearingPrice, uint256 sold, uint256 proceeds, uint256 fee
    );
    event AuctionCancelled(uint256 indexed auctionId, address indexed seller, uint256 lotSize);
    event AuctionRebated(uint256 indexed auctionId, address indexed buyer, uint256 amount);
    event AuctionFeeSet(uint256 oldFeeBps, uint256 newFeeBps);
    event AuctionStrandedSwept(uint256 indexed currency, address indexed to, uint256 amount);
}

/**
 * @title LibFrAuction
 * @notice State and price curve of the auction house: Dutch auctions of
 *         ledger NFTs (heroes, gear, drops) for SEND or ETH. A seller puts up
 *         a lot of 1 to 20 items; the price falls from a start price to a
 *         floor over a decay window, every second or in steps, and stays at
 *         the floor until the lot is sold or its seller ends it. Each buyer
 *         picks an item and pays the price of that moment.
 * @dev    Uniform clearing price. In a lot of several items, early buyers pay
 *         more than later ones; every buyer ends up paying the clearing price,
 *         the lowest price any item of the lot sold for (the price only ever
 *         falls, so that is the latest sale's price). The difference is a
 *         rebate a buyer may claim at any time: the clearing price can only
 *         fall further, so a rebate already paid is never owed back. The
 *         seller is paid `clearingPrice × sold` (less the house fee) once the
 *         lot sells out or the seller ends it after a sale. A single-item lot
 *         settles in the purchase itself: its one buyer paid the clearing
 *         price, so no rebate exists.
 *
 *         Books: `held[currency]` is every payment not yet rebated or paid
 *         out at settlement, summed over all auctions; the module escrow
 *         holds exactly that (plus stray transfers, sweepable). An item
 *         sitting unsold in a live lot is in the escrow and `lotOf` points at
 *         its auction.
 */
library LibFrAuction {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.auction")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xeab627a6c0176e5f5f383d30457d0ded87c62622fdb6da1f371f9ac15c94b300;

    /// @dev Pause key, reentrancy lock and escrow name of the module.
    bytes32 internal constant MODULE = "frontier.auction";

    uint256 internal constant BPS = 10_000;
    /// @dev The house fee on a settled lot's proceeds, to the treasury.
    uint256 internal constant DEFAULT_FEE_BPS = 250;
    uint256 internal constant MAX_FEE_BPS = 1_000;
    uint256 internal constant MAX_LOT = 20;
    uint256 internal constant MIN_DECAY = 10 minutes;
    uint256 internal constant MAX_DECAY = 30 days;
    /// @dev How far ahead a seller may schedule the start.
    uint256 internal constant MAX_START_DELAY = 7 days;
    /// @dev 0.001 ETH and 100 ETH at 10,000,000 SEND per ETH.
    uint256 internal constant MIN_START_PRICE_SEND = 10_000e18;
    uint256 internal constant MAX_START_PRICE_SEND = 1_000_000_000e18;
    uint256 internal constant MIN_START_PRICE_ETH = 0.001 ether;
    uint256 internal constant MAX_START_PRICE_ETH = 100 ether;

    struct Auction {
        address seller;
        AuctionStatus status;
        uint16 feeBps; // the fee when the lot was put up
        uint16 lotSize;
        uint16 sold;
        uint64 startAt;
        uint64 decay;
        uint64 step;
        uint64 createdAt;
        uint64 settledAt;
        uint256 currency;
        uint256 startPrice;
        uint256 endPrice;
        uint256 lastPrice;
        uint256 raised;
        uint256 rebated;
        uint256 proceeds;
        uint256 fee;
    }

    struct Bid {
        uint256 paid;
        uint256 rebated;
        uint256 count;
    }

    /// @custom:storage-location erc7201:send.frontier.auction
    struct Storage {
        bool initialized;
        uint256 feeBps;
        uint256 count;
        mapping(uint256 => Auction) auctions;
        mapping(uint256 => uint256[]) items; // auction => its lot
        mapping(uint256 => mapping(uint256 => address)) buyerOf; // auction => item => buyer
        mapping(uint256 => mapping(uint256 => uint256)) paidFor; // auction => item => price
        mapping(uint256 => uint256) lotOf; // item => the live auction it waits in
        mapping(uint256 => mapping(address => Bid)) bids;
        mapping(address => uint256[]) bySeller;
        mapping(address => uint256[]) byBuyer;
        mapping(uint256 => uint256) held; // currency => owed out of the escrow
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function auction(uint256 auctionId) internal view returns (Auction storage a) {
        a = s().auctions[auctionId];
        if (a.status == AuctionStatus.NONE) revert AuctionNoSuchAuction(auctionId);
    }

    function live(uint256 auctionId) internal view returns (Auction storage a) {
        a = auction(auctionId);
        if (a.status != AuctionStatus.LIVE) revert AuctionNotLive(auctionId);
    }

    // ------------------------------------------------------------------
    // checks
    // ------------------------------------------------------------------

    /// @notice Heroes, gear and drop NFTs only. A hero must be idle: one on
    ///         a quest, in training, in the arena or listed elsewhere stays
    ///         with its owner (the Kingdom's own rule for its exchange).
    function checkItem(uint256 id) internal view {
        uint8 k = LibLedger.kindOf(id);
        if (k != LibLedger.KIND_HERO && k != LibLedger.KIND_GEAR && k != LibLedger.KIND_DROP) {
            revert AuctionNotAuctionable(id);
        }
        if (k == LibLedger.KIND_HERO) {
            uint256 heroId = LibLedger.subOf(id);
            if (LibKdHero.exists(heroId)) {
                uint256 status = LibKdHero.s().heroes[heroId].status;
                if (status != LibKdHero.IDLE) revert KdHeroBusy(heroId, status);
            }
        }
    }

    function checkTerms(uint256 currency, uint256 startPrice, uint256 endPrice, uint256 decay, uint256 step)
        internal
        pure
    {
        if (!LibLedger.isCurrency(currency)) revert AuctionNotCurrency(currency);
        (uint256 lo, uint256 hi) = currency == LibLedger.SEND
            ? (MIN_START_PRICE_SEND, MAX_START_PRICE_SEND)
            : (MIN_START_PRICE_ETH, MAX_START_PRICE_ETH);
        if (startPrice < lo || startPrice > hi) revert AuctionStartPriceOutOfRange(startPrice, lo, hi);
        if (decay < MIN_DECAY || decay > MAX_DECAY) revert AuctionBadDecay(decay);
        if (startPrice <= endPrice || startPrice - endPrice < decay) revert AuctionBadPrices(startPrice, endPrice);
        if (step > decay) revert AuctionBadStep(step);
    }

    // ------------------------------------------------------------------
    // the price curve
    // ------------------------------------------------------------------

    /// @notice The price at time `t`: the start price until the start, then
    ///         falling in a straight line (whole steps of `step` seconds when
    ///         one is set) to the floor at `startAt + decay`, and the floor
    ///         from then on.
    function priceAt(Auction storage a, uint256 t) internal view returns (uint256) {
        if (t <= a.startAt) return a.startPrice;
        uint256 elapsed = t - a.startAt;
        if (elapsed >= a.decay) return a.endPrice;
        if (a.step > 1) elapsed -= elapsed % a.step;
        return a.startPrice - ((a.startPrice - a.endPrice) * elapsed) / a.decay;
    }

    /// @notice What `buyer` may claim back now: payments above the clearing
    ///         price so far, less rebates already paid.
    function rebateOf(Auction storage a, Bid storage b) internal view returns (uint256) {
        uint256 due = b.count * a.lastPrice;
        uint256 over = b.paid > due ? b.paid - due : 0;
        return over > b.rebated ? over - b.rebated : 0;
    }

    // ------------------------------------------------------------------
    // settlement
    // ------------------------------------------------------------------

    /// @notice Ends a lot that sold something: unsold items go back to the
    ///         seller, the seller is paid `clearingPrice × sold` less the
    ///         house fee, and what buyers paid above the clearing price stays
    ///         in the escrow as their rebates.
    function settle(uint256 auctionId, Auction storage a, address treasury) internal {
        Storage storage st = s();
        a.status = AuctionStatus.SETTLED;
        a.settledAt = uint64(block.timestamp);
        _returnUnsold(auctionId, a.seller);
        uint256 total = a.lastPrice * a.sold;
        uint256 fee = (total * a.feeBps) / BPS;
        a.proceeds = total - fee;
        a.fee = fee;
        st.held[a.currency] -= total;
        address esc = escrow();
        if (total - fee != 0) LibLedger.move(esc, a.seller, a.currency, total - fee);
        if (fee != 0) LibLedger.move(esc, treasury, a.currency, fee);
        emit IAuctionEvents.AuctionSettled(auctionId, a.seller, a.lastPrice, a.sold, total - fee, fee);
    }

    /// @notice Every item of the lot nobody bought goes back to `seller`.
    function returnUnsold(uint256 auctionId, address seller) internal {
        _returnUnsold(auctionId, seller);
    }

    function _returnUnsold(uint256 auctionId, address seller) private {
        Storage storage st = s();
        uint256[] storage items = st.items[auctionId];
        address esc = escrow();
        for (uint256 i; i < items.length; ++i) {
            uint256 id = items[i];
            if (st.buyerOf[auctionId][id] != address(0)) continue;
            delete st.lotOf[id];
            LibLedger.move(esc, seller, id, 1);
        }
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function toView(uint256 auctionId) internal view returns (AuctionView memory v) {
        Auction storage a = s().auctions[auctionId];
        if (a.status == AuctionStatus.NONE) return v;
        v.id = auctionId;
        v.seller = a.seller;
        v.status = a.status;
        v.currency = a.currency;
        v.startPrice = a.startPrice;
        v.endPrice = a.endPrice;
        v.startAt = a.startAt;
        v.decay = a.decay;
        v.step = a.step;
        v.floorAt = a.startAt + a.decay;
        v.price = priceAt(a, block.timestamp);
        v.started = block.timestamp >= a.startAt;
        v.lotSize = a.lotSize;
        v.sold = a.sold;
        v.lastPrice = a.lastPrice;
        v.raised = a.raised;
        v.rebated = a.rebated;
        v.proceeds = a.proceeds;
        v.fee = a.fee;
        v.feeBps = a.feeBps;
        v.createdAt = a.createdAt;
        v.settledAt = a.settledAt;
    }
}
