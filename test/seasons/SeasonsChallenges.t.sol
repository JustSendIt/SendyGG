// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture, SeasonsProbeFacet} from "./SeasonsFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {LedgerFacet} from "../../contracts/ledger/LedgerFacet.sol";
import {LibRhAccounts, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";
import {SeasonChallengeState} from "../../contracts/seasons/SeasonsViewFacet.sol";

/// @dev Challenges: every argument and read mode, the views that must read as "not met" (reverts, short or
///      no data, writes, offsets past the end, the diamond's own state-changing functions), weeks, seasons,
///      lists and their identity, validation, the progress view and the relay.
contract SeasonsChallengesTest is SeasonsFixture {
    uint256 internal alice;
    address internal aliceW;

    bytes4 internal constant WALLET = SeasonsProbeFacet.probeWallet.selector;
    bytes4 internal constant ACCT = SeasonsProbeFacet.probeAccount.selector;

    function setUp() public {
        setUpSeasons();
        (alice, aliceW) = open("alice");
    }

    function _standing(SeasonChallenge memory c) internal {
        sadmin.seasonSetStandingChallenges(one(c));
    }

    function _claim(address w, uint256 season, uint256 id) internal returns (uint256) {
        vm.prank(w);
        return seasons.seasonClaimChallenge(season, id);
    }

    function _notMet(uint256 id, bool answered, uint256 value, uint256 min) internal {
        vm.expectRevert(abi.encodeWithSelector(SeasonChallengeNotMet.selector, id, answered, value, min));
        _claim(aliceW, 1, id);
    }

    // ------------------------------------------------------------------
    // the argument and read modes
    // ------------------------------------------------------------------

    function test_AWalletChallengeReadsTheWalletThatClaims() public {
        _standing(challenge(WALLET, 0, 0, 1, 450, 0, 5));
        probe.probeSetWallet(aliceW, 4);
        _notMet(0, true, 4, 5);
        probe.probeSetWallet(aliceW, 5);
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonChallengeClaimed(1, 0, alice, 450, 5);
        assertEq(_claim(aliceW, 1, 0), 5);
        assertEq(views.seasonXp(1, alice), 450);
        assertTrue(views.seasonChallengeDone(1, 0, alice));
        vm.expectRevert(abi.encodeWithSelector(SeasonChallengeAlreadyDone.selector, 1, 0));
        _claim(aliceW, 1, 0);
    }

    function test_ASendIdChallengeReadsTheAccount() public {
        _standing(challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 1, 300, 0, 3));
        probe.probeSetAccount(alice, 2);
        _notMet(0, true, 2, 3);
        probe.probeSetAccount(alice, 3);
        _claim(aliceW, 1, 0);
        assertEq(views.seasonXp(1, alice), 300);
    }

    function test_ASecondArgumentAndABool() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](2);
        list[0] = challenge(SeasonsProbeFacet.probePair.selector, SEASON_ARG_EXTRA, 0, 1, 100, 3, 6); // score × 3
        list[1] = challenge(SeasonsProbeFacet.probeFlag.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 1);
        sadmin.seasonSetStandingChallenges(list);
        probe.probeSetWallet(aliceW, 2);
        _claim(aliceW, 1, 0);
        _notMet(1, true, 0, 1);
        probe.probeSetAccount(alice, 9);
        assertEq(_claim(aliceW, 1, 1), 1, "true reads as 1");
    }

    function test_FollowingTheOffsetReadsArraysAndStructsWithDynamicFields() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](5);
        uint8 deref = SEASON_ARG_ACCOUNT | SEASON_READ_DEREF;
        list[0] = challenge(SeasonsProbeFacet.probeList.selector, deref, 0, 1, 100, 0, 3); // the array's length
        list[1] = challenge(SeasonsProbeFacet.probeList.selector, deref, 2, 1, 100, 0, 101); // its element 1
        list[2] = challenge(SeasonsProbeFacet.probeTuple.selector, deref, 2, 1, 100, 0, 3); // the struct's third field
        list[3] = challenge(SeasonsProbeFacet.probeTuple.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 33); // no deref: the offset, 32
        list[4] = challenge(SeasonsProbeFacet.probeStatic.selector, SEASON_ARG_ACCOUNT, 2, 1, 100, 0, 3); // static words need none
        sadmin.seasonSetStandingChallenges(list);
        probe.probeSetAccount(alice, 3);
        assertEq(_claim(aliceW, 1, 0), 3);
        assertEq(_claim(aliceW, 1, 1), 101);
        assertEq(_claim(aliceW, 1, 2), 3);
        _notMet(3, true, 32, 33);
        assertEq(_claim(aliceW, 1, 4), 3);
        // past the end of the array: unanswered
        probe.probeSetAccount(alice, 1);
        SeasonChallengeState memory v = views.seasonChallengeCheck(1, 1, alice, aliceW);
        assertFalse(v.answered);
    }

    // ------------------------------------------------------------------
    // what reads as "not met"
    // ------------------------------------------------------------------

    function test_RevertsShortDataNothingWritesAndBadOffsetsAreNotMet() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](6);
        list[0] = challenge(SeasonsProbeFacet.probeRevert.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[1] = challenge(SeasonsProbeFacet.probeShort.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[2] = challenge(SeasonsProbeFacet.probeNothing.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[3] = challenge(SeasonsProbeFacet.probeWrite.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 1);
        list[4] = challenge(SeasonsProbeFacet.probeBadOffset.selector, SEASON_ARG_ACCOUNT | SEASON_READ_DEREF, 0, 1, 100, 0, 0);
        list[5] = challenge(ACCT, SEASON_ARG_ACCOUNT, 1, 1, 100, 0, 0); // a second word that isn't there
        sadmin.seasonSetStandingChallenges(list);
        _notMet(0, false, 0, 0);
        _notMet(1, false, 0, 0);
        _notMet(2, false, 0, 0);
        _notMet(3, false, 0, 1);
        _notMet(4, false, 0, 0);
        _notMet(5, false, 0, 0);
        assertEq(probe.probeWrites(), 0, "the write never happened");
        assertEq(views.seasonXp(1, alice), 0);
    }

    /// @dev The owner may point a challenge at any selector the diamond serves, its own writes included. A
    ///      staticcall refuses every write, so even the season hook itself only reads as "not met".
    function test_TheDiamondsOwnWritesAreNeverMet() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](4);
        list[0] = challenge(SeasonsFacet.seasonCredit.selector, SEASON_ARG_ACCOUNT | SEASON_ARG_EXTRA, 0, 1, 100, 1e9, 0);
        list[1] = challenge(SeasonsFacet.seasonClaimItem.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[2] = challenge(LedgerFacet.ledgerDepositSend.selector, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[3] = challenge(SeasonsFacet.seasonClaimChallenge.selector, SEASON_ARG_ACCOUNT | SEASON_ARG_EXTRA, 0, 1, 100, 0, 0);
        sadmin.seasonSetStandingChallenges(list);
        credit(alice, 300);
        for (uint256 i; i < 4; ++i) _notMet(i, false, 0, 0);
        assertEq(views.seasonXp(1, alice), 300, "the hook credited nothing");
        assertFalse(views.seasonOwns(alice, item(1, 1, 0)));
        for (uint256 i; i < 4; ++i) assertFalse(views.seasonChallengeCheck(1, i, alice, aliceW).answered);
    }

    // ------------------------------------------------------------------
    // weeks, seasons and lists
    // ------------------------------------------------------------------

    function test_AChallengeOpensInItsWeek() public {
        _standing(challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 3, 100, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(SeasonChallengeNotOpen.selector, 0, T0 + 14 days));
        _claim(aliceW, 1, 0);
        vm.warp(T0 + 14 days - 1);
        vm.expectRevert(abi.encodeWithSelector(SeasonChallengeNotOpen.selector, 0, T0 + 14 days));
        _claim(aliceW, 1, 0);
        vm.warp(T0 + 14 days);
        _claim(aliceW, 1, 0);
    }

    function test_OnlyTheSeasonRunningNowAndAgainEachSeason() public {
        _standing(challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 2, 1));
        _claim(aliceW, 2, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 0, 1));
        _claim(aliceW, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonNoSuchChallenge.selector, 1, 1));
        _claim(aliceW, 1, 1);
        _claim(aliceW, 1, 0);
        vm.warp(T0 + 90 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotCurrent.selector, 1, 2));
        _claim(aliceW, 1, 0);
        _claim(aliceW, 2, 0); // the standing set plays every season
        assertEq(views.seasonXp(1, alice), 100);
        assertEq(views.seasonXp(2, alice), 100);
    }

    function test_ASeasonsOwnListReplacesTheStandingSet() public {
        _standing(challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0));
        sadmin.seasonSetChallenges(2, one(challenge(WALLET, 0, 0, 2, 900, 0, 0)));
        (SeasonChallenge[] memory s1, bool own1) = views.seasonChallenges(1);
        (SeasonChallenge[] memory s2, bool own2) = views.seasonChallenges(2);
        assertFalse(own1);
        assertEq(s1[0].xp, 100);
        assertTrue(own2);
        assertEq(s2[0].xp, 900);
        assertEq(views.seasonInfo(2).challenges, 1);
        assertTrue(views.seasonInfo(2).ownChallenges);
        // clearing it brings the standing set back
        sadmin.seasonSetChallenges(2, new SeasonChallenge[](0));
        (s2, own2) = views.seasonChallenges(2);
        assertFalse(own2);
        assertEq(s2[0].xp, 100);
        // a season over is fixed
        vm.warp(T0 + 90 days);
        vm.expectRevert(abi.encodeWithSelector(SeasonEnded.selector, 1));
        sadmin.seasonSetChallenges(1, new SeasonChallenge[](0));
        vm.expectRevert(abi.encodeWithSelector(SeasonEnded.selector, 0));
        sadmin.seasonSetChallenges(0, new SeasonChallenge[](0));
        sadmin.seasonSetChallenges(2, new SeasonChallenge[](0)); // the one running now is still the owner's to set
    }

    function test_AChallengeIsKnownByAllItsFields() public {
        SeasonChallenge memory a = challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        SeasonChallenge memory b = challenge(WALLET, 0, 0, 1, 200, 0, 0);
        _standing(a);
        _claim(aliceW, 1, 0);
        SeasonChallenge[] memory list = new SeasonChallenge[](2);
        (list[0], list[1]) = (b, a);
        sadmin.seasonSetStandingChallenges(list);
        assertTrue(views.seasonChallengeDone(1, 1, alice), "a kept its claim at its new index");
        assertFalse(views.seasonChallengeDone(1, 0, alice));
        vm.expectRevert(abi.encodeWithSelector(SeasonChallengeAlreadyDone.selector, 1, 1));
        _claim(aliceW, 1, 1);
        _claim(aliceW, 1, 0);
        // a changed challenge is a new one
        a.min = 0;
        a.xp = 101;
        _standing(a);
        _claim(aliceW, 1, 0);
        assertEq(views.seasonXp(1, alice), 100 + 200 + 101);
        assertFalse(views.seasonChallengeDone(1, 5, alice), "no such challenge reads as not done");
    }

    function test_TheOwnerSetsOnlyChallengesThatCanBe() public {
        SeasonChallenge[6] memory bad = [
            challenge(bytes4(0), 0, 0, 1, 100, 0, 0),
            challenge(bytes4(0xdeadbeef), 0, 0, 1, 100, 0, 0), // the diamond serves no such function
            challenge(ACCT, 8, 0, 1, 100, 0, 0),
            challenge(ACCT, 0, 0, 0, 100, 0, 0),
            challenge(ACCT, 0, 0, 14, 100, 0, 0),
            challenge(ACCT, 0, 0, 1, 0, 0, 0)
        ];
        for (uint256 i; i < bad.length; ++i) {
            SeasonChallenge[] memory list = new SeasonChallenge[](2);
            (list[0], list[1]) = (challenge(ACCT, 0, 0, 1, 100, 0, 0), bad[i]);
            vm.expectRevert(abi.encodeWithSelector(SeasonBadChallenge.selector, 1));
            sadmin.seasonSetStandingChallenges(list);
            vm.expectRevert(abi.encodeWithSelector(SeasonBadChallenge.selector, 1));
            sadmin.seasonSetChallenges(1, list);
        }
        vm.expectRevert(abi.encodeWithSelector(SeasonTooManyChallenges.selector, 33));
        sadmin.seasonSetStandingChallenges(new SeasonChallenge[](33));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.seasonSetStandingChallenges(new SeasonChallenge[](0));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        sadmin.seasonSetChallenges(1, new SeasonChallenge[](0));
    }

    // ------------------------------------------------------------------
    // the progress view and who may claim
    // ------------------------------------------------------------------

    function test_TheCheckShowsProgressWithoutClaiming() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](2);
        list[0] = challenge(WALLET, 0, 0, 1, 100, 0, 5);
        list[1] = challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 4, 100, 0, 1);
        sadmin.seasonSetStandingChallenges(list);
        probe.probeSetWallet(aliceW, 7);
        SeasonChallengeState memory v = views.seasonChallengeCheck(1, 0, alice, aliceW);
        assertTrue(v.open);
        assertFalse(v.done);
        assertTrue(v.answered);
        assertEq(v.value, 7);
        assertEq(v.min, 5);
        assertTrue(v.met);
        assertEq(v.opensAt, T0);
        v = views.seasonChallengeCheck(1, 1, alice, aliceW);
        assertFalse(v.open);
        assertEq(v.opensAt, T0 + 21 days);
        assertFalse(v.met);
        assertFalse(views.seasonChallengeCheck(2, 0, alice, aliceW).open, "season 2 has not started");
        _claim(aliceW, 1, 0);
        assertTrue(views.seasonChallengeCheck(1, 0, alice, aliceW).done);
        vm.expectRevert(abi.encodeWithSelector(SeasonNoSuchChallenge.selector, 1, 2));
        views.seasonChallengeCheck(1, 2, alice, aliceW);
    }

    function test_TheRelayClaimsSendIdChallengesOnly() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](2);
        list[0] = challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[1] = challenge(WALLET, 0, 0, 1, 100, 0, 0);
        sadmin.seasonSetStandingChallenges(list);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimChallenge.selector, true);
        vm.prank(operator);
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonsFacet.seasonClaimChallenge, (1, 0)));
        assertTrue(views.seasonChallengeDone(1, 0, alice));
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        t.seasonsTestRelay(alice, abi.encodeCall(SeasonsFacet.seasonClaimChallenge, (1, 1)));
        _claim(aliceW, 1, 1); // the wallet's own call
        assertEq(views.seasonXp(1, alice), 200);
    }

    function test_ReadOnlyAccountsWaitToClaim() public {
        SeasonChallenge[] memory list = new SeasonChallenge[](2);
        list[0] = challenge(ACCT, SEASON_ARG_ACCOUNT, 0, 1, 100, 0, 0);
        list[1] = challenge(WALLET, 0, 0, 1, 100, 0, 0);
        sadmin.seasonSetStandingChallenges(list);
        t.seasonsTestSetReadOnly(alice, uint64(T0 + 1 days));
        for (uint256 i; i < 2; ++i) {
            vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, alice, uint64(T0 + 1 days)));
            _claim(aliceW, 1, i);
        }
    }
}
