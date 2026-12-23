// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSendAmm} from "./LibSendAmm.sol";
import {LibSendMath} from "./LibSendMath.sol";
import {LibSendReferral} from "./LibSendReferral.sol";
import {LibSendTwap, TwapStatus} from "./LibSendTwap.sol";

/// @notice An amount that must be positive was zero.
error FeeRouterZeroAmount();
/// @notice A swap path is 2-10 tokens, starts or ends at ETH, and repeats none.
error FeeRouterInvalidPath();
/// @notice The fee router's own escrow cannot receive a swap.
error FeeRouterInvalidRecipient(address to);
/// @notice The fee now is above the caller's `maxFeeBps`.
error FeeRouterFeeExceedsMax(uint256 feeBps, uint256 maxFeeBps);
/// @notice After the fee, the swap pays less than the caller's minimum.
error FeeRouterSlippage(uint256 amountOut, uint256 amountOutMin);
/// @notice Fees are capped at 100 bps (1%).
error FeeRouterFeeTooHigh(uint256 feeBps, uint256 maxFeeBps);
/// @notice A per-token override cannot be 0 bps; clear it instead.
error FeeRouterZeroFee();
/// @notice The token has no fee override.
error FeeRouterNoOverride(uint256 token);
/// @notice Stakers get at least 5,000 bps of distributed fees.
error FeeRouterStakerShareTooLow(uint256 stakerShareBps, uint256 minBps);
/// @notice POL gets at most 2,500 bps of distributed fees.
error FeeRouterPolShareTooHigh(uint256 polShareBps, uint256 maxBps);
/// @notice Staker and POL shares together exceed 10,000 bps.
error FeeRouterSplitInvalid();
/// @notice SEND fees convert at most once an hour.
error FeeRouterConversionCooldown(uint256 readyAt);
/// @notice The TWAP cannot price the conversion; `status` is a TwapStatus. The owner can still convert.
error FeeRouterTwapUnavailable(uint8 status);
/// @notice Non-owner conversions must be worth at least 1e14 wei.
error FeeRouterBelowMinimum(uint256 effectiveMinEthOut, uint256 minimum);
/// @notice SEND fees with a SEND/ETH pool to sell into must be converted, not withdrawn.
error FeeRouterUseConversion();
/// @notice Only the two currencies (ETH and SEND) can be fees.
error FeeRouterNotCurrency(uint256 token);
/// @notice The escrow holds nothing beyond the accounted fees of this token.
error FeeRouterNothingToAbsorb(uint256 token);

/// @title Events of the Send fee-router module
interface ITgFeeRouterEvents {
    event FeeRouterSwapExecuted(
        address indexed user, uint256 tokenIn, uint256 tokenOut, uint256 amountIn, uint256 amountOut, uint256 fee
    );
    event FeeRouterEthFeeRecorded(address indexed user, uint256 fee, uint256 referrerShare);
    event FeeRouterFeeBpsChanged(uint256 oldFeeBps, uint256 newFeeBps);
    event FeeRouterInputTokenFeeSet(uint256 indexed token, uint256 feeBps, bool removed);
    event FeeRouterSplitChanged(uint256 stakerShareBps, uint256 polShareBps, uint256 treasuryShareBps);
    event FeeRouterDistributed(uint256 stakerAmount, uint256 polAmount, uint256 treasuryAmount);
    event FeeRouterSendFeesConverted(uint256 sendAmount, uint256 ethReceived);
    event FeeRouterConversionFloor(uint256 effectiveMinEthOut, uint256 callerMinEthOut, bool bootstrap);
    event FeeRouterSendFeesWithdrawn(address indexed to, uint256 amount);
    event FeeRouterFeesDeposited(address indexed from, uint256 indexed token, uint256 amount);
    event FeeRouterAbsorbed(uint256 indexed token, uint256 amount);
}

/// @notice The fee router's settings and fixed numbers.
struct FeeRouterConfigView {
    uint256 feeBps;
    uint256 ethInputFeeBps; // effective fee on swaps that start at ETH
    uint256 sendInputFeeBps; // effective fee on swaps that start at SEND
    uint256 stakerShareBps;
    uint256 polShareBps;
    uint256 treasuryShareBps;
    uint256 maxFeeBps;
    uint256 minStakerShareBps;
    uint256 maxPolShareBps;
    uint256 conversionCooldown;
    uint256 minTwapPeriod;
    uint256 twapSafetyBps;
    uint256 minConversionEthOut;
    address escrow;
}

/// @notice Fee totals and what is waiting to be distributed or converted.
struct FeeRouterStatsView {
    uint256 totalETHFees; // every ETH fee charged, the referrer share included
    uint256 accumulatedETHFees; // waiting for `feeRouterDistribute`
    uint256 totalSendFees;
    uint256 accumulatedSendFees; // waiting for `feeRouterConvertSendFees`
    uint256 lastConvertedAt;
    uint256 nextConversionAt;
    uint256 totalDistributed;
    uint256 totalToStakers;
    uint256 totalToPol;
    uint256 totalToTreasury;
    uint256 distributions;
    uint256 totalConvertedSend;
    uint256 totalConvertedEth;
}

/**
 * @title LibSendFeeRouter
 * @notice The venue fee on AMM swaps routed through the fee router, and
 *         where it goes: the referrer's share (if any) to the referral
 *         module, the rest pooled here and split by `feeRouterDistribute`
 *         between veSEND stakers (the revenue module), protocol-owned
 *         liquidity and the treasury.
 * @dev    Ported from the original `SwapFeeRouter`, the original `SwapFeeRouterAdmin` and
 *         the original `SwapFeeRouterConvertLib`. All amounts are explicit counters
 *         matching the module escrow; the source's `address(this).balance`
 *         deltas (:781-783,1651-1656) would count every module's ETH.
 */
library LibSendFeeRouter {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.feeRouter")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xabebe15d46e25ce36472073364d85fbd9bf803c7657978c8323bb8ea57d53d00;

    bytes32 internal constant MODULE = "farms.feeRouter";

    /// @dev Ported from the original `SwapFeeRouter` and the original `SwapFeeRouterConvertLib`;
    ///      the 50 bps fee is the original deploy script and RobinhoodChainConfig.sol:60.
    uint256 internal constant DEFAULT_FEE_BPS = 50;
    uint256 internal constant MAX_FEE_BPS = 100;
    uint256 internal constant BPS = 10_000;
    uint256 internal constant MAX_PATH_LENGTH = 10;
    uint256 internal constant DEFAULT_STAKER_SHARE_BPS = 10_000;
    uint256 internal constant DEFAULT_POL_SHARE_BPS = 0;
    uint256 internal constant MIN_STAKER_SHARE_BPS = 5_000;
    uint256 internal constant MAX_POL_SHARE_BPS = 2_500;
    uint256 internal constant CONVERSION_COOLDOWN = 1 hours;
    uint256 internal constant MIN_TWAP_PERIOD = 30 minutes;
    uint256 internal constant TWAP_SAFETY_BPS = 150;
    uint256 internal constant MIN_CONVERSION_ETH_OUT = 1e14;
    /// @dev R3: one conversion sells at most 1% of the pool's SEND reserve.
    uint256 internal constant MAX_CONVERSION_BPS = 100;

    /// @custom:storage-location erc7201:send.farms.feeRouter
    struct Storage {
        uint256 feeBps;
        uint256 stakerShareBps;
        uint256 polShareBps;
        mapping(uint256 => uint256) inputTokenFeeBps;
        mapping(uint256 => bool) hasInputTokenFeeOverride;
        uint256 totalETHFees;
        uint256 accumulatedETHFees; // ledger ETH in the escrow
        uint256 totalSendFees;
        uint256 accumulatedSendFees; // ledger SEND in the escrow
        uint256 lastConvertedAt;
        uint256 totalDistributed;
        uint256 totalToStakers;
        uint256 totalToPol;
        uint256 totalToTreasury;
        uint256 distributions;
        uint256 totalConvertedSend;
        uint256 totalConvertedEth;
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

    /// @notice Fee in bps for a swap whose first token is `inputToken`:
    ///         its override if set, else the global fee.
    /// @dev Ported from the original `SwapFeeRouter` without the Gold Card
    ///      premium discount (no premium-access registry is in the diamond).
    function effectiveFeeBps(uint256 inputToken) internal view returns (uint256) {
        Storage storage st = s();
        return st.hasInputTokenFeeOverride[inputToken] ? st.inputTokenFeeBps[inputToken] : st.feeBps;
    }

    /// @dev A non-zero rate always takes at least 1 wei (the original `SwapFeeRouter`).
    function feeOf(uint256 amount, uint256 bps) internal pure returns (uint256 fee) {
        fee = (amount * bps) / BPS;
        if (fee == 0 && bps > 0) fee = 1;
    }

    /// @notice What one conversion of the `pooled` SEND fees sells: all of
    ///         it, but at most 1% of the pool's SEND reserve (R3 review: the
    ///         source sold the whole pile in one swap).
    function conversionAmount(uint256 poolId, uint256 pooled) internal view returns (uint256 amount) {
        amount = pooled;
        if (poolId == 0) return amount;
        (uint256 rS,) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], LibLedger.SEND);
        uint256 cap = (rS * MAX_CONVERSION_BPS) / BPS;
        if (amount > cap) amount = cap;
    }

    /// @notice The conversion floor for selling `amount` SEND: what it buys
    ///         from the pool moved to the 30-minute TWAP price at its current
    ///         k (fee and price impact included), less 1.5%. `status` is the
    ///         TWAP's; the floor is 0 unless it is Ok.
    /// @dev R3 review: the floor was the TWAP value of the whole amount with
    ///      no price impact, which no pool could pay above ~1.2% of its depth,
    ///      so keeper conversions stopped for good. This is POL's `swapFloor`
    ///      technique (fair reserves at the TWAP price, the original `POLAccumulator`).
    function conversionFloor(uint256 poolId, uint256 amount) internal view returns (uint256 floor, TwapStatus status) {
        if (amount == 0) return (0, TwapStatus.InvalidAmount);
        uint256 twapEthPerSend;
        (twapEthPerSend, status) = LibSendTwap.tryConsult(poolId, LibLedger.SEND, 1e18, MIN_TWAP_PERIOD);
        if (status != TwapStatus.Ok) return (0, status);
        if (twapEthPerSend == 0) return (0, TwapStatus.InvalidAmount); // SEND worth under 1 wei per 1e18
        (uint256 rS, uint256 rE) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], LibLedger.SEND);
        uint256 k = rS * rE;
        uint256 fairSend = LibSendMath.sqrt(LibSendMath.mulDiv(k, 1e18, twapEthPerSend));
        if (fairSend == 0) return (0, TwapStatus.InvalidAmount);
        uint256 fairEth = k / fairSend;
        if (fairEth == 0) return (0, TwapStatus.InvalidAmount);
        floor = (LibSendAmm.getAmountOut(amount, fairSend, fairEth) * (BPS - TWAP_SAFETY_BPS)) / BPS;
    }

    /// @notice Books an ETH fee already in the escrow: the qualified
    ///         referrer's share moves to the referral module, the rest stays
    ///         here for distribution.
    /// @dev Replaces the original `SwapFeeRouter` + ReferralSplitter.recordFee:
    ///      the source forwarded 100% to the splitter and only got 80% back
    ///      through a separate `recoverCallerCredit` call (:1955-1969).
    function recordEthFee(address user, uint256 fee) internal {
        if (fee == 0) return;
        Storage storage st = s();
        st.totalETHFees += fee;
        uint256 share = LibSendReferral.recordFee(user, fee, escrow());
        st.accumulatedETHFees += fee - share;
        emit ITgFeeRouterEvents.FeeRouterEthFeeRecorded(user, fee, share);
    }
}
