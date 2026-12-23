// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {LibSendFarm} from "../farms/libraries/LibSendFarm.sol";
import {
    LibFrHarvest,
    HarvestSiloView,
    HarvestPreview,
    HarvestAccountView,
    HarvestQuote,
    HarvestConfig
} from "./libraries/LibFrHarvest.sol";

/// @dev The one farm view the silo reads through the diamond.
interface IHarvestFarmViews {
    function farmPending(uint256 farmId, address account) external view returns (uint256);
}

/**
 * @title HarvestViewFacet
 * @notice Read side of the Harvest Silo: silos with their LP, shares and
 *         carried SEND/ETH, an account's shares and what they redeem for,
 *         what a harvest would do now, and the settings.
 */
contract HarvestViewFacet {
    function harvestSiloCount() external view returns (uint256) {
        return LibFrHarvest.s().siloCount;
    }

    function harvestSilo(uint256 siloId) public view returns (HarvestSiloView memory v) {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        v.id = siloId;
        v.farmId = sl.farmId;
        v.lpId = sl.lpId;
        v.poolId = sl.poolId;
        v.shareId = LibFrHarvest.shareId(siloId);
        v.active = sl.active;
        v.totalShares = sl.totalShares;
        v.totalAssets = LibFrHarvest.totalAssets(sl);
        v.staked = sl.staked;
        v.idle = sl.idle;
        v.sendHeld = sl.sendHeld;
        v.ethHeld = sl.ethHeld;
        v.tipJar = sl.tipJar;
        v.pending = _pending(sl);
        v.lpPerShareE18 = sl.totalShares == 0 ? 1e18 : (v.totalAssets * 1e18) / sl.totalShares;
        v.harvests = sl.harvests;
        v.totalHarvested = sl.totalHarvested;
        v.totalFees = sl.totalFees;
        v.totalCallerRewards = sl.totalCallerRewards;
        v.totalCompounded = sl.totalCompounded;
        v.lastHarvest = sl.lastHarvest;
        v.createdAt = sl.createdAt;
    }

    /// @notice The silo at index `i` (0-based), i.e. silo id `i + 1`.
    function harvestSiloAt(uint256 i) external view returns (HarvestSiloView memory) {
        return harvestSilo(i + 1);
    }

    /// @notice The silo planted in farm `farmId` (0 = none).
    function harvestSiloOfFarm(uint256 farmId) external view returns (uint256) {
        return LibFrHarvest.s().siloOfFarm[farmId];
    }

    /// @notice The ledger id of silo `siloId`'s shares (kind LP).
    function harvestShareId(uint256 siloId) external pure returns (uint256) {
        return LibFrHarvest.shareId(siloId);
    }

    /// @notice `account`'s shares of silo `siloId` and what they redeem for
    ///         now: LP, and their part of the SEND and ETH waiting to be pooled
    ///         (the farm's owed SEND counted as a withdrawal would collect it).
    function harvestAccount(uint256 siloId, address account) external view returns (HarvestAccountView memory v) {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        v.siloId = siloId;
        v.shares = LibLedger.balanceOf(account, LibFrHarvest.shareId(siloId));
        HarvestQuote memory q = _withdrawQuote(sl, v.shares);
        v.lp = q.lp;
        v.send = q.send;
        v.eth = q.eth;
    }

    /// @notice What depositing `lp` LP would do now: the shares, and the SEND
    ///         and ETH paid in with it for the shares' part of what waits to be
    ///         pooled (all zero when `lp` is under the minimum).
    function harvestPreviewDeposit(uint256 siloId, uint256 lp) external view returns (HarvestQuote memory q) {
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        if (lp < LibFrHarvest.MIN_DEPOSIT) return q;
        q.lp = lp;
        uint256 supply = sl.totalShares;
        if (supply == 0) {
            q.shares = lp;
            return q;
        }
        (uint256 sendHeld,) = _afterCollect(sl);
        q.shares = (lp * supply) / LibFrHarvest.totalAssets(sl);
        q.send = LibFrHarvest.mulDivUp(q.shares, sendHeld, supply);
        q.eth = LibFrHarvest.mulDivUp(q.shares, sl.ethHeld, supply);
    }

    /// @notice What redeeming `shares` would pay now: LP, SEND and ETH.
    function harvestPreviewWithdraw(uint256 siloId, uint256 shares) external view returns (HarvestQuote memory) {
        return _withdrawQuote(LibFrHarvest.silo(siloId), shares);
    }

    /// @notice What `harvestRun(siloId, …)` would do now, and whether the
    ///         pool's price lets it.
    function harvestPreview(uint256 siloId) external view returns (HarvestPreview memory v) {
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        LibFrHarvest.Silo storage sl = LibFrHarvest.silo(siloId);
        v.pending = _pending(sl);
        v.fee = (v.pending * st.feeBps) / LibFrHarvest.BPS;
        uint256 tip = (v.pending * st.callerRewardBps) / LibFrHarvest.BPS;
        v.callerReward = sl.tipJar + tip;
        v.toPool = v.pending - v.fee - tip + sl.sendHeld;
        _pricePreview(sl, st.twapPeriod, st.slippageBps, v);
        v.canRun = v.priceOk && v.toPool >= LibFrHarvest.MIN_HARVEST && !LibGuard.s().paused[LibFrHarvest.MODULE];
    }

    function harvestIsKeeper(address account) external view returns (bool) {
        return LibFrHarvest.isKeeper(account);
    }

    function harvestKeepers() external view returns (address[] memory) {
        return LibFrHarvest.s().keeperList;
    }

    function harvestConfig() external view returns (HarvestConfig memory c) {
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        c.feeBps = st.feeBps;
        c.callerRewardBps = st.callerRewardBps;
        c.slippageBps = st.slippageBps;
        c.twapPeriod = st.twapPeriod;
        c.maxFeeBps = LibFrHarvest.MAX_FEE_BPS;
        c.maxCallerRewardBps = LibFrHarvest.MAX_CALLER_REWARD_BPS;
        c.minSlippageBps = LibFrHarvest.MIN_SLIPPAGE_BPS;
        c.maxSlippageBps = LibFrHarvest.MAX_SLIPPAGE_BPS;
        c.minTwapPeriod = LibFrHarvest.MIN_TWAP_PERIOD;
        c.maxTwapPeriod = LibFrHarvest.MAX_TWAP_PERIOD;
        c.minHarvest = LibFrHarvest.MIN_HARVEST;
        c.minDeposit = LibFrHarvest.MIN_DEPOSIT;
        c.farmMinStake = LibSendFarm.MIN_STAKE;
        c.siloCount = st.siloCount;
        c.treasury = LibGuard.treasury();
        c.escrow = LibFrHarvest.escrow();
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _pending(LibFrHarvest.Silo storage sl) private view returns (uint256) {
        return IHarvestFarmViews(address(this)).farmPending(sl.farmId, LibFrHarvest.escrow());
    }

    /// @dev The SEND held for the shares and the tip jar once the farm's owed
    ///      SEND is collected (as every deposit and withdrawal does first).
    function _afterCollect(LibFrHarvest.Silo storage sl) private view returns (uint256 sendHeld, uint256 tipJar) {
        LibFrHarvest.Storage storage st = LibFrHarvest.s();
        uint256 paid = _pending(sl);
        uint256 fee = (paid * st.feeBps) / LibFrHarvest.BPS;
        uint256 tip = (paid * st.callerRewardBps) / LibFrHarvest.BPS;
        sendHeld = sl.sendHeld + paid - fee - tip;
        tipJar = sl.tipJar + tip;
    }

    function _withdrawQuote(LibFrHarvest.Silo storage sl, uint256 shares) private view returns (HarvestQuote memory q) {
        uint256 supply = sl.totalShares;
        if (supply == 0 || shares == 0) return q;
        if (shares > supply) shares = supply;
        (uint256 sendHeld,) = _afterCollect(sl);
        q.shares = shares;
        q.lp = (shares * LibFrHarvest.totalAssets(sl)) / supply;
        q.send = (shares * sendHeld) / supply;
        q.eth = (shares * sl.ethHeld) / supply;
    }

    /// @dev The swap size and the price checks of a harvest now.
    function _pricePreview(LibFrHarvest.Silo storage sl, uint256 period, uint256 slip, HarvestPreview memory v)
        private
        view
    {
        (uint256 t0,, uint256 r0, uint256 r1) = ISendAmm(address(this)).ammReserves(sl.poolId);
        (uint256 rEth, uint256 rSend) = t0 == LibLedger.ETH ? (r0, r1) : (r1, r0);
        if (rEth == 0 || rSend == 0 || v.toPool == 0) return;
        uint256 sendForEth = (sl.ethHeld * rSend) / rEth;
        v.swapSend = sendForEth >= v.toPool ? 0 : (v.toPool - sendForEth) / 2;
        uint256 probe = v.swapSend != 0 ? v.swapSend : v.toPool;
        (v.twapOk, v.twapOut) = LibFrHarvest.twapOut(sl.poolId, probe, period);
        v.spotOut = (probe * rEth) / rSend;
        if (v.twapOk) {
            v.priceOk = LibFrHarvest.within(v.spotOut, v.twapOut, slip);
            if (v.swapSend != 0) v.minEthOut = (v.twapOut * (LibFrHarvest.BPS - slip)) / LibFrHarvest.BPS;
        } else {
            v.keeperOnly = true;
            v.priceOk = true;
            if (v.swapSend != 0) {
                uint256[] memory path = new uint256[](2);
                path[0] = LibLedger.SEND;
                path[1] = LibLedger.ETH;
                uint256 quote = ISendAmm(address(this)).ammQuoteExactIn(path, v.swapSend);
                v.minEthOut = (quote * (LibFrHarvest.BPS - slip)) / LibFrHarvest.BPS;
            }
        }
    }
}
