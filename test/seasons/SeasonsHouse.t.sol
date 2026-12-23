// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonPlace, SeasonStanding} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {RH_FLAG_HOUSE} from "../../contracts/sendrh/RhPointsFacet.sol";
import {LibRally} from "../../contracts/sendlings/libraries/LibRally.sol";

/// @dev Only real players win a season (the owner, 2026-12-13): a house Send ID (one of the game's own accounts, the
///      owner's `rhSetHouse` mark) holds no place, gets no crown and no share of the pot, and the next player takes the
///      place, so none is lost and none is paid twice.
contract SeasonsHouseTest is SeasonsFixture {
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant POT = 1_000_000 * E18;
    uint256[] internal ids;
    address[] internal wallets;

    function setUp() public {
        setUpSeasons();
        ownerSend(2 * POT);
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

    function _rank(uint256 k) internal view returns (uint256) {
        return views.seasonStandingOf(1, ids[k]).rank;
    }

    function _all() internal view returns (uint256[] memory) {
        return ids;
    }

    function _pot(uint256 k) internal returns (uint256) {
        vm.prank(wallets[k]);
        return seasons.seasonClaimPot(1);
    }

    function _crown(uint256 k) internal {
        vm.prank(wallets[k]);
        seasons.seasonClaimCrown(1);
    }

    function test_TheMarkIsThePointsModulesOwn() public pure {
        assertEq(SEASON_FLAG_HOUSE, RH_FLAG_HOUSE);
        assertEq(LibRally.FLAG_HOUSE, RH_FLAG_HOUSE);
    }

    function test_AHouseSendIdEarnsXpButHoldsNoPlaceAndPushesNobodyOff() public {
        _crowd(25);
        (uint256 house,) = open("house");
        t.seasonsTestSetHouse(house, true);
        credit(house, 1_000_000);
        assertEq(views.seasonXp(1, house), 1_000_000, "its XP counts");
        SeasonStanding memory v = views.seasonStandingOf(1, house);
        assertEq(v.rank, 0);
        assertEq(v.crownTier, 0);
        assertEq(v.potShare, 0);
        assertEq(views.seasonBoard(1).length, 25);
        assertEq(_rank(24), 1);
        assertEq(_rank(0), 25, "the 25th player keeps the last place");
    }

    function test_AMarkPassesOverThePlaceAtOnceAndTheNextCreditTakesItOff() public {
        _crowd(4); // ranks: 3, 2, 1, 0
        t.seasonsTestSetHouse(ids[3], true);
        SeasonPlace[] memory p = views.seasonBoard(1);
        assertEq(p.length, 3);
        assertEq(p[0].account, ids[2]);
        assertEq(p[0].rank, 1);
        assertEq(p[2].account, ids[0]);
        assertEq(p[2].rank, 3);
        assertEq(_rank(3), 0);
        assertEq(_rank(2), 1);
        assertEq(_rank(0), 3);
        credit(ids[3], 5);
        assertEq(views.seasonBoard(1).length, 3);
        assertEq(_rank(2), 1);
        assertEq(_rank(0), 3);
        // unmarked, it comes back by its XP at its next credit
        t.seasonsTestSetHouse(ids[3], false);
        assertEq(_rank(3), 0);
        credit(ids[3], 1);
        assertEq(_rank(3), 1);
        assertEq(_rank(2), 2);
    }

    function test_AnyoneCanGiveTheFreedPlacesToThePlayersKeptOff() public {
        _crowd(30); // ids[0..4] are off the board: 25 better ones hold it
        assertEq(_rank(4), 0);
        assertEq(_rank(5), 25);
        for (uint256 k = 27; k < 30; ++k) t.seasonsTestSetHouse(ids[k], true); // the top three were the game's own
        assertEq(views.seasonBoard(1).length, 22);
        uint256[] memory who = _all();
        vm.prank(stranger);
        // three left and five joined: ids[0] and ids[1], named first, were pushed off again by ids[3] and ids[4]
        assertEq(seasons.seasonPlace(1, who), 8);
        SeasonPlace[] memory p = views.seasonBoard(1);
        assertEq(p.length, 25);
        assertEq(p[0].account, ids[26]);
        assertEq(p[21].account, ids[5]);
        assertEq(p[22].account, ids[4], "the three best players it had kept off");
        assertEq(p[24].account, ids[2]);
        assertEq(p[24].rank, 25);
        assertEq(_rank(1), 0);
        assertEq(_rank(0), 0);
        // run again, nothing moves: it was right
        vm.warp(T0 + 5);
        vm.prank(stranger);
        assertEq(seasons.seasonPlace(1, who), 0);
        assertEq(views.seasonBoard(1)[0].reachedAt, T0, "a place keeps the second it was reached");
    }

    function test_PlacingGoesOnlyByXpAlreadyEarnedAndOnlyWhileTheBoardIsOpen() public {
        _crowd(2);
        (uint256 idle,) = open("idle");
        uint256[] memory who = new uint256[](3);
        (who[0], who[1], who[2]) = (idle, 999, ids[0]);
        assertEq(seasons.seasonPlace(1, who), 0, "no XP, no such Send ID, already there");
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 2, 1));
        seasons.seasonPlace(2, who);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 0, 1));
        seasons.seasonPlace(0, who);
        vm.expectRevert(abi.encodeWithSelector(SeasonTooMany.selector, 257));
        seasons.seasonPlace(1, new uint256[](257));
        vm.warp(T0 + 90 days);
        assertEq(seasons.seasonPlace(1, who), 0, "still open after the end");
        _crown(1); // the first claim settles the places
        vm.expectRevert(abi.encodeWithSelector(SeasonEnded.selector, 1));
        seasons.seasonPlace(1, who);
    }

    function test_TheCrownsAndThePotSkipTheHouseAndTheNextPlayerWins() public {
        sadmin.seasonFundPot(1, POT);
        _crowd(4);
        t.seasonsTestSetHouse(ids[3], true); // marked after its last credit: still stored first
        vm.warp(T0 + 90 days);
        vm.prank(wallets[3]);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotRanked.selector, 1, ids[3]));
        seasons.seasonClaimCrown(1);
        vm.prank(wallets[3]);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotRanked.selector, 1, ids[3]));
        seasons.seasonClaimPot(1);
        _crown(2);
        assertTrue(views.seasonClaimed(ids[2], crown(1, SEASON_CROWN_GOLD)), "the best player takes gold");
        assertEq(_pot(2), (POT * 2_000) / 10_000, "and #1's share");
        assertEq(_pot(1), (POT * 1_300) / 10_000);
        assertEq(_pot(0), (POT * 1_000) / 10_000);
    }

    /// @dev A mark set or cleared once claims have begun moves nobody: no place is paid twice.
    function test_OnceClaimsBeginAMarkMovesNobody() public {
        sadmin.seasonFundPot(1, POT);
        _crowd(4);
        vm.warp(T0 + 90 days);
        assertEq(_pot(3), (POT * 2_000) / 10_000); // #1 is paid
        t.seasonsTestSetHouse(ids[3], true); // and marked after
        assertEq(_rank(2), 2, "#2 stays #2");
        assertEq(_pot(2), (POT * 1_300) / 10_000);
        t.seasonsTestSetHouse(ids[1], true); // #3 marked before it claims: its share stays in the pot
        vm.expectRevert(abi.encodeWithSelector(SeasonNotRanked.selector, 1, ids[1]));
        _pot(1);
        assertEq(_rank(0), 4);
        assertEq(_pot(0), (POT * 700) / 10_000);
        t.seasonsTestSetHouse(ids[1], false); // a mark made by mistake: cleared, the place is still its own
        assertEq(_pot(1), (POT * 1_000) / 10_000);
        assertEq(views.seasonPot(1).claimed, (POT * 5_000) / 10_000);
    }

    /// @dev Whatever is marked and whenever, the pot never pays more than it holds and no two players share a rank.
    function testFuzz_ThePotNeverPaysTwice(uint256 seed) public {
        sadmin.seasonFundPot(1, POT);
        sadmin.seasonFundPot(2, POT); // the same escrow holds the next season's
        _crowd(28);
        for (uint256 k; k < 28; ++k) if (uint256(keccak256(abi.encode(seed, "m", k))) % 4 == 0) t.seasonsTestSetHouse(ids[k], true);
        if (seed % 2 == 0) seasons.seasonPlace(1, _all());
        vm.warp(T0 + 90 days);
        uint256 paid;
        uint256 ranks; // a bit per rank paid
        for (uint256 j; j < 28; ++j) {
            uint256 k = uint256(keccak256(abi.encode(seed, "o", j))) % 28;
            uint256 flip = uint256(keccak256(abi.encode(seed, "f", j)));
            if (flip % 3 == 0) t.seasonsTestSetHouse(ids[(flip >> 8) % 28], (flip >> 16) % 2 == 0);
            uint256 rank = _rank(k);
            if (rank == 0 || views.seasonStandingOf(1, ids[k]).potClaimed) continue;
            paid += _pot(k);
            // (the first claim settles the places: the rank it was paid at is the one it holds from then on)
            rank = _rank(k);
            assertEq(ranks & (1 << rank), 0, "a rank is paid once");
            ranks |= 1 << rank;
        }
        assertLe(paid, POT);
        assertEq(bal(LibLedger.escrow("season"), SEND), 2 * POT - paid, "season 2's pot is untouched");
    }
}
