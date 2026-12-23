// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhAccountsFacet} from "../../contracts/sendrh/RhAccountsFacet.sol";
import {RhModerationFacet} from "../../contracts/sendrh/RhModerationFacet.sol";
import {RhWallFacet} from "../../contracts/sendrh/RhWallFacet.sol";
import {RhCommunityHooksFacet} from "../../contracts/sendrh/RhCommunityHooksFacet.sol";
import {RhSquadFacet} from "../../contracts/sendrh/RhSquadFacet.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";

/**
 * @dev Regressions for the reviews of rhAccounts (2026-10-28): probation at
 *      term (security #5, proof: ReviewSecProbation), the relay's limits and
 *      opt-in, invites while read-only, the standing view's level (fidelity
 *      #17), a background-only Wall Style change (fidelity #12) and the
 *      second connect token (fidelity #13).
 */
contract RhAccountsRegressionTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    uint256 internal constant BOB = 0xB0B;
    uint256 internal constant SEND = 2; // LibLedger.SEND
    address internal alice = vm.addr(ALICE);
    address internal bob = vm.addr(BOB);
    address internal treasury = makeAddr("treasury");

    function setUp() public {
        setUpRh(false);
        join(ALICE, "alice"); // 1
        join(BOB, "bob"); // 2
        admin.adminSetTreasury(treasury);
    }

    function _strike(uint256 account) internal {
        vm.prank(moderator);
        mod.rhStrike(account, keccak256("x"), false);
    }

    // ------------------------------------------------------------------
    // security #5: probation at term reads the holding (proof: ReviewSecProbation F6)
    // ------------------------------------------------------------------

    /// @dev Alice buys out a week's sanction with 1,000,000 SEND held, sells it all the same minute and waits
    ///      out the term with nobody checking. The check at term reads her holding: the sanction comes back,
    ///      doubled, as a broken probation would.
    function test_ASaleNobodyCheckedInTimeBreaksProbationAtTerm() public {
        giveSend(alice, 1_000_000 ether);
        _strike(1);
        vm.warp(T0 + 1 days);
        _strike(1); // a week
        vm.prank(alice);
        mod.rhBuyOut(type(uint256).max);
        uint256 floor = views.rhAccountStanding(1).floor;
        uint256 all = ledger.balanceOf(alice, SEND);
        vm.prank(alice);
        ledger.transfer(bob, SEND, all); // "sell" it all
        uint64 holdUntil = views.rhAccountStanding(1).holdUntil;
        vm.warp(holdUntil);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhProbationBroken(1, uint64(holdUntil + 14 days), 0, floor);
        vm.prank(makeAddr("anyone"));
        assertEq(mod.rhProbationCheck(1), RH_PROBATION_BROKEN, "a full sale is never forgiven at term");
        assertFalse(views.rhIsActive(1));
        assertEq(views.rhAccountStanding(1).until, holdUntil + 14 days, "back, doubled");
        // later still, the same
        assertEq(mod.rhProbationCheck(1), RH_PROBATION_NONE);
    }

    /// @dev Held to term (and at term), probation clears, even when the check comes late.
    function test_HeldToTermProbationClears() public {
        giveSend(alice, 1_000_000 ether);
        _strike(1);
        vm.prank(alice);
        mod.rhBuyOut(type(uint256).max);
        vm.warp(views.rhAccountStanding(1).holdUntil + 30 days);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhProbationCleared(1);
        assertEq(mod.rhProbationCheck(1), RH_PROBATION_CLEARED);
        assertTrue(views.rhIsActive(1));
    }

    // ------------------------------------------------------------------
    // fidelity #17: the standing's level while read-only
    // ------------------------------------------------------------------

    /// @dev A moderator's lift during probation clears the level; a probation broken after it brings the
    ///      sanction back with no level of its own. The view reads level 1.
    function test_TheLevelReadsAtLeastOneWhileReadOnly() public {
        giveSend(alice, 1_000_000 ether);
        _strike(1);
        vm.prank(alice);
        mod.rhBuyOut(type(uint256).max);
        vm.prank(moderator);
        mod.rhUnrestrict(1); // the stored level goes to 0
        assertEq(views.rhAccountStanding(1).level, 0, "active: no level");
        uint256 sold = ledger.balanceOf(alice, SEND) - views.rhAccountStanding(1).floor / 2;
        vm.prank(alice);
        ledger.transfer(bob, SEND, sold);
        assertEq(mod.rhProbationCheck(1), RH_PROBATION_BROKEN);
        RhStandingView memory s = views.rhAccountStanding(1);
        assertTrue(s.readOnly);
        assertEq(s.level, 1, "read-only reads at least level 1");
    }

    // ------------------------------------------------------------------
    // the relay
    // ------------------------------------------------------------------

    /// @dev The diamond-only hooks trust `msg.sender == address(this)`; inside a relay that is the operator.
    ///      setRelayable refuses every one (each pinned to the facet that serves it) and the relay itself.
    function test_SetRelayableRefusesTheDiamondOnlyHooks() public {
        assertEq(LibRhAccounts.FLAG_ACCOUNT_SELECTOR, RhModerationFacet.rhFlagAccount.selector);
        assertEq(LibRhAccounts.MODULE_POST_SELECTOR, RhWallFacet.rhSocialModulePost.selector);
        assertEq(LibRhAccounts.SPACE_ON_WALL_SELECTOR, RhCommunityHooksFacet.rhSpaceOnWall.selector);
        assertEq(LibRhAccounts.COMMUNITY_ON_CALL_SELECTOR, RhCommunityHooksFacet.rhCommunityOnCall.selector);
        assertEq(LibRhAccounts.SPACE_CREDIT_SELECTOR, RhCommunityHooksFacet.rhSpaceCredit.selector);
        assertEq(LibRhAccounts.SQUAD_CREDIT_SELECTOR, RhSquadFacet.rhSquadCredit.selector);
        assertEq(LibRhAccounts.RELAY_SELECTOR, RhAccountsFacet.rhRelay.selector);
        bytes4[7] memory hooks = [
            RhModerationFacet.rhFlagAccount.selector,
            RhWallFacet.rhSocialModulePost.selector,
            RhCommunityHooksFacet.rhSpaceOnWall.selector,
            RhCommunityHooksFacet.rhCommunityOnCall.selector,
            RhCommunityHooksFacet.rhSpaceCredit.selector,
            RhSquadFacet.rhSquadCredit.selector,
            RhAccountsFacet.rhRelay.selector
        ];
        for (uint256 i; i < hooks.length; ++i) {
            bytes4[] memory one = new bytes4[](1);
            one[0] = hooks[i];
            vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, hooks[i]));
            adm.rhSetRelayable(one, true);
            assertFalse(views.rhIsRelayable(hooks[i]));
        }
        // the operator can't reach rhFlagAccount through the relay
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhModerationFacet.rhFlagAccount.selector));
        acc.rhRelay(2, abi.encodeCall(RhModerationFacet.rhFlagAccount, (2, "x")));
    }

    /// @dev A wallet account is opted in from rhJoin; it may turn the relay off from its own wallet, and back on.
    function test_AWalletAccountMayTurnTheRelayOff() public {
        assertTrue(views.rhAccount(1).relayOptIn, "opted in at rhJoin");
        vm.prank(operator);
        acc.rhRelay(1, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("Alice")));

        vm.expectEmit(true, true, true, true, diamond);
        emit RhRelayOptIn(1, false);
        vm.prank(alice);
        acc.rhSetRelayOptIn(false);
        assertFalse(views.rhAccount(1).relayOptIn);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhRelayOptedOut.selector, 1));
        acc.rhRelay(1, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("ALICE")));
        // its own wallet still acts
        vm.prank(alice);
        acc.rhSetHandle("ALICE");
        // only a wallet, never a relay or a self-call
        vm.prank(diamond);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhSetRelayOptIn(true);

        vm.prank(alice);
        acc.rhSetRelayOptIn(true);
        vm.prank(operator);
        acc.rhRelay(1, abi.encodeCall(RhAccountsFacet.rhSetHandle, ("alice")));
        assertEq(views.rhAccount(1).handle, "alice");
    }

    /// @dev An email account is always relayed: the game server is its way in.
    function test_AnEmailAccountIsAlwaysOptedIn() public {
        uint256 walletPk = 0xE3A11;
        vm.prank(operator);
        uint256 id = acc.rhVouch("mailer", ADULT, "", consent(walletPk, 0, T0 + 1 hours));
        assertTrue(views.rhAccount(id).relayOptIn);
        vm.prank(vm.addr(walletPk));
        vm.expectRevert(abi.encodeWithSelector(RhRelayAlwaysOn.selector, id));
        acc.rhSetRelayOptIn(false);
    }

    // ------------------------------------------------------------------
    // invites
    // ------------------------------------------------------------------

    function test_InvitesAreRefusedWhileReadOnly() public {
        _strike(1);
        (, address code) = codeKey("READONLY1");
        address[] memory codes = new address[](1);
        codes[0] = code;
        uint64 until = views.rhAccountStanding(1).until;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, 1, until));
        acc.rhInviteAdd(codes);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, 1, until));
        acc.rhRelay(1, abi.encodeCall(RhAccountsFacet.rhInviteAdd, (codes)));
        vm.warp(until);
        vm.prank(alice);
        acc.rhInviteAdd(codes);
        assertEq(views.rhAccountTicket(1).codesTotal, 1);
    }

    // ------------------------------------------------------------------
    // fidelity #12: a background-only Wall Style change keeps the accent
    // ------------------------------------------------------------------

    function test_ABackgroundOnlyChangeKeepsTheAccent() public {
        uint32 accent = RH_COLOUR_SET | 0xa0a0a0;
        uint32 bg = RH_COLOUR_SET | 0x4a4a4a;
        vm.prank(alice);
        prof.rhSetWallStyle(accent, 0);
        (bool bgOk, bool accentOk) = prof.rhWallStyleCheck(accent, bg);
        assertTrue(bgOk);
        assertFalse(accentOk, "the accent would not pass against the new background");
        // the site checks an accent only when one is sent: the background alone saves
        vm.prank(alice);
        prof.rhSetWallStyle(accent, bg);
        (, LibRhAccounts.WallStyle memory w) = views.rhAccountProfile(1);
        assertEq(w.accent, accent);
        assertEq(w.wallBg, bg);
        // a new accent is still judged against the background it will sit on
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhAccentTooDark.selector, RH_COLOUR_SET | 0xa0a0a1));
        prof.rhSetWallStyle(RH_COLOUR_SET | 0xa0a0a1, bg);
    }

    // ------------------------------------------------------------------
    // fidelity #13: connect_wallet pays for the owner's second token
    // ------------------------------------------------------------------

    function test_ConnectWalletPaysForTheSecondToken() public {
        TestMemeToken gwc = new TestMemeToken("GWC (test)", "GWC", 18, 1e30, address(this));
        vm.prank(alice);
        vm.expectRevert();
        adm.rhSetConnectToken(address(gwc));
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadWallet.selector, address(0xBEEF)));
        adm.rhSetConnectToken(address(0xBEEF));
        vm.expectEmit(true, true, true, true, diamond);
        emit RhConnectTokenSet(address(gwc));
        adm.rhSetConnectToken(address(gwc));
        assertEq(views.rhAccountsConfig().connectToken, address(gwc));

        vm.warp(T0 + 1 days); // the join's connect_wallet used today's one
        uint256 emptyPk = 0xE11;
        RhWalletConsent memory c = consent(emptyPk, 1, T0 + 2 days);
        vm.prank(alice);
        link.rhLinkWallet(c);
        assertFalse(pts.mockRhRefSpent(connectRef(vm.addr(emptyPk))), "a wallet holding neither pays nothing");

        vm.warp(T0 + 2 days);
        uint256 gwcPk = 0x6C;
        gwc.transfer(vm.addr(gwcPk), 1);
        uint256 before = points(1);
        c = consent(gwcPk, 1, T0 + 3 days);
        vm.prank(alice);
        link.rhLinkWallet(c);
        assertTrue(pts.mockRhRefSpent(connectRef(vm.addr(gwcPk))), "any $GWC pays, as on the site");
        assertEq(points(1), before + 150);
    }
}
