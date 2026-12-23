// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture, WardrobeInit} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {WardrobeTypeView, WardrobeSetView, WardrobeConfigView} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import {WardrobeFacet} from "../../contracts/sendlings/WardrobeFacet.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev The catalogue: the init, adding types and sets and every bound on them, the owner's other levers and
///      theirs, the three mint paths (buying, the owner, the workshop's hook) and their caps, names at the first
///      mint, and the hook's guard against the relay.
contract WardrobeCatalogueTest is WardrobeFixture {
    function setUp() public {
        setUpWardrobe();
    }

    // ------------------------------------------------------------------
    // the init
    // ------------------------------------------------------------------

    function test_InitSetsTheCatalogueTierPricesAndTheLookFee() public view {
        WardrobeConfigView memory c = wview.wardrobeConfig();
        uint256[6] memory want = [uint256(25_000), 50_000, 100_000, 500_000, 2_000_000, 10_000_000];
        uint256[6] memory shine = [uint256(1), 2, 5, 10, 20, 50];
        for (uint256 i; i < 6; ++i) {
            assertEq(c.tierPrice[i], want[i] * E18);
            assertEq(c.tierShine[i], shine[i]);
            assertEq(c.tierModBudget[i], i + 2);
        }
        assertEq(c.lookFee, 25_000 * E18);
        assertEq(c.freeLooks, 3);
        assertEq(c.maxLooks, 30);
        assertEq(c.maxLoan, 90 days);
        assertEq(c.types, 9);
        assertEq(c.sets, 3);
        assertEq(c.escrow, escrow);
        assertEq(c.treasury, treasury);
        assertFalse(c.paused);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        WardrobeInit init = new WardrobeInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initWardrobe();
        // a second cut that only re-runs the init is refused by the init itself
        vm.expectRevert(WardrobeAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(WardrobeInit.initWardrobe, ()));
    }

    // ------------------------------------------------------------------
    // types and sets
    // ------------------------------------------------------------------

    function test_TypesReadBackWithTheirTierAndLedgerId() public {
        WardrobeTypeView memory v = wview.wardrobeType(PISTOL);
        assertEq(v.name, "Squirt Pistol");
        assertEq(v.slots, uint16(1) << 5, "an either-hand item's mask names the right hand");
        assertTrue(v.eitherHand);
        assertEq(v.tier, 2);
        assertEq(v.shine, 5);
        assertEq(v.mods[1], 2);
        assertEq(v.mods[3], 1);
        assertEq(v.maxSupply, 250);
        assertEq(v.minted, 0);
        assertEq(v.left, 250);
        assertTrue(v.forSale);
        assertEq(v.price, 100_000 * E18);
        assertEq(v.ledgerId, LibSendlingIds.wardrobeId(PISTOL));
        assertTrue(LibSendlingIds.isWardrobe(v.ledgerId));
        assertEq(LibSendlingIds.wardrobeTypeOf(v.ledgerId), PISTOL);
        assertEq(wview.wardrobeLedgerId(PISTOL), v.ledgerId);
        // the pistol is a piece of two sets
        assertEq(v.sets.length, 2);
        assertEq(v.sets[0], SLINGER);
        assertEq(v.sets[1], GUARD);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wview.wardrobeType(10);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 0));
        wview.wardrobeType(0);
    }

    function test_TypesAndSetsPage() public view {
        WardrobeTypeView[] memory page = wview.wardrobeTypes(3, 4);
        assertEq(page.length, 4);
        assertEq(page[0].id, 3);
        assertEq(page[3].id, 6);
        assertEq(wview.wardrobeTypes(8, 100).length, 2);
        assertEq(wview.wardrobeTypes(10, 100).length, 0);
        assertEq(wview.wardrobeTypes(0, 100).length, 9);
        WardrobeSetView[] memory sets = wview.wardrobeSets(1, 100);
        assertEq(sets.length, 3);
        assertEq(sets[1].name, "Squirt Slinger");
        assertEq(sets[1].pieces.length, 3);
        assertEq(sets[1].pieces[0], PISTOL);
        assertEq(sets[1].pieces[1], PISTOL);
        assertEq(sets[1].shine, 3);
        assertEq(sets[1].mods[1], 2);
    }

    function test_PagesAreAtMostAHundred() public {
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPage.selector, 101, 100));
        wview.wardrobeTypes(1, 101);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPage.selector, 101, 100));
        wview.wardrobeSets(1, 101);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchSet.selector, 4));
        wview.wardrobeSet(4);
    }

    function test_AddingTypesIsTheOwnersInOrderWithinEveryBound() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 0, 100, [int8(0), 0, 0, 0], false)));
        // ids run on from the last one
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadTypeId.selector, 11, 10));
        wadmin.wardrobeAdminAddTypes(_types1(_type(11, "Eleven", 0, 0, 100, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadTypeId.selector, 9, 10));
        wadmin.wardrobeAdminAddTypes(_types1(_type(9, "Again", 0, 0, 100, [int8(0), 0, 0, 0], false)));
        // a name of 1 to 32 bytes
        vm.expectRevert(WardrobeBadName.selector);
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "", 0, 0, 100, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(WardrobeBadName.selector);
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "123456789012345678901234567890123", 0, 0, 100, [int8(0), 0, 0, 0], false)));
        // slots (a mask over the sixteen, never empty; an either-hand item's names the right hand alone) and a tier
        // that exists
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSlots.selector, 0, false));
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(10, "Ten", 0, false, 0, 100, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSlots.selector, BOTH_HANDS, true));
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(10, "Ten", BOTH_HANDS, true, 0, 100, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSlots.selector, uint16(1) << 4, true));
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(10, "Ten", uint16(1) << 4, true, 0, 100, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadTier.selector, 6));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 6, 100, [int8(0), 0, 0, 0], false)));
        // a supply from 1 to the tier's cap
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSupply.selector, 0, 1, 100_000));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 0, 0, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSupply.selector, 11, 1, 10));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 5, 11, [int8(0), 0, 0, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSupply.selector, 101, 1, 100));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 4, 101, [int8(0), 0, 0, 0], false)));
        // modifiers within the tier's budget (tier + 2)
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadMods.selector, 3, 2));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 0, 100, [int8(1), -1, 1, 0], false)));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadMods.selector, 8, 7));
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", 0, 5, 5, [int8(-8), 0, 0, 0], false)));
        // at most 50 a call, at least one
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 0, 50));
        wadmin.wardrobeAdminAddTypes(new WardrobeTypeInput[](0));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 51, 50));
        wadmin.wardrobeAdminAddTypes(new WardrobeTypeInput[](51));
        // and in bounds it is added and announced: a wardrobe type may fit the trail (or back) it shares with
        // Season Hall
        int8[4] memory m = [int8(-3), 2, 1, 1];
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeTypeAdded(10, "Ten", uint16(1) << FIT_TRAIL, false, 5, 10, m, false);
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Ten", FIT_TRAIL, 5, 10, m, false)));
        assertEq(wview.wardrobeConfig().types, 10);
        give(alice, 10, 1);
        equip(alice, s1, TRAIL, 10);
        assertEq(wornOf(s1)[TRAIL], 10);
    }

    function test_AddingSetsChecksEveryPieceCanBeWornAtOnce() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(CAP, PANTS), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSetId.selector, 5, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(5, "Five", _pieces2(CAP, PANTS), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(WardrobeBadName.selector);
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "", _pieces2(CAP, PANTS), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(WardrobeBadPieces.selector);
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", new uint16[](0), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(WardrobeBadPieces.selector);
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", new uint16[](7), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(CAP, 10), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadShine.selector, 21, 20));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(CAP, PANTS), 21, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadMods.selector, 9, 8));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(CAP, PANTS), 1, [int8(3), 3, 3, 0])));
        // two heads can't be worn at once; nor three hand items, nor two left-only ones
        vm.expectRevert(abi.encodeWithSelector(WardrobeSetUnwearable.selector, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(CAP, CROWN), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeSetUnwearable.selector, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces3(PISTOL, PISTOL, SHIELD), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeSetUnwearable.selector, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(SHIELD, SHIELD), 1, [int8(0), 0, 0, 0])));
        // in bounds
        uint16[] memory p = _pieces3(CROWN, SHADES, MASK);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeSetAdded(4, "Star Royal", p, 20, [int8(2), 2, 2, 2]);
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Star Royal", p, 20, [int8(2), 2, 2, 2])));
        assertEq(wview.wardrobeType(MASK).sets[0], 4);
    }

    function test_BatchesAreOneToFifty() public {
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 0, 50));
        wadmin.wardrobeAdminAddSets(new WardrobeSetInput[](0));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 51, 50));
        wadmin.wardrobeAdminAddSets(new WardrobeSetInput[](51));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 0, 50));
        wadmin.wardrobeAdminSetArt(new uint256[](0), new bytes32[](0));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 51, 50));
        wadmin.wardrobeAdminSetArt(new uint256[](51), new bytes32[](51));
        bytes32[] memory h = new bytes32[](1);
        h[0] = keccak256("x");
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wadmin.wardrobeAdminSetArt(_ids1(10), h);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wadmin.wardrobeAdminSetMaxSupply(10, 5);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNothingStranded.selector, lid(10)));
        wadmin.wardrobeAdminSweepStranded(lid(10), owner);
    }

    function test_AMultiSlotTypeIsCheckedAgainstASetsOtherPieces() public {
        // type 10 fills both hands, type 11 the body and the back
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](2);
        ts[0] = _typeSlots(10, "Toy Rake", BOTH_HANDS, false, 0, 1000, [int8(0), 1, 0, 0], true);
        ts[1] = _typeSlots(11, "Rocket Cape", uint16(1) << FIT_BODY | uint16(1) << FIT_BACK, false, 1, 500, [int8(1), 0, 1, 0], true);
        wadmin.wardrobeAdminAddTypes(ts);
        WardrobeTypeView memory v = wview.wardrobeType(10);
        assertEq(v.slots, BOTH_HANDS);
        assertFalse(v.eitherHand);
        // a two-handed toy and any other hand item can't be worn at once; nor the cape and trousers
        vm.expectRevert(abi.encodeWithSelector(WardrobeSetUnwearable.selector, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(10, PISTOL), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeSetUnwearable.selector, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(10, SHIELD), 1, [int8(0), 0, 0, 0])));
        vm.expectRevert(abi.encodeWithSelector(WardrobeSetUnwearable.selector, 4));
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Four", _pieces2(11, PANTS), 1, [int8(0), 0, 0, 0])));
        // with a cap and the cape it is a set
        wadmin.wardrobeAdminAddSets(_sets1(_set(4, "Farmer", _pieces3(10, 11, CAP), 3, [int8(0), 0, 0, 0])));
        assertEq(wview.wardrobeType(10).sets[0], 4);
    }

    function test_ATypeIsAPieceOfAtMostSixteenSets() public {
        for (uint256 i; i < 14; ++i) {
            wadmin.wardrobeAdminAddSets(_sets1(_set(4 + i, "Cap again", _pieces2(CAP, PANTS), 1, [int8(0), 0, 0, 0])));
        }
        assertEq(wview.wardrobeType(CAP).sets.length, 16); // Soldier, Guard and the 14 more
        vm.expectRevert(abi.encodeWithSelector(WardrobeTooManySetsOfType.selector, CAP));
        wadmin.wardrobeAdminAddSets(_sets1(_set(18, "One too many", _pieces2(CAP, SHADES), 1, [int8(0), 0, 0, 0])));
    }

    // ------------------------------------------------------------------
    // the owner's other levers
    // ------------------------------------------------------------------

    function test_ForSaleIsTheOwnersAndBatched() public {
        uint256[] memory ids = new uint256[](2);
        ids[0] = SHIELD;
        ids[1] = BACKDROP;
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSetForSale(ids, true);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeForSaleSet(SHIELD, true);
        wadmin.wardrobeAdminSetForSale(ids, true);
        assertTrue(wview.wardrobeType(SHIELD).forSale);
        assertTrue(wview.wardrobeType(BACKDROP).forSale);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wadmin.wardrobeAdminSetForSale(_ids1(10), false);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 0, 50));
        wadmin.wardrobeAdminSetForSale(new uint256[](0), false);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBatchTooLarge.selector, 51, 50));
        wadmin.wardrobeAdminSetForSale(new uint256[](51), false);
    }

    function test_ACapIsNeverBelowWhatIsMintedNorAboveTheTiers() public {
        give(alice, CROWN, 3);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSetMaxSupply(CROWN, 4);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSupply.selector, 2, 3, 10));
        wadmin.wardrobeAdminSetMaxSupply(CROWN, 2);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSupply.selector, 11, 3, 10));
        wadmin.wardrobeAdminSetMaxSupply(CROWN, 11);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSupply.selector, 0, 1, 100_000));
        wadmin.wardrobeAdminSetMaxSupply(CAP, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeMaxSupplySet(CROWN, 3);
        wadmin.wardrobeAdminSetMaxSupply(CROWN, 3);
        assertEq(wardrobe.wardrobeMintableOf(CROWN), 0);
        wadmin.wardrobeAdminSetMaxSupply(CROWN, 10);
        assertEq(wardrobe.wardrobeMintableOf(CROWN), 7);
    }

    function test_PricesAreBounded() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSetTierPrice(0, 30_000 * E18);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadTier.selector, 6));
        wadmin.wardrobeAdminSetTierPrice(6, 30_000 * E18);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPrice.selector, 999 * E18, 1_000 * E18, 100_000_000 * E18));
        wadmin.wardrobeAdminSetTierPrice(0, 999 * E18);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPrice.selector, 100_000_001 * E18, 1_000 * E18, 100_000_000 * E18));
        wadmin.wardrobeAdminSetTierPrice(5, 100_000_001 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeTierPriceSet(0, 30_000 * E18);
        wadmin.wardrobeAdminSetTierPrice(0, 30_000 * E18);
        assertEq(wview.wardrobeType(CAP).price, 30_000 * E18);
        // a type's own price beats its tier's; 0 hands it back
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSetTypePrice(CAP, 40_000 * E18);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPrice.selector, 1, 1_000 * E18, 100_000_000 * E18));
        wadmin.wardrobeAdminSetTypePrice(CAP, 1);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wadmin.wardrobeAdminSetTypePrice(10, 40_000 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeTypePriceSet(CAP, 40_000 * E18);
        wadmin.wardrobeAdminSetTypePrice(CAP, 40_000 * E18);
        assertEq(wview.wardrobeType(CAP).price, 40_000 * E18);
        assertEq(wview.wardrobeType(PANTS).price, 30_000 * E18);
        wadmin.wardrobeAdminSetTypePrice(CAP, 0);
        assertEq(wview.wardrobeType(CAP).price, 30_000 * E18);
    }

    function test_ArtIsPinnedOnce() public {
        uint256[] memory ids = _ids1(CAP);
        bytes32[] memory hashes = new bytes32[](1);
        hashes[0] = keccak256("toy-cap.glb");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSetArt(ids, hashes);
        vm.expectRevert(abi.encodeWithSelector(WardrobeLengthMismatch.selector, 1, 0));
        wadmin.wardrobeAdminSetArt(ids, new bytes32[](0));
        vm.expectRevert(WardrobeBadArt.selector);
        wadmin.wardrobeAdminSetArt(ids, new bytes32[](1));
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeArtSet(CAP, hashes[0]);
        wadmin.wardrobeAdminSetArt(ids, hashes);
        assertEq(wview.wardrobeType(CAP).art, hashes[0]);
        bytes32[] memory other = new bytes32[](1);
        other[0] = keccak256("another-cap.glb");
        vm.expectRevert(abi.encodeWithSelector(WardrobeArtPinned.selector, CAP, hashes[0]));
        wadmin.wardrobeAdminSetArt(ids, other);
    }

    function test_TheLookFeeIsBounded() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminSetLookFee(0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadFee.selector, 10_000_001 * E18, 10_000_000 * E18));
        wadmin.wardrobeAdminSetLookFee(10_000_001 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeLookFeeSet(0);
        wadmin.wardrobeAdminSetLookFee(0);
        assertEq(wview.wardrobeConfig().lookFee, 0);
        wadmin.wardrobeAdminSetLookFee(10_000_000 * E18);
        assertEq(wview.wardrobeConfig().lookFee, 10_000_000 * E18);
    }

    // ------------------------------------------------------------------
    // minting: every path holds the cap
    // ------------------------------------------------------------------

    function test_TheOwnerMintsAnyTypeWithinItsCapAndTheFirstMintNamesIt() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        wadmin.wardrobeAdminMint(stranger, SHIELD, 1);
        assertNotEq(ledger.name(lid(SHIELD)), "Tin Shield", "unnamed before its first mint");
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeMinted(SHIELD, alice, 60, LibWardrobe.MINT_OWNER);
        give(alice, SHIELD, 60);
        assertEq(bal(alice, lid(SHIELD)), 60);
        assertEq(ledger.name(lid(SHIELD)), "Tin Shield");
        assertEq(ledger.symbol(lid(SHIELD)), "WARDROBE");
        assertEq(ledger.decimals(lid(SHIELD)), 0);
        assertEq(wardrobe.wardrobeMintableOf(SHIELD), 40);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSoldOut.selector, SHIELD, 41, 40));
        give(bob, SHIELD, 41);
        give(bob, SHIELD, 40);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSoldOut.selector, SHIELD, 1, 0));
        give(bob, SHIELD, 1);
        // the owner's bounds: a real address, 1 to 1,000 copies, a type that exists
        vm.expectRevert(WardrobeZeroAddress.selector);
        give(address(0), CAP, 1);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 0, 1_000));
        give(alice, CAP, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 1_001, 1_000));
        give(alice, BACKDROP, 1_001);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        give(alice, 10, 1);
        assertEq(wardrobe.wardrobeMintableOf(10), 0);
    }

    function test_BuyingSellsForSaleTypesForSendToTheTreasury() public {
        giveSend(bob, 1_000_000 * E18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeBought(bobId, bob, PISTOL, 3, 300_000 * E18);
        vm.prank(bob);
        uint256 paid = wardrobe.wardrobeBuy(PISTOL, 3, 100_000 * E18);
        assertEq(paid, 300_000 * E18);
        assertEq(bal(bob, lid(PISTOL)), 3);
        assertEq(bal(bob, 2), 700_000 * E18);
        assertEq(bal(treasury, 2), 300_000 * E18);
        assertEq(wview.wardrobeType(PISTOL).minted, 3);
        assertGt(points(bobId), 0, "buying earns Send Power");
    }

    function test_BuyingRefusesWhatIsNotForSaleTooDearOrPastTheCap() public {
        giveSend(bob, 100_000_000 * E18);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotForSale.selector, SHIELD));
        wardrobe.wardrobeBuy(SHIELD, 1, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wardrobe.wardrobeBuy(10, 1, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(WardrobePriceAbove.selector, CROWN, 10_000_000 * E18, 9_999_999 * E18));
        wardrobe.wardrobeBuy(CROWN, 1, 9_999_999 * E18);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 0, 100));
        wardrobe.wardrobeBuy(CAP, 0, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 101, 100));
        wardrobe.wardrobeBuy(CAP, 101, type(uint256).max);
        wardrobe.wardrobeBuy(CROWN, 5, 10_000_000 * E18);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSoldOut.selector, CROWN, 1, 0));
        wardrobe.wardrobeBuy(CROWN, 1, 10_000_000 * E18);
        vm.stopPrank();
        // a wallet with no Send ID, a read-only one, and a relay can't buy
        giveSend(stranger, 100_000 * E18);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        wardrobe.wardrobeBuy(CAP, 1, type(uint256).max);
        t.wtSetReadOnly(bobId, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, bobId, uint64(block.timestamp + 1 days)));
        wardrobe.wardrobeBuy(CAP, 1, type(uint256).max);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, WardrobeFacet.wardrobeBuy.selector));
        relay.rhRelay(aliceId, abi.encodeCall(WardrobeFacet.wardrobeBuy, (CAP, 1, type(uint256).max)));
    }

    function test_BuyingNeedsTheSend() public {
        giveSend(bob, 10_000 * E18);
        vm.prank(bob);
        vm.expectRevert();
        wardrobe.wardrobeBuy(CAP, 1, type(uint256).max);
        assertEq(wview.wardrobeType(CAP).minted, 0);
    }

    function test_TheWorkshopsHookMintsWithinTheCap() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeMinted(CROWN, carol, 4, LibWardrobe.MINT_HOOK);
        workshop.mockWorkshopBuild(carol, CROWN, 4);
        assertEq(bal(carol, lid(CROWN)), 4);
        assertEq(wardrobe.wardrobeMintableOf(CROWN), 1);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSoldOut.selector, CROWN, 2, 1));
        workshop.mockWorkshopBuild(carol, CROWN, 2);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 99));
        workshop.mockWorkshopBuild(carol, 99, 1);
    }

    function test_TheHookIsTheDiamondsOnly() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(WardrobeOnlyDiamond.selector, stranger));
        wardrobe.wardrobeMintFor(stranger, CAP, 1);
        // the owner neither
        vm.expectRevert(abi.encodeWithSelector(WardrobeOnlyDiamond.selector, owner));
        wardrobe.wardrobeMintFor(owner, CAP, 1);
    }

    function test_TheRelayRefusesTheHook() public {
        bytes memory call = abi.encodeCall(WardrobeFacet.wardrobeMintFor, (alice, CROWN, 1));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, WardrobeFacet.wardrobeMintFor.selector));
        relay.rhRelay(aliceId, call);
        // the owner can't mark it relayable (LibRhAccounts.diamondOnly); even with a mark forced past that, the hook
        // refuses every call while it is marked
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, WardrobeFacet.wardrobeMintFor.selector));
        t.wtSetRelayable(WardrobeFacet.wardrobeMintFor.selector, true);
        t.wtForceRelayable(WardrobeFacet.wardrobeMintFor.selector, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WardrobeHookRelayable.selector, WardrobeFacet.wardrobeMintFor.selector));
        relay.rhRelay(aliceId, call);
        assertEq(wview.wardrobeType(CROWN).minted, 0);
    }

    function test_TraitBudgetsAreCheckedOnChainAtSeeding() public {
        // the seed writes the catalogue through wardrobeAdminAddTypes, which holds every type to its tier's budget
        // (tier + 2): a catalogue line over it fails the seed, it never lands
        uint8[6] memory budget = [2, 3, 4, 5, 6, 7];
        for (uint8 tier; tier < 6; ++tier) {
            int8 over = int8(budget[tier]) + 1;
            vm.expectRevert(abi.encodeWithSelector(WardrobeBadMods.selector, uint256(uint8(over)), uint256(budget[tier])));
            wadmin.wardrobeAdminAddTypes(_types1(_type(10, "Over budget", 0, tier, 5, [over, 0, 0, 0], false)));
        }
        // at the budget, split across traits and signs, it lands
        wadmin.wardrobeAdminAddTypes(_types1(_type(10, "At budget", 0, 5, 5, [int8(-2), 2, -2, 1], false)));
        assertEq(wview.wardrobeType(10).mods[0], -2);
    }

    function test_NoLeverEditsTheMintedCount() public {
        give(alice, CROWN, 3);
        wadmin.wardrobeAdminSetMaxSupply(CROWN, 10);
        wadmin.wardrobeAdminSetForSale(_ids1(CROWN), false);
        wadmin.wardrobeAdminSetTypePrice(CROWN, 50_000_000 * E18);
        wadmin.wardrobeAdminSetTierPrice(5, 20_000_000 * E18);
        bytes32[] memory h = new bytes32[](1);
        h[0] = keccak256("crown.glb");
        wadmin.wardrobeAdminSetArt(_ids1(CROWN), h);
        assertEq(wview.wardrobeType(CROWN).minted, 3, "only a mint raises it; no function sets it");
        // and taking copies off Sendlings, loans ending, releases: none lowers it
        equip(alice, s1, HEAD, CROWN);
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, HEAD);
        assertEq(wview.wardrobeType(CROWN).minted, 3);
        assertEq(ledger.totalSupply(lid(CROWN)), 3);
    }

    function test_NothingBurnsACopy() public {
        // no function of the module takes a copy from a holder; the owner's sweep only reaches stranded copies
        give(alice, CAP, 2);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNothingStranded.selector, lid(CAP)));
        wadmin.wardrobeAdminSweepStranded(lid(CAP), owner);
        assertEq(bal(alice, lid(CAP)), 2);
        assertEq(ledger.totalSupply(lid(CAP)), 2);
    }

    // ------------------------------------------------------------------
    // the pause exempts nobody
    // ------------------------------------------------------------------

    function test_ThePauseStopsEveryMintPath() public {
        giveSend(bob, 1_000_000 * E18);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        assertTrue(wview.wardrobeConfig().paused);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        wardrobe.wardrobeBuy(CAP, 1, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        give(alice, CAP, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        workshop.mockWorkshopBuild(alice, CAP, 1);
        // the owner's settings stay open (they move nothing)
        wadmin.wardrobeAdminSetLookFee(1);
        admin.adminSetPaused(LibWardrobe.MODULE, false);
        give(alice, CAP, 1);
        assertEq(bal(alice, lid(CAP)), 1);
    }
}
