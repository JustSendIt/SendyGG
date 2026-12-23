// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendAmm} from "./libraries/LibSendAmm.sol";
import {
    LibSendTwap,
    ITgTwapEvents,
    TwapObservation,
    TwapOracleView,
    TwapConfigView,
    TwapStatus,
    TwapUnknownPool,
    TwapFeeTooHigh,
    TwapSameValue,
    TwapFloorTooLow
} from "./libraries/LibSendTwap.sol";

/**
 * @title TwapFacet
 * @notice Keeper-fed time-weighted average prices for AMM pools. Anyone pays
 *         a small ledger-ETH fee to append an observation (at most every 15
 *         minutes); modules and players read `twapConsult` for the average
 *         price over up to 12 hours.
 * @dev    Ported from the original `TWAP`. The owner is the diamond owner; the
 *         TimelockAdmin delays on floors, fee recipient and pool resets
 *         (:246-315,1206-1230,1291-1354) and the two-step ownership with a
 *         14-day expiry are dropped. Update fees go to `LibGuard.treasury()`.
 */
contract TwapFacet is ITgTwapEvents, Guarded {
    bytes32 private constant MODULE = LibSendTwap.MODULE;
    uint256 private constant STATUS_PERIOD = 30 minutes;

    /// @notice Appends an observation for `poolId`. Wraps `msg.value` first
    ///         and charges the update fee (`twapConfig().updateFee`) from the
    ///         caller's ledger ETH; the rest stays the caller's. The first four
    ///         observations of a pool are the owner's.
    /// @return bypassed True if the observation can never end a consult window.
    function twapUpdate(uint256 poolId) external payable whenNotPaused(MODULE) nonReentrant(MODULE) returns (bool bypassed) {
        LibLedger.wrapValue();
        bypassed = LibSendTwap.update(poolId, msg.sender, msg.sender == LibDiamond.contractOwner());
        // the keeper pays the update fee, and one update per 15 minutes can land
        LibSendPower.earn(msg.sender, LibSendPower.TWAP_UPDATE, 0);
    }

    /// @notice TWAP-priced output for `amountIn` of `tokenIn` over about
    ///         `period` seconds ending now (the window's end is extrapolated
    ///         from the pool's cumulative prices, not the latest observation).
    function twapConsult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        external
        view
        returns (uint256 amountOut)
    {
        return LibSendTwap.consult(poolId, tokenIn, amountIn, period);
    }

    /// @notice `twapConsult` that never reverts: `status` is a `TwapStatus` (0 = Ok).
    function twapTryConsult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        external
        view
        returns (uint256 amountOut, uint8 status)
    {
        TwapStatus st;
        (amountOut, st) = LibSendTwap.tryConsult(poolId, tokenIn, amountIn, period);
        status = uint8(st);
    }

    /// @notice Whether an update would pass the 15-minute spacing now, and when it will.
    function twapCanUpdate(uint256 poolId) external view returns (bool ok, uint256 readyAt) {
        return LibSendTwap.canUpdate(poolId);
    }

    /// @notice The newest observation of `poolId`, if any.
    function twapLatest(uint256 poolId) external view returns (TwapObservation memory obs, bool exists) {
        LibSendTwap.Oracle storage o = LibSendTwap.s().oracles[poolId];
        if (o.count == 0) return (obs, false);
        return (o.observations[LibSendTwap.latestIndex(o)], true);
    }

    /// @notice The ring buffer of `poolId`, oldest first (at most 48).
    function twapObservations(uint256 poolId) external view returns (TwapObservation[] memory list) {
        LibSendTwap.Oracle storage o = LibSendTwap.s().oracles[poolId];
        uint256 n = o.count > LibSendTwap.MAX_OBSERVATIONS ? LibSendTwap.MAX_OBSERVATIONS : o.count;
        list = new TwapObservation[](n);
        uint256 start = o.count >= LibSendTwap.MAX_OBSERVATIONS ? o.index : 0;
        for (uint256 i; i < n; ++i) {
            list[i] = o.observations[(start + i) % LibSendTwap.MAX_OBSERVATIONS];
        }
    }

    /// @notice Oracle state of `poolId`, with whether a 30-minute consult works now.
    function twapOracle(uint256 poolId) public view returns (TwapOracleView memory v) {
        LibSendAmm.Pool storage p = LibSendAmm.s().pools[poolId];
        if (p.createdAt == 0) revert TwapUnknownPool(poolId);
        LibSendTwap.Oracle storage o = LibSendTwap.s().oracles[poolId];
        v.poolId = poolId;
        v.count = o.count;
        v.index = o.index;
        v.lastSpot0 = o.lastSpot0;
        v.lastSpot1 = o.lastSpot1;
        v.lastBypassUsed = o.lastBypassUsed;
        v.minLiquidity = LibSendTwap.effectiveMinLiquidity(poolId);
        v.liquidity = LibSendTwap.liquidityOf(p);
        (v.canUpdate, v.nextUpdateAt) = LibSendTwap.canUpdate(poolId);
        v.ownerOnlyNext = o.count <= 3;
        (, TwapStatus st) = LibSendTwap.tryConsult(poolId, p.token0, 1e18, STATUS_PERIOD);
        v.consultStatus = uint8(st);
    }

    /// @notice Number of pools that have at least one observation.
    function twapCount() external view returns (uint256) {
        return LibSendTwap.s().pools.length;
    }

    /// @notice Oracle state of the `index`-th observed pool.
    function twapAt(uint256 index) external view returns (TwapOracleView memory) {
        return twapOracle(LibSendTwap.s().pools[index]);
    }

    /// @notice Fees and fixed numbers.
    function twapConfig() external view returns (TwapConfigView memory) {
        LibSendTwap.Storage storage st = LibSendTwap.s();
        return TwapConfigView({
            updateFee: LibSendTwap.effectiveUpdateFee(),
            updateFeeConfigured: st.updateFeeConfigured,
            accumulatedFees: st.accumulatedFees,
            minPeriod: LibSendTwap.MIN_PERIOD,
            maxObservations: LibSendTwap.MAX_OBSERVATIONS,
            maxStaleness: LibSendTwap.MAX_STALENESS,
            maxDeviationBps: LibSendTwap.MAX_DEVIATION_BPS,
            deviationBypassAfter: LibSendTwap.DEVIATION_BYPASS_AFTER,
            maxBridgingGap: LibSendTwap.MAX_BRIDGING_GAP,
            defaultMinLiquidity: LibSendTwap.DEFAULT_MIN_LIQUIDITY,
            maxUpdateFee: LibSendTwap.MAX_UPDATE_FEE
        });
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Sets the update fee (at most 0.01 ETH; 0 makes updates free).
    /// @dev Ported from the original `TWAP`.
    function twapSetUpdateFee(uint256 fee) external onlyOwner {
        if (fee > LibSendTwap.MAX_UPDATE_FEE) revert TwapFeeTooHigh(fee, LibSendTwap.MAX_UPDATE_FEE);
        LibSendTwap.Storage storage st = LibSendTwap.s();
        if (fee == st.updateFee && st.updateFeeConfigured) revert TwapSameValue();
        emit TwapUpdateFeeChanged(LibSendTwap.effectiveUpdateFee(), fee);
        st.updateFee = fee;
        st.updateFeeConfigured = true;
    }

    /// @notice Sets `poolId`'s floor on sqrt(reserve0 * reserve1): 0 for the
    ///         default (1e21), otherwise at least 1,000. Takes effect at once.
    /// @dev Ported from the original `TWAP` as one floor instead of one per side.
    function twapSetMinLiquidity(uint256 poolId, uint256 floor) external onlyOwner {
        if (LibSendAmm.s().pools[poolId].createdAt == 0) revert TwapUnknownPool(poolId);
        if (floor != 0 && floor < LibSendTwap.MIN_FLOOR) revert TwapFloorTooLow(floor);
        LibSendTwap.s().oracles[poolId].minLiquidity = floor;
        emit TwapMinLiquiditySet(poolId, floor);
    }

    /// @notice Wipes `poolId`'s observations so it bootstraps again.
    /// @dev Ported from the original `TWAP` without the 24-hour delay.
    function twapResetPool(uint256 poolId) external onlyOwner {
        if (LibSendAmm.s().pools[poolId].createdAt == 0) revert TwapUnknownPool(poolId);
        LibSendTwap.Oracle storage o = LibSendTwap.s().oracles[poolId];
        o.index = 0;
        o.count = 0;
        o.lastSpot0 = 0;
        o.lastSpot1 = 0;
        o.pendingSpot0 = 0;
        o.pendingSpot1 = 0;
        o.lastBypassUsed = 0;
        emit TwapPoolReset(poolId);
    }

    /// @notice Pays the accumulated update fees to the treasury.
    /// @dev Pays `accumulatedFees` only, never the escrow's whole balance.
    function twapWithdrawFees() external onlyOwner returns (uint256 amount) {
        address to;
        (amount, to) = LibSendTwap.withdrawFees();
        emit TwapFeesWithdrawn(to, amount);
    }
}
