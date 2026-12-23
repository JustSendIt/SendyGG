// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {MockCurveAmmFacet} from "../../contracts/mocks/MockCurveAmmFacet.sol";
import {CurveFacet} from "../../contracts/farms/CurveFacet.sol";
import {CurveViewFacet} from "../../contracts/farms/CurveViewFacet.sol";
import {CurveInit, CurveAlreadyInitialized} from "../../contracts/farms/init/CurveInit.sol";
import "../../contracts/farms/libraries/LibSendCurve.sol";

abstract contract FcCurveBase is FcBase {
    CurveFacet internal c;
    CurveViewFacet internal cv;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant SALE = 100_000_000 ether; // SEND put on sale
    uint256 internal constant RESERVE = 3_690_000 ether; // 3.69%
    uint256 internal constant SUPPLY = SALE - RESERVE;
    uint256 internal constant V = 78_947_368_421_052_631; // 1.5 ETH / 19
    bytes32 internal constant KEY = "farms.curve";

    function setUpCurve() internal {
        cutCurve();
        c = CurveFacet(diamond);
        cv = CurveViewFacet(diamond);
        giveSend(owner, 500_000_000 ether); // the treasury's SEND, held by the owner
        giveEth(alice, 100 ether);
        giveEth(bob, 100 ether);
    }

    function _buy(address who, uint256 id, uint256 ethIn) internal returns (uint256 out) {
        vm.prank(who);
        out = c.curveBuy(id, ethIn, 0);
    }

    /// @dev SEND out for `gross` ETH on a curve holding `e` real ETH and `r` SEND.
    function _out(uint256 gross, uint256 e, uint256 r) internal pure returns (uint256) {
        uint256 net = gross - gross / 100;
        return (r * net) / (V + e + net);
    }
}

contract FcCurveTest is FcCurveBase {
    MockCurveAmmFacet internal amm;

    function setUp() public {
        setUpTc();
        cutCurveAmm();
        amm = MockCurveAmmFacet(diamond);
        setUpCurve();
        admin.adminSetTreasury(treasury);
    }

    function _open() internal returns (uint256 id) {
        id = c.curveOpenSale(SALE);
    }

    // ------------------------------------------------------------------
    // opening and trading
    // ------------------------------------------------------------------

    function test_OwnerOpensASaleOfTreasurySend() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        c.curveOpenSale(SALE);
        vm.expectRevert(CurveEmptySale.selector);
        c.curveOpenSale(0);
        uint256 before = bal(owner, SEND);
        uint256 id = _open();
        assertEq(before - bal(owner, SEND), SALE);
        (address esc,) = cv.curveAccounts();
        assertEq(bal(esc, SEND), SALE);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        assertEq(s.opener, owner);
        assertEq(s.saleSupply, SUPPLY);
        assertEq(s.reserveAmount, RESERVE);
        assertEq(s.sendReserve, SUPPLY);
        assertEq(s.virtualEth, V);
        assertEq(s.graduationEth, 1.5 ether);
        assertEq(s.feeBps, 100);
        assertEq(s.openerFeeShareBps, 5000);
        assertEq(s.treasuryFeeShareBps, 5000);
        assertEq(s.reserveRecipient, address(0));
        assertEq(cv.curveCount(), 1);
        assertEq(cv.curveIdsOf(owner)[0], id);
        assertEq(cv.curveFees().escrowSend, SALE);
        assertEq(cv.curveSpotPrice(id), (V * 1e18) / SUPPLY);
    }

    function test_BuyFollowsTheCurveAndSplitsTheFee() public {
        uint256 id = _open();
        (uint256 quoted, uint256 qfee, bool grad) = cv.curveQuoteBuy(id, 0.1 ether);
        uint256 expected = _out(0.1 ether, 0, SUPPLY);
        assertEq(quoted, expected);
        assertEq(qfee, 0.001 ether);
        assertFalse(grad);
        uint256 out = _buy(alice, id, 0.1 ether);
        assertEq(out, expected);
        assertEq(bal(alice, SEND), expected);
        assertEq(bal(alice, ETH), 99.9 ether);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        assertEq(s.ethReserve, 0.099 ether);
        assertEq(s.sendReserve, SUPPLY - expected);
        assertEq(s.openerFees, 0.0005 ether, "half the fee to the opener");
        CurveViewFacet.CurveFees memory f = cv.curveFees();
        assertEq(f.treasuryFees, 0.0005 ether, "half to the treasury");
        assertEq(f.protocolFees, 0, "no remainder on an even fee");
        assertEq(f.escrowEth, 0.1 ether);
        LibSendCurve.Position memory pos = cv.curvePositionOf(id, alice);
        assertEq(pos.bought, expected);
        assertEq(pos.ethSpent, 0.1 ether);
        assertEq(cv.curveIdsTradedBy(alice)[0], id);
        // a second buy prices higher
        uint256 out2 = _buy(bob, id, 0.1 ether);
        assertEq(out2, _out(0.1 ether, 0.099 ether, SUPPLY - expected));
        assertLt(out2, out);
    }

    function test_BuyWrapsSentEth() public {
        uint256 id = _open();
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        c.curveBuy{value: 1 ether}(id, 1 ether, 0);
        assertEq(bal(alice, ETH), 100 ether, "the sent ETH was credited, then spent");
    }

    function test_SellBackPaysFromTheRaisedEth() public {
        uint256 id = _open();
        uint256 out = _buy(alice, id, 1 ether);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        uint256 half = out / 2;
        uint256 gross = ((V + s.ethReserve) * half) / (s.sendReserve + half);
        uint256 fee = (gross * 100) / 10_000;
        (uint256 qOut, uint256 qFee, bool ok) = cv.curveQuoteSell(id, half);
        assertEq(qOut, gross - fee);
        assertEq(qFee, fee);
        assertTrue(ok);
        uint256 ethBefore = bal(alice, ETH);
        vm.prank(alice);
        uint256 ethOut = c.curveSell(id, half, gross - fee);
        assertEq(ethOut, gross - fee);
        assertEq(bal(alice, ETH) - ethBefore, gross - fee);
        assertEq(bal(alice, SEND), out - half);
        LibSendCurve.Sale memory s2 = cv.curveAt(id);
        assertEq(s2.ethReserve, s.ethReserve - gross);
        assertEq(s2.sendReserve, s.sendReserve + half);
        assertEq(cv.curvePositionOf(id, alice).sold, half);
        assertEq(cv.curvePositionOf(id, alice).ethReceived, gross - fee);
    }

    function test_TheCurveBuysBackNoMoreThanItSold() public {
        uint256 id = _open();
        uint256 out = _buy(alice, id, 0.5 ether);
        giveSend(bob, out * 2); // SEND from elsewhere
        vm.prank(bob);
        (,, bool ok) = cv.curveQuoteSell(id, out * 2);
        assertFalse(ok);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        uint256 gross = ((V + s.ethReserve) * (out * 2)) / (s.sendReserve + out * 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CurveInsufficientEth.selector, gross, s.ethReserve));
        c.curveSell(id, out * 2, 0);
    }

    function test_TradeGuards() public {
        uint256 id = _open();
        vm.startPrank(alice);
        vm.expectRevert(CurveZeroTrade.selector);
        c.curveBuy(id, 0, 0);
        uint256 expected = _out(0.1 ether, 0, SUPPLY);
        vm.expectRevert(abi.encodeWithSelector(CurveSlippage.selector, expected, expected + 1));
        c.curveBuy(id, 0.1 ether, expected + 1);
        c.curveBuy(id, 0.1 ether, expected);
        vm.expectRevert(CurveZeroTrade.selector);
        c.curveSell(id, 0, 0);
        vm.expectRevert(CurveZeroTrade.selector);
        c.curveSell(id, 1, 0); // prices to 0 ETH
        (uint256 q,,) = cv.curveQuoteSell(id, 1000 ether);
        vm.expectRevert(abi.encodeWithSelector(CurveSlippage.selector, q, q + 1));
        c.curveSell(id, 1000 ether, q + 1);
        vm.expectRevert(abi.encodeWithSelector(CurveUnknownSale.selector, 5));
        c.curveBuy(5, 1 ether, 0);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // graduation
    // ------------------------------------------------------------------

    function test_GraduatesIntoAFreshPool() public {
        uint256 id = _open();
        uint256 out = _buy(alice, id, 2 ether); // 1.98 ETH net >= 1.5: graduates
        LibSendCurve.Sale memory s = cv.curveAt(id);
        assertTrue(s.graduated);
        assertEq(s.graduatedAt, START);
        assertEq(s.ethToPool, 1.98 ether);
        assertEq(s.sendToPool, SUPPLY - out);
        assertEq(s.leftoverEth, 0);
        assertEq(s.leftoverSend, 0);
        uint256 poolId = amm.ammPoolOf(SEND, ETH);
        assertEq(s.poolId, poolId);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId);
        assertEq(r0 + r1, 1.98 ether + SUPPLY - out); // ETH (id 1) and SEND (id 2)
        (address esc, address dead) = cv.curveAccounts();
        uint256 lp = amm.ammLpTokenId(poolId);
        assertEq(bal(dead, lp), s.lpBurned, "all LP burned to the dead escrow");
        assertGt(s.lpBurned, 0);
        assertEq(bal(diamond, lp), 0);
        assertEq(bal(treasury, SEND), RESERVE, "the reserve goes to the treasury, not an EOA");
        assertEq(bal(esc, SEND), 0);
        assertEq(bal(esc, ETH), 0.02 ether, "only fees are left");
        assertEq(cv.curveFees().escrowSend, 0);
        assertEq(bal(diamond, SEND), 0);
        assertEq(bal(diamond, ETH), 0);
        CurveViewFacet.CurveProgress memory p = cv.curveProgress(id);
        assertTrue(p.graduated);
        assertEq(p.progressBps, 10_000);
        assertEq(cv.curveSpotPrice(id), 0);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CurveAlreadyGraduated.selector, id));
        c.curveBuy(id, 1 ether, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CurveAlreadyGraduated.selector, id));
        c.curveSell(id, 1 ether, 0);
        vm.expectRevert(abi.encodeWithSelector(CurveAlreadyGraduated.selector, id));
        c.curveFinalizeGraduation(id);
    }

    /// @dev R3 review: a live pool (one that already has LP) is only joined
    ///      at a TWAP-checked ratio, and this suite has no TWAP module, so the
    ///      completing buy defers. The real-AMM path, ratio and leftover are in
    ///      CurveGraduation.t.sol (`test_GraduatesIntoALivePoolAtItsTwapCheckedRatio`).
    function test_GraduationIntoALivePoolWaitsForItsTwap() public {
        // a player already seeded SEND/ETH at 1,000,000 SEND per ETH
        giveSend(bob, 10_000_000 ether);
        vm.prank(bob);
        amm.ammAddLiquidity(SEND, ETH, 10_000_000 ether, 10 ether, 0, 0, bob, type(uint256).max);
        uint256 id = _open();
        _buy(alice, id, 2 ether);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        assertFalse(s.graduated);
        assertTrue(cv.curveProgress(id).deferred);
        CurveGraduationView memory g = cv.curveGraduationStatus(id);
        assertEq(uint8(g.status), uint8(CurveGraduationStatus.NoTwap));
        assertEq(g.twapStatus, type(uint8).max, "no TWAP module in this diamond");
        assertTrue(g.complete);
        assertFalse(g.pristine);
        assertEq(g.spotEthPerSend, 1e12, "10 ETH / 10,000,000 SEND per 1e18 SEND");
        vm.expectRevert(abi.encodeWithSelector(CurveGraduationBlocked.selector, id));
        c.curveFinalizeGraduation(id);
    }

    function test_GraduationDefersWhileTheAmmRefuses() public {
        uint256 id = _open();
        amm.mockCurveAmmSetRefuse(true);
        vm.expectRevert(abi.encodeWithSelector(CurveNotComplete.selector, id));
        c.curveFinalizeGraduation(id);
        uint256 out = _buy(alice, id, 2 ether);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        assertFalse(s.graduated);
        assertTrue(cv.curveProgress(id).deferred);
        (address esc,) = cv.curveAccounts();
        assertEq(bal(esc, ETH), 2 ether, "nothing left the escrow");
        assertEq(bal(diamond, ETH), 0);
        // buys stop, sells stay open
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(CurveComplete.selector, id));
        c.curveBuy(id, 0.1 ether, 0);
        vm.prank(alice);
        c.curveSell(id, out / 100, 0);
        assertGe(cv.curveAt(id).ethReserve, 1.5 ether);
        vm.expectRevert(abi.encodeWithSelector(CurveGraduationBlocked.selector, id));
        c.curveFinalizeGraduation(id);
        amm.mockCurveAmmSetRefuse(false);
        vm.prank(bob);
        c.curveFinalizeGraduation(id); // anyone
        assertTrue(cv.curveAt(id).graduated);
        assertEq(bal(treasury, SEND), RESERVE);
    }

    // ------------------------------------------------------------------
    // fees
    // ------------------------------------------------------------------

    function test_OpenerClaimsItsShare() public {
        uint256 id = _open();
        _buy(alice, id, 1 ether); // fee 0.01 ETH
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CurveNotOpener.selector, alice));
        c.curveClaimOpenerFees(id);
        uint256 before = bal(owner, ETH);
        assertEq(c.curveClaimOpenerFees(id), 0.005 ether); // half the 0.01 ETH fee
        assertEq(bal(owner, ETH) - before, 0.005 ether);
        vm.expectRevert(CurveNothingToClaim.selector);
        c.curveClaimOpenerFees(id);
    }

    /// @dev Regression, creator rights were not transferable: the fee
    ///      stream can now be handed on.
    function test_OpenerRightIsTransferable() public {
        uint256 id = _open();
        _buy(alice, id, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CurveNotOpener.selector, alice));
        c.curveTransferOpener(id, alice);
        vm.expectRevert(CurveZeroAddress.selector);
        c.curveTransferOpener(id, address(0));
        c.curveTransferOpener(id, bob);
        assertEq(cv.curveAt(id).opener, bob);
        assertEq(cv.curveIdsOf(bob)[0], id);
        vm.expectRevert(abi.encodeWithSelector(CurveNotOpener.selector, owner));
        c.curveClaimOpenerFees(id);
        vm.prank(bob);
        c.curveClaimOpenerFees(id);
        assertEq(bal(bob, ETH), 100.005 ether);
    }

    function test_VenueFeesGoToTheTreasury() public {
        vm.expectRevert(CurveNothingToClaim.selector);
        c.curveSweepVenueFees();
        uint256 id = _open();
        _buy(alice, id, 1 ether);
        vm.prank(bob); // anyone may sweep
        assertEq(c.curveSweepVenueFees(), 0.005 ether);
        assertEq(bal(treasury, ETH), 0.005 ether);
        assertEq(cv.curveFees().protocolFees, 0);
        assertEq(cv.curveFees().escrowEth, 0.99 ether + 0.005 ether);
    }

    /// @dev With no treasury set, the treasury is the owner, who opened the
    ///      sale: the opener's and the venue's shares meet in one account.
    function test_OpenerAndVenueCoincideByDefault() public {
        admin.adminSetTreasury(address(0));
        uint256 id = _open();
        _buy(alice, id, 1 ether);
        uint256 before = bal(owner, ETH);
        c.curveClaimOpenerFees(id);
        c.curveSweepVenueFees();
        assertEq(bal(owner, ETH) - before, 0.01 ether, "the whole 1% fee");
    }

    /// @dev The default split: whatever the fee, the opener and the treasury
    ///      each end up with half (an odd wei of rounding reaches the treasury
    ///      through the protocol remainder), over buys and sells alike.
    function test_DefaultFeeSplitIsHalfOpenerHalfTreasury() public {
        uint256 id = _open();
        _buy(alice, id, 0.1 ether);
        _buy(bob, id, 0.0123456789 ether + 1); // an odd fee in wei
        uint256 sellAmount = bal(alice, SEND) / 3;
        vm.prank(alice);
        c.curveSell(id, sellAmount, 0);

        uint256 openerFees = cv.curveAt(id).openerFees;
        CurveViewFacet.CurveFees memory f = cv.curveFees();
        uint256 venue = f.treasuryFees + f.protocolFees;
        assertGt(openerFees, 0);
        assertLe(f.protocolFees, 2, "only rounding dust is left over");
        assertApproxEqAbs(openerFees, venue, 2, "half and half");

        uint256 ownerEth = bal(owner, ETH);
        assertEq(c.curveClaimOpenerFees(id), openerFees);
        assertEq(bal(owner, ETH) - ownerEth, openerFees, "the opener's half");
        assertEq(c.curveSweepVenueFees(), venue);
        assertEq(bal(treasury, ETH), venue, "the treasury's half");
    }

    // ------------------------------------------------------------------
    // config, pause, init, views
    // ------------------------------------------------------------------

    function _cfg() internal pure returns (LibSendCurve.SaleConfig memory) {
        return LibSendCurve.SaleConfig(
            uint128(V), 1.5 ether, 100, LibSendCurve.DEFAULT_OPENER_SHARE_BPS, LibSendCurve.DEFAULT_TREASURY_SHARE_BPS, 369, address(0)
        );
    }

    function test_SetConfigBounds() public {
        LibSendCurve.SaleConfig memory x = _cfg();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        c.curveSetConfig(x);
        x.virtualEth = 0.005 ether - 1;
        vm.expectRevert(CurveConfigOutOfBounds.selector);
        c.curveSetConfig(x);
        x = _cfg();
        x.graduationEth = 0.1 ether - 1;
        x.virtualEth = 0.005 ether;
        vm.expectRevert(CurveConfigOutOfBounds.selector);
        c.curveSetConfig(x);
        x = _cfg();
        x.graduationEth = 100 ether + 1; // R3 review: bounded above too
        vm.expectRevert(CurveConfigOutOfBounds.selector);
        c.curveSetConfig(x);
        x = _cfg();
        x.virtualEth = 83_333_333_333_333_333; // 1.5 ETH / 18: lists below 95% of the curve price
        vm.expectRevert(CurveConfigOutOfBounds.selector);
        c.curveSetConfig(x);
        x = _cfg();
        x.feeBps = 301;
        vm.expectRevert(CurveConfigOutOfBounds.selector);
        c.curveSetConfig(x);
        x = _cfg();
        x.openerFeeShareBps = 7501;
        vm.expectRevert(CurveFeeSharesExceedFee.selector);
        c.curveSetConfig(x);
        x = _cfg();
        x.reserveBps = 1001;
        vm.expectRevert(CurveConfigOutOfBounds.selector);
        c.curveSetConfig(x);

        uint256 old = _open();
        x = _cfg();
        x.feeBps = 300;
        x.reserveBps = 0;
        x.reserveRecipient = bob;
        c.curveSetConfig(x);
        uint256 fresh = _open();
        assertEq(cv.curveAt(old).feeBps, 100, "open sales keep their snapshot");
        assertEq(cv.curveAt(fresh).feeBps, 300);
        assertEq(cv.curveAt(fresh).reserveAmount, 0);
        assertEq(cv.curveConfig().reserveRecipient, bob);
    }

    function test_PauseBlocksOpeningAndBuyingOnly() public {
        uint256 id = _open();
        uint256 out = _buy(alice, id, 1 ether);
        admin.adminSetPaused(KEY, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        c.curveOpenSale(SALE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        c.curveBuy(id, 1 ether, 0);
        vm.prank(alice);
        c.curveSell(id, out / 2, 0);
        c.curveClaimOpenerFees(id);
        c.curveSweepVenueFees();
    }

    function test_InitRunsOnceWithTheRobinhoodConfig() public {
        CurveInit again = new CurveInit();
        vm.expectRevert(CurveAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(CurveInit.initCurve, ()));
        LibSendCurve.SaleConfig memory x = cv.curveConfig();
        assertEq(x.virtualEth, V);
        assertEq(x.graduationEth, 1.5 ether);
        assertEq(x.feeBps, 100);
        assertEq(x.openerFeeShareBps, 5000);
        assertEq(x.treasuryFeeShareBps, 5000);
        assertEq(x.reserveBps, 369);
        assertEq(x.reserveRecipient, address(0));
        CurveViewFacet.CurveLimits memory l = cv.curveLimits();
        assertEq(l.maxFeeBps, 300);
        assertEq(l.maxReserveBps, 1000);
        assertEq(l.priceContinuityBandBps, 500);
        assertEq(l.minVirtualEth, 0.005 ether);
        assertEq(l.minGraduationEth, 0.1 ether);
        assertEq(l.maxGraduationEth, 100 ether);
        assertEq(l.graduationSpotBandBps, 100);
    }

    function test_ProgressAndQuoteSeeGraduation() public {
        uint256 id = _open();
        _buy(alice, id, 0.75 ether);
        CurveViewFacet.CurveProgress memory p = cv.curveProgress(id);
        assertEq(p.ethReserve, 0.7425 ether);
        assertEq(p.progressBps, 4950);
        assertFalse(p.complete);
        (,, bool grad) = cv.curveQuoteBuy(id, 0.77 ether);
        assertTrue(grad);
        (,, grad) = cv.curveQuoteBuy(id, 0.76 ether);
        assertFalse(grad);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Buying then selling everything back never profits, the curve's
    ///      ETH always covers the SEND it sold, and k never shrinks.
    function testFuzz_RoundTripNeverProfits(uint96 ethIn, uint96 other) public {
        uint256 id = _open();
        uint256 a = bound(ethIn, 1e9, 1.49 ether);
        uint256 o = bound(other, 0, 1.4 ether);
        if (o > 1e9) _buy(bob, id, o);
        uint256 k0;
        {
            LibSendCurve.Sale memory s0 = cv.curveAt(id);
            if (s0.graduated) return;
            k0 = (V + s0.ethReserve) * s0.sendReserve;
        }
        if (cv.curveAt(id).ethReserve + a >= 1.5 ether) return; // stay below graduation
        uint256 out = _buy(alice, id, a);
        LibSendCurve.Sale memory s = cv.curveAt(id);
        assertGe((V + s.ethReserve) * s.sendReserve, k0);
        (uint256 q,, bool ok) = cv.curveQuoteSell(id, out);
        assertTrue(ok);
        if (q == 0) return;
        vm.prank(alice);
        uint256 back = c.curveSell(id, out, 0);
        assertLe(back, a);
        LibSendCurve.Sale memory s2 = cv.curveAt(id);
        assertGe((V + s2.ethReserve) * s2.sendReserve, k0);
        CurveViewFacet.CurveFees memory f = cv.curveFees();
        (address esc,) = cv.curveAccounts();
        assertEq(bal(esc, ETH), f.escrowEth);
        assertEq(bal(esc, SEND), f.escrowSend);
        assertEq(f.escrowEth, s2.ethReserve + s2.openerFees + f.treasuryFees + f.protocolFees);
    }
}

/// @dev Without an AMM in the diamond, a completing buy defers graduation.
contract FcCurveNoAmmTest is FcCurveBase {
    function setUp() public {
        setUpTc();
        setUpCurve();
    }

    function test_GraduationDefersWithoutAnAmm() public {
        uint256 id = c.curveOpenSale(SALE);
        vm.recordLogs();
        _buy(alice, id, 2 ether);
        assertFalse(cv.curveAt(id).graduated);
        assertTrue(cv.curveProgress(id).deferred);
        assertEq(uint8(cv.curveGraduationStatus(id).status), uint8(CurveGraduationStatus.AmmUnavailable));
        vm.expectRevert(abi.encodeWithSelector(CurveGraduationBlocked.selector, id));
        c.curveFinalizeGraduation(id);
    }
}
