// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";
import {
    LibSendStaking,
    ITgStakingEvents,
    StakeNotPositionOwner,
    StakeNoPosition,
    StakeLockNotExpired,
    StakeMustUseWithdraw,
    StakeNotEmergency
} from "./libraries/LibSendStaking.sol";
import {LibSendSchedule} from "./libraries/LibSendSchedule.sol";

/**
 * @title StakingExitFacet
 * @notice Closing staking positions: in full once the lock has ended, early
 *         for a flat 25% penalty to the treasury, or penalty-free for
 *         everyone once the owner has declared an emergency. Every exit pays
 *         the position's reward first, burns the position and hands back the
 *         principal and any deposited hero. Exits work while the module is
 *         paused.
 * @dev    Ported from the original `Staking` and :2211-2314. The
 *         source's pause-gated `emergencyWithdrawPosition` (a penalty-free
 *         exit for everyone whenever the guardian paused) is replaced by an
 *         owner-declared, irreversible emergency: pausing no longer changes
 *         what an exit costs. The 7-day request/execute emergency exit and
 *         `emergencyExitPosition` are dropped: they existed only because
 *         pausing blocked `withdraw`/`earlyWithdraw`, which it no longer does.
 */
contract StakingExitFacet is Guarded {
    bytes32 private constant MODULE = LibSendStaking.MODULE;

    /// @notice Closes a position whose lock has ended (any position, once an
    ///         emergency is declared): reward, principal and hero back.
    /// @dev Ported from the original `Staking` (withdraw).
    function stakeWithdraw(uint256 positionId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.Position storage p = _owned(st, positionId);
        if (!st.emergency && block.timestamp < p.lockEnd) revert StakeLockNotExpired(positionId, p.lockEnd);
        amount = _close(st, positionId, p);
        LibLedger.move(LibSendStaking.escrow(), msg.sender, LibLedger.SEND, amount);
        emit ITgStakingEvents.StakeWithdrawn(msg.sender, positionId, amount);
    }

    /// @notice Closes a position before its lock ends: 25% of the principal
    ///         goes to the treasury, the rest (and the reward and hero) to you.
    ///         No penalty once an emergency is declared.
    /// @dev Ported from the original `Staking` (earlyWithdraw).
    function stakeEarlyWithdraw(uint256 positionId)
        external
        nonReentrant(MODULE)
        returns (uint256 received, uint256 penalty)
    {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        LibSendStaking.Position storage p = _owned(st, positionId);
        if (block.timestamp >= p.lockEnd) revert StakeMustUseWithdraw(positionId);
        uint256 amount = _close(st, positionId, p);
        if (!st.emergency) penalty = (amount * LibSendStaking.EARLY_WITHDRAWAL_PENALTY_BPS) / LibSendStaking.BPS;
        received = amount - penalty;
        st.totalPenalties += penalty;
        address escrow = LibSendStaking.escrow();
        if (penalty != 0) LibLedger.move(escrow, LibGuard.treasury(), LibLedger.SEND, penalty);
        LibLedger.move(escrow, msg.sender, LibLedger.SEND, received);
        emit ITgStakingEvents.StakeEarlyWithdrawn(msg.sender, positionId, received, penalty);
    }

    /// @notice After the owner declared an emergency: closes any position,
    ///         lock running or not, with no penalty.
    function stakeEmergencyWithdraw(uint256 positionId) external nonReentrant(MODULE) returns (uint256 amount) {
        LibSendStaking.Storage storage st = LibSendStaking.s();
        if (!st.emergency) revert StakeNotEmergency();
        LibSendStaking.Position storage p = _owned(st, positionId);
        amount = _close(st, positionId, p);
        LibLedger.move(LibSendStaking.escrow(), msg.sender, LibLedger.SEND, amount);
        emit ITgStakingEvents.StakeEmergencyWithdrawn(msg.sender, positionId, amount);
    }

    /// @dev Pays the reward, takes the position's weight out if its lock is
    ///      still running, forgets and burns the position, returns the hero.
    ///      Ported from the original `Staking` (_clearPosition).
    function _close(LibSendStaking.Storage storage st, uint256 positionId, LibSendStaking.Position storage p)
        private
        returns (uint256 amount)
    {
        LibSendStaking.accrueFull(st);
        LibSendStaking.repair(st, msg.sender);
        LibSendStaking.settle(st, positionId, p, msg.sender);

        amount = p.amount;
        uint256 heroId = p.heroId;
        uint256 end = p.lockEnd;
        if (end > block.timestamp) {
            st.totalBoosted -= p.boosted;
            LibSendSchedule.remove(st.expiries, end, p.boosted);
            LibSendStaking.pushTotal(st, block.timestamp, st.totalBoosted);
        }
        st.totalStaked -= amount;
        address recorded = LibSendStaking.detach(st, positionId);
        delete st.positions[positionId];
        LibLedger.burn(msg.sender, LibSendStaking.ledgerId(positionId), 1);
        LibSendStaking.checkpoint(st, recorded);
        if (heroId != 0) LibLedger.move(LibSendStaking.escrow(), msg.sender, LibKdHero.ledgerId(heroId), 1);
    }

    function _owned(LibSendStaking.Storage storage st, uint256 positionId)
        private
        view
        returns (LibSendStaking.Position storage p)
    {
        p = st.positions[positionId];
        if (p.amount == 0) revert StakeNoPosition(positionId);
        if (LibLedger.ownerOf(LibSendStaking.ledgerId(positionId)) != msg.sender) {
            revert StakeNotPositionOwner(positionId, msg.sender);
        }
    }
}
