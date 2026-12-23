// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhReadOnly, LibRhAccounts} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_HOP_ON} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {RhCallsHopFacet} from "../../contracts/sendrh/RhCallsHopFacet.sol";
import {RhCallsReactFacet} from "../../contracts/sendrh/RhCallsReactFacet.sol";
import {RhCallsFixture, RhCallsMockSquadsFacet} from "./RhCallsFixture.sol";

/// @dev "Send It!" (C7), the Sender's hold bonus, reactions (C9) and comments (C10).
contract RhCallsHopsTest is RhCallsFixture {
    bytes32 internal constant TEXT = keccak256("salt|to the moon");
    uint256 internal daveId;
    uint256 internal P0;

    function setUp() public {
        setUpCalls();
        _warmUp(pair);
        daveId = acct.rhCallsTestOpen(dave);
        P0 = _spot(pair);
        _call(alice); // call 1, T0 + 60 min
    }

    // ------------------------------------------------------------------
    // Send It
    // ------------------------------------------------------------------

    function test_AFundedSendItIsPayingAndEarnsHopOn() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopped(1, bobId, aliceId, true, true, 30);
        assertTrue(_hop(bob, 1));
        assertEq(_points(bobId), 30, "hop_on 30 x size 1");
        assertTrue(acct.rhCallsTestRefSpent(LibRhCalls.ref(LibRhCalls.TAG_HOP, bobId, 1)));
        assertEq(acct.rhCallsTestDayCount(bobId, RH_HOP_ON), 1);
        RhHopView memory h = views.rhHopInfo(1, bobId);
        assertTrue(h.exists);
        assertTrue(h.paying);
        assertTrue(h.funded);
        assertFalse(h.entryFixed);
        assertEq(h.createdAt, T0 + 1 hours);
        assertEq(h.pointsPaid, 30);
        assertEq(views.rhHopCount(1), 1);
        assertEq(views.rhHoppers(1, 0, 10)[0], bobId);
        assertEq(views.rhHopPayingCall(bobId, address(meme)), 1);
        assertEq(views.rhCallInfo(1).senders, 1);
    }

    function test_ASendItWithNothingInTheTokenEarnsNothing() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopped(1, carolId, aliceId, true, false, 0);
        assertTrue(_hop(carol, 1));
        assertEq(_points(carolId), 0);
        RhHopView memory h = views.rhHopInfo(1, carolId);
        assertTrue(h.paying, "it is still carol's position on the token");
        assertFalse(h.funded);
        // any linked wallet funds it, with a holding worth the funded minimum (dust is not a position)
        address second = makeAddr("dave-second");
        acct.rhCallsTestLink(daveId, second);
        meme.transfer(second, 1000 ether); // 0.001 WETH at 1e-6 WETH a MEME
        assertTrue(_hop(dave, 1));
        assertTrue(views.rhHopInfo(1, daveId).funded);
        assertEq(_points(daveId), 30);
    }

    function test_OnlyTheFirstSendItOnATokenPays() public {
        _hop(bob, 1);
        uint256 two = _call(carol); // another call on the same token
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopped(two, bobId, carolId, false, false, 0);
        assertFalse(_hop(bob, two));
        assertEq(_points(bobId), 30, "one paying position per token");
        RhHopView memory h = views.rhHopInfo(two, bobId);
        assertTrue(h.exists);
        assertFalse(h.paying);
        assertEq(views.rhHopPayingCall(bobId, address(meme)), 1);
        assertEq(views.rhHopCount(two), 1, "it still counts socially");
    }

    function test_ARepeatIsANoOpAndTheRefusals() public {
        _hop(bob, 1);
        assertTrue(_hop(bob, 1));
        assertEq(views.rhHopCount(1), 1);
        assertEq(_points(bobId), 30);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCallsOwnCall.selector, 1));
        hops.rhHop(1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhCallsUnknownCall.selector, 9));
        hops.rhHop(9);
        uint64 until = uint64(block.timestamp + 1 days);
        acct.rhCallsTestSetReadOnly(carolId, until);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, carolId, until));
        hops.rhHop(1);
    }

    function test_TheSendersHoldBonusRunsFromTheirOwnEntry() public {
        _hop(bob, 1);
        _hop(carol, 1); // unfunded
        _tick(); // closes both entry windows
        for (uint256 i; i < 3; ++i) {
            _scale(2, 1);
            _tick();
        }
        _ticks(10);
        hops.rhSettleHop(1, carolId);
        assertEq(views.rhHopInfo(1, carolId).holdPaid, 0, "a tap with no position earns no hold");
        assertEq(_points(carolId), 0);
        vm.prank(stranger);
        uint256 steps = hops.rhSettleHop(1, bobId);
        assertEq(steps, 13);
        RhHopView memory h = views.rhHopInfo(1, bobId);
        assertTrue(h.entryFixed);
        assertEq(h.entry, P0, "the 15 minutes after the Send It, all at the old price");
        assertGt(h.holdPaid, 100);
        assertEq(h.pendingSteps, 0);
        _checkHopHold(1, bobId);
        assertEq(_points(bobId), 30 + h.holdPaid);
        assertEq(h.pointsPaid, 30 + h.holdPaid);
        assertEq(hops.rhSettleHop(1, bobId), 0, "idempotent");
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSender.selector, 1, daveId));
        hops.rhSettleHop(1, daveId);
    }

    function test_ASendersHoldIsCappedAtAQuarterOfACall() public {
        acct.rhCallsTestSetArcadeBoost(bobId, 100_000, uint64(T0 + 365 days)); // 1,000x
        _hop(bob, 1);
        assertEq(_points(bobId), 300, "hop_on stops at 10x its base");
        _tick();
        for (uint256 i; i < 3; ++i) {
            _scale(2, 1);
            _tick();
        }
        for (uint256 round; round < 8; ++round) {
            _ticks(8);
            hops.rhSettleHop(1, bobId);
        }
        assertEq(views.rhHopInfo(1, bobId).pointsPaid, 184_407, "HOP_POINTS_CAP");
        assertEq(_points(bobId), 184_407);
    }

    function test_SquadCallsAreForMembersAndPayTheSquad() public {
        cutSquads();
        RhCallsMockSquadsFacet sq = RhCallsMockSquadsFacet(diamond);
        sq.rhCallsTestSetMember(7, aliceId, true);
        vm.prank(alice);
        uint256 id = calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSquadMember.selector, 7, bobId));
        hops.rhHop(id);
        sq.rhCallsTestSetMember(7, bobId, true);
        (uint256 before,) = sq.rhCallsTestSquadXp(7);
        assertTrue(_hop(bob, id));
        (uint256 afterXp,) = sq.rhCallsTestSquadXp(7);
        assertEq(afterXp - before, 30, "the Send It award goes to the squad");
        assertEq(_points(bobId), 0);
    }

    // ------------------------------------------------------------------
    // reactions (C9)
    // ------------------------------------------------------------------

    function test_ReactionsToggleAndPayOncePerReactor() public {
        _hop(bob, 1);
        uint256 bobBefore = _points(bobId);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopReacted(1, bobId, carolId, 1, true);
        assertTrue(_react(carol, 1, bobId, LibRhCalls.REACT_FIRE));
        assertEq(_points(carolId), 6, "react_give");
        assertEq(_points(bobId), bobBefore + 9, "react_get");
        (uint256 fire, uint256 rocket, uint8 mine) = views.rhHopReactions(1, bobId, carolId);
        assertEq(fire, 1);
        assertEq(rocket, 0);
        assertEq(mine, 1);
        assertEq(views.rhHopInfo(1, bobId).fire, 1);

        assertFalse(_react(carol, 1, bobId, LibRhCalls.REACT_FIRE), "toggled off");
        (fire,, mine) = views.rhHopReactions(1, bobId, carolId);
        assertEq(fire, 0);
        assertEq(mine, 0);
        assertTrue(_react(carol, 1, bobId, LibRhCalls.REACT_FIRE));
        assertEq(_points(carolId), 6, "a toggle war pays nothing more");
        assertTrue(_react(carol, 1, bobId, LibRhCalls.REACT_ROCKET));
        assertEq(_points(carolId), 12, "react_give once per kind");
        assertEq(_points(bobId), bobBefore + 9, "react_get once per reactor");
        (fire, rocket, mine) = views.rhHopReactions(1, bobId, carolId);
        assertEq(fire, 1);
        assertEq(rocket, 1);
        assertEq(mine, 3);

        assertTrue(_react(bob, 1, bobId, LibRhCalls.REACT_FIRE));
        assertEq(_points(bobId), bobBefore + 9, "nothing for reacting to your own Sent It");
        (fire,,) = views.rhHopReactions(1, bobId, bobId);
        assertEq(fire, 2);
    }

    function test_ReactionRefusals() public {
        _hop(bob, 1);
        vm.startPrank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhCallsBadReaction.selector, 0));
        reacts.rhHopReact(1, bobId, 0);
        vm.expectRevert(abi.encodeWithSelector(RhCallsBadReaction.selector, 3));
        reacts.rhHopReact(1, bobId, 3);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSender.selector, 1, aliceId));
        reacts.rhHopReact(1, aliceId, 1);
        vm.expectRevert(abi.encodeWithSelector(RhCallsUnknownCall.selector, 2));
        reacts.rhHopReact(2, bobId, 1);
        vm.stopPrank();
    }

    function test_ASenderOutsideTheSquadGetsNoReactionPoints() public {
        cutSquads();
        RhCallsMockSquadsFacet sq = RhCallsMockSquadsFacet(diamond);
        sq.rhCallsTestSetMember(7, aliceId, true);
        sq.rhCallsTestSetMember(7, bobId, true);
        sq.rhCallsTestSetMember(7, carolId, true);
        vm.prank(alice);
        uint256 id = calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        _hop(bob, id);
        sq.rhCallsTestSetMember(7, bobId, false); // bob left the squad
        _react(carol, id, bobId, LibRhCalls.REACT_FIRE);
        assertEq(_points(carolId), 6);
        assertEq(_points(bobId), 0, "the squad is closed to him now");
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSquadMember.selector, 7, daveId));
        reacts.rhHopReact(id, bobId, 1);
    }

    function test_ReactionsShareThePostBucket() public {
        _hop(bob, 1);
        vm.startPrank(carol);
        for (uint256 i; i < 60; ++i) reacts.rhHopReact(1, bobId, 1);
        uint256 window = 10 minutes;
        uint256 retryAt = (block.timestamp / window + 1) * window;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, carolId, bytes32("react"), retryAt));
        reacts.rhHopReact(1, bobId, 1);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // comments (C10)
    // ------------------------------------------------------------------

    function test_CommentsKeepTheHashAndPay24() public {
        _hop(bob, 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopCommented(1, 1, bobId, carolId, TEXT);
        vm.prank(carol);
        assertEq(reacts.rhHopComment(1, bobId, TEXT, 15), 1);
        assertEq(_points(carolId), 24);
        RhHopCommentView memory c = views.rhHopCommentInfo(1);
        assertEq(c.id, 1);
        assertEq(c.callId, 1);
        assertEq(c.hopper, bobId);
        assertEq(c.author, carolId);
        assertEq(c.createdAt, block.timestamp);
        assertEq(c.textHash, TEXT);
        assertEq(c.len, 15);
        assertEq(views.rhHopCommentCount(1, bobId), 1);
        assertEq(views.rhHopComments(1, bobId, 0, 100)[0], 1);
        assertEq(views.rhHopInfo(1, bobId).comments, 1);
        assertEq(views.rhCallsConfig().commentCount, 1);
        assertEq(views.rhHopCommentInfo(2).id, 0);

        vm.startPrank(carol);
        vm.expectRevert(RhCallsEmptyText.selector);
        reacts.rhHopComment(1, bobId, bytes32(0), 15);
        vm.expectRevert(RhCallsEmptyText.selector);
        reacts.rhHopComment(1, bobId, TEXT, 0);
        vm.expectRevert(abi.encodeWithSelector(RhCallsTextTooLong.selector, 1201, 1200));
        reacts.rhHopComment(1, bobId, TEXT, 1201);
        vm.expectRevert(abi.encodeWithSelector(RhCallsNotSender.selector, 1, carolId));
        reacts.rhHopComment(1, carolId, TEXT, 15);
        // 25 per 10 minutes, shared with post comments
        for (uint256 i; i < 24; ++i) reacts.rhHopComment(1, bobId, TEXT, 15);
        vm.expectRevert();
        reacts.rhHopComment(1, bobId, TEXT, 15);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // the relay
    // ------------------------------------------------------------------

    function test_TheOperatorRelaysSendItReactionsAndComments() public {
        vm.startPrank(operator);
        acct.rhCallsTestRelay(bobId, abi.encodeCall(RhCallsHopFacet.rhHop, (1)));
        acct.rhCallsTestRelay(carolId, abi.encodeCall(RhCallsReactFacet.rhHopReact, (1, bobId, 2)));
        acct.rhCallsTestRelay(carolId, abi.encodeCall(RhCallsReactFacet.rhHopComment, (1, bobId, TEXT, 15)));
        vm.stopPrank();
        assertTrue(views.rhHopInfo(1, bobId).funded, "bob's wallets, not the operator's");
        (, uint256 rocket, uint8 mine) = views.rhHopReactions(1, bobId, carolId);
        assertEq(rocket, 1);
        assertEq(mine, 2);
        assertEq(views.rhHopCommentInfo(1).author, carolId);
        assertEq(_points(carolId), 6 + 24);
    }

    // ------------------------------------------------------------------

    function _react(address who, uint256 id, uint256 hopper, uint8 kind) internal returns (bool) {
        vm.prank(who);
        return reacts.rhHopReact(id, hopper, kind);
    }

    /// @dev Replays the site's hold integral for a Sender (no crew).
    function _checkHopHold(uint256 id, uint256 account) internal view {
        RhHopView memory h = views.rhHopInfo(id, account);
        RhCallsConfigView memory c = views.rhCallsConfig();
        RhPairView memory info = views.rhPairInfo(address(pair));
        uint256 from;
        for (uint256 s = info.oldestSeq; s < info.count; ++s) {
            if (views.rhObservation(address(pair), s).timestamp == h.entryAt) from = s + 1;
        }
        uint256 holdX;
        uint256 paid;
        for (uint256 s = from; s < info.count; ++s) {
            RhObservationView memory o = views.rhObservation(address(pair), s);
            if (!o.creditable || o.poolValue < c.minLiquidity) continue;
            holdX = refAccrue(holdX, o.credited, h.entry, o.poolValue / c.depthPerX, o.interval);
            uint256 owed = refOwed(holdX, 100);
            if (owed >= paid + 20) paid = owed;
        }
        assertEq(h.holdX, holdX);
        assertEq(h.holdPaid, paid);
    }
}
