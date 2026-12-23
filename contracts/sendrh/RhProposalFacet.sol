// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhCommunity.sol";

/// @dev The community facet's entry points this facet reaches by self-call.
interface IRhCommunityHooks {
    function rhRecheck(uint256 account, uint256 space) external returns (bool);
    function rhSpaceCredit(uint256 space, uint8 action, uint256 actor, uint256 author, bytes32 ref) external;
}

/**
 * @title RhProposalFacet
 * @notice Community proposals with two-round voting (P1), as on the site:
 *         a verified holder drafts (24 hours to open it), opening freezes
 *         the electorate and both quorums, round 1 runs 72 hours and
 *         promotes at ≥ 50 % yes of decisive ballots, round 2 runs 48 hours
 *         and passes at ≥ 75 %. Ballots are final, one per round; only
 *         members still verified who joined before the open are counted, and a
 *         round's tally freezes when it closes. A passed proposal executes
 *         nothing: it is a recorded decision.
 * @dev    The title and body are one salted hash (`textHash`); the words,
 *         their 4-120 and 2,000-character limits and a draft's privacy are
 *         the game server's. Rounds close lazily: any vote or action of the
 *         community, or anyone's `rhProposalResolve`, settles a due round,
 *         and round 2's clock starts at that settlement (as the site's does).
 *         Each ballot is public in its transaction; the views show only the
 *         turnout of a running round, as the site does.
 */
contract RhProposalFacet is Guarded {
    bytes32 private constant MODULE = LibRhCommunity.MODULE;

    /// @notice Drafts a proposal in a live community (verified holders only). Five drafts per account per UTC
    ///         day; one running proposal per member per community; none while five votes run.
    /// @return pid the new proposal, or 0 when the re-read found the author below the floor (the slot ends)
    function rhProposalCreate(uint256 cid, bytes32 textHash) external whenNotPaused(MODULE) returns (uint256 pid) {
        uint256 account = LibRhAccounts.activeActor();
        if (!LibRhCommunity.isLive(LibRhCommunity.community(cid))) revert RhNotLive(cid);
        if (!_slot(cid, account)) return 0;
        LibRhAccounts.rateLimit(account, "propnew", RH_PROP_DRAFTS_PER_DAY, 1 days);
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        uint256 running = st.unresolvedOf[cid][account];
        if (running != 0) {
            LibRhCommunity.resolve(running);
            running = st.unresolvedOf[cid][account];
            if (running != 0) revert RhProposalRunning(cid, account, running);
        }
        LibRhCommunity.resolveDue(cid);
        if (st.liveProposals[cid].length >= RH_PROP_OPEN_PER_COMM) revert RhCommunityVotesFull(cid);
        if (textHash == bytes32(0)) revert RhEmptyHash();
        pid = ++st.proposalCount;
        RhProposal storage p = st.proposals[pid];
        p.community = uint64(cid);
        p.author = uint64(account);
        p.status = RH_PROP_DRAFT;
        p.createdAt = uint64(block.timestamp);
        p.deadline = uint64(block.timestamp + RH_PROP_DRAFT_TTL);
        p.textHash = textHash;
        st.proposalsOf[cid].push(pid);
        st.unresolvedOf[cid][account] = pid;
        emit IRhCommunityEvents.RhProposalCreated(pid, cid, account, textHash);
    }

    /// @notice Withdraws an unopened draft (its author only). An opened proposal can never be withdrawn.
    function rhProposalWithdraw(uint256 pid) external {
        uint256 account = LibRhAccounts.actor();
        RhProposal storage p = LibRhCommunity.proposal(pid);
        LibRhCommunity.resolve(pid);
        if (p.author != account) revert RhNotAuthor(pid, account);
        if (p.status != RH_PROP_DRAFT) revert RhNotDraft(pid, p.status);
        p.status = RH_PROP_WITHDRAWN;
        LibRhCommunity.finish(p, pid);
        emit IRhCommunityEvents.RhProposalWithdrawn(pid);
    }

    /// @notice Opens a draft for voting (its author, still verified): the electorate is the community's
    ///         verified slots now, the quorums follow from it, and round 1 runs 72 hours.
    /// @return opened false when the re-read found the author below the floor (the slot ends)
    function rhProposalOpen(uint256 pid) external whenNotPaused(MODULE) returns (bool opened) {
        uint256 account = LibRhAccounts.activeActor();
        RhProposal storage p = LibRhCommunity.proposal(pid);
        LibRhCommunity.resolve(pid);
        if (p.author != account) revert RhNotAuthor(pid, account);
        if (p.status != RH_PROP_DRAFT) revert RhNotDraft(pid, p.status);
        uint256 cid = p.community;
        if (!_slot(cid, account)) return false;
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        LibRhCommunity.resolveDue(cid);
        if (st.liveProposals[cid].length >= RH_PROP_OPEN_PER_COMM) revert RhCommunityVotesFull(cid);
        uint256 n = st.communities[cid].verifiedCount;
        p.electorate = uint32(n);
        p.quorumR1 = uint32(LibRhCommunity.quorumFor(n, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX));
        p.quorumR2 = uint32(LibRhCommunity.quorumFor(n, RH_Q2_BPS, RH_Q2_MIN, RH_Q2_MAX));
        p.status = RH_PROP_OPEN;
        p.openedAt = uint64(block.timestamp);
        p.r1EndsAt = uint64(block.timestamp + RH_PROP_R1);
        p.deadline = p.r1EndsAt;
        st.liveProposals[cid].push(pid);
        IRhCommunityHooks(address(this)).rhSpaceCredit(_space(cid), RH_ACT_PROP_OPEN, account, account, bytes32(pid));
        emit IRhCommunityEvents.RhProposalOpened(pid, n, p.quorumR1, p.quorumR2, p.r1EndsAt);
        return true;
    }

    /// @notice Casts a final ballot in the running round: RH_YES, RH_NO or RH_ABSTAIN. The voter needs a
    ///         verified slot, joined before the second the vote opened, and is re-read first.
    /// @return cast false when the re-read found the voter below the floor (the slot ends, nothing is cast)
    function rhProposalVote(uint256 pid, uint8 choice) external whenNotPaused(MODULE) returns (bool cast) {
        uint256 account = LibRhAccounts.activeActor();
        LibRhAccounts.rateLimit(account, "propvote", RH_PROP_VOTES_PER_WINDOW, RH_JOIN_WINDOW);
        RhProposal storage p = LibRhCommunity.proposal(pid);
        uint256 cid = p.community;
        LibRhCommunity.resolveDue(cid);
        if (p.status != RH_PROP_OPEN && p.status != RH_PROP_ROUND2) revert RhVotingClosed(pid, p.status);
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        RhCommunityMember storage m = st.members[cid][account];
        if (m.slot == 0) revert RhNotMember(_space(cid), account);
        if (m.vslot == 0) revert RhNotVerified(_space(cid), account);
        // the record date is strict, as in the tally (LibRhCommunity.retally): joined before the opening second
        if (m.joinedAt >= p.openedAt) revert RhJoinedAfterOpen(pid, account);
        uint256 round = p.status == RH_PROP_ROUND2 ? 2 : 1;
        if (st.ballots[pid][round][account] != 0) revert RhAlreadyVoted(pid, round, account);
        if (choice == 0 || choice > RH_ABSTAIN) revert RhBadChoice(choice);
        if (!IRhCommunityHooks(address(this)).rhRecheck(account, _space(cid))) return false;
        st.ballots[pid][round][account] = choice;
        if (round == 1) p.r1[choice - 1]++;
        else p.r2[choice - 1]++;
        IRhCommunityHooks(address(this)).rhSpaceCredit(
            _space(cid), RH_ACT_PROP_VOTE, account, account, keccak256(abi.encode(pid, round, account))
        );
        emit IRhCommunityEvents.RhProposalVoted(pid, account, round, choice);
        return true;
    }

    /// @notice Settles a due proposal (anyone): a draft past its day expires; a round past its clock closes.
    /// @return changed whether anything was settled
    function rhProposalResolve(uint256 pid) external returns (bool changed) {
        LibRhCommunity.proposal(pid);
        return LibRhCommunity.resolve(pid);
    }

    /// @notice Settles every due vote of a community (anyone; the community facet calls it before it moves a
    ///         member's ballots).
    function rhProposalResolveDue(uint256 cid) external {
        LibRhCommunity.community(cid);
        LibRhCommunity.resolveDue(cid);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _space(uint256 cid) private pure returns (uint256) {
        return LibRhCommunity.spaceId(RH_SPACE_COMMUNITY, cid);
    }

    /// @dev A verified slot, re-read now: refuses without one, and answers false when the re-read ended it.
    function _slot(uint256 cid, uint256 account) private returns (bool) {
        if (LibRhCommunity.s().members[cid][account].vslot == 0) revert RhNotVerified(_space(cid), account);
        return IRhCommunityHooks(address(this)).rhRecheck(account, _space(cid));
    }
}
