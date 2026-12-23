// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./SendlingFixture.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhNotRelayable} from "../../contracts/sendrh/RhAccountsTypes.sol";
import {SendlingDayCareFacet} from "../../contracts/sendlings/SendlingDayCareFacet.sol";
import {SendlingDayCareViewFacet} from "../../contracts/sendlings/SendlingDayCareViewFacet.sol";
import {SendlingDayCareAdminFacet} from "../../contracts/sendlings/SendlingDayCareAdminFacet.sol";
import {SendlingDayCareInit} from "../../contracts/sendlings/SendlingDayCareInit.sol";
import "../../contracts/sendlings/libraries/LibSendlingDayCare.sol";

/// @dev The Sendling Day Care (contracts/sendlings/DAYCARE.md): the holder pays SEND to check a Sendling in for one of
///      the owner's stays; while it stays it is patted every 12 hours exactly as punctual pats by hand would; an early
///      check-out refunds only what the owner allows; and the XP rule: a day-care pat grants no XP, settles no ride,
///      earns no Send Power and extends no streak.
contract SendlingDayCareTest is SendlingFixture, IDayCareEvents {
    SendlingDayCareFacet internal dc;
    SendlingDayCareViewFacet internal dcv;
    SendlingDayCareAdminFacet internal dca;
    uint256 internal a; // Alice's Sendling (her starter)
    uint256 internal b; // and a bought one
    address internal dcEscrow;

    uint256 internal constant DAY_PRICE = 4_000e18; // the default 24-hour stay
    uint256 internal constant HALF_PRICE = 2_500e18; // 12 hours

    function setUp() public {
        setUpSendling();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        bytes4[] memory f = new bytes4[](3);
        (f[0], f[1], f[2]) = (SendlingDayCareFacet.dayCareCheckIn.selector, SendlingDayCareFacet.dayCareCheckOut.selector, SendlingDayCareFacet.dayCareTend.selector);
        bytes4[] memory v = new bytes4[](5);
        (v[0], v[1], v[2], v[3], v[4]) = (
            SendlingDayCareViewFacet.dayCareOf.selector,
            SendlingDayCareViewFacet.dayCarePrices.selector,
            SendlingDayCareViewFacet.dayCareQuote.selector,
            SendlingDayCareViewFacet.dayCareGuests.selector,
            SendlingDayCareViewFacet.dayCareTotals.selector
        );
        bytes4[] memory ad = new bytes4[](2);
        (ad[0], ad[1]) = (SendlingDayCareAdminFacet.dayCareAdminSetPrices.selector, SendlingDayCareAdminFacet.dayCareAdminSetRefund.selector);
        cuts[0] = IDiamond.FacetCut(address(new SendlingDayCareFacet()), ADD, f);
        cuts[1] = IDiamond.FacetCut(address(new SendlingDayCareViewFacet()), ADD, v);
        cuts[2] = IDiamond.FacetCut(address(new SendlingDayCareAdminFacet()), ADD, ad);
        cutIn(cuts, address(new SendlingDayCareInit()), abi.encodeCall(SendlingDayCareInit.initDayCare, ()));
        dc = SendlingDayCareFacet(diamond);
        dcv = SendlingDayCareViewFacet(diamond);
        dca = SendlingDayCareAdminFacet(diamond);
        dcEscrow = ledger.ledgerEscrowOf(LibSendlingDayCare.MODULE);
        // 01:00 UTC: a pat point is the first pat of a UTC day (SENDLINGSTATS.md), so the days are pinned
        vm.warp((block.timestamp / 1 days + 1) * 1 days + 1 hours);
        a = adopt(alice, 0);
        b = adoptBought(alice, 1);
    }

    function _in(address wallet, uint256 id, uint32 hours_) internal returns (uint64 until) {
        vm.prank(wallet);
        until = dc.dayCareCheckIn(id, hours_, type(uint256).max);
    }

    function _friendship(uint256 id) internal view returns (uint256) {
        return slv.sendlingFriendshipOf(id);
    }

    // ------------------------------------------------------------------
    // the price list
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaultPriceListOnce() public {
        (uint32[] memory h, uint128[] memory p, uint16 refund, uint32 maxStay, bool paused) = dcv.dayCarePrices();
        assertEq(h.length, 6);
        assertEq(h[0], 12);
        assertEq(h[5], 720);
        assertEq(p[0], HALF_PRICE);
        assertEq(p[1], DAY_PRICE);
        assertEq(p[5], 60_000e18);
        for (uint256 i = 1; i < h.length; ++i) assertGt(p[i], p[i - 1], "a longer stay always costs more");
        assertEq(refund, 0, "no refunds by default");
        assertEq(maxStay, 720);
        assertFalse(paused);
        SendlingDayCareInit init = new SendlingDayCareInit();
        vm.expectRevert(DayCareAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(SendlingDayCareInit.initDayCare, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        init.initDayCare();
    }

    function test_PricesAreTheOwnersRisingAndCapped() public {
        uint32[] memory h = new uint32[](2);
        uint128[] memory p = new uint128[](2);
        (h[0], h[1], p[0], p[1]) = (6, 48, 1_000e18, 5_000e18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        dca.dayCareAdminSetPrices(h, p);
        vm.expectEmit(diamond);
        emit DayCarePricesSet(h, p);
        dca.dayCareAdminSetPrices(h, p);
        (uint256 price, uint64 until) = dcv.dayCareQuote(a, 48);
        assertEq(price, 5_000e18);
        assertEq(until, block.timestamp + 48 hours);

        p[1] = 1_000e18; // a longer stay must cost more
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(h, p);
        (p[1], h[1]) = (5_000e18, 6); // hours must rise
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(h, p);
        (h[1], p[1]) = (721, 5_000e18); // past 30 days
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(h, p);
        (h[1], p[1]) = (48, uint128(LibSendlingDayCare.MAX_PRICE) + 1); // past the cap
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(h, p);
        (h[0], p[0], p[1]) = (6, 0, 5_000e18); // free
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(h, p);
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(new uint32[](9), new uint128[](9)); // more than 8 stays
        vm.expectRevert(DayCareBadPrices.selector);
        dca.dayCareAdminSetPrices(new uint32[](0), new uint128[](0));

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        dca.dayCareAdminSetRefund(5_000);
        vm.expectRevert(abi.encodeWithSelector(DayCareBadRefund.selector, 10_001));
        dca.dayCareAdminSetRefund(10_001);
    }

    // ------------------------------------------------------------------
    // checking in
    // ------------------------------------------------------------------

    function test_CheckInPaysTheTreasuryAndPatsAtOnce() public {
        uint256 w0 = bal(alice, LibLedger.SEND);
        uint256 t0 = bal(treasury, LibLedger.SEND);
        uint64 until = uint64(block.timestamp + 24 hours);
        vm.expectEmit(diamond);
        emit DayCareCheckedIn(a, aliceId, 24, DAY_PRICE, until, uint64(block.timestamp));
        vm.expectEmit(diamond);
        emit DayCarePatted(a, 1, 0, uint64(block.timestamp));
        assertEq(_in(alice, a, 24), until);
        assertEq(w0 - bal(alice, LibLedger.SEND), DAY_PRICE, "from the calling wallet's ledger SEND");
        assertEq(bal(treasury, LibLedger.SEND) - t0, DAY_PRICE, "all of it to the treasury (no refunds by default)");
        assertEq(bal(dcEscrow, LibLedger.SEND), 0);
        assertEq(_friendship(a), 0, "a pat was due: given at once (care adds no Frenship)");
        DayCareView memory v = dcv.dayCareOf(a);
        assertTrue(v.staying);
        assertEq(v.until, until);
        assertEq(v.pats, 1);
        assertEq(v.owed, 0);
        assertEq(v.nextPat, block.timestamp + 12 hours);
        assertEq(v.paid, DAY_PRICE);
        assertEq(v.account, aliceId);
        (uint256[] memory ids, uint256 total) = dcv.dayCareGuests(0, 10);
        assertEq(total, 1);
        assertEq(ids[0], a);
    }

    function test_AStayGivesAPatEvery12HoursOfItsPaidTime() public {
        _in(alice, a, 72); // 3 days: six slots
        for (uint256 k = 1; k < 6; ++k) {
            vm.warp(block.timestamp + 12 hours);
            assertEq(dcv.dayCareOf(a).owed, 1);
            vm.prank(stranger); // anyone may tend
            assertEq(dc.dayCareTend(a), 1);
        }
        assertEq(_friendship(a), 0, "six pats: care is not play, no Frenship");
        vm.warp(block.timestamp + 12 hours); // the paid time is over: no seventh pat
        DayCareView memory v = dcv.dayCareOf(a);
        assertFalse(v.staying);
        assertTrue(v.ended);
        assertEq(v.owed, 0);
        vm.expectEmit(diamond);
        emit DayCareEnded(a, 0);
        assertEq(dc.dayCareTend(a), 0);
        assertEq(dcv.dayCareOf(a).until, 0, "closed");
        (, uint256 total) = dcv.dayCareGuests(0, 10);
        assertEq(total, 0);
        vm.expectRevert(abi.encodeWithSelector(DayCareNotStaying.selector, a));
        dc.dayCareTend(a);
        assertEq(_friendship(a), 0);
    }

    /// @dev Care is not play (the owner, 2026-12-05): a stay adds no Frenship, but it holds the play clock, so nothing
    ///      falls while the Sendling stays, and a late tend leaves what punctual tends would.
    function test_AStayHoldsFrenshipAndAddsNone() public {
        vm.prank(alice);
        care.sendlingSetActive(b);
        play(aliceId, b); // a point by play
        uint256 t0 = block.timestamp;
        _in(alice, b, 336); // 14 days, tended only now and then
        vm.warp(t0 + 4 days);
        dc.dayCareTend(b);
        vm.warp(t0 + 10 days + 5 hours); // past a week since the play: out of care it would have lost points
        assertEq(dcv.dayCareOf(b).friendship, 1, "the view says what a tend leaves");
        dc.dayCareTend(b);
        assertEq(_friendship(b), 1, "held: nothing added, nothing fell");
        assertEq(dcv.dayCareOf(b).pats, 20);
        assertEq(slt.slTestRecord(b).lastPat, t0 + 20 * 12 hours, "the clock at its last slot, as punctual tends leave it");
        // out of care, the week's grace runs from the last slot
        vm.warp(t0 + 14 days + 7 days + 1 days);
        dc.dayCareTend(b); // closes the stay
        assertEq(_friendship(b), 0, "then it falls");
    }

    /// @dev A play credit is the player getting there first: the next slot moves on 12 hours after it.
    function test_APlayMovesTheNextSlot() public {
        _in(alice, a, 24);
        vm.warp(block.timestamp + 12 hours);
        assertEq(play(aliceId, a), 1);
        assertEq(dcv.dayCareOf(a).owed, 0);
        assertEq(dcv.dayCareOf(a).nextPat, block.timestamp + 12 hours, "12 hours after the play");
        assertEq(dc.dayCareTend(a), 0);
        assertEq(_friendship(a), 1, "only the play's point");
    }

    function test_ExtendingAddsToThePaidTimeUpTo30DaysAhead() public {
        uint64 u = _in(alice, a, 720);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DayCareTooLong.selector, 30 days + 12 hours, 30 days));
        dc.dayCareCheckIn(a, 12, type(uint256).max);
        vm.warp(block.timestamp + 1 days);
        assertEq(_in(alice, a, 24), u + 24 hours, "added to the paid time");
        DayCareView memory v = dcv.dayCareOf(a);
        assertEq(v.hours_, 744);
        assertEq(v.paid, 60_000e18 + DAY_PRICE);
        assertEq(v.from, u - 720 hours, "the stay keeps its start");
        (uint256 checkIns,, uint256 paid, uint256 guests,) = dcv.dayCareTotals();
        assertEq(checkIns, 2);
        assertEq(paid, 64_000e18);
        assertEq(guests, 1);
    }

    function test_CheckInRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DayCareNoSuchStay.selector, 13));
        dc.dayCareCheckIn(a, 13, type(uint256).max);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DayCarePriceAbove.selector, DAY_PRICE, DAY_PRICE - 1));
        dc.dayCareCheckIn(a, 24, DAY_PRICE - 1);
        // only the holder's Send ID, from its own wallet
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        dc.dayCareCheckIn(a, 24, type(uint256).max);
        vm.prank(operator); // never relayed: not marked relayable (the seed checks), and refused by the wallet check anyway
        vm.expectRevert(abi.encodeWithSelector(RhNotRelayable.selector, SendlingDayCareFacet.dayCareCheckIn.selector));
        acc.rhRelay(aliceId, abi.encodeCall(SendlingDayCareFacet.dayCareCheckIn, (a, 24, type(uint256).max)));
        slt.slTestForceRelayable(SendlingDayCareFacet.dayCareCheckIn.selector, true);
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhRelay(aliceId, abi.encodeCall(SendlingDayCareFacet.dayCareCheckIn, (a, 24, type(uint256).max)));
        // not while rented out
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingRented.selector, a, bobId, block.timestamp + 1 days));
        dc.dayCareCheckIn(a, 24, type(uint256).max);
        // not a box
        vm.prank(bob);
        uint256 box = sl.sendlingClaimStarter();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        dc.dayCareCheckIn(box, 24, type(uint256).max);
        // not without the SEND
        uint256 c = adopt(carol, 0);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, LibLedger.SEND, 0, DAY_PRICE));
        dc.dayCareCheckIn(c, 24, type(uint256).max);
        // not under a read-only sanction
        slt.slTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, block.timestamp + 1 days));
        dc.dayCareCheckIn(b, 24, type(uint256).max);
    }

    // ------------------------------------------------------------------
    // checking out
    // ------------------------------------------------------------------

    function test_EarlyCheckOutRefundsNothingByDefault() public {
        _in(alice, a, 72);
        vm.warp(block.timestamp + 13 hours);
        uint256 w0 = bal(alice, LibLedger.SEND);
        vm.expectEmit(diamond);
        emit DayCarePatted(a, 1, 0, uint64(block.timestamp - 1 hours));
        vm.expectEmit(diamond);
        emit DayCareCheckedOut(a, aliceId, 0, 0);
        vm.prank(alice);
        assertEq(dc.dayCareCheckOut(a), 0);
        assertEq(bal(alice, LibLedger.SEND), w0);
        assertEq(dcv.dayCareOf(a).until, 0);
        vm.warp(block.timestamp + 2 days);
        assertEq(_friendship(a), 0, "no Frenship from care");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DayCareNotStaying.selector, a));
        dc.dayCareCheckOut(a);
    }

    function test_TheOwnersRefundShareIsHeldAndHandedBackProRata() public {
        dca.dayCareAdminSetRefund(5_000);
        uint256 t0 = bal(treasury, LibLedger.SEND);
        _in(alice, a, 24);
        assertEq(bal(treasury, LibLedger.SEND) - t0, 2_000e18, "the rest goes to the treasury at once");
        assertEq(bal(dcEscrow, LibLedger.SEND), 2_000e18, "the refundable share is held");
        dca.dayCareAdminSetRefund(0); // a change applies to new payments only
        vm.warp(block.timestamp + 6 hours);
        assertEq(dcv.dayCareOf(a).refundNow, 1_500e18);
        uint256 w0 = bal(alice2, LibLedger.SEND);
        vm.prank(alice2); // any wallet of the holder's Send ID; the refund goes to it
        assertEq(dc.dayCareCheckOut(a), 1_500e18, "2,000 x 18/24 hours left");
        assertEq(bal(alice2, LibLedger.SEND) - w0, 1_500e18);
        assertEq(bal(treasury, LibLedger.SEND) - t0, 2_500e18);
        assertEq(bal(dcEscrow, LibLedger.SEND), 0);
        (,,,, uint256 held) = dcv.dayCareTotals();
        assertEq(held, 0);
    }

    function test_AnEndedStaysHeldShareGoesToTheTreasury() public {
        dca.dayCareAdminSetRefund(10_000);
        _in(alice, a, 12);
        uint256 t0 = bal(treasury, LibLedger.SEND);
        vm.warp(block.timestamp + 12 hours);
        vm.expectEmit(diamond);
        emit DayCareEnded(a, HALF_PRICE);
        dc.dayCareTend(a);
        assertEq(bal(treasury, LibLedger.SEND) - t0, HALF_PRICE);
        assertEq(bal(dcEscrow, LibLedger.SEND), 0);
        assertEq(_friendship(a), 0, "a 12-hour stay: one pat, no Frenship");
    }

    function test_CheckingInAgainAfterAStayEndedClosesItFirst() public {
        dca.dayCareAdminSetRefund(10_000);
        _in(alice, a, 12);
        vm.warp(block.timestamp + 13 hours); // ended, untended
        uint256 t0 = bal(treasury, LibLedger.SEND);
        _in(alice, a, 24);
        assertEq(bal(treasury, LibLedger.SEND) - t0, HALF_PRICE, "the old stay's held share closed to the treasury");
        DayCareView memory v = dcv.dayCareOf(a);
        assertEq(v.from, block.timestamp, "a new stay");
        assertEq(v.paid, DAY_PRICE);
        assertEq(v.pats, 1, "its first pat, due an hour ago, given now");
        assertEq(bal(dcEscrow, LibLedger.SEND), DAY_PRICE);
    }

    function test_CheckOutIsTheHoldersWalletsAndOpenWhilePaused() public {
        dca.dayCareAdminSetRefund(10_000);
        _in(alice, a, 24);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        dc.dayCareCheckOut(a);
        slt.slTestForceRelayable(SendlingDayCareFacet.dayCareCheckOut.selector, true); // even marked by mistake
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        acc.rhRelay(aliceId, abi.encodeCall(SendlingDayCareFacet.dayCareCheckOut, (a)));
        admin.adminSetPaused(LibSendlingDayCare.MODULE, true);
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.warp(block.timestamp + 12 hours);
        vm.prank(alice);
        assertEq(dc.dayCareCheckOut(a), DAY_PRICE / 2, "a pause never holds a refund");
        assertEq(_friendship(a), 0, "no Frenship from care");
    }

    // ------------------------------------------------------------------
    // the pause, a Send-off
    // ------------------------------------------------------------------

    function test_PauseStopsCheckInsAndTends() public {
        _in(alice, a, 72);
        admin.adminSetPaused(LibSendlingDayCare.MODULE, true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, LibSendlingDayCare.MODULE);
        vm.prank(alice);
        vm.expectRevert(paused);
        dc.dayCareCheckIn(b, 24, type(uint256).max);
        vm.warp(block.timestamp + 12 hours);
        vm.expectRevert(paused);
        dc.dayCareTend(a);
        assertTrue(dcv.dayCareOf(a).staying);
        admin.adminSetPaused(LibSendlingDayCare.MODULE, false);
        admin.adminSetPaused(LibSendling.MODULE, true); // pats stop with the Sendlings
        vm.expectRevert(DayCareSendlingsPaused.selector);
        dc.dayCareTend(a);
        vm.prank(alice);
        vm.expectRevert(DayCareSendlingsPaused.selector);
        dc.dayCareCheckIn(b, 24, type(uint256).max);
        (,,,, bool p) = dcv.dayCarePrices();
        assertTrue(p);
        admin.adminSetPaused(LibSendling.MODULE, false);
        vm.warp(block.timestamp + 12 hours);
        assertEq(dc.dayCareTend(a), 2, "the slots of the pause are still the stay's");
    }

    function test_ASentOffSendlingsStayCloses() public {
        dca.dayCareAdminSetRefund(10_000);
        _in(alice, b, 24);
        uint256 t0 = bal(treasury, LibLedger.SEND);
        vm.prank(alice);
        fuel.sendlingSendOff(b, a);
        DayCareView memory v = dcv.dayCareOf(b);
        assertTrue(v.ended);
        vm.expectEmit(diamond);
        emit DayCareEnded(b, DAY_PRICE);
        dc.dayCareTend(b);
        assertEq(bal(treasury, LibLedger.SEND) - t0, DAY_PRICE);
        (, uint256 total) = dcv.dayCareGuests(0, 10);
        assertEq(total, 0);
    }

    function test_GuestsAreListedAndLeaveTheList() public {
        _in(alice, a, 24);
        _in(alice, b, 24);
        (uint256[] memory ids, uint256 total) = dcv.dayCareGuests(0, 10);
        assertEq(total, 2);
        (ids,) = dcv.dayCareGuests(1, 10);
        assertEq(ids.length, 1);
        assertEq(ids[0], b);
        vm.prank(alice);
        dc.dayCareCheckOut(a);
        (ids, total) = dcv.dayCareGuests(0, 10);
        assertEq(total, 1);
        assertEq(ids[0], b, "the last guest moved into the freed place");
        (ids,) = dcv.dayCareGuests(5, 10);
        assertEq(ids.length, 0);
    }

    // ------------------------------------------------------------------
    // the XP rule
    // ------------------------------------------------------------------

    function test_XpRule_ADayCareStayGrantsNoXpSendPowerSeasonXpOrStreak() public {
        slt.slTestSeasonXp(aliceId, 10_000); // a ride-along waiting: a pat by hand would settle it
        uint256 owedRide = slv.sendlingRideAlongOf(a).xp;
        assertGt(owedRide, 0);
        uint256 xp0 = info(a).xp;
        uint256 sp0 = sp(aliceId);
        uint256 spStranger = sp(bobId);
        uint256 season0 = seasonXpNow(aliceId);
        (uint256 tickets0,) = prize.mockPrizeTickets(aliceId);
        _in(alice, a, 720);
        uint256 sp1 = sp(aliceId); // checking in earns nothing either
        assertEq(sp1, sp0, "paying for care buys no Send Power");
        for (uint256 k; k < 60; ++k) {
            vm.warp(block.timestamp + 12 hours);
            if (k % 3 == 0) {
                vm.prank(bob);
                dc.dayCareTend(a);
            }
        }
        vm.prank(bob);
        dc.dayCareTend(a); // the stay ends
        assertEq(dcv.dayCareOf(a).until, 0);
        assertEq(_friendship(a), 0, "60 day-care pats: no Frenship (care is not play)");
        assertEq(info(a).xp, xp0, "no XP");
        assertEq(slv.sendlingRideAlongOf(a).xp, owedRide, "the ride-along was never settled");
        assertEq(sp(aliceId), sp0, "no Send Power for the player");
        assertEq(sp(bobId), spStranger, "nor for whoever tends");
        assertEq(seasonXpNow(aliceId), season0, "no season XP");
        (uint256 tickets,) = prize.mockPrizeTickets(aliceId);
        assertEq(tickets, tickets0, "a month of day care is no pat streak");
        assertEq(slv.sendlingAccount(aliceId).streakDays, 0);
    }

    function test_XpRule_SettlingTheRideEarnsNoSendPower() public {
        slt.slTestSeasonXp(aliceId, 1_000);
        uint256 p = sp(aliceId);
        vm.prank(alice);
        assertGt(care.sendlingSettleXp(a), 0);
        assertEq(sp(aliceId), p, "game.sendling.settleXp is switched off: bookkeeping is not play");
    }
}
