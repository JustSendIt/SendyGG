// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";
import {RhGraphFacet} from "../../contracts/sendrh/RhGraphFacet.sol";
import {RhSocialViewFacet} from "../../contracts/sendrh/RhSocialViewFacet.sol";
import {RhSocialInit} from "../../contracts/sendrh/init/RhSocialInit.sol";
import {
    rhSpaceId,
    RH_SPACE_KIND_COMMUNITY,
    RH_SPACE_KIND_SQUAD,
    RH_SPACE_KIND_HOLDERS
} from "../../contracts/sendrh/interfaces/IRhSpaces.sol";
import "../../contracts/sendrh/libraries/LibRhSocial.sol";
import {
    LibRhPoints,
    RH_POST,
    RH_FIRST_POST,
    RH_COMMENT,
    RH_REACT_GIVE,
    RH_REACT_GET,
    RH_VOTE_GIVE,
    RH_VOTE_GET,
    RH_FOLLOW,
    RH_BE_FOLLOWED,
    RH_WATCH_TOKEN
} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {LibRhAccounts} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {
    RhSocialTestAccountsFacet,
    RhSocialMockSpacesFacet,
    RhSocialMockHookFacet,
    RhSocialMockToken,
    RhSocialMockPair,
    RhSocialMockFactory
} from "./RhSocialMocks.sol";

/**
 * @dev Base of the rhSocial tests: a Send diamond with the test-only
 *      accounts facet (standing in for rhAccounts and rhPoints), the mock
 *      spaces facet (standing in for rhCommunity), and rhSocial's three
 *      facets cut in with RhSocialInit, as world.json does. Opens three
 *      wallet accounts (alice = 1, bob = 2, carol = 3) and names an operator
 *      and a moderator.
 */
abstract contract RhSocialFixture is SendFixture {
    uint256 internal constant T0 = 1_800_000_000; // 2027-01-15, a Friday

    RhWallFacet internal wall;
    RhGraphFacet internal graph;
    RhSocialViewFacet internal views;
    RhSocialTestAccountsFacet internal acct;
    RhSocialMockSpacesFacet internal spaces;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal operator = makeAddr("operator");
    address internal moderator = makeAddr("moderator");
    address internal stranger = makeAddr("stranger");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;

    address[] internal noTokens;
    uint256 private salt;

    // a public community wall, its holders-only wall, and a squad wall
    uint256 internal community = rhSpaceId(RH_SPACE_KIND_COMMUNITY, 7);
    uint256 internal holders = rhSpaceId(RH_SPACE_KIND_HOLDERS, 7);
    uint256 internal squad = rhSpaceId(RH_SPACE_KIND_SQUAD, 3);

    function setUpSocial() internal {
        vm.warp(T0);
        setUpSend();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new RhSocialTestAccountsFacet()), ADD, testAccountsSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhSocialMockSpacesFacet()), ADD, mockSpacesSelectors());
        cutIn(cuts, address(0), "");
        acct = RhSocialTestAccountsFacet(diamond);
        configureKinds();
        cutSocial();
        wall = RhWallFacet(diamond);
        graph = RhGraphFacet(diamond);
        views = RhSocialViewFacet(diamond);
        acct = RhSocialTestAccountsFacet(diamond);
        spaces = RhSocialMockSpacesFacet(diamond);
        aliceId = acct.rhSocialTestOpen(alice);
        bobId = acct.rhSocialTestOpen(bob);
        carolId = acct.rhSocialTestOpen(carol);
        acct.rhSocialTestSetOperator(operator, true);
        acct.rhSocialTestSetModerator(moderator, true);
    }

    /// @dev The kinds rhSocial pays, as rhPoints' init sets them (the site's DAILY_CAP, server.js:2309).
    function configureKinds() internal {
        acct.rhSocialTestSetKind(RH_POST, true, true, 40);
        acct.rhSocialTestSetKind(RH_FIRST_POST, true, true, 1);
        acct.rhSocialTestSetKind(RH_COMMENT, true, true, 20);
        acct.rhSocialTestSetKind(RH_REACT_GIVE, true, true, 40);
        acct.rhSocialTestSetKind(RH_REACT_GET, true, true, 20);
        acct.rhSocialTestSetKind(RH_VOTE_GIVE, true, true, 60);
        acct.rhSocialTestSetKind(RH_VOTE_GET, true, true, 30);
        acct.rhSocialTestSetKind(RH_FOLLOW, true, true, 10);
        acct.rhSocialTestSetKind(RH_BE_FOLLOWED, true, true, 10);
        acct.rhSocialTestSetKind(RH_WATCH_TOKEN, true, true, 5);
    }

    function cutSocial() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new RhWallFacet()), ADD, wallSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RhGraphFacet()), ADD, graphSelectors());
        cuts[2] = IDiamond.FacetCut(address(new RhSocialViewFacet()), ADD, viewSelectors());
        cutIn(cuts, address(new RhSocialInit()), abi.encodeCall(RhSocialInit.initRhSocial, ()));
    }

    /// @dev alice and bob are members of the public community wall and the squad;
    ///      only alice is on the community's holders-only wall.
    function setUpSpaces() internal {
        spaces.rhSocialTestSetSpace(community, false);
        spaces.rhSocialTestSetSpace(holders, true);
        spaces.rhSocialTestSetSpace(squad, true);
        spaces.rhSocialTestSetMember(community, aliceId, true);
        spaces.rhSocialTestSetMember(community, bobId, true);
        spaces.rhSocialTestSetMember(holders, aliceId, true);
        spaces.rhSocialTestSetMember(squad, aliceId, true);
        spaces.rhSocialTestSetMember(squad, bobId, true);
    }

    function cutHook() internal {
        cutIn(address(new RhSocialMockHookFacet()), _one(RhSocialMockHookFacet.rhSpaceOnWall.selector), address(0), "");
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function hashOf(string memory text) internal returns (bytes32) {
        return keccak256(abi.encodePacked(bytes32(++salt), text));
    }

    /// @dev `who` posts a short text on the main wall.
    function post(address who) internal returns (uint256) {
        vm.prank(who);
        return wall.rhSocialPost(hashOf("gm"), 2, 0, 0, false, noTokens);
    }

    function postIn(address who, uint256 space) internal returns (uint256) {
        vm.prank(who);
        return wall.rhSocialPost(hashOf("gm"), 2, 0, space, false, noTokens);
    }

    function comment(address who, uint256 postId) internal returns (uint256) {
        vm.prank(who);
        return wall.rhSocialComment(postId, hashOf("nice"), 4, noTokens);
    }

    function react(address who, uint256 postId, bool rocket) internal returns (bool on, uint32 count) {
        vm.prank(who);
        return wall.rhSocialReact(postId, rocket);
    }

    function vote(address who, uint256 postId, int8 dir) internal returns (int8 v, int64 score) {
        vm.prank(who);
        return wall.rhSocialVote(postId, dir);
    }

    function follow(address who, uint256 account) internal returns (bool) {
        vm.prank(who);
        return graph.rhSocialFollow(account);
    }

    function relay(uint256 account, bytes memory data) internal returns (bytes memory) {
        vm.prank(operator);
        return acct.rhSocialTestRelay(account, data);
    }

    function pts(uint256 account) internal view returns (uint256) {
        return acct.rhSocialTestPoints(account);
    }

    /// @dev Whether the site's ref `tag:a:b` is spent (LibRhPoints.ref).
    function spent(bytes32 tag, uint256 a, uint256 b) internal view returns (bool) {
        return acct.rhSocialTestRefSpent(LibRhPoints.ref(tag, a, b));
    }

    function profile(uint256 account) internal view returns (RhSocialProfileView memory) {
        return views.rhSocialProfile(account);
    }

    function postOf(uint256 id) internal view returns (RhPostView memory) {
        return views.rhSocialPostView(id);
    }

    /// @dev Opens `n` more wallet accounts.
    function openMany(uint256 n) internal returns (address[] memory wallets, uint256[] memory ids) {
        wallets = new address[](n);
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            wallets[i] = address(uint160(0xA11CE0000 + i));
            ids[i] = acct.rhSocialTestOpen(wallets[i]);
        }
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function wallSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = RhWallFacet.rhSocialPost.selector;
        s[1] = RhWallFacet.rhSocialModulePost.selector;
        s[2] = RhWallFacet.rhSocialDeletePost.selector;
        s[3] = RhWallFacet.rhSocialReact.selector;
        s[4] = RhWallFacet.rhSocialVote.selector;
        s[5] = RhWallFacet.rhSocialComment.selector;
        s[6] = RhWallFacet.rhSocialHidePost.selector;
        s[7] = RhWallFacet.rhSocialHideComment.selector;
    }

    function graphSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = RhGraphFacet.rhSocialFollow.selector;
        s[1] = RhGraphFacet.rhSocialPin.selector;
        s[2] = RhGraphFacet.rhSocialUnpin.selector;
        s[3] = RhGraphFacet.rhSocialWatch.selector;
        s[4] = RhGraphFacet.rhSocialUnwatch.selector;
        s[5] = RhGraphFacet.rhSocialSetPairSource.selector;
        s[6] = RhGraphFacet.rhSocialSetQuote.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[0] = RhSocialViewFacet.rhSocialPostView.selector;
        s[1] = RhSocialViewFacet.rhSocialPostsBefore.selector;
        s[2] = RhSocialViewFacet.rhSocialPostsByAuthor.selector;
        s[3] = RhSocialViewFacet.rhSocialCounts.selector;
        s[4] = RhSocialViewFacet.rhSocialCommentView.selector;
        s[5] = RhSocialViewFacet.rhSocialCommentsOf.selector;
        s[6] = RhSocialViewFacet.rhSocialMineOn.selector;
        s[7] = RhSocialViewFacet.rhSocialProfile.selector;
        s[8] = RhSocialViewFacet.rhSocialFollowSince.selector;
        s[9] = RhSocialViewFacet.rhSocialPins.selector;
        s[10] = RhSocialViewFacet.rhSocialPinOf.selector;
        s[11] = RhSocialViewFacet.rhSocialPinX.selector;
        s[12] = RhSocialViewFacet.rhSocialWatchlist.selector;
        s[13] = RhSocialViewFacet.rhSocialWatchingSince.selector;
        s[14] = RhSocialViewFacet.rhSocialRateOf.selector;
        s[15] = RhSocialViewFacet.rhSocialIsQuote.selector;
        s[16] = RhSocialViewFacet.rhSocialConfig.selector;
    }

    function testAccountsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[15] = RhSocialTestAccountsFacet.rhSocialTestSelfCall.selector;
        s[0] = RhSocialTestAccountsFacet.rhSocialTestOpen.selector;
        s[1] = RhSocialTestAccountsFacet.rhSocialTestLink.selector;
        s[2] = RhSocialTestAccountsFacet.rhSocialTestSetOperator.selector;
        s[3] = RhSocialTestAccountsFacet.rhSocialTestSetModerator.selector;
        s[4] = RhSocialTestAccountsFacet.rhSocialTestSetReadOnly.selector;
        s[5] = RhSocialTestAccountsFacet.rhSocialTestRelayable.selector;
        s[6] = RhSocialTestAccountsFacet.rhSocialTestRelay.selector;
        s[7] = RhSocialTestAccountsFacet.rhSocialTestSetKind.selector;
        s[8] = RhSocialTestAccountsFacet.rhSocialTestKind.selector;
        s[9] = RhSocialTestAccountsFacet.rhSocialTestPoints.selector;
        s[10] = RhSocialTestAccountsFacet.rhSocialTestRefSpent.selector;
        s[11] = RhSocialTestAccountsFacet.rhSocialTestDayCount.selector;
        s[12] = RhSocialTestAccountsFacet.rhSocialTestLiveCommunity.selector;
        s[13] = RhSocialTestAccountsFacet.rhSocialTestModulePost.selector;
        s[14] = RhSocialTestAccountsFacet.rhSocialTestRateLimit.selector;
    }

    function mockSpacesSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = RhSocialMockSpacesFacet.rhSpaceCanPost.selector;
        s[1] = RhSocialMockSpacesFacet.rhSpaceIsPrivate.selector;
        s[2] = RhSocialMockSpacesFacet.rhSocialTestSetSpace.selector;
        s[3] = RhSocialMockSpacesFacet.rhSocialTestSetMember.selector;
        s[4] = RhSocialMockSpacesFacet.rhSocialTestHook.selector;
        s[5] = RhSocialMockSpacesFacet.rhSpaceCanRead.selector;
        s[6] = RhSocialMockSpacesFacet.rhSocialTestSetReader.selector;
    }

    // ------------------------------------------------------------------
    // pairs
    // ------------------------------------------------------------------

    /// @dev A token with a pair against `quote` at `reserveToken` : `reserveQuote`.
    function pairFor(RhSocialMockFactory factory, address token, address quote, uint112 reserveToken, uint112 reserveQuote)
        internal
        returns (RhSocialMockPair pair)
    {
        pair = new RhSocialMockPair(token, quote);
        setReserves(pair, token, reserveToken, reserveQuote, uint32(block.timestamp), 0);
        factory.add(address(pair));
    }

    function setReserves(RhSocialMockPair pair, address token, uint112 rt, uint112 rq, uint32 at, uint256 cumulative) internal {
        if (pair.token0() == token) pair.set(rt, rq, at, cumulative, 0);
        else pair.set(rq, rt, at, 0, cumulative);
    }

    function newToken() internal returns (address) {
        return address(new RhSocialMockToken());
    }
}
