// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture, MockRhRelayTargetFacet} from "./RhAccountsFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused, ReentrantCall} from "../../contracts/libraries/LibGuard.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhAccountsFacet} from "../../contracts/sendrh/RhAccountsFacet.sol";
import {RhAccountsProfileFacet} from "../../contracts/sendrh/RhAccountsProfileFacet.sol";

contract RhAccountsRelayTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    uint256 internal constant BOB = 0xB0B;
    address internal alice = vm.addr(ALICE);
    address internal bob = vm.addr(BOB);
    uint256 internal email; // an email account with no wallet

    function setUp() public {
        setUpRh(false);
        join(ALICE, "alice"); // 1
        join(BOB, "bob"); // 2
        vm.prank(operator);
        email = acc.rhVouch("erin", ADULT, "", noConsent()); // 3
        bytes4[] memory s = new bytes4[](5);
        s[0] = MockRhRelayTargetFacet.mockRhWhoAmI.selector;
        s[1] = MockRhRelayTargetFacet.mockRhBoom.selector;
        s[2] = MockRhRelayTargetFacet.mockRhEmptyRevert.selector;
        s[3] = MockRhRelayTargetFacet.mockRhNest.selector;
        s[4] = MockRhRelayTargetFacet.mockRhWalletOnly.selector;
        adm.rhSetRelayable(s, true);
    }

    function _relay(uint256 account, bytes memory call) internal returns (bytes memory) {
        vm.prank(operator);
        return acc.rhRelay(account, call);
    }

    function _whoAmICall() internal pure returns (bytes memory) {
        return abi.encodeCall(MockRhRelayTargetFacet.mockRhWhoAmI, ());
    }

    // ------------------------------------------------------------------
    // allowed
    // ------------------------------------------------------------------

    function test_TheRelayActsForTheAccount() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhRelayed(email, operator, MockRhRelayTargetFacet.mockRhWhoAmI.selector);
        bytes memory ret = _relay(email, _whoAmICall());
        (uint256 account, uint256 relayedNow) = abi.decode(ret, (uint256, uint256));
        assertEq(account, email, "actor() is the relayed account");
        assertEq(relayedNow, email);
        // a wallet account too: the game server relays its social taps
        ret = _relay(2, _whoAmICall());
        (account,) = abi.decode(ret, (uint256, uint256));
        assertEq(account, 2);
    }

    function test_NothingIsLeftBehind() public {
        _relay(email, _whoAmICall());
        vm.prank(alice);
        (uint256 account, uint256 relayedNow) = target.mockRhWhoAmI();
        assertEq(account, 1, "a wallet acts for its own account again");
        assertEq(relayedNow, 0, "the relayed account is cleared");
        // a self-call outside a relay acts for nobody
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, diamond));
        target.mockRhWhoAmI();
        // and after a relay that reverted
        vm.prank(operator);
        vm.expectRevert();
        acc.rhRelay(email, abi.encodeCall(MockRhRelayTargetFacet.mockRhBoom, ()));
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, diamond));
        target.mockRhWhoAmI();
    }

    function test_EveryRelaySafeFunctionOfTheModule() public {
        // an email account sets itself up through the game server
        _relay(email, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("Erin_E")));
        assertEq(views.rhAccount(email).handle, "Erin_E");
        LibRhAccounts.Profile memory p;
        p.bio = keccak256("salt|gm");
        _relay(email, abi.encodeCall(RhAccountsProfileFacet.rhSetProfile, (p)));
        (LibRhAccounts.Profile memory got,) = views.rhAccountProfile(email);
        assertEq(got.bio, p.bio);
        _relay(email, abi.encodeCall(RhAccountsProfileFacet.rhSetWallStyle, (RH_COLOUR_SET | 0xc6f000, RH_COLOUR_SET | 0x0b0d08)));
        (, LibRhAccounts.WallStyle memory w) = views.rhAccountProfile(email);
        assertEq(w.accent, RH_COLOUR_SET | 0xc6f000);
        _relay(email, abi.encodeCall(RhAccountsFacet.rhAcceptTerms, ()));
        assertEq(views.rhAccount(email).termsVersion, bytes32("2026-10-23"));
        _relay(email, abi.encodeCall(RhAccountsFacet.rhShareTicket, (true)));
        assertTrue(views.rhAccountTicket(email).shared);
        address[] memory codes = new address[](2);
        (, codes[0]) = codeKey("ERINCODE1");
        (, codes[1]) = codeKey("ERINCODE2");
        _relay(email, abi.encodeCall(RhAccountsFacet.rhInviteAdd, (codes)));
        assertEq(views.rhInviteCode(codes[0]).owner, email);
        assertEq(views.rhAccountTicket(email).codesTotal, 2);
        assertEq(points(email), 30, "customize, once that day");
    }

    // ------------------------------------------------------------------
    // refused
    // ------------------------------------------------------------------

    function test_OnlyAnOperatorRelays() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        acc.rhRelay(1, _whoAmICall());
    }

    function test_RefusedSelectorsAndAccounts() public {
        bytes memory joinCall = abi.encodeCall(RhAccountsFacet.rhJoin, ("x", ADULT, ""));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhAccountsFacet.rhJoin.selector));
        acc.rhRelay(1, joinCall);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, bytes4(0)));
        acc.rhRelay(1, hex"1234");
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, bytes4(0)));
        acc.rhRelay(1, "");
        bytes memory relayCall = abi.encodeCall(RhAccountsFacet.rhRelay, (1, _whoAmICall()));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhAccountsFacet.rhRelay.selector));
        acc.rhRelay(1, relayCall);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 9));
        acc.rhRelay(9, _whoAmICall());
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 0));
        acc.rhRelay(0, _whoAmICall());
    }

    function test_TheRelayTakesNoValue() public {
        vm.deal(operator, 1 ether);
        vm.prank(operator);
        (bool ok,) = diamond.call{value: 1}(abi.encodeCall(RhAccountsFacet.rhRelay, (1, _whoAmICall())));
        assertFalse(ok);
        assertEq(diamond.balance, 0);
    }

    function test_RevertsBubbleUnchanged() public {
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(MockRhRelayTargetFacet.MockRhBoom.selector, email, "boom"));
        acc.rhRelay(email, abi.encodeCall(MockRhRelayTargetFacet.mockRhBoom, ()));
        vm.prank(operator);
        vm.expectRevert(bytes(""));
        acc.rhRelay(email, abi.encodeCall(MockRhRelayTargetFacet.mockRhEmptyRevert, ()));
        // the module's own refusals come through as they are
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhHandleTaken.selector, "ALICE"));
        acc.rhRelay(email, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("ALICE")));
        vm.prank(moderator);
        mod.rhStrike(email, keccak256("spam"), false);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, email, uint64(T0 + 1 days)));
        acc.rhRelay(email, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("erin2")));
    }

    function test_NoNesting() public {
        bytes memory inner = _whoAmICall();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ReentrantCall.selector, bytes32("sendrh.relay")));
        acc.rhRelay(1, abi.encodeCall(MockRhRelayTargetFacet.mockRhNest, (2, inner)));
    }

    function test_ARelayNeverHasAWalletsAuthority() public {
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhRelay(1, abi.encodeCall(MockRhRelayTargetFacet.mockRhWalletOnly, ()));
    }

    function test_ThePausesOfTheRelayAndTheModule() public {
        admin.adminSetPaused("sendrh.relay", true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.relay")));
        acc.rhRelay(1, _whoAmICall());
        admin.adminSetPaused("sendrh.relay", false);
        admin.adminSetPaused("sendrh.accounts", true);
        _relay(1, _whoAmICall()); // the relay itself runs
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.accounts")));
        acc.rhRelay(1, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("alicia")));
    }

    // ------------------------------------------------------------------
    // the owner's switches
    // ------------------------------------------------------------------

    function test_SetRelayableRules() public {
        bytes4[] memory s = new bytes4[](1);
        s[0] = RhAccountsFacet.rhRelay.selector;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, RhAccountsFacet.rhRelay.selector));
        adm.rhSetRelayable(s, true);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, RhAccountsFacet.rhRelay.selector));
        adm.rhSetRelayable(s, false);
        s[0] = 0xdeadbeef;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, bytes4(0xdeadbeef)));
        adm.rhSetRelayable(s, true);
        adm.rhSetRelayable(s, false); // un-marking an unknown selector is harmless
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        adm.rhSetRelayable(s, false);

        s[0] = RhAccountsFacet.rhSetHandle.selector;
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhRelayableSet(RhAccountsFacet.rhSetHandle.selector, false);
        adm.rhSetRelayable(s, false);
        assertFalse(views.rhIsRelayable(s[0]));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, s[0]));
        acc.rhRelay(1, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("alicia")));
    }

    function test_Roles() public {
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadWallet.selector, address(0)));
        adm.rhSetOperator(address(0), true);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadWallet.selector, diamond));
        adm.rhSetOperator(diamond, true);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadWallet.selector, diamond));
        adm.rhSetModerator(diamond, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        adm.rhSetOperator(alice, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        adm.rhSetModerator(alice, true);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhOperatorSet(operator, false);
        adm.rhSetOperator(operator, false);
        assertFalse(views.rhIsOperator(operator));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, operator));
        acc.rhRelay(1, _whoAmICall());
        adm.rhSetModerator(moderator, false);
        assertFalse(views.rhIsModerator(moderator));
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, moderator));
        mod.rhStrike(1, 0, false);
    }

    /// @dev The init names the owner running the cut as an operator.
    function test_TheOwnerRelaysOnlyWhileNamed() public {
        _relayAs(owner, 1); // named by the init
        adm.rhSetOperator(owner, false);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, owner));
        acc.rhRelay(1, _whoAmICall());
    }

    function _relayAs(address who, uint256 account) internal {
        vm.prank(who);
        acc.rhRelay(account, _whoAmICall());
    }
}
