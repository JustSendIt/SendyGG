// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice ACTIVE until the borrower repays (REPAID) or the lender takes
///         the NFT after the deadline (DEFAULTED).
enum NftLoanStatus {
    NONE,
    ACTIVE,
    REPAID,
    DEFAULTED
}

/// @notice A lender's standing offer. `tokenId` 0 means any token of
///         `collection` (ledger id 0 is never a unique id).
struct NftLoanOffer {
    address lender;
    uint256 collection;
    uint256 tokenId;
    uint256 principal; // what the borrower receives (deposit − origination fee)
    uint256 originationFee; // escrowed with the offer, paid to `feeTo` on acceptance
    address feeTo; // the treasury when the offer was made (treasuryAtCreate)
    uint256 aprBps;
    uint256 duration;
    uint64 expiry;
    uint16 protocolFeeBps; // snapshot: share of interest the protocol takes
    bool active;
    uint256 loanId; // set once accepted
    uint256 createdAt;
    uint256 id; // this offer's id (1-based), so index-based views carry it
}

struct NftLoan {
    uint256 offerId;
    address borrower;
    address lender;
    uint256 tokenId;
    uint256 collection;
    uint256 principal;
    uint256 aprBps;
    uint256 protocolFeeBps;
    uint256 startTime;
    uint256 deadline;
    NftLoanStatus status;
    uint256 interestPaid;
    uint256 protocolFeePaid;
    uint256 closedAt;
    uint256 id; // this loan's id (1-based), so index-based views carry it
}

/// @notice What repaying a loan costs right now, and its clock.
struct NftLoanDue {
    uint256 principal;
    uint256 interest; // pro-rated, with the one-day / 5 bps floor
    uint256 protocolFee; // the treasury's share of the interest
    uint256 lenderReceives; // principal + interest − protocolFee
    uint256 total; // principal + interest: what the borrower pays
    uint256 repayBy; // last second a repayment is accepted (deadline + 1 h grace)
    uint256 timeLeft; // seconds until repayBy, 0 after it
    bool defaulted; // the lender may claim the NFT
}

struct NftLoanConfigView {
    uint256 protocolFeeBps;
    uint256 originationFeeBps;
    uint256 minAprBps;
    uint256 maxProtocolFeeBps;
    uint256 maxOriginationFeeBps;
    uint256 maxMinAprBps;
    uint256 maxAprBps;
    uint256 minPrincipal;
    uint256 maxPrincipal;
    uint256 minDuration;
    uint256 maxDuration;
    uint256 minOfferValidity;
    uint256 maxOfferValidity;
    uint256 maxOffersPerLender;
    uint256 gracePeriod;
    uint256 openOffers;
    uint256 ethHeld;
    address treasury;
    address escrow;
}

error NftLoanAlreadyInitialized();
error NftLoanBadCollection(uint256 collection);
error NftLoanCollectionNotWhitelisted(uint256 collection);
/// @notice The collection still backs `count` active loans.
error NftLoanActiveLoans(uint256 collection, uint256 count);
error NftLoanWrongCollection(uint256 id, uint256 collection);
error NftLoanNoSuchToken(uint256 id);
error NftLoanBadExpiry(uint64 expiry);
error NftLoanPrincipalTooSmall(uint256 principal);
error NftLoanPrincipalTooLarge(uint256 principal);
error NftLoanAprTooHigh(uint256 aprBps);
error NftLoanAprTooLow(uint256 aprBps, uint256 minAprBps);
error NftLoanDurationTooShort(uint256 duration);
error NftLoanDurationTooLong(uint256 duration);
error NftLoanTooManyOffers(address lender);
error NftLoanNoSuchOffer(uint256 offerId);
error NftLoanOfferNotActive(uint256 offerId);
error NftLoanOfferExpired(uint256 offerId, uint64 expiry);
error NftLoanNotLender(uint256 id, address caller);
error NftLoanSelfDeal();
/// @notice A single-token offer names another token.
error NftLoanWrongToken(uint256 offerId, uint256 id);
/// @notice A loan offer on Sendlings names one Sendling (never the whole collection), and is accepted only while it
///         carries exactly what the lender was shown and committed to (its stage, what it wears that travels, its
///         pocket: `sendlingTravelHashOf`) and at least the Fuel the lender named (`nftLoanOfferPin`). `offerId` 0:
///         the Sendling no longer matches the pin given to `nftLoanCreateOfferPinned`.
error NftLoanSendlingChanged(uint256 offerId, uint256 tokenId);
error NftLoanSendlingNeedsToken();
/// @notice An offer on the Sendling collection is made with `nftLoanCreateOfferPinned` (the lender commits to the
///         travel hash and Fuel it was shown), never with `nftLoanCreateOffer`.
error NftLoanSendlingNeedsPin();
error NftLoanNotTokenOwner(uint256 id, address caller);
error NftLoanNoSuchLoan(uint256 loanId);
error NftLoanNotActive(uint256 loanId);
error NftLoanNotBorrower(uint256 loanId, address caller);
/// @notice Repay in a later second than the one the loan started in.
error NftLoanTooRecent(uint256 loanId);
/// @notice The deadline plus the one-hour grace has passed.
error NftLoanRepayWindowClosed(uint256 loanId, uint256 repayBy);
/// @notice The lender can claim the NFT only after `claimableAt`.
error NftLoanNotDefaulted(uint256 loanId, uint256 claimableAt);
error NftLoanFeeTooHigh(uint256 bps);
error NftLoanOriginationFeeTooHigh(uint256 bps);
error NftLoanMinAprTooHigh(uint256 bps);
error NftLoanZeroAddress();
error NftLoanNothingToSweep(uint256 id);

/// @notice Events of the nftLoan module.
interface INftLoanEvents {
    event NftLoanOfferCreated(
        uint256 indexed offerId,
        address indexed lender,
        uint256 indexed collection,
        uint256 tokenId,
        uint256 principal,
        uint256 aprBps,
        uint256 duration,
        uint64 expiry
    );
    event NftLoanOfferCancelled(uint256 indexed offerId, address indexed lender, uint256 refund);
    event NftLoanAccepted(
        uint256 indexed loanId,
        uint256 indexed offerId,
        address indexed borrower,
        address lender,
        uint256 tokenId,
        uint256 principal,
        uint256 deadline
    );
    event NftLoanOriginationFeeCollected(uint256 indexed loanId, address indexed feeTo, uint256 amount);
    event NftLoanRepaid(
        uint256 indexed loanId, address indexed borrower, uint256 principal, uint256 interest, uint256 protocolFee
    );
    event NftLoanDefaultClaimed(uint256 indexed loanId, address indexed lender, uint256 tokenId);
    event NftLoanCollectionSet(uint256 indexed collection, bool whitelisted);
    event NftLoanProtocolFeeSet(uint256 oldBps, uint256 newBps);
    event NftLoanOriginationFeeSet(uint256 oldBps, uint256 newBps);
    event NftLoanMinAprSet(uint256 oldBps, uint256 newBps);
    event NftLoanStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
    /// @notice Offer `offerId` on one Sendling holds only while it carries exactly `pin` (`sendlingTravelHashOf`'s
    ///         hash) and at least `minFuel` Fuel.
    event NftLoanOfferPinned(uint256 indexed offerId, uint256 indexed tokenId, bytes32 pin, uint256 minFuel);
}

/**
 * @title LibSendNftLoan
 * @notice State of the nftLoan module: the original `NFTLending` + its admin sister
 *         as one namespace. Offers escrow ledger ETH, loans escrow one unique
 *         ledger id, and both sit in the module's ledger escrow, tracked by
 *         `ethHeld` and the `loanOfToken` custody index.
 * @dev    Ported from the original `NFTLending` and the original `NFTLendingAdmin`.
 */
library LibSendNftLoan {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.nftLoan")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x8833de241a473310509f0db2b563b6999f76acc4674dca188c48e4258ebe5800;

    bytes32 internal constant MODULE = "farms.nftLoan";

    // the original `NFTLending`
    uint256 internal constant MAX_OFFERS_PER_LENDER = 100;
    uint256 internal constant MAX_PRINCIPAL = 1000 ether;
    uint256 internal constant MIN_PRINCIPAL = 0.001 ether;
    uint256 internal constant MAX_APR_BPS = 50_000; // 500%
    uint256 internal constant MIN_DURATION = 1 days;
    uint256 internal constant MAX_DURATION = 365 days;
    uint256 internal constant MAX_PROTOCOL_FEE_BPS = 1_000; // 10% of interest
    uint256 internal constant BPS = 10_000;
    uint256 internal constant SECONDS_PER_YEAR = 365 days;
    uint256 internal constant GRACE_PERIOD = 1 hours;
    uint256 internal constant MIN_INTEREST_DURATION = 1 days;
    uint256 internal constant MIN_INTEREST_PRINCIPAL_BPS = 5;
    uint256 internal constant MAX_ORIGINATION_FEE_BPS = 200; // 2%
    uint256 internal constant MAX_MIN_APR_BPS = 1_000; // 10%
    uint256 internal constant MIN_OFFER_VALIDITY = 1 hours;
    uint256 internal constant MAX_OFFER_VALIDITY = 90 days;
    uint256 internal constant DEFAULT_PROTOCOL_FEE_BPS = 500; // script/DeployNFTLending.s.sol:23

    /// @custom:storage-location erc7201:send.farms.nftLoan
    struct Storage {
        bool initialized;
        uint256 protocolFeeBps;
        uint256 originationFeeBps;
        uint256 minAprBps;
        uint256 offerCount;
        uint256 loanCount;
        mapping(uint256 => NftLoanOffer) offers;
        mapping(uint256 => NftLoan) loans;
        mapping(uint256 => bool) whitelisted;
        uint256[] collections; // every collection ever whitelisted, for the UI
        mapping(uint256 => bool) listed;
        mapping(uint256 => uint256) activeLoansOf; // collection => active loans
        mapping(address => uint256) openOffersOf;
        uint256 openOffers; // reported, never capped (the griefing fix)
        mapping(address => uint256[]) offersOf;
        mapping(address => uint256[]) loansOfBorrower;
        mapping(address => uint256[]) loansOfLender;
        mapping(uint256 => uint256) loanOfToken; // ledger id => active loan escrowing it
        uint256 ethHeld; // offer principal + origination fees in the escrow
        // appended (the live world's offers keep their slots): an offer on one Sendling, what the lender committed to
        mapping(uint256 => bytes32) pinOf; // offer id => sendlingTravelHashOf's hash it holds for (0: no pin)
        mapping(uint256 => uint256) minFuelOf; // offer id => the least Fuel the Sendling must still carry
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

    function offer(uint256 offerId) internal view returns (NftLoanOffer storage o) {
        Storage storage st = s();
        if (offerId == 0 || offerId > st.offerCount) revert NftLoanNoSuchOffer(offerId);
        o = st.offers[offerId];
    }

    function loan(uint256 loanId) internal view returns (NftLoan storage l) {
        Storage storage st = s();
        if (loanId == 0 || loanId > st.loanCount) revert NftLoanNoSuchLoan(loanId);
        l = st.loans[loanId];
    }

    /// @notice Simple interest, rounded up:
    ///         ceil(principal × aprBps × elapsed / (10,000 × 365 days)).
    /// @dev Ported from the original `NFTLending`. Principal ≤ 1,000 ETH
    ///      and APR ≤ 500% keep the product far below 2²⁵⁶ for any elapsed time.
    function interest(uint256 principal, uint256 aprBps, uint256 elapsed) internal pure returns (uint256) {
        if (elapsed == 0) return 0;
        uint256 num = principal * aprBps * elapsed;
        uint256 den = BPS * SECONDS_PER_YEAR;
        return (num + den - 1) / den;
    }

    /// @notice Interest owed on `l` at `nowTs`, with the source's floor: once
    ///         any time has passed, at least one day of interest and at least
    ///         5 bps of principal.
    /// @dev Ported from the original `NFTLending`. Pause time no longer
    ///      stops the clock (see contracts/farms/README.md).
    function interestDue(NftLoan storage l, uint256 nowTs) internal view returns (uint256 i) {
        uint256 elapsed = nowTs > l.startTime ? nowTs - l.startTime : 0;
        if (elapsed == 0) return 0;
        i = interest(l.principal, l.aprBps, elapsed);
        uint256 minInterest = interest(l.principal, l.aprBps, MIN_INTEREST_DURATION);
        uint256 flatFloor = (l.principal * MIN_INTEREST_PRINCIPAL_BPS) / BPS;
        if (minInterest < flatFloor) minInterest = flatFloor;
        if (i < minInterest) i = minInterest;
    }

    function due(NftLoan storage l) internal view returns (NftLoanDue memory d) {
        d.principal = l.principal;
        d.repayBy = l.deadline + GRACE_PERIOD;
        if (l.status != NftLoanStatus.ACTIVE) return d;
        d.interest = interestDue(l, block.timestamp);
        d.protocolFee = (d.interest * l.protocolFeeBps) / BPS;
        d.total = d.principal + d.interest;
        d.lenderReceives = d.total - d.protocolFee;
        d.timeLeft = block.timestamp < d.repayBy ? d.repayBy - block.timestamp : 0;
        d.defaulted = block.timestamp > d.repayBy;
    }
}
