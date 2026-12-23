// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./RhPointsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhNoAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";
import {
    RhPointsView,
    RhStackView,
    RhKindToday,
    RhCheckInView,
    RhPointsConfigView
} from "../../contracts/sendrh/RhPointsViewFacet.sol";

/// @dev Send Power: the init, every step of `award`, the boost stack, levels and
///      titles, the check-in, and that points can never move between accounts.
contract RhPointsTest is RhPointsFixture {
    uint256 internal alice;
    address internal aliceW;
    uint256 internal bob;
    address internal bobW;

    function setUp() public {
        setUpPoints();
        (alice, aliceW) = open("alice");
        (bob, bobW) = open("bob");
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function _kind(bytes32 kind, bool social, bool race, uint16 cap, bool ledgerOnly) internal view {
        (bytes32[] memory kinds, RhPointKind[] memory cfg) = views.rhPointKinds();
        for (uint256 i; i < kinds.length; ++i) {
            if (kinds[i] != kind) continue;
            assertTrue(cfg[i].known);
            assertEq(cfg[i].social, social, string(abi.encodePacked(kind, " social")));
            assertEq(cfg[i].race, race, string(abi.encodePacked(kind, " race")));
            assertEq(cfg[i].dailyCap, cap, string(abi.encodePacked(kind, " cap")));
            assertEq(cfg[i].ledgerOnly, ledgerOnly, string(abi.encodePacked(kind, " ledgerOnly")));
            return;
        }
        revert(string(abi.encodePacked("missing kind ", kind)));
    }

    function test_InitConfiguresEveryKindAsTheSite() public view {
        // DAILY_CAP (server.js:2309) and SOCIAL_KINDS = its keys + daily
        _kind(RH_POST, true, true, 40, false);
        _kind(RH_EGG, true, true, 25, false);
        _kind(RH_FIRST_POST, true, true, 1, false);
        _kind(RH_COMMENT, true, true, 20, false);
        _kind(RH_REACT_GIVE, true, true, 40, false);
        _kind(RH_REACT_GET, true, true, 20, false);
        _kind(RH_VOTE_GIVE, true, true, 60, false);
        _kind(RH_VOTE_GET, true, true, 30, false);
        _kind(RH_FOLLOW, true, true, 10, false);
        _kind(RH_BE_FOLLOWED, true, true, 10, false);
        _kind(RH_WATCH_TOKEN, true, true, 5, false);
        _kind(RH_CONNECT_WALLET, true, true, 1, false);
        _kind(RH_CUSTOMIZE, true, true, 1, false);
        _kind(RH_SEND_CALL, true, true, 20, false);
        _kind(RH_HOP_ON, true, true, 30, false);
        _kind(RH_COMMUNITY_FOUNDER, true, true, 1, false);
        _kind(RH_DAILY, true, true, 0, false);
        // uncapped, outside the social budget, in the race
        _kind(RH_CALL_X, false, true, 0, false);
        _kind(RH_CALL_HOLD, false, true, 0, false);
        _kind(RH_HOP_HOLD, false, true, 0, false);
        // not Send Power, never in the race
        _kind(RH_COMMXP, false, false, 0, true);
        _kind(RH_CONVXP, false, false, 0, true);
        _kind(RH_COMMACT, false, false, 0, true);
        _kind(RH_SQUADXP, false, false, 0, true);
        _kind(RH_DECAY, false, false, 0, true);
        (bytes32[] memory kinds,) = views.rhPointKinds();
        // the site's 25, then the game's table (RhPointsGame.t.sol checks those)
        assertEq(kinds.length, 25 + LibSendPower.kinds().length);

        RhPointsConfigView memory c = views.rhPointsConfig();
        assertEq(c.firstWeek, WEEK0);
        assertEq(c.eventCap, 73_762);
        assertEq(c.socialDayCap, 73_762);
        assertEq(c.maxLevel, 381);
    }

    function test_PriceKindsAreNotPayable() public {
        // the swap reward needs a USD price, the tracker is the website's
        vm.expectRevert(abi.encodeWithSelector(RhUnknownPointKind.selector, bytes32("swap")));
        pay(alice, "swap", 450, r("swap", 1));
        vm.expectRevert(abi.encodeWithSelector(RhUnknownPointKind.selector, bytes32("track_wallet")));
        pay(alice, "track_wallet", 45, r("track", 1));
    }

    function test_InitMarksOnlyTheTapsRelayable() public view {
        assertTrue(t.rhPointsTestRelayable(RhPointsFacet.rhCheckIn.selector));
        assertTrue(t.rhPointsTestRelayable(RhPointsFacet.rhEggCommit.selector));
        assertTrue(t.rhPointsTestRelayable(RhPointsFacet.rhEggReveal.selector));
        assertTrue(t.rhPointsTestRelayable(RhPointsFacet.rhEggPayUnpaid.selector));
        assertFalse(t.rhPointsTestRelayable(RhPointsFacet.rhSettleDecay.selector));
        assertFalse(t.rhPointsTestRelayable(RhPointsFacet.rhSettleWeek.selector));
        assertFalse(t.rhPointsTestRelayable(RhPointsFacet.rhEggSetHashes.selector));
        assertFalse(t.rhPointsTestRelayable(RhPointsFacet.rhSetPointKind.selector));
        assertFalse(t.rhPointsTestRelayable(RhPointsFacet.rhSetHouse.selector));
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        RhPointsInit again = new RhPointsInit();
        vm.expectRevert(RhPointsAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RhPointsInit.initRhPoints, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRhPoints();
    }

    function test_OwnerRetunesAKind() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        pts.rhSetPointKind(RH_POST, true, true, 41, false);
        pts.rhSetPointKind(RH_POST, true, true, 41, false);
        _kind(RH_POST, true, true, 41, false);
        (bytes32[] memory kinds,) = views.rhPointKinds();
        assertEq(kinds.length, 25 + LibSendPower.kinds().length, "re-tuning adds no second entry");
    }

    // ------------------------------------------------------------------
    // award, step by step (awardPoints, server.js:4597-4658)
    // ------------------------------------------------------------------

    function test_ZeroBaseOrNoAccountPaysNothing() public {
        assertEq(pay(alice, RH_POST, 0, r("p", 1)), 0);
        assertEq(pay(0, RH_POST, 75, r("p", 1)), 0);
        assertFalse(views.rhRefSpent(r("p", 1)), "nothing was recorded");
        assertEq(stored(alice), 0);
    }

    function test_ARefPaysOnce() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsAwarded(alice, RH_POST, r("p", 1), 75, 75, 100);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 75);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 0, "the same ref again");
        assertEq(pay(bob, RH_POST, 75, r("p", 1)), 0, "a ref is global, like the site's unique index");
        assertTrue(views.rhRefSpent(r("p", 1)));
        assertEq(stored(alice), 75);
        assertEq(t.rhPointsTestDayCount(alice, RH_POST), 1);
        // no ref: never deduped
        assertEq(pay(alice, RH_CALL_X, 170, bytes32(0)), 170);
        assertEq(pay(alice, RH_CALL_X, 170, bytes32(0)), 170);
    }

    function test_TheDailyCountCapLeavesTheRefUnspent() public {
        for (uint256 i; i < 40; ++i) assertEq(pay(alice, RH_POST, 75, r("p", i)), 75);
        assertEq(t.rhPointsTestDayCount(alice, RH_POST), 40);
        assertEq(pay(alice, RH_POST, 75, r("p", 40)), 0, "the 41st post today");
        assertFalse(views.rhRefSpent(r("p", 40)), "capped: no row, the ref stays unspent");
        assertEq(t.rhPointsTestDayCount(alice, RH_POST), 40);
        assertEq(stored(alice), 3_000);
        // other kinds and other accounts are not affected
        assertEq(pay(alice, RH_COMMENT, 24, r("c", 1)), 24);
        assertEq(pay(bob, RH_POST, 75, r("bp", 1)), 75);
        // a new UTC day opens the count again, and the capped ref pays then
        warpDay(1, 1);
        assertEq(pay(alice, RH_POST, 75, r("p", 40)), 75);
    }

    function test_TheEventCapAndTheBudgetClampOneAward() public {
        t.rhPointsTestLiveCommunity(alice, true); // 10×
        // 10,000 × 10 = 100,000 → 73,762 (PTS_EVENT_CAP)
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsAwarded(alice, RH_CALL_X, r("x", 1), 10_000, 73_762, 1_000);
        assertEq(pay(alice, RH_CALL_X, 10_000, r("x", 1)), 73_762);
        // a caller's own budget clamps after the boost
        assertEq(t.rhPointsTestAward(alice, RH_CALL_X, 1_000, r("x", 2), 500, 0), 500);
        assertEq(t.rhPointsTestAward(alice, RH_CALL_X, 10, r("x", 3), 500, 0), 100, "under the budget");
        assertEq(stored(alice), 73_762 + 500 + 100);
    }

    function test_RoundingIsHalfUpAndNeverBelowOne() public {
        t.rhPointsTestArcade(alice, 150, uint64(T0 + 1 days)); // 1.5×
        assertEq(pay(alice, RH_CALL_X, 15, r("x", 1)), 23, "22.5 rounds up");
        assertEq(pay(alice, RH_CALL_X, 1, r("x", 2)), 2, "1.5 rounds up");
        assertEq(pay(bob, RH_CALL_X, 1, r("x", 3)), 1);
    }

    function test_TheStackAddsItsBoosts() public {
        RhStackView memory v = views.rhBoostStack(alice);
        assertEq(v.total100, 100);
        t.rhPointsTestLiveCommunity(alice, true);
        t.rhPointsTestLiveCommunity(alice, true); // two live communities still add 9× once
        t.rhPointsTestArcade(alice, 300, uint64(T0 + 1 hours));
        t.rhPointsTestWeekly(alice, 500, uint64(T0 + 2 hours));
        // 1 + (10 − 1) + (3 − 1) + (5 − 1) = 16×
        v = views.rhBoostStack(alice);
        assertEq(v.total100, 1_600);
        assertEq(v.community100, 1_000);
        assertEq(v.liveCommunities, 2);
        assertEq(v.arcade100, 300);
        assertEq(v.arcadeUntil, T0 + 1 hours);
        assertEq(v.weekly100, 500);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 1_200);
        // the arcade boost runs out: 1 + 9 + 4 = 14×
        vm.warp(T0 + 1 hours);
        assertEq(pay(alice, RH_POST, 75, r("p", 2)), 1_050);
        v = views.rhBoostStack(alice);
        assertEq(v.arcade100, 100);
        assertEq(v.arcadeUntil, 0);
        vm.warp(T0 + 2 hours);
        t.rhPointsTestLiveCommunity(alice, false);
        assertEq(views.rhBoostStack(alice).total100, 1_000, "one community is still live");
        t.rhPointsTestLiveCommunity(alice, false);
        assertEq(views.rhBoostStack(alice).total100, 100);
    }

    function test_TheSocialBudgetSqueezesToAZeroRow() public {
        t.rhPointsTestLiveCommunity(alice, true); // 10×
        // the founder bonus fills the whole day's social budget on its own
        assertEq(pay(alice, RH_COMMUNITY_FOUNDER, 15_000, r("f", 1)), 73_762);
        assertEq(t.rhPointsTestSocialPaid(alice), 73_762);
        uint256 race = views.rhWeekScoreOf(WEEK0, alice);
        assertEq(race, 15_000);

        // a post now pays 0, but the action happened: the ref is spent, the count moves, the race counts its base
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsAwarded(alice, RH_POST, r("p", 1), 75, 0, 1_000);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 0);
        assertTrue(views.rhRefSpent(r("p", 1)));
        assertEq(t.rhPointsTestDayCount(alice, RH_POST), 1);
        assertEq(views.rhWeekScoreOf(WEEK0, alice), race + 75);
        assertEq(stored(alice), 73_762);

        // kinds outside the budget still pay in full
        assertEq(pay(alice, RH_CALL_X, 170, r("x", 1)), 1_700);

        // the next UTC day the budget is open again; the spent ref stays spent
        warpDay(1, 0);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 0);
        assertEq(pay(alice, RH_POST, 75, r("p", 2)), 750);
    }

    function test_APartlyFullBudgetPaysWhatRoomIsLeft() public {
        t.rhPointsTestLiveCommunity(alice, true);
        assertEq(t.rhPointsTestAward(alice, RH_COMMUNITY_FOUNDER, 15_000, r("f", 1), 73_662, 0), 73_662);
        (uint256 paid, uint256 cap) = views.rhSocialToday(alice);
        assertEq(paid, 73_662);
        assertEq(cap, 73_762);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 100, "750 squeezed to the 100 left");
        assertEq(pay(alice, RH_POST, 75, r("p", 2)), 0);
    }

    function test_AnEggSqueezedOutRecordsNothing() public {
        t.rhPointsTestLiveCommunity(alice, true);
        pay(alice, RH_COMMUNITY_FOUNDER, 15_000, r("f", 1));
        bytes32 eggRef = LibRhPoints.ref(RH_EGG, alice, 7);
        assertEq(pay(alice, RH_EGG, 20, eggRef), 0);
        assertFalse(views.rhRefSpent(eggRef), "no zero row for an egg: the find pays later");
        assertEq(t.rhPointsTestDayCount(alice, RH_EGG), 0);
        assertEq(views.rhWeekScoreOf(WEEK0, alice), 15_000, "and the race does not count it");
        warpDay(1, 0);
        assertEq(pay(alice, RH_EGG, 20, eggRef), 200);
    }

    function test_TheRaceCountsTheUnscaledBase() public {
        // a size-scaled call: base 1,200 (×10 size), compBase 120
        assertEq(t.rhPointsTestAward(alice, RH_SEND_CALL, 1_200, r("call", 1), 0, 120), 1_200);
        assertEq(views.rhWeekScoreOf(WEEK0, alice), 120);
        // a compBase above the base never scores more than the base
        t.rhPointsTestAward(alice, RH_SEND_CALL, 100, r("call", 2), 0, 5_000);
        assertEq(views.rhWeekScoreOf(WEEK0, alice), 220);
        // boosts never reach the race
        t.rhPointsTestLiveCommunity(alice, true);
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 750);
        assertEq(views.rhWeekScoreOf(WEEK0, alice), 295);
    }

    function test_LedgerOnlyKindsAreNotSendPower() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhXpRecorded(alice, RH_COMMXP, r("cx", 1), 500, 500);
        assertEq(pay(alice, RH_COMMXP, 500, r("cx", 1)), 500, "the base comes back for the caller's own ledger");
        assertEq(pay(alice, RH_COMMXP, 500, r("cx", 1)), 0, "deduped by ref");
        assertEq(t.rhPointsTestAward(alice, RH_SQUADXP, 500, r("sx", 1), 200, 0), 200, "clamped to the budget");
        t.rhPointsTestLiveCommunity(alice, true);
        assertEq(pay(alice, RH_CONVXP, 30, r("vx", 1)), 30, "no stack");
        assertEq(stored(alice), 0, "never Send Power");
        assertEq(views.rhWeekScoreOf(WEEK0, alice), 0, "never in the race");
        assertEq(t.rhPointsTestSocialPaid(alice), 0);
        assertEq(views.rhAllTimePlace(alice), 0);
        assertEq(pay(alice, RH_DECAY, 1_000, r("d", 1)), 1_000);
        assertEq(stored(alice), 0, "a stray decay award adds nothing either");
    }

    // ------------------------------------------------------------------
    // levels and titles (server.js:2259-2297)
    // ------------------------------------------------------------------

    function _level(uint256 level, uint256 xp) internal view {
        assertEq(views.rhXpForLevel(level), xp, "threshold");
        assertEq(views.rhLevelForXp(xp), level, "at the threshold");
        assertEq(views.rhLevelForXp(xp - 1), level - 1, "one short");
    }

    function test_LevelThresholdsAreTheSites() public view {
        // the thresholds the site documents (inventory C2)
        _level(2, 83);
        _level(5, 388);
        _level(10, 1_154);
        _level(20, 4_470);
        _level(25, 7_842);
        _level(30, 13_363);
        _level(40, 37_224);
        _level(50, 101_333);
        _level(60, 273_742);
        _level(70, 737_627);
        _level(80, 1_986_068);
        _level(90, 5_346_332);
        _level(99, 13_034_431);
        _level(100, 14_391_160);
        _level(110, 38_737_661);
        _level(120, 104_273_167);
        _level(125, 171_077_457);
        _level(150, 2_033_749_558);
        assertEq(views.rhXpForLevel(1), 0);
        assertEq(views.rhXpForLevel(0), 0);
        assertEq(views.rhLevelForXp(0), 1);
        assertEq(views.rhXpForLevel(70) / 10, RH_EVENT_CAP, "PTS_EVENT_CAP is a tenth of level 70");
    }

    function test_TheLevelTableRisesToItsLastEntry() public {
        uint256 prev;
        for (uint256 level = 2; level <= RH_MAX_LEVEL; ++level) {
            uint256 xp = views.rhXpForLevel(level);
            assertGt(xp, prev);
            prev = xp;
        }
        assertEq(prev, 17_469_758_649_305_526_272, "level 381, the last threshold under 2^64");
        assertEq(views.rhLevelForXp(prev), RH_MAX_LEVEL);
        assertEq(views.rhLevelForXp(type(uint256).max), RH_MAX_LEVEL, "past the table reads as its last level");
        vm.expectRevert(abi.encodeWithSelector(RhLevelOutOfTable.selector, 382));
        views.rhXpForLevel(382);
    }

    function test_TitlesChangeAtTheSitesLevels() public view {
        assertEq(views.rhTitleForLevel(1), "Fresh Sender");
        assertEq(views.rhTitleForLevel(4), "Fresh Sender");
        assertEq(views.rhTitleForLevel(5), "Coin Curious");
        assertEq(views.rhTitleForLevel(10), "Send Apprentice");
        assertEq(views.rhTitleForLevel(19), "Send Apprentice");
        assertEq(views.rhTitleForLevel(20), unicode"Rocket Rider 🚀");
        assertEq(views.rhTitleForLevel(30), "Send Sergeant");
        assertEq(views.rhTitleForLevel(40), unicode"Diamond Hands 💎");
        assertEq(views.rhTitleForLevel(50), "Rocket Commander");
        assertEq(views.rhTitleForLevel(60), "Send Sensei");
        assertEq(views.rhTitleForLevel(70), "Wealth Wizard");
        assertEq(views.rhTitleForLevel(80), "Send Lord");
        assertEq(views.rhTitleForLevel(90), "Send God");
        assertEq(views.rhTitleForLevel(99), "Send God");
        assertEq(views.rhTitleForLevel(100), unicode"Biggest Sender 👑");
        assertEq(views.rhTitleForLevel(110), unicode"Send Deity ✨");
        assertEq(views.rhTitleForLevel(125), unicode"Eternal Sender ♾️");
        assertEq(views.rhTitleForLevel(149), unicode"Eternal Sender ♾️");
        assertEq(views.rhTitleForLevel(150), unicode"Sender Singularity 🌌");
        assertEq(views.rhTitleForLevel(381), unicode"Sender Singularity 🌌");
    }

    function test_ThePointsViewShowsTheLevel() public {
        pay(alice, RH_CALL_X, 1_153, r("x", 1));
        RhPointsView memory v = views.rhPoints(alice);
        assertEq(v.points, 1_153);
        assertEq(v.stored, 1_153);
        assertEq(v.level, 9);
        assertEq(v.title, "Coin Curious");
        assertEq(v.levelXp, views.rhXpForLevel(9));
        assertEq(v.nextLevelXp, 1_154);
        assertEq(v.weekScore, 1_153);
        pay(alice, RH_CALL_X, 1, r("x", 2));
        v = views.rhPoints(alice);
        assertEq(v.level, 10);
        assertEq(v.title, "Send Apprentice");
        assertEq(views.rhPointsOf(alice), 1_154);
    }

    // ------------------------------------------------------------------
    // check-in (server.js:18267-18286)
    // ------------------------------------------------------------------

    uint256 private constant MIDNIGHT = (DAY0 + 1) * 1 days; // the first 00:00 UTC after T0

    /// @dev Every daily thing resets at 00:00 UTC (the owner, 2026-12-13).
    function test_CheckInPaysOncePerUtcDay() public {
        bytes32 ref0 = LibRhPoints.ref(RH_DAILY, alice, DAY0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsAwarded(alice, RH_DAILY, ref0, 60, 60, 100);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhCheckedIn(alice, 60, MIDNIGHT);
        (bool checkedIn, uint256 awarded, uint256 nextAt) = checkIn(aliceW);
        assertTrue(checkedIn);
        assertEq(awarded, 60);
        assertEq(nextAt, MIDNIGHT);
        assertTrue(views.rhRefSpent(ref0), "ref daily:<account>:<UTC day>");

        // one second short of midnight: only the visit is stamped
        vm.warp(MIDNIGHT - 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhCheckInRefused(alice, MIDNIGHT);
        (checkedIn, awarded, nextAt) = checkIn(aliceW);
        assertFalse(checkedIn);
        assertEq(awarded, 0);
        assertEq(nextAt, MIDNIGHT);
        RhPresence memory p = t.rhPointsTestPresence(alice);
        assertEq(p.checkinAt, T0, "a refused tap never moves the check-in stamp");
        assertEq(p.visitAt, MIDNIGHT - 1);
        assertEq(stored(alice), 60);

        // 00:00 UTC, twelve hours after the last one: a new day
        vm.warp(MIDNIGHT);
        (checkedIn, awarded, nextAt) = checkIn(aliceW);
        assertTrue(checkedIn);
        assertEq(awarded, 60);
        assertEq(nextAt, MIDNIGHT + 1 days);
        assertTrue(views.rhRefSpent(LibRhPoints.ref(RH_DAILY, alice, DAY0 + 1)));
        assertEq(stored(alice), 120);
    }

    function test_CheckInLateOneDayAndEarlyTheNextBothPayAndNeverTwiceInADay() public {
        warpDay(0, 1 days - 60); // 23:59 UTC
        (bool checkedIn,,) = checkIn(aliceW);
        assertTrue(checkedIn);
        warpDay(1, 60); // 00:01 UTC: a new day
        (bool again, uint256 awarded, uint256 nextAt) = checkIn(aliceW);
        assertTrue(again);
        assertEq(awarded, 60);
        assertEq(nextAt, (DAY0 + 2) * 1 days);
        warpDay(1, 1 days - 1);
        (again, awarded,) = checkIn(aliceW);
        assertFalse(again, "that day's is spent");
        assertEq(stored(alice), 120);
    }

    function test_CheckInStateView() public {
        RhCheckInView memory v = views.rhCheckInState(alice);
        assertTrue(v.open);
        assertEq(v.nextAt, 0);
        assertFalse(v.showedUp);
        checkIn(aliceW);
        v = views.rhCheckInState(alice);
        assertFalse(v.open);
        assertEq(v.checkinAt, T0);
        assertEq(v.nextAt, MIDNIGHT);
        assertTrue(v.showedUp);
        vm.warp(MIDNIGHT - 1);
        assertFalse(views.rhCheckInState(alice).open);
        vm.warp(MIDNIGHT);
        v = views.rhCheckInState(alice);
        assertTrue(v.open, "open again at 00:00 UTC");
        assertEq(v.nextAt, 0);
        vm.warp(T0 + 24 hours + 15 minutes - 1);
        v = views.rhCheckInState(alice);
        assertTrue(v.open);
        assertTrue(v.showedUp, "the 15-minute slack");
        vm.warp(T0 + 24 hours + 15 minutes);
        assertFalse(views.rhCheckInState(alice).showedUp);
    }

    function test_CheckInIsOpenWhileReadOnly() public {
        t.rhPointsTestSetReadOnly(alice, uint64(T0 + 7 days));
        (bool checkedIn, uint256 awarded,) = checkIn(aliceW);
        assertTrue(checkedIn, "the route is deliberately ungated");
        assertEq(awarded, 60);
    }

    function test_CheckInNeedsAnAccount() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        pts.rhCheckIn();
    }

    function test_TheGameServerChecksInForAPlayer() public {
        vm.prank(operator);
        bytes memory ret = t.rhPointsTestRelay(alice, abi.encodeCall(RhPointsFacet.rhCheckIn, ()));
        (bool checkedIn, uint256 awarded,) = abi.decode(ret, (bool, uint256, uint256));
        assertTrue(checkedIn);
        assertEq(awarded, 60);
        assertEq(stored(alice), 60);
        assertEq(stored(bob), 0);
    }

    function test_CheckInTapsAreRateLimited() public {
        for (uint256 i; i < 20; ++i) checkIn(aliceW);
        uint256 window = 10 minutes;
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, alice, bytes32("rh.checkin"), (T0 / window + 1) * window));
        checkIn(aliceW);
        vm.warp((T0 / window + 1) * window);
        checkIn(aliceW);
    }

    function test_CheckInsPauseWithTheModule() public {
        admin.adminSetPaused(LibRhPoints.MODULE, true);
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhPoints.MODULE));
        pts.rhCheckIn();
        // awards from other modules and the settles keep running
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 75);
        pts.rhSettleDecay(alice);
        admin.adminSetPaused(LibRhPoints.MODULE, false);
        checkIn(aliceW);
    }

    function test_TodayCountsView() public {
        pay(alice, RH_POST, 75, r("p", 1));
        pay(alice, RH_POST, 75, r("p", 2));
        checkIn(aliceW);
        RhKindToday[] memory list = views.rhTodayCounts(alice);
        assertEq(list.length, 25 + LibSendPower.kinds().length);
        bool sawPost;
        bool sawDaily;
        for (uint256 i; i < list.length; ++i) {
            if (list[i].kind == RH_POST) {
                sawPost = true;
                assertEq(list[i].count, 2);
                assertEq(list[i].dailyCap, 40);
                assertTrue(list[i].social);
            }
            if (list[i].kind == RH_DAILY) {
                sawDaily = true;
                assertEq(list[i].count, 1);
                assertEq(list[i].dailyCap, 0);
            }
        }
        assertTrue(sawPost && sawDaily);
        (uint256 paid,) = views.rhSocialToday(alice);
        assertEq(paid, 210);
    }

    function test_AwardStillPaysWithoutThePointsFacets() public {
        // other modules' own tests run without this module's facets: award skips the settle self-call
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, pointsSelectors());
        cuts[1] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, pointsViewSelectors());
        cutIn(cuts, address(0), "");
        assertEq(pay(alice, RH_POST, 75, r("p", 1)), 75);
        warpDay(5, 0);
        assertEq(pay(alice, RH_POST, 75, r("p", 2)), 75);
        assertEq(stored(alice), 150);
    }

    // ------------------------------------------------------------------
    // soulbound
    // ------------------------------------------------------------------

    function _hasExactly(address facet, bytes4[] memory expected) internal view {
        bytes4[] memory got = loupe.facetFunctionSelectors(facet);
        assertEq(got.length, expected.length, "selector count");
        for (uint256 i; i < expected.length; ++i) {
            bool found;
            for (uint256 j; j < got.length; ++j) if (got[j] == expected[i]) found = true;
            assertTrue(found);
        }
    }

    function test_SendPowerCannotMoveBetweenAccounts() public {
        pay(alice, RH_POST, 75, r("p", 1));
        // the module's whole surface: nothing in it moves points from one account to another
        _hasExactly(loupe.facetAddress(RhPointsFacet.rhCheckIn.selector), pointsSelectors());
        _hasExactly(loupe.facetAddress(RhPointsViewFacet.rhPoints.selector), pointsViewSelectors());
        // Send Power is not an ERC-6909 item: the ledger has never heard of it
        for (uint256 id; id < 4; ++id) assertEq(ledger.balanceOf(aliceW, id), 0);
        // points belong to the account, not to a wallet: an ERC-6909 transfer of anything moves none
        mintTo(aliceW, 1, 1 ether);
        vm.prank(aliceW);
        ledger.transfer(bobW, 1, 1 ether);
        assertEq(stored(alice), 75);
        assertEq(stored(bob), 0);
    }
}
