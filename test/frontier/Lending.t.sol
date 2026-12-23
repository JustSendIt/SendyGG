// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {F2Fixture, MockLendingMarketFacet} from "./F2Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {SequencerFacet} from "../../contracts/frontier/SequencerFacet.sol";
import {LendingFacet} from "../../contracts/frontier/LendingFacet.sol";
import {LendingLiquidateFacet} from "../../contracts/frontier/LendingLiquidateFacet.sol";
import {LendingAdminFacet} from "../../contracts/frontier/LendingAdminFacet.sol";
import {LendingViewFacet} from "../../contracts/frontier/LendingViewFacet.sol";
import {LendingInit} from "../../contracts/frontier/init/LendingInit.sol";
import "../../contracts/frontier/libraries/LibFrLending.sol";

contract LendingTest is F2Fixture {
    LendingFacet internal lend;
    LendingLiquidateFacet internal liq;
    LendingAdminFacet internal board;
    LendingViewFacet internal views;
    MockLendingMarketFacet internal market;
    bytes32 internal constant MODULE = "frontier.lending";
    uint256 internal constant RAY = 1e27;
    uint256 internal constant MAX = type(uint256).max;

    /// @dev 0.1 ETH per 1,000,000 SEND: 10,000,000 SEND per ETH.
    uint256 internal constant P0 = 1e17;
    /// @dev 1,000,000,000 SEND: 100 ETH at P0.
    uint256 internal constant COLL = 1e27;

    function setUp() public {
        vm.warp(T0);
        setUpSend();
        cutMockMarket();
        cutLending();
        lend = LendingFacet(diamond);
        liq = LendingLiquidateFacet(diamond);
        board = LendingAdminFacet(diamond);
        views = LendingViewFacet(diamond);
        market = MockLendingMarketFacet(diamond);
        price(P0, P0);
        giveEth(alice, 1_000 ether);
        giveEth(rugger, 1_000 ether);
        giveSend(bob, 2e27);
        giveSend(carol, 2e27);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    /// @dev Sets the 30-minute average and the pool's spot (wei of ETH per 1e24 SEND).
    function price(uint256 twap, uint256 spot) internal {
        market.mockMarketSet(1, twap, 0, 1e27, (spot * 1e27) / 1e24, false);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.lending");
    }

    function supply(address who, uint256 asset, uint256 amount) internal returns (uint256 shares) {
        vm.prank(who);
        shares = lend.lendingSupply(asset, amount);
    }

    function post(address who, uint256 asset, uint256 amount) internal {
        vm.prank(who);
        lend.lendingDepositCollateral(asset, amount);
    }

    function borrow(address who, uint256 asset, uint256 amount) internal returns (uint256) {
        vm.prank(who);
        return lend.lendingBorrow(asset, amount);
    }

    /// @dev alice lends 100 ETH; bob posts 1,000,000,000 SEND (100 ETH) and borrows `amount` ETH.
    function ethLoan(uint256 amount) internal {
        supply(alice, ETH, 100 ether);
        post(bob, ETH, COLL);
        borrow(bob, ETH, amount);
    }

    function debt(uint256 asset, address who) internal view returns (uint256) {
        return views.lendingPosition(asset, who).debt;
    }

    /// @dev The escrow holds exactly what the books say, for both currencies.
    function assertBooks() internal view {
        assertEq(bal(esc(), ETH), views.lendingHeld(ETH), "escrow ETH == ETH cash + SEND pool collateral");
        assertEq(bal(esc(), SEND), views.lendingHeld(SEND), "escrow SEND == SEND cash + ETH pool collateral");
        for (uint256 a = 1; a <= 2; ++a) {
            LendingPoolView memory p = views.lendingPool(a);
            assertEq(p.totalAssets + p.reserves, p.cash + p.totalDebt, "lenders + reserves == cash + debt");
        }
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitOpensBothPools() public view {
        LendingPoolView memory e = views.lendingPool(ETH);
        assertEq(e.asset, ETH);
        assertEq(e.collateralAsset, SEND);
        assertEq(e.borrowIndex, RAY);
        assertEq(e.ltvBps, 5_000);
        assertEq(e.liqThresholdBps, 6_500);
        assertEq(e.liqBonusBps, 1_000);
        assertEq(e.baseAprBps, 200);
        assertEq(e.slopeAprBps, 2_000);
        assertEq(e.reserveFactorBps, 500);
        assertEq(e.supplyCap, 100 ether);
        assertEq(e.borrowCap, 100 ether);
        assertEq(e.minAmount, 0.001 ether);
        assertEq(e.lastAccrual, T0);
        assertEq(e.borrowAprBps, 200);
        assertEq(e.utilizationBps, 0);
        LendingPoolView memory s = views.lendingPool(SEND);
        assertEq(s.collateralAsset, ETH);
        assertEq(s.ltvBps, 7_000);
        assertEq(s.liqThresholdBps, 8_000);
        assertEq(s.liqBonusBps, 500);
        assertEq(s.supplyCap, 1_000_000_000 ether);
        assertEq(s.minAmount, 10_000 ether);
        LendingConfigView memory c = views.lendingConfig();
        assertEq(c.priceUnit, 1e24);
        assertEq(c.twapPeriod, 30 minutes);
        assertEq(c.maxLtvBps, 8_000);
        assertEq(c.maxLiqThresholdBps, 9_000);
        assertEq(c.minLiqBonusBps, 100);
        assertEq(c.maxLiqBonusBps, 1_500);
        assertEq(c.maxAprBps, 50_000);
        assertEq(c.maxReserveFactorBps, 1_000);
        assertEq(c.closeFactorBps, 5_000);
        assertEq(c.fullCloseHealth, 0.95e18);
        assertEq(c.capCeilingSend, 10_000_000_000 ether);
        assertEq(c.escrow, esc());
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        LendingInit again = new LendingInit();
        vm.expectRevert(LendingAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(LendingInit.initLending, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initLending();
    }

    function test_OnlyEthAndSendPools() public {
        vm.expectRevert(abi.encodeWithSelector(LendingUnknownPool.selector, 3));
        views.lendingPool(3);
        vm.expectRevert(abi.encodeWithSelector(LendingUnknownPool.selector, 0));
        supply(alice, 0, 1 ether);
    }

    // ------------------------------------------------------------------
    // lenders
    // ------------------------------------------------------------------

    function test_SupplyAndWithdraw() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingSupplied(ETH, alice, 10 ether, 10 ether);
        assertEq(supply(alice, ETH, 10 ether), 10 ether, "the first supply is one share per wei");
        (uint256 shares, uint256 assets) = views.lendingSupplyOf(ETH, alice);
        assertEq(shares, 10 ether);
        assertEq(assets, 10 ether);
        assertEq(bal(alice, ETH), 990 ether);
        assertEq(views.lendingPool(ETH).cash, 10 ether);
        assertBooks();
        vm.prank(alice);
        (uint256 out, uint256 burned) = lend.lendingWithdraw(ETH, 4 ether);
        assertEq(out, 4 ether);
        assertEq(burned, 4 ether);
        vm.prank(alice);
        (out, burned) = lend.lendingWithdraw(ETH, MAX);
        assertEq(out, 6 ether);
        assertEq(burned, 6 ether);
        assertEq(bal(alice, ETH), 1_000 ether);
        assertEq(views.lendingPool(ETH).totalShares, 0);
        assertBooks();
    }

    function test_SupplyEthAsMsgValue() public {
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        lend.lendingSupply{value: 1 ether}(ETH, 1 ether);
        (uint256 shares,) = views.lendingSupplyOf(ETH, carol);
        assertEq(shares, 1 ether);
        assertEq(bal(carol, ETH), 0);
        assertBooks();
    }

    function test_SupplyRefusals() public {
        vm.expectRevert(abi.encodeWithSelector(LendingBelowMinimum.selector, 0.001 ether - 1, 0.001 ether));
        supply(alice, ETH, 0.001 ether - 1);
        vm.expectRevert(abi.encodeWithSelector(LendingBelowMinimum.selector, 9_999 ether, 10_000 ether));
        supply(carol, SEND, 9_999 ether);
        supply(alice, ETH, 100 ether);
        vm.expectRevert(abi.encodeWithSelector(LendingSupplyCapExceeded.selector, 100.001 ether, 100 ether));
        supply(alice, ETH, 0.001 ether);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        supply(carol, SEND, 10_000 ether);
    }

    function test_WithdrawRefusals() public {
        ethLoan(50 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendingInsufficientLiquidity.selector, 50 ether, 60 ether));
        lend.lendingWithdraw(ETH, 60 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LendingInsufficientShares.selector, 100 ether, 101 ether));
        lend.lendingWithdraw(ETH, 101 ether);
        vm.prank(carol);
        vm.expectRevert(LendingZeroAmount.selector);
        lend.lendingWithdraw(ETH, MAX);
        vm.prank(alice);
        vm.expectRevert(LendingZeroAmount.selector);
        lend.lendingWithdraw(ETH, 0);
    }

    function test_LaterSupplierPaysTheGrownSharePrice() public {
        ethLoan(50 ether);
        board.lendingSetCaps(ETH, 1_000 ether, 1_000 ether);
        vm.warp(T0 + 365 days);
        // the pool now owns 105.7 ETH for 100 shares
        uint256 shares = supply(rugger, ETH, 10.57 ether);
        assertEq(shares, (10.57 ether * 100 ether) / 105.7 ether);
        assertEq(shares, 10 ether);
        (, uint256 assets) = views.lendingSupplyOf(ETH, rugger);
        assertEq(assets, 10.57 ether);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // borrowing
    // ------------------------------------------------------------------

    function test_BorrowUpToTheLtvExactly() public {
        supply(alice, ETH, 100 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingCollateralDeposited(ETH, bob, COLL);
        post(bob, ETH, COLL);
        LendingPositionView memory v = views.lendingPosition(ETH, bob);
        assertEq(v.collateralValue, 100 ether);
        assertEq(v.maxBorrow, 50 ether - 4, "half the collateral's value, less the rounding margin");
        assertEq(v.healthFactor, MAX);
        assertEq(v.maxWithdraw, COLL);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingExceedsLtv.selector, 50.001 ether, 50 ether));
        lend.lendingBorrow(ETH, 50.001 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingBorrowed(ETH, bob, 50 ether, 50 ether);
        assertEq(borrow(bob, ETH, 50 ether), 50 ether, "exactly at the LTV is allowed");
        assertEq(bal(bob, ETH), 50 ether);
        v = views.lendingPosition(ETH, bob);
        assertEq(v.debt, 50 ether);
        assertEq(v.debtValue, 50 ether);
        assertEq(v.healthFactor, 1.3e18, "100 ETH x 65% / 50 ETH");
        assertFalse(v.liquidatable);
        assertEq(v.maxBorrow, 0);
        assertEq(v.maxWithdraw, 0);
        assertEq(views.lendingBorrowers(ETH)[0], bob);
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.cash, 50 ether);
        assertEq(p.totalDebt, 50 ether);
        assertEq(p.utilizationBps, 5_000);
        assertEq(p.borrowAprBps, 1_200, "2% + 20% x 50%");
        assertEq(p.supplyAprBps, 570, "12% x 50% x 95%");
        assertBooks();
    }

    function test_BorrowingIsJudgedAtTheWorsePriceForTheBorrower() public {
        // ETH pool: SEND collateral counts at the lower of TWAP and spot
        supply(alice, ETH, 100 ether);
        post(bob, ETH, COLL);
        price(P0, 0.8e17);
        assertEq(views.lendingPosition(ETH, bob).borrowPrice, 0.8e17);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingExceedsLtv.selector, 40.001 ether, 40 ether));
        lend.lendingBorrow(ETH, 40.001 ether);
        borrow(bob, ETH, 40 ether);
        // but it is judged healthy at the TWAP, which liquidations use
        assertEq(views.lendingPosition(ETH, bob).healthFactor, 1.625e18);

        // SEND pool: SEND debt counts at the higher of the two
        supply(carol, SEND, 1e27);
        giveEth(bob, 10 ether);
        post(bob, SEND, 10 ether);
        price(P0, 1.25e17);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingExceedsLtv.selector, 7.00125 ether, 7 ether));
        lend.lendingBorrow(SEND, 5.6e25 + 10_000 ether);
        borrow(bob, SEND, 5.6e25);
        assertEq(views.lendingPosition(SEND, bob).debtValue, 5.6 ether, "at the TWAP");
        assertBooks();
    }

    function test_BorrowRefusals() public {
        supply(alice, ETH, 1 ether);
        post(bob, ETH, COLL);
        vm.expectRevert(abi.encodeWithSelector(LendingBelowMinimum.selector, 0.0009 ether, 0.001 ether));
        borrow(bob, ETH, 0.0009 ether);
        vm.expectRevert(abi.encodeWithSelector(LendingInsufficientLiquidity.selector, 1 ether, 2 ether));
        borrow(bob, ETH, 2 ether);
        board.lendingSetCaps(ETH, 100 ether, 0.5 ether);
        vm.expectRevert(abi.encodeWithSelector(LendingBorrowCapExceeded.selector, 0.6 ether, 0.5 ether));
        borrow(bob, ETH, 0.6 ether);
        board.lendingSetCaps(ETH, 100 ether, 100 ether);
        // no price, no loan
        market.mockMarketSet(1, P0, 8, 1e27, 1e20, false);
        vm.expectRevert(abi.encodeWithSelector(LendingOracleUnavailable.selector, 8));
        borrow(bob, ETH, 0.5 ether);
        market.mockMarketSet(0, P0, 0, 1e27, 1e20, false);
        vm.expectRevert(abi.encodeWithSelector(LendingOracleUnavailable.selector, 253));
        borrow(bob, ETH, 0.5 ether);
        LendingPriceView memory pv = views.lendingPrice();
        assertFalse(pv.ok);
        assertEq(pv.twapStatus, 253);
        assertFalse(views.lendingPosition(ETH, bob).priceOk);
        price(P0, P0);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        borrow(bob, ETH, 0.5 ether);
        admin.adminSetPaused(MODULE, false);
        // no collateral at all
        vm.expectRevert(abi.encodeWithSelector(LendingExceedsLtv.selector, 0.5 ether, 0));
        borrow(carol, ETH, 0.5 ether);
    }

    function test_NoMarketOrOracleModuleMeansNoPrice() public {
        // a diamond whose credit union has no market and no oracle to ask
        setUpSend();
        cutLending();
        LendingPriceView memory pv = LendingViewFacet(diamond).lendingPrice();
        assertFalse(pv.ok);
        assertEq(pv.twapStatus, 254);
        LendingGateView memory g = LendingViewFacet(diamond).lendingSequencerGate();
        assertFalse(g.installed);
        assertTrue(g.ok);
    }

    function test_WithdrawCollateralKeepsTheLtv() public {
        ethLoan(25 ether);
        LendingPositionView memory v = views.lendingPosition(ETH, bob);
        assertEq(v.maxWithdraw, COLL / 2, "25 ETH of debt needs 50 ETH of SEND at 50%");
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingExceedsLtv.selector, 25 ether, 25 ether - 1));
        lend.lendingWithdrawCollateral(ETH, COLL / 2 + 1e7);
        vm.prank(bob);
        assertEq(lend.lendingWithdrawCollateral(ETH, COLL / 2), COLL / 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingInsufficientCollateral.selector, COLL / 2, COLL));
        lend.lendingWithdrawCollateral(ETH, COLL);
        vm.prank(bob);
        vm.expectRevert(LendingZeroAmount.selector);
        lend.lendingWithdrawCollateral(ETH, 0);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        lend.lendingWithdrawCollateral(ETH, 1);
        admin.adminSetPaused(MODULE, false);
        // repaid, every last wei can come out
        vm.prank(bob);
        lend.lendingRepay(ETH, bob, MAX);
        vm.prank(bob);
        assertEq(lend.lendingWithdrawCollateral(ETH, MAX), COLL / 2);
        assertEq(views.lendingBorrowers(ETH).length, 0, "an empty position leaves the list");
        assertEq(bal(bob, SEND), 2e27);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // interest
    // ------------------------------------------------------------------

    function test_InterestAccruesAtTheUtilizationRate() public {
        ethLoan(50 ether);
        vm.warp(T0 + 365 days);
        // views see it before anyone writes
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.borrowIndex, 1.12e27, "12% for a year");
        assertEq(p.totalDebt, 56 ether);
        assertEq(p.reserves, 0.3 ether, "5% of the 6 ETH of interest");
        assertEq(p.totalAssets, 105.7 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingAccrued(ETH, 6 ether, 0.3 ether, 1.12e27);
        assertEq(lend.lendingAccrue(ETH), 1.12e27);
        p = views.lendingPool(ETH);
        assertEq(p.interestEarned, 6 ether);
        assertEq(p.lastAccrual, T0 + 365 days);
        assertEq(debt(ETH, bob), 56 ether);
        (, uint256 assets) = views.lendingSupplyOf(ETH, alice);
        assertEq(assets, 105.7 ether);
        // a second accrual in the same second changes nothing
        assertEq(lend.lendingAccrue(ETH), 1.12e27);
        assertBooks();
    }

    function test_AccruingOftenCompoundsAndNeverCharges() public {
        ethLoan(50 ether);
        vm.warp(T0 + 182 days);
        lend.lendingAccrue(ETH);
        vm.warp(T0 + 365 days);
        lend.lendingAccrue(ETH);
        uint256 compounded = debt(ETH, bob);
        assertGt(compounded, 56 ether, "two steps compound");
        assertLt(compounded, 56.5 ether);
        assertBooks();
    }

    function test_EveryoneLeavesWholeAfterAYear() public {
        ethLoan(50 ether);
        vm.warp(T0 + 365 days);
        giveEth(bob, 6 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingRepaid(ETH, bob, bob, 56 ether, 0);
        vm.prank(bob);
        assertEq(lend.lendingRepay(ETH, bob, MAX), 56 ether);
        assertEq(bal(bob, ETH), 0);
        vm.prank(alice);
        (uint256 out,) = lend.lendingWithdraw(ETH, MAX);
        assertEq(out, 105.7 ether);
        admin.adminSetTreasury(carol);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingReservesWithdrawn(ETH, carol, 0.3 ether);
        assertEq(board.lendingWithdrawReserves(ETH, MAX), 0.3 ether);
        assertEq(bal(carol, ETH), 0.3 ether);
        vm.prank(bob);
        lend.lendingWithdrawCollateral(ETH, MAX);
        assertEq(bal(esc(), ETH), 0);
        assertEq(bal(esc(), SEND), 0);
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.cash, 0);
        assertEq(p.reserves, 0);
        assertEq(p.totalShares, 0);
        assertBooks();
    }

    function test_DebtRoundsUpForEachBorrowerAndDownInTotal() public {
        supply(alice, ETH, 100 ether);
        address[3] memory who = [bob, carol, stranger];
        giveSend(stranger, COLL);
        for (uint256 i; i < 3; ++i) {
            post(who[i], ETH, COLL / 4);
            borrow(who[i], ETH, 1 ether + 7 + i * 1_000_003);
            vm.warp(block.timestamp + 12_345 + i);
        }
        vm.warp(block.timestamp + 7_777_777);
        lend.lendingAccrue(ETH);
        uint256 sum;
        for (uint256 i; i < 3; ++i) sum += debt(ETH, who[i]);
        uint256 total = views.lendingPool(ETH).totalDebt;
        assertGe(sum, total, "each borrower owes at least their share of the total");
        assertLe(sum, total + 3);
        // everyone repays: the pool ends with at least what it counted
        for (uint256 i; i < 3; ++i) {
            giveEth(who[i], 1 ether);
            vm.prank(who[i]);
            lend.lendingRepay(ETH, who[i], MAX);
        }
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.totalDebt, 0);
        assertGe(p.cash, 100 ether);
        assertBooks();
    }

    function test_PartialRepayBurnsDebtInThePoolsFavour() public {
        ethLoan(10 ether);
        vm.warp(T0 + 12_345_678);
        uint256 before = debt(ETH, bob);
        vm.prank(bob);
        assertEq(lend.lendingRepay(ETH, bob, 3.333333333333333333 ether), 3.333333333333333333 ether);
        uint256 afterRepay = debt(ETH, bob);
        assertGe(afterRepay, before - 3.333333333333333333 ether, "never forgives a wei");
        assertLe(afterRepay, before - 3.333333333333333333 ether + 2);
        assertBooks();
    }

    function test_RepayByAnotherAndWhilePaused() public {
        ethLoan(10 ether);
        admin.adminSetPaused(MODULE, true);
        vm.prank(rugger);
        assertEq(lend.lendingRepay(ETH, bob, 4 ether), 4 ether);
        assertEq(debt(ETH, bob), 6 ether);
        assertEq(bal(bob, ETH), 10 ether, "the borrower keeps what they borrowed");
        // ETH sent with the repayment is wrapped even while the ledger is paused
        admin.adminSetPaused("ledger", true);
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        lend.lendingRepay{value: 1 ether}(ETH, bob, 1 ether);
        assertEq(debt(ETH, bob), 5 ether);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LendingNoDebt.selector, alice));
        lend.lendingRepay(ETH, alice, 1 ether);
        vm.prank(carol);
        vm.expectRevert(LendingZeroAmount.selector);
        lend.lendingRepay(ETH, bob, 0);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // liquidations
    // ------------------------------------------------------------------

    function test_TheLiquidationLineToTheWei() public {
        ethLoan(50 ether);
        uint256 line = views.lendingPosition(ETH, bob).liquidationPrice;
        // 50 ETH x 10,000 / (1,000,000,000 SEND x 65%), per 1,000,000 SEND
        assertEq(line, (50 ether * 10_000 * 1e24) / (COLL * 6_500));
        assertEq(line, 76_923_076_923_076_923);
        price(line + 1, line + 1);
        LendingPositionView memory v = views.lendingPosition(ETH, bob);
        assertFalse(v.liquidatable);
        assertGe(v.healthFactor, 1e18);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingHealthy.selector, v.healthFactor));
        liq.lendingLiquidate(ETH, bob, 1 ether);
        price(line, line);
        v = views.lendingPosition(ETH, bob);
        assertTrue(v.liquidatable);
        assertLt(v.healthFactor, 1e18);
        vm.prank(rugger);
        liq.lendingLiquidate(ETH, bob, 1 ether);
    }

    function test_LiquidationRepaysHalfAndPaysTheBonus() public {
        ethLoan(50 ether);
        price(7.5e16, 7.5e16); // health 100 x 0.75 x 65% / 50 = 0.975
        LendingLiquidationQuote memory q = views.lendingQuoteLiquidation(ETH, bob, MAX);
        assertTrue(q.liquidatable);
        assertEq(q.healthFactor, 0.975e18);
        assertEq(q.debt, 50 ether);
        assertEq(q.maxRepay, 25 ether, "the close factor: half");
        uint256 seize = uint256(25 ether * 11_000 * 1e24) / (7.5e16 * 10_000);
        assertEq(q.seize, seize);
        assertEq(q.badDebt, 0);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingRepayTooLarge.selector, 25 ether + 1, 25 ether));
        liq.lendingLiquidate(ETH, bob, 25 ether + 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingLiquidated(ETH, rugger, bob, 25 ether, seize, 7.5e16);
        vm.prank(rugger);
        (uint256 repaid, uint256 seized) = liq.lendingLiquidate(ETH, bob, MAX);
        assertEq(repaid, 25 ether);
        assertEq(seized, seize);
        assertEq(bal(rugger, ETH), 975 ether);
        assertEq(bal(rugger, SEND), seize);
        // the seized SEND is worth the repayment plus 10%, to the wei (rounded down)
        assertApproxEqAbs((seize * 7.5e16) / 1e24, 27.5 ether, 1);
        LendingPositionView memory v = views.lendingPosition(ETH, bob);
        assertEq(v.debt, 25 ether);
        assertEq(v.collateral, COLL - seize);
        assertGt(v.healthFactor, 1e18, "back above the line");
        assertBooks();
    }

    function test_DeepUnderwaterClosesFullyAndWritesOffBadDebt() public {
        ethLoan(50 ether);
        price(4e16, 4e16); // the collateral is worth 40 ETH, health 0.52
        LendingLiquidationQuote memory q = views.lendingQuoteLiquidation(ETH, bob, MAX);
        assertEq(q.maxRepay, 50 ether, "below 0.95 the whole debt may go");
        assertEq(q.seize, COLL);
        uint256 repay = (COLL * 4e16 * 10_000) / (1e24 * 11_000) + 1; // rounded up
        assertEq(q.repay, repay);
        assertEq(repay, 36_363_636_363_636_363_637);
        assertEq(q.badDebt, 50 ether - repay);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingBadDebt(ETH, bob, 50 ether - repay, 0);
        vm.prank(rugger);
        (uint256 repaid, uint256 seized) = liq.lendingLiquidate(ETH, bob, MAX);
        assertEq(repaid, repay);
        assertEq(seized, COLL);
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.totalDebt, 0);
        assertEq(p.badDebt, 50 ether - repay);
        assertEq(p.totalAssets, 50 ether + repay, "the lenders carry the loss");
        (, uint256 assets) = views.lendingSupplyOf(ETH, alice);
        assertEq(assets, 50 ether + repay);
        assertEq(views.lendingBorrowers(ETH).length, 0);
        assertEq(debt(ETH, bob), 0);
        assertBooks();
        // and alice can take every wei that is left
        vm.prank(alice);
        (uint256 out,) = lend.lendingWithdraw(ETH, MAX);
        assertEq(out, 50 ether + repay);
        assertEq(bal(esc(), ETH), 0);
    }

    function test_BadDebtEatsTheReservesFirst() public {
        ethLoan(50 ether);
        vm.warp(T0 + 365 days);
        price(1e16, 1e16); // 56 ETH owed on 10 ETH of SEND
        uint256 repay = (COLL * 1e16 * 10_000) / (1e24 * 11_000) + 1;
        // the repayment burns scaled debt rounded down, so the write-off is a wei more than 56 ETH − repay
        uint256 loss = 46_909_090_909_090_909_091;
        assertEq(loss, 56 ether - repay + 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingBadDebt(ETH, bob, loss, 0.3 ether);
        vm.prank(rugger);
        liq.lendingLiquidate(ETH, bob, MAX);
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.reserves, 0);
        assertEq(p.badDebt, loss);
        assertEq(p.totalAssets, 50 ether + repay);
        vm.expectRevert(abi.encodeWithSelector(LendingReservesTooLow.selector, 0, 50 ether + repay, 0));
        board.lendingWithdrawReserves(ETH, MAX);
        assertBooks();
    }

    function test_LiquidationRefusals() public {
        ethLoan(50 ether);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingNoDebt.selector, carol));
        liq.lendingLiquidate(ETH, carol, 1 ether);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingHealthy.selector, 1.3e18));
        liq.lendingLiquidate(ETH, bob, 1 ether);
        price(4e16, 4e16);
        market.mockMarketSet(1, 4e16, 8, 1e27, 4e19, false);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingOracleUnavailable.selector, 8));
        liq.lendingLiquidate(ETH, bob, 1 ether);
        price(4e16, 4e16);
        vm.prank(rugger);
        vm.expectRevert(LendingZeroAmount.selector);
        liq.lendingLiquidate(ETH, bob, 0);
        // the liquidator must hold what they repay
        vm.prank(stranger);
        vm.expectRevert();
        liq.lendingLiquidate(ETH, bob, 1 ether);
    }

    function test_LiquidationsIgnoreSpotSoOneTradeCannotForceThem() public {
        ethLoan(50 ether);
        price(P0, 1e15); // spot dumped 99%, the average unmoved
        assertFalse(views.lendingPosition(ETH, bob).liquidatable);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingHealthy.selector, 1.3e18));
        liq.lendingLiquidate(ETH, bob, MAX);
    }

    function test_SendPoolLiquidationWhenSendRises() public {
        supply(carol, SEND, 1e27);
        giveEth(bob, 10 ether);
        post(bob, SEND, 10 ether);
        borrow(bob, SEND, 7e25); // 7 ETH of SEND against 10 ETH at 70%
        LendingPositionView memory v = views.lendingPosition(SEND, bob);
        assertEq(v.liquidationPrice, uint256(10 ether * 8_000 * 1e24) / (7e25 * 10_000));
        price(1.2e17, 1.2e17); // SEND up 20%: 8.4 ETH owed on 10 ETH, health 0.952
        LendingLiquidationQuote memory q = views.lendingQuoteLiquidation(SEND, bob, MAX);
        assertTrue(q.liquidatable);
        assertEq(q.maxRepay, 3.5e25);
        assertEq(q.seize, 4.41 ether, "3.5e25 SEND x 1.2e17 / 1e24 x 1.05");
        vm.prank(alice);
        vm.expectRevert(); // alice holds no SEND to repay with
        liq.lendingLiquidate(SEND, bob, MAX);
        giveSend(rugger, 1e26);
        vm.prank(rugger);
        (uint256 repaid, uint256 seized) = liq.lendingLiquidate(SEND, bob, MAX);
        assertEq(repaid, 3.5e25);
        assertEq(seized, 4.41 ether);
        assertEq(bal(rugger, ETH), 1_004.41 ether);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // the sequencer beacon
    // ------------------------------------------------------------------

    function test_TheBeaconHoldsBorrowingAndLiquidationsButNeverRepayment() public {
        supply(alice, ETH, 100 ether);
        post(bob, ETH, COLL);
        cutSequencer(); // lit up as of now: one grace period of settling
        LendingGateView memory g = views.lendingSequencerGate();
        assertTrue(g.installed);
        assertFalse(g.ok);
        assertEq(g.reason, 2);
        assertEq(g.readyAt, T0 + 1 hours);
        vm.expectRevert(abi.encodeWithSelector(LendingSequencerNotReady.selector, 2, T0 + 1 hours));
        borrow(bob, ETH, 50 ether);
        vm.warp(T0 + 1 hours);
        borrow(bob, ETH, 50 ether);

        // an outage: nothing priced off the chain moves
        SequencerFacet(diamond).sequencerPost(true);
        price(4e16, 4e16);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingSequencerNotReady.selector, 1, 0));
        liq.lendingLiquidate(ETH, bob, MAX);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingSequencerNotReady.selector, 1, 0));
        lend.lendingWithdrawCollateral(ETH, 1);
        // but the borrower can always defend the position
        vm.prank(bob);
        lend.lendingRepay(ETH, bob, 10 ether);
        post(bob, ETH, 1e26);

        // back up: liquidations wait out the grace period
        vm.warp(T0 + 3 hours);
        SequencerFacet(diamond).sequencerPost(false);
        vm.prank(rugger);
        vm.expectRevert(abi.encodeWithSelector(LendingSequencerNotReady.selector, 2, T0 + 4 hours));
        liq.lendingLiquidate(ETH, bob, MAX);
        vm.warp(T0 + 4 hours);
        vm.prank(rugger);
        liq.lendingLiquidate(ETH, bob, MAX);
        // a repaid-in-full position's collateral is free whatever the beacon says
        assertBooks();
    }

    function test_CollateralWithNoDebtLeavesEvenWhenTheBeaconIsDown() public {
        post(bob, ETH, COLL);
        cutSequencer();
        SequencerFacet(diamond).sequencerPost(true);
        vm.prank(bob);
        assertEq(lend.lendingWithdrawCollateral(ETH, MAX), COLL);
    }

    // ------------------------------------------------------------------
    // pause
    // ------------------------------------------------------------------

    function test_PauseStopsNewRiskOnly() public {
        ethLoan(50 ether);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        supply(alice, ETH, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        borrow(bob, ETH, 1 ether);
        // still open: lenders leave, borrowers post and repay, liquidators work
        vm.prank(alice);
        lend.lendingWithdraw(ETH, 10 ether);
        post(bob, ETH, 1e26);
        vm.prank(bob);
        lend.lendingRepay(ETH, bob, 1 ether);
        price(4e16, 4e16);
        vm.prank(rugger);
        liq.lendingLiquidate(ETH, bob, MAX);
        assertBooks();
    }

    /// @dev The audit of 2026-12-08 (MEDIUM): a pause closed the collateral owner's exit while liquidations
    ///      stayed open (test_PauseStopsNewRiskOnly). A position that owes nothing now leaves in a pause; one
    ///      with debt still waits, and its way out is to repay (never paused) and then withdraw.
    function test_PausedModuleStillLetsDebtFreeCollateralLeave() public {
        // carol posts collateral and never borrows; bob borrows 25 ETH against his
        post(carol, ETH, COLL);
        ethLoan(25 ether);
        admin.adminSetPaused(MODULE, true);

        // with debt: taking collateral out from under it is new risk, so the pause holds it (even 1 wei,
        // even an amount the LTV would allow)
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        lend.lendingWithdrawCollateral(ETH, 1);

        // no debt: all of it leaves, to the wei, while the module is still paused
        uint256 before = bal(carol, SEND);
        vm.prank(carol);
        assertEq(lend.lendingWithdrawCollateral(ETH, MAX), COLL);
        assertEq(bal(carol, SEND), before + COLL);
        assertEq(views.lendingPosition(ETH, carol).collateral, 0);

        // the borrower's way out in the same pause: repay it all, then every last wei comes out
        vm.prank(bob);
        lend.lendingRepay(ETH, bob, MAX);
        assertEq(debt(ETH, bob), 0);
        vm.prank(bob);
        assertEq(lend.lendingWithdrawCollateral(ETH, MAX), COLL);
        assertEq(bal(bob, SEND), 2e27);
        assertEq(views.lendingBorrowers(ETH).length, 0, "empty positions leave the list");
        assertBooks();

        // the pause still stops new risk, and nothing else about the normal path moved
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        borrow(bob, ETH, 1 ether);
        admin.adminSetPaused(MODULE, false);
        post(bob, ETH, COLL);
        borrow(bob, ETH, 25 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LendingExceedsLtv.selector, 25 ether, 25 ether - 1));
        lend.lendingWithdrawCollateral(ETH, COLL / 2 + 1e7);
        vm.prank(bob);
        assertEq(lend.lendingWithdrawCollateral(ETH, COLL / 2), COLL / 2);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_RiskBounds() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        board.lendingSetRisk(ETH, 5_000, 6_500, 1_000);
        uint256[3][7] memory bad = [
            [uint256(8_001), 8_500, 500], // LTV above 80%
            [uint256(5_000), 9_001, 500], // threshold above 90%
            [uint256(6_500), 6_500, 500], // LTV not below the threshold
            [uint256(5_000), 6_500, 99], // bonus below 1%
            [uint256(5_000), 6_500, 1_501], // bonus above 15%
            [uint256(8_000), 9_000, 1_200], // 90% x 1.12 >= 100%
            [uint256(8_000), 8_700, 1_500] // 87% x 1.15 = 100.05%
        ];
        for (uint256 i; i < bad.length; ++i) {
            vm.expectRevert(abi.encodeWithSelector(LendingRiskOutOfRange.selector, bad[i][0], bad[i][1], bad[i][2]));
            board.lendingSetRisk(ETH, bad[i][0], bad[i][1], bad[i][2]);
        }
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingRiskSet(SEND, 8_000, 8_600, 1_500);
        board.lendingSetRisk(SEND, 8_000, 8_600, 1_500); // 86% x 1.15 = 98.9%
        board.lendingSetRisk(ETH, 0, 100, 100); // LTV 0 freezes borrowing
        LendingPoolView memory p = views.lendingPool(ETH);
        assertEq(p.ltvBps, 0);
        assertEq(p.liqThresholdBps, 100);
        assertEq(p.liqBonusBps, 100);
    }

    function test_LoweringTheThresholdTakesEffectAtOnce() public {
        ethLoan(50 ether);
        assertFalse(views.lendingPosition(ETH, bob).liquidatable);
        board.lendingSetRisk(ETH, 4_000, 4_900, 1_000);
        assertTrue(views.lendingPosition(ETH, bob).liquidatable, "100 ETH x 49% < 50 ETH");
        vm.prank(rugger);
        liq.lendingLiquidate(ETH, bob, MAX);
        assertBooks();
    }

    function test_RateBoundsAndNewRatesStartNow() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        board.lendingSetRates(ETH, 0, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(LendingRatesOutOfRange.selector, 5_001, 0, 0));
        board.lendingSetRates(ETH, 5_001, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(LendingRatesOutOfRange.selector, 0, 50_001, 0));
        board.lendingSetRates(ETH, 0, 50_001, 0);
        vm.expectRevert(abi.encodeWithSelector(LendingRatesOutOfRange.selector, 5_000, 46_000, 0));
        board.lendingSetRates(ETH, 5_000, 46_000, 0);
        vm.expectRevert(abi.encodeWithSelector(LendingRatesOutOfRange.selector, 0, 0, 1_001));
        board.lendingSetRates(ETH, 0, 0, 1_001);
        ethLoan(50 ether);
        vm.warp(T0 + 365 days);
        // a year at 12% is booked before the new rate applies
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingRatesSet(ETH, 0, 0, 1_000);
        board.lendingSetRates(ETH, 0, 0, 1_000);
        assertEq(debt(ETH, bob), 56 ether);
        vm.warp(T0 + 2 * 365 days);
        assertEq(debt(ETH, bob), 56 ether, "0% from now on");
        assertEq(views.lendingPool(ETH).reserves, 0.3 ether);
    }

    function test_CapBounds() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        board.lendingSetCaps(ETH, 1 ether, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(LendingCapOutOfRange.selector, 0.01 ether - 1, 0.01 ether, 100_000 ether));
        board.lendingSetCaps(ETH, 0.01 ether - 1, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(LendingCapOutOfRange.selector, 100_000 ether + 1, 0.01 ether, 100_000 ether));
        board.lendingSetCaps(ETH, 1 ether, 100_000 ether + 1);
        vm.expectRevert(
            abi.encodeWithSelector(LendingCapOutOfRange.selector, 10_000_000_001 ether, 100_000 ether, 10_000_000_000 ether)
        );
        board.lendingSetCaps(SEND, 10_000_000_001 ether, 100_000 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingCapsSet(SEND, 10_000_000_000 ether, 100_000 ether);
        board.lendingSetCaps(SEND, 10_000_000_000 ether, 100_000 ether);
        assertEq(views.lendingPool(SEND).supplyCap, 10_000_000_000 ether);
        assertEq(views.lendingPool(SEND).borrowCap, 100_000 ether);
    }

    function test_ReservesAndStrandedValue() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        board.lendingWithdrawReserves(ETH, 1);
        ethLoan(50 ether);
        vm.warp(T0 + 365 days);
        vm.expectRevert(abi.encodeWithSelector(LendingReservesTooLow.selector, 0.3 ether, 50 ether, 0.4 ether));
        board.lendingWithdrawReserves(ETH, 0.4 ether);
        assertEq(board.lendingWithdrawReserves(ETH, 0.1 ether), 0.1 ether);
        assertEq(views.lendingPool(ETH).reserves, 0.2 ether);
        assertBooks();
        // value sent straight to the escrow is outside the books
        vm.prank(alice);
        ledger.transfer(esc(), ETH, 5 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        board.lendingSweepStranded(ETH, alice);
        vm.expectRevert(LendingZeroAddress.selector);
        board.lendingSweepStranded(ETH, address(0));
        vm.expectEmit(true, true, true, true, diamond);
        emit ILendingEvents.LendingStrandedSwept(ETH, carol, 5 ether);
        assertEq(board.lendingSweepStranded(ETH, carol), 5 ether);
        vm.expectRevert(LendingNothingToSweep.selector);
        board.lendingSweepStranded(ETH, carol);
        vm.expectRevert(LendingNothingToSweep.selector);
        board.lendingSweepStranded(SEND, carol);
        mintTo(esc(), 7, 3);
        assertEq(views.lendingHeld(7), 0);
        assertEq(board.lendingSweepStranded(7, carol), 3);
        assertBooks();
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function test_PositionViewNumbers() public {
        ethLoan(20 ether);
        LendingPositionView memory v = views.lendingPosition(ETH, bob);
        assertTrue(v.priceOk);
        assertEq(v.price, P0);
        assertEq(v.borrowPrice, P0);
        assertEq(v.collateral, COLL);
        assertEq(v.debt, 20 ether);
        assertEq(v.collateralValue, 100 ether);
        assertEq(v.debtValue, 20 ether);
        assertEq(v.healthFactor, 3.25e18);
        assertEq(v.maxBorrow, 30 ether - 4);
        assertEq(v.maxWithdraw, COLL - (40 ether * 1e24) / P0, "40 ETH of SEND must stay");
        assertEq(v.liquidationPrice, (20 ether * 10_000 * 1e24) / (COLL * 6_500));
        // the view's maxBorrow is a loan that really goes through
        borrow(bob, ETH, v.maxBorrow);
        assertLe(views.lendingPosition(ETH, bob).debtValue, 50 ether);
        LendingPriceView memory pv = views.lendingPrice();
        assertEq(pv.ammPoolId, 1);
        assertEq(pv.twap, P0);
        assertEq(pv.spot, P0);
        assertTrue(pv.ok);
        LendingPositionView memory none = views.lendingPosition(SEND, alice);
        assertEq(none.debt, 0);
        assertEq(none.healthFactor, MAX);
        assertEq(none.liquidationPrice, 0);
        assertEq(views.lendingQuoteLiquidation(SEND, alice, MAX).debt, 0);
    }

    function test_MaxBorrowGoesThroughInTheSendPoolToo() public {
        supply(carol, SEND, 1e27);
        giveEth(bob, 3 ether);
        post(bob, SEND, 3 ether);
        price(P0, 1.1e17);
        uint256 m = views.lendingPosition(SEND, bob).maxBorrow;
        assertGt(m, 0);
        borrow(bob, SEND, m);
        vm.expectRevert();
        borrow(bob, SEND, 10_000 ether);
    }

    function test_BorrowersListTracksOpenPositions() public {
        supply(alice, ETH, 100 ether);
        post(bob, ETH, COLL);
        post(carol, ETH, COLL);
        address[] memory list = views.lendingBorrowers(ETH);
        assertEq(list.length, 2);
        vm.prank(bob);
        lend.lendingWithdrawCollateral(ETH, MAX);
        list = views.lendingBorrowers(ETH);
        assertEq(list.length, 1);
        assertEq(list[0], carol);
        assertEq(views.lendingPool(ETH).borrowerCount, 1);
        vm.expectRevert(abi.encodeWithSelector(LendingUnknownPool.selector, 9));
        views.lendingBorrowers(9);
    }

    // ------------------------------------------------------------------
    // conservation under random play
    // ------------------------------------------------------------------

    /// @dev Random play by two lenders, two borrowers (one per pool) and a
    ///      liquidator, with prices swinging and time passing; after every
    ///      step the escrow matches the books, shares add up and borrowers
    ///      owe at least what the pools count. Borrows and withdrawals are
    ///      sized from the views so most of them go through.
    function testFuzz_BooksBalanceUnderRandomPlay(uint256 seed) public {
        uint256[10] memory ok;
        supply(alice, ETH, 60 ether);
        supply(carol, SEND, 6e26);
        post(bob, ETH, 1e27); // bob borrows ETH against SEND
        giveEth(carol, 60 ether);
        post(carol, SEND, 30 ether); // carol borrows SEND against ETH
        giveSend(rugger, 1e27);
        borrow(bob, ETH, 20 ether);
        borrow(carol, SEND, 1e26);
        for (uint256 step; step < 60; ++step) {
            seed = uint256(keccak256(abi.encode(seed, step)));
            bool ethSide = (seed >> 8) % 2 == 0;
            uint256 asset = ethSide ? ETH : SEND;
            address borrower = ethSide ? bob : carol;
            uint256 pct = (seed >> 16) % 100 + 1;
            uint256 op = (seed >> 128) % 10;
            if (op == 0) {
                uint256 m = (views.lendingPosition(asset, borrower).maxBorrow * (60 + (pct * 40) / 100)) / 100;
                vm.prank(borrower);
                try lend.lendingBorrow(asset, m) {
                    ok[0]++;
                } catch {}
            } else if (op == 1) {
                address payer = (seed >> 40) % 2 == 0 ? borrower : rugger;
                vm.prank(payer);
                try lend.lendingRepay(asset, borrower, pct > 70 ? MAX : (debt(asset, borrower) * pct) / 100) {
                    ok[1]++;
                } catch {}
            } else if (op == 2) {
                uint256 w = (views.lendingPosition(asset, borrower).maxWithdraw * pct) / 100;
                vm.prank(borrower);
                try lend.lendingWithdrawCollateral(asset, w) {
                    ok[2]++;
                } catch {}
            } else if (op == 3) {
                vm.prank(borrower);
                try lend.lendingDepositCollateral(asset, ethSide ? pct * 1e25 : pct * 0.1 ether) {
                    ok[3]++;
                } catch {}
            } else if (op == 4) {
                vm.prank(rugger);
                try liq.lendingLiquidate(asset, borrower, MAX) {
                    ok[4]++;
                } catch {}
            } else if (op == 5) {
                vm.warp(block.timestamp + (seed >> 32) % 30 days);
                ok[5]++;
            } else if (op == 6) {
                uint256 p = (P0 / 4) + ((seed >> 96) % (P0 * 3));
                price(p, p);
                ok[6]++;
            } else if (op == 7) {
                address lender = ethSide ? alice : carol;
                (, uint256 mine) = views.lendingSupplyOf(asset, lender);
                vm.prank(lender);
                try lend.lendingWithdraw(asset, pct > 80 ? MAX : (mine * pct) / 200 + 1) {
                    ok[7]++;
                } catch {}
            } else if (op == 8) {
                vm.prank(ethSide ? alice : carol);
                try lend.lendingSupply(asset, ethSide ? pct * 0.1 ether : pct * 1e24) {
                    ok[8]++;
                } catch {}
            } else {
                vm.prank(rugger);
                try lend.lendingSupply(asset, ethSide ? pct * 0.05 ether : pct * 1e24) {
                    ok[9]++;
                } catch {}
            }
            assertBooks();
            for (uint256 x = 1; x <= 2; ++x) {
                LendingPoolView memory pv = views.lendingPool(x);
                uint256 shares;
                uint256 owed;
                address[4] memory who = [alice, bob, carol, rugger];
                for (uint256 i; i < 4; ++i) {
                    (uint256 sh,) = views.lendingSupplyOf(x, who[i]);
                    shares += sh;
                    owed += debt(x, who[i]);
                }
                assertEq(shares, pv.totalShares, "shares add up");
                assertGe(owed, pv.totalDebt, "borrowers owe at least the pool's total");
            }
        }
    }
}
