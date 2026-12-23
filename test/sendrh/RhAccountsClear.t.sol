// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "./RhAccountsFixture.sol";
import "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/sendrh/RhAccountsTypes.sol";
import {RhAccountsAdminFacet} from "../../contracts/sendrh/RhAccountsAdminFacet.sol";

/// @dev rhAdminClearHandles (round 5, G2 redesigned): a moderator, the owner or the game's operator takes a handle
///      away when it is still the key they read; the name is free for anyone after; a protected account's only by the
///      owner; never through the relay.
contract RhAccountsClearTest is RhAccountsFixture, IRhAccountsModuleEvents {
    uint256 internal constant ALICE = 0xA11CE;
    uint256 internal constant BOB = 0xB0B;
    uint256 internal constant CAROL = 0xCA201;

    function setUp() public {
        setUpRh(false);
    }

    function _key(string memory lower) internal pure returns (bytes32) {
        return bytes32(bytes(lower));
    }

    function _one(uint256 id, bytes32 key) internal pure returns (uint256[] memory ids, bytes32[] memory keys) {
        ids = new uint256[](1);
        keys = new bytes32[](1);
        ids[0] = id;
        keys[0] = key;
    }

    function test_TheOperatorClearsAMembersNameAndFreesIt() public {
        uint256 id = join(ALICE, "Bob_Member");
        (uint256[] memory ids, bytes32[] memory keys) = _one(id, _key("bob_member"));
        vm.expectEmit(true, true, false, true, diamond);
        emit RhHandleSet(id, 0, 0);
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 1);
        assertEq(views.rhAccount(id).handle, "", "no handle: the game shows Send ID #n");
        assertEq(views.rhAccountByHandle("bob_member"), 0, "the name is free");
        assertEq(views.rhHandleStatus("Bob_Member", 0), RH_HANDLE_AVAILABLE);
        assertEq(views.rhAccountOf(vm.addr(ALICE)), id, "the Send ID keeps its wallet and everything else");
        // anyone may take the name now (its member, signed in), and the cleared Send ID may pick another
        uint256 other = join(CAROL, "BOB_member");
        assertEq(views.rhAccountByHandle("bob_member"), other);
        vm.prank(vm.addr(ALICE));
        acc.rhSetHandle("alice_again");
        assertEq(views.rhAccount(id).handle, "alice_again");
    }

    function test_OwnerAndModeratorMayClearAndNobodyElse() public {
        uint256 a = join(ALICE, "alpha");
        uint256 b = join(BOB, "bravo");
        (uint256[] memory ids, bytes32[] memory keys) = _one(a, _key("alpha"));
        // a player (with a Send ID), a stranger: refused as non-moderators
        vm.prank(vm.addr(BOB));
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, vm.addr(BOB)));
        adm.rhAdminClearHandles(ids, keys);
        address stranger = makeAddr("stranger");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, stranger));
        adm.rhAdminClearHandles(ids, keys);
        // a moderator may
        vm.prank(moderator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 1);
        // the owner may (this test contract holds the diamond)
        (ids, keys) = _one(b, _key("bravo"));
        assertEq(adm.rhAdminClearHandles(ids, keys), 1);
        assertEq(views.rhAccount(b).handle, "");
        // a retired operator may not
        adm.rhSetOperator(operator, false);
        uint256 c = join(CAROL, "charlie");
        (ids, keys) = _one(c, _key("charlie"));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotModerator.selector, operator));
        adm.rhAdminClearHandles(ids, keys);
    }

    function test_AClearNeverHitsANameChosenAfterItWasRead() public {
        uint256 id = join(ALICE, "first_name");
        vm.prank(vm.addr(ALICE));
        acc.rhSetHandle("second_name");
        (uint256[] memory ids, bytes32[] memory keys) = _one(id, _key("first_name"));
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 0, "renamed since: skipped");
        assertEq(views.rhAccount(id).handle, "second_name");
        keys[0] = 0;
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 0, "key 0: skipped");
        keys[0] = _key("second_name");
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 1);
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 0, "already cleared: a replay changes nothing");
        // a handle-less Send ID (rhJoin with "") has nothing to clear
        uint256 none = join(BOB, "");
        (ids, keys) = _one(none, _key("anything"));
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 0);
    }

    function test_AProtectedAccountsNameOnlyTheOwnerClears() public {
        vm.prank(moderator);
        uint256 m = acc.rhJoin("mod_name", ADULT, "");
        (uint256[] memory ids, bytes32[] memory keys) = _one(m, _key("mod_name"));
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), 0, "the operator never clears a moderator's");
        address mod2 = makeAddr("moderator2");
        adm.rhSetModerator(mod2, true);
        vm.prank(mod2);
        assertEq(adm.rhAdminClearHandles(ids, keys), 0, "nor does another moderator");
        assertEq(views.rhAccount(m).handle, "mod_name");
        assertEq(adm.rhAdminClearHandles(ids, keys), 1, "the owner does");
    }

    function test_TheBatchIsBoundedAndSkipsWhatDoesntApply() public {
        uint256[] memory ids = new uint256[](0);
        bytes32[] memory keys = new bytes32[](0);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhBadClearBatch.selector, 0, 0));
        adm.rhAdminClearHandles(ids, keys);
        ids = new uint256[](2);
        keys = new bytes32[](1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhBadClearBatch.selector, 2, 1));
        adm.rhAdminClearHandles(ids, keys);
        ids = new uint256[](RH_CLEAR_BATCH_MAX + 1);
        keys = new bytes32[](RH_CLEAR_BATCH_MAX + 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhBadClearBatch.selector, RH_CLEAR_BATCH_MAX + 1, RH_CLEAR_BATCH_MAX + 1));
        adm.rhAdminClearHandles(ids, keys);
        // an unknown Send ID is the caller's mistake
        (ids, keys) = _one(99, _key("x"));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        adm.rhAdminClearHandles(ids, keys);
        // a full batch: every one cleared, one stale entry skipped
        ids = new uint256[](RH_CLEAR_BATCH_MAX);
        keys = new bytes32[](RH_CLEAR_BATCH_MAX);
        for (uint256 i; i < RH_CLEAR_BATCH_MAX; ++i) {
            string memory h = string.concat("name_", vm.toString(i));
            ids[i] = join(0x1000 + i, h);
            keys[i] = _key(h);
        }
        keys[5] = _key("not_its_name");
        vm.prank(operator);
        assertEq(adm.rhAdminClearHandles(ids, keys), RH_CLEAR_BATCH_MAX - 1);
        assertEq(views.rhAccount(ids[5]).handle, "name_5");
        assertEq(views.rhAccount(ids[6]).handle, "");
    }

    function test_TheClearIsNeverRelayable() public {
        bytes4 sel = RhAccountsAdminFacet.rhAdminClearHandles.selector;
        assertEq(LibRhAccounts.ADMIN_CLEAR_HANDLES_SELECTOR, sel);
        assertTrue(LibRhAccounts.diamondOnly(sel));
        bytes4[] memory one = new bytes4[](1);
        one[0] = sel;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, sel));
        adm.rhSetRelayable(one, true);
        assertFalse(views.rhIsRelayable(sel));
        uint256 id = join(ALICE, "relay_me");
        (uint256[] memory ids, bytes32[] memory keys) = _one(id, _key("relay_me"));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, sel));
        acc.rhRelay(id, abi.encodeCall(RhAccountsAdminFacet.rhAdminClearHandles, (ids, keys)));
        assertEq(views.rhAccount(id).handle, "relay_me");
    }
}
