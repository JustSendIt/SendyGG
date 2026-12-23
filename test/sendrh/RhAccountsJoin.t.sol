// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhAccountsFacet} from "../../contracts/sendrh/RhAccountsFacet.sol";
import {RhAccountsProfileFacet} from "../../contracts/sendrh/RhAccountsProfileFacet.sol";
import {RhAccountsLinkFacet} from "../../contracts/sendrh/RhAccountsLinkFacet.sol";
import {RhModerationFacet} from "../../contracts/sendrh/RhModerationFacet.sol";
import {RhAccountsInit} from "../../contracts/sendrh/init/RhAccountsInit.sol";

contract RhAccountsJoinTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    uint256 internal constant BOB = 0xB0B;
    uint256 internal constant CAROL = 0xCA201;
    address internal alice = vm.addr(ALICE);
    address internal bob = vm.addr(BOB);
    address internal carol = vm.addr(CAROL);

    function setUp() public {
        setUpRh(true);
    }

    function _joinWith(address who, string memory handle, uint32 flags, string memory code) internal returns (uint256) {
        bytes memory sig = bytes(code).length == 0 ? bytes("") : inviteSig(code, who);
        vm.prank(who);
        return acc.rhJoin(handle, flags, sig);
    }

    /// @dev Signs first, so the expected revert is the join's.
    function _joinReverts(address who, string memory handle, uint32 flags, string memory code, bytes memory err) internal {
        bytes memory sig = inviteSig(code, who);
        vm.prank(who);
        vm.expectRevert(err);
        acc.rhJoin(handle, flags, sig);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSetsTheSiteDefaults() public view {
        RhAccountsConfigView memory c = views.rhAccountsConfig();
        assertEq(c.accounts, 0);
        assertTrue(c.inviteGate, "joining is by ticket");
        assertFalse(c.termsGate, "TOS_GATE is off by default");
        assertEq(c.termsVersion, bytes32("2026-10-23"));
        assertEq(c.buyOutPerDay, 122_000 ether);
        assertEq(c.buyOutPermanent, 4_880_000 ether);
        assertEq(c.buyOutPermanent, 40 * c.buyOutPerDay, "permanent = 40 days, as $1,000 = 40 x $25");
        assertEq(c.permanentHold, 40 days);
        assertEq(c.inviteGrant, 10);
        assertEq(c.adminCodeBatch, 100);
        assertEq(c.adminCodeMax, 1000);
        assertEq(c.maxWallets, 5);
        assertEq(c.linkOfferTtl, 10 minutes);
        assertEq(c.domainSeparator, views.rhDomainSeparator());
        assertTrue(views.rhIsOperator(owner), "the owner running the cut is the first operator");
        assertTrue(views.rhIsModerator(owner));
        assertTrue(views.rhIsRelayable(RhAccountsFacet.rhSetHandle.selector));
        assertTrue(views.rhIsRelayable(RhAccountsProfileFacet.rhSetProfile.selector));
        assertTrue(views.rhIsRelayable(RhAccountsProfileFacet.rhSetWallStyle.selector));
        assertTrue(views.rhIsRelayable(RhAccountsFacet.rhAcceptTerms.selector));
        assertTrue(views.rhIsRelayable(RhAccountsFacet.rhShareTicket.selector));
        assertTrue(views.rhIsRelayable(RhAccountsFacet.rhInviteAdd.selector));
        // never relayable: joining, vouching, wallets, money, the relay
        assertFalse(views.rhIsRelayable(RhAccountsFacet.rhJoin.selector));
        assertFalse(views.rhIsRelayable(RhAccountsFacet.rhVouch.selector));
        assertFalse(views.rhIsRelayable(RhAccountsFacet.rhRelay.selector));
        assertFalse(views.rhIsRelayable(RhAccountsLinkFacet.rhLinkWallet.selector));
        assertFalse(views.rhIsRelayable(RhAccountsLinkFacet.rhLinkAccept.selector));
        assertFalse(views.rhIsRelayable(RhAccountsLinkFacet.rhUnlinkWallet.selector));
        assertFalse(views.rhIsRelayable(RhModerationFacet.rhBuyOut.selector));
    }

    function test_DomainIsTheDiamondsOwn() public view {
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("SendRH"),
                keccak256("1"),
                block.chainid,
                diamond
            )
        );
        assertEq(views.rhDomainSeparator(), expected);
        bytes32 link = keccak256(
            abi.encode(keccak256("RhLink(uint256 account,address wallet,uint256 nonce,uint256 deadline)"), 7, alice, 3, 99)
        );
        assertEq(views.rhLinkDigest(7, alice, 3, 99), keccak256(abi.encodePacked("\x19\x01", expected, link)));
        bytes32 inv = keccak256(abi.encode(keccak256("RhInvite(address redeemer)"), bob));
        assertEq(views.rhInviteDigest(bob), keccak256(abi.encodePacked("\x19\x01", expected, inv)));
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RhAccountsInit again = new RhAccountsInit();
        vm.expectRevert(RhAccountsAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RhAccountsInit.initRhAccounts, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRhAccounts();
    }

    // ------------------------------------------------------------------
    // joining with a wallet
    // ------------------------------------------------------------------

    function test_JoinWithAnAdminCode() public {
        address code = adminCode("ACDEFGHJ");
        bytes memory sig = inviteSig("ACDEFGHJ", alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhWalletLinked(1, alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhAccountEvents.RhAccountCreated(1, RH_KIND_WALLET, alice, alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhInviteRedeemed(code, 1, 0, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhHandleSet(1, bytes32("alice_01"), bytes32("Alice_01"));
        vm.prank(alice);
        uint256 id = acc.rhJoin("Alice_01", ADULT, sig);
        assertEq(id, 1);

        RhAccountView memory v = views.rhAccount(1);
        assertEq(v.id, 1);
        assertEq(v.kind, RH_KIND_WALLET);
        assertEq(v.createdAt, T0);
        assertEq(v.flags, RH_FLAG_ADULT | RH_FLAG_INVITED);
        assertEq(v.handle, "Alice_01", "the capitals are kept for display");
        assertEq(v.primary, alice);
        assertEq(v.wallets.length, 1);
        assertEq(v.wallets[0], alice);
        assertEq(v.linkedAt[0], T0);
        assertEq(v.invitedBy, 0, "an admin code records no inviter");
        assertTrue(v.adminInvite);
        assertEq(v.inviteCode, code);
        assertFalse(v.readOnly);
        assertEq(views.rhAccountOf(alice), 1);
        assertEq(views.rhAccountByHandle("ALICE_01"), 1, "one name whatever its capitals");

        RhCodeView memory c = views.rhInviteCode(code);
        assertTrue(c.exists);
        assertTrue(c.admin);
        assertEq(c.usedBy, 1);
        assertEq(c.usedAt, T0);
        assertEq(points(1), 150, "a wallet sign-up pays connect_wallet with no holdings check");
    }

    function test_InviteSignatureIsBoundToTheRedeemer() public {
        adminCode("ACDEFGHJ");
        bytes memory forAlice = inviteSig("ACDEFGHJ", alice);
        vm.prank(bob);
        vm.expectRevert(RhNeedInvite.selector);
        acc.rhJoin("bob", ADULT, forAlice);
        // a garbage signature is not a code either
        vm.prank(bob);
        vm.expectRevert(RhNeedInvite.selector);
        acc.rhJoin("bob", ADULT, hex"1234");
        // and a code nobody registered
        _joinReverts(bob, "bob", ADULT, "ZZZZZZZZ", abi.encodeWithSelector(RhNeedInvite.selector));
        // alice's own signature works
        assertEq(_joinWith(alice, "alice", ADULT, "ACDEFGHJ"), 1);
    }

    function test_ACodeWorksOnce() public {
        adminCode("ACDEFGHJ");
        _joinWith(alice, "alice", ADULT, "ACDEFGHJ");
        address code = views.rhAccount(1).inviteCode;
        _joinReverts(bob, "bob", ADULT, "ACDEFGHJ", abi.encodeWithSelector(RhCodeSpent.selector, code));
    }

    function test_RefusalsComeInTheSitesOrder() public {
        adm.rhSetTermsGate(true, "2026-11-01");
        // nothing at all: the invite first
        vm.prank(bob);
        vm.expectRevert(RhNeedInvite.selector);
        acc.rhJoin("bob", 0, "");
        // a code but no terms: the terms, even before a spent code
        adminCode("ACDEFGHJ");
        _joinWith(alice, "alice", ADULT_TERMS, "ACDEFGHJ");
        _joinReverts(bob, "bob", ADULT, "ACDEFGHJ", abi.encodeWithSelector(RhNeedTerms.selector, bytes32("2026-11-01")));
        // terms, but the code is spent (and no age): the spent code
        address spent = views.rhAccount(1).inviteCode;
        _joinReverts(bob, "bob", RH_FLAG_TERMS, "ACDEFGHJ", abi.encodeWithSelector(RhCodeSpent.selector, spent));
        // a fresh code with the terms but no 18+: the age, last
        adminCode("CDEFGHJK");
        _joinReverts(bob, "bob", RH_FLAG_TERMS, "CDEFGHJK", abi.encodeWithSelector(RhNeedAge.selector));
        assertEq(_joinWith(bob, "bob", ADULT_TERMS, "CDEFGHJK"), 2);
        assertEq(views.rhAccount(2).termsVersion, bytes32("2026-11-01"));
    }

    function test_TheHandleFormatIsCheckedBeforeTheGate() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhBadHandle.selector, "b"));
        acc.rhJoin("b", 0, "");
    }

    function test_OnlyTheAgeAndTermsFlagsMayBeGiven() public {
        adm.rhSetInviteGate(false);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhBadFlags.selector, ADULT | RH_FLAG_INVITED));
        acc.rhJoin("bob", ADULT | RH_FLAG_INVITED, "");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhBadFlags.selector, uint32(8)));
        acc.rhJoin("bob", 8, "");
    }

    function test_TheInviteGateCanBeTurnedOff() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit RhInviteGateSet(false);
        adm.rhSetInviteGate(false);
        assertEq(join(BOB, "bob"), 1);
        assertEq(views.rhAccount(1).flags, RH_FLAG_ADULT, "no invite, no INVITED flag");
        // a code given anyway is still redeemed
        adminCode("ACDEFGHJ");
        assertEq(_joinWith(alice, "alice", ADULT, "ACDEFGHJ"), 2);
        assertEq(views.rhAccount(2).flags, RH_FLAG_ADULT | RH_FLAG_INVITED);
        // the age box is still required
        vm.prank(carol);
        vm.expectRevert(RhNeedAge.selector);
        acc.rhJoin("carol", 0, "");
    }

    function test_SendIdsCountInJoiningOrder() public {
        adm.rhSetInviteGate(false);
        assertEq(join(ALICE, "alice"), 1);
        assertEq(join(BOB, ""), 2);
        assertEq(join(CAROL, "carol"), 3);
        assertEq(views.rhAccountCount(), 3);
        assertEq(views.rhAccount(2).handle, "", "no handle yet: the game shows an automatic name");
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 4));
        views.rhAccount(4);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 0));
        views.rhAccount(0);
    }

    function test_AWalletJoinsOnce() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "alice");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTaken.selector, alice, 1));
        acc.rhJoin("alice2", ADULT, "");
    }

    function test_JoiningIsNeverRelayedOrSelfCalled() public {
        vm.prank(diamond);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhJoin("ghost", ADULT, "");
    }

    function test_JoiningStopsWhileThePauseIsOn() public {
        adm.rhSetInviteGate(false);
        admin.adminSetPaused("sendrh.accounts", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("sendrh.accounts")));
        acc.rhJoin("alice", ADULT, "");
        admin.adminSetPaused("sendrh.accounts", false);
        assertEq(join(ALICE, "alice"), 1);
    }

    // ------------------------------------------------------------------
    // handles
    // ------------------------------------------------------------------

    function test_HandleFormat() public {
        adm.rhSetInviteGate(false);
        string[6] memory bad = ["ab", "abcdefghijklmnopqrstuvwxy", "a b", "abc!", unicode"abé", "@bob"];
        for (uint256 i; i < bad.length; ++i) {
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(RhBadHandle.selector, bad[i]));
            acc.rhJoin(bad[i], ADULT, "");
            assertEq(views.rhHandleStatus(bad[i], 0), RH_HANDLE_INVALID);
        }
        assertEq(join(ALICE, "a.b-c_D9"), 1);
        assertEq(join(BOB, "abcdefghijklmnopqrstuvwx"), 2, "24 characters");
        assertEq(join(CAROL, "abc"), 3, "3 characters");
    }

    function test_TheSitesOwnNamesAreUnavailableInEveryDisguise() public {
        adm.rhSetInviteGate(false);
        string[12] memory reserved = [
            "JustSendIt",
            "justsendit",
            "just_send_it",
            "JustSend1t",
            "Ju5t.5end-lt",
            "JUST-SEND-IT",
            "SendRH",
            "s3nd_rh",
            "SendItRH",
            "5end1trh",
            "JustSend",
            "JustSendItRH"
        ];
        for (uint256 i; i < reserved.length; ++i) {
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(RhHandleUnavailable.selector, reserved[i]));
            acc.rhJoin(reserved[i], ADULT, "");
            assertEq(views.rhHandleStatus(reserved[i], 0), RH_HANDLE_RESERVED);
        }
        // near misses are ordinary names
        assertEq(join(ALICE, "JustSendItNow"), 1);
        assertEq(join(BOB, "SendR"), 2);
        assertEq(join(CAROL, "send_rh_fan"), 3);
    }

    function test_TheOwnersNameIsTheOwnersOnly() public {
        adm.rhSetInviteGate(false);
        adm.rhSetOperator(operator, true);
        string[8] memory disguises = ["send", "Send", "SEND", "s3nd", "5end", "s_e.n-d", "S3ND", "5_3nd"];
        for (uint256 i; i < disguises.length; ++i) {
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(RhHandleUnavailable.selector, disguises[i]));
            acc.rhJoin(disguises[i], ADULT, "");
            assertEq(views.rhHandleStatus(disguises[i], 0), RH_HANDLE_RESERVED, disguises[i]);
        }
        // an email account is never the owner's
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhHandleUnavailable.selector, "Send"));
        acc.rhVouch("Send", ADULT, "", noConsent());
        // near misses are ordinary names
        assertEq(join(ALICE, "sender"), 1);
        assertEq(join(BOB, "sendy"), 2);

        // the owner takes it
        uint256 id = acc.rhJoin("Send", ADULT, "");
        assertEq(views.rhAccountByHandle("send"), id);
        assertEq(views.rhHandleStatus("SEND", id), RH_HANDLE_AVAILABLE, "its holder may change its capitals");
        assertEq(views.rhHandleStatus("s3nd", 1), RH_HANDLE_RESERVED, "a member sees it reserved");
        acc.rhSetHandle("SEND");
        assertEq(views.rhAccount(id).handle, "SEND");

        // no member can rename into it, in any disguise
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhHandleUnavailable.selector, "s3nd"));
        acc.rhSetHandle("s3nd");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhHandleUnavailable.selector, "SEND"));
        acc.rhSetHandle("SEND");
    }

    function test_TombstoneNamesAreTaken() public {
        adm.rhSetInviteGate(false);
        string[4] memory tomb = ["deleted-12", "Deleted-7-ab3f", "DELETED-1-ABC", "deleted-0"];
        for (uint256 i; i < tomb.length; ++i) {
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(RhHandleTaken.selector, tomb[i]));
            acc.rhJoin(tomb[i], ADULT, "");
            assertEq(views.rhHandleStatus(tomb[i], 0), RH_HANDLE_TAKEN);
        }
        // not the tombstone pattern
        string[5] memory ok = ["deleted-x", "deleted-12-", "deleted-12-xyz", "deleted-12-ab-1", "deleted_12"];
        for (uint256 i; i < ok.length; ++i) {
            assertEq(views.rhHandleStatus(ok[i], 0), RH_HANDLE_AVAILABLE, ok[i]);
        }
        assertEq(join(ALICE, "deleted-12-xyz"), 1);
    }

    function test_OneNameWhateverItsCapitals() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "Alice");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhHandleTaken.selector, "aLICE"));
        acc.rhJoin("aLICE", ADULT, "");
        assertEq(views.rhHandleStatus("ALICE", 0), RH_HANDLE_TAKEN);
        assertEq(views.rhHandleStatus("ALICE", 1), RH_HANDLE_AVAILABLE, "its holder may take it in other capitals");
        assertEq(views.rhHandleStatus("alicia", 0), RH_HANDLE_AVAILABLE);
        assertEq(views.rhAccountByHandle("alice"), 1);
        assertEq(views.rhAccountByHandle("a lice"), 0);
    }

    function test_RenameRules() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "Alice");
        join(BOB, "bob");
        uint256 before = points(1);

        // only the capitals: allowed, and the key stays
        vm.prank(alice);
        acc.rhSetHandle("ALICE");
        assertEq(views.rhAccount(1).handle, "ALICE");
        assertEq(views.rhAccountByHandle("alice"), 1);
        assertEq(points(1), before + 30, "a profile change pays customize");

        // another member's name, in any capitals
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhHandleTaken.selector, "BOB"));
        acc.rhSetHandle("BOB");
        // the site's names, even when "only changing capitals"
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhHandleUnavailable.selector, "SendRH"));
        acc.rhSetHandle("SendRH");
        // a handle can't be removed
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadHandle.selector, ""));
        acc.rhSetHandle("");

        // a new name frees the old one
        vm.prank(alice);
        acc.rhSetHandle("alicia");
        assertEq(views.rhAccountByHandle("alice"), 0);
        assertEq(views.rhAccountByHandle("alicia"), 1);
        assertEq(points(1), before + 30, "customize pays once a UTC day");
        vm.prank(bob);
        acc.rhSetHandle("Alice");
        assertEq(views.rhAccountByHandle("alice"), 2);

        // an account without a handle picks its first
        join(CAROL, "");
        vm.prank(carol);
        acc.rhSetHandle("carol");
        assertEq(views.rhAccountByHandle("carol"), 3);
    }

    function test_RenameIsRefusedWhileReadOnly() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "alice");
        vm.prank(moderator);
        mod.rhStrike(1, keccak256("spam"), false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, 1, uint64(T0 + 1 days)));
        acc.rhSetHandle("alicia");
    }

    function test_RenameNeedsAnAccount() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, bob));
        acc.rhSetHandle("bob");
    }

    // ------------------------------------------------------------------
    // the terms
    // ------------------------------------------------------------------

    function test_TermsAreRecordedAndCanBeAcceptedLater() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "alice");
        assertEq(views.rhAccount(1).termsVersion, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhTermsAccepted(1, bytes32("2026-10-23"));
        vm.prank(alice);
        acc.rhAcceptTerms();
        RhAccountView memory v = views.rhAccount(1);
        assertEq(v.flags & RH_FLAG_TERMS, RH_FLAG_TERMS);
        assertEq(v.termsVersion, bytes32("2026-10-23"));
        // a new version: accepted again
        adm.rhSetTermsGate(false, "2026-12-01");
        vm.prank(alice);
        acc.rhAcceptTerms();
        assertEq(views.rhAccount(1).termsVersion, bytes32("2026-12-01"));
    }

    // ------------------------------------------------------------------
    // members' own codes
    // ------------------------------------------------------------------

    function test_MembersHandOutTenCodes() public {
        adminCode("ACDEFGHJ");
        _joinWith(alice, "alice", ADULT, "ACDEFGHJ");
        address[] memory ten = new address[](10);
        for (uint256 i; i < 10; ++i) (, ten[i]) = codeKey(string(abi.encodePacked("ALICE00", bytes1(uint8(65 + i)))));
        address[] memory first = new address[](4);
        for (uint256 i; i < 4; ++i) first[i] = ten[i];
        vm.prank(alice);
        acc.rhInviteAdd(first);
        address[] memory rest = new address[](6);
        for (uint256 i; i < 6; ++i) rest[i] = ten[4 + i];
        vm.prank(alice);
        acc.rhInviteAdd(rest);
        address[] memory one = new address[](1);
        (, one[0]) = codeKey("ELEVENTH");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhInviteQuota.selector, 1, 0));
        acc.rhInviteAdd(one);

        // bob comes in on alice's first code
        assertEq(_joinWith(bob, "bob", ADULT, "ALICE00A"), 2);
        RhAccountView memory b = views.rhAccount(2);
        assertEq(b.invitedBy, 1);
        assertFalse(b.adminInvite);
        assertEq(b.inviteCode, ten[0]);

        RhTicketView memory t = views.rhAccountTicket(1);
        assertEq(t.sendId, 1);
        assertEq(t.handle, "alice");
        assertEq(t.joinedAt, T0);
        assertTrue(t.adminInvite);
        assertEq(t.codes.length, 10);
        assertEq(t.codes[0].code, ten[0]);
        assertEq(t.codes[0].usedBy, 2);
        assertEq(t.codes[0].owner, 1);
        assertEq(t.codes[1].usedBy, 0);
        assertEq(t.codesLeft, 9);
        assertEq(t.codesTotal, 10);
        assertEq(t.slotsLeft, 0);
        RhTicketView memory tb = views.rhAccountTicket(2);
        assertEq(tb.invitedBy, 1);
        assertEq(tb.invitedByHandle, "alice");
        assertEq(tb.slotsLeft, 10, "every account may hand out ten codes");
    }

    function test_InviteAddRefusals() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "alice");
        address[] memory none = new address[](0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhInviteQuota.selector, 1, 10));
        acc.rhInviteAdd(none);
        address[] memory zero = new address[](1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhBadCode.selector, address(0)));
        acc.rhInviteAdd(zero);
        address taken = adminCode("ACDEFGHJ");
        address[] memory dup = new address[](1);
        dup[0] = taken;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhCodeExists.selector, taken));
        acc.rhInviteAdd(dup);
        // not a member
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, bob));
        acc.rhInviteAdd(dup);
    }

    function test_AdminCodeBatches() public {
        address[] memory big = new address[](101);
        vm.expectRevert(abi.encodeWithSelector(RhAdminCodeBatch.selector, 101, 100));
        adm.rhInviteAdminBatch(big);
        vm.expectRevert(abi.encodeWithSelector(RhAdminCodeBatch.selector, 0, 100));
        adm.rhInviteAdminBatch(new address[](0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        adm.rhInviteAdminBatch(new address[](1));

        uint256 n;
        for (uint256 batch; batch < 10; ++batch) {
            if (batch == 5) {
                address[] memory sixth = _codes(n, 1);
                vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, 0, bytes32("admin-codes"), (T0 / 1 hours + 1) * 1 hours));
                adm.rhInviteAdminBatch(sixth);
                vm.warp(T0 + 1 hours);
            }
            adm.rhInviteAdminBatch(_codes(n, 100));
            n += 100;
        }
        vm.expectRevert(abi.encodeWithSelector(RhAdminCodeBatch.selector, 1, 0));
        adm.rhInviteAdminBatch(_codes(n, 1));

        (RhCodeView[] memory page, uint256 total) = views.rhAdminCodes(990, 500);
        assertEq(total, 1000);
        assertEq(page.length, 10);
        assertTrue(page[9].admin);
        assertEq(page[9].owner, 0);
        (page,) = views.rhAdminCodes(0, 500);
        assertEq(page.length, 100, "a page is at most 100");
        (page,) = views.rhAdminCodes(2000, 5);
        assertEq(page.length, 0);
        assertEq(views.rhAccountsConfig().adminCodes, 1000);
    }

    function _codes(uint256 from, uint256 count) internal pure returns (address[] memory list) {
        list = new address[](count);
        for (uint256 i; i < count; ++i) list[i] = address(uint160(0xC0DE0000 + from + i));
    }

    // ------------------------------------------------------------------
    // email accounts the operator vouches for
    // ------------------------------------------------------------------

    function test_OnlyAnOperatorVouches() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        acc.rhVouch("alice", ADULT, "", noConsent());
    }

    function test_VouchAnEmailAccountWithoutAWallet() public {
        adminCode("ACDEFGHJ");
        bytes memory sig = inviteSig("ACDEFGHJ", operator);
        vm.prank(operator);
        uint256 id = acc.rhVouch("Erin", ADULT, sig, noConsent());
        assertEq(id, 1);
        RhAccountView memory v = views.rhAccount(1);
        assertEq(v.kind, RH_KIND_VOUCHED);
        assertEq(v.wallets.length, 0);
        assertEq(v.primary, address(0));
        assertEq(v.flags, RH_FLAG_ADULT | RH_FLAG_INVITED);
        assertEq(v.handle, "Erin");
        assertEq(points(1), 0, "no wallet, no connect points");
        // the operator's invite signature only works for the operator
        adminCode("CDEFGHJK");
        bytes memory forAlice = inviteSig("CDEFGHJK", alice);
        vm.prank(operator);
        vm.expectRevert(RhNeedInvite.selector);
        acc.rhVouch("frank", ADULT, forAlice, noConsent());
        // the gate's other refusals apply too
        bytes memory fresh = inviteSig("CDEFGHJK", operator);
        vm.prank(operator);
        vm.expectRevert(RhNeedAge.selector);
        acc.rhVouch("frank", 0, fresh, noConsent());
    }

    function test_VouchWithAWalletThatConsented() public {
        adm.rhSetInviteGate(false);
        RhWalletConsent memory c = consent(ALICE, 0, T0 + 10 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit RhConsentUsed(alice, 0);
        vm.prank(operator);
        uint256 id = acc.rhVouch("alice", ADULT, "", c);
        RhAccountView memory v = views.rhAccount(id);
        assertEq(v.kind, RH_KIND_VOUCHED);
        assertEq(v.primary, alice);
        assertEq(views.rhAccountOf(alice), id);
        assertEq(views.rhConsentNonce(alice), 1, "the consent's nonce is spent");
        assertEq(points(id), 150, "a sign-up with a wallet pays connect_wallet");
    }

    function test_VouchConsentRefusals() public {
        adm.rhSetInviteGate(false);
        // expired
        RhWalletConsent memory c = consent(ALICE, 0, T0 - 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhConsentExpired.selector, T0 - 1));
        acc.rhVouch("alice", ADULT, "", c);
        // signed by someone else
        c = consent(ALICE, 0, T0 + 1 hours);
        c.signature = sign(BOB, views.rhLinkDigest(0, alice, 0, T0 + 1 hours));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, alice));
        acc.rhVouch("alice", ADULT, "", c);
        // a consent to join account 1 is not a consent to a new account
        RhWalletConsent memory forOne = consent(ALICE, 1, T0 + 1 hours);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, alice));
        acc.rhVouch("alice", ADULT, "", forOne);
        // a cancelled consent
        RhWalletConsent memory good = consent(ALICE, 0, T0 + 1 hours);
        vm.prank(alice);
        link.rhCancelConsents();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhBadConsent.selector, alice));
        acc.rhVouch("alice", ADULT, "", good);
        // a wallet that already has an account
        join(BOB, "bob");
        RhWalletConsent memory b = consent(BOB, 0, T0 + 1 hours);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhWalletTaken.selector, bob, 1));
        acc.rhVouch("bobby", ADULT, "", b);
    }

    function test_VouchedHandleMustBeFree() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "alice");
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhHandleTaken.selector, "ALICE"));
        acc.rhVouch("ALICE", ADULT, "", noConsent());
    }

    // ------------------------------------------------------------------
    // the ticket
    // ------------------------------------------------------------------

    function test_ShareAndWithdrawTheTicket() public {
        adm.rhSetInviteGate(false);
        join(ALICE, "alice");
        vm.expectEmit(true, true, true, true, diamond);
        emit RhTicketShared(1, true);
        vm.prank(alice);
        acc.rhShareTicket(true);
        RhTicketView memory t = views.rhAccountTicket(1);
        assertTrue(t.shared);
        assertEq(t.sharedAt, T0);
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        acc.rhShareTicket(false);
        vm.prank(alice);
        acc.rhShareTicket(true);
        t = views.rhAccountTicket(1);
        assertTrue(t.shared);
        assertEq(t.sharedAt, T0, "the first share is kept");
    }

    function test_TicketSharesAreRateLimited() public {
        adm.rhSetInviteGate(false);
        vm.warp(T0 - (T0 % 10 minutes)); // the start of a 10-minute window
        join(ALICE, "alice");
        uint256 start = block.timestamp;
        for (uint256 i; i < 30; ++i) {
            vm.prank(alice);
            acc.rhShareTicket(true);
        }
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, 1, bytes32("ticket"), start + 10 minutes));
        acc.rhShareTicket(true);
        // withdrawing is never limited
        vm.prank(alice);
        acc.rhShareTicket(false);
        vm.warp(start + 10 minutes);
        vm.prank(alice);
        acc.rhShareTicket(true);
    }
}
