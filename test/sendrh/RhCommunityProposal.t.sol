// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCommunityFixture, RhCommunityTestToken} from "./RhCommunityFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {RhProposalFacet} from "../../contracts/sendrh/RhProposalFacet.sol";
import {RhCommunityFacet} from "../../contracts/sendrh/RhCommunityFacet.sol";
import {RhCommunityView, RhProposalView} from "../../contracts/sendrh/RhCommunityViewFacet.sol";

contract RhCommunityProposalTest is RhCommunityFixture {
    uint256 internal cid;

    function setUp() public {
        setUpCommunity();
        // accounts 1-10, all verified, live a second before T0: the record date is strict (joined before the
        // second a vote opens), and the votes here open at T0
        vm.warp(T0 - 1);
        cid = liveCommunity(1);
        vm.warp(T0);
    }

    function draft(uint256 i) internal returns (uint256) {
        vm.prank(wallet(i));
        return props.rhProposalCreate(cid, keccak256(abi.encode("salt", i, "title", "body")));
    }

    function openIt(uint256 i, uint256 pid) internal returns (bool) {
        vm.prank(wallet(i));
        return props.rhProposalOpen(pid);
    }

    function vote(uint256 i, uint256 pid, uint8 choice) internal returns (bool) {
        vm.prank(wallet(i));
        return props.rhProposalVote(pid, choice);
    }

    /// @dev A proposal by account 1, open at T0, with ballots from accounts 2.. in the order given.
    function opened(uint8[] memory choices) internal returns (uint256 pid) {
        pid = draft(1);
        openIt(1, pid);
        for (uint256 i; i < choices.length; ++i) {
            vote(2 + i, pid, choices[i]);
        }
    }

    function ballots(uint8 yes, uint8 no, uint8 abstain) internal pure returns (uint8[] memory c) {
        c = new uint8[](uint256(yes) + no + abstain);
        uint256 k;
        for (uint256 i; i < yes; ++i) c[k++] = RH_YES;
        for (uint256 i; i < no; ++i) c[k++] = RH_NO;
        for (uint256 i; i < abstain; ++i) c[k++] = RH_ABSTAIN;
    }

    // ------------------------------------------------------------------
    // drafts
    // ------------------------------------------------------------------

    function test_ADraftNeedsALiveCommunityAndAVerifiedSlot() public {
        RhCommunityTestToken other = new RhCommunityTestToken(18);
        other.mint(wallet(1), 10e18);
        uint256 pending = start(1, address(other), 1e18);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhNotLive.selector, pending));
        props.rhProposalCreate(pending, bytes32("x"));
        uint256 stranger = holder(20, tok, 0);
        vm.prank(wallet(20));
        vm.expectRevert(abi.encodeWithSelector(RhNotVerified.selector, space(RH_SPACE_COMMUNITY, cid), stranger));
        props.rhProposalCreate(cid, bytes32("x"));
        vm.prank(wallet(1));
        vm.expectRevert(RhEmptyHash.selector);
        props.rhProposalCreate(cid, bytes32(0));

        bytes32 h = keccak256(abi.encode("salt", uint256(1), "title", "body"));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalCreated(1, cid, 1, h);
        uint256 pid = draft(1);
        RhProposalView memory v = views.rhProposal(pid);
        assertEq(v.status, RH_PROP_DRAFT);
        assertEq(v.author, 1);
        assertEq(v.community, cid);
        assertEq(v.textHash, h);
        assertEq(v.deadline, T0 + 1 days);
        assertEq(views.rhProposalCount(), 1);
        (uint256[] memory ids, uint256 total) = views.rhProposalsOf(cid, 0, 10);
        assertEq(total, 1);
        assertEq(ids[0], pid);
    }

    function test_OneRunningProposalPerMemberAndFiveDraftsADay() public {
        uint256 pid = draft(1);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhProposalRunning.selector, cid, 1, pid));
        props.rhProposalCreate(cid, bytes32("again"));
        // an unopened draft expires after a day and frees the member
        vm.warp(T0 + 1 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalResolved(pid, 0, RH_PROP_EXPIRED, RH_WHY_DRAFT_NEVER_OPENED, 0, 0, 0);
        uint256 pid2 = draft(1);
        assertEq(views.rhProposal(pid).status, RH_PROP_EXPIRED);
        assertEq(views.rhProposal(pid).reason, RH_WHY_DRAFT_NEVER_OPENED);
        // a withdrawn draft frees the member too, but each draft spends the day's budget of five
        for (uint256 i; i < 4; ++i) {
            vm.prank(wallet(1));
            props.rhProposalWithdraw(i == 0 ? pid2 : pid2 + i);
            draft(1);
        }
        vm.prank(wallet(1));
        props.rhProposalWithdraw(pid2 + 4);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, 1, bytes32("propnew"), (T0 / 1 days + 2) * 1 days));
        props.rhProposalCreate(cid, bytes32("sixth"));
    }

    function test_OnlyItsAuthorWithdrawsAnUnopenedDraft() public {
        uint256 pid = draft(1);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhNotAuthor.selector, pid, 2));
        props.rhProposalWithdraw(pid);
        t.rhcTestSetReadOnly(1, uint64(T0 + 1 days));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalWithdrawn(pid);
        vm.prank(wallet(1));
        props.rhProposalWithdraw(pid); // like the site: a read-only member may still withdraw
        assertEq(views.rhProposal(pid).status, RH_PROP_WITHDRAWN);
        t.rhcTestSetReadOnly(1, 0);
        uint256 pid2 = draft(1);
        openIt(1, pid2);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhNotDraft.selector, pid2, RH_PROP_OPEN));
        props.rhProposalWithdraw(pid2);
    }

    // ------------------------------------------------------------------
    // opening
    // ------------------------------------------------------------------

    function test_OpeningFreezesTheElectorateAndTheQuorums() public {
        uint256 pid = draft(1);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhNotAuthor.selector, pid, 2));
        props.rhProposalOpen(pid);
        uint256 activityBefore = views.rhCommunity(cid).activity;
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalOpened(pid, 10, 5, 6, T0 + 3 days);
        assertTrue(openIt(1, pid));
        RhProposalView memory v = views.rhProposal(pid);
        assertEq(v.status, RH_PROP_OPEN);
        assertEq(v.electorate, 10);
        assertEq(v.quorumR1, 5);
        assertEq(v.quorumR2, 6);
        assertEq(v.openedAt, T0);
        assertEq(v.endsAt, T0 + 3 days);
        assertEq(views.rhCommunity(cid).activity, activityBefore + 4e18, "opening a vote weighs 4");
        assertEq(views.rhProposalsRunning(cid)[0], pid);
        // the electorate stays frozen as members come and go
        holder(20, tok, 100e18);
        join(20, cid);
        assertEq(views.rhProposal(pid).electorate, 10);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhNotDraft.selector, pid, RH_PROP_OPEN));
        props.rhProposalOpen(pid);
    }

    function test_AnExpiredDraftCannotOpen() public {
        uint256 pid = draft(1);
        vm.warp(T0 + 1 days);
        vm.prank(wallet(1));
        vm.expectRevert(abi.encodeWithSelector(RhNotDraft.selector, pid, RH_PROP_EXPIRED));
        props.rhProposalOpen(pid);
    }

    function test_TheQuorumFormula() public view {
        assertEq(t.rhcTestQuorum(0, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 1, "never demand ballots nobody can cast");
        assertEq(t.rhcTestQuorum(3, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 3);
        assertEq(t.rhcTestQuorum(10, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 5);
        assertEq(t.rhcTestQuorum(25, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 5);
        assertEq(t.rhcTestQuorum(26, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 6, "ceil(5.2)");
        assertEq(t.rhcTestQuorum(250, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 50);
        assertEq(t.rhcTestQuorum(10_000, RH_Q1_BPS, RH_Q1_MIN, RH_Q1_MAX), 50);
        assertEq(t.rhcTestQuorum(4, RH_Q2_BPS, RH_Q2_MIN, RH_Q2_MAX), 4);
        assertEq(t.rhcTestQuorum(10, RH_Q2_BPS, RH_Q2_MIN, RH_Q2_MAX), 6);
        assertEq(t.rhcTestQuorum(21, RH_Q2_BPS, RH_Q2_MIN, RH_Q2_MAX), 7, "ceil(6.3)");
        assertEq(t.rhcTestQuorum(1_000, RH_Q2_BPS, RH_Q2_MIN, RH_Q2_MAX), 60);
    }

    function test_FiveVotesRunAtOnce() public {
        for (uint256 i = 1; i <= 5; ++i) {
            openIt(i, draft(i));
        }
        vm.prank(wallet(6));
        vm.expectRevert(abi.encodeWithSelector(RhCommunityVotesFull.selector, cid));
        props.rhProposalCreate(cid, bytes32("six"));
        // a draft made before the five opened still waits for a free place
        vm.warp(T0 + 3 days); // the five close (no quorum)
        uint256 late = draft(6);
        for (uint256 i = 1; i <= 5; ++i) {
            openIt(i, draft(i));
        }
        vm.prank(wallet(6));
        vm.expectRevert(abi.encodeWithSelector(RhCommunityVotesFull.selector, cid));
        props.rhProposalOpen(late);
        assertEq(views.rhProposalsRunning(cid).length, 5);
    }

    // ------------------------------------------------------------------
    // two rounds
    // ------------------------------------------------------------------

    function test_TwoRoundsToPass() public {
        uint256 pid = opened(ballots(3, 3, 0)); // a 50/50 round 1 promotes
        RhProposalView memory v = views.rhProposal(pid);
        assertEq(v.ballots, 6, "turnout is public while the round runs");
        assertFalse(v.r1Shown, "the split is not");
        assertEq(v.r1[0], 0);
        assertFalse(v.due);
        vm.warp(T0 + 3 days - 1);
        assertFalse(props.rhProposalResolve(pid), "rounds run their full clock");
        vm.warp(T0 + 3 days + 5 hours);
        v = views.rhProposal(pid);
        assertTrue(v.due);
        assertEq(v.dueStatus, RH_PROP_ROUND2);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalResolved(pid, 1, RH_PROP_ROUND2, RH_WHY_NONE, 3, 3, 0);
        vm.prank(address(0xA11)); // anyone
        assertTrue(props.rhProposalResolve(pid));
        v = views.rhProposal(pid);
        assertEq(v.status, RH_PROP_ROUND2);
        assertEq(v.round, 2);
        assertTrue(v.r1Shown);
        assertEq(v.r1[0], 3);
        assertEq(v.r1[1], 3);
        assertEq(v.endsAt, T0 + 5 days + 5 hours, "round 2 runs 48 hours from the settlement");
        assertEq(v.ballots, 0, "round 2 is a fresh ballot");
        // round 2: 5 yes of 6 decisive is 83 %
        for (uint256 i = 2; i <= 6; ++i) {
            vote(i, pid, RH_YES);
        }
        vote(7, pid, RH_NO);
        assertFalse(views.rhProposal(pid).r2Shown);
        vm.warp(T0 + 5 days + 5 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalResolved(pid, 2, RH_PROP_PASSED, RH_WHY_PASSED, 5, 1, 0);
        props.rhProposalResolve(pid);
        v = views.rhProposal(pid);
        assertEq(v.status, RH_PROP_PASSED);
        assertEq(v.reason, RH_WHY_PASSED);
        assertTrue(v.r2Shown);
        assertEq(v.r2[0], 5);
        assertEq(v.r2[1], 1);
        assertEq(v.r1[0], 3, "round 1 stays frozen");
        assertEq(v.resolvedAt, T0 + 5 days + 5 hours);
        assertEq(v.deadline, 0);
        assertEq(views.rhProposalsRunning(cid).length, 0);
        assertFalse(props.rhProposalResolve(pid), "settled once");
        // the author may draft again
        draft(1);
    }

    function test_RoundTwoNeedsSeventyFivePercent() public {
        uint256 pid = opened(ballots(5, 0, 0));
        vm.warp(T0 + 3 days);
        props.rhProposalResolve(pid);
        for (uint256 i = 2; i <= 5; ++i) {
            vote(i, pid, RH_YES);
        }
        vote(6, pid, RH_NO);
        vote(7, pid, RH_NO); // 4 of 6 is 67 %
        vm.warp(T0 + 5 days);
        props.rhProposalResolve(pid);
        assertEq(views.rhProposal(pid).status, RH_PROP_REJECTED);
        assertEq(views.rhProposal(pid).reason, RH_WHY_R2_BELOW_75);
    }

    function test_RoundOneBelowHalfIsRejected() public {
        uint256 pid = opened(ballots(2, 3, 1));
        vm.warp(T0 + 3 days);
        props.rhProposalResolve(pid);
        assertEq(views.rhProposal(pid).status, RH_PROP_REJECTED);
        assertEq(views.rhProposal(pid).reason, RH_WHY_R1_BELOW_50);
        assertEq(views.rhProposal(pid).r1[2], 1);
    }

    function test_AbstainsReachQuorumButDecideNothing() public {
        uint256 short = opened(ballots(1, 1, 2)); // 4 < 5
        vm.warp(T0 + 3 days);
        props.rhProposalResolve(short);
        assertEq(views.rhProposal(short).status, RH_PROP_EXPIRED);
        assertEq(views.rhProposal(short).reason, RH_WHY_R1_NO_QUORUM);
        uint256 neutral = opened(ballots(0, 0, 5));
        vm.warp(T0 + 6 days);
        props.rhProposalResolve(neutral);
        assertEq(views.rhProposal(neutral).status, RH_PROP_REJECTED);
        assertEq(views.rhProposal(neutral).reason, RH_WHY_R1_NO_DECISIVE);
    }

    function test_RoundTwoWithoutQuorumExpires() public {
        uint256 pid = opened(ballots(5, 0, 0));
        vm.warp(T0 + 3 days);
        props.rhProposalResolve(pid);
        for (uint256 i = 2; i <= 6; ++i) {
            vote(i, pid, RH_YES); // 5 < 6
        }
        vm.warp(T0 + 5 days);
        props.rhProposalResolve(pid);
        assertEq(views.rhProposal(pid).status, RH_PROP_EXPIRED);
        assertEq(views.rhProposal(pid).reason, RH_WHY_R2_NO_QUORUM);
    }

    // ------------------------------------------------------------------
    // ballots
    // ------------------------------------------------------------------

    function test_BallotRules() public {
        uint256 pid = draft(1);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhVotingClosed.selector, pid, RH_PROP_DRAFT));
        props.rhProposalVote(pid, RH_YES);
        openIt(1, pid);
        uint256 stranger = holder(20, tok, 100e18);
        vm.prank(wallet(20));
        vm.expectRevert(abi.encodeWithSelector(RhNotMember.selector, space(RH_SPACE_COMMUNITY, cid), stranger));
        props.rhProposalVote(pid, RH_YES);
        vm.warp(T0 + 1);
        join(20, cid);
        vm.prank(wallet(20));
        vm.expectRevert(abi.encodeWithSelector(RhJoinedAfterOpen.selector, pid, stranger));
        props.rhProposalVote(pid, RH_YES);
        (bool may, uint8 why) = views.rhProposalCanVote(pid, stranger);
        assertFalse(may);
        assertEq(why, 4);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhBadChoice.selector, 4));
        props.rhProposalVote(pid, 4);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhBadChoice.selector, 0));
        props.rhProposalVote(pid, 0);
        (may, why) = views.rhProposalCanVote(pid, 2);
        assertTrue(may);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhProposalVoted(pid, 2, 1, RH_NO);
        assertTrue(vote(2, pid, RH_NO));
        assertEq(views.rhProposalBallot(pid, 1, 2), RH_NO);
        vm.prank(wallet(2));
        vm.expectRevert(abi.encodeWithSelector(RhAlreadyVoted.selector, pid, 1, 2));
        props.rhProposalVote(pid, RH_YES);
        (, why) = views.rhProposalCanVote(pid, 2);
        assertEq(why, 5);
        // a member without a slot
        tok.burn(wallet(3), 1);
        comm.rhRecheck(3, space(RH_SPACE_COMMUNITY, cid));
        vm.prank(wallet(3));
        vm.expectRevert(abi.encodeWithSelector(RhNotVerified.selector, space(RH_SPACE_COMMUNITY, cid), 3));
        props.rhProposalVote(pid, RH_YES);
        (, why) = views.rhProposalCanVote(pid, 3);
        assertEq(why, 3);
        // read-only
        t.rhcTestSetReadOnly(4, uint64(T0 + 1 days));
        (, why) = views.rhProposalCanVote(pid, 4);
        assertEq(why, 6);
        vm.prank(wallet(4));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, 4, uint64(T0 + 1 days)));
        props.rhProposalVote(pid, RH_YES);
        // closed
        vm.warp(T0 + 3 days);
        (, why) = views.rhProposalCanVote(pid, 5);
        assertEq(why, 1);
        props.rhProposalResolve(pid); // 1 ballot: no quorum
        vm.prank(wallet(5));
        vm.expectRevert(abi.encodeWithSelector(RhVotingClosed.selector, pid, RH_PROP_EXPIRED));
        props.rhProposalVote(pid, RH_YES);
    }

    function test_ALateBallotSettlesRoundOneAndLandsInRoundTwo() public {
        uint256 pid = opened(ballots(5, 0, 0));
        vm.warp(T0 + 3 days + 1 hours);
        assertTrue(vote(2, pid, RH_YES));
        assertEq(views.rhProposal(pid).status, RH_PROP_ROUND2);
        assertEq(views.rhProposalBallot(pid, 2, 2), RH_YES);
        assertEq(views.rhProposal(pid).ballots, 1);
        assertEq(views.rhProposal(pid).endsAt, T0 + 5 days + 1 hours);
    }

    function test_BallotsCountOnlyWhileTheirVoterHoldsASlot() public {
        uint256 pid = opened(ballots(5, 0, 0));
        // a seller's ballot stops counting at the re-check
        tok.burn(wallet(2), 1);
        comm.rhRecheck(2, space(RH_SPACE_COMMUNITY, cid));
        assertEq(views.rhProposal(pid).ballots, 4);
        // re-verifying the same membership brings it back (the record date is unchanged)
        tok.mint(wallet(2), 1);
        join(2, cid);
        assertEq(views.rhProposal(pid).ballots, 5);
        // leaving takes it away for good: a new membership joined after the vote opened
        vm.warp(T0 + 1 hours);
        vm.prank(wallet(3));
        comm.rhCommunityLeave(cid);
        assertEq(views.rhProposal(pid).ballots, 4);
        join(3, cid);
        assertEq(views.rhProposal(pid).ballots, 4);
        (bool may, uint8 why) = views.rhProposalCanVote(pid, 3);
        assertFalse(may);
        assertEq(why, 4);
        vm.warp(T0 + 3 days);
        props.rhProposalResolve(pid);
        assertEq(views.rhProposal(pid).status, RH_PROP_EXPIRED, "4 counted ballots miss the quorum of 5");
        assertEq(views.rhProposal(pid).r1[0], 4);
    }

    function test_AChangeAfterTheDeadlineNeverReachesTheFrozenTally() public {
        uint256 pid = opened(ballots(5, 0, 0));
        vm.warp(T0 + 3 days + 1);
        tok.burn(wallet(2), 1);
        comm.rhRecheck(2, space(RH_SPACE_COMMUNITY, cid)); // settles the due round before it moves a ballot
        RhProposalView memory v = views.rhProposal(pid);
        assertEq(v.status, RH_PROP_ROUND2);
        assertEq(v.r1[0], 5, "the seller's round-1 ballot stayed in the frozen tally");
        assertEq(v.endsAt, T0 + 5 days + 1, "round 2 started at the settlement");
    }

    function test_AVoterBelowTheFloorLosesTheSlotNotTheTransaction() public {
        uint256 pid = opened(ballots(1, 0, 0));
        tok.burn(wallet(3), 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunitySlotLost(cid, 3, 100e18 - 1, 100e18);
        assertFalse(vote(3, pid, RH_YES));
        assertEq(views.rhProposalBallot(pid, 1, 3), 0, "nothing cast");
        assertFalse(views.rhCommunityMember(cid, 3).verified, "the lost slot is kept");
        assertEq(views.rhProposal(pid).ballots, 1);
        assertEq(t.rhcTestLiveCommunities(3), 0);
        // the same for a draft
        tok.burn(wallet(4), 1);
        vm.prank(wallet(4));
        assertEq(props.rhProposalCreate(cid, bytes32("x")), 0);
        assertFalse(views.rhCommunityMember(cid, 4).verified);
    }

    function test_BallotsPayCommunityXpAndConviction() public {
        uint256 pid = opened(new uint8[](0));
        RhCommunityView memory before = views.rhCommunity(cid);
        uint256 conv = views.rhCommunityMember(cid, 2).convictionXp;
        vote(2, pid, RH_ABSTAIN);
        assertEq(views.rhCommunity(cid).xp, before.xp + 4, "a ballot is worth wall_react_get");
        assertEq(views.rhCommunityMember(cid, 2).convictionXp, conv + 2, "and wall_react_give");
    }

    function test_TheOperatorRelaysTheWholeLifecycle() public {
        vm.startPrank(operator);
        uint256 pid = abi.decode(
            t.rhcTestRelay(1, abi.encodeCall(RhProposalFacet.rhProposalCreate, (cid, bytes32("hash")))), (uint256)
        );
        t.rhcTestRelay(1, abi.encodeCall(RhProposalFacet.rhProposalOpen, (pid)));
        for (uint256 i = 2; i <= 6; ++i) {
            t.rhcTestRelay(i, abi.encodeCall(RhProposalFacet.rhProposalVote, (pid, RH_YES)));
        }
        vm.stopPrank();
        assertEq(views.rhProposal(pid).ballots, 5);
        assertEq(views.rhProposalBallot(pid, 1, 6), RH_YES);
    }

    function test_PauseStopsBallotsNotSettlement() public {
        uint256 pid = opened(ballots(5, 0, 0));
        admin.adminSetPaused(MODULE, true);
        vm.prank(wallet(7));
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        props.rhProposalVote(pid, RH_YES);
        vm.warp(T0 + 3 days);
        assertTrue(props.rhProposalResolve(pid));
        assertEq(views.rhProposal(pid).status, RH_PROP_ROUND2);
    }

    function test_TheSandboxVotesToo() public {
        uint256 a = t.rhcTestOpenVouched();
        vm.startPrank(operator);
        t.rhcTestRelay(a, abi.encodeCall(RhCommunityFacet.rhCommunityJoin, (SANDBOX)));
        vm.warp(block.timestamp + 1); // joined before the second the vote opens
        uint256 pid = abi.decode(
            t.rhcTestRelay(a, abi.encodeCall(RhProposalFacet.rhProposalCreate, (SANDBOX, bytes32("hash")))), (uint256)
        );
        t.rhcTestRelay(a, abi.encodeCall(RhProposalFacet.rhProposalOpen, (pid)));
        t.rhcTestRelay(a, abi.encodeCall(RhProposalFacet.rhProposalVote, (pid, RH_YES)));
        vm.stopPrank();
        RhProposalView memory v = views.rhProposal(pid);
        assertEq(v.electorate, 1);
        assertEq(v.quorumR1, 1);
        assertEq(v.ballots, 1);
    }
}
