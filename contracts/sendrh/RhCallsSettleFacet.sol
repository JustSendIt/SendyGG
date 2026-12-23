// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhCalls, RhCallsTooMany} from "./libraries/LibRhCalls.sol";

/**
 * @title RhCallsSettleFacet
 * @notice The permissionless side of Send Calls: anyone may record a pair's
 *         prices (`rhObserve`, no tip) and settle a call, which pays the X
 *         ladder and the hold bonus for every observation interval since the
 *         last settlement (a Sent It settles in RhCallsHopFacet). The owner names the v2 factories whose
 *         pairs count and sets the pool-value floors.
 * @dev    Settlement replaces the site's 45-second refresh sweep
 *         (server.js:15586-15720), which a chain cannot afford for every call:
 *         observations are per pair and shared, and each call or Sent It is
 *         walked forward lazily, at most the whole ring (96 intervals) per
 *         transaction. An observation older than the ring is never back-paid,
 *         as the site never back-pays an unobserved gap.
 */
contract RhCallsSettleFacet is Guarded {
    bytes32 private constant MODULE = LibRhCalls.MODULE;

    /// @notice Records `pair`'s cumulative prices now (at most every 15
    ///         minutes; reverts sooner). An empty pool records nothing and
    ///         marks the pair dead.
    /// @return recorded whether an observation was written
    function rhObserve(address pair) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (bool recorded) {
        return LibRhCalls.observe(pair, true);
    }

    /// @notice `rhObserve` for up to 32 pairs, skipping any observed in the last 15 minutes.
    /// @return recorded how many observations were written
    function rhObserveMany(address[] calldata pairs)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 recorded)
    {
        uint256 n = pairs.length;
        if (n > LibRhCalls.OBSERVE_BATCH_MAX) revert RhCallsTooMany(n, LibRhCalls.OBSERVE_BATCH_MAX);
        for (uint256 i; i < n; ++i) {
            if (LibRhCalls.observe(pairs[i], false)) ++recorded;
        }
    }

    /// @notice Settles call `id` up to the pair's newest observation (at most 96 intervals).
    /// @return steps the intervals settled
    function rhSettleCall(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 steps) {
        return LibRhCalls.settleCall(id, LibRhCalls.SETTLE_MAX_STEPS);
    }


    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Names (or retires) a Uniswap-v2-style factory whose WETH pairs may be called.
    ///         Retiring one stops new pairs from it; pairs already seen stay.
    function rhCallsSetFactory(address factory, bool allowed) external onlyOwner {
        LibRhCalls.setFactory(factory, allowed);
    }

    /// @notice The pool-value floors, in wei of WETH for both sides of the pool:
    ///         to make and credit a call (site: $2,000), to call it rugged
    ///         ($100), and per creditable X ($500).
    function rhCallsSetFloors(uint256 minLiquidity, uint256 rugLiquidity, uint256 depthPerX) external onlyOwner {
        LibRhCalls.setFloors(minLiquidity, rugLiquidity, depthPerX);
    }

    /// @notice What a Sender's holding must be worth, in wei of WETH at the pair's observed average: to count
    ///         as funded (site: anything bought; default 0.00037 WETH, $1) and to sit in the crew (site: $20,
    ///         default 0.0074 WETH). The funded minimum is above 0 and at most the crew minimum.
    function rhCallsSetHoldFloors(uint256 fundMin, uint256 crewMin) external onlyOwner {
        LibRhCalls.setHoldFloors(fundMin, crewMin);
    }
}
