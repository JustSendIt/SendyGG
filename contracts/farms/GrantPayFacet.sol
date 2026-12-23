// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendGrant,
    ITgGrantEvents,
    GrantNotActive,
    GrantNotApproved,
    GrantNotAuthorized,
    GrantMilestoneNotReady,
    GrantMilestoneExpired,
    GrantNotExpired,
    GrantRollingCapExceeded,
    GrantCanFinalize,
    GrantCancelPending,
    GrantNoCancelPending,
    GrantCancelNotReady,
    GrantCancelExpired,
    GrantCancelStale,
    GrantVotingNotEnded
} from "./libraries/LibSendGrant.sol";

/**
 * @title GrantPayFacet
 * @notice Pays approved grants milestone by milestone, and ends proposals:
 *         cancel, the owner's timelocked cancel of an approved grant, and
 *         lapses. None of these is blocked by the module pause.
 * @dev    Ported from the original `CommunityGrants`. There is no owner sweep
 *         of the pot (`emergencyRecoverETH`, `sweepFees` are gone): pot
 *         funds leave only as voted grants.
 */
contract GrantPayFacet is Guarded {
    bytes32 private constant MODULE = LibSendGrant.MODULE;

    /// @notice Pays the next milestone of an Approved grant to its recipient.
    ///         The owner may pay from 1 day after the milestone's release
    ///         time, anyone from 3 days after, until 30 days after.
    /// @dev    Ported from executeProposal (:583-644) per milestone; the
    ///         30%-per-30-days rolling cap is anchored on the pot at finalize
    ///         (D-CG-M1). Ledger payments cannot fail, so there is no
    ///         FailedExecution / retry path.
    function grantRelease(uint256 id) external nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Approved) revert GrantNotApproved(id);
        LibSendGrant.Storage storage st = LibSendGrant.s();
        uint256 index = p.milestonesPaid;
        LibSendGrant.Milestone storage m = st.milestones[id][index];

        uint256 base = uint256(p.deadline) + m.releaseAfter;
        if (block.timestamp > base + LibSendGrant.EXECUTION_DEADLINE) {
            revert GrantMilestoneExpired(base + LibSendGrant.EXECUTION_DEADLINE);
        }
        uint256 readyAt = msg.sender == LibDiamond.contractOwner()
            ? base + LibSendGrant.EXECUTION_DELAY
            : base + LibSendGrant.PERMISSIONLESS_EXECUTION_DELAY;
        if (block.timestamp < readyAt) revert GrantMilestoneNotReady(readyAt);

        if (m.eth != 0) _spend(st.ethRing, p.potEthAtFinalize, m.eth, LibSendGrant.ASSET_ETH);
        if (m.send != 0) _spend(st.sendRing, p.potSendAtFinalize, m.send, LibSendGrant.ASSET_SEND);

        m.paidAt = uint64(block.timestamp);
        p.milestonesPaid = uint8(index + 1);
        p.ethPaid += m.eth;
        p.sendPaid += m.send;
        st.potEth -= m.eth;
        st.potSend -= m.send;
        st.reservedEth -= m.eth;
        st.reservedSend -= m.send;
        st.grantedEth += m.eth;
        st.grantedSend += m.send;
        address esc = LibSendGrant.escrow();
        if (m.eth != 0) LibLedger.move(esc, p.recipient, LibLedger.ETH, m.eth);
        if (m.send != 0) LibLedger.move(esc, p.recipient, LibLedger.SEND, m.send);
        emit ITgGrantEvents.GrantMilestonePaid(id, index, p.recipient, m.eth, m.send);

        if (index + 1 == p.milestoneCount) {
            p.status = LibSendGrant.Status.Executed;
            st.activeCount--;
            emit ITgGrantEvents.GrantExecuted(id);
            // Fix of the inverted deposit incentive: a funded grant gets its
            // held half back, like a rejected one (the source kept it, :637).
            LibSendGrant.refundDeposit(id, p);
        }
    }

    /// @notice Cancels an Active proposal. The proposer withdrawing forfeits
    ///         the held half of the fee to the treasury (anti-churn, M-6);
    ///         the owner cancelling refunds it to the proposer.
    /// @dev    Ported from the original `CommunityGrants`. The source sent the
    ///         deposit to the fee receiver on an owner cancel too, so owner
    ///         moderation cost the proposer 21,034.5 tokens; here it does not.
    function grantCancel(uint256 id) external nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        bool isOwner = msg.sender == LibDiamond.contractOwner();
        if (!isOwner && msg.sender != p.proposer) revert GrantNotAuthorized();
        if (p.status != LibSendGrant.Status.Active) revert GrantNotActive(id);
        p.status = LibSendGrant.Status.Cancelled;
        LibSendGrant.s().activeCount--;
        emit ITgGrantEvents.GrantCancelled(id, msg.sender);
        if (isOwner) LibSendGrant.refundDeposit(id, p);
        else LibSendGrant.forfeitDeposit(id, p);
    }

    /// @notice Owner: queues the cancellation of an Approved grant. Anyone may
    ///         execute it 24 h later, within 7 days, while the same owner
    ///         still owns the diamond.
    /// @dev    Ported from proposeCancelApproved (:773-781). An expired queue
    ///         entry may be replaced.
    function grantProposeCancelApproved(uint256 id) external onlyOwner {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Approved) revert GrantNotApproved(id);
        if (p.cancelReadyAt != 0 && block.timestamp <= p.cancelReadyAt + LibSendGrant.TIMELOCK_GRACE) {
            revert GrantCancelPending(id, p.cancelReadyAt);
        }
        p.cancelReadyAt = uint64(block.timestamp + LibSendGrant.CANCEL_APPROVED_TIMELOCK);
        p.cancelProposedBy = msg.sender;
        emit ITgGrantEvents.GrantCancelApprovedProposed(id, p.cancelReadyAt);
    }

    /// @notice Executes a queued cancellation: the unpaid milestones are
    ///         released back to the pot and the proposer gets the held half.
    /// @dev    Ported from executeCancelApproved (:789-839). The source's
    ///         `lastOwnershipChangeAt` guard needs a hook in the ownership
    ///         transfer; here the queue entry records who proposed it and is
    ///         void once that address no longer owns the diamond.
    function grantExecuteCancelApproved(uint256 id) external nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Approved) revert GrantNotApproved(id);
        uint256 readyAt = p.cancelReadyAt;
        if (readyAt == 0) revert GrantNoCancelPending(id);
        if (block.timestamp < readyAt) revert GrantCancelNotReady(readyAt);
        if (block.timestamp > readyAt + LibSendGrant.TIMELOCK_GRACE) {
            revert GrantCancelExpired(readyAt + LibSendGrant.TIMELOCK_GRACE);
        }
        if (p.cancelProposedBy != LibDiamond.contractOwner()) revert GrantCancelStale(p.cancelProposedBy);
        p.cancelReadyAt = 0;
        LibSendGrant.releaseReservation(p);
        p.status = LibSendGrant.Status.Cancelled;
        LibSendGrant.s().activeCount--;
        emit ITgGrantEvents.GrantCancelled(id, msg.sender);
        LibSendGrant.refundDeposit(id, p);
    }

    /// @notice Owner: drops a queued cancellation.
    function grantAbortCancelApproved(uint256 id) external onlyOwner {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.cancelReadyAt == 0) revert GrantNoCancelPending(id);
        p.cancelReadyAt = 0;
        p.cancelProposedBy = address(0);
        emit ITgGrantEvents.GrantCancelApprovedAborted(id);
    }

    /// @notice Lapses an Approved grant whose next milestone went unpaid for
    ///         30 days after its release time. The rest of the grant returns
    ///         to the pot and the proposer gets the held half back.
    /// @dev    Ported from lapseProposal (:876-913).
    function grantLapse(uint256 id) external nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Approved) revert GrantNotApproved(id);
        LibSendGrant.Milestone storage m = LibSendGrant.s().milestones[id][p.milestonesPaid];
        uint256 expiresAt = uint256(p.deadline) + m.releaseAfter + LibSendGrant.EXECUTION_DEADLINE;
        if (block.timestamp <= expiresAt) revert GrantNotExpired(expiresAt);
        LibSendGrant.releaseReservation(p);
        p.status = LibSendGrant.Status.Lapsed;
        p.cancelReadyAt = 0;
        LibSendGrant.s().activeCount--;
        emit ITgGrantEvents.GrantLapsed(id);
        LibSendGrant.refundDeposit(id, p);
    }

    /// @notice Lapses an Active proposal that missed quorum (or had fewer
    ///         than 3 voters) once its vote closed. Its held half goes to the
    ///         treasury, as the proposal was never carried.
    /// @dev    Ported from lapseStaleProposal (:929-968). The source waited
    ///         deadline + 30 days, holding one of the 50 active slots; votes
    ///         are final at the deadline, so here it may run right after.
    function grantLapseStale(uint256 id) external nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Active) revert GrantNotActive(id);
        if (block.timestamp <= p.deadline) revert GrantVotingNotEnded();
        if (LibSendGrant.quorumMet(p)) revert GrantCanFinalize(id);
        p.status = LibSendGrant.Status.Lapsed;
        LibSendGrant.s().activeCount--;
        emit ITgGrantEvents.GrantLapsed(id);
        LibSendGrant.forfeitDeposit(id, p);
    }

    /// @dev Prunes the rolling window, checks the 30% cap, records the payment.
    function _spend(LibSendGrant.Ring storage ring, uint256 potAtFinalize, uint256 amount, uint256 asset) private {
        uint256 rolling = LibSendGrant.prune(ring);
        uint256 cap = (potAtFinalize * LibSendGrant.MAX_ROLLING_DISBURSEMENT_BPS) / LibSendGrant.BPS;
        if (rolling + amount > cap) revert GrantRollingCapExceeded(asset, rolling, amount, cap);
        LibSendGrant.record(ring, amount);
    }
}
