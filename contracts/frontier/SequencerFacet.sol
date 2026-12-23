// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {
    LibFrSequencer,
    SEQUENCER_DOWN,
    SequencerNotAttester,
    SequencerSameStatus,
    SequencerDown,
    SequencerInGrace
} from "./libraries/LibFrSequencer.sol";

/**
 * @title SequencerFacet
 * @notice The sequencer beacon: attesters post whether Robinhood Chain's
 *         sequencer is up or down, the owner names the attesters and sets
 *         the grace period, and any module asks, through a self-call,
 *         whether the sequencer is up and past its grace period.
 * @dev    After a sequencer outage, pool reserves and averaged prices still
 *         show the world as it was before it; anything priced off them
 *         (borrowing, liquidations) should wait until they have caught up.
 *         `sequencerIsUp` never reverts (for views and soft gates);
 *         `sequencerRequireUp` reverts with the reason (for hard gates).
 *
 *         Pause (key `frontier.sequencer`) stops "up" posts only: an
 *         attester can always post "down", and a paused beacon stays down
 *         until the owner unpauses it, which fails safe.
 */
contract SequencerFacet is Guarded {
    bytes32 private constant MODULE = LibFrSequencer.MODULE;

    // ------------------------------------------------------------------
    // attesters
    // ------------------------------------------------------------------

    /// @notice Posts the sequencer's status: `down = true` for an outage,
    ///         `false` when it is back (which starts the grace period now).
    /// @return round The new round number.
    function sequencerPost(bool down) external nonReentrant(MODULE) returns (uint256 round) {
        LibFrSequencer.Storage storage st = LibFrSequencer.s();
        if (st.attesterSlot[msg.sender] == 0) revert SequencerNotAttester(msg.sender);
        if (st.down == down) revert SequencerSameStatus(down);
        if (!down) LibGuard.enforceNotPaused(MODULE);
        round = LibFrSequencer.post(down, msg.sender);
        LibSendPower.earn(msg.sender, LibSendPower.SEQUENCER_POST, 0); // a named attester's watch; once a day
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Names (`allowed`) or retires an attester (at most 16).
    function sequencerSetAttester(address attester, bool allowed) external onlyOwner {
        LibFrSequencer.setAttester(attester, allowed);
    }

    /// @notice Sets how long readers wait after the sequencer comes back up:
    ///         one minute to one day. Takes effect at once, also for the
    ///         grace period running now.
    function sequencerSetGracePeriod(uint256 gracePeriod) external onlyOwner {
        LibFrSequencer.setGracePeriod(gracePeriod);
    }

    // ------------------------------------------------------------------
    // the gate other modules read (self-calls)
    // ------------------------------------------------------------------

    /// @notice Is the sequencer up and past its grace period? Never reverts.
    /// @return ok      True when reads priced off the chain's state are safe.
    /// @return reason  0 ok, 1 down, 2 inside the grace period.
    /// @return readyAt When the grace period ends (0 while down).
    function sequencerIsUp() external view returns (bool ok, uint8 reason, uint256 readyAt) {
        return LibFrSequencer.check();
    }

    /// @notice `sequencerIsUp` that reverts with `SequencerDown` or
    ///         `SequencerInGrace` instead of answering false.
    function sequencerRequireUp() external view {
        (bool ok, uint8 reason, uint256 readyAt) = LibFrSequencer.check();
        if (ok) return;
        if (reason == SEQUENCER_DOWN) revert SequencerDown(LibFrSequencer.s().changedAt);
        revert SequencerInGrace(readyAt);
    }
}
