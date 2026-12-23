// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibSendGrant} from "./libraries/LibSendGrant.sol";

/**
 * @title GrantViewFacet
 * @notice Everything the game UI needs to render the grants board without
 *         an event indexer: proposals and milestones by id, per-account
 *         lists, the pot, the rolling cap, previews and the fixed numbers.
 */
contract GrantViewFacet {
    /// @notice The pot and what is promised out of it.
    struct GrantPot {
        uint256 eth; // ledger ETH in the pot (reserved included)
        uint256 send; // SEND in the pot (reserved included)
        uint256 reservedEth; // unpaid milestones of Approved grants
        uint256 reservedSend;
        uint256 maxAskEth; // the largest grant a new proposal may ask for now
        uint256 maxAskSend;
        uint256 heldDeposits; // refundable halves of proposal fees
        uint256 rollingEth; // paid in the last 30 days
        uint256 rollingSend;
    }

    struct GrantStats {
        uint256 proposals;
        uint256 active;
        uint256 fundedEth;
        uint256 fundedSend;
        uint256 grantedEth;
        uint256 grantedSend;
        uint256 feesCollected;
    }

    struct GrantConfig {
        uint256 proposalFee;
        uint256 votingDelay;
        uint256 votingPeriod;
        uint256 snapshotLookback;
        uint256 proposalCooldown;
        uint256 executionDelay;
        uint256 permissionlessExecutionDelay;
        uint256 executionDeadline;
        uint256 minMilestoneEth; // each milestone that pays ETH pays at least this
        uint256 minQuorumBps;
        uint256 minAbsoluteQuorum;
        uint256 minUniqueVoters;
        uint256 maxActiveProposals;
        uint256 maxGrantBps;
        uint256 rollingWindow;
        uint256 maxRollingBps;
        uint256 cancelApprovedTimelock;
        uint256 maxMilestones;
        uint256 maxMilestoneOffset;
        uint256 maxDescriptionBytes;
        uint256 minMilestoneSend; // each milestone that pays SEND pays at least this
        uint256 maxRollingPayments; // payments the 30-day window holds, per asset
    }

    /// @notice When the next milestone of a grant can be paid.
    struct GrantNextPayment {
        bool exists; // false once every milestone is paid or the grant is not Approved
        uint256 index;
        uint256 eth;
        uint256 send;
        uint256 ownerReadyAt;
        uint256 publicReadyAt;
        uint256 expiresAt;
    }

    function grantCount() external view returns (uint256) {
        return LibSendGrant.s().proposals.length;
    }

    /// @notice Proposal `id` (ids run from 0).
    function grantAt(uint256 id) external view returns (LibSendGrant.Proposal memory) {
        return LibSendGrant.proposal(id);
    }

    function grantMilestones(uint256 id) external view returns (LibSendGrant.Milestone[] memory) {
        LibSendGrant.proposal(id);
        return LibSendGrant.s().milestones[id];
    }

    /// @notice Proposals `[start, end)`, `end` clamped to the count.
    function grantRange(uint256 start, uint256 end) external view returns (LibSendGrant.Proposal[] memory page) {
        LibSendGrant.Storage storage st = LibSendGrant.s();
        if (end > st.proposals.length) end = st.proposals.length;
        if (start >= end) return page;
        page = new LibSendGrant.Proposal[](end - start);
        for (uint256 i = start; i < end; ++i) {
            page[i - start] = st.proposals[i];
        }
    }

    /// @notice Up to `limit` ids with `status`, scanning from `start`.
    function grantIdsByStatus(LibSendGrant.Status status, uint256 start, uint256 limit)
        external
        view
        returns (uint256[] memory ids, uint256 next)
    {
        LibSendGrant.Storage storage st = LibSendGrant.s();
        uint256 len = st.proposals.length;
        uint256[] memory buf = new uint256[](limit);
        uint256 found;
        next = start;
        for (; next < len && found < limit; ++next) {
            if (st.proposals[next].status == status) buf[found++] = next;
        }
        ids = new uint256[](found);
        for (uint256 i; i < found; ++i) {
            ids[i] = buf[i];
        }
    }

    function grantProposalsOf(address proposer) external view returns (uint256[] memory) {
        return LibSendGrant.s().proposalsOf[proposer];
    }

    function grantsTo(address recipient) external view returns (uint256[] memory) {
        return LibSendGrant.s().grantsTo[recipient];
    }

    function grantVoteOf(uint256 id, address voter) external view returns (LibSendGrant.Vote memory) {
        return LibSendGrant.s().votes[id][voter];
    }

    /// @notice The power `voter` would vote with on `id` now (0 if none).
    function grantVotingPowerOf(uint256 id, address voter) external view returns (uint256) {
        return LibSendGrant.powerOf(voter, LibSendGrant.proposal(id).snapshotTimestamp);
    }

    /// @notice Whether the vote of `id` reached quorum and whether it passes.
    function grantOutcome(uint256 id) external view returns (bool quorum, bool passing, uint256 votesNeeded) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        quorum = LibSendGrant.quorumMet(p);
        passing = quorum && p.votesFor > p.votesAgainst;
        uint256 tenPercent =
            (p.snapshotTotalPower * LibSendGrant.MIN_QUORUM_BPS + LibSendGrant.BPS - 1) / LibSendGrant.BPS;
        votesNeeded = tenPercent > LibSendGrant.MIN_ABSOLUTE_QUORUM ? tenPercent : LibSendGrant.MIN_ABSOLUTE_QUORUM;
    }

    function grantNextPayment(uint256 id) external view returns (GrantNextPayment memory n) {
        LibSendGrant.Proposal storage p = LibSendGrant.proposal(id);
        if (p.status != LibSendGrant.Status.Approved || p.milestonesPaid >= p.milestoneCount) return n;
        LibSendGrant.Milestone storage m = LibSendGrant.s().milestones[id][p.milestonesPaid];
        uint256 base = uint256(p.deadline) + m.releaseAfter;
        n = GrantNextPayment({
            exists: true,
            index: p.milestonesPaid,
            eth: m.eth,
            send: m.send,
            ownerReadyAt: base + LibSendGrant.EXECUTION_DELAY,
            publicReadyAt: base + LibSendGrant.PERMISSIONLESS_EXECUTION_DELAY,
            expiresAt: base + LibSendGrant.EXECUTION_DEADLINE
        });
    }

    /// @notice When `proposer` may propose again (0 = now).
    function grantCooldownEnds(address proposer) external view returns (uint256) {
        uint256 last = LibSendGrant.s().lastProposalAt[proposer];
        if (last == 0) return 0;
        uint256 ends = last + LibSendGrant.PROPOSAL_COOLDOWN;
        return ends > block.timestamp ? ends : 0;
    }

    function grantPot() external view returns (GrantPot memory) {
        LibSendGrant.Storage storage st = LibSendGrant.s();
        return GrantPot({
            eth: st.potEth,
            send: st.potSend,
            reservedEth: st.reservedEth,
            reservedSend: st.reservedSend,
            maxAskEth: LibSendGrant.capOf(st.potEth, st.reservedEth),
            maxAskSend: LibSendGrant.capOf(st.potSend, st.reservedSend),
            heldDeposits: st.heldDeposits,
            rollingEth: LibSendGrant.rollingView(st.ethRing),
            rollingSend: LibSendGrant.rollingView(st.sendRing)
        });
    }

    function grantStats() external view returns (GrantStats memory) {
        LibSendGrant.Storage storage st = LibSendGrant.s();
        return GrantStats({
            proposals: st.proposals.length,
            active: st.activeCount,
            fundedEth: st.fundedEth,
            fundedSend: st.fundedSend,
            grantedEth: st.grantedEth,
            grantedSend: st.grantedSend,
            feesCollected: st.feesCollected
        });
    }

    function grantConfig() external pure returns (GrantConfig memory) {
        return GrantConfig({
            proposalFee: LibSendGrant.PROPOSAL_FEE,
            votingDelay: LibSendGrant.VOTING_DELAY,
            votingPeriod: LibSendGrant.VOTING_PERIOD,
            snapshotLookback: LibSendGrant.SNAPSHOT_LOOKBACK,
            proposalCooldown: LibSendGrant.PROPOSAL_COOLDOWN,
            executionDelay: LibSendGrant.EXECUTION_DELAY,
            permissionlessExecutionDelay: LibSendGrant.PERMISSIONLESS_EXECUTION_DELAY,
            executionDeadline: LibSendGrant.EXECUTION_DEADLINE,
            minMilestoneEth: LibSendGrant.MIN_MILESTONE_ETH,
            minQuorumBps: LibSendGrant.MIN_QUORUM_BPS,
            minAbsoluteQuorum: LibSendGrant.MIN_ABSOLUTE_QUORUM,
            minUniqueVoters: LibSendGrant.MIN_UNIQUE_VOTERS,
            maxActiveProposals: LibSendGrant.MAX_ACTIVE_PROPOSALS,
            maxGrantBps: LibSendGrant.MAX_ROLLING_DISBURSEMENT_BPS,
            rollingWindow: LibSendGrant.ROLLING_WINDOW,
            maxRollingBps: LibSendGrant.MAX_ROLLING_DISBURSEMENT_BPS,
            cancelApprovedTimelock: LibSendGrant.CANCEL_APPROVED_TIMELOCK,
            maxMilestones: LibSendGrant.MAX_MILESTONES,
            maxMilestoneOffset: LibSendGrant.MAX_MILESTONE_OFFSET,
            maxDescriptionBytes: LibSendGrant.MAX_DESCRIPTION_BYTES,
            minMilestoneSend: LibSendGrant.MIN_MILESTONE_SEND,
            maxRollingPayments: LibSendGrant.MAX_ROLLING_PAYMENTS
        });
    }

    /// @notice The module's escrow account (holds the pot and held deposits).
    function grantEscrow() external pure returns (address) {
        return LibSendGrant.escrow();
    }
}
