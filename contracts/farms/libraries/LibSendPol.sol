// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendAmm} from "./LibSendAmm.sol";
import {LibSendMath} from "./LibSendMath.sol";
import {LibSendTwap, TwapObservation, TwapStatus} from "./LibSendTwap.sol";

/// @notice `polAccumulate` runs at most once an hour.
error PolCooldown(uint256 readyAt);
/// @notice POL needs at least 0.01 ETH to accumulate.
error PolInsufficientEth(uint256 held, uint256 minimum);
/// @notice The rolling 24-hour ETH cap is used up.
error PolDailyCapExceeded(uint256 cap);
/// @notice There is no SEND/ETH pool to add liquidity to.
error PolNoPool();
/// @notice The oracle cannot answer, or answered too recently from a bypassed observation.
error PolOracleStale();
/// @notice The oracle cannot answer: `status` is a TwapStatus.
error PolOracleUnavailable(uint8 status);
/// @notice Spot is more than 0.5% away from the 30-minute TWAP.
error PolSpotDeviatesFromTwap(uint256 spotEthPerSend, uint256 twapEthPerSend);
/// @notice The per-call cap is 0.01-100 ETH.
error PolAccumulateCapOutOfRange(uint256 amount);
/// @notice The daily cap is 0.01-500 ETH.
error PolDailyCapOutOfRange(uint256 amount);
/// @notice POL has created no liquidity yet.
error PolNoLiquidity();
/// @notice A harvest takes at most 10% of the LP POL has created.
error PolHarvestCapExceeded(uint256 lpAmount, uint256 cap);
/// @notice A harvest proposal is already pending.
error PolHarvestPending();
/// @notice No harvest proposal is pending.
error PolNoHarvestPending();
/// @notice The harvest's 30-day delay has not passed.
error PolHarvestNotReady(uint256 readyAt);
/// @notice The harvest proposal expired 7 days after it became executable.
error PolHarvestExpired(uint256 expiredAt);
/// @notice Deposits must be positive.
error PolZeroAmount();

/// @title Events of the Send protocol-owned-liquidity module
interface ITgPolEvents {
    event PolEthReceived(address indexed from, uint256 amount);
    event PolAccumulated(uint256 ethUsed, uint256 sendBought, uint256 sendAdded, uint256 lpMinted);
    event PolMaxAccumulateAmountSet(uint256 oldAmount, uint256 newAmount);
    event PolDailyEthCapSet(uint256 oldCap, uint256 newCap);
    event PolHarvestProposed(uint256 lpAmount, uint256 readyAt);
    event PolHarvestCancelled(uint256 lpAmount);
    event PolHarvested(address indexed treasury, uint256 lpAmount, uint256 sendOut, uint256 ethOut);
}

/// @notice One `polAccumulate` run, for the game UI.
struct PolAccumulation {
    uint64 timestamp;
    uint256 ethUsed;
    uint256 sendBought;
    uint256 sendAdded;
    uint256 lpMinted;
}

/// @notice POL holdings, totals and caps.
struct PolStateView {
    uint256 poolId; // the SEND/ETH pool, 0 if none yet
    uint256 lpTokenId;
    uint256 ethHeld; // waiting to be accumulated
    uint256 sendHeld; // left over from earlier adds, used by the next one
    uint256 lpHeld; // protocol-owned liquidity in the POL escrow
    uint256 totalETHReceived;
    uint256 totalETHUsed;
    uint256 totalLPCreated;
    uint256 totalAccumulations;
    uint256 maxAccumulateAmount;
    uint256 dailyETHCap;
    uint256 dailyETHAccumulated;
    uint256 currentDayStart;
    uint256 lastAccumulateTime;
    uint256 nextAccumulateAt;
    uint256 nextSpend; // what an accumulate would spend now (0 if under 0.01 ETH)
    uint256 pendingHarvestLp;
    uint256 harvestReadyAt;
    uint256 harvestCap; // 10% of totalLPCreated
    address escrow;
}

/**
 * @title LibSendPol
 * @notice Protocol-owned liquidity: ETH from the fee router's POL share (or
 *         anyone's deposit), turned into SEND/ETH liquidity that the POL
 *         escrow keeps.
 * @dev    Ported from the original `POLAccumulator`. Every balance is an explicit
 *         counter (`ethHeld`, `sendHeld`, `lpHeld`) matching the escrow;
 *         the source spent `address(this).balance` (:391), which in a diamond
 *         would be every module's ETH.
 */
library LibSendPol {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.pol")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x34f7cbba8a02746d98c8504f70e467c4abcac7873504814a3a8b0191fcd97400;

    bytes32 internal constant MODULE = "farms.pol";

    /// @dev Ported from the original `POLAccumulator`,392,610-611.
    uint256 internal constant TWAP_PERIOD = 30 minutes;
    uint256 internal constant TWAP_MAX_STALENESS = 2 hours;
    uint256 internal constant TWAP_SAFETY_BPS = 50;
    uint256 internal constant HARVEST_TWAP_DEVIATION_BPS = 50;
    uint256 internal constant DEFAULT_MAX_ACCUMULATE_AMOUNT = 10 ether;
    uint256 internal constant MAX_ACCUMULATE_CAP = 100 ether;
    uint256 internal constant DEFAULT_DAILY_ETH_CAP = 50 ether;
    uint256 internal constant MAX_DAILY_ETH_CAP = 500 ether;
    uint256 internal constant MIN_CAP = 0.01 ether;
    uint256 internal constant MIN_ACCUMULATE = 0.01 ether;
    uint256 internal constant ACCUMULATE_COOLDOWN = 1 hours;
    uint256 internal constant DAILY_WINDOW = 1 days;
    uint256 internal constant POL_HARVEST_DELAY = 30 days;
    uint256 internal constant HARVEST_VALIDITY = 7 days;
    uint256 internal constant MAX_HARVEST_BPS = 1000;
    uint256 internal constant BPS = 10_000;

    /// @custom:storage-location erc7201:send.farms.pol
    struct Storage {
        uint256 ethHeld;
        uint256 sendHeld;
        uint256 lpHeld;
        uint256 maxAccumulateAmount;
        uint256 dailyETHCap;
        uint256 dailyETHAccumulated;
        uint256 currentDayStart;
        uint256 lastAccumulateTime;
        uint256 totalETHReceived;
        uint256 totalETHUsed;
        uint256 totalLPCreated;
        uint256 totalAccumulations;
        uint256 pendingHarvestLp;
        uint256 harvestReadyAt;
        PolAccumulation[] history;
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

    /// @notice Moves `amount` of ledger ETH from `from` into POL.
    /// @dev The source's `receive()` (:282-292).
    function credit(address from, uint256 amount) internal {
        if (amount == 0) return;
        LibLedger.move(from, escrow(), LibLedger.ETH, amount);
        Storage storage st = s();
        st.ethHeld += amount;
        st.totalETHReceived += amount;
        emit ITgPolEvents.PolEthReceived(from, amount);
    }

    /// @notice What the next accumulate may spend: held ETH, capped per call
    ///         and by what is left of the rolling daily cap (:391-411).
    function spendable() internal view returns (uint256 amount) {
        Storage storage st = s();
        amount = st.ethHeld;
        if (amount > st.maxAccumulateAmount) amount = st.maxAccumulateAmount;
        uint256 used = block.timestamp >= st.currentDayStart + DAILY_WINDOW ? 0 : st.dailyETHAccumulated;
        uint256 remaining = st.dailyETHCap > used ? st.dailyETHCap - used : 0;
        if (amount > remaining) amount = remaining;
    }

    // ------------------------------------------------------------------
    // TWAP checks (the original `POLAccumulator`)
    // ------------------------------------------------------------------

    function assertFresh(uint256 poolId) internal view {
        LibSendTwap.Oracle storage o = LibSendTwap.s().oracles[poolId];
        if (o.count == 0) revert PolOracleStale();
        TwapObservation storage latest = o.observations[LibSendTwap.latestIndex(o)];
        if (block.timestamp - latest.timestamp > TWAP_MAX_STALENESS) revert PolOracleStale();
        uint256 lastBypass = o.lastBypassUsed;
        if (lastBypass != 0 && block.timestamp - lastBypass < TWAP_PERIOD * 2) revert PolOracleStale();
    }

    function consult(uint256 poolId, uint256 tokenIn, uint256 amountIn) internal view returns (uint256 out) {
        TwapStatus status;
        (out, status) = LibSendTwap.tryConsult(poolId, tokenIn, amountIn, TWAP_PERIOD);
        if (status != TwapStatus.Ok) revert PolOracleUnavailable(uint8(status));
        if (out == 0) revert PolOracleStale();
    }

    /// @dev Spot within 0.5% of the 30-minute TWAP, priced per 1e18 SEND (:819-880).
    function assertSpotNearTwap(uint256 poolId) internal view returns (uint256 twapEthPerSend) {
        assertFresh(poolId);
        twapEthPerSend = consult(poolId, LibLedger.SEND, 1e18);
        (uint256 rT, uint256 rE) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], LibLedger.SEND);
        if (rT == 0 || rE == 0) revert PolOracleStale();
        uint256 spot = (rE * 1e18) / rT;
        uint256 delta = spot > twapEthPerSend ? spot - twapEthPerSend : twapEthPerSend - spot;
        if ((delta * BPS) / twapEthPerSend > HARVEST_TWAP_DEVIATION_BPS) {
            revert PolSpotDeviatesFromTwap(spot, twapEthPerSend);
        }
    }

    /// @notice The half-swap's floor: what `ethIn` buys from the pool moved
    ///         to the 30-minute TWAP price at its current k (fee and price
    ///         impact included), less 0.5%.
    /// @dev Replaces the source's `TWAP x 0.995 x 0.997` (the original `POLAccumulator`),
    ///      which priced the whole half at the TWAP with no price impact and
    ///      so reverted once half the budget was over ~0.5% of the pool's ETH.
    ///      The fair reserves are the source's own harvest technique (:1008-1024).
    function swapFloor(uint256 poolId, uint256 ethIn, uint256 twapEthPerSend) internal view returns (uint256) {
        (uint256 rS, uint256 rE) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], LibLedger.SEND);
        uint256 k = rS * rE;
        uint256 fairSend = LibSendMath.sqrt(LibSendMath.mulDiv(k, 1e18, twapEthPerSend));
        if (fairSend == 0) revert PolOracleStale();
        uint256 fairEth = k / fairSend;
        return (LibSendAmm.getAmountOut(ethIn, fairEth, fairSend) * (BPS - TWAP_SAFETY_BPS)) / BPS;
    }

    /// @dev Fair-value floors for burning `lpAmount`: the pool rebalanced to
    ///      the TWAP price at constant k, less 0.5% (:928-1035).
    function harvestFloors(uint256 poolId, uint256 lpAmount) internal view returns (uint256 floorToken, uint256 floorEth) {
        uint256 twapEthPerSend = assertSpotNearTwap(poolId);
        uint256 supply = LibLedger.totalSupply(LibSendAmm.lpId(poolId));
        if (supply == 0) return (0, 0);
        (uint256 rT, uint256 rE) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], LibLedger.SEND);
        uint256 k = rT * rE;
        uint256 fairSend = LibSendMath.sqrt(LibSendMath.mulDiv(k, 1e18, twapEthPerSend));
        if (fairSend == 0) revert PolOracleStale();
        uint256 fairEth = k / fairSend;
        floorToken = (((lpAmount * fairSend) / supply) * (BPS - TWAP_SAFETY_BPS)) / BPS;
        floorEth = (((lpAmount * fairEth) / supply) * (BPS - TWAP_SAFETY_BPS)) / BPS;
    }
}
