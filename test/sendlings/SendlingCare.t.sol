// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./SendlingFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";

/// @dev Life with a Sendling: pats and Friendship, the pat streak's Prize Tickets, skill points and respecs, XP
///      from Send Power, XP drops, the level formula's edges, names and the active Sendling.
contract SendlingCareTest is SendlingFixture {
    uint256 internal a; // Alice's Sendling (adopted from her starter box)

    function setUp() public {
        setUpSendling();
        a = adopt(alice, 0);
        // XP from 0: the XP of the level a Sendling starts at is SendlingStats.t.sol's; the sums here count from none
        slt.slTestSetXp(a, 0);
    }

    // ------------------------------------------------------------------
    // Frenship from play (pats retired: contracts/sendlings/SENDLINGSTATS.md "Frenship")
    // ------------------------------------------------------------------

    /// @dev There is no pat: the call is refused with its reason, from a wallet or relayed.
    function test_PatIsRetired() public {
        vm.prank(alice);
        vm.expectRevert(SendlingPatRetired.selector);
        care.sendlingPat(a);
        vm.expectRevert(SendlingPatRetired.selector);
        relay(aliceId, abi.encodeCall(SendlingCareFacet.sendlingPat, (a)));
    }

    /// @dev A point a UTC day its player earns game XP: none without XP, one however much XP, the next day another.
    function test_PlayOncePerDayWithXp() public {
        uint256 day = block.timestamp / 1 days + 1;
        vm.warp(day * 1 days + 1 hours);
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayNoXpToday.selector, a, aliceId));
        play_.sendlingPlayCredit(a);
        slt.slTestPlayed(aliceId, 5);
        vm.expectEmit(diamond);
        emit ISendlingPlayEvents.SendlingPlayed(a, aliceId, 1);
        vm.prank(stranger); // anyone may send it (the game server's keeper does)
        assertEq(play_.sendlingPlayCredit(a), 1);
        slt.slTestPlayed(aliceId, 50); // more XP the same day
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayedToday.selector, a, (day + 1) * 1 days));
        play_.sendlingPlayCredit(a);
        vm.warp((day + 1) * 1 days + 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayNoXpToday.selector, a, aliceId)); // yesterday's XP is not today's
        play_.sendlingPlayCredit(a);
        assertEq(play(aliceId, a), 2, "the next day's play");
    }

    /// @dev Frenship starts at 0, keeps for a week after the last day of play, then falls a point a day, never below 0.
    function test_FrenshipKeepsAWeekThenFallsToZero() public {
        assertEq(slv.sendlingFriendshipOf(a), 0, "Frenship starts at 0");
        assertEq(play(aliceId, a), 1);
        vm.warp(block.timestamp + 7 days);
        assertEq(slv.sendlingFriendshipOf(a), 1, "a week's grace");
        vm.warp(block.timestamp + 1 days);
        assertEq(slv.sendlingFriendshipOf(a), 0, "then a point a full day");
        vm.warp(block.timestamp + 200 days);
        assertEq(slv.sendlingFriendshipOf(a), 0, "never below 0");
        assertEq(play(aliceId, a), 1);
    }

    /// @dev Only the Sendling its player plays as gets the point, and one Sendling a Send ID a day: switching the active
    ///      Sendling the same day credits nothing more. A renter's play counts for the rented Sendling it plays.
    function test_OnlyThePlayersActiveSendlingOncePerSendIdADay() public {
        uint256 b = adoptBought(alice, 1);
        slt.slTestPlayed(aliceId, 5);
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayNotActive.selector, b, aliceId));
        play_.sendlingPlayCredit(b); // a is her active one
        play_.sendlingPlayCredit(a);
        vm.prank(alice);
        care.sendlingSetActive(b);
        vm.expectPartialRevert(SendlingPlayedToday.selector);
        play_.sendlingPlayCredit(b); // her Send ID's point is in today
        (bool due, uint8 why) = play_.sendlingPlayDue(b);
        assertFalse(due);
        assertEq(why, 3);
        // a box gets nothing
        uint256 box = claim(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayNotActive.selector, box, 0));
        play_.sendlingPlayCredit(box);
        // rented out, the renter plays it as theirs (once it is the renter's active one)
        vm.warp(block.timestamp + 1 days);
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 3 days));
        relay(bobId, abi.encodeCall(SendlingCareFacet.sendlingSetActive, (a)));
        slt.slTestPlayed(aliceId, 5);
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayNoXpToday.selector, a, bobId)); // its player is Bob now: his XP counts
        play_.sendlingPlayCredit(a);
        assertEq(play(bobId, a), 2);
    }

    /// @dev A Frenship credit is bookkeeping, not play: it pays no Send Power to anyone.
    function test_PlayCreditPaysNoSendPower() public {
        slt.slTestPlayed(aliceId, 5);
        uint256 before = sp(aliceId);
        uint256 sb = sp(bobId);
        vm.prank(bob);
        play_.sendlingPlayCredit(a);
        assertEq(sp(aliceId), before);
        assertEq(sp(bobId), sb);
    }

    function test_StreakOfSevenDaysOfPlayEarnsAPrizeTicket() public {
        for (uint256 d; d < 7; ++d) {
            play(aliceId, a);
            if (d < 6) vm.warp(block.timestamp + 1 days);
        }
        (uint256 tickets, bytes32 reason) = prize.mockPrizeTickets(aliceId);
        assertEq(tickets, 1);
        assertEq(reason, LibSendling.STREAK_REASON);
        SendlingAccountView memory v = slv.sendlingAccount(aliceId);
        assertEq(v.streakDays, 7);
        assertEq(v.tickets, 1);
        // a missed day starts again
        vm.warp(block.timestamp + 2 days);
        play(aliceId, a);
        assertEq(slv.sendlingAccount(aliceId).streakDays, 1);
    }

    function test_AMissingOrBrokenPrizeDrawNeverStopsThePlay() public {
        prize.mockPrizeBreak(true);
        for (uint256 d; d < 7; ++d) {
            play(aliceId, a);
            vm.warp(block.timestamp + 1 days);
        }
        (uint256 tickets,) = prize.mockPrizeTickets(aliceId);
        assertEq(tickets, 0);
        assertEq(slv.sendlingAccount(aliceId).tickets, 0, "only delivered tickets count");
        assertEq(slv.sendlingAccount(aliceId).streakDays, 7);
    }

    function test_TheTicketCallNeedsItsGas() public {
        for (uint256 d; d < 6; ++d) {
            play(aliceId, a);
            vm.warp(block.timestamp + 1 days);
        }
        slt.slTestPlayed(aliceId, 5);
        vm.expectPartialRevert(SendlingNeedsGas.selector);
        play_.sendlingPlayCredit{gas: 300_000}(a);
    }

    // ------------------------------------------------------------------
    // skill points and respecs
    // ------------------------------------------------------------------

    /// @dev One point on `trait` that keeps it within 0..99 (+1, or −1 at the top).
    function _step(uint256 trait) internal view returns (int16[4] memory p) {
        p[trait] = slv.sendlingTraitsOf(a)[trait] < 99 ? int16(1) : int16(-1);
    }

    function test_SkillPointsComeFromLevels() public {
        (uint256 total,,) = slv.sendlingSkillPointsOf(a);
        assertEq(total, 0, "level 1: none");
        int16[4] memory s0 = _step(0);
        int16[4] memory s1 = _step(1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughPoints.selector, 1, 0));
        care.sendlingSpendPoints(a, s0);
        slt.slTestSetXp(a, 1_250); // level 6: two points
        int256[6] memory before = slv.sendlingTraitsOf(a);
        int16[4] memory p0 = _step(0);
        int16[4] memory p3 = _step(3);
        int16[4] memory spend = [p0[0], 0, 0, p3[3]];
        vm.prank(alice);
        care.sendlingSpendPoints(a, spend);
        int256[6] memory afterT = slv.sendlingTraitsOf(a);
        assertEq(afterT[0], before[0] + p0[0]);
        assertEq(afterT[3], before[3] + p3[3], "either direction costs a point");
        (uint256 t, uint256 spent, uint256 free) = slv.sendlingSkillPointsOf(a);
        assertEq(t, 2);
        assertEq(spent, 2);
        assertEq(free, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotEnoughPoints.selector, 1, 0));
        care.sendlingSpendPoints(a, s1);
        vm.prank(alice);
        vm.expectRevert(SendlingNoPoints.selector);
        care.sendlingSpendPoints(a, [int16(0), 0, 0, 0]);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        care.sendlingSpendPoints(a, s1);
    }

    /// @dev Bug: skill points were unbounded, so a trait could be pushed past 0..99. Every trait a spend moves ends
    ///      within 0..99, its base and tint pack included.
    function test_Fix_SkillPointsKeepTraitsInRange() public {
        // Energy 98 + Orange Soda's +1 = 99 (the top), Grit 1, Moxie 50, Brains 0
        slt.slTestSetLook(a, [uint8(98), 1, 50, 0, 10, 10], 0);
        slt.slTestSetXp(a, type(uint64).max); // level 99: 33 points
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingTraitOutOfRange.selector, 0, int256(100)));
        care.sendlingSpendPoints(a, [int16(1), 0, 0, 0]);
        vm.expectRevert(abi.encodeWithSelector(SendlingTraitOutOfRange.selector, 1, int256(-1)));
        care.sendlingSpendPoints(a, [int16(0), -2, 0, 0]);
        vm.expectRevert(abi.encodeWithSelector(SendlingTraitOutOfRange.selector, 3, int256(-1)));
        care.sendlingSpendPoints(a, [int16(0), 0, 0, -1]);
        // to the edges is fine
        care.sendlingSpendPoints(a, [int16(-1), -1, 20, 2]); // 24 of the 33 points
        vm.stopPrank();
        int256[6] memory t = slv.sendlingTraitsOf(a);
        assertEq(t[0], 98);
        assertEq(t[1], 0);
        assertEq(t[2], 70);
        assertEq(t[3], 2);
        // a pack that starts a trait below 0 (Mint Leaf on a Grit of 0, with the −1 spent above: −2) blocks moving
        // it further down, but not spends on the others
        slt.slTestSetLook(a, [uint8(50), 0, 50, 50, 10, 10], 5);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingTraitOutOfRange.selector, 1, int256(-3)));
        care.sendlingSpendPoints(a, [int16(0), -1, 0, 0]);
        vm.prank(alice);
        care.sendlingSpendPoints(a, [int16(1), 0, 0, 0]);
        assertEq(slv.sendlingTraitsOf(a)[0], 50);
    }

    /// @dev Bug: a respec recomputed traits from the current (owner-editable) collateral modifiers. It rebuilds from
    ///      the base rolled and the tint pack stored at adoption, whose effect is code.
    function test_Fix_RespecUsesTheTintAdoptedWith() public {
        SendlingInfo memory adopted = info(a);
        slt.slTestSetXp(a, 1_250);
        int16[4] memory spend = [_step(0)[0], _step(1)[1], 0, 0];
        vm.prank(alice);
        care.sendlingSpendPoints(a, spend);
        // the owner's levers in between (none of them reaches the tint packs or an adopted record)
        sladmin.sendlingSetConfig(1, 500);
        vm.expectRevert(abi.encodeWithSelector(SendlingBatchRollFixed.selector, 1)); // the starter's roll is fixed
        sladmin.sendlingBatchSet(1, 10, 0, 1, SL_RULE_TILT, false, 0);
        vm.prank(alice);
        care.sendlingRespec(a);
        SendlingInfo memory v = info(a);
        assertEq(v.tint, adopted.tint);
        int256[6] memory want = LibSendling.tinted(adopted.base, adopted.tint);
        for (uint256 i; i < 6; ++i) {
            assertEq(v.traits[i], want[i], "back to base + its own tint pack");
            assertEq(v.base[i], adopted.base[i]);
        }
    }

    function test_RespecFirstFreeThenPaidByTheWallet() public {
        slt.slTestSetXp(a, 1_250);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNothingToRespec.selector, a));
        care.sendlingRespec(a);
        int16[4] memory spend = [_step(0)[0], _step(2)[2], 0, 0];
        relay(aliceId, abi.encodeCall(SendlingCareFacet.sendlingSpendPoints, (a, spend)));
        relay(aliceId, abi.encodeCall(SendlingCareFacet.sendlingRespec, (a))); // the free one may be relayed
        SendlingInfo memory v = info(a);
        assertEq(v.spent, 0);
        assertEq(v.respecs, 1);
        assertEq(v.respecCost, 50_000e18);
        relay(aliceId, abi.encodeCall(SendlingCareFacet.sendlingSpendPoints, (a, spend)));
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector); // a paid one is the wallet's own
        relay(aliceId, abi.encodeCall(SendlingCareFacet.sendlingRespec, (a)));
        uint256 t0 = bal(treasury, LibLedger.SEND);
        uint256 w0 = bal(alice, LibLedger.SEND);
        vm.prank(alice2); // a wallet with no SEND can't pay it
        vm.expectRevert();
        care.sendlingRespec(a);
        vm.prank(alice);
        care.sendlingRespec(a);
        assertEq(bal(treasury, LibLedger.SEND) - t0, 50_000e18, "the fee goes to the treasury");
        assertEq(w0 - bal(alice, LibLedger.SEND), 50_000e18, "paid by the calling wallet");
        assertEq(info(a).respecs, 2);
    }

    function test_RespecFeeIsTheOwnersBoundedLever() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingSetConfig(0, 2_000);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingSetConfig(LibSendling.MAX_RESPEC_FEE + 1, 2_000);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingSetConfig(0, LibSendling.MAX_RIDE_BPS + 1);
        sladmin.sendlingSetConfig(0, 2_000); // a free respec from the second on
        slt.slTestSetXp(a, 1_250);
        int16[4] memory spend = _step(0);
        for (uint256 i; i < 3; ++i) {
            vm.prank(alice);
            care.sendlingSpendPoints(a, spend);
            vm.prank(alice);
            care.sendlingRespec(a);
        }
        assertEq(info(a).respecs, 3);
        assertEq(bal(treasury, LibLedger.SEND), 0);
    }

    // ------------------------------------------------------------------
    // XP from Send Power
    // ------------------------------------------------------------------

    function test_RideAlongPaysAFifthOfTheRidersSeasonXp() public {
        assertEq(slv.sendlingActiveOf(aliceId), a, "adopting made it her active Sendling");
        slt.slTestSeasonXp(aliceId, 10_000);
        SendlingRideView memory r = slv.sendlingRideAlongOf(a);
        assertEq(r.rider, aliceId);
        assertGe(r.gained, 10_000, "her season XP since the snapshot (her adoption's Send Power counts too)");
        assertEq(r.bonus, 0);
        assertEq(r.xp, r.gained * 2_000 / 10_000);
        // anyone may settle; nobody earns Send Power for it (the XP rule: settling is bookkeeping, not play)
        uint256 p = sp(bobId);
        vm.prank(bob);
        assertEq(care.sendlingSettleXp(a), r.xp);
        assertEq(sp(bobId), p, "a stranger's settle earns nothing");
        assertEq(info(a).xp, r.xp);
        assertEq(slv.sendlingRideAlongOf(a).gained, 0, "snapshotted again");
        slt.slTestSeasonXp(aliceId, 500);
        uint256 q = sp(aliceId);
        vm.prank(alice);
        assertEq(care.sendlingSettleXp(a), 100);
        assertEq(sp(aliceId), q, "game.sendling.settleXp is switched off: the rider's own settle earns nothing either");
    }

    function test_RideAlongWalksWholeSeasonsUpToEight() public {
        slt.slTestSeasonXp(aliceId, 1_000);
        vm.prank(stranger);
        care.sendlingSettleXp(a); // snapshot at season 1
        uint256 base = info(a).xp;
        for (uint256 k; k < 10; ++k) {
            vm.warp(block.timestamp + 90 days);
            slt.slTestSeasonXp(aliceId, 1_000); // seasons 2..11, 1,000 each
        }
        SendlingRideView memory r = slv.sendlingRideAlongOf(a);
        assertEq(r.gained, 7_000, "eight seasons walked: season 1's rest (0) and seasons 2 to 8 whole");
        vm.prank(stranger);
        care.sendlingSettleXp(a);
        assertEq(info(a).xp - base, 7_000 * 2_000 / 10_000);
        vm.prank(stranger);
        care.sendlingSettleXp(a); // the rest: seasons 9..11
        assertEq(info(a).xp - base, 10_000 * 2_000 / 10_000, "nothing lost, nothing counted twice");
        assertEq(slv.sendlingRideAlongOf(a).gained, 0);
    }

    function test_RideAlongStopsOnceTheAccountNoLongerHoldsIt() public {
        slt.slTestSeasonXp(aliceId, 1_000);
        vm.prank(alice);
        ledger.transfer(bob, a, 1);
        assertEq(slv.sendlingActiveOf(aliceId), 0);
        assertEq(slv.sendlingRideAlongOf(a).xp, 0, "the seller's XP no longer rides");
        vm.expectEmit(diamond);
        emit SendlingRideEnded(a, aliceId);
        assertEq(care.sendlingSettleXp(a), 0);
        assertEq(info(a).rider, 0, "the link is dropped");
        // the buyer picks it: his own season XP rides from now
        vm.prank(bob);
        care.sendlingSetActive(a);
        slt.slTestSeasonXp(aliceId, 9_999);
        slt.slTestSeasonXp(bobId, 2_000);
        assertEq(care.sendlingSettleXp(a), 400);
    }

    function test_ARentersRideCountsTheRentersSeasonXp() public {
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 2 days));
        assertEq(slv.sendlingActiveOf(aliceId), 0, "the holder does not play it while rented");
        vm.prank(bob);
        care.sendlingSetActive(a);
        assertEq(info(a).rider, bobId, "a new rider replaces the old");
        slt.slTestSeasonXp(aliceId, 5_000);
        slt.slTestSeasonXp(bobId, 1_000);
        assertEq(care.sendlingSettleXp(a), 200, "the renter's season XP");
        vm.warp(block.timestamp + 2 days);
        assertEq(slv.sendlingActiveOf(bobId), 0, "the rental ended");
        assertEq(slv.sendlingActiveOf(aliceId), 0, "and the holder picks it again to ride");
        vm.prank(alice);
        care.sendlingSetActive(a);
        assertEq(slv.sendlingActiveOf(aliceId), a);
    }

    function test_ChangingTheActiveSendlingSettlesTheOldOneFirst() public {
        uint256 b = adoptBought(alice, 2);
        slt.slTestSetXp(b, 0);
        slt.slTestSeasonXp(aliceId, 1_000);
        uint256 owed = slv.sendlingRideAlongOf(a).xp;
        vm.prank(alice);
        care.sendlingSetActive(b);
        assertEq(info(a).xp, owed, "paid on the way out");
        assertEq(slv.sendlingRideAlongOf(b).gained, 0, "a fresh snapshot");
        assertEq(slv.sendlingRideAlongOf(a).xp, 0);
        slt.slTestSeasonXp(aliceId, 1_000);
        assertEq(slv.sendlingRideAlongOf(b).xp, 200);
        vm.prank(alice);
        care.sendlingSetActive(0);
        assertEq(info(b).xp, 200);
        assertEq(slv.sendlingActiveOf(aliceId), 0);
    }

    function test_RideAlongRateIsTheOwnersBoundedLever() public {
        sladmin.sendlingSetConfig(50_000e18, 10_000);
        slt.slTestSeasonXp(aliceId, 1_000);
        SendlingRideView memory r = slv.sendlingRideAlongOf(a);
        assertEq(r.xp, r.gained, "all of it at 10,000");
        sladmin.sendlingSetConfig(50_000e18, 0);
        assertEq(slv.sendlingRideAlongOf(a).xp, 0, "none at 0");
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingSetConfig(50_000e18, 10_001);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingSetConfig(50_000e18, 2_000);
    }

    function test_SettleXpRefusesBoxesAndNobodyRides() public {
        uint256 box = claim(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        care.sendlingSettleXp(box);
        uint256 b = adoptBought(alice, 1); // alice rides a, not b
        assertEq(info(b).rider, 0);
        assertEq(care.sendlingSettleXp(b), 0);
    }

    // ------------------------------------------------------------------
    // XP drops
    // ------------------------------------------------------------------

    function _pair(bytes32 x, bytes32 y) internal pure returns (bytes32) {
        return x < y ? keccak256(abi.encodePacked(x, y)) : keccak256(abi.encodePacked(y, x));
    }

    function test_XpDropOncePerSendlingInsideTheBudget() public {
        uint256 b = adopt(bob, 0);
        slt.slTestSetXp(b, 0);
        bytes32 la = slr.sendlingXpDropLeaf(aliceId, a, 500);
        bytes32 lb = slr.sendlingXpDropLeaf(bobId, b, 300);
        bytes32 root = _pair(la, lb);
        uint256 drop = sladmin.sendlingXpDropCreate(root, 500, 700, uint64(block.timestamp + 7 days));
        bytes32[] memory pa = new bytes32[](1);
        pa[0] = lb;
        bytes32[] memory pb = new bytes32[](1);
        pb[0] = la;
        // anyone may send it; the XP goes to the Sendling the leaf names
        vm.prank(stranger);
        care.sendlingClaimXpDrop(drop, aliceId, a, 500, pa);
        assertEq(info(a).xp, 500);
        assertTrue(slr.sendlingXpDropClaimed(drop, a));
        vm.expectRevert(abi.encodeWithSelector(SendlingDropClaimed.selector, drop, a));
        care.sendlingClaimXpDrop(drop, aliceId, a, 500, pa);
        // the budget: 700 in all, 200 left for a leaf of 300
        vm.expectRevert(abi.encodeWithSelector(SendlingDropTooMuch.selector, 300, 500, 200));
        care.sendlingClaimXpDrop(drop, bobId, b, 300, pb);
        SendlingXpDropView memory v = slr.sendlingXpDrop(drop);
        assertEq(v.paid, 500);
        assertEq(v.claims, 1);
        assertTrue(v.open);
    }

    function test_XpDropRefusals() public {
        uint256 b = adopt(bob, 0);
        bytes32 la = slr.sendlingXpDropLeaf(aliceId, a, 500);
        bytes32 lb = slr.sendlingXpDropLeaf(bobId, b, 300);
        uint256 drop = sladmin.sendlingXpDropCreate(_pair(la, lb), 400, 10_000, uint64(block.timestamp + 7 days));
        bytes32[] memory pa = new bytes32[](1);
        pa[0] = lb;
        bytes32[] memory pb = new bytes32[](1);
        pb[0] = la;
        vm.expectRevert(abi.encodeWithSelector(SendlingDropTooMuch.selector, 500, 400, 10_000)); // over the leaf cap
        care.sendlingClaimXpDrop(drop, aliceId, a, 500, pa);
        vm.expectRevert(SendlingBadProof.selector); // another amount than the leaf's
        care.sendlingClaimXpDrop(drop, bobId, b, 299, pb);
        vm.expectRevert(SendlingBadProof.selector); // another Sendling than the leaf's
        care.sendlingClaimXpDrop(drop, bobId, a, 300, pb);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchDrop.selector, 9));
        care.sendlingClaimXpDrop(9, bobId, b, 300, pb);
        sladmin.sendlingXpDropClose(drop);
        vm.expectRevert(abi.encodeWithSelector(SendlingDropClosed.selector, drop));
        care.sendlingClaimXpDrop(drop, bobId, b, 300, pb);
        uint256 drop2 = sladmin.sendlingXpDropCreate(_pair(la, lb), 400, 10_000, uint64(block.timestamp + 1 days));
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(abi.encodeWithSelector(SendlingDropClosed.selector, drop2));
        care.sendlingClaimXpDrop(drop2, bobId, b, 300, pb);
        assertFalse(slr.sendlingXpDrop(drop2).open);
    }

    function test_XpDropCreateIsBoundedAndOwnerOnly() public {
        uint64 dl = uint64(block.timestamp + 1 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 1, 1, dl);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingXpDropCreate(0, 1, 1, dl);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 0, 1, dl);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), uint32(LibSendling.DROP_PER_CLAIM_MAX + 1), 1, dl);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 1, 0, dl);
        vm.expectRevert(SendlingBadConfig.selector);
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 1, uint64(LibSendling.DROP_BUDGET_MAX + 1), dl);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadUntil.selector, uint64(block.timestamp)));
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 1, 1, uint64(block.timestamp));
        uint64 far = uint64(block.timestamp + LibSendling.DROP_LIFE_MAX + 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadUntil.selector, far));
        sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 1, 1, far);
        uint256 d1 = sladmin.sendlingXpDropCreate(bytes32(uint256(1)), 1, 1, dl);
        uint256 d2 = sladmin.sendlingXpDropCreate(bytes32(uint256(2)), 1, 1, dl);
        assertEq(d2, d1 + 1, "never overwritten: a new id each");
        assertEq(slr.sendlingXpDrop(d1).root, bytes32(uint256(1)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingXpDropClose(d1);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoSuchDrop.selector, 0));
        sladmin.sendlingXpDropClose(0);
    }

    // ------------------------------------------------------------------
    // levels: every edge
    // ------------------------------------------------------------------

    function test_LevelTable() public view {
        assertEq(slr.sendlingLevelForXp(0), 1);
        assertEq(slr.sendlingLevelForXp(49), 1);
        assertEq(slr.sendlingLevelForXp(50), 2);
        assertEq(slr.sendlingLevelForXp(799), 4);
        assertEq(slr.sendlingLevelForXp(800), 5);
        assertEq(slr.sendlingLevelForXp(4_050), 10);
        assertEq(slr.sendlingLevelForXp(480_199), 98);
        assertEq(slr.sendlingLevelForXp(480_200), 99);
        assertEq(slr.sendlingXpForLevel(0), 0);
        assertEq(slr.sendlingXpForLevel(1), 0);
        assertEq(slr.sendlingXpForLevel(2), 50);
        assertEq(slr.sendlingXpForLevel(99), 480_200);
        assertEq(slr.sendlingXpForLevel(150), 480_200, "no level above 99");
    }

    /// @dev Bug: the level reached 100 at exactly 490,050 XP and fell back to 99 one XP later, and XP-to-next
    ///      underflowed above it (whole-wallet views reverted). Level is min(99, ...), 99 from 480,200 XP, and
    ///      XP-to-next saturates at 0.
    function test_Fix_LevelCapsAt99WithoutOverflow() public {
        assertEq(slr.sendlingLevelForXp(490_049), 99);
        assertEq(slr.sendlingLevelForXp(490_050), 99, "never 100");
        assertEq(slr.sendlingLevelForXp(490_051), 99);
        assertEq(slr.sendlingLevelForXp(type(uint64).max), 99);
        slt.slTestSetXp(a, 480_199);
        SendlingInfo memory v = info(a);
        assertEq(v.level, 98);
        assertEq(v.xpToNext, 1);
        assertEq(v.nextLevelXp, 480_200);
        slt.slTestSetXp(a, 480_200);
        v = info(a);
        assertEq(v.level, 99);
        assertEq(v.xpToNext, 0, "saturates");
        assertEq(v.nextLevelXp, 0);
        assertEq(v.skillPoints, 33);
        slt.slTestSetXp(a, type(uint64).max);
        v = info(a);
        assertEq(v.level, 99);
        assertEq(v.xpToNext, 0);
        (uint256 xp, uint256 lvl) = slv.sendlingLevelOf(a);
        assertEq(xp, type(uint64).max);
        assertEq(lvl, 99);
        // XP saturates instead of overflowing
        mod_.mockModGrantXp(a, 10);
        assertEq(info(a).xp, type(uint64).max);
    }

    function testFuzz_LevelEdges(uint8 level) public view {
        uint256 l = bound(level, 2, 99);
        uint256 start = slr.sendlingXpForLevel(l);
        assertEq(slr.sendlingLevelForXp(start), l, "a level starts exactly at 50(L-1)^2");
        assertEq(slr.sendlingLevelForXp(start - 1), l - 1, "and not one XP before");
    }

    function testFuzz_LevelIsMonotoneAndCapped(uint64 x, uint64 y) public view {
        (uint64 lo, uint64 hi) = x < y ? (x, y) : (y, x);
        assertLe(slr.sendlingLevelForXp(lo), slr.sendlingLevelForXp(hi));
        assertLe(slr.sendlingLevelForXp(hi), 99);
    }

    // ------------------------------------------------------------------
    // names
    // ------------------------------------------------------------------

    /// @dev Bug: the name-available view answered the opposite. Names are unique case-insensitively, the view tells the
    ///      truth, and renaming (and a Send-off, in SendlingFuel.t.sol) frees a name.
    function test_Fix_NamesUniqueAndAvailabilityTellsTheTruth() public {
        assertTrue(slr.sendlingNameAvailable("Rocket Pup"));
        vm.prank(alice);
        care.sendlingName(a, "Rocket Pup");
        assertEq(ledger.name(a), "Rocket Pup");
        assertEq(slr.sendlingIdOfName("rocket pup"), a);
        assertFalse(slr.sendlingNameAvailable("ROCKET PUP"), "taken, in any case");
        assertFalse(slr.sendlingNameAvailable("Rocket Pup"));
        uint256 b = adopt(bob, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameTaken.selector, "rOcKeT pUp"));
        care.sendlingName(b, "rOcKeT pUp");
        // its own Sendling may change the case
        vm.prank(alice);
        care.sendlingName(a, "ROCKET PUP");
        assertEq(ledger.name(a), "ROCKET PUP");
        // renaming frees the old name
        vm.prank(alice);
        care.sendlingName(a, "Moon Dog");
        assertTrue(slr.sendlingNameAvailable("rocket pup"));
        vm.prank(bob);
        care.sendlingName(b, "Rocket Pup");
        assertEq(slr.sendlingIdOfName("ROCKET PUP"), b);
    }

    function test_NameRules() public {
        string[] memory bad = new string[](10);
        bad[0] = "";
        bad[1] = "abcdefghijklmnopqrstuvwxyz"; // 26 bytes
        bad[2] = "a\x00b";
        bad[3] = "a\x1fb";
        bad[4] = "a\x7fb";
        bad[5] = 'say "hi"';
        bad[6] = "back\\slash";
        bad[7] = " lead";
        bad[8] = "trail ";
        bad[9] = " ";
        for (uint256 i; i < bad.length; ++i) {
            assertFalse(slr.sendlingNameAvailable(bad[i]), bad[i]);
            assertEq(slr.sendlingIdOfName(bad[i]), 0);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(SendlingBadName.selector, bad[i]));
            care.sendlingName(a, bad[i]);
        }
        vm.prank(alice);
        care.sendlingName(a, "abcdefghijklmnopqrstuvwxy"); // 25 bytes
        vm.prank(alice);
        care.sendlingName(a, "Senor Sprocket ~ #2!"); // every printable ASCII character but the quote and backslash
        assertEq(ledger.name(a), "Senor Sprocket ~ #2!");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadName.selector, unicode"Señor Sprocket"));
        care.sendlingName(a, unicode"Señor Sprocket"); // printable ASCII only (#31)
    }

    /// @dev S20: a name sits in the nameplate's line under the player's badge. Before the fix a Sendling could be
    ///      named "✓ sendrh.com #1", an at-sign handle, or carry bidi controls that reorder the rest of the line.
    function test_S20_ANameCantImitateTheBadgeAHandleOrReorderTheLine() public {
        string[] memory bad = new string[](12);
        bad[0] = unicode"✓ sendrh.com #1";
        bad[1] = unicode"Verified ✔";
        bad[2] = unicode"☑ Pup";
        bad[3] = unicode"✅ Pup";
        bad[4] = "@send";
        bad[5] = "SendRH fan";
        bad[6] = string(hex"507570e280ae6576696c"); // Pup U+202E evil
        bad[7] = string(hex"507570e281a678e281a9"); // Pup U+2066 x U+2069
        bad[8] = string(hex"507570e2808b78"); // U+200B
        bad[9] = string(hex"507570e2808f78"); // U+200F
        bad[10] = string(hex"efbbbf507570"); // U+FEFF Pup
        bad[11] = string(hex"507570d89c78"); // U+061C
        for (uint256 i; i < bad.length; ++i) {
            assertFalse(slr.sendlingNameAvailable(bad[i]), bad[i]);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(SendlingBadName.selector, bad[i]));
            care.sendlingName(a, bad[i]);
        }
        vm.prank(alice);
        care.sendlingName(a, "Pup @ the park"); // an at-sign inside is fine
    }

    /// @dev #31: the block list of round 1 missed every other invisible or look-alike character (a soft hyphen
    ///      before an at-sign handle or inside "sendrh", a fullwidth at-sign, a square-root check, tag characters, Hangul
    ///      fillers, variation selectors). Names are now an allow-list: printable ASCII only. R28: and no two spaces in
    ///      a row, since a nameplate shows a run of spaces as one ("Rocket  Pup" read as "Rocket Pup" under its own key).
    function test_31_NamesArePrintableAsciiOnly() public {
        string[] memory bad = new string[](15);
        bad[0] = string(hex"c2ad4073656e64"); // U+00AD then "@send"
        bad[1] = string(hex"e2889a2073656e64c2ad72682e636f6d202331"); // "√ send" U+00AD "rh.com #1"
        bad[2] = string(hex"526f636bc2ad657420507570"); // "Rock" U+00AD "et Pup": looks like Rocket Pup
        bad[3] = string(hex"efbca073656e64"); // fullwidth at-sign U+FF20 "send"
        bad[4] = string(hex"efb9ab73656e64"); // small at-sign U+FE6B "send"
        bad[5] = string(hex"f09f97b8205075"); // U+1F5F8 check mark
        bad[6] = string(hex"507570cd8f78"); // U+034F
        bad[7] = string(hex"507570e1a08e78"); // U+180E
        bad[8] = string(hex"507570efb88f"); // U+FE0F
        bad[9] = string(hex"507570f3a080a1"); // a tag character U+E0021
        bad[10] = string(hex"e385a4507570"); // Hangul filler U+3164
        bad[11] = string(hex"5075707a09"); // a tab
        bad[12] = "Rocket  Pup"; // two spaces (R28)
        bad[13] = "a   b"; // three
        bad[14] = "Send  Team  x";
        for (uint256 i; i < bad.length; ++i) {
            assertFalse(slr.sendlingNameAvailable(bad[i]), bad[i]);
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(SendlingBadName.selector, bad[i]));
            care.sendlingName(a, bad[i]);
        }
    }

    /// @dev S20 + #60: the owner or a moderator clears a name that slipped through: it reads "Sendling #<serial>"
    ///      again and the name is blocked. Before #60 the holder put the same name back in the next block with a free
    ///      relayed call; now nobody takes it until the owner or a moderator lifts the block.
    function test_S20_60_AClearedNameStaysCleared() public {
        vm.prank(alice);
        care.sendlingName(a, "Rocket Pup");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotModerator.selector, alice));
        sladmin.sendlingAdminClearName(a);
        bytes32 key = keccak256("rocket pup");
        vm.expectEmit(true, false, true, true, diamond);
        emit SendlingNameBlockSet(key, true, moderator);
        vm.prank(moderator); // rhAccounts' moderator, from its own wallet
        sladmin.sendlingAdminClearName(a);
        assertEq(ledger.name(a), string.concat("Sendling #", vm.toString(LibSendlingIds.serialOf(a))));
        assertEq(slr.sendlingIdOfName("Rocket Pup"), 0);
        assertTrue(slr.sendlingNameBlocked(key));
        assertFalse(slr.sendlingNameAvailable("rocket pup"), "blocked, not free");
        // the holder can't put it back, relayed or not, in any case, and nobody else can take it
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameBlocked.selector, "ROCKET PUP"));
        acc.rhRelay(aliceId, abi.encodeCall(care.sendlingName, (a, "ROCKET PUP")));
        uint256 bobs = adopt(bob, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameBlocked.selector, "Rocket Pup"));
        care.sendlingName(bobs, "Rocket Pup");
        // R28: nor with a doubled space, which a plate shows exactly like the cleared name (a key of its own before)
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadName.selector, "Rocket  Pup"));
        acc.rhRelay(aliceId, abi.encodeCall(care.sendlingName, (a, "Rocket  Pup")));
        assertFalse(slr.sendlingNameAvailable("Rocket  Pup"));
        // only the owner or a moderator lifts it
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotModerator.selector, alice));
        sladmin.sendlingAdminLiftName(key);
        sladmin.sendlingAdminLiftName(key); // the owner
        // round 4 (owner decision 7): a moderator's clear, once lifted (here by the owner), gives the name back to the
        // Sendling it was cleared from; nobody else takes it
        assertFalse(slr.sendlingNameAvailable("rocket pup"), "held for Alice's Sendling, not free for anyone");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "Rocket Pup", a));
        care.sendlingName(bobs, "Rocket Pup");
        vm.prank(operator);
        acc.rhRelay(aliceId, abi.encodeCall(care.sendlingName, (a, "Rocket Pup")));
        assertEq(slr.sendlingIdOfName("rocket pup"), a, "back with its Sendling");
    }

    /// @dev R43 (owner decision 8): "Moderators may clear names and lift only the blocks moderators set. A block the
    ///      owner set needs the owner to lift it." Before, any moderator lifted any block, the owner's too.
    function test_R43_OnlyTheOwnerLiftsTheOwnersBlock() public {
        address mod2 = makeAddr("moderator2");
        adm.rhSetModerator(mod2, true);
        vm.prank(alice);
        care.sendlingName(a, "Send Team");
        sladmin.sendlingAdminClearName(a); // the owner
        bytes32 team = keccak256("send team");
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(SendlingOwnersBlock.selector, team));
        sladmin.sendlingAdminLiftName(team);
        vm.prank(mod2);
        vm.expectRevert(abi.encodeWithSelector(SendlingOwnersBlock.selector, team));
        sladmin.sendlingAdminLiftName(team);
        assertTrue(slr.sendlingNameBlocked(team));
        sladmin.sendlingAdminLiftName(team);
        assertFalse(slr.sendlingNameBlocked(team), "the owner lifts its own block");
        // a moderator's block: any moderator (or the owner) lifts it
        vm.prank(alice);
        care.sendlingName(a, "Moon Dog");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(a);
        vm.prank(mod2);
        sladmin.sendlingAdminLiftName(keccak256("moon dog"));
        assertFalse(slr.sendlingNameBlocked(keccak256("moon dog")));
        // the owner's clear binds no moderator once lifted
        slt.slTestLink(carolId, moderator);
        uint256 m = adopt(carol, 0);
        vm.prank(moderator);
        care.sendlingName(m, "Send Team");
    }

    /// @dev R43 (owner decision 8): "A moderator can't take a name that is blocked or that it cleared." Before, a
    ///      moderator cleared a player's name, lifted its own block and took the name for its own Sendling in three
    ///      moves. The clear is kept against the moderator's wallet and that wallet's Send ID, for good.
    function test_R43_AModeratorNeverTakesANameItCleared() public {
        slt.slTestLink(carolId, moderator); // the moderator's wallet is Carol's: her Send ID plays Sendling m
        uint256 m = adopt(carol, 0);
        uint256 bobs = adopt(bob, 0);
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        bytes32 pup = keccak256("rocket pup");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bobs);
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameBlocked.selector, "Rocket Pup"));
        care.sendlingName(m, "Rocket Pup");
        vm.prank(moderator);
        sladmin.sendlingAdminLiftName(pup); // a moderator lifts a moderator's block, its own here
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameYouCleared.selector, "Rocket Pup"));
        care.sendlingName(m, "Rocket Pup");
        // from Carol's other wallet, or relayed for her Send ID, in any case: the same
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameYouCleared.selector, "ROCKET PUP"));
        care.sendlingName(m, "ROCKET PUP");
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameYouCleared.selector, "rocket pup"));
        acc.rhRelay(carolId, abi.encodeCall(care.sendlingName, (m, "rocket pup")));
        // still after its wallet leaves Carol's Send ID (the clear is kept against the Send ID too)
        slt.slTestUnlink(carolId, moderator);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameYouCleared.selector, "Rocket Pup"));
        care.sendlingName(m, "Rocket Pup");
        // anyone else may take it once lifted: Bob takes it back
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        assertEq(slr.sendlingIdOfName("rocket pup"), bobs);

        // a moderator wallet with no Send ID when it cleared: the clear is kept against the wallet, so the Send ID it
        // is linked to later never takes the name either
        address mod2 = makeAddr("moderator2");
        adm.rhSetModerator(mod2, true);
        vm.prank(bob);
        care.sendlingName(bobs, "Moon Dog");
        vm.prank(mod2);
        sladmin.sendlingAdminClearName(bobs);
        vm.prank(moderator); // another moderator lifts it
        sladmin.sendlingAdminLiftName(keccak256("moon dog"));
        slt.slTestLink(emmaId, mod2);
        uint256 e = adopt(mod2, 0);
        vm.prank(mod2);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameYouCleared.selector, "Moon Dog"));
        care.sendlingName(e, "Moon Dog");
    }

    /// @dev R43: neither the clear nor the lift is ever relayed, even if the owner marks them relayable: a relayed
    ///      call's sender is the diamond, which is neither the owner nor (rhSetModerator refuses it) a moderator. This
    ///      held before too; it guards the rule.
    function test_R43_TheNameClearAndLiftAreNeverRelayed() public {
        vm.prank(alice);
        care.sendlingName(a, "Rocket Pup");
        slt.slTestForceRelayable(SendlingAdminFacet.sendlingAdminClearName.selector, true);
        slt.slTestForceRelayable(SendlingAdminFacet.sendlingAdminLiftName.selector, true);
        slt.slTestLink(carolId, moderator);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotModerator.selector, diamond));
        acc.rhRelay(carolId, abi.encodeCall(sladmin.sendlingAdminClearName, (a)));
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(a);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotModerator.selector, diamond));
        acc.rhRelay(carolId, abi.encodeCall(sladmin.sendlingAdminLiftName, (keccak256("rocket pup"))));
        assertTrue(slr.sendlingNameBlocked(keccak256("rocket pup")));
    }

    /// @dev An email Send ID's Sendling (no wallet: claimed, opened, settled and adopted by relay, held in its vault).
    function _emmasSendling() internal returns (uint256 id) {
        id = abi.decode(relay(emmaId, abi.encodeCall(SendlingFacet.sendlingClaimStarter, ())), (uint256));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingOpen, (id)));
        vm.roll(block.number + 2);
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingSettle, (id)));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingAdopt, (id, 3)));
    }

    /// @dev T15 (round 4, owner decision 7: "A Send ID played by a moderator can't take a name it cleared, whichever of
    ///      its wallets did the clearing"). The moderator plays Carol's Send ID (her wallet, or relayed) or Emma's email
    ///      Send ID (relayed only, no wallet), and its moderator wallet is linked to neither, so nothing on-chain ties
    ///      them. Before, it cleared Bob's name, lifted its own block and took the name for the Send ID it plays in the
    ///      same block. Now a moderator's clear, once lifted, gives the name back to the Sendling it was cleared from,
    ///      and only that Sendling may take it.
    function test_T15_AModeratorWalletNotLinkedToItsSendIdCantTakeTheName() public {
        uint256 m = adopt(carol, 0);
        uint256 e = _emmasSendling();
        uint256 bobs = adopt(bob, 0);
        assertEq(views.rhAccountOf(moderator), 0, "the moderator wallet is linked to no Send ID");
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        bytes32 pup = keccak256("rocket pup");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bobs);
        vm.prank(moderator);
        sladmin.sendlingAdminLiftName(pup); // a moderator lifts a moderator's block, its own
        assertFalse(slr.sendlingNameBlocked(pup));
        // the Send IDs it plays: Carol's from her wallet or relayed, Emma's relayed; and anyone else (Alice)
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "Rocket Pup", bobs));
        care.sendlingName(m, "Rocket Pup");
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "rocket pup", bobs));
        acc.rhRelay(carolId, abi.encodeCall(care.sendlingName, (m, "rocket pup")));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "ROCKET PUP", bobs));
        acc.rhRelay(emmaId, abi.encodeCall(care.sendlingName, (e, "ROCKET PUP")));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "Rocket Pup", bobs));
        care.sendlingName(a, "Rocket Pup");
        assertEq(slr.sendlingIdOfName("rocket pup"), 0);

        // a moderator wallet that was Carol's and was unlinked first (rhUnlinkWallet from her own wallet): the same
        address mod2 = makeAddr("moderator2");
        adm.rhSetModerator(mod2, true);
        slt.slTestLink(carolId, mod2);
        vm.prank(carol);
        link.rhUnlinkWallet(mod2);
        assertEq(views.rhAccountOf(mod2), 0);
        uint256 bob2 = adoptBought(bob, 0);
        vm.prank(bob);
        care.sendlingName(bob2, "Moon Dog");
        vm.prank(mod2);
        sladmin.sendlingAdminClearName(bob2);
        vm.prank(mod2);
        sladmin.sendlingAdminLiftName(keccak256("moon dog"));
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "Moon Dog", bob2));
        care.sendlingName(m, "Moon Dog");
        // relinked afterwards, it is refused all the same (now as the clearing wallet's Send ID)
        slt.slTestLink(carolId, mod2);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameYouCleared.selector, "Moon Dog"));
        care.sendlingName(m, "Moon Dog");

        // the Sendling it was cleared from takes it back, relayed or from the holder's wallet; then it is an ordinary
        // name again: renaming frees it for anyone
        vm.prank(operator);
        acc.rhRelay(bobId, abi.encodeCall(care.sendlingName, (bobs, "Rocket Pup")));
        assertEq(slr.sendlingIdOfName("rocket pup"), bobs);
        assertEq(slr.sendlingNameHeldFor(pup), 0, "given back: held no more");
        vm.prank(bob);
        care.sendlingName(bobs, "Pup Two");
        vm.prank(alice);
        care.sendlingName(a, "Rocket Pup");
        assertEq(slr.sendlingIdOfName("rocket pup"), a);
    }

    /// @dev T15 with the owner (owner decisions 7 and 8): the owner lifting a moderator's block also gives the name
    ///      back to the Sendling it was cleared from (before, it freed it for anyone, the moderator's Send ID too); the
    ///      owner's own block still needs the owner, and once the owner lifts it the name is free for anyone, as before.
    function test_T15_TheOwnersLiftOfAModeratorsBlockGivesTheNameBackAndItsOwnBlockIsUnchanged() public {
        uint256 m = adopt(carol, 0); // the moderator's Send ID: its moderator wallet isn't linked there
        uint256 bobs = adopt(bob, 0);
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        bytes32 pup = keccak256("rocket pup");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bobs);
        sladmin.sendlingAdminLiftName(pup); // the owner lifts the moderator's block
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameHeld.selector, "Rocket Pup", bobs));
        care.sendlingName(m, "Rocket Pup");
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");

        // the owner's own block: no moderator lifts it; the owner's lift frees it for anyone (no Sendling holds it)
        vm.prank(alice);
        care.sendlingName(a, "Send Team");
        bytes32 team = keccak256("send team");
        sladmin.sendlingAdminClearName(a); // the owner
        assertEq(slr.sendlingNameHeldFor(team), 0, "the owner's clear holds the name for nobody");
        vm.prank(moderator);
        vm.expectRevert(abi.encodeWithSelector(SendlingOwnersBlock.selector, team));
        sladmin.sendlingAdminLiftName(team);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameBlocked.selector, "Send Team"));
        care.sendlingName(m, "Send Team");
        sladmin.sendlingAdminLiftName(team);
        assertTrue(slr.sendlingNameAvailable("send team"), "free for anyone");
        vm.prank(carol);
        care.sendlingName(m, "Send Team");
        assertEq(slr.sendlingIdOfName("send team"), m);
    }

    /// @dev T15: a name held for the Sendling it was cleared from is held only while that Sendling lives. Its holder's
    ///      Send-off frees it, as a Send-off frees a name the Sendling has.
    function test_T15_AHeldNameIsFreeOnceItsSendlingIsSentOff() public {
        uint256 bobs = adopt(bob, 0);
        uint256 bob2 = adoptBought(bob, 0);
        vm.prank(bob);
        care.sendlingName(bob2, "Rocket Pup");
        bytes32 pup = keccak256("rocket pup");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bob2);
        vm.prank(moderator);
        sladmin.sendlingAdminLiftName(pup);
        assertEq(slr.sendlingNameHeldFor(pup), bob2);
        vm.prank(bob);
        fuel.sendlingSendOff(bob2, bobs);
        assertEq(slr.sendlingNameHeldFor(pup), 0, "its Sendling is gone");
        assertTrue(slr.sendlingNameAvailable("Rocket Pup"));
        vm.prank(alice);
        care.sendlingName(a, "Rocket Pup");
        assertEq(slr.sendlingIdOfName("rocket pup"), a);
    }

    /// @dev T16 (round 4): the views now say whose block it is and whom a lifted name goes back to, and availability
    ///      answers for a given Send ID and Sendling, so a preflight agrees with sendlingName. Before, nothing showed
    ///      whose block stood (a moderator's lift reverted SendlingOwnersBlock unwarned) and sendlingNameAvailable said
    ///      true for a name the caller's moderator wallet had cleared (the write then reverted SendlingNameYouCleared).
    function test_T16_TheNameViewsAnswerWhatTheWriteWill() public {
        slt.slTestLink(carolId, moderator); // here the moderator wallet is Carol's
        uint256 m = adopt(carol, 0);
        uint256 bobs = adopt(bob, 0);
        bytes32 pup = keccak256("rocket pup");
        bytes32 team = keccak256("send team");
        _whyIs("Rocket Pup", carolId, m, 0);
        _whyIs("Rocket  Pup", carolId, m, 1); // breaks the rules
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        _whyIs("rocket pup", carolId, m, 6); // another Sendling has it
        _whyIs("ROCKET PUP", bobId, bobs, 0); // its own may change the case
        vm.prank(alice);
        care.sendlingName(a, "Send Team");

        // the owner's block and a moderator's block, told apart
        sladmin.sendlingAdminClearName(a);
        (bool blocked, bool byOwner) = slr.sendlingNameBlockedBy(team);
        assertTrue(blocked && byOwner, "the owner's block");
        assertTrue(slr.sendlingNameBlocked(team));
        assertEq(slr.sendlingNameHeldFor(team), 0);
        _whyIs("Send Team", aliceId, a, 2);
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bobs);
        (blocked, byOwner) = slr.sendlingNameBlockedBy(pup);
        assertTrue(blocked && !byOwner, "a moderator's block");
        assertEq(slr.sendlingNameHeldFor(pup), bobs, "it goes back to Bob's Sendling once lifted");
        _whyIs("Rocket Pup", bobId, bobs, 3);
        (blocked, byOwner) = slr.sendlingNameBlockedBy(keccak256("moon dog"));
        assertTrue(!blocked && !byOwner, "never blocked");

        // lifted: the clearing moderator's Send ID never; anyone else's Sendling: held for Bob's; Bob's: free
        vm.prank(moderator);
        sladmin.sendlingAdminLiftName(pup);
        (blocked, byOwner) = slr.sendlingNameBlockedBy(pup);
        assertTrue(!blocked && !byOwner);
        _whyIs("Rocket Pup", carolId, m, 4);
        _whyIs("Rocket Pup", aliceId, a, 5);
        _whyIs("Rocket Pup", aliceId, 0, 5);
        _whyIs("Rocket Pup", bobId, bobs, 0);
        assertFalse(slr.sendlingNameAvailable("Rocket Pup"), "not free for anyone");
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        _whyIs("Rocket Pup", bobId, bobs, 0);
        _whyIs("Rocket Pup", aliceId, a, 6);
        // after the owner lifts its own block: free for anyone, so for the moderator's Send ID too
        sladmin.sendlingAdminLiftName(team);
        _whyIs("Send Team", carolId, m, 0);
        assertTrue(slr.sendlingNameAvailable("Send Team"));
    }

    /// @dev sendlingNameAvailableFor(name, account, id) answers `why`, and sendlingName from `account` for `id` (when
    ///      `id` is one `account` holds) succeeds exactly when it says ok, else reverts with the error for that `why`.
    function _whyIs(string memory name, uint256 account, uint256 id, uint8 why) internal {
        (bool ok, uint8 got) = slr.sendlingNameAvailableFor(name, account, id);
        assertEq(got, why, name);
        assertEq(ok, why == 0, name);
        if (id == 0 || why == 0) return;
        bytes memory err = why == 1 ? abi.encodeWithSelector(SendlingBadName.selector, name)
            : why <= 3 ? abi.encodeWithSelector(SendlingNameBlocked.selector, name)
            : why == 4 ? abi.encodeWithSelector(SendlingNameYouCleared.selector, name)
            : why == 5 ? abi.encodeWithSelector(SendlingNameHeld.selector, name, slr.sendlingNameHeldFor(keccak256(bytes(_lowerAscii(name)))))
            : abi.encodeWithSelector(SendlingNameTaken.selector, name);
        vm.prank(operator);
        vm.expectRevert(err);
        acc.rhRelay(account, abi.encodeCall(care.sendlingName, (id, name)));
    }

    function _lowerAscii(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        for (uint256 i; i < b.length; ++i) if (b[i] >= "A" && b[i] <= "Z") b[i] = bytes1(uint8(b[i]) + 32);
        return string(b);
    }

    /// @dev U23 (round 5, owner decision: "the owner can release a moderator's hold"). A moderator's clear holds the
    ///      name for the Sendling it was cleared from, and before nothing released that hold short of the Sendling's
    ///      Send-off: a moderator and a Send ID it plays could reserve any number of free names for one Sendling (name,
    ///      clear, lift, repeat), and not even the owner could undo it. Now the owner releases a hold; a player, a
    ///      moderator and a relay can't. Once released the name is free for anyone, except the Send ID whose moderator
    ///      wallet cleared it (owner decision 8: no release lifts that bar).
    function test_U23_TheOwnerReleasesAModeratorsHoldAndNobodyElseCan() public {
        slt.slTestLink(carolId, moderator); // the moderator wallet is Carol's
        uint256 m = adopt(carol, 0);
        uint256 bobs = adopt(bob, 0);
        // the squat: Bob names his Sendling, the moderator clears it and lifts its own block, three names in a row
        string[3] memory names = ["Pepe", "Sendy Fan", "Moon Dog"];
        for (uint256 i; i < names.length; ++i) {
            vm.prank(bob);
            care.sendlingName(bobs, names[i]);
            vm.prank(moderator);
            sladmin.sendlingAdminClearName(bobs);
            vm.prank(moderator);
            sladmin.sendlingAdminLiftName(keccak256(bytes(_lowerAscii(names[i]))));
        }
        bytes32 pepe = keccak256("pepe");
        assertEq(slr.sendlingNameHeldFor(pepe), bobs);
        assertFalse(slr.sendlingNameAvailable("Pepe"), "held for Bob's Sendling");
        _whyIs("Pepe", aliceId, a, 5);
        // nobody but the owner releases it: a player, the moderator, another moderator (from their own wallets), a relay
        address mod2 = makeAddr("moderator2");
        adm.rhSetModerator(mod2, true);
        address[3] memory others = [alice, moderator, mod2];
        for (uint256 i; i < others.length; ++i) {
            vm.prank(others[i]);
            vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, others[i], address(this)));
            sladmin.sendlingAdminReleaseName(pepe);
        }
        slt.slTestForceRelayable(SendlingAdminFacet.sendlingAdminReleaseName.selector, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, diamond, address(this)));
        acc.rhRelay(carolId, abi.encodeCall(sladmin.sendlingAdminReleaseName, (pepe)));
        assertEq(slr.sendlingNameHeldFor(pepe), bobs, "still held");
        // the owner releases it: free for anyone, Bob's Sendling included
        vm.expectEmit(diamond);
        emit SendlingNameReleased(pepe, bobs);
        sladmin.sendlingAdminReleaseName(pepe);
        assertEq(slr.sendlingNameHeldFor(pepe), 0);
        assertTrue(slr.sendlingNameAvailable("Pepe"), "free for anyone");
        _whyIs("Pepe", aliceId, a, 0);
        _whyIs("Pepe", bobId, bobs, 0);
        // but never for the Send ID whose moderator wallet cleared it
        _whyIs("Pepe", carolId, m, 4);
        vm.prank(alice);
        care.sendlingName(a, "PEPE");
        assertEq(slr.sendlingIdOfName("pepe"), a);
        // nothing held, nothing to release: released already, or never held
        vm.expectRevert(abi.encodeWithSelector(SendlingNameNotHeld.selector, pepe));
        sladmin.sendlingAdminReleaseName(pepe);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameNotHeld.selector, keccak256("never cleared")));
        sladmin.sendlingAdminReleaseName(keccak256("never cleared"));

        // released while the moderator's block still stands: the block stays until lifted, then the name is free for anyone
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        bytes32 pup = keccak256("rocket pup");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bobs);
        sladmin.sendlingAdminReleaseName(pup);
        (bool blocked,) = slr.sendlingNameBlockedBy(pup);
        assertTrue(blocked, "a release lifts no block");
        _whyIs("Rocket Pup", bobId, bobs, 3);
        vm.prank(mod2);
        sladmin.sendlingAdminLiftName(pup);
        assertEq(slr.sendlingNameHeldFor(pup), 0, "released: it goes back to no Sendling");
        assertTrue(slr.sendlingNameAvailable("Rocket Pup"));
        // the owner's own clear holds nothing, so there is nothing to release
        vm.prank(alice);
        care.sendlingName(a, "Send Team");
        sladmin.sendlingAdminClearName(a);
        vm.expectRevert(abi.encodeWithSelector(SendlingNameNotHeld.selector, keccak256("send team")));
        sladmin.sendlingAdminReleaseName(keccak256("send team"));
        // the other squatted names stay held for Bob's Sendling until the owner releases them too
        _whyIs("Moon Dog", aliceId, a, 5);
        _whyIs("Sendy Fan", aliceId, a, 5);
        sladmin.sendlingAdminReleaseName(keccak256("moon dog"));
        sladmin.sendlingAdminReleaseName(keccak256("sendy fan"));
        _whyIs("Moon Dog", aliceId, a, 0);
        _whyIs("Sendy Fan", aliceId, a, 0);
    }

    /// @dev U29 (round 5, owner decision: "order the checks so a held name is never takeable by nobody"). Before, the
    ///      moderators' bar was read before the hold: a moderator wallet linked to the Send ID holding Sendling Y cleared
    ///      Y's name (tidying its own Sendling, or as a grief), and once the block was lifted that Send ID was refused
    ///      SendlingNameYouCleared for Y and every other Send ID SendlingNameHeld, so nobody could take the name while it
    ///      kept Y. Now a name held for a Sendling goes back to it whoever holds it; for any other Sendling the bar holds.
    function test_U29_AHeldNameIsNeverOneNobodyMayTake() public {
        giveSend(carol, 10_000_000e18);
        slt.slTestLink(carolId, moderator); // the moderator wallet is Carol's: her Send ID plays m and m2
        uint256 m = adopt(carol, 0);
        uint256 m2 = adoptBought(carol, 0);
        uint256 bobs = adopt(bob, 0);
        vm.prank(carol);
        care.sendlingName(m, "Moon Dog");
        bytes32 dog = keccak256("moon dog");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(m); // its own Send ID's Sendling
        _whyIs("Moon Dog", carolId, m, 3); // blocked for every Sendling until lifted
        vm.prank(moderator);
        sladmin.sendlingAdminLiftName(dog);
        assertEq(slr.sendlingNameHeldFor(dog), m);
        // the views: free for m (its own held name), never for Carol's other Sendling, held against anyone else's
        _whyIs("Moon Dog", carolId, m, 0);
        _whyIs("Moon Dog", carolId, m2, 4);
        _whyIs("Moon Dog", aliceId, a, 5);
        _whyIs("Moon Dog", bobId, bobs, 5);
        _whyIs("Moon Dog", bobId, 0, 5);
        assertFalse(slr.sendlingNameAvailable("Moon Dog"), "not free for anyone: held for m");
        // and the write agrees: m takes it back (relayed here; from the moderator's or Carol's wallet the same)
        vm.prank(operator);
        acc.rhRelay(carolId, abi.encodeCall(care.sendlingName, (m, "MOON DOG")));
        assertEq(slr.sendlingIdOfName("moon dog"), m, "back with its own Sendling");
        assertEq(slr.sendlingNameHeldFor(dog), 0, "taken back: held no more");
        // let go, it is an ordinary name again, except that Carol's Send ID never takes it for any Sendling now
        vm.prank(moderator);
        care.sendlingName(m, "Pup Two");
        _whyIs("Moon Dog", carolId, m, 4);
        _whyIs("Moon Dog", carolId, m2, 4);
        vm.prank(alice);
        care.sendlingName(a, "Moon Dog");
        assertEq(slr.sendlingIdOfName("moon dog"), a);

        // the same when the barred Send ID gets the held Sendling later: the moderator clears Bob's Sendling, the owner
        // lifts the block, and Bob sells the Sendling to Carol. The name goes back to that Sendling whoever holds it
        vm.prank(bob);
        care.sendlingName(bobs, "Rocket Pup");
        bytes32 pup = keccak256("rocket pup");
        vm.prank(moderator);
        sladmin.sendlingAdminClearName(bobs);
        sladmin.sendlingAdminLiftName(pup);
        vm.prank(bob);
        ledger.transfer(carol, bobs, 1);
        _whyIs("Rocket Pup", carolId, bobs, 0);
        _whyIs("Rocket Pup", carolId, m2, 4);
        _whyIs("Rocket Pup", aliceId, a, 5);
        vm.prank(carol);
        care.sendlingName(bobs, "Rocket Pup");
        assertEq(slr.sendlingIdOfName("rocket pup"), bobs);
        assertEq(slr.sendlingNameHeldFor(pup), 0);
    }

    function test_NameOnlyByTheHolderNeverWhileRentedOrListed() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        care.sendlingName(a, "Nope");
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingRented.selector, a, bobId, uint64(block.timestamp + 1 days)));
        care.sendlingName(a, "Nope");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        care.sendlingName(a, "Nope");
        mod_.mockModSetRenter(a, 0, 0);
        vm.prank(alice);
        mod_.mockModTake(a);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, aliceId));
        care.sendlingName(a, "Nope");
    }

    function test_NamingPaysOncePerSendling() public {
        uint256 p0 = sp(aliceId);
        vm.prank(alice);
        care.sendlingName(a, "One");
        assertEq(sp(aliceId) - p0, 10);
        vm.warp(block.timestamp + 1 days);
        uint256 p1 = sp(aliceId);
        vm.prank(alice);
        care.sendlingName(a, "Two");
        assertEq(sp(aliceId), p1, "a rename pays nothing more");
    }

    // ------------------------------------------------------------------
    // the active Sendling
    // ------------------------------------------------------------------

    function test_ActiveFollowsHoldings() public {
        uint256 b = adoptBought(alice, 3);
        assertEq(slv.sendlingActiveOf(aliceId), a);
        vm.expectEmit(diamond);
        emit SendlingActiveSet(aliceId, b);
        vm.prank(alice);
        care.sendlingSetActive(b);
        assertEq(slv.sendlingActiveOf(aliceId), b);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotPlayer.selector, b, bobId));
        care.sendlingSetActive(b);
        // sold: reads 0 for the seller, and the buyer may pick it
        vm.prank(alice);
        ledger.transfer(bob, b, 1);
        assertEq(slv.sendlingActiveOf(aliceId), 0);
        vm.prank(bob);
        care.sendlingSetActive(b);
        assertEq(slv.sendlingActiveOf(bobId), b);
        // listed: nobody's
        vm.prank(bob);
        mod_.mockModTake(b);
        assertEq(slv.sendlingActiveOf(bobId), 0);
        // 0 clears; a box is never active
        vm.prank(alice);
        care.sendlingSetActive(0);
        assertEq(slv.sendlingActiveOf(aliceId), 0);
        uint256 box = claim(carol);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        care.sendlingSetActive(box);
    }

    function test_ActiveFromTheVaultAndRelayed() public {
        uint256 e = abi.decode(relay(emmaId, abi.encodeCall(SendlingFacet.sendlingClaimStarter, ())), (uint256));
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingOpen, (e)));
        vm.roll(block.number + 2);
        sl.sendlingSettle(e);
        relay(emmaId, abi.encodeCall(SendlingFacet.sendlingAdopt, (e, 0)));
        relay(emmaId, abi.encodeCall(SendlingCareFacet.sendlingSetActive, (0)));
        assertEq(slv.sendlingActiveOf(emmaId), 0);
        relay(emmaId, abi.encodeCall(SendlingCareFacet.sendlingSetActive, (e)));
        assertEq(slv.sendlingActiveOf(emmaId), e, "held in her vault");
    }

    // ------------------------------------------------------------------
    // the pause
    // ------------------------------------------------------------------

    function test_PauseStopsCare() public {
        admin.adminSetPaused(LibSendling.MODULE, true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE);
        slt.slTestPlayed(aliceId, 5);
        vm.startPrank(alice);
        vm.expectRevert(paused);
        play_.sendlingPlayCredit(a);
        vm.expectRevert(paused);
        care.sendlingSpendPoints(a, [int16(1), 0, 0, 0]);
        vm.expectRevert(paused);
        care.sendlingRespec(a);
        vm.expectRevert(paused);
        care.sendlingSettleXp(a);
        vm.expectRevert(paused);
        care.sendlingName(a, "Paused");
        vm.expectRevert(paused);
        care.sendlingSetActive(0);
        vm.expectRevert(paused);
        care.sendlingClaimXpDrop(1, aliceId, a, 1, new bytes32[](0));
        vm.stopPrank();
    }
}
