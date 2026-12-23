// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IERC173} from "../../contracts/interfaces/IERC173.sol";
import {IERC173TwoStep} from "../../contracts/interfaces/IERC173TwoStep.sol";
import {IVotingPower} from "../../contracts/interfaces/IVotingPower.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {MockVotingPowerFacet} from "../../contracts/mocks/MockVotingPowerFacet.sol";
import {MockFcVotingHistoryFacet} from "../../contracts/mocks/MockFcVotingHistoryFacet.sol";
import {GrantFacet} from "../../contracts/farms/GrantFacet.sol";
import {GrantPayFacet} from "../../contracts/farms/GrantPayFacet.sol";
import {GrantViewFacet} from "../../contracts/farms/GrantViewFacet.sol";
import {GrantInit, GrantAlreadyInitialized} from "../../contracts/farms/init/GrantInit.sol";
import "../../contracts/farms/libraries/LibSendGrant.sol";

abstract contract FcGrantBase is FcBase {
    GrantFacet internal g;
    GrantPayFacet internal pay;
    GrantViewFacet internal gv;

    address internal alice = makeAddr("alice"); // proposer
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");
    address internal rec = makeAddr("recipient");
    address internal funder = makeAddr("funder");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant FEE = 420_690 ether;
    uint256 internal constant HALF = 210_345 ether;
    bytes32 internal constant KEY = "farms.grant";

    function setUpGrant() internal {
        cutGrant();
        g = GrantFacet(diamond);
        pay = GrantPayFacet(diamond);
        gv = GrantViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        giveEth(funder, 100 ether);
        giveSend(funder, 10_000_000 ether);
        vm.prank(funder);
        g.grantFund(100 ether, 10_000_000 ether);
        giveSend(alice, 1_000_000 ether);
    }

    function _one(uint256 eth, uint256 send, uint64 after_) internal pure returns (LibSendGrant.MilestonePlan[] memory p) {
        p = new LibSendGrant.MilestonePlan[](1);
        p[0] = LibSendGrant.MilestonePlan(eth, send, after_);
    }

    function _two() internal pure returns (LibSendGrant.MilestonePlan[] memory p) {
        p = new LibSendGrant.MilestonePlan[](2);
        p[0] = LibSendGrant.MilestonePlan(10 ether, 0, 0);
        p[1] = LibSendGrant.MilestonePlan(5 ether, 1_000_000 ether, 30 days);
    }

    function _propose(LibSendGrant.MilestonePlan[] memory plan) internal returns (uint256 id) {
        vm.prank(alice);
        id = g.grantPropose(rec, "Fund the Send mural", plan);
    }

    function _vote(uint256 id, address who, bool support) internal {
        vm.prank(who);
        g.grantVote(id, support);
    }
}

contract FcGrantTest is FcGrantBase {
    MockVotingPowerFacet internal vp;

    function setUp() public {
        setUpTc();
        cutVotingPower();
        vp = MockVotingPowerFacet(diamond);
        vp.mockSetVotingPower(alice, 10_000e18);
        vp.mockSetVotingPower(bob, 30_000e18);
        vp.mockSetVotingPower(carol, 20_000e18);
        vp.mockSetVotingPower(dave, 10_000e18);
        setUpGrant();
    }

    function _approve(uint256 id) internal {
        vm.warp(block.timestamp + 1 days);
        _vote(id, bob, true);
        _vote(id, carol, true);
        _vote(id, dave, true);
        vm.warp(gv.grantAt(id).deadline + 1);
        g.grantFinalize(id);
    }

    // ------------------------------------------------------------------
    // happy paths
    // ------------------------------------------------------------------

    function test_FundCreditsThePot() public view {
        GrantViewFacet.GrantPot memory p = gv.grantPot();
        assertEq(p.eth, 100 ether);
        assertEq(p.send, 10_000_000 ether);
        assertEq(p.maxAskEth, 30 ether, "30% of the unreserved pot");
        assertEq(p.maxAskSend, 3_000_000 ether);
        assertEq(bal(gv.grantEscrow(), ETH), 100 ether);
        assertEq(bal(gv.grantEscrow(), SEND), 10_000_000 ether);
    }

    function test_FundWrapsSentEth() public {
        vm.deal(bob, 2 ether);
        vm.prank(bob);
        g.grantFund{value: 2 ether}(2 ether, 0);
        assertEq(gv.grantPot().eth, 102 ether);
        assertEq(bal(bob, ETH), 0);
    }

    function test_ProposeTakesTheFeeAndSnapshots() public {
        uint256 id = _propose(_two());
        assertEq(id, 0);
        assertEq(bal(alice, SEND), 1_000_000 ether - FEE);
        assertEq(bal(treasury, SEND), HALF, "half the fee to the treasury");
        assertEq(bal(gv.grantEscrow(), SEND), 10_000_000 ether + HALF, "half held");
        LibSendGrant.Proposal memory p = gv.grantAt(id);
        assertEq(p.proposer, alice);
        assertEq(p.recipient, rec);
        assertEq(p.ethTotal, 15 ether);
        assertEq(p.sendTotal, 1_000_000 ether);
        assertEq(p.deadline, START + 7 days);
        assertEq(p.snapshotTimestamp, START - 1 hours);
        assertEq(p.snapshotTotalPower, 70_000e18);
        assertEq(p.ethCap, 30 ether);
        assertEq(p.milestoneCount, 2);
        assertEq(uint8(p.status), uint8(LibSendGrant.Status.Active));
        assertEq(gv.grantMilestones(id).length, 2);
        assertEq(gv.grantProposalsOf(alice)[0], 0);
        assertEq(gv.grantsTo(rec)[0], 0);
        assertEq(gv.grantStats().feesCollected, FEE);
        assertEq(gv.grantCooldownEnds(alice), START + 1 days);
    }

    function test_FullLifecyclePaysMilestonesAndRefundsTheDeposit() public {
        uint256 id = _propose(_two());
        _approve(id);
        LibSendGrant.Proposal memory p = gv.grantAt(id);
        assertEq(uint8(p.status), uint8(LibSendGrant.Status.Approved));
        assertEq(gv.grantPot().reservedEth, 15 ether);
        assertEq(gv.grantPot().reservedSend, 1_000_000 ether);
        assertEq(p.votesFor, 60_000e18);
        uint256 deadline = p.deadline;

        // milestone 0: the public waits 3 days, the owner 1 day
        GrantViewFacet.GrantNextPayment memory n = gv.grantNextPayment(id);
        assertEq(n.publicReadyAt, deadline + 3 days);
        assertEq(n.ownerReadyAt, deadline + 1 days);
        vm.warp(deadline + 1 days);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneNotReady.selector, deadline + 3 days));
        pay.grantRelease(id);
        pay.grantRelease(id); // owner
        assertEq(bal(rec, ETH), 10 ether);

        // milestone 1 opens 30 days after the vote closed
        vm.warp(deadline + 31 days - 1);
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneNotReady.selector, deadline + 31 days));
        pay.grantRelease(id);
        vm.warp(deadline + 33 days);
        vm.prank(bob);
        pay.grantRelease(id);

        p = gv.grantAt(id);
        assertEq(uint8(p.status), uint8(LibSendGrant.Status.Executed));
        assertEq(bal(rec, ETH), 15 ether);
        assertEq(bal(rec, SEND), 1_000_000 ether);
        assertEq(bal(alice, SEND), 1_000_000 ether - FEE + HALF, "held half refunded on execution");
        GrantViewFacet.GrantPot memory pot = gv.grantPot();
        assertEq(pot.eth, 85 ether);
        assertEq(pot.send, 9_000_000 ether);
        assertEq(pot.reservedEth, 0);
        assertEq(pot.heldDeposits, 0);
        assertEq(gv.grantStats().grantedEth, 15 ether);
        assertEq(gv.grantStats().active, 0);
        assertFalse(gv.grantNextPayment(id).exists);
        // escrow == counters
        assertEq(bal(gv.grantEscrow(), ETH), pot.eth);
        assertEq(bal(gv.grantEscrow(), SEND), pot.send + pot.heldDeposits);
    }

    /// @dev Regression, inverted deposit incentive: a funded grant used to cost
    ///      the full 42,069 while a rejected one cost half.
    function test_ExecutedGrantCostsHalfLikeARejectedOne() public {
        uint256 id = _propose(_one(1 ether, 0, 0));
        _approve(id);
        vm.warp(gv.grantAt(id).deadline + 1 days);
        pay.grantRelease(id);
        assertEq(1_000_000 ether - bal(alice, SEND), HALF);
    }

    function test_VotedDownIsRejectedAndRefunded() public {
        uint256 id = _propose(_two());
        vm.warp(block.timestamp + 1 days);
        _vote(id, bob, false); // 3000 against
        _vote(id, carol, true); // 2000 for
        _vote(id, dave, true); // 1000 for -> 3000 = 3000, not more
        vm.warp(START + 7 days + 1);
        g.grantFinalize(id);
        assertEq(uint8(gv.grantAt(id).status), uint8(LibSendGrant.Status.Rejected));
        assertEq(bal(alice, SEND), 1_000_000 ether - HALF);
        assertEq(gv.grantStats().active, 0);
    }

    /// @dev DEEP-GOV-13: four 30-ETH asks, each within 30% of the 100 ETH
    ///      unreserved when made; after three approvals only 10 ETH is free,
    ///      so the fourth approval becomes a rejection with a refund.
    function test_FinalizeRejectsWhatThePotCannotCover() public {
        address[3] memory others = [makeAddr("eve"), makeAddr("fay"), makeAddr("gus")];
        _propose(_one(30 ether, 0, 0));
        for (uint256 i; i < 3; ++i) {
            vp.mockSetVotingPower(others[i], 10_000e18);
            giveSend(others[i], FEE);
            vm.prank(others[i]);
            g.grantPropose(rec, "same ask", _one(30 ether, 0, 0));
        }
        vm.warp(block.timestamp + 1 days);
        for (uint256 i; i < 4; ++i) {
            _vote(i, bob, true);
            _vote(i, carol, true);
            _vote(i, dave, true);
        }
        vm.warp(START + 7 days + 1);
        for (uint256 i; i < 4; ++i) {
            g.grantFinalize(i);
        }
        assertEq(uint8(gv.grantAt(2).status), uint8(LibSendGrant.Status.Approved));
        assertEq(uint8(gv.grantAt(3).status), uint8(LibSendGrant.Status.Rejected));
        assertEq(gv.grantPot().reservedEth, 90 ether);
        assertEq(bal(others[2], SEND), HALF, "the unfundable proposal is refunded");
        assertEq(gv.grantStats().active, 3);
    }

    // ------------------------------------------------------------------
    // reverts
    // ------------------------------------------------------------------

    function test_ProposeValidation() public {
        vm.startPrank(alice);
        vm.expectRevert(GrantZeroAddress.selector);
        g.grantPropose(address(0), "x", _one(1 ether, 0, 0));
        vm.expectRevert(GrantProposerIsRecipient.selector);
        g.grantPropose(alice, "x", _one(1 ether, 0, 0));
        vm.expectRevert(GrantBadMilestones.selector);
        g.grantPropose(rec, "x", new LibSendGrant.MilestonePlan[](0));
        vm.expectRevert(GrantBadMilestones.selector);
        g.grantPropose(rec, "x", new LibSendGrant.MilestonePlan[](11));
        LibSendGrant.MilestonePlan[] memory desc = _two();
        desc[1].releaseAfter = 0;
        desc[0].releaseAfter = 1 days;
        vm.expectRevert(GrantBadMilestones.selector);
        g.grantPropose(rec, "x", desc);
        vm.expectRevert(GrantBadMilestones.selector);
        g.grantPropose(rec, "x", _one(1 ether, 0, 365 days + 1));
        vm.expectRevert(abi.encodeWithSelector(GrantEmptyMilestone.selector, 0));
        g.grantPropose(rec, "x", _one(0, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneTooSmall.selector, 0, 1, 0.01 ether - 1, 0.01 ether));
        g.grantPropose(rec, "x", _one(0.01 ether - 1, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneTooSmall.selector, 0, 2, 100_000 ether - 1, 100_000 ether));
        g.grantPropose(rec, "x", _one(0, 100_000 ether - 1, 0));
        // every milestone, not only the total (R4 review: dust milestones filled the ring)
        LibSendGrant.MilestonePlan[] memory dust = new LibSendGrant.MilestonePlan[](2);
        dust[0] = LibSendGrant.MilestonePlan(1 ether, 0, 0);
        dust[1] = LibSendGrant.MilestonePlan(1, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneTooSmall.selector, 1, 1, 1, 0.01 ether));
        g.grantPropose(rec, "x", dust);
        vm.expectRevert(abi.encodeWithSelector(GrantAmountTooLarge.selector, 1, 30 ether + 1, 30 ether));
        g.grantPropose(rec, "x", _one(30 ether + 1, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(GrantAmountTooLarge.selector, 2, 3_000_001 ether, 3_000_000 ether));
        g.grantPropose(rec, "x", _one(0, 3_000_001 ether, 0));
        vm.expectRevert(GrantDescriptionTooLong.selector);
        g.grantPropose(rec, string(new bytes(2001)), _one(1 ether, 0, 0));
        vm.stopPrank();

        address nobody = makeAddr("nobody");
        giveSend(nobody, FEE);
        vm.prank(nobody);
        vm.expectRevert(GrantNoStake.selector);
        g.grantPropose(rec, "x", _one(1 ether, 0, 0));

        // exactly at the bounds works
        uint256 id = _propose(_one(30 ether, 3_000_000 ether, 365 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GrantCooldownActive.selector, START + 1 days));
        g.grantPropose(rec, "x", _one(1 ether, 0, 0));
        assertEq(id, 0);
    }

    function test_ProposeNeedsTheFee() public {
        address poor = makeAddr("poor");
        vp.mockSetVotingPower(poor, 1e18);
        giveSend(poor, FEE - 1);
        vm.prank(poor);
        vm.expectRevert();
        g.grantPropose(rec, "x", _one(1 ether, 0, 0));
    }

    function test_AtMostFiftyActive() public {
        giveSend(alice, 60 * FEE);
        for (uint256 i; i < 50; ++i) {
            _propose(_one(0.01 ether, 0, 0));
            vm.warp(block.timestamp + 1 days);
        }
        assertEq(gv.grantStats().active, 50);
        vm.prank(alice);
        vm.expectRevert(GrantTooManyActive.selector);
        g.grantPropose(rec, "x", _one(0.01 ether, 0, 0));
    }

    function test_VoteValidation() public {
        uint256 id = _propose(_two());
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(GrantVotingNotStarted.selector, START + 1 days));
        g.grantVote(id, true);
        vm.warp(START + 1 days);
        vm.prank(alice);
        vm.expectRevert(GrantProposerCannotVote.selector);
        g.grantVote(id, true);
        vm.prank(makeAddr("powerless"));
        vm.expectRevert(GrantNoVotingPower.selector);
        g.grantVote(id, true);
        _vote(id, bob, true);
        vm.prank(bob);
        vm.expectRevert(GrantAlreadyVoted.selector);
        g.grantVote(id, false);
        assertEq(gv.grantVoteOf(id, bob).power, 30_000e18);
        assertEq(gv.grantVotingPowerOf(id, carol), 20_000e18);
        vm.warp(START + 7 days + 1);
        vm.prank(carol);
        vm.expectRevert(GrantVotingEnded.selector);
        g.grantVote(id, true);
        vm.expectRevert(abi.encodeWithSelector(GrantUnknownProposal.selector, 9));
        g.grantVote(9, true);
    }

    function test_FinalizeNeedsQuorumAndThreeVoters() public {
        uint256 id = _propose(_two());
        vm.expectRevert(GrantVotingNotEnded.selector);
        g.grantFinalize(id);
        vm.warp(START + 1 days);
        _vote(id, bob, true);
        _vote(id, carol, true); // 50_000e18, 2 voters
        vm.warp(START + 7 days + 1);
        vm.expectRevert(abi.encodeWithSelector(GrantTooFewVoters.selector, 2));
        g.grantFinalize(id);

        // a fresh proposal with 3 voters but only 30,000e18 votes
        vm.prank(alice);
        uint256 id2 = g.grantPropose(rec, "y", _one(1 ether, 0, 0));
        vm.warp(block.timestamp + 1 days);
        _vote(id2, carol, true);
        _vote(id2, dave, true);
        vm.prank(makeAddr("x"));
        vm.expectRevert(GrantNoVotingPower.selector);
        g.grantVote(id2, true);
        vm.warp(gv.grantAt(id2).deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(GrantQuorumNotMet.selector, 30_000e18, 40_000e18));
        g.grantFinalize(id2);
        (bool quorum,, uint256 needed) = gv.grantOutcome(id2);
        assertFalse(quorum);
        assertEq(needed, 40_000e18);
    }

    /// @dev Regression, sub-quorum proposals lingered: one that missed quorum
    ///      held an active slot until deadline + 30 days.
    function test_StaleProposalLapsesRightAfterTheDeadline() public {
        uint256 id = _propose(_two());
        vm.warp(START + 1 days);
        _vote(id, bob, true);
        vm.expectRevert(GrantVotingNotEnded.selector);
        pay.grantLapseStale(id);
        vm.warp(START + 7 days + 1);
        pay.grantLapseStale(id);
        assertEq(uint8(gv.grantAt(id).status), uint8(LibSendGrant.Status.Lapsed));
        assertEq(gv.grantStats().active, 0);
        assertEq(bal(treasury, SEND), FEE, "abandoned: the held half is forfeited too");
    }

    function test_LapseStaleRefusesAFinalizableProposal() public {
        uint256 id = _propose(_two());
        vm.warp(START + 1 days);
        _vote(id, bob, false);
        _vote(id, carol, false);
        _vote(id, dave, false);
        vm.warp(START + 7 days + 1);
        vm.expectRevert(abi.encodeWithSelector(GrantCanFinalize.selector, id));
        pay.grantLapseStale(id);
    }

    // ------------------------------------------------------------------
    // cancels
    // ------------------------------------------------------------------

    function test_ProposerCancelForfeitsTheHeldHalf() public {
        uint256 id = _propose(_two());
        vm.prank(alice);
        pay.grantCancel(id);
        assertEq(uint8(gv.grantAt(id).status), uint8(LibSendGrant.Status.Cancelled));
        assertEq(bal(treasury, SEND), FEE);
        assertEq(bal(alice, SEND), 1_000_000 ether - FEE);
    }

    /// @dev Regression, owner cancel forfeited the proposer's deposit: the
    ///      owner's moderation now refunds the held half.
    function test_OwnerCancelRefundsTheProposer() public {
        uint256 id = _propose(_two());
        pay.grantCancel(id);
        assertEq(bal(alice, SEND), 1_000_000 ether - HALF);
        assertEq(bal(treasury, SEND), HALF);
        assertEq(gv.grantPot().heldDeposits, 0);
    }

    function test_CancelGuards() public {
        uint256 id = _propose(_two());
        vm.prank(bob);
        vm.expectRevert(GrantNotAuthorized.selector);
        pay.grantCancel(id);
        _approve(id);
        vm.expectRevert(abi.encodeWithSelector(GrantNotActive.selector, id));
        pay.grantCancel(id);
    }

    function test_CancelApprovedGoesThroughTheTimelock() public {
        uint256 id = _propose(_two());
        _approve(id);
        uint256 t = block.timestamp;
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, bob, owner));
        pay.grantProposeCancelApproved(id);
        vm.expectRevert(abi.encodeWithSelector(GrantNoCancelPending.selector, id));
        pay.grantExecuteCancelApproved(id);
        pay.grantProposeCancelApproved(id);
        vm.expectRevert(abi.encodeWithSelector(GrantCancelPending.selector, id, t + 24 hours));
        pay.grantProposeCancelApproved(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(GrantCancelNotReady.selector, t + 24 hours));
        pay.grantExecuteCancelApproved(id);
        vm.warp(t + 24 hours);
        vm.prank(bob); // anyone executes
        pay.grantExecuteCancelApproved(id);
        assertEq(uint8(gv.grantAt(id).status), uint8(LibSendGrant.Status.Cancelled));
        assertEq(gv.grantPot().reservedEth, 0);
        assertEq(bal(alice, SEND), 1_000_000 ether - HALF);
    }

    function test_CancelApprovedAfterAPartialPaymentReleasesTheRest() public {
        uint256 id = _propose(_two());
        _approve(id);
        vm.warp(gv.grantAt(id).deadline + 1 days);
        pay.grantRelease(id);
        pay.grantProposeCancelApproved(id);
        vm.warp(block.timestamp + 24 hours);
        pay.grantExecuteCancelApproved(id);
        assertEq(gv.grantPot().reservedEth, 0);
        assertEq(gv.grantPot().reservedSend, 0);
        assertEq(gv.grantPot().eth, 90 ether);
    }

    function test_CancelApprovedAbortExpiryAndStaleOwner() public {
        uint256 id = _propose(_two());
        _approve(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, bob, owner));
        pay.grantAbortCancelApproved(id);
        pay.grantProposeCancelApproved(id);
        pay.grantAbortCancelApproved(id);
        vm.expectRevert(abi.encodeWithSelector(GrantNoCancelPending.selector, id));
        pay.grantAbortCancelApproved(id);

        // expired after 24 h + 7 days, and may then be re-proposed
        pay.grantProposeCancelApproved(id);
        uint256 ready = block.timestamp + 24 hours;
        vm.warp(ready + 7 days + 1);
        vm.expectRevert(abi.encodeWithSelector(GrantCancelExpired.selector, ready + 7 days));
        pay.grantExecuteCancelApproved(id);
        pay.grantProposeCancelApproved(id);

        // a queued cancel dies with a change of owner (the source's lastOwnershipChangeAt guard)
        address next = makeAddr("nextOwner");
        IERC173(diamond).transferOwnership(next);
        vm.prank(next);
        IERC173TwoStep(diamond).acceptOwnership();
        vm.warp(block.timestamp + 24 hours);
        vm.expectRevert(abi.encodeWithSelector(GrantCancelStale.selector, address(this)));
        pay.grantExecuteCancelApproved(id);
    }

    function test_LapseAfterAMissedPaymentWindow() public {
        uint256 id = _propose(_two());
        _approve(id);
        uint256 deadline = gv.grantAt(id).deadline;
        vm.expectRevert(abi.encodeWithSelector(GrantNotExpired.selector, deadline + 30 days));
        pay.grantLapse(id);
        vm.warp(deadline + 30 days + 1);
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneExpired.selector, deadline + 30 days));
        pay.grantRelease(id);
        vm.prank(bob);
        pay.grantLapse(id);
        assertEq(uint8(gv.grantAt(id).status), uint8(LibSendGrant.Status.Lapsed));
        assertEq(gv.grantPot().reservedEth, 0);
        assertEq(bal(alice, SEND), 1_000_000 ether - HALF);
        vm.expectRevert(abi.encodeWithSelector(GrantNotApproved.selector, id));
        pay.grantRelease(id);
    }

    // ------------------------------------------------------------------
    // rolling cap
    // ------------------------------------------------------------------

    function test_RollingCapLimitsPaymentsInThirtyDays() public {
        // a: 30 ETH (the whole 30% window). b: 20 ETH asked while 70 was free.
        address eve = makeAddr("eve");
        vp.mockSetVotingPower(eve, 10_000e18);
        giveSend(eve, 500_000 ether);
        uint256 a = _propose(_one(30 ether, 0, 0));
        vm.prank(eve);
        uint256 b = g.grantPropose(rec, "b", _one(20 ether, 0, 2 days));
        vm.warp(block.timestamp + 1 days);
        for (uint256 i; i < 2; ++i) {
            _vote(i, bob, true);
            _vote(i, carol, true);
            _vote(i, dave, true);
        }
        vm.warp(START + 7 days + 1);
        g.grantFinalize(a);
        g.grantFinalize(b);
        vm.warp(START + 8 days);
        pay.grantRelease(a);
        assertEq(gv.grantPot().rollingEth, 30 ether);
        vm.warp(START + 11 days); // b's milestone opens (released 2 days after its vote)
        vm.expectRevert(
            abi.encodeWithSelector(GrantRollingCapExceeded.selector, 1, 30 ether, 20 ether, 30 ether)
        );
        pay.grantRelease(b);
        // a's payment ages out of the window after 30 days, inside b's payment window
        vm.warp(START + 8 days + 30 days + 1);
        assertEq(gv.grantPot().rollingEth, 0);
        pay.grantRelease(b);
        assertEq(bal(rec, ETH), 50 ether);
    }

    // ------------------------------------------------------------------
    // the owner cannot sweep the pot
    // ------------------------------------------------------------------

    /// @dev Regression, the owner's unilateral sweep: CommunityGrants let the
    ///      owner pause and send every unreserved wei to any address
    ///      (emergencyRecoverETH) and sweep tokens (sweepFees). Here no such
    ///      selector exists, pausing never blocks payments, and a lapsed or
    ///      cancelled grant's money stays in the pot.
    function test_OwnerCannotSweepThePot() public {
        assertEq(loupe.facetAddress(bytes4(keccak256("grantEmergencyRecoverETH(address)"))), address(0));
        assertEq(loupe.facetAddress(bytes4(keccak256("grantSweepFees()"))), address(0));
        uint256 id = _propose(_two());
        _approve(id);
        admin.adminSetPaused(KEY, true);
        vm.warp(gv.grantAt(id).deadline + 3 days);
        vm.prank(rec);
        pay.grantRelease(id); // payments keep working while paused
        assertEq(bal(rec, ETH), 10 ether);
        vm.warp(gv.grantAt(id).deadline + 61 days);
        pay.grantLapse(id);
        GrantViewFacet.GrantPot memory pot = gv.grantPot();
        assertEq(pot.eth, 90 ether);
        assertEq(pot.send, 10_000_000 ether);
        assertEq(bal(gv.grantEscrow(), ETH), 90 ether);
        assertEq(bal(owner, ETH), 0);
    }

    // ------------------------------------------------------------------
    // pause, init, views
    // ------------------------------------------------------------------

    function test_PauseBlocksEntriesOnly() public {
        uint256 id = _propose(_two());
        admin.adminSetPaused(KEY, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        g.grantFund(0, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        g.grantPropose(rec, "x", _one(1 ether, 0, 0));
        vm.warp(START + 1 days);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        g.grantVote(id, true);
        admin.adminSetPaused(KEY, false);
        _vote(id, bob, true);
        _vote(id, carol, true);
        _vote(id, dave, true);
        admin.adminSetPaused(KEY, true);
        vm.warp(START + 7 days + 1);
        g.grantFinalize(id); // settles while paused
        uint256 id2;
        admin.adminSetPaused(KEY, false);
        vm.prank(alice);
        id2 = g.grantPropose(rec, "y", _one(1 ether, 0, 0));
        admin.adminSetPaused(KEY, true);
        pay.grantCancel(id2); // cancels too
        assertEq(uint8(gv.grantAt(id).status), uint8(LibSendGrant.Status.Approved));
    }

    function test_FundRejectsZero() public {
        vm.expectRevert(GrantZeroAmount.selector);
        g.grantFund(0, 0);
    }

    function test_InitRunsOnce() public {
        GrantInit again = new GrantInit();
        vm.expectRevert(GrantAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(GrantInit.initGrant, ()));
    }

    function test_ConfigAndListViews() public {
        GrantViewFacet.GrantConfig memory c = gv.grantConfig();
        assertEq(c.proposalFee, FEE);
        assertEq(c.votingPeriod, 7 days);
        assertEq(c.votingDelay, 1 days);
        assertEq(c.snapshotLookback, 1 hours);
        assertEq(c.minAbsoluteQuorum, 40_000e18);
        assertEq(c.minQuorumBps, 1000);
        assertEq(c.minUniqueVoters, 3);
        assertEq(c.maxGrantBps, 3000);
        assertEq(c.executionDeadline, 30 days);
        assertEq(c.permissionlessExecutionDelay, 3 days);
        uint256 id = _propose(_two());
        vm.warp(block.timestamp + 1 days);
        vm.prank(alice);
        g.grantPropose(rec, "two", _one(1 ether, 0, 0));
        assertEq(gv.grantCount(), 2);
        assertEq(gv.grantRange(0, 10).length, 2);
        assertEq(gv.grantRange(1, 10)[0].description, "two");
        assertEq(gv.grantRange(5, 10).length, 0);
        pay.grantCancel(id);
        (uint256[] memory active, uint256 next) = gv.grantIdsByStatus(LibSendGrant.Status.Active, 0, 10);
        assertEq(active.length, 1);
        assertEq(active[0], 1);
        assertEq(next, 2);
        (uint256[] memory cancelled,) = gv.grantIdsByStatus(LibSendGrant.Status.Cancelled, 0, 10);
        assertEq(cancelled[0], 0);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev The per-grant cap is 30% of the unreserved pot, and the module's
    ///      counters always equal its escrow balances.
    function testFuzz_CapAndConservation(uint96 extraEth, uint96 askEth, uint96 askSend) public {
        if (extraEth != 0) {
            giveEth(funder, extraEth);
            vm.prank(funder);
            g.grantFund(extraEth, 0);
        }
        uint256 pot = 100 ether + uint256(extraEth);
        uint256 cap = (pot * 3000) / 10_000;
        uint256 ask = bound(askEth, 0.01 ether, cap);
        uint256 sendAsk = bound(askSend, 0, 3_000_000 ether);
        if (sendAsk != 0 && sendAsk < 100_000 ether) sendAsk = 100_000 ether; // the per-milestone SEND minimum
        uint256 id = _propose(_one(ask, sendAsk, 0));
        assertEq(gv.grantAt(id).ethCap, cap);
        _approve(id);
        vm.warp(gv.grantAt(id).deadline + 1 days);
        pay.grantRelease(id);
        GrantViewFacet.GrantPot memory p = gv.grantPot();
        assertEq(p.eth, pot - ask);
        assertEq(bal(rec, ETH), ask);
        assertEq(bal(rec, SEND), sendAsk);
        assertEq(bal(gv.grantEscrow(), ETH), p.eth);
        assertEq(bal(gv.grantEscrow(), SEND), p.send + p.heldDeposits);
    }
}

/// @dev Snapshot behaviour needs voting power with history.
contract FcGrantSnapshotTest is FcGrantBase {
    MockFcVotingHistoryFacet internal vh;

    function setUp() public {
        setUpTc();
        cutVotingHistory();
        vh = MockFcVotingHistoryFacet(diamond);
        vh.mockTcSetPower(alice, 10_000e18);
        vh.mockTcSetPower(bob, 30_000e18);
        vh.mockTcSetPower(carol, 20_000e18);
        vm.warp(START + 2 hours);
        setUpGrant();
    }

    /// @dev Power staked after the snapshot (creation − 1 h) counts 0, and a
    ///      lock that expired since counts 0 (min of snapshot and live).
    function test_FlashStakeAndExpiredLockCountZero() public {
        uint256 id = _propose(_two());
        vh.mockTcSetPower(dave, 500_000e18); // after the snapshot
        vh.mockTcSetPower(carol, 0); // lock expired
        vm.warp(block.timestamp + 1 days);
        vm.prank(dave);
        vm.expectRevert(GrantNoVotingPower.selector);
        g.grantVote(id, true);
        vm.prank(carol);
        vm.expectRevert(GrantNoVotingPower.selector);
        g.grantVote(id, true);
        vh.mockTcSetPower(bob, 5_000e18); // shrank after the snapshot: the smaller counts
        _vote(id, bob, true);
        assertEq(gv.grantVoteOf(id, bob).power, 5_000e18);
    }

    /// @dev The quorum denominator is the total at the vote snapshot, the same
    ///      moment voters' power is read at: power staked after the snapshot
    ///      (which cannot vote) does not raise the bar for everyone else.
    function test_RegressionQuorumUsesTheTotalAtTheSnapshot() public {
        vh.mockTcSetPower(dave, 500_000e18); // after the snapshot, before the proposal
        uint256 id = _propose(_two());
        LibSendGrant.Proposal memory p = gv.grantAt(id);
        assertEq(p.snapshotTotalPower, 60_000e18, "alice + bob + carol at the snapshot");
        assertEq(IVotingPower(diamond).stakeTotalVotingPower(), 560_000e18);
    }
}
