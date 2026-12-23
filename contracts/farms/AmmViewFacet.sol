// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendMath} from "./libraries/LibSendMath.sol";
import {
    LibSendAmm,
    AmmPoolView,
    AmmPosition,
    AmmConfigView,
    AmmNoPool,
    AmmPoolNotFound,
    AmmInsufficientLiquidityMinted,
    AmmInsufficientLiquidityBurned,
    AmmMinInitialTokens,
    AmmInsufficientInitialLiquidity,
    AmmEmptyPool
} from "./libraries/LibSendAmm.sol";

/**
 * @title AmmViewFacet
 * @notice Read-only views of Send AMM for the game UI: the pool list,
 *         pool structs, an account's LP positions, deposit and withdrawal
 *         previews, spot prices, the TWAP accumulators and the escrow
 *         accounting.
 * @dev    The pool registry replaces the original `Factory`'s `allPairs`,
 *         `allPairsPaginated` and `getPair` (the original `Factory`).
 */
contract AmmViewFacet {
    /// @notice What opening a pool costs the opener (ledger ETH, to the treasury): `ammCreatePool`, or the
    ///         first `ammAddLiquidity*` of a pair.
    function ammOpeningFee() external pure returns (uint256) {
        return LibSendAmm.OPENING_FEE;
    }

    /// @notice Number of pools ever created. Pool ids run from 1 to this.
    function ammPoolCount() external view returns (uint256) {
        return LibSendAmm.s().poolCount;
    }

    /// @notice The pool at `index` (0-based) in creation order.
    function ammPoolAt(uint256 index) external view returns (AmmPoolView memory) {
        uint256 poolId = index + 1;
        if (poolId > LibSendAmm.s().poolCount) revert AmmPoolNotFound(poolId);
        return _pool(poolId);
    }

    /// @notice The pool with id `poolId`.
    function ammPool(uint256 poolId) external view returns (AmmPoolView memory) {
        return _pool(poolId);
    }

    /// @notice Ids of every pool that holds `token`, for routing.
    function ammPoolsOfToken(uint256 token) external view returns (uint256[] memory) {
        return LibSendAmm.s().poolsOfToken[token];
    }

    /// @notice Every pool in which `account` holds LP shares, with what they
    ///         would withdraw now. Read from the ledger, so LP moved with a
    ///         plain ledger transfer shows up too.
    function ammPositionsOf(address account) external view returns (AmmPosition[] memory positions) {
        uint256 count = LibSendAmm.s().poolCount;
        uint256 n;
        for (uint256 id = 1; id <= count; ++id) {
            if (LibLedger.balanceOf(account, LibSendAmm.lpId(id)) != 0) ++n;
        }
        positions = new AmmPosition[](n);
        n = 0;
        for (uint256 id = 1; id <= count; ++id) {
            uint256 lp = LibSendAmm.lpId(id);
            uint256 liquidity = LibLedger.balanceOf(account, lp);
            if (liquidity == 0) continue;
            (uint256 a0, uint256 a1) = _burnPreview(id, liquidity);
            positions[n++] = AmmPosition(id, lp, liquidity, a0, a1);
        }
    }

    /// @notice Cumulative prices extrapolated to now: what a TWAP reads.
    function ammCumulativePrices(uint256 poolId)
        external
        view
        returns (uint256 price0Cumulative, uint256 price1Cumulative, uint32 blockTimestamp)
    {
        return LibSendAmm.currentCumulativePrices(LibSendAmm.requirePool(poolId));
    }

    /// @notice Spot price of `tokenIn` in `tokenOut`, scaled by 1e18 (no fee, no impact).
    function ammSpotPrice(uint256 tokenIn, uint256 tokenOut) external view returns (uint256 priceE18) {
        uint256 poolId = LibSendAmm.poolIdOf(tokenIn, tokenOut);
        if (poolId == 0) revert AmmNoPool(tokenIn, tokenOut);
        (uint256 rIn, uint256 rOut) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], tokenIn);
        if (rIn == 0) revert AmmEmptyPool(poolId);
        return LibSendMath.mulDiv(rOut, 1e18, rIn);
    }

    /// @notice What `ammAddLiquidity` would deposit and mint now (no minimums).
    function ammQuoteAddLiquidity(uint256 tokenA, uint256 tokenB, uint256 amountADesired, uint256 amountBDesired)
        external
        view
        returns (uint256 amountA, uint256 amountB, uint256 liquidity)
    {
        uint256 poolId = LibSendAmm.poolIdOf(tokenA, tokenB);
        if (poolId == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
            return (amountA, amountB, _firstLiquidity(amountA, amountB));
        }
        LibSendAmm.Pool storage p = LibSendAmm.s().pools[poolId];
        (uint256 rA, uint256 rB) = LibSendAmm.reservesFor(p, tokenA);
        (amountA, amountB) = LibSendAmm.optimalAmounts(rA, rB, amountADesired, amountBDesired, 0, 0);
        uint256 supply = LibLedger.totalSupply(LibSendAmm.lpId(poolId));
        if (supply == 0) return (amountA, amountB, _firstLiquidity(amountA, amountB));
        supply += LibSendAmm.pendingProtocolFee(p, supply);
        liquidity = LibSendMath.min((amountA * supply) / rA, (amountB * supply) / rB);
        if (liquidity == 0) revert AmmInsufficientLiquidityMinted();
    }

    /// @notice What `ammRemoveLiquidity` would pay for `liquidity` LP now.
    function ammQuoteRemoveLiquidity(uint256 tokenA, uint256 tokenB, uint256 liquidity)
        external
        view
        returns (uint256 amountA, uint256 amountB)
    {
        uint256 poolId = LibSendAmm.poolIdOf(tokenA, tokenB);
        if (poolId == 0) revert AmmNoPool(tokenA, tokenB);
        (uint256 a0, uint256 a1) = _burnPreview(poolId, liquidity);
        if (a0 == 0 || a1 == 0) revert AmmInsufficientLiquidityBurned();
        (amountA, amountB) = tokenA < tokenB ? (a0, a1) : (a1, a0);
    }

    /// @notice What the pools should hold of `token` and what the AMM escrow
    ///         actually holds; the difference is a donation `ammSkim` returns.
    function ammAccounted(uint256 token) external view returns (uint256 reserves, uint256 escrowBalance) {
        return (LibSendAmm.s().reserveTotal[token], LibLedger.balanceOf(LibSendAmm.escrow(), token));
    }

    function ammIsTokenBlocked(uint256 token) external view returns (bool) {
        return LibSendAmm.s().blocked[token];
    }

    /// @notice Fees (bps of swap input), limits and the AMM's accounts.
    function ammConfig() external view returns (AmmConfigView memory) {
        return AmmConfigView({
            feeBps: LibSendAmm.FEE_BPS,
            lpFeeBps: LibSendAmm.LP_FEE_BPS,
            protocolFeeBps: LibSendAmm.PROTOCOL_FEE_BPS,
            minimumLiquidity: LibSendAmm.MINIMUM_LIQUIDITY,
            harvestInterval: LibSendAmm.HARVEST_INTERVAL,
            maxPathLength: LibSendAmm.MAX_PATH_LENGTH,
            treasury: LibGuard.treasury(),
            escrow: LibSendAmm.escrow(),
            deadEscrow: LibSendAmm.deadEscrow(),
            paused: LibGuard.s().paused[LibSendAmm.MODULE]
        });
    }

    function _pool(uint256 poolId) private view returns (AmmPoolView memory v) {
        LibSendAmm.Pool storage p = LibSendAmm.requirePool(poolId);
        uint256 lp = LibSendAmm.lpId(poolId);
        uint256 supply = LibLedger.totalSupply(lp);
        v.poolId = poolId;
        v.token0 = p.token0;
        v.token1 = p.token1;
        v.reserve0 = p.reserve0;
        v.reserve1 = p.reserve1;
        v.lpTokenId = lp;
        v.totalSupply = supply;
        v.kLast = p.kLast;
        v.price0CumulativeLast = p.price0CumulativeLast;
        v.price1CumulativeLast = p.price1CumulativeLast;
        v.blockTimestampLast = p.blockTimestampLast;
        v.lastHarvestAt = p.lastHarvestAt;
        v.createdAt = p.createdAt;
        v.disabled = p.disabled;
        v.pendingProtocolFeeLp = LibSendAmm.pendingProtocolFee(p, supply);
    }

    /// @dev Burning first mints the pending protocol fee, which dilutes the burn.
    function _burnPreview(uint256 poolId, uint256 liquidity) private view returns (uint256 a0, uint256 a1) {
        LibSendAmm.Pool storage p = LibSendAmm.s().pools[poolId];
        uint256 supply = LibLedger.totalSupply(LibSendAmm.lpId(poolId));
        if (supply == 0) return (0, 0);
        supply += LibSendAmm.pendingProtocolFee(p, supply);
        a0 = (liquidity * p.reserve0) / supply;
        a1 = (liquidity * p.reserve1) / supply;
    }

    function _firstLiquidity(uint256 a, uint256 b) private pure returns (uint256) {
        if (a < 1000 || b < 1000) revert AmmMinInitialTokens();
        uint256 raw = LibSendMath.sqrt(a * b);
        if (raw <= LibSendAmm.MINIMUM_LIQUIDITY * 1000) revert AmmInsufficientInitialLiquidity(raw);
        return raw - LibSendAmm.MINIMUM_LIQUIDITY;
    }
}
