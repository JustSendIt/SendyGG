// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {MockVotingPowerFacet} from "../../contracts/mocks/MockVotingPowerFacet.sol";
import {MockFcVotingHistoryFacet} from "../../contracts/mocks/MockFcVotingHistoryFacet.sol";
import {BountyFacet} from "../../contracts/farms/BountyFacet.sol";
import {BountyViewFacet} from "../../contracts/farms/BountyViewFacet.sol";
import {BountyInit, BountyAlreadyInitialized} from "../../contracts/farms/init/BountyInit.sol";
import "../../contracts/farms/libraries/LibSendBounty.sol";

abstract contract FcBountyBase is FcBase {
    BountyFacet internal b;
    BountyViewFacet internal bv;

    address internal cindy = makeAddr("creator");
    address internal sam0 = makeAddr("sam0");
    address internal sam1 = makeAddr("sam1");
    address internal v1 = makeAddr("v1");
    address internal v2 = makeAddr("v2");
    address internal v3 = makeAddr("v3");
    address internal whale = makeAddr("whale");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    bytes32 internal constant KEY = "farms.bounty";

    function setUpBounty() internal {
        cutBounty();
        b = BountyFacet(diamond);
        bv = BountyViewFacet(diamond);
        giveEth(cindy, 10 ether);
        giveSend(cindy, 10_000_000 ether);
    }

    function _create(uint256 reward, uint256 duration) internal returns (uint256 id) {
        vm.prank(cindy);
        id = b.bountyCreate("Best Sendy meme", block.timestamp + duration, ETH, reward);
    }

    function _submit(uint256 id, address who) internal returns (uint256 sub) {
        vm.prank(who);
        sub = b.bountySubmit(id, "ipfs://meme");
    }

    function _vote(uint256 id, address who, uint256 sub) internal {
        vm.prank(who);
        b.bountyVote(id, sub);
    }
}

contract FcBountyTest is FcBountyBase {
    MockVotingPowerFacet internal vp;

    function setUp() public {
        setUpTc();
        cutVotingPower();
        vp = MockVotingPowerFacet(diamond);
        vp.mockSetVotingPower(sam0, 5_000e18);
        vp.mockSetVotingPower(sam1, 6_000e18);
        vp.mockSetVotingPower(v1, 10_000e18);
        vp.mockSetVotingPower(v2, 10_000e18);
        vp.mockSetVotingPower(v3, 10_000e18);
        vp.mockSetVotingPower(whale, 50_000e18);
        setUpBounty();
    }

    /// @dev Bounty 0 with entries from sam0 (0) and sam1 (1), and sam0's
    ///      entry voted to 30,000e18 by three voters.
    function _qualified() internal returns (uint256 id) {
        id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _submit(id, sam1);
        _vote(id, v1, 0);
        _vote(id, v2, 0);
        _vote(id, v3, 0);
    }

    // ------------------------------------------------------------------
    // happy paths
    // ------------------------------------------------------------------

    function test_CreateEscrowsTheReward() public {
        uint256 id = _create(0.5 ether, 7 days);
        assertEq(id, 0);
        assertEq(bal(cindy, ETH), 9.5 ether);
        assertEq(bal(bv.bountyEscrow(), ETH), 0.5 ether);
        LibSendBounty.Bounty memory x = bv.bountyAt(id);
        assertEq(x.creator, cindy);
        assertEq(x.reward, 0.5 ether);
        assertEq(x.rewardToken, ETH);
        assertEq(x.deadline, START + 7 days);
        assertEq(x.snapshotTimestamp, START - 3000);
        assertEq(uint8(x.status), uint8(LibSendBounty.Status.Open));
        assertEq(bv.bountyIdsCreatedBy(cindy)[0], 0);
        assertEq(bv.bountyStats().escrowedEth, 0.5 ether);
    }

    function test_CreateInSendAndWithAttachedEth() public {
        vm.prank(cindy);
        uint256 id = b.bountyCreate("SEND bounty", block.timestamp + 2 days, SEND, 10_000 ether);
        assertEq(bv.bountyAt(id).rewardToken, SEND);
        assertEq(bal(bv.bountyEscrow(), SEND), 10_000 ether);
        vm.deal(sam0, 1 ether);
        vm.prank(sam0);
        b.bountyCreate{value: 1 ether}("ETH sent along", block.timestamp + 2 days, ETH, 1 ether);
        assertEq(bal(sam0, ETH), 0);
        assertEq(bv.bountyStats().escrowedEth, 1 ether);
        assertEq(bv.bountyStats().escrowedSend, 10_000 ether);
    }

    function test_CompletePaysTheTopEntry() public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _submit(id, sam1);
        _vote(id, whale, 1); // sam1 leads with 50,000e18 from one voter
        _vote(id, v1, 0);
        _vote(id, v2, 0);
        _vote(id, v3, 0);
        LibSendBounty.Bounty memory x = bv.bountyAt(id);
        assertEq(x.topSubmission, 1);
        assertEq(x.topVotes, 50_000e18);
        assertEq(x.totalVotes, 80_000e18);
        assertEq(x.uniqueVoters, 4);
        // the leader has one voter, so it cannot be paid
        vm.warp(START + 9 days);
        vm.prank(cindy);
        vm.expectRevert(abi.encodeWithSelector(BountyQuorumNotMet.selector, 50_000e18, 1));
        b.bountyComplete(id);

        uint256 id2 = _qualified();
        vm.warp(block.timestamp + 9 days);
        vm.prank(cindy);
        b.bountyComplete(id2);
        x = bv.bountyAt(id2);
        assertEq(uint8(x.status), uint8(LibSendBounty.Status.Completed));
        assertEq(x.winner, sam0);
        assertEq(bal(sam0, ETH), 0.5 ether);
        assertEq(bv.bountyStats().paidOutEth, 0.5 ether);
        assertEq(bv.bountySubmissionAt(id2, 0).voters, 3);
    }

    function test_SendRewardIsPaidInSend() public {
        vm.prank(cindy);
        uint256 id = b.bountyCreate("SEND bounty", block.timestamp + 7 days, SEND, 500_000 ether);
        _submit(id, sam0);
        _vote(id, v1, 0);
        _vote(id, v2, 0);
        _vote(id, v3, 0);
        vm.warp(START + 9 days);
        vm.prank(cindy);
        b.bountyComplete(id);
        assertEq(bal(sam0, SEND), 500_000 ether);
    }

    function test_CompleteTimings() public {
        uint256 id = _qualified();
        vm.prank(cindy);
        vm.expectRevert(BountyDeadlineNotPassed.selector);
        b.bountyComplete(id);
        vm.warp(START + 7 days + 1);
        vm.prank(cindy);
        vm.expectRevert(abi.encodeWithSelector(BountyDisputeActive.selector, START + 9 days));
        b.bountyComplete(id);
        vm.warp(START + 9 days);
        vm.prank(v1);
        vm.expectRevert(abi.encodeWithSelector(BountyGracePeriodActive.selector, START + 39 days));
        b.bountyComplete(id);
        vm.warp(START + 39 days);
        vm.prank(v1); // anyone, once the grace period is over
        b.bountyComplete(id);
        assertEq(bal(sam0, ETH), 0.5 ether);
        vm.expectRevert(abi.encodeWithSelector(BountyNotOpen.selector, id));
        b.bountyComplete(id);
    }

    function test_CompleteNeedsEntries() public {
        uint256 id = _create(0.5 ether, 7 days);
        vm.warp(START + 9 days);
        vm.prank(cindy);
        vm.expectRevert(BountyNoSubmissions.selector);
        b.bountyComplete(id);
    }

    /// @dev Regression, the late-flip freeze was a no-op: any challenger that
    ///      beat an established leader was itself established, so it always
    ///      took the lead. Now an established leader holds the last 24 hours.
    function test_FreezeKeepsAnEstablishedLeader() public {
        uint256 id = _qualified(); // sam0: 30,000e18 from 3 voters
        vm.warp(START + 7 days - 12 hours); // inside the 24 h freeze
        _vote(id, whale, 1); // 50,000e18 for sam1
        LibSendBounty.Bounty memory x = bv.bountyAt(id);
        assertEq(x.topSubmission, 0, "the established leader holds");
        assertEq(bv.bountySubmissionAt(id, 1).votes, 50_000e18, "the votes still count");
        vm.warp(START + 9 days);
        vm.prank(cindy);
        b.bountyComplete(id);
        assertEq(bal(sam0, ETH), 0.5 ether);
    }

    function test_FreezeLetsAnUnestablishedLeaderBeOvertaken() public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _submit(id, sam1);
        _vote(id, v1, 0); // 10,000e18: a leader, not established
        vm.warp(START + 7 days - 1 hours);
        _vote(id, whale, 1);
        assertEq(bv.bountyAt(id).topSubmission, 1);
        // outside the freeze any larger tally leads
        uint256 id2 = _create(0.5 ether, 7 days);
        _submit(id2, sam0);
        _submit(id2, sam1);
        _vote(id2, v1, 0);
        _vote(id2, v2, 0);
        _vote(id2, v3, 0);
        _vote(id2, whale, 1);
        assertEq(bv.bountyAt(id2).topSubmission, 1);
    }

    // ------------------------------------------------------------------
    // reverts
    // ------------------------------------------------------------------

    function test_CreateValidation() public {
        vm.startPrank(cindy);
        vm.expectRevert(abi.encodeWithSelector(BountyRewardTooSmall.selector, 0.001 ether - 1, 0.001 ether));
        b.bountyCreate("x", block.timestamp + 2 days, ETH, 0.001 ether - 1);
        vm.expectRevert(abi.encodeWithSelector(BountyRewardTooSmall.selector, 9_999 ether, 10_000 ether));
        b.bountyCreate("x", block.timestamp + 2 days, SEND, 9_999 ether);
        vm.expectRevert(abi.encodeWithSelector(BountyBadRewardToken.selector, 3));
        b.bountyCreate("x", block.timestamp + 2 days, 3, 1 ether);
        vm.expectRevert(BountyBadDescription.selector);
        b.bountyCreate("", block.timestamp + 2 days, ETH, 1 ether);
        vm.expectRevert(BountyBadDescription.selector);
        b.bountyCreate(string(new bytes(2001)), block.timestamp + 2 days, ETH, 1 ether);
        vm.expectRevert(BountyBadDeadline.selector);
        b.bountyCreate("x", block.timestamp + 1 days - 1, ETH, 1 ether);
        vm.expectRevert(BountyBadDeadline.selector);
        b.bountyCreate("x", block.timestamp + 180 days + 1, ETH, 1 ether);
        b.bountyCreate("x", block.timestamp + 180 days, ETH, 0.001 ether); // bounds are inclusive
        vm.stopPrank();
    }

    function test_SubmitValidation() public {
        uint256 id = _create(0.5 ether, 7 days);
        vm.prank(cindy);
        vm.expectRevert(BountyCreatorCannotSubmit.selector);
        b.bountySubmit(id, "mine");
        vm.prank(v1);
        b.bountySubmit(id, "v1 enters"); // 10,000e18 is enough
        vp.mockSetVotingPower(sam0, 4_990e18);
        vm.prank(sam0);
        vm.expectRevert(abi.encodeWithSelector(BountyInsufficientPower.selector, 4_990e18, 5_000e18));
        b.bountySubmit(id, "x");
        _submit(id, sam1);
        vm.prank(sam1);
        vm.expectRevert(BountyAlreadySubmitted.selector);
        b.bountySubmit(id, "again");
        vm.prank(sam1);
        vm.expectRevert(BountySubmissionTooLong.selector);
        b.bountySubmit(id, string(new bytes(2001)));
        vm.warp(START + 7 days + 1);
        vm.prank(sam1);
        vm.expectRevert(BountyDeadlinePassed.selector);
        b.bountySubmit(id, "late");
        vm.expectRevert(abi.encodeWithSelector(BountyUnknown.selector, 7));
        b.bountySubmit(7, "x");
        assertEq(bv.bountyIdsEnteredBy(sam1)[0], id);
        assertTrue(bv.bountyHasSubmitted(id, v1));
    }

    function test_AtMostOneHundredEntries() public {
        uint256 id = _create(0.5 ether, 7 days);
        for (uint256 i; i < 100; ++i) {
            address who = address(uint160(0x10000 + i));
            vp.mockSetVotingPower(who, 5_000e18);
            _submit(id, who);
        }
        vm.prank(sam0);
        vm.expectRevert(BountyMaxSubmissions.selector);
        b.bountySubmit(id, "101st");
        assertEq(bv.bountySubmissions(id).length, 100);
    }

    function test_VoteValidation() public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _submit(id, sam1);
        vm.prank(v1);
        vm.expectRevert(abi.encodeWithSelector(BountyUnknownSubmission.selector, id, 2));
        b.bountyVote(id, 2);
        vm.prank(sam0);
        vm.expectRevert(BountySubmitterCannotVote.selector);
        b.bountyVote(id, 1);
        vm.prank(cindy);
        vm.expectRevert(BountyCreatorCannotVote.selector);
        b.bountyVote(id, 0);
        vp.mockSetVotingPower(v2, 9_990e18);
        vm.prank(v2);
        vm.expectRevert(abi.encodeWithSelector(BountyInsufficientPower.selector, 9_990e18, 10_000e18));
        b.bountyVote(id, 0);
        _vote(id, v1, 0);
        vm.prank(v1);
        vm.expectRevert(BountyAlreadyVoted.selector);
        b.bountyVote(id, 1);
        LibSendBounty.VoteRecord memory r = bv.bountyVoteOf(id, v1);
        assertTrue(r.voted);
        assertEq(r.power, 10_000e18);
        assertEq(bv.bountyIdsVotedBy(v1)[0], id);
        assertEq(bv.bountyPowerOf(id, v3), 10_000e18);
        vm.warp(START + 7 days + 1);
        vm.prank(v3);
        vm.expectRevert(BountyDeadlinePassed.selector);
        b.bountyVote(id, 0);
    }

    // ------------------------------------------------------------------
    // cancels and refunds
    // ------------------------------------------------------------------

    function test_CreatorOrOwnerCancelsBeforeEntries() public {
        uint256 id = _create(0.5 ether, 7 days);
        vm.prank(cindy);
        vm.expectRevert(abi.encodeWithSelector(BountyCancelTooEarly.selector, START + 24 hours));
        b.bountyCancel(id);
        vm.warp(START + 24 hours);
        vm.prank(v1);
        vm.expectRevert(BountyNotCreatorOrOwner.selector);
        b.bountyCancel(id);
        vm.prank(cindy);
        b.bountyCancel(id);
        assertEq(bal(cindy, ETH), 10 ether);
        assertEq(uint8(bv.bountyAt(id).status), uint8(LibSendBounty.Status.Cancelled));
        assertEq(bv.bountyStats().refundedEth, 0.5 ether);

        uint256 id2 = _create(0.5 ether, 7 days);
        vm.warp(block.timestamp + 24 hours);
        b.bountyCancel(id2); // the owner may too
        assertEq(bal(cindy, ETH), 10 ether);
    }

    function test_CancelGuards() public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        vm.warp(START + 24 hours);
        vm.prank(cindy);
        vm.expectRevert(BountyHasSubmissions.selector);
        b.bountyCancel(id);
        vm.warp(START + 7 days + 1);
        vm.prank(cindy);
        vm.expectRevert(BountyDeadlinePassed.selector);
        b.bountyCancel(id);
    }

    function test_ShortBountiesCancelAnHourBeforeTheDeadline() public {
        uint256 id = _create(0.5 ether, 1 days);
        assertEq(bv.bountyTimeline(id).cancelOpensAt, START + 23 hours);
        vm.warp(START + 23 hours);
        vm.prank(cindy);
        b.bountyCancel(id);
    }

    function test_StaleRefund() public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _vote(id, v1, 0);
        vm.expectRevert(abi.encodeWithSelector(BountyRefundTooEarly.selector, START + 39 days));
        b.bountyRefundStale(id);
        vm.warp(START + 39 days);
        vm.prank(v2); // anyone
        b.bountyRefundStale(id);
        assertEq(bal(cindy, ETH), 10 ether);

        uint256 q = _qualified();
        vm.warp(block.timestamp + 39 days);
        vm.expectRevert(BountyWinnerExists.selector);
        b.bountyRefundStale(q);
    }

    function test_EmergencyCancel() public {
        uint256 id = _create(0.5 ether, 7 days);
        vm.prank(cindy);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, cindy, owner));
        b.bountyEmergencyCancel(id);
        b.bountyEmergencyCancel(id); // any time, no entries
        assertEq(bal(cindy, ETH), 10 ether);
        uint256 id2 = _create(0.5 ether, 7 days);
        _submit(id2, sam0);
        vm.expectRevert(BountyHasSubmissions.selector);
        b.bountyEmergencyCancel(id2);
    }

    function test_ForceCancel() public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _vote(id, v1, 0);
        vm.prank(v1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, v1, owner));
        b.bountyForceCancel(id);
        vm.expectRevert(abi.encodeWithSelector(BountyForceCancelTooEarly.selector, START + 14 days));
        b.bountyForceCancel(id);
        vm.warp(START + 14 days);
        b.bountyForceCancel(id);
        assertEq(bal(cindy, ETH), 10 ether);

        // qualified: refused
        uint256 q = _qualified();
        vm.warp(block.timestamp + 14 days);
        vm.expectRevert(BountyWinnerExists.selector);
        b.bountyForceCancel(q);

        // 60,000e18 from 3 voters spread so that no entry qualifies: refused (:872)
        vm.warp(START + 30 days);
        uint256 s = _create(0.5 ether, 7 days);
        _submit(s, sam0);
        _submit(s, sam1);
        _vote(s, whale, 0); // 50,000e18 for sam0, one voter
        _vote(s, v1, 1);
        _vote(s, v2, 1);
        assertFalse(bv.bountyTimeline(s).topQualified);
        vm.warp(block.timestamp + 14 days);
        vm.expectRevert(BountyWinnerExists.selector);
        b.bountyForceCancel(s);
    }

    // ------------------------------------------------------------------
    // admin, pause, init, views
    // ------------------------------------------------------------------

    function test_SetMinReward() public {
        vm.prank(cindy);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, cindy, owner));
        b.bountySetMinReward(ETH, 0.01 ether);
        vm.expectRevert(BountyBadMinReward.selector);
        b.bountySetMinReward(ETH, 0);
        vm.expectRevert(BountyBadMinReward.selector);
        b.bountySetMinReward(ETH, 1 ether + 1);
        vm.expectRevert(BountyBadMinReward.selector);
        b.bountySetMinReward(SEND, 10_000_000 ether + 1);
        vm.expectRevert(abi.encodeWithSelector(BountyBadRewardToken.selector, 5));
        b.bountySetMinReward(5, 1);
        // Regression: the source's min-reward timelock had no cancel and could
        // brick its key. Here the owner can set it again at once.
        b.bountySetMinReward(ETH, 0.01 ether);
        b.bountySetMinReward(ETH, 0.02 ether);
        b.bountySetMinReward(SEND, 50_000 ether);
        BountyViewFacet.BountyConfig memory c = bv.bountyConfig();
        assertEq(c.minRewardEth, 0.02 ether);
        assertEq(c.minRewardSend, 50_000 ether);
    }

    function test_PauseBlocksEntriesOnly() public {
        uint256 id = _qualified();
        uint256 open = _create(0.5 ether, 7 days);
        admin.adminSetPaused(KEY, true);
        vm.prank(cindy);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        b.bountyCreate("x", block.timestamp + 2 days, ETH, 1 ether);
        vm.prank(sam0);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        b.bountySubmit(open, "x");
        vm.prank(whale);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        b.bountyVote(id, 1);
        vm.warp(START + 9 days);
        vm.prank(cindy);
        b.bountyComplete(id); // settlement stays open
        b.bountyEmergencyCancel(open);
        assertEq(bal(sam0, ETH), 0.5 ether);
        assertEq(bal(cindy, ETH), 9.5 ether);
    }

    function test_InitRunsOnce() public {
        BountyInit again = new BountyInit();
        vm.expectRevert(BountyAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(BountyInit.initBounty, ()));
    }

    function test_TimelineAndConfig() public {
        uint256 id = _create(0.5 ether, 7 days);
        BountyViewFacet.BountyTimeline memory t = bv.bountyTimeline(id);
        assertEq(t.cancelOpensAt, START + 24 hours);
        assertEq(t.deadline, START + 7 days);
        assertEq(t.freezeStartsAt, START + 6 days);
        assertEq(t.creatorCompleteAt, START + 9 days);
        assertEq(t.anyoneCompleteAt, START + 39 days);
        assertEq(t.staleRefundAt, START + 39 days);
        assertEq(t.forceCancelAt, START + 14 days);
        assertFalse(t.topQualified);
        BountyViewFacet.BountyConfig memory c = bv.bountyConfig();
        assertEq(c.minRewardEth, 0.001 ether);
        assertEq(c.minRewardSend, 10_000 ether);
        assertEq(c.minVotePower, 10_000e18);
        assertEq(c.minSubmitPower, 5_000e18);
        assertEq(c.minCompletionVotes, 30_000e18);
        assertEq(c.snapshotLookback, 3000);
        assertEq(c.maxSubmissions, 100);
        assertEq(bv.bountyCount(), 1);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Outside the freeze the top entry is always the most-voted one,
    ///      with the first to reach a tally keeping it on ties, and the
    ///      tallies always add up.
    function testFuzz_TopIsTheMostVoted(uint64[6] memory powers, uint8[6] memory picks) public {
        uint256 id = _create(0.5 ether, 7 days);
        _submit(id, sam0);
        _submit(id, sam1);
        vp.mockSetVotingPower(makeAddr("sam2"), 5_000e18);
        _submit(id, makeAddr("sam2"));
        uint256[3] memory tally;
        uint256 total;
        uint256 top;
        uint256 topVotes;
        for (uint256 i; i < 6; ++i) {
            address voter = address(uint160(0x20000 + i));
            uint256 power = 10_000e18 + uint256(powers[i]) * 1e9;
            uint256 pick = picks[i] % 3;
            vp.mockSetVotingPower(voter, power);
            _vote(id, voter, pick);
            tally[pick] += power;
            total += power;
            if (tally[pick] > topVotes) {
                topVotes = tally[pick];
                top = pick;
            }
        }
        LibSendBounty.Bounty memory x = bv.bountyAt(id);
        assertEq(x.topSubmission, top);
        assertEq(x.topVotes, topVotes);
        assertEq(x.totalVotes, total);
        for (uint256 i; i < 3; ++i) {
            assertEq(bv.bountySubmissionAt(id, i).votes, tally[i]);
            assertLe(tally[i], x.topVotes);
        }
    }
}

/// @dev Entry eligibility needs voting power with history.
contract FcBountySnapshotTest is FcBountyBase {
    MockFcVotingHistoryFacet internal vh;

    function setUp() public {
        setUpTc();
        cutVotingHistory();
        vh = MockFcVotingHistoryFacet(diamond);
        vh.mockTcSetPower(sam0, 6_000e18);
        vm.warp(START + 2 hours);
        setUpBounty();
    }

    /// @dev Regression, `submitWork` read the snapshot only: a lock that
    ///      expired after the snapshot still qualified. Now the live reading
    ///      caps it, as it does for votes.
    function test_AnExpiredLockCannotEnter() public {
        uint256 id = _create(0.5 ether, 7 days);
        vh.mockTcSetPower(sam0, 0); // the lock ran out after the snapshot
        vm.prank(sam0);
        vm.expectRevert(abi.encodeWithSelector(BountyInsufficientPower.selector, 0, 5_000e18));
        b.bountySubmit(id, "x");
        // power gained after the snapshot does not count either
        vh.mockTcSetPower(sam1, 100_000e18);
        vm.prank(sam1);
        vm.expectRevert(abi.encodeWithSelector(BountyInsufficientPower.selector, 0, 5_000e18));
        b.bountySubmit(id, "x");
    }
}
