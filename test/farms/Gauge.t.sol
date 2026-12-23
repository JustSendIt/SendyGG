// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";
import {FaBase} from "./FaBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {GaugeFacet} from "../../contracts/farms/GaugeFacet.sol";
import {GaugeViewFacet, GaugeView} from "../../contracts/farms/GaugeViewFacet.sol";
import {GaugeInit} from "../../contracts/farms/init/GaugeInit.sol";
import {
    LibSendGauge,
    ITgGaugeEvents,
    GaugeAllocation,
    GaugeEpochView,
    GaugeVoterView,
    GaugeAlreadyInitialized,
    GaugeNotInitialized,
    GaugeNotPositionOwner,
    GaugeArrayLengthMismatch,
    GaugeTooManyGauges,
    GaugeVoteWindowClosed,
    GaugeCommitWindowClosed,
    GaugeAlreadyVotedThisEpoch,
    GaugeUserAlreadyVoted,
    GaugeLockExpired,
    GaugeZeroVotingPower,
    GaugeInvalidGauge,
    GaugeZeroWeight,
    GaugeWeightAboveCap,
    GaugeDuplicateGauge,
    GaugeWeightsMustSumToBps,
    GaugeZeroCommitment,
    GaugeAlreadyCommitted,
    GaugeUserHasActiveCommit,
    GaugeNoActiveCommit,
    GaugeCancelWindowClosed,
    GaugeRevealWindowNotOpen,
    GaugeNoCommitment,
    GaugeNotCommitter,
    GaugeCommitmentMismatch
} from "../../contracts/farms/libraries/LibSendGauge.sol";

/// @dev Runs LibSendGauge's tally maths on its own storage, to pin the quorum
///      and the 50% cap on hand-made tallies.
contract GaugeMathHarness {
    function set(uint256 epoch, uint256[] calldata weights, uint256 voters, uint256 snapshot) external {
        LibSendGauge.Storage storage st = LibSendGauge.s();
        uint256 total;
        for (uint256 i; i < weights.length; ++i) {
            uint256 g = i + 1;
            st.weight[epoch][g] = weights[i];
            total += weights[i];
            if (weights[i] > st.topWeight[epoch]) {
                st.topWeight[epoch] = weights[i];
                st.topGauge[epoch] = g;
            }
        }
        st.totalWeight[epoch] = total;
        st.distinctVoters[epoch] = voters;
        st.snapshotPower[epoch] = snapshot + 1;
    }

    function rel(uint256 epoch, uint256 gauge) external view returns (uint256) {
        return LibSendGauge.relativeWeight(LibSendGauge.s(), epoch, gauge);
    }

    function quorum(uint256 epoch) external view returns (bool) {
        return LibSendGauge.quorumMet(LibSendGauge.s(), epoch);
    }
}

contract GaugeMathTest is Test {
    GaugeMathHarness internal h = new GaugeMathHarness();

    function w3(uint256 a, uint256 b, uint256 c) internal pure returns (uint256[] memory x) {
        x = new uint256[](3);
        x[0] = a;
        x[1] = b;
        x[2] = c;
    }

    /// @dev Regression for the original `GaugeController` vs :928-954: the 50%
    ///      cap with renormalisation was declared and documented, never applied.
    function test_RegressionNoGaugeTakesMoreThanHalf() public {
        h.set(0, w3(60 ether, 30 ether, 10 ether), 3, 100 ether);
        assertEq(h.rel(0, 1), 5000);
        assertEq(h.rel(0, 2), 3750);
        assertEq(h.rel(0, 3), 1250);
        // exactly half is not over the cap
        h.set(1, w3(50 ether, 30 ether, 20 ether), 3, 100 ether);
        assertEq(h.rel(1, 1), 5000);
        assertEq(h.rel(1, 2), 3000);
        assertEq(h.rel(1, 3), 2000);
        // a lone gauge keeps half; the other half is not emitted
        h.set(2, w3(10 ether, 0, 0), 3, 100 ether);
        assertEq(h.rel(2, 1), 5000);
        assertEq(h.rel(2, 2), 0);
    }

    /// @dev Regression for the original `GaugeController`: MIN_TOTAL_VOTE_WEIGHT_BPS
    ///      (5% of the total veSEND) was declared as a quorum floor, never checked.
    function test_RegressionQuorumNeedsFivePercentOfAllPower() public {
        h.set(0, w3(1 ether, 1 ether, 1 ether), 3, 61 ether); // 3 of 61 is under 5%
        assertFalse(h.quorum(0));
        assertEq(h.rel(0, 1), 0);
        h.set(1, w3(1 ether, 1 ether, 1 ether), 3, 60 ether); // exactly 5%
        assertTrue(h.quorum(1));
        assertEq(h.rel(1, 1), 3333);
        h.set(2, w3(1 ether, 1 ether, 1 ether), 2, 3 ether); // two voters
        assertFalse(h.quorum(2));
    }

    function testFuzz_SharesNeverExceedTheWholeOrHalf(uint256 a, uint256 b, uint256 c) public {
        a = bound(a, 0, 1e30);
        b = bound(b, 0, 1e30);
        c = bound(c, 1, 1e30);
        h.set(0, w3(a, b, c), 3, 0);
        uint256 r1 = h.rel(0, 1);
        uint256 r2 = h.rel(0, 2);
        uint256 r3 = h.rel(0, 3);
        assertLe(r1, 5000);
        assertLe(r2, 5000);
        assertLe(r3, 5000);
        assertLe(r1 + r2 + r3, 10000);
    }
}

contract GaugeUninitialisedTest is FaBase {
    function test_EverythingWaitsForTheInit() public {
        setUpStaking();
        cutFarm();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new GaugeFacet()), ADD, gaugeSelectors());
        cuts[1] = IDiamond.FacetCut(address(new GaugeViewFacet()), ADD, gaugeViewSelectors());
        cutIn(cuts, address(0), "");
        vm.expectRevert(GaugeNotInitialized.selector);
        GaugeFacet(diamond).gaugeVote(1, arr(1), arr(10000));
        vm.expectRevert(GaugeNotInitialized.selector);
        GaugeViewFacet(diamond).gaugeCurrentEpoch();
        GaugeInit init = new GaugeInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initGauge();
    }
}

contract GaugeTest is FaBase {
    uint256 internal pa;
    uint256 internal pb;
    uint256 internal pc;
    bytes32 internal constant SALT = keccak256("salt");

    function setUp() public {
        setUpStaking();
        cutFarm();
        cutGauge();
        farmAdmin.farmAdd(lpId(1), 100);
        farmAdmin.farmAdd(lpId(1), 100);
        farmAdmin.farmAdd(lpId(1), 100);
        pa = lockAs(alice, 10_000 ether, MAX_LOCK); // 40,000 veSEND each
        pb = lockAs(bob, 10_000 ether, MAX_LOCK);
        pc = lockAs(carol, 10_000 ether, MAX_LOCK);
        vm.warp(epochStart(1) + 1 hours);
    }

    function commitment(address voter, uint256 pos, uint256[] memory g, uint256[] memory w, uint256 epoch)
        internal
        view
        returns (bytes32)
    {
        return gaugeView.gaugeComputeCommitment(voter, pos, g, w, SALT, epoch);
    }

    function voteAs(address who, uint256 pos, uint256[] memory g, uint256[] memory w) internal {
        vm.prank(who);
        gauge.gaugeVote(pos, g, w);
    }

    // ------------------------------------------------------------------
    // epochs
    // ------------------------------------------------------------------

    function test_GenesisIsAUnixWeekAndTheInitRunsOnce() public {
        assertEq(genesis() % 7 days, 0);
        assertLe(genesis(), 1_800_000_000);
        assertGt(genesis() + 7 days, 1_800_000_000);
        assertEq(gaugeView.gaugeCurrentEpoch(), 1);
        assertEq(gaugeView.gaugeEpochStart(1), genesis() + 7 days);
        GaugeInit again = new GaugeInit();
        vm.expectRevert(GaugeAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(GaugeInit.initGauge, ()));
        GaugeEpochView memory e = gaugeView.gaugeCurrent();
        assertEq(e.start, epochStart(1));
        assertEq(e.revealOpensAt, epochStart(1) + 6 days);
        assertEq(e.commitClosesAt, epochStart(1) + 6 days - 5 minutes);
        assertEq(e.revealClosesAt, epochStart(2));
        assertFalse(e.isFinal);
        assertEq(gaugeView.gaugeCount(), 3);
        assertEq(gaugeView.gaugeConfig().maxGaugesPerVoter, 8);
    }

    // ------------------------------------------------------------------
    // open votes
    // ------------------------------------------------------------------

    function test_AVoteSplitsTheAddressPower() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgGaugeEvents.GaugeVoted(alice, pa, 1, arr(1, 2), arr(5000, 5000), 40_000 ether);
        voteAs(alice, pa, arr(1, 2), arr(5000, 5000));
        assertEq(gaugeView.gaugeWeightAt(1, 1), 20_000 ether);
        assertEq(gaugeView.gaugeWeightAt(2, 1), 20_000 ether);
        assertEq(gaugeView.gaugeRevealedWeightAt(1, 1), 0, "open votes earn no bribes");
        GaugeEpochView memory e = gaugeView.gaugeEpoch(1);
        assertEq(e.totalWeight, 40_000 ether);
        assertEq(e.distinctVoters, 1);
        assertEq(e.snapshotPower, 120_000 ether);
        assertFalse(e.quorumMet);
        GaugeVoterView memory v = gaugeView.gaugeVoteOf(alice, 1);
        assertTrue(v.voted);
        assertFalse(v.revealed);
        assertEq(v.positionId, pa);
        assertEq(v.power, 40_000 ether);
        assertEq(v.gauges.length, 2);
        assertEq(v.powers[1], 20_000 ether);
        (GaugeAllocation[] memory votes, uint256 last) = gaugeView.gaugePositionVotes(pa);
        assertEq(votes.length, 2);
        assertEq(votes[0].weight, 5000);
        assertEq(last, 2);
        assertTrue(gaugeView.gaugePositionVoted(pa, 1));
        assertEq(gaugeView.gaugeVotesOf(alice, 1, 2), 20_000 ether);
    }

    function test_PowerIsTheSnapshotOrLessNeverMore() public {
        // a lock opened after the snapshot has no power this epoch
        uint256 pd = lockAs(dave, 10_000 ether, MAX_LOCK);
        vm.prank(dave);
        vm.expectRevert(GaugeZeroVotingPower.selector);
        gauge.gaugeVote(pd, arr(1, 2), arr(5000, 5000));
        assertEq(gaugeView.gaugeVotingPowerOf(dave), 0);
        // a top-up after the snapshot does not add
        giveSend(alice, 10_000 ether);
        vm.prank(alice);
        stake.stakeIncreaseAmount(pa, 10_000 ether);
        assertEq(gaugeView.gaugeVotingPowerOf(alice), 40_000 ether);
        // next epoch dave counts
        vm.warp(epochStart(2) + 1);
        voteAs(dave, pd, arr(1, 2), arr(5000, 5000));
        assertEq(gaugeView.gaugeVoteOf(dave, 2).power, 40_000 ether);
    }

    function test_VoteRulesFromTheSource() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeNotPositionOwner.selector, pb, alice));
        gauge.gaugeVote(pb, arr(1, 2), arr(5000, 5000));
        vm.expectRevert(GaugeArrayLengthMismatch.selector);
        gauge.gaugeVote(pa, arr(1, 2), arr(10000));
        uint256[] memory nine = new uint256[](9);
        vm.expectRevert(abi.encodeWithSelector(GaugeTooManyGauges.selector, 9));
        gauge.gaugeVote(pa, nine, nine);
        vm.expectRevert(abi.encodeWithSelector(GaugeInvalidGauge.selector, 0));
        gauge.gaugeVote(pa, arr(0, 2), arr(5000, 5000));
        vm.expectRevert(abi.encodeWithSelector(GaugeInvalidGauge.selector, 4));
        gauge.gaugeVote(pa, arr(4, 2), arr(5000, 5000));
        vm.expectRevert(abi.encodeWithSelector(GaugeZeroWeight.selector, 2));
        gauge.gaugeVote(pa, arr(1, 2), arr(5000, 0));
        vm.expectRevert(abi.encodeWithSelector(GaugeWeightAboveCap.selector, 1, 6000));
        gauge.gaugeVote(pa, arr(1, 2), arr(6000, 4000));
        vm.expectRevert(abi.encodeWithSelector(GaugeDuplicateGauge.selector, 1));
        gauge.gaugeVote(pa, arr(1, 1), arr(5000, 5000));
        vm.expectRevert(abi.encodeWithSelector(GaugeWeightsMustSumToBps.selector, 9000));
        gauge.gaugeVote(pa, arr(1, 2), arr(5000, 4000));
        vm.stopPrank();

        farmAdmin.farmSetActive(3, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeInvalidGauge.selector, 3));
        gauge.gaugeVote(pa, arr(1, 3), arr(5000, 5000));

        voteAs(alice, pa, arr(1, 2), arr(5000, 5000));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeAlreadyVotedThisEpoch.selector, pa, 1));
        gauge.gaugeVote(pa, arr(1, 2), arr(5000, 5000));
        // a second position of the same address cannot vote again either
        uint256 pa2 = lockAs(alice, 1000 ether, MAX_LOCK);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeUserAlreadyVoted.selector, alice, 1));
        gauge.gaugeVote(pa2, arr(1, 2), arr(5000, 5000));
    }

    function test_AnEndedLockCannotVote() public {
        uint256 pd = lockAs(dave, 1000 ether, 7 days);
        vm.warp(epochStart(2) + 2 hours); // dave's 7-day lock has ended
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(GaugeLockExpired.selector, pd));
        gauge.gaugeVote(pd, arr(1, 2), arr(5000, 5000));
    }

    function test_OpenVotesCloseBeforeReveals() public {
        vm.warp(epochStart(1) + 6 days - 5 minutes);
        vm.prank(alice);
        vm.expectRevert(GaugeVoteWindowClosed.selector);
        gauge.gaugeVote(pa, arr(1, 2), arr(5000, 5000));
    }

    function test_PauseStopsNewVotesNotReveals() public {
        bytes32 h = commitment(bob, pb, arr(1, 2), arr(5000, 5000), 1);
        vm.prank(bob);
        gauge.gaugeCommit(pb, h);
        admin.adminSetPaused(GAUGE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, GAUGE));
        gauge.gaugeVote(pa, arr(1, 2), arr(5000, 5000));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, GAUGE));
        gauge.gaugeCommit(pa, h);
        vm.warp(epochStart(1) + 6 days);
        vm.prank(bob);
        gauge.gaugeReveal(pb, arr(1, 2), arr(5000, 5000), SALT);
        assertEq(gaugeView.gaugeRevealedWeightAt(1, 1), 20_000 ether);
    }

    // ------------------------------------------------------------------
    // commit-reveal
    // ------------------------------------------------------------------

    function test_CommitRevealTalliesInTheLastDay() public {
        bytes32 h = commitment(alice, pa, arr(1, 3), arr(5000, 5000), 1);
        vm.prank(alice);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgGaugeEvents.GaugeVoteCommitted(alice, pa, 1, h);
        gauge.gaugeCommit(pa, h);
        (bytes32 stored, uint256 pos) = gaugeView.gaugeCommitOf(alice, 1);
        assertEq(stored, h);
        assertEq(pos, pa);
        assertEq(gaugeView.gaugeWeightAt(1, 1), 0, "hidden until revealed");

        vm.prank(alice);
        vm.expectRevert(GaugeRevealWindowNotOpen.selector);
        gauge.gaugeReveal(pa, arr(1, 3), arr(5000, 5000), SALT);

        vm.warp(epochStart(1) + 6 days - 5 minutes); // the 5-minute grace before the window
        (, bool open,,) = gaugeView.gaugeRevealWindow();
        assertTrue(open);
        vm.prank(alice);
        vm.expectRevert(GaugeCommitmentMismatch.selector);
        gauge.gaugeReveal(pa, arr(1, 3), arr(4000, 6000), SALT);
        vm.prank(alice);
        gauge.gaugeReveal(pa, arr(1, 3), arr(5000, 5000), SALT);
        assertEq(gaugeView.gaugeWeightAt(3, 1), 20_000 ether);
        assertEq(gaugeView.gaugeRevealedWeightAt(3, 1), 20_000 ether);
        assertTrue(gaugeView.gaugeVoteOf(alice, 1).revealed);
        (stored,) = gaugeView.gaugeCommitOf(alice, 1);
        assertEq(stored, bytes32(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeAlreadyVotedThisEpoch.selector, pa, 1));
        gauge.gaugeReveal(pa, arr(1, 3), arr(5000, 5000), SALT);
    }

    function test_CommitRules() public {
        vm.startPrank(alice);
        vm.expectRevert(GaugeZeroCommitment.selector);
        gauge.gaugeCommit(pa, bytes32(0));
        vm.expectRevert(abi.encodeWithSelector(GaugeNotPositionOwner.selector, pb, alice));
        gauge.gaugeCommit(pb, keccak256("x"));
        gauge.gaugeCommit(pa, keccak256("x"));
        vm.expectRevert(abi.encodeWithSelector(GaugeAlreadyCommitted.selector, pa, 1));
        gauge.gaugeCommit(pa, keccak256("y"));
        vm.stopPrank();
        uint256 pa2 = lockAs(alice, 1000 ether, MAX_LOCK);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeUserHasActiveCommit.selector, alice, 1));
        gauge.gaugeCommit(pa2, keccak256("y"));

        // cancel and vote openly instead
        vm.prank(alice);
        gauge.gaugeCancelCommit(1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeNoActiveCommit.selector, 1));
        gauge.gaugeCancelCommit(1);
        voteAs(alice, pa, arr(1, 2), arr(5000, 5000));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeAlreadyVotedThisEpoch.selector, pa, 1));
        gauge.gaugeCommit(pa, keccak256("z"));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeUserAlreadyVoted.selector, alice, 1));
        gauge.gaugeCommit(pa2, keccak256("z"));

        // late commits and cancels
        vm.prank(bob);
        gauge.gaugeCommit(pb, keccak256("b"));
        vm.warp(epochStart(1) + 6 days - 10 minutes);
        vm.prank(bob);
        vm.expectRevert(GaugeCancelWindowClosed.selector);
        gauge.gaugeCancelCommit(1);
        vm.warp(epochStart(1) + 6 days - 5 minutes);
        vm.prank(carol);
        vm.expectRevert(GaugeCommitWindowClosed.selector);
        gauge.gaugeCommit(pc, keccak256("c"));
    }

    function test_OnlyTheCommitterStillHoldingThePositionReveals() public {
        bytes32 h = commitment(alice, pa, arr(1, 2), arr(5000, 5000), 1);
        vm.prank(alice);
        gauge.gaugeCommit(pa, h);
        vm.prank(alice);
        ledger.transfer(dave, stakeId(pa), 1);
        vm.warp(epochStart(1) + 6 days);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(GaugeNotCommitter.selector, dave, alice));
        gauge.gaugeReveal(pa, arr(1, 2), arr(5000, 5000), SALT);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GaugeNotPositionOwner.selector, pa, alice));
        gauge.gaugeReveal(pa, arr(1, 2), arr(5000, 5000), SALT);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(GaugeNoCommitment.selector, pb, 1));
        gauge.gaugeReveal(pb, arr(1, 2), arr(5000, 5000), SALT);
    }

    function test_RevealsGetFiveMinutesIntoTheNextEpoch() public {
        bytes32 h = commitment(alice, pa, arr(1, 2), arr(5000, 5000), 1);
        vm.prank(alice);
        gauge.gaugeCommit(pa, h);
        bytes32 hb = commitment(bob, pb, arr(1, 2), arr(5000, 5000), 1);
        vm.prank(bob);
        gauge.gaugeCommit(pb, hb);
        vm.warp(epochStart(2) + 4 minutes);
        vm.prank(alice);
        gauge.gaugeReveal(pa, arr(1, 2), arr(5000, 5000), SALT);
        assertEq(gaugeView.gaugeWeightAt(1, 1), 20_000 ether, "counted for epoch 1");
        vm.warp(epochStart(2) + 6 minutes);
        vm.prank(bob);
        vm.expectRevert(GaugeRevealWindowNotOpen.selector);
        gauge.gaugeReveal(pb, arr(1, 2), arr(5000, 5000), SALT);
        assertTrue(gaugeView.gaugeEpoch(1).isFinal);
    }

    // ------------------------------------------------------------------
    // the vote steers the farms
    // ------------------------------------------------------------------

    /// @dev Regression for the explainer's "the vote steers nothing on-chain":
    ///      no contract ever read GaugeController's weights. Here the farm
    ///      module pays epoch 2 by epoch 1's vote, read lazily across epochs.
    function test_RegressionGaugeWeightsSteerFarmEmission() public {
        address erin = makeAddr("erin");
        address frank = makeAddr("frank");
        address gina = makeAddr("gina");
        stakeLp(erin, 1, 1000 ether);
        stakeLp(frank, 2, 1000 ether);
        stakeLp(gina, 3, 1000 ether);
        farmAdmin.farmSetRewardsDuration(30 days);
        uint256 funded = block.timestamp;
        fundFarms(25_920 ether, 30 days); // 0.01 SEND/s
        uint256 rate = 1e16;

        voteAs(alice, pa, arr(1, 2, 3), arr(5000, 3000, 2000));
        voteAs(bob, pb, arr(1, 2, 3), arr(5000, 3000, 2000));
        voteAs(carol, pc, arr(1, 2, 3), arr(5000, 3000, 2000));
        assertTrue(gaugeView.gaugeQuorumMet(1));
        assertEq(gaugeView.gaugeRelativeWeightAt(1, 1), 5000);
        assertEq(gaugeView.gaugeRelativeWeightAt(2, 1), 3000);
        assertEq(gaugeView.gaugeRelativeWeightAt(3, 1), 2000);

        // this emission epoch still pays by the allocation (epoch 0 had no vote)
        (uint256 bps, bool fromGauge) = farmView.farmShareAt(1, block.timestamp);
        assertEq(bps, 3333);
        assertFalse(fromGauge);
        uint256 boundary = epochStart(2) + GRACE;
        (bps, fromGauge) = farmView.farmShareAt(1, boundary);
        assertEq(bps, 5000);
        assertTrue(fromGauge);
        (bps,) = farmView.farmShareAt(1, boundary - 1);
        assertEq(bps, 3333);

        vm.warp(boundary + 1000); // nobody touched a farm since funding
        uint256 before = boundary - funded;
        uint256 third = (before * rate) / 3;
        assertApproxEqAbs(farmView.farmPending(1, erin), third + 1000 * rate / 2, 1e6);
        assertApproxEqAbs(farmView.farmPending(2, frank), third + (1000 * rate * 3) / 10, 1e6);
        assertApproxEqAbs(farmView.farmPending(3, gina), third + (1000 * rate * 2) / 10, 1e6);
        assertEq(gaugeView.gaugeInfo(1).lastEpochRelativeBps, 5000);
        GaugeView[] memory list = gaugeView.gaugeList();
        assertEq(list.length, 3);
        assertEq(gaugeView.gaugeAt(2).lastEpochRelativeBps, 2000);

        // without quorum in epoch 2, epoch 3 falls back to the allocation
        vm.warp(epochStart(3) + GRACE + 1);
        (bps, fromGauge) = farmView.farmShareAt(1, block.timestamp);
        assertEq(bps, 3333);
        assertFalse(fromGauge);
    }

    function test_AWhaleWhoStaysHomeBlocksQuorum() public {
        stakeAdmin.stakeSetMaxStakePerPosition(10_000_000 ether);
        stakeAdmin.stakeSetMaxTotalStaked(100_000_000 ether);
        uint256 pw = lockAs(dave, 1_000_000 ether, MAX_LOCK); // 4,000,000 veSEND
        vm.warp(epochStart(2) + 1);
        voteAs(alice, pa, arr(1, 2, 3), arr(5000, 3000, 2000));
        voteAs(bob, pb, arr(1, 2, 3), arr(5000, 3000, 2000));
        voteAs(carol, pc, arr(1, 2, 3), arr(5000, 3000, 2000));
        // 120,000 of 4,120,000 voted: under 5%
        assertEq(gaugeView.gaugeEpoch(2).snapshotPower, 4_120_000 ether);
        assertFalse(gaugeView.gaugeQuorumMet(2));
        assertEq(gaugeView.gaugeRelativeWeightAt(1, 2), 0);
        voteAs(dave, pw, arr(2, 3), arr(5000, 5000));
        assertTrue(gaugeView.gaugeQuorumMet(2));
        assertEq(gaugeView.gaugeRelativeWeightAt(1, 2), (60_000 ether * 10000) / uint256(4_120_000 ether));
    }

    function testFuzz_TalliesStayWithinTheCaps(uint256 seed) public {
        address[3] memory who = [alice, bob, carol];
        uint256[3] memory pos = [pa, pb, pc];
        for (uint256 i; i < 3; ++i) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            uint256 a = 1 + (r % 5000);
            uint256 b = 10000 - a;
            if (b > 5000) {
                // a < 5000: spread the rest over gauge 3
                voteAs(who[i], pos[i], arr(1, 2, 3), arr(a, 5000, b - 5000));
            } else {
                voteAs(who[i], pos[i], arr(1, 2), arr(a, b));
            }
        }
        uint256 sum;
        for (uint256 g = 1; g <= 3; ++g) {
            uint256 rel = gaugeView.gaugeRelativeWeightAt(g, 1);
            assertLe(rel, 5000);
            sum += rel;
        }
        assertLe(sum, 10000);
        assertGe(sum, 9997);
    }
}
