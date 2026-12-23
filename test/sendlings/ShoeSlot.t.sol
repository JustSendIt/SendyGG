// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ShoeSlotFacet} from "../../contracts/sendlings/ShoeSlotFacet.sol";
import {ShoeSlotViewFacet} from "../../contracts/sendlings/ShoeSlotViewFacet.sol";
import {ShoeSlotAdminFacet} from "../../contracts/sendlings/ShoeSlotAdminFacet.sol";
import {ShoeSlotInit} from "../../contracts/sendlings/ShoeSlotInit.sol";
import "../../contracts/sendlings/libraries/LibShoeSlot.sol";
import {SEASON_LENGTH} from "../../contracts/seasons/libraries/LibSeasons.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";
import {ISeasonPieceEvents} from "../../contracts/seasons/libraries/LibSeasonWardrobe.sol";

/// @dev Test-only: a Send ID's season XP (Season Hall's credit path is the Send Power hook, not under test here).
contract SeasonXpFacet {
    function wtSeasonXp(uint256 season, uint256 account, uint256 xp) external {
        LibSeasons.s().xp[season][account] = xp;
    }

    function wtShoesNeed(uint256 season, uint256 week) external view returns (uint256) {
        (SeasonRules memory r,) = LibSeasons.rulesFor(season);
        return LibSeasons.xpNeeded(r, week, LibShoeSlot.SHOES_IDX);
    }
}

/// @dev The shoe slot (LibShoeSlot): shoes fill slot 10 alone and go on like any wardrobe copy; Season Hall hands out a
///      pair a week, claimed once per Send ID on Season Hall's terms, minted where its items land.
contract ShoeSlotTest is WardrobeFixture, IShoeSlotEvents, ISeasonPieceEvents {
    uint8 internal constant FEET = 10;
    uint256 internal constant SNEAKERS = 10;
    uint256 internal constant BOOTS = 11;
    uint256 internal constant WIDE = 12; // feet and body at once: not a pair of shoes

    ShoeSlotFacet internal shoes;
    ShoeSlotViewFacet internal shoesView;
    ShoeSlotAdminFacet internal shoesAdmin;
    SeasonXpFacet internal xp;

    function setUp() public {
        setUpWardrobe();
        bytes4[] memory x = new bytes4[](2);
        (x[0], x[1]) = (SeasonXpFacet.wtSeasonXp.selector, SeasonXpFacet.wtShoesNeed.selector);
        cutIn(address(new SeasonXpFacet()), x, address(0), "");
        xp = SeasonXpFacet(diamond);
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](3);
        ts[0] = _typeSlots(SNEAKERS, "Canvas Sneakers", uint16(1) << FEET, false, 0, 1000, [int8(1), 0, 0, 0], false);
        ts[1] = _typeSlots(BOOTS, "Rain Boots", uint16(1) << FEET, false, 1, 500, [int8(0), 1, 0, 0], false);
        ts[2] = _typeSlots(WIDE, "Onesie Boots", (uint16(1) << FEET) | 1, false, 0, 1000, [int8(0), 0, 0, 0], false);
        wadmin.wardrobeAdminAddTypes(ts);
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new ShoeSlotFacet()), ADD, _one(ShoeSlotFacet.seasonClaimShoes.selector));
        bytes4[] memory v = new bytes4[](3);
        (v[0], v[1], v[2]) = (ShoeSlotViewFacet.wardrobeShoeSlot.selector, ShoeSlotViewFacet.seasonShoes.selector, ShoeSlotViewFacet.seasonShoesClaimed.selector);
        cuts[1] = IDiamond.FacetCut(address(new ShoeSlotViewFacet()), ADD, v);
        cuts[2] = IDiamond.FacetCut(address(new ShoeSlotAdminFacet()), ADD, _one(ShoeSlotAdminFacet.seasonSetShoes.selector));
        cutIn(cuts, address(new ShoeSlotInit()), abi.encodeCall(ShoeSlotInit.initShoeSlot, ())); // (it marks the claim relayable)
        shoes = ShoeSlotFacet(diamond);
        shoesView = ShoeSlotViewFacet(diamond);
        shoesAdmin = ShoeSlotAdminFacet(diamond);
    }

    function test_TheInitRunsOnlyByDelegatecall() public {
        ShoeSlotInit init = new ShoeSlotInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initShoeSlot();
    }

    function _weeks(uint16 a, uint16 b, uint16 c) internal pure returns (uint16[] memory w) {
        w = new uint16[](3);
        (w[0], w[1], w[2]) = (a, b, c);
    }

    function _shoesOf(uint256 week) internal pure returns (uint256) {
        return (1 << 16) | (week << 8) | LibShoeSlot.SHOES_IDX;
    }

    function test_ShoesGoOnTheFeetAloneBesideABodyPiece() public {
        give(alice, SNEAKERS, 1);
        give(alice, PANTS, 1);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(SNEAKERS), BODY));
        wardrobe.wardrobeEquip(s1, BODY, lid(SNEAKERS));
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeEquipped(s1, FEET, uint16(1) << FEET, lid(SNEAKERS), alice, 0);
        wardrobe.wardrobeEquip(s1, FEET, lid(SNEAKERS));
        wardrobe.wardrobeEquip(s1, BODY, lid(PANTS));
        vm.stopPrank();
        uint256[16] memory w = wornOf(s1);
        assertEq(w[FEET], SNEAKERS, "the shoes in the feet slot");
        assertEq(w[BODY], PANTS, "the pants stay: no slot knocks another off");
        (int256[4] memory m,) = bonus(s1);
        assertEq(m[0], 1, "the shoes' modifiers count");
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, FEET);
        assertEq(bal(alice, lid(SNEAKERS)), 1, "off again, back to the holder");
        assertEq(wornOf(s1)[BODY], PANTS);
    }

    function test_TheOwnerNamesEachWeeksShoesAndOnlyShoes() public {
        vm.expectEmit(true, true, false, true, diamond);
        emit ShoeSlotShoesSet(1, 2, 0);
        shoesAdmin.seasonSetShoes(1, 1, _weeks(uint16(SNEAKERS), 0, uint16(BOOTS)));
        uint16[13] memory got = shoesView.seasonShoes(1);
        assertEq(got[0], SNEAKERS);
        assertEq(got[1], 0);
        assertEq(got[2], BOOTS);
        assertEq(shoesView.seasonShoes(2)[0], 0, "another season names its own");
        // a later week keeps the earlier ones
        shoesAdmin.seasonSetShoes(1, 13, _one16(uint16(BOOTS)));
        got = shoesView.seasonShoes(1);
        assertEq(got[0], SNEAKERS);
        assertEq(got[12], BOOTS);
        vm.expectRevert(abi.encodeWithSelector(ShoeSlotBadType.selector, 1, PANTS));
        shoesAdmin.seasonSetShoes(1, 1, _one16(uint16(PANTS)));
        vm.expectRevert(abi.encodeWithSelector(ShoeSlotBadType.selector, 1, WIDE));
        shoesAdmin.seasonSetShoes(1, 1, _one16(uint16(WIDE)));
        vm.expectRevert(abi.encodeWithSelector(ShoeSlotBadType.selector, 1, 99));
        shoesAdmin.seasonSetShoes(1, 1, _one16(99));
        vm.expectRevert(abi.encodeWithSelector(ShoeSlotBadWeeks.selector, 12, 3));
        shoesAdmin.seasonSetShoes(1, 12, _weeks(uint16(SNEAKERS), 0, 0));
        vm.expectRevert(abi.encodeWithSelector(ShoeSlotBadWeeks.selector, 0, 1));
        shoesAdmin.seasonSetShoes(1, 0, _one16(uint16(SNEAKERS)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, address(this)));
        shoesAdmin.seasonSetShoes(1, 1, _one16(uint16(SNEAKERS)));
    }

    function test_AWeeksShoesAreClaimedOnceOnSeasonHallsTerms() public {
        shoesAdmin.seasonSetShoes(1, 1, _weeks(uint16(SNEAKERS), uint16(BOOTS), 0));
        uint256 need1 = xp.wtShoesNeed(1, 1);
        assertGt(need1, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotEnoughXp.selector, _shoesOf(1), 0, need1));
        shoes.seasonClaimShoes(_shoesOf(1));
        xp.wtSeasonXp(1, aliceId, 1e30);
        vm.expectEmit(true, true, true, true, diamond);
        emit ShoeSlotClaimed(aliceId, _shoesOf(1), SNEAKERS);
        vm.expectEmit(true, true, true, true, diamond);
        emit SeasonPieceDelivered(aliceId, _shoesOf(1), SNEAKERS, alice2);
        vm.prank(alice2);
        shoes.seasonClaimShoes(_shoesOf(1));
        assertEq(bal(alice2, lid(SNEAKERS)), 1, "where Season Hall's items land: the calling wallet");
        assertEq(shoesView.seasonShoesClaimed(aliceId, 1), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonAlreadyOwned.selector, _shoesOf(1)));
        shoes.seasonClaimShoes(_shoesOf(1));
        // week 2's opens a week in
        uint256 opens = T0 + 7 days;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonItemNotReleased.selector, _shoesOf(2), opens));
        shoes.seasonClaimShoes(_shoesOf(2));
        vm.warp(opens);
        vm.prank(alice);
        shoes.seasonClaimShoes(_shoesOf(2));
        assertEq(bal(alice, lid(BOOTS)), 1);
        assertEq(shoesView.seasonShoesClaimed(aliceId, 1), 3);
        // a week with none named, and an id that isn't a pair of shoes, are no items
        vm.warp(opens + 7 days);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, _shoesOf(3)));
        shoes.seasonClaimShoes(_shoesOf(3));
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, seasonItemId(1, 4)));
        shoes.seasonClaimShoes(seasonItemId(1, 4));
        vm.stopPrank();
        (uint8 slot, uint256 idx, uint256 claims) = shoesView.wardrobeShoeSlot();
        assertEq(slot, FEET);
        assertEq(idx, 10);
        assertEq(claims, 2);
    }

    function test_ClaimsCloseFourteenDaysAfterTheSeason() public {
        shoesAdmin.seasonSetShoes(1, 1, _one16(uint16(SNEAKERS)));
        xp.wtSeasonXp(1, bobId, 1e30);
        uint256 closes = T0 + SEASON_LENGTH + SEASON_CLAIM_GRACE; // (a season is 90 days)
        vm.warp(closes);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SeasonClaimsClosed.selector, 1, closes));
        shoes.seasonClaimShoes(_shoesOf(1));
        vm.warp(closes - 1);
        vm.prank(bob);
        shoes.seasonClaimShoes(_shoesOf(1));
        assertEq(bal(bob, lid(SNEAKERS)), 1);
    }

    function test_RelayedForAnEmailAccountTheShoesLandInItsVault() public {
        shoesAdmin.seasonSetShoes(1, 1, _one16(uint16(SNEAKERS)));
        xp.wtSeasonXp(1, erinId, 1e30);
        relayAs(erinId, abi.encodeCall(ShoeSlotFacet.seasonClaimShoes, (_shoesOf(1))));
        assertEq(bal(vaultOf(erinId), lid(SNEAKERS)), 1);
        assertEq(shoesView.seasonShoesClaimed(erinId, 1), 1);
    }

    function test_PausedWithSeasonHallAndRefusedWhileTheWardrobeIs() public {
        shoesAdmin.seasonSetShoes(1, 1, _one16(uint16(SNEAKERS)));
        xp.wtSeasonXp(1, aliceId, 1e30);
        admin.adminSetPaused(LibSeasons.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSeasons.MODULE));
        shoes.seasonClaimShoes(_shoesOf(1));
        admin.adminSetPaused(LibSeasons.MODULE, false);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        shoes.seasonClaimShoes(_shoesOf(1));
        admin.adminSetPaused(LibWardrobe.MODULE, false);
        vm.prank(alice);
        shoes.seasonClaimShoes(_shoesOf(1));
    }

    function _one16(uint16 a) internal pure returns (uint16[] memory w) {
        w = new uint16[](1);
        w[0] = a;
    }
}
