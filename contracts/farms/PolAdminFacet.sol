// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendAmm} from "./libraries/LibSendAmm.sol";
import {
    LibSendPol,
    ITgPolEvents,
    PolAccumulateCapOutOfRange,
    PolDailyCapOutOfRange,
    PolNoLiquidity,
    PolHarvestCapExceeded,
    PolHarvestPending,
    PolNoHarvestPending,
    PolHarvestNotReady,
    PolHarvestExpired,
    PolZeroAmount
} from "./libraries/LibSendPol.sol";

/**
 * @title PolAdminFacet
 * @notice Owner controls of protocol-owned liquidity: the per-call and daily
 *         ETH caps, and the slow LP harvest (at most 10% of the LP POL has
 *         created, proposed 30 days ahead, executable for 7 days, paid to the
 *         treasury under TWAP fair-value floors).
 * @dev    Ported from the original `POLAccumulator`,610-709. The caps change at
 *         once (the source's 24-hour TimelockAdmin delay is dropped); the
 *         harvest's 30-day delay is a mechanic (it rate-limits how fast POL
 *         can be unwound) and is kept, with the 7-day validity of the
 *         source's TimelockAdmin.
 */
contract PolAdminFacet is ITgPolEvents, Guarded {
    bytes32 private constant MODULE = LibSendPol.MODULE;
    uint256 private constant ETH = LibLedger.ETH;
    uint256 private constant SEND = LibLedger.SEND;

    /// @notice Per-call ETH cap of `polAccumulate`: 0.01-100 ETH.
    /// @dev Ported from the original `POLAccumulator` without the 24-hour delay.
    function polSetMaxAccumulateAmount(uint256 amount) external onlyOwner {
        if (amount < LibSendPol.MIN_CAP || amount > LibSendPol.MAX_ACCUMULATE_CAP) revert PolAccumulateCapOutOfRange(amount);
        LibSendPol.Storage storage st = LibSendPol.s();
        emit PolMaxAccumulateAmountSet(st.maxAccumulateAmount, amount);
        st.maxAccumulateAmount = amount;
    }

    /// @notice Rolling 24-hour ETH cap: 0.01-500 ETH.
    /// @dev Ported from the original `POLAccumulator` without the 24-hour delay.
    function polSetDailyEthCap(uint256 cap) external onlyOwner {
        if (cap < LibSendPol.MIN_CAP || cap > LibSendPol.MAX_DAILY_ETH_CAP) revert PolDailyCapOutOfRange(cap);
        LibSendPol.Storage storage st = LibSendPol.s();
        emit PolDailyEthCapSet(st.dailyETHCap, cap);
        st.dailyETHCap = cap;
    }

    /// @notice Proposes taking `lpAmount` (at most 10% of the LP POL created)
    ///         back to the treasury after 30 days. A proposal that expired
    ///         unexecuted no longer blocks a new one.
    /// @dev Ported from the original `POLAccumulator`.
    function polProposeHarvest(uint256 lpAmount) external onlyOwner {
        LibSendPol.Storage storage st = LibSendPol.s();
        if (lpAmount == 0) revert PolZeroAmount();
        if (st.totalLPCreated == 0) revert PolNoLiquidity();
        uint256 cap = (st.totalLPCreated * LibSendPol.MAX_HARVEST_BPS) / LibSendPol.BPS;
        if (lpAmount > cap) revert PolHarvestCapExceeded(lpAmount, cap);
        if (st.harvestReadyAt != 0 && block.timestamp <= st.harvestReadyAt + LibSendPol.HARVEST_VALIDITY) {
            revert PolHarvestPending();
        }
        st.pendingHarvestLp = lpAmount;
        st.harvestReadyAt = block.timestamp + LibSendPol.POL_HARVEST_DELAY;
        emit PolHarvestProposed(lpAmount, st.harvestReadyAt);
    }

    /// @notice Burns the proposed LP under TWAP fair-value floors and pays
    ///         both tokens to the treasury. Open while paused.
    /// @dev Ported from the original `POLAccumulator`.
    function polExecuteHarvest(uint256 minToken, uint256 minEth)
        external
        onlyOwner
        nonReentrant(MODULE)
        returns (uint256 sendOut, uint256 ethOut)
    {
        LibSendPol.Storage storage st = LibSendPol.s();
        uint256 readyAt = st.harvestReadyAt;
        if (readyAt == 0) revert PolNoHarvestPending();
        if (block.timestamp < readyAt) revert PolHarvestNotReady(readyAt);
        if (block.timestamp > readyAt + LibSendPol.HARVEST_VALIDITY) revert PolHarvestExpired(readyAt + LibSendPol.HARVEST_VALIDITY);
        uint256 lpAmount = st.pendingHarvestLp;
        st.pendingHarvestLp = 0;
        st.harvestReadyAt = 0;
        (sendOut, ethOut) = _harvest(lpAmount, minToken, minEth);
        st.lpHeld -= lpAmount;
        st.totalLPCreated = lpAmount <= st.totalLPCreated ? st.totalLPCreated - lpAmount : 0;
    }

    function _harvest(uint256 lpAmount, uint256 minToken, uint256 minEth) private returns (uint256 sendOut, uint256 ethOut) {
        uint256 poolId = LibSendAmm.poolIdOf(SEND, ETH);
        (uint256 floorToken, uint256 floorEth) = LibSendPol.harvestFloors(poolId, lpAmount);
        if (minToken < floorToken) minToken = floorToken;
        if (minEth < floorEth) minEth = floorEth;
        address treasury = LibGuard.treasury();
        (sendOut, ethOut) = LibSendAmm.removeLiquidity(LibSendPol.escrow(), SEND, ETH, lpAmount, minToken, minEth, treasury);
        emit PolHarvested(treasury, lpAmount, sendOut, ethOut);
    }

    function polCancelHarvest() external onlyOwner {
        LibSendPol.Storage storage st = LibSendPol.s();
        if (st.harvestReadyAt == 0) revert PolNoHarvestPending();
        emit PolHarvestCancelled(st.pendingHarvestLp);
        st.pendingHarvestLp = 0;
        st.harvestReadyAt = 0;
    }
}
