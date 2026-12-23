// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {LibSendFarm} from "../farms/libraries/LibSendFarm.sol";
import {
    LibFrHarvest,
    IHarvestEvents,
    HarvestNoSuchFarm,
    HarvestNotSendEthFarm,
    HarvestNoPool,
    HarvestFarmHasSilo,
    HarvestTooManySilos,
    HarvestFeeTooHigh,
    HarvestCallerRewardTooHigh,
    HarvestSlippageOutOfRange,
    HarvestTwapPeriodOutOfRange,
    HarvestZeroAddress,
    HarvestTooManyKeepers,
    HarvestNothingToSweep
} from "./libraries/LibFrHarvest.sol";

/**
 * @title HarvestAdminFacet
 * @notice The diamond owner's levers on the Harvest Silo: open a silo on a
 *         SEND/ETH farm, retire or reopen it, and set the fee, the caller's
 *         reward, the slippage band, the TWAP window and the keepers. Every
 *         setter is bounded by a named cap and takes effect at once.
 */
contract HarvestAdminFacet is Guarded {
    bytes32 private constant MODULE = LibFrHarvest.MODULE;

    /// @notice Opens a silo on farm `farmId`, which must farm the AMM's
    ///         SEND/ETH LP. One silo per farm.
    function harvestOpenSilo(uint256 farmId) external onlyOwner nonReentrant(MODULE) returns (uint256 siloId) {
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        LibSendFarm.Storage storage fs = LibSendFarm.s();
        if (farmId == 0 || farmId > fs.farmCount) revert HarvestNoSuchFarm(farmId);
        if (st.siloOfFarm[farmId] != 0) revert HarvestFarmHasSilo(farmId, st.siloOfFarm[farmId]);
        if (st.siloCount >= LibFrHarvest.MAX_SILOS) revert HarvestTooManySilos(LibFrHarvest.MAX_SILOS);
        ISendAmm amm = ISendAmm(address(this));
        uint256 poolId = amm.ammPoolOf(LibLedger.SEND, LibLedger.ETH);
        if (poolId == 0) revert HarvestNoPool();
        uint256 lpId = fs.farms[farmId].lpId;
        if (lpId != amm.ammLpTokenId(poolId)) revert HarvestNotSendEthFarm(farmId, lpId);

        siloId = ++st.siloCount;
        LibFrHarvest.Silo storage sl = st.silos[siloId];
        sl.farmId = farmId;
        sl.lpId = lpId;
        sl.poolId = poolId;
        sl.active = true;
        sl.createdAt = uint64(block.timestamp);
        st.siloOfFarm[farmId] = siloId;
        uint256 sid = LibFrHarvest.shareId(siloId);
        LibLedger.setMeta(sid, "Harvest silo share", "SILO", 18);
        emit IHarvestEvents.HarvestSiloOpened(siloId, farmId, lpId, sid);
    }

    /// @notice Retires silo `siloId` (`active` false: every planted LP comes
    ///         back to idle, ready to withdraw, and no deposits are taken) or
    ///         reopens it (plants the idle LP again).
    function harvestSetSiloActive(uint256 siloId, bool active) external onlyOwner nonReentrant(MODULE) {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        sl.active = active;
        if (active) LibFrHarvest.plant(siloId, sl);
        else LibFrHarvest.unplant(siloId, sl, sl.staked);
        emit IHarvestEvents.HarvestSiloActiveSet(siloId, active);
    }

    /// @notice The owner's cut of each harvest's SEND, to the treasury (at most 10%).
    function harvestSetFee(uint256 bps) external onlyOwner {
        if (bps > LibFrHarvest.MAX_FEE_BPS) revert HarvestFeeTooHigh(bps, LibFrHarvest.MAX_FEE_BPS);
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        emit IHarvestEvents.HarvestFeeSet(st.feeBps, bps);
        st.feeBps = bps;
    }

    /// @notice What whoever runs a harvest keeps of its SEND (at most 1%).
    function harvestSetCallerReward(uint256 bps) external onlyOwner {
        if (bps > LibFrHarvest.MAX_CALLER_REWARD_BPS) {
            revert HarvestCallerRewardTooHigh(bps, LibFrHarvest.MAX_CALLER_REWARD_BPS);
        }
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        emit IHarvestEvents.HarvestCallerRewardSet(st.callerRewardBps, bps);
        st.callerRewardBps = bps;
    }

    /// @notice The slippage band around the TWAP (0.1% to 10%).
    function harvestSetSlippage(uint256 bps) external onlyOwner {
        if (bps < LibFrHarvest.MIN_SLIPPAGE_BPS || bps > LibFrHarvest.MAX_SLIPPAGE_BPS) {
            revert HarvestSlippageOutOfRange(bps, LibFrHarvest.MIN_SLIPPAGE_BPS, LibFrHarvest.MAX_SLIPPAGE_BPS);
        }
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        emit IHarvestEvents.HarvestSlippageSet(st.slippageBps, bps);
        st.slippageBps = bps;
    }

    /// @notice The TWAP window harvests are priced over (15 minutes to 12 hours).
    function harvestSetTwapPeriod(uint256 period) external onlyOwner {
        if (period < LibFrHarvest.MIN_TWAP_PERIOD || period > LibFrHarvest.MAX_TWAP_PERIOD) {
            revert HarvestTwapPeriodOutOfRange(period, LibFrHarvest.MIN_TWAP_PERIOD, LibFrHarvest.MAX_TWAP_PERIOD);
        }
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        emit IHarvestEvents.HarvestTwapPeriodSet(st.twapPeriod, period);
        st.twapPeriod = period;
    }

    /// @notice Lets `keeper` run harvests when the TWAP cannot price the
    ///         pool (or stops it). The owner always may.
    function harvestSetKeeper(address keeper, bool allowed) external onlyOwner {
        if (keeper == address(0)) revert HarvestZeroAddress();
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        if (st.keepers[keeper] == allowed) return;
        st.keepers[keeper] = allowed;
        if (allowed) {
            if (st.keeperList.length >= LibFrHarvest.MAX_KEEPERS) revert HarvestTooManyKeepers(LibFrHarvest.MAX_KEEPERS);
            st.keeperList.push(keeper);
        } else {
            address[] storage list = st.keeperList;
            for (uint256 i; i < list.length; ++i) {
                if (list[i] == keeper) {
                    list[i] = list[list.length - 1];
                    list.pop();
                    break;
                }
            }
        }
        emit IHarvestEvents.HarvestKeeperSet(keeper, allowed);
    }

    /// @notice Sends what reached the module's escrow outside the silos' books
    ///         (a plain ledger transfer of LP, SEND, ETH or anything else) to
    ///         `to`. Idle LP, the SEND and ETH held for shareholders and the
    ///         tip jars are never touched.
    function harvestSweepStranded(uint256 id, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert HarvestZeroAddress();
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        uint256 tracked;
        uint256 n = st.siloCount;
        for (uint256 i = 1; i <= n; ++i) {
            LibFrHarvest.Silo storage sl = st.silos[i];
            if (id == LibLedger.SEND) tracked += sl.sendHeld + sl.tipJar;
            else if (id == LibLedger.ETH) tracked += sl.ethHeld;
            else if (id == sl.lpId) tracked += sl.idle;
        }
        address esc = LibFrHarvest.escrow();
        uint256 balance = LibLedger.balanceOf(esc, id);
        if (balance <= tracked) revert HarvestNothingToSweep(id);
        amount = balance - tracked;
        LibLedger.move(esc, to, id, amount);
        emit IHarvestEvents.HarvestStrandedSwept(id, to, amount);
    }
}
