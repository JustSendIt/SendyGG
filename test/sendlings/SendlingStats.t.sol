// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {SendlingStatsViewFacet, SendlingStatsView, SendlingStatsRules} from "../../contracts/sendlings/SendlingStatsViewFacet.sol";
import {SendlingStatsAdminFacet} from "../../contracts/sendlings/SendlingStatsAdminFacet.sol";
import {SendlingStatsInit} from "../../contracts/sendlings/SendlingStatsInit.sol";
import {SendlingPlayInit} from "../../contracts/sendlings/SendlingPlayInit.sol";
import {SendlingInfo} from "../../contracts/sendlings/SendlingViewFacet.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import "../../contracts/sendlings/libraries/LibSendling.sol";
import "../../contracts/sendlings/libraries/LibSendlingStats.sol";
import "../../contracts/sendlings/libraries/LibSendlingPlay.sol";

/// @dev TEST ONLY. Puts a Sendling back as it stood before the stats module (no start, its old Friendship), so the
///      one-time move can be run over it.
contract StatsTestFacet {
    function stTestForget(uint256 id) external {
        delete LibSendlingStats.s().stats[id];
    }

    /// @dev Stands an adopted Sendling where adoption left it before born at zero: at its roll's level, with that XP as
    ///      start XP.
    function stTestRolledBirth(uint256 id) external {
        uint256 xp = LibSendling.xpForLevel(LibSendlingStats.s().stats[id].baseLevel);
        LibSendling.s().sendlings[id].xp = uint64(xp);
        LibSendlingStats.s().stats[id].startXp = uint64(xp);
    }

    function stTestOld(uint256 id, uint32 friendship, uint64 xp) external {
        SendlingRecord storage r = LibSendling.s().sendlings[id];
        r.friendship = friendship;
        r.friendAt = uint64(block.timestamp);
        r.xp = xp;
        delete LibSendlingStats.s().stats[id];
    }
}

/// @dev Every Sendling's stats (contracts/sendlings/SENDLINGSTATS.md): pat points (a point a UTC day, a week's grace,
///      then a point a day down to 0), the start level rolled 1–10 and the base Shine it sets, the Sendlands' skills
///      with each wearable raising one by its rarity, and the one-time move of the Sendlings already adopted, which
///      keeps every level and XP.
contract SendlingStatsTest is GroupFixture, ISendlingStatsEvents {
    SendlingStatsViewFacet internal stv;
    SendlingStatsAdminFacet internal sta;
    StatsTestFacet internal stt;

    uint256 internal constant DAY0 = 20_000 days; // a UTC midnight

    function setUp() public {
        setUpGroup();
        vm.warp(DAY0 + 1 hours);
        IDiamond.FacetCut[] memory t = new IDiamond.FacetCut[](1);
        bytes4[] memory ts = new bytes4[](3);
        ts[0] = StatsTestFacet.stTestForget.selector;
        ts[1] = StatsTestFacet.stTestOld.selector;
        ts[2] = StatsTestFacet.stTestRolledBirth.selector;
        t[0] = IDiamond.FacetCut(address(new StatsTestFacet()), ADD, ts);
        cutIn(t, address(0), "");
        stv = SendlingStatsViewFacet(diamond);
        sta = SendlingStatsAdminFacet(diamond);
        stt = StatsTestFacet(diamond);
    }

    /// @dev The stats module, cut in as world.json does (its init moves the Sendlings adopted so far).
    function cutStats(bool raise) internal {
        IDiamond.FacetCut[] memory c = new IDiamond.FacetCut[](2);
        bytes4[] memory v = new bytes4[](7);
        v[0] = SendlingStatsViewFacet.sendlingStatsOf.selector;
        v[1] = SendlingStatsViewFacet.sendlingSkillsOf.selector;
        v[2] = SendlingStatsViewFacet.sendlingStatsChoicesOf.selector;
        v[3] = SendlingStatsViewFacet.sendlingStatsRules.selector;
        v[4] = SendlingStatsViewFacet.wardrobeTypeSkillOf.selector;
        v[5] = SendlingStatsViewFacet.wardrobeTypeSkillsOf.selector;
        v[6] = SendlingStatsViewFacet.sendlingStatsMigration.selector;
        bytes4[] memory a = new bytes4[](1);
        a[0] = SendlingStatsAdminFacet.sendlingStatsSetTypeSkills.selector;
        c[0] = IDiamond.FacetCut(address(new SendlingStatsViewFacet()), ADD, v);
        c[1] = IDiamond.FacetCut(address(new SendlingStatsAdminFacet()), ADD, a);
        cutIn(c, address(new SendlingStatsInit()), abi.encodeCall(SendlingStatsInit.initSendlingStats, (raise)));
    }

    function pats(uint256 id) internal view returns (uint256) {
        return slv.sendlingFriendshipOf(id);
    }

    /// @dev `wallet`'s Send ID plays and earns game XP today: its active Sendling `id` gets today's Frenship point.
    function pat(address wallet, uint256 id) internal returns (uint256) {
        return play(wallet == alice ? aliceId : wallet == bob ? bobId : carolId, id);
    }

    /// @dev A bought box opened and settled, and the choice of its ten with the lowest start level (its stake is the
    ///      smallest, so a wallet adopts several).
    function adoptLow(address wallet) internal returns (uint256 id, uint256 level) {
        vm.prank(wallet);
        id = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        openAndSettle(wallet, id);
        (uint8[10] memory levels,) = stv.sendlingStatsChoicesOf(id);
        uint256 best;
        for (uint256 i = 1; i < 10; ++i) if (levels[i] < levels[best]) best = i;
        vm.prank(wallet);
        sl.sendlingAdopt(id, best);
        level = levels[best];
    }

    // ------------------------------------------------------------------
    // pat points
    // ------------------------------------------------------------------

    function test_PatPointsStartAtZero() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        assertEq(pats(id), 0, "a new Sendling's pat points");
        assertEq(stv.sendlingStatsOf(id).pats, 0);
    }

    function test_FirstPatOfTheDayAddsAPoint() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        assertEq(pat(alice, id), 1, "the first pat of the day");
        assertEq(pats(id), 1);
    }

    /// @dev "if users play and earn XP within that 24 hours period they get a point": XP twice in one UTC day gives the
    ///      point once; the next day's play gives the next.
    function test_DailyCap_XpTwiceInADayGivesOnePoint() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        pat(alice, id); // 01:00: XP, a point
        vm.warp(DAY0 + 13 hours); // 13:00, the same UTC day: more XP
        slt.slTestPlayed(aliceId, 20);
        vm.expectRevert(abi.encodeWithSelector(SendlingPlayedToday.selector, id, DAY0 + 1 days));
        play_.sendlingPlayCredit(id);
        assertEq(pats(id), 1, "one point that day");
        vm.warp(DAY0 + 1 days + 1);
        assertEq(pat(alice, id), 2, "the next day's play");
    }

    /// @dev Patted every day for five days, then left: nothing goes for the week after the last pat; then one point
    ///      every 24 hours, down to 0 and never below.
    function test_Decay_AWeeksGraceThenAPointADayFloorZero() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        for (uint256 d; d < 5; ++d) {
            vm.warp(DAY0 + d * 1 days + 1 hours);
            pat(alice, id);
        }
        uint256 last = DAY0 + 4 days + 1 hours;
        assertEq(pats(id), 5, "five days, five points");
        vm.warp(last + 7 days);
        assertEq(pats(id), 5, "a full week without a pat: nothing lost yet");
        SendlingStatsView memory v = stv.sendlingStatsOf(id);
        assertEq(v.fallsFrom, last + 7 days, "falls from a week after the last pat");
        assertFalse(v.falling, "not falling at the week's end");
        vm.warp(last + 8 days - 1);
        assertEq(pats(id), 5, "nothing until a full day past the week");
        assertTrue(stv.sendlingStatsOf(id).falling, "falling once the week is over");
        vm.warp(last + 8 days);
        assertEq(pats(id), 4, "one point at 8 days");
        vm.warp(last + 9 days);
        assertEq(pats(id), 3, "two at 9 days");
        vm.warp(last + 12 days);
        assertEq(pats(id), 0, "five at 12 days");
        vm.warp(last + 40 days);
        assertEq(pats(id), 0, "never below 0");
    }

    /// @dev A pat after points were lost banks what is left, adds its point and starts a new week's grace.
    function test_Decay_APatBanksWhatIsLeftAndRestartsTheWeek() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        for (uint256 d; d < 4; ++d) {
            vm.warp(DAY0 + d * 1 days + 1 hours);
            pat(alice, id);
        }
        uint256 last = DAY0 + 3 days + 1 hours;
        vm.warp(last + 9 days); // two lost: 2 left
        assertEq(pat(alice, id), 3, "2 left, plus today's point");
        vm.warp(block.timestamp + 7 days);
        assertEq(pats(id), 3, "a new week's grace from this pat");
        vm.warp(block.timestamp + 1 days);
        assertEq(pats(id), 2);
    }

    /// @dev A Friendship treat adds points, but only a pat moves the week's clock.
    function test_Decay_ATreatAddsButDoesNotRestartTheWeek() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        pat(alice, id); // 1, at DAY0 + 1 h
        sladmin.sendlingMintTreats(SL_TREAT_FRIEND_BIG, alice, 1);
        vm.warp(DAY0 + 1 hours + 9 days); // one lost: 0 (floor)
        assertEq(pats(id), 0);
        vm.prank(alice);
        jobs.sendlingFeedTreat(id, SL_TREAT_FRIEND_BIG);
        assertEq(pats(id), 5, "the treat's five");
        vm.warp(block.timestamp + 1 days);
        assertEq(pats(id), 4, "still falling: a treat is no pat");
    }

    // ------------------------------------------------------------------
    // the start level and base Shine
    // ------------------------------------------------------------------

    /// @dev Every Sendling starts at a level rolled 1–10 from its box: each choice its own, all ten values reached.
    function testFuzz_StartLevelIsOneToTen(bytes32 seed, uint8 choice) public pure {
        uint256 level = LibSendlingStats.startLevelOf(seed, choice % 10);
        assertGe(level, 1);
        assertLe(level, 10);
    }

    function test_StartLevelsCoverOneToTen() public pure {
        bool[11] memory seen;
        for (uint256 i; i < 200; ++i) seen[LibSendlingStats.startLevelOf(keccak256(abi.encode(i)), i % 10)] = true;
        for (uint256 l = 1; l <= 10; ++l) assertTrue(seen[l], "every level from 1 to 10 is rolled");
        assertFalse(seen[0], "never 0");
    }

    /// @dev Born at zero: adopting starts the Sendling at level 1 with 0 XP and no start XP; the 1–10 its choice rolled
    ///      is its rarity: its base level, its base Shine and the band of its stake.
    function test_AdoptStartsAtLevelOneAndTheRollIsItsRarity() public {
        cutStats(true);
        vm.prank(alice);
        uint256 id = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        openAndSettle(alice, id);
        (uint8[10] memory levels, uint256[10] memory shine) = stv.sendlingStatsChoicesOf(id);
        for (uint256 i; i < 10; ++i) {
            assertEq(shine[i], 300 + 30 * uint256(levels[i]), "base Shine of each choice");
            assertEq(slv.sendlingChoices(id)[i].shine, shine[i], "the choices view shows the same base Shine");
            assertEq(stakeOf(id, i), STAKE_UNIT * LibSendling.stakeBand(shine[i]), "its stake is its base Shine's band");
        }
        uint256 pick;
        for (uint256 i = 1; i < 10; ++i) if (levels[i] < levels[pick]) pick = i;
        uint256 level = levels[pick];
        vm.expectEmit(true, false, false, true, diamond);
        emit SendlingStartLevel(id, uint8(level), 0, 300 + 30 * level);
        vm.prank(alice);
        sl.sendlingAdopt(id, pick);
        SendlingInfo memory v = info(id);
        assertEq(v.level, 1, "level 1");
        assertEq(v.xp, 0, "0 XP");
        assertEq(v.baseShine, 300 + 30 * level, "base Shine from its roll");
        assertEq(v.minFuel, STAKE_UNIT * LibSendling.stakeBand(300 + 30 * level));
        SendlingStatsView memory s = stv.sendlingStatsOf(id);
        assertEq(s.baseLevel, level, "its roll is its base level");
        assertEq(s.startXp, 0, "no start XP");
        assertEq(s.baseShine, 300 + 30 * level);
    }

    /// @dev A higher start level sets a higher base Shine.
    function test_BaseShineRisesWithTheStartLevel() public pure {
        for (uint256 l = 1; l < 10; ++l) assertGt(LibSendlingStats.baseShineOf(l + 1), LibSendlingStats.baseShineOf(l));
        assertEq(LibSendlingStats.baseShineOf(1), 330);
        assertEq(LibSendlingStats.baseShineOf(10), 600);
    }

    /// @dev A Send-off passes on only XP its Sendling earned, never its start XP (boxes can't be farmed for XP).
    function test_SendOffPassesOnlyEarnedXp() public {
        cutStats(true);
        (uint256 heir,) = adoptLow(alice);
        (uint256 gone,) = adoptLow(alice);
        stt.stTestRolledBirth(gone); // adopted before born at zero: start XP from its roll
        uint256 startGone = stv.sendlingStatsOf(gone).startXp;
        slt.slTestSetXp(gone, uint64(startGone + 123)); // it earned 123
        uint256 before = info(heir).xp;
        vm.prank(alice);
        fuel.sendlingSendOff(gone, heir);
        assertEq(info(heir).xp, before + 123, "only the 123 it earned");
    }

    /// @dev A lapsed opening's one forced choice is its lowest start level.
    function test_ForcedChoiceIsTheLowestStartLevel() public pure {
        for (uint256 k; k < 20; ++k) {
            bytes32 seed = keccak256(abi.encode("seed", k));
            uint256 low = 11;
            uint256 at;
            for (uint256 i; i < 10; ++i) {
                uint256 l = LibSendlingStats.startLevelOf(seed, i);
                if (l < low) (low, at) = (l, i);
            }
            assertEq(_forced(seed), at);
        }
    }

    function _forced(bytes32 seed) private pure returns (uint256) {
        SendlingBatch storage b;
        assembly {
            b.slot := 0
        }
        return LibSendling.forcedChoice(seed, b);
    }

    // ------------------------------------------------------------------
    // skills and wearables
    // ------------------------------------------------------------------

    /// @dev Every Sendling has the same thirteen skills from the same base.
    function test_EverySendlingHasTheSameSkillsFromTheSameBase() public {
        cutStats(true);
        uint256 a = adopt(alice, 0);
        uint256 b = adopt(bob, 3);
        (uint256[13] memory sa, uint256[13] memory ba) = stv.sendlingSkillsOf(a);
        (uint256[13] memory sb,) = stv.sendlingSkillsOf(b);
        for (uint256 k; k < 13; ++k) {
            assertEq(sa[k], 10, "the base");
            assertEq(sb[k], sa[k], "the same for every Sendling");
            assertEq(ba[k], 0);
        }
        SendlingStatsRules memory rules = stv.sendlingStatsRules();
        assertEq(rules.names[0], "Attack");
        assertEq(rules.names[12], "Spirit");
        assertEq(rules.baseSkill, 10);
        assertEq(rules.patGrace, 7 days);
        for (uint256 t = 1; t < 6; ++t) assertGt(rules.tierBoost[t], rules.tierBoost[t - 1], "rarer adds more");
    }

    /// @dev A wearable raises its one skill by its rarity: the owner's skill once set, and the boost grows with the tier.
    function test_EachWearableRaisesOneSkillByItsRarity() public {
        cutStats(true);
        uint256 id = adopt(alice, 0);
        uint256[] memory ts = new uint256[](3);
        uint8[] memory sk = new uint8[](3);
        (ts[0], ts[1], ts[2]) = (CAP, SHADES, CROWN);
        (sk[0], sk[1], sk[2]) = (LibSendlingStats.FISHING, LibSendlingStats.FISHING, LibSendlingStats.MAGIC);
        vm.expectEmit(true, false, false, true, diamond);
        emit SendlingStatsTypeSkill(CAP, LibSendlingStats.FISHING);
        sta.sendlingStatsSetTypeSkills(ts, sk);
        give(alice, CAP, 1);
        give(alice, SHADES, 1);
        give(alice, PANTS, 1);
        wear(alice, id, HEAD, CAP); // common: +1 Fishing
        wear(alice, id, EYES, SHADES); // uncommon: +2 Fishing
        wear(alice, id, BODY, PANTS); // common, not set: its slot's default (body: Defence) +1
        (uint256[13] memory skills, uint256[13] memory boosts) = stv.sendlingSkillsOf(id);
        assertEq(boosts[LibSendlingStats.FISHING], 3, "common 1 + uncommon 2");
        assertEq(skills[LibSendlingStats.FISHING], 13);
        assertEq(boosts[LibSendlingStats.DEFENCE], 1, "an unset type raises its slot's default");
        uint256 sum;
        for (uint256 k; k < 13; ++k) sum += boosts[k];
        assertEq(sum, 4, "each piece raises exactly one skill");
        SendlingStatsView memory v = stv.sendlingStatsOf(id);
        assertEq(v.pieceSkill[HEAD], LibSendlingStats.FISHING);
        assertEq(v.pieceBoost[HEAD], 1);
        assertEq(v.pieceBoost[EYES], 2);
        assertEq(v.pieceSkill[5], LibSendlingStats.NO_SKILL, "an empty slot");
        // the cosmic crown: +13 Magic
        takeOff(alice, id, HEAD);
        give(alice, CROWN, 1);
        wear(alice, id, HEAD, CROWN);
        (skills, boosts) = stv.sendlingSkillsOf(id);
        assertEq(boosts[LibSendlingStats.MAGIC], 13, "cosmic");
        assertEq(boosts[LibSendlingStats.FISHING], 2, "the shades still on");
        // the Shine is the base Shine plus what it wears (traits no longer count)
        SendlingInfo memory i = info(id);
        assertEq(i.shine, i.baseShine + i.wardrobeShine);
        assertEq(i.wardrobeShine, 1 + 2 + 50, "pants, shades, crown");
        assertEq(slv.sendlingShineOf(id), i.shine);
        assertEq(slv.sendlingKeptShineOf(id), i.shine, "nothing borrowed");
    }

    function test_BoostTables() public pure {
        uint256[6] memory shine = [uint256(1), 2, 5, 10, 20, 50];
        for (uint256 t; t < 6; ++t) assertEq(LibSendlingStats.boostOfShine(shine[t]), LibSendlingStats.boostOfTier(t), "a Season item by its Shine, as a tier");
        for (uint256 t = 1; t < 6; ++t) assertGt(LibSendlingStats.boostOfTier(t), LibSendlingStats.boostOfTier(t - 1));
        assertEq(LibSendlingStats.boostOfShine(7), 0);
        assertEq(LibSendlingStats.skillOfSeasonSlot(3), LibSendlingStats.MAGIC);
        assertEq(LibSendlingStats.skillOfSeasonSlot(2), LibSendlingStats.WARDING);
        assertEq(LibSendlingStats.skillOfSeasonSlot(6), LibSendlingStats.BRIDGING);
        assertEq(LibSendlingStats.skillOfSeasonSlot(7), LibSendlingStats.SPIRIT);
        assertEq(LibSendlingStats.defaultSkillOfSlots(uint16(1) << 10), LibSendlingStats.VITALITY, "feet");
        assertEq(LibSendlingStats.defaultSkillOfSlots((uint16(1) << 4) | (uint16(1) << 5)), LibSendlingStats.TRADING, "the first slot it fills");
    }

    /// @dev A type's skill is set once, by the owner, and fixed for good.
    function test_TypeSkillIsTheOwnersAndFixed() public {
        cutStats(true);
        uint256[] memory ts = new uint256[](1);
        uint8[] memory sk = new uint8[](1);
        ts[0] = CAP;
        sk[0] = LibSendlingStats.SPIRIT;
        vm.prank(alice);
        vm.expectRevert();
        sta.sendlingStatsSetTypeSkills(ts, sk);
        sta.sendlingStatsSetTypeSkills(ts, sk);
        (uint8 skill, uint256 boost, bool set) = stv.wardrobeTypeSkillOf(CAP);
        assertEq(skill, LibSendlingStats.SPIRIT);
        assertEq(boost, 1);
        assertTrue(set);
        sk[0] = LibSendlingStats.ATTACK;
        vm.expectRevert(abi.encodeWithSelector(SendlingStatsSkillFixed.selector, CAP, LibSendlingStats.SPIRIT));
        sta.sendlingStatsSetTypeSkills(ts, sk);
        ts[0] = 99;
        vm.expectRevert(abi.encodeWithSelector(SendlingStatsNoSuchType.selector, 99));
        sta.sendlingStatsSetTypeSkills(ts, sk);
        ts[0] = CROWN;
        sk[0] = 13;
        vm.expectRevert(abi.encodeWithSelector(SendlingStatsBadSkill.selector, 13));
        sta.sendlingStatsSetTypeSkills(ts, sk);
        vm.expectRevert(SendlingStatsBadList.selector);
        sta.sendlingStatsSetTypeSkills(ts, new uint8[](0));
        (uint8[] memory skills,, bool[] memory sets) = stv.wardrobeTypeSkillsOf(1, 500);
        assertEq(skills.length, 4, "every type, up to the last");
        assertTrue(sets[CAP - 1]);
        assertFalse(sets[CROWN - 1]);
        (,,, uint256 typesSet) = stv.sendlingStatsMigration();
        assertEq(typesSet, 1);
    }

    // ------------------------------------------------------------------
    // the one-time move of the Sendlings already adopted
    // ------------------------------------------------------------------

    /// @dev Sendlings adopted before the module (old Friendship, their own levels): with `raise`, each keeps its XP or
    ///      rises to the start level its box rolls, never falls; pat points go to 0; the level it ends at is its base
    ///      level; and its outfit, traits and name stay.
    function test_Migration_KeepsEveryLevelAndXpAndResetsPats() public {
        uint256 a = adopt(alice, 0);
        uint256 b = adopt(bob, 4);
        uint256 c = adopt(carol, 9);
        uint256 box = claimBox(); // a box not adopted yet
        stt.stTestOld(a, 63, 1_471); // level 6
        stt.stTestOld(b, 41, 17); // level 1
        stt.stTestOld(c, 48, 45_000); // level 31
        give(alice, CAP, 1);
        wear(alice, a, HEAD, CAP);
        SendlingInfo memory ia = info(a);
        uint256[3] memory ids = [a, b, c];
        uint256[3] memory xpBefore = [uint256(1_471), 17, 45_000];

        cutStats(true);

        uint256 raisedCount;
        for (uint256 i; i < 3; ++i) {
            SendlingInfo memory v = info(ids[i]);
            uint256 had = LibSendling.levelOf(xpBefore[i]);
            assertGe(v.xp, xpBefore[i], "XP never goes down");
            assertGe(v.level, had, "nobody loses a level");
            assertEq(v.friendship, 0, "pat points to 0");
            SendlingStatsView memory s = stv.sendlingStatsOf(ids[i]);
            assertEq(s.baseLevel, v.level, "the level it stands at is its base level");
            assertEq(v.baseShine, 300 + 30 * v.level);
            if (v.xp > xpBefore[i]) {
                ++raisedCount;
                assertEq(s.startXp, v.xp - xpBefore[i], "only what was added is start XP");
                assertEq(v.xp, LibSendling.xpForLevel(v.level), "raised to its start level's XP");
            } else {
                assertEq(s.startXp, 0, "kept its own XP: all earned");
            }
        }
        assertEq(info(c).level, 31, "a level above 10 stays");
        assertEq(info(c).xp, 45_000);
        // what it wears, its traits and name are untouched
        assertEq(wv.wardrobeWornOf(a)[HEAD], piece(CAP));
        SendlingInfo memory ja = info(a);
        assertEq(keccak256(abi.encode(ja.traits)), keccak256(abi.encode(ia.traits)));
        assertEq(ja.name, ia.name);
        assertEq(ja.fuel, ia.fuel);
        (bool migrated, uint256 moved, uint256 raised,) = stv.sendlingStatsMigration();
        assertTrue(migrated);
        assertEq(moved, 3);
        assertEq(raised, raisedCount);
        assertEq(slv.sendlingInfo(box).status, SL_SEALED, "a box is left to roll at adoption");
        // the move runs once
        address again = address(new SendlingStatsInit());
        vm.expectRevert(SendlingStatsAlreadyMigrated.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), again, abi.encodeCall(SendlingStatsInit.initSendlingStats, (true)));
    }

    /// @dev The raise is its box's own roll: a level-1 Sendling whose box rolls above 1 stands at that roll.
    function test_Migration_RaisesToItsOwnRoll() public {
        uint256 a = adopt(alice, 0);
        stt.stTestOld(a, 50, 0);
        SendlingInfo memory before = info(a);
        uint256 roll = LibSendlingStats.startLevelOf(before.seed, before.choice);
        cutStats(true);
        assertEq(info(a).level, roll > 1 ? roll : 1);
        assertEq(stv.sendlingStatsOf(a).startXp, LibSendling.xpForLevel(roll));
    }

    /// @dev Without `raise`, every Sendling keeps exactly its level and XP, and its base level is that level.
    function test_Migration_StrictKeepsTheLevel() public {
        uint256 a = adopt(alice, 0);
        uint256 b = adopt(bob, 4);
        stt.stTestOld(a, 63, 1_471);
        stt.stTestOld(b, 41, 0);
        cutStats(false);
        assertEq(info(a).xp, 1_471);
        assertEq(info(a).level, 6);
        assertEq(stv.sendlingStatsOf(a).baseLevel, 6);
        assertEq(info(b).xp, 0);
        assertEq(stv.sendlingStatsOf(b).baseLevel, 1);
        assertEq(stv.sendlingStatsOf(b).startXp, 0);
        assertEq(info(a).friendship, 0);
        (,, uint256 raised,) = stv.sendlingStatsMigration();
        assertEq(raised, 0);
    }

    /// @dev A Sendling adopted under the new rules before the module's cut (a fresh world's order) keeps its start.
    function test_Migration_LeavesANewSendlingAsItIs() public {
        uint256 a = adopt(alice, 0);
        uint256 xp = info(a).xp;
        pat(alice, a);
        cutStats(true);
        assertEq(info(a).xp, xp);
        assertEq(info(a).friendship, 1, "its pat stays");
        assertEq(stv.sendlingStatsOf(a).startXp, xp, "its start XP stays");
        (, uint256 moved,,) = stv.sendlingStatsMigration();
        assertEq(moved, 0);
    }

    /// @dev Migrated, the play clock goes on: credited today before the move, its next point is tomorrow's play.
    function test_Migration_PlayClockGoesOn() public {
        uint256 a = adopt(alice, 0);
        pat(alice, a);
        stt.stTestOld(a, 70, 0);
        cutStats(true);
        assertEq(info(a).friendship, 0);
        vm.warp(block.timestamp + 12 hours); // 13:00 the same day
        slt.slTestPlayed(aliceId, 5);
        vm.expectPartialRevert(SendlingPlayedToday.selector); // today's point came before the move
        play_.sendlingPlayCredit(a);
        vm.warp(DAY0 + 1 days + 2 hours);
        assertEq(pat(alice, a), 1);
    }

    // ------------------------------------------------------------------
    // the play module's move: the owner's (A) after the strict stats move sendy.gg ran
    // ------------------------------------------------------------------

    function runPlayMove() internal {
        address init = address(new SendlingPlayInit());
        cutter.diamondCut(new IDiamond.FacetCut[](0), init, abi.encodeCall(SendlingPlayInit.initSendlingPlay, ()));
    }

    /// @dev As on sendy.gg: Sendlings moved strictly (kept levels), then the play module's move: each rolls 1–10 from its
    ///      own box and keeps the higher (XP only up, the added XP its start XP, its base level the higher), Frenship 0;
    ///      a Sendling adopted under the new rules (standing at its roll) keeps everything but its Frenship. Once only.
    function test_PlayMove_RaisesToTheRollKeepingTheHigher() public {
        uint256 a = adopt(alice, 0);
        uint256 b = adopt(bob, 4);
        uint256 c = adopt(carol, 9);
        stt.stTestOld(a, 63, 0); // level 1
        stt.stTestOld(b, 41, 1_471); // level 6
        stt.stTestOld(c, 48, 45_000); // level 31
        cutStats(false); // the strict move sendy.gg ran
        uint256 n = adoptNew(); // adopted after it: before born at zero, at its roll
        stt.stTestRolledBirth(n);
        uint256 nXp = info(n).xp;
        uint256 nStart = stv.sendlingStatsOf(n).startXp;
        play(bobId, b); // a Frenship point before the move
        uint256[3] memory ids = [a, b, c];
        uint256[3] memory xp0 = [uint256(0), 1_471, 45_000];
        runPlayMove();
        uint256 raised;
        for (uint256 i; i < 3; ++i) {
            SendlingInfo memory v = info(ids[i]);
            uint256 had = LibSendling.levelOf(xp0[i]);
            uint256 roll = LibSendlingStats.startLevelOf(v.seed, v.choice);
            uint256 want = roll > had ? roll : had;
            assertEq(v.level, want, "the higher of its roll and its level");
            assertGe(v.xp, xp0[i], "XP never goes down");
            assertEq(v.xp, roll > had ? LibSendling.xpForLevel(roll) : xp0[i]);
            SendlingStatsView memory st = stv.sendlingStatsOf(ids[i]);
            assertEq(st.baseLevel, want, "its base level, and so its base Shine");
            assertEq(st.startXp, v.xp - xp0[i], "only what was added is start XP");
            assertEq(v.friendship, 0, "Frenship 0");
            if (roll > had) ++raised;
        }
        assertEq(info(c).level, 31, "a level above 10 stays");
        assertEq(info(n).xp, nXp, "a Sendling standing at its roll is left");
        assertEq(stv.sendlingStatsOf(n).startXp, nStart);
        (bool moved, uint256 count, uint256 r,) = play_.sendlingPlayMove();
        assertTrue(moved);
        assertEq(count, 4);
        assertEq(r, raised);
        address again = address(new SendlingPlayInit());
        vm.expectRevert(SendlingPlayAlreadyMoved.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), again, abi.encodeCall(SendlingPlayInit.initSendlingPlay, ()));
    }

    function adoptNew() internal returns (uint256 id) {
        address w = makeAddr("newcomer");
        uint256 acct = slt.slTestOpenEmail();
        slt.slTestLink(acct, w);
        vm.prank(w);
        id = sl.sendlingClaimStarter();
        openAndSettle(w, id);
        vm.prank(w);
        sl.sendlingAdopt(id, 2);
    }

    function claimBox() internal returns (uint256 id) {
        address w = makeAddr("boxer");
        uint256 acct = slt.slTestOpenEmail();
        slt.slTestLink(acct, w);
        vm.prank(w);
        id = sl.sendlingClaimStarter();
    }
}
