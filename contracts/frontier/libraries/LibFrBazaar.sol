// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {ReferralInfoView} from "../../farms/libraries/LibSendReferral.sol";

/// @notice Where a listing stands. None is an id that was never issued.
enum BazaarStatus {
    None,
    Open,
    Sold,
    Cancelled
}

/// @notice One listing of the bazaar.
struct BazaarListingView {
    uint256 id;
    BazaarStatus status;
    address seller;
    address buyer; // 0 until sold
    uint256 tokenId; // the item's ledger id
    uint8 kind; // its ledger kind (3 hero, 4 item, 5 gear, 6 drop, 8 treasure, 9 season item)
    uint256 currency; // ledger id 1 (ETH) or 2 (SEND)
    uint256 price;
    uint256 feeBps; // what a buy now pays: the lower of the listing's snapshot and today's fee
    uint64 listedAt;
    uint64 closedAt; // 0 while open
    address referrer; // at the sale: who got the referral cut (0 = nobody)
    uint256 referralCut;
    uint256 amount; // how many the lot holds: 1 for a unique item; the price buys them all
}

/// @notice How a buy of a listing by one buyer would split the price now.
struct BazaarQuoteView {
    uint256 currency;
    uint256 price; // what the buyer pays
    uint256 fee; // the platform fee, out of the price
    address referrer; // the buyer's referrer, if it earns a cut now
    uint256 referralCut; // the referrer's share of the fee
    uint256 toTreasury; // fee - referralCut
    uint256 sellerGets; // price - fee
}

/// @notice The module's settings and totals.
struct BazaarConfigView {
    uint256 feeBps;
    uint256 maxFeeBps;
    uint256 maxPrice;
    address escrow;
    address treasury;
    uint256 listingCount;
    uint256 openCount;
    uint256 sales;
    uint256 volumeSend;
    uint256 volumeEth;
    uint256 feesSend; // whole fees, referral cuts included
    uint256 feesEth;
    uint256 referralSend; // the referrers' part of them
    uint256 referralEth;
}

error BazaarAlreadyInitialized();
/// @notice Prices are SEND (ledger id 2) or ETH (ledger id 1).
error BazaarBadCurrency(uint256 currency);
error BazaarZeroPrice();
/// @notice No item costs more than the whole $SEND supply's worth of units.
error BazaarPriceTooHigh(uint256 price, uint256 max);
/// @notice Items are sold here (heroes, gear, drop NFTs, stackable items,
///         treasures and season items); never a currency or an LP share, and
///         staking positions go to the relic exchange, which moves their votes
///         and rewards.
error BazaarNotSellable(uint256 tokenId);
/// @notice Only the ledger holder of an item can list it.
error BazaarNotHolder(uint256 tokenId, address caller);
/// @notice A unique item is listed alone (amount 1); a lot of a stackable one holds at least 1.
error BazaarBadAmount(uint256 tokenId, uint256 amount);
/// @notice The seller holds fewer of the item than the lot.
error BazaarTooFew(uint256 tokenId, uint256 held, uint256 amount);
error BazaarNoSuchListing(uint256 listingId);
error BazaarNotOpen(uint256 listingId);
error BazaarNotSeller(uint256 listingId, address caller);
/// @notice The price is above what the buyer agreed to pay (it was raised).
error BazaarPriceAboveMax(uint256 price, uint256 maxPrice);
/// @notice A seller takes an own listing back with `bazaarCancel`.
error BazaarOwnListing(uint256 listingId);
/// @notice The platform fee is at most 5%.
error BazaarFeeTooHigh(uint256 feeBps, uint256 max);
error BazaarZeroAddress();
/// @notice The escrow holds nothing of this id outside open listings.
error BazaarNothingToSweep(uint256 id);

/// @notice Events of the bazaar.
interface IBazaarEvents {
    event BazaarListed(
        uint256 indexed listingId,
        address indexed seller,
        uint256 indexed tokenId,
        uint256 currency,
        uint256 price,
        uint256 feeBps
    );
    event BazaarSold(
        uint256 indexed listingId,
        address indexed buyer,
        address indexed seller,
        uint256 price,
        uint256 fee,
        address referrer,
        uint256 referralCut
    );
    /// @notice A lot of a stackable item was listed (after its BazaarListed): `amount` of `tokenId`.
    event BazaarLotListed(uint256 indexed listingId, uint256 indexed tokenId, uint256 amount);
    event BazaarCancelled(uint256 indexed listingId, address indexed seller);
    event BazaarPriceUpdated(uint256 indexed listingId, uint256 oldPrice, uint256 newPrice);
    event BazaarFeeSet(uint256 oldFeeBps, uint256 newFeeBps);
    event BazaarSwept(uint256 indexed id, uint256 amount, address indexed to);
}

/// @dev The referral registry's reads the bazaar makes, as self-calls.
interface IBazaarReferral {
    function referralInfo(address account) external view returns (ReferralInfoView memory);
    function referralPreviewShare(address user, uint256 fee) external view returns (uint256);
}

/**
 * @title LibFrBazaar
 * @notice State of the NFT bazaar: fixed-price listings of the ledger's
 *         items for SEND or ETH. A one-of-a-kind item (hero, gear, drop NFT)
 *         is listed alone; a stackable one (an item, a treasure, a season
 *         item) as a lot of `amount`, and a buy takes the whole lot. The
 *         seller escrows the item; a buyer pays the price and gets it in the
 *         same call. The platform fee comes out of the price, and the
 *         buyer's referrer, when the referral registry says it earns now,
 *         gets its share of that fee; the treasury gets the rest.
 * @dev    The referral share is the registry's own rule, read with external
 *         self-calls: `referralPreviewShare(buyer, fee)` (zero unless the
 *         buyer named a referrer that is not banned and holds the registry's
 *         veSEND minimum) and `referralInfo(buyer).referrer`. The cut is paid
 *         straight to the referrer's ledger balance in the sale's currency;
 *         the referral module's own books are not touched. If the registry
 *         is missing or a read fails, the whole fee goes to the treasury, so
 *         a referral problem never blocks a sale.
 *
 *         Only items sit in the escrow; payments go straight from buyer to
 *         seller, referrer and treasury. A hero must be idle to be listed
 *         (its training, quest or fight could not end in an escrow); a
 *         hero's worn gear goes with it, as at the Hero Exchange.
 */
library LibFrBazaar {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.bazaar")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x1d1eaf694e4a6a440e37a6319aceae02491ad63a096e4de747576ea61d0ca900;

    bytes32 internal constant MODULE = "frontier.bazaar";

    uint256 internal constant BPS = 10_000;
    /// @dev The platform fee's ceiling: 5%.
    uint256 internal constant MAX_FEE_BPS = 500;
    /// @dev The fee a new bazaar starts with: 1%.
    uint256 internal constant DEFAULT_FEE_BPS = 100;
    /// @dev The whole $SEND supply in units: a price above it is a typo.
    uint256 internal constant MAX_PRICE = 10_000_000_000e18;
    /// @dev Gas each referral read may use (the registry's own power read is capped at 1M).
    uint256 internal constant REFERRAL_READ_GAS = 1_500_000;

    struct Listing {
        address seller;
        uint64 listedAt;
        uint16 feeBps; // the fee when listed; a later cut applies, a later rise does not
        BazaarStatus status;
        address buyer;
        uint64 closedAt;
        uint256 tokenId;
        uint256 currency;
        uint256 price;
        address referrer;
        uint256 referralCut;
        // appended: a lot's size (0: one unique item, as every listing before lots and every unique one since)
        uint256 amount;
    }

    /// @custom:storage-location erc7201:send.frontier.bazaar
    struct Storage {
        bool initialized;
        uint16 feeBps;
        uint256 listingCount;
        mapping(uint256 => Listing) listings;
        mapping(uint256 => uint256) openListingOf; // token id => its open listing (0 = none)
        uint256[] open; // open listing ids
        mapping(uint256 => uint256) openSlot; // listing id => index + 1 in `open`
        uint256 sales;
        uint256 volumeSend;
        uint256 volumeEth;
        uint256 feesSend;
        uint256 feesEth;
        uint256 referralSend;
        uint256 referralEth;
        // appended with lots: units of each stackable id held in open lots (the sweep leaves them alone)
        mapping(uint256 => uint256) escrowed;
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

    function listing(uint256 listingId) internal view returns (Listing storage l) {
        Storage storage st = s();
        if (listingId == 0 || listingId > st.listingCount) revert BazaarNoSuchListing(listingId);
        l = st.listings[listingId];
    }

    function openListing(uint256 listingId) internal view returns (Listing storage l) {
        l = listing(listingId);
        if (l.status != BazaarStatus.Open) revert BazaarNotOpen(listingId);
    }

    function checkPrice(uint256 price) internal pure {
        if (price == 0) revert BazaarZeroPrice();
        if (price > MAX_PRICE) revert BazaarPriceTooHigh(price, MAX_PRICE);
    }

    /// @notice Every item kind: heroes, gear and drop NFTs (unique), and
    ///         stackable items, treasures and season items (lots). Never a
    ///         currency, an LP share or a staking position (the relic
    ///         exchange's).
    function sellable(uint256 tokenId) internal pure returns (bool) {
        uint8 k = LibLedger.kindOf(tokenId);
        return k == LibLedger.KIND_HERO || k == LibLedger.KIND_GEAR || k == LibLedger.KIND_DROP || isLotKind(k);
    }

    /// @notice The stackable item kinds, listed as lots with an amount.
    function isLotKind(uint8 k) internal pure returns (bool) {
        return k == LibLedger.KIND_ITEM || k == LibLedger.KIND_TREASURE || k == LibLedger.KIND_SEASON;
    }

    /// @notice How many of its item a listing holds: a lot's amount, else 1.
    function amountOf(Listing storage l) internal view returns (uint256) {
        uint256 a = l.amount;
        return a == 0 ? 1 : a;
    }

    /// @notice The fee a buy pays now: the listing's snapshot, or today's
    ///         fee if the owner has lowered it since.
    function feeBpsOf(Listing storage l) internal view returns (uint256) {
        uint256 now_ = s().feeBps;
        return l.feeBps < now_ ? l.feeBps : now_;
    }

    /// @notice The buyer's referrer and its cut of `fee`, per the referral
    ///         registry; (0, 0) when nobody earns it or the registry cannot answer.
    function referralCut(address buyer, uint256 fee) internal view returns (address referrer, uint256 cut) {
        if (fee == 0) return (address(0), 0);
        IBazaarReferral reg = IBazaarReferral(address(this));
        try reg.referralPreviewShare{gas: REFERRAL_READ_GAS}(buyer, fee) returns (uint256 share) {
            if (share == 0) return (address(0), 0);
            try reg.referralInfo{gas: REFERRAL_READ_GAS}(buyer) returns (ReferralInfoView memory v) {
                if (v.referrer == address(0)) return (address(0), 0);
                return (v.referrer, share < fee ? share : fee);
            } catch {
                return (address(0), 0);
            }
        } catch {
            return (address(0), 0);
        }
    }

    /// @notice How a buy of `l` by `buyer` splits the price now.
    function quote(Listing storage l, address buyer) internal view returns (BazaarQuoteView memory q) {
        q.currency = l.currency;
        q.price = l.price;
        q.fee = (l.price * feeBpsOf(l)) / BPS;
        (q.referrer, q.referralCut) = referralCut(buyer, q.fee);
        q.toTreasury = q.fee - q.referralCut;
        q.sellerGets = q.price - q.fee;
    }

    function addOpen(uint256 listingId) internal {
        Storage storage st = s();
        st.open.push(listingId);
        st.openSlot[listingId] = st.open.length;
    }

    function removeOpen(uint256 listingId) internal {
        Storage storage st = s();
        uint256 slot = st.openSlot[listingId];
        uint256 last = st.open[st.open.length - 1];
        st.open[slot - 1] = last;
        st.openSlot[last] = slot;
        st.open.pop();
        delete st.openSlot[listingId];
    }
}
