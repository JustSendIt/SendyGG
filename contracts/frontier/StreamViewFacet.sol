// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibFrStream,
    IStreamStakeViews,
    IStreamShrine,
    StreamPositionView,
    StreamAccountView,
    StreamStats,
    StreamConfig
} from "./libraries/LibFrStream.sol";

/**
 * @title StreamViewFacet
 * @notice Read side of the Revenue Stream: each staking position's counted
 *         weight, live earnings and flow per second, whether a sync would
 *         change its count, an account's positions added up, and the stream's
 *         period and totals. A position that is not synced earns nothing: a
 *         zero here may mean "sync first".
 */
contract StreamViewFacet {
    /// @notice One staking position in the stream.
    function streamPosition(uint256 positionId) public view returns (StreamPositionView memory v) {
        LibFrStream.Storage storage st = LibFrStream.s();
        LibFrStream.Count storage c = st.counts[positionId];
        (, uint256 total,) = LibFrStream.simulate(st, block.timestamp);
        v.id = positionId;
        (v.exists, v.owner, v.liveWeight, v.liveUntil) = LibFrStream.live(positionId);
        v.claimer = LibFrStream.claimerOf(positionId, v.owner);
        bool running = c.weight != 0 && c.until > block.timestamp;
        v.weight = running ? c.weight : 0;
        v.until = running ? c.until : 0;
        v.synced = running ? v.weight == v.liveWeight && v.until == v.liveUntil : v.liveWeight == 0;
        v.earned = LibFrStream.earned(st, c);
        if (running && total != 0 && block.timestamp < st.periodFinish) v.flowPerSecond = (st.rewardRate * v.weight) / total;
        v.syncedAt = c.syncedAt;
    }

    /// @notice The staking positions `account` may claim for: the ones it
    ///         holds on the ledger and the ones it handed to the Compounding
    ///         Shrine. SCAN-BASED (it walks every position ever opened): for eth_call.
    function streamPositionsOf(address account) public view returns (uint256[] memory ids) {
        uint256[] memory held = IStreamStakeViews(address(this)).stakePositionsOf(account);
        uint256[] memory shrine =
            LibFrStream.shrineInstalled() ? IStreamShrine(address(this)).restakingDepositsOf(account) : new uint256[](0);
        ids = new uint256[](held.length + shrine.length);
        for (uint256 i; i < held.length; ++i) {
            ids[i] = held[i];
        }
        for (uint256 i; i < shrine.length; ++i) {
            ids[held.length + i] = shrine[i];
        }
    }

    /// @notice `account`'s positions in the stream, added up.
    function streamAccountOf(address account) external view returns (StreamAccountView memory v) {
        uint256[] memory ids = streamPositionsOf(account);
        v.positions = ids.length;
        v.synced = true;
        for (uint256 i; i < ids.length; ++i) {
            StreamPositionView memory p = streamPosition(ids[i]);
            v.counted += p.weight;
            v.livePower += p.liveWeight;
            v.earned += p.earned;
            v.flowPerSecond += p.flowPerSecond;
            if (!p.synced) v.synced = false;
        }
    }

    /// @notice ETH accrued to `account`'s positions and not yet claimed, as of now.
    function streamEarned(address account) external view returns (uint256 owed) {
        LibFrStream.Storage storage st = LibFrStream.s();
        uint256[] memory ids = streamPositionsOf(account);
        for (uint256 i; i < ids.length; ++i) {
            owed += LibFrStream.earned(st, st.counts[ids[i]]);
        }
    }

    /// @notice Whether every position `account` may claim for is counted as a
    ///         sync would count it now.
    function streamIsSynced(address account) external view returns (bool) {
        uint256[] memory ids = streamPositionsOf(account);
        for (uint256 i; i < ids.length; ++i) {
            if (!streamPosition(ids[i]).synced) return false;
        }
        return true;
    }

    /// @notice The weight a sync would count for `account`'s positions now,
    ///         and the earliest of their lock ends.
    function streamPowerOf(address account) external view returns (uint256 power, uint256 until) {
        uint256[] memory ids = streamPositionsOf(account);
        for (uint256 i; i < ids.length; ++i) {
            (,, uint256 w, uint256 end) = LibFrStream.live(ids[i]);
            if (w == 0) continue;
            power += w;
            if (until == 0 || end < until) until = end;
        }
    }

    /// @notice ETH per unit of counted weight streamed so far, x1e18, as of now.
    function streamRewardPerToken() external view returns (uint256 rpt) {
        (rpt,,) = LibFrStream.simulate(LibFrStream.s(), block.timestamp);
    }

    function streamStats() external view returns (StreamStats memory v) {
        LibFrStream.Storage storage st = LibFrStream.s();
        (, uint256 total, uint256 pot) = LibFrStream.simulate(st, block.timestamp);
        v.rewardRate = st.rewardRate;
        v.periodFinish = st.periodFinish;
        v.rewardsDuration = st.rewardsDuration;
        v.lastNotify = st.lastNotify;
        v.nextNotifyAt = st.lastNotify == 0 ? 0 : st.lastNotify + LibFrStream.NOTIFY_COOLDOWN;
        v.totalCounted = total;
        v.pot = pot;
        v.reserved = st.reserved + (st.pot - pot);
        uint256 held = LibLedger.balanceOf(LibFrStream.escrow(), LibLedger.ETH);
        v.unscheduled = held > st.pot + st.reserved ? held - st.pot - st.reserved : 0;
        v.totalFunded = st.totalFunded;
        v.totalStreamed = st.totalStreamed + (st.pot - pot);
        v.totalClaimed = st.totalClaimed;
        v.totalRecycled = st.totalRecycled;
        v.lastUpdate = st.lastUpdate;
    }

    function streamConfig() external pure returns (StreamConfig memory c) {
        c.minNotifyAmount = LibFrStream.MIN_NOTIFY_AMOUNT;
        c.notifyCooldown = LibFrStream.NOTIFY_COOLDOWN;
        c.minDuration = LibFrStream.MIN_DURATION;
        c.maxDuration = LibFrStream.MAX_DURATION;
        c.defaultDuration = LibFrStream.DEFAULT_DURATION;
        c.maxBatch = LibFrStream.MAX_BATCH;
        c.escrow = LibFrStream.escrow();
    }
}
