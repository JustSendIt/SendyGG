// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendFarm, FarmView, FarmStakeView, FarmConfig} from "./libraries/LibSendFarm.sol";

/**
 * @title FarmViewFacet
 * @notice Everything the game needs to draw the farms: each farm with its
 *         current share of the stream, each account's stakes with boost and
 *         pending reward, and the stream's settings.
 * @dev    Ported from the views of the original `LPFarming` and :712-714.
 */
contract FarmViewFacet {
    function farmCount() external view returns (uint256) {
        return LibSendFarm.s().farmCount;
    }

    /// @notice The farm with id `index + 1`.
    function farmAt(uint256 index) external view returns (FarmView memory) {
        return _view(index + 1);
    }

    function farmInfo(uint256 farmId) external view returns (FarmView memory) {
        return _view(farmId);
    }

    /// @notice Every farm, in id order.
    function farmList() external view returns (FarmView[] memory out) {
        uint256 n = LibSendFarm.s().farmCount;
        out = new FarmView[](n);
        for (uint256 i; i < n; ++i) {
            out[i] = _view(i + 1);
        }
    }

    /// @notice Farms that stake ledger LP id `lpId`.
    function farmIdsOfLp(uint256 lpId) external view returns (uint256[] memory) {
        return LibSendFarm.s().farmsOfLp[lpId];
    }

    /// @notice `account`'s stake in farm `farmId`.
    function farmStakeOf(uint256 farmId, address account) public view returns (FarmStakeView memory v) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        LibSendFarm.Stake storage u = st.farms[farmId].stakes[account];
        v.farmId = farmId;
        v.staked = u.raw;
        v.pending = _pending(st, farmId, account);
        (uint256 live,) = LibSendFarm.boostOf(account);
        v.liveBoostBps = live;
        if (u.raw == 0) return v;
        bool lapsed = u.boostUntil != 0 && u.boostUntil <= block.timestamp;
        v.effective = lapsed ? u.raw : u.effective;
        v.boostUntil = lapsed ? 0 : u.boostUntil;
        v.boostBps = (v.effective * LibSendFarm.BOOST_PRECISION) / u.raw;
    }

    /// @notice Every farm `account` has LP or an unpaid reward in.
    function farmStakesOf(address account) external view returns (FarmStakeView[] memory out) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        uint256 n = st.farmCount;
        uint256 k;
        for (uint256 id = 1; id <= n; ++id) {
            if (_has(st, id, account)) ++k;
        }
        out = new FarmStakeView[](k);
        k = 0;
        for (uint256 id = 1; id <= n; ++id) {
            if (_has(st, id, account)) out[k++] = farmStakeOf(id, account);
        }
    }

    /// @notice Every account with LP staked in farm `farmId`.
    function farmStakersOf(uint256 farmId) external view returns (address[] memory) {
        return LibSendFarm.s().farms[farmId].stakers;
    }

    /// @notice SEND `account` would be paid by `farmClaim(farmId)` now.
    function farmPending(uint256 farmId, address account) external view returns (uint256) {
        return _pending(LibSendFarm.s(), farmId, account);
    }

    /// @notice Farm `farmId`'s share of the stream at `timestamp`, in bps,
    ///         and whether it comes from the gauge vote.
    function farmShareAt(uint256 farmId, uint256 timestamp) external view returns (uint256 shareBps, bool fromGauge) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        (, uint256 num, uint256 den, bool g) = LibSendFarm.shareAt(st, st.farms[farmId], farmId, timestamp);
        return ((num * 10000) / den, g);
    }

    function farmConfig() external view returns (FarmConfig memory c) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        c.farmCount = st.farmCount;
        c.totalAllocPoints = st.totalAllocPoints;
        c.rewardRate = block.timestamp < st.periodFinish ? st.rewardRate : 0;
        c.periodFinish = st.periodFinish;
        c.rewardsDuration = st.rewardsDuration;
        c.lastNotifyTime = st.lastNotifyTime;
        c.rewardReserve = st.rewardReserve;
        c.totalFunded = st.totalFunded;
        c.totalReclaimed = st.totalReclaimed;
        c.minStake = LibSendFarm.minStake();
        c.minNotifyAmount = LibSendFarm.MIN_NOTIFY_AMOUNT;
        c.maxRewardRate = LibSendFarm.MAX_REWARD_RATE;
        c.minRewardsDuration = LibSendFarm.MIN_REWARDS_DURATION;
        c.maxRewardsDuration = LibSendFarm.MAX_REWARDS_DURATION;
        c.notifyCooldown = LibSendFarm.NOTIFY_COOLDOWN;
        c.boostCeilingBps = LibSendFarm.MAX_BOOST_BPS_CEILING;
        c.maxFarms = LibSendFarm.MAX_FARMS;
        c.escrow = LibSendFarm.escrow();
    }

    /// @notice SEND for the whole of one reward period at the current rate.
    /// @dev Ported from the original `LPFarming`.
    function farmRewardForDuration() external view returns (uint256) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        return st.rewardRate * st.rewardsDuration;
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _has(LibSendFarm.Storage storage st, uint256 farmId, address account) private view returns (bool) {
        LibSendFarm.Stake storage u = st.farms[farmId].stakes[account];
        return u.raw != 0 || u.rewards != 0;
    }

    function _view(uint256 farmId) private view returns (FarmView memory v) {
        LibSendFarm.Storage storage st = LibSendFarm.s();
        v.id = farmId;
        if (farmId == 0 || farmId > st.farmCount) return v;
        LibSendFarm.Farm storage f = st.farms[farmId];
        v.lpId = f.lpId;
        v.allocPoints = f.allocPoints;
        v.active = f.active;
        v.totalStaked = f.totalRaw;
        (, v.totalEffective) = LibSendFarm.simulate(st, farmId, block.timestamp);
        v.stakerCount = f.stakerCount;
        (, uint256 num, uint256 den, bool g) = LibSendFarm.shareAt(st, f, farmId, block.timestamp);
        v.shareBps = (num * 10000) / den;
        v.shareFromGauge = g;
        if (block.timestamp < st.periodFinish) v.rewardPerSecond = (st.rewardRate * num) / den;
        v.emitted = f.emitted;
        v.paid = f.paid;
        v.forfeited = f.forfeited;
    }

    /// @dev What settle + pay would give now, simulating the farm since its last update.
    function _pending(LibSendFarm.Storage storage st, uint256 farmId, address account) private view returns (uint256) {
        LibSendFarm.Farm storage f = st.farms[farmId];
        LibSendFarm.Stake storage u = f.stakes[account];
        if (farmId == 0 || farmId > st.farmCount) return 0;
        (uint256 rpt,) = LibSendFarm.simulate(st, farmId, block.timestamp);
        uint256 bu = u.boostUntil;
        uint256 earned;
        if (bu != 0 && bu <= block.timestamp) {
            uint256 vb;
            if (bu <= f.lastUpdate) vb = f.boostEnds.valueAt[bu];
            else (vb,) = LibSendFarm.simulate(st, farmId, bu);
            earned = (u.effective * (vb - u.rptPaid) + u.raw * (rpt - vb)) / LibSendFarm.ACC_PRECISION;
        } else {
            earned = (u.effective * (rpt - u.rptPaid)) / LibSendFarm.ACC_PRECISION;
        }
        return u.rewards + earned;
    }
}
