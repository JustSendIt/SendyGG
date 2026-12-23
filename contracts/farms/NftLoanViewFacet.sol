// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {
    LibSendNftLoan,
    NftLoanOffer,
    NftLoan,
    NftLoanDue,
    NftLoanConfigView,
    NftLoanNoSuchOffer,
    NftLoanNoSuchLoan
} from "./libraries/LibSendNftLoan.sol";

/**
 * @title NftLoanViewFacet
 * @notice Read side of the nftLoan module for the game UI: offers and loans
 *         by id, by index and by account, the collateral index, the
 *         collection whitelist, what a repayment costs now and how long is
 *         left, and the module config.
 * @dev    Ported from the original `NFTLending` (getOffer, getLoan,
 *         calculateInterest, getRepaymentAmount, isDefaulted, offerCount,
 *         loanCount). Ids are 1-based; `…At(i)` takes a 0-based index.
 */
contract NftLoanViewFacet {
    function nftLoanOfferCount() external view returns (uint256) {
        return LibSendNftLoan.s().offerCount;
    }

    function nftLoanOffer(uint256 offerId) external view returns (NftLoanOffer memory) {
        return LibSendNftLoan.offer(offerId);
    }

    function nftLoanOfferAt(uint256 i) external view returns (NftLoanOffer memory) {
        if (i >= LibSendNftLoan.s().offerCount) revert NftLoanNoSuchOffer(i + 1);
        return LibSendNftLoan.s().offers[i + 1];
    }

    function nftLoanCount() external view returns (uint256) {
        return LibSendNftLoan.s().loanCount;
    }

    function nftLoanGet(uint256 loanId) external view returns (NftLoan memory) {
        return LibSendNftLoan.loan(loanId);
    }

    function nftLoanAt(uint256 i) external view returns (NftLoan memory) {
        if (i >= LibSendNftLoan.s().loanCount) revert NftLoanNoSuchLoan(i + 1);
        return LibSendNftLoan.s().loans[i + 1];
    }

    /// @notice Every offer `lender` ever made, oldest first (filter on `active`).
    function nftLoanOffersOf(address lender) external view returns (uint256[] memory) {
        return LibSendNftLoan.s().offersOf[lender];
    }

    /// @notice Every loan `borrower` ever took, oldest first (filter on `status`).
    function nftLoansOfBorrower(address borrower) external view returns (uint256[] memory) {
        return LibSendNftLoan.s().loansOfBorrower[borrower];
    }

    /// @notice Every loan `lender` ever funded, oldest first.
    function nftLoansOfLender(address lender) external view returns (uint256[] memory) {
        return LibSendNftLoan.s().loansOfLender[lender];
    }

    /// @notice The active loan escrowing ledger id `id`, or 0.
    function nftLoanOfToken(uint256 id) external view returns (uint256) {
        return LibSendNftLoan.s().loanOfToken[id];
    }

    /// @notice Every collection ever configured, with whether it is allowed now.
    /// @dev The first output is not called `keys`, which would shadow
    ///      `Result.keys()` in ethers.
    function nftLoanCollections()
        external
        view
        returns (uint256[] memory collectionKeys, bool[] memory whitelisted)
    {
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        collectionKeys = st.collections;
        whitelisted = new bool[](collectionKeys.length);
        for (uint256 i = 0; i < collectionKeys.length; ++i) {
            whitelisted[i] = st.whitelisted[collectionKeys[i]];
        }
    }

    function nftLoanIsWhitelisted(uint256 collection) external view returns (bool) {
        return LibSendNftLoan.s().whitelisted[collection];
    }

    function nftLoanActiveLoansOf(uint256 collection) external view returns (uint256) {
        return LibSendNftLoan.s().activeLoansOf[collection];
    }

    function nftLoanOpenOffersOf(address lender) external view returns (uint256) {
        return LibSendNftLoan.s().openOffersOf[lender];
    }

    /// @notice What repaying `loanId` costs this second, who gets what, the
    ///         last second it can be repaid, and whether it is in default.
    function nftLoanDue(uint256 loanId) external view returns (NftLoanDue memory) {
        return LibSendNftLoan.due(LibSendNftLoan.loan(loanId));
    }

    /// @notice Simple interest, rounded up, without the minimum-interest floor.
    function nftLoanInterest(uint256 principal, uint256 aprBps, uint256 elapsed) external pure returns (uint256) {
        return LibSendNftLoan.interest(principal, aprBps, elapsed);
    }

    function nftLoanConfig() external view returns (NftLoanConfigView memory c) {
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        c.protocolFeeBps = st.protocolFeeBps;
        c.originationFeeBps = st.originationFeeBps;
        c.minAprBps = st.minAprBps;
        c.maxProtocolFeeBps = LibSendNftLoan.MAX_PROTOCOL_FEE_BPS;
        c.maxOriginationFeeBps = LibSendNftLoan.MAX_ORIGINATION_FEE_BPS;
        c.maxMinAprBps = LibSendNftLoan.MAX_MIN_APR_BPS;
        c.maxAprBps = LibSendNftLoan.MAX_APR_BPS;
        c.minPrincipal = LibSendNftLoan.MIN_PRINCIPAL;
        c.maxPrincipal = LibSendNftLoan.MAX_PRINCIPAL;
        c.minDuration = LibSendNftLoan.MIN_DURATION;
        c.maxDuration = LibSendNftLoan.MAX_DURATION;
        c.minOfferValidity = LibSendNftLoan.MIN_OFFER_VALIDITY;
        c.maxOfferValidity = LibSendNftLoan.MAX_OFFER_VALIDITY;
        c.maxOffersPerLender = LibSendNftLoan.MAX_OFFERS_PER_LENDER;
        c.gracePeriod = LibSendNftLoan.GRACE_PERIOD;
        c.openOffers = st.openOffers;
        c.ethHeld = st.ethHeld;
        c.treasury = LibGuard.treasury();
        c.escrow = LibSendNftLoan.escrow();
    }
}
