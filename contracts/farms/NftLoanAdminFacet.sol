// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendNftCollection} from "./libraries/LibSendNftCollection.sol";
import {
    LibSendNftLoan,
    INftLoanEvents,
    NftLoanBadCollection,
    NftLoanActiveLoans,
    NftLoanFeeTooHigh,
    NftLoanOriginationFeeTooHigh,
    NftLoanMinAprTooHigh,
    NftLoanZeroAddress,
    NftLoanNothingToSweep
} from "./libraries/LibSendNftLoan.sol";

/**
 * @title NftLoanAdminFacet
 * @notice Diamond-owner settings of the nftLoan module: which collections may
 *         back loans, the protocol's share of interest, the origination fee,
 *         the minimum APR, and recovery of ids sent to the escrow by mistake.
 * @dev    Ported from the original `NFTLendingAdmin` (the EIP-170 sister) and the
 *         `apply*` hooks of the original `NFTLending` / :1754-1790. The
 *         sister's 24-hour and 48-hour propose/execute timelocks, its removal
 *         cancel limit and the admin-replacement flow are dropped: the
 *         diamond owner sets values directly (and could cut new code anyway).
 *         Fee changes never reach existing offers, which carry snapshots.
 */
contract NftLoanAdminFacet is Guarded {
    /// @notice Allows or forbids `collection` as collateral for new offers
    ///         and acceptances. Forbidding it is refused while it backs
    ///         active loans.
    /// @dev Ported from the original `NFTLending` (removal blocked by
    ///      active loans, :1495). Replaces the hard-coded mainnet whitelist
    ///      (:632-634).
    function nftLoanSetCollection(uint256 collection, bool whitelisted) external onlyOwner {
        if (!LibSendNftCollection.isCollection(collection)) revert NftLoanBadCollection(collection);
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        if (!whitelisted && st.activeLoansOf[collection] != 0) {
            revert NftLoanActiveLoans(collection, st.activeLoansOf[collection]);
        }
        st.whitelisted[collection] = whitelisted;
        if (!st.listed[collection]) {
            st.listed[collection] = true;
            st.collections.push(collection);
        }
        emit INftLoanEvents.NftLoanCollectionSet(collection, whitelisted);
    }

    /// @notice The protocol's share of interest (≤ 10%) for offers made from now on.
    /// @dev Ported from the original `NFTLending`.
    function nftLoanSetProtocolFee(uint256 bps) external onlyOwner {
        if (bps > LibSendNftLoan.MAX_PROTOCOL_FEE_BPS) revert NftLoanFeeTooHigh(bps);
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        emit INftLoanEvents.NftLoanProtocolFeeSet(st.protocolFeeBps, bps);
        st.protocolFeeBps = bps;
    }

    /// @notice The origination fee (≤ 2% of the deposit) lenders pay on new offers.
    /// @dev Ported from the original `NFTLending`.
    function nftLoanSetOriginationFee(uint256 bps) external onlyOwner {
        if (bps > LibSendNftLoan.MAX_ORIGINATION_FEE_BPS) revert NftLoanOriginationFeeTooHigh(bps);
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        emit INftLoanEvents.NftLoanOriginationFeeSet(st.originationFeeBps, bps);
        st.originationFeeBps = bps;
    }

    /// @notice The lowest APR (≤ 10%) a new offer may carry.
    /// @dev Ported from the original `NFTLending`.
    function nftLoanSetMinApr(uint256 bps) external onlyOwner {
        if (bps > LibSendNftLoan.MAX_MIN_APR_BPS) revert NftLoanMinAprTooHigh(bps);
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        emit INftLoanEvents.NftLoanMinAprSet(st.minAprBps, bps);
        st.minAprBps = bps;
    }

    /// @notice Sends an id that reached the escrow outside a loan to `to`: a
    ///         unique id that is not active collateral, or the escrow's
    ///         balance of a fungible id above what offers track.
    /// @dev Ported from the original `NFTLending` (sweep of an
    ///      unsolicited NFT, never of escrowed collateral) as one owner call.
    function nftLoanSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert NftLoanZeroAddress();
        LibSendNftLoan.Storage storage st = LibSendNftLoan.s();
        address esc = LibSendNftLoan.escrow();
        if (LibLedger.isUnique(id)) {
            if (LibLedger.ownerOf(id) != esc || st.loanOfToken[id] != 0) revert NftLoanNothingToSweep(id);
            amount = 1;
        } else {
            uint256 tracked = id == LibLedger.ETH ? st.ethHeld : 0;
            uint256 balance = LibLedger.balanceOf(esc, id);
            if (balance <= tracked) revert NftLoanNothingToSweep(id);
            amount = balance - tracked;
        }
        LibLedger.move(esc, to, id, amount);
        emit INftLoanEvents.NftLoanStrandedSwept(id, to, amount);
    }
}
