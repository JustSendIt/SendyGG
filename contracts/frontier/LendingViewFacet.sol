// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendMath} from "../farms/libraries/LibSendMath.sol";
import {
    LibFrLending,
    LendingPoolView,
    LendingPositionView,
    LendingPriceView,
    LendingGateView,
    LendingLiquidationQuote,
    LendingConfigView
} from "./libraries/LibFrLending.sol";

/**
 * @title LendingViewFacet
 * @notice Read side of the credit union: each pool with its interest brought
 *         up to now, each position with its health factor at the oracle
 *         price, lender balances, liquidation quotes, the price and the
 *         sequencer beacon as the credit union reads them, and the fixed
 *         bounds. Nothing here reverts when the oracle cannot answer: the
 *         price fields say so instead.
 */
contract LendingViewFacet {
    /// @notice Pool `asset` (ETH 1 or SEND 2), interest included up to now.
    function lendingPool(uint256 asset) external view returns (LendingPoolView memory v) {
        LibFrLending.Pool storage p = LibFrLending.pool(asset);
        (uint256 index, uint256 reserves,) = LibFrLending.grown(p);
        uint256 debt = LibFrLending.totalDebt(p, index);
        v.asset = asset;
        v.collateralAsset = LibFrLending.other(asset);
        v.cash = p.cash;
        v.totalDebt = debt;
        v.totalAssets = LibFrLending.lenderAssets(p, debt, reserves);
        v.totalShares = p.totalShares;
        v.reserves = reserves;
        v.available = LibFrLending.available(p, reserves);
        v.borrowIndex = index;
        v.utilizationBps = LibFrLending.utilizationBps(p, debt, reserves);
        v.borrowAprBps = LibFrLending.borrowAprBps(p, debt, reserves);
        v.supplyAprBps =
            (v.borrowAprBps * v.utilizationBps * (LibFrLending.BPS - p.reserveFactorBps)) / (LibFrLending.BPS * LibFrLending.BPS);
        v.totalCollateral = p.totalCollateral;
        v.badDebt = p.badDebt;
        v.interestEarned = p.interestEarned;
        v.lastAccrual = p.lastAccrual;
        v.ltvBps = p.ltvBps;
        v.liqThresholdBps = p.liqThresholdBps;
        v.liqBonusBps = p.liqBonusBps;
        v.baseAprBps = p.baseAprBps;
        v.slopeAprBps = p.slopeAprBps;
        v.reserveFactorBps = p.reserveFactorBps;
        v.supplyCap = p.supplyCap;
        v.borrowCap = p.borrowCap;
        v.borrowerCount = LibFrLending.s().borrowers[asset].length;
        v.minAmount = LibFrLending.minAmount(asset);
    }

    /// @notice `account`'s position in pool `asset`, valued at the oracle.
    function lendingPosition(uint256 asset, address account) external view returns (LendingPositionView memory v) {
        LibFrLending.Pool storage p = LibFrLending.pool(asset);
        LibFrLending.Position storage pos = LibFrLending.s().positions[asset][account];
        (uint256 index, uint256 reserves,) = LibFrLending.grown(p);
        v.asset = asset;
        v.account = account;
        v.collateral = pos.collateral;
        v.debt = LibFrLending.debtOf(pos, index);
        v.healthFactor = type(uint256).max;
        LendingPriceView memory pv = LibFrLending.readPrice();
        if (!pv.ok) return v;
        v.priceOk = true;
        v.price = pv.twap;
        (v.collateralValue, v.debtValue) = LibFrLending.values(asset, v.collateral, v.debt, pv.twap);
        v.healthFactor = LibFrLending.healthFactor(v.collateralValue, v.debtValue, p.liqThresholdBps);
        v.liquidatable = v.debt != 0 && v.debtValue * LibFrLending.BPS > v.collateralValue * p.liqThresholdBps;
        v.borrowPrice = LibFrLending.borrowPrice(asset, pv);
        _limits(asset, p, v, reserves);
    }

    /// @notice What `account`'s supply in pool `asset` is worth now.
    function lendingSupplyOf(uint256 asset, address account) external view returns (uint256 shares, uint256 assets) {
        LibFrLending.Pool storage p = LibFrLending.pool(asset);
        shares = LibFrLending.s().shares[asset][account];
        if (shares == 0) return (0, 0);
        (uint256 index, uint256 reserves,) = LibFrLending.grown(p);
        uint256 total = LibFrLending.lenderAssets(p, LibFrLending.totalDebt(p, index), reserves);
        assets = LibSendMath.mulDiv(shares, total, p.totalShares);
    }

    /// @notice What liquidating `borrower` in pool `asset` for `repayAmount`
    ///         (`type(uint256).max` for as much as allowed) would do now, at
    ///         the oracle price. All zero when the oracle cannot answer.
    function lendingQuoteLiquidation(uint256 asset, address borrower, uint256 repayAmount)
        external
        view
        returns (LendingLiquidationQuote memory q)
    {
        LibFrLending.Pool storage p = LibFrLending.pool(asset);
        LendingPriceView memory pv = LibFrLending.readPrice();
        if (!pv.ok) return q;
        (uint256 index,,) = LibFrLending.grown(p);
        q = LibFrLending.quote(asset, p, LibFrLending.s().positions[asset][borrower], index, pv.twap, repayAmount);
    }

    /// @notice Accounts with collateral or debt in pool `asset`.
    function lendingBorrowers(uint256 asset) external view returns (address[] memory) {
        LibFrLending.pool(asset);
        return LibFrLending.s().borrowers[asset];
    }

    /// @notice The SEND/ETH price as the credit union reads it.
    function lendingPrice() external view returns (LendingPriceView memory) {
        return LibFrLending.readPrice();
    }

    /// @notice The sequencer beacon as the credit union reads it.
    function lendingSequencerGate() external view returns (LendingGateView memory) {
        return LibFrLending.gate();
    }

    /// @notice What the escrow should hold of ledger id `id` (ETH and SEND:
    ///         one pool's cash plus the other pool's collateral).
    function lendingHeld(uint256 id) external view returns (uint256) {
        return LibFrLending.held(id);
    }

    function lendingConfig() external pure returns (LendingConfigView memory c) {
        c.priceUnit = LibFrLending.PRICE_UNIT;
        c.twapPeriod = LibFrLending.TWAP_PERIOD;
        c.maxLtvBps = LibFrLending.MAX_LTV_BPS;
        c.maxLiqThresholdBps = LibFrLending.MAX_LIQ_THRESHOLD_BPS;
        c.minLiqBonusBps = LibFrLending.MIN_LIQ_BONUS_BPS;
        c.maxLiqBonusBps = LibFrLending.MAX_LIQ_BONUS_BPS;
        c.maxBaseAprBps = LibFrLending.MAX_BASE_APR_BPS;
        c.maxSlopeAprBps = LibFrLending.MAX_SLOPE_APR_BPS;
        c.maxAprBps = LibFrLending.MAX_APR_BPS;
        c.maxReserveFactorBps = LibFrLending.MAX_RESERVE_FACTOR_BPS;
        c.closeFactorBps = LibFrLending.CLOSE_FACTOR_BPS;
        c.fullCloseHealth = LibFrLending.FULL_CLOSE_HEALTH;
        c.minAmountEth = LibFrLending.MIN_AMOUNT_ETH;
        c.minAmountSend = LibFrLending.MIN_AMOUNT_SEND;
        c.capFloorEth = LibFrLending.CAP_FLOOR_ETH;
        c.capCeilingEth = LibFrLending.CAP_CEILING_ETH;
        c.capFloorSend = LibFrLending.CAP_FLOOR_SEND;
        c.capCeilingSend = LibFrLending.CAP_CEILING_SEND;
        c.escrow = LibFrLending.escrow();
    }

    /// @dev Borrowing room, collateral that could leave, and the liquidation price.
    function _limits(uint256 asset, LibFrLending.Pool storage p, LendingPositionView memory v, uint256 reserves)
        private
        view
    {
        uint256 bps = LibFrLending.BPS;
        (uint256 cvB, uint256 dvB) = LibFrLending.values(asset, v.collateral, v.debt, v.borrowPrice);
        uint256 room = (cvB * p.ltvBps) / bps;
        if (room > dvB + 2) {
            // the room in ETH, back in the pool's asset (rounded down), less a
            // few wei for the debt's rounding up, and at most the free cash
            uint256 roomAsset = asset == LibLedger.ETH
                ? room - dvB - 2
                : LibSendMath.mulDiv(room - dvB - 2, LibFrLending.PRICE_UNIT, v.borrowPrice);
            v.maxBorrow = roomAsset > 2 ? roomAsset - 2 : 0;
            uint256 free = LibFrLending.available(p, reserves);
            if (v.maxBorrow > free) v.maxBorrow = free;
        }
        if (v.debt == 0) {
            v.maxWithdraw = v.collateral;
            return;
        }
        // collateral needed to keep dvB within LTV, in the collateral asset (rounded up)
        uint256 neededValue = LibFrLending.mulDivUp(dvB, bps, p.ltvBps == 0 ? 1 : p.ltvBps);
        uint256 needed = asset == LibLedger.ETH
            ? LibFrLending.mulDivUp(neededValue, LibFrLending.PRICE_UNIT, v.borrowPrice)
            : neededValue;
        if (p.ltvBps != 0 && v.collateral > needed) v.maxWithdraw = v.collateral - needed;
        // the TWAP at which debt × 10,000 = collateral value × threshold
        if (v.collateral != 0 && p.liqThresholdBps != 0) {
            v.liquidationPrice = asset == LibLedger.ETH
                ? LibSendMath.mulDiv(v.debt * bps, LibFrLending.PRICE_UNIT, v.collateral * p.liqThresholdBps)
                : LibSendMath.mulDiv(v.collateral * p.liqThresholdBps, LibFrLending.PRICE_UNIT, v.debt * bps);
        }
    }
}
