// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrLending,
    ILendingEvents,
    LendingZeroAddress,
    LendingRiskOutOfRange,
    LendingRatesOutOfRange,
    LendingCapOutOfRange,
    LendingReservesTooLow,
    LendingNothingToSweep
} from "./libraries/LibFrLending.sol";

/**
 * @title LendingAdminFacet
 * @notice The credit union's board room: the owner sets each pool's risk
 *         (LTV, liquidation threshold and bonus), its interest rates and its
 *         caps, each within fixed bounds and at once, pays the reserves to
 *         the treasury and sweeps value that reached the escrow outside the
 *         books.
 * @dev    Risk bounds: LTV at most 80%, below the liquidation threshold
 *         (at most 90%), a bonus of 1% to 15%, and threshold × (1 + bonus)
 *         below 100%, so a liquidation at the line never takes more
 *         collateral than there is. Lowering the threshold can make
 *         positions liquidatable at once; that is the owner's call.
 */
contract LendingAdminFacet is Guarded {
    /// @notice Sets pool `asset`'s LTV, liquidation threshold and bonus (bps).
    function lendingSetRisk(uint256 asset, uint256 ltvBps, uint256 liqThresholdBps, uint256 liqBonusBps)
        external
        onlyOwner
    {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        if (
            ltvBps > LibFrLending.MAX_LTV_BPS || liqThresholdBps > LibFrLending.MAX_LIQ_THRESHOLD_BPS
                || ltvBps >= liqThresholdBps || liqBonusBps < LibFrLending.MIN_LIQ_BONUS_BPS
                || liqBonusBps > LibFrLending.MAX_LIQ_BONUS_BPS
                || liqThresholdBps * (LibFrLending.BPS + liqBonusBps) >= LibFrLending.BPS * LibFrLending.BPS
        ) revert LendingRiskOutOfRange(ltvBps, liqThresholdBps, liqBonusBps);
        p.ltvBps = uint16(ltvBps);
        p.liqThresholdBps = uint16(liqThresholdBps);
        p.liqBonusBps = uint16(liqBonusBps);
        emit ILendingEvents.LendingRiskSet(asset, ltvBps, liqThresholdBps, liqBonusBps);
    }

    /// @notice Sets pool `asset`'s borrow rate (base + slope × utilization,
    ///         yearly bps) and the treasury's cut of the interest. Interest
    ///         up to now is accrued at the old rates first.
    function lendingSetRates(uint256 asset, uint256 baseAprBps, uint256 slopeAprBps, uint256 reserveFactorBps)
        external
        onlyOwner
    {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        if (
            baseAprBps > LibFrLending.MAX_BASE_APR_BPS || slopeAprBps > LibFrLending.MAX_SLOPE_APR_BPS
                || baseAprBps + slopeAprBps > LibFrLending.MAX_APR_BPS
                || reserveFactorBps > LibFrLending.MAX_RESERVE_FACTOR_BPS
        ) revert LendingRatesOutOfRange(baseAprBps, slopeAprBps, reserveFactorBps);
        p.baseAprBps = uint32(baseAprBps);
        p.slopeAprBps = uint32(slopeAprBps);
        p.reserveFactorBps = uint16(reserveFactorBps);
        emit ILendingEvents.LendingRatesSet(asset, baseAprBps, slopeAprBps, reserveFactorBps);
    }

    /// @notice Sets pool `asset`'s supply cap (what lenders may own in all)
    ///         and borrow cap (what borrowers may owe in all): 0.01 to
    ///         100,000 ETH, or 100,000 to 10,000,000,000 SEND. A cap below
    ///         what is there already only stops more coming in.
    function lendingSetCaps(uint256 asset, uint256 supplyCap, uint256 borrowCap) external onlyOwner {
        LibFrLending.Pool storage p = LibFrLending.pool(asset);
        (uint256 floor, uint256 ceiling) = asset == LibLedger.ETH
            ? (LibFrLending.CAP_FLOOR_ETH, LibFrLending.CAP_CEILING_ETH)
            : (LibFrLending.CAP_FLOOR_SEND, LibFrLending.CAP_CEILING_SEND);
        if (supplyCap < floor || supplyCap > ceiling) revert LendingCapOutOfRange(supplyCap, floor, ceiling);
        if (borrowCap < floor || borrowCap > ceiling) revert LendingCapOutOfRange(borrowCap, floor, ceiling);
        p.supplyCap = supplyCap;
        p.borrowCap = borrowCap;
        emit ILendingEvents.LendingCapsSet(asset, supplyCap, borrowCap);
    }

    /// @notice Pays `amount` of pool `asset`'s reserves (`type(uint256).max`
    ///         for as much as the cash allows) to the treasury.
    function lendingWithdrawReserves(uint256 asset, uint256 amount) external onlyOwner returns (uint256 paid) {
        LibFrLending.Pool storage p = LibFrLending.accrue(asset);
        uint256 most = p.reserves < p.cash ? p.reserves : p.cash;
        paid = amount == type(uint256).max ? most : amount;
        if (paid == 0 || paid > most) revert LendingReservesTooLow(p.reserves, p.cash, paid);
        p.reserves -= paid;
        p.cash -= paid;
        address to = LibGuard.treasury();
        LibLedger.move(LibFrLending.escrow(), to, asset, paid);
        emit ILendingEvents.LendingReservesWithdrawn(asset, to, paid);
    }

    /// @notice Sends what reached the escrow outside the books (a plain
    ///         ledger transfer) of ledger id `id` to `to`. The pools' cash
    ///         and collateral are never touched.
    function lendingSweepStranded(uint256 id, address to) external onlyOwner returns (uint256 amount) {
        if (to == address(0)) revert LendingZeroAddress();
        address esc = LibFrLending.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        uint256 tracked = LibFrLending.held(id);
        if (balance <= tracked) revert LendingNothingToSweep();
        amount = balance - tracked;
        LibLedger.move(esc, to, id, amount);
        emit ILendingEvents.LendingStrandedSwept(id, to, amount);
    }
}
