// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {WardrobeFacet} from "../../contracts/sendlings/WardrobeFacet.sol";
import {WardrobeLookFacet} from "../../contracts/sendlings/WardrobeLookFacet.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev Season Hall's items (ledger kind 9) in the one wardrobe: each in its own Season Hall slot of a Sendling
///      (head, face, back, trail; a crown on the head), moved into the worn escrow like any piece (Season Hall
///      itself unchanged), adding Shine by its rarity tier (1, 2, 5, 10, 20) or its crown (gold 50, silver 20,
///      bronze 10, laurel 5) and no modifiers; never set pieces, never lent; and a world without Season Hall's
///      views refuses them.
contract WardrobeSeasonTest is WardrobeFixture {
    function setUp() public {
        setUpWardrobe();
    }

    function test_ASeasonItemGoesOnASendlingInItsOwnSlot() public {
        uint256 back = giveSeason(alice2, 1, 2); // week 1's back item, in her other wallet
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeEquipped(s1, BACK, uint16(1) << BACK, back, alice2, 0);
        vm.prank(alice);
        wardrobe.wardrobeEquip(s1, BACK, back);
        assertEq(wornOf(s1)[BACK], back);
        assertEq(bal(alice2, back), 0, "a ledger transfer into the worn escrow");
        assertEq(bal(escrow, back), 1);
        (int256[4] memory m, uint256 shine) = bonus(s1);
        assertEq(shine, 1, "a week-1 item is common: Shine 1");
        for (uint256 k; k < 4; ++k) assertEq(m[k], 0, "no modifiers");
        // off again, it goes back to the holder
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, BACK);
        assertEq(bal(alice, back), 1);
    }

    function test_EachRarityAndCrownAddsItsShine() public {
        uint256 head = giveSeason(alice, 7, 0); // rare: 5
        uint256 face = giveSeason(alice, 10, 1); // epic: 10 (Season Hall's face items are eyewear: the eyes slot)
        uint256 trail = giveSeason(alice, 4, 3); // uncommon: 2
        uint256 back = giveSeason(alice, 13, 2); // legendary: 20
        vm.startPrank(alice);
        wardrobe.wardrobeEquip(s1, HEAD, head);
        wardrobe.wardrobeEquip(s1, EYES, face);
        wardrobe.wardrobeEquip(s1, TRAIL, trail);
        wardrobe.wardrobeEquip(s1, BACK, back);
        vm.stopPrank();
        (, uint256 shine) = bonus(s1);
        assertEq(shine, 5 + 10 + 2 + 20);
        uint256[4] memory crowns = [uint256(255), 254, 253, 252];
        uint256[4] memory crownShine = [uint256(50), 20, 10, 5];
        for (uint256 i; i < 4; ++i) {
            uint256 crown = giveSeason(alice, 13, crowns[i]);
            vm.startPrank(alice);
            wardrobe.wardrobeUnequip(s1, HEAD); // putting on never swaps: what the head wears comes off first
            wardrobe.wardrobeEquip(s1, HEAD, crown);
            vm.stopPrank();
            (, shine) = bonus(s1);
            assertEq(shine, crownShine[i] + 10 + 2 + 20);
            (bool ok, uint256 slot, uint256 sh) = wview.wardrobeSeasonPiece(crown);
            assertTrue(ok);
            assertEq(slot, HEAD);
            assertEq(sh, crownShine[i]);
        }
        (bool isPiece,,) = wview.wardrobeSeasonPiece(lid(CAP));
        assertFalse(isPiece, "a wardrobe copy is no Season piece");
    }

    function test_ASeasonItemGoesNowhereButItsOwnSlot() public {
        uint256 back = giveSeason(alice, 1, 2);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, back, HEAD));
        wardrobe.wardrobeEquip(s1, HEAD, back);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, back, TRAIL));
        wardrobe.wardrobeEquip(s1, TRAIL, back);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, back, BODY));
        wardrobe.wardrobeEquip(s1, BODY, back);
        vm.stopPrank();
    }

    function test_ASeasonItemMustBeHeldAndReal() public {
        uint256 face = seasonPiece(2, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHeld.selector, face));
        wardrobe.wardrobeEquip(s1, EYES, face);
        uint256 bad = LibLedger.makeId(LibLedger.KIND_SEASON, seasonItemId(2, 7)); // idx 7 is no item
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotAPiece.selector, bad));
        wardrobe.wardrobeEquip(s1, FACE, bad);
        bad = LibLedger.makeId(LibLedger.KIND_SEASON, (1 << 16) | 1); // week 0 is no week
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotAPiece.selector, bad));
        wardrobe.wardrobeEquip(s1, FACE, bad);
    }

    function test_SoldWithTheSendlingTheSeasonItemGoesWithIt() public {
        uint256 trail = giveSeason(alice, 4, 3);
        vm.prank(alice);
        wardrobe.wardrobeEquip(s1, TRAIL, trail);
        vm.prank(alice);
        ledger.transfer(bob, s1, 1);
        assertEq(wornOf(s1)[TRAIL], trail);
        vm.prank(bob);
        wardrobe.wardrobeUnequip(s1, TRAIL);
        assertEq(bal(bob, trail), 1);
    }

    function test_AnEmailAccountsSeasonItemComesFromItsVault() public {
        uint256 head = giveSeason(vaultOf(erinId), 1, 0);
        relayAs(erinId, abi.encodeCall(WardrobeFacet.wardrobeEquip, (s3, HEAD, head)));
        assertEq(wornOf(s3)[HEAD], head);
        assertEq(bal(vaultOf(erinId), head), 0);
    }

    function test_LooksHoldSeasonItems() public {
        uint256 back = giveSeason(alice, 1, 2);
        give(alice, CAP, 1);
        uint256[16] memory items;
        items[HEAD] = lid(CAP);
        items[BACK] = back;
        vm.prank(alice);
        uint256 id = looks.wardrobeSaveLook(s1, "Season best", items);
        assertEq(wview.wardrobeLook(s1, id).items[BACK], back);
        vm.prank(alice);
        uint256[16] memory worn = looks.wardrobeWearLook(s1, id);
        assertEq(worn[BACK], back);
        assertEq(worn[HEAD], lid(CAP));
        items[TRAIL] = back;
        items[BACK] = 0;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, back, TRAIL));
        looks.wardrobeSaveLook(s1, "Wrong", items);
    }

    function test_SeasonItemsAreNeverSetPiecesNorLent() public {
        give(alice, PANTS, 1);
        uint256 head = giveSeason(alice, 1, 0);
        vm.prank(alice);
        wardrobe.wardrobeEquip(s1, HEAD, head);
        equip(alice, s1, BODY, PANTS);
        assertEq(wview.wardrobeSetsWornOf(s1).length, 0, "Toy Soldier needs the Toy Cap");
        uint256 back = giveSeason(alice, 1, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, back));
        lend.wardrobeLend(back, 1, bobId, uint64(block.timestamp + 1 days), false, 0);
    }

    function test_AWorldWithoutSeasonHallsViewRefusesSeasonPieces() public {
        bytes4[] memory gone = new bytes4[](1);
        gone[0] = SeasonsViewFacet.seasonItem.selector;
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, gone);
        cutter.diamondCut(cuts, address(0), "");
        uint256 back = giveSeason(alice, 1, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotAPiece.selector, back));
        wardrobe.wardrobeEquip(s1, BACK, back);
        give(alice, CAP, 1);
        equip(alice, s1, HEAD, CAP);
        assertEq(wornOf(s1)[HEAD], CAP, "wardrobe copies are untouched by it");
    }

    /// @dev Eyes and face apart (2026-12-02): Season Hall's face items are eyewear, so they go in the eyes slot and the
    ///      face slot refuses them; the face slot keeps for face pieces, both worn at once.
    function test_SeasonEyewearGoesInTheEyesSlotNeverTheFace() public {
        uint256 shades = giveSeason(alice, 3, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, shades, FACE));
        wardrobe.wardrobeEquip(s1, FACE, shades);
        give(alice, MASK, 1); // a face piece
        vm.startPrank(alice);
        wardrobe.wardrobeEquip(s1, EYES, shades);
        wardrobe.wardrobeEquip(s1, FACE, lid(MASK));
        vm.stopPrank();
        uint256[16] memory w = wornOf(s1);
        assertEq(w[EYES], shades);
        assertEq(w[FACE], MASK, "both on at once: eyes and face never conflict");
    }
}
