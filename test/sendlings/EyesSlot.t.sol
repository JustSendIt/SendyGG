// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LibSendling} from "../../contracts/sendlings/libraries/LibSendling.sol";
import {EyesSlotInit} from "../../contracts/sendlings/EyesSlotInit.sol";
import {EyesSlotViewFacet} from "../../contracts/sendlings/EyesSlotViewFacet.sol";
import "../../contracts/sendlings/libraries/LibEyesSlot.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";
import {WardrobeLookView} from "../../contracts/sendlings/WardrobeViewFacet.sol";

/// @dev Test-only: the state a world had before eyes and face came apart (a Season item worn, or saved, in a face
///      slot), and the Sendling module's serial counter (the fixture mints Sendlings straight into the ledger).
contract OldFaceFacet {
    function wtOldFace(uint256 sid, uint256 piece, uint256 account) external {
        require(LibWardrobe.putOn(sid, LibWardrobe.bit(LibWardrobe.SLOT_FACE), piece, account), "not on");
    }

    function wtOldLook(uint256 sid, uint64[16] calldata items) external {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        uint256 id = ++st.lookCount[sid];
        st.looks[sid][id].items = items;
        st.looks[sid][id].name = "old";
    }

    function wtSerials(uint64 n) external {
        LibSendling.s().serials = n;
    }
}

/// @dev Eyes and face apart (LibEyesSlot): Season Hall's eyewear worn or saved in a face slot moves to the eyes slot once,
///      or comes off to its holder where that is taken; nobody loses a copy, and face pieces stay where they are.
contract EyesSlotTest is WardrobeFixture, IEyesSlotEvents {
    OldFaceFacet internal old;

    function setUp() public {
        setUpWardrobe();
        bytes4[] memory sel = new bytes4[](3);
        (sel[0], sel[1], sel[2]) = (OldFaceFacet.wtOldFace.selector, OldFaceFacet.wtOldLook.selector, OldFaceFacet.wtSerials.selector);
        cutIn(address(new OldFaceFacet()), sel, address(0), "");
        old = OldFaceFacet(diamond);
        old.wtSerials(3);
    }

    function _cut() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new EyesSlotViewFacet()), ADD, _one(EyesSlotViewFacet.wardrobeEyesSlot.selector));
        cutIn(cuts, address(new EyesSlotInit()), abi.encodeCall(EyesSlotInit.initEyesSlot, ()));
    }

    function test_SeasonEyewearInAFaceSlotMovesToTheEyes() public {
        uint256 shades = giveSeason(alice, 2, 1);
        old.wtOldFace(s1, shades, aliceId);
        assertEq(wornOf(s1)[FACE], shades, "the old state: eyewear in the face slot");
        vm.expectEmit(true, true, false, true, diamond);
        emit EyesSlotWornMoved(s1, shades);
        _cut();
        uint256[16] memory w = wornOf(s1);
        assertEq(w[EYES], shades);
        assertEq(w[FACE], 0, "the face slot is free for a face piece");
        assertEq(ledger.balanceOf(escrow, shades), 1, "still in the worn escrow");
        (bool moved, uint256 worn, uint256 returned, uint256 looks) = EyesSlotViewFacet(diamond).wardrobeEyesSlot();
        assertEq(abi.encode(moved, worn, returned, looks), abi.encode(true, uint256(1), uint256(0), uint256(0)));
        // a face piece goes on beside it; the eyewear comes off from the eyes slot like any piece
        give(alice, MASK, 1);
        equip(alice, s1, FACE, MASK);
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, EYES);
        assertEq(ledger.balanceOf(alice, shades), 1);
        assertEq(wornOf(s1)[FACE], MASK);
    }

    function test_WhereTheEyesAreTakenTheSeasonItemComesOffToItsHolder() public {
        uint256 shades = giveSeason(bob, 2, 1);
        old.wtOldFace(s2, shades, bobId);
        give(bob, SHADES, 1);
        equip(bob, s2, EYES, SHADES);
        vm.expectEmit(true, true, false, true, diamond);
        emit EyesSlotWornReturned(s2, shades, bob);
        _cut();
        uint256[16] memory w = wornOf(s2);
        assertEq(w[EYES], SHADES, "the wardrobe's eyewear stays on");
        assertEq(w[FACE], 0);
        assertEq(ledger.balanceOf(bob, shades), 1, "Bob has his Season item back");
    }

    function test_SavedLooksMoveTheirSeasonEyewearToo() public {
        uint256 shades = giveSeason(alice, 2, 1);
        uint64 packed = LibWardrobe.SEASON_FLAG | uint64(LibLedger.subOf(shades));
        uint64[16] memory items;
        items[FACE] = packed;
        old.wtOldLook(s1, items);
        items[EYES] = uint64(SHADES);
        old.wtOldLook(s1, items);
        items[FACE] = uint64(MASK); // a face piece in a look stays
        items[EYES] = 0;
        old.wtOldLook(s1, items);
        _cut();
        WardrobeLookView memory a = wview.wardrobeLook(s1, 1);
        WardrobeLookView memory b = wview.wardrobeLook(s1, 2);
        WardrobeLookView memory c = wview.wardrobeLook(s1, 3);
        assertEq(a.items[EYES], shades);
        assertEq(a.items[FACE], 0);
        assertEq(b.items[EYES], lid(SHADES), "its eyes slot kept its own");
        assertEq(b.items[FACE], 0, "the wish for the face dropped");
        assertEq(c.items[FACE], lid(MASK), "a face piece stays in the face slot");
        (,,, uint256 looks) = EyesSlotViewFacet(diamond).wardrobeEyesSlot();
        assertEq(looks, 2);
    }

    function test_ItRunsOnceAndLeavesFacePiecesBe() public {
        give(alice, MASK, 1);
        equip(alice, s1, FACE, MASK);
        _cut();
        assertEq(wornOf(s1)[FACE], MASK);
        EyesSlotInit again = new EyesSlotInit();
        vm.expectRevert(EyesSlotAlreadyMoved.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(EyesSlotInit.initEyesSlot, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initEyesSlot();
    }
}
