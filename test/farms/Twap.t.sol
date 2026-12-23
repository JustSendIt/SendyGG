// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./base/FbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {TwapInit, TwapAlreadyInitialized} from "../../contracts/farms/init/TwapInit.sol";
import {
    LibSendTwap,
    ITgTwapEvents,
    TwapObservation,
    TwapOracleView,
    TwapConfigView,
    TwapStatus,
    TwapUnknownPool,
    TwapPoolDisabled,
    TwapPeriodNotElapsed,
    TwapInsufficientFee,
    TwapReservesBelowFloor,
    TwapBootstrapOwnerOnly,
    TwapInvalidAmount,
    TwapPeriodTooLong,
    TwapInsufficientObservations,
    TwapRebootstrapping,
    TwapStale,
    TwapWindowTooWide,
    TwapInvalidToken,
    TwapFeeTooHigh,
    TwapSameValue,
    TwapNoFees,
    TwapFloorTooLow
} from "../../contracts/farms/libraries/LibSendTwap.sol";

contract TwapTest is FbFixture {
    uint256 internal constant S = 1_000_000 ether;
    uint256 internal constant E = 100 ether;
    bytes32 internal constant TWAP = "farms.twap";
    uint256 internal poolId;

    function setUp() public {
        setUpTb(false);
        (poolId,) = seedPool(S, E);
        giveEth(owner, 1 ether);
        giveEth(keeper, 1 ether);
    }

    /// @dev Observations at +0, +15, +30, +45 min by the owner and +60 by a
    ///      keeper, with the pool untouched (constant price).
    function _bootstrapQuiet() internal {
        for (uint256 i; i < 4; ++i) {
            if (i > 0) vm.warp(block.timestamp + 15 minutes);
            twap.twapUpdate(poolId);
        }
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        twap.twapUpdate(poolId);
    }

    // ------------------------------------------------------------------
    // bootstrap and consult
    // ------------------------------------------------------------------

    function test_BootstrapIsTheOwnersThenAnyoneUpdates() public {
        vm.prank(keeper);
        vm.expectRevert(TwapBootstrapOwnerOnly.selector);
        twap.twapUpdate(poolId);
        assertTrue(twap.twapUpdate(poolId), "observation 1 is bypassed");
        for (uint256 i = 2; i <= 3; ++i) {
            vm.warp(block.timestamp + 15 minutes);
            vm.prank(keeper);
            vm.expectRevert(TwapBootstrapOwnerOnly.selector);
            twap.twapUpdate(poolId);
            assertTrue(twap.twapUpdate(poolId), "observations 2-3 are bypassed");
        }
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        vm.expectRevert(TwapBootstrapOwnerOnly.selector);
        twap.twapUpdate(poolId);
        assertFalse(twap.twapUpdate(poolId), "observation 4 sets the baseline, clean");
        vm.expectRevert(TwapRebootstrapping.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertFalse(twap.twapUpdate(poolId), "observation 5: anyone");
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), 10_000 ether);
        vm.expectRevert(TwapRebootstrapping.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 30 minutes);
        TwapOracleView memory o = twap.twapOracle(poolId);
        assertEq(o.count, 5);
        assertFalse(o.ownerOnlyNext);
        assertEq(o.consultStatus, uint8(TwapStatus.Rebootstrapping), "30-minute window still starts in the bootstrap");
    }

    function test_ConsultIsTheTimeWeightedPrice() public {
        _bootstrapQuiet();
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), 10_000 ether, "constant price: 1 ETH = 10,000 SEND");
        uint256 sendPrice = LibSendMath.mulDiv(1 ether, ((E << 112) / S) * 900, uint256(900) << 112);
        assertEq(twap.twapConsult(poolId, SEND, 1 ether, 15 minutes), sendPrice);
        // a move that lasts half the next window counts half
        giveEth(alice, 5 ether);
        vm.warp(block.timestamp + 450);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 5 ether, 0, alice, type(uint256).max);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        vm.warp(block.timestamp + 450);
        vm.prank(keeper);
        twap.twapUpdate(poolId);
        uint256 newSpot0 = (r1 << 112) / r0;
        uint256 oldSpot0 = (S << 112) / E;
        uint256 expected = LibSendMath.mulDiv(1 ether, oldSpot0 * 450 + newSpot0 * 450, uint256(900) << 112);
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), expected);
        (uint256 out, uint8 status) = twap.twapTryConsult(poolId, ETH, 1 ether, 15 minutes);
        assertEq(out, expected);
        assertEq(status, 0);
    }

    function test_ConsultRefusals() public {
        vm.expectRevert(TwapInsufficientObservations.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        _bootstrapQuiet();
        vm.expectRevert(abi.encodeWithSelector(TwapUnknownPool.selector, 9));
        twap.twapConsult(9, ETH, 1 ether, 15 minutes);
        vm.expectRevert(TwapInvalidAmount.selector);
        twap.twapConsult(poolId, ETH, 0, 15 minutes);
        vm.expectRevert(TwapInvalidAmount.selector);
        twap.twapConsult(poolId, ETH, 1, 0);
        vm.expectRevert(abi.encodeWithSelector(TwapPeriodTooLong.selector, 12 hours + 1, 12 hours));
        twap.twapConsult(poolId, ETH, 1, 12 hours + 1);
        vm.expectRevert(abi.encodeWithSelector(TwapInvalidToken.selector, 7));
        twap.twapConsult(poolId, 7, 1 ether, 15 minutes);
        ammAdmin.ammSetPoolDisabled(poolId, true);
        vm.expectRevert(abi.encodeWithSelector(TwapPoolDisabled.selector, poolId));
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(TwapPoolDisabled.selector, poolId));
        twap.twapUpdate(poolId);
        ammAdmin.ammSetPoolDisabled(poolId, false);
        uint256 latest = block.timestamp;
        vm.warp(latest + 2 hours + 1);
        vm.expectRevert(abi.encodeWithSelector(TwapStale.selector, latest, 2 hours));
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        (, uint8 status) = twap.twapTryConsult(poolId, ETH, 1 ether, 15 minutes);
        assertEq(status, uint8(TwapStatus.Stale));
    }

    // ------------------------------------------------------------------
    // fees and spacing
    // ------------------------------------------------------------------

    function test_UpdateFeeIsChargedFromLedgerEthAndWithdrawnToTheTreasury() public {
        TwapConfigView memory c = twap.twapConfig();
        assertEq(c.updateFee, 1e14, "MIN_UPDATE_FEE until the owner sets one");
        assertFalse(c.updateFeeConfigured);
        uint256 before = bal(owner, ETH);
        twap.twapUpdate(poolId);
        assertEq(bal(owner, ETH), before - 1e14);
        vm.warp(block.timestamp + 15 minutes);
        vm.deal(owner, 1 ether);
        uint256 ledgerBefore = bal(owner, ETH);
        twap.twapUpdate{value: 0.5 ether}(poolId);
        assertEq(bal(owner, ETH), ledgerBefore + 0.5 ether - 1e14, "the rest of msg.value stays as ledger ETH");
        assertEq(twap.twapConfig().accumulatedFees, 2e14);
        assertEscrowsBalanced();

        address treasury = makeAddr("treasury");
        admin.adminSetTreasury(treasury);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgTwapEvents.TwapFeesWithdrawn(treasury, 2e14);
        assertEq(twap.twapWithdrawFees(), 2e14);
        assertEq(bal(treasury, ETH), 2e14);
        vm.expectRevert(TwapNoFees.selector);
        twap.twapWithdrawFees();
    }

    function test_UpdateNeedsTheFeeAndTheSpacing() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TwapInsufficientFee.selector, 0, 1e14));
        twap.twapUpdate(poolId);
        twap.twapUpdate(poolId);
        vm.warp(block.timestamp + 15 minutes - 1);
        (bool ok, uint256 readyAt) = twap.twapCanUpdate(poolId);
        assertFalse(ok);
        assertEq(readyAt, block.timestamp + 1);
        vm.expectRevert(abi.encodeWithSelector(TwapPeriodNotElapsed.selector, block.timestamp + 1));
        twap.twapUpdate(poolId);
        vm.expectRevert(abi.encodeWithSelector(TwapUnknownPool.selector, 4));
        twap.twapUpdate(4);
    }

    function test_OwnerSetsTheUpdateFee() public {
        vm.expectRevert(abi.encodeWithSelector(TwapFeeTooHigh.selector, 0.01 ether + 1, 0.01 ether));
        twap.twapSetUpdateFee(0.01 ether + 1);
        twap.twapSetUpdateFee(0);
        vm.expectRevert(TwapSameValue.selector);
        twap.twapSetUpdateFee(0);
        uint256 before = bal(owner, ETH);
        twap.twapUpdate(poolId);
        assertEq(bal(owner, ETH), before, "free updates");
        twap.twapSetUpdateFee(0.01 ether);
        assertEq(twap.twapConfig().updateFee, 0.01 ether);
    }

    function test_OnlyTheOwnerAdministers() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        twap.twapSetUpdateFee(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        twap.twapSetMinLiquidity(poolId, 1000);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        twap.twapResetPool(poolId);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        twap.twapWithdrawFees();
        vm.stopPrank();
    }

    function test_PauseStopsUpdatesNotReads() public {
        _bootstrapQuiet();
        admin.adminSetPaused(TWAP, true);
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, TWAP));
        twap.twapUpdate(poolId);
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), 10_000 ether);
        twap.twapWithdrawFees();
    }

    // ------------------------------------------------------------------
    // regressions
    // ------------------------------------------------------------------

    /// @dev Regression, TWAP issue 1: the source required 10 ether of raw
    ///      units on BOTH reserves, so a pool with under 10 ETH, like
    ///      Robinhood Chain's 73.4M SEND / 5.54 ETH, could never be observed.
    ///      The floor is now on sqrt(r0 * r1), 1e21 by default.
    function test_RegressionLiquidityFloorPoolsCanClear() public {
        // a second diamond-sized pool is impossible (only SEND/ETH), so move
        // this one to a Robinhood-like price: under 10 ETH, tens of millions of SEND
        giveSend(lp, 20_000_000 ether);
        vm.prank(lp);
        amm.ammSwapExactIn(sendToEth(), 20_000_000 ether, 0, lp, type(uint256).max);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        assertLt(r0 < r1 ? r0 : r1, 10 ether, "the source's per-side floor would refuse this pool");
        assertGe(LibSendMath.sqrt(r0 * r1), LibSendTwap.DEFAULT_MIN_LIQUIDITY);
        _bootstrapQuiet();
        assertGt(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), 0, "observed and consulted");
    }

    function test_FloorStillRefusesDustPoolsUntilTheOwnerLowersIt() public {
        vm.startPrank(lp);
        amm.ammRemoveLiquidity(SEND, ETH, bal(lp, amm.ammLpTokenId(poolId)) - 1e12, 0, 0, lp, type(uint256).max);
        vm.stopPrank();
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        uint256 liquidity = LibSendMath.sqrt(r0 * r1);
        vm.expectRevert(abi.encodeWithSelector(TwapReservesBelowFloor.selector, liquidity, 1e21));
        twap.twapUpdate(poolId);
        vm.expectRevert(abi.encodeWithSelector(TwapFloorTooLow.selector, 999));
        twap.twapSetMinLiquidity(poolId, 999);
        vm.expectRevert(abi.encodeWithSelector(TwapUnknownPool.selector, 3));
        twap.twapSetMinLiquidity(3, 1000);
        twap.twapSetMinLiquidity(poolId, 1000);
        assertEq(twap.twapOracle(poolId).minLiquidity, 1000, "takes effect at once, no 24 h wait");
        twap.twapUpdate(poolId);
        twap.twapSetMinLiquidity(poolId, 0);
        assertEq(twap.twapOracle(poolId).minLiquidity, 1e21, "0 restores the default");
    }

    /// @dev Regression, TWAP issue 2: a step of 20% or more made `update`
    ///      revert for everyone, the owner included, for a whole day, then
    ///      only the owner could write. Now the step is a bypassed
    ///      observation anyone writes, and two clean updates later the
    ///      oracle answers again, with no owner involved.
    function test_RegressionLargeStepNoLongerBricksTheOracle() public {
        _bootstrapQuiet();
        giveEth(alice, 30 ether);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 30 ether, 0, alice, type(uint256).max); // ETH price in SEND drops ~40%
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertTrue(twap.twapUpdate(poolId), "recorded, flagged, not reverted");
        assertEq(twap.twapOracle(poolId).lastBypassUsed, block.timestamp);
        vm.expectRevert(TwapRebootstrapping.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertFalse(twap.twapUpdate(poolId), "same new price: clean against the re-anchored baseline");
        vm.expectRevert(TwapRebootstrapping.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertFalse(twap.twapUpdate(poolId));
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), LibSendMath.mulDiv(1 ether, (r1 << 112) / r0, 1 << 112));
    }

    function test_StepsUnderTwentyPercentStayClean() public {
        _bootstrapQuiet();
        giveEth(alice, 5 ether);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 5 ether, 0, alice, type(uint256).max); // ~10%
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertFalse(twap.twapUpdate(poolId));
        assertGt(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), 0);
    }

    /// @dev Dormancy: after more than a day without updates the source let
    ///      only the owner write. Anyone may now; the observation is bypassed.
    function test_RegressionDormancyRecoversWithoutTheOwner() public {
        _bootstrapQuiet();
        vm.warp(block.timestamp + 2 days);
        touch();
        vm.prank(keeper);
        assertTrue(twap.twapUpdate(poolId), "a keeper writes the dormancy observation");
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes);
        assertGt(twap.twapConsult(poolId, ETH, 1 ether, 15 minutes), 0);
    }

    /// @dev Ported from :626: an update on a pool nobody touched for over two
    ///      hours is bypassed and keeps the old baseline.
    function test_IdlePoolObservationsAreBypassed() public {
        _bootstrapQuiet();
        uint256 spotBefore = twap.twapOracle(poolId).lastSpot0;
        vm.warp(block.timestamp + 3 hours);
        vm.prank(keeper);
        assertTrue(twap.twapUpdate(poolId), "the pool was idle for 3 h");
        assertEq(twap.twapOracle(poolId).lastSpot0, spotBefore, "baseline untouched");
    }

    /// @dev Added check: the two observations a consult averages between may
    ///      not span more than `period + 2 h` (no silent multi-hour average).
    function test_WindowCannotStretchOverAGap() public {
        _bootstrapQuiet();
        uint256 a = block.timestamp;
        vm.warp(a + 3 hours - 1);
        touch();
        vm.warp(a + 3 hours);
        vm.prank(keeper);
        assertFalse(twap.twapUpdate(poolId));
        vm.expectRevert(abi.encodeWithSelector(TwapWindowTooWide.selector, 3 hours, 15 minutes + 2 hours));
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        assertGt(twap.twapConsult(poolId, ETH, 1 ether, 3 hours), 0, "a window that asks for 3 h is fine");
    }

    function test_ResetWipesTheBufferAndRebootstraps() public {
        _bootstrapQuiet();
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgTwapEvents.TwapPoolReset(poolId);
        twap.twapResetPool(poolId);
        TwapOracleView memory o = twap.twapOracle(poolId);
        assertEq(o.count, 0);
        assertEq(o.lastSpot0, 0);
        assertTrue(o.ownerOnlyNext);
        vm.expectRevert(TwapInsufficientObservations.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 15 minutes);
        vm.prank(keeper);
        vm.expectRevert(TwapBootstrapOwnerOnly.selector);
        twap.twapUpdate(poolId);
        vm.expectRevert(abi.encodeWithSelector(TwapUnknownPool.selector, 5));
        twap.twapResetPool(5);
    }

    // ------------------------------------------------------------------
    // views and the ring buffer
    // ------------------------------------------------------------------

    function test_RingKeepsTheLast48OldestFirst() public {
        twap.twapSetUpdateFee(0);
        for (uint256 i; i < 50; ++i) {
            if (i > 0) vm.warp(block.timestamp + 15 minutes);
            touch();
            twap.twapUpdate(poolId);
        }
        TwapObservation[] memory list = twap.twapObservations(poolId);
        assertEq(list.length, 48);
        assertEq(list[0].timestamp, START + 2 * 15 minutes, "the two oldest were overwritten");
        assertEq(list[47].timestamp, block.timestamp);
        for (uint256 i = 1; i < 48; ++i) {
            assertEq(list[i].timestamp, list[i - 1].timestamp + 15 minutes);
        }
        (TwapObservation memory latest, bool exists) = twap.twapLatest(poolId);
        assertTrue(exists);
        assertEq(latest.timestamp, block.timestamp);
        assertEq(twap.twapOracle(poolId).count, 50);
        assertEq(twap.twapOracle(poolId).index, 2);
        assertGt(twap.twapConsult(poolId, ETH, 1 ether, 11 hours), 0, "an 11-hour window inside the ring");
        vm.expectRevert(TwapRebootstrapping.selector);
        twap.twapConsult(poolId, ETH, 1 ether, 12 hours); // falls back to the oldest kept: bootstrap obs 3
        assertEq(twap.twapCount(), 1);
        assertEq(twap.twapAt(0).poolId, poolId);
    }

    function test_ConfigView() public view {
        TwapConfigView memory c = twap.twapConfig();
        assertEq(c.minPeriod, 15 minutes);
        assertEq(c.maxObservations, 48);
        assertEq(c.maxStaleness, 2 hours);
        assertEq(c.maxDeviationBps, 2000);
        assertEq(c.deviationBypassAfter, 1 days);
        assertEq(c.maxBridgingGap, 2 hours);
        assertEq(c.defaultMinLiquidity, 1e21); // ~0.28 ETH a side at Robinhood's SEND price
        assertEq(c.maxUpdateFee, 0.01 ether);
        (TwapObservation memory none, bool exists) = twap.twapLatest(poolId);
        assertFalse(exists);
        assertEq(none.timestamp, 0);
        assertEq(twap.twapObservations(poolId).length, 0);
    }

    // ------------------------------------------------------------------
    // R3 review regressions
    // ------------------------------------------------------------------

    function _status30() internal view returns (TwapStatus) {
        (, uint8 code) = twap.twapTryConsult(poolId, SEND, 1e18, 30 minutes);
        return TwapStatus(code);
    }

    /// @dev Regression, R3 (low): a spike, `twapUpdate` and unwind in one
    ///      transaction (0.057 ETH of fees on this pool) wrote a bypassed
    ///      observation AND re-anchored the baseline to the spike, so the next
    ///      honest update was bypassed too and every 30-minute consult
    ///      (keeper conversions, POL) stayed refused for 45+ minutes. Now a
    ///      same-block observation is judged by the average since the
    ///      previous one, which a same-block spike cannot move.
    function test_RegressionOneTransactionSpikeBlocksNothing() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes);
        assertEq(uint8(_status30()), uint8(TwapStatus.Ok));
        uint256 baseline = twap.twapOracle(poolId).lastSpot0;
        vm.warp(block.timestamp + 15 minutes);
        address griefer = makeAddr("griefer");
        giveEth(griefer, 20 ether);
        vm.startPrank(griefer);
        uint256 got = amm.ammSwapExactIn(ethToSend(), 10.5 ether, 0, griefer, type(uint256).max); // spot -20%
        bool bypassed = twap.twapUpdate(poolId);
        amm.ammSwapExactIn(sendToEth(), got, 0, griefer, type(uint256).max);
        vm.stopPrank();
        assertFalse(bypassed, "the spike observation is clean");
        assertApproxEqRel(twap.twapOracle(poolId).lastSpot0, baseline, 1e12, "the baseline ignores the spike");
        assertEq(uint8(_status30()), uint8(TwapStatus.Ok), "consults answer right after the spike");
        for (uint256 i; i < 4; ++i) {
            assertFalse(keeperUpdate(poolId, 15 minutes), "honest updates stay clean");
            assertEq(uint8(_status30()), uint8(TwapStatus.Ok), "consults keep answering");
        }
    }

    /// @dev Regression, R3: a deviating observation no longer moves the
    ///      baseline; a second one at the same level confirms it.
    function test_RegressionDeviationReanchorsOnlyOnConfirmation() public {
        _bootstrapQuiet();
        uint256 oldBaseline = twap.twapOracle(poolId).lastSpot0;
        giveEth(alice, 30 ether);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 30 ether, 0, alice, type(uint256).max); // held 40% step
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertTrue(twap.twapUpdate(poolId), "the step is flagged");
        assertEq(twap.twapOracle(poolId).lastSpot0, oldBaseline, "and does not move the baseline yet");
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertFalse(twap.twapUpdate(poolId), "a second observation confirms it");
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        assertEq(twap.twapOracle(poolId).lastSpot0, (r1 << 112) / r0, "re-anchored at the confirmed level");
    }

    /// @dev A spike held across the update's block (so judged by spot) is
    ///      flagged, but it no longer becomes the baseline: the next honest
    ///      update is clean, where the old re-anchoring flagged it too.
    function test_RegressionHeldSpikeDoesNotBecomeTheBaseline() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        uint256 baseline = twap.twapOracle(poolId).lastSpot0;
        vm.warp(block.timestamp + 15 minutes);
        address griefer = makeAddr("griefer");
        giveEth(griefer, 20 ether);
        vm.prank(griefer);
        uint256 got = amm.ammSwapExactIn(ethToSend(), 10.5 ether, 0, griefer, type(uint256).max);
        vm.warp(block.timestamp + 1);
        vm.prank(griefer);
        assertTrue(twap.twapUpdate(poolId), "a held spike is flagged");
        vm.warp(block.timestamp + 1);
        vm.prank(griefer);
        amm.ammSwapExactIn(sendToEth(), got, 0, griefer, type(uint256).max);
        assertEq(twap.twapOracle(poolId).lastSpot0, baseline, "baseline kept");
        assertFalse(keeperUpdate(poolId, 15 minutes), "the next honest update is clean");
    }

    /// @dev Regression, R3 (low): consults end at now, extrapolated from the
    ///      pool's cumulative prices, not at the latest observation.
    function test_RegressionConsultEndsNow() public {
        _bootstrapQuiet();
        TwapObservation[] memory obs = twap.twapObservations(poolId);
        TwapObservation memory last = obs[obs.length - 1];
        vm.warp(block.timestamp + 1 minutes);
        giveEth(alice, 5 ether);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 5 ether, 0, alice, type(uint256).max); // held ~10% move
        vm.warp(last.timestamp + 40 minutes); // no observation since
        (uint256 cum0,,) = ammView.ammCumulativePrices(poolId);
        uint256 expected = LibSendMath.mulDiv(1 ether, cum0 - last.price0Cumulative, uint256(40 minutes) << 112);
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 30 minutes), expected, "window [last, now]");
        assertLt(expected, 10_000 ether, "it already sees the move the latest observation predates");
        // a trade in the consult's own block adds no time, so it cannot move it
        vm.prank(alice);
        amm.ammSwapExactIn(sendToEth(), 1_000 ether, 0, alice, type(uint256).max);
        assertEq(twap.twapConsult(poolId, ETH, 1 ether, 30 minutes), expected, "same-block trade ignored");
    }

    function test_InitRunsOnce() public {
        TwapInit again = new TwapInit();
        vm.expectRevert(TwapAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(TwapInit.initTwap, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initTwap();
    }

    /// @dev A price step is bypassed exactly when it moves spot by 20% or more.
    function testFuzz_DeviationThreshold(uint96 ethIn) public {
        _bootstrapQuiet();
        uint256 amountIn = bound(ethIn, 0.01 ether, 60 ether);
        giveEth(alice, amountIn);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), amountIn, 0, alice, type(uint256).max);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        uint256 prev0 = (S << 112) / E;
        uint256 prev1 = (E << 112) / S;
        uint256 spot0 = (r1 << 112) / r0;
        uint256 spot1 = (r0 << 112) / r1;
        bool big = ((prev0 - spot0) * 10_000) / prev0 >= 2000 || ((spot1 - prev1) * 10_000) / prev1 >= 2000;
        vm.warp(block.timestamp + 15 minutes);
        vm.prank(keeper);
        assertEq(twap.twapUpdate(poolId), big);
    }
}
