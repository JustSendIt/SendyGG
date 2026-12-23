// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendAmm} from "./libraries/LibSendAmm.sol";
import {LibSendPol} from "./libraries/LibSendPol.sol";
import {LibSendRevenue} from "./libraries/LibSendRevenue.sol";
import {TwapStatus} from "./libraries/LibSendTwap.sol";
import {
    LibSendFeeRouter,
    ITgFeeRouterEvents,
    FeeRouterZeroAmount,
    FeeRouterInvalidPath,
    FeeRouterInvalidRecipient,
    FeeRouterFeeExceedsMax,
    FeeRouterSlippage,
    FeeRouterConversionCooldown,
    FeeRouterTwapUnavailable,
    FeeRouterBelowMinimum,
    FeeRouterNotCurrency,
    FeeRouterNothingToAbsorb
} from "./libraries/LibSendFeeRouter.sol";

/**
 * @title FeeRouterFacet
 * @notice The app's way to trade on Send AMM: swaps through here pay
 *         a 0.5% venue fee in ETH. A qualified referrer gets 20% of it; the
 *         rest waits here until anyone calls `feeRouterDistribute`, which
 *         sends the staker share (100% by default) to the revenue module for
 *         veSEND holders, the POL share (0% by default, at most 25%) to
 *         protocol-owned liquidity, and any remainder to the treasury.
 *         SEND fees (deposits from other modules, absorbed donations) are
 *         sold for ETH under a 30-minute TWAP floor and join the same split.
 * @dev    Ported from the original `SwapFeeRouter` and the original `SwapFeeRouterConvertLib`.
 *         The only pool is SEND/ETH, so every swap has ETH on one side: the
 *         fee comes off the ETH input (ETH->SEND) or the ETH output
 *         (SEND->ETH), as in the source (:721,787). The source's
 *         token->token and fee-on-transfer variants cannot occur and are not
 *         ported; neither are multi-hop conversions (owner-only in the source,
 *         ConvertLib.sol:463). Calls into the AMM, referral, revenue and POL
 *         modules are internal library calls: no ETH push, no gas stipends,
 *         no `pendingDistribution` queue.
 */
contract FeeRouterFacet is ITgFeeRouterEvents, Guarded {
    bytes32 private constant MODULE = LibSendFeeRouter.MODULE;
    uint256 private constant ETH = LibLedger.ETH;
    uint256 private constant SEND = LibLedger.SEND;

    /// @notice Swaps `amountIn` of `path[0]` from the caller (after wrapping
    ///         `msg.value`) through the AMM, paying the venue fee, and sends
    ///         at least `amountOutMin` of the last token, after the fee, to `to`.
    /// @param maxFeeBps The most fee, in bps, the caller accepts.
    /// @dev Ported from the original `SwapFeeRouter` (swapExactETHForTokens,
    ///      swapExactTokensForETH). Deadlines are dropped (ledger swaps settle
    ///      in this call).
    function feeRouterSwap(uint256[] calldata path, uint256 amountIn, uint256 amountOutMin, address to, uint256 maxFeeBps)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 amountOut, uint256 fee)
    {
        LibLedger.wrapValue();
        _validate(path, amountIn, to);
        uint256 bps = LibSendFeeRouter.effectiveFeeBps(path[0]);
        if (bps > maxFeeBps) revert FeeRouterFeeExceedsMax(bps, maxFeeBps);
        if (path[0] == ETH) (amountOut, fee) = _swapEthIn(path, amountIn, amountOutMin, to, bps);
        else (amountOut, fee) = _swapEthOut(path, amountIn, amountOutMin, to, bps);
        _emitSwap(path[0], path[path.length - 1], amountIn, amountOut, fee);
        LibSendPower.earn(msg.sender, LibSendPower.FEE_ROUTER_SWAP, 0);
    }

    function _emitSwap(uint256 tokenIn, uint256 tokenOut, uint256 amountIn, uint256 amountOut, uint256 fee) private {
        emit FeeRouterSwapExecuted(msg.sender, tokenIn, tokenOut, amountIn, amountOut, fee);
    }

    /// @notice What `feeRouterSwap` would pay out and charge now.
    function feeRouterQuote(uint256[] calldata path, uint256 amountIn)
        external
        view
        returns (uint256 amountOut, uint256 fee, uint256 feeBps)
    {
        _checkPath(path);
        if (amountIn == 0) revert FeeRouterZeroAmount();
        feeBps = LibSendFeeRouter.effectiveFeeBps(path[0]);
        if (path[0] == ETH) {
            fee = LibSendFeeRouter.feeOf(amountIn, feeBps);
            (, uint256[] memory amounts) = LibSendAmm.getAmountsOut(path, amountIn - fee);
            amountOut = amounts[amounts.length - 1];
        } else {
            (, uint256[] memory amounts) = LibSendAmm.getAmountsOut(path, amountIn);
            uint256 gross = amounts[amounts.length - 1];
            fee = LibSendFeeRouter.feeOf(gross, feeBps);
            amountOut = gross - fee;
        }
    }

    /// @dev ETH in: the fee comes off the input (:721-733).
    function _swapEthIn(uint256[] calldata path, uint256 amountIn, uint256 amountOutMin, address to, uint256 bps)
        private
        returns (uint256 amountOut, uint256 fee)
    {
        fee = LibSendFeeRouter.feeOf(amountIn, bps);
        LibLedger.move(msg.sender, LibSendFeeRouter.escrow(), ETH, fee);
        amountOut = LibSendAmm.swapExactIn(msg.sender, path, amountIn - fee, amountOutMin, to);
        LibSendFeeRouter.recordEthFee(msg.sender, fee);
    }

    /// @dev ETH out: the minimum is grossed up for the fee, the AMM pays the
    ///      escrow, and the fee comes off the output (:770-803). The gross-up
    ///      rounds down and the exact check is on the net: the source rounded
    ///      up (:774), which refused a minimum equal to the quoted output by 1 wei.
    function _swapEthOut(uint256[] calldata path, uint256 amountIn, uint256 amountOutMin, address to, uint256 bps)
        private
        returns (uint256 amountOut, uint256 fee)
    {
        address esc = LibSendFeeRouter.escrow();
        uint256 adjustedMin = (amountOutMin * LibSendFeeRouter.BPS) / (LibSendFeeRouter.BPS - bps);
        uint256 received = LibSendAmm.swapExactIn(msg.sender, path, amountIn, adjustedMin, esc);
        fee = LibSendFeeRouter.feeOf(received, bps);
        amountOut = received - fee;
        if (amountOut < amountOutMin) revert FeeRouterSlippage(amountOut, amountOutMin);
        LibLedger.move(esc, to, ETH, amountOut);
        LibSendFeeRouter.recordEthFee(msg.sender, fee);
    }

    function _validate(uint256[] calldata path, uint256 amountIn, address to) private pure {
        if (amountIn == 0) revert FeeRouterZeroAmount();
        _checkPath(path);
        if (to == LibSendFeeRouter.escrow()) revert FeeRouterInvalidRecipient(to);
    }

    /// @dev 2-10 tokens, no duplicates, ETH at one end (:716-719,758-761,2000-2008).
    function _checkPath(uint256[] calldata path) private pure {
        uint256 n = path.length;
        if (n < 2 || n > LibSendFeeRouter.MAX_PATH_LENGTH) revert FeeRouterInvalidPath();
        if (path[0] != ETH && path[n - 1] != ETH) revert FeeRouterInvalidPath();
        for (uint256 i; i < n; ++i) {
            for (uint256 j = i + 1; j < n; ++j) {
                if (path[i] == path[j]) revert FeeRouterInvalidPath();
            }
        }
    }

    // ------------------------------------------------------------------
    // distribution
    // ------------------------------------------------------------------

    /// @notice Splits the pooled ETH fees: staker share to the revenue
    ///         module's inbox, POL share to protocol-owned liquidity, the rest
    ///         to the treasury. Anyone may.
    /// @dev Ported from the original `SwapFeeRouter`. The legs are internal
    ///      ledger credits, so none can fail and park in `pendingDistribution`.
    function feeRouterDistribute()
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 stakerAmount, uint256 polAmount, uint256 treasuryAmount)
    {
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        uint256 amount = st.accumulatedETHFees;
        if (amount == 0) revert FeeRouterZeroAmount();
        st.accumulatedETHFees = 0;
        stakerAmount = (amount * st.stakerShareBps) / LibSendFeeRouter.BPS;
        polAmount = (amount * st.polShareBps) / LibSendFeeRouter.BPS;
        treasuryAmount = amount - stakerAmount - polAmount;
        address esc = LibSendFeeRouter.escrow();
        LibSendRevenue.credit(esc, stakerAmount);
        LibSendPol.credit(esc, polAmount);
        if (treasuryAmount != 0) LibLedger.move(esc, LibGuard.treasury(), ETH, treasuryAmount);
        st.totalDistributed += amount;
        st.totalToStakers += stakerAmount;
        st.totalToPol += polAmount;
        st.totalToTreasury += treasuryAmount;
        st.distributions += 1;
        emit FeeRouterDistributed(stakerAmount, polAmount, treasuryAmount);
    }

    // ------------------------------------------------------------------
    // SEND fees
    // ------------------------------------------------------------------

    /// @notice Sells pooled SEND fees for ETH on the SEND/ETH pool and adds
    ///         the ETH to the fees awaiting distribution: all of them, but at
    ///         most 1% of the pool's SEND reserve per call (the rest waits for
    ///         the next call). Anyone may, at most once an hour, at no less
    ///         than what the amount buys from the pool moved to the 30-minute
    ///         TWAP price (impact included), minus 1.5%. When the TWAP cannot
    ///         answer (too few, stale or bypassed observations) only the owner
    ///         may, at its own minimum.
    /// @dev Ported from the original `SwapFeeRouterConvertLib`,553-632. Fixed:
    ///      the floor came from a snapshot taken at the token's previous
    ///      conversion, so it averaged over however long ago that was, weeks
    ///      possibly (:596-627); here it is the TWAP module's rolling 30-minute
    ///      window. And after a sequencer outage the source reverted for
    ///      everyone, the owner included, until a 7-day snapshot reset
    ///      (:574-582); here the owner can always convert at its own minimum,
    ///      and the oracle recovers by itself with fresh updates. R3 review:
    ///      the floor priced the whole pile at the TWAP with no price impact,
    ///      so above ~1.2% of depth no keeper could ever convert; it now uses
    ///      fair reserves at the TWAP price (`LibSendFeeRouter.conversionFloor`)
    ///      and sells at most 1% of the reserve per call.
    function feeRouterConvertSendFees(uint256 minEthOut)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 ethOut)
    {
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        uint256 pooled = st.accumulatedSendFees;
        if (pooled == 0) revert FeeRouterZeroAmount();
        uint256 last = st.lastConvertedAt;
        if (last != 0 && block.timestamp < last + LibSendFeeRouter.CONVERSION_COOLDOWN) {
            revert FeeRouterConversionCooldown(last + LibSendFeeRouter.CONVERSION_COOLDOWN);
        }
        st.lastConvertedAt = block.timestamp;
        uint256 poolId = LibSendAmm.poolIdOf(SEND, ETH);
        uint256 amount = LibSendFeeRouter.conversionAmount(poolId, pooled);
        if (amount == 0) revert FeeRouterZeroAmount();
        uint256 effectiveMin = _conversionFloor(poolId, amount, minEthOut);
        st.accumulatedSendFees = pooled - amount;
        uint256[] memory path = new uint256[](2);
        path[0] = SEND;
        path[1] = ETH;
        address esc = LibSendFeeRouter.escrow();
        ethOut = LibSendAmm.swapExactIn(esc, path, amount, effectiveMin, esc);
        st.accumulatedETHFees += ethOut;
        st.totalConvertedSend += amount;
        st.totalConvertedEth += ethOut;
        emit FeeRouterSendFeesConverted(amount, ethOut);
    }

    function _conversionFloor(uint256 poolId, uint256 amount, uint256 minEthOut) private returns (uint256 effectiveMin) {
        bool isOwner = msg.sender == LibDiamond.contractOwner();
        (uint256 twapMin, TwapStatus status) = LibSendFeeRouter.conversionFloor(poolId, amount);
        if (status != TwapStatus.Ok) {
            if (!isOwner) revert FeeRouterTwapUnavailable(uint8(status));
            emit FeeRouterConversionFloor(minEthOut, minEthOut, true);
            return minEthOut;
        }
        effectiveMin = minEthOut > twapMin ? minEthOut : twapMin;
        if (!isOwner && effectiveMin < LibSendFeeRouter.MIN_CONVERSION_ETH_OUT) {
            revert FeeRouterBelowMinimum(effectiveMin, LibSendFeeRouter.MIN_CONVERSION_ETH_OUT);
        }
        emit FeeRouterConversionFloor(effectiveMin, minEthOut, false);
    }

    /// @notice Adds `amount` of the caller's ETH or SEND to the fees (after
    ///         wrapping `msg.value`): ETH joins the next distribution, SEND
    ///         the next conversion. For other modules' fees, or anyone's gift.
    function feeRouterDepositFees(uint256 token, uint256 amount) external payable whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibLedger.wrapValue();
        if (amount == 0) revert FeeRouterZeroAmount();
        if (!LibLedger.isCurrency(token)) revert FeeRouterNotCurrency(token);
        LibLedger.move(msg.sender, LibSendFeeRouter.escrow(), token, amount);
        _book(token, amount);
        emit FeeRouterFeesDeposited(msg.sender, token, amount);
    }

    /// @notice Books ETH or SEND sent to the escrow by plain ledger transfer
    ///         as fees. Anyone may.
    /// @dev Replaces the source's 48 h ETH sweep (the original `SwapFeeRouter`) and
    ///      `sweepTokens` (:1866-1885): stray currency becomes fees for stakers.
    function feeRouterAbsorb(uint256 token) external nonReentrant(MODULE) returns (uint256 amount) {
        if (!LibLedger.isCurrency(token)) revert FeeRouterNotCurrency(token);
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        uint256 held = LibLedger.balanceOf(LibSendFeeRouter.escrow(), token);
        uint256 booked = token == ETH ? st.accumulatedETHFees : st.accumulatedSendFees;
        if (held <= booked) revert FeeRouterNothingToAbsorb(token);
        amount = held - booked;
        _book(token, amount);
        emit FeeRouterAbsorbed(token, amount);
    }

    function _book(uint256 token, uint256 amount) private {
        LibSendFeeRouter.Storage storage st = LibSendFeeRouter.s();
        if (token == ETH) {
            st.totalETHFees += amount;
            st.accumulatedETHFees += amount;
        } else {
            st.totalSendFees += amount;
            st.accumulatedSendFees += amount;
        }
    }
}
