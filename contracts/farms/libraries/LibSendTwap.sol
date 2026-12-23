// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendAmm} from "./LibSendAmm.sol";
import {LibSendMath} from "./LibSendMath.sol";

/// @notice No pool has this id.
error TwapUnknownPool(uint256 poolId);
/// @notice The AMM owner has disabled the pool.
error TwapPoolDisabled(uint256 poolId);
/// @notice Observations are at least 15 minutes apart.
error TwapPeriodNotElapsed(uint256 readyAt);
/// @notice The caller's ledger ETH does not cover the update fee.
error TwapInsufficientFee(uint256 balance, uint256 fee);
/// @notice The pool holds no liquidity.
error TwapNoReserves(uint256 poolId);
/// @notice sqrt(reserve0 * reserve1) is below the pool's liquidity floor.
error TwapReservesBelowFloor(uint256 liquidity, uint256 floor);
/// @notice The first four observations of a pool are the owner's to write.
error TwapBootstrapOwnerOnly();
/// @notice Amount and period must be positive.
error TwapInvalidAmount();
/// @notice The window is longer than the ring buffer covers (12 hours).
error TwapPeriodTooLong(uint256 period, uint256 maxPeriod);
/// @notice Fewer than two usable observations.
error TwapInsufficientObservations();
/// @notice An end of the window is a bypassed (bootstrap, dormancy, deviation or idle) observation.
error TwapRebootstrapping();
/// @notice The newest observation is more than two hours old.
error TwapStale(uint256 latestTimestamp, uint256 maxAge);
/// @notice The window (oldest usable observation to now) is much wider than asked for (a gap in updates).
error TwapWindowTooWide(uint256 elapsed, uint256 maxElapsed);
/// @notice The token is not in the pool.
error TwapInvalidToken(uint256 token);
/// @notice The update fee is capped at 0.01 ETH.
error TwapFeeTooHigh(uint256 fee, uint256 maxFee);
/// @notice The value is already set.
error TwapSameValue();
/// @notice No update fees to withdraw.
error TwapNoFees();
/// @notice A pool floor is 0 (the default) or at least 1,000.
error TwapFloorTooLow(uint256 floor);

/// @title Events of the Send TWAP module
interface ITgTwapEvents {
    event TwapUpdated(
        uint256 indexed poolId,
        address indexed caller,
        uint256 price0Cumulative,
        uint256 price1Cumulative,
        uint32 timestamp,
        bool bypassed
    );
    event TwapDeviationBypassed(uint256 indexed poolId, uint32 elapsed, uint256 spotPrice0, uint256 spotPrice1);
    event TwapUpdateFeeChanged(uint256 oldFee, uint256 newFee);
    event TwapFeesWithdrawn(address indexed to, uint256 amount);
    event TwapMinLiquiditySet(uint256 indexed poolId, uint256 floor);
    event TwapPoolReset(uint256 indexed poolId);
}

/// @notice One oracle observation: the pool's cumulative prices at `timestamp`.
struct TwapObservation {
    uint32 timestamp;
    bool bypassed; // bootstrap, dormancy, a >=20% step or an idle pool: never a window end
    uint256 price0Cumulative; // token1 per token0, UQ112x112 * seconds
    uint256 price1Cumulative; // token0 per token1, UQ112x112 * seconds
}

/// @notice A pool's oracle state, for the game UI.
struct TwapOracleView {
    uint256 poolId;
    uint256 count; // observations ever written (the ring keeps the last 48)
    uint256 index; // ring slot the next observation goes to
    uint256 lastSpot0;
    uint256 lastSpot1;
    uint256 lastBypassUsed;
    uint256 minLiquidity; // effective floor on sqrt(reserve0 * reserve1)
    uint256 liquidity; // sqrt(reserve0 * reserve1) now
    bool canUpdate;
    uint256 nextUpdateAt;
    bool ownerOnlyNext; // the next update is a bootstrap observation
    uint8 consultStatus; // TwapStatus of a 30-minute consult of 1e18 token0 now
}

/// @notice Fees and fixed numbers of the oracle.
struct TwapConfigView {
    uint256 updateFee; // effective fee per update, in wei of ledger ETH
    bool updateFeeConfigured;
    uint256 accumulatedFees;
    uint256 minPeriod;
    uint256 maxObservations;
    uint256 maxStaleness;
    uint256 maxDeviationBps;
    uint256 deviationBypassAfter;
    uint256 maxBridgingGap;
    uint256 defaultMinLiquidity;
    uint256 maxUpdateFee;
}

/// @notice Why a consult cannot answer (0 = it can).
enum TwapStatus {
    Ok,
    UnknownPool,
    PoolDisabled,
    InvalidAmount,
    PeriodTooLong,
    BelowFloor,
    InsufficientObservations,
    Rebootstrapping,
    Stale,
    WindowTooWide,
    InvalidToken
}

/**
 * @title LibSendTwap
 * @notice Keeper-fed TWAP oracle over the AMM's own cumulative prices: a ring
 *         of up to 48 observations per pool, at least 15 minutes apart, and a
 *         consult that averages over at most 12 hours.
 * @dev    Ported from the original `TWAP`. Two brittle parts are fixed:
 *         - The liquidity floor. The source requires 10 ether of raw units on
 *           BOTH sides (:201,322-333,574-578,1047-1050), which no live pool
 *           clears (a 6-decimal token needs 10^13 of itself). Here the floor
 *           is on sqrt(reserve0 * reserve1), the pool's liquidity in LP-share
 *           units, default 1e21 (sized for Robinhood's $SEND price; the
 *           source's 10e18 passes a ~0.003 ETH pool), and the owner can set any pool's floor at
 *           once instead of after 24 hours.
 *         - The 20% step. A step of 20% or more made `update` revert for
 *           everyone until a day of dormancy, after which only the owner
 *           could write (:748-820). Here the step is recorded as a bypassed
 *           observation, and the next one at the new level re-anchors the
 *           deviation baseline, so updates keep flowing for everyone and a
 *           consult answers again once two clean observations follow (30
 *           minutes at the 15-minute spacing);
 *           dormancy re-anchors permissionlessly the same way. A manipulator
 *           has to hold a price across updates for a consult to see it.
 *         Two more fixes from the R3 review:
 *         - A deviation no longer re-anchors the baseline at once: the new
 *           level waits as `pendingSpot*` until a later observation confirms
 *           it. And when the pool traded in the same block as the update,
 *           the observation is classified by the average price since the
 *           previous observation, not by the spot that block left behind,
 *           so a spike, `twapUpdate` and unwind in one transaction is a clean
 *           observation and blocks nothing.
 *         - Every consult ends at NOW, extrapolated with the pool's current
 *           cumulative prices (Uniswap's OracleLibrary), not at the latest
 *           observation, which could be two hours old. Trades in the current
 *           block add no time to the cumulative, so they cannot move it.
 *         The owner-anchored bootstrap (observations 1-4) is kept. The
 *         sequencer-uptime checks are dropped: nothing inside the diamond
 *         has an L2 sequencer feed.
 */
library LibSendTwap {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.twap")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x2a9b7368ff155a1efab0dde731b173d184d144832c098a41bcc57c5022e83700;

    bytes32 internal constant MODULE = "farms.twap";

    /// @dev Ported from the original `TWAP`,201,351,362.
    uint256 internal constant MIN_PERIOD = 15 minutes;
    uint8 internal constant MAX_OBSERVATIONS = 48;
    uint256 internal constant MAX_STALENESS = 2 hours;
    uint256 internal constant MAX_DEVIATION_BPS = 2000;
    uint256 internal constant DEVIATION_BYPASS_AFTER = 1 days;
    uint256 internal constant MAX_BRIDGING_GAP = 2 hours;
    uint256 internal constant MAX_UPDATE_FEE = 0.01 ether;
    uint256 internal constant MIN_UPDATE_FEE = 1e14;
    /// @dev The √(reserve0·reserve1) floor. The source's 10 ether is met by a
    ///      SEND/ETH pool of ~0.003 ETH at Robinhood's ~13M SEND/ETH; 1e21 is
    ///      ~0.28 ETH a side there. Owner-settable per pool.
    uint256 internal constant DEFAULT_MIN_LIQUIDITY = 1e21;
    uint256 internal constant MIN_FLOOR = 1000;
    uint256 private constant Q112 = 2 ** 112;
    uint256 private constant BPS = 10_000;

    struct Oracle {
        TwapObservation[48] observations;
        uint8 index;
        uint256 count;
        uint256 lastSpot0;
        uint256 lastSpot1;
        uint256 lastBypassUsed;
        uint256 minLiquidity; // 0 = DEFAULT_MIN_LIQUIDITY
        bool tracked;
        uint256 pendingSpot0; // a deviating level waiting for a second observation to confirm it (0 = none)
        uint256 pendingSpot1;
    }

    /// @custom:storage-location erc7201:send.farms.twap
    struct Storage {
        mapping(uint256 => Oracle) oracles;
        uint256[] pools; // every pool ever observed
        uint256 updateFee;
        bool updateFeeConfigured;
        uint256 accumulatedFees; // ledger ETH the escrow holds for the treasury
        bool initialized;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    /// @notice The fee `update` charges: the configured one, or 1e14 wei until the owner sets one.
    function effectiveUpdateFee() internal view returns (uint256) {
        Storage storage st = s();
        return st.updateFeeConfigured ? st.updateFee : MIN_UPDATE_FEE;
    }

    function effectiveMinLiquidity(uint256 poolId) internal view returns (uint256) {
        uint256 f = s().oracles[poolId].minLiquidity;
        return f == 0 ? DEFAULT_MIN_LIQUIDITY : f;
    }

    function liquidityOf(LibSendAmm.Pool storage p) internal view returns (uint256) {
        return LibSendMath.sqrt(uint256(p.reserve0) * uint256(p.reserve1));
    }

    function latestIndex(Oracle storage o) internal view returns (uint8) {
        return o.index == 0 ? MAX_OBSERVATIONS - 1 : o.index - 1;
    }

    function canUpdate(uint256 poolId) internal view returns (bool ok, uint256 readyAt) {
        Oracle storage o = s().oracles[poolId];
        if (o.count == 0) return (true, block.timestamp);
        readyAt = uint256(o.observations[latestIndex(o)].timestamp) + MIN_PERIOD;
        ok = block.timestamp >= readyAt;
    }

    // ------------------------------------------------------------------
    // update
    // ------------------------------------------------------------------

    /// @notice Charges the update fee from `caller`'s ledger ETH and appends an observation.
    /// @dev Ported from the original `TWAP`.
    function update(uint256 poolId, address caller, bool isOwner) internal returns (bool bypassed) {
        LibSendAmm.Pool storage p = _checkUpdatable(poolId, caller);
        Oracle storage o = s().oracles[poolId];
        // Ported from :626 — a pool untouched for over 2 h integrates a spot nobody arbitraged.
        bool forced = o.count > 0 && block.timestamp - p.blockTimestampLast > MAX_BRIDGING_GAP;
        bypassed = _judge(o, p, poolId, forced, isOwner);
        (uint256 cum0, uint256 cum1,) = LibSendAmm.currentCumulativePrices(p);
        _write(o, poolId, cum0, cum1, bypassed, caller);
    }

    /// @dev Classifies the observation and moves the baseline. Ported from
    ///      :913-916: the baseline moves except on bootstrap and forced
    ///      bypasses, and (R3) except on an unconfirmed deviation.
    function _judge(Oracle storage o, LibSendAmm.Pool storage p, uint256 poolId, bool forced, bool isOwner)
        private
        returns (bool bypassed)
    {
        (uint256 level0, uint256 level1) = _level(o, p);
        bool anchor;
        (bypassed, anchor) = _classify(o, poolId, level0, level1, isOwner);
        bypassed = bypassed || forced;
        if (bypassed) o.lastBypassUsed = block.timestamp;
        if (!forced && o.count > 2 && anchor) {
            o.lastSpot0 = level0;
            o.lastSpot1 = level1;
            o.pendingSpot0 = 0;
            o.pendingSpot1 = 0;
        }
    }

    /// @dev The price an observation is judged by: the pool's spot, unless the
    ///      pool traded in this very block. Then the spot may be a spike that
    ///      the same transaction unwinds, so the average since the previous
    ///      observation is used instead; same-block trades add no time to the
    ///      cumulative, so they cannot move it (R3 review). A dormancy
    ///      observation (over a day since the previous one) uses spot.
    function _level(Oracle storage o, LibSendAmm.Pool storage p) private view returns (uint256, uint256) {
        uint256 spot0 = (uint256(p.reserve1) * Q112) / p.reserve0;
        uint256 spot1 = (uint256(p.reserve0) * Q112) / p.reserve1;
        if (o.count == 0 || p.blockTimestampLast != uint32(block.timestamp)) return (spot0, spot1);
        TwapObservation storage prev = o.observations[latestIndex(o)];
        uint256 dt = block.timestamp - prev.timestamp;
        // After dormancy the average since `prev` is days old: re-anchor on spot.
        if (dt == 0 || dt > DEVIATION_BYPASS_AFTER) return (spot0, spot1);
        // Same block as a trade: the pool's cumulative already stops at this
        // block's first trade, so it is the true average since `prev`.
        unchecked {
            return ((p.price0CumulativeLast - prev.price0Cumulative) / dt, (p.price1CumulativeLast - prev.price1Cumulative) / dt);
        }
    }

    /// @dev Pool, spacing, fee, reserves and floor checks (the original `TWAP`).
    function _checkUpdatable(uint256 poolId, address caller) private returns (LibSendAmm.Pool storage p) {
        p = LibSendAmm.s().pools[poolId];
        if (p.createdAt == 0) revert TwapUnknownPool(poolId);
        if (p.disabled) revert TwapPoolDisabled(poolId);
        (bool ok, uint256 readyAt) = canUpdate(poolId);
        if (!ok) revert TwapPeriodNotElapsed(readyAt);
        _chargeFee(caller);
        if (p.reserve0 == 0 || p.reserve1 == 0) revert TwapNoReserves(poolId);
        uint256 liquidity = liquidityOf(p);
        uint256 floor = effectiveMinLiquidity(poolId);
        if (liquidity < floor) revert TwapReservesBelowFloor(liquidity, floor);
    }

    function _chargeFee(address caller) private {
        uint256 fee = effectiveUpdateFee();
        if (fee == 0) return;
        uint256 balance = LibLedger.balanceOf(caller, LibLedger.ETH);
        if (balance < fee) revert TwapInsufficientFee(balance, fee);
        LibLedger.move(caller, escrow(), LibLedger.ETH, fee);
        s().accumulatedFees += fee;
    }

    /// @dev Which observations are bypassed, and who may write them
    ///      (the original `TWAP`). Returns whether the observation is
    ///      bypassed, and whether `level*` may become the baseline.
    function _classify(Oracle storage o, uint256 poolId, uint256 level0, uint256 level1, bool isOwner)
        private
        returns (bool bypassed, bool anchor)
    {
        uint256 count = o.count;
        if (count <= 2) {
            // Observations 1-3: owner-anchored bootstrap (:648-747).
            if (!isOwner) revert TwapBootstrapOwnerOnly();
            emit ITgTwapEvents.TwapDeviationBypassed(poolId, 0, level0, level1);
            return (true, true);
        }
        uint256 elapsed = block.timestamp - o.observations[latestIndex(o)].timestamp;
        if (elapsed > DEVIATION_BYPASS_AFTER) {
            // Dormancy: the source let only the owner write this (:788-820). Anyone may here.
            emit ITgTwapEvents.TwapDeviationBypassed(poolId, uint32(elapsed), level0, level1);
            return (true, true);
        }
        uint256 prev0 = o.lastSpot0;
        uint256 prev1 = o.lastSpot1;
        // Observation 4 sets the first baseline, and is the owner's (:768).
        if ((prev0 == 0 || prev1 == 0) && !isOwner) revert TwapBootstrapOwnerOnly();
        if (!_deviates(level0, prev0) && !_deviates(level1, prev1)) return (false, true);
        // A second observation at the pending level confirms it: re-anchor, clean.
        uint256 c0 = o.pendingSpot0;
        if (c0 != 0 && !_deviates(level0, c0) && !_deviates(level1, o.pendingSpot1)) return (false, true);
        // The source reverted PriceDeviationTooLarge here for everyone (:778,786).
        // Flag it, keep the baseline, and wait for a confirmation (R3).
        o.pendingSpot0 = level0;
        o.pendingSpot1 = level1;
        emit ITgTwapEvents.TwapDeviationBypassed(poolId, uint32(elapsed), level0, level1);
        return (true, false);
    }

    function _deviates(uint256 spot, uint256 prev) private pure returns (bool) {
        if (prev == 0) return false;
        uint256 diff = spot > prev ? spot - prev : prev - spot;
        return (diff * BPS) / prev >= MAX_DEVIATION_BPS;
    }

    /// @dev Stores the pool's cumulative prices extrapolated to now (:596-608).
    function _write(Oracle storage o, uint256 poolId, uint256 cum0, uint256 cum1, bool bypassed, address caller)
        private
    {
        uint8 idx = o.index;
        o.observations[idx] = TwapObservation(uint32(block.timestamp), bypassed, cum0, cum1);
        o.index = (idx + 1) % MAX_OBSERVATIONS;
        o.count += 1;
        if (!o.tracked) {
            o.tracked = true;
            s().pools.push(poolId);
        }
        emit ITgTwapEvents.TwapUpdated(poolId, caller, cum0, cum1, uint32(block.timestamp), bypassed);
    }

    // ------------------------------------------------------------------
    // consult
    // ------------------------------------------------------------------

    /// @notice TWAP-priced `amountOut` for `amountIn` of `tokenIn` over about
    ///         `period` seconds ending NOW, or the reason it cannot answer.
    /// @dev Ported from the original `TWAP`,1423-1579. Adds one check:
    ///      the window may not span more than `period + 2 h`, so a gap in
    ///      updates cannot stretch the average over days. The window runs
    ///      from the newest observation at or before `now - period` to now,
    ///      with the end read from the pool's cumulative prices extrapolated
    ///      to this block (R3: the source ended it at the latest observation,
    ///      up to two hours stale).
    function tryConsult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        internal
        view
        returns (uint256 amountOut, TwapStatus status)
    {
        LibSendAmm.Pool storage p = LibSendAmm.s().pools[poolId];
        if (p.createdAt == 0) return (0, TwapStatus.UnknownPool);
        if (p.disabled) return (0, TwapStatus.PoolDisabled);
        if (amountIn == 0 || period == 0) return (0, TwapStatus.InvalidAmount);
        if (period > uint256(MAX_OBSERVATIONS) * MIN_PERIOD) return (0, TwapStatus.PeriodTooLong);
        if (liquidityOf(p) < effectiveMinLiquidity(poolId)) return (0, TwapStatus.BelowFloor);
        bool isToken0 = tokenIn == p.token0;
        if (!isToken0 && tokenIn != p.token1) return (0, TwapStatus.InvalidToken);
        TwapObservation memory best;
        TwapObservation memory latest;
        (best, latest, status) = window(s().oracles[poolId], period);
        if (status != TwapStatus.Ok) return (0, status);
        (uint256 cum0, uint256 cum1,) = LibSendAmm.currentCumulativePrices(p);
        uint256 elapsed = block.timestamp - best.timestamp;
        uint256 diff;
        unchecked {
            diff = isToken0 ? cum0 - best.price0Cumulative : cum1 - best.price1Cumulative;
        }
        amountOut = LibSendMath.mulDiv(amountIn, diff, elapsed * Q112);
    }

    /// @notice The observation a consult over `period` starts from (`best`;
    ///         it runs to now), and the latest one, whose flag and age gate it.
    function window(Oracle storage o, uint256 period)
        internal
        view
        returns (TwapObservation memory best, TwapObservation memory latest, TwapStatus status)
    {
        uint256 count = o.count;
        if (count < 2) return (best, latest, TwapStatus.InsufficientObservations);
        uint8 latestIdx = latestIndex(o);
        latest = o.observations[latestIdx];
        if (latest.bypassed) return (best, latest, TwapStatus.Rebootstrapping);
        if (block.timestamp - latest.timestamp > MAX_STALENESS) return (best, latest, TwapStatus.Stale);
        uint256 target = block.timestamp > period ? block.timestamp - period : 0;
        uint256 effective = count > MAX_OBSERVATIONS ? MAX_OBSERVATIONS : count;
        bool found;
        for (uint256 i; i < effective; ++i) {
            uint256 idx = (uint256(latestIdx) + MAX_OBSERVATIONS - i) % MAX_OBSERVATIONS;
            TwapObservation memory obs = o.observations[idx];
            if (obs.timestamp <= target) {
                best = obs; // newest observation at or before the target
                found = true;
                break;
            }
        }
        if (!found) {
            best = o.observations[count >= MAX_OBSERVATIONS ? o.index : 0];
        }
        if (best.timestamp == 0 || best.timestamp >= block.timestamp) {
            return (best, latest, TwapStatus.InsufficientObservations);
        }
        if (best.bypassed) return (best, latest, TwapStatus.Rebootstrapping);
        if (block.timestamp - best.timestamp > period + MAX_STALENESS) return (best, latest, TwapStatus.WindowTooWide);
        status = TwapStatus.Ok;
    }

    /// @notice `tryConsult`, reverting with the matching error when it cannot answer.
    function consult(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 period)
        internal
        view
        returns (uint256 amountOut)
    {
        TwapStatus status;
        (amountOut, status) = tryConsult(poolId, tokenIn, amountIn, period);
        if (status != TwapStatus.Ok) revertFor(poolId, tokenIn, period, status);
    }

    function revertFor(uint256 poolId, uint256 tokenIn, uint256 period, TwapStatus status) internal view {
        if (status == TwapStatus.UnknownPool) revert TwapUnknownPool(poolId);
        if (status == TwapStatus.PoolDisabled) revert TwapPoolDisabled(poolId);
        if (status == TwapStatus.InvalidAmount) revert TwapInvalidAmount();
        if (status == TwapStatus.PeriodTooLong) revert TwapPeriodTooLong(period, uint256(MAX_OBSERVATIONS) * MIN_PERIOD);
        if (status == TwapStatus.BelowFloor) {
            revert TwapReservesBelowFloor(liquidityOf(LibSendAmm.s().pools[poolId]), effectiveMinLiquidity(poolId));
        }
        if (status == TwapStatus.InvalidToken) revert TwapInvalidToken(tokenIn);
        if (status == TwapStatus.Rebootstrapping) revert TwapRebootstrapping();
        Oracle storage o = s().oracles[poolId];
        if (status == TwapStatus.Stale) revert TwapStale(o.observations[latestIndex(o)].timestamp, MAX_STALENESS);
        if (status == TwapStatus.WindowTooWide) {
            (TwapObservation memory best,,) = window(o, period);
            revert TwapWindowTooWide(block.timestamp - best.timestamp, period + MAX_STALENESS);
        }
        revert TwapInsufficientObservations();
    }

    /// @dev Kept so the owner can see what it would pay out; fees never leave
    ///      except through `withdrawFees`, and only `accumulatedFees` of them
    ///      (the source swept the whole ETH balance, the original `TWAP`).
    function withdrawFees() internal returns (uint256 amount, address to) {
        Storage storage st = s();
        amount = st.accumulatedFees;
        if (amount == 0) revert TwapNoFees();
        st.accumulatedFees = 0;
        to = LibGuard.treasury();
        LibLedger.move(escrow(), to, LibLedger.ETH, amount);
    }
}
