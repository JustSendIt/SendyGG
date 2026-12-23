// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonPlace, SeasonStanding} from "../../contracts/seasons/SeasonsViewFacet.sol";

/// @dev The top-25 board (order, ties, eviction, frozen at the end), crowns by final rank, and equipping.
contract SeasonsBoardTest is SeasonsFixture {
    uint256[] internal ids;
    address[] internal wallets;

    function setUp() public {
        setUpSeasons();
    }

    /// @dev Opens `n` accounts; account k (0-based) gets (k + 1) × 100 season XP, so the last is first.
    function _crowd(uint256 n) internal {
        for (uint256 k; k < n; ++k) {
            (uint256 id, address w) = open(string(abi.encodePacked("p", vm.toString(k))));
            ids.push(id);
            wallets.push(w);
            credit(id, (k + 1) * 100);
        }
    }

    // ------------------------------------------------------------------
    // the board
    // ------------------------------------------------------------------

    function test_TheBoardRanksByXpThenWhoGotThereFirstThenTheOlderSendId() public {
        (uint256 a,) = open("a");
        (uint256 b,) = open("b");
        (uint256 c,) = open("c");
        credit(c, 100);
        vm.warp(T0 + 10);
        credit(b, 100); // same XP, later: below c
        credit(a, 100); // same XP, same second as b: the older Send ID (a) first
        SeasonPlace[] memory p = views.seasonBoard(1);
        assertEq(p.length, 3);
        assertEq(p[0].account, c);
        assertEq(p[0].reachedAt, T0);
        assertEq(p[1].account, a);
        assertEq(p[2].account, b);
        assertEq(p[2].rank, 3);
        assertEq(p[2].xp, 100);
        assertEq(p[2].reachedAt, T0 + 10);
        credit(b, 1);
        p = views.seasonBoard(1);
        assertEq(p[0].account, b, "one more XP is the top");
        assertEq(p[0].xp, 101);
        assertEq(views.seasonStandingOf(1, c).rank, 2);
    }

    function test_TheBoardKeepsTwentyFiveAndEvictsTheLast() public {
        _crowd(25);
        SeasonPlace[] memory p = views.seasonBoard(1);
        assertEq(p.length, 25);
        assertEq(p[0].account, ids[24]);
        assertEq(p[24].account, ids[0]);
        (uint256 late,) = open("late");
        credit(late, 100); // ties the last place in the same second: the older Send ID keeps it
        assertEq(views.seasonStandingOf(1, late).rank, 0);
        credit(late, 1);
        assertEq(views.seasonStandingOf(1, late).rank, 25, "101 beats the last place's 100");
        assertEq(views.seasonStandingOf(1, ids[0]).rank, 0, "evicted");
        credit(late, 10_000);
        assertEq(views.seasonStandingOf(1, late).rank, 1, "a climb from 25th to 1st");
        assertEq(views.seasonBoard(1)[1].account, ids[24]);
        assertEq(views.seasonBoard(1).length, 25);
    }

    function test_EachSeasonHasItsOwnBoardAndTheEndFreezesIt() public {
        (uint256 a,) = open("a");
        credit(a, 500);
        vm.warp(T0 + 90 days);
        credit(a, 7);
        assertEq(views.seasonXp(1, a), 500, "after the end, XP counts for the next season");
        assertEq(views.seasonXp(2, a), 7);
        assertEq(views.seasonBoard(1)[0].xp, 500);
        assertEq(views.seasonBoard(2)[0].xp, 7);
    }

    // ------------------------------------------------------------------
    // crowns
    // ------------------------------------------------------------------

    function test_CrownsGoByFinalRankAfterTheEnd() public {
        _crowd(26); // ids[25] is #1 ... ids[1] is #25; ids[0] fell off
        vm.prank(wallets[25]);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOver.selector, 1, T0 + 90 days));
        seasons.seasonClaimCrown(1);

        vm.warp(T0 + 90 days);
        uint256[7] memory rank = [uint256(1), 2, 3, 4, 10, 11, 25];
        uint8[7] memory tier = [1, 2, 2, 3, 3, 4, 4];
        for (uint256 i; i < 7; ++i) {
            uint256 k = 26 - rank[i];
            uint256 level = 155 - 5 * uint256(tier[i]);
            vm.expectEmit(diamond);
            emit ISeasonEvents.SeasonCrownClaimed(1, ids[k], rank[i], tier[i], level);
            vm.prank(wallets[k]);
            seasons.seasonClaimCrown(1);
            assertTrue(views.seasonOwns(ids[k], crown(1, tier[i])));
            for (uint256 other = 1; other <= 4; ++other) {
                if (other != tier[i]) assertFalse(views.seasonOwns(ids[k], crown(1, other)), "one crown, its tier's");
            }
            SeasonStanding memory st = views.seasonStandingOf(1, ids[k]);
            assertTrue(st.crownClaimed);
            assertEq(st.crownTier, tier[i]);
            assertEq(st.crownLevel, level);
        }
        vm.prank(wallets[25]);
        vm.expectRevert(abi.encodeWithSelector(SeasonCrownAlreadyClaimed.selector, 1));
        seasons.seasonClaimCrown(1);
        vm.prank(wallets[0]);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotRanked.selector, 1, ids[0]));
        seasons.seasonClaimCrown(1);
        vm.prank(wallets[0]);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOver.selector, 0, 0));
        seasons.seasonClaimCrown(0);

        // a crown waits as long as it must: still there seasons later
        vm.warp(T0 + 400 days);
        vm.prank(wallets[20]); // #6
        seasons.seasonClaimCrown(1);
        assertEq(views.seasonStandingOf(1, ids[20]).crownTier, SEASON_CROWN_BRONZE);
        uint256[] memory owned = views.seasonItemsOf(ids[20], 1);
        assertEq(owned[owned.length - 1], crown(1, SEASON_CROWN_BRONZE), "the crown lists last");
    }

    // ------------------------------------------------------------------
    // equipping
    // ------------------------------------------------------------------

    function test_EquipOneItemPerSlotAndTakeItOff() public {
        (uint256 a, address w) = open("a");
        credit(a, 1_500);
        for (uint256 i; i < 4; ++i) claimItem(w, item(1, 1, i));
        vm.startPrank(w);
        for (uint8 i; i < 4; ++i) {
            vm.expectEmit(diamond);
            emit ISeasonEvents.SeasonEquipped(a, i, item(1, 1, i));
            seasons.seasonEquip(i, item(1, 1, i));
        }
        SeasonLoadout memory l = views.seasonLoadout(a);
        assertEq(l.head, item(1, 1, 0));
        assertEq(l.face, item(1, 1, 1));
        assertEq(l.back, item(1, 1, 2));
        assertEq(l.trail, item(1, 1, 3));
        assertEq(l.crown, 0);
        seasons.seasonEquip(2, 0);
        assertEq(views.seasonLoadout(a).back, 0, "0 takes the item off");

        vm.expectRevert(abi.encodeWithSelector(SeasonBadSlot.selector, 4));
        seasons.seasonEquip(4, item(1, 1, 0));
        vm.expectRevert(abi.encodeWithSelector(SeasonWrongSlot.selector, item(1, 1, 0), 1));
        seasons.seasonEquip(1, item(1, 1, 0));
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOwned.selector, item(1, 2, 0)));
        seasons.seasonEquip(0, item(1, 2, 0));
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOwned.selector, crown(1, 1)));
        seasons.seasonEquip(0, crown(1, 1));
        vm.stopPrank();
    }

    function test_ItemsFromAnyPastSeasonAndCrownsOnTheHead() public {
        _crowd(3); // ids[2] finishes first
        credit(ids[2], 300);
        claimItem(wallets[2], item(1, 1, 1));
        vm.warp(T0 + 200 days); // season 3
        vm.startPrank(wallets[2]);
        seasons.seasonClaimCrown(1);
        vm.expectRevert(abi.encodeWithSelector(SeasonWrongSlot.selector, crown(1, 1), 1));
        seasons.seasonEquip(1, crown(1, 1));
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOwned.selector, crown(1, 2)));
        seasons.seasonEquip(0, crown(1, 2)); // #1 holds the gold crown, not the silver
        seasons.seasonEquip(0, crown(1, 1));
        seasons.seasonEquip(1, item(1, 1, 1)); // a season-1 item, worn in season 3
        vm.stopPrank();
        SeasonLoadout memory l = views.seasonLoadout(ids[2]);
        assertEq(l.head, crown(1, 1));
        assertEq(l.head & 0xff, 255, "the gold crown is idx 255");
        assertEq(l.crown, SEASON_CROWN_GOLD);
        assertEq(l.face, item(1, 1, 1));

        vm.prank(wallets[1]);
        seasons.seasonClaimCrown(1);
        vm.prank(wallets[1]);
        seasons.seasonEquip(0, crown(1, 2));
        assertEq(views.seasonLoadout(ids[1]).crown, SEASON_CROWN_SILVER);
        assertEq(views.seasonLoadouts(_one(ids[1]))[0][0], item(1, 13, 254), "the silver crown is idx 254");
        vm.prank(wallets[1]);
        seasons.seasonEquip(0, 0);
        assertEq(views.seasonLoadout(ids[1]).crown, 0, "taking the crown off clears its tier");
    }

    function _one(uint256 a) internal pure returns (uint256[] memory list) {
        list = new uint256[](1);
        list[0] = a;
    }

    function test_LoadoutsForManyAccountsInOneCall() public {
        _crowd(3);
        credit(ids[0], 200);
        credit(ids[2], 900);
        claimItem(wallets[0], item(1, 1, 0));
        vm.prank(wallets[0]);
        seasons.seasonEquip(0, item(1, 1, 0));
        claimItem(wallets[2], item(1, 1, 3));
        vm.prank(wallets[2]);
        seasons.seasonEquip(3, item(1, 1, 3));
        uint256[] memory who = new uint256[](4);
        (who[0], who[1], who[2], who[3]) = (ids[2], ids[0], ids[1], 999);
        uint256[4][] memory rows = views.seasonLoadouts(who);
        assertEq(rows.length, 4);
        assertEq(rows[0][3], item(1, 1, 3));
        assertEq(rows[0][0], 0);
        assertEq(rows[1][0], item(1, 1, 0));
        for (uint256 i; i < 4; ++i) assertEq(rows[2][i], 0);
        for (uint256 i; i < 4; ++i) assertEq(rows[3][i], 0, "an unknown account wears nothing");
        vm.expectRevert(abi.encodeWithSelector(SeasonTooMany.selector, 257));
        views.seasonLoadouts(new uint256[](257));
        assertEq(views.seasonLoadouts(new uint256[](256)).length, 256);
    }
}
