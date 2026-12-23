// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture, SeasonsTestFacet} from "./SeasonsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints, IRhPointEvents, RhSeasonCreditGas} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";

/// @dev TEST ONLY: a season credit that fails.
contract BrokenSeasonCredit {
    function seasonCredit(uint256, uint256) external pure {
        revert("broken");
    }
}

/// @dev TEST ONLY: a season credit that burns every unit of gas it is given.
contract GreedySeasonCredit {
    function seasonCredit(uint256, uint256) external pure {
        assembly {
            for {} 1 {} {}
        }
    }
}

/// @dev The points hook: `LibRhPoints.award` credits what it paid as season XP through `seasonCredit`, a
///      no-op without the module, never for ledger-only or zero awards, never able to make an award revert
///      or cost Send Power, and the diamond's alone. And the relay: what it may carry and what it may not.
contract SeasonsHookTest is SeasonsFixture {
    uint256 internal alice;
    address internal aliceW;

    function setUp() public {
        setUpSeasons();
        (alice, aliceW) = open("alice");
    }

    function _award(bytes32 kind, uint256 base, uint256 n) internal returns (uint256) {
        return t.seasonsTestAward(alice, kind, base, keccak256(abi.encode(kind, base, n)));
    }

    // ------------------------------------------------------------------
    // what the hook credits
    // ------------------------------------------------------------------

    function test_EverySendPowerAwardCountsAsSeasonXp() public {
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonXpCredited(1, alice, 75, 75);
        assertEq(_award(POST, 75, 1), 75);
        assertEq(views.seasonXp(1, alice), 75);
        // the amount paid, boost stack and all: a 2x Rocket Run boost pays and credits 150
        t.seasonsTestArcade(alice, 200, uint64(T0 + 1 days));
        assertEq(_award(POST, 75, 2), 150);
        assertEq(views.seasonXp(1, alice), 225);
        assertEq(t.seasonsTestPoints(alice), 225, "Send Power and season XP move together");
        assertEq(views.seasonBoard(1)[0].account, alice);
    }

    function test_LedgerOnlyAndZeroAwardsCreditNothing() public {
        assertEq(_award(CX, 200, 1), 200, "a ledger-only kind hands its base back");
        assertEq(views.seasonXp(1, alice), 0, "but it is not Send Power, so no season XP");
        // the social day budget squeezes the next award to 0: it records, but pays and credits nothing
        assertEq(_award(DAILY, 73_762, 1), 73_762);
        assertEq(_award(POST, 75, 2), 0);
        assertEq(views.seasonXp(1, alice), 73_762);
    }

    function test_AwardsBeforeGenesisCreditNoSeason() public {
        setUpSeasons(uint64(T0 + 5 days));
        (alice,) = open("alice");
        assertEq(_award(POST, 75, 1), 75);
        assertEq(t.seasonsTestPoints(alice), 75);
        assertEq(views.seasonXp(1, alice), 0);
        vm.warp(T0 + 5 days);
        _award(POST, 75, 2);
        assertEq(views.seasonXp(1, alice), 75);
    }

    function test_WithoutSeasonHallAnAwardIsWhatItWas() public {
        vm.warp(T0);
        setUpSend();
        cutIn(address(new SeasonsTestFacet()), testSelectors(), address(0), "");
        t = SeasonsTestFacet(diamond);
        t.seasonsTestSetKind(POST, true, true, 40, false);
        uint256 a = t.seasonsTestOpen(makeAddr("solo"));
        vm.recordLogs();
        assertEq(t.seasonsTestAward(a, POST, 75, bytes32("r")), 75);
        assertEq(vm.getRecordedLogs().length, 1, "only RhPointsAwarded: no credit, no skip");
        assertEq(t.seasonsTestPoints(a), 75);
    }

    // ------------------------------------------------------------------
    // the hook can never block an award
    // ------------------------------------------------------------------

    function _replaceCredit(address facet) internal {
        bytes4[] memory sel = new bytes4[](1);
        sel[0] = SeasonsFacet.seasonCredit.selector;
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](1);
        cuts[0] = IDiamond.FacetCut(facet, IDiamond.FacetCutAction.Replace, sel);
        cutIn(cuts, address(0), "");
    }

    function test_AFailingCreditIsSkippedAndTheAwardStands() public {
        _replaceCredit(address(new BrokenSeasonCredit()));
        vm.expectEmit(diamond);
        emit IRhPointEvents.RhSeasonCreditSkipped(alice, 75);
        assertEq(_award(POST, 75, 1), 75);
        assertEq(t.seasonsTestPoints(alice), 75, "the Send Power is paid");
        assertEq(views.seasonXp(1, alice), 0);
    }

    function test_ACreditThatBurnsItsGasTakesOnlyItsAllowance() public {
        _replaceCredit(address(new GreedySeasonCredit()));
        uint256 g = gasleft();
        assertEq(_award(POST, 75, 1), 75);
        uint256 used = g - gasleft();
        assertEq(t.seasonsTestPoints(alice), 75);
        assertLt(used, LibRhPoints.SEASON_GAS + 200_000, "the award spent the allowance and no more");
    }

    /// @dev Gas estimation finds the least gas a call succeeds with. Were a starved credit skipped, the
    ///      estimate would land on a limit that drops it every time; so a starved award reverts instead.
    function test_TooLittleGasRevertsTheAwardRatherThanDropTheCredit() public {
        vm.expectPartialRevert(RhSeasonCreditGas.selector);
        t.seasonsTestAward{gas: 250_000}(alice, POST, 75, bytes32("r1"));
        assertEq(t.seasonsTestPoints(alice), 0);
        t.seasonsTestAward{gas: 1_000_000}(alice, POST, 75, bytes32("r1"));
        assertEq(views.seasonXp(1, alice), 75);
    }

    // ------------------------------------------------------------------
    // the diamond's alone
    // ------------------------------------------------------------------

    function test_OnlyTheDiamondCreditsSeasonXp() public {
        assertEq(LibRhPoints.SEASON_SELECTOR, SeasonsFacet.seasonCredit.selector);
        assertEq(LibRhAccounts.SEASON_CREDIT_SELECTOR, SeasonsFacet.seasonCredit.selector);
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(SeasonOnlyDiamond.selector, aliceW));
        seasons.seasonCredit(alice, 1e9);
        vm.expectRevert(abi.encodeWithSelector(SeasonOnlyDiamond.selector, address(this)));
        seasons.seasonCredit(alice, 1e9);
        // and the relay may never carry it: inside a relay msg.sender is the diamond
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhBadRelayable.selector, SeasonsFacet.seasonCredit.selector));
        t.seasonsTestSetRelayable(SeasonsFacet.seasonCredit.selector, true);
        assertEq(views.seasonXp(1, alice), 0);
        credit(alice, 0); // nothing to credit is nothing
        credit(0, 5);
        assertEq(views.seasonBoard(1).length, 0);
    }

    function test_TheRelayCarriesTheClaimsTheChallengesAndEquipping() public {
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimItem.selector, true);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonEquip.selector, true);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimCrown.selector, true);
        credit(alice, 300);
        vm.startPrank(operator);
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonsFacet.seasonClaimItem, (item(1, 1, 0))));
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonsFacet.seasonEquip, (0, item(1, 1, 0))));
        vm.warp(T0 + 90 days);
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonsFacet.seasonClaimCrown, (1)));
        vm.stopPrank();
        assertTrue(views.seasonOwns(alice, item(1, 1, 0)));
        assertEq(views.seasonLoadout(alice).head, item(1, 1, 0));
        assertTrue(views.seasonOwns(alice, crown(1, SEASON_CROWN_GOLD)));
        // a relay for an account that isn't the operator's to name, or a selector not marked, is refused
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, stranger));
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonsFacet.seasonEquip, (0, 0)));
    }
}

/// @dev The worst case the hook's gas allowance must cover: a full board, and an account from off it that
///      jumps to first place in one credit (every place below moves down one). Set up in `setUp`, so the
///      measured credit finds its storage cold, as a real award does.
contract SeasonsHookGasTest is SeasonsFixture {
    uint256[] internal ids;
    uint256 internal jumper;

    function setUp() public {
        setUpSeasons();
        for (uint256 k; k < 25; ++k) {
            (uint256 id,) = open(string(abi.encodePacked("p", vm.toString(k))));
            ids.push(id);
            credit(id, (k + 1) * 100);
        }
        (jumper,) = open("jumper");
        credit(jumper, 50); // off the board
    }

    function test_TheWorstCaseCreditFitsTheHooksAllowance() public {
        uint256 g = gasleft();
        credit(jumper, 10_000);
        uint256 used = g - gasleft();
        emit log_named_uint("seasonCredit, a climb from off the board to first", used);
        assertEq(views.seasonStandingOf(1, jumper).rank, 1);
        assertLt(used, LibRhPoints.SEASON_GAS, "inside the hook's allowance");
    }

    /// @dev The first place marked as one of the game's own: its next credit takes it off and moves all 24 others up.
    function test_AHouseSendIdLeavingFirstPlaceFitsTheHooksAllowance() public {
        t.seasonsTestSetHouse(ids[24], true);
        uint256 g = gasleft();
        credit(ids[24], 1);
        uint256 used = g - gasleft();
        emit log_named_uint("seasonCredit, a house Send ID leaving first place", used);
        assertEq(views.seasonBoard(1).length, 24);
        assertEq(views.seasonStandingOf(1, ids[23]).rank, 1);
        assertLt(used, LibRhPoints.SEASON_GAS, "inside the hook's allowance");
    }

    function test_ATypicalCreditIsCheap() public {
        uint256 g = gasleft();
        credit(ids[3], 1); // a board member gains a little and stays put
        uint256 used = g - gasleft();
        emit log_named_uint("seasonCredit, a board member that stays put", used);
        assertLt(used, 60_000, "with the test's own call into the diamond");
        g = gasleft();
        credit(jumper, 1); // off the board, stays off
        used = g - gasleft();
        emit log_named_uint("seasonCredit, an account that stays off the board", used);
        assertLt(used, 60_000, "with the test's own call into the diamond");
    }
}
