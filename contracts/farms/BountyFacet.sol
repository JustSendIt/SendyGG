// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendBounty,
    ITgBountyEvents,
    BountyUnknownSubmission,
    BountyRewardTooSmall,
    BountyBadDescription,
    BountySubmissionTooLong,
    BountyBadDeadline,
    BountyNotOpen,
    BountyDeadlinePassed,
    BountyDeadlineNotPassed,
    BountyDisputeActive,
    BountyGracePeriodActive,
    BountyCreatorCannotSubmit,
    BountyCreatorCannotVote,
    BountySubmitterCannotVote,
    BountyAlreadySubmitted,
    BountyAlreadyVoted,
    BountyMaxSubmissions,
    BountyInsufficientPower,
    BountyNoSubmissions,
    BountyQuorumNotMet,
    BountyWinnerExists,
    BountyNotCreatorOrOwner,
    BountyCancelTooEarly,
    BountyHasSubmissions,
    BountyRefundTooEarly,
    BountyForceCancelTooEarly,
    BountyBadMinReward,
    BountyBadRewardToken
} from "./libraries/LibSendBounty.sol";

/**
 * @title BountyFacet
 * @notice Meme bounties (the original MemeBountyBoard): post a bounty with an
 *         escrowed ETH or SEND reward, enter it with text or a URI, vote with
 *         veSEND, pay the top entry; refunds and cancellation per the source.
 * @dev    Pausing the module stops new bounties, entries and votes;
 *         completion, cancels and refunds stay open (BATCH-F H16).
 *         Ledger payments cannot fail, so the source's pull-credit fallbacks
 *         (pendingPayouts / pendingRefund) and their 365-day sweeps are gone.
 */
contract BountyFacet is Guarded {
    bytes32 private constant MODULE = LibSendBounty.MODULE;

    /// @notice Posts a bounty paying `reward` of `rewardToken` (ledger ETH or
    ///         SEND; ETH sent with the call is credited first) to the winning
    ///         entry. `deadline` is a timestamp 1 to 180 days away.
    /// @dev    Ported from createBounty (the original `MemeBountyBoard`); the
    ///         source paid ETH only.
    function bountyCreate(string calldata description, uint256 deadline, uint256 rewardToken, uint256 reward)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        LibLedger.wrapValue();
        LibSendBounty.Storage storage st = LibSendBounty.s();
        if (!LibLedger.isCurrency(rewardToken)) revert BountyBadRewardToken(rewardToken);
        if (reward < st.minReward[rewardToken]) revert BountyRewardTooSmall(reward, st.minReward[rewardToken]);
        if (bytes(description).length == 0 || bytes(description).length > LibSendBounty.MAX_TEXT_BYTES) {
            revert BountyBadDescription();
        }
        if (
            deadline < block.timestamp + LibSendBounty.MIN_DEADLINE_DURATION
                || deadline > block.timestamp + LibSendBounty.MAX_DEADLINE_DURATION
        ) revert BountyBadDeadline();

        LibLedger.move(msg.sender, LibSendBounty.escrow(), rewardToken, reward);
        st.escrowed[rewardToken] += reward;
        id = _store(st, description, deadline, rewardToken, reward);
    }

    function _store(
        LibSendBounty.Storage storage st,
        string calldata description,
        uint256 deadline,
        uint256 rewardToken,
        uint256 reward
    ) private returns (uint256 id) {
        id = st.bounties.length;
        LibSendBounty.Bounty storage b = st.bounties.push();
        b.creator = msg.sender;
        b.description = description;
        b.rewardToken = rewardToken;
        b.reward = reward;
        b.deadline = uint64(deadline);
        b.createdAt = uint64(block.timestamp);
        b.snapshotTimestamp = uint64(
            block.timestamp >= LibSendBounty.SNAPSHOT_LOOKBACK
                ? block.timestamp - LibSendBounty.SNAPSHOT_LOOKBACK
                : block.timestamp - 1
        );
        st.totalPosted++;
        st.createdBy[msg.sender].push(id);
        emit ITgBountyEvents.BountyCreated(id, msg.sender, rewardToken, reward, deadline, description);
    }

    /// @notice Enters bounty `id` with `content` (text, an IPFS hash or a URL).
    ///         Needs 5,000e18 veSEND, the smaller of the snapshot and now.
    /// @dev    Ported from submitWork (:456-485). The source read the snapshot
    ///         only (:468), so an expired lock still qualified; here the live
    ///         reading caps it, as it already did for votes.
    function bountySubmit(uint256 id, string calldata content)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 submission)
    {
        if (bytes(content).length > LibSendBounty.MAX_TEXT_BYTES) revert BountySubmissionTooLong();
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        if (block.timestamp > b.deadline) revert BountyDeadlinePassed();
        if (msg.sender == b.creator) revert BountyCreatorCannotSubmit();
        uint256 power = LibSendBounty.powerOf(msg.sender, b.snapshotTimestamp);
        if (power < LibSendBounty.MIN_SUBMIT_BALANCE) {
            revert BountyInsufficientPower(power, LibSendBounty.MIN_SUBMIT_BALANCE);
        }
        if (b.submissionCount >= LibSendBounty.MAX_SUBMISSIONS_PER_BOUNTY) revert BountyMaxSubmissions();
        LibSendBounty.Storage storage st = LibSendBounty.s();
        if (st.hasSubmitted[id][msg.sender]) revert BountyAlreadySubmitted();
        st.hasSubmitted[id][msg.sender] = true;

        submission = b.submissionCount++;
        st.submissions[id].push(LibSendBounty.Submission(msg.sender, content, 0, 0, uint64(block.timestamp)));
        st.enteredBy[msg.sender].push(id);
        emit ITgBountyEvents.BountySubmitted(id, submission, msg.sender, content);
        LibSendPower.earn(msg.sender, LibSendPower.BOUNTY_ENTER, LibSendPower.ref1(id)); // needs veSEND; once per bounty
    }

    /// @notice Votes for entry `submission` of bounty `id` with the caller's
    ///         veSEND (min of snapshot and now, at least 10,000e18). One vote
    ///         per bounty; the creator and entrants cannot vote.
    /// @dev    Ported from voteForSubmission (:492-592). In the last 24 h an
    ///         established leader (one that qualifies for payout: ≥ 30,000e18
    ///         from ≥ 3 voters) can no longer be displaced
    ///         (DEEP-GOV-04 / V2-GOV-08). The source's H-5 clause let any
    ///         challenger that beat an established leader through, which made
    ///         the freeze a no-op (:564-588); it is dropped here.
    function bountyVote(uint256 id, uint256 submission) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        LibSendBounty.Storage storage st = LibSendBounty.s();
        if (submission >= b.submissionCount) revert BountyUnknownSubmission(id, submission);
        LibSendBounty.VoteRecord storage v = st.votes[id][msg.sender];
        if (v.voted) revert BountyAlreadyVoted();
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        if (block.timestamp > b.deadline) revert BountyDeadlinePassed();
        LibSendBounty.Submission storage sub = st.submissions[id][submission];
        if (st.hasSubmitted[id][msg.sender]) revert BountySubmitterCannotVote();
        if (msg.sender == b.creator) revert BountyCreatorCannotVote();
        uint256 power = LibSendBounty.powerOf(msg.sender, b.snapshotTimestamp);
        if (power < LibSendBounty.MIN_VOTE_BALANCE) revert BountyInsufficientPower(power, LibSendBounty.MIN_VOTE_BALANCE);

        v.voted = true;
        v.submission = submission;
        v.power = power;
        b.uniqueVoters++;
        b.totalVotes += power;
        sub.voters++;
        uint256 newVotes = sub.votes + power;
        sub.votes = newVotes;
        st.votedBy[msg.sender].push(id);

        if (newVotes > b.topVotes) {
            bool inFreeze = block.timestamp + LibSendBounty.TOP_FREEZE_WINDOW >= b.deadline;
            // Established = the leader would be paid as things stand
            // (30,000e18 votes AND 3 voters, MBB-GATE-01). A leader with the
            // votes but fewer voters must not freeze out a challenger.
            bool established = LibSendBounty.topQualified(id, b);
            if (!inFreeze || !established || submission == b.topSubmission) {
                b.topVotes = newVotes;
                b.topSubmission = submission;
            }
        }
        emit ITgBountyEvents.BountyVoted(id, submission, msg.sender, power);
        LibSendPower.earn(msg.sender, LibSendPower.BOUNTY_VOTE, LibSendPower.ref1(id)); // needs veSEND; once per bounty
    }

    /// @notice Pays the top entry. The creator may complete from deadline +
    ///         2 days, anyone from deadline + 32 days. The top entry needs
    ///         30,000e18 votes from at least 3 voters.
    /// @dev    Ported from completeBounty (:610-677).
    function bountyComplete(uint256 id) external nonReentrant(MODULE) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        if (block.timestamp <= b.deadline) revert BountyDeadlineNotPassed();
        uint256 disputeEnds = uint256(b.deadline) + LibSendBounty.DISPUTE_PERIOD;
        if (block.timestamp < disputeEnds) revert BountyDisputeActive(disputeEnds);
        if (msg.sender != b.creator && block.timestamp < disputeEnds + LibSendBounty.GRACE_PERIOD) {
            revert BountyGracePeriodActive(disputeEnds + LibSendBounty.GRACE_PERIOD);
        }
        if (b.submissionCount == 0) revert BountyNoSubmissions();
        LibSendBounty.Storage storage st = LibSendBounty.s();
        LibSendBounty.Submission storage top = st.submissions[id][b.topSubmission];
        if (b.topVotes < LibSendBounty.MIN_COMPLETION_VOTES || top.voters < LibSendBounty.MIN_UNIQUE_VOTERS) {
            revert BountyQuorumNotMet(b.topVotes, top.voters);
        }

        address winner = top.submitter;
        uint256 reward = b.reward;
        b.winner = winner;
        b.winningSubmission = b.topSubmission;
        b.status = LibSendBounty.Status.Completed;
        st.escrowed[b.rewardToken] -= reward;
        st.totalPaidOut[b.rewardToken] += reward;
        LibLedger.move(LibSendBounty.escrow(), winner, b.rewardToken, reward);
        emit ITgBountyEvents.BountyCompleted(id, b.topSubmission, winner, reward);
        LibSendPower.earn(winner, LibSendPower.BOUNTY_WIN, LibSendPower.ref1(id)); // the winner, whoever completes it
    }

    /// @notice Creator or owner: cancels a bounty with no entries before its
    ///         deadline, refunding the creator. Opens 24 h after creation
    ///         (1 h before the deadline for bounties shorter than 25 h).
    /// @dev    Ported from cancelBounty (:723-764).
    function bountyCancel(uint256 id) external nonReentrant(MODULE) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        if (block.timestamp > b.deadline) revert BountyDeadlinePassed();
        if (msg.sender != b.creator && msg.sender != LibDiamond.contractOwner()) revert BountyNotCreatorOrOwner();
        uint256 opensAt = LibSendBounty.cancelOpensAt(b);
        if (block.timestamp < opensAt) revert BountyCancelTooEarly(opensAt);
        if (b.submissionCount > 0) revert BountyHasSubmissions();
        LibSendBounty.refund(id, b, 0);
    }

    /// @notice Anyone: refunds the creator of a bounty whose entries never
    ///         qualified, from deadline + 32 days.
    /// @dev    Ported from refundStaleBounty (:797-822), without the
    ///         sequencer-outage buffer (no feeds inside the diamond).
    function bountyRefundStale(uint256 id) external nonReentrant(MODULE) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        uint256 opensAt = uint256(b.deadline) + LibSendBounty.DISPUTE_PERIOD + LibSendBounty.GRACE_PERIOD;
        if (block.timestamp < opensAt) revert BountyRefundTooEarly(opensAt);
        if (LibSendBounty.topQualified(id, b)) revert BountyWinnerExists();
        LibSendBounty.refund(id, b, 1);
    }

    /// @notice Owner: cancels a bounty with no entries at any time; the
    ///         creator is refunded.
    /// @dev    Ported from emergencyCancel (:826-843).
    function bountyEmergencyCancel(uint256 id) external onlyOwner nonReentrant(MODULE) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        if (b.submissionCount > 0) revert BountyHasSubmissions();
        LibSendBounty.refund(id, b, 2);
    }

    /// @notice Owner: from deadline + 7 days, cancels a bounty whose top entry
    ///         does not qualify and that lacks 60,000e18 votes from 3 voters;
    ///         the creator is refunded.
    /// @dev    Ported from emergencyForceCancel (:847-885), including the
    ///         aggregate-votes residual check (:872).
    function bountyForceCancel(uint256 id) external onlyOwner nonReentrant(MODULE) {
        LibSendBounty.Bounty storage b = LibSendBounty.bounty(id);
        if (b.status != LibSendBounty.Status.Open) revert BountyNotOpen(id);
        uint256 opensAt = uint256(b.deadline) + LibSendBounty.EMERGENCY_FORCE_CANCEL_DELAY;
        if (block.timestamp < opensAt) revert BountyForceCancelTooEarly(opensAt);
        if (LibSendBounty.topQualified(id, b)) revert BountyWinnerExists();
        if (b.totalVotes >= LibSendBounty.MIN_COMPLETION_VOTES * 2 && b.uniqueVoters >= LibSendBounty.MIN_UNIQUE_VOTERS) {
            revert BountyWinnerExists();
        }
        LibSendBounty.refund(id, b, 3);
    }

    /// @notice Owner: sets the minimum reward for new bounties paid in
    ///         `token` (ETH: 0 < x ≤ 1 ETH; SEND: 0 < x ≤ 10,000,000 SEND).
    /// @dev    Replaces the 24 h propose/execute pair (:378-391), which had no
    ///         cancel and could brick its timelock key.
    function bountySetMinReward(uint256 token, uint256 minReward) external onlyOwner {
        if (!LibLedger.isCurrency(token)) revert BountyBadRewardToken(token);
        uint256 cap = token == LibLedger.ETH ? LibSendBounty.MAX_MIN_REWARD : LibSendBounty.MAX_MIN_REWARD_SEND;
        if (minReward == 0 || minReward > cap) revert BountyBadMinReward();
        LibSendBounty.s().minReward[token] = minReward;
        emit ITgBountyEvents.BountyMinRewardSet(token, minReward);
    }
}
