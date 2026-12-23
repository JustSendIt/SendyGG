// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture, MockRh1271Wallet} from "./RhAccountsFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhAccountsLinkFacet} from "../../contracts/sendrh/RhAccountsLinkFacet.sol";

contract RhAccountsLinkTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    uint256 internal constant BOB = 0xB0B;
    uint256 internal constant CAROL = 0xCA201;
    uint256 internal constant DAVE = 0xDA7E;
    uint256 internal constant ERIN = 0xE121;
    address internal alice = vm.addr(ALICE);
    address internal bob = vm.addr(BOB);
    address internal carol = vm.addr(CAROL);
    address internal dave = vm.addr(DAVE);
    address internal erin = vm.addr(ERIN);

    uint256 internal constant SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;

    function setUp() public {
        setUpRh(false);
        // account 1, alice its founding wallet: made the day before, so a
        // wallet linked at T0 is not a founding one and the join's connect
        // points were another UTC day's
        vm.warp(T0 - 1 days);
        join(ALICE, "alice");
        vm.warp(T0);
    }

    function _link(address by, uint256 walletPk) internal {
        RhWalletConsent memory c = consent(walletPk, views.rhAccountOf(by), block.timestamp + 10 minutes);
        vm.prank(by);
        link.rhLinkWallet(c);
    }

    // ------------------------------------------------------------------
    // linking with the wallet's signature
    // ------------------------------------------------------------------

    function test_LinkWithTheWalletsSignature() public {
        RhWalletConsent memory c = consent(BOB, 1, T0 + 10 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhConsentUsed(bob, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhWalletLinked(1, bob);
        vm.prank(alice);
        link.rhLinkWallet(c);
        address[] memory w = views.rhAccountWallets(1);
        assertEq(w.length, 2);
        assertEq(w[0], alice);
        assertEq(w[1], bob);
        assertEq(views.rhAccountOf(bob), 1);
        assertEq(views.rhAccount(1).primary, alice, "the first wallet stays primary");
        assertEq(views.rhConsentNonce(bob), 1);
        assertEq(points(1), 150, "an empty wallet earns no connect points");
    }

    function test_ConnectPointsNeedSendAndAnActiveAccount() public {
        uint256 start = points(1);
        giveSend(bob, 1 ether); // ledger SEND
        _link(alice, BOB);
        assertEq(points(1), start + 150, "a holder wallet pays connect_wallet");
        assertTrue(pts.mockRhRefSpent(connectRef(bob)));

        // ERC-20 $SEND in the wallet counts too, but connect_wallet pays once a UTC day
        sendToken.transfer(carol, 1 ether);
        _link(alice, CAROL);
        assertEq(points(1), start + 150, "capped at one a day");
        assertFalse(pts.mockRhRefSpent(connectRef(carol)), "a capped award leaves its ref unspent");
        vm.warp(T0 + 1 days);
        sendToken.transfer(dave, 1);
        _link(alice, DAVE);
        assertEq(points(1), start + 300, "the next day it pays again");

        // a read-only account may still link, but earns nothing for it
        vm.warp(T0 + 2 days);
        vm.prank(moderator);
        mod.rhStrike(1, keccak256("spam"), false);
        giveSend(erin, 1 ether);
        _link(alice, ERIN);
        assertEq(views.rhAccountOf(erin), 1);
        assertEq(points(1), start + 300, "points for linking are withheld while read-only");
    }

    function test_ConsentReplayWrongSignerAndExpiry() public {
        RhWalletConsent memory c = consent(BOB, 1, T0 + 10 minutes);
        vm.prank(alice);
        link.rhLinkWallet(c);
        vm.prank(alice);
        link.rhUnlinkWallet(bob);
        // the same consent again: its nonce is spent
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, bob));
        link.rhLinkWallet(c);

        // signed by another key
        RhWalletConsent memory wrong = consent(BOB, 1, T0 + 10 minutes);
        wrong.signature = sign(CAROL, views.rhLinkDigest(1, bob, 1, T0 + 10 minutes));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, bob));
        link.rhLinkWallet(wrong);

        // a consent to another account
        join(CAROL, "carol"); // account 2
        RhWalletConsent memory other = consent(BOB, 2, T0 + 10 minutes);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, bob));
        link.rhLinkWallet(other);

        // the malleable twin of a good signature
        RhWalletConsent memory good = consent(BOB, 1, T0 + 10 minutes);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(BOB, views.rhLinkDigest(1, bob, 1, T0 + 10 minutes));
        RhWalletConsent memory twin = good;
        twin.signature = abi.encodePacked(r, bytes32(SECP256K1_N - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, bob));
        link.rhLinkWallet(twin);

        // expired
        vm.warp(T0 + 10 minutes + 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhConsentExpired.selector, T0 + 10 minutes));
        link.rhLinkWallet(good);
        // a fresh one works
        _link(alice, BOB);
        assertEq(views.rhAccountOf(bob), 1);
    }

    function test_CancelledConsentsAreVoid() public {
        RhWalletConsent memory c = consent(BOB, 1, T0 + 10 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhConsentsCancelled(bob, 1);
        vm.prank(bob);
        link.rhCancelConsents();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, bob));
        link.rhLinkWallet(c);
    }

    function test_AContractWalletConsentsByErc1271() public {
        MockRh1271Wallet safe = new MockRh1271Wallet(dave);
        address wallet = address(safe);
        uint256 deadline = T0 + 10 minutes;
        RhWalletConsent memory c;
        c.wallet = wallet;
        c.deadline = deadline;
        c.signature = sign(CAROL, views.rhLinkDigest(1, wallet, 0, deadline));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, wallet));
        link.rhLinkWallet(c);
        c.signature = sign(DAVE, views.rhLinkDigest(1, wallet, 0, deadline));
        vm.prank(alice);
        link.rhLinkWallet(c);
        assertEq(views.rhAccountOf(wallet), 1);
        // and it acts for the account
        vm.warp(T0 + 1 days);
        safe.exec(diamond, abi.encodeCall(RhAccountsLinkFacet.rhUnlinkWallet, (wallet)));
        assertEq(views.rhAccountOf(wallet), 0);
    }

    // ------------------------------------------------------------------
    // linking by offer and acceptance
    // ------------------------------------------------------------------

    function test_OfferAndAccept() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit RhLinkOffered(1, bob, uint64(T0 + 10 minutes));
        vm.prank(alice);
        link.rhLinkOffer(bob);
        (uint256 account, uint64 expiresAt) = views.rhLinkOfferOf(bob);
        assertEq(account, 1);
        assertEq(expiresAt, T0 + 10 minutes);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNoLinkOffer.selector, bob, 2));
        link.rhLinkAccept(2);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhNoLinkOffer.selector, carol, 1));
        link.rhLinkAccept(1);

        vm.warp(T0 + 10 minutes);
        vm.prank(bob);
        link.rhLinkAccept(1);
        assertEq(views.rhAccountOf(bob), 1);
        (account,) = views.rhLinkOfferOf(bob);
        assertEq(account, 0, "the offer is used up");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNoLinkOffer.selector, bob, 1));
        link.rhLinkAccept(1);
    }

    function test_AnOfferStandsTenMinutes() public {
        vm.prank(alice);
        link.rhLinkOffer(bob);
        vm.warp(T0 + 10 minutes + 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhLinkOfferExpired.selector, uint64(T0 + 10 minutes)));
        link.rhLinkAccept(1);
    }

    function test_OfferRefusals() public {
        join(BOB, "bob");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTaken.selector, bob, 2));
        link.rhLinkOffer(bob);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadWallet.selector, address(0)));
        link.rhLinkOffer(address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadWallet.selector, diamond));
        link.rhLinkOffer(diamond);
        vm.prank(diamond);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        link.rhLinkAccept(1);
        // an offered wallet that joined elsewhere meanwhile
        vm.prank(alice);
        link.rhLinkOffer(carol);
        join(CAROL, "carol");
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTaken.selector, carol, 3));
        link.rhLinkAccept(1);
    }

    function test_AtMostFiveWallets() public {
        _link(alice, BOB);
        _link(alice, CAROL);
        _link(alice, DAVE);
        vm.prank(alice);
        link.rhLinkOffer(erin); // offered while there is room
        _link(alice, 0xF00D); // the fifth
        assertEq(views.rhAccountWallets(1).length, 5);
        RhWalletConsent memory c = consent(0xBEEF, 1, T0 + 10 minutes);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhTooManyWallets.selector, 1));
        link.rhLinkWallet(c);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhTooManyWallets.selector, 1));
        link.rhLinkOffer(vm.addr(0xBEEF));
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(RhTooManyWallets.selector, 1));
        link.rhLinkAccept(1);
    }

    // ------------------------------------------------------------------
    // which wallet may vouch
    // ------------------------------------------------------------------

    function test_ANewWalletVouchesOnlyAfterADay() public {
        assertTrue(views.rhCanVouch(alice), "the founding wallet");
        _link(alice, BOB);
        assertFalse(views.rhCanVouch(bob));
        RhWalletConsent memory c = consent(CAROL, 1, T0 + 1 days + 10 minutes);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTooNew.selector, bob, T0 + 1 days));
        link.rhLinkWallet(c);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTooNew.selector, bob, T0 + 1 days));
        link.rhLinkOffer(carol);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTooNew.selector, bob, T0 + 1 days));
        link.rhUnlinkWallet(bob);
        vm.warp(T0 + 1 days);
        assertTrue(views.rhCanVouch(bob));
        vm.prank(bob);
        link.rhLinkWallet(c);
        assertEq(views.rhAccountOf(carol), 1);
        assertFalse(views.rhCanVouch(dave), "not a wallet of any account");
    }

    function test_AFoundingWalletOfAnEmailAccountVouches() public {
        RhWalletConsent memory c = consent(BOB, 0, T0 + 10 minutes);
        vm.prank(operator);
        uint256 id = acc.rhVouch("bob", ADULT, "", c);
        assertTrue(views.rhCanVouch(bob), "linked at the account's founding");
        _link(bob, CAROL);
        assertEq(views.rhAccountOf(carol), id);
    }

    // ------------------------------------------------------------------
    // unlinking and the primary wallet
    // ------------------------------------------------------------------

    function test_UnlinkRules() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhLastWallet.selector, alice));
        link.rhUnlinkWallet(alice);
        _link(alice, BOB);
        _link(alice, CAROL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhPrimaryWallet.selector, alice));
        link.rhUnlinkWallet(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotLinked.selector, dave, 1));
        link.rhUnlinkWallet(dave);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhWalletUnlinked(1, bob);
        vm.prank(alice);
        link.rhUnlinkWallet(bob);
        address[] memory w = views.rhAccountWallets(1);
        assertEq(w.length, 2);
        assertEq(w[0], alice);
        assertEq(w[1], carol, "the others keep their order");
        assertEq(views.rhAccountOf(bob), 0);
        assertEq(views.rhAccount(1).linkedAt.length, 2);
        // an unlinked wallet is free to join or be linked again
        assertEq(join(BOB, "bob"), 2);
        // a vouching wallet may unlink itself
        vm.warp(T0 + 1 days);
        vm.prank(carol);
        link.rhUnlinkWallet(carol);
        assertEq(views.rhAccountWallets(1).length, 1);
    }

    function test_ThePrimaryChoosesTheNextPrimary() public {
        _link(alice, BOB);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNotPrimary.selector, bob));
        link.rhSetPrimary(bob);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotLinked.selector, carol, 1));
        link.rhSetPrimary(carol);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhPrimarySet(1, bob);
        vm.prank(alice);
        link.rhSetPrimary(bob);
        assertEq(views.rhAccount(1).primary, bob);
        // now alice may go, once bob may vouch
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTooNew.selector, bob, T0 + 1 days));
        link.rhUnlinkWallet(alice);
        vm.prank(alice);
        link.rhUnlinkWallet(alice); // the founding wallet unlinks itself
        assertEq(views.rhAccountWallets(1)[0], bob);
        assertEq(views.rhAccount(1).primary, bob);
    }

    function test_WalletFunctionsRefuseSelfCallsAndRelays() public {
        RhWalletConsent memory c = consent(BOB, 1, T0 + 10 minutes);
        vm.startPrank(diamond);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        link.rhLinkWallet(c);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        link.rhLinkOffer(bob);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        link.rhUnlinkWallet(alice);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        link.rhSetPrimary(alice);
        vm.stopPrank();
        bytes memory call = abi.encodeCall(RhAccountsLinkFacet.rhLinkOffer, (bob));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, RhAccountsLinkFacet.rhLinkOffer.selector));
        acc.rhRelay(1, call);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, bob));
        link.rhLinkOffer(carol);
    }

    function test_PauseStopsLinkingButNeverUnlinking() public {
        _link(alice, BOB);
        RhWalletConsent memory c = consent(CAROL, 1, T0 + 10 minutes);
        admin.adminSetPaused("sendrh.accounts", true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.accounts"));
        vm.prank(alice);
        vm.expectRevert(paused);
        link.rhLinkWallet(c);
        vm.prank(alice);
        vm.expectRevert(paused);
        link.rhLinkOffer(carol);
        vm.prank(alice);
        link.rhSetPrimary(bob);
        vm.prank(alice);
        link.rhUnlinkWallet(alice);
        assertEq(views.rhAccountWallets(1).length, 1);
    }

    // ------------------------------------------------------------------
    // email accounts: the operator stands in for the password
    // ------------------------------------------------------------------

    function test_TheOperatorManagesAnEmailAccountsWallets() public {
        vm.prank(operator);
        uint256 id = acc.rhVouch("erin", ADULT, "", noConsent()); // account 2, no wallet
        RhWalletConsent memory c = consent(BOB, id, T0 + 10 minutes);
        vm.prank(operator);
        link.rhVouchLink(id, c);
        assertEq(views.rhAccount(id).primary, bob);
        vm.prank(operator);
        link.rhVouchOffer(id, carol);
        vm.prank(carol);
        link.rhLinkAccept(id);
        assertEq(views.rhAccountWallets(id).length, 2);

        // the operator may unlink the primary: the oldest remaining becomes primary
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhPrimarySet(id, carol);
        vm.prank(operator);
        link.rhVouchUnlink(id, bob);
        assertEq(views.rhAccount(id).primary, carol);
        // and the last wallet: the email stays the way in
        vm.prank(operator);
        link.rhVouchUnlink(id, carol);
        assertEq(views.rhAccountWallets(id).length, 0);
        assertEq(views.rhAccount(id).primary, address(0));

        // never a wallet account, never for anyone but an operator
        RhWalletConsent memory d = consent(DAVE, 1, T0 + 10 minutes);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotVouched.selector, 1));
        link.rhVouchLink(1, d);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotVouched.selector, 1));
        link.rhVouchOffer(1, dave);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotVouched.selector, 1));
        link.rhVouchUnlink(1, alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        link.rhVouchUnlink(id, carol);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 9));
        link.rhVouchOffer(9, dave);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotLinked.selector, dave, id));
        link.rhVouchUnlink(id, dave);
    }

    function test_AnEmailAccountsWalletCannotRemoveItsPrimary() public {
        RhWalletConsent memory c = consent(BOB, 0, T0 + 10 minutes);
        vm.prank(operator);
        uint256 id = acc.rhVouch("bob", ADULT, "", c);
        _link(bob, CAROL);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhPrimaryWallet.selector, bob));
        link.rhUnlinkWallet(bob);
        vm.prank(bob);
        link.rhUnlinkWallet(carol);
        assertEq(views.rhAccountWallets(id).length, 1);
    }
}
