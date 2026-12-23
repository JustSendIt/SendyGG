// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrLendVault,
    ILendVaultEvents,
    LendVaultTerms,
    LendVaultLoan,
    LendVaultStatus,
    LendVaultLtvTooHigh,
    LendVaultAprTooHigh,
    LendVaultBadDuration,
    LendVaultFloorTooHigh,
    LendVaultFeeTooHigh,
    LendVaultCapTooHigh,
    LendVaultBadHallPrice,
    LendVaultNotInHall,
    LendVaultZeroAddress,
    LendVaultNothingToSweep
} from "./libraries/LibFrLendVault.sol";

/**
 * @title LendVaultAdminFacet
 * @notice The diamond owner's levers on the pooled vault: lending terms and
 *         the floor for each collection, the fees, the deposit cap, the hall's
 *         asking prices, and returning what reached the escrow by mistake.
 *         Every setter is bounded and takes effect at once; terms and fees
 *         reach new loans only (a loan keeps the APR, origination fee and
 *         interest fee it was drawn at).
 */
contract LendVaultAdminFacet is Guarded {
    /// @notice Opens or closes `collection` (heroes, gear, or one drop) for
    ///         new loans, at `ltvBps` of its floor (≤ 50%), `aprBps` a year
    ///         (≤ 200%) and loans of `duration` (1 to 365 days). Closing it
    ///         leaves running loans as they are.
    function lendVaultSetTerms(uint256 collection, bool enabled, uint256 ltvBps, uint256 aprBps, uint256 duration)
        external
        onlyOwner
    {
        LibFrLendVault.checkCollectionKey(collection);
        if (ltvBps > LibFrLendVault.MAX_LTV_BPS) revert LendVaultLtvTooHigh(ltvBps);
        if (aprBps > LibFrLendVault.MAX_APR_BPS) revert LendVaultAprTooHigh(aprBps);
        if (duration < LibFrLendVault.MIN_LOAN_DURATION || duration > LibFrLendVault.MAX_LOAN_DURATION) {
            revert LendVaultBadDuration(duration);
        }
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        LendVaultTerms storage t = st.terms[collection];
        t.enabled = enabled;
        t.ltvBps = ltvBps;
        t.aprBps = aprBps;
        t.duration = duration;
        if (!st.listed[collection]) {
            st.listed[collection] = true;
            st.collections.push(collection);
        }
        emit ILendVaultEvents.LendVaultTermsSet(collection, enabled, ltvBps, aprBps, duration);
    }

    /// @notice Publishes the owner's valuation of one NFT of `collection`
    ///         (at most 10,000 ETH). Nothing on chain can check it, so it is
    ///         believed for 6 hours only: after that, borrowing against the
    ///         collection is closed until the next push. 0 closes it now.
    function lendVaultPushFloor(uint256 collection, uint256 floorWei) external onlyOwner {
        LibFrLendVault.checkCollectionKey(collection);
        if (floorWei > LibFrLendVault.MAX_FLOOR_WEI) revert LendVaultFloorTooHigh(floorWei);
        LendVaultTerms storage t = LibFrLendVault.s().terms[collection];
        t.floorWei = floorWei;
        t.floorUpdatedAt = block.timestamp;
        emit ILendVaultEvents.LendVaultFloorPushed(collection, floorWei, block.timestamp);
    }

    /// @notice The treasury's fees on new draws and on interest paid: an
    ///         origination fee (≤ 1% of the draw) and a share of interest
    ///         (≤ 20%). Both start at zero.
    function lendVaultSetFees(uint256 originationFeeBps, uint256 interestFeeBps) external onlyOwner {
        if (originationFeeBps > LibFrLendVault.MAX_ORIGINATION_FEE_BPS) revert LendVaultFeeTooHigh(originationFeeBps);
        if (interestFeeBps > LibFrLendVault.MAX_INTEREST_FEE_BPS) revert LendVaultFeeTooHigh(interestFeeBps);
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        st.originationFeeBps = originationFeeBps;
        st.interestFeeBps = interestFeeBps;
        emit ILendVaultEvents.LendVaultFeesSet(originationFeeBps, interestFeeBps);
    }

    /// @notice The most the vault may hold and lend (≤ 100,000 ETH): a cap on
    ///         the depositors' exposure, not a promise of demand.
    function lendVaultSetDepositCap(uint256 cap) external onlyOwner {
        if (cap > LibFrLendVault.MAX_DEPOSIT_CAP) revert LendVaultCapTooHigh(cap);
        LibFrLendVault.s().depositCap = cap;
        emit ILendVaultEvents.LendVaultDepositCapSet(cap);
    }

    /// @notice Reprices a hall NFT (0.01 to 10,000 ETH): lower to clear it,
    ///         higher to try for a surplus, which goes to its old borrower.
    ///         The entry price follows: deposits pay for what the sale would
    ///         recover at the new price.
    function lendVaultSetHallPrice(uint256 loanId, uint256 price) external onlyOwner {
        LendVaultLoan storage l = LibFrLendVault.loan(loanId);
        if (l.status != LendVaultStatus.IN_HALL) revert LendVaultNotInHall(loanId);
        if (price < LibFrLendVault.MIN_PRINCIPAL || price > LibFrLendVault.MAX_FLOOR_WEI) {
            revert LendVaultBadHallPrice(price);
        }
        // the entry price counts what the sale would recover: min(price, debt)
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        uint256 debt = l.hallDebt;
        st.hallRecoverable = st.hallRecoverable - (l.hallPrice < debt ? l.hallPrice : debt) + (price < debt ? price : debt);
        l.hallPrice = price;
        emit ILendVaultEvents.LendVaultHallPriceSet(loanId, price);
    }

    /// @notice Sends what reached the escrow outside the vault's books to
    ///         `to`: ETH above `idle`, any other fungible id the escrow holds,
    ///         or an NFT that no loan or hall entry holds.
    function lendVaultSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert LendVaultZeroAddress();
        LibFrLendVault.Storage storage st = LibFrLendVault.s();
        address esc = LibFrLendVault.escrow();
        if (LibLedger.isUnique(id)) {
            if (LibLedger.ownerOf(id) != esc || st.loanOfToken[id] != 0) revert LendVaultNothingToSweep(id);
            amount = 1;
        } else {
            uint256 tracked = id == LibLedger.ETH ? st.idle : 0;
            uint256 balance = LibLedger.balanceOf(esc, id);
            if (balance <= tracked) revert LendVaultNothingToSweep(id);
            amount = balance - tracked;
        }
        LibLedger.move(esc, to, id, amount);
        emit ILendVaultEvents.LendVaultStrandedSwept(id, to, amount);
    }
}
