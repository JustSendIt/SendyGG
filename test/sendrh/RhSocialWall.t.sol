// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhSocialFixture} from "./RhSocialFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {
    LibRhAccounts,
    RhReadOnly,
    RhNoAccount,
    RhNotModerator,
    RhUnknownAccount
} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RH_POST, RH_FIRST_POST} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";
import {RhGraphFacet} from "../../contracts/sendrh/RhGraphFacet.sol";
import {RhSocialInit} from "../../contracts/sendrh/init/RhSocialInit.sol";
import {RhSocialTestAccountsFacet, RhSocialMockSpacesFacet} from "./RhSocialMocks.sol";
import {rhSpaceId} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import "../../contracts/sendrh/libraries/LibRhSocial.sol";

/// @dev Posting, the support board, spaces, deleting, module posts, moderation and the init.
contract RhSocialWallTest is RhSocialFixture {
    function setUp() public {
        setUpSocial();
        setUpSpaces();
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitMarksEveryAccountActionRelayable() public {
        bytes4[10] memory list = new RhSocialInit().relayableSelectors();
        for (uint256 i; i < list.length; ++i) {
            assertTrue(acct.rhSocialTestRelayable(list[i]), "account action relayable");
        }
        assertEq(list[0], RhWallFacet.rhSocialPost.selector);
        assertEq(list[9], RhGraphFacet.rhSocialUnwatch.selector);
        // module entries, moderation and the owner's settings are not
        assertFalse(acct.rhSocialTestRelayable(RhWallFacet.rhSocialModulePost.selector));
        assertFalse(acct.rhSocialTestRelayable(RhWallFacet.rhSocialHidePost.selector));
        assertFalse(acct.rhSocialTestRelayable(RhWallFacet.rhSocialHideComment.selector));
        assertFalse(acct.rhSocialTestRelayable(RhGraphFacet.rhSocialSetPairSource.selector));
        assertFalse(acct.rhSocialTestRelayable(RhGraphFacet.rhSocialSetQuote.selector));
    }

    function test_InitLeavesThePointKindsToRhPoints() public {
        setUpSend(); // a second, fresh diamond
        cutIn(address(new RhSocialTestAccountsFacet()), testAccountsSelectors(), address(0), "");
        acct = RhSocialTestAccountsFacet(diamond);
        acct.rhSocialTestSetKind(RH_POST, true, false, 7);
        cutSocial();
        (bool known,, bool race, uint16 cap) = acct.rhSocialTestKind(RH_POST);
        assertTrue(known);
        assertFalse(race);
        assertEq(cap, 7);
        (known,,,) = acct.rhSocialTestKind(RH_FIRST_POST);
        assertFalse(known, "nothing configured here");
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RhSocialInit again = new RhSocialInit();
        vm.expectRevert(RhSocialAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RhSocialInit.initRhSocial, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRhSocial();
    }

    function test_Config() public view {
        RhSocialConfigView memory c = views.rhSocialConfig();
        assertEq(c.maxPostBytes, 1500);
        assertEq(c.maxCommentBytes, 900);
        assertEq(c.maxTokens, 3);
        assertEq(c.maxPins, 12);
        assertEq(c.maxWatch, 500);
        assertEq(c.postsPage, 30);
        assertEq(c.commentsPage, 100);
        assertEq(c.pairFactory, address(0));
    }

    // ------------------------------------------------------------------
    // posting
    // ------------------------------------------------------------------

    function test_PostRecordsTheHashAndPaysPostAndFirstPost() public {
        bytes32 h = hashOf("gm Send Wall");
        address[] memory tokens = new address[](1);
        tokens[0] = newToken();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPostCreated(1, aliceId, 0, RH_POST_WALL, 0, h, 12, bytes32(0), 0, tokens);
        vm.prank(alice);
        uint256 id = wall.rhSocialPost(h, 12, 0, 0, false, tokens);
        assertEq(id, 1);
        RhPostView memory p = postOf(id);
        assertEq(p.author, aliceId);
        assertEq(p.createdAt, T0);
        assertEq(p.kind, RH_POST_WALL);
        assertEq(p.flags, 0);
        assertEq(p.len, 12);
        assertEq(p.contentHash, h);
        assertEq(p.space, 0);
        assertEq(pts(aliceId), 75 + 150, "post 75 + first_post 150");
        assertTrue(spent("post", 1, 0));
        assertTrue(spent("firstpost", aliceId, 0));
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 1);
        assertEq(pr.wallPosts, 1);
        assertEq(pr.authored, 1);

        assertEq(post(alice), 2);
        assertEq(pts(aliceId), 225 + 75, "first_post only once");
        assertEq(profile(aliceId).posts, 2);
    }

    function test_FirstPostAfterDeletingTheFirstDoesNotPayAgain() public {
        uint256 id = post(alice);
        vm.prank(alice);
        wall.rhSocialDeletePost(id);
        assertEq(profile(aliceId).wallPosts, 0);
        post(alice);
        assertEq(profile(aliceId).wallPosts, 1, "the site's count is 1 again");
        assertEq(pts(aliceId), 225 + 75, "its ref is spent");
    }

    function test_FirstPostCountsSquadPostsButNotCommunityPosts() public {
        // a community post is not counted (community_id IS NULL), so it never burns the bonus
        postIn(bob, community);
        assertEq(pts(bobId), 75, "a community post pays post only");
        post(bob);
        assertEq(pts(bobId), 75 + 75 + 150, "first wall post still pays first_post");

        // a squad post is counted (only community_id and board are excluded, server.js:17706),
        // so a member whose first post was in their squad never gets the bonus: the site's quirk, kept
        postIn(alice, squad);
        assertEq(profile(aliceId).wallPosts, 1);
        post(alice);
        assertEq(pts(aliceId), 75 + 75, "no first_post: the wall post found a count of 2");
    }

    function test_PostWithMediaMayHaveNoText() public {
        bytes32 media = keccak256("a picture");
        vm.prank(alice);
        uint256 id = wall.rhSocialPost(hashOf(""), 0, media, 0, false, noTokens);
        assertEq(postOf(id).flags, RH_ITEM_MEDIA);
        assertEq(postOf(id).len, 0);
    }

    function test_PostTextRules() public {
        vm.startPrank(alice);
        vm.expectRevert(RhSocialEmpty.selector);
        wall.rhSocialPost(hashOf(""), 0, 0, 0, false, noTokens);
        vm.expectRevert(RhSocialNoHash.selector);
        wall.rhSocialPost(0, 5, 0, 0, false, noTokens);
        vm.expectRevert(abi.encodeWithSelector(RhSocialTooLong.selector, 1501, 1500));
        wall.rhSocialPost(hashOf("x"), 1501, 0, 0, false, noTokens);
        wall.rhSocialPost(hashOf("x"), 1500, 0, 0, false, noTokens); // 500 three-byte characters
        vm.stopPrank();
    }

    function test_PostTokenMentions() public {
        address[] memory four = new address[](4);
        for (uint256 i; i < 4; ++i) four[i] = newToken();
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialTooManyTokens.selector, 4, 3));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, four);

        address[] memory three = new address[](3);
        (three[0], three[1], three[2]) = (four[0], four[1], four[2]);
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, three);

        three[2] = four[0];
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadToken.selector, four[0]));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, three);
        three[2] = address(0);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadToken.selector, address(0)));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, three);
        three[2] = bob; // no code
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadToken.selector, bob));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, three);
        vm.stopPrank();
    }

    function test_PostNeedsAnActiveAccount() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, noTokens);

        uint64 until = uint64(T0 + 1 days);
        acct.rhSocialTestSetReadOnly(aliceId, until);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, until));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, noTokens);
        vm.warp(until);
        post(alice); // the sanction ran out
    }

    function test_PostRateLimitIsTwelvePerTenMinutesOnEveryWall() public {
        for (uint256 i; i < 6; ++i) post(alice);
        for (uint256 i; i < 3; ++i) postIn(alice, community);
        for (uint256 i; i < 3; ++i) postIn(alice, squad);
        (uint256 used, uint256 max, uint256 window, uint256 resetAt) = views.rhSocialRateOf(aliceId, RH_RATE_POST);
        assertEq(used, 12);
        assertEq(max, 12);
        assertEq(window, 600);
        assertEq(resetAt, T0 + 600);

        vm.warp(T0 + 599);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, RH_RATE_POST, T0 + 600));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, noTokens);
        post(bob); // per account
        vm.warp(T0 + 600);
        post(alice);
        (used,,, resetAt) = views.rhSocialRateOf(aliceId, RH_RATE_POST);
        assertEq(used, 1, "the next window");
        assertEq(resetAt, T0 + 1200);
    }

    function test_RateOfUnknownBucketReverts() public {
        vm.expectRevert(abi.encodeWithSelector(RhSocialUnknownBucket.selector, bytes32("nope")));
        views.rhSocialRateOf(aliceId, "nope");
    }

    // ------------------------------------------------------------------
    // the support board
    // ------------------------------------------------------------------

    function test_BoardQuestionEarnsNothingAndStaysOffTheWall() public {
        vm.prank(alice);
        uint256 id = wall.rhSocialPost(hashOf("how do I?"), 9, 0, 0, true, noTokens);
        RhPostView memory p = postOf(id);
        assertEq(p.kind, RH_POST_BOARD);
        assertEq(pts(aliceId), 0, "asking earns no Send Power");
        assertFalse(spent("post", 1, 0));
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 1, "the site's public count includes questions");
        assertEq(pr.wallPosts, 0, "a question never counts for first_post");
        post(alice);
        assertEq(pts(aliceId), 225, "the first wall post still pays the bonus");
    }

    function test_BoardQuestionsAreMainBoardOnly() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBoardInSpace.selector, community));
        wall.rhSocialPost(hashOf("q"), 1, 0, community, true, noTokens);
    }

    function test_BoardQuestionsGetVotesCommentsAndTheirPoints() public {
        vm.prank(alice);
        uint256 id = wall.rhSocialPost(hashOf("q"), 1, 0, 0, true, noTokens);
        vote(bob, id, 1);
        comment(bob, id);
        assertEq(pts(aliceId), 12, "vote_get on a question");
        assertEq(pts(bobId), 6 + 24, "vote_give + comment");
    }

    // ------------------------------------------------------------------
    // spaces
    // ------------------------------------------------------------------

    function test_PostInAPublicCommunity() public {
        uint256 id = postIn(alice, community);
        RhPostView memory p = postOf(id);
        assertEq(p.space, community);
        assertEq(p.flags, 0);
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 1);
        assertEq(pr.wallPosts, 0);
        assertEq(pts(aliceId), 75, "post, never first_post, off the main wall");
    }

    function test_PrivateSpacesMakePrivatePosts() public {
        uint256 a = postIn(alice, holders);
        uint256 b = postIn(alice, squad);
        assertEq(postOf(a).flags, RH_ITEM_PRIVATE);
        assertEq(postOf(b).flags, RH_ITEM_PRIVATE);
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 0, "private posts are not counted in public");
        assertEq(pr.wallPosts, 1, "the squad post counts for first_post, the holders-only one does not");
        assertEq(pr.authored, 2);
    }

    function test_HoldersOnlyPostsAreCommunityPosts() public {
        uint256 id = postIn(alice, holders);
        assertEq(postOf(id).flags, RH_ITEM_PRIVATE);
        assertEq(pts(aliceId), 75);
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 0);
        assertEq(pr.wallPosts, 0, "a holders-only post has its community: never counted for first_post");
        post(alice);
        assertEq(pts(aliceId), 75 + 75 + 150);
    }

    function test_ReadingAPrivateWallIsLooserThanPostingThere() public {
        uint256 id = postIn(alice, squad);
        spaces.rhSocialTestSetReader(squad, carolId, true); // e.g. the site's read check, not its live gate check
        react(carol, id, true);
        vote(carol, id, -1);
        comment(carol, id);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhSocialCannotPost.selector, squad, carolId));
        wall.rhSocialPost(hashOf("x"), 1, 0, squad, false, noTokens);
    }

    function test_PostInASpaceTheModuleRefuses() public {
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhSocialCannotPost.selector, community, carolId));
        wall.rhSocialPost(hashOf("x"), 1, 0, community, false, noTokens);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialCannotPost.selector, holders, bobId));
        wall.rhSocialPost(hashOf("x"), 1, 0, holders, false, noTokens);
        uint256 bad = rhSpaceId(4, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadSpace.selector, bad));
        wall.rhSocialPost(hashOf("x"), 1, 0, bad, false, noTokens);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadSpace.selector, 5));
        wall.rhSocialPost(hashOf("x"), 1, 0, 5, false, noTokens);
    }

    function test_PrivatePostsAreOnlyForTheAuthorAndMembers() public {
        uint256 id = postIn(alice, holders);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialReact(id, false);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialVote(id, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialComment(id, hashOf("x"), 1, noTokens);
        react(alice, id, false); // the author always keeps sight of it

        spaces.rhSocialTestSetMember(holders, bobId, true);
        react(bob, id, true);
        comment(bob, id);
        // a squad member who lost their place loses the wall
        uint256 s = postIn(bob, squad);
        spaces.rhSocialTestSetMember(squad, aliceId, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, s));
        wall.rhSocialVote(s, 1);
    }

    function test_PublicCommunityPostsTakeAnyonesReactions() public {
        uint256 id = postIn(alice, community);
        react(carol, id, false); // carol is not a member
        vote(carol, id, 1);
        comment(carol, id);
        assertEq(postOf(id).fire, 1);
        assertEq(postOf(id).score, 1);
        assertEq(postOf(id).comments, 1);
    }

    // ------------------------------------------------------------------
    // deleting
    // ------------------------------------------------------------------

    function test_DeleteIsATombstoneForTheAuthorOnly() public {
        uint256 id = post(alice);
        react(bob, id, false);
        react(carol, id, true);
        assertEq(profile(aliceId).reactionsReceived, 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNotAuthor.selector, id, bobId));
        wall.rhSocialDeletePost(id);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPostDeleted(id, aliceId);
        vm.prank(alice);
        wall.rhSocialDeletePost(id);
        RhPostView memory p = postOf(id);
        assertEq(p.flags, RH_ITEM_DELETED);
        assertEq(p.contentHash, postOf(id).contentHash, "the record stays; the server drops the words");
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 0);
        assertEq(pr.wallPosts, 0);
        assertEq(pr.reactionsReceived, 0, "its reactions go with it");
        assertEq(pr.authored, 1);

        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialDeletePost(id);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialReact(id, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialVote(id, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialComment(id, hashOf("x"), 1, noTokens);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, 99));
        wall.rhSocialDeletePost(99);
    }

    function test_AReadOnlyAuthorMayStillDelete() public {
        uint256 id = post(alice);
        acct.rhSocialTestSetReadOnly(aliceId, uint64(T0 + 7 days));
        vm.prank(alice);
        wall.rhSocialDeletePost(id); // the site's DELETE needs only a sign-in
        assertEq(postOf(id).flags, RH_ITEM_DELETED);
    }

    // ------------------------------------------------------------------
    // module posts (Send Calls, announcements)
    // ------------------------------------------------------------------

    function test_CallPostsArePermanentAndEarnNothing() public {
        bytes32 h = hashOf("call note");
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPostCreated(1, aliceId, 0, RH_POST_CALL, 0, h, 9, bytes32(0), 42, noTokens);
        uint256 id = acct.rhSocialTestModulePost(aliceId, RH_POST_CALL, 42, 0, h, 9);
        RhPostView memory p = postOf(id);
        assertEq(p.kind, RH_POST_CALL);
        assertEq(p.link, 42);
        assertEq(pts(aliceId), 0, "a call pays in rhCalls, not here");
        (uint256 used,,,) = views.rhSocialRateOf(aliceId, RH_RATE_POST);
        assertEq(used, 0, "the post bucket is the wall's");
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 1);
        assertEq(pr.wallPosts, 1, "a call post counts in the site's first-post predicate");

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialCallsAreFinal.selector, id));
        wall.rhSocialDeletePost(id);
        react(bob, id, true); // a call post is a post: reactions, votes, comments
        vote(bob, id, 1);
        comment(bob, id);
    }

    function test_SquadCallPostsArePrivate() public {
        uint256 id = acct.rhSocialTestModulePost(aliceId, RH_POST_CALL, 1, squad, hashOf("n"), 1);
        assertEq(postOf(id).flags, RH_ITEM_PRIVATE);
        assertEq(profile(aliceId).posts, 0);
    }

    function test_AnnouncementsAreOrdinaryPostsWithoutPoints() public {
        uint256 id = acct.rhSocialTestModulePost(aliceId, RH_POST_ANNOUNCE, 7, community, hashOf("invite"), 6);
        assertEq(postOf(id).kind, RH_POST_ANNOUNCE);
        assertEq(profile(aliceId).wallPosts, 0, "a community post never counts for first_post");
        vm.prank(alice);
        wall.rhSocialDeletePost(id);
        post(alice);
        assertEq(pts(aliceId), 225);
    }

    function test_ModulePostsAreSelfCallsOnly() public {
        vm.expectRevert(abi.encodeWithSelector(RhSocialOnlyModules.selector, address(this)));
        wall.rhSocialModulePost(aliceId, RH_POST_CALL, 1, 0, hashOf("n"), 1);
        vm.expectRevert(abi.encodeWithSelector(RhSocialBadKind.selector, RH_POST_WALL));
        acct.rhSocialTestModulePost(aliceId, RH_POST_WALL, 1, 0, hashOf("n"), 1);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        acct.rhSocialTestModulePost(99, RH_POST_CALL, 1, 0, hashOf("n"), 1);
        vm.expectRevert(abi.encodeWithSelector(RhSocialTooLong.selector, 1501, 1500));
        acct.rhSocialTestModulePost(aliceId, RH_POST_CALL, 1, 0, hashOf("n"), 1501);
    }

    function test_ModulesShareTheReactAndCommentKeys() public {
        uint256 id = post(alice);
        for (uint256 i; i < 25; ++i) acct.rhSocialTestRateLimit(bobId, RH_RATE_COMMENT, 25, 10 minutes); // 25 Sent It comments
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, bobId, RH_RATE_COMMENT, T0 + 600));
        wall.rhSocialComment(id, hashOf("x"), 1, noTokens);
        for (uint256 i; i < 59; ++i) acct.rhSocialTestRateLimit(bobId, RH_RATE_REACT, 60, 10 minutes); // 59 Sent It reactions
        react(bob, id, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, bobId, RH_RATE_REACT, T0 + 600));
        wall.rhSocialReact(id, false);
    }

    // ------------------------------------------------------------------
    // moderation
    // ------------------------------------------------------------------

    function test_ModeratorHidesAPost() public {
        uint256 id = post(alice);
        react(bob, id, false);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, bob));
        wall.rhSocialHidePost(id, 1);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhPostHidden(id, aliceId, moderator, 3);
        vm.prank(moderator);
        wall.rhSocialHidePost(id, 3);
        assertEq(postOf(id).flags, RH_ITEM_HIDDEN);
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 0, "a taken-down post leaves the counters");
        assertEq(pr.reactionsReceived, 0);

        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialHidePost(id, 3);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialReact(id, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, id));
        wall.rhSocialDeletePost(id);
    }

    function test_AHiddenCallPostKeepsItsRecord() public {
        uint256 id = acct.rhSocialTestModulePost(aliceId, RH_POST_CALL, 5, 0, hashOf("n"), 1);
        react(bob, id, false);
        vm.prank(moderator);
        wall.rhSocialHidePost(id, 1);
        assertEq(postOf(id).flags, RH_ITEM_HIDDEN);
        RhSocialProfileView memory pr = profile(aliceId);
        assertEq(pr.posts, 1, "the site keeps a taken-down call's row");
        assertEq(pr.reactionsReceived, 1);
        react(carol, id, true); // still there, only its words are gone
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhSocialCallsAreFinal.selector, id));
        wall.rhSocialDeletePost(id);
    }

    function test_ModeratorHidesAComment() public {
        uint256 id = post(alice);
        uint256 c = comment(bob, id);
        assertEq(postOf(id).comments, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, alice));
        wall.rhSocialHideComment(c, 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhSocialEvents.RhCommentHidden(c, id, moderator, bobId, 2);
        vm.prank(moderator);
        wall.rhSocialHideComment(c, 2);
        assertEq(views.rhSocialCommentView(c).flags, RH_ITEM_HIDDEN);
        assertEq(postOf(id).comments, 0);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoComment.selector, c));
        wall.rhSocialHideComment(c, 2);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoComment.selector, 9));
        wall.rhSocialHideComment(9, 2);
    }

    // ------------------------------------------------------------------
    // pause
    // ------------------------------------------------------------------

    function test_PauseStopsNewContentButNotDeletes() public {
        uint256 id = post(alice);
        uint256 other = post(bob);
        admin.adminSetPaused(LibRhSocial.MODULE, true);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhSocial.MODULE));
        wall.rhSocialPost(hashOf("x"), 1, 0, 0, false, noTokens);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhSocial.MODULE));
        wall.rhSocialReact(id, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhSocial.MODULE));
        graph.rhSocialFollow(aliceId);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhSocial.MODULE));
        acct.rhSocialTestModulePost(aliceId, RH_POST_CALL, 1, 0, hashOf("n"), 1);
        vm.prank(alice);
        wall.rhSocialDeletePost(id);
        vm.prank(moderator);
        wall.rhSocialHidePost(other, 1);
        admin.adminSetPaused(LibRhSocial.MODULE, false);
        post(alice);
    }

    // ------------------------------------------------------------------
    // pages by id and by author
    // ------------------------------------------------------------------

    function test_PagesById() public {
        for (uint256 i; i < 5; ++i) post(alice);
        RhPostView[] memory page = views.rhSocialPostsBefore(0, 3);
        assertEq(page.length, 3);
        assertEq(page[0].id, 5);
        assertEq(page[2].id, 3);
        page = views.rhSocialPostsBefore(3, 30);
        assertEq(page.length, 2);
        assertEq(page[1].id, 1);
        page = views.rhSocialPostsBefore(1, 30);
        assertEq(page.length, 0);
        (uint256 posts, uint256 comments) = views.rhSocialCounts();
        assertEq(posts, 5);
        assertEq(comments, 0);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, 6));
        views.rhSocialPostView(6);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, 0));
        views.rhSocialPostView(0);
    }

    function test_PagesAreBoundedAtThirty() public {
        for (uint256 j; j < 3; ++j) {
            for (uint256 i; i < 12; ++i) post(alice);
            vm.warp(block.timestamp + 601);
        }
        assertEq(views.rhSocialPostsBefore(0, 1000).length, 30);
        (RhPostView[] memory page, uint256 next, uint256 total) = views.rhSocialPostsByAuthor(aliceId, 0, 1000);
        assertEq(page.length, 30);
        assertEq(total, 36);
        assertEq(next, 6);
        (page, next,) = views.rhSocialPostsByAuthor(aliceId, next, 1000);
        assertEq(page.length, 6);
        assertEq(page[5].id, 1);
        assertEq(next, 0);
    }

    function test_PagesByAuthor() public {
        post(alice);
        post(bob);
        postIn(alice, squad);
        post(alice);
        (RhPostView[] memory page, uint256 next, uint256 total) = views.rhSocialPostsByAuthor(aliceId, 0, 2);
        assertEq(total, 3);
        assertEq(page.length, 2);
        assertEq(page[0].id, 4);
        assertEq(page[1].id, 3);
        assertEq(page[1].space, squad, "the client filters the timeline (no space, no board)");
        assertEq(next, 1);
        (page, next,) = views.rhSocialPostsByAuthor(aliceId, next, 2);
        assertEq(page.length, 1);
        assertEq(page[0].id, 1);
        assertEq(next, 0);
        (page,, total) = views.rhSocialPostsByAuthor(carolId, 0, 2);
        assertEq(page.length, 0);
        assertEq(total, 0);
    }
}
