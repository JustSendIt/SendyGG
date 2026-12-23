// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrLendVault,
    LendVaultLoan,
    LendVaultTerms,
    LendVaultSummary,
    LendVaultLimits,
    LendVaultTermsView,
    LendVaultAccount,
    LendVaultDue
} from "./libraries/LibFrLendVault.sol";

/**
 * @title LendVaultViewFacet
 * @notice Read side of the pooled vault: its books and both share prices, every
 *         collection's terms with the live borrowing ceiling, each loan and
 *         what clearing it costs now, the hall, a depositor's position and
 *         the previews of every share conversion. Loan ids are 1-based.
 */
contract LendVaultViewFacet {
    function lendVaultSummary() external view returns (LendVaultSummary memory v) {
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        v.idle = st.idle;
        v.principalOutstanding = st.principalOutstanding;
        v.seizedPrincipal = st.seizedPrincipal;
        v.totalAssets = LibFrLendVault.totalAssets();
        v.unpaidInterest = LibFrLendVault.unpaidInterest();
        v.hallRecoverable = st.hallRecoverable;
        v.entryAssets = v.totalAssets + v.unpaidInterest + v.hallRecoverable;
        v.totalShares = LibFrLendVault.totalShares();
        v.shareId = LibFrLendVault.SHARE_ID;
        v.depositCap = st.depositCap;
        v.paused = LibGuard.s().paused[LibFrLendVault.MODULE];
        v.maxDeposit = LibFrLendVault.maxDeposit(v.paused);
        v.utilisationBps = v.totalAssets == 0 ? 0 : (st.principalOutstanding * LibFrLendVault.BPS) / v.totalAssets;
        v.activeLoans = st.active.length;
        v.hallCount = st.hall.length;
        v.loanCount = st.loanCount;
        v.frozen = LibFrLendVault.hasOverdueLoan();
        v.originationFeeBps = st.originationFeeBps;
        v.interestFeeBps = st.interestFeeBps;
        v.totalBorrowed = st.totalBorrowed;
        v.totalInterestEarned = st.totalInterestEarned;
        v.totalWrittenOff = st.totalWrittenOff;
        v.totalRecovered = st.totalRecovered;
        v.escrow = LibFrLendVault.escrow();
        v.treasury = LibGuard.treasury();
    }

    function lendVaultLimits() external pure returns (LendVaultLimits memory v) {
        v.maxLtvBps = LibFrLendVault.MAX_LTV_BPS;
        v.maxAprBps = LibFrLendVault.MAX_APR_BPS;
        v.maxOriginationFeeBps = LibFrLendVault.MAX_ORIGINATION_FEE_BPS;
        v.maxInterestFeeBps = LibFrLendVault.MAX_INTEREST_FEE_BPS;
        v.minLoanDuration = LibFrLendVault.MIN_LOAN_DURATION;
        v.maxLoanDuration = LibFrLendVault.MAX_LOAN_DURATION;
        v.minPrincipal = LibFrLendVault.MIN_PRINCIPAL;
        v.maxFloorWei = LibFrLendVault.MAX_FLOOR_WEI;
        v.maxDepositCap = LibFrLendVault.MAX_DEPOSIT_CAP;
        v.floorMaxAge = LibFrLendVault.FLOOR_MAX_AGE;
        v.seizeGrace = LibFrLendVault.SEIZE_GRACE;
        v.maxActiveLoans = LibFrLendVault.MAX_ACTIVE_LOANS;
        v.virtualShares = LibFrLendVault.VIRTUAL_SHARES;
        v.shareDecimals = LibFrLendVault.SHARE_DECIMALS;
    }

    /// @notice Every collection that ever had terms, oldest first.
    function lendVaultCollections() external view returns (uint256[] memory) {
        return LibFrLendVault.s().collections;
    }

    function lendVaultTerms(uint256 collection) external view returns (LendVaultTermsView memory v) {
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        LendVaultTerms storage t = st.terms[collection];
        v.collection = collection;
        v.enabled = t.enabled;
        v.ltvBps = t.ltvBps;
        v.aprBps = t.aprBps;
        v.duration = t.duration;
        v.floorWei = t.floorWei;
        v.floorUpdatedAt = t.floorUpdatedAt;
        v.hasFloor = t.floorUpdatedAt != 0 && t.floorWei != 0;
        v.staleAt = t.floorUpdatedAt == 0 ? 0 : t.floorUpdatedAt + LibFrLendVault.FLOOR_MAX_AGE;
        v.fresh = v.hasFloor && block.timestamp <= v.staleAt;
        v.maxPrincipal = LibFrLendVault.maxPrincipal(collection);
        v.activeLoans = st.activeLoansOf[collection];
    }

    function lendVaultLoanCount() external view returns (uint256) {
        return LibFrLendVault.s().loanCount;
    }

    function lendVaultLoan(uint256 loanId) external view returns (LendVaultLoan memory) {
        return LibFrLendVault.loan(loanId);
    }

    /// @notice Every loan `borrower` ever drew, oldest first.
    function lendVaultLoansOf(address borrower) external view returns (uint256[] memory) {
        return LibFrLendVault.s().loansOf[borrower];
    }

    /// @notice The ids of the loans still running.
    function lendVaultActiveLoans() external view returns (uint256[] memory) {
        return LibFrLendVault.s().active;
    }

    /// @notice The ids of the loans whose NFTs wait in the hall.
    function lendVaultHall() external view returns (uint256[] memory) {
        return LibFrLendVault.s().hall;
    }

    /// @notice The running or hall loan holding NFT `id`, or 0.
    function lendVaultLoanOfToken(uint256 id) external view returns (uint256) {
        return LibFrLendVault.s().loanOfToken[id];
    }

    function lendVaultDue(uint256 loanId) external view returns (LendVaultDue memory) {
        return LibFrLendVault.due(LibFrLendVault.loan(loanId));
    }

    /// @notice True while a loan is past its deadline and not yet repaid or
    ///         seized (deposits and withdrawals wait).
    function lendVaultHasOverdueLoan() external view returns (bool) {
        return LibFrLendVault.hasOverdueLoan();
    }

    function lendVaultAccount(address account) external view returns (LendVaultAccount memory v) {
        v.shares = LibLedger.balanceOf(account, LibFrLendVault.SHARE_ID);
        v.assets = LibFrLendVault.assetsOut(v.shares);
        v.maxRedeem = LibFrLendVault.maxRedeem(account);
        v.maxWithdraw = LibFrLendVault.maxWithdraw(account);
    }

    /// @notice Shares a deposit of `assets` mints now, at the entry price (rounded down).
    function lendVaultPreviewDeposit(uint256 assets) external view returns (uint256) {
        return LibFrLendVault.sharesIn(assets);
    }

    /// @notice ETH a redemption of `shares` pays now, at the exit price (rounded down).
    function lendVaultPreviewRedeem(uint256 shares) external view returns (uint256) {
        return LibFrLendVault.assetsOut(shares);
    }

    /// @notice Shares a withdrawal of `assets` burns now, at the exit price (rounded up).
    function lendVaultPreviewWithdraw(uint256 assets) external view returns (uint256) {
        return LibFrLendVault.sharesOutUp(assets);
    }
}
