// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbWorldFixture} from "./base/FbWorldFixture.sol";
import {CurveViewFacet} from "../../contracts/farms/CurveViewFacet.sol";
import {
    LibSendCurve,
    CurveGraduationStatus,
    CurveGraduationView,
    CurveGraduationBlocked
} from "../../contracts/farms/libraries/LibSendCurve.sol";
import {TwapStatus} from "../../contracts/farms/libraries/LibSendTwap.sol";

/// @dev The curve's graduation into the REAL AMM and TWAP (Curve.t.sol runs
///      against MockCurveAmmFacet). Regressions for the R3 review's critical
///      finding: the port added the raised ETH at whatever ratio the pool had,
///      with zero minimums, so a squatted or thin pool let anyone take it.
contract CurveGraduationTest is FbWorldFixture {
    address internal mallory = makeAddr("mallory");
    uint256 internal constant SALE = 100_000_000 ether;
    /// @dev Roughly where a default sale ends: (V + 1.584) / 4.57M SEND, in wei of ETH per 1e18 SEND.
    uint256 internal constant CURVE_END_PRICE = 3.3e11;

    function setUp() public {
        setUpWorld(false);
        giveSend(owner, SALE * 2);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function _reserves() internal view returns (uint256 sendR, uint256 ethR) {
        (uint256 t0,, uint256 r0, uint256 r1) = amm.ammReserves(amm.ammPoolOf(SEND, ETH));
        (sendR, ethR) = t0 == SEND ? (r0, r1) : (r1, r0);
    }

    /// @dev An honest SEND/ETH pool of `depthEth` at about the curve's end price.
    function _honestPool(uint256 depthEth) internal returns (uint256 poolId) {
        (poolId,) = seedPool((depthEth * 1e18) / CURVE_END_PRICE, depthEth);
    }

    /// @dev Owner bootstrap plus two keeper updates: a clean 30-minute window ending now.
    function _liveTwap(uint256 poolId) internal {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
    }

    /// @dev alice buys 1.4 ETH of the curve: 1.386 ETH raised, under the 1.5 ETH target.
    function _fill(uint256 id) internal {
        giveEth(alice, 2 ether);
        vm.prank(alice);
        curve.curveBuy(id, 1.4 ether, 0);
    }

    function _status(uint256 id) internal view returns (CurveGraduationStatus) {
        return curveView.curveGraduationStatus(id).status;
    }

    /// @dev mallory buys SEND on the AMM with `pushEth`, completes the sale
    ///      with 0.2 ETH, then sells the AMM SEND back. Her ETH gain on the
    ///      AMM round trip (0 on a loss).
    function _sandwich(uint256 id, uint256 pushEth) internal returns (uint256 profit) {
        giveEth(mallory, pushEth + 1 ether);
        vm.startPrank(mallory);
        uint256 got = amm.ammSwapExactIn(ethToSend(), pushEth, 0, mallory, type(uint256).max);
        curve.curveBuy(id, 0.2 ether, 0);
        uint256 back = amm.ammSwapExactIn(sendToEth(), got, 0, mallory, type(uint256).max);
        vm.stopPrank();
        profit = back > pushEth ? back - pushEth : 0;
    }

    function _assertCurveEscrowBalanced() internal view {
        CurveViewFacet.CurveFees memory f = curveView.curveFees();
        (address esc,) = curveView.curveAccounts();
        assertEq(bal(esc, ETH), f.escrowEth, "curve ETH escrow == counters");
        assertEq(bal(esc, SEND), f.escrowSend, "curve SEND escrow == counters");
    }

    // ------------------------------------------------------------------
    // regressions
    // ------------------------------------------------------------------

    /// @dev Regression, R3 critical: a stranger seeded SEND/ETH with dust
    ///      (1,000 wei SEND against 1e12 wei ETH), completed the sale, and sold
    ///      one SEND into the pool for nearly all of the 1.584 ETH the sale
    ///      had raised (she ended 1.38 ETH up and kept her curve SEND). The
    ///      source refused anything but a pristine pair (the original `CurveLauncher`).
    ///      Now the dust pool is under the TWAP floor, so graduation defers.
    function test_RegressionSquattedPoolCannotTakeTheGraduationEth() public {
        uint256 id = curve.curveOpenSale(SALE);
        giveSend(mallory, 1000);
        giveEth(mallory, 10 ether);
        uint256 start = bal(mallory, ETH);
        vm.prank(mallory);
        amm.ammAddLiquidity(SEND, ETH, 1000, 1e12, 0, 0, mallory, type(uint256).max);

        _fill(id);
        vm.prank(mallory);
        curve.curveBuy(id, 0.2 ether, 0);
        LibSendCurve.Sale memory l = curveView.curveAt(id);
        assertFalse(l.graduated, "a squatted pool defers the graduation");
        assertGe(l.ethReserve, l.graduationEth, "the curve keeps the raised ETH");
        CurveGraduationView memory g = curveView.curveGraduationStatus(id);
        assertEq(uint8(g.status), uint8(CurveGraduationStatus.PoolTooThin));
        assertTrue(g.complete);
        assertFalse(g.pristine);
        assertEq(g.twapStatus, uint8(TwapStatus.BelowFloor));

        vm.prank(mallory);
        amm.ammSwapExactIn(sendToEth(), 1 ether, 0, mallory, type(uint256).max);
        assertLe(bal(mallory, ETH), start, "the squatter gains no ETH");
        vm.expectRevert(abi.encodeWithSelector(CurveGraduationBlocked.selector, id));
        curve.curveFinalizeGraduation(id);
        _assertCurveEscrowBalanced();
    }

    /// @dev The way out of a squat: anyone arbitrages the dust pool to the
    ///      market price (cheap: it is dust), real liquidity joins it, the
    ///      owner bootstraps its TWAP, and anyone finalizes.
    function test_SquattedPoolCanBeRepairedAndThenGraduates() public {
        uint256 id = curve.curveOpenSale(SALE);
        giveSend(mallory, 1000);
        giveEth(mallory, 1 ether);
        vm.prank(mallory);
        amm.ammAddLiquidity(SEND, ETH, 1000, 1e12, 0, 0, mallory, type(uint256).max);
        uint256 poolId = amm.ammPoolOf(SEND, ETH);
        _fill(id);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        curve.curveBuy(id, 0.2 ether, 0);
        assertFalse(curveView.curveAt(id).graduated);

        // bob sells a sliver of SEND into the dust pool: it now prices SEND sanely
        vm.prank(bob);
        amm.ammSwapExactIn(sendToEth(), 5.5e10, 0, bob, type(uint256).max);
        (uint256 sR, uint256 eR) = _reserves();
        uint256 ethForDepth = 10 ether;
        uint256 sendForDepth = (ethForDepth * sR) / eR;
        giveSend(lp, sendForDepth);
        giveEth(lp, ethForDepth);
        vm.prank(lp);
        amm.ammAddLiquidity(SEND, ETH, sendForDepth, ethForDepth, 0, 0, lp, type(uint256).max);
        _liveTwap(poolId);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.Ready));
        vm.prank(stranger);
        curve.curveFinalizeGraduation(id);
        assertTrue(curveView.curveAt(id).graduated);
        _assertCurveEscrowBalanced();
        assertEscrowsBalanced();
    }

    /// @dev Regression, R3 (FC's documented exposure, quantified): whoever
    ///      sends the completing buy could sandwich the graduation in one
    ///      transaction. With a 10 ETH pool and 50 ETH of capital it netted
    ///      +1.04 ETH of a 1.584 ETH graduation (5 ETH: +1.06, 20: +0.79,
    ///      50: +0.38, 100: +0.09). A live pool with no TWAP now defers.
    function test_RegressionShallowPoolSandwichWithoutATwapDefers() public {
        uint256 id = curve.curveOpenSale(SALE);
        _honestPool(10 ether);
        _fill(id);
        uint256 profit = _sandwich(id, 50 ether);
        assertEq(profit, 0, "graduation sandwich is profitable");
        assertFalse(curveView.curveAt(id).graduated);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.NoTwap));
    }

    /// @dev Regression, R3: against a live TWAP the same push moves spot far
    ///      off the 30-minute average (same-block trades never move the
    ///      TWAP), so the graduation defers and the round trip only costs fees.
    function test_RegressionSandwichAgainstALiveTwapDefers() public {
        uint256 poolId = _honestPool(10 ether);
        _liveTwap(poolId);
        uint256 id = curve.curveOpenSale(SALE);
        _fill(id);
        uint256 profit = _sandwich(id, 50 ether);
        assertEq(profit, 0, "graduation sandwich is profitable");
        assertFalse(curveView.curveAt(id).graduated, "spot far off the TWAP defers");
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.Ready), "back in band once the push unwinds");
        curve.curveFinalizeGraduation(id);
        assertTrue(curveView.curveAt(id).graduated);
    }

    /// @dev Inside the 1% band the graduation goes ahead, and a push that
    ///      small cannot pay for its own fees.
    function test_RegressionSandwichInsideTheBandIsUnprofitable() public {
        uint256 poolId = _honestPool(10 ether);
        _liveTwap(poolId);
        uint256 id = curve.curveOpenSale(SALE);
        _fill(id);
        uint256 profit = _sandwich(id, 0.025 ether); // moves spot ~0.5%
        assertTrue(curveView.curveAt(id).graduated, "in band: graduates");
        assertEq(profit, 0, "graduation sandwich is profitable");
    }

    // ------------------------------------------------------------------
    // graduation paths
    // ------------------------------------------------------------------

    /// @dev No pool yet: the curve seeds it at its own ratio, all LP burned.
    function test_GraduatesIntoAFreshPoolAtTheCurveRatio() public {
        uint256 id = curve.curveOpenSale(SALE);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.NotComplete));
        assertTrue(curveView.curveGraduationStatus(id).pristine);
        _fill(id);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        curve.curveBuy(id, 0.2 ether, 0);
        LibSendCurve.Sale memory l = curveView.curveAt(id);
        assertTrue(l.graduated);
        assertEq(l.leftoverEth, 0);
        assertEq(l.leftoverSend, 0);
        (uint256 sR, uint256 eR) = _reserves();
        assertEq(eR, l.ethToPool);
        assertEq(sR, l.sendToPool);
        (, address dead) = curveView.curveAccounts();
        uint256 lp = amm.ammLpTokenId(l.poolId);
        assertEq(bal(dead, lp), l.lpBurned);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.Graduated));
        _assertCurveEscrowBalanced();
        assertEscrowsBalanced();
    }

    /// @dev A pool someone created but never funded is pristine too.
    function test_AnEmptyPoolIsSeededAtTheCurveRatio() public {
        vm.deal(address(this), OPENING_FEE);
        amm.ammCreatePool{value: OPENING_FEE}(SEND, ETH);
        uint256 id = curve.curveOpenSale(SALE);
        _fill(id);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        curve.curveBuy(id, 0.2 ether, 0);
        assertTrue(curveView.curveAt(id).graduated);
        assertEq(curveView.curveAt(id).leftoverSend, 0);
    }

    /// @dev An honest live pool with a TWAP takes the add at its ratio, with
    ///      TWAP-priced minimums; what the ratio leaves goes to the treasury.
    function test_GraduatesIntoALivePoolAtItsTwapCheckedRatio() public {
        uint256 poolId = _honestPool(10 ether);
        _liveTwap(poolId);
        uint256 id = curve.curveOpenSale(SALE);
        _fill(id);
        CurveGraduationView memory before = curveView.curveGraduationStatus(id);
        assertEq(uint8(before.status), uint8(CurveGraduationStatus.NotComplete));
        assertEq(before.twapStatus, 0);
        assertApproxEqRel(before.spotEthPerSend, before.twapEthPerSend, 1e14);
        (uint256 s0, uint256 e0) = _reserves();
        uint256 treasuryBefore = bal(owner, SEND);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        curve.curveBuy(id, 0.2 ether, 0);
        LibSendCurve.Sale memory l = curveView.curveAt(id);
        assertTrue(l.graduated);
        // the add kept the pool's ratio
        assertApproxEqRel((l.ethToPool * 1e18) / l.sendToPool, (e0 * 1e18) / s0, 1e12);
        CurveGraduationView memory g = curveView.curveGraduationStatus(id);
        assertEq(uint8(g.status), uint8(CurveGraduationStatus.Graduated));
        assertEq(bal(owner, SEND) - treasuryBefore, l.reserveAmount + l.leftoverSend, "leftover and reserve to the treasury");
        assertGt(l.ethToPool + l.leftoverEth, 0);
        _assertCurveEscrowBalanced();
        assertEscrowsBalanced();
    }

    /// @dev A deferral waits for the TWAP; once it answers anyone finalizes.
    function test_DeferredGraduationFinalizesOnceTheTwapAnswers() public {
        uint256 poolId = _honestPool(10 ether);
        uint256 id = curve.curveOpenSale(SALE);
        _fill(id);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        curve.curveBuy(id, 0.2 ether, 0);
        assertFalse(curveView.curveAt(id).graduated);
        CurveGraduationView memory g = curveView.curveGraduationStatus(id);
        assertEq(uint8(g.status), uint8(CurveGraduationStatus.NoTwap));
        assertEq(g.twapStatus, uint8(TwapStatus.InsufficientObservations));
        vm.expectRevert(abi.encodeWithSelector(CurveGraduationBlocked.selector, id));
        curve.curveFinalizeGraduation(id);
        _liveTwap(poolId);
        vm.prank(stranger);
        curve.curveFinalizeGraduation(id);
        assertTrue(curveView.curveAt(id).graduated);
    }

    /// @dev What the status view reports for each reason to defer.
    function test_GraduationStatusExplainsEveryDeferral() public {
        uint256 poolId = _honestPool(10 ether);
        uint256 id = curve.curveOpenSale(SALE);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.NoTwap), "the pool side is reported first");
        _liveTwap(poolId);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.NotComplete));
        _fill(id);

        // spot pushed 4% off the TWAP
        giveEth(mallory, 1 ether);
        vm.prank(mallory);
        uint256 got = amm.ammSwapExactIn(ethToSend(), 0.2 ether, 0, mallory, type(uint256).max);
        CurveGraduationView memory g = curveView.curveGraduationStatus(id);
        assertEq(uint8(g.status), uint8(CurveGraduationStatus.SpotOffTwap));
        assertGt(g.spotEthPerSend, (g.twapEthPerSend * 10_100) / 10_000);
        vm.prank(mallory);
        amm.ammSwapExactIn(sendToEth(), got, 0, mallory, type(uint256).max);

        // AMM paused
        admin.adminSetPaused("farms.amm", true);
        assertEq(uint8(_status(id)), uint8(CurveGraduationStatus.AmmUnavailable));
        admin.adminSetPaused("farms.amm", false);

        // ready: the minimums are the TWAP-priced amounts less 1%
        g = curveView.curveGraduationStatus(id);
        assertEq(uint8(g.status), uint8(CurveGraduationStatus.NotComplete));
        assertFalse(g.complete);
        assertGt(g.minSendToPool, 0);
        assertGt(g.minEthToPool, 0);
        LibSendCurve.Sale memory l = curveView.curveAt(id);
        assertLe(g.minEthToPool, (l.ethReserve * 9_900) / 10_000);
    }

    /// @dev The TWAP-priced minimums never refuse a pool inside the 1% band:
    ///      whenever the status says Ready, the completing buy graduates, with
    ///      spot pushed either way, whichever amount the pool's ratio binds.
    function testFuzz_InBandPoolsAlwaysGraduate(uint64 push, bool sendUp, uint64 depth) public {
        uint256 depthEth = bound(depth, 2 ether, 200 ether);
        uint256 poolId = _honestPool(depthEth);
        _liveTwap(poolId);
        uint256 id = curve.curveOpenSale(SALE);
        _fill(id);
        uint256 amount = bound(push, 1e12, depthEth / 150);
        if (sendUp) {
            giveEth(mallory, amount);
            vm.prank(mallory);
            amm.ammSwapExactIn(ethToSend(), amount, 0, mallory, type(uint256).max);
        } else {
            uint256 sendIn = (amount * 1e18) / CURVE_END_PRICE;
            giveSend(mallory, sendIn);
            vm.prank(mallory);
            amm.ammSwapExactIn(sendToEth(), sendIn, 0, mallory, type(uint256).max);
        }
        // complete the sale with exactly enough that it graduates
        LibSendCurve.Sale memory l = curveView.curveAt(id);
        uint256 need = ((l.graduationEth - l.ethReserve) * 100) / 99 + 1;
        CurveGraduationStatus st = _status(id);
        giveEth(bob, need);
        vm.prank(bob);
        curve.curveBuy(id, need, 0);
        if (st == CurveGraduationStatus.NotComplete) {
            assertTrue(curveView.curveAt(id).graduated, "an in-band pool must graduate");
        } else {
            assertEq(uint8(st), uint8(CurveGraduationStatus.SpotOffTwap));
            assertFalse(curveView.curveAt(id).graduated);
        }
    }

    /// @dev The graduation target is bounded above (R3 review: it was not).
    function test_RegressionGraduationTargetIsBounded() public {
        LibSendCurve.SaleConfig memory c = curveView.curveConfig();
        c.graduationEth = 100 ether + 1;
        vm.expectRevert(abi.encodeWithSignature("CurveConfigOutOfBounds()"));
        curve.curveSetConfig(c);
        c.graduationEth = 100 ether;
        curve.curveSetConfig(c);
        assertEq(curveView.curveLimits().maxGraduationEth, 100 ether);
        assertEq(curveView.curveLimits().graduationSpotBandBps, 100);
    }
}
