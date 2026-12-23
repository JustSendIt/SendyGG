// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrTradeFixture} from "./FrTradeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibSendCurve} from "../../contracts/farms/libraries/LibSendCurve.sol";
import {AggregatorInit} from "../../contracts/frontier/init/AggregatorInit.sol";
import "../../contracts/frontier/libraries/LibFrAggregator.sol";

contract AggregatorTest is FrTradeFixture {
    bytes32 internal constant MODULE = "frontier.aggregator";
    uint256 internal constant SALE = 100_000_000 ether;
    uint256 internal constant MAX_FEE = 100;

    function setUp() public {
        setUpTrade();
        giveSend(owner, 4 * SALE);
        giveEth(alice, 100 ether);
        giveEth(bob, 100 ether);
        giveSend(bob, 2_000_000_000 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function openSale() internal returns (uint256 id) {
        id = curve.curveOpenSale(SALE);
    }

    function buySend(address who, uint256 ethIn) internal returns (uint256 out) {
        vm.prank(who);
        out = agg.aggregatorBuySend(ethIn, 0, MAX_FEE);
    }

    function sellSend(address who, uint256 sendIn) internal returns (uint256 out) {
        vm.prank(who);
        out = agg.aggregatorSellSend(sendIn, 0, MAX_FEE);
    }

    function ammQuote(bool buy, uint256 amount) internal view returns (uint256) {
        if (amount == 0) return 0;
        return amm.ammQuoteExactIn(buy ? ethToSend() : sendToEth(), amount);
    }

    function curveQuote(uint256 id, bool buy, uint256 amount) internal view returns (uint256 out) {
        if (amount == 0) return 0;
        if (buy) (out,,) = curveView.curveQuoteBuy(id, amount);
        else (out,,) = curveView.curveQuoteSell(id, amount);
    }

    /// @dev The route finder keeps nothing: not in its escrow, not on the diamond's own account.
    function assertNothingKept(uint256 selfSend, uint256 selfEth) internal view {
        assertEq(bal(esc(), SEND), 0);
        assertEq(bal(esc(), ETH), 0);
        assertEq(bal(diamond, SEND), selfSend, "diamond account SEND unchanged");
        assertEq(bal(diamond, ETH), selfEth, "diamond account ETH unchanged");
        assertEscrowsBalanced();
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheFeeAndRunsOnce() public {
        AggregatorConfigView memory c = aggView.aggregatorConfig();
        assertEq(c.feeBps, 25);
        assertEq(c.maxFeeBps, 100);
        assertEq(c.ammKeepBps, 9_970);
        assertEq(c.escrow, esc());
        assertEq(c.treasury, treasury);
        AggregatorInit again = new AggregatorInit();
        vm.expectRevert(AggregatorAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(AggregatorInit.initAggregator, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initAggregator();
    }

    // ------------------------------------------------------------------
    // one venue at a time
    // ------------------------------------------------------------------

    function test_NoVenueNoRoute() public {
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(1 ether);
        assertFalse(q.ammOpen);
        assertFalse(q.curveOpen);
        assertEq(uint8(q.route), uint8(AggregatorRoute.None));
        assertEq(q.amountOut, 0);
        vm.prank(alice);
        vm.expectRevert(AggregatorNoRoute.selector);
        agg.aggregatorBuySend(1 ether, 0, MAX_FEE);
        vm.prank(bob);
        vm.expectRevert(AggregatorNoRoute.selector);
        agg.aggregatorSellSend(1_000 ether, 0, MAX_FEE);
    }

    function test_OnlyThePoolFillsWhenThereIsNoSale() public {
        seedPool(132_000_000 ether, 10 ether);
        uint256 s0 = bal(diamond, SEND);
        uint256 e0 = bal(diamond, ETH);
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(1 ether);
        assertTrue(q.ammOpen);
        assertFalse(q.curveOpen);
        assertEq(q.fee, 0.0025 ether);
        assertEq(q.net, 0.9975 ether);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Amm));
        assertEq(q.ammOnlyOut, ammQuote(true, 0.9975 ether));
        assertEq(q.amountOut, q.ammOnlyOut);
        uint256 out = buySend(alice, 1 ether);
        assertEq(out, q.amountOut, "fills exactly what it quoted");
        assertEq(bal(alice, SEND), out);
        assertEq(bal(alice, ETH), 99 ether);
        assertEq(bal(treasury, ETH) - OPENING_FEE, 0.0025 ether, "beside the pool's opening fee");
        assertNothingKept(s0, e0);
        AggregatorConfigView memory c = aggView.aggregatorConfig();
        assertEq(c.swaps, 1);
        assertEq(c.viaAmm, 1);
        assertEq(c.ethIn, 1 ether);
        assertEq(c.sendOut, out);
        assertEq(c.feesEth, 0.0025 ether);
    }

    function test_OnlyTheCurveFillsWhenThereIsNoPool() public {
        uint256 id = openSale();
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(0.2 ether);
        assertFalse(q.ammOpen);
        assertTrue(q.curveOpen);
        assertEq(q.saleId, id);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Curve));
        assertEq(q.amountOut, curveQuote(id, true, q.net));
        uint256 out = buySend(alice, 0.2 ether);
        assertEq(out, q.amountOut);
        assertEq(bal(alice, SEND), out);
        // the curve booked the diamond as its trader and the route finder passed the SEND on
        assertEq(curveView.curvePositionOf(id, diamond).bought, out);
        assertEq(aggView.aggregatorConfig().viaCurve, 1);
        // selling back goes to the curve too (it holds the ETH it raised)
        uint256 back = out / 4;
        AggregatorQuote memory s = aggView.aggregatorQuoteSell(back);
        assertEq(uint8(s.route), uint8(AggregatorRoute.Curve));
        uint256 eth0 = bal(alice, ETH);
        assertEq(sellSend(alice, back), s.amountOut);
        assertEq(bal(alice, ETH) - eth0, s.amountOut);
        assertEq(bal(treasury, SEND), (back * 25) / 10_000);
    }

    // ------------------------------------------------------------------
    // the compass: the better venue wins, or a split beats both
    // ------------------------------------------------------------------

    function test_ASmallBuyGoesWhereSendIsCheapest() public {
        uint256 id = openSale(); // the curve starts near 1.2B SEND per ETH
        seedPool(132_000_000 ether, 10 ether); // the pool sells 13.2M per ETH
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(0.001 ether);
        assertTrue(q.ammOpen && q.curveOpen);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Curve));
        assertGt(q.curveOnlyOut, q.ammOnlyOut);
        assertEq(q.amountOut, curveQuote(id, true, q.net));
        // with the curve paused, the pool takes it
        admin.adminSetPaused("farms.curve", true);
        q = aggView.aggregatorQuoteBuy(0.001 ether);
        assertFalse(q.curveOpen);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Amm));
        assertEq(buySend(alice, 0.001 ether), q.amountOut);
        // with the pool paused too, nothing can fill a buy
        admin.adminSetPaused("farms.amm", true);
        vm.prank(alice);
        vm.expectRevert(AggregatorNoRoute.selector);
        agg.aggregatorBuySend(0.001 ether, 0, MAX_FEE);
    }

    function test_ASplitBeatsEitherVenueAloneAndItsNeighbours() public {
        uint256 id = openSale();
        seedPool(1_000_000_000 ether, 10 ether); // a deep pool at 100M SEND per ETH
        uint256 s0 = bal(diamond, SEND);
        uint256 e0 = bal(diamond, ETH);
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(0.5 ether);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Split));
        assertGt(q.splitAmmIn, 0);
        assertGt(q.splitCurveIn, 0);
        assertEq(q.splitAmmIn + q.splitCurveIn, q.net);
        assertGt(q.splitOut, q.ammOnlyOut);
        assertGt(q.splitOut, q.curveOnlyOut);
        assertEq(q.splitOut, ammQuote(true, q.splitAmmIn) + curveQuote(id, true, q.splitCurveIn));
        // the split sits where moving 1% of the trade either way pays less
        uint256 step = q.net / 100;
        uint256 more = ammQuote(true, q.splitAmmIn + step) + curveQuote(id, true, q.splitCurveIn - step);
        uint256 less = ammQuote(true, q.splitAmmIn - step) + curveQuote(id, true, q.splitCurveIn + step);
        assertGe(q.splitOut, more);
        assertGe(q.splitOut, less);

        uint256 out = buySend(alice, 0.5 ether);
        assertEq(out, q.splitOut);
        assertEq(bal(alice, SEND), out);
        assertEq(bal(alice, ETH), 99.5 ether);
        assertEq(bal(treasury, ETH) - OPENING_FEE, (0.5 ether * 25) / 10_000, "beside the pool's opening fee");
        assertEq(aggView.aggregatorConfig().viaSplit, 1);
        assertNothingKept(s0, e0);
    }

    function test_ASellNeverAsksTheCurveForMoreEthThanItRaised() public {
        uint256 id = openSale();
        vm.prank(alice);
        curve.curveBuy(id, 0.3 ether, 0); // the curve now holds 0.297 ETH
        seedPool(1_000_000_000 ether, 1 ether); // a pool that pays far less ETH per SEND than the curve
        LibSendCurve.Sale memory s = curveView.curveAt(id);
        uint256 cap = (s.ethReserve * s.sendReserve) / s.virtualEth;
        // a small sell: all to the curve
        AggregatorQuote memory q = aggView.aggregatorQuoteSell(cap / 2);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Curve));
        assertGt(q.curveOnlyOut, q.ammOnlyOut);
        // three times what the curve can pay for: the curve takes exactly its cap, the pool the rest
        uint256 big = cap * 3;
        q = aggView.aggregatorQuoteSell(big);
        assertEq(q.curveOnlyOut, 0, "the curve cannot take it alone");
        assertEq(uint8(q.route), uint8(AggregatorRoute.Split));
        assertEq(q.curveIn, cap);
        assertEq(q.ammIn, q.net - cap);
        assertEq(q.amountOut, ammQuote(false, q.ammIn) + curveQuote(id, false, q.curveIn));
        assertGt(q.amountOut, q.ammOnlyOut * 2, "the split more than doubles the pool's offer");
        uint256 s0 = bal(diamond, SEND);
        uint256 e0 = bal(diamond, ETH);
        uint256 eth0 = bal(bob, ETH);
        uint256 out = sellSend(bob, big);
        assertEq(out, q.amountOut);
        assertEq(bal(bob, ETH) - eth0, out);
        assertEq(bal(treasury, SEND), (big * 25) / 10_000);
        assertLe(curveView.curveAt(id).ethReserve, 1e6, "the curve paid out (nearly) all it raised, never more");
        assertNothingKept(s0, e0);
        AggregatorConfigView memory c = aggView.aggregatorConfig();
        assertEq(c.sendIn, big);
        assertEq(c.ethOut, out);
        assertEq(c.feesSend, (big * 25) / 10_000);
        assertEq(c.viaSplit, 1);
    }

    function test_ABuyThatCompletesTheSaleGraduatesItAndTheRouteMovesToThePool() public {
        uint256 id = openSale();
        uint256 s0 = bal(diamond, SEND);
        uint256 e0 = bal(diamond, ETH);
        // 3 ETH is twice what the curve needs to reach its 1.5 ETH target
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(3 ether);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Curve));
        uint256 out = buySend(alice, 3 ether);
        assertEq(out, q.amountOut);
        LibSendCurve.Sale memory s = curveView.curveAt(id);
        assertTrue(s.graduated, "the routed buy graduated the sale into a new pool");
        q = aggView.aggregatorQuoteBuy(0.1 ether);
        assertFalse(q.curveOpen);
        assertTrue(q.ammOpen);
        assertEq(q.ammPoolId, s.poolId);
        assertEq(uint8(q.route), uint8(AggregatorRoute.Amm));
        assertEq(buySend(bob, 0.1 ether), q.amountOut);
        assertNothingKept(s0, e0);
    }

    // ------------------------------------------------------------------
    // protections
    // ------------------------------------------------------------------

    function test_SlippageFeeCeilingAndZeroAreRefused() public {
        seedPool(132_000_000 ether, 10 ether);
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(1 ether);
        vm.startPrank(alice);
        vm.expectRevert(AggregatorZeroAmount.selector);
        agg.aggregatorBuySend(0, 0, MAX_FEE);
        vm.expectRevert(AggregatorZeroAmount.selector);
        agg.aggregatorSellSend(0, 0, MAX_FEE);
        vm.expectRevert(abi.encodeWithSelector(AggregatorFeeAboveMax.selector, 25, 10));
        agg.aggregatorBuySend(1 ether, 0, 10);
        vm.expectRevert(abi.encodeWithSelector(AggregatorSlippage.selector, q.amountOut, q.amountOut + 1));
        agg.aggregatorBuySend(1 ether, q.amountOut + 1, MAX_FEE);
        assertEq(agg.aggregatorBuySend(1 ether, q.amountOut, MAX_FEE), q.amountOut);
        vm.stopPrank();
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, ETH, 0, 0.0025 ether));
        agg.aggregatorBuySend(1 ether, 0, MAX_FEE);
    }

    function test_PauseStopsBothSwaps() public {
        seedPool(132_000_000 ether, 10 ether);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        agg.aggregatorBuySend(1 ether, 0, MAX_FEE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        agg.aggregatorSellSend(1_000 ether, 0, MAX_FEE);
    }

    function test_BuyWrapsTheEthSent() public {
        seedPool(132_000_000 ether, 10 ether);
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        uint256 out = agg.aggregatorBuySend{value: 1 ether}(1 ether, 0, MAX_FEE);
        assertEq(bal(carol, SEND), out);
        assertEq(bal(carol, ETH), 0);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_FeeIsOwnerSetAndCapped() public {
        seedPool(132_000_000 ether, 10 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        agg.aggregatorSetFee(10);
        vm.expectRevert(abi.encodeWithSelector(AggregatorFeeTooHigh.selector, 101, 100));
        agg.aggregatorSetFee(101);
        agg.aggregatorSetFee(100);
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(1 ether);
        assertEq(q.fee, 0.01 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AggregatorFeeAboveMax.selector, 100, 25));
        agg.aggregatorBuySend(1 ether, 0, 25);
        agg.aggregatorSetFee(0);
        buySend(alice, 1 ether);
        assertEq(bal(treasury, ETH), OPENING_FEE, "a zero fee sends nothing (the pool's opening fee aside)");
    }

    function test_SweepReturnsWhateverLandsInTheEscrow() public {
        giveSend(carol, 5 ether);
        vm.prank(carol);
        ledger.transfer(esc(), SEND, 5 ether);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, carol, owner));
        agg.aggregatorSweepStranded(SEND, carol);
        vm.expectRevert(AggregatorZeroAddress.selector);
        agg.aggregatorSweepStranded(SEND, address(0));
        vm.expectRevert(abi.encodeWithSelector(AggregatorNothingToSweep.selector, ETH));
        agg.aggregatorSweepStranded(ETH, carol);
        assertEq(agg.aggregatorSweepStranded(SEND, carol), 5 ether);
        assertEq(bal(carol, SEND), 5 ether);
    }

    /// @dev Whatever the size, the plan is never worse than either venue alone, and fills as quoted.
    function testFuzz_NeverWorseThanEitherVenue(uint256 ethIn, uint256 poolSend) public {
        ethIn = bound(ethIn, 1e12, 5 ether);
        poolSend = bound(poolSend, 10_000_000 ether, 2_000_000_000 ether);
        openSale();
        seedPool(poolSend, 10 ether);
        AggregatorQuote memory q = aggView.aggregatorQuoteBuy(ethIn);
        assertGe(q.amountOut, q.ammOnlyOut);
        assertGe(q.amountOut, q.curveOnlyOut);
        assertEq(q.ammIn + q.curveIn, q.net);
        uint256 out = buySend(alice, ethIn);
        assertEq(out, q.amountOut);
        assertEq(bal(alice, SEND), out);
        assertEq(bal(esc(), ETH) + bal(esc(), SEND), 0);
        assertEscrowsBalanced();
    }
}
