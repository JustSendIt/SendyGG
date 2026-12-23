// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendAmm} from "./libraries/LibSendAmm.sol";
import {TwapStatus} from "./libraries/LibSendTwap.sol";
import {
    LibSendFeeRouter,
    ITgFeeRouterEvents,
    FeeRouterConfigView,
    FeeRouterStatsView,
    FeeRouterZeroAmount,
    FeeRouterFeeTooHigh,
    FeeRouterZeroFee,
    FeeRouterNoOverride,
    FeeRouterStakerShareTooLow,
    FeeRouterPolShareTooHigh,
    FeeRouterSplitInvalid,
    FeeRouterUseConversion,
    FeeRouterNotCurrency
} from "./libraries/LibSendFeeRouter.sol";

/**
 * @title FeeRouterAdminFacet
 * @notice Owner settings of the fee router (fee, per-token fee, fee split,
 *         the pairless SEND-fee exit) and its views for the game UI.
 * @dev    Ported from the original `SwapFeeRouterAdmin` (the "EIP-170 admin sister") and
 *         the original `SwapFeeRouter`'s `apply*` setters. In a diamond the sister has no
 *         reason to exist: the owner writes the settings directly, with the
 *         source's bounds, and the 24-48 h TimelockAdmin delays, the 7-day
 *         admin replacement, the pause guardian, the premium-access registry
 *         and the TWAP-snapshot reset are dropped (see contracts/farms/README.md). The
 *         revenue distributor, POL accumulator, referral splitter and
 *         treasury are fixed: the first three are modules of this diamond,
 *         the last is `LibGuard.treasury()`.
 */
contract FeeRouterAdminFacet is ITgFeeRouterEvents, Guarded {
    bytes32 private constant MODULE = LibSendFeeRouter.MODULE;
    uint256 private constant ETH = LibLedger.ETH;
    uint256 private constant SEND = LibLedger.SEND;

    /// @notice Sets the venue fee, at most 100 bps.
    /// @dev Ported from the original `SwapFeeRouter` / the original `SwapFeeRouterAdmin`.
    function feeRouterSetFeeBps(uint256 feeBps) external onlyOwner {
        if (feeBps > LibSendFeeRouter.MAX_FEE_BPS) revert FeeRouterFeeTooHigh(feeBps, LibSendFeeRouter.MAX_FEE_BPS);
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        emit FeeRouterFeeBpsChanged(st.feeBps, feeBps);
        st.feeBps = feeBps;
    }

    /// @notice Overrides the fee for swaps that start at `token` (1-100 bps).
    /// @dev Ported from the original `SwapFeeRouter` / the original `SwapFeeRouterAdmin` (0 is refused, :242).
    function feeRouterSetInputTokenFee(uint256 token, uint256 feeBps) external onlyOwner {
        if (!LibLedger.isCurrency(token)) revert FeeRouterNotCurrency(token);
        if (feeBps == 0) revert FeeRouterZeroFee();
        if (feeBps > LibSendFeeRouter.MAX_FEE_BPS) revert FeeRouterFeeTooHigh(feeBps, LibSendFeeRouter.MAX_FEE_BPS);
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        st.inputTokenFeeBps[token] = feeBps;
        st.hasInputTokenFeeOverride[token] = true;
        emit FeeRouterInputTokenFeeSet(token, feeBps, false);
    }

    /// @notice Removes `token`'s fee override.
    /// @dev Ported from the original `SwapFeeRouterAdmin` (removing a missing override is refused).
    function feeRouterClearInputTokenFee(uint256 token) external onlyOwner {
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        if (!st.hasInputTokenFeeOverride[token]) revert FeeRouterNoOverride(token);
        delete st.inputTokenFeeBps[token];
        delete st.hasInputTokenFeeOverride[token];
        emit FeeRouterInputTokenFeeSet(token, 0, true);
    }

    /// @notice Sets the split of distributed fees: stakers at least 5,000 bps,
    ///         POL at most 2,500 bps, the remainder to the treasury.
    /// @dev Ported from the original `SwapFeeRouter` / the original `SwapFeeRouterAdmin`.
    function feeRouterSetSplit(uint256 stakerShareBps, uint256 polShareBps) external onlyOwner {
        if (stakerShareBps < LibSendFeeRouter.MIN_STAKER_SHARE_BPS) {
            revert FeeRouterStakerShareTooLow(stakerShareBps, LibSendFeeRouter.MIN_STAKER_SHARE_BPS);
        }
        if (polShareBps > LibSendFeeRouter.MAX_POL_SHARE_BPS) {
            revert FeeRouterPolShareTooHigh(polShareBps, LibSendFeeRouter.MAX_POL_SHARE_BPS);
        }
        if (stakerShareBps + polShareBps > LibSendFeeRouter.BPS) revert FeeRouterSplitInvalid();
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        st.stakerShareBps = stakerShareBps;
        st.polShareBps = polShareBps;
        emit FeeRouterSplitChanged(stakerShareBps, polShareBps, LibSendFeeRouter.BPS - stakerShareBps - polShareBps);
    }

    /// @notice Sends the pooled SEND fees to the treasury, only while there is
    ///         no SEND/ETH pool to sell them into.
    /// @dev Ported from the original `SwapFeeRouter` (pairless tokens only).
    function feeRouterWithdrawSendFees() external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (LibSendAmm.poolIdOf(SEND, ETH) != 0) revert FeeRouterUseConversion();
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        amount = st.accumulatedSendFees;
        if (amount == 0) revert FeeRouterZeroAmount();
        st.accumulatedSendFees = 0;
        address treasury = LibGuard.treasury();
        LibLedger.move(LibSendFeeRouter.escrow(), treasury, SEND, amount);
        emit FeeRouterSendFeesWithdrawn(treasury, amount);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Fee in bps for a swap that starts at `inputToken`.
    function feeRouterEffectiveFeeBps(uint256 inputToken) external view returns (uint256) {
        return LibSendFeeRouter.effectiveFeeBps(inputToken);
    }

    function feeRouterConfig() external view returns (FeeRouterConfigView memory v) {
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        v.feeBps = st.feeBps;
        v.ethInputFeeBps = LibSendFeeRouter.effectiveFeeBps(ETH);
        v.sendInputFeeBps = LibSendFeeRouter.effectiveFeeBps(SEND);
        v.stakerShareBps = st.stakerShareBps;
        v.polShareBps = st.polShareBps;
        v.treasuryShareBps = LibSendFeeRouter.BPS - st.stakerShareBps - st.polShareBps;
        v.maxFeeBps = LibSendFeeRouter.MAX_FEE_BPS;
        v.minStakerShareBps = LibSendFeeRouter.MIN_STAKER_SHARE_BPS;
        v.maxPolShareBps = LibSendFeeRouter.MAX_POL_SHARE_BPS;
        v.conversionCooldown = LibSendFeeRouter.CONVERSION_COOLDOWN;
        v.minTwapPeriod = LibSendFeeRouter.MIN_TWAP_PERIOD;
        v.twapSafetyBps = LibSendFeeRouter.TWAP_SAFETY_BPS;
        v.minConversionEthOut = LibSendFeeRouter.MIN_CONVERSION_ETH_OUT;
        v.escrow = LibSendFeeRouter.escrow();
    }

    function feeRouterStats() external view returns (FeeRouterStatsView memory v) {
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        v.totalETHFees = st.totalETHFees;
        v.accumulatedETHFees = st.accumulatedETHFees;
        v.totalSendFees = st.totalSendFees;
        v.accumulatedSendFees = st.accumulatedSendFees;
        v.lastConvertedAt = st.lastConvertedAt;
        v.nextConversionAt = st.lastConvertedAt == 0 ? 0 : st.lastConvertedAt + LibSendFeeRouter.CONVERSION_COOLDOWN;
        v.totalDistributed = st.totalDistributed;
        v.totalToStakers = st.totalToStakers;
        v.totalToPol = st.totalToPol;
        v.totalToTreasury = st.totalToTreasury;
        v.distributions = st.distributions;
        v.totalConvertedSend = st.totalConvertedSend;
        v.totalConvertedEth = st.totalConvertedEth;
    }

    /// @notice What the next `feeRouterConvertSendFees` would face now:
    ///         the SEND it would sell (the pooled fees, capped at 1% of the
    ///         pool's SEND reserve), its floor (0 if the TWAP cannot answer,
    ///         see `twapStatus`) and the spot quote for that amount.
    function feeRouterConvertPreview()
        external
        view
        returns (uint256 sendAmount, uint256 twapFloor, uint8 twapStatus, uint256 spotQuote)
    {
        uint256 pooled = LibSendFeeRouter.s().accumulatedSendFees;
        uint256 poolId = LibSendAmm.poolIdOf(SEND, ETH);
        if (pooled == 0 || poolId == 0) return (pooled, 0, uint8(TwapStatus.UnknownPool), 0);
        sendAmount = LibSendFeeRouter.conversionAmount(poolId, pooled);
        TwapStatus status;
        (twapFloor, status) = LibSendFeeRouter.conversionFloor(poolId, sendAmount);
        twapStatus = uint8(status);
        (uint256 rIn, uint256 rOut) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], SEND);
        if (rIn != 0 && rOut != 0 && sendAmount != 0) spotQuote = LibSendAmm.getAmountOut(sendAmount, rIn, rOut);
    }
}
