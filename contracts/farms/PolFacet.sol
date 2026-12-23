// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendAmm} from "./libraries/LibSendAmm.sol";
import {
    LibSendPol,
    ITgPolEvents,
    PolAccumulation,
    PolStateView,
    PolCooldown,
    PolInsufficientEth,
    PolDailyCapExceeded,
    PolNoPool,
    PolZeroAmount
} from "./libraries/LibSendPol.sol";

/**
 * @title PolFacet
 * @notice Protocol-owned liquidity. POL collects ETH (the fee router's POL
 *         share, or deposits); the owner's `polAccumulate` spends at most
 *         10 ETH an hour and 50 ETH a day of it, buying SEND with half
 *         through the AMM under a TWAP-checked floor and adding the rest as
 *         SEND/ETH liquidity that stays in the POL escrow. Caps and the slow
 *         LP harvest are in PolAdminFacet.
 * @dev    Ported from the original `POLAccumulator`. Dropped: deadlines (ledger trades
 *         settle in the call; the source's 60-second deadline was its issue
 *         1), the ETH and token sweeps (POL ETH only ever becomes liquidity,
 *         and leftover SEND is added at the next run), the sequencer feed,
 *         pause guardian and the 24-48 h cap timelocks. Fixed: the add leg's
 *         token minimum is priced at the post-swap spot, so the add no longer
 *         reverts once the half-swap moves the pool by about 0.3% (issue 2).
 */
contract PolFacet is ITgPolEvents, Guarded {
    bytes32 private constant MODULE = LibSendPol.MODULE;
    uint256 private constant ETH = LibLedger.ETH;
    uint256 private constant SEND = LibLedger.SEND;

    /// @notice Adds `amount` of the caller's ledger ETH to POL after wrapping `msg.value`.
    function polDeposit(uint256 amount) external payable whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibLedger.wrapValue();
        if (amount == 0) revert PolZeroAmount();
        LibSendPol.credit(msg.sender, amount);
        // ETH given to the protocol's liquidity for good
        if (amount >= LibSendPower.DUST_ETH) LibSendPower.earn(msg.sender, LibSendPower.POL_DEPOSIT, 0);
    }

    /// @notice Turns up to the capped ETH into SEND/ETH liquidity.
    /// @param minTokens Least SEND the half-swap may return (the TWAP floor applies anyway).
    /// @param minLPTokens Least SEND the add may use.
    /// @param minLPETH Least ETH the add may use.
    /// @dev Ported from the original `POLAccumulator`.
    function polAccumulate(uint256 minTokens, uint256 minLPTokens, uint256 minLPETH)
        external
        onlyOwner
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 lpMinted)
    {
        uint256 budget = _budget();
        uint256 poolId = LibSendAmm.poolIdOf(SEND, ETH);
        if (poolId == 0) revert PolNoPool();
        uint256 twapEthPerSend = LibSendPol.assertSpotNearTwap(poolId);
        uint256 half = budget / 2;
        uint256 bought = _buy(half, LibSendPol.swapFloor(poolId, half, twapEthPerSend), minTokens);
        return _accumulate(poolId, budget, half, bought, minLPTokens, minLPETH);
    }

    function _accumulate(uint256 poolId, uint256 budget, uint256 half, uint256 bought, uint256 minLPTokens, uint256 minLPETH)
        private
        returns (uint256)
    {
        (uint256 sendUsed, uint256 ethUsed, uint256 lp) = _add(poolId, bought, budget - half, minLPTokens, minLPETH);
        _record(half + ethUsed, bought, sendUsed, lp);
        return lp;
    }

    function _record(uint256 consumed, uint256 bought, uint256 sendUsed, uint256 lp) private {
        LibSendPol.Storage storage st = LibSendPol.s();
        st.ethHeld -= consumed;
        st.sendHeld = st.sendHeld + bought - sendUsed;
        st.lpHeld += lp;
        st.totalETHUsed += consumed;
        st.dailyETHAccumulated += consumed;
        st.totalLPCreated += lp;
        st.totalAccumulations += 1;
        st.history.push(PolAccumulation(uint64(block.timestamp), consumed, bought, sendUsed, lp));
        emit PolAccumulated(consumed, bought, sendUsed, lp);
    }

    /// @dev Cooldown, minimum, per-call cap and rolling daily cap (:385-411).
    function _budget() private returns (uint256 budget) {
        LibSendPol.Storage storage st = LibSendPol.s();
        uint256 readyAt = st.lastAccumulateTime + LibSendPol.ACCUMULATE_COOLDOWN;
        if (st.lastAccumulateTime != 0 && block.timestamp < readyAt) revert PolCooldown(readyAt);
        st.lastAccumulateTime = block.timestamp;
        if (st.ethHeld < LibSendPol.MIN_ACCUMULATE) revert PolInsufficientEth(st.ethHeld, LibSendPol.MIN_ACCUMULATE);
        if (block.timestamp >= st.currentDayStart + LibSendPol.DAILY_WINDOW) {
            st.currentDayStart = block.timestamp;
            st.dailyETHAccumulated = 0;
        }
        if (st.dailyETHAccumulated >= st.dailyETHCap) revert PolDailyCapExceeded(st.dailyETHCap);
        budget = LibSendPol.spendable();
    }

    /// @dev Half the budget buys SEND, at no less than the TWAP-fair floor (:443-460).
    function _buy(uint256 half, uint256 internalMin, uint256 minTokens) private returns (uint256) {
        uint256[] memory path = new uint256[](2);
        path[0] = ETH;
        path[1] = SEND;
        address esc = LibSendPol.escrow();
        return LibSendAmm.swapExactIn(esc, path, half, minTokens > internalMin ? minTokens : internalMin, esc);
    }

    /// @dev The other half plus any leftover SEND goes in as liquidity (:470-498).
    function _add(uint256 poolId, uint256 bought, uint256 ethIn, uint256 minLPTokens, uint256 minLPETH)
        private
        returns (uint256 sendUsed, uint256 ethUsed, uint256 lp)
    {
        uint256 minToken = _addFloor(poolId, ethIn);
        if (minLPTokens > minToken) minToken = minLPTokens;
        address esc = LibSendPol.escrow();
        return LibSendAmm.addLiquidity(esc, SEND, ETH, LibSendPol.s().sendHeld + bought, ethIn, minToken, minLPETH, esc);
    }

    /// @dev The add's SEND minimum at the POST-swap spot, less 0.5%. The source
    ///      priced it at the pre-swap TWAP (:471-484), so the add reverted
    ///      whenever the half-swap had moved the pool by more than ~0.3%.
    function _addFloor(uint256 poolId, uint256 ethIn) private view returns (uint256) {
        (uint256 rS, uint256 rE) = LibSendAmm.reservesFor(LibSendAmm.s().pools[poolId], SEND);
        return (LibSendAmm.quote(ethIn, rE, rS) * (LibSendPol.BPS - LibSendPol.TWAP_SAFETY_BPS)) / LibSendPol.BPS;
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @notice Holdings, totals, caps and what the next accumulate would spend.
    function polState() external view returns (PolStateView memory v) {
        LibSendPol.Storage storage st = LibSendPol.s();
        v.poolId = LibSendAmm.poolIdOf(SEND, ETH);
        v.lpTokenId = v.poolId == 0 ? 0 : LibSendAmm.lpId(v.poolId);
        v.ethHeld = st.ethHeld;
        v.sendHeld = st.sendHeld;
        v.lpHeld = st.lpHeld;
        v.totalETHReceived = st.totalETHReceived;
        v.totalETHUsed = st.totalETHUsed;
        v.totalLPCreated = st.totalLPCreated;
        v.totalAccumulations = st.totalAccumulations;
        v.maxAccumulateAmount = st.maxAccumulateAmount;
        v.dailyETHCap = st.dailyETHCap;
        v.dailyETHAccumulated = block.timestamp >= st.currentDayStart + LibSendPol.DAILY_WINDOW ? 0 : st.dailyETHAccumulated;
        v.currentDayStart = st.currentDayStart;
        v.lastAccumulateTime = st.lastAccumulateTime;
        v.nextAccumulateAt = st.lastAccumulateTime == 0 ? 0 : st.lastAccumulateTime + LibSendPol.ACCUMULATE_COOLDOWN;
        v.nextSpend = st.ethHeld < LibSendPol.MIN_ACCUMULATE ? 0 : LibSendPol.spendable();
        v.pendingHarvestLp = st.pendingHarvestLp;
        v.harvestReadyAt = st.harvestReadyAt;
        v.harvestCap = (st.totalLPCreated * LibSendPol.MAX_HARVEST_BPS) / LibSendPol.BPS;
        v.escrow = LibSendPol.escrow();
    }

    function polAccumulationCount() external view returns (uint256) {
        return LibSendPol.s().history.length;
    }

    function polAccumulationAt(uint256 index) external view returns (PolAccumulation memory) {
        return LibSendPol.s().history[index];
    }
}
