// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {F2Fixture} from "./F2Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {SequencerFacet} from "../../contracts/frontier/SequencerFacet.sol";
import {SequencerViewFacet} from "../../contracts/frontier/SequencerViewFacet.sol";
import {SequencerInit} from "../../contracts/frontier/init/SequencerInit.sol";
import "../../contracts/frontier/libraries/LibFrSequencer.sol";

contract SequencerTest is F2Fixture {
    SequencerFacet internal seq;
    SequencerViewFacet internal views;
    bytes32 internal constant MODULE = "frontier.sequencer";

    function setUp() public {
        vm.warp(T0);
        setUpSend();
        cutSequencer();
        seq = SequencerFacet(diamond);
        views = SequencerViewFacet(diamond);
    }

    function _post(address who, bool down) internal returns (uint256) {
        vm.prank(who);
        return seq.sequencerPost(down);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitLightsTheBeaconUpAndNamesTheOwner() public view {
        SequencerStatusView memory v = views.sequencerStatus();
        assertFalse(v.down);
        assertEq(v.changedAt, T0);
        assertEq(v.round, 1);
        assertEq(v.gracePeriod, 1 hours);
        assertEq(v.readyAt, T0 + 1 hours);
        assertFalse(v.ok, "the first grace period is a settling period");
        assertEq(v.reason, SEQUENCER_IN_GRACE);
        assertEq(v.attesterCount, 1);
        assertTrue(views.sequencerIsAttester(owner));
        assertEq(views.sequencerAttesters()[0], owner);
        SequencerRound memory r = views.sequencerRound(1);
        assertEq(r.round, 1);
        assertFalse(r.down);
        assertEq(r.changedAt, T0);
        assertEq(r.by, owner);
        SequencerConfigView memory c = views.sequencerConfig();
        assertEq(c.minGracePeriod, 60);
        assertEq(c.maxGracePeriod, 1 days);
        assertEq(c.defaultGracePeriod, 1 hours);
        assertEq(c.maxAttesters, 16);
        assertEq(c.maxHistory, 50);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        SequencerInit again = new SequencerInit();
        vm.expectRevert(SequencerAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(SequencerInit.initSequencer, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initSequencer();
    }

    function test_SettlesAfterTheFirstGracePeriod() public {
        (bool ok, uint8 reason, uint256 readyAt) = seq.sequencerIsUp();
        assertFalse(ok);
        assertEq(reason, SEQUENCER_IN_GRACE);
        assertEq(readyAt, T0 + 1 hours);
        vm.expectRevert(abi.encodeWithSelector(SequencerInGrace.selector, T0 + 1 hours));
        seq.sequencerRequireUp();
        vm.warp(T0 + 1 hours - 1);
        (ok,,) = seq.sequencerIsUp();
        assertFalse(ok, "one second short");
        vm.warp(T0 + 1 hours);
        (ok, reason, readyAt) = seq.sequencerIsUp();
        assertTrue(ok);
        assertEq(reason, SEQUENCER_OK);
        assertEq(readyAt, T0 + 1 hours);
        seq.sequencerRequireUp();
    }

    // ------------------------------------------------------------------
    // posting
    // ------------------------------------------------------------------

    function test_AnOutageAndTheGraceAfterIt() public {
        vm.warp(T0 + 2 hours);
        vm.expectEmit(true, true, true, true, diamond);
        emit ISequencerEvents.SequencerStatusPosted(2, true, T0 + 2 hours, owner);
        assertEq(_post(owner, true), 2);
        (bool ok, uint8 reason, uint256 readyAt) = seq.sequencerIsUp();
        assertFalse(ok);
        assertEq(reason, SEQUENCER_DOWN);
        assertEq(readyAt, 0, "nobody knows when a down sequencer comes back");
        vm.expectRevert(abi.encodeWithSelector(SequencerDown.selector, T0 + 2 hours));
        seq.sequencerRequireUp();
        SequencerStatusView memory v = views.sequencerStatus();
        assertTrue(v.down);
        assertEq(v.readyAt, 0);
        assertEq(v.reason, SEQUENCER_DOWN);

        // still down a day later: down never settles by itself
        vm.warp(T0 + 26 hours);
        (ok,,) = seq.sequencerIsUp();
        assertFalse(ok);

        assertEq(_post(owner, false), 3);
        (ok, reason, readyAt) = seq.sequencerIsUp();
        assertFalse(ok);
        assertEq(reason, SEQUENCER_IN_GRACE);
        assertEq(readyAt, T0 + 27 hours);
        vm.warp(T0 + 27 hours);
        (ok,,) = seq.sequencerIsUp();
        assertTrue(ok);
    }

    function test_PostRefusals() public {
        vm.expectRevert(abi.encodeWithSelector(SequencerNotAttester.selector, alice));
        _post(alice, true);
        vm.expectRevert(abi.encodeWithSelector(SequencerSameStatus.selector, false));
        _post(owner, false);
        _post(owner, true);
        vm.expectRevert(abi.encodeWithSelector(SequencerSameStatus.selector, true));
        _post(owner, true);
    }

    function test_ReposingUpCannotRestartTheGrace() public {
        vm.warp(T0 + 1 hours);
        (bool ok,,) = seq.sequencerIsUp();
        assertTrue(ok);
        // the griefing lever: re-attesting "up" would restart every reader's wait
        vm.expectRevert(abi.encodeWithSelector(SequencerSameStatus.selector, false));
        _post(owner, false);
        (ok,,) = seq.sequencerIsUp();
        assertTrue(ok);
    }

    function test_LatestRoundDataSpeaksTheUptimeFeedDialect() public {
        (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound) =
            views.sequencerLatestRoundData();
        assertEq(roundId, 1);
        assertEq(answer, 0);
        assertEq(startedAt, T0);
        assertEq(updatedAt, T0);
        assertEq(answeredInRound, 1);
        vm.warp(T0 + 5 minutes);
        _post(owner, true);
        (roundId, answer, startedAt, updatedAt, answeredInRound) = views.sequencerLatestRoundData();
        assertEq(roundId, 2);
        assertEq(answer, 1);
        assertEq(startedAt, T0 + 5 minutes);
        assertEq(updatedAt, T0 + 5 minutes);
        assertEq(answeredInRound, 2);
    }

    function test_HistoryNewestFirst() public {
        seq.sequencerSetAttester(alice, true);
        for (uint256 i = 1; i <= 6; ++i) {
            vm.warp(T0 + i * 10 minutes);
            _post(i % 2 == 0 ? alice : owner, i % 2 == 1);
        }
        SequencerRound[] memory h = views.sequencerHistory(3);
        assertEq(h.length, 3);
        assertEq(h[0].round, 7);
        assertFalse(h[0].down);
        assertEq(h[0].by, alice);
        assertEq(h[0].changedAt, T0 + 60 minutes);
        assertEq(h[1].round, 6);
        assertTrue(h[1].down);
        assertEq(h[1].by, owner);
        assertEq(h[2].round, 5);
        h = views.sequencerHistory(1000);
        assertEq(h.length, 7, "all of it, capped at the count");
        assertEq(h[6].round, 1);
        assertEq(views.sequencerHistory(0).length, 0);
        vm.expectRevert(abi.encodeWithSelector(SequencerNoSuchRound.selector, 0));
        views.sequencerRound(0);
        vm.expectRevert(abi.encodeWithSelector(SequencerNoSuchRound.selector, 8));
        views.sequencerRound(8);
    }

    function test_HistoryViewIsCappedAtFifty() public {
        for (uint256 i = 1; i <= 60; ++i) {
            vm.warp(T0 + i);
            _post(owner, i % 2 == 1);
        }
        SequencerRound[] memory h = views.sequencerHistory(60);
        assertEq(h.length, 50);
        assertEq(h[0].round, 61);
        assertEq(h[49].round, 12);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerNamesAndRetiresAttesters() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ISequencerEvents.SequencerAttesterSet(alice, true);
        seq.sequencerSetAttester(alice, true);
        seq.sequencerSetAttester(bob, true);
        assertEq(views.sequencerAttesters().length, 3);
        _post(alice, true);
        _post(bob, false);
        // retiring the first one moves the last into its place
        seq.sequencerSetAttester(owner, false);
        address[] memory a = views.sequencerAttesters();
        assertEq(a.length, 2);
        assertEq(a[0], bob);
        assertEq(a[1], alice);
        assertFalse(views.sequencerIsAttester(owner));
        vm.expectRevert(abi.encodeWithSelector(SequencerNotAttester.selector, owner));
        seq.sequencerPost(true);
        seq.sequencerSetAttester(alice, false);
        seq.sequencerSetAttester(bob, false);
        assertEq(views.sequencerAttesters().length, 0);
        assertEq(views.sequencerStatus().attesterCount, 0);
    }

    function test_AttesterRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        seq.sequencerSetAttester(alice, true);
        vm.expectRevert(SequencerZeroAddress.selector);
        seq.sequencerSetAttester(address(0), true);
        vm.expectRevert(abi.encodeWithSelector(SequencerAttesterUnchanged.selector, owner, true));
        seq.sequencerSetAttester(owner, true);
        vm.expectRevert(abi.encodeWithSelector(SequencerAttesterUnchanged.selector, alice, false));
        seq.sequencerSetAttester(alice, false);
        for (uint256 i = 1; i < 16; ++i) {
            seq.sequencerSetAttester(address(uint160(0x1000 + i)), true);
        }
        assertEq(views.sequencerAttesters().length, 16);
        vm.expectRevert(abi.encodeWithSelector(SequencerTooManyAttesters.selector, 16));
        seq.sequencerSetAttester(alice, true);
    }

    function test_GracePeriodBoundsAndItAppliesAtOnce() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        seq.sequencerSetGracePeriod(2 hours);
        vm.expectRevert(abi.encodeWithSelector(SequencerGraceOutOfRange.selector, 59, 60, 1 days));
        seq.sequencerSetGracePeriod(59);
        vm.expectRevert(abi.encodeWithSelector(SequencerGraceOutOfRange.selector, 1 days + 1, 60, 1 days));
        seq.sequencerSetGracePeriod(1 days + 1);
        vm.warp(T0 + 30 minutes);
        vm.expectEmit(true, true, true, true, diamond);
        emit ISequencerEvents.SequencerGracePeriodSet(1 hours, 60);
        seq.sequencerSetGracePeriod(60);
        (bool ok,,) = seq.sequencerIsUp();
        assertTrue(ok, "a shorter grace shortens the one running");
        seq.sequencerSetGracePeriod(1 days);
        (bool ok2, uint8 reason, uint256 readyAt) = seq.sequencerIsUp();
        assertFalse(ok2);
        assertEq(reason, SEQUENCER_IN_GRACE);
        assertEq(readyAt, T0 + 1 days);
        assertEq(views.sequencerStatus().gracePeriod, 1 days);
    }

    function test_PauseStopsUpPostsButNeverDownPosts() public {
        admin.adminSetPaused(MODULE, true);
        // the safe direction is always open
        _post(owner, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        _post(owner, false);
        admin.adminSetPaused(MODULE, false);
        _post(owner, false);
        assertEq(views.sequencerStatus().round, 3);
    }
}
