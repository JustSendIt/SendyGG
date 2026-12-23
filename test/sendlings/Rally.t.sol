// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ToyFixture} from "./ToyFixture.sol";
import {SeasonsTestNotRelayable} from "../seasons/SeasonsFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {ISendlingHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import {RallyFacet} from "../../contracts/sendlings/RallyFacet.sol";
import {RallyViewFacet} from "../../contracts/sendlings/RallyViewFacet.sol";
import {RallyAdminFacet} from "../../contracts/sendlings/RallyAdminFacet.sol";
import {RallyInit} from "../../contracts/sendlings/RallyInit.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import "../../contracts/sendlings/libraries/LibRally.sol";

/// @dev The Rarity Rally: Season Hall's calendar, the three boards, who may submit, the pot, Fuel claims through the
///      sendling module's hook, the sweep, the pause and the books.
contract RallyTest is ToyFixture, IRallyEvents {
    RallyFacet internal rally;
    RallyViewFacet internal rv;
    RallyAdminFacet internal ra;
    address internal esc;
    address internal fuelEscrow;

    function setUp() public {
        setUpToy(true, false);
        _rally();
    }

    function _rally() internal {
        cutRally();
        rally = RallyFacet(diamond);
        rv = RallyViewFacet(diamond);
        ra = RallyAdminFacet(diamond);
        esc = ledger.ledgerEscrowOf(LibRally.MODULE);
        fuelEscrow = ledger.ledgerEscrowOf("sendlings.sendling");
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function sid(uint256 serial) internal pure returns (uint256) {
        return LibSendlingIds.sendlingId(serial);
    }

    /// @dev Sendling `serial` minted to `wallet`, played by `account`, with these scores.
    function sendling(uint256 serial, address wallet, uint256 account, uint256 shine, uint256 friendship, uint256 xp)
        internal
        returns (uint256 id)
    {
        id = sid(serial);
        if (ledger.ledgerOwnerOf(id) == address(0)) mintTo(wallet, id, 1);
        sl.toyMockSendling(id, account, shine, friendship, xp);
    }

    function submit(address who, uint256 id) internal returns (uint256[3] memory) {
        vm.prank(who);
        return rally.rallySubmit(id);
    }

    function fund(uint256 season, uint256 amount) internal {
        ownerSend(amount);
        ra.rallyFund(season, amount);
    }

    function place(uint256 season, uint8 board, uint256 rank) internal view returns (RallyPlace memory) {
        return rv.rallyBoard(season, board)[rank - 1];
    }

    // ------------------------------------------------------------------
    // the cut
    // ------------------------------------------------------------------

    function test_TheInitRunsOnceAndNeedsSeasonHall() public {
        RallyInit init = new RallyInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initRally();
        vm.expectRevert(RallyAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(RallyInit.initRally, ()));
        // a diamond without Season Hall can't take the Rally
        setUpSend();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(address(new RallyViewFacet()), ADD, rallyViewSelectors());
        RallyInit fresh = new RallyInit();
        vm.expectRevert();
        cutter.diamondCut(cuts, address(fresh), abi.encodeCall(RallyInit.initRally, ()));
    }

    // ------------------------------------------------------------------
    // submitting
    // ------------------------------------------------------------------

    /// @dev Only real players win (the owner, 2026-12-13): one of the game's own Send IDs never takes a place.
    function test_AHouseSendIdCannotSubmit() public {
        uint256 id = sendling(1, alice, aliceId, 320, 55, 1_200);
        t.seasonsTestSetHouse(aliceId, true);
        (bool ok, uint8 reason,) = rv.rallyCanSubmit(aliceId, id);
        assertFalse(ok);
        assertEq(reason, 8);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RallyHouseAccount.selector, aliceId));
        rally.rallySubmit(id);
        t.seasonsTestSetHouse(aliceId, false);
        (ok,,) = rv.rallyCanSubmit(aliceId, id);
        assertTrue(ok);
        submit(alice, id);
        assertEq(place(1, LibRally.BOARD_SHINE, 1).sendlingId, id);
    }

    function test_ASubmitRecordsAllThreeBoards() public {
        uint256 id = sendling(1, alice, aliceId, 320, 55, 1_200);
        uint256 before = points(aliceId);
        vm.expectEmit(true, true, true, true, diamond);
        emit RallySubmitted(1, id, aliceId, 320, 55, 1_200);
        uint256[3] memory ranks = submit(alice, id);
        assertEq(ranks[0], 1);
        assertEq(ranks[1], 1);
        assertEq(ranks[2], 1);
        assertGt(points(aliceId), before, "a submit earns Send Power");
        RallyPlace memory p = place(1, LibRally.BOARD_SHINE, 1);
        assertEq(p.sendlingId, id);
        assertEq(p.score, 320);
        assertEq(p.at, block.timestamp);
        assertEq(place(1, LibRally.BOARD_FRIENDSHIP, 1).score, 55);
        assertEq(place(1, LibRally.BOARD_XP, 1).score, 1_200);
        RallyStandingView memory v = rv.rallyStandingOf(1, id);
        assertEq(v.best[0], 320);
        assertEq(v.rank[2], 1);
        RallySeasonView memory s = rv.rallyNow();
        assertEq(s.season, 1);
        assertEq(s.start, T0);
        assertEq(s.end, T0 + 90 days);
        assertEq(s.boardSize[0], 1);
    }

    function test_EachBoardKeepsASendlingsBest() public {
        uint256 id = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, id);
        uint256 at = block.timestamp;
        vm.warp(block.timestamp + 1 hours);
        sl.toyMockSendling(id, aliceId, 250, 60, 900); // shine and XP down, friendship up
        submit(alice, id);
        assertEq(place(1, 0, 1).score, 300, "the best shine stays");
        assertEq(place(1, 0, 1).at, at);
        assertEq(place(1, 1, 1).score, 60, "a better friendship counts");
        assertEq(place(1, 1, 1).at, block.timestamp);
        assertEq(place(1, 2, 1).score, 1_000);
        assertEq(rv.rallyBoard(1, 0).length, 1, "one place per Sendling");
        assertEq(rv.rallyStandingOf(1, id).best[1], 60);
    }

    function test_TheBoardsKeepTheTop25InOrder() public {
        // 26 Sendlings: shine 100 + serial, all with friendship 10 (a tie) and xp 0 (no XP board place)
        for (uint256 i = 1; i <= 26; ++i) {
            uint256 id = sendling(i, alice, aliceId, 100 + i, 10, 0);
            submit(alice, id);
            vm.warp(block.timestamp + 1);
        }
        RallyPlace[] memory shine = rv.rallyBoard(1, 0);
        assertEq(shine.length, 25);
        assertEq(shine[0].sendlingId, sid(26));
        assertEq(shine[24].sendlingId, sid(2), "the lowest (serial 1) was pushed off");
        RallyPlace[] memory fr = rv.rallyBoard(1, 1);
        assertEq(fr.length, 25);
        assertEq(fr[0].sendlingId, sid(1), "a tie goes to whoever got there first");
        assertEq(fr[24].sendlingId, sid(25), "the 26th, tied and later, didn't get on");
        assertEq(rv.rallyBoard(1, 2).length, 0, "a zero score takes no place");
        assertEq(rv.rallyStandingOf(1, sid(1)).rank[0], 0);
        // a lower newcomer can't get on; a higher one goes straight to its place
        uint256 low = sendling(27, alice, aliceId, 101, 1, 1);
        assertEq(submit(alice, low)[0], 0);
        uint256 high = sendling(28, alice, aliceId, 120, 1, 1);
        assertEq(submit(alice, high)[0], 8, "below 121..126 and the earlier 120");
        assertEq(rv.rallyBoard(1, 0)[24].sendlingId, sid(3));
    }

    function test_ATieOnScoreAndTimeGoesToTheLowerId() public {
        uint256 a = sendling(5, alice, aliceId, 300, 1, 1);
        uint256 b = sendling(4, bob, bobId, 300, 1, 1);
        submit(alice, a);
        submit(bob, b); // same second
        assertEq(place(1, 0, 1).sendlingId, b);
        assertEq(place(1, 0, 2).sendlingId, a);
    }

    function test_OnlyItsPlayerSubmits() public {
        uint256 id = sendling(1, alice, aliceId, 300, 50, 1_000);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RallyNotPlayer.selector, id, bobId, aliceId));
        rally.rallySubmit(id);
        // rented to bob: bob plays it now
        sl.toyMockSendling(id, bobId, 300, 50, 1_000);
        submit(bob, id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RallyNotPlayer.selector, id, aliceId, bobId));
        rally.rallySubmit(id);
        // a second wallet of the same Send ID is the same player
        sl.toyMockSendling(id, aliceId, 300, 50, 1_000);
        submit(alice2, id);
    }

    function test_ASendlingThatChangedHandsWaitsADay() public {
        uint256 id = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, id);
        vm.prank(alice);
        ledger.transfer(bob, id, 1);
        sl.toyMockSendling(id, bobId, 300, 50, 1_000);
        uint256 readyAt = block.timestamp + 1 days;
        (bool ok, uint8 why, uint256 at) = rv.rallyCanSubmit(bobId, id);
        assertFalse(ok);
        assertEq(why, 5);
        assertEq(at, readyAt);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RallyMovedRecently.selector, id, readyAt));
        rally.rallySubmit(id);
        vm.warp(readyAt);
        (ok,,) = rv.rallyCanSubmit(bobId, id);
        assertTrue(ok);
        submit(bob, id);
    }

    function test_SubmitRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RallyNotSendling.selector, LibSendlingIds.wardrobeId(1)));
        rally.rallySubmit(LibSendlingIds.wardrobeId(1));
        uint256 id = sendling(1, alice, aliceId, 0, 0, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RallyNothingToRecord.selector, id));
        rally.rallySubmit(id);
        sl.toyMockSendling(id, aliceId, 1, 0, 0);
        t.seasonsTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(block.timestamp + 1 days)));
        rally.rallySubmit(id);
        (, uint8 why,) = rv.rallyCanSubmit(aliceId, id);
        assertEq(why, 7);
        (, why,) = rv.rallyCanSubmit(bobId, LibSendlingIds.wardrobeId(1));
        assertEq(why, 2);
        (, why,) = rv.rallyCanSubmit(bobId, id);
        assertEq(why, 4);
    }

    function test_SubmitWaitsForTheSendlingModule() public {
        setUpToy(false, false);
        _rally();
        uint256 id = sid(1);
        mintTo(alice, id, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RallySendlingMissing.selector, bytes4(keccak256("sendlingPlayerOf(uint256)"))));
        rally.rallySubmit(id);
        (, uint8 why,) = rv.rallyCanSubmit(aliceId, id);
        assertEq(why, 3);
    }

    function test_NoSeasonNoRally() public {
        setUpToyAt(uint64(T0 + 10 days), true, false);
        _rally();
        uint256 id = sendling(1, alice, aliceId, 300, 50, 1_000);
        vm.prank(alice);
        vm.expectRevert(RallyNoSeason.selector);
        rally.rallySubmit(id);
        assertEq(rv.rallyNow().season, 0);
        (, uint8 why,) = rv.rallyCanSubmit(aliceId, id);
        assertEq(why, 1);
        // funding season 1 before it starts is fine
        fund(1, 1_000 ether);
        assertEq(rv.rallySeason(1).funded, 1_000 ether);
        vm.warp(T0 + 10 days);
        submit(alice, id);
    }

    function test_SubmitIsRelayable() public {
        uint256 id = sendling(1, alice, aliceId, 300, 50, 1_000);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonsTestNotRelayable.selector, RallyFacet.rallySubmit.selector));
        t.seasonsTestRelay(aliceId, abi.encodeCall(RallyFacet.rallySubmit, (id)));
        t.seasonsTestSetRelayable(RallyFacet.rallySubmit.selector, true);
        relay(aliceId, abi.encodeCall(RallyFacet.rallySubmit, (id)));
        assertEq(rv.rallyStandingOf(1, id).rank[0], 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RallyNotPlayer.selector, id, bobId, aliceId));
        t.seasonsTestRelay(bobId, abi.encodeCall(RallyFacet.rallySubmit, (id)));
    }

    function test_SendPowerForSubmitsHasADailyCap() public {
        uint256 last;
        for (uint256 i = 1; i <= 4; ++i) {
            uint256 id = sendling(i, alice, aliceId, 100 + i, 1, 1);
            submit(alice, id);
            uint256 p = points(aliceId);
            if (i <= 3) assertGt(p, last, "pays up to the cap");
            else assertEq(p, last, "the fourth submit of the day pays nothing");
            last = p;
        }
        vm.warp(block.timestamp + 1 days);
        submit(alice, sid(1));
        assertGt(points(aliceId), last, "a new day");
        last = points(aliceId);
        submit(alice, sid(1));
        assertEq(points(aliceId), last, "the same Sendling pays once a day");
    }

    function test_TheBoardsFollowSeasonHallsCalendar() public {
        uint256 id = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, id);
        vm.warp(T0 + 90 days); // season 2
        sl.toyMockSendling(id, aliceId, 400, 60, 2_000);
        submit(alice, id);
        assertEq(place(1, 0, 1).score, 300, "season 1's board is final");
        assertEq(place(2, 0, 1).score, 400);
        assertEq(rv.rallyNow().season, 2);
    }

    // ------------------------------------------------------------------
    // the pot and the claims
    // ------------------------------------------------------------------

    function test_TheOwnerFundsAPotBeforeTheSeasonEnds() public {
        fund(1, 1_000_000 ether);
        fund(1, 500_000 ether);
        fund(3, 1 ether); // a later season too
        assertEq(rv.rallySeason(1).funded, 1_500_000 ether);
        assertEq(bal(esc, LibLedger.SEND), 1_500_001 ether);
        assertEq(rv.rallyConfig().held, 1_500_001 ether);
        vm.expectRevert(RallyZeroAmount.selector);
        ra.rallyFund(1, 0);
        vm.expectRevert(abi.encodeWithSelector(RallyBadSeason.selector, 0));
        ra.rallyFund(0, 1);
        vm.warp(T0 + 90 days);
        ownerSend(1 ether);
        vm.expectRevert(abi.encodeWithSelector(RallySeasonEnded.selector, 1, T0 + 90 days));
        ra.rallyFund(1, 1 ether);
        giveSend(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert();
        ra.rallyFund(2, 1 ether);
    }

    function test_TopPlacesClaimTheirShareAsFuelIntoTheSendling() public {
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        uint256 b = sendling(2, bob, bobId, 200, 70, 500);
        submit(alice, a);
        submit(bob, b);
        fund(1, 1_000_000 ether);
        vm.expectRevert(abi.encodeWithSelector(RallySeasonNotOver.selector, 1, T0 + 90 days));
        rally.rallyClaim(1, 0, 1);
        vm.warp(T0 + 90 days);
        // shine #1: half the pot × 20 %
        uint256 share = (1_000_000 ether * 5_000 * 2_000) / 1e8;
        assertEq(rv.rallyShare(1, 0, 1), share);
        vm.expectEmit(true, true, true, true, diamond);
        emit RallyClaimed(1, 0, 1, a, share);
        vm.prank(stranger); // anyone may
        assertEq(rally.rallyClaim(1, 0, 1), share);
        (, uint256 fuel,) = sl.toyMockSeen(a);
        assertEq(fuel, share);
        assertEq(bal(fuelEscrow, LibLedger.SEND), share);
        // friendship #1 is bob's: a quarter × 20 %; xp #2 is bob's: a quarter × 13 %
        assertEq(rally.rallyClaim(1, 1, 1), (1_000_000 ether * 2_500 * 2_000) / 1e8);
        assertEq(rally.rallyClaim(1, 2, 2), (1_000_000 ether * 2_500 * 1_300) / 1e8);
        (, fuel,) = sl.toyMockSeen(b);
        assertEq(fuel, (1_000_000 ether * 2_500 * 3_300) / 1e8);
        RallyStandingView memory v = rv.rallyStandingOf(1, a);
        assertTrue(v.claimed[0]);
        assertFalse(v.claimed[2]);
        assertEq(v.share[2], (1_000_000 ether * 2_500 * 2_000) / 1e8);
        vm.expectRevert(abi.encodeWithSelector(RallyAlreadyClaimed.selector, 1, 0, 1));
        rally.rallyClaim(1, 0, 1);
        vm.expectRevert(abi.encodeWithSelector(RallyNoPlace.selector, 1, 0, 3));
        rally.rallyClaim(1, 0, 3);
        vm.expectRevert(abi.encodeWithSelector(RallyNoPlace.selector, 1, 0, 0));
        rally.rallyClaim(1, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(RallyBadBoard.selector, 3));
        rally.rallyClaim(1, 3, 1);
        // the escrow keeps exactly what is unclaimed
        RallySeasonView memory s = rv.rallySeason(1);
        assertEq(bal(esc, LibLedger.SEND), s.funded - s.claimed);
        vm.warp(T0 + 150 days);
        vm.expectRevert(abi.encodeWithSelector(RallyClaimClosed.selector, 1, T0 + 150 days));
        rally.rallyClaim(1, 2, 1);
    }

    /// @dev S8: before the fix one top outfit (owned or borrowed) was put on Sendling after Sendling, each
    ///      submitting at the outfit's peak, and filled the Shine board. Now a Sendling's Shine counts only a week
    ///      after what it wears last changed (Friendship and XP still record), and only what travels with it.
    function test_S8_AFreshOutfitWaitsAWeekForTheShineBoard() public {
        setUpToy(true, true); // with a wardrobe this time
        _rally();
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        wr.toyMockOutfitChanged(a, uint64(block.timestamp)); // just dressed
        assertEq(rv.rallyShineCountsFrom(a), block.timestamp + 7 days);
        uint256[3] memory ranks = submit(alice, a);
        assertEq(ranks[0], 0, "no Shine place yet");
        assertEq(ranks[1], 1, "Friendship records");
        assertEq(ranks[2], 1, "XP records");
        assertEq(rv.rallyBoard(1, LibRally.BOARD_SHINE).length, 0);
        vm.warp(block.timestamp + 7 days);
        assertEq(rv.rallyShineCountsFrom(a), 0);
        ranks = submit(alice, a);
        assertEq(ranks[0], 1, "a week on, the Shine counts");
        assertEq(place(1, LibRally.BOARD_SHINE, 1).score, 300);
        assertEq(rv.rallyConfig().outfitHold, 7 days);
    }

    /// @dev S8: a sent-off Sendling's place can never be paid; before the fix it stayed on the board (its heir
    ///      taking a second place) and pushed other players off. Anyone drops it now while the season runs.
    function test_S8_ASentOffSendlingsPlaceIsDroppedAndTheRestMoveUp() public {
        uint256 a = sendling(1, alice, aliceId, 0, 0, 2_000);
        uint256 b = sendling(2, bob, bobId, 0, 0, 1_000);
        submit(alice, a);
        submit(bob, b);
        assertEq(place(1, LibRally.BOARD_XP, 1).sendlingId, a);
        vm.expectRevert(abi.encodeWithSelector(RallyNotGone.selector, a));
        rally.rallyDropSentOff(LibRally.BOARD_XP, 1);
        sl.toyMockSentOff(a);
        vm.expectEmit(true, true, true, true, diamond);
        emit RallyDropped(1, LibRally.BOARD_XP, a, 1);
        vm.prank(stranger); // anyone
        rally.rallyDropSentOff(LibRally.BOARD_XP, 1);
        assertEq(rv.rallyBoard(1, LibRally.BOARD_XP).length, 1);
        assertEq(place(1, LibRally.BOARD_XP, 1).sendlingId, b, "Bob moves up");
        assertEq(rv.rallyStandingOf(1, a).best[2], 0);
        vm.expectRevert(abi.encodeWithSelector(RallyNoPlace.selector, 1, LibRally.BOARD_XP, 2));
        rally.rallyDropSentOff(LibRally.BOARD_XP, 2);
        // once the season is over the board is final
        sl.toyMockSentOff(b);
        vm.warp(T0 + 90 days);
        vm.expectRevert();
        rally.rallyDropSentOff(LibRally.BOARD_XP, 1);
    }

    /// @dev S9 + #15: a claim tells the sendling module when the prize was earned: the last second its board could
    ///      change (the season's end minus one; a submit at the end already counts for the next season), so a rental
    ///      that began at the end or after never shares it out.
    function test_S9_AClaimSaysWhenThePrizeWasEarned() public {
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, a);
        fund(1, 1_000 ether);
        vm.warp(T0 + 100 days);
        rally.rallyClaim(1, 0, 1);
        assertEq(sl.toyMockEarnedAt(a), T0 + 90 days - 1, "earned in the board's last second, not at the claim");
    }

    function test_AClaimWaitsWhenTheSendlingModuleCantTakeTheFuel() public {
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, a);
        fund(1, 1_000 ether);
        vm.warp(T0 + 90 days);
        sl.toyMockFail(false, true);
        vm.expectRevert(bytes("fuel refused"));
        rally.rallyClaim(1, 0, 1);
        assertEq(bal(fuelEscrow, LibLedger.SEND), 0, "nothing moved");
        // the module gone: the claim waits, clearly
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        bytes4[] memory sel = new bytes4[](1);
        sel[0] = ISendlingHooks.sendlingFuelCreditEarned.selector;
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, sel);
        cutter.diamondCut(cuts, address(0), "");
        vm.expectRevert(abi.encodeWithSelector(RallySendlingMissing.selector, ISendlingHooks.sendlingFuelCreditEarned.selector));
        rally.rallyClaim(1, 0, 1);
        assertFalse(rv.rallyStandingOf(1, a).claimed[0]);
    }

    function test_AnUnfundedPlaceClaimsNothing() public {
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, a);
        vm.warp(T0 + 90 days);
        assertEq(rally.rallyClaim(1, 0, 1), 0);
    }

    function test_WhatIsLeftGoesToTheTreasuryAfter60Days() public {
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, a);
        fund(1, 1_000_000 ether);
        vm.warp(T0 + 90 days);
        uint256 paid = rally.rallyClaim(1, 0, 1);
        vm.expectRevert(abi.encodeWithSelector(RallyNotSweepable.selector, 1, T0 + 150 days));
        rally.rallySweep(1);
        vm.warp(T0 + 150 days);
        vm.prank(stranger); // anyone may: it only goes to the treasury
        assertEq(rally.rallySweep(1), 1_000_000 ether - paid);
        assertEq(bal(treasury, LibLedger.SEND), 1_000_000 ether - paid);
        assertEq(bal(esc, LibLedger.SEND), 0);
        assertTrue(rv.rallySeason(1).swept);
        assertEq(rv.rallySeason(1).unclaimed, 0);
        vm.expectRevert(RallyNothingToSweep.selector);
        rally.rallySweep(1);
        assertEq(rv.rallyConfig().held, 0);
    }

    function test_TheTablesAddUp() public view {
        RallyConfigView memory c = rv.rallyConfig();
        assertEq(c.boardBps[0] + c.boardBps[1] + c.boardBps[2], 10_000);
        uint256 sum;
        for (uint256 r; r < 25; ++r) sum += c.rankBps[r];
        assertEq(sum, 10_000);
        assertEq(c.rankBps[0], 2_000);
        assertEq(c.rankBps[24], 160);
        assertEq(c.holdTime, 1 days);
        assertEq(c.claimWindow, 60 days);
        assertEq(c.sendlingEscrow, fuelEscrow);
        assertEq(rv.rallyShare(1, 3, 1), 0);
    }

    function test_SweepStrandedTakesOnlyWhatIsOutsideThePots() public {
        fund(1, 1_000 ether);
        vm.expectRevert(RallyNothingToSweep.selector);
        ra.rallySweepStranded(LibLedger.SEND);
        giveSend(alice, 5 ether);
        vm.prank(alice);
        ledger.transfer(esc, LibLedger.SEND, 5 ether);
        assertEq(ra.rallySweepStranded(LibLedger.SEND), 5 ether);
        assertEq(bal(esc, LibLedger.SEND), 1_000 ether);
        mintTo(esc, LibSendlingIds.wardrobeId(1), 2);
        assertEq(ra.rallySweepStranded(LibSendlingIds.wardrobeId(1)), 2);
        vm.prank(alice);
        vm.expectRevert();
        ra.rallySweepStranded(LibLedger.SEND);
    }

    // ------------------------------------------------------------------
    // the pause
    // ------------------------------------------------------------------

    function test_ThePauseStopsSubmitsAndFundingButNotClaims() public {
        uint256 a = sendling(1, alice, aliceId, 300, 50, 1_000);
        submit(alice, a);
        fund(1, 1_000 ether);
        admin.adminSetPaused(LibRally.MODULE, true);
        bytes32 m = LibRally.MODULE;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        rally.rallySubmit(a);
        ownerSend(1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        ra.rallyFund(1, 1 ether);
        (, uint8 why,) = rv.rallyCanSubmit(aliceId, a);
        assertEq(why, 6);
        vm.warp(T0 + 90 days);
        assertGt(rally.rallyClaim(1, 0, 1), 0);
        vm.warp(T0 + 150 days);
        rally.rallySweep(1);
    }
}
