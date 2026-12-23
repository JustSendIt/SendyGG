// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./SendlingFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";

/// @dev Kingdoms heroes as jobs (read live, nothing locked, the bonus on ride-along XP) and treats (minted only by
///      the owner inside a daily cap, fed by the player, burned for real).
contract SendlingJobsTest is SendlingFixture {
    uint256 internal a; // Alice's Sendling, her active one

    function setUp() public {
        setUpSendling();
        a = adopt(alice, 0);
        slt.slTestHero(1, 10, alice);
        slt.slTestHero(2, 30, alice2); // another wallet of Alice's Send ID
        slt.slTestHero(3, 12, alice);
        slt.slTestHero(4, 40, bob);
    }

    function _ids(uint256 x) internal pure returns (uint256[] memory l) {
        l = new uint256[](1);
        l[0] = x;
    }

    function _ids(uint256 x, uint256 y, uint256 z) internal pure returns (uint256[] memory l) {
        l = new uint256[](3);
        (l[0], l[1], l[2]) = (x, y, z);
    }

    // ------------------------------------------------------------------
    // jobs
    // ------------------------------------------------------------------

    function test_AJobCountsOnlyWhileTheHolderHoldsTheHero() public {
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids(1));
        (uint64[3] memory ids, bool[3] memory counting, uint256 bonus) = slv.sendlingJobsOf(a);
        assertEq(ids[0], 1);
        assertTrue(counting[0]);
        assertEq(bonus, 20, "+2 per level of the best hero");
        // nothing is locked: the hero sells on its own and the job just stops counting
        uint256 hero = LibKdHero.ledgerId(1);
        vm.prank(alice);
        ledger.transfer(bob, hero, 1);
        (, counting, bonus) = slv.sendlingJobsOf(a);
        assertFalse(counting[0]);
        assertEq(bonus, 0);
        vm.prank(bob);
        ledger.transfer(alice2, hero, 1); // back in Alice's other wallet: counts again
        (, counting, bonus) = slv.sendlingJobsOf(a);
        assertTrue(counting[0]);
        assertEq(bonus, 20);
        // the Sendling sold to someone without the hero: it stops counting
        vm.prank(alice);
        ledger.transfer(carol, a, 1);
        (, counting, bonus) = slv.sendlingJobsOf(a);
        assertFalse(counting[0]);
        assertEq(bonus, 0);
        assertEq(info(a).jobBonus, 0);
        // the hero's level is read live, and counts from the next ride period (#56: a level-up mid-period never
        // lifts the period running)
        vm.prank(carol);
        ledger.transfer(alice, a, 1);
        slt.slTestHeroLevel(1, 12);
        assertEq(info(a).jobBonus, 20, "the running period pays the bonus it began with");
        care.sendlingSettleXp(a);
        assertEq(info(a).jobBonus, 24, "the next one, the new level");
    }

    function test_JobBonusIsTheBestCountingHeroCappedAt50() public {
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids(1, 2, 3));
        (,, uint256 bonus) = slv.sendlingJobsOf(a);
        assertEq(bonus, 50, "level 30: 60, capped at 50");
        vm.prank(alice2);
        ledger.transfer(bob, LibKdHero.ledgerId(2), 1);
        (,, bonus) = slv.sendlingJobsOf(a);
        assertEq(bonus, 24, "the best that still counts: level 12");
        vm.prank(alice);
        jobs.sendlingSetJobs(a, new uint256[](0));
        (uint64[3] memory ids,, uint256 b0) = slv.sendlingJobsOf(a);
        assertEq(ids[0], 0, "an empty list clears them");
        assertEq(b0, 0);
    }

    function test_TheJobBonusRaisesRideAlong() public {
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids(1));
        slt.slTestSeasonXp(aliceId, 10_000);
        SendlingRideView memory r = slv.sendlingRideAlongOf(a);
        assertEq(r.bonus, 20);
        assertEq(r.xp, (r.gained * 2_000 * 120) / 1_000_000, "a fifth, times 1.2");
        assertEq(care.sendlingSettleXp(a), r.xp);
    }

    /// @dev S13: before the fix the bonus was read at the settle and paid on the whole period since the last
    ///      one, so one hero passed from Send ID to Send ID just before each settle boosted every Sendling's whole
    ///      ride. A hero now counts for a period only if it hasn't moved since the period began.
    function test_S13_AHeroMovedDuringThePeriodGivesItNoBonus() public {
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids(1));
        vm.warp(block.timestamp + 1 hours);
        care.sendlingSettleXp(a); // a fresh period begins now
        vm.warp(block.timestamp + 1 hours);
        slt.slTestSeasonXp(aliceId, 10_000);
        // the hero leaves and comes back just before the settle
        uint256 hero = LibKdHero.ledgerId(1);
        vm.prank(alice);
        ledger.transfer(bob, hero, 1);
        vm.prank(bob);
        ledger.transfer(alice, hero, 1);
        SendlingRideView memory r = slv.sendlingRideAlongOf(a);
        assertEq(r.bonus, 0, "it wasn't held the whole period");
        assertEq(r.xp, (r.gained * 2_000) / 10_000);
        assertEq(care.sendlingSettleXp(a), r.xp);
        // held through the next period, it counts again
        vm.warp(block.timestamp + 1 hours);
        slt.slTestSeasonXp(aliceId, 10_000);
        r = slv.sendlingRideAlongOf(a);
        assertEq(r.bonus, 20);
        (,, uint256 now_) = slv.sendlingJobsOf(a);
        assertEq(now_, 20);
    }

    /// @dev #23: relinking the wallet that holds the hero from one Send ID to another didn't touch the hero's
    ///      movedAt, so one hero still boosted every Send ID's whole ride period. A hero now counts for a period only
    ///      if the wallet holding it has belonged to the holder's Send ID since the period began.
    function test_23_AHeroRelinkedBetweenSendIdsBoostsNoWholePeriod() public {
        address w = makeAddr("heroWallet");
        slt.slTestLink(bobId, w);
        slt.slTestHero(9, 25, w); // level 25: +50
        uint256 b = adopt(bob, 0);
        vm.prank(bob);
        jobs.sendlingSetJobs(b, _ids(9));
        assertEq(slv.sendlingRideAlongOf(b).bonus, 50);
        // the wallet goes to Alice for a while, then comes back to Bob just before his settle
        vm.warp(block.timestamp + 1 days);
        slt.slTestUnlink(bobId, w);
        slt.slTestLink(aliceId, w);
        vm.warp(block.timestamp + 1 days);
        slt.slTestUnlink(aliceId, w);
        slt.slTestLink(bobId, w);
        slt.slTestSeasonXp(bobId, 10_000);
        SendlingRideView memory r = slv.sendlingRideAlongOf(b);
        assertEq(r.bonus, 0, "relinked during the period: no bonus for it");
        (, bool[3] memory counting,) = slv.sendlingJobsOf(b);
        assertFalse(counting[0]);
        assertEq(care.sendlingSettleXp(b), (r.gained * 2_000) / 10_000);
        // kept through the next period, it counts again
        vm.warp(block.timestamp + 1 days);
        slt.slTestSeasonXp(bobId, 10_000);
        assertEq(slv.sendlingRideAlongOf(b).bonus, 50);
    }

    /// @dev #55: the card (sendlingInfo.jobBonus) and sendlingJobsOf showed a bonus the pending settle wouldn't pay
    ///      (the hero had moved since the period began). They now show what the pending settle pays.
    function test_55_TheCardShowsWhatThePendingSettlePays() public {
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids(1));
        vm.warp(block.timestamp + 1 hours);
        uint256 hero = LibKdHero.ledgerId(1);
        vm.prank(alice);
        ledger.transfer(alice2, hero, 1); // its holder's other wallet: held all along, but it moved
        slt.slTestSeasonXp(aliceId, 10_000);
        (, bool[3] memory counting, uint256 bonus) = slv.sendlingJobsOf(a);
        assertEq(bonus, slv.sendlingRideAlongOf(a).bonus, "the same as the settle");
        assertEq(bonus, 0);
        assertFalse(counting[0], "it doesn't count for this period");
        assertEq(info(a).jobBonus, 0);
        care.sendlingSettleXp(a);
        (, counting, bonus) = slv.sendlingJobsOf(a);
        assertTrue(counting[0], "from the next period");
        assertEq(bonus, 20);
    }

    /// @dev #56: the hero's level was read at the settle and applied to the whole period: levelling up just before
    ///      a settle paid the new bonus for months. The period now pays at most the bonus it began with. R31: per job,
    ///      not as one number: a +50 hero held only when the period began, then sent away, no longer lifts the cap for
    ///      a stayer levelled up just before the settle; each hero counts at the lower of its level then and now.
    function test_56_ALevelUpMidPeriodWaitsForTheNextPeriod() public {
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids(1)); // level 10: +20
        vm.warp(block.timestamp + 30 days);
        slt.slTestSeasonXp(aliceId, 10_000);
        slt.slTestHeroLevel(1, 25); // +50 now
        SendlingRideView memory r = slv.sendlingRideAlongOf(a);
        assertEq(r.bonus, 20, "the bonus the period began with");
        vm.expectEmit(true, true, false, true, diamond);
        emit SendlingRideSettled(a, aliceId, r.gained, 20, r.xp);
        care.sendlingSettleXp(a);
        vm.warp(block.timestamp + 1 days);
        slt.slTestSeasonXp(aliceId, 10_000);
        assertEq(slv.sendlingRideAlongOf(a).bonus, 50, "the next period, the new level");

        // R31, two heroes: hero 2 (level 30: +50) and hero 1 (back at level 10: +20) as jobs; a new period begins
        slt.slTestHeroLevel(1, 10);
        vm.prank(alice);
        jobs.sendlingSetJobs(a, _ids2(2, 1));
        assertEq(slv.sendlingRideAlongOf(a).bonus, 50, "hero 2 counts when the period begins");
        vm.prank(alice2);
        ledger.transfer(bob, LibKdHero.ledgerId(2), 1); // in the next transaction the +50 hero leaves
        vm.warp(block.timestamp + 30 days);
        slt.slTestSeasonXp(aliceId, 10_000);
        slt.slTestHeroLevel(1, 25); // the stayer levelled up to +50 just before the settle
        r = slv.sendlingRideAlongOf(a);
        assertEq(r.bonus, 20, "the stayer counts at its level when the period began");
        (,, uint256 shown) = slv.sendlingJobsOf(a);
        assertEq(shown, 20);
        assertEq(info(a).jobBonus, 20);
        vm.expectEmit(true, true, false, true, diamond);
        emit SendlingRideSettled(a, aliceId, r.gained, 20, r.xp);
        care.sendlingSettleXp(a);
        vm.warp(block.timestamp + 1 days);
        slt.slTestSeasonXp(aliceId, 10_000);
        assertEq(slv.sendlingRideAlongOf(a).bonus, 50, "the next period, the stayer's new level");
    }

    function _ids2(uint256 x, uint256 y) internal pure returns (uint256[] memory l) {
        l = new uint256[](2);
        (l[0], l[1]) = (x, y);
    }

    function test_SetJobsRefusals() public {
        vm.prank(alice);
        vm.expectRevert(SendlingBadJobs.selector);
        jobs.sendlingSetJobs(a, _ids(1, 1, 3)); // a hero twice
        uint256[] memory four = new uint256[](4);
        (four[0], four[1], four[2], four[3]) = (1, 2, 3, 3);
        vm.prank(alice);
        vm.expectRevert(SendlingBadJobs.selector);
        jobs.sendlingSetJobs(a, four);
        vm.prank(alice);
        vm.expectRevert(SendlingBadJobs.selector);
        jobs.sendlingSetJobs(a, _ids(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotYourHero.selector, 4));
        jobs.sendlingSetJobs(a, _ids(4)); // Bob's hero
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotYourHero.selector, 99));
        jobs.sendlingSetJobs(a, _ids(99)); // no such hero
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        jobs.sendlingSetJobs(a, _ids(4)); // not Bob's Sendling
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingRented.selector, a, bobId, uint64(block.timestamp + 1 days)));
        jobs.sendlingSetJobs(a, _ids(1));
        mod_.mockModSetRenter(a, 0, 0);
        relay(aliceId, abi.encodeCall(SendlingJobsFacet.sendlingSetJobs, (a, _ids(2)))); // relayable
        (uint64[3] memory ids,,) = slv.sendlingJobsOf(a);
        assertEq(ids[0], 2);
    }

    // ------------------------------------------------------------------
    // treats
    // ------------------------------------------------------------------

    function test_TreatsAreMintedOnlyByTheOwnerInsideADailyCap() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, alice, 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadTreat.selector, 5));
        sladmin.sendlingMintTreats(5, alice, 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadTreat.selector, 0));
        sladmin.sendlingMintTreats(0, alice, 1);
        vm.expectRevert(SendlingZeroAddress.selector);
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, address(0), 1);
        vm.expectRevert(SendlingZeroAmount.selector);
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, alice, 0);
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, alice, 600);
        sladmin.sendlingMintTreats(SL_TREAT_FRIEND_BIG, owner, 400); // for a prize draw
        vm.expectRevert(abi.encodeWithSelector(SendlingTreatCap.selector, 1_000));
        sladmin.sendlingMintTreats(SL_TREAT_XP_BIG, alice, 1);
        uint256 t = LibSendlingIds.treatId(SL_TREAT_XP_SMALL);
        assertEq(bal(alice, t), 600);
        assertEq(ledger.name(t), "Small XP Treat");
        assertEq(ledger.symbol(t), "TREAT");
        assertEq(slr.sendlingConfig().treatsMintedToday, 1_000);
        vm.warp(block.timestamp + 1 days);
        sladmin.sendlingMintTreats(SL_TREAT_XP_BIG, alice, 1); // a new day
        SendlingTreatView[4] memory list = slr.sendlingTreats();
        assertEq(list[0].supply, 600);
        assertEq(list[1].supply, 1);
        assertEq(list[3].supply, 400);
        assertEq(list[2].name, "Small Friendship Treat");
        assertEq(list[1].xp, 500);
        assertEq(list[3].friendship, 5);
    }

    /// @dev Bug: using a consumable lowered a memory copy of the supply, not the supply. Feeding a treat burns it.
    function test_Fix_UsingATreatReallyLowersSupply() public {
        sladmin.sendlingMintTreats(SL_TREAT_XP_BIG, alice, 2);
        uint256 t = LibSendlingIds.treatId(SL_TREAT_XP_BIG);
        assertEq(ledger.totalSupply(t), 2);
        uint256 xp0 = info(a).xp;
        vm.prank(alice);
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_BIG);
        assertEq(ledger.totalSupply(t), 1, "burned");
        assertEq(bal(alice, t), 1);
        assertGe(info(a).xp - xp0, 500);
    }

    function test_TreatEffectsAndTheDailyCap() public {
        sladmin.sendlingMintTreats(SL_TREAT_FRIEND_SMALL, alice, 5);
        sladmin.sendlingMintTreats(SL_TREAT_FRIEND_BIG, alice, 5);
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, alice, 5);
        vm.warp(block.timestamp + 3 days); // pat points start at 0 (and nothing falls in the week after a pat)
        assertEq(slv.sendlingFriendshipOf(a), 0);
        vm.startPrank(alice);
        jobs.sendlingFeedTreat(a, SL_TREAT_FRIEND_SMALL);
        assertEq(slv.sendlingFriendshipOf(a), 2);
        jobs.sendlingFeedTreat(a, SL_TREAT_FRIEND_BIG);
        assertEq(slv.sendlingFriendshipOf(a), 7);
        uint256 xp0 = info(a).xp;
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
        assertEq(info(a).xp - xp0, 100);
        assertEq(info(a).treatsToday, 3);
        vm.expectRevert(abi.encodeWithSelector(SendlingTreatCap.selector, 3));
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
        vm.stopPrank();
        // a treat does not take the place of play: the play clock is its own
        play(aliceId, a);
        vm.warp(block.timestamp + 1 days);
        vm.prank(alice);
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
    }

    function test_FeedingRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoTreat.selector, SL_TREAT_XP_SMALL));
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadTreat.selector, 9));
        jobs.sendlingFeedTreat(a, 9);
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, bob, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotPlayer.selector, a, bobId));
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
        // the renter is the player: it feeds, the holder doesn't
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 1 days));
        vm.prank(bob);
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
        // a relayed feed takes the treat from the Send ID's vault only, never a wallet
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, bob, 1);
        vm.expectRevert(abi.encodeWithSelector(SendlingNoTreat.selector, SL_TREAT_XP_SMALL));
        relay(bobId, abi.encodeCall(SendlingJobsFacet.sendlingFeedTreat, (a, SL_TREAT_XP_SMALL)));
        sladmin.sendlingMintTreats(SL_TREAT_XP_SMALL, slv.sendlingAccount(bobId).vault, 1);
        relay(bobId, abi.encodeCall(SendlingJobsFacet.sendlingFeedTreat, (a, SL_TREAT_XP_SMALL)));
        assertEq(bal(bob, LibSendlingIds.treatId(SL_TREAT_XP_SMALL)), 1, "the wallet's treat untouched");
        // a box eats nothing; the pause stops feeding
        uint256 box = claim(carol);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SendlingBadStatus.selector, box, SL_SEALED, SL_ADOPTED));
        jobs.sendlingFeedTreat(box, SL_TREAT_XP_SMALL);
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        jobs.sendlingFeedTreat(a, SL_TREAT_XP_SMALL);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        jobs.sendlingSetJobs(a, _ids(1));
    }

    function test_ATreatSettlesTheRideFirst() public {
        sladmin.sendlingMintTreats(SL_TREAT_FRIEND_SMALL, alice, 1);
        slt.slTestSeasonXp(aliceId, 1_000);
        uint256 owed = slv.sendlingRideAlongOf(a).xp;
        uint256 xp0 = info(a).xp; // its start level's
        vm.prank(alice);
        jobs.sendlingFeedTreat(a, SL_TREAT_FRIEND_SMALL);
        assertEq(info(a).xp - xp0, owed);
    }
}
