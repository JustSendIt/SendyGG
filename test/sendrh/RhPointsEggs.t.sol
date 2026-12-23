// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./RhPointsFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RhEggsView} from "../../contracts/sendrh/RhPointsViewFacet.sol";

/// @dev The hunt (server.js:18239-18266, public/eggs.js): 100 eggs, each paid
///      once per account, claimed by commit-reveal against the owner's hashes.
contract RhPointsEggsTest is RhPointsFixture {
    uint256 internal alice;
    address internal aliceW;
    uint256 internal mallory;
    address internal malloryW;

    function setUp() public {
        setUpPoints();
        (alice, aliceW) = open("alice");
        (mallory, malloryW) = open("mallory");
        // the owner hides eggs 1..99 (100 stays unhidden for the refusal test)
        uint256[] memory ids = new uint256[](99);
        bytes32[] memory hashes = new bytes32[](99);
        for (uint256 i; i < 99; ++i) {
            ids[i] = i + 1;
            hashes[i] = LibRhPoints.eggHashOf(i + 1, secretOf(i + 1));
        }
        pts.rhEggSetHashes(ids, hashes);
    }

    function secretOf(uint256 id) internal pure returns (bytes32) {
        return keccak256(abi.encode("the game's secret for egg", id));
    }

    function hide(uint256 id) internal {
        uint256[] memory ids = new uint256[](1);
        bytes32[] memory hashes = new bytes32[](1);
        ids[0] = id;
        hashes[0] = LibRhPoints.eggHashOf(id, secretOf(id));
        pts.rhEggSetHashes(ids, hashes);
    }

    function commit(address wallet, uint256 account, uint256 id, bytes32 secret, bytes32 salt) internal returns (bytes32 c) {
        c = LibRhPoints.eggCommitmentOf(account, id, secret, salt);
        vm.prank(wallet);
        pts.rhEggCommit(c);
    }

    function reveal(address wallet, uint256 id, bytes32 secret, bytes32 salt) internal returns (uint256) {
        vm.prank(wallet);
        return pts.rhEggReveal(id, secret, salt);
    }

    /// @dev A whole claim: commit, the next block, reveal.
    function claim(address wallet, uint256 account, uint256 id) internal returns (uint256) {
        commit(wallet, account, id, secretOf(id), bytes32(id));
        vm.roll(block.number + 1);
        return reveal(wallet, id, secretOf(id), bytes32(id));
    }

    function ids1(uint256 id) internal pure returns (uint256[] memory a) {
        a = new uint256[](1);
        a[0] = id;
    }

    // ------------------------------------------------------------------
    // hiding
    // ------------------------------------------------------------------

    function test_OnlyTheOwnerHidesEggs() public {
        uint256[] memory ids = ids1(100);
        bytes32[] memory hashes = new bytes32[](1);
        hashes[0] = LibRhPoints.eggHashOf(100, secretOf(100));
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        pts.rhEggSetHashes(ids, hashes);
        assertFalse(views.rhEggHidden(100));
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhEggHashSet(100, hashes[0]);
        pts.rhEggSetHashes(ids, hashes);
        assertTrue(views.rhEggHidden(100));
        assertEq(views.rhEggHashOf(100, secretOf(100)), hashes[0]);

        vm.expectRevert(RhLengthMismatch.selector);
        pts.rhEggSetHashes(ids, new bytes32[](2));
        vm.expectRevert(abi.encodeWithSelector(RhNoSuchEgg.selector, 0));
        pts.rhEggSetHashes(ids1(0), hashes);
        vm.expectRevert(abi.encodeWithSelector(RhNoSuchEgg.selector, 101));
        pts.rhEggSetHashes(ids1(101), hashes);
        vm.expectRevert(abi.encodeWithSelector(RhEggBatchTooLong.selector, 101));
        pts.rhEggSetHashes(new uint256[](101), new bytes32[](101));
    }

    // ------------------------------------------------------------------
    // claiming
    // ------------------------------------------------------------------

    function test_CommitThenRevealPaysTwenty() public {
        bytes32 c = LibRhPoints.eggCommitmentOf(alice, 7, secretOf(7), "salt");
        assertEq(views.rhEggCommitmentOf(alice, 7, secretOf(7), "salt"), c);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhEggCommitted(alice, c);
        commit(aliceW, alice, 7, secretOf(7), "salt");
        (uint256 who, uint256 at) = views.rhEggCommitment(c);
        assertEq(who, alice);
        assertEq(at, block.number);

        vm.roll(block.number + 1);
        bytes32 ref = LibRhPoints.ref(RH_EGG, alice, 7);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhEggFound(alice, 7);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhPointsAwarded(alice, RH_EGG, ref, 20, 20, 100);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhEggPaid(alice, 7, 20);
        assertEq(reveal(aliceW, 7, secretOf(7), "salt"), 20);

        assertEq(stored(alice), 20);
        assertTrue(views.rhRefSpent(ref), "ref egg:<account>:<id>");
        (who,) = views.rhEggCommitment(c);
        assertEq(who, 0, "a commitment is spent by its reveal");
        RhEggsView memory v = views.rhEggs(alice);
        assertEq(v.found.length, 1);
        assertEq(v.found[0], 7);
        assertEq(v.unpaid.length, 0);
        assertEq(v.total, 100);
        assertEq(views.rhPoints(alice).eggsFound, 1);
    }

    function test_ARevealNeedsALaterBlock() public {
        commit(aliceW, alice, 7, secretOf(7), "salt");
        vm.expectRevert(abi.encodeWithSelector(RhEggRevealTooSoon.selector, block.number + 1));
        reveal(aliceW, 7, secretOf(7), "salt");
        vm.roll(block.number + 1);
        assertEq(reveal(aliceW, 7, secretOf(7), "salt"), 20);
    }

    function test_AWrongSecretOrAnUnhiddenEggIsRefused() public {
        bytes32 wrong = keccak256("a guess");
        commit(aliceW, alice, 7, wrong, "salt");
        commit(aliceW, alice, 100, secretOf(100), "salt");
        vm.roll(block.number + 1);
        vm.expectRevert(abi.encodeWithSelector(RhEggWrongSecret.selector, 7));
        reveal(aliceW, 7, wrong, "salt");
        vm.expectRevert(abi.encodeWithSelector(RhEggNotHidden.selector, 100));
        reveal(aliceW, 100, secretOf(100), "salt");
        vm.expectRevert(abi.encodeWithSelector(RhNoSuchEgg.selector, 101));
        reveal(aliceW, 101, secretOf(7), "salt");
        // hidden later, the same commitment reveals
        hide(100);
        assertEq(reveal(aliceW, 100, secretOf(100), "salt"), 20);
    }

    function test_ASeenRevealCannotBeFrontRun() public {
        commit(aliceW, alice, 7, secretOf(7), "salt");
        vm.roll(block.number + 1);
        // alice's reveal sits in the mempool; mallory copies its arguments and goes first
        bytes32 hers = LibRhPoints.eggCommitmentOf(mallory, 7, secretOf(7), "salt");
        vm.expectRevert(abi.encodeWithSelector(RhEggNoCommitment.selector, hers));
        reveal(malloryW, 7, secretOf(7), "salt");
        // committing now does not help: her reveal must wait for a later block
        commit(malloryW, mallory, 7, secretOf(7), "salt");
        vm.expectRevert(abi.encodeWithSelector(RhEggRevealTooSoon.selector, block.number + 1));
        reveal(malloryW, 7, secretOf(7), "salt");
        // alice's reveal lands
        assertEq(reveal(aliceW, 7, secretOf(7), "salt"), 20);
        assertEq(stored(mallory), 0);
        // what commit-reveal cannot do: once revealed on-chain the secret is public, and a later
        // claim by anyone works (the hunt's trust is the site's: a find is self-attested)
        vm.roll(block.number + 1);
        assertEq(reveal(malloryW, 7, secretOf(7), "salt"), 20);
    }

    function test_AFindIsPaidOnce() public {
        assertEq(claim(aliceW, alice, 7), 20);
        commit(aliceW, alice, 7, secretOf(7), "again");
        vm.roll(block.number + 1);
        vm.expectRevert(abi.encodeWithSelector(RhEggAlreadyFound.selector, 7));
        reveal(aliceW, 7, secretOf(7), "again");
        assertEq(stored(alice), 20);
    }

    function test_CommitmentRefusals() public {
        vm.prank(aliceW);
        vm.expectRevert(RhEggBadCommitment.selector);
        pts.rhEggCommit(bytes32(0));
        bytes32 c = commit(aliceW, alice, 7, secretOf(7), "salt");
        vm.prank(malloryW);
        vm.expectRevert(abi.encodeWithSelector(RhEggCommitmentTaken.selector, c));
        pts.rhEggCommit(c);
        vm.prank(stranger);
        vm.expectRevert();
        pts.rhEggCommit(keccak256("no account"));
    }

    // ------------------------------------------------------------------
    // caps and paying later
    // ------------------------------------------------------------------

    function test_TheDailyCapLeavesAFindUnpaidUntilLater() public {
        for (uint256 id = 1; id <= 25; ++id) assertEq(claim(aliceW, alice, id), 20);
        assertEq(claim(aliceW, alice, 26), 0, "the 26th find today");
        assertEq(stored(alice), 500);
        RhEggsView memory v = views.rhEggs(alice);
        assertEq(v.found.length, 26);
        assertEq(v.unpaid.length, 1);
        assertEq(v.unpaid[0], 26);
        assertFalse(views.rhRefSpent(LibRhPoints.ref(RH_EGG, alice, 26)));
        // the client's re-send the same day still finds the cap full
        vm.prank(aliceW);
        assertEq(pts.rhEggPayUnpaid(ids1(26)), 0);
        // a later day pays it, without the secret again
        warpDay(1, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit IRhPointEvents.RhEggPaid(alice, 26, 20);
        vm.prank(aliceW);
        assertEq(pts.rhEggPayUnpaid(ids1(26)), 20);
        assertEq(views.rhEggs(alice).unpaid.length, 0);
        assertEq(stored(alice), 520);
    }

    function test_ABudgetSqueezeHoldsAFindBackWithoutAZeroRow() public {
        t.rhPointsTestLiveCommunity(alice, true);
        pay(alice, RH_COMMUNITY_FOUNDER, 15_000, r("founder", 1)); // the day's social budget, all of it
        assertEq(claim(aliceW, alice, 9), 0);
        assertEq(views.rhEggs(alice).unpaid.length, 1);
        assertEq(t.rhPointsTestDayCount(alice, RH_EGG), 0, "no zero row, no count");
        assertFalse(views.rhRefSpent(LibRhPoints.ref(RH_EGG, alice, 9)));
        warpDay(1, 0);
        vm.prank(aliceW);
        assertEq(pts.rhEggPayUnpaid(ids1(9)), 200, "20 times the 10x community boost");
    }

    function test_PayUnpaidRefusalsAndSkips() public {
        claim(aliceW, alice, 3);
        vm.startPrank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(RhEggNotUnpaid.selector, 4));
        pts.rhEggPayUnpaid(ids1(4));
        assertEq(pts.rhEggPayUnpaid(ids1(3)), 0, "already paid: skipped");
        vm.expectRevert(abi.encodeWithSelector(RhNoSuchEgg.selector, 0));
        pts.rhEggPayUnpaid(ids1(0));
        vm.expectRevert(abi.encodeWithSelector(RhEggBatchTooLong.selector, 101));
        pts.rhEggPayUnpaid(new uint256[](101));
        vm.stopPrank();
    }

    function test_TheHundredthFind() public {
        hide(100);
        for (uint256 d; d < 4; ++d) {
            warpDay(d, 12 hours);
            for (uint256 i = 1; i <= 25; ++i) {
                uint256 id = d * 25 + i;
                if (id < 100) {
                    assertEq(claim(aliceW, alice, id), 20);
                    continue;
                }
                commit(aliceW, alice, id, secretOf(id), "last");
                vm.roll(block.number + 1);
                vm.expectEmit(true, true, true, true, diamond);
                emit IRhPointEvents.RhEggHuntComplete(alice);
                assertEq(reveal(aliceW, id, secretOf(id), "last"), 20);
            }
        }
        assertEq(views.rhEggs(alice).found.length, 100);
        assertEq(views.rhPoints(alice).eggsFound, 100);
        assertEq(stored(alice), 2_000, "100 eggs at 20 base, over four days at 25 a day");
    }

    // ------------------------------------------------------------------
    // who may claim
    // ------------------------------------------------------------------

    function test_ReadOnlyAccountsCannotHunt() public {
        bytes32 c = LibRhPoints.eggCommitmentOf(alice, 7, secretOf(7), "salt");
        commit(aliceW, alice, 7, secretOf(7), "salt");
        uint64 until = uint64(block.timestamp + 1 days);
        t.rhPointsTestSetReadOnly(alice, until);
        vm.roll(block.number + 1);
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, alice, until));
        pts.rhEggCommit(keccak256("another"));
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, alice, until));
        pts.rhEggReveal(7, secretOf(7), "salt");
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, alice, until));
        pts.rhEggPayUnpaid(ids1(7));
        // the commitment waits out the sanction
        vm.warp(until);
        assertEq(reveal(aliceW, 7, secretOf(7), "salt"), 20);
        (uint256 who,) = views.rhEggCommitment(c);
        assertEq(who, 0);
    }

    function test_TheGameServerClaimsForAPlayer() public {
        bytes32 c = LibRhPoints.eggCommitmentOf(alice, 7, secretOf(7), "salt");
        vm.prank(operator);
        t.rhPointsTestRelay(alice, abi.encodeCall(RhPointsFacet.rhEggCommit, (c)));
        vm.roll(block.number + 1);
        vm.prank(operator);
        bytes memory ret = t.rhPointsTestRelay(alice, abi.encodeCall(RhPointsFacet.rhEggReveal, (7, secretOf(7), "salt")));
        assertEq(abi.decode(ret, (uint256)), 20);
        assertEq(stored(alice), 20);
    }

    function test_EggClaimsAreRateLimited() public {
        for (uint256 i; i < 30; ++i) commit(aliceW, alice, 1, secretOf(1), bytes32(i));
        uint256 window = 10 minutes;
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(LibRhAccounts.RhRateLimited.selector, alice, bytes32("rh.egg"), (T0 / window + 1) * window));
        pts.rhEggCommit(keccak256("one more"));
    }

    function test_EggClaimsPauseWithTheModule() public {
        admin.adminSetPaused(LibRhPoints.MODULE, true);
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRhPoints.MODULE));
        pts.rhEggCommit(keccak256("c"));
    }

    function test_AReplacedHashTakesTheNewSecret() public {
        claim(aliceW, alice, 5);
        bytes32 fresh = keccak256("a new secret for egg 5");
        uint256[] memory ids = ids1(5);
        bytes32[] memory hashes = new bytes32[](1);
        hashes[0] = LibRhPoints.eggHashOf(5, fresh);
        pts.rhEggSetHashes(ids, hashes);
        commit(malloryW, mallory, 5, secretOf(5), "s");
        vm.roll(block.number + 1);
        vm.expectRevert(abi.encodeWithSelector(RhEggWrongSecret.selector, 5));
        reveal(malloryW, 5, secretOf(5), "s");
        assertEq(views.rhEggs(alice).found.length, 1, "finds already made stay");
    }
}
