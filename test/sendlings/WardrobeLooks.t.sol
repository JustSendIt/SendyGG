// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {WardrobeLookFacet} from "../../contracts/sendlings/WardrobeLookFacet.sol";
import {WardrobeLookView} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev Saved looks, per Sendling: a wish list its holder saves, three free and more for the owner's SEND fee
///      (to the treasury, the holder's wallet's own call); wearing one keeps what the Sendling already wears of
///      it, puts on what the holder has and takes the rest off; looks stay with the Sendling; relay and pause.
contract WardrobeLooksTest is WardrobeFixture {
    function setUp() public {
        setUpWardrobe();
    }

    function _outfit() internal pure returns (uint256[16] memory items) {
        items[HEAD] = lid(CAP);
        items[BODY] = lid(PANTS);
        items[LEFT] = lid(PISTOL);
        items[RIGHT] = lid(PISTOL);
        items[PET] = lid(PUP);
    }

    function _save(address wallet, uint256 sid, string memory name, uint256[16] memory items) internal returns (uint256 id) {
        vm.prank(wallet);
        id = looks.wardrobeSaveLook(sid, name, items);
    }

    function test_ALookNamesAMultiSlotPieceInEverySlotItFillsAndWearsItOnce() public {
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](1);
        ts[0] = _typeSlots(10, "Toy Rake", BOTH_HANDS, false, 0, 1000, [int8(0), 1, 0, 0], true);
        wadmin.wardrobeAdminAddTypes(ts);
        uint256[16] memory items;
        items[LEFT] = lid(10);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(10), RIGHT));
        looks.wardrobeSaveLook(s1, "Half a rake", items); // it fills both hands: the look names both
        items[RIGHT] = lid(10);
        items[HEAD] = lid(CAP);
        uint256 id = _save(alice, s1, "Gardener", items);
        give(alice, 10, 1);
        give(alice, CAP, 1);
        give(alice, PISTOL, 1);
        equip(alice, s1, RIGHT, PISTOL);
        vm.prank(alice);
        uint256[16] memory worn = looks.wardrobeWearLook(s1, id);
        assertEq(worn[LEFT], lid(10));
        assertEq(worn[RIGHT], lid(10), "the pistol came off, the rake went on once for both hands");
        assertEq(worn[HEAD], lid(CAP));
        assertEq(bal(alice, lid(PISTOL)), 1);
        assertEq(bal(escrow, lid(10)), 1);
    }

    function test_SavingAWishListChecksOnlyThatEachPieceFits() public {
        uint256[16] memory items = _outfit();
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLookSaved(s1, 1, "Sunday best", items);
        uint256 id = _save(alice, s1, "Sunday best", items); // she holds none of it: a look is a wish list
        assertEq(id, 1);
        WardrobeLookView memory v = wview.wardrobeLook(s1, 1);
        assertEq(v.name, "Sunday best");
        for (uint256 i; i < 10; ++i) assertEq(v.items[i], items[i]);
        items[HEAD] = lid(PANTS);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(PANTS), HEAD));
        looks.wardrobeSaveLook(s1, "Bad", items);
        items[HEAD] = lid(99);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 99));
        looks.wardrobeSaveLook(s1, "Bad", items);
        vm.prank(alice);
        vm.expectRevert(WardrobeBadName.selector);
        looks.wardrobeSaveLook(s1, "", noItems());
        vm.prank(alice);
        vm.expectRevert(WardrobeBadName.selector);
        looks.wardrobeSaveLook(s1, "123456789012345678901234567890123", noItems());
        // only the holder saves a Sendling's looks
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, bobId));
        looks.wardrobeSaveLook(s1, "Bob's", noItems());
    }

    function test_ThreeLooksAreFreeThenRoomIsBoughtForTheFeeToTheTreasury() public {
        _save(alice, s1, "One", noItems());
        _save(alice2, s1, "Two", noItems()); // the holder's other wallet
        _save(alice, s1, "Three", noItems());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoLookRoom.selector, s1, 3));
        looks.wardrobeSaveLook(s1, "Four", noItems());
        (WardrobeLookView[] memory list, uint256 room) = wview.wardrobeLooksOf(s1);
        assertEq(list.length, 3);
        assertEq(room, 3);
        assertEq(list[1].name, "Two");
        giveSend(alice, 100_000 * E18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeFeeAbove.selector, 25_000 * E18, 24_999 * E18));
        looks.wardrobeBuyLookRoom(s1, 24_999 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLookRoomBought(s1, 4, 25_000 * E18);
        vm.prank(alice);
        assertEq(looks.wardrobeBuyLookRoom(s1, 25_000 * E18), 4);
        assertEq(bal(treasury, 2), 25_000 * E18);
        assertEq(bal(alice, 2), 75_000 * E18);
        assertEq(_save(alice, s1, "Four", noItems()), 4);
        // each Sendling has its own room
        assertEq(_save(bob, s2, "Bob's", noItems()), 1);
        giveSend(bob, 100_000 * E18);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, bobId));
        looks.wardrobeBuyLookRoom(s1, type(uint256).max);
    }

    function test_LookRoomTopsOutAtThirty() public {
        wadmin.wardrobeAdminSetLookFee(0);
        vm.startPrank(alice);
        for (uint256 i; i < 27; ++i) looks.wardrobeBuyLookRoom(s1, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLookRoomFull.selector, s1, 30));
        looks.wardrobeBuyLookRoom(s1, 0);
        vm.stopPrank();
        (, uint256 room) = wview.wardrobeLooksOf(s1);
        assertEq(room, 30);
        assertEq(bal(treasury, 2), 0, "a free fee moves nothing");
    }

    function test_BuyingRoomIsTheWalletsOwnCall() public {
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, WardrobeLookFacet.wardrobeBuyLookRoom.selector));
        relay.rhRelay(aliceId, abi.encodeCall(WardrobeLookFacet.wardrobeBuyLookRoom, (s1, type(uint256).max)));
        vm.prank(alice);
        vm.expectRevert(); // no SEND
        looks.wardrobeBuyLookRoom(s1, type(uint256).max);
    }

    function test_WearingALookKeepsWhatIsOnPutsOnWhatIsHeldAndTakesTheRestOff() public {
        uint256 id = _save(alice, s1, "Sunday best", _outfit());
        give(alice, CAP, 1);
        give(alice, PISTOL, 1); // one pistol: one hand only
        give(alice, SHADES, 1);
        equip(alice, s1, EYES, SHADES); // worn now, but not in the look: it comes off
        equip(alice, s1, HEAD, CAP); // in the look already: it stays
        vm.prank(alice);
        uint256[16] memory worn = looks.wardrobeWearLook(s1, id);
        assertEq(worn[HEAD], lid(CAP));
        assertEq(worn[LEFT], lid(PISTOL));
        assertEq(worn[RIGHT], 0, "no second pistol");
        assertEq(worn[EYES], 0);
        assertEq(worn[BODY], 0);
        assertEq(bal(alice, lid(SHADES)), 1, "the shades came back");
        // with everything held the whole look goes on, and its sets complete for the first time on this Sendling
        give(alice, PISTOL, 1);
        give(alice, PANTS, 1);
        give(alice, PUP, 1);
        vm.prank(alice);
        worn = looks.wardrobeWearLook(s1, id);
        assertEq(worn[RIGHT], lid(PISTOL));
        assertEq(worn[PET], lid(PUP));
        assertEq(wview.wardrobeSetsWornOf(s1).length, 2);
        assertEq(wview.wardrobeSetsDoneOf(s1).length, 2);
        assertEq(prize.mockPrizeTickets(aliceId), 2);
    }

    function test_LooksStayWithTheSendling() public {
        _save(alice, s1, "Hers", noItems());
        vm.prank(alice);
        ledger.transfer(bob, s1, 1);
        (WardrobeLookView[] memory list,) = wview.wardrobeLooksOf(s1);
        assertEq(list.length, 1);
        vm.prank(bob);
        looks.wardrobeRenameLook(s1, 1, "Now his");
        assertEq(wview.wardrobeLook(s1, 1).name, "Now his");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, aliceId));
        looks.wardrobeWearLook(s1, 1);
    }

    function test_RenamingAndDeletingFreeTheId() public {
        _save(alice, s1, "One", noItems());
        _save(alice, s1, "Two", noItems());
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLookRenamed(s1, 2, "Party");
        vm.prank(alice);
        looks.wardrobeRenameLook(s1, 2, "Party");
        assertEq(wview.wardrobeLook(s1, 2).name, "Party");
        vm.prank(alice);
        vm.expectRevert(WardrobeBadName.selector);
        looks.wardrobeRenameLook(s1, 2, "");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoLook.selector, s1, 3));
        looks.wardrobeRenameLook(s1, 3, "Nope");
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLookDeleted(s1, 1);
        vm.prank(alice);
        looks.wardrobeDeleteLook(s1, 1);
        assertEq(wview.wardrobeLook(s1, 1).name, "");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoLook.selector, s1, 1));
        looks.wardrobeDeleteLook(s1, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoLook.selector, s1, 1));
        looks.wardrobeWearLook(s1, 1);
        assertEq(_save(alice, s1, "New one", noItems()), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, bobId));
        looks.wardrobeDeleteLook(s1, 2);
    }

    function test_LooksAreRelayableForTheHolder() public {
        uint256[16] memory items;
        items[PET] = lid(PUP);
        bytes memory ret = relayAs(erinId, abi.encodeCall(WardrobeLookFacet.wardrobeSaveLook, (s3, "Email look", items)));
        assertEq(abi.decode(ret, (uint256)), 1);
        relayAs(erinId, abi.encodeCall(WardrobeLookFacet.wardrobeRenameLook, (s3, 1, "Renamed")));
        give(vaultOf(erinId), PUP, 1);
        relayAs(erinId, abi.encodeCall(WardrobeLookFacet.wardrobeWearLook, (s3, 1)));
        assertEq(wornOf(s3)[PET], PUP);
        relayAs(erinId, abi.encodeCall(WardrobeLookFacet.wardrobeDeleteLook, (s3, 1)));
        assertEq(wview.wardrobeLook(s3, 1).name, "");
    }

    function test_SavingALookEarnsSendPower() public {
        uint256 before = points(aliceId);
        _save(alice, s1, "One", noItems());
        assertGt(points(aliceId), before);
    }

    function test_ThePauseStopsTheLooks() public {
        _save(alice, s1, "One", noItems());
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE);
        vm.startPrank(alice);
        vm.expectRevert(paused);
        looks.wardrobeSaveLook(s1, "Two", noItems());
        vm.expectRevert(paused);
        looks.wardrobeWearLook(s1, 1);
        vm.expectRevert(paused);
        looks.wardrobeRenameLook(s1, 1, "Two");
        vm.expectRevert(paused);
        looks.wardrobeDeleteLook(s1, 1);
        vm.expectRevert(paused);
        looks.wardrobeBuyLookRoom(s1, type(uint256).max);
        vm.stopPrank();
    }
}
