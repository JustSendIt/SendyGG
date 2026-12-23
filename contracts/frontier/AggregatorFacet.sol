// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrAggregator,
    IAggregatorEvents,
    IAggregatorCurve,
    AggregatorQuote,
    AggregatorRoute,
    AggregatorZeroAmount,
    AggregatorFeeAboveMax,
    AggregatorNoRoute,
    AggregatorSlippage,
    AggregatorFeeTooHigh,
    AggregatorZeroAddress,
    AggregatorNothingToSweep
} from "./libraries/LibFrAggregator.sol";

/**
 * @title AggregatorFacet
 * @notice The route finder: buy SEND with ETH, or sell SEND for ETH, through
 *         whichever of the diamond's two venues pays more right now (the
 *         SEND/ETH pool or the latest sale curve), or split across both.
 *         It takes a small fee (0.25% to start, at most 1%) from the input
 *         for the treasury, and refuses to fill below the trader's floor.
 * @dev    See LibFrAggregator for the planner. The trader names the highest
 *         fee it accepts (`maxFeeBps`), so a fee change can never land on a
 *         trade it was not quoted for. Pause stops both swaps.
 */
contract AggregatorFacet is Guarded, IAggregatorEvents {
    bytes32 private constant MODULE = LibFrAggregator.MODULE;

    /// @notice Buys SEND with `ethIn` of your ledger ETH (ETH sent with the
    ///         call is credited first) along the best route; reverts unless
    ///         at least `minSendOut` arrives and the fee is at most `maxFeeBps`.
    function aggregatorBuySend(uint256 ethIn, uint256 minSendOut, uint256 maxFeeBps)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 sendOut)
    {
        LibLedger.wrapValue();
        AggregatorQuote memory q = _plan(true, ethIn, maxFeeBps);
        _pull(LibLedger.ETH, q);
        if (q.ammIn != 0) {
            sendOut = ISendAmm(address(this)).ammSwapExactIn(LibFrAggregator.path(true), q.ammIn, 0, msg.sender, block.timestamp);
        }
        if (q.curveIn != 0) {
            uint256 got = IAggregatorCurve(address(this)).curveBuy(q.saleId, q.curveIn, 0);
            LibLedger.move(address(this), msg.sender, LibLedger.SEND, got);
            sendOut += got;
        }
        if (sendOut < minSendOut) revert AggregatorSlippage(sendOut, minSendOut);
        LibFrAggregator.Storage storage st = LibFrAggregator.s();
        st.ethIn += ethIn;
        st.sendOut += sendOut;
        st.feesEth += q.fee;
        _emit(st, q, sendOut);
    }

    /// @notice Sells `sendIn` of your ledger SEND for ETH along the best
    ///         route; reverts unless at least `minEthOut` arrives and the fee
    ///         is at most `maxFeeBps`.
    function aggregatorSellSend(uint256 sendIn, uint256 minEthOut, uint256 maxFeeBps)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 ethOut)
    {
        AggregatorQuote memory q = _plan(false, sendIn, maxFeeBps);
        _pull(LibLedger.SEND, q);
        if (q.ammIn != 0) {
            ethOut = ISendAmm(address(this)).ammSwapExactIn(LibFrAggregator.path(false), q.ammIn, 0, msg.sender, block.timestamp);
        }
        if (q.curveIn != 0) {
            uint256 got = IAggregatorCurve(address(this)).curveSell(q.saleId, q.curveIn, 0);
            LibLedger.move(address(this), msg.sender, LibLedger.ETH, got);
            ethOut += got;
        }
        if (ethOut < minEthOut) revert AggregatorSlippage(ethOut, minEthOut);
        LibFrAggregator.Storage storage st = LibFrAggregator.s();
        st.sendIn += sendIn;
        st.ethOut += ethOut;
        st.feesSend += q.fee;
        _emit(st, q, ethOut);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Sets the route finder's fee (at most 1%), at once.
    function aggregatorSetFee(uint256 feeBps) external onlyOwner {
        if (feeBps > LibFrAggregator.MAX_FEE_BPS) revert AggregatorFeeTooHigh(feeBps, LibFrAggregator.MAX_FEE_BPS);
        LibFrAggregator.Storage storage st = LibFrAggregator.s();
        emit AggregatorFeeSet(st.feeBps, feeBps);
        st.feeBps = uint16(feeBps);
    }

    /// @notice Sends anything that reached the route finder's escrow (a plain
    ///         ledger transfer; the route finder never keeps funds there) to `to`.
    function aggregatorSweepStranded(uint256 id, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert AggregatorZeroAddress();
        address esc = LibFrAggregator.escrow();
        amount = LibLedger.balanceOf(esc, id);
        if (amount == 0) revert AggregatorNothingToSweep(id);
        LibLedger.move(esc, to, id, amount);
        emit AggregatorSwept(id, amount, to);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _plan(bool buy, uint256 amountIn, uint256 maxFeeBps) private view returns (AggregatorQuote memory q) {
        if (amountIn == 0) revert AggregatorZeroAmount();
        uint256 feeBps = LibFrAggregator.s().feeBps;
        if (feeBps > maxFeeBps) revert AggregatorFeeAboveMax(feeBps, maxFeeBps);
        q = LibFrAggregator.plan(buy, amountIn, feeBps);
        if (q.route == AggregatorRoute.None) revert AggregatorNoRoute();
    }

    /// @dev The fee to the treasury, the routed input to the diamond's own
    ///      ledger account, where the venues trade it from.
    function _pull(uint256 currency, AggregatorQuote memory q) private {
        if (q.fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), currency, q.fee);
        LibLedger.move(msg.sender, address(this), currency, q.net);
    }

    function _emit(LibFrAggregator.Storage storage st, AggregatorQuote memory q, uint256 out) private {
        st.swaps += 1;
        if (q.route == AggregatorRoute.Amm) st.viaAmm += 1;
        else if (q.route == AggregatorRoute.Curve) st.viaCurve += 1;
        else st.viaSplit += 1;
        emit AggregatorSwapped(msg.sender, q.buy, q.route, q.amountIn, q.fee, q.ammIn, q.curveIn, q.saleId, out);
        // the trader (the AMM and curve legs are the diamond's own self-calls, which earn nothing)
        LibSendPower.earn(msg.sender, LibSendPower.AGGREGATOR_SWAP, 0);
    }
}
