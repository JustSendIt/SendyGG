// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./base/FbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {LibSendAmm, AmmPoolView, AmmInsufficientOutputAmount, AmmInsufficientAAmount} from "../../contracts/farms/libraries/LibSendAmm.sol";
import {TwapStatus} from "../../contracts/farms/libraries/LibSendTwap.sol";
import {PolInit, PolAlreadyInitialized} from "../../contracts/farms/init/PolInit.sol";
import {
    ITgPolEvents,
    PolAccumulation,
    PolStateView,
    PolCooldown,
    PolInsufficientEth,
    PolDailyCapExceeded,
    PolNoPool,
    PolOracleStale,
    PolOracleUnavailable,
    PolSpotDeviatesFromTwap,
    PolAccumulateCapOutOfRange,
    PolDailyCapOutOfRange,
    PolNoLiquidity,
    PolHarvestCapExceeded,
    PolHarvestPending,
    PolNoHarvestPending,
    PolHarvestNotReady,
    PolHarvestExpired,
    PolZeroAmount
} from "../../contracts/farms/libraries/LibSendPol.sol";

contract PolTest is FbFixture {
    uint256 internal constant S = 1_000_000 ether;
    uint256 internal constant E = 100 ether;
    bytes32 internal constant POL = "farms.pol";
    uint256 internal poolId;

    struct Expected {
        uint256 bought;
        uint256 sendUsed;
        uint256 ethUsed;
        uint256 lp;
    }

    function setUp() public {
        setUpTb(false);
        (poolId,) = seedPool(S, E);
        _readyTwap();
    }

    function _readyTwap() internal {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes); // the last bypassed observation is now an hour old
    }

    function _fund(uint256 amount) internal {
        vm.deal(stranger, amount);
        vm.prank(stranger);
        pol.polDeposit{value: amount}(amount);
    }

    /// @dev After a long warp: a dormancy observation and an hour of clean ones.
    function _refreshTwap() internal {
        keeperUpdate(poolId, 0);
        for (uint256 i; i < 4; ++i) keeperUpdate(poolId, 15 minutes);
    }

    /// @dev What `polAccumulate` should do with `budget`, replayed off chain.
    function _expected(uint256 budget, uint256 sendHeld) internal view returns (Expected memory x) {
        AmmPoolView memory p = ammView.ammPool(poolId);
        uint256 half = budget / 2;
        x.bought = LibSendAmm.getAmountOut(half, p.reserve0, p.reserve1);
        uint256 rE = p.reserve0 + half;
        uint256 rS = p.reserve1 - x.bought;
        uint256 sendIn = sendHeld + x.bought;
        uint256 ethIn = budget - half;
        uint256 ethOptimal = (sendIn * rE) / rS;
        if (ethOptimal <= ethIn) (x.sendUsed, x.ethUsed) = (sendIn, ethOptimal);
        else (x.sendUsed, x.ethUsed) = ((ethIn * rS) / rE, ethIn);
        uint256 rootK = LibSendMath.sqrt(rE * rS);
        uint256 rootKLast = LibSendMath.sqrt(p.kLast);
        uint256 supply = p.totalSupply + (p.totalSupply * (rootK - rootKLast)) / (rootK * 5 + rootKLast);
        x.lp = LibSendMath.min((x.ethUsed * supply) / rE, (x.sendUsed * supply) / rS);
    }

    // ------------------------------------------------------------------
    // funding
    // ------------------------------------------------------------------

    function test_DepositsAndTheFeeRouterShareFundPol() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgPolEvents.PolEthReceived(stranger, 1 ether);
        _fund(1 ether);
        routerAdmin.feeRouterSetSplit(7_500, 2_500);
        router.feeRouterDepositFees{value: 4 ether}(ETH, 4 ether);
        router.feeRouterDistribute();
        PolStateView memory st = pol.polState();
        assertEq(st.ethHeld, 2 ether);
        assertEq(st.totalETHReceived, 2 ether);
        assertEq(st.poolId, poolId);
        assertEq(st.maxAccumulateAmount, 10 ether, "set by the initialiser");
        assertEq(st.dailyETHCap, 50 ether);
        assertEq(st.nextSpend, 2 ether);
        assertEq(st.escrow, LibLedger.escrow(POL));
        vm.expectRevert(PolZeroAmount.selector);
        pol.polDeposit(0);
        assertEscrowsBalanced();
    }

    // ------------------------------------------------------------------
    // accumulate
    // ------------------------------------------------------------------

    function test_AccumulateBuysSendWithHalfAndAddsLiquidity() public {
        _fund(4 ether);
        Expected memory x = _expected(4 ether, 0);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgPolEvents.PolAccumulated(2 ether + x.ethUsed, x.bought, x.sendUsed, x.lp);
        assertEq(pol.polAccumulate(0, 0, 0), x.lp);
        PolAccumulation memory h = pol.polAccumulationAt(0);
        assertEq(h.timestamp, block.timestamp);
        assertEq(h.ethUsed, 2 ether + x.ethUsed);
        assertEq(h.sendBought, x.bought);
        assertEq(h.sendAdded, x.sendUsed);
        assertEq(h.lpMinted, x.lp);
        PolStateView memory st = pol.polState();
        assertEq(pol.polAccumulationCount(), 1);
        assertEq(st.ethHeld, 4 ether - h.ethUsed);
        assertEq(st.sendHeld, x.bought - x.sendUsed);
        assertEq(st.lpHeld, x.lp);
        assertEq(st.totalLPCreated, x.lp);
        assertEq(st.totalETHUsed, h.ethUsed);
        assertEq(st.dailyETHAccumulated, h.ethUsed);
        assertEq(st.totalAccumulations, 1);
        assertEq(st.nextAccumulateAt, block.timestamp + 1 hours);
        assertEq(bal(LibLedger.escrow(POL), amm.ammLpTokenId(poolId)), x.lp, "the LP stays in the POL escrow");
        assertEscrowsBalanced();
    }

    /// @dev Regression, POL issue 2: both TWAP minimums priced the whole
    ///      amount at the pre-swap TWAP with no price impact, so the run
    ///      reverted once half the budget passed ~0.3-0.5% of the pool's ETH,
    ///      far below the 10 ETH default on a 100 ETH pool. Both legs now
    ///      account for POL's own impact.
    function test_RegressionAccumulateWorksAboveAFewTenthsOfAPercentOfDepth() public {
        _fund(10 ether);
        uint256 sourceSwapFloor = (((twap.twapConsult(poolId, ETH, 5 ether, 30 minutes) * 9_950) / 10_000) * 997) / 1000;
        Expected memory x = _expected(10 ether, 0);
        assertLt(x.bought, sourceSwapFloor, "the source's swap floor would have reverted");
        assertEq(pol.polAccumulate(0, 0, 0), x.lp);
        assertEq(pol.polAccumulationAt(0).sendBought, x.bought);
        assertEscrowsBalanced();
    }

    function test_LeftoverSendGoesIntoTheNextRun() public {
        _fund(20 ether);
        pol.polAccumulate(0, 0, 0);
        uint256 left = pol.polState().sendHeld;
        vm.warp(block.timestamp + 1 hours);
        _refreshTwap();
        Expected memory x = _expected(10 ether, left);
        pol.polAccumulate(0, 0, 0);
        assertEq(pol.polAccumulationAt(1).sendAdded, x.sendUsed);
        assertEq(pol.polState().sendHeld, left + x.bought - x.sendUsed);
        assertEscrowsBalanced();
    }

    function test_CallerMinimumsApply() public {
        _fund(4 ether);
        Expected memory x = _expected(4 ether, 0);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientOutputAmount.selector, x.bought, x.bought + 1));
        pol.polAccumulate(x.bought + 1, 0, 0);
    }

    function test_CapsCooldownAndMinimum() public {
        vm.expectRevert(abi.encodeWithSelector(PolInsufficientEth.selector, 0, 0.01 ether));
        pol.polAccumulate(0, 0, 0);
        _fund(30 ether);
        polAdmin.polSetDailyEthCap(15 ether);
        pol.polAccumulate(0, 0, 0);
        uint256 used = pol.polAccumulationAt(0).ethUsed;
        assertLe(used, 10 ether, "per-call cap 10 ETH");
        vm.expectRevert(abi.encodeWithSelector(PolCooldown.selector, block.timestamp + 1 hours));
        pol.polAccumulate(0, 0, 0);
        vm.warp(block.timestamp + 1 hours);
        _refreshTwap();
        assertEq(pol.polState().nextSpend, 15 ether - used, "what is left of the daily cap");
        pol.polAccumulate(0, 0, 0);
        uint256 used2 = pol.polAccumulationAt(1).ethUsed;
        assertLe(used + used2, 15 ether);
        // the day's cap is used up
        polAdmin.polSetDailyEthCap(0.01 ether);
        vm.warp(block.timestamp + 1 hours);
        _refreshTwap();
        vm.expectRevert(abi.encodeWithSelector(PolDailyCapExceeded.selector, 0.01 ether));
        pol.polAccumulate(0, 0, 0);
        vm.warp(block.timestamp + 1 days);
        _refreshTwap();
        pol.polAccumulate(0, 0, 0);
        assertLe(pol.polAccumulationAt(pol.polAccumulationCount() - 1).ethUsed, 0.01 ether, "the window reset");
    }

    function test_OracleChecks() public {
        _fund(4 ether);
        // a fresh bypassed observation (here a big move) blocks POL for an hour
        giveEth(alice, 30 ether);
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 30 ether, 0, alice, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(PolSpotDeviatesFromTwap.selector, _spot(), _twapPrice()));
        pol.polAccumulate(0, 0, 0);
        keeperUpdate(poolId, 15 minutes); // >= 20% step: bypassed
        vm.expectRevert(PolOracleStale.selector);
        pol.polAccumulate(0, 0, 0);
        // stale: no observation for over 2 hours
        vm.warp(block.timestamp + 3 hours);
        vm.expectRevert(PolOracleStale.selector);
        pol.polAccumulate(0, 0, 0);
    }

    function test_OracleUnavailableAndNoPool() public {
        twap.twapResetPool(poolId);
        twap.twapUpdate(poolId);
        vm.warp(block.timestamp + 15 minutes);
        twap.twapUpdate(poolId); // only bootstrap observations
        _fund(1 ether);
        vm.warp(block.timestamp + 1 hours);
        vm.expectRevert(abi.encodeWithSelector(PolOracleUnavailable.selector, uint8(TwapStatus.Rebootstrapping)));
        pol.polAccumulate(0, 0, 0);
        // a diamond with no SEND/ETH pool at all
        setUpTb(false);
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        pol.polDeposit{value: 1 ether}(1 ether);
        vm.expectRevert(PolNoPool.selector);
        pol.polAccumulate(0, 0, 0);
    }

    function test_ConsultFailureIsReportedWithItsStatus() public {
        _fund(1 ether);
        twap.twapSetMinLiquidity(poolId, type(uint128).max); // the floor now refuses the pool
        vm.expectRevert(abi.encodeWithSelector(PolOracleUnavailable.selector, uint8(TwapStatus.BelowFloor)));
        pol.polAccumulate(0, 0, 0);
    }

    function test_OnlyTheOwnerAccumulatesAndPauseStopsIt() public {
        _fund(1 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        pol.polAccumulate(0, 0, 0);
        admin.adminSetPaused(POL, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, POL));
        pol.polAccumulate(0, 0, 0);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, POL));
        pol.polDeposit(1);
    }

    // ------------------------------------------------------------------
    // owner settings and harvest
    // ------------------------------------------------------------------

    function test_CapSettersAndAccess() public {
        vm.expectRevert(abi.encodeWithSelector(PolAccumulateCapOutOfRange.selector, 0.01 ether - 1));
        polAdmin.polSetMaxAccumulateAmount(0.01 ether - 1);
        vm.expectRevert(abi.encodeWithSelector(PolAccumulateCapOutOfRange.selector, 100 ether + 1));
        polAdmin.polSetMaxAccumulateAmount(100 ether + 1);
        vm.expectRevert(abi.encodeWithSelector(PolDailyCapOutOfRange.selector, 500 ether + 1));
        polAdmin.polSetDailyEthCap(500 ether + 1);
        vm.expectRevert(abi.encodeWithSelector(PolDailyCapOutOfRange.selector, 0));
        polAdmin.polSetDailyEthCap(0);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgPolEvents.PolMaxAccumulateAmountSet(10 ether, 100 ether);
        polAdmin.polSetMaxAccumulateAmount(100 ether);
        polAdmin.polSetDailyEthCap(500 ether);
        assertEq(pol.polState().maxAccumulateAmount, 100 ether);
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        polAdmin.polSetMaxAccumulateAmount(1 ether);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        polAdmin.polSetDailyEthCap(1 ether);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        polAdmin.polProposeHarvest(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        polAdmin.polExecuteHarvest(0, 0);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        polAdmin.polCancelHarvest();
        vm.stopPrank();
    }

    function test_HarvestTakesAtMostTenPercentAfterThirtyDays() public {
        vm.expectRevert(PolNoLiquidity.selector);
        polAdmin.polProposeHarvest(1);
        _fund(10 ether);
        uint256 lpMade = pol.polAccumulate(0, 0, 0);
        uint256 cap = lpMade / 10;
        assertEq(pol.polState().harvestCap, cap);
        vm.expectRevert(PolZeroAmount.selector);
        polAdmin.polProposeHarvest(0);
        vm.expectRevert(abi.encodeWithSelector(PolHarvestCapExceeded.selector, cap + 1, cap));
        polAdmin.polProposeHarvest(cap + 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgPolEvents.PolHarvestProposed(cap, block.timestamp + 30 days);
        polAdmin.polProposeHarvest(cap);
        uint256 readyAt = block.timestamp + 30 days;
        vm.expectRevert(PolHarvestPending.selector);
        polAdmin.polProposeHarvest(cap);
        vm.expectRevert(abi.encodeWithSelector(PolHarvestNotReady.selector, readyAt));
        polAdmin.polExecuteHarvest(0, 0);

        address treasury = makeAddr("treasury");
        admin.adminSetTreasury(treasury);
        vm.warp(readyAt);
        _refreshTwap();
        (uint256 sendOut, uint256 ethOut) = polAdmin.polExecuteHarvest(0, 0);
        assertGt(sendOut, 0);
        assertGt(ethOut, 0);
        assertEq(bal(treasury, SEND), sendOut);
        assertEq(bal(treasury, ETH), ethOut);
        PolStateView memory st = pol.polState();
        assertEq(st.lpHeld, lpMade - cap);
        assertEq(st.totalLPCreated, lpMade - cap);
        assertEq(st.harvestReadyAt, 0);
        vm.expectRevert(PolNoHarvestPending.selector);
        polAdmin.polExecuteHarvest(0, 0);
        assertEscrowsBalanced();
    }

    function test_HarvestExpiresAndCanBeCancelled() public {
        _fund(10 ether);
        uint256 lpMade = pol.polAccumulate(0, 0, 0);
        polAdmin.polProposeHarvest(lpMade / 20);
        uint256 readyAt = block.timestamp + 30 days;
        vm.warp(readyAt + 7 days + 1);
        vm.expectRevert(abi.encodeWithSelector(PolHarvestExpired.selector, readyAt + 7 days));
        polAdmin.polExecuteHarvest(0, 0);
        polAdmin.polProposeHarvest(lpMade / 20); // an expired proposal no longer blocks a new one
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgPolEvents.PolHarvestCancelled(lpMade / 20);
        polAdmin.polCancelHarvest();
        vm.expectRevert(PolNoHarvestPending.selector);
        polAdmin.polCancelHarvest();
    }

    function test_HarvestFloorsAreTwapFair() public {
        _fund(10 ether);
        uint256 lpMade = pol.polAccumulate(0, 0, 0);
        polAdmin.polProposeHarvest(lpMade / 10);
        vm.warp(block.timestamp + 30 days);
        _refreshTwap();
        (uint256 qSend, uint256 qEth) = ammView.ammQuoteRemoveLiquidity(SEND, ETH, lpMade / 10);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientAAmount.selector, qSend, qSend + 1));
        polAdmin.polExecuteHarvest(qSend + 1, 0);
        (uint256 sendOut, uint256 ethOut) = polAdmin.polExecuteHarvest(qSend, qEth);
        assertEq(sendOut, qSend);
        assertEq(ethOut, qEth);
    }

    function test_InitRunsOnce() public {
        PolInit again = new PolInit();
        vm.expectRevert(PolAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(PolInit.initPol, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initPol();
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Any budget up to the cap on any pool from 20 to 2,000 ETH: the run
    ///      succeeds, k grows, the LP lands in the escrow, the books balance.
    function testFuzz_AccumulateAcrossPoolSizes(uint96 budget, uint96 depth) public {
        uint256 ethDepth = bound(depth, 20 ether, 2_000 ether);
        setUpTb(false);
        (poolId,) = seedPool(ethDepth * 10_000, ethDepth);
        _readyTwap();
        uint256 b = bound(budget, 0.01 ether, 10 ether);
        _fund(b);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        uint256 lpMinted = pol.polAccumulate(0, 0, 0);
        (,, uint256 n0, uint256 n1) = amm.ammReserves(poolId);
        assertGt(lpMinted, 0);
        assertGt(n0 * n1, r0 * r1);
        assertEq(pol.polState().lpHeld, lpMinted);
        assertEscrowsBalanced();
    }

    function _spot() internal view returns (uint256) {
        (,, uint256 rE, uint256 rS) = amm.ammReserves(poolId);
        return (rE * 1e18) / rS;
    }

    function _twapPrice() internal view returns (uint256) {
        return twap.twapConsult(poolId, SEND, 1e18, 30 minutes);
    }
}
