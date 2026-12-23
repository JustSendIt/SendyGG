// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendStaking,
    ITgStakingEvents,
    StakeRateTooHigh,
    StakeNotifyTooSmall,
    StakeNotNotifier,
    StakeCapZero,
    StakeEmergencyActive,
    StakeNothingToSweep,
    StakeCannotSweepUnique
} from "./libraries/LibSendStaking.sol";

/**
 * @title StakingAdminFacet
 * @notice Funding and settings of the staking module: the reward pot, the
 *         reward rate, the stake caps, reward notifiers and the one-way
 *         emergency switch.
 * @dev    Ported from the original `Staking` and
 *         the original `StakingAdmin`. The admin sister, its 48 h timelocks, the
 *         admin-replacement flow, the pause guardian and the restaking and
 *         lending wiring are dropped: every setter is the diamond owner's,
 *         effective at once (the owner can cut the diamond instantly anyway).
 */
contract StakingAdminFacet is Guarded {
    bytes32 private constant MODULE = LibSendStaking.MODULE;

    /// @notice Adds `amount` SEND from the caller to the reward pot (at
    ///         least 10,000). Only the owner and allow-listed notifiers; a
    ///         plain ledger transfer to the escrow does not count as funding.
    /// @dev Ported from the original `Staking` (notifyRewardAmount).
    function stakeNotifyReward(uint256 amount) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (msg.sender != LibDiamond.contractOwner() && !st.notifiers[msg.sender]) revert StakeNotNotifier(msg.sender);
        if (amount < LibSendStaking.MIN_NOTIFY_AMOUNT) revert StakeNotifyTooSmall(amount, LibSendStaking.MIN_NOTIFY_AMOUNT);
        LibSendStaking.accrueFull(st);
        LibLedger.move(msg.sender, LibSendStaking.escrow(), LibLedger.SEND, amount);
        st.rewardPot += amount;
        st.totalRewardsFunded += amount;
        emit ITgStakingEvents.StakeRewardAdded(msg.sender, amount);
    }

    /// @notice SEND emitted per second across all running locks (≤ 10e18).
    /// @dev Ported from the original `Staking` (applyRewardRate).
    function stakeSetRewardRate(uint256 rate) external onlyOwner {
        if (rate > LibSendStaking.MAX_REWARD_RATE) revert StakeRateTooHigh(rate, LibSendStaking.MAX_REWARD_RATE);
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.accrueFull(st);
        st.rewardRate = rate;
        emit ITgStakingEvents.StakeRewardRateSet(rate);
    }

    /// @notice Most SEND one position may hold (the source's "per-user" cap,
    ///         which was always per position).
    /// @dev Ported from the original `Staking`.
    function stakeSetMaxStakePerPosition(uint256 cap) external onlyOwner {
        if (cap == 0) revert StakeCapZero();
        LibSendStaking.s().maxStakePerPosition = cap;
        emit ITgStakingEvents.StakeMaxStakePerPositionSet(cap);
    }

    /// @notice Most SEND principal the module may hold.
    /// @dev Ported from the original `Staking`.
    function stakeSetMaxTotalStaked(uint256 cap) external onlyOwner {
        if (cap == 0) revert StakeCapZero();
        LibSendStaking.s().maxTotalStaked = cap;
        emit ITgStakingEvents.StakeMaxTotalStakedSet(cap);
    }

    /// @notice Allows or stops `notifier` funding the reward pot.
    /// @dev Ported from the original `Staking` (applyRewardNotifier).
    function stakeSetNotifier(address notifier, bool enabled) external onlyOwner {
        LibSendStaking.s().notifiers[notifier] = enabled;
        emit ITgStakingEvents.StakeNotifierSet(notifier, enabled);
    }

    /// @notice Declares an emergency, for good: no new locks, top-ups,
    ///         extensions or auto-max-locks ever again, and every holder may
    ///         leave at once with `stakeEmergencyWithdraw`, penalty-free.
    ///         Rewards keep streaming to whoever stays.
    /// @dev Replaces the source's pause-gated penalty-free exit
    ///      (the original `Staking`), which opened for everyone (the
    ///      owner included) whenever the module was paused and closed again
    ///      on unpause. Being irreversible, it cannot be used to slip one
    ///      position out and resume.
    function stakeDeclareEmergency() external onlyOwner {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (st.emergency) revert StakeEmergencyActive();
        st.emergency = true;
        emit ITgStakingEvents.StakeEmergencyDeclared();
    }

    /// @notice Sends what the escrow holds of fungible `id` beyond what the
    ///         module owes (principal, pot and reserved rewards, for SEND)
    ///         to the treasury: tokens transferred to the escrow by mistake.
    /// @dev Ported from the original `Staking` (sweepToken), with SEND
    ///      sweepable down to the tracked balance instead of refused.
    function stakeSweep(uint256 id) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (LibLedger.isUnique(id)) revert StakeCannotSweepUnique(id);
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.accrueFull(st);
        address escrow = LibSendStaking.escrow();
        uint256 held = LibLedger.balanceOf(escrow, id);
        uint256 owed = id == LibLedger.SEND ? st.totalStaked + st.rewardPot + st.rewardsReserved : 0;
        if (held <= owed) revert StakeNothingToSweep(id);
        amount = held - owed;
        address to = LibGuard.treasury();
        LibLedger.move(escrow, to, id, amount);
        emit ITgStakingEvents.StakeSwept(id, amount, to);
    }
}
