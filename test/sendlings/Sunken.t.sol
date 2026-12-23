// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {SunkenFacet} from "../../contracts/sendlings/SunkenFacet.sol";
import {SunkenViewFacet} from "../../contracts/sendlings/SunkenViewFacet.sol";
import {SunkenAdminFacet} from "../../contracts/sendlings/SunkenAdminFacet.sol";
import {SunkenInit} from "../../contracts/sendlings/SunkenInit.sol";
import "../../contracts/sendlings/libraries/LibSunken.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev The Sunken Treasure (contracts/sendlings/SUNKEN.md): the operator opens a chest on the sea floor for a Send ID,
///      one wardrobe copy from the pool, once per Send ID per chest; every chest stays for everyone else.
contract SunkenTest is WardrobeFixture, ISunkenEvents {
    SunkenFacet internal sunken;
    SunkenViewFacet internal sview;
    SunkenAdminFacet internal sadmin;

    function setUp() public {
        setUpWardrobe();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new SunkenFacet()), ADD, _one(SunkenFacet.sunkenOpen.selector));
        bytes4[] memory v = new bytes4[](2);
        (v[0], v[1]) = (SunkenViewFacet.sunkenInfo.selector, SunkenViewFacet.sunkenOf.selector);
        cuts[1] = IDiamond.FacetCut(address(new SunkenViewFacet()), ADD, v);
        cuts[2] = IDiamond.FacetCut(address(new SunkenAdminFacet()), ADD, _one(SunkenAdminFacet.sunkenAdminSet.selector));
        cutIn(cuts, address(new SunkenInit()), abi.encodeCall(SunkenInit.initSunken, ()));
        sunken = SunkenFacet(diamond);
        sview = SunkenViewFacet(diamond);
        sadmin = SunkenAdminFacet(diamond);
        sadmin.sunkenAdminSet(12, _pool3(CAP, SHADES, PUP));
    }

    function _pool3(uint256 a, uint256 b, uint256 c) internal pure returns (uint256[] memory p) {
        p = new uint256[](3);
        (p[0], p[1], p[2]) = (a, b, c);
    }

    function _open(uint256 account, uint256 chest, uint256 typeId) internal {
        vm.prank(operator);
        sunken.sunkenOpen(account, chest, typeId);
    }

    function test_InitRunsOnce() public {
        SunkenInit init = new SunkenInit();
        vm.expectRevert(SunkenAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(SunkenInit.initSunken, ()));
    }

    function test_OpensAChestIntoTheFirstWallet() public {
        uint256 lid = LibWardrobe.ledgerId(SHADES);
        vm.expectEmit(true, true, true, true, diamond);
        emit SunkenFound(aliceId, 3, SHADES, alice);
        _open(aliceId, 3, SHADES);
        assertEq(ledger.balanceOf(alice, lid), 1);
        (uint64 mask, uint256[] memory got) = sview.sunkenOf(aliceId);
        assertEq(mask, 8);
        assertEq(got.length, 12);
        assertEq(got[3], SHADES);
        assertEq(got[0], 0);
        SunkenView memory v = sview.sunkenInfo();
        assertEq(v.chests, 12);
        assertEq(v.pool.length, 3);
        assertEq(v.opened, 1);
        assertEq(v.finders, 1);
        assertGt(t.wtPoints(aliceId), 0, "it earns Send Power");
    }

    function test_AWalletlessSendIdsPieceWaitsInItsVault() public {
        _open(erinId, 0, PUP);
        assertEq(ledger.balanceOf(vaultOf(erinId), LibWardrobe.ledgerId(PUP)), 1);
    }

    function test_OncePerSendIdPerChestAndEveryChestStaysForEveryone() public {
        _open(bobId, 1, CAP);
        vm.expectRevert(abi.encodeWithSelector(SunkenAlreadyFound.selector, bobId, 1));
        _open(bobId, 1, SHADES);
        _open(bobId, 2, CAP); // another chest
        _open(carolId, 1, CAP); // the same chest, another Send ID
        _open(carolId, 11, SHADES); // the last chest
        assertEq(sview.sunkenInfo().finders, 2);
        assertEq(sview.sunkenInfo().opened, 4);
    }

    function test_OnlyRealChestsPiecesAndSendIds() public {
        vm.expectRevert(abi.encodeWithSelector(SunkenBadChest.selector, 12, 12));
        _open(aliceId, 12, CAP);
        vm.expectRevert(abi.encodeWithSelector(SunkenNotInPool.selector, PISTOL));
        _open(aliceId, 0, PISTOL);
        vm.expectRevert(abi.encodeWithSelector(SunkenNoAccount.selector, 999));
        _open(999, 0, CAP);
    }

    function test_OnlyTheOperatorOpens() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        sunken.sunkenOpen(aliceId, 0, CAP);
        // and never through the relay: the diamond calling itself is no operator
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, diamond));
        sunken.sunkenOpen(aliceId, 0, CAP);
    }

    function test_PausedOrAPausedWardrobeStopsIt() public {
        admin.adminSetPaused(LibSunken.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSunken.MODULE));
        _open(aliceId, 0, CAP);
        admin.adminSetPaused(LibSunken.MODULE, false);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        _open(aliceId, 0, CAP);
    }

    function test_ASoldOutPieceIsRefusedAndThePoolCanChange() public {
        wadmin.wardrobeAdminSetMaxSupply(PUP, 1);
        _open(aliceId, 0, PUP);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSoldOut.selector, PUP, 1, 0));
        _open(bobId, 0, PUP);
        sadmin.sunkenAdminSet(16, _pool3(CAP, SHADES, MASK));
        _open(bobId, 15, MASK);
        vm.expectRevert(abi.encodeWithSelector(SunkenNotInPool.selector, PUP));
        _open(carolId, 0, PUP);
        (, uint256[] memory got) = sview.sunkenOf(aliceId);
        assertEq(got[0], PUP, "what was opened keeps what it held");
        assertEq(got.length, 16);
    }

    function test_TheOwnersRules() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sadmin.sunkenAdminSet(12, _pool3(CAP, SHADES, PUP));
        vm.expectRevert(SunkenBadConfig.selector);
        sadmin.sunkenAdminSet(65, _pool3(CAP, SHADES, PUP));
        vm.expectRevert(SunkenBadConfig.selector);
        sadmin.sunkenAdminSet(0, _pool3(CAP, SHADES, PUP));
        vm.expectRevert(SunkenBadConfig.selector);
        sadmin.sunkenAdminSet(11, _pool3(CAP, SHADES, PUP)); // never fewer chests than before
        vm.expectRevert(SunkenBadConfig.selector);
        sadmin.sunkenAdminSet(12, _pool3(CAP, CAP, PUP));
        vm.expectRevert(SunkenBadConfig.selector);
        sadmin.sunkenAdminSet(12, new uint256[](0));
        vm.expectRevert(); // an unknown wardrobe type
        sadmin.sunkenAdminSet(12, _pool3(CAP, SHADES, 77));
        sadmin.sunkenAdminSet(64, _pool3(CAP, SHADES, PUP));
        _open(aliceId, 63, CAP); // the 64th chest: the mask's top bit
        (uint64 mask, ) = sview.sunkenOf(aliceId);
        assertEq(mask, uint64(1) << 63);
    }
}
