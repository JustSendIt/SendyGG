// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendRevenue,
    ITgRevenueEvents,
    RevenueEpochView,
    RevenueStatsView,
    RevenueConfigView,
    RevenueUserView,
    RevenueDistributeTooSoon,
    RevenueNothingToDistribute,
    RevenueAmountTooSmall,
    RevenueStakeTooLow,
    RevenueStakingPaused,
    RevenueNothingToClaim,
    RevenueTooManyUnclaimedEpochs,
    RevenueEpochNotFound,
    RevenueZeroAmount,
    RevenueRollOverTooEarly,
    RevenueNothingToRollOver,
    RevenueMinDistributeOutOfRange
} from "./libraries/LibSendRevenue.sol";

/**
 * @title RevenueFacet
 * @notice Protocol ETH revenue for veSEND holders. The fee router's staker
 *         share (and anyone's deposit) fills an inbox; anyone turns the inbox
 *         into an epoch once it holds 1 ETH (or the owner's lower minimum) and
 *         4 hours have passed; holders claim each epoch pro rata to their
 *         voting power at its snapshot.
 * @dev    Ported from the original `RevenueDistributor`. Fixed: claim rights come from
 *         the snapshot, so a holder who unstakes still claims every epoch
 *         they were in (the source required a live lock, :856-860); and no
 *         path sends un-epoched revenue to the treasury (the source's dust
 *         sweep, excess withdrawal and emergency withdrawal all did, :640-687,
 *         1170-1210). Dropped with them: forfeit reclaim and attested claim
 *         recovery (owner workarounds for the lock bug), the restaking power
 *         source, WETH handling, the 10k-gas push and pending withdrawals
 *         (claims are ledger moves), pause guardian and timelocks.
 */
contract RevenueFacet is ITgRevenueEvents, Guarded {
    bytes32 private constant MODULE = LibSendRevenue.MODULE;

    /// @notice Adds `amount` of the caller's ledger ETH to the inbox, after
    ///         wrapping `msg.value`. Anyone may (LockerClaimer-style revenue).
    function revenueDeposit(uint256 amount) external payable whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibLedger.wrapValue();
        if (amount == 0) revert RevenueZeroAmount();
        LibSendRevenue.credit(msg.sender, amount);
    }

    /// @notice Turns the whole inbox into a new epoch. Anyone may, at most
    ///         every 4 hours, once the inbox holds 1 ETH (or the owner's lower
    ///         minimum) and total voting power is at least 10,000e18.
    /// @dev Ported from the original `RevenueDistributor`. The snapshot is
    ///      `block.timestamp - 1`, as in the source, and the denominator is the
    ///      total voting power at that same moment, so the shares claimed from
    ///      one epoch add up to at most its ETH.
    function revenueDistribute() external whenNotPaused(MODULE) nonReentrant(MODULE) returns (uint256 epoch) {
        if (LibGuard.s().paused[LibSendRevenue.STAKING_MODULE]) revert RevenueStakingPaused();
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        uint256 readyAt = st.lastDistributeTime + LibSendRevenue.MIN_DISTRIBUTE_INTERVAL;
        if (st.lastDistributeTime != 0 && block.timestamp < readyAt) revert RevenueDistributeTooSoon(readyAt);
        uint256 amount = st.inbox;
        if (amount == 0) revert RevenueNothingToDistribute();
        uint256 minimum = LibSendRevenue.minDistribute();
        if (amount < minimum) revert RevenueAmountTooSmall(amount, minimum);
        uint256 snapshot = block.timestamp - 1;
        uint256 locked = IVotingPower(address(this)).stakeTotalVotingPowerAt(snapshot);
        if (locked < LibSendRevenue.MIN_DISTRIBUTE_STAKE) revert RevenueStakeTooLow(locked, LibSendRevenue.MIN_DISTRIBUTE_STAKE);
        epoch = st.epochs.length;
        st.epochs.push(LibSendRevenue.Epoch({totalETH: amount, totalLocked: locked, timestamp: snapshot}));
        st.inbox = 0;
        st.totalDistributed += amount;
        st.lastDistributeTime = block.timestamp;
        emit RevenueEpochDistributed(epoch, amount, locked, snapshot);
    }

    /// @notice Claims every unclaimed epoch (at most 250; use `revenueClaimUpTo` beyond).
    /// @dev Ported from the original `RevenueDistributor`. Open while paused.
    function revenueClaim() external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        uint256 start = st.lastClaimedEpoch[msg.sender];
        uint256 end = st.epochs.length;
        if (end > start && end - start > LibSendRevenue.MAX_CLAIM_EPOCHS) revert RevenueTooManyUnclaimedEpochs(end - start);
        return _claim(start, end);
    }

    /// @notice Claims at most `maxEpochs` (capped at 250) unclaimed epochs.
    /// @dev Ported from the original `RevenueDistributor`.
    function revenueClaimUpTo(uint256 maxEpochs) external nonReentrant(MODULE) returns (uint256 amount) {
        if (maxEpochs > LibSendRevenue.MAX_CLAIM_EPOCHS) maxEpochs = LibSendRevenue.MAX_CLAIM_EPOCHS;
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        uint256 start = st.lastClaimedEpoch[msg.sender];
        uint256 end = st.epochs.length;
        if (start + maxEpochs < end) end = start + maxEpochs;
        return _claim(start, end);
    }

    /// @notice Anyone: 52 weeks after epoch `epoch` was distributed, sends
    ///         what is still unclaimed in it back to the inbox, so the next
    ///         epoch shares it among stakers. Never to the treasury. Holders
    ///         who never claimed that epoch lose their share of it. Open while
    ///         paused (it moves nothing out of the module).
    /// @dev    Port addition. An epoch is split over the total voting power at
    ///         its snapshot, but a position counts in an account's history
    ///         only while it is recorded for that account (LibSendStaking's lazy
    ///         voting index): weight with no record (a holder over the 50-record
    ///         cap, a record dropped by `stakeSync` while the position sat in an
    ///         escrow or with a new holder who had not adopted it yet) is in the
    ///         total and in nobody's claim, so its share would stay in the
    ///         escrow for good.
    function revenueRollOver(uint256 epoch) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        if (epoch >= st.epochs.length) revert RevenueEpochNotFound(epoch);
        LibSendRevenue.Epoch storage e = st.epochs[epoch];
        uint256 readyAt = LibSendRevenue.rollOverAt(e);
        if (block.timestamp < readyAt) revert RevenueRollOverTooEarly(epoch, readyAt);
        if (st.rolledOver[epoch] != 0) revert RevenueNothingToRollOver(epoch);
        amount = e.totalETH - st.epochClaimed[epoch];
        if (amount == 0) revert RevenueNothingToRollOver(epoch);
        st.rolledOver[epoch] = amount;
        st.totalRolledOver += amount;
        st.inbox += amount;
        emit RevenueEpochRolledOver(epoch, amount);
    }

    function _claim(uint256 start, uint256 end) private returns (uint256 amount) {
        if (start >= end) revert RevenueNothingToClaim();
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        for (uint256 i = start; i < end; ++i) {
            uint256 share = LibSendRevenue.shareOf(msg.sender, i);
            if (share == 0) continue;
            st.epochClaimed[i] += share;
            st.claimedIn[msg.sender][i] = share;
            amount += share;
        }
        // As in the source (:875-889): epochs with nothing owed are skipped, not an error.
        st.lastClaimedEpoch[msg.sender] = end;
        if (amount == 0) return 0;
        st.totalClaimed += amount;
        st.totalClaimedBy[msg.sender] += amount;
        LibLedger.move(LibSendRevenue.escrow(), msg.sender, LibLedger.ETH, amount);
        emit RevenueClaimed(msg.sender, amount, start, end);
        LibSendPower.earn(msg.sender, LibSendPower.REVENUE_CLAIM, 0); // a share of real revenue
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function revenueEpochCount() external view returns (uint256) {
        return LibSendRevenue.s().epochs.length;
    }

    function revenueEpochAt(uint256 index) external view returns (RevenueEpochView memory) {
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        if (index >= st.epochs.length) revert RevenueEpochNotFound(index);
        LibSendRevenue.Epoch storage e = st.epochs[index];
        return RevenueEpochView(
            index,
            e.totalETH,
            e.totalLocked,
            e.timestamp,
            st.epochClaimed[index],
            st.rolledOver[index],
            LibSendRevenue.rollOverAt(e)
        );
    }

    /// @notice Inbox, totals and when the next epoch can be cut.
    function revenueStats() external view returns (RevenueStatsView memory v) {
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        v.inbox = st.inbox;
        v.totalReceived = st.totalReceived;
        v.totalDistributed = st.totalDistributed;
        v.totalClaimed = st.totalClaimed;
        v.unclaimed = st.totalDistributed - st.totalClaimed - st.totalRolledOver;
        v.epochCount = st.epochs.length;
        v.lastDistributeTime = st.lastDistributeTime;
        v.nextDistributeAt = st.lastDistributeTime == 0 ? 0 : st.lastDistributeTime + LibSendRevenue.MIN_DISTRIBUTE_INTERVAL;
        v.escrow = LibSendRevenue.escrow();
        v.totalRolledOver = st.totalRolledOver;
    }

    /// @notice Sets the inbox a distribution needs, at most 1 ETH (MIN_DISTRIBUTE_AMOUNT, the default; 0
    ///         restores it). The testnet lowers it to 0.001 ETH, a game ETH: its players hold 0.05 to 0.5.
    ///         Distributions stay at most one every 4 hours, so a lower minimum cannot flood the epochs.
    function revenueSetMinDistribute(uint256 minAmount) external onlyOwner {
        if (minAmount > LibSendRevenue.MIN_DISTRIBUTE_AMOUNT) revert RevenueMinDistributeOutOfRange(minAmount);
        LibSendRevenue.s().minDistributeSet = minAmount;
        emit RevenueMinDistributeSet(minAmount == 0 ? LibSendRevenue.MIN_DISTRIBUTE_AMOUNT : minAmount);
    }

    function revenueConfig() external view returns (RevenueConfigView memory) {
        return RevenueConfigView({
            minDistributeInterval: LibSendRevenue.MIN_DISTRIBUTE_INTERVAL,
            minDistributeAmount: LibSendRevenue.minDistribute(),
            minDistributeStake: LibSendRevenue.MIN_DISTRIBUTE_STAKE,
            maxClaimEpochs: LibSendRevenue.MAX_CLAIM_EPOCHS,
            rollOverDelay: LibSendRevenue.ROLLOVER_DELAY
        });
    }

    /// @notice `user`'s cursor, lifetime claims and what the next claim would pay.
    function revenueUserState(address user) external view returns (RevenueUserView memory v) {
        LibSendRevenue.Storage storage st = LibSendRevenue.s();
        v.user = user;
        v.nextEpoch = st.lastClaimedEpoch[user];
        v.totalClaimed = st.totalClaimedBy[user];
        uint256 end = st.epochs.length;
        if (end > v.nextEpoch + LibSendRevenue.MAX_CLAIM_EPOCHS) {
            end = v.nextEpoch + LibSendRevenue.MAX_CLAIM_EPOCHS;
            v.more = true;
        }
        if (end > v.nextEpoch) {
            v.epochsScanned = end - v.nextEpoch;
            v.pending = LibSendRevenue.owed(user, v.nextEpoch, end);
        }
    }

    /// @notice What `user` claimed from epoch `epoch` (0 if not, or not yet).
    function revenueClaimedIn(address user, uint256 epoch) external view returns (uint256) {
        return LibSendRevenue.s().claimedIn[user][epoch];
    }
}
