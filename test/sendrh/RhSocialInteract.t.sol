// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhSocialFixture} from "./RhSocialFixture.sol";
import {LibRhAccounts, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_REACT_GIVE, RH_REACT_GET, RH_VOTE_GET} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {
    RH_WALL_POSTED,
    RH_WALL_REACTED,
    RH_WALL_COMMENTED
} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import "../../contracts/sendrh/libraries/LibRhSocial.sol";

/// @dev Reactions, votes and comments, with their points, caps and the community hook.
contract RhSocialInteractTest is RhSocialFixture {
    uint256 internal p; // alice's post

    function setUp() public {
        setUpSocial();
        setUpSpaces();
        p = post(alice);
    }

    // ------------------------------------------------------------------
    // reactions
    // ------------------------------------------------------------------

    function test_ReactTogglesAndCounts() public {
        uint256 before = pts(aliceId);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhReacted(p, bobId, aliceId, false, true, 1);
        (bool on, uint32 count) = react(bob, p, false);
        assertTrue(on);
        assertEq(count, 1);
        (, bool fire, bool rocket) = views.rhSocialMineOn(p, bobId);
        assertTrue(fire);
        assertFalse(rocket);
        assertEq(pts(bobId), 6, "react_give");
        assertEq(pts(aliceId), before + 9, "react_get");
        assertTrue(spent("react:fire", p, bobId));
        assertTrue(spent("reactget", p, bobId));
        assertEq(profile(aliceId).reactionsReceived, 1);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhReacted(p, bobId, aliceId, false, false, 0);
        (on, count) = react(bob, p, false);
        assertFalse(on);
        assertEq(count, 0);
        assertEq(profile(aliceId).reactionsReceived, 0);
        (on, count) = react(bob, p, false);
        assertTrue(on);
        assertEq(pts(bobId), 6, "toggling never pays twice");
        assertEq(pts(aliceId), before + 9);
    }

    function test_ReactGetIsOncePerReactorWhateverTheKind() public {
        uint256 before = pts(aliceId);
        react(bob, p, false);
        react(bob, p, true);
        assertEq(pts(bobId), 12, "react_give per kind");
        assertEq(pts(aliceId), before + 9, "react_get once per (post, reactor)");
        RhPostView memory v = postOf(p);
        assertEq(v.fire, 1);
        assertEq(v.rocket, 1);
        assertEq(profile(aliceId).reactionsReceived, 2);
    }

    function test_ReactingToYourOwnPostCountsButPaysNothing() public {
        uint256 before = pts(aliceId);
        (bool on, uint32 count) = react(alice, p, true);
        assertTrue(on);
        assertEq(count, 1);
        assertEq(pts(aliceId), before);
        assertEq(profile(aliceId).reactionsReceived, 1, "the site counts every reaction on the member's posts");
    }

    function test_ReactNeedsAnActiveAccount() public {
        acct.rhSocialTestSetReadOnly(bobId, uint64(T0 + 1 hours));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, bobId, uint64(T0 + 1 hours)));
        wall.rhSocialReact(p, true);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, 99));
        wall.rhSocialReact(99, true);
    }

    function test_ReactRateLimitIsSixtyPerTenMinutes() public {
        for (uint256 i; i < 30; ++i) {
            react(bob, p, false);
            react(bob, p, true);
        }
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, bobId, RH_RATE_REACT, T0 + 600));
        wall.rhSocialReact(p, true);
        vm.warp(T0 + 600);
        react(bob, p, true);
    }

    function test_ReactGetIsCappedAtTwentyADay() public {
        (address[] memory fans, uint256[] memory ids) = openMany(21);
        uint256 before = pts(aliceId);
        for (uint256 i; i < 21; ++i) react(fans[i], p, false);
        assertEq(pts(aliceId), before + 20 * 9, "react_get: 20 a day (DAILY_CAP)");
        assertEq(acct.rhSocialTestDayCount(aliceId, RH_REACT_GET), 20);
        assertFalse(spent("reactget", p, ids[20]), "a capped award keeps its ref unspent");
        assertEq(postOf(p).fire, 21);
        vm.warp(T0 + 1 days);
        react(fans[20], p, true); // a new UTC day: the 21st fan's react_get pays now
        assertEq(pts(aliceId), before + 21 * 9);
    }

    // ------------------------------------------------------------------
    // votes
    // ------------------------------------------------------------------

    function test_VoteUpDownAndClear() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhVoted(p, bobId, aliceId, 0, 1, 1);
        (int8 v, int64 score) = vote(bob, p, 1);
        assertEq(v, 1);
        assertEq(score, 1);
        (v, score) = vote(carol, p, -1);
        assertEq(score, 0);
        (v, score) = vote(bob, p, -1); // flip
        assertEq(v, -1);
        assertEq(score, -2);
        (v, score) = vote(bob, p, -1); // the same arrow again clears it
        assertEq(v, 0);
        assertEq(score, -1);
        (v, score) = vote(carol, p, 0); // 0 clears too
        assertEq(v, 0);
        assertEq(score, 0);
        assertEq(postOf(p).score, 0);
        (int8 mine,,) = views.rhSocialMineOn(p, bobId);
        assertEq(mine, 0);
    }

    function test_VotePoints() public {
        uint256 before = pts(aliceId);
        vote(bob, p, 1);
        assertEq(pts(bobId), 6, "vote_give");
        assertEq(pts(aliceId), before + 12, "vote_get on an upvote");
        vote(bob, p, -1);
        vote(bob, p, 1);
        assertEq(pts(bobId), 6, "vote_give once per post ever");
        assertEq(pts(aliceId), before + 12, "vote_get once per (post, voter)");
        vote(carol, p, -1);
        assertEq(pts(carolId), 6, "a downvote pays the voter too");
        assertEq(pts(aliceId), before + 12, "and nothing to the author");
        assertTrue(spent("vote", p, carolId));
        assertFalse(spent("voteget", p, carolId));
    }

    function test_AClearWithNoVotePaysVoteGiveAsOnTheSite() public {
        (int8 v, int64 score) = vote(bob, p, 0);
        assertEq(v, 0);
        assertEq(score, 0);
        assertEq(pts(bobId), 6, "the site awards vote_give on every vote call (ref once per post)");
    }

    function test_VoteRules() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialOwnPost.selector, p));
        wall.rhSocialVote(p, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadVote.selector, int8(2)));
        wall.rhSocialVote(p, 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadVote.selector, int8(-2)));
        wall.rhSocialVote(p, -2);
        acct.rhSocialTestSetReadOnly(bobId, uint64(T0 + 1));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, bobId, uint64(T0 + 1)));
        wall.rhSocialVote(p, 1);
    }

    function test_VoteRateLimitIsFiftyPerTenMinutes() public {
        for (uint256 i; i < 50; ++i) vote(bob, p, i % 2 == 0 ? int8(1) : int8(-1));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, bobId, RH_RATE_VOTE, T0 + 600));
        wall.rhSocialVote(p, 1);
    }

    function test_VoteGetIsCappedAtThirtyADay() public {
        (address[] memory fans,) = openMany(31);
        uint256 before = pts(aliceId);
        for (uint256 i; i < 31; ++i) vote(fans[i], p, 1);
        assertEq(postOf(p).score, 31);
        assertEq(pts(aliceId), before + 30 * 12);
        assertEq(acct.rhSocialTestDayCount(aliceId, RH_VOTE_GET), 30);
    }

    // ------------------------------------------------------------------
    // comments
    // ------------------------------------------------------------------

    function test_CommentRecordsAndPays() public {
        bytes32 h = hashOf("nice call");
        address[] memory tokens = new address[](1);
        tokens[0] = newToken();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhCommentCreated(1, p, bobId, aliceId, h, 9, tokens);
        vm.prank(bob);
        uint256 c = wall.rhSocialComment(p, h, 9, tokens);
        assertEq(c, 1);
        RhCommentView memory v = views.rhSocialCommentView(c);
        assertEq(v.post, p);
        assertEq(v.author, bobId);
        assertEq(v.createdAt, T0);
        assertEq(v.len, 9);
        assertEq(v.contentHash, h);
        assertEq(postOf(p).comments, 1);
        assertEq(pts(bobId), 24);
        assertTrue(spent("comment", c, 0));
        uint256 before = pts(aliceId);
        comment(alice, p);
        assertEq(pts(aliceId), before + 24, "on your own post too");
    }

    function test_CommentTextRules() public {
        vm.startPrank(bob);
        vm.expectRevert(RhSocialEmpty.selector);
        wall.rhSocialComment(p, hashOf(""), 0, noTokens);
        vm.expectRevert(abi.encodeWithSelector(RhSocialTooLong.selector, 901, 900));
        wall.rhSocialComment(p, hashOf("x"), 901, noTokens);
        vm.expectRevert(RhSocialNoHash.selector);
        wall.rhSocialComment(p, 0, 1, noTokens);
        wall.rhSocialComment(p, hashOf("x"), 900, noTokens);
        address[] memory four = new address[](4);
        vm.expectRevert(abi.encodeWithSelector(RhSocialTooManyTokens.selector, 4, 3));
        wall.rhSocialComment(p, hashOf("x"), 1, four);
        vm.stopPrank();
    }

    function test_CommentRateLimitIsTwentyFivePerTenMinutes() public {
        for (uint256 i; i < 25; ++i) comment(bob, p);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, bobId, RH_RATE_COMMENT, T0 + 600));
        wall.rhSocialComment(p, hashOf("x"), 1, noTokens);
        assertEq(pts(bobId), 20 * 24, "comment: 20 a day (DAILY_CAP)");
    }

    function test_CommentsPageOldestFirst() public {
        for (uint256 i; i < 5; ++i) comment(i % 2 == 0 ? bob : carol, p);
        (RhCommentView[] memory page, uint256 total) = views.rhSocialCommentsOf(p, 0, 3);
        assertEq(total, 5);
        assertEq(page.length, 3);
        assertEq(page[0].id, 1);
        assertEq(page[2].id, 3);
        (page,) = views.rhSocialCommentsOf(p, 3, 100);
        assertEq(page.length, 2);
        assertEq(page[1].id, 5);
        assertEq(page[1].author, bobId);
        (page,) = views.rhSocialCommentsOf(p, 9, 100);
        assertEq(page.length, 0);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoComment.selector, 6));
        views.rhSocialCommentView(6);
    }

    // ------------------------------------------------------------------
    // the community hook
    // ------------------------------------------------------------------

    function test_CommunityWallActivityReachesTheHook() public {
        cutHook();
        uint256 id = postIn(bob, community);
        _hook(1, community, RH_WALL_POSTED, id, 0, bobId, bobId);
        react(carol, id, true);
        _hook(2, community, RH_WALL_REACTED, id, RH_REACT_ROCKET, carolId, bobId);
        react(carol, id, true); // taking a reaction back is not activity
        _hook(2, community, RH_WALL_REACTED, id, RH_REACT_ROCKET, carolId, bobId);
        react(bob, id, false); // on your own post it still is (server.js:17752)
        _hook(3, community, RH_WALL_REACTED, id, RH_REACT_FIRE, bobId, bobId);
        uint256 c = comment(carol, id);
        _hook(4, community, RH_WALL_COMMENTED, id, c, carolId, bobId);
        vote(carol, id, 1); // votes build nothing for a community on the site
        _hook(4, community, RH_WALL_COMMENTED, id, c, carolId, bobId);
    }

    function test_HoldersOnlyWallActivityReachesTheHookToo() public {
        cutHook();
        uint256 id = postIn(alice, holders);
        _hook(1, holders, RH_WALL_POSTED, id, 0, aliceId, aliceId);
        react(alice, id, true);
        _hook(2, holders, RH_WALL_REACTED, id, RH_REACT_ROCKET, aliceId, aliceId);
    }

    function test_OtherWallsNeverCallTheHook() public {
        cutHook();
        post(bob);
        uint256 id = postIn(bob, squad);
        react(alice, id, true);
        comment(alice, id);
        react(bob, p, true);
        (uint256 calls,,,,,,) = spaces.rhSocialTestHook();
        assertEq(calls, 0);
    }

    function test_WithoutTheHookCommunityPostsStillWork() public {
        uint256 id = postIn(bob, community);
        react(carol, id, true);
        comment(carol, id);
        (uint256 calls,,,,,,) = spaces.rhSocialTestHook();
        assertEq(calls, 0);
    }

    function _hook(uint256 calls, uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author)
        private
        view
    {
        (uint256 n, uint256 sp, uint8 a, uint256 pid, uint256 it, uint256 ac, uint256 au) = spaces.rhSocialTestHook();
        assertEq(n, calls, "hook calls");
        assertEq(sp, space);
        assertEq(a, action);
        assertEq(pid, postId);
        assertEq(it, item);
        assertEq(ac, actor);
        assertEq(au, author);
    }

    // ------------------------------------------------------------------
    // the boost stack and the social day budget come from rhPoints
    // ------------------------------------------------------------------

    function test_ALiveCommunityMultipliesWallPoints() public {
        acct.rhSocialTestLiveCommunity(bobId, true);
        react(bob, p, true);
        assertEq(pts(bobId), 60, "react_give 6 at the community's 10x");
        vote(bob, p, 1);
        assertEq(pts(bobId), 120);
    }

    function test_ACappedReactGiveStillTogglesTheReaction() public {
        // react_give is capped at 40 a day: the 41st reaction counts on the post but pays nothing
        uint256[] memory ids = new uint256[](41);
        for (uint256 i; i < 41; ++i) {
            if (i % 20 == 0) vm.warp(block.timestamp + 600); // under the 12 / 10 min post bucket
            ids[i] = post(i % 2 == 0 ? alice : carol);
        }
        for (uint256 i; i < 41; ++i) react(bob, ids[i], true); // 41 of the 60 / 10 min react bucket
        assertEq(pts(bobId), 40 * 6);
        assertEq(acct.rhSocialTestDayCount(bobId, RH_REACT_GIVE), 40);
        assertEq(postOf(ids[40]).rocket, 1);
        assertEq(acct.rhSocialTestDayCount(aliceId, RH_REACT_GET), 20, "alice's 21st is capped too");
        assertEq(acct.rhSocialTestDayCount(carolId, RH_REACT_GET), 20);
    }
}
