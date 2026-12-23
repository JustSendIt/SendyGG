// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendStaking,
    StakePositionView,
    StakeStats,
    StakeConfig,
    StakeFutureLookup
} from "./libraries/LibSendStaking.sol";

/**
 * @title StakingViewFacet
 * @notice veSEND voting power (IVotingPower) and everything the game needs
 *         to draw the staking module: positions, pending rewards, boosts,
 *         totals and settings.
 * @dev    Ported from the original `StakingMonitorView` and the views of
 *         the original `Staking`. Voting power is `amount x boost` of
 *         each lock still running, zero once `lockEnd` passes, both live and
 *         in history. `stakeVotingPowerAt` reads per-account checkpoints of
 *         the positions recorded for the account, so a position counts for
 *         the account it was recorded under at that time; after a plain
 *         ledger transfer it leaves the old holder's record when anyone
 *         syncs it (or the old holder next acts) and joins the new holder's
 *         when that holder adopts it. A vote should take
 *         `min(stakeVotingPowerAt(snapshot), stakeVotingPower)`.
 */
contract StakingViewFacet is IVotingPower {
    // ------------------------------------------------------------------
    // IVotingPower
    // ------------------------------------------------------------------

    /// @inheritdoc IVotingPower
    /// @dev Running positions recorded for `account` that it still holds.
    function stakeVotingPower(address account) external view returns (uint256) {
        return LibSendStaking.votingPower(LibSendStaking.s(), account);
    }

    /// @inheritdoc IVotingPower
    function stakeVotingPowerAt(address account, uint256 timestamp) external view returns (uint256) {
        if (timestamp > block.timestamp) revert StakeFutureLookup(timestamp);
        return LibSendStaking.votingPowerAt(LibSendStaking.s(), account, timestamp);
    }

    /// @inheritdoc IVotingPower
    function stakeTotalVotingPower() external view returns (uint256) {
        return LibSendStaking.totalPowerAt(LibSendStaking.s(), block.timestamp);
    }

    /// @inheritdoc IVotingPower
    /// @dev Ported from the original `Staking` (totalBoostedStakeAtTimestamp),
    ///      exact at lock ends.
    function stakeTotalVotingPowerAt(uint256 timestamp) external view returns (uint256) {
        if (timestamp > block.timestamp) revert StakeFutureLookup(timestamp);
        return LibSendStaking.totalPowerAt(LibSendStaking.s(), timestamp);
    }

    /// @notice How many voting checkpoints `account` has.
    function stakeNumCheckpoints(address account) external view returns (uint256) {
        return LibSendStaking.s().powerCps[account].length;
    }

    // ------------------------------------------------------------------
    // positions
    // ------------------------------------------------------------------

    /// @notice Positions ever opened; ids run from 1 to this number (closed ones read as not existing).
    function stakeCount() external view returns (uint256) {
        return LibSendStaking.s().positionCount;
    }

    /// @notice The position with id `index + 1`.
    function stakeAt(uint256 index) external view returns (StakePositionView memory) {
        return _view(index + 1);
    }

    /// @notice One position, by id.
    function stakePosition(uint256 positionId) external view returns (StakePositionView memory) {
        return _view(positionId);
    }

    /// @notice Ids of the live positions `account` holds on the ledger.
    /// @dev SCAN-BASED: walks every id ever opened and keeps those whose
    ///      ledger holder is `account`, so it is exact after any ledger
    ///      transfer with nothing to repair. Its cost grows with
    ///      `stakeCount()`; it is meant for eth_call. The voting record, which
    ///      transactions read, is `stakeVotingPositionsOf`.
    function stakePositionsOf(address account) public view returns (uint256[] memory ids) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        uint256 count = st.positionCount;
        uint256[] memory buf = new uint256[](count);
        uint256 n;
        for (uint256 id = 1; id <= count; ++id) {
            if (LibLedger.ownerOf(LibSendStaking.ledgerId(id)) == account) buf[n++] = id;
        }
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            ids[i] = buf[i];
        }
    }

    /// @notice `stakePositionsOf` with every position's details.
    function stakePositionViewsOf(address account) external view returns (StakePositionView[] memory views) {
        uint256[] memory ids = stakePositionsOf(account);
        views = new StakePositionView[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            views[i] = _view(ids[i]);
        }
    }

    /// @notice Positions recorded for `account`'s voting power (LAZILY
    ///         REPAIRED: a position received by plain ledger transfer joins
    ///         once its holder adopts it, with `stakeSync` or by acting on it;
    ///         one sent away leaves at anyone's `stakeSync` or the sender's
    ///         next staking action; live power always re-checks the holder).
    function stakeVotingPositionsOf(address account) external view returns (uint256[] memory) {
        return LibSendStaking.s().held[account];
    }

    /// @notice Reward the position would be paid if claimed now.
    function stakePending(uint256 positionId) external view returns (uint256) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        return _pending(st, st.positions[positionId]);
    }

    /// @notice The ledger id that carries position `positionId`.
    function stakeLedgerId(uint256 positionId) external pure returns (uint256) {
        return LibSendStaking.ledgerId(positionId);
    }

    /// @notice Lock boost for a duration, in bps (4,000 to 40,000).
    function stakeCalculateBoost(uint256 duration) external pure returns (uint256) {
        return LibSendStaking.calculateBoost(duration);
    }

    /// @notice `account`'s average boost over its running positions (rounded
    ///         up, 0 with none) and the earliest lock end among them. Farms
    ///         boost LP with it.
    /// @dev Ported from the original `Staking` (aggregateActiveBoostBps).
    function stakeBoostOf(address account) external view returns (uint256 boostBps, uint256 until) {
        return LibSendStaking.activeBoostOf(LibSendStaking.s(), account);
    }

    // ------------------------------------------------------------------
    // module
    // ------------------------------------------------------------------

    function stakeStats() external view returns (StakeStats memory out) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        (, uint256 total, uint256 pot) = LibSendStaking.simulate(st, block.timestamp);
        out.positionCount = st.positionCount;
        out.totalStaked = st.totalStaked;
        out.totalBoosted = total;
        out.rewardRate = st.rewardRate;
        out.rewardPot = pot;
        out.rewardsReserved = st.rewardsReserved + (st.rewardPot - pot);
        out.totalRewardsFunded = st.totalRewardsFunded;
        out.totalRewardsPaid = st.totalRewardsPaid;
        out.totalPenalties = st.totalPenalties;
        out.lastUpdate = st.lastUpdate;
        out.emergency = st.emergency;
    }

    function stakeConfig() external view returns (StakeConfig memory c) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        c.minLockDuration = LibSendStaking.MIN_LOCK_DURATION;
        c.maxLockDuration = LibSendStaking.MAX_LOCK_DURATION;
        c.minBoostBps = LibSendStaking.MIN_BOOST_BPS;
        c.maxBoostBps = LibSendStaking.MAX_BOOST_BPS;
        c.heroBonusBps = LibSendStaking.HERO_BONUS_BPS;
        c.earlyWithdrawalPenaltyBps = LibSendStaking.EARLY_WITHDRAWAL_PENALTY_BPS;
        c.minStake = LibSendStaking.MIN_STAKE;
        c.minNotifyAmount = LibSendStaking.MIN_NOTIFY_AMOUNT;
        c.maxRewardRate = LibSendStaking.MAX_REWARD_RATE;
        c.maxPositionsPerHolder = LibSendStaking.MAX_POSITIONS_PER_HOLDER;
        c.maxStakePerPosition = st.maxStakePerPosition;
        c.maxTotalStaked = st.maxTotalStaked;
        c.rewardRate = st.rewardRate;
        c.escrow = LibSendStaking.escrow();
        c.treasury = LibGuard.treasury();
    }

    function stakeIsNotifier(address account) external view returns (bool) {
        return LibSendStaking.s().notifiers[account];
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _view(uint256 id) private view returns (StakePositionView memory v) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.Position storage p = st.positions[id];
        v.id = id;
        v.ledgerId = LibSendStaking.ledgerId(id);
        if (p.amount == 0) return v;
        v.exists = true;
        v.owner = LibLedger.ownerOf(v.ledgerId);
        v.votingHolder = p.holder;
        v.amount = p.amount;
        v.boostBps = p.boostBps;
        v.boostedAmount = p.boosted;
        v.lockEnd = p.lockEnd;
        v.lockDuration = p.lockDuration;
        v.stakeTimestamp = p.stakeTimestamp;
        v.autoMaxLock = p.autoMaxLock;
        v.heroId = p.heroId;
        v.expired = block.timestamp >= p.lockEnd;
        v.timeLeft = v.expired ? 0 : p.lockEnd - block.timestamp;
        v.pendingReward = _pending(st, p);
        v.votingPower = v.expired || v.owner != p.holder ? 0 : p.boosted;
        v.earlyExitPenalty =
            v.expired || st.emergency ? 0 : (v.amount * LibSendStaking.EARLY_WITHDRAWAL_PENALTY_BPS) / LibSendStaking.BPS;
        v.canWithdraw = v.expired || st.emergency;
    }

    /// @dev Pending reward as of now, simulating the stream since its last update.
    function _pending(LibSendStaking.Storage storage st, LibSendStaking.Position storage p)
        private
        view
        returns (uint256)
    {
        uint256 weight = p.boosted;
        if (weight == 0) return 0;
        uint256 end = p.lockEnd;
        uint256 r;
        if (end <= st.lastUpdate) {
            r = st.expiries.valueAt[end];
        } else {
            (r,,) = LibSendStaking.simulate(st, end < block.timestamp ? end : block.timestamp);
        }
        uint256 before = p.rptPaid;
        return r > before ? (weight * (r - before)) / LibSendStaking.ACC_PRECISION : 0;
    }
}
