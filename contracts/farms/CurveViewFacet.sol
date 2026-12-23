// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendCurve, CurveGraduationStatus, CurveGraduationView} from "./libraries/LibSendCurve.sol";

/**
 * @title CurveViewFacet
 * @notice Reads for SEND sale curves: sales by id, positions, quotes, spot
 *         price, graduation progress and readiness, fees and config.
 */
contract CurveViewFacet {
    struct CurveProgress {
        uint256 ethReserve;
        uint256 graduationEth;
        uint256 progressBps; // ethReserve / graduationEth, capped at 10,000
        bool complete; // target reached
        bool graduated;
        bool deferred; // complete but not graduated: buys stopped, sells open
    }

    struct CurveFees {
        uint256 treasuryFees; // venue share, swept to the treasury
        uint256 protocolFees; // venue share, swept to the treasury
        uint256 escrowEth; // curve reserves plus every unclaimed fee
        uint256 escrowSend; // SEND on open curves plus held reserves
    }

    struct CurveLimits {
        uint256 maxFeeBps;
        uint256 maxReserveBps;
        uint256 priceContinuityBandBps;
        uint256 minVirtualEth;
        uint256 minGraduationEth;
        uint256 maxGraduationEth; // R3 review: the target is bounded above too
        uint256 graduationSpotBandBps; // a live pool's spot must be this close to its TWAP
    }

    function curveCount() external view returns (uint256) {
        return LibSendCurve.s().sales.length;
    }

    /// @notice Sale `id` (ids run from 0).
    function curveAt(uint256 id) external view returns (LibSendCurve.Sale memory) {
        return LibSendCurve.sale(id);
    }

    /// @notice What `account` bought, sold, paid and received on sale `id`.
    function curvePositionOf(uint256 id, address account) external view returns (LibSendCurve.Position memory) {
        return LibSendCurve.s().positions[id][account];
    }

    /// @notice Sales `account` opened or took over (check `opener` for the current one).
    function curveIdsOf(address account) external view returns (uint256[] memory) {
        return LibSendCurve.s().salesOf[account];
    }

    /// @notice Sales `account` traded on.
    function curveIdsTradedBy(address account) external view returns (uint256[] memory) {
        return LibSendCurve.s().tradedBy[account];
    }

    /// @notice What `curveBuy` would give for `ethIn` now.
    function curveQuoteBuy(uint256 id, uint256 ethIn) external view returns (uint256 sendOut, uint256 fee, bool wouldGraduate) {
        LibSendCurve.Sale storage l = LibSendCurve.live(id);
        (sendOut, fee) = LibSendCurve.quoteBuy(l, ethIn);
        wouldGraduate = l.ethReserve + ethIn - fee >= l.graduationEth;
    }

    /// @notice What `curveSell` would pay (after the fee) for `sendIn` now.
    ///         `payable` is false when the curve could not cover it.
    function curveQuoteSell(uint256 id, uint256 sendIn) external view returns (uint256 ethOut, uint256 fee, bool payable_) {
        LibSendCurve.Sale storage l = LibSendCurve.live(id);
        uint256 grossOut;
        (grossOut, fee) = LibSendCurve.quoteSell(l, sendIn);
        ethOut = grossOut - fee;
        payable_ = grossOut <= l.ethReserve;
    }

    /// @notice Marginal price in wei of ETH per whole SEND (1e18 units); 0 once graduated.
    function curveSpotPrice(uint256 id) external view returns (uint256) {
        LibSendCurve.Sale storage l = LibSendCurve.sale(id);
        if (l.graduated || l.sendReserve == 0) return 0;
        return ((uint256(l.virtualEth) + l.ethReserve) * 1e18) / l.sendReserve;
    }

    function curveProgress(uint256 id) external view returns (CurveProgress memory p) {
        LibSendCurve.Sale storage l = LibSendCurve.sale(id);
        p.ethReserve = l.ethReserve;
        p.graduationEth = l.graduationEth;
        p.graduated = l.graduated;
        p.complete = l.graduated || l.ethReserve >= l.graduationEth;
        p.deferred = !l.graduated && p.complete;
        uint256 bps = l.graduated ? 10_000 : (l.ethReserve * 10_000) / l.graduationEth;
        p.progressBps = bps > 10_000 ? 10_000 : bps;
    }

    /// @notice Why sale `id` would (not) graduate now: the pool check its
    ///         completing buy or `curveFinalizeGraduation` runs (no TWAP yet,
    ///         spot off the TWAP, pool too thin, AMM missing or paused), and
    ///         the minimums the add would pass. The pool side is reported
    ///         first; `NotComplete` only when the pool would be ready.
    function curveGraduationStatus(uint256 id) external view returns (CurveGraduationView memory g) {
        LibSendCurve.Sale storage l = LibSendCurve.sale(id);
        if (l.graduated) {
            g.status = CurveGraduationStatus.Graduated;
            g.complete = true;
            g.poolId = l.poolId;
            return g;
        }
        g = LibSendCurve.graduationPlan(l.ethReserve, l.sendReserve);
        g.complete = l.ethReserve >= l.graduationEth;
        if (!g.complete && g.status == CurveGraduationStatus.Ready) g.status = CurveGraduationStatus.NotComplete;
    }

    function curveConfig() external view returns (LibSendCurve.SaleConfig memory) {
        return LibSendCurve.s().config;
    }

    function curveLimits() external pure returns (CurveLimits memory) {
        return CurveLimits({
            maxFeeBps: LibSendCurve.MAX_FEE_BPS,
            maxReserveBps: LibSendCurve.MAX_RESERVE_BPS,
            priceContinuityBandBps: LibSendCurve.PRICE_CONTINUITY_BAND_BPS,
            minVirtualEth: LibSendCurve.MIN_VIRTUAL_ETH,
            minGraduationEth: LibSendCurve.MIN_GRADUATION_ETH,
            maxGraduationEth: LibSendCurve.MAX_GRADUATION_ETH,
            graduationSpotBandBps: LibSendCurve.GRADUATION_SPOT_BAND_BPS
        });
    }

    function curveFees() external view returns (CurveFees memory) {
        LibSendCurve.Storage storage st = LibSendCurve.s();
        return CurveFees(st.treasuryFees, st.protocolFees, st.escrowEth, st.escrowSend);
    }

    /// @notice The module's escrow (sale SEND, reserves, fees) and the
    ///         keyless account graduation LP is burned to.
    function curveAccounts() external pure returns (address escrow, address dead) {
        return (LibSendCurve.escrow(), LibSendCurve.dead());
    }
}
