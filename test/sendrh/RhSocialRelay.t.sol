// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhSocialFixture} from "./RhSocialFixture.sol";
import {
    LibRhAccounts,
    RhReadOnly,
    RhNoAccount,
    RhNotOperator
} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";
import {RhGraphFacet} from "../../contracts/sendrh/RhGraphFacet.sol";
import {RhSocialTestNotRelayable} from "./RhSocialMocks.sol";
import "../../contracts/sendrh/libraries/LibRhSocial.sol";

/// @dev Every account action, sent by a wallet and relayed by the operator.
contract RhSocialRelayTest is RhSocialFixture {
    address internal aliceSecond = makeAddr("alice's second wallet");

    function setUp() public {
        setUpSocial();
        setUpSpaces();
        acct.rhSocialTestLink(aliceId, aliceSecond);
    }

    function _post() internal pure returns (bytes memory) {
        address[] memory none;
        return abi.encodeCall(RhWallFacet.rhSocialPost, (keccak256("salted"), 5, bytes32(0), 0, false, none));
    }

    function test_ARelayedPostIsTheAccountsOwn() public {
        bytes memory ret = relay(aliceId, _post());
        uint256 id = abi.decode(ret, (uint256));
        assertEq(postOf(id).author, aliceId);
        assertEq(pts(aliceId), 225, "post + first_post to the account");
        assertEq(pts(0), 0);

        vm.prank(alice); // the same action from the wallet
        uint256 id2 = wall.rhSocialPost(keccak256("salted 2"), 5, 0, 0, false, noTokens);
        assertEq(postOf(id2).author, aliceId);
        vm.prank(aliceSecond); // and from its second wallet
        uint256 id3 = wall.rhSocialPost(keccak256("salted 3"), 5, 0, 0, false, noTokens);
        assertEq(postOf(id3).author, aliceId);
        assertEq(profile(aliceId).authored, 3);
    }

    function test_WalletsAndTheRelayShareOneBucket() public {
        for (uint256 i; i < 4; ++i) relay(aliceId, _post());
        for (uint256 i; i < 4; ++i) post(alice);
        for (uint256 i; i < 4; ++i) post(aliceSecond);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, RH_RATE_POST, T0 + 600));
        acct.rhSocialTestRelay(aliceId, _post());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, aliceId, RH_RATE_POST, T0 + 600));
        wall.rhSocialPost(keccak256("x"), 1, 0, 0, false, noTokens);
    }

    function test_EveryAccountActionRelays() public {
        uint256 p = post(bob);
        relay(aliceId, abi.encodeCall(RhWallFacet.rhSocialReact, (p, true)));
        relay(aliceId, abi.encodeCall(RhWallFacet.rhSocialVote, (p, int8(1))));
        address[] memory none;
        bytes memory ret = relay(aliceId, abi.encodeCall(RhWallFacet.rhSocialComment, (p, keccak256("c"), 1, none)));
        uint256 c = abi.decode(ret, (uint256));
        relay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialFollow, (bobId)));
        address token = newToken();
        relay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialPin, (token, address(0))));
        relay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialWatch, (address(0xBEEF), token)));

        (int8 v,, bool rocket) = views.rhSocialMineOn(p, aliceId);
        assertEq(v, 1);
        assertTrue(rocket);
        assertEq(views.rhSocialCommentView(c).author, aliceId);
        assertEq(views.rhSocialFollowSince(aliceId, bobId), T0);
        assertEq(views.rhSocialPinOf(aliceId, token).pinnedAt, T0);
        assertEq(views.rhSocialWatchingSince(aliceId, address(0xBEEF)), T0);
        assertEq(pts(aliceId), 6 + 6 + 24 + 18 + 15, "react_give, vote_give, comment, follow, watch_token");

        relay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialUnpin, (token, RH_CONFIRM_REMOVE)));
        relay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialUnwatch, (address(0xBEEF))));
        assertEq(views.rhSocialPinOf(aliceId, token).pinnedAt, 0);
        assertEq(views.rhSocialWatchingSince(aliceId, address(0xBEEF)), 0);
        uint256 mine = abi.decode(relay(aliceId, _post()), (uint256));
        relay(aliceId, abi.encodeCall(RhWallFacet.rhSocialDeletePost, (mine)));
        assertEq(postOf(mine).flags, RH_ITEM_DELETED);
    }

    function test_TheRelayKeepsTheReadOnlyGates() public {
        uint256 mine = post(alice);
        uint64 until = uint64(T0 + 1 days);
        acct.rhSocialTestSetReadOnly(aliceId, until);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, until));
        acct.rhSocialTestRelay(aliceId, _post());
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, until));
        acct.rhSocialTestRelay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialFollow, (bobId)));
        // what the site leaves open to a read-only account stays open through the relay
        relay(aliceId, abi.encodeCall(RhGraphFacet.rhSocialWatch, (address(0xBEEF), address(0xCAFE))));
        relay(aliceId, abi.encodeCall(RhWallFacet.rhSocialDeletePost, (mine)));
    }

    function test_ModerationModuleEntriesAndSettingsAreNotRelayable() public {
        uint256 p = post(bob);
        bytes[] memory calls = new bytes[](4);
        calls[0] = abi.encodeCall(RhWallFacet.rhSocialHidePost, (p, 1));
        calls[1] = abi.encodeCall(RhWallFacet.rhSocialHideComment, (1, 1));
        calls[2] = abi.encodeCall(RhWallFacet.rhSocialModulePost, (aliceId, RH_POST_CALL, 1, 0, keccak256("n"), 1));
        calls[3] = abi.encodeCall(RhGraphFacet.rhSocialSetQuote, (address(1), true));
        for (uint256 i; i < calls.length; ++i) {
            vm.prank(operator);
            vm.expectRevert(abi.encodeWithSelector(RhSocialTestNotRelayable.selector, bytes4(calls[i])));
            acct.rhSocialTestRelay(aliceId, calls[i]);
        }
    }

    function test_OnlyOperatorsRelay() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, bob));
        acct.rhSocialTestRelay(aliceId, _post());
    }

    function test_ASelfCallOutsideARelayActsForNobody() public {
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, diamond));
        acct.rhSocialTestSelfCall(_post());
        relay(aliceId, _post());
        // the relay cleared its account: the operator's own call is nobody's
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, operator));
        wall.rhSocialPost(keccak256("x"), 1, 0, 0, false, noTokens);
    }

    function test_ModeratorsActWithTheirOwnWallet() public {
        uint256 p = post(bob);
        // a moderator's wallet that is also an account's still moderates as a moderator, not as the account
        acct.rhSocialTestSetModerator(alice, true);
        vm.prank(alice);
        wall.rhSocialHidePost(p, 4);
        assertEq(postOf(p).flags, RH_ITEM_HIDDEN);
    }

    function test_ARelayedPrivateSpaceActionNeedsTheAccountsMembership() public {
        uint256 s = postIn(bob, squad);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhSocialNoPost.selector, s));
        acct.rhSocialTestRelay(carolId, abi.encodeCall(RhWallFacet.rhSocialReact, (s, false)));
        relay(aliceId, abi.encodeCall(RhWallFacet.rhSocialReact, (s, false)));
        address[] memory none;
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhSocialCannotPost.selector, squad, carolId));
        acct.rhSocialTestRelay(carolId, abi.encodeCall(RhWallFacet.rhSocialPost, (keccak256("x"), 1, bytes32(0), squad, false, none)));
    }
}
