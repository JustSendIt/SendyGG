// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IVotingPower} from "../interfaces/IVotingPower.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendGrant,
    ITgGrantEvents,
    GrantZeroAddress,
    GrantProposerIsRecipient,
    GrantCooldownActive,
    GrantBadMilestones,
    GrantEmptyMilestone,
    GrantMilestoneTooSmall,
    GrantAmountTooLarge,
    GrantTooManyActive,
    GrantDescriptionTooLong,
    GrantNoStake,
    GrantNotActive,
    GrantVotingNotStarted,
    GrantVotingEnded,
    GrantVotingNotEnded,
    GrantAlreadyVoted,
    GrantProposerCannotVote,
    GrantNoVotingPower,
    GrantQuorumNotMet,
    GrantTooFewVoters,
    GrantZeroAmount
} from "./libraries/LibSendGrant.sol";

/**
 * @title GrantFacet
 * @notice Community grants (the original CommunityGrants): fund the pot,
 *         propose a milestone grant, vote with veSEND, finalize the vote.
 * @dev    Payments, cancellations and lapses live in GrantPayFacet; reads in
 *         GrantViewFacet. Pausing the module stops funding, proposals and
 *         votes; finalizing, payments, cancels and lapses stay open.
 */
contract GrantFacet is Guarded {
    bytes32 private constant MODULE = LibSendGrant.MODULE;

    /// @dev What a proposal asks for, and the per-grant caps it was checked against.
    struct Ask {
        uint256 eth;
        uint256 send;
        uint256 ethCap;
        uint256 sendCap;
    }

    /// @notice Adds ledger ETH and/or SEND to the grants pot. ETH sent with
    ///         the call is credited to the caller first, so it can be spent here.
    /// @dev    Replaces CommunityGrants' `receive()` (:288-290). The pot is a
    ///         counter, not the diamond's balance.
    function grantFund(uint256 ethAmount, uint256 sendAmount)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
    {
        LibLedger.wrapValue();
        if (ethAmount == 0 && sendAmount == 0) revert GrantZeroAmount();
        LibSendGrant.Storage storage st = LibSendGrant.s();
        address esc = LibSendGrant.escrow();
        if (ethAmount != 0) {
            LibLedger.move(msg.sender, esc, LibLedger.ETH, ethAmount);
            st.potEth += ethAmount;
            st.fundedEth += ethAmount;
        }
        if (sendAmount != 0) {
            LibLedger.move(msg.sender, esc, LibLedger.SEND, sendAmount);
            st.potSend += sendAmount;
            st.fundedSend += sendAmount;
        }
        emit ITgGrantEvents.GrantFunded(msg.sender, ethAmount, sendAmount);
        // given to the council's chest for good
        if (ethAmount >= LibSendPower.DUST_ETH || sendAmount >= LibSendPower.DUST_SEND) {
            LibSendPower.earn(msg.sender, LibSendPower.GRANT_FUND, 0);
        }
    }

    /// @notice Proposes a grant to `recipient`, paid in `plan` milestones.
    ///         Costs 420,690 SEND: half to the treasury now, half held and
    ///         returned unless the proposer abandons or withdraws it.
    /// @dev    Ported from the original `CommunityGrants`. Milestones are a port
    ///         addition: each pays `releaseAfter` seconds after the vote closes.
    function grantPropose(address recipient, string calldata description, LibSendGrant.MilestonePlan[] calldata plan)
        external
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 id)
    {
        if (recipient == address(0)) revert GrantZeroAddress();
        if (recipient == msg.sender) revert GrantProposerIsRecipient();
        LibSendGrant.Storage storage st = LibSendGrant.s();
        uint256 last = st.lastProposalAt[msg.sender];
        if (last != 0 && block.timestamp < last + LibSendGrant.PROPOSAL_COOLDOWN) {
            revert GrantCooldownActive(last + LibSendGrant.PROPOSAL_COOLDOWN);
        }
        Ask memory ask = _checkPlan(plan);
        if (st.activeCount >= LibSendGrant.MAX_ACTIVE_PROPOSALS) revert GrantTooManyActive();
        if (bytes(description).length > LibSendGrant.MAX_DESCRIPTION_BYTES) revert GrantDescriptionTooLong();

        ask.ethCap = LibSendGrant.capOf(st.potEth, st.reservedEth);
        ask.sendCap = LibSendGrant.capOf(st.potSend, st.reservedSend);
        if (ask.eth > ask.ethCap) revert GrantAmountTooLarge(LibSendGrant.ASSET_ETH, ask.eth, ask.ethCap);
        if (ask.send > ask.sendCap) revert GrantAmountTooLarge(LibSendGrant.ASSET_SEND, ask.send, ask.sendCap);

        // Stand-in for the staking-pointer / single-position rule (:347-368):
        // the proposer must hold live veSEND.
        if (IVotingPower(address(this)).stakeVotingPower(msg.sender) == 0) revert GrantNoStake();

        _collectFee(st);
        id = _store(st, recipient, description, plan, ask);
        emit ITgGrantEvents.GrantProposed(id, msg.sender, recipient, ask.eth, ask.send, description);
    }

    /// @notice Votes for or against an Active proposal with the caller's
    ///         veSEND: the smaller of its power at the snapshot (creation
    ///         − 1 h) and now.
    /// @dev    Ported from the original `CommunityGrants`.
    function grantVote(uint256 id, bool support) external whenNotPaused(MODULE) nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Active) revert GrantNotActive(id);
        if (block.timestamp < p.createdAt + LibSendGrant.VOTING_DELAY) {
            revert GrantVotingNotStarted(p.createdAt + LibSendGrant.VOTING_DELAY);
        }
        if (block.timestamp > p.deadline) revert GrantVotingEnded();
        LibSendGrant.Vote storage v = LibSendGrant.s().votes[id][msg.sender];
        if (v.voted) revert GrantAlreadyVoted();
        if (msg.sender == p.proposer) revert GrantProposerCannotVote();

        uint256 power = LibSendGrant.powerOf(msg.sender, p.snapshotTimestamp);
        if (power == 0) revert GrantNoVotingPower();

        v.voted = true;
        v.support = support;
        v.power = power;
        p.uniqueVoters++;
        if (support) p.votesFor += power;
        else p.votesAgainst += power;
        emit ITgGrantEvents.GrantVoted(id, msg.sender, support, power);
        LibSendPower.earn(msg.sender, LibSendPower.GRANT_VOTE, LibSendPower.ref1(id)); // veSEND's vote, once per grant
    }

    /// @notice Settles a proposal after its deadline: Approved (its
    ///         milestones reserved in the pot) when votes for beat votes
    ///         against, Rejected (held deposit refunded) otherwise.
    /// @dev    Ported from the original `CommunityGrants`. Quorum: ≥ 40,000e18
    ///         votes, ≥ 10% of total power, ≥ 3 voters. Open while paused.
    function grantFinalize(uint256 id) external nonReentrant(MODULE) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Active) revert GrantNotActive(id);
        if (block.timestamp <= p.deadline) revert GrantVotingNotEnded();

        uint256 totalVotes = p.votesFor + p.votesAgainst;
        uint256 tenPercent =
            (p.snapshotTotalPower * LibSendGrant.MIN_QUORUM_BPS + LibSendGrant.BPS - 1) / LibSendGrant.BPS;
        uint256 needed = tenPercent > LibSendGrant.MIN_ABSOLUTE_QUORUM ? tenPercent : LibSendGrant.MIN_ABSOLUTE_QUORUM;
        if (
            p.snapshotTotalPower == 0 || totalVotes < LibSendGrant.MIN_ABSOLUTE_QUORUM
                || totalVotes * LibSendGrant.BPS < LibSendGrant.MIN_QUORUM_BPS * p.snapshotTotalPower
        ) revert GrantQuorumNotMet(totalVotes, needed);
        if (p.uniqueVoters < LibSendGrant.MIN_UNIQUE_VOTERS) revert GrantTooFewVoters(p.uniqueVoters);

        LibSendGrant.Storage storage st = LibSendGrant.s();
        if (p.votesFor > p.votesAgainst) {
            // DEEP-GOV-13 (:529-546): an approval the pot cannot cover is a rejection.
            if (st.reservedEth + p.ethTotal > st.potEth || st.reservedSend + p.sendTotal > st.potSend) {
                _reject(id, p, true);
                return;
            }
            p.status = LibSendGrant.Status.Approved;
            st.reservedEth += p.ethTotal;
            st.reservedSend += p.sendTotal;
            p.potEthAtFinalize = st.potEth;
            p.potSendAtFinalize = st.potSend;
            emit ITgGrantEvents.GrantApproved(id, p.votesFor, p.votesAgainst);
        } else {
            _reject(id, p, false);
        }
    }

    /// @dev :330-335 — half the fee to the treasury, half held for a refund.
    function _collectFee(LibSendGrant.Storage storage st) private {
        uint256 nonRefundable = LibSendGrant.PROPOSAL_FEE / 2;
        uint256 refundable = LibSendGrant.PROPOSAL_FEE - nonRefundable;
        LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, nonRefundable);
        LibLedger.move(msg.sender, LibSendGrant.escrow(), LibLedger.SEND, refundable);
        st.feesCollected += LibSendGrant.PROPOSAL_FEE;
        st.heldDeposits += refundable;
    }

    function _store(
        LibSendGrant.Storage storage st,
        address recipient,
        string calldata description,
        LibSendGrant.MilestonePlan[] calldata plan,
        Ask memory ask
    ) private returns (uint256 id) {
        id = st.proposals.length;
        LibSendGrant.Proposal storage p = st.proposals.push();
        p.proposer = msg.sender;
        p.recipient = recipient;
        p.description = description;
        p.ethTotal = ask.eth;
        p.sendTotal = ask.send;
        p.ethCap = ask.ethCap;
        p.sendCap = ask.sendCap;
        p.createdAt = uint64(block.timestamp);
        p.deadline = uint64(block.timestamp + LibSendGrant.VOTING_PERIOD);
        // :386-388 — snapshot 1 h before creation (now - 1 near genesis).
        p.snapshotTimestamp = uint64(
            block.timestamp >= LibSendGrant.SNAPSHOT_LOOKBACK
                ? block.timestamp - LibSendGrant.SNAPSHOT_LOOKBACK
                : block.timestamp - 1
        );
        // The quorum denominator is the total at the same snapshot the votes
        // are read at (the original `CommunityGrants`).
        p.snapshotTotalPower = IVotingPower(address(this)).stakeTotalVotingPowerAt(p.snapshotTimestamp);
        p.milestoneCount = uint8(plan.length);
        LibSendGrant.Milestone[] storage ms = st.milestones[id];
        for (uint256 i; i < plan.length; ++i) {
            ms.push(LibSendGrant.Milestone(plan[i].eth, plan[i].send, plan[i].releaseAfter, 0));
        }
        st.activeCount++;
        st.lastProposalAt[msg.sender] = block.timestamp;
        st.proposalsOf[msg.sender].push(id);
        st.grantsTo[recipient].push(id);
    }

    function _reject(uint256 id, LibSendGrant.Proposal storage p, bool unfundable) private {
        p.status = LibSendGrant.Status.Rejected;
        LibSendGrant.s().activeCount--;
        emit ITgGrantEvents.GrantRejected(id, p.votesFor, p.votesAgainst, unfundable);
        LibSendGrant.refundDeposit(id, p);
    }

    /// @dev Validates the milestone plan and sums it.
    function _checkPlan(LibSendGrant.MilestonePlan[] calldata plan) private pure returns (Ask memory ask) {
        if (plan.length == 0 || plan.length > LibSendGrant.MAX_MILESTONES) revert GrantBadMilestones();
        uint256 prev;
        for (uint256 i; i < plan.length; ++i) {
            LibSendGrant.MilestonePlan calldata m = plan[i];
            if (m.releaseAfter < prev || m.releaseAfter > LibSendGrant.MAX_MILESTONE_OFFSET) revert GrantBadMilestones();
            if (m.eth == 0 && m.send == 0) revert GrantEmptyMilestone(i);
            // MIN_PROPOSAL_AMOUNT (:306), applied to each asset of each
            // milestone: every payment takes a rolling-window slot.
            if (m.eth != 0 && m.eth < LibSendGrant.MIN_MILESTONE_ETH) {
                revert GrantMilestoneTooSmall(i, LibSendGrant.ASSET_ETH, m.eth, LibSendGrant.MIN_MILESTONE_ETH);
            }
            if (m.send != 0 && m.send < LibSendGrant.MIN_MILESTONE_SEND) {
                revert GrantMilestoneTooSmall(i, LibSendGrant.ASSET_SEND, m.send, LibSendGrant.MIN_MILESTONE_SEND);
            }
            prev = m.releaseAfter;
            ask.eth += m.eth;
            ask.send += m.send;
        }
    }
}
