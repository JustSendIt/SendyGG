// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LibSendling} from "../../contracts/sendlings/libraries/LibSendling.sol";
import {WrapSlotInit} from "../../contracts/sendlings/WrapSlotInit.sol";
import {WrapSlotViewFacet} from "../../contracts/sendlings/WrapSlotViewFacet.sol";
import "../../contracts/sendlings/libraries/LibWrapSlot.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";
import {WardrobeLookView, WardrobeLoanView} from "../../contracts/sendlings/WardrobeViewFacet.sol";

/// @dev Test-only: the Sendling module's serial counter (the fixture mints Sendlings straight into the ledger).
contract SerialsFacet {
    function wtSetSerials(uint64 n) external {
        LibSendling.s().serials = n;
    }
}

/// @dev One Vehicle wrap slot (LibWrapSlot): the backdrop's slot 9 is the wrap slot; the wraps that filled slot 10 move
///      there once, with their worn copies (own or borrowed) and saved looks, and nobody loses a copy.
contract WrapSlotTest is WardrobeFixture, IWrapSlotEvents {
    uint256 internal constant WRAP = 10; // a wrap type that fills slot 10 (as the Sendmas Wrap did on 2026-12-01)
    uint8 internal constant OLD = 10;
    uint8 internal constant WRAP_SLOT = 9;

    function setUp() public {
        setUpWardrobe();
        cutIn(address(new SerialsFacet()), _one(SerialsFacet.wtSetSerials.selector), address(0), "");
        SerialsFacet(diamond).wtSetSerials(3);
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(WRAP, "Sendmas Wrap", uint16(1) << OLD, false, 0, 100_000, [int8(0), 0, 0, 0], false)));
    }

    function _cutWrapSlot() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new WrapSlotViewFacet()), ADD, _one(WrapSlotViewFacet.wardrobeWrapSlot.selector));
        cutIn(cuts, address(new WrapSlotInit()), abi.encodeCall(WrapSlotInit.initWrapSlot, ()));
    }

    function _slotsOf(uint256 typeId) internal view returns (uint16) {
        return wview.wardrobeType(typeId).slots;
    }

    function test_AWornWrapMovesToTheWrapSlotAndTheTypeWithIt() public {
        give(alice, WRAP, 1);
        equip(alice, s1, OLD, WRAP);
        assertEq(wornOf(s1)[OLD], WRAP);
        vm.expectEmit(true, true, false, true, diamond);
        emit WrapSlotWornMoved(s1, lid(WRAP), 0);
        vm.expectEmit(true, false, false, true, diamond);
        emit WrapSlotTypeMoved(WRAP);
        _cutWrapSlot();
        assertEq(_slotsOf(WRAP), uint16(1) << WRAP_SLOT, "the type fills slot 9");
        assertEq(_slotsOf(BACKDROP), uint16(1) << WRAP_SLOT, "a backdrop's slot is the wrap slot: unchanged");
        uint256[16] memory w = wornOf(s1);
        assertEq(w[WRAP_SLOT], WRAP, "worn in slot 9");
        assertEq(w[OLD], 0);
        assertEq(ledger.balanceOf(escrow, lid(WRAP)), 1, "still in the worn escrow: nothing moved");
        (uint8 slot, bool moved, uint256 types, uint256 worn, uint256 returned, uint256 lookN, uint256 renamed) = WrapSlotViewFacet(diamond).wardrobeWrapSlot();
        assertEq(abi.encode(slot, moved, types, worn, returned, lookN, renamed), abi.encode(uint8(9), true, uint256(1), uint256(1), uint256(0), uint256(0), uint256(0)));
        // it comes off from slot 9 like any piece, back to Alice
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, WRAP_SLOT);
        assertEq(ledger.balanceOf(alice, lid(WRAP)), 1);
        // and goes on only there now
        vm.expectRevert();
        equip(alice, s1, OLD, WRAP);
        equip(alice, s1, WRAP_SLOT, WRAP);
        assertEq(wornOf(s1)[WRAP_SLOT], WRAP);
    }

    function test_WhereTheWrapSlotIsTakenTheOldWrapComesOffToItsHolder() public {
        give(bob, WRAP, 1);
        give(bob, BACKDROP, 1);
        equip(bob, s2, BACKDROP_SLOT, BACKDROP);
        equip(bob, s2, OLD, WRAP);
        vm.expectEmit(true, true, false, true, diamond);
        emit WrapSlotWornReturned(s2, lid(WRAP), bob);
        _cutWrapSlot();
        uint256[16] memory w = wornOf(s2);
        assertEq(w[WRAP_SLOT], BACKDROP, "the former backdrop stays on: it is the Sendling's wrap now");
        assertEq(w[OLD], 0);
        assertEq(ledger.balanceOf(bob, lid(WRAP)), 1, "Bob has his copy back");
        assertEq(ledger.balanceOf(escrow, lid(WRAP)), 0);
        (, , , uint256 worn, uint256 returned, , ) = WrapSlotViewFacet(diamond).wardrobeWrapSlot();
        assertEq(worn, 0);
        assertEq(returned, 1);
    }

    function test_ABorrowedWrapMovesWithItsLoan() public {
        give(alice, WRAP, 1);
        vm.prank(alice);
        uint256 loanId = lend.wardrobeLend(WRAP, 1, bobId, uint64(block.timestamp + 30 days), true, 0);
        takeFree(bobId, loanId);
        equip(bob, s2, OLD, WRAP);
        _cutWrapSlot();
        assertEq(wornOf(s2)[WRAP_SLOT], WRAP, "the borrowed copy is worn in slot 9");
        // the loan knows where: taking it off frees the loan's copy
        vm.prank(bob);
        wardrobe.wardrobeUnequip(s2, WRAP_SLOT);
        WardrobeLoanView memory l = wview.wardrobeLoan(loanId);
        assertEq(l.worn, 0, "the loan's worn count back to 0");
        assertEq(wornOf(s2)[WRAP_SLOT], 0);
    }

    function test_SavedLooksMoveTheirWrapToo() public {
        give(alice, WRAP, 1);
        uint256[16] memory items;
        items[OLD] = lid(WRAP);
        vm.prank(alice);
        looks.wardrobeSaveLook(s1, "Sleigh", items);
        items[BACKDROP_SLOT] = lid(BACKDROP);
        vm.prank(alice);
        looks.wardrobeSaveLook(s1, "Launch", items);
        _cutWrapSlot();
        WardrobeLookView memory a = wview.wardrobeLook(s1, 1);
        WardrobeLookView memory b = wview.wardrobeLook(s1, 2);
        assertEq(a.items[WRAP_SLOT], lid(WRAP), "moved to slot 9");
        assertEq(a.items[OLD], 0);
        assertEq(b.items[WRAP_SLOT], lid(BACKDROP), "slot 9 kept its own");
        assertEq(b.items[OLD], 0, "the wish for the old slot dropped");
        assertEq(ledger.balanceOf(alice, lid(WRAP)), 1, "a look holds no copy: nothing moved");
        (, , , , , uint256 lookN, ) = WrapSlotViewFacet(diamond).wardrobeWrapSlot();
        assertEq(lookN, 2);
    }

    function test_ItRunsOnceAndAWorldWithoutOldWrapsChangesNothing() public {
        give(alice, BACKDROP, 1);
        equip(alice, s1, BACKDROP_SLOT, BACKDROP);
        _cutWrapSlot();
        assertEq(wornOf(s1)[BACKDROP_SLOT], BACKDROP, "a worn backdrop is the wrap it wears now, untouched");
        WrapSlotInit again = new WrapSlotInit();
        vm.expectRevert(WrapSlotAlreadyMoved.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(WrapSlotInit.initWrapSlot, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initWrapSlot();
    }

    function test_NoWrapTypeNoWork() public {
        // a world whose wraps already fill slot 9 (a fresh one): the move only records itself
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(WRAP + 1, "Northern Lights", uint16(1) << WRAP_SLOT, false, 3, 500, [int8(0), 0, 0, 0], false)));
        _cutWrapSlot();
        (, bool moved, uint256 types, , , , ) = WrapSlotViewFacet(diamond).wardrobeWrapSlot();
        assertTrue(moved);
        assertEq(types, 1, "only the slot-10 one");
        assertEq(_slotsOf(WRAP + 1), uint16(1) << WRAP_SLOT);
    }

    function test_ABackdropNamedSoIsCalledAWrapNow() public {
        uint256 snowy = WRAP + 1;
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(snowy, "Snowy Night Backdrop", uint16(1) << WRAP_SLOT, false, 3, 500, [int8(0), 0, 0, 0], false)));
        give(alice, snowy, 1); // (its ledger name is set at the first mint)
        assertEq(ledger.name(lid(snowy)), "Snowy Night Backdrop");
        vm.expectEmit(true, false, false, true, diamond);
        emit WrapSlotTypeRenamed(snowy, "Snowy Night Wrap");
        _cutWrapSlot();
        assertEq(wview.wardrobeType(snowy).name, "Snowy Night Wrap");
        assertEq(ledger.name(lid(snowy)), "Snowy Night Wrap", "the ledger's name too");
        assertEq(wview.wardrobeType(BACKDROP).name, "Launch Day", "a name without the word stays");
        assertEq(ledger.balanceOf(alice, lid(snowy)), 1, "same id, same copy");
        (, , , , , , uint256 renamed) = WrapSlotViewFacet(diamond).wardrobeWrapSlot();
        assertEq(renamed, 1);
    }
}
