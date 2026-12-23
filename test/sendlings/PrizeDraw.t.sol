// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ToyFixture} from "./ToyFixture.sol";
import {SeasonsTestNotRelayable} from "../seasons/SeasonsFixture.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibRandom} from "../../contracts/libraries/LibRandom.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LibRhAccounts, RhReadOnly, RhUnknownAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {IPrizeDrawHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import {PrizeDrawFacet} from "../../contracts/sendlings/PrizeDrawFacet.sol";
import {PrizeDrawViewFacet} from "../../contracts/sendlings/PrizeDrawViewFacet.sol";
import {PrizeDrawAdminFacet} from "../../contracts/sendlings/PrizeDrawAdminFacet.sol";
import {PrizeDrawInit} from "../../contracts/sendlings/PrizeDrawInit.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import "../../contracts/sendlings/libraries/LibPrizeDraw.sol";

/// @dev The Prize Draw: earned tickets (the hook's caps, the owner's bounded grants), entering, the commit and the
///      settle, the winner formula, claims, the take-backs, the pause and the books.
contract PrizeDrawTest is ToyFixture, IPrizeDrawEvents {
    PrizeDrawFacet internal pd;
    PrizeDrawViewFacet internal pv;
    PrizeDrawAdminFacet internal pa;
    address internal esc;

    uint256 internal hat; // stands in for any stackable item

    uint256 internal buddy; // a unique id (a Sendling)

    function setUp() public {
        setUpToy(false, false);
        cutPrizeDraw();
        pd = PrizeDrawFacet(diamond);
        pv = PrizeDrawViewFacet(diamond);
        pa = PrizeDrawAdminFacet(diamond);
        esc = ledger.ledgerEscrowOf(LibPrizeDraw.MODULE);
        hat = LibSendlingIds.wardrobeId(1);
        buddy = LibSendlingIds.sendlingId(7);
        mintTo(owner, hat, 100);
        mintTo(owner, buddy, 1);
        ownerSend(1_000_000 ether);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function line(uint256 id, uint256 each, uint32 units) internal pure returns (PrizeDrawPrize memory) {
        return PrizeDrawPrize({id: id, amountEach: each, units: units});
    }

    /// @dev The standard draw: 3 hats, 2 × 1,000 SEND and the buddy; entries for a week from now, a month to claim.
    function standard() internal returns (uint256 id) {
        PrizeDrawPrize[] memory ps = new PrizeDrawPrize[](3);
        ps[0] = line(hat, 1, 3);
        ps[1] = line(LibLedger.SEND, 1_000 ether, 2);
        ps[2] = line(buddy, 1, 1);
        id = pa.prizeDrawCreate(ps, 0, uint64(block.timestamp + 7 days), uint64(block.timestamp + 37 days));
    }

    function earn(uint256 account, uint256 n) internal {
        caller.toyCallerEarn(account, n, "test.play");
    }

    function grant(uint256 account, uint256 n) internal {
        uint256[] memory a = new uint256[](1);
        uint256[] memory k = new uint256[](1);
        (a[0], k[0]) = (account, n);
        pa.prizeDrawGrant(a, k, "test.grant");
    }

    function enter(address who, uint256 drawId, uint256 n) internal {
        vm.prank(who);
        pd.prizeDrawEnter(drawId, n);
    }

    /// @dev Alice 10, bob 20, carol 30 tickets in; the window closes; committed and settled.
    function played(uint256 drawId) internal {
        grant(aliceId, 10);
        grant(bobId, 20);
        grant(carolId, 30);
        enter(alice, drawId, 10);
        enter(bob, drawId, 20);
        enter(carol, drawId, 30);
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(drawId);
        vm.roll(block.number + 2);
        assertTrue(pd.prizeDrawSettle(drawId));
    }

    function assertBooks(uint256 id) internal view {
        (uint256 booked, uint256 held) = pv.prizeDrawBooked(id);
        assertEq(held, booked, "escrow == booked");
    }

    function winner(uint256 drawId, uint256 p, uint256 u) internal view returns (uint256 account) {
        (, account,) = pv.prizeDrawWinnerOf(drawId, p, u);
    }

    // ------------------------------------------------------------------
    // the init
    // ------------------------------------------------------------------

    function test_InitSetsTheDailyCapOnce() public {
        assertEq(pv.prizeDrawConfig().dailyEarnCap, 10);
        assertEq(pv.prizeDrawConfig().escrow, esc);
        PrizeDrawInit init = new PrizeDrawInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initPrizeDraw();
        vm.expectRevert(PrizeDrawAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(PrizeDrawInit.initPrizeDraw, ()));
    }

    // ------------------------------------------------------------------
    // creating draws
    // ------------------------------------------------------------------

    function test_CreateMovesThePrizesIntoTheEscrow() public {
        uint256 id = standard();
        assertEq(id, 1);
        assertEq(pv.prizeDrawCount(), 1);
        assertEq(bal(esc, hat), 3);
        assertEq(bal(esc, LibLedger.SEND), 2_000 ether);
        assertEq(ledger.ledgerOwnerOf(buddy), esc);
        assertBooks(hat);
        assertBooks(LibLedger.SEND);
        PrizeDrawView memory v = pv.prizeDrawGet(id);
        assertEq(v.state, LibPrizeDraw.DRAW_OPEN);
        assertEq(v.startsAt, block.timestamp);
        assertEq(v.prizeLines, 3);
        assertEq(v.totalUnits, 6);
        assertTrue(v.entering);
        PrizeDrawPrizeView[] memory ps = pv.prizeDrawPrizes(id);
        assertEq(ps[1].amountEach, 1_000 ether);
        assertTrue(ps[1].currency);
        assertFalse(ps[0].currency);
    }

    function test_CreateBounds() public {
        PrizeDrawPrize[] memory ps = new PrizeDrawPrize[](1);
        ps[0] = line(hat, 1, 1);
        uint64 nowT = uint64(block.timestamp);
        vm.expectRevert(PrizeDrawBadWindow.selector);
        pa.prizeDrawCreate(ps, nowT - 1, nowT + 1 days, nowT + 30 days);
        vm.expectRevert(PrizeDrawBadWindow.selector);
        pa.prizeDrawCreate(ps, nowT + 90 days + 1, nowT + 91 days, nowT + 120 days);
        vm.expectRevert(PrizeDrawBadWindow.selector);
        pa.prizeDrawCreate(ps, 0, nowT + 1 hours - 1, nowT + 30 days);
        vm.expectRevert(PrizeDrawBadWindow.selector);
        pa.prizeDrawCreate(ps, 0, nowT + 90 days + 1, nowT + 120 days);
        vm.expectRevert(PrizeDrawBadWindow.selector);
        pa.prizeDrawCreate(ps, 0, nowT + 1 days, nowT + 8 days - 1);
        vm.expectRevert(PrizeDrawBadWindow.selector);
        pa.prizeDrawCreate(ps, 0, nowT + 1 days, nowT + 366 days + 1);
        pa.prizeDrawCreate(ps, nowT + 90 days, nowT + 90 days + 1 hours, nowT + 97 days + 1 hours);

        uint64 e = nowT + 1 days;
        uint64 dl = nowT + 30 days;
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(new PrizeDrawPrize[](0), 0, e, dl);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(new PrizeDrawPrize[](21), 0, e, dl);
        ps[0] = line(hat, 1, 0);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(ps, 0, e, dl);
        ps[0] = line(hat, 1, 101);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(ps, 0, e, dl);
        ps[0] = line(hat, 0, 1);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(ps, 0, e, dl);
        ps[0] = line(0, 1, 1);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(ps, 0, e, dl);
        ps[0] = line(buddy, 1, 2);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(ps, 0, e, dl);
        // 500 units in all
        PrizeDrawPrize[] memory many = new PrizeDrawPrize[](6);
        for (uint256 i; i < 6; ++i) many[i] = line(LibLedger.SEND, 1, 100);
        vm.expectRevert(PrizeDrawBadPrizes.selector);
        pa.prizeDrawCreate(many, 0, e, dl);
        // the owner's own items only
        ps[0] = line(hat, 2, 100);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, owner, hat, 99, 200));
        pa.prizeDrawCreate(ps, 0, e, dl);
        vm.prank(alice);
        vm.expectRevert();
        pa.prizeDrawCreate(ps, 0, e, dl);
    }

    // ------------------------------------------------------------------
    // tickets
    // ------------------------------------------------------------------

    function test_TicketsAreEarnedThroughTheDiamondOnlyHookWithinItsCaps() public {
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawOnlyDiamond.selector, address(this)));
        pd.prizeDrawEarn(aliceId, 1, "cheat");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawOnlyDiamond.selector, alice));
        pd.prizeDrawEarn(aliceId, 1, "cheat");

        vm.expectEmit(true, true, false, true, diamond);
        emit PrizeDrawEarned(aliceId, 5, 9, "test.play");
        earn(aliceId, 9); // at most 5 a call
        earn(aliceId, 4);
        earn(aliceId, 5); // the daily cap: 10
        PrizeDrawTicketsView memory tv = pv.prizeDrawTicketsOf(aliceId);
        assertEq(tv.balance, 10);
        assertEq(tv.earnedToday, 10);
        assertEq(tv.earned, 10);
        earn(aliceId, 1);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 10, "over the cap: nothing");
        vm.warp(block.timestamp + 1 days);
        earn(aliceId, 3);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 13, "a new day");
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        earn(99, 1);
    }

    function test_TheEarnHookIsNeverRelayable() public {
        bytes memory call = abi.encodeCall(IPrizeDrawHooks.prizeDrawEarn, (aliceId, 5, bytes32("relayed")));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonsTestNotRelayable.selector, IPrizeDrawHooks.prizeDrawEarn.selector));
        t.seasonsTestRelay(aliceId, call);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 0);
    }

    function test_TheEarnHookRefusesEveryCallWhileMarkedRelayable() public {
        // a mark on the hook (forced: the owner can no longer set one): the relay's self-call has the diamond as its sender, yet the
        // hook refuses it, and the diamond's own callers too until the mark is lifted (their earn is optional)
        bytes4 sel = IPrizeDrawHooks.prizeDrawEarn.selector;
        // (setRelayable refuses it now, LibRhAccounts.diamondOnly: the mark is forced past that check)
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, sel));
        t.seasonsTestSetRelayable(sel, true);
        t.seasonsTestForceRelayable(sel, true);
        bytes memory call = abi.encodeCall(IPrizeDrawHooks.prizeDrawEarn, (aliceId, 5, bytes32("relayed")));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawHookRelayable.selector, sel));
        t.seasonsTestRelay(aliceId, call);
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawHookRelayable.selector, sel));
        pd.prizeDrawEarn(aliceId, 5, "self");
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawHookRelayable.selector, sel));
        earn(aliceId, 5);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 0, "nothing paid while marked");
        // a stranger still meets the diamond-only check first
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawOnlyDiamond.selector, alice));
        pd.prizeDrawEarn(aliceId, 5, "cheat");
        // the mark lifted: play pays again, and the relay is refused at its own door
        t.seasonsTestSetRelayable(sel, false);
        earn(aliceId, 5);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 5);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonsTestNotRelayable.selector, sel));
        t.seasonsTestRelay(aliceId, call);
    }

    function test_TheOwnersGrantsAreBounded() public {
        grant(aliceId, 100);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 100);
        assertEq(pv.prizeDrawTicketsOf(aliceId).granted, 100);
        uint256[] memory a = new uint256[](1);
        uint256[] memory k = new uint256[](1);
        (a[0], k[0]) = (aliceId, 101);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawGrantTooLarge.selector, 101, 100));
        pa.prizeDrawGrant(a, k, "x");
        k[0] = 0;
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawGrantTooLarge.selector, 0, 100));
        pa.prizeDrawGrant(a, k, "x");
        (a[0], k[0]) = (99, 1);
        vm.expectRevert(abi.encodeWithSelector(RhUnknownAccount.selector, 99));
        pa.prizeDrawGrant(a, k, "x");
        vm.expectRevert(PrizeDrawLengthMismatch.selector);
        pa.prizeDrawGrant(a, new uint256[](2), "x");
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBatchTooLarge.selector, 51, 50));
        pa.prizeDrawGrant(new uint256[](51), new uint256[](51), "x");
        // 5,000 a day in all: 100 granted already, 49 × 100 more fills it
        uint256[] memory many = new uint256[](49);
        uint256[] memory each = new uint256[](49);
        for (uint256 i; i < 49; ++i) (many[i], each[i]) = (bobId, 100);
        pa.prizeDrawGrant(many, each, "x");
        assertEq(pv.prizeDrawConfig().grantedToday, 5_000);
        (a[0], k[0]) = (carolId, 1);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawGrantBudget.selector, 1, 0));
        pa.prizeDrawGrant(a, k, "x");
        vm.warp(block.timestamp + 1 days);
        pa.prizeDrawGrant(a, k, "x");
        vm.prank(alice);
        vm.expectRevert();
        pa.prizeDrawGrant(a, k, "x");
    }

    function test_TheDailyCapIsBounded() public {
        vm.expectRevert(PrizeDrawBadConfig.selector);
        pa.prizeDrawSetEarnCap(0);
        vm.expectRevert(PrizeDrawBadConfig.selector);
        pa.prizeDrawSetEarnCap(51);
        pa.prizeDrawSetEarnCap(2);
        earn(aliceId, 5);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 2);
        vm.prank(alice);
        vm.expectRevert();
        pa.prizeDrawSetEarnCap(3);
    }

    // ------------------------------------------------------------------
    // entering
    // ------------------------------------------------------------------

    function test_EnteringSpendsTicketsInTheWindow() public {
        PrizeDrawPrize[] memory ps = new PrizeDrawPrize[](1);
        ps[0] = line(hat, 1, 1);
        uint256 id = pa.prizeDrawCreate(ps, uint64(block.timestamp + 1 days), uint64(block.timestamp + 2 days), uint64(block.timestamp + 9 days));
        grant(aliceId, 10);
        grant(bobId, 10);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotEntering.selector, id, uint64(block.timestamp + 1 days), uint64(block.timestamp + 2 days)));
        pd.prizeDrawEnter(id, 1);
        vm.warp(block.timestamp + 1 days);
        uint256 before = points(aliceId);
        vm.expectEmit(true, true, false, true, diamond);
        emit PrizeDrawEntered(id, aliceId, 3, 0);
        enter(alice, id, 3);
        assertGt(points(aliceId), before, "entering earns Send Power");
        enter(alice, id, 2); // extends her own entry
        enter(bob, id, 4);
        enter(alice, id, 1);
        assertEq(pv.prizeDrawTicketsOf(aliceId).balance, 4);
        assertEq(pv.prizeDrawTicketsOf(aliceId).entered, 6);
        assertEq(pv.prizeDrawEnteredBy(id, aliceId), 6);
        PrizeDrawView memory v = pv.prizeDrawGet(id);
        assertEq(v.totalEntered, 10);
        assertEq(v.entrants, 2);
        (uint256[] memory accounts, uint256[] memory starts, uint256 total) = pv.prizeDrawEntries(id, 0, 10);
        assertEq(total, 3, "alice 0..4, bob 5..8, alice 9");
        assertEq(accounts[0], aliceId);
        assertEq(starts[1], 5);
        assertEq(accounts[2], aliceId);
        assertEq(starts[2], 9);
        vm.startPrank(alice);
        vm.expectRevert(PrizeDrawZeroTickets.selector);
        pd.prizeDrawEnter(id, 0);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotEnoughTickets.selector, aliceId, 4, 5));
        pd.prizeDrawEnter(id, 5);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNoSuchDraw.selector, 9));
        pd.prizeDrawEnter(9, 1);
        vm.stopPrank();
        vm.warp(block.timestamp + 1 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotEntering.selector, id, v.startsAt, v.endsAt));
        pd.prizeDrawEnter(id, 1);
    }

    function test_EnteringIsRelayableAndRefusedWhileReadOnly() public {
        uint256 id = standard();
        grant(aliceId, 5);
        t.seasonsTestSetRelayable(PrizeDrawFacet.prizeDrawEnter.selector, true);
        relay(aliceId, abi.encodeCall(PrizeDrawFacet.prizeDrawEnter, (id, 2)));
        assertEq(pv.prizeDrawEnteredBy(id, aliceId), 2);
        t.seasonsTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(block.timestamp + 1 days)));
        pd.prizeDrawEnter(id, 1);
    }

    // ------------------------------------------------------------------
    // the draw
    // ------------------------------------------------------------------

    function test_CommitThenSettleFromTheNextBlocksHash() public {
        uint256 id = standard();
        grant(aliceId, 1);
        enter(alice, id, 1);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotOver.selector, id, uint64(block.timestamp + 7 days)));
        pd.prizeDrawCommit(id);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadState.selector, id, LibPrizeDraw.DRAW_OPEN));
        pd.prizeDrawSettle(id);
        vm.warp(block.timestamp + 7 days);
        assertTrue(pv.prizeDrawGet(id).committable);
        vm.prank(stranger); // anyone
        pd.prizeDrawCommit(id);
        uint256 committed = block.number;
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadState.selector, id, LibPrizeDraw.DRAW_COMMITTED));
        pd.prizeDrawCommit(id);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawTooEarly.selector, id, committed + 2));
        pd.prizeDrawSettle(id);
        vm.roll(committed + 1);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawTooEarly.selector, id, committed + 2));
        pd.prizeDrawSettle(id);
        vm.roll(committed + 2);
        assertTrue(pv.prizeDrawGet(id).settleable);
        vm.prank(stranger);
        assertTrue(pd.prizeDrawSettle(id));
        PrizeDrawView memory v = pv.prizeDrawGet(id);
        assertEq(v.state, LibPrizeDraw.DRAW_SETTLED);
        assertEq(v.seed, blockhash(committed + 1));
        assertTrue(v.seed != bytes32(0));
        // one entrant wins everything
        assertEq(pv.prizeDrawWinsOf(id, aliceId).length, 6);
    }

    function test_ADrawNobodyEnteredCantCommit() public {
        uint256 id = standard();
        vm.warp(block.timestamp + 7 days);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNothingEntered.selector, id));
        pd.prizeDrawCommit(id);
    }

    function test_ASettleRearmsPast256Blocks() public {
        uint256 id = standard();
        grant(aliceId, 1);
        enter(alice, id, 1);
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        vm.roll(block.number + 300);
        vm.expectEmit(true, false, false, true, diamond);
        emit PrizeDrawRearmed(id, uint64(block.number), 1);
        assertFalse(pd.prizeDrawSettle(id));
        assertEq(pv.prizeDrawGet(id).rearms, 1);
        assertEq(pv.prizeDrawGet(id).state, LibPrizeDraw.DRAW_COMMITTED);
        vm.roll(block.number + 2);
        assertTrue(pd.prizeDrawSettle(id));
    }

    /// @dev S4: before the fix anyone re-armed a lapsed draw, so an entrant who saw the missed roll (or the
    ///      keeper miss it) re-rolled it at will. Now only the game's operator or the owner re-arms one.
    function test_S4_OnlyTheOperatorOrOwnerReArmsALapsedDraw() public {
        uint256 id = standard();
        grant(aliceId, 1);
        enter(alice, id, 1);
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        vm.roll(block.number + 300);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawLapsed.selector, id));
        pd.prizeDrawSettle(id);
        vm.prank(operator);
        assertFalse(pd.prizeDrawSettle(id), "the keeper re-arms it");
        assertEq(pv.prizeDrawGet(id).rearms, 1);
        vm.roll(block.number + 2);
        vm.prank(alice); // a seed that is there: anyone settles
        assertTrue(pd.prizeDrawSettle(id));
    }

    // ------------------------------------------------------------------
    // the committed-secret roll (the audit of 2026-12-08: a lapsed draw could be rolled again)
    // ------------------------------------------------------------------

    bytes32 internal constant SECRET = keccak256("the keeper's secret");

    /// @dev A draw of hats and SEND only (the standard one takes the one buddy, so it is made once a test).
    function plainDraw() internal returns (uint256 id) {
        PrizeDrawPrize[] memory ps = new PrizeDrawPrize[](2);
        ps[0] = line(hat, 1, 3);
        ps[1] = line(LibLedger.SEND, 1_000 ether, 2);
        id = pa.prizeDrawCreate(ps, 0, uint64(block.timestamp + 7 days), uint64(block.timestamp + 37 days));
    }

    /// @dev A draw with one ticket in and the keeper's secret committed before the entries close.
    function secretDraw() internal returns (uint256 id) {
        id = plainDraw();
        grant(aliceId, 1);
        enter(alice, id, 1);
        vm.prank(operator);
        pd.prizeDrawCommitSecret(id, keccak256(abi.encode(id, SECRET)));
    }

    function test_TheKeeperCommitsADrawsSecretOnceBeforeItsEntriesClose() public {
        uint256 id = standard();
        bytes32 c = keccak256(abi.encode(id, SECRET));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotKeeper.selector, alice));
        pd.prizeDrawCommitSecret(id, c);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawSecretFixed.selector, id));
        pd.prizeDrawCommitSecret(id, bytes32(0));
        vm.expectEmit(true, true, true, true, diamond);
        emit PrizeDrawSecretCommitted(id, c);
        vm.prank(operator);
        pd.prizeDrawCommitSecret(id, c);
        (bytes32 commitment, bytes32 anchor, uint64 revealBy) = pv.prizeDrawSecretOf(id);
        assertEq(commitment, c);
        assertEq(anchor, bytes32(0));
        assertEq(revealBy, uint64(block.timestamp + 7 days + 3 days));
        // never changed, by the owner either
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawSecretFixed.selector, id));
        pd.prizeDrawCommitSecret(id, keccak256("another"));
        // and not once the entries have closed
        uint256 late = plainDraw();
        vm.warp(block.timestamp + 7 days);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotEntering.selector, late, uint64(block.timestamp - 7 days), uint64(block.timestamp)));
        pd.prizeDrawCommitSecret(late, c);
    }

    function test_ASecretDrawRollsFromTheSecretAndTheBlockHashTogether() public {
        uint256 id = secretDraw();
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        uint256 committed = block.number;
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawTooEarly.selector, id, committed + 2));
        pd.prizeDrawReveal(id, SECRET);
        vm.roll(committed + 2);
        bytes32 hash = blockhash(committed + 1);
        // anyone keeps the block hash; nobody settles the draw without the secret
        vm.expectEmit(true, true, true, true, diamond);
        emit PrizeDrawAnchored(id, hash);
        vm.prank(stranger);
        assertFalse(pd.prizeDrawSettle(id));
        (, bytes32 anchor, uint64 revealBy) = pv.prizeDrawSecretOf(id);
        assertEq(anchor, hash);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNeedsSecret.selector, id, revealBy));
        pd.prizeDrawSettle(id);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadSecret.selector, id));
        pd.prizeDrawReveal(id, keccak256("a guess"));
        // the secret comes late, long after the block hash can be read: the roll is the one it always was
        vm.roll(committed + 5_000);
        vm.expectEmit(true, true, true, true, diamond);
        emit PrizeDrawRevealed(id, SECRET, hash);
        vm.prank(stranger); // anyone who holds it
        pd.prizeDrawReveal(id, SECRET);
        PrizeDrawView memory v = pv.prizeDrawGet(id);
        assertEq(v.state, LibPrizeDraw.DRAW_SETTLED);
        assertEq(v.seed, keccak256(abi.encode(SECRET, hash, id)));
        assertEq(v.rearms, 0);
        assertEq(pv.prizeDrawWinsOf(id, aliceId).length, 5);
        // a draw with no secret has nothing to reveal
        uint256 plain = plainDraw();
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadState.selector, plain, LibPrizeDraw.DRAW_OPEN));
        pd.prizeDrawReveal(plain, SECRET);
    }

    /// @dev The finding's attack: the keeper sees the roll, lets the 256 blocks pass and re-arms for a new seed.
    ///      With a committed secret a lapsed draw is never re-armed, and its roll does not depend on when (or
    ///      after how many tries) the secret comes.
    function test_ALapsedSecretDrawIsNeverRolledAgain() public {
        uint256 id = secretDraw();
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        uint256 committed = block.number;
        (,, uint64 revealBy) = pv.prizeDrawSecretOf(id);
        // nobody keeps the block hash; the keeper tries to re-arm, as it could before
        vm.roll(committed + 300);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNeedsSecret.selector, id, revealBy));
        pd.prizeDrawSettle(id);
        vm.roll(committed + 900);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNeedsSecret.selector, id, revealBy)); // the owner neither
        pd.prizeDrawSettle(id);
        assertEq(pv.prizeDrawGet(id).rearms, 0);
        assertEq(pv.prizeDrawGet(id).commitBlock, committed);
        // whenever the secret comes, the seed is the secret's alone: one result, fixed before the entries closed
        vm.roll(committed + 12_345);
        vm.prank(operator);
        pd.prizeDrawReveal(id, SECRET);
        assertEq(pv.prizeDrawGet(id).seed, keccak256(abi.encode(SECRET, bytes32(0), id)));
        assertEq(pv.prizeDrawGet(id).state, LibPrizeDraw.DRAW_SETTLED);
    }

    function test_ASecretThatNeverComesDoesNotTrapTheDraw() public {
        // 1. the block hash was kept: from revealBy anyone settles with it
        uint256 id = secretDraw();
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        vm.roll(block.number + 2);
        bytes32 hash = blockhash(block.number - 1);
        assertFalse(pd.prizeDrawSettle(id));
        vm.warp(block.timestamp + 3 days);
        vm.roll(block.number + 5_000);
        vm.prank(stranger);
        assertTrue(pd.prizeDrawSettle(id));
        assertEq(pv.prizeDrawGet(id).seed, hash);

        // 2. nobody kept it: from revealBy it is a draw without a secret (the keeper re-arms, anyone settles) ...
        uint256 lost = secretDraw();
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(lost);
        vm.roll(block.number + 300);
        vm.warp(block.timestamp + 3 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawLapsed.selector, lost));
        pd.prizeDrawSettle(lost);
        vm.prank(operator);
        assertFalse(pd.prizeDrawSettle(lost));
        assertEq(pv.prizeDrawGet(lost).rearms, 1);
        vm.roll(block.number + 2);
        // ... and a secret that comes after a re-arm never reads the fresh block: still the secret's own seed
        uint256 snap = vm.snapshotState();
        pd.prizeDrawReveal(lost, SECRET);
        assertEq(pv.prizeDrawGet(lost).seed, keccak256(abi.encode(SECRET, bytes32(0), lost)));
        vm.revertToState(snap);
        vm.prank(alice);
        assertTrue(pd.prizeDrawSettle(lost));
        assertEq(pv.prizeDrawGet(lost).seed, blockhash(block.number - 1));
    }

    function test_WinnersAreTheSeedsTickets() public {
        uint256 id = standard();
        played(id);
        bytes32 seed = pv.prizeDrawGet(id).seed;
        uint256 aliceWins;
        for (uint256 p; p < 3; ++p) {
            uint256 units = pv.prizeDrawPrizes(id)[p].units;
            for (uint256 u; u < units; ++u) {
                uint256 w = uint256(keccak256(abi.encode(seed, keccak256(abi.encode(id, p, u))))) % 60;
                assertEq(w, LibRandom.fromSeed(seed, keccak256(abi.encode(id, p, u)), 60));
                uint256 expect = w < 10 ? aliceId : w < 30 ? bobId : carolId;
                (uint256 ticket, uint256 account, bool claimed) = pv.prizeDrawWinnerOf(id, p, u);
                assertEq(ticket, w);
                assertEq(account, expect);
                assertFalse(claimed);
                if (expect == aliceId) ++aliceWins;
            }
        }
        assertEq(pv.prizeDrawWinsOf(id, aliceId).length, aliceWins);
        (, uint256 none,) = pv.prizeDrawWinnerOf(id, 3, 0);
        assertEq(none, 0, "no such line");
    }

    // ------------------------------------------------------------------
    // claims
    // ------------------------------------------------------------------

    function _claimAll(uint256 id, uint256 account, address wallet) internal returns (uint256 n) {
        PrizeDrawWin[] memory wins = pv.prizeDrawWinsOf(id, account);
        n = wins.length;
        if (n == 0) return 0;
        uint256[] memory ps = new uint256[](n);
        uint256[] memory us = new uint256[](n);
        for (uint256 i; i < n; ++i) (ps[i], us[i]) = (wins[i].prize, wins[i].unit);
        vm.prank(wallet);
        pd.prizeDrawClaim(id, ps, us, wallet);
    }

    function test_WinnersClaimToTheirOwnWallets() public {
        uint256 id = standard();
        played(id);
        uint256 total = _claimAll(id, aliceId, alice) + _claimAll(id, bobId, bob) + _claimAll(id, carolId, carol);
        assertEq(total, 6);
        assertEq(bal(alice, hat) + bal(bob, hat) + bal(carol, hat), 3);
        assertEq(bal(alice, LibLedger.SEND) + bal(bob, LibLedger.SEND) + bal(carol, LibLedger.SEND), 2_000 ether);
        assertEq(bal(esc, hat), 0);
        assertBooks(hat);
        assertBooks(LibLedger.SEND);
        address buddyTo = ledger.ledgerOwnerOf(buddy);
        assertTrue(buddyTo == alice || buddyTo == bob || buddyTo == carol);
        PrizeDrawWin[] memory wins = pv.prizeDrawWinsOf(id, carolId);
        if (wins.length != 0) {
            assertTrue(wins[0].claimed);
            uint256[] memory ps = new uint256[](1);
            uint256[] memory us = new uint256[](1);
            (ps[0], us[0]) = (wins[0].prize, wins[0].unit);
            vm.prank(carol);
            vm.expectRevert(abi.encodeWithSelector(PrizeDrawAlreadyClaimed.selector, ps[0], us[0]));
            pd.prizeDrawClaim(id, ps, us, carol);
        }
    }

    function test_ClaimRefusals() public {
        uint256 id = standard();
        uint256[] memory ps = new uint256[](1);
        uint256[] memory us = new uint256[](1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadState.selector, id, LibPrizeDraw.DRAW_OPEN));
        pd.prizeDrawClaim(id, ps, us, alice);
        played(id);
        // find a unit carol won and one she didn't
        (uint256 wp, uint256 wu, uint256 lp, uint256 lu) = (99, 0, 99, 0);
        for (uint256 p; p < 3; ++p) {
            for (uint256 u; u < pv.prizeDrawPrizes(id)[p].units; ++u) {
                if (winner(id, p, u) == carolId) (wp, wu) = (p, u);
                else (lp, lu) = (p, u);
            }
        }
        if (lp != 99) {
            (ps[0], us[0]) = (lp, lu);
            uint256 lw = winner(id, lp, lu);
            vm.prank(carol);
            vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotWinner.selector, lp, lu, lw));
            pd.prizeDrawClaim(id, ps, us, carol);
        }
        (ps[0], us[0]) = (3, 0);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadPrize.selector, 3, 0));
        pd.prizeDrawClaim(id, ps, us, carol);
        (ps[0], us[0]) = (0, 3);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadPrize.selector, 0, 3));
        pd.prizeDrawClaim(id, ps, us, carol);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotYourWallet.selector, alice));
        pd.prizeDrawClaim(id, ps, us, alice);
        vm.prank(carol);
        vm.expectRevert(PrizeDrawLengthMismatch.selector);
        pd.prizeDrawClaim(id, ps, new uint256[](2), carol);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBatchTooLarge.selector, 0, 50));
        pd.prizeDrawClaim(id, new uint256[](0), new uint256[](0), carol);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBatchTooLarge.selector, 51, 50));
        pd.prizeDrawClaim(id, new uint256[](51), new uint256[](51), carol);
        // after claims close
        if (wp != 99) {
            vm.warp(block.timestamp + 31 days);
            (ps[0], us[0]) = (wp, wu);
            uint64 closed = pv.prizeDrawGet(id).claimsCloseAt;
            vm.prank(carol);
            vm.expectRevert(abi.encodeWithSelector(PrizeDrawClaimsClosed.selector, id, closed));
            pd.prizeDrawClaim(id, ps, us, carol);
        }
    }

    function test_AnItemPrizeMayBeRelayedButSendNeedsTheWinnersWallet() public {
        uint256 id = standard();
        grant(aliceId, 1);
        enter(alice, id, 1); // alice alone wins everything
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        vm.roll(block.number + 2);
        pd.prizeDrawSettle(id);
        t.seasonsTestSetRelayable(PrizeDrawFacet.prizeDrawClaim.selector, true);
        uint256[] memory ps = new uint256[](1);
        uint256[] memory us = new uint256[](1);
        relay(aliceId, abi.encodeCall(PrizeDrawFacet.prizeDrawClaim, (id, ps, us, alice2)));
        assertEq(bal(alice2, hat), 1, "to her second wallet");
        ps[0] = 1;
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawWalletOnly.selector, 1));
        t.seasonsTestRelay(aliceId, abi.encodeCall(PrizeDrawFacet.prizeDrawClaim, (id, ps, us, alice)));
        vm.prank(alice);
        pd.prizeDrawClaim(id, ps, us, alice);
        assertEq(bal(alice, LibLedger.SEND), 1_000 ether);
    }

    function test_ALateSettleStillLeavesAWeekToClaim() public {
        uint256 id = standard();
        grant(aliceId, 1);
        enter(alice, id, 1);
        vm.warp(block.timestamp + 36 days); // a day before the deadline
        pd.prizeDrawCommit(id);
        vm.roll(block.number + 2);
        pd.prizeDrawSettle(id);
        assertEq(pv.prizeDrawGet(id).claimsCloseAt, block.timestamp + 7 days);
        vm.warp(block.timestamp + 6 days);
        assertEq(_claimAll(id, aliceId, alice), 6);
    }

    // ------------------------------------------------------------------
    // take-backs
    // ------------------------------------------------------------------

    function test_ADrawNobodyEnteredGoesBackToTheOwner() public {
        uint256 id = standard();
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotReclaimable.selector, id));
        pa.prizeDrawReclaim(id);
        vm.warp(block.timestamp + 7 days);
        assertTrue(pv.prizeDrawGet(id).reclaimable);
        uint256 sendBefore = bal(owner, LibLedger.SEND);
        assertEq(pa.prizeDrawReclaim(id), 6);
        assertEq(bal(owner, hat), 100);
        assertEq(bal(owner, LibLedger.SEND), sendBefore + 2_000 ether);
        assertEq(ledger.ledgerOwnerOf(buddy), owner);
        assertEq(pv.prizeDrawGet(id).state, LibPrizeDraw.DRAW_CLOSED);
        assertBooks(hat);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotReclaimable.selector, id));
        pa.prizeDrawReclaim(id);
    }

    function test_UnclaimedPrizesGoBackAfterClaimsClose() public {
        uint256 id = standard();
        played(id);
        uint256 claimed = _claimAll(id, aliceId, alice);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNotReclaimable.selector, id));
        pa.prizeDrawReclaim(id);
        vm.warp(pv.prizeDrawGet(id).claimsCloseAt);
        vm.prank(alice);
        vm.expectRevert();
        pa.prizeDrawReclaim(id);
        assertEq(pa.prizeDrawReclaim(id), 6 - claimed);
        assertEq(bal(esc, hat), 0);
        assertEq(bal(esc, LibLedger.SEND), 0);
        assertBooks(LibLedger.SEND);
        // the draw is closed: no claim after
        uint256[] memory ps = new uint256[](1);
        uint256[] memory us = new uint256[](1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawBadState.selector, id, LibPrizeDraw.DRAW_CLOSED));
        pd.prizeDrawClaim(id, ps, us, bob);
    }

    function test_SweepTakesOnlyWhatIsOutsideTheDraws() public {
        standard();
        vm.expectRevert(abi.encodeWithSelector(PrizeDrawNothingToSweep.selector, hat));
        pa.prizeDrawSweepStranded(hat);
        ledger.transfer(esc, hat, 2);
        assertEq(pa.prizeDrawSweepStranded(hat), 2);
        assertEq(bal(treasury, hat), 2);
        assertEq(bal(esc, hat), 3);
        vm.prank(alice);
        vm.expectRevert();
        pa.prizeDrawSweepStranded(hat);
    }

    // ------------------------------------------------------------------
    // the pause
    // ------------------------------------------------------------------

    function test_ThePauseStopsEnteringEarningAndNewDrawsButNotTheExits() public {
        uint256 id = standard();
        grant(aliceId, 2);
        enter(alice, id, 1);
        admin.adminSetPaused(LibPrizeDraw.MODULE, true);
        bytes32 m = LibPrizeDraw.MODULE;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        pd.prizeDrawEnter(id, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        earn(aliceId, 1);
        PrizeDrawPrize[] memory ps = new PrizeDrawPrize[](1);
        ps[0] = line(hat, 1, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        pa.prizeDrawCreate(ps, 0, uint64(block.timestamp + 1 days), uint64(block.timestamp + 30 days));
        uint256[] memory a = new uint256[](1);
        uint256[] memory k = new uint256[](1);
        (a[0], k[0]) = (aliceId, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        pa.prizeDrawGrant(a, k, "x");
        // the exits
        vm.warp(block.timestamp + 7 days);
        pd.prizeDrawCommit(id);
        vm.roll(block.number + 2);
        pd.prizeDrawSettle(id);
        assertEq(_claimAll(id, aliceId, alice), 6);
    }
}
