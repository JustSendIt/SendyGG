// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {
    LibFrAggregator,
    AggregatorQuote,
    AggregatorConfigView
} from "./libraries/LibFrAggregator.sol";

/**
 * @title AggregatorViewFacet
 * @notice Reads of the route finder for the game's compass: both venues'
 *         quotes for a buy or a sell, the split, the winner, and the
 *         settings and totals.
 */
contract AggregatorViewFacet {
    /// @notice What `aggregatorBuySend(ethIn, …)` would do now: the pool's
    ///         quote, the curve's, the split and the winning plan.
    function aggregatorQuoteBuy(uint256 ethIn) external view returns (AggregatorQuote memory) {
        return LibFrAggregator.plan(true, ethIn, LibFrAggregator.s().feeBps);
    }

    /// @notice What `aggregatorSellSend(sendIn, …)` would do now.
    function aggregatorQuoteSell(uint256 sendIn) external view returns (AggregatorQuote memory) {
        return LibFrAggregator.plan(false, sendIn, LibFrAggregator.s().feeBps);
    }

    function aggregatorConfig() external view returns (AggregatorConfigView memory c) {
        LibFrAggregator.Storage storage st = LibFrAggregator.s();
        c.feeBps = st.feeBps;
        c.maxFeeBps = LibFrAggregator.MAX_FEE_BPS;
        c.ammKeepBps = LibFrAggregator.AMM_KEEP_BPS;
        c.escrow = LibFrAggregator.escrow();
        c.treasury = LibGuard.treasury();
        c.swaps = st.swaps;
        c.viaAmm = st.viaAmm;
        c.viaCurve = st.viaCurve;
        c.viaSplit = st.viaSplit;
        c.ethIn = st.ethIn;
        c.sendOut = st.sendOut;
        c.sendIn = st.sendIn;
        c.ethOut = st.ethOut;
        c.feesEth = st.feesEth;
        c.feesSend = st.feesSend;
    }
}
