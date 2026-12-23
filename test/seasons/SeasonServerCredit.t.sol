// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import "../../contracts/seasons/libraries/LibSeasonServerCredit.sol";
import {SeasonServerCreditFacet} from "../../contracts/seasons/SeasonServerCreditFacet.sol";
import {SeasonServerCreditInit} from "../../contracts/seasons/SeasonServerCreditInit.sol";

/// @dev Season XP the game server posts (module seasonServerCredit): the operator's alone, never through the relay, each
///      ref once, the day cap per Send ID, nothing for a house account, only into the season running now.
contract SeasonServerCreditTest is SeasonsFixture, ISeasonServerCreditEvents {
    SeasonServerCreditFacet internal sc;
    uint256 internal alice;
    uint256 internal bob;

    function setUp() public {
        setUpSeasons();
        bytes4[] memory sel = new bytes4[](4);
        sel[0] = SeasonServerCreditFacet.seasonServerCredit.selector;
        sel[1] = SeasonServerCreditFacet.seasonSetServerCreditCap.selector;
        sel[2] = SeasonServerCreditFacet.seasonServerCreditToday.selector;
        sel[3] = SeasonServerCreditFacet.seasonServerCreditRefSeen.selector;
        cutIn(address(new SeasonServerCreditFacet()), sel, address(new SeasonServerCreditInit()), abi.encodeCall(SeasonServerCreditInit.initSeasonServerCredit, ()));
        sc = SeasonServerCreditFacet(diamond);
        (alice,) = open("alice");
        (bob,) = open("bob");
    }

    function rows1(uint256 account, uint256 amount, bytes32 ref) internal pure returns (SeasonServerCreditIn[] memory r) {
        r = new SeasonServerCreditIn[](1);
        r[0] = SeasonServerCreditIn(account, amount, ref);
    }

    function post(uint256 account, uint256 amount, bytes32 ref) internal returns (uint256) {
        vm.prank(operator);
        return sc.seasonServerCredit(1, rows1(account, amount, ref));
    }

    function test_TheOperatorPostsSeasonXpThatPlacesOnTheBoard() public {
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonXpCredited(1, alice, 120, 120);
        vm.expectEmit(diamond);
        emit SeasonServerCredited(1, alice, "r1", 120, 120);
        assertEq(post(alice, 120, "r1"), 120);
        assertEq(views.seasonXp(1, alice), 120);
        assertEq(views.seasonBoard(1)[0].account, alice);
        (uint256 paid, uint256 cap, uint256 total) = sc.seasonServerCreditToday(alice);
        assertEq(paid, 120);
        assertEq(cap, LibSeasonServerCredit.DEFAULT_DAY_CAP);
        assertEq(total, 120);
        assertEq(t.seasonsTestPoints(alice), 0, "season XP only: no Send Power, no award event for the server to count again");
    }

    function test_EachRefCountsOnceSoARetryIsSafe() public {
        assertEq(post(alice, 100, "r1"), 100);
        assertEq(post(alice, 100, "r1"), 0);
        assertTrue(sc.seasonServerCreditRefSeen("r1"));
        assertFalse(sc.seasonServerCreditRefSeen("r2"));
        assertEq(views.seasonXp(1, alice), 100);
        vm.prank(operator);
        vm.expectRevert(SeasonServerCreditNoRef.selector);
        sc.seasonServerCredit(1, rows1(alice, 5, bytes32(0)));
    }

    function test_TheDayCapHoldsPerSendIdAndOpensAgainTheNextUtcDay() public {
        uint256 cap = LibSeasonServerCredit.DEFAULT_DAY_CAP;
        assertEq(post(alice, cap - 100, "a1"), cap - 100);
        assertEq(post(alice, 500, "a2"), 100, "trimmed to what's left today");
        assertEq(post(alice, 500, "a3"), 0, "full");
        assertEq(post(bob, 500, "b1"), 500, "another Send ID's own cap");
        vm.warp(block.timestamp + 1 days);
        assertEq(post(alice, 500, "a4"), 500);
        assertEq(views.seasonXp(1, alice), cap + 500);
        sadminCap(50);
        assertEq(post(alice, 500, "a5"), 0, "the owner's lower cap, already passed today");
        vm.warp(block.timestamp + 1 days);
        assertEq(post(alice, 500, "a6"), 50);
    }

    function sadminCap(uint256 cap) internal {
        sc.seasonSetServerCreditCap(cap);
    }

    function test_OnlyTheOwnerSetsTheCapWithinItsBounds() public {
        vm.prank(stranger);
        vm.expectRevert();
        sc.seasonSetServerCreditCap(10);
        vm.expectRevert(abi.encodeWithSelector(SeasonServerCreditBadCap.selector, 0, LibSeasonServerCredit.MAX_DAY_CAP));
        sc.seasonSetServerCreditCap(0);
        vm.expectRevert(abi.encodeWithSelector(SeasonServerCreditBadCap.selector, LibSeasonServerCredit.MAX_DAY_CAP + 1, LibSeasonServerCredit.MAX_DAY_CAP));
        sc.seasonSetServerCreditCap(LibSeasonServerCredit.MAX_DAY_CAP + 1);
        vm.expectEmit(diamond);
        emit SeasonServerCreditCapSet(10);
        sc.seasonSetServerCreditCap(10);
    }

    function test_AHouseAccountGetsNothingAndHoldsNoPlace() public {
        t.seasonsTestSetHouse(bob, true);
        vm.expectEmit(diamond);
        emit SeasonServerCredited(1, bob, "h1", 300, 0);
        assertEq(post(bob, 300, "h1"), 0);
        assertEq(views.seasonXp(1, bob), 0);
        assertEq(views.seasonBoard(1).length, 0);
    }

    function test_OnlyIntoTheSeasonRunningNow() public {
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 2, 1));
        sc.seasonServerCredit(2, rows1(alice, 5, "x"));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 0, 1));
        sc.seasonServerCredit(0, rows1(alice, 5, "x"));
        vm.warp(endOf(1));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 1, 2));
        sc.seasonServerCredit(1, rows1(alice, 5, "x"));
    }

    function test_BeforeGenesisThereIsNoSeasonToPostTo() public {
        setUpSeasons(uint64(T0 + 5 days));
        bytes4[] memory sel = new bytes4[](1);
        sel[0] = SeasonServerCreditFacet.seasonServerCredit.selector;
        cutIn(address(new SeasonServerCreditFacet()), sel, address(new SeasonServerCreditInit()), abi.encodeCall(SeasonServerCreditInit.initSeasonServerCredit, ()));
        (uint256 a,) = open("carol");
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 1, 0));
        SeasonServerCreditFacet(diamond).seasonServerCredit(1, rows1(a, 5, "x"));
    }

    function test_NobodyButTheOperatorAndNeverThroughTheRelay() public {
        // a player, the owner, a stranger
        (, address aliceW) = (alice, makeAddr("alice"));
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, aliceW));
        sc.seasonServerCredit(1, rows1(alice, 5, "p"));
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, address(this)));
        sc.seasonServerCredit(1, rows1(alice, 5, "o"));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        sc.seasonServerCredit(1, rows1(alice, 5, "s"));
        // marked relayable by mistake: inside the relay the caller is the diamond, never an operator
        t.seasonsTestForceRelayable(SeasonServerCreditFacet.seasonServerCredit.selector, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, diamond));
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonServerCreditFacet.seasonServerCredit, (1, rows1(alice, 5, "r"))));
        assertEq(views.seasonXp(1, alice), 0);
    }

    function test_ABatchHoldsAtMostAHundredRowsAndAnUnknownSendIdIsRefused() public {
        SeasonServerCreditIn[] memory r = new SeasonServerCreditIn[](101);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonServerCreditBatchTooLong.selector, 101, 100));
        sc.seasonServerCredit(1, r);
        vm.prank(operator);
        vm.expectRevert();
        sc.seasonServerCredit(1, rows1(999, 5, "u"));
    }

    function test_TheInitRunsOnce() public {
        SeasonServerCreditInit init = new SeasonServerCreditInit();
        IDiamond.FacetCut[] memory none = new IDiamond.FacetCut[](0);
        vm.expectRevert();
        cutIn(none, address(init), abi.encodeCall(SeasonServerCreditInit.initSeasonServerCredit, ()));
    }
}
