// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {EmotesFacet} from "../../contracts/sendlings/EmotesFacet.sol";
import {EmotesViewFacet} from "../../contracts/sendlings/EmotesViewFacet.sol";
import {EmotesAdminFacet} from "../../contracts/sendlings/EmotesAdminFacet.sol";
import {EmotesInit} from "../../contracts/sendlings/EmotesInit.sol";
import "../../contracts/sendlings/libraries/LibEmotes.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev Emotes as items and a Sendling's six emote slots (LibEmotes): today's sixteen emotes, the free starter set,
///      the operator's gifts of earned ones, and a holder's Send ID putting on emotes it holds.
contract EmotesTest is WardrobeFixture, IEmotesEvents {
    EmotesFacet internal emotes;
    EmotesViewFacet internal eview;
    EmotesAdminFacet internal eadmin;

    function setUp() public {
        setUpWardrobe();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        bytes4[] memory f = new bytes4[](3);
        (f[0], f[1], f[2]) = (EmotesFacet.emotesClaimStarter.selector, EmotesFacet.emotesSet.selector, EmotesFacet.emotesGive.selector);
        cuts[0] = IDiamond.FacetCut(address(new EmotesFacet()), ADD, f);
        bytes4[] memory v = new bytes4[](5);
        (v[0], v[1], v[2], v[3], v[4]) = (
            EmotesViewFacet.emotesInfo.selector,
            EmotesViewFacet.emoteTypeOf.selector,
            EmotesViewFacet.emotesOf.selector,
            EmotesViewFacet.emotesHeldBy.selector,
            EmotesViewFacet.emotesAccountOf.selector
        );
        cuts[1] = IDiamond.FacetCut(address(new EmotesViewFacet()), ADD, v);
        bytes4[] memory a = new bytes4[](2);
        (a[0], a[1]) = (EmotesAdminFacet.emotesAdminAddType.selector, EmotesAdminFacet.emotesAdminSetStarter.selector);
        cuts[2] = IDiamond.FacetCut(address(new EmotesAdminFacet()), ADD, a);
        cutIn(cuts, address(new EmotesInit()), abi.encodeCall(EmotesInit.initEmotes, ()));
        emotes = EmotesFacet(diamond);
        eview = EmotesViewFacet(diamond);
        eadmin = EmotesAdminFacet(diamond);
    }

    function _six(uint16 a, uint16 b, uint16 c, uint16 d, uint16 e, uint16 g) internal pure returns (uint16[6] memory s) {
        s = [a, b, c, d, e, g];
    }

    function _types(uint256 x, uint256 y) internal pure returns (uint256[] memory l) {
        l = new uint256[](2);
        (l[0], l[1]) = (x, y);
    }

    function test_TheInitRunsOnlyByDelegatecall() public {
        EmotesInit init = new EmotesInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initEmotes();
    }

    function test_TodaysSixteenEmotesAreTypesInTheGamesOrderTheWorldsSixAndGrinFree() public {
        (uint256 types, uint256 claims) = eview.emotesInfo();
        assertEq(types, 16);
        assertEq(claims, 0);
        (string memory name, bool starter, uint256 lid1,) = eview.emoteTypeOf(1);
        assertEq(name, "Wave");
        assertTrue(starter);
        assertEq(lid1, LibEmotes.idOf(1));
        (name, starter,,) = eview.emoteTypeOf(7);
        assertEq(name, "Grin");
        assertTrue(starter, "Grin from the start, as today");
        (name, starter,,) = eview.emoteTypeOf(8);
        assertEq(name, "Wink");
        assertFalse(starter, "the Sendy emotes are earned");
        (name,,,) = eview.emoteTypeOf(16);
        assertEq(name, "Peek");
        vm.expectRevert(abi.encodeWithSelector(EmotesBadType.selector, 17));
        eview.emoteTypeOf(17);
        assertTrue(LibEmotes.idOf(1) != LibWardrobe.ledgerId(1), "never a wardrobe copy's id");
    }

    function test_AStarterSetIsFreeOncePerSendIdToItsFirstWallet() public {
        uint256 sendBefore = ledger.balanceOf(alice, LibLedger.SEND);
        vm.prank(alice2); // (a linked wallet of Alice's: the set goes to her first, alice)
        emotes.emotesClaimStarter();
        uint256[] memory held = eview.emotesHeldBy(aliceId);
        for (uint256 t = 1; t <= 16; ++t) assertEq(held[t - 1], t <= 7 ? 1 : 0, "a copy of each starter emote");
        assertEq(ledger.balanceOf(alice, LibEmotes.idOf(1)), 1);
        assertEq(ledger.balanceOf(alice, LibLedger.SEND), sendBefore, "free");
        (bool claimed,) = eview.emotesAccountOf(aliceId);
        assertTrue(claimed);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EmotesStarterAlreadyClaimed.selector, aliceId));
        emotes.emotesClaimStarter();
    }

    function test_AnEmailSendIdsSetGoesToItsVaultThroughTheRelay() public {
        vm.prank(operator);
        relay.rhRelay(erinId, abi.encodeCall(EmotesFacet.emotesClaimStarter, ()));
        assertEq(ledger.balanceOf(vaultOf(erinId), LibEmotes.idOf(4)), 1);
        assertEq(eview.emotesHeldBy(erinId)[3], 1);
    }

    function test_OnlyTheOperatorGivesEarnedEmotesEachTypeOnce() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        emotes.emotesGive(aliceId, _types(8, 9));
        vm.prank(operator);
        emotes.emotesGive(aliceId, _types(8, 9));
        vm.prank(operator);
        emotes.emotesGive(aliceId, _types(8, 10)); // (Wink again: skipped)
        uint256[] memory held = eview.emotesHeldBy(aliceId);
        assertEq(held[7], 1, "one Wink, given once");
        assertEq(held[8], 1);
        assertEq(held[9], 1);
        (, uint256 given) = eview.emotesAccountOf(aliceId);
        assertEq(given, (1 << 8) | (1 << 9) | (1 << 10));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(EmotesBadType.selector, 99));
        emotes.emotesGive(aliceId, _types(11, 99));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(EmotesNoAccount.selector, 999_999));
        emotes.emotesGive(999_999, _types(8, 9));
    }

    function test_TheHolderPutsOnSixEmotesItHoldsNoneTwice() public {
        vm.prank(alice);
        emotes.emotesClaimStarter();
        uint16[6] memory six = _six(1, 2, 3, 4, 5, 7);
        vm.expectEmit(true, true, false, true, diamond);
        emit EmotesSet(s1, aliceId, six);
        vm.prank(alice);
        emotes.emotesSet(s1, six);
        uint16[6] memory on = eview.emotesOf(s1);
        for (uint256 i; i < 6; ++i) assertEq(on[i], six[i]);
        assertEq(ledger.balanceOf(alice, LibEmotes.idOf(1)), 1, "putting an emote on moves nothing");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EmotesNotHeld.selector, aliceId, 8));
        emotes.emotesSet(s1, _six(8, 0, 0, 0, 0, 0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EmotesTwice.selector, 2));
        emotes.emotesSet(s1, _six(2, 1, 2, 0, 0, 0));
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHolder.selector, s1, bobId));
        emotes.emotesSet(s1, _six(0, 0, 0, 0, 0, 0));
        vm.prank(alice);
        emotes.emotesSet(s1, _six(0, 0, 0, 0, 0, 0)); // (all off)
        on = eview.emotesOf(s1);
        for (uint256 i; i < 6; ++i) assertEq(on[i], 0);
    }

    function test_OneCopyPlaysOnEverySendlingItsSendIdHolds() public {
        uint256 s4 = giveSendling(alice2, 4);
        vm.prank(alice);
        emotes.emotesClaimStarter();
        vm.prank(alice);
        emotes.emotesSet(s1, _six(1, 2, 0, 0, 0, 0));
        vm.prank(alice2);
        emotes.emotesSet(s4, _six(2, 1, 0, 0, 0, 0));
        assertEq(eview.emotesOf(s4)[0], 2);
        assertEq(eview.emotesOf(s1)[0], 1);
    }

    function test_ASlotCountsWhileTheSendlingsHolderHoldsItsEmote() public {
        vm.prank(alice);
        emotes.emotesClaimStarter();
        vm.prank(alice);
        emotes.emotesSet(s1, _six(1, 2, 0, 0, 0, 0));
        vm.prank(alice);
        ledger.transfer(carol, LibEmotes.idOf(2), 1); // (her Dance, given away)
        uint16[6] memory on = eview.emotesOf(s1);
        assertEq(on[0], 1);
        assertEq(on[1], 0, "an emote she no longer holds reads empty");
        vm.prank(alice);
        ledger.transfer(bob, s1, 1); // (the Sendling sold: its slots count Bob's emotes now, and he has none)
        on = eview.emotesOf(s1);
        assertEq(on[0], 0);
        assertEq(ledger.balanceOf(alice, LibEmotes.idOf(1)), 1, "a Sendling sold takes no emote with it");
        vm.prank(bob);
        emotes.emotesClaimStarter();
        assertEq(eview.emotesOf(s1)[0], 1, "Bob's own Wave counts in the slot it was left in");
    }

    function test_TheOwnerAddsTypesAndSetsTheStarterSet() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, address(this)));
        eadmin.emotesAdminAddType("Moonwalk", false);
        assertEq(eadmin.emotesAdminAddType("Moonwalk", false), 17);
        vm.expectRevert(EmotesBadName.selector);
        eadmin.emotesAdminAddType("", false);
        eadmin.emotesAdminSetStarter(17, true);
        vm.prank(bob);
        emotes.emotesClaimStarter();
        assertEq(eview.emotesHeldBy(bobId)[16], 1, "a new starter type goes in the sets claimed after");
        vm.expectRevert(abi.encodeWithSelector(EmotesBadType.selector, 18));
        eadmin.emotesAdminSetStarter(18, true);
    }

    function test_ThePauseStopsClaimsGiftsAndSlots() public {
        admin.adminSetPaused(LibEmotes.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibEmotes.MODULE));
        emotes.emotesClaimStarter();
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibEmotes.MODULE));
        emotes.emotesGive(aliceId, _types(8, 9));
        admin.adminSetPaused(LibEmotes.MODULE, false);
        vm.prank(alice);
        emotes.emotesClaimStarter();
    }
}
