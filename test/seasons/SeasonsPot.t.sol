// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";
import {SeasonPotView, SeasonStanding} from "../../contracts/seasons/SeasonsViewFacet.sol";

/// @dev The season pot: funding from the owner's ledger SEND, the top 25's shares by the rank-weight table,
///      the 60-day window, and the sweep of what is left to the treasury.
contract SeasonsPotTest is SeasonsFixture {
    uint256 internal constant POT = 1_000_000 * E18;
    uint256 internal constant SEND = LibLedger.SEND;

    uint256[] internal ids;
    address[] internal wallets;
    address internal esc;

    function setUp() public {
        setUpSeasons();
        esc = LibLedger.escrow("season");
        ownerSend(10 * POT);
    }

    /// @dev `n` accounts; account k (0-based) gets (k + 1) × 100 season XP, so the last is #1.
    function _crowd(uint256 n) internal {
        for (uint256 k; k < n; ++k) {
            (uint256 id, address w) = open(string(abi.encodePacked("p", vm.toString(k))));
            ids.push(id);
            wallets.push(w);
            credit(id, (k + 1) * 100);
        }
    }

    function _claim(address w, uint256 season) internal returns (uint256) {
        vm.prank(w);
        return seasons.seasonClaimPot(season);
    }

    function test_TheOwnerFundsAPotFromLedgerSend() public {
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonPotFunded(1, owner, POT, POT);
        sadmin.seasonFundPot(1, POT);
        sadmin.seasonFundPot(1, POT);
        sadmin.seasonFundPot(2, POT); // a season to come
        assertEq(bal(esc, SEND), 3 * POT);
        SeasonPotView memory p = views.seasonPot(1);
        assertEq(p.funded, 2 * POT);
        assertEq(p.unclaimed, 2 * POT);
        assertEq(p.claimOpensAt, T0 + 90 days);
        assertEq(p.claimClosesAt, T0 + 150 days);
        assertEq(views.seasonInfo(1).pot, 2 * POT);

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.seasonFundPot(1, POT);
        vm.expectRevert(SeasonZeroAmount.selector);
        sadmin.seasonFundPot(1, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotFundClosed.selector, 0, 0));
        sadmin.seasonFundPot(0, POT);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, owner, SEND, 7 * POT, 8 * POT));
        sadmin.seasonFundPot(1, 8 * POT);
        vm.warp(T0 + 90 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotFundClosed.selector, 1, T0 + 90 days));
        sadmin.seasonFundPot(1, POT);
    }

    function test_TheTopTwentyFiveShareThePotByRank() public {
        sadmin.seasonFundPot(1, POT);
        _crowd(26); // ids[25] is #1 ... ids[1] is #25; ids[0] fell off
        vm.prank(wallets[25]);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOver.selector, 1, T0 + 90 days));
        seasons.seasonClaimPot(1);

        vm.warp(T0 + 90 days);
        uint256 paid;
        for (uint256 rank = 1; rank <= 25; ++rank) {
            uint256 k = 26 - rank;
            uint256 share = (POT * LibSeasonsWeights.weight(rank)) / 10_000;
            assertEq(views.seasonStandingOf(1, ids[k]).potShare, share);
            vm.expectEmit(diamond);
            emit ISeasonEvents.SeasonPotClaimed(1, ids[k], wallets[k], rank, share);
            assertEq(_claim(wallets[k], 1), share);
            assertEq(bal(wallets[k], SEND), share);
            assertTrue(views.seasonStandingOf(1, ids[k]).potClaimed);
            paid += share;
        }
        assertEq(paid, POT, "the table shares the whole pot");
        assertEq(bal(wallets[25], SEND), 200_000 * E18, "#1 takes 20%");
        assertEq(bal(wallets[1], SEND), 16_000 * E18, "#25 takes 1.6%");
        assertEq(bal(esc, SEND), 0);
        assertEq(views.seasonPot(1).claimed, POT);

        vm.expectRevert(abi.encodeWithSelector(SeasonPotAlreadyClaimed.selector, 1));
        _claim(wallets[25], 1);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotRanked.selector, 1, ids[0]));
        _claim(wallets[0], 1);
        vm.warp(T0 + 150 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonNothingToSweep.selector, 1));
        sadmin.seasonSweepPot(1);
    }

    function test_AnEmptyPotPaysNothingButCountsTheClaim() public {
        _crowd(1);
        vm.warp(T0 + 90 days);
        assertEq(_claim(wallets[0], 1), 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotAlreadyClaimed.selector, 1));
        _claim(wallets[0], 1);
    }

    function test_ThePotIsTheWalletsOwnNeverRelayedNorReadOnly() public {
        sadmin.seasonFundPot(1, POT);
        _crowd(2);
        vm.warp(T0 + 90 days);
        // even marked relayable by mistake, the relay cannot move SEND: walletActor never answers for it
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimPot.selector, true);
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        t.seasonsTestRelay(ids[1], abi.encodeCall(SeasonsFacet.seasonClaimPot, (1)));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        seasons.seasonClaimPot(1);
        t.seasonsTestSetReadOnly(ids[1], uint64(T0 + 91 days));
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, ids[1], uint64(T0 + 91 days)));
        _claim(wallets[1], 1);
        vm.warp(T0 + 91 days);
        assertEq(_claim(wallets[1], 1), (POT * 2_000) / 10_000);
    }

    /// @dev The audit of 2026-12-08 (LOW): a pause used to close the claim while the 60 days ran on, and the
    ///      owner then swept the winners' shares. A pot is SEND already set aside: it pays through a pause.
    function test_APausedModuleStillPaysThePot() public {
        sadmin.seasonFundPot(1, POT);
        _crowd(3);
        vm.warp(T0 + 90 days);
        admin.adminSetPaused("season", true);
        // the pause holds for the whole window but its last second: #1 and #2 still take their shares
        assertEq(_claim(wallets[2], 1), (POT * 2_000) / 10_000);
        vm.warp(T0 + 150 days - 1);
        assertEq(_claim(wallets[1], 1), (POT * LibSeasonsWeights.weight(2)) / 10_000);
        assertEq(bal(wallets[1], SEND), (POT * LibSeasonsWeights.weight(2)) / 10_000);
        // every other rule of the claim holds in a pause: once each, ranked accounts only, inside the window
        vm.expectRevert(abi.encodeWithSelector(SeasonPotAlreadyClaimed.selector, 1));
        _claim(wallets[1], 1);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        seasons.seasonClaimPot(1);
        vm.warp(T0 + 150 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotClosed.selector, 1, T0 + 150 days));
        _claim(wallets[0], 1);
        // the sweep takes only what nobody claimed
        uint256 left = POT - (POT * 2_000) / 10_000 - (POT * LibSeasonsWeights.weight(2)) / 10_000;
        assertEq(sadmin.seasonSweepPot(1), left);
        assertEq(bal(esc, SEND), 0);
    }

    function test_ClaimsCloseAfterSixtyDaysAndTheRestGoesToTheTreasury() public {
        sadmin.seasonFundPot(1, POT);
        _crowd(3); // three places of 25: 20% + 13% + 10% claimable
        vm.warp(T0 + 90 days);
        _claim(wallets[2], 1); // #1 claims; #2 and #3 never do
        vm.warp(T0 + 150 days - 1);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotSweepTooSoon.selector, 1, T0 + 150 days));
        sadmin.seasonSweepPot(1);
        vm.warp(T0 + 150 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotClosed.selector, 1, T0 + 150 days));
        _claim(wallets[1], 1);

        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.seasonSweepPot(1);
        uint256 left = POT - (POT * 2_000) / 10_000;
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonPotSwept(1, treasury, left);
        assertEq(sadmin.seasonSweepPot(1), left);
        assertEq(bal(treasury, SEND), left);
        assertEq(bal(esc, SEND), 0);
        SeasonPotView memory p = views.seasonPot(1);
        assertTrue(p.swept);
        assertEq(p.unclaimed, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonPotAlreadySwept.selector, 1));
        sadmin.seasonSweepPot(1);
        vm.expectRevert(abi.encodeWithSelector(SeasonNothingToSweep.selector, 0));
        sadmin.seasonSweepPot(0);
    }

    function test_EachSeasonsPotIsItsOwn() public {
        sadmin.seasonFundPot(1, POT);
        sadmin.seasonFundPot(2, 2 * POT);
        _crowd(1);
        vm.warp(T0 + 150 days); // season 1's window has closed; season 2 runs
        assertEq(sadmin.seasonSweepPot(1), POT);
        assertEq(bal(esc, SEND), 2 * POT, "season 2's pot is untouched");
        credit(ids[0], 1);
        vm.warp(T0 + 180 days);
        assertEq(_claim(wallets[0], 2), (2 * POT * 2_000) / 10_000);
    }
}

/// @dev The rank-weight table, restated (basis points).
library LibSeasonsWeights {
    function weight(uint256 rank) internal pure returns (uint256) {
        uint16[25] memory w = [2000, 1300, 1000, 700, 600, 500, 450, 400, 350, 300, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160];
        return w[rank - 1];
    }
}
