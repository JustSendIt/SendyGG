// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCommunityHooksFacet} from "../../contracts/sendrh/RhCommunityHooksFacet.sol";
import {RhCommunityFixture, RhCommunityTestToken} from "./RhCommunityFixture.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/sendrh/libraries/LibRhCommunity.sol";
import {RH_WALL_POSTED, RH_WALL_REACTED, RH_WALL_COMMENTED} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import {RhCommunityFacet} from "../../contracts/sendrh/RhCommunityFacet.sol";
import {RhProposalFacet} from "../../contracts/sendrh/RhProposalFacet.sol";
import {RhCommunityView, RhBoardRow} from "../../contracts/sendrh/RhCommunityViewFacet.sol";

/// @dev IRhSpaces, the wall and call hooks, community XP with its caps, conviction, activity and the weekly board.
contract RhCommunitySpacesTest is RhCommunityFixture {
    uint256 internal cid;
    uint256 internal pub;
    uint256 internal holders;

    function setUp() public {
        setUpCommunity();
        cid = liveCommunity(1); // accounts 1-10 verified, live at T0; account 10's join earned 200 XP
        pub = space(RH_SPACE_COMMUNITY, cid);
        holders = space(RH_SPACE_HOLDERS, cid);
    }

    function post(uint256 sp, uint256 postId, uint256 actor) internal {
        t.rhcTestWall(sp, RH_WALL_POSTED, postId, 0, actor, actor);
    }

    function xp() internal view returns (uint256) {
        return views.rhCommunity(cid).xp;
    }

    function conv(uint256 account) internal view returns (uint256) {
        return views.rhCommunityMember(cid, account).convictionXp;
    }

    // ------------------------------------------------------------------
    // IRhSpaces
    // ------------------------------------------------------------------

    function test_ACommunityWallTakesVerifiedHoldersOfALiveCommunity() public {
        assertTrue(views.rhSpaceCanPost(pub, 2));
        assertTrue(views.rhSpaceCanPost(holders, 2));
        assertFalse(views.rhSpaceIsPrivate(pub));
        assertTrue(views.rhSpaceIsPrivate(holders));
        assertTrue(views.rhSpaceCanRead(pub, 0), "the public wall is anyone's");
        assertTrue(views.rhSpaceCanRead(holders, 2));
        uint256 stranger = holder(20, tok, 500e18);
        assertFalse(views.rhSpaceCanPost(pub, stranger), "holding is not enough: a verified slot");
        assertFalse(views.rhSpaceCanRead(holders, stranger));
        assertFalse(views.rhSpaceCanPost(pub, 99), "no such account");
        // a seller is out at once, before any re-check
        tok.burn(wallet(3), 1);
        assertFalse(views.rhSpaceCanPost(pub, 3));
        assertFalse(views.rhSpaceCanRead(holders, 3));
        assertTrue(views.rhCommunityMember(cid, 3).verified);
        // read-only posts nowhere, still reads
        t.rhcTestSetReadOnly(4, uint64(T0 + 1 days));
        assertFalse(views.rhSpaceCanPost(pub, 4));
        assertTrue(views.rhSpaceCanRead(holders, 4));
        // a pending community's walls take no posts
        RhCommunityTestToken other = new RhCommunityTestToken(18);
        other.mint(wallet(5), 10e18);
        uint256 pending = start(5, address(other), 1e18);
        assertFalse(views.rhSpaceCanPost(space(RH_SPACE_COMMUNITY, pending), 5));
        // unknown kinds and ids
        assertFalse(views.rhSpaceCanPost(space(9, cid), 2));
        assertFalse(views.rhSpaceCanPost(space(RH_SPACE_COMMUNITY, 99), 2));
        assertFalse(views.rhSpaceIsPrivate(0));
        assertFalse(views.rhSpaceIsPrivate(space(9, 1)));
        assertFalse(views.rhSpaceCanRead(space(RH_SPACE_HOLDERS, 99), 2));
    }

    function test_TheSandboxHasNoHoldersWall() public {
        uint256 a = t.rhcTestOpenVouched();
        vm.prank(operator);
        t.rhcTestRelay(a, abi.encodeCall(RhCommunityFacet.rhCommunityJoin, (SANDBOX)));
        assertTrue(views.rhSpaceCanPost(space(RH_SPACE_COMMUNITY, SANDBOX), a), "no wallet needed in the sandbox");
        assertFalse(views.rhSpaceCanPost(space(RH_SPACE_HOLDERS, SANDBOX), a));
        assertFalse(views.rhSpaceCanRead(space(RH_SPACE_HOLDERS, SANDBOX), a));
    }

    // ------------------------------------------------------------------
    // the wall hook (rhSocial)
    // ------------------------------------------------------------------

    function test_APostBuildsTheCommunityAndItsMember() public {
        uint256 before = views.rhCommunity(cid).activity;
        uint256 power = t.rhcTestPoints(1); // the founder bonus
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCommunityEvents.RhCommunityXp(cid, 1, RH_XP_WALL_POST, 30, 230);
        post(pub, 1, 1);
        assertEq(xp(), 230);
        assertEq(conv(1), 60);
        assertEq(views.rhCommunity(cid).activity, before + 3e18);
        post(pub, 1, 1);
        assertEq(xp(), 230, "once per post");
        assertEq(conv(1), 60);
        post(holders, 2, 1); // the holders-only wall is the same community
        assertEq(xp(), 260);
        assertEq(views.rhCommunity(cid).xpWeek, 260);
        assertEq(t.rhcTestPoints(1), power, "community XP is never Send Power");
    }

    function test_OneMemberPushesAtMost250AndEarnsAtMost150ADay() public {
        for (uint256 i = 1; i <= 10; ++i) {
            post(pub, i, 1);
        }
        assertEq(xp(), 200 + 250, "8 x 30, then 10, then nothing");
        assertEq(conv(1), 150, "40 + 5 x 20, then 10, then nothing");
        vm.warp(T0 + 1 days);
        post(pub, 11, 1);
        assertEq(xp(), 480);
        assertEq(conv(1), 170);
    }

    function test_AReactionPaysTheAuthorsCommunityXpAndTheReactorsConviction() public {
        uint256 act = views.rhCommunity(cid).activity;
        t.rhcTestWall(pub, RH_WALL_REACTED, 50, 1, 2, 3); // 2 reacts 🔥 to 3's post
        assertEq(xp(), 204);
        assertEq(conv(2), 42);
        assertEq(conv(3), 40);
        assertEq(views.rhCommunity(cid).activity, act + 1e18);
        t.rhcTestWall(pub, RH_WALL_REACTED, 50, 1, 2, 3); // toggled off and on again
        assertEq(xp(), 204);
        assertEq(conv(2), 42);
        assertEq(views.rhCommunity(cid).activity, act + 1e18, "toggling cannot pump the grid");
        t.rhcTestWall(pub, RH_WALL_REACTED, 50, 2, 2, 3); // 🚀 is another reaction
        assertEq(xp(), 208);
        assertEq(conv(2), 44);
        assertEq(views.rhCommunity(cid).activity, act + 2e18);
        t.rhcTestWall(pub, RH_WALL_REACTED, 51, 1, 4, 4); // one's own post counts on a community wall
        assertEq(xp(), 212);
        assertEq(conv(4), 42);
    }

    function test_ACommentBuildsTheCommunity() public {
        uint256 act = views.rhCommunity(cid).activity;
        t.rhcTestWall(pub, RH_WALL_COMMENTED, 50, 7, 2, 3);
        assertEq(xp(), 210);
        assertEq(conv(2), 46);
        assertEq(views.rhCommunity(cid).activity, act + 1e18);
    }

    function test_ReactionEventsCapAtThreeHundredADayAndBallotsShareTheCap() public {
        // five authors take 60 reactions each from strangers: 300 scoring events
        for (uint256 a = 2; a <= 6; ++a) {
            for (uint256 n; n < 60; ++n) {
                t.rhcTestWall(pub, RH_WALL_REACTED, a * 1000 + n, 1, 1000 + n, a);
            }
        }
        assertEq(xp(), 200 + 300 * 4);
        t.rhcTestWall(pub, RH_WALL_REACTED, 7000, 1, 1000, 7);
        assertEq(xp(), 1400, "the 301st reaction scores nothing");
        // a ballot is capped by the reaction count, and earns its conviction
        vm.warp(block.timestamp + 1); // the voters joined before the second the vote opens
        vm.prank(wallet(1));
        uint256 pid = props.rhProposalCreate(cid, bytes32("h"));
        vm.prank(wallet(1));
        props.rhProposalOpen(pid);
        vm.prank(wallet(8));
        props.rhProposalVote(pid, RH_YES);
        assertEq(xp(), 1400);
        assertEq(conv(8), 42);
        // a post is another kind with its own cap
        post(pub, 1, 8);
        assertEq(xp(), 1430);
        // tomorrow the reactions score again
        vm.warp(T0 + 1 days);
        t.rhcTestWall(pub, RH_WALL_REACTED, 7001, 1, 1000, 7);
        assertEq(xp(), 1434);
    }

    function test_BallotsDoNotFillTheReactionCap() public {
        vm.warp(block.timestamp + 1); // the voters joined before the second the vote opens
        vm.prank(wallet(1));
        uint256 pid = props.rhProposalCreate(cid, bytes32("h"));
        vm.prank(wallet(1));
        props.rhProposalOpen(pid);
        for (uint256 i = 2; i <= 9; ++i) {
            vm.prank(wallet(i));
            props.rhProposalVote(pid, RH_ABSTAIN);
        }
        assertEq(xp(), 200 + 8 * 4);
        // 300 reactions still score in full
        for (uint256 a = 2; a <= 6; ++a) {
            for (uint256 n; n < 60; ++n) {
                t.rhcTestWall(pub, RH_WALL_REACTED, a * 1000 + n, 1, 1000 + n, a);
            }
        }
        assertEq(xp(), 232 + 1_200, "ballots are capped by the reaction count but never fill it");
    }

    function test_SquadSpacesEarnNothingFromTheWall() public {
        uint256 before = xp();
        t.rhcTestWall(space(RH_SPACE_SQUAD, cid), RH_WALL_POSTED, 1, 0, 1, 1);
        t.rhcTestWall(space(9, cid), RH_WALL_POSTED, 1, 0, 1, 1);
        t.rhcTestWall(space(RH_SPACE_COMMUNITY, 99), RH_WALL_POSTED, 1, 0, 1, 1);
        assertEq(xp(), before);
        assertEq(conv(1), 40);
    }

    function test_APendingCommunityEarnsNoXpButItsMembersEarnConviction() public {
        RhCommunityTestToken other = new RhCommunityTestToken(18);
        other.mint(wallet(5), 10e18);
        uint256 pending = start(5, address(other), 1e18);
        t.rhcTestWall(space(RH_SPACE_COMMUNITY, pending), RH_WALL_POSTED, 1, 0, 5, 5);
        assertEq(views.rhCommunity(pending).xp, 0);
        assertEq(views.rhCommunity(pending).activity, 0);
        assertEq(views.rhCommunityMember(pending, 5).convictionXp, 60, "awardConviction never asks for live");
    }

    // ------------------------------------------------------------------
    // the call hook (rhCalls)
    // ------------------------------------------------------------------

    function test_ASendCallScoresForAVerifiedMemberOfALiveCommunity() public {
        t.rhcTestCall(address(tok), 2, 1);
        assertEq(xp(), 240);
        assertEq(conv(2), 70);
        t.rhcTestCall(address(tok), 2, 1);
        assertEq(xp(), 240, "once per call");
        uint256 stranger = holder(20, tok, 500e18);
        t.rhcTestCall(address(tok), stranger, 2);
        assertEq(xp(), 240, "only from a verified member");
        tok.burn(wallet(3), 1);
        comm.rhRecheck(3, pub);
        t.rhcTestCall(address(tok), 3, 3);
        assertEq(xp(), 240);
        t.rhcTestCall(address(0xBEEF), 2, 4); // a token without a community
        RhCommunityTestToken other = new RhCommunityTestToken(18);
        other.mint(wallet(5), 10e18);
        uint256 pending = start(5, address(other), 1e18);
        t.rhcTestCall(address(other), 5, 5);
        assertEq(views.rhCommunity(pending).xp, 0);
        assertEq(views.rhCommunityMember(pending, 5).convictionXp, 40, "a pending community's calls score nothing");
    }

    function test_HooksAreTheDiamondsOwnAndPauseQuietly() public {
        vm.expectRevert(abi.encodeWithSelector(RhNotSelfCall.selector, address(this)));
        RhCommunityHooksFacet(diamond).rhSpaceOnWall(pub, RH_WALL_POSTED, 1, 0, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(RhNotSelfCall.selector, address(this)));
        RhCommunityHooksFacet(diamond).rhCommunityOnCall(address(tok), 2, 1);
        vm.expectRevert(abi.encodeWithSelector(RhNotSelfCall.selector, address(this)));
        RhCommunityHooksFacet(diamond).rhSpaceCredit(pub, RH_ACT_POST, 1, 1, bytes32("x"));
        admin.adminSetPaused(MODULE, true);
        post(pub, 1, 1);
        t.rhcTestCall(address(tok), 2, 1);
        assertEq(xp(), 200, "paused: nothing credited, the wall action still goes through");
    }

    // ------------------------------------------------------------------
    // activity, levels, the weekly board (K5)
    // ------------------------------------------------------------------

    function test_ActivityHalvesEveryTwelveHours() public {
        assertEq(t.rhcTestDecay(5e18, 12 hours), 2.5e18);
        assertApproxEqRel(t.rhcTestDecay(4e18, 6 hours), 2_828_427_124_746_190_098, 1e9);
        assertApproxEqRel(t.rhcTestDecay(1e18, 30 hours), 176_776_695_296_636_881, 1e9);
        assertEq(t.rhcTestDecay(1e18, 128 * 12 hours), 0);
        assertEq(t.rhcTestDecay(7e18, 0), 7e18);
        RhCommunityView memory v = views.rhCommunity(cid);
        assertEq(v.activity, 5e18);
        assertEq(v.activityTier, 1, "Warm");
        vm.warp(T0 + 12 hours);
        v = views.rhCommunity(cid);
        assertEq(v.activity, 2.5e18);
        assertEq(v.activityTier, 0, "Dormant");
        post(pub, 1, 1);
        assertEq(views.rhCommunity(cid).activity, 5.5e18);
        for (uint256 i = 2; i <= 8; ++i) {
            post(pub, i, i);
        }
        assertEq(views.rhCommunity(cid).activity, 26.5e18);
        assertEq(views.rhCommunity(cid).activityTier, 2, "Active");
    }

    function test_LevelsFollowTheSitesCurve() public {
        assertEq(views.rhCommunityMember(cid, 2).convictionLevel, 1);
        post(pub, 1, 2);
        post(pub, 2, 2); // 80
        assertEq(views.rhCommunityMember(cid, 2).convictionLevel, 1);
        t.rhcTestWall(pub, RH_WALL_COMMENTED, 2, 9, 2, 2); // 86 ≥ 83
        assertEq(views.rhCommunityMember(cid, 2).convictionLevel, 2);
        assertEq(views.rhCommunity(cid).level, LibRhPoints.levelOf(xp()));
        assertEq(LibRhPoints.levelOf(1_154), 10, "the site's L10");
    }

    function test_TheWeeklyBoardKeepsTheTopTwenty() public {
        uint256 week = LibRhPoints.week(T0);
        uint256[20] memory ids;
        uint256 actor = 5_000;
        for (uint256 k; k < 20; ++k) {
            RhCommunityTestToken tk = new RhCommunityTestToken(18);
            tk.mint(address(0xD00D), 1e18);
            ids[k] = commAdmin.rhCommunityOwnerOpen(address(tk), RH_GATE_PCT, 100, false);
        }
        // the live community is on with 200; communities 1-19 earn 30, 60, …, 570: twenty on the board
        for (uint256 k = 1; k <= 19; ++k) {
            for (uint256 n; n < k; ++n) {
                post(space(RH_SPACE_COMMUNITY, ids[k - 1]), n, actor++);
            }
        }
        (uint256 wk, RhBoardRow[] memory rows) = views.rhCommunityWeekly(0);
        assertEq(wk, week);
        assertEq(rows.length, 20);
        assertEq(rows[0].id, ids[18]);
        assertEq(rows[0].xp, 570);
        assertEq(rows[13].id, cid);
        assertEq(rows[13].xp, 200);
        assertEq(rows[19].id, ids[0]);
        assertEq(rows[19].xp, 30);
        // the twentieth opens with 30, a tie with the smallest: the one there first stays
        uint256 last = space(RH_SPACE_COMMUNITY, ids[19]);
        post(last, 0, actor++);
        (, rows) = views.rhCommunityWeekly(0);
        assertEq(rows[19].id, ids[0]);
        // then it passes it and takes the place
        t.rhcTestWall(last, RH_WALL_REACTED, 1, 1, actor, actor);
        (, rows) = views.rhCommunityWeekly(0);
        assertEq(rows.length, 20);
        assertEq(rows[19].id, ids[19]);
        assertEq(rows[19].xp, 34);
        // a new week starts empty; the old one stays readable by number
        vm.warp(T0 + 4 days);
        (wk, rows) = views.rhCommunityWeekly(0);
        assertEq(wk, week + 1);
        assertEq(rows.length, 0);
        assertEq(views.rhCommunity(ids[18]).xpWeek, 0);
        assertEq(views.rhCommunity(ids[18]).xp, 570);
        (, rows) = views.rhCommunityWeekly(week);
        assertEq(rows.length, 20);
        post(last, 1, actor++);
        (, rows) = views.rhCommunityWeekly(0);
        assertEq(rows.length, 1);
        assertEq(rows[0].xp, 30, "the week's XP starts again from zero");
    }

    function test_BoardTiesGoToTheBiggerCommunity() public {
        RhCommunityTestToken tk = new RhCommunityTestToken(18);
        tk.mint(address(0xD00D), 1e18);
        uint256 small = commAdmin.rhCommunityOwnerOpen(address(tk), RH_GATE_PCT, 100, false);
        uint256 sp = space(RH_SPACE_COMMUNITY, small);
        for (uint256 n; n < 6; ++n) {
            post(sp, n, 7_000 + n); // 180
        }
        for (uint256 n; n < 5; ++n) {
            t.rhcTestWall(sp, RH_WALL_REACTED, 99, 1, 8_000 + n, 9_000); // 20
        }
        (, RhBoardRow[] memory rows) = views.rhCommunityWeekly(0);
        assertEq(rows.length, 2);
        assertEq(rows[0].xp, 200);
        assertEq(rows[1].xp, 200);
        assertEq(rows[0].id, cid, "ten members beat none");
        assertEq(rows[0].members, 10);
        assertEq(rows[1].id, small);
    }
}
