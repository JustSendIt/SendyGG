// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhPointsFacet} from "../../contracts/sendrh/RhPointsFacet.sol";
import {RhPointsViewFacet} from "../../contracts/sendrh/RhPointsViewFacet.sol";
import {RhPointsInit} from "../../contracts/sendrh/init/RhPointsInit.sol";
import {RhCallsFacet} from "../../contracts/sendrh/RhCallsFacet.sol";
import {RhCallsHopFacet} from "../../contracts/sendrh/RhCallsHopFacet.sol";
import {RhCallsSettleFacet} from "../../contracts/sendrh/RhCallsSettleFacet.sol";
import {RhCallsReactFacet} from "../../contracts/sendrh/RhCallsReactFacet.sol";
import {RhCallsInit} from "../../contracts/sendrh/init/RhCallsInit.sol";
import {IRhCallsEvents} from "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {RhCommunityAdminFacet} from "../../contracts/sendrh/RhCommunityAdminFacet.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";
import {MockV2Factory, MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";

/**
 * @dev Regressions for the security review's roles finding (#2, proof:
 *      ReviewSecRoles F2 and F2b): the real rhAccounts (relay, moderation),
 *      the real rhPoints and the real rhCalls in one diamond, with the
 *      listed-token setter from rhCommunity. The operator can no longer
 *      strike anyone through rhCalls' spam trap, no automatic flag strikes a
 *      protected account, a moderator's strike is refused on one, and the
 *      owner may lift any sanction.
 */
contract RhRolesRegressionTest is RhAccountsFixture {
    uint256 internal constant ALICE = 0xA11CE;
    address internal alice = vm.addr(ALICE);
    TestMemeToken internal weth;
    MockV2Factory internal factory;
    bytes32 internal constant SPAM = "rhcalls.spam";

    function setUp() public {
        setUpRh(false);
        // the owner ran the cut, so the init named it operator and moderator: retire both,
        // leaving the owner as just the owner (its account is protected from moderators)
        adm.rhSetOperator(address(this), false);
        adm.rhSetModerator(address(this), false);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        bytes4[] memory p = new bytes4[](5);
        p[0] = RhPointsFacet.rhSettleDecay.selector;
        p[1] = RhPointsFacet.rhCheckIn.selector;
        p[2] = RhPointsFacet.rhEggCommit.selector;
        p[3] = RhPointsFacet.rhEggReveal.selector;
        p[4] = RhPointsFacet.rhEggPayUnpaid.selector;
        cuts[0] = IDiamond.FacetCut(address(new RhPointsFacet()), ADD, p);
        bytes4[] memory v = new bytes4[](1);
        v[0] = RhPointsViewFacet.rhPointsOf.selector;
        cuts[1] = IDiamond.FacetCut(address(new RhPointsViewFacet()), ADD, v);
        cutIn(cuts, address(new RhPointsInit()), abi.encodeCall(RhPointsInit.initRhPoints, ()));

        weth = new TestMemeToken("Wrapped Ether (test)", "WETH", 18, 1e40, address(this));
        factory = new MockV2Factory();
        IDiamond.FacetCut[] memory cc = new IDiamond.FacetCut[](5);
        bytes4[] memory c1 = new bytes4[](1);
        c1[0] = RhCallsFacet.rhCall.selector;
        bytes4[] memory c2 = new bytes4[](2);
        c2[0] = RhCallsHopFacet.rhHop.selector;
        c2[1] = RhCallsHopFacet.rhSettleHop.selector;
        bytes4[] memory c3 = new bytes4[](3);
        c3[0] = RhCallsSettleFacet.rhObserve.selector;
        c3[1] = RhCallsSettleFacet.rhObserveMany.selector;
        c3[2] = RhCallsSettleFacet.rhSettleCall.selector;
        bytes4[] memory c4 = new bytes4[](1);
        c4[0] = RhCommunityAdminFacet.rhTokenSetListed.selector;
        cc[0] = IDiamond.FacetCut(address(new RhCallsFacet()), ADD, c1);
        cc[1] = IDiamond.FacetCut(address(new RhCallsHopFacet()), ADD, c2);
        cc[2] = IDiamond.FacetCut(address(new RhCallsSettleFacet()), ADD, c3);
        cc[3] = IDiamond.FacetCut(address(new RhCommunityAdminFacet()), ADD, c4);
        bytes4[] memory c5 = new bytes4[](2);
        c5[0] = RhCallsReactFacet.rhHopReact.selector;
        c5[1] = RhCallsReactFacet.rhHopComment.selector;
        cc[4] = IDiamond.FacetCut(address(new RhCallsReactFacet()), ADD, c5);
        cutIn(cc, address(new RhCallsInit()), abi.encodeCall(RhCallsInit.initRhCalls, (address(weth), address(factory))));
    }

    /// @dev A fresh token with a 10-WETH pool whose owner() is renounced, listed by the owner.
    function _token() internal returns (address token, address pair) {
        TestMemeToken t = new TestMemeToken("T", "T", 18, 1e40, address(this));
        t.transferOwnership(address(0));
        pair = factory.createPair(address(t), address(weth));
        MockV2Pair pr = MockV2Pair(pair);
        weth.approve(pair, 10 ether);
        t.approve(pair, 10_000_000 ether);
        uint256 w = 10 ether;
        uint256 m = 10_000_000 ether;
        (uint256 a0, uint256 a1) = pr.token0() == address(weth) ? (w, m) : (m, w);
        pr.addLiquidity(a0, a1, address(this));
        token = address(t);
        RhCommunityAdminFacet(diamond).rhTokenSetListed(token, true);
    }

    function _callData() internal returns (bytes memory) {
        (address token, address pair) = _token();
        return abi.encodeCall(RhCallsFacet.rhCall, (token, pair, keccak256("n"), 1, 0, true));
    }

    function _relayCall(uint256 account) internal {
        bytes memory data = _callData();
        vm.prank(operator);
        acc.rhRelay(account, data);
    }

    function _ownCall(address wallet) internal {
        bytes memory data = _callData();
        vm.prank(wallet);
        (bool ok, bytes memory ret) = diamond.call(data);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }

    /// @dev F2: the operator relays rhCall for the owner's account until the spam trap trips. The flag is
    ///      only a review request: no strike, ever, through a relay.
    function test_TheOperatorNeverStrikesTheOwnersAccountThroughTheSpamTrap() public {
        uint256 boss = acc.rhJoin("boss", ADULT, ""); // the diamond owner's own account
        for (uint256 i; i < 4; ++i) _relayCall(boss);
        bytes memory data = _callData();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountsModuleEvents.RhFlagForReview(boss, SPAM, RH_REVIEW_RELAYED);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallSpam(boss, false);
        vm.prank(operator);
        acc.rhRelay(boss, data);
        assertTrue(views.rhIsActive(boss), "not struck by the operator");
        assertEq(views.rhAccountStanding(boss).strikes, 0);
    }

    /// @dev The operator gains no strike power over anyone: a relayed spam trap never strikes.
    function test_TheOperatorNeverStrikesAnyoneThroughARelay() public {
        uint256 a = join(ALICE, "alice");
        for (uint256 i; i < 5; ++i) _relayCall(a);
        assertTrue(views.rhIsActive(a));
        assertEq(views.rhAccountStanding(a).strikes, 0);
    }

    /// @dev The site's spam trap stands for a wallet's own calls on an account that is not protected.
    function test_AWalletsOwnSpamStillStrikes() public {
        uint256 a = join(ALICE, "alice");
        for (uint256 i; i < 4; ++i) _ownCall(alice);
        bytes memory data = _callData();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallSpam(a, true);
        vm.prank(alice);
        (bool ok,) = diamond.call(data);
        assertTrue(ok);
        assertFalse(views.rhIsActive(a));
        assertEq(views.rhAccountStanding(a).strikes, 1);
    }

    /// @dev Even the owner's own wallet tripping the trap only asks for a review: a protected account.
    function test_AProtectedAccountIsOnlyFlaggedForReview() public {
        uint256 boss = acc.rhJoin("boss", ADULT, "");
        for (uint256 i; i < 4; ++i) _ownCall(address(this));
        bytes memory data = _callData();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountsModuleEvents.RhFlagForReview(boss, SPAM, RH_REVIEW_PROTECTED);
        (bool ok,) = diamond.call(data);
        assertTrue(ok);
        assertTrue(views.rhIsActive(boss));
    }

    /// @dev F2b: a moderator's strike is refused on a protected account, as a restriction is; and the owner
    ///      may lift any sanction, even one a protected account carries from before it was protected.
    function test_AStrikeIsRefusedOnAProtectedAccountAndTheOwnerLiftsAnySanction() public {
        address mod2 = makeAddr("mod2");
        adm.rhSetModerator(mod2, true);
        vm.prank(mod2);
        uint256 victim = acc.rhJoin("mod2", ADULT, "");
        uint256 boss = acc.rhJoin("boss", ADULT, "");
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, victim));
        mod.rhStrike(victim, keccak256("x"), true);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, boss));
        mod.rhStrike(boss, keccak256("x"), true);
        assertTrue(views.rhIsActive(victim) && views.rhIsActive(boss));

        // an account struck before its wallet became a moderator's
        uint256 a = join(ALICE, "alice");
        vm.prank(moderator);
        mod.rhStrike(a, keccak256("x"), false);
        adm.rhSetModerator(alice, true);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhProtectedAccount.selector, a));
        mod.rhUnrestrict(a);
        // the owner (no moderator here) lifts it
        mod.rhUnrestrict(a);
        assertTrue(views.rhIsActive(a));
        // and a stranger still may not
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, makeAddr("stranger")));
        mod.rhUnrestrict(a);
    }
}
