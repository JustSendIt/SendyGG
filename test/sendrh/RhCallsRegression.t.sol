// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "../../contracts/sendrh/libraries/LibRhCalls.sol";
import {RhTokenNotListed} from "../../contracts/sendrh/libraries/LibRhTokens.sol";
import {RhCallsFixture, RhCallsMockSquadsFacet} from "./RhCallsFixture.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";
import {MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";

/**
 * @dev Regressions for the reviews of rhCalls (2026-10-28): the security
 *      review's self-owned pool (#1) and one-wei funding (#4), and the
 *      fidelity review's holdings (#2), rug charge (#6) and paused squad
 *      rung (#14). Each test is the reviewer's proof turned round: it asserts
 *      the fixed behaviour.
 */
contract RhCallsRegressionTest is RhCallsFixture {
    uint256 internal constant BAG = 10_000 ether; // 0.01 WETH at 1e-6 WETH a MEME: above the crew minimum

    function setUp() public {
        setUpCalls();
        _warmUp(pair); // an hour of history, as any keeper would have
    }

    function _open(string memory name) internal returns (address w, uint256 id) {
        w = makeAddr(name);
        id = acct.rhCallsTestOpen(w);
    }

    /// @dev What `held` MEME is worth in wei of WETH at the pair's newest observed average.
    function _value(uint256 held) internal view returns (uint256) {
        return (held * views.rhPairInfo(address(pair)).latest.average) >> 112;
    }

    /// @dev Five intervals: the entry closes, the price doubles three times, two more hold it.
    function _runUp() internal {
        _tick();
        for (uint256 i; i < 3; ++i) {
            _scale(2, 1);
            _tick();
        }
        _ticks(2);
    }

    // ------------------------------------------------------------------
    // security #1: a self-owned pool (proof: ReviewSecCalls F1)
    // ------------------------------------------------------------------

    /// @dev The attacker's own token and pool: the call is refused before any Send Power can be minted,
    ///      and a token taken off the list refuses new Sent Its too.
    function test_ASelfOwnedPoolsTokenIsNotCallable() public {
        (TestMemeToken own, MockV2Pair ownPair) = _newToken("OWN");
        acct.rhCallsTestList(address(own), false); // deployed by anyone, listed by nobody
        _warmUp(ownPair);
        address[3] memory sybils = [alice, bob, carol];
        for (uint256 i; i < 3; ++i) {
            vm.prank(sybils[i]);
            vm.expectRevert(abi.encodeWithSelector(RhTokenNotListed.selector, address(own)));
            calls.rhCall(address(own), address(ownPair), NOTE, NOTE_LEN, 0, true);
        }
        assertEq(views.rhCallCount(), 0, "no call, so no ladder and no hold to farm");

        // listed by a curator, then taken off: what exists stays, no new Sent It
        acct.rhCallsTestList(address(own), true);
        uint256 id = _call(alice, address(own), address(ownPair));
        acct.rhCallsTestList(address(own), false);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RhTokenNotListed.selector, address(own)));
        hops.rhHop(id);
        assertEq(views.rhCallInfo(id).account, aliceId, "the call itself stays");
    }

    // ------------------------------------------------------------------
    // security #4 / fidelity #2: holdings read at the settle (proof: ReviewSecCalls F4)
    // ------------------------------------------------------------------

    /// @dev The same wei passed from wallet to wallet funds no Sender: each holds dust worth less than the
    ///      funded minimum, so nobody earns hop_on, the hold bonus or a crew seat.
    function test_OneWeiPassedAroundFundsNobody() public {
        uint256 a = _call(alice);
        address[5] memory w;
        uint256[5] memory ids;
        for (uint256 i; i < 5; ++i) (w[i], ids[i]) = _open(string(abi.encodePacked("sybil", vm.toString(i))));
        meme.transfer(w[0], 1);
        for (uint256 i; i < 5; ++i) {
            vm.prank(w[i]);
            hops.rhHop(a);
            vm.prank(w[i]);
            meme.transfer(i + 1 < 5 ? w[i + 1] : address(0xdead), 1); // pass it on
            RhHopView memory h = views.rhHopInfo(a, ids[i]);
            assertTrue(h.paying);
            assertFalse(h.funded, "a borrowed wei is no position");
            assertFalse(h.crew);
        }
        _runUp();
        _ticks(35);
        for (uint256 i; i < 5; ++i) {
            hops.rhSettleHop(a, ids[i]);
            assertEq(_points(ids[i]), 0, "no hop_on, no hold for a position of nothing");
            assertFalse(views.rhHopInfo(a, ids[i]).funded);
        }
        settle.rhSettleCall(a);
        uint256 holdX = views.rhCallInfo(a).holdX;
        uint256 paid = views.rhCallInfo(a).holdPaid;
        assertLe(paid, refOwed(holdX, 100), "the caller's crew stayed empty: 1x");
        assertGt(paid + 20, refOwed(holdX, 100));
    }

    /// @dev A bag handed on after the Sent It funds whoever holds it when the settle reads it: the seller's
    ///      intervals pass unpaid and its crew seat goes; the buyer is funded from then on, credited only the
    ///      newest interval (the site's next refresh credits at most half an hour of a gap).
    function test_ABagPassedOnFundsOnlyItsHolderAtTheSettle() public {
        uint256 a = _call(alice);
        (address seller, uint256 sellerId) = _open("seller");
        (address buyer, uint256 buyerId) = _open("buyer");
        (address keeper, uint256 keeperId) = _open("keeper");
        meme.transfer(seller, BAG);
        meme.transfer(keeper, BAG);
        vm.prank(seller);
        hops.rhHop(a);
        vm.prank(buyer);
        hops.rhHop(a);
        vm.prank(keeper);
        hops.rhHop(a);
        assertTrue(views.rhHopInfo(a, sellerId).funded && views.rhHopInfo(a, sellerId).crew);
        assertFalse(views.rhHopInfo(a, buyerId).funded);
        assertEq(_points(sellerId), 30, "hop_on for a real position");
        assertEq(_points(buyerId), 0);

        vm.prank(seller);
        meme.transfer(buyer, BAG);
        _runUp();

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopFunded(a, sellerId, false, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCrewSeat(a, sellerId, false, 0);
        hops.rhSettleHop(a, sellerId);
        assertEq(_points(sellerId), 30, "the seller's intervals pass unpaid");
        assertFalse(views.rhHopInfo(a, sellerId).crew);

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhHopFunded(a, buyerId, true, _value(BAG));
        hops.rhSettleHop(a, buyerId);
        hops.rhSettleHop(a, keeperId);
        RhHopView memory b = views.rhHopInfo(a, buyerId);
        RhHopView memory k = views.rhHopInfo(a, keeperId);
        assertTrue(b.funded && b.crew, "the buyer is funded and takes the free seat");
        assertEq(b.pendingSteps, 0);
        assertGt(b.holdX, 0, "the newest interval is credited");
        assertLt(b.holdX, k.holdX, "but not the intervals before its settle saw it holding");
        // from here on the buyer earns as anyone who holds
        _ticks(8);
        uint256 before = views.rhHopInfo(a, buyerId).holdX;
        hops.rhSettleHop(a, buyerId);
        assertGt(views.rhHopInfo(a, buyerId).holdX, before);
    }

    /// @dev Fidelity #2: a Sent It made before buying earns once the Sender holds.
    function test_ASentItBeforeBuyingEarnsOnceTheSenderHolds() public {
        uint256 a = _call(alice);
        vm.prank(carol);
        hops.rhHop(a);
        assertFalse(views.rhHopInfo(a, carolId).funded);
        _runUp();
        hops.rhSettleHop(a, carolId);
        assertEq(views.rhHopInfo(a, carolId).holdPaid, 0, "nothing while it holds nothing");
        meme.transfer(carol, BAG);
        _ticks(12);
        hops.rhSettleHop(a, carolId);
        RhHopView memory h = views.rhHopInfo(a, carolId);
        assertTrue(h.funded && h.crew);
        _ticks(24);
        hops.rhSettleHop(a, carolId);
        h = views.rhHopInfo(a, carolId);
        assertGt(h.holdPaid, 0, "it earns the hold bonus now");
        assertEq(_points(carolId), h.holdPaid, "but never hop_on, which the site pays only at the Sent It");
    }

    /// @dev The 32 crew seats refill: a seat holder who sold gives the seat up at the caller's settle, and a
    ///      Sender who qualifies takes it at its own settle.
    function test_TheThirtyTwoCrewSeatsRefillFromSendersWhoQualify() public {
        uint256 a = _call(alice);
        uint256[33] memory ids;
        address[33] memory w;
        for (uint256 i; i < 33; ++i) {
            (w[i], ids[i]) = _open(string(abi.encodePacked("crew", vm.toString(i))));
            meme.transfer(w[i], BAG);
            vm.prank(w[i]);
            hops.rhHop(a);
        }
        for (uint256 i; i < 32; ++i) assertTrue(views.rhHopInfo(a, ids[i]).crew);
        assertFalse(views.rhHopInfo(a, ids[32]).crew, "32 seats, all taken");
        assertTrue(views.rhHopInfo(a, ids[32]).funded, "but funded all the same");

        vm.prank(w[0]);
        meme.transfer(address(0xdead), BAG); // seat 0 sells
        _runUp();
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCrewSeat(a, ids[0], false, 0);
        settle.rhSettleCall(a);
        assertFalse(views.rhHopInfo(a, ids[0]).crew, "re-read at the caller's settle: the seat is free");

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCrewSeat(a, ids[32], true, _value(BAG));
        hops.rhSettleHop(a, ids[32]);
        assertTrue(views.rhHopInfo(a, ids[32]).crew, "the Sender who waited takes it");
    }

    /// @dev The minimums are the owner's, in wei of WETH (the defaults restate $1 and the site's $20).
    function test_TheHoldFloorsAreTheOwners() public {
        RhCallsConfigView memory c = views.rhCallsConfig();
        assertEq(c.fundMin, 0.00037 ether);
        assertEq(c.crewMin, 0.0074 ether);
        vm.prank(alice);
        vm.expectRevert();
        settle.rhCallsSetHoldFloors(1, 2);
        vm.expectRevert(RhCallsBadHoldFloors.selector);
        settle.rhCallsSetHoldFloors(0, 1);
        vm.expectRevert(RhCallsBadHoldFloors.selector);
        settle.rhCallsSetHoldFloors(2, 1);
        settle.rhCallsSetHoldFloors(1, 1);
        // now a single wei funds and seats
        uint256 a = _call(alice);
        meme.transfer(carol, 1 ether);
        vm.prank(carol);
        hops.rhHop(a);
        assertTrue(views.rhHopInfo(a, carolId).funded && views.rhHopInfo(a, carolId).crew);
    }

    // ------------------------------------------------------------------
    // fidelity #6: a rug is charged before the next call, not only at a settle
    // ------------------------------------------------------------------

    function test_ARugIsChargedAtTheNextCallWithoutASettle() public {
        (TestMemeToken t2, MockV2Pair p2) = _newToken("RUG");
        _warmUp(p2);
        uint256 id = _call(alice, address(t2), address(p2));
        _tick(p2);
        p2.removeLiquidity(p2.balanceOf(address(this)), address(this)); // the liquidity is pulled
        _tick(p2);
        assertGt(views.rhPairInfo(address(p2)).lastRugAt, views.rhCallInfo(id).createdAt);
        assertTrue(views.rhCallInfo(id).rugged, "the view reads the pair's rug, settled or not");
        assertEq(views.rhCallAllowance(aliceId).earned, 5, "not charged yet");

        vm.expectEmit(true, true, true, true, diamond);
        emit IRhCallsEvents.RhCallRugged(id, aliceId, 3);
        _call(alice); // the next call judges the allowance, the rug first
        assertEq(views.rhCallAllowance(aliceId).earned, 3);
        settle.rhSettleCall(id);
        assertEq(views.rhCallAllowance(aliceId).earned, 3, "and only once");
    }

    // ------------------------------------------------------------------
    // fidelity #14: a squad call's rung is never skipped while rhCommunity is paused
    // ------------------------------------------------------------------

    function test_ASquadRungWaitsWhileTheCommunityModuleIsPaused() public {
        cutSquads();
        RhCallsMockSquadsFacet sq = RhCallsMockSquadsFacet(diamond);
        sq.rhCallsTestSetMember(7, aliceId, true);
        vm.prank(alice);
        uint256 id = calls.rhCall(address(meme), address(pair), NOTE, NOTE_LEN, 7, true);
        admin.adminSetPaused(LibRhCalls.SQUADS_MODULE, true);
        _runUp();
        settle.rhSettleCall(id);
        assertEq(views.rhCallInfo(id).awardedX, 0, "no rung passes while its credit would pay 0");
        assertEq(views.rhCallInfo(id).ladderPaid, 0);

        admin.adminSetPaused(LibRhCalls.SQUADS_MODULE, false);
        _ticks(2);
        settle.rhSettleCall(id);
        RhCallView memory v = views.rhCallInfo(id);
        assertEq(v.awardedX, 7, "every rung up to the sustained 8x price pays once the module is back");
        assertGt(v.ladderPaid, 0);
    }
}
