// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendBounty, BountyUnknownSubmission} from "./libraries/LibSendBounty.sol";

/**
 * @title BountyViewFacet
 * @notice Reads for the bounty board: bounties and entries by id, the
 *         caller's lists, the timeline of each bounty and the fixed numbers.
 */
contract BountyViewFacet {
    /// @notice Key moments of a bounty and what can happen now.
    struct BountyTimeline {
        uint256 cancelOpensAt; // creator/owner cancel (no entries, before the deadline)
        uint256 deadline; // entries and votes close
        uint256 freezeStartsAt; // an established leader can no longer be displaced
        uint256 creatorCompleteAt; // deadline + 2 days
        uint256 anyoneCompleteAt; // deadline + 32 days
        uint256 staleRefundAt; // deadline + 32 days, if no entry qualifies
        uint256 forceCancelAt; // owner, deadline + 7 days
        bool topQualified; // the top entry has 30,000e18 votes from 3 voters
    }

    struct BountyConfig {
        uint256 minRewardEth;
        uint256 minRewardSend;
        uint256 minVotePower;
        uint256 minSubmitPower;
        uint256 minCompletionVotes;
        uint256 minUniqueVoters;
        uint256 minDeadline;
        uint256 maxDeadline;
        uint256 disputePeriod;
        uint256 gracePeriod;
        uint256 topFreezeWindow;
        uint256 maxSubmissions;
        uint256 snapshotLookback;
        uint256 minCancelDelay;
        uint256 forceCancelDelay;
        uint256 maxTextBytes;
    }

    struct BountyStats {
        uint256 bounties;
        uint256 escrowedEth;
        uint256 escrowedSend;
        uint256 paidOutEth;
        uint256 paidOutSend;
        uint256 refundedEth;
        uint256 refundedSend;
    }

    function bountyCount() external view returns (uint256) {
        return LibSendBounty.s().bounties.length;
    }

    /// @notice Bounty `id` (ids run from 0).
    function bountyAt(uint256 id) external view returns (LibSendBounty.Bounty memory) {
        return LibSendBounty.bounty(id);
    }

    function bountySubmissions(uint256 id) external view returns (LibSendBounty.Submission[] memory) {
        LibSendBounty.bounty(id);
        return LibSendBounty.s().submissions[id];
    }

    function bountySubmissionAt(uint256 id, uint256 submission) external view returns (LibSendBounty.Submission memory) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (submission >= b.submissionCount) revert BountyUnknownSubmission(id, submission);
        return LibSendBounty.s().submissions[id][submission];
    }

    function bountyVoteOf(uint256 id, address voter) external view returns (LibSendBounty.VoteRecord memory) {
        return LibSendBounty.s().votes[id][voter];
    }

    function bountyHasSubmitted(uint256 id, address account) external view returns (bool) {
        return LibSendBounty.s().hasSubmitted[id][account];
    }

    /// @notice Bounties `account` posted.
    function bountyIdsCreatedBy(address account) external view returns (uint256[] memory) {
        return LibSendBounty.s().createdBy[account];
    }

    /// @notice Bounties `account` entered.
    function bountyIdsEnteredBy(address account) external view returns (uint256[] memory) {
        return LibSendBounty.s().enteredBy[account];
    }

    /// @notice Bounties `account` voted on.
    function bountyIdsVotedBy(address account) external view returns (uint256[] memory) {
        return LibSendBounty.s().votedBy[account];
    }

    /// @notice The power `account` would enter or vote with on `id` now.
    function bountyPowerOf(uint256 id, address account) external view returns (uint256) {
        return LibSendBounty.powerOf(account, LibSendBounty.bounty(id).snapshotTimestamp);
    }

    function bountyTimeline(uint256 id) external view returns (BountyTimeline memory t) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        uint256 deadline = b.deadline;
        t = BountyTimeline({
            cancelOpensAt: LibSendBounty.cancelOpensAt(b),
            deadline: deadline,
            freezeStartsAt: deadline - LibSendBounty.TOP_FREEZE_WINDOW,
            creatorCompleteAt: deadline + LibSendBounty.DISPUTE_PERIOD,
            anyoneCompleteAt: deadline + LibSendBounty.DISPUTE_PERIOD + LibSendBounty.GRACE_PERIOD,
            staleRefundAt: deadline + LibSendBounty.DISPUTE_PERIOD + LibSendBounty.GRACE_PERIOD,
            forceCancelAt: deadline + LibSendBounty.EMERGENCY_FORCE_CANCEL_DELAY,
            topQualified: LibSendBounty.topQualified(id, b)
        });
    }

    function bountyConfig() external view returns (BountyConfig memory) {
        return BountyConfig({
            minRewardEth: LibSendBounty.s().minReward[LibLedger.ETH],
            minRewardSend: LibSendBounty.s().minReward[LibLedger.SEND],
            minVotePower: LibSendBounty.MIN_VOTE_BALANCE,
            minSubmitPower: LibSendBounty.MIN_SUBMIT_BALANCE,
            minCompletionVotes: LibSendBounty.MIN_COMPLETION_VOTES,
            minUniqueVoters: LibSendBounty.MIN_UNIQUE_VOTERS,
            minDeadline: LibSendBounty.MIN_DEADLINE_DURATION,
            maxDeadline: LibSendBounty.MAX_DEADLINE_DURATION,
            disputePeriod: LibSendBounty.DISPUTE_PERIOD,
            gracePeriod: LibSendBounty.GRACE_PERIOD,
            topFreezeWindow: LibSendBounty.TOP_FREEZE_WINDOW,
            maxSubmissions: LibSendBounty.MAX_SUBMISSIONS_PER_BOUNTY,
            snapshotLookback: LibSendBounty.SNAPSHOT_LOOKBACK,
            minCancelDelay: LibSendBounty.MIN_CANCEL_DELAY,
            forceCancelDelay: LibSendBounty.EMERGENCY_FORCE_CANCEL_DELAY,
            maxTextBytes: LibSendBounty.MAX_TEXT_BYTES
        });
    }

    function bountyStats() external view returns (BountyStats memory) {
        LibSendBounty.Storage storage st = LibSendBounty.s();
        uint256 e = LibLedger.ETH;
        uint256 d = LibLedger.SEND;
        return BountyStats(
            st.bounties.length,
            st.escrowed[e],
            st.escrowed[d],
            st.totalPaidOut[e],
            st.totalPaidOut[d],
            st.totalRefunded[e],
            st.totalRefunded[d]
        );
    }

    /// @notice The module's escrow account (holds every Open bounty's reward).
    function bountyEscrow() external pure returns (address) {
        return LibSendBounty.escrow();
    }
}
