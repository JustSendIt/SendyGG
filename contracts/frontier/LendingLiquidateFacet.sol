// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrLending,
    ILendingEvents,
    LendingLiquidationQuote,
    LendingZeroAmount,
    LendingNoDebt,
    LendingHealthy,
    LendingRepayTooLarge
} from "./libraries/LibFrLending.sol";

/**
 * @title LendingLiquidateFacet
 * @notice The credit union's collections desk: anyone may repay part of an
 *         unhealthy loan (health factor below 1, at the oracle's 30-minute
 *         average) and take the borrower's collateral for it, plus a bonus.
 * @dev    A liquidation repays at most half the debt, or all of it when the
 *         health factor is below 0.95 or the debt is small. When the
 *         collateral cannot cover the repayment plus the bonus, the
 *         liquidator takes all of it for what it is worth, and the debt left
 *         over is written off: the pool's reserves absorb it first, then the
 *         lenders.
 *
 *         Liquidations wait for the sequencer beacon when it is installed
 *         (down, or inside its grace period after an outage, they revert),
 *         and stay open while the module is paused.
 */
contract LendingLiquidateFacet is Guarded {
    bytes32 private constant MODULE = LibFrLending.MODULE;

    /// @notice Repays up to `repayAmount` of `borrower`'s debt in pool
    ///         `asset` from the caller's ledger (`type(uint256).max` for as
    ///         much as allowed) and pays the caller collateral worth that
    ///         plus the pool's bonus.
    /// @return repaid What the caller paid.
    /// @return seized The collateral the caller received.
    function lendingLiquidate(uint256 asset, address borrower, uint256 repayAmount)
        external
        nonReentrant(MODULE)
        returns (uint256 repaid, uint256 seized)
    {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        LibFrLending.requireSequencer();
        LibFrLending.Position storage pos = LibFrLending.s().positions[asset][borrower];
        LendingLiquidationQuote memory q =
            LibFrLending.quote(asset, p, pos, p.borrowIndex, LibFrLending.twapPrice(), repayAmount);
        if (q.debt == 0) revert LendingNoDebt(borrower);
        if (!q.liquidatable) revert LendingHealthy(q.healthFactor);
        if (repayAmount != type(uint256).max && repayAmount > q.maxRepay) {
            revert LendingRepayTooLarge(repayAmount, q.maxRepay);
        }
        if (q.repay == 0 || q.seize == 0) revert LendingZeroAmount();
        (repaid, seized) = (q.repay, q.seize);

        address esc = LibFrLending.escrow();
        LibLedger.move(msg.sender, esc, asset, repaid);
        p.cash += repaid;
        LibFrLending.reduceDebt(p, pos, repaid, q.debt);
        pos.collateral -= seized;
        p.totalCollateral -= seized;
        LibLedger.move(esc, msg.sender, LibFrLending.other(asset), seized);
        emit ILendingEvents.LendingLiquidated(asset, msg.sender, borrower, repaid, seized, q.price);
        LibFrLending.writeOff(asset, p, pos, borrower);
        LibFrLending.untrackIfEmpty(asset, borrower);
    }
}
