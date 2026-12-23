// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {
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
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";
import {RhGraphFacet} from "../../contracts/sendrh/RhGraphFacet.sol";
import {RhSocialViewFacet} from "../../contracts/sendrh/RhSocialViewFacet.sol";
import {RhSocialInit} from "../../contracts/sendrh/init/RhSocialInit.sol";
import {RhSocialTestAccountsFacet, RhSocialMockSpacesFacet} from "./RhSocialMocks.sol";
import "../../contracts/sendrh/libraries/LibRhSocial.sol";

/// @dev rhSocial on the real rhAccounts module: accounts that joined, the real
///      `rhRelay`, its relayable list, the moderator role and restrictions.
///      Point kinds are configured as rhPoints' init configures them.
contract RhSocialModulesTest is RhAccountsFixture {
    RhWallFacet internal wall;
    RhGraphFacet internal graph;
    RhSocialViewFacet internal social;
    RhSocialTestAccountsFacet internal cfg;

    uint256 internal alicePk = 0xA11CE;
    uint256 internal bobPk = 0xB0B;
    address internal alice;
    address internal bob;
    uint256 internal a;
    uint256 internal b;
    address[] internal none;

    function setUp() public {
        setUpRh(false);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](5);
        bytes4[] memory t = new bytes4[](2);
        t[0] = RhSocialTestAccountsFacet.rhSocialTestSetKind.selector;
        t[1] = RhSocialTestAccountsFacet.rhSocialTestPoints.selector;
        cuts[0] = IDiamond.FacetCut(address(new RhSocialTestAccountsFacet()), ADD, t);
        bytes4[] memory sp = new bytes4[](3);
        sp[0] = RhSocialMockSpacesFacet.rhSpaceCanPost.selector;
        sp[1] = RhSocialMockSpacesFacet.rhSpaceCanRead.selector;
        sp[2] = RhSocialMockSpacesFacet.rhSpaceIsPrivate.selector;
        cuts[1] = IDiamond.FacetCut(address(new RhSocialMockSpacesFacet()), ADD, sp);
        cuts[2] = IDiamond.FacetCut(address(new RhWallFacet()), ADD, wallSelectors());
        cuts[3] = IDiamond.FacetCut(address(new RhGraphFacet()), ADD, graphSelectors());
        bytes4[] memory v = new bytes4[](3);
        v[0] = RhSocialViewFacet.rhSocialPostView.selector;
        v[1] = RhSocialViewFacet.rhSocialProfile.selector;
        v[2] = RhSocialViewFacet.rhSocialFollowSince.selector;
        cuts[4] = IDiamond.FacetCut(address(new RhSocialViewFacet()), ADD, v);
        cutIn(cuts, address(new RhSocialInit()), abi.encodeCall(RhSocialInit.initRhSocial, ()));
        wall = RhWallFacet(diamond);
        graph = RhGraphFacet(diamond);
        social = RhSocialViewFacet(diamond);
        cfg = RhSocialTestAccountsFacet(diamond);
        cfg.rhSocialTestSetKind(RH_POST, true, true, 40);
        cfg.rhSocialTestSetKind(RH_FIRST_POST, true, true, 1);
        cfg.rhSocialTestSetKind(RH_COMMENT, true, true, 20);
        cfg.rhSocialTestSetKind(RH_REACT_GIVE, true, true, 40);
        cfg.rhSocialTestSetKind(RH_REACT_GET, true, true, 20);
        cfg.rhSocialTestSetKind(RH_VOTE_GIVE, true, true, 60);
        cfg.rhSocialTestSetKind(RH_VOTE_GET, true, true, 30);
        cfg.rhSocialTestSetKind(RH_FOLLOW, true, true, 10);
        cfg.rhSocialTestSetKind(RH_BE_FOLLOWED, true, true, 10);
        cfg.rhSocialTestSetKind(RH_WATCH_TOKEN, true, true, 5);
        alice = vm.addr(alicePk);
        bob = vm.addr(bobPk);
        a = join(alicePk, "alice");
        b = join(bobPk, "bob");
    }

    function _post() internal view returns (bytes memory) {
        return abi.encodeCall(RhWallFacet.rhSocialPost, (keccak256("salted gm"), 2, bytes32(0), 0, false, none));
    }

    function test_TheInitMarksTheActionsInRhAccountsRelayableList() public {
        bytes4[10] memory list = new RhSocialInit().relayableSelectors();
        for (uint256 i; i < list.length; ++i) {
            assertTrue(views.rhIsRelayable(list[i]));
        }
        assertFalse(views.rhIsRelayable(RhWallFacet.rhSocialHidePost.selector));
        assertFalse(views.rhIsRelayable(RhWallFacet.rhSocialModulePost.selector));
        assertFalse(views.rhIsRelayable(RhGraphFacet.rhSocialSetPairSource.selector));
    }

    function test_TheRealRelayActsForTheAccount() public {
        uint256 a0 = cfg.rhSocialTestPoints(a); // joining paid connect_wallet
        uint256 b0 = cfg.rhSocialTestPoints(b);
        vm.prank(operator);
        uint256 id = abi.decode(acc.rhRelay(a, _post()), (uint256));
        assertEq(social.rhSocialPostView(id).author, a);
        assertEq(cfg.rhSocialTestPoints(a), a0 + 225, "post + first_post");
        vm.prank(operator);
        acc.rhRelay(b, abi.encodeCall(RhWallFacet.rhSocialReact, (id, true)));
        vm.prank(operator);
        acc.rhRelay(b, abi.encodeCall(RhGraphFacet.rhSocialFollow, (a)));
        assertEq(social.rhSocialPostView(id).rocket, 1);
        assertEq(social.rhSocialFollowSince(b, a), T0);
        assertEq(cfg.rhSocialTestPoints(b), b0 + 6 + 18);
        assertEq(cfg.rhSocialTestPoints(a), a0 + 225 + 9 + 15);
        vm.prank(alice); // and the wallet itself
        wall.rhSocialPost(keccak256("salted 2"), 2, 0, 0, false, none);
        assertEq(social.rhSocialProfile(a).authored, 2);
    }

    function test_TheRealRelayRefusesModerationAndModuleEntries() public {
        vm.prank(operator);
        uint256 id = abi.decode(acc.rhRelay(a, _post()), (uint256));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhWallFacet.rhSocialHidePost.selector));
        acc.rhRelay(a, abi.encodeCall(RhWallFacet.rhSocialHidePost, (id, 1)));
        bytes memory call = abi.encodeCall(RhWallFacet.rhSocialModulePost, (a, RH_POST_CALL, 1, 0, keccak256("n"), 1));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhWallFacet.rhSocialModulePost.selector));
        acc.rhRelay(a, call);
    }

    function test_ARealRestrictionStopsPostingButNotDeleting() public {
        vm.prank(alice);
        uint256 id = wall.rhSocialPost(keccak256("salted"), 2, 0, 0, false, none);
        vm.prank(moderator);
        mod.rhRestrict(a, 1, "spam");
        uint64 until = uint64(T0 + 1 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, a, until));
        wall.rhSocialPost(keccak256("x"), 1, 0, 0, false, none);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, a, until));
        acc.rhRelay(a, _post());
        vm.prank(operator);
        acc.rhRelay(a, abi.encodeCall(RhWallFacet.rhSocialDeletePost, (id)));
        assertEq(social.rhSocialPostView(id).flags, RH_ITEM_DELETED);
        vm.prank(moderator);
        mod.rhUnrestrict(a);
        vm.prank(alice);
        wall.rhSocialPost(keccak256("y"), 1, 0, 0, false, none);
    }

    function test_TheRealModeratorRoleHides() public {
        vm.prank(bob);
        uint256 id = wall.rhSocialPost(keccak256("salted"), 2, 0, 0, false, none);
        vm.prank(moderator);
        wall.rhSocialHidePost(id, 1);
        assertEq(social.rhSocialPostView(id).flags, RH_ITEM_HIDDEN);
        assertEq(social.rhSocialProfile(b).posts, 0);
    }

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
}
