// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero} from "../../kingdoms/libraries/LibKdHero.sol";
import {LibKdMonster} from "../../kingdoms/libraries/LibKdMonster.sol";
import {LibSendNftCollection} from "../../farms/libraries/LibSendNftCollection.sol";

/// @notice A plan is ACTIVE from the down payment until the last installment
///         (COMPLETED: the buyer gets the NFT), a missed due date plus grace
///         (FORFEITED) or the buyer walking away (GIVEN_UP); in both of those
///         the seller gets the NFT back and keeps what was paid.
enum BnplPlanStatus {
    NONE,
    ACTIVE,
    COMPLETED,
    FORFEITED,
    GIVEN_UP
}

/// @notice A seller's layaway offer for one NFT, held in escrow while open.
struct BnplListing {
    uint256 id;
    address seller;
    uint256 tokenId;
    uint256 currency; // ledger ETH (1) or SEND (2)
    uint256 price; // the whole price, down payment included
    uint256 downPayment; // paid to open a plan
    uint256 installments; // payments after the down payment
    uint256 planDuration; // from the down payment to the last due date
    uint256 saleFeeBps; // the treasury's share of each payment, fixed at listing
    uint64 expiry; // the last second a buyer may open a plan
    bool active; // open for a buyer
    uint256 planId; // set once a buyer opens a plan
    uint256 createdAt;
}

/// @notice One buyer's layaway plan.
struct BnplPlan {
    uint256 id;
    uint256 listingId;
    address buyer;
    address seller;
    uint256 tokenId;
    uint256 currency;
    uint256 price;
    uint256 downPayment;
    uint256 installments;
    uint256 installmentsPaid;
    uint256 interval; // seconds between due dates
    uint256 paid; // down payment + installments paid so far
    uint256 feesPaid; // the treasury's share of `paid`
    uint256 saleFeeBps;
    uint64 startedAt;
    uint64 deadline; // the last installment's due date
    BnplPlanStatus status;
    uint256 closedAt;
}

/// @notice Where a plan stands and what its next payment is.
struct BnplSchedule {
    uint256 nextDueAt; // 0 once the plan is closed
    uint256 nextAmount; // the next installment
    uint256 remaining; // everything still owed
    uint256 installmentsLeft;
    uint256 forfeitableAt; // first second anyone may forfeit the plan
    bool forfeitable;
}

struct BnplConfigView {
    uint256 saleFeeBps;
    uint256 minDownBps;
    uint256 maxSaleFeeBps;
    uint256 minDownFloorBps;
    uint256 maxDownBps;
    uint256 maxInstallments;
    uint256 minInterval;
    uint256 maxPlanDuration;
    uint256 paymentGrace;
    uint256 maxListingValidity;
    uint256 minPriceEth;
    uint256 maxPriceEth;
    uint256 minPriceSend;
    uint256 maxPriceSend;
    uint256 listingCount;
    uint256 planCount;
    uint256 nftsHeld; // NFTs in escrow: open listings + active plans
    address escrow;
    address treasury;
}

error BnplAlreadyInitialized();
error BnplBadCurrency(uint256 currency);
error BnplNotAnNft(uint256 id);
/// @notice Staking positions are not sold on layaway: their rewards and votes
///         go with whoever holds the id.
error BnplStakeRefused(uint256 id);
/// @notice A hero goes on layaway bare: no gear worn and no monster stake.
error BnplHeroNotBare(uint256 heroId);
error BnplNotTokenOwner(uint256 id, address caller);
error BnplPriceOutOfRange(uint256 price, uint256 min, uint256 max);
error BnplDownPaymentOutOfRange(uint256 downPayment, uint256 min, uint256 max);
error BnplBadInstallments(uint256 installments);
error BnplBadPlanDuration(uint256 planDuration);
error BnplBadExpiry(uint64 expiry);
error BnplNoSuchListing(uint256 listingId);
error BnplListingInactive(uint256 listingId);
error BnplListingExpired(uint256 listingId, uint64 expiry);
error BnplNotSeller(uint256 listingId, address caller);
error BnplSelfPurchase();
error BnplNoSuchPlan(uint256 planId);
error BnplPlanClosed(uint256 planId);
error BnplNotBuyer(uint256 planId, address caller);
/// @notice The next installment is not yet past its due date plus grace.
error BnplPlanCurrent(uint256 planId, uint256 forfeitableAt);
error BnplFeeTooHigh(uint256 bps);
error BnplBadMinDown(uint256 bps);
error BnplZeroAddress();
error BnplNothingToSweep(uint256 id);

/// @notice Events of the bnpl module.
interface IBnplEvents {
    event BnplListed(
        uint256 indexed listingId,
        address indexed seller,
        uint256 indexed tokenId,
        uint256 currency,
        uint256 price,
        uint256 downPayment,
        uint256 installments,
        uint256 planDuration,
        uint64 expiry
    );
    event BnplListingCancelled(uint256 indexed listingId, address indexed seller);
    event BnplPlanOpened(
        uint256 indexed planId, uint256 indexed listingId, address indexed buyer, uint256 downPayment, uint64 deadline
    );
    /// @dev `number` 0 is the down payment; installments count from 1.
    event BnplPaid(uint256 indexed planId, address indexed payer, uint256 number, uint256 amount, uint256 fee);
    event BnplPlanCompleted(uint256 indexed planId, address indexed buyer, uint256 tokenId);
    event BnplPlanForfeited(uint256 indexed planId, address indexed by, uint256 keptBySeller);
    event BnplPlanGivenUp(uint256 indexed planId, address indexed buyer, uint256 keptBySeller);
    event BnplSaleFeeSet(uint256 bps);
    event BnplMinDownSet(uint256 bps);
    event BnplStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibFrBnpl
 * @notice State of the layaway shop. A seller puts an NFT in the module's
 *         escrow with layaway terms; a buyer opens a plan with the down
 *         payment and pays fixed installments on a fixed schedule. Every
 *         payment goes straight to the seller (less the treasury's sale fee),
 *         so the escrow only ever holds NFTs: those of open listings and of
 *         active plans, counted in `nftsHeld` and indexed by `listingOfToken`
 *         and `planOfToken`.
 */
library LibFrBnpl {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.bnpl")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xdbb20bdecea60595ffa9469e0098147b91209e0a3c19130cec7fbe8c3112bc00;

    bytes32 internal constant MODULE = "frontier.bnpl";

    uint256 internal constant BPS = 10_000;
    /// @dev The down payment is 20% to 80% of the price; the owner may raise the floor.
    uint256 internal constant MIN_DOWN_FLOOR_BPS = 2_000;
    uint256 internal constant MAX_DOWN_BPS = 8_000;
    uint256 internal constant DEFAULT_MIN_DOWN_BPS = 2_000;
    uint256 internal constant MAX_SALE_FEE_BPS = 100; // 1% of each payment
    uint256 internal constant MAX_INSTALLMENTS = 12;
    uint256 internal constant MIN_INTERVAL = 1 days;
    uint256 internal constant MAX_PLAN_DURATION = 365 days;
    /// @dev Slack after a due date before anyone may forfeit the plan.
    uint256 internal constant PAYMENT_GRACE = 3 days;
    uint256 internal constant MAX_LISTING_VALIDITY = 30 days;
    uint256 internal constant MIN_PRICE_ETH = 0.05 ether;
    uint256 internal constant MAX_PRICE_ETH = 1_000 ether;
    /// @dev The ETH bounds at 10,000,000 SEND per ETH.
    uint256 internal constant MIN_PRICE_SEND = 500_000e18;
    uint256 internal constant MAX_PRICE_SEND = 10_000_000_000e18;

    /// @custom:storage-location erc7201:send.frontier.bnpl
    struct Storage {
        bool initialized;
        uint256 saleFeeBps;
        uint256 minDownBps;
        uint256 listingCount;
        uint256 planCount;
        mapping(uint256 => BnplListing) listings;
        mapping(uint256 => BnplPlan) plans;
        mapping(address => uint256[]) listingsOf; // seller => listing ids
        mapping(address => uint256[]) plansOf; // buyer => plan ids
        mapping(address => uint256[]) salesOf; // seller => plan ids
        mapping(uint256 => uint256) listingOfToken; // NFT id => its open listing
        mapping(uint256 => uint256) planOfToken; // NFT id => its active plan
        uint256 nftsHeld;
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

    function listing(uint256 listingId) internal view returns (BnplListing storage l) {
        Storage storage st = s();
        if (listingId == 0 || listingId > st.listingCount) revert BnplNoSuchListing(listingId);
        l = st.listings[listingId];
    }

    function plan(uint256 planId) internal view returns (BnplPlan storage p) {
        Storage storage st = s();
        if (planId == 0 || planId > st.planCount) revert BnplNoSuchPlan(planId);
        p = st.plans[planId];
    }

    function livePlan(uint256 planId) internal view returns (BnplPlan storage p) {
        p = plan(planId);
        if (p.status != BnplPlanStatus.ACTIVE) revert BnplPlanClosed(planId);
    }

    /// @notice Installment `number` (1-based) of a plan: equal slices of the
    ///         price after the down payment, the last carrying the remainder
    ///         so they sum exactly.
    function installment(uint256 price, uint256 downPayment, uint256 installments, uint256 number)
        internal
        pure
        returns (uint256)
    {
        uint256 financed = price - downPayment;
        uint256 slice = financed / installments;
        return number == installments ? financed - slice * (installments - 1) : slice;
    }

    function schedule(BnplPlan storage p) internal view returns (BnplSchedule memory v) {
        if (p.status != BnplPlanStatus.ACTIVE) return v;
        v.installmentsLeft = p.installments - p.installmentsPaid;
        v.remaining = p.price - p.paid;
        v.nextDueAt = uint256(p.startedAt) + (p.installmentsPaid + 1) * p.interval;
        v.nextAmount = installment(p.price, p.downPayment, p.installments, p.installmentsPaid + 1);
        v.forfeitableAt = v.nextDueAt + PAYMENT_GRACE + 1;
        v.forfeitable = block.timestamp >= v.forfeitableAt;
    }

    /// @notice Price bounds of a currency.
    function priceBounds(uint256 currency) internal pure returns (uint256 min, uint256 max) {
        if (currency == LibLedger.ETH) return (MIN_PRICE_ETH, MAX_PRICE_ETH);
        if (currency == LibLedger.SEND) return (MIN_PRICE_SEND, MAX_PRICE_SEND);
        revert BnplBadCurrency(currency);
    }

    /// @notice Refuses what cannot go on layaway: anything but an NFT, a
    ///         staking position, a busy hero, or a hero wearing gear or holding
    ///         a monster stake (they would come off to whoever held it).
    function checkNft(uint256 id) internal view {
        if (LibLedger.kindOf(id) == LibLedger.KIND_STAKE) revert BnplStakeRefused(id);
        if (LibSendNftCollection.collectionOf(id) == 0) revert BnplNotAnNft(id);
        LibSendNftCollection.enforceIdleIfHero(id);
        if (LibLedger.kindOf(id) != LibLedger.KIND_HERO) return;
        uint256 heroId = LibLedger.subOf(id);
        if (!LibKdHero.exists(heroId)) return;
        uint256[7] storage gear = LibKdHero.s().heroes[heroId].gear;
        for (uint256 i; i < 7; ++i) {
            if (gear[i] != 0) revert BnplHeroNotBare(heroId);
        }
        if (LibKdMonster.s().stake[heroId] != 0) revert BnplHeroNotBare(heroId);
    }

    /// @notice Takes `amount` of the plan's currency from the caller: the
    ///         seller gets it less the sale fee, the treasury the fee.
    function pay(BnplPlan storage p, uint256 amount, address treasury, uint256 number) internal {
        uint256 fee = (amount * p.saleFeeBps) / BPS;
        p.paid += amount;
        p.feesPaid += fee;
        LibLedger.move(msg.sender, p.seller, p.currency, amount - fee);
        if (fee != 0) LibLedger.move(msg.sender, treasury, p.currency, fee);
        emit IBnplEvents.BnplPaid(p.id, msg.sender, number, amount, fee);
    }

    /// @notice Ends a plan and hands its NFT to `to` (the buyer on
    ///         completion, the seller otherwise).
    function close(BnplPlan storage p, BnplPlanStatus status, address to) internal {
        Storage storage st = s();
        p.status = status;
        p.closedAt = block.timestamp;
        delete st.planOfToken[p.tokenId];
        st.nftsHeld -= 1;
        LibLedger.move(escrow(), to, p.tokenId, 1);
    }
}
