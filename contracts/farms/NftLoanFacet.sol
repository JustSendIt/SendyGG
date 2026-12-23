// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendlingIds} from "../sendlings/libraries/LibSendlingIds.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendNftCollection} from "./libraries/LibSendNftCollection.sol";
import {
    LibSendNftLoan,
    INftLoanEvents,
    NftLoanOffer,
    NftLoan,
    NftLoanStatus,
    NftLoanCollectionNotWhitelisted,
    NftLoanWrongCollection,
    NftLoanNoSuchToken,
    NftLoanBadExpiry,
    NftLoanPrincipalTooSmall,
    NftLoanPrincipalTooLarge,
    NftLoanAprTooHigh,
    NftLoanAprTooLow,
    NftLoanDurationTooShort,
    NftLoanDurationTooLong,
    NftLoanTooManyOffers,
    NftLoanOfferNotActive,
    NftLoanOfferExpired,
    NftLoanNotLender,
    NftLoanSelfDeal,
    NftLoanWrongToken,
    NftLoanNotTokenOwner,
    NftLoanNotActive,
    NftLoanNotBorrower,
    NftLoanTooRecent,
    NftLoanRepayWindowClosed,
    NftLoanNotDefaulted,
    NftLoanSendlingChanged,
    NftLoanSendlingNeedsToken,
    NftLoanSendlingNeedsPin
} from "./libraries/LibSendNftLoan.sol";

/// @notice Toy Box `tokenId` is being opened (`sendlingStageOf` 2: its seed may already be known to its holder), so it
///         takes no loan offer and is never pledged into one.
error NftLoanBoxOpening(uint256 tokenId);

/**
 * @title NftLoanFacet
 * @notice Peer-to-peer ledger-ETH loans against one NFT. A lender posts an
 *         offer (principal, APR, duration, expiry) for one token or for any
 *         token of a whitelisted collection; the holder of a matching NFT
 *         accepts by pledging it into the module's escrow and receives the
 *         principal; the borrower repays principal plus pro-rated interest
 *         before the deadline (plus one hour of grace) and gets the NFT back,
 *         otherwise the lender takes the NFT.
 * @dev    Ported from the original `NFTLending`. There is no oracle, no
 *         early liquidation, no partial repayment and loans cannot be
 *         transferred, as in the source. Pause (key `farms.nftLoan`) stops
 *         new offers and acceptances only; cancelling, repaying and claiming
 *         a default always work, and a pause no longer moves deadlines or
 *         stops interest (the source's pause accounting is dropped, see
 *         contracts/farms/README.md).
 */
contract NftLoanFacet is Guarded {
    bytes32 private constant MODULE = LibSendNftLoan.MODULE;
    uint8 private constant STAGE_OPENING = 2; // ISendlingView.sendlingStageOf: a Toy Box being opened
    uint256 private constant STAGE_GAS = 50_000; // sendlingStageOf reads one record

    /// @notice Escrows `principal` of the caller's ledger ETH (send it as
    ///         `msg.value` or deposit it first) as a loan offer.
    /// @dev Ported from the original `NFTLending`: principal 0.001–1,000
    ///      ETH, APR between `minAprBps` and 500%, duration 1–365 days, expiry
    ///      1 hour to 90 days out, at most 100 open offers per lender. The
    ///      origination fee is taken out of the deposit and escrowed with it.
    ///      FIX (explainer "griefable global offer cap"): the 10,000-offer
    ///      global cap (:144, :710) is gone, so expired offers cannot block
    ///      anyone else's.
    /// @param tokenId one token of `collection`, or 0 for any token of it. Never the Sendling collection: an offer on
    ///        a Sendling is made with `nftLoanCreateOfferPinned`, so the lender commits to what it was shown.
    function nftLoanCreateOffer(
        uint256 collection,
        uint256 tokenId,
        uint256 principal,
        uint256 aprBps,
        uint256 duration,
        uint64 expiry
    ) external payable whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 offerId) {
        if (LibSendlingIds.isSendling(collection)) revert NftLoanSendlingNeedsPin();
        offerId = _create(collection, tokenId, principal, aprBps, duration, expiry);
    }

    /// @notice An offer on one Sendling (`tokenId` of the Sendling collection), as `nftLoanCreateOffer`, that holds
    ///         only while the Sendling carries exactly what the lender was shown: `pin` must be its
    ///         `sendlingTravelHashOf` hash now (its stage, what it wears that travels, its pocket), and it must carry
    ///         at least `minFuel` Fuel now and at acceptance (Fuel is a floor, never exact: anyone may add Fuel). So a
    ///         holder who strips it before the offer lands, or before accepting, is refused. A Toy Box being opened
    ///         (`sendlingStageOf` 2) takes no offer (`NftLoanBoxOpening`), as on Bazaar Offers: its seed may already be
    ///         known to its holder, who could then pledge it only once its ten choices turn out poor. A sealed box and
    ///         an opened one (its choices fixed and public) may be pinned like a Sendling.
    function nftLoanCreateOfferPinned(
        uint256 collection,
        uint256 tokenId,
        uint256 principal,
        uint256 aprBps,
        uint256 duration,
        uint64 expiry,
        bytes32 pin,
        uint256 minFuel
    ) external payable whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 offerId) {
        if (!LibSendlingIds.isSendling(collection) || tokenId == 0) revert NftLoanSendlingNeedsToken();
        _refuseOpening(0, tokenId);
        (bool readable, bytes32 hash, uint256 fuel) = _travelHash(tokenId);
        if (!readable || pin == bytes32(0) || hash != pin || fuel < minFuel) revert NftLoanSendlingChanged(0, tokenId);
        offerId = _create(collection, tokenId, principal, aprBps, duration, expiry);
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        st.pinOf[offerId] = pin;
        st.minFuelOf[offerId] = minFuel;
        emit INftLoanEvents.NftLoanOfferPinned(offerId, tokenId, pin, minFuel);
    }

    /// @notice What offer `offerId` on one Sendling holds for: `sendlingTravelHashOf`'s hash and the least Fuel
    ///         (0, 0: an offer with no pin).
    function nftLoanOfferPin(uint256 offerId) external view returns (bytes32 pin, uint256 minFuel) {
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        return (st.pinOf[offerId], st.minFuelOf[offerId]);
    }

    function _create(
        uint256 collection,
        uint256 tokenId,
        uint256 principal,
        uint256 aprBps,
        uint256 duration,
        uint64 expiry
    ) private returns (uint256 offerId) {
        LibLedger.wrapValue();
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        if (expiry < block.timestamp + LibSendNftLoan.MIN_OFFER_VALIDITY
                || expiry > block.timestamp + LibSendNftLoan.MAX_OFFER_VALIDITY) revert NftLoanBadExpiry(expiry);
        if (principal < LibSendNftLoan.MIN_PRINCIPAL) revert NftLoanPrincipalTooSmall(principal);
        if (principal > LibSendNftLoan.MAX_PRINCIPAL) revert NftLoanPrincipalTooLarge(principal);
        if (aprBps > LibSendNftLoan.MAX_APR_BPS) revert NftLoanAprTooHigh(aprBps);
        if (aprBps < st.minAprBps) revert NftLoanAprTooLow(aprBps, st.minAprBps);
        if (duration < LibSendNftLoan.MIN_DURATION) revert NftLoanDurationTooShort(duration);
        if (duration > LibSendNftLoan.MAX_DURATION) revert NftLoanDurationTooLong(duration);
        if (!st.whitelisted[collection]) revert NftLoanCollectionNotWhitelisted(collection);
        if (tokenId != 0) {
            if (LibSendNftCollection.collectionOf(tokenId) != collection) {
                revert NftLoanWrongCollection(tokenId, collection);
            }
            if (LibLedger.ownerOf(tokenId) == address(0)) revert NftLoanNoSuchToken(tokenId);
        }
        if (st.openOffersOf[msg.sender] >= LibSendNftLoan.MAX_OFFERS_PER_LENDER) revert NftLoanTooManyOffers(msg.sender);

        LibLedger.move(msg.sender, LibSendNftLoan.escrow(), LibLedger.ETH, principal);
        st.ethHeld += principal;
        uint256 originationFee = (principal * st.originationFeeBps) / LibSendNftLoan.BPS;

        offerId = ++st.offerCount;
        NftLoanOffer storage o = st.offers[offerId];
        o.id = offerId;
        o.lender = msg.sender;
        o.collection = collection;
        o.tokenId = tokenId;
        o.principal = principal - originationFee;
        o.originationFee = originationFee;
        o.feeTo = LibGuard.treasury();
        o.aprBps = aprBps;
        o.duration = duration;
        o.expiry = expiry;
        o.protocolFeeBps = uint16(st.protocolFeeBps);
        o.active = true;
        o.createdAt = block.timestamp;
        st.openOffersOf[msg.sender] += 1;
        st.openOffers += 1;
        st.offersOf[msg.sender].push(offerId);
        emit INftLoanEvents.NftLoanOfferCreated(
            offerId, msg.sender, collection, tokenId, o.principal, aprBps, duration, expiry
        );
    }

    /// @notice Withdraws an open offer and refunds its whole deposit (principal
    ///         + escrowed origination fee). Works while paused and after expiry.
    /// @dev Ported from the original `NFTLending`.
    function nftLoanCancelOffer(uint256 offerId) external nonReentrant(MODULE) {
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        NftLoanOffer storage o = LibSendNftLoan.offer(offerId);
        if (!o.active) revert NftLoanOfferNotActive(offerId);
        if (o.lender != msg.sender) revert NftLoanNotLender(offerId, msg.sender);
        o.active = false;
        st.openOffersOf[msg.sender] -= 1;
        st.openOffers -= 1;
        uint256 refund = o.principal + o.originationFee;
        o.originationFee = 0;
        st.ethHeld -= refund;
        LibLedger.move(LibSendNftLoan.escrow(), msg.sender, LibLedger.ETH, refund);
        emit INftLoanEvents.NftLoanOfferCancelled(offerId, msg.sender, refund);
    }

    /// @notice Pledges `tokenId` against an offer: the NFT goes into escrow,
    ///         the principal to the caller, the origination fee to the
    ///         treasury the offer recorded.
    /// @dev Ported from the original `NFTLending`. A cut in the
    ///      origination rate since the offer applies, a rise does not
    ///      (:836-845). The caller must hold the NFT and not be the lender.
    ///      A Sendling offer's token must still match its pin and Fuel floor,
    ///      and is never a Toy Box being opened (`NftLoanBoxOpening`).
    /// @param tokenId the offer's token, or any token of its collection for a
    ///        collection-wide offer
    function nftLoanAccept(uint256 offerId, uint256 tokenId)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 loanId)
    {
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        NftLoanOffer storage o = LibSendNftLoan.offer(offerId);
        if (!o.active) revert NftLoanOfferNotActive(offerId);
        if (block.timestamp > o.expiry) revert NftLoanOfferExpired(offerId, o.expiry);
        if (msg.sender == o.lender) revert NftLoanSelfDeal();
        if (!st.whitelisted[o.collection]) revert NftLoanCollectionNotWhitelisted(o.collection);
        if (o.tokenId != 0 && tokenId != o.tokenId) revert NftLoanWrongToken(offerId, tokenId);
        if (LibSendNftCollection.collectionOf(tokenId) != o.collection) {
            revert NftLoanWrongCollection(tokenId, o.collection);
        }
        if (LibLedger.ownerOf(tokenId) != msg.sender) revert NftLoanNotTokenOwner(tokenId, msg.sender);
        LibSendNftCollection.enforceIdleIfHero(tokenId);
        if (LibSendlingIds.isSendling(o.collection)) {
            // never a box being opened (whatever the pin says); then one exact Sendling, as the lender was shown it:
            // the same stage, kept outfit and pocket, at least the Fuel
            _refuseOpening(offerId, tokenId);
            bytes32 pin = st.pinOf[offerId];
            (bool readable, bytes32 hash, uint256 fuel) = _travelHash(tokenId);
            if (pin == bytes32(0) || !readable || hash != pin || fuel < st.minFuelOf[offerId]) {
                revert NftLoanSendlingChanged(offerId, tokenId);
            }
        }

        uint256 principal = o.principal;
        uint256 originationFee = o.originationFee;
        if (originationFee != 0) {
            uint256 gross = principal + originationFee;
            uint256 liveFee = (gross * st.originationFeeBps) / LibSendNftLoan.BPS;
            if (liveFee < originationFee) {
                principal = gross - liveFee;
                originationFee = liveFee;
            }
        }
        o.active = false;
        o.originationFee = 0;
        st.openOffersOf[o.lender] -= 1;
        st.openOffers -= 1;

        loanId = ++st.loanCount;
        o.loanId = loanId;
        NftLoan storage l = st.loans[loanId];
        l.id = loanId;
        l.offerId = offerId;
        l.borrower = msg.sender;
        l.lender = o.lender;
        l.tokenId = tokenId;
        l.collection = o.collection;
        l.principal = principal;
        l.aprBps = o.aprBps;
        l.protocolFeeBps = o.protocolFeeBps;
        l.startTime = block.timestamp;
        l.deadline = block.timestamp + o.duration;
        l.status = NftLoanStatus.ACTIVE;
        st.loanOfToken[tokenId] = loanId;
        st.activeLoansOf[o.collection] += 1;
        st.loansOfBorrower[msg.sender].push(loanId);
        st.loansOfLender[o.lender].push(loanId);

        address esc = LibSendNftLoan.escrow();
        LibLedger.move(msg.sender, esc, tokenId, 1);
        st.ethHeld -= principal + originationFee;
        if (originationFee != 0) {
            LibLedger.move(esc, o.feeTo, LibLedger.ETH, originationFee);
            emit INftLoanEvents.NftLoanOriginationFeeCollected(loanId, o.feeTo, originationFee);
        }
        LibLedger.move(esc, msg.sender, LibLedger.ETH, principal);
        emit INftLoanEvents.NftLoanAccepted(loanId, offerId, msg.sender, o.lender, tokenId, principal, l.deadline);
    }

    /// @notice Repays principal + interest from the caller's ledger ETH (send
    ///         it as `msg.value` or deposit it first) and returns the NFT.
    ///         Anything sent above the amount due stays in the caller's
    ///         ledger balance. Open while the module is paused.
    /// @dev Ported from the original `NFTLending`: borrower only, not in
    ///      the second the loan started, at most `deadline + 1 hour`. The
    ///      protocol takes the offer's snapshotted share of the interest
    ///      (:1060-1062) and the live treasury receives it.
    /// @return total principal + interest paid
    function nftLoanRepay(uint256 loanId) external payable nonReentrant(MODULE) returns (uint256 total) {
        // Repayment ETH is accepted even while the ledger is paused: the
        // deadline keeps running, so a pause must not hand the lender the NFT.
        LibLedger.wrapValueEvenIfPaused();
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        NftLoan storage l = LibSendNftLoan.loan(loanId);
        if (l.status != NftLoanStatus.ACTIVE) revert NftLoanNotActive(loanId);
        if (msg.sender != l.borrower) revert NftLoanNotBorrower(loanId, msg.sender);
        if (block.timestamp == l.startTime) revert NftLoanTooRecent(loanId);
        uint256 repayBy = l.deadline + LibSendNftLoan.GRACE_PERIOD;
        if (block.timestamp > repayBy) revert NftLoanRepayWindowClosed(loanId, repayBy);

        uint256 interest = LibSendNftLoan.interestDue(l, block.timestamp);
        uint256 fee = (interest * l.protocolFeeBps) / LibSendNftLoan.BPS;
        total = l.principal + interest;
        l.status = NftLoanStatus.REPAID;
        l.interestPaid = interest;
        l.protocolFeePaid = fee;
        l.closedAt = block.timestamp;
        st.activeLoansOf[l.collection] -= 1;
        delete st.loanOfToken[l.tokenId];

        LibLedger.move(msg.sender, l.lender, LibLedger.ETH, total - fee);
        if (fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.ETH, fee);
        LibLedger.move(LibSendNftLoan.escrow(), msg.sender, l.tokenId, 1);
        emit INftLoanEvents.NftLoanRepaid(loanId, msg.sender, l.principal, interest, fee);
        // A loan that ran its course (a day, or to its deadline if sooner) earns both sides Send Power: a loan
        // taken and repaid in the next block, between two wallets of one player, earns nothing.
        uint256 ran = l.startTime + 1 days < l.deadline ? l.startTime + 1 days : l.deadline;
        if (block.timestamp >= ran) {
            LibSendPower.earn(msg.sender, LibSendPower.NFT_LOAN_REPAY, LibSendPower.ref1(loanId));
            LibSendPower.earn(l.lender, LibSendPower.NFT_LOAN_LEND, LibSendPower.ref1(loanId));
        }
    }

    /// @notice After the deadline plus one hour, the lender takes the NFT.
    ///         Open while the module is paused.
    /// @dev Ported from the original `NFTLending` without the sequencer
    ///      check and the "paused for less than 7 days" block (dropped with
    ///      the pause accounting).
    function nftLoanClaimDefault(uint256 loanId) external nonReentrant(MODULE) {
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        NftLoan storage l = LibSendNftLoan.loan(loanId);
        if (l.status != NftLoanStatus.ACTIVE) revert NftLoanNotActive(loanId);
        if (msg.sender != l.lender) revert NftLoanNotLender(loanId, msg.sender);
        uint256 repayBy = l.deadline + LibSendNftLoan.GRACE_PERIOD;
        if (block.timestamp <= repayBy) revert NftLoanNotDefaulted(loanId, repayBy + 1);
        l.status = NftLoanStatus.DEFAULTED;
        l.closedAt = block.timestamp;
        st.activeLoansOf[l.collection] -= 1;
        delete st.loanOfToken[l.tokenId];
        LibLedger.move(LibSendNftLoan.escrow(), msg.sender, l.tokenId, 1);
        emit INftLoanEvents.NftLoanDefaultClaimed(loanId, msg.sender, l.tokenId);
    }

    /// @dev Refuses Toy Box `tokenId` while it is being opened (`NftLoanBoxOpening`, as Bazaar Offers' `OffersBoxOpening`),
    ///      by a bounded self-call of ISendlingView.sendlingStageOf; a stage that can't be read is refused as a changed
    ///      Sendling (`NftLoanSendlingChanged(offerId, tokenId)`).
    function _refuseOpening(uint256 offerId, uint256 tokenId) private view {
        (bool ok, bytes memory ret) =
            address(this).staticcall{gas: STAGE_GAS}(abi.encodeWithSignature("sendlingStageOf(uint256)", tokenId));
        if (!ok || ret.length != 32) revert NftLoanSendlingChanged(offerId, tokenId);
        if (uint256(bytes32(ret)) == STAGE_OPENING) revert NftLoanBoxOpening(tokenId);
    }

    /// @dev ISendlingView.sendlingTravelHashOf by a bounded self-call: its hash and its Fuel (unreadable without the
    ///      Sendlings module, or when it doesn't answer in the shape asked).
    function _travelHash(uint256 tokenId) private view returns (bool readable, bytes32 hash, uint256 fuel) {
        (bool ok, bytes memory ret) =
            address(this).staticcall{gas: 1_500_000}(abi.encodeWithSignature("sendlingTravelHashOf(uint256)", tokenId));
        if (!ok || ret.length != 96) return (false, bytes32(0), 0);
        return abi.decode(ret, (bool, bytes32, uint256));
    }
}
