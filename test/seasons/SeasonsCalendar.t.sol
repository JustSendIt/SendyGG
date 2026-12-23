// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsInit} from "../../contracts/seasons/SeasonsInit.sol";
import {SeasonInfoView, SeasonRulesView} from "../../contracts/seasons/SeasonsViewFacet.sol";

/// @dev The calendar: genesis, seasons that roll every 90 days with no action, weeks, moving genesis.
contract SeasonsCalendarTest is SeasonsFixture {
    function setUp() public {
        setUpSeasons();
    }

    function _now() internal view returns (uint256 season, uint256 week, uint256 start, uint256 end) {
        return views.seasonNow();
    }

    function test_InitSetsGenesisAndTheDefaultCurve() public view {
        SeasonRulesView memory r = views.seasonRules();
        assertEq(r.genesis, T0);
        assertEq(r.seasonLength, 90 days);
        assertEq(r.weekCount, 13);
        assertEq(r.claimGrace, 14 days);
        assertEq(r.potWindow, 60 days);
        assertEq(r.boardSize, 25);
        assertEq(r.season, 1);
        assertEq(r.rules.itemsPerWeek, 4);
        assertEq(r.rules.dayXp, 600);
        assertEq(r.rules.firstDays100, 50);
        assertEq(r.rules.weekDays100, 550);
        assertEq(r.rules.weekSqDays100, 14);
        assertEq(r.rules.idxDays100, 50);
        assertEq(r.rulesFrom, 1);
        assertEq(r.scheduled.length, 1);
        assertEq(r.escrow, LibLedger.escrow("season"));
        assertEq(r.treasury, treasury);
        uint256 sum;
        for (uint256 i; i < 25; ++i) sum += r.potWeights[i];
        assertEq(sum, 10_000, "the rank weights share the whole pot");
        assertEq(r.potWeights[0], 2_000);
        assertEq(r.potWeights[9], 300);
        assertEq(r.potWeights[24], 160);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        SeasonsInit again = new SeasonsInit();
        vm.expectRevert(SeasonsAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(SeasonsInit.initSeasons, (0)));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initSeasons(0);
    }

    function test_GenesisZeroStartsSeasonOneAtTheCut() public {
        setUpSeasons(0);
        (uint256 season, uint256 week, uint256 start, uint256 end) = _now();
        assertEq(season, 1);
        assertEq(week, 1);
        assertEq(start, block.timestamp);
        assertEq(end, block.timestamp + 90 days);
    }

    function test_SeasonsRollEveryNinetyDaysForever() public {
        (uint256 season, uint256 week, uint256 start, uint256 end) = _now();
        assertEq(season, 1);
        assertEq(week, 1);
        assertEq(start, T0);
        assertEq(end, T0 + 90 days);

        vm.warp(T0 + 90 days - 1);
        (season, week,,) = _now();
        assertEq(season, 1, "the last second of season 1");
        assertEq(week, 13);

        vm.warp(T0 + 90 days);
        (season, week, start, end) = _now();
        assertEq(season, 2, "season 2 starts by itself");
        assertEq(week, 1);
        assertEq(start, T0 + 90 days);
        assertEq(end, T0 + 180 days);

        vm.warp(T0 + 99 * 90 days + 5);
        (season,, start,) = _now();
        assertEq(season, 100);
        assertEq(start, T0 + 99 * 90 days);
    }

    function test_WeeksAreSevenDaysAndWeekThirteenRunsToTheEnd() public {
        uint256[6] memory at = [uint256(0), 7 days - 1, 7 days, 84 days - 1, 84 days, 90 days - 1];
        uint256[6] memory want = [uint256(1), 1, 2, 12, 13, 13];
        for (uint256 i; i < 6; ++i) {
            vm.warp(T0 + at[i]);
            (, uint256 week,,) = _now();
            assertEq(week, want[i]);
        }
    }

    function test_SeasonInfoSaysWhereASeasonStands() public {
        vm.warp(T0 + 100 days); // season 2, day 10
        SeasonInfoView memory past = views.seasonInfo(1);
        assertEq(past.start, T0);
        assertEq(past.end, T0 + 90 days);
        assertEq(past.week, 13);
        assertTrue(past.started);
        assertTrue(past.ended);
        assertEq(past.claimsCloseAt, T0 + 104 days);
        assertEq(past.potClosesAt, T0 + 150 days);
        SeasonInfoView memory live = views.seasonInfo(2);
        assertEq(live.week, 2);
        assertTrue(live.started);
        assertFalse(live.ended);
        SeasonInfoView memory next = views.seasonInfo(3);
        assertEq(next.week, 0);
        assertFalse(next.started);
        assertEq(next.rules.dayXp, 600);
        SeasonInfoView memory none = views.seasonInfo(0);
        assertEq(none.season, 0);
        assertEq(none.end, 0);
    }

    function test_BeforeGenesisThereIsNoSeasonAndNothingCredits() public {
        setUpSeasons(uint64(T0 + 10 days));
        (uint256 season, uint256 week, uint256 start, uint256 end) = _now();
        assertEq(season, 0);
        assertEq(week, 0);
        assertEq(start, T0 + 10 days);
        assertEq(end, T0 + 10 days);
        (uint256 a,) = open("alice");
        credit(a, 500);
        assertEq(views.seasonXp(1, a), 0);
        assertEq(views.seasonXp(0, a), 0);
        // the curve of season 1 is still readable before it starts
        assertEq(views.seasonRules().season, 1);
    }

    function test_GenesisMovesOnlyBeforeSeasonOneStarts() public {
        setUpSeasons(uint64(T0 + 10 days));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.seasonSetGenesis(uint64(T0 + 20 days));

        vm.expectRevert(abi.encodeWithSelector(SeasonGenesisInPast.selector, T0 - 1, T0));
        sadmin.seasonSetGenesis(uint64(T0 - 1));

        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonGenesisSet(T0 + 10 days, T0 + 20 days);
        sadmin.seasonSetGenesis(uint64(T0 + 20 days));
        (, , uint256 start,) = _now();
        assertEq(start, T0 + 20 days);

        // earlier is fine too, while season 1 is still ahead
        sadmin.seasonSetGenesis(uint64(T0 + 5 days));
        vm.warp(T0 + 5 days);
        (uint256 season,,,) = _now();
        assertEq(season, 1);
        vm.expectRevert(abi.encodeWithSelector(SeasonGenesisLocked.selector, T0 + 5 days));
        sadmin.seasonSetGenesis(uint64(T0 + 30 days));
    }

    function test_SeasonNumbersStayInTheCalendar() public {
        uint256 far = (1 << 32) + 1;
        vm.expectRevert(abi.encodeWithSelector(SeasonOutOfRange.selector, far));
        views.seasonInfo(far);
        vm.expectRevert(abi.encodeWithSelector(SeasonOutOfRange.selector, far));
        views.seasonPot(far);
        vm.expectRevert(abi.encodeWithSelector(SeasonOutOfRange.selector, type(uint256).max));
        sadmin.seasonFundPot(type(uint256).max, 1);
        uint256 junk = type(uint256).max;
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, junk));
        views.seasonItem(junk);
        assertEq(views.seasonInfo(1 << 32).season, 1 << 32, "the last season still answers");
    }

    function test_GenesisIsLockedInTheRunningWorld() public {
        vm.expectRevert(abi.encodeWithSelector(SeasonGenesisLocked.selector, T0));
        sadmin.seasonSetGenesis(uint64(T0 + 1 days));
    }
}
