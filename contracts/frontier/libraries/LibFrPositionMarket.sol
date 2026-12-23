// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendStaking, StakePositionView} from "../../farms/libraries/LibSendStaking.sol";

/// @notice Where an order stands. None is an id that was never issued.
enum PositionMarketStatus {
    None,
    Open,
    Sold,
    Cancelled
}

/// @notice One order of the relic exchange, with the position it escrows
///         read live from the staking module.
struct PositionMarketOrderView {
    uint256 id;
    PositionMarketStatus status;
    address seller;
    address buyer; // 0 until sold
    uint256 positionId;
    uint256 currency; // ledger id 1 (ETH) or 2 (SEND)
    uint256 price;
    uint256 feeBps; // what a buy now pays: the lower of the listing's snapshot and today's fee
    uint256 fee; // price x feeBps, to the treasury
    uint256 sellerGets; // price - fee
    uint64 listedAt;
    uint64 closedAt; // 0 while open
    StakePositionView position; // live; `exists` is false once the position is closed
}

/// @notice The module's settings and totals.
struct PositionMarketConfigView {
    uint256 feeBps;
    uint256 maxFeeBps;
    uint256 maxPrice;
    address escrow;
    address treasury;
    uint256 orderCount;
    uint256 openCount;
    uint256 sales;
    uint256 volumeSend;
    uint256 volumeEth;
    uint256 feesSend;
    uint256 feesEth;
    uint256 rewardsToSellers; // SEND the positions earned up to their sale, paid to their sellers
}

error PositionMarketAlreadyInitialized();
/// @notice Prices are SEND (ledger id 2) or ETH (ledger id 1).
error PositionMarketBadCurrency(uint256 currency);
error PositionMarketZeroPrice();
/// @notice No relic costs more than the whole $SEND supply's worth of units.
error PositionMarketPriceTooHigh(uint256 price, uint256 max);
/// @notice Only the ledger holder of a staking position can list it.
error PositionMarketNotHolder(uint256 positionId, address caller);
error PositionMarketNoSuchOrder(uint256 orderId);
error PositionMarketNotOpen(uint256 orderId);
error PositionMarketNotSeller(uint256 orderId, address caller);
/// @notice The price is above what the buyer agreed to pay (it was raised).
error PositionMarketPriceAboveMax(uint256 price, uint256 maxPrice);
/// @notice A seller takes an own listing back with `positionMarketCancel`.
error PositionMarketOwnOrder(uint256 orderId);
/// @notice The sale fee is at most 2.5%.
error PositionMarketFeeTooHigh(uint256 feeBps, uint256 max);
error PositionMarketZeroAddress();
/// @notice The escrow holds nothing of this id outside open orders.
error PositionMarketNothingToSweep(uint256 id);

/// @notice Events of the relic exchange.
interface IPositionMarketEvents {
    event PositionMarketListed(
        uint256 indexed orderId,
        address indexed seller,
        uint256 indexed positionId,
        uint256 currency,
        uint256 price,
        uint256 feeBps
    );
    event PositionMarketSold(
        uint256 indexed orderId,
        address indexed buyer,
        address indexed seller,
        uint256 price,
        uint256 fee,
        uint256 rewardToSeller
    );
    event PositionMarketCancelled(uint256 indexed orderId, address indexed seller);
    event PositionMarketPriceUpdated(uint256 indexed orderId, uint256 oldPrice, uint256 newPrice);
    event PositionMarketFeeSet(uint256 oldFeeBps, uint256 newFeeBps);
    event PositionMarketSwept(uint256 indexed id, uint256 amount, address indexed to);
}

/**
 * @title LibFrPositionMarket
 * @notice State of the relic exchange: an escrowed order book for veSEND
 *         staking positions (ledger ids of kind STAKE). A seller escrows a
 *         position at a price in SEND or ETH; a buyer pays and the position
 *         moves to the buyer in the same call; the seller can take it back or
 *         reprice it while it is unsold.
 * @dev    How the exchange treats what a position carries, given the staking
 *         module's rules (whoever holds the ledger id controls the position,
 *         claims its reward and gets its votes once recorded):
 *         - Votes. Listing drops the seller's voting record of the position
 *           at once (an external self-call of `stakeSync`, which anyone may
 *           make for a position its recorded holder no longer holds), so the
 *           seller's power history stops counting it from that moment and
 *           nobody votes with it while it is listed. When it leaves the
 *           escrow, the new holder is recorded at once: the exchange runs
 *           the steps the staking module runs when a holder acts on its own
 *           position (`repair` then `adopt` of LibSendStaking), inside the
 *           staking module's reentrancy lock. A position is therefore in at
 *           most one account's power history at any moment, and a snapshot
 *           taken before the sale stays with the seller.
 *         - Rewards. A sale pays the position's unclaimed SEND reward, up to
 *           the moment of the sale, to the seller (LibSendStaking `accrueFull`
 *           then `settle`, the payout `stakeClaim` makes, inside the same
 *           lock). The buyer earns from the sale on. A cancelled listing
 *           comes back with its reward still on it, which is the seller's.
 *         - Pause. The owner's pause stops listing and buying; cancelling and
 *           repricing always work, so a pause never holds a position.
 *         Only positions sit in the escrow. Payments go straight from buyer
 *         to seller and treasury.
 */
library LibFrPositionMarket {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.positionMarket")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xfb56ea310e5e6577027fc46e42afce889c1ee721d13729ed4cc3e0282680dc00;

    bytes32 internal constant MODULE = "frontier.positionMarket";

    uint256 internal constant BPS = 10_000;
    /// @dev The sale fee's ceiling: 2.5%.
    uint256 internal constant MAX_FEE_BPS = 250;
    /// @dev The fee a new exchange starts with: 1%.
    uint256 internal constant DEFAULT_FEE_BPS = 100;
    /// @dev The whole $SEND supply in units: a price above it is a typo.
    uint256 internal constant MAX_PRICE = 10_000_000_000e18;

    struct Order {
        address seller;
        uint64 listedAt;
        uint16 feeBps; // the fee when listed; a later cut applies, a later rise does not
        PositionMarketStatus status;
        address buyer;
        uint64 closedAt;
        uint256 positionId;
        uint256 currency;
        uint256 price;
    }

    /// @custom:storage-location erc7201:send.frontier.positionMarket
    struct Storage {
        bool initialized;
        uint16 feeBps;
        uint256 orderCount;
        mapping(uint256 => Order) orders;
        mapping(uint256 => uint256) openOrderOf; // position id => its open order (0 = none)
        uint256[] open; // open order ids
        mapping(uint256 => uint256) openSlot; // order id => index + 1 in `open`
        uint256 sales;
        uint256 volumeSend;
        uint256 volumeEth;
        uint256 feesSend;
        uint256 feesEth;
        uint256 rewardsToSellers;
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

    function order(uint256 orderId) internal view returns (Order storage o) {
        Storage storage st = s();
        if (orderId == 0 || orderId > st.orderCount) revert PositionMarketNoSuchOrder(orderId);
        o = st.orders[orderId];
    }

    function openOrder(uint256 orderId) internal view returns (Order storage o) {
        o = order(orderId);
        if (o.status != PositionMarketStatus.Open) revert PositionMarketNotOpen(orderId);
    }

    function checkPrice(uint256 price) internal pure {
        if (price == 0) revert PositionMarketZeroPrice();
        if (price > MAX_PRICE) revert PositionMarketPriceTooHigh(price, MAX_PRICE);
    }

    /// @notice The fee a buy pays now: the listing's snapshot, or today's
    ///         fee if the owner has lowered it since.
    function feeBpsOf(Order storage o) internal view returns (uint256) {
        uint256 now_ = s().feeBps;
        return o.feeBps < now_ ? o.feeBps : now_;
    }

    function addOpen(uint256 orderId) internal {
        Storage storage st = s();
        st.open.push(orderId);
        st.openSlot[orderId] = st.open.length;
    }

    function removeOpen(uint256 orderId) internal {
        Storage storage st = s();
        uint256 slot = st.openSlot[orderId];
        uint256 last = st.open[st.open.length - 1];
        st.open[slot - 1] = last;
        st.openSlot[last] = slot;
        st.open.pop();
        delete st.openSlot[orderId];
    }

    /// @notice Moves an escrowed position to `to` and records it for `to`'s
    ///         votes; with `rewardTo` set, first pays the position's
    ///         unclaimed reward to `rewardTo`.
    /// @dev    Acts inside the staking module through its library, under its
    ///         reentrancy lock, with exactly the steps its own facets run:
    ///         `accrueFull` + `settle` is `stakeClaim`'s payout, and `repair`
    ///         + `adopt` is what `_begin` (or `stakeSync` by the holder)
    ///         records. `adopt` records nothing for an account already at the
    ///         staking module's 50-record cap; that account adopts later with
    ///         `stakeSync`. `accrueFull` reverts `StakeCatchUpNeeded` after a
    ///         very long idle stretch; anyone clears it with `stakeCatchUp`.
    function handOver(uint256 positionId, address to, address rewardTo) internal returns (uint256 paid) {
        LibLedger.move(escrow(), to, LibSendStaking.ledgerId(positionId), 1);
        LibGuard.enter(LibSendStaking.MODULE);
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (rewardTo != address(0)) {
            LibSendStaking.accrueFull(st);
            paid = LibSendStaking.settle(st, positionId, st.positions[positionId], rewardTo);
        }
        LibSendStaking.repair(st, to);
        LibSendStaking.adopt(st, positionId, to);
        LibGuard.exit(LibSendStaking.MODULE);
    }
}
