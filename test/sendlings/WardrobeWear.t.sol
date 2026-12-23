// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture, MockPrizeDrawFacet} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {WardrobeFacet} from "../../contracts/sendlings/WardrobeFacet.sol";
import {WardrobeLoadoutView, WardrobeEscrowBooks} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import {IWardrobeView, IWardrobeHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev Dressing a Sendling: only its holder's Send ID, a copy moved into the worn escrow and booked to it, the
///      sixteen slots (ten named, six spare) and what fits them, a pair taking two copies, worn items going with the Sendling when it changes
///      hands (the new holder controls them), taking off to whoever holds it now, the bonus and the sets, a set's
///      first completion once per Sendling, the Send-off hook, the relay and the one pause flag.
contract WardrobeWearTest is WardrobeFixture {
    function setUp() public {
        setUpWardrobe();
    }

    // ------------------------------------------------------------------
    // custody
    // ------------------------------------------------------------------

    function test_EquippingMovesTheCopyIntoTheWornEscrowBookedToTheSendling() public {
        give(alice2, CAP, 1); // in her other wallet
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeEquipped(s1, HEAD, uint16(1) << HEAD, lid(CAP), alice2, 0);
        equip(alice, s1, HEAD, CAP);
        assertEq(bal(alice2, lid(CAP)), 0);
        assertEq(bal(escrow, lid(CAP)), 1);
        assertEq(wornOf(s1)[HEAD], CAP);
        uint256[16] memory ids = IWardrobeView(diamond).wardrobeWornOf(s1);
        assertEq(ids[HEAD], lid(CAP));
        WardrobeEscrowBooks memory b = wview.wardrobeEscrowBooks(lid(CAP));
        assertEq(b.wornBooked, 1);
        assertEq(b.wornBalance, 1);
        assertEq(b.wornEscrow, escrow);
    }

    function test_TheCallingWalletGivesFirstThenTheOthersThenTheVault() public {
        give(alice, CAP, 1);
        give(alice2, CAP, 1);
        give(vaultOf(aliceId), CAP, 1);
        vm.prank(alice2);
        wardrobe.wardrobeEquip(s1, HEAD, lid(CAP));
        assertEq(bal(alice2, lid(CAP)), 0, "the calling wallet first");
        // Erin's Sendling sits in her vault; a relayed equip takes her vault's copy
        give(vaultOf(erinId), MASK, 1);
        relayAs(erinId, abi.encodeCall(WardrobeFacet.wardrobeEquip, (s3, FACE, lid(MASK))));
        assertEq(wornOf(s3)[FACE], MASK);
        assertEq(bal(vaultOf(erinId), lid(MASK)), 0);
    }

    function test_OnlyTheHoldersSendIdDressesASendling() public {
        give(bob, CAP, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, bobId));
        wardrobe.wardrobeEquip(s1, HEAD, lid(CAP));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        wardrobe.wardrobeEquip(s1, HEAD, lid(CAP));
        // a Sendling in an escrow (a listing, a rental) is nobody's to dress
        vm.prank(alice);
        ledger.transfer(makeAddr("some module escrow"), s1, 1);
        give(alice, CAP, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, aliceId));
        wardrobe.wardrobeEquip(s1, HEAD, lid(CAP));
        // not a Sendling at all
        uint256 notOne = LibSendlingIds.sendlingId(99);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotASendling.selector, notOne));
        wardrobe.wardrobeEquip(notOne, HEAD, lid(CAP));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotASendling.selector, lid(CAP)));
        wardrobe.wardrobeEquip(lid(CAP), HEAD, lid(CAP));
        // a read-only Send ID can't dress its own either
        t.wtSetReadOnly(bobId, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, bobId, uint64(block.timestamp + 1 days)));
        wardrobe.wardrobeEquip(s2, HEAD, lid(CAP));
    }

    function test_EquippingRefusesWhatDoesNotFitOrIsNotHeld() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHeld.selector, lid(CAP)));
        wardrobe.wardrobeEquip(s1, HEAD, lid(CAP));
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(CAP), BODY));
        wardrobe.wardrobeEquip(s1, BODY, lid(CAP));
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSlot.selector, 16));
        wardrobe.wardrobeEquip(s1, 16, lid(CAP));
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(CAP), 10));
        wardrobe.wardrobeEquip(s1, 10, lid(CAP)); // a spare slot no catalogue type names yet
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wardrobe.wardrobeEquip(s1, HEAD, lid(10));
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotAPiece.selector, 0));
        wardrobe.wardrobeEquip(s1, HEAD, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotAPiece.selector, 2));
        wardrobe.wardrobeEquip(s1, HEAD, 2); // ledger SEND is no piece
        vm.stopPrank();
    }

    function test_EverySlotTakesItsOwnFit() public {
        uint256[9] memory kinds = [PANTS, MASK, SHADES, CAP, SHIELD, PISTOL, PUP, BACKDROP, CROWN];
        for (uint256 i; i < kinds.length; ++i) give(alice, kinds[i], 1);
        equip(alice, s1, BODY, PANTS);
        equip(alice, s1, FACE, MASK);
        equip(alice, s1, EYES, SHADES);
        equip(alice, s1, HEAD, CAP);
        equip(alice, s1, LEFT, SHIELD);
        equip(alice, s1, RIGHT, PISTOL);
        equip(alice, s1, PET, PUP);
        equip(alice, s1, BACKDROP_SLOT, BACKDROP);
        uint256[16] memory w = wornOf(s1);
        uint256[10] memory want = [PANTS, MASK, SHADES, CAP, SHIELD, PISTOL, 0, 0, PUP, BACKDROP];
        for (uint256 i; i < 10; ++i) assertEq(w[i], want[i]);
        for (uint256 i = 10; i < 16; ++i) assertEq(w[i], 0, "the six spare slots stay empty");
        vm.startPrank(alice);
        // a left-hand item never goes in the right hand; no catalogue type fits back or trail
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(SHIELD), RIGHT));
        wardrobe.wardrobeEquip(s1, RIGHT, lid(SHIELD));
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(CROWN), BACK));
        wardrobe.wardrobeEquip(s1, BACK, lid(CROWN));
        vm.stopPrank();
        // putting on never swaps: the taken head refuses; the cap comes off (back to Alice), then the crown goes on
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSlotTaken.selector, s1, HEAD));
        wardrobe.wardrobeEquip(s1, HEAD, lid(CROWN));
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, HEAD);
        equip(alice, s1, HEAD, CROWN);
        assertEq(wornOf(s1)[HEAD], CROWN);
        assertEq(bal(alice, lid(CAP)), 1);
        assertEq(bal(escrow, lid(CAP)), 0);
    }

    function test_APairInBothHandsTakesTwoCopies() public {
        give(alice, PISTOL, 1);
        equip(alice, s1, RIGHT, PISTOL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHeld.selector, lid(PISTOL)));
        wardrobe.wardrobeEquip(s1, LEFT, lid(PISTOL)); // the only copy is on the right hand
        give(alice2, PISTOL, 1);
        equip(alice, s1, LEFT, PISTOL);
        assertEq(bal(escrow, lid(PISTOL)), 2);
        (, uint256 shine) = bonus(s1);
        assertEq(shine, 10, "a pair counts twice");
    }

    // ------------------------------------------------------------------
    // pieces that fill several slots (a type's slots as a mask over the sixteen)
    // ------------------------------------------------------------------

    /// @dev Adds type 10, a two-handed toy (both hands), and type 11, a cape that fills the body and the back.
    function _multiSlotTypes() internal {
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](2);
        ts[0] = _typeSlots(10, "Toy Rake", BOTH_HANDS, false, 0, 1000, [int8(0), 1, 0, 0], true);
        ts[1] = _typeSlots(11, "Rocket Cape", uint16(1) << FIT_BODY | uint16(1) << FIT_BACK, false, 1, 500, [int8(1), 0, 1, 0], true);
        wadmin.wardrobeAdminAddTypes(ts);
    }

    function test_AMultiSlotPieceFillsEverySlotOfItsMaskAndCountsOnce() public {
        _multiSlotTypes();
        give(alice, 10, 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeEquipped(s1, LEFT, BOTH_HANDS, lid(10), alice, 0);
        equip(alice, s1, RIGHT, 10); // named by either of its slots, it fills both and is booked at the first
        uint256[16] memory w = wornOf(s1);
        assertEq(w[LEFT], 10);
        assertEq(w[RIGHT], 10);
        assertEq(bal(escrow, lid(10)), 1, "one copy for both hands");
        (int256[4] memory mods, uint256 shine) = bonus(s1);
        assertEq(shine, 1, "its tier's Shine once, not per slot");
        assertEq(mods[1], 1, "its modifiers once");
        WardrobeLoadoutView memory lo = wview.wardrobeLoadoutOf(s1);
        assertEq(lo.booked[LEFT], lid(10));
        assertEq(lo.booked[RIGHT], lid(10));
    }

    function test_ATakenSlotOfTheMaskRefusesAndNothingMoves() public {
        _multiSlotTypes();
        give(alice, 10, 1);
        give(alice, PISTOL, 1);
        give(alice, 11, 1);
        give(alice, PANTS, 1);
        equip(alice, s1, RIGHT, PISTOL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSlotTaken.selector, s1, RIGHT));
        wardrobe.wardrobeEquip(s1, LEFT, lid(10)); // the left hand is free, the right is not
        assertEq(bal(alice, lid(10)), 1, "nothing moved");
        // the cape fills the body and the back, so trousers no longer go on
        equip(alice, s1, BACK, 11);
        assertEq(wornOf(s1)[BODY], 11);
        assertEq(wornOf(s1)[BACK], 11);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSlotTaken.selector, s1, BODY));
        wardrobe.wardrobeEquip(s1, BODY, lid(PANTS));
        // a slot the mask doesn't name refuses
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(11), HEAD));
        wardrobe.wardrobeEquip(s1, HEAD, lid(11));
    }

    function test_TakingOffAnySlotOfAMultiSlotPieceClearsThemAll() public {
        _multiSlotTypes();
        give(alice, 10, 1);
        equip(alice, s1, LEFT, 10);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeUnequipped(s1, LEFT, BOTH_HANDS, lid(10), alice, 0);
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, RIGHT);
        uint256[16] memory w = wornOf(s1);
        assertEq(w[LEFT], 0);
        assertEq(w[RIGHT], 0);
        assertEq(bal(alice, lid(10)), 1, "its one copy back");
        assertEq(bal(escrow, lid(10)), 0);
        // and a Send-off's release returns it once
        equip(alice, s1, RIGHT, 10);
        vm.prank(diamond);
        assertEq(IWardrobeHooks(diamond).wardrobeReleaseAll(s1, alice), 1);
        assertEq(bal(alice, lid(10)), 1);
    }

    function test_AnEitherHandPairStaysTwoPiecesBesideAMask() public {
        // an either-hand item fills only the hand it is put in: a pair takes both hands, one copy each, and comes
        // off one hand at a time
        give(alice, PISTOL, 2);
        equip(alice, s1, LEFT, PISTOL);
        equip(alice, s1, RIGHT, PISTOL);
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, LEFT);
        assertEq(wornOf(s1)[LEFT], 0);
        assertEq(wornOf(s1)[RIGHT], PISTOL, "the other hand keeps its copy");
        assertEq(bal(escrow, lid(PISTOL)), 1);
    }

    function test_TakingOffGivesThePieceToWhoeverHoldsTheSendlingNow() public {
        give(alice, CAP, 1);
        equip(alice, s1, HEAD, CAP);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeUnequipped(s1, HEAD, uint16(1) << HEAD, lid(CAP), alice, 0);
        vm.prank(alice2); // her other wallet; the cap goes where the Sendling is
        wardrobe.wardrobeUnequip(s1, HEAD);
        assertEq(bal(alice, lid(CAP)), 1);
        assertEq(wornOf(s1)[HEAD], 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeSlotEmpty.selector, s1, HEAD));
        wardrobe.wardrobeUnequip(s1, HEAD);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadSlot.selector, 16));
        wardrobe.wardrobeUnequip(s1, 16);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, bobId));
        wardrobe.wardrobeUnequip(s1, HEAD);
    }

    function test_SoldTheSendlingKeepsItsOutfitAndTheNewHolderControlsIt() public {
        give(alice, CAP, 1);
        give(alice, PUP, 1);
        equip(alice, s1, HEAD, CAP);
        equip(alice, s1, PET, PUP);
        (, uint256 before) = bonus(s1);
        vm.prank(alice);
        ledger.transfer(bob, s1, 1);
        assertEq(wornOf(s1)[HEAD], CAP, "the outfit went with it");
        (, uint256 after_) = bonus(s1);
        assertEq(after_, before);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, aliceId));
        wardrobe.wardrobeUnequip(s1, HEAD);
        vm.prank(bob);
        wardrobe.wardrobeUnequip(s1, PET);
        assertEq(bal(bob, lid(PUP)), 1, "the new holder takes it off to himself");
        WardrobeLoadoutView memory v = wview.wardrobeLoadoutOf(s1);
        assertEq(v.holder, bob);
        assertEq(v.worn[HEAD], lid(CAP));
    }

    function test_EquippedCopiesAreCountedNotBalances() public {
        // copies sent straight to the worn escrow belong to no Sendling and add nothing
        give(alice, CROWN, 2);
        vm.prank(alice);
        ledger.transfer(escrow, lid(CROWN), 2);
        (, uint256 shine) = bonus(s1);
        assertEq(shine, 0);
        assertEq(wornOf(s1)[HEAD], 0);
        WardrobeEscrowBooks memory b = wview.wardrobeEscrowBooks(lid(CROWN));
        assertEq(b.wornBooked, 0);
        assertEq(b.wornBalance, 2);
        // the owner may send them on; a booked one is never reached
        give(alice, CROWN, 1);
        equip(alice, s1, HEAD, CROWN);
        assertEq(wadmin.wardrobeAdminSweepStranded(lid(CROWN), alice), 2);
        assertEq(bal(escrow, lid(CROWN)), 1);
        assertEq(wornOf(s1)[HEAD], CROWN);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNothingStranded.selector, lid(CROWN)));
        wadmin.wardrobeAdminSweepStranded(lid(CROWN), alice);
    }

    function test_TheRelayDressesForTheHolderAndTakesOff() public {
        give(alice2, PUP, 1);
        relayAs(aliceId, abi.encodeCall(WardrobeFacet.wardrobeEquip, (s1, PET, lid(PUP))));
        assertEq(wornOf(s1)[PET], PUP);
        relayAs(aliceId, abi.encodeCall(WardrobeFacet.wardrobeUnequip, (s1, PET)));
        assertEq(bal(alice, lid(PUP)), 1, "back to the Sendling's holder");
        // the relay can't dress someone else's Sendling for an account
        give(alice, PUP, 0 + 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s2, aliceId));
        relay.rhRelay(aliceId, abi.encodeCall(WardrobeFacet.wardrobeEquip, (s2, PET, lid(PUP))));
    }

    function test_LoadoutsOfManySendlings() public {
        give(alice, CAP, 1);
        give(bob, PUP, 1);
        equip(alice, s1, HEAD, CAP);
        equip(bob, s2, PET, PUP);
        uint256[] memory ids = new uint256[](3);
        ids[0] = s1;
        ids[1] = s2;
        ids[2] = LibSendlingIds.sendlingId(77); // none: an empty look
        WardrobeLoadoutView[] memory l = wview.wardrobeLoadoutsOf(ids);
        assertEq(l.length, 3);
        assertEq(l[0].worn[HEAD], lid(CAP));
        assertEq(l[0].holder, alice);
        assertEq(l[1].worn[PET], lid(PUP));
        assertEq(l[2].holder, address(0));
        assertEq(l[2].worn[PET], 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPage.selector, 51, 50));
        wview.wardrobeLoadoutsOf(new uint256[](51));
    }

    // ------------------------------------------------------------------
    // the bonus and the sets
    // ------------------------------------------------------------------

    function test_TheBonusAddsItemsTiersAndCompleteSets() public {
        give(alice, CAP, 1);
        give(alice, PANTS, 1);
        give(alice, PUP, 1);
        equip(alice, s1, HEAD, CAP);
        equip(alice, s1, PET, PUP);
        (int256[4] memory m, uint256 shine) = bonus(s1);
        assertEq(shine, 1 + 20);
        assertEq(m[0], 1);
        assertEq(m[1], 2);
        assertEq(m[2], 1);
        assertEq(m[3], 2);
        assertEq(wview.wardrobeSetsWornOf(s1).length, 0);
        equip(alice, s1, BODY, PANTS); // Toy Soldier complete: +1 shine, +1 grit
        (m, shine) = bonus(s1);
        assertEq(shine, 1 + 20 + 1 + 1);
        assertEq(m[1], 1 + 1 + 1 + 1);
        uint256[] memory worn = wview.wardrobeSetsWornOf(s1);
        assertEq(worn.length, 1);
        assertEq(worn[0], SOLDIER);
        // Bob's Sendling wears nothing of it
        (, shine) = bonus(s2);
        assertEq(shine, 0);
    }

    function test_ASetWithAPairNeedsBothHands() public {
        give(alice, PISTOL, 2);
        give(alice, PANTS, 1);
        give(alice, CAP, 1);
        equip(alice, s1, RIGHT, PISTOL);
        equip(alice, s1, BODY, PANTS);
        assertEq(wview.wardrobeSetsWornOf(s1).length, 0, "one pistol is not the Slinger");
        equip(alice, s1, LEFT, PISTOL);
        uint256[] memory worn = wview.wardrobeSetsWornOf(s1);
        assertEq(worn.length, 1);
        assertEq(worn[0], SLINGER);
        (int256[4] memory m, uint256 shine) = bonus(s1);
        assertEq(shine, 5 + 5 + 1 + 3);
        assertEq(m[1], 2 + 2 + 1 + 2);
        assertEq(m[3], 1 + 1);
        equip(alice, s1, HEAD, CAP);
        assertEq(wview.wardrobeSetsWornOf(s1).length, 2, "two sets at once, each once");
        (, shine) = bonus(s1);
        assertEq(shine, 5 + 5 + 1 + 3 + 1 + 1);
    }

    function test_AFirstCompletionPaysOncePerSendling() public {
        give(alice, CAP, 2);
        give(alice, PANTS, 2);
        equip(alice, s1, HEAD, CAP);
        uint256 before = points(aliceId);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeSetCompleted(s1, SOLDIER, aliceId);
        equip(alice, s1, BODY, PANTS);
        assertGt(points(aliceId), before, "game.wardrobe.set (and the equip) paid");
        assertEq(prize.mockPrizeTickets(aliceId), 1);
        (uint256 calls, bytes32 reason, address sender) = prize.mockPrizeLast();
        assertEq(calls, 1);
        assertEq(reason, bytes32("wardrobe.set"));
        assertEq(sender, diamond, "the ticket comes by self-call");
        uint256[] memory done = wview.wardrobeSetsDoneOf(s1);
        assertEq(done.length, 1);
        assertEq(done[0], SOLDIER);
        // off and on again: nothing more for this Sendling
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, BODY);
        equip(alice, s1, BODY, PANTS);
        assertEq(prize.mockPrizeTickets(aliceId), 1);
        // the pieces can't be passed around for more: sold with them on, the Sendling is already done
        vm.prank(alice);
        ledger.transfer(bob, s1, 1);
        vm.prank(bob);
        wardrobe.wardrobeUnequip(s1, BODY);
        give(bob, PANTS, 1);
        equip(bob, s1, BODY, PANTS);
        assertEq(prize.mockPrizeTickets(bobId), 0);
        // another Sendling of Alice's completes it once of its own
        uint256 s4 = giveSendling(alice, 4);
        equip(alice, s4, HEAD, CAP);
        equip(alice, s4, BODY, PANTS);
        assertEq(prize.mockPrizeTickets(aliceId), 2);
    }

    function test_APrizeDrawThatRefusesBurnsItsGasOrIsGoneNeverStopsAnEquip() public {
        give(alice, CAP, 1);
        give(alice, PANTS, 1);
        give(alice, PISTOL, 2);
        equip(alice, s1, HEAD, CAP);
        prize.mockPrizeMode(1); // reverts
        equip(alice, s1, BODY, PANTS);
        assertEq(wview.wardrobeSetsDoneOf(s1).length, 1);
        prize.mockPrizeMode(2); // burns all it is given
        equip(alice, s1, RIGHT, PISTOL);
        equip(alice, s1, LEFT, PISTOL);
        assertEq(wview.wardrobeSetsDoneOf(s1).length, 2);
        assertEq(prize.mockPrizeTickets(aliceId), 0);
        bytes4[] memory gone = new bytes4[](1);
        gone[0] = MockPrizeDrawFacet.prizeDrawEarn.selector;
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, gone);
        cutter.diamondCut(cuts, address(0), "");
        give(bob, CAP, 1);
        give(bob, PANTS, 1);
        equip(bob, s2, HEAD, CAP);
        equip(bob, s2, BODY, PANTS);
        assertEq(wview.wardrobeSetsDoneOf(s2).length, 1);
    }

    function test_EquippingEarnsSendPowerAtMostThreeTimesADay() public {
        give(alice, SHADES, 1);
        uint256 p = points(aliceId);
        for (uint256 i; i < 3; ++i) {
            equip(alice, s1, EYES, SHADES);
            assertGt(points(aliceId), p, "an equip that earns");
            p = points(aliceId);
            vm.prank(alice);
            wardrobe.wardrobeUnequip(s1, EYES);
        }
        equip(alice, s1, EYES, SHADES);
        assertEq(points(aliceId), p, "the fourth earns nothing");
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, EYES);
        vm.warp(block.timestamp + 1 days);
        equip(alice, s1, EYES, SHADES);
        assertGt(points(aliceId), p, "a new day");
    }

    // ------------------------------------------------------------------
    // the Send-off hook
    // ------------------------------------------------------------------

    function test_ReleaseAllIsTheDiamondsAndGivesEveryOwnPieceBack() public {
        give(alice, CAP, 1);
        give(alice, PISTOL, 2);
        equip(alice, s1, HEAD, CAP);
        equip(alice, s1, LEFT, PISTOL);
        equip(alice, s1, RIGHT, PISTOL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeOnlyDiamond.selector, alice));
        wardrobe.wardrobeReleaseAll(s1, alice);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, WardrobeFacet.wardrobeReleaseAll.selector));
        relay.rhRelay(aliceId, abi.encodeCall(WardrobeFacet.wardrobeReleaseAll, (s1, alice)));
        // the sendling module's Send-off self-calls it (and it works while the wardrobe is paused)
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        vm.prank(diamond);
        uint256 moved = IWardrobeHooks(diamond).wardrobeReleaseAll(s1, alice);
        assertEq(moved, 3);
        assertEq(bal(alice, lid(CAP)), 1);
        assertEq(bal(alice, lid(PISTOL)), 2);
        assertEq(wornOf(s1)[HEAD], 0);
        vm.prank(diamond);
        vm.expectRevert(WardrobeZeroAddress.selector);
        IWardrobeHooks(diamond).wardrobeReleaseAll(s1, address(0));
        // the owner can't mark it relayable (LibRhAccounts.diamondOnly); a mark forced past that, it refuses everyone
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, WardrobeFacet.wardrobeReleaseAll.selector));
        t.wtSetRelayable(WardrobeFacet.wardrobeReleaseAll.selector, true);
        t.wtForceRelayable(WardrobeFacet.wardrobeReleaseAll.selector, true);
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(WardrobeHookRelayable.selector, WardrobeFacet.wardrobeReleaseAll.selector));
        IWardrobeHooks(diamond).wardrobeReleaseAll(s1, alice);
    }

    // ------------------------------------------------------------------
    // the vault, and the one pause flag
    // ------------------------------------------------------------------

    function test_OnlyTheSendIdMovesItsVaultsCopiesToItsOwnWallets() public {
        address vault = wview.wardrobeVaultOf(erinId);
        assertEq(vault, vaultOf(erinId), "Season Hall's vault, the one every Sendlings module uses");
        give(vault, MASK, 2);
        (uint256 owned,) = wview.wardrobeHeldOf(erinId, MASK);
        assertEq(owned, 2);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotYourWallet.selector, bob));
        relay.rhRelay(erinId, abi.encodeCall(WardrobeFacet.wardrobeWithdraw, (MASK, 1, bob)));
        address erin = makeAddr("erin");
        t.wtLink(erinId, erin);
        vm.expectEmit(true, true, true, true, diamond);
        emit WardrobeWithdrawn(erinId, MASK, erin, 1);
        relayAs(erinId, abi.encodeCall(WardrobeFacet.wardrobeWithdraw, (MASK, 1, erin)));
        assertEq(bal(erin, lid(MASK)), 1);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotYourWallet.selector, address(0)));
        wardrobe.wardrobeWithdraw(MASK, 1, address(0));
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadAmount.selector, 0, type(uint256).max));
        wardrobe.wardrobeWithdraw(MASK, 0, erin);
        vm.prank(erin);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 10));
        wardrobe.wardrobeWithdraw(10, 1, erin);
        // paused and read-only, it still works
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        t.wtSetReadOnly(erinId, uint64(block.timestamp + 1 days));
        vm.prank(erin);
        wardrobe.wardrobeWithdraw(MASK, 1, erin);
        assertEq(bal(erin, lid(MASK)), 2);
    }

    function test_TheOnePauseFlagStopsDressingButNeverTrapsAPiece() public {
        give(alice, CAP, 1);
        give(alice, PUP, 1);
        equip(alice, s1, HEAD, CAP);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        assertTrue(admin.adminIsPaused(LibWardrobe.MODULE));
        assertTrue(wview.wardrobeConfig().paused);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        wardrobe.wardrobeEquip(s1, PET, lid(PUP));
        // taking off still works (the owner is no exception either way)
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, HEAD);
        assertEq(bal(alice, lid(CAP)), 1);
        admin.adminSetPaused(LibWardrobe.MODULE, false);
        equip(alice, s1, PET, PUP);
        assertEq(wornOf(s1)[PET], PUP);
    }

    function test_TheCrossModuleSurfaceAnswersAsISendlingsHasIt() public {
        give(alice, CROWN, 1);
        equip(alice, s1, HEAD, CROWN);
        (int256[4] memory m, uint256 shine) = IWardrobeView(diamond).wardrobeBonusOf(s1);
        assertEq(shine, 50);
        assertEq(m[0], 2);
        assertEq(m[3], 1);
        assertEq(IWardrobeHooks(diamond).wardrobeMintableOf(CROWN), 4);
        (, shine) = IWardrobeView(diamond).wardrobeBonusOf(s2);
        assertEq(shine, 0);
    }
}
