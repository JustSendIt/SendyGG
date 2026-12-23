// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./base/FbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibSendMath} from "../../contracts/farms/libraries/LibSendMath.sol";
import {LibSendAmm, AmmInsufficientOutputAmount} from "../../contracts/farms/libraries/LibSendAmm.sol";
import {TwapStatus, TwapObservation} from "../../contracts/farms/libraries/LibSendTwap.sol";
import {FeeRouterInit, FeeRouterAlreadyInitialized} from "../../contracts/farms/init/FeeRouterInit.sol";
import {
    ITgFeeRouterEvents,
    FeeRouterConfigView,
    FeeRouterStatsView,
    FeeRouterZeroAmount,
    FeeRouterInvalidPath,
    FeeRouterInvalidRecipient,
    FeeRouterFeeExceedsMax,
    FeeRouterSlippage,
    FeeRouterFeeTooHigh,
    FeeRouterZeroFee,
    FeeRouterNoOverride,
    FeeRouterStakerShareTooLow,
    FeeRouterPolShareTooHigh,
    FeeRouterSplitInvalid,
    FeeRouterConversionCooldown,
    FeeRouterTwapUnavailable,
    FeeRouterBelowMinimum,
    FeeRouterUseConversion,
    FeeRouterNotCurrency,
    FeeRouterNothingToAbsorb
} from "../../contracts/farms/libraries/LibSendFeeRouter.sol";

contract FeeRouterTest is FbFixture {
    uint256 internal constant S = 1_000_000 ether;
    uint256 internal constant E = 100 ether;
    bytes32 internal constant FR = "farms.feeRouter";
    uint256 internal poolId;

    function setUp() public {
        setUpTb(false);
        (poolId,) = seedPool(S, E);
    }

    function _escrow() internal pure returns (address) {
        return LibLedger.escrow(FR);
    }

    // ------------------------------------------------------------------
    // swaps
    // ------------------------------------------------------------------

    function test_EthInPaysHalfAPercentOffTheInput() public {
        giveEth(alice, 1 ether);
        uint256 expected = LibSendAmm.getAmountOut(0.995 ether, E, S);
        (uint256 qOut, uint256 qFee, uint256 qBps) = router.feeRouterQuote(ethToSend(), 1 ether);
        assertEq(qOut, expected);
        assertEq(qFee, 0.005 ether);
        assertEq(qBps, 50);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgFeeRouterEvents.FeeRouterSwapExecuted(alice, ETH, SEND, 1 ether, expected, 0.005 ether);
        vm.prank(alice);
        (uint256 out, uint256 fee) = router.feeRouterSwap(ethToSend(), 1 ether, expected, bob, 50);
        assertEq(out, expected);
        assertEq(fee, 0.005 ether);
        assertEq(bal(bob, SEND), expected);
        assertEq(bal(alice, ETH), 0);
        FeeRouterStatsView memory st = routerAdmin.feeRouterStats();
        assertEq(st.totalETHFees, 0.005 ether);
        assertEq(st.accumulatedETHFees, 0.005 ether, "no referrer: the whole fee waits for distribution");
        assertEscrowsBalanced();
    }

    function test_EthOutPaysHalfAPercentOffTheOutput() public {
        giveSend(alice, 10_000 ether);
        uint256 gross = LibSendAmm.getAmountOut(10_000 ether, S, E);
        uint256 fee = (gross * 50) / 10_000;
        (uint256 qOut, uint256 qFee,) = router.feeRouterQuote(sendToEth(), 10_000 ether);
        assertEq(qOut, gross - fee);
        assertEq(qFee, fee);
        vm.prank(alice);
        (uint256 out, uint256 charged) = router.feeRouterSwap(sendToEth(), 10_000 ether, gross - fee, alice, 50);
        assertEq(out, gross - fee, "the minimum is grossed up for the fee, and met exactly");
        assertEq(charged, fee);
        assertEq(bal(alice, ETH), gross - fee);
        assertEq(routerAdmin.feeRouterStats().accumulatedETHFees, fee);
        assertEscrowsBalanced();
    }

    function test_EthOutMinimumAboveTheNetReverts() public {
        giveSend(alice, 10_000 ether);
        uint256 gross = LibSendAmm.getAmountOut(10_000 ether, S, E);
        uint256 net = gross - (gross * 50) / 10_000;
        uint256 adjustedPlusOne = ((net + 1) * 10_000) / (10_000 - 50);
        vm.prank(alice);
        if (adjustedPlusOne > gross) {
            vm.expectRevert(abi.encodeWithSelector(AmmInsufficientOutputAmount.selector, gross, adjustedPlusOne));
        } else {
            vm.expectRevert(abi.encodeWithSelector(FeeRouterSlippage.selector, net, net + 1));
        }
        router.feeRouterSwap(sendToEth(), 10_000 ether, net + 1, alice, 50);
        uint256 adjusted = ((net * 2) * 10_000) / (10_000 - 50);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientOutputAmount.selector, gross, adjusted));
        router.feeRouterSwap(sendToEth(), 10_000 ether, net * 2, alice, 50);
    }

    function test_PayableSwapWrapsValue() public {
        vm.deal(alice, 2 ether);
        vm.prank(alice);
        (uint256 out,) = router.feeRouterSwap{value: 2 ether}(ethToSend(), 1 ether, 0, alice, 50);
        assertEq(out, LibSendAmm.getAmountOut(0.995 ether, E, S));
        assertEq(bal(alice, ETH), 1 ether, "the unswapped ETH is alice's ledger ETH");
    }

    function test_SwapGuards() public {
        giveEth(alice, 1 ether);
        uint256[] memory three = new uint256[](3);
        (three[0], three[1], three[2]) = (ETH, SEND, ETH);
        uint256[] memory one = new uint256[](1);
        one[0] = ETH;
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterFeeExceedsMax.selector, 50, 49));
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 49);
        vm.expectRevert(FeeRouterZeroAmount.selector);
        router.feeRouterSwap(ethToSend(), 0, 0, alice, 50);
        vm.expectRevert(FeeRouterInvalidPath.selector);
        router.feeRouterSwap(three, 1 ether, 0, alice, 50);
        vm.expectRevert(FeeRouterInvalidPath.selector);
        router.feeRouterSwap(one, 1 ether, 0, alice, 50);
        vm.expectRevert(FeeRouterInvalidPath.selector);
        router.feeRouterSwap(path(SEND, 5), 1 ether, 0, alice, 50);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterInvalidRecipient.selector, _escrow()));
        router.feeRouterSwap(ethToSend(), 1 ether, 0, _escrow(), 50);
        vm.stopPrank();
    }

    function test_PauseBlocksSwapsDistributionAndConversion() public {
        admin.adminSetPaused(FR, true);
        giveEth(alice, 1 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, FR));
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 50);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, FR));
        router.feeRouterDistribute();
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, FR));
        router.feeRouterConvertSendFees(0);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, FR));
        router.feeRouterDepositFees(ETH, 1 ether);
        vm.stopPrank();
        // the AMM itself is still open
        vm.prank(alice);
        amm.ammSwapExactIn(ethToSend(), 1 ether, 0, alice, type(uint256).max);
    }

    function test_AmmPauseAlsoStopsRoutedSwaps() public {
        admin.adminSetPaused("farms.amm", true);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("farms.amm")));
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 50);
    }

    // ------------------------------------------------------------------
    // referral share and distribution
    // ------------------------------------------------------------------

    /// @dev Regression, router issue 1 / splitter issue 1: the source sent
    ///      100% of each ETH fee to the splitter and parked the 80% as
    ///      `callerCredit[router]` until someone called `recoverCallerCredit`.
    ///      Here the qualified referrer's 20% goes to the referral module and
    ///      the 80% is in the router's pot at once, one call from the stakers.
    function test_RegressionReferralRemainderIsRoutedDirectly() public {
        setPower(bob, 10_000 ether);
        vm.prank(alice);
        referral.referralSet(bob);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 50);
        assertEq(referral.referralInfo(bob).pending, 0.001 ether, "20% of the 0.005 ETH fee");
        assertEq(routerAdmin.feeRouterStats().accumulatedETHFees, 0.004 ether, "80% is already in the pot");
        assertEq(routerAdmin.feeRouterStats().totalETHFees, 0.005 ether);
        (uint256 toStakers, uint256 toPol, uint256 toTreasury) = router.feeRouterDistribute();
        assertEq(toStakers, 0.004 ether);
        assertEq(toPol, 0);
        assertEq(toTreasury, 0);
        assertEq(revenue.revenueStats().inbox, 0.004 ether);
        assertEscrowsBalanced();
    }

    /// @dev Regression, router issue 2 / splitter issue 2: a swap with no
    ///      qualified referrer sent the 20% to the treasury, so stakers'
    ///      true floor was 35% of the fee. Now it stays with the stakers.
    function test_RegressionNoQualifiedReferrerMeansStakersKeepTheShare() public {
        setPower(bob, 9_999 ether); // under the 10,000e18 minimum
        vm.prank(alice);
        referral.referralSet(bob);
        giveEth(alice, 2 ether);
        vm.prank(alice);
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 50);
        assertEq(referral.referralInfo(bob).pending, 0);
        assertEq(routerAdmin.feeRouterStats().accumulatedETHFees, 0.005 ether);
        routerAdmin.feeRouterSetSplit(5_000, 0);
        (uint256 toStakers,, uint256 toTreasury) = router.feeRouterDistribute();
        assertEq(toStakers, 0.0025 ether, "stakers get at least the 50% minimum of the WHOLE fee");
        assertEq(toTreasury, 0.0025 ether);
    }

    function test_DistributionSplitsByShares() public {
        router.feeRouterDepositFees{value: 10 ether}(ETH, 10 ether);
        address treasury = makeAddr("treasury");
        admin.adminSetTreasury(treasury);
        routerAdmin.feeRouterSetSplit(5_000, 2_500);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgFeeRouterEvents.FeeRouterDistributed(5 ether, 2.5 ether, 2.5 ether);
        vm.prank(stranger);
        router.feeRouterDistribute();
        assertEq(revenue.revenueStats().inbox, 5 ether);
        assertEq(pol.polState().ethHeld, 2.5 ether);
        assertEq(bal(treasury, ETH), 2.5 ether);
        FeeRouterStatsView memory st = routerAdmin.feeRouterStats();
        assertEq(st.totalDistributed, 10 ether);
        assertEq(st.totalToStakers, 5 ether);
        assertEq(st.totalToPol, 2.5 ether);
        assertEq(st.totalToTreasury, 2.5 ether);
        assertEq(st.distributions, 1);
        vm.expectRevert(FeeRouterZeroAmount.selector);
        router.feeRouterDistribute();
        assertEscrowsBalanced();
    }

    function test_DefaultSplitSendsEverythingToStakers() public view {
        FeeRouterConfigView memory c = routerAdmin.feeRouterConfig();
        assertEq(c.feeBps, 50);
        assertEq(c.stakerShareBps, 10_000, "set by the initialiser, not a declaration");
        assertEq(c.polShareBps, 0);
        assertEq(c.treasuryShareBps, 0);
        assertEq(c.maxFeeBps, 100);
        assertEq(c.minStakerShareBps, 5_000);
        assertEq(c.maxPolShareBps, 2_500);
        assertEq(c.conversionCooldown, 1 hours);
        assertEq(c.minTwapPeriod, 30 minutes);
        assertEq(c.twapSafetyBps, 150);
        assertEq(c.minConversionEthOut, 1e14);
        assertEq(c.escrow, _escrow());
    }

    // ------------------------------------------------------------------
    // owner settings
    // ------------------------------------------------------------------

    function test_FeeSettings() public {
        vm.expectRevert(abi.encodeWithSelector(FeeRouterFeeTooHigh.selector, 101, 100));
        routerAdmin.feeRouterSetFeeBps(101);
        routerAdmin.feeRouterSetFeeBps(100);
        assertEq(routerAdmin.feeRouterEffectiveFeeBps(ETH), 100);
        routerAdmin.feeRouterSetInputTokenFee(SEND, 30);
        assertEq(routerAdmin.feeRouterEffectiveFeeBps(SEND), 30);
        assertEq(routerAdmin.feeRouterConfig().sendInputFeeBps, 30);
        vm.expectRevert(FeeRouterZeroFee.selector);
        routerAdmin.feeRouterSetInputTokenFee(SEND, 0);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterFeeTooHigh.selector, 101, 100));
        routerAdmin.feeRouterSetInputTokenFee(SEND, 101);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterNotCurrency.selector, 3));
        routerAdmin.feeRouterSetInputTokenFee(3, 10);
        routerAdmin.feeRouterClearInputTokenFee(SEND);
        assertEq(routerAdmin.feeRouterEffectiveFeeBps(SEND), 100);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterNoOverride.selector, SEND));
        routerAdmin.feeRouterClearInputTokenFee(SEND);

        // a zero global fee charges nothing
        routerAdmin.feeRouterSetFeeBps(0);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        (, uint256 fee) = router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 0);
        assertEq(fee, 0);
    }

    function test_SplitBounds() public {
        vm.expectRevert(abi.encodeWithSelector(FeeRouterStakerShareTooLow.selector, 4_999, 5_000));
        routerAdmin.feeRouterSetSplit(4_999, 0);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterPolShareTooHigh.selector, 2_501, 2_500));
        routerAdmin.feeRouterSetSplit(5_000, 2_501);
        vm.expectRevert(FeeRouterSplitInvalid.selector);
        routerAdmin.feeRouterSetSplit(8_000, 2_500);
        routerAdmin.feeRouterSetSplit(7_500, 2_500);
        assertEq(routerAdmin.feeRouterConfig().treasuryShareBps, 0);
    }

    function test_OnlyTheOwnerChangesSettings() public {
        vm.startPrank(stranger);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        routerAdmin.feeRouterSetFeeBps(10);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        routerAdmin.feeRouterSetInputTokenFee(SEND, 10);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        routerAdmin.feeRouterClearInputTokenFee(SEND);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        routerAdmin.feeRouterSetSplit(5_000, 0);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, stranger, owner));
        routerAdmin.feeRouterWithdrawSendFees();
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // deposits and donations
    // ------------------------------------------------------------------

    function test_DepositAndAbsorbFees() public {
        giveSend(alice, 1_000 ether);
        vm.startPrank(alice);
        router.feeRouterDepositFees(SEND, 600 ether);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterNotCurrency.selector, 9));
        router.feeRouterDepositFees(9, 1);
        vm.expectRevert(FeeRouterZeroAmount.selector);
        router.feeRouterDepositFees(SEND, 0);
        ledger.transfer(_escrow(), SEND, 400 ether); // a plain donation
        vm.stopPrank();
        assertEq(routerAdmin.feeRouterStats().accumulatedSendFees, 600 ether);
        vm.prank(stranger);
        assertEq(router.feeRouterAbsorb(SEND), 400 ether);
        assertEq(routerAdmin.feeRouterStats().accumulatedSendFees, 1_000 ether);
        assertEq(routerAdmin.feeRouterStats().totalSendFees, 1_000 ether);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterNothingToAbsorb.selector, SEND));
        router.feeRouterAbsorb(SEND);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterNotCurrency.selector, 9));
        router.feeRouterAbsorb(9);
        assertEscrowsBalanced();
    }

    function test_SendFeesWithdrawOnlyWithoutAPool() public {
        giveSend(alice, 100 ether);
        vm.prank(alice);
        router.feeRouterDepositFees(SEND, 100 ether);
        vm.expectRevert(FeeRouterUseConversion.selector);
        routerAdmin.feeRouterWithdrawSendFees();
        // in a fresh diamond with no pool yet the owner can take them to the treasury
        setUpTb(false);
        giveSend(alice, 100 ether);
        vm.prank(alice);
        router.feeRouterDepositFees(SEND, 100 ether);
        assertEq(routerAdmin.feeRouterWithdrawSendFees(), 100 ether);
        assertEq(bal(owner, SEND), 100 ether);
        vm.expectRevert(FeeRouterZeroAmount.selector);
        routerAdmin.feeRouterWithdrawSendFees();
    }

    // ------------------------------------------------------------------
    // SEND fee conversion
    // ------------------------------------------------------------------

    function _depositSendFees(uint256 amount) internal {
        giveSend(alice, amount);
        vm.prank(alice);
        router.feeRouterDepositFees(SEND, amount);
    }

    /// @dev What `amount` SEND buys from the pool moved to the 30-minute TWAP
    ///      price at its current k, less 1.5% (the R3 impact-aware floor).
    function _impactFloor(uint256 amount) internal view returns (uint256) {
        uint256 twapPrice = twap.twapConsult(poolId, SEND, 1 ether, 30 minutes);
        (,, uint256 r0, uint256 r1) = amm.ammReserves(poolId); // ETH (1) is token0
        uint256 k = r0 * r1;
        uint256 fairSend = LibSendMath.sqrt(LibSendMath.mulDiv(k, 1 ether, twapPrice));
        return (LibSendAmm.getAmountOut(amount, fairSend, k / fairSend) * 9_850) / 10_000;
    }

    function test_ConversionUsesTheTwapFloor() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes); // a clean 30-minute window
        _depositSendFees(1_000 ether);
        (uint256 amount, uint256 floor, uint8 status, uint256 spot) = routerAdmin.feeRouterConvertPreview();
        assertEq(amount, 1_000 ether);
        assertEq(status, 0);
        assertEq(floor, _impactFloor(1_000 ether), "fair-reserve value at the TWAP price, less 1.5%");
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgFeeRouterEvents.FeeRouterConversionFloor(floor, 0, false);
        vm.prank(stranger);
        uint256 ethOut = router.feeRouterConvertSendFees(0);
        assertEq(ethOut, spot);
        FeeRouterStatsView memory st = routerAdmin.feeRouterStats();
        assertEq(st.accumulatedSendFees, 0);
        assertEq(st.accumulatedETHFees, ethOut, "converted ETH joins the split");
        assertEq(st.lastConvertedAt, block.timestamp);
        assertEq(st.totalConvertedSend, 1_000 ether);
        assertEscrowsBalanced();

        _depositSendFees(1_000 ether);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterConversionCooldown.selector, block.timestamp + 1 hours));
        router.feeRouterConvertSendFees(0);
    }

    function test_ConversionRulesWithoutATwap() public {
        vm.expectRevert(FeeRouterZeroAmount.selector);
        router.feeRouterConvertSendFees(0);
        _depositSendFees(1_000 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterTwapUnavailable.selector, uint8(TwapStatus.InsufficientObservations)));
        router.feeRouterConvertSendFees(0);
        // the owner bootstraps at its own minimum, as in the source
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgFeeRouterEvents.FeeRouterConversionFloor(0.09 ether, 0.09 ether, true);
        uint256 ethOut = router.feeRouterConvertSendFees(0.09 ether);
        assertEq(ethOut, LibSendAmm.getAmountOut(1_000 ether, S, E));
    }

    function test_TinyConversionsNeedTheOwner() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        _depositSendFees(0.5 ether); // worth ~0.00005 ETH, under the 1e14 wei minimum
        uint256 floor = _impactFloor(0.5 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterBelowMinimum.selector, floor, 1e14));
        router.feeRouterConvertSendFees(0);
        router.feeRouterConvertSendFees(0);
    }

    /// @dev Regression, router issue 3: the source's floor averaged price
    ///      over the whole time since the previous conversion (weeks), so
    ///      after a price rise the floor sat far below spot and a converter
    ///      who first pushed the price down could sell the pile cheaply. The
    ///      floor is now the last 30 minutes, and the push-down reverts.
    function test_RegressionConversionFloorIsNotWeeksStale() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        _depositSendFees(1_000 ether);
        router.feeRouterConvertSendFees(0);
        (, uint256 cumAtLastConversion, uint32 tsAtLastConversion) = ammView.ammCumulativePrices(poolId);

        // three weeks later SEND has risen ~70% in ETH
        vm.warp(block.timestamp + 21 days);
        giveEth(bob, 30 ether);
        vm.prank(bob);
        amm.ammSwapExactIn(ethToSend(), 30 ether, 0, bob, type(uint256).max);
        keeperUpdate(poolId, 0); // dormancy observation, bypassed
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes);

        _depositSendFees(5_000 ether);
        (, uint256 floor,,) = routerAdmin.feeRouterConvertPreview();
        (, uint256 cumNow, uint32 tsNow) = ammView.ammCumulativePrices(poolId);
        uint256 sourceFloor =
            (LibSendMath.mulDiv(5_000 ether, cumNow - cumAtLastConversion, uint256(tsNow - tsAtLastConversion) << 112) * 9_850)
                / 10_000;
        assertGt(floor, (sourceFloor * 15) / 10, "the floor follows the recent price, not the 3-week average");

        // a converter dumps SEND first, so the pile would sell ~30% under the market
        giveSend(stranger, 150_000 ether);
        vm.prank(stranger);
        amm.ammSwapExactIn(sendToEth(), 150_000 ether, 0, stranger, type(uint256).max);
        (, uint256 floorAfter,, uint256 dumpedQuote) = routerAdmin.feeRouterConvertPreview();
        assertGt(dumpedQuote, sourceFloor, "the source's stale floor would have let this through");
        assertLt(dumpedQuote, floorAfter);
        assertApproxEqRel(floorAfter, floor, 1e15, "the floor does not follow the dump");
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(AmmInsufficientOutputAmount.selector, dumpedQuote, floorAfter));
        router.feeRouterConvertSendFees(0);
    }

    /// @dev Regression, router issue 4: after an outage the source refused
    ///      every conversion, the owner's too, until a 7-day snapshot reset.
    ///      Here the owner converts at once at its own minimum, and anyone can
    ///      again as soon as fresh observations come in.
    function test_RegressionNoLockupAfterAnOutage() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        _depositSendFees(1_000 ether);
        router.feeRouterConvertSendFees(0);

        vm.warp(block.timestamp + 3 days); // nobody could update the oracle
        _depositSendFees(1_000 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(FeeRouterTwapUnavailable.selector, uint8(TwapStatus.Stale)));
        router.feeRouterConvertSendFees(0);
        uint256 ownerOut = router.feeRouterConvertSendFees(0.05 ether);
        assertGt(ownerOut, 0.05 ether, "the owner is not locked out");

        keeperUpdate(poolId, 0); // dormancy, bypassed
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes);
        keeperUpdate(poolId, 15 minutes); // also clears the 1-hour conversion cooldown
        _depositSendFees(1_000 ether);
        vm.prank(stranger);
        assertGt(router.feeRouterConvertSendFees(0), 0, "permissionless again within the hour, no 7-day reset");
    }

    /// @dev Regression, R3 (medium): the conversion sold the whole pile in
    ///      one swap with a floor of its TWAP value and no price impact, so
    ///      above ~1.2% of the pool's SEND no keeper could ever convert (15,000
    ///      SEND on this 1M pool: floor 1.4775 ETH, pool pays 1.4735 ETH), and
    ///      the pile only grew. Now each call sells at most 1% of the SEND
    ///      reserve, under a floor with the impact priced in.
    function test_RegressionKeeperConversionWorksAboveOnePercentOfDepth() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        _depositSendFees(15_000 ether);
        (uint256 amount, uint256 floor, uint8 status, uint256 spot) = routerAdmin.feeRouterConvertPreview();
        (,,, uint256 r1) = amm.ammReserves(poolId);
        assertEq(status, 0);
        assertEq(amount, r1 / 100, "at most 1% of the SEND reserve per call");
        assertLt(floor, spot, "an honest pool clears the floor");
        vm.prank(stranger);
        assertEq(router.feeRouterConvertSendFees(0), spot);
        assertEq(routerAdmin.feeRouterStats().accumulatedSendFees, 15_000 ether - amount, "the rest waits");
        assertEscrowsBalanced();

        vm.warp(block.timestamp + 1 hours);
        vm.prank(stranger);
        assertGt(router.feeRouterConvertSendFees(0), 0, "the next hour sells the rest");
        assertEq(routerAdmin.feeRouterStats().accumulatedSendFees, 0);
        assertEscrowsBalanced();
    }

    /// @dev On an honest pool a keeper conversion always clears the floor,
    ///      whatever the size of the pile.
    function testFuzz_KeeperConversionAlwaysSucceedsOnAnHonestPool(uint96 pile) public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        uint256 amount = bound(pile, 2_000 ether, 200_000 ether);
        _depositSendFees(amount);
        vm.prank(stranger);
        uint256 out = router.feeRouterConvertSendFees(0);
        assertGt(out, 0);
        assertEscrowsBalanced();
    }

    /// @dev Regression, R3 (low): the floor's TWAP window ended at the latest
    ///      observation, up to 2 h old. After an honest ~15% rise held for an
    ///      hour with no keeper update, the floor sat ~14% under the market and
    ///      anyone could sandwich the conversion down to it (the conversion got
    ///      0.531 instead of 0.571 ETH). The window now ends at now.
    function test_RegressionConversionFloorIsFresh() public {
        bootstrapTwap(poolId);
        keeperUpdate(poolId, 15 minutes);
        _depositSendFees(5_000 ether);
        uint256 lastObs = block.timestamp;
        vm.warp(lastObs + 1 minutes);
        giveEth(bob, 8 ether);
        vm.prank(bob);
        amm.ammSwapExactIn(ethToSend(), 7.3 ether, 0, bob, type(uint256).max); // SEND ~ +15%
        vm.warp(lastObs + 60 minutes); // no observation since
        uint256 fairOut = amm.ammQuoteExactIn(sendToEth(), 5_000 ether);
        (, uint256 floor, uint8 status,) = routerAdmin.feeRouterConvertPreview();
        assertEq(status, 0, "a one-hour-old observation still answers");
        // the old floor: the TWAP over the two observations before the rise, no impact
        TwapObservation[] memory obs = twap.twapObservations(poolId);
        TwapObservation memory a = obs[obs.length - 3];
        TwapObservation memory b = obs[obs.length - 1];
        uint256 oldFloor = (
            LibSendMath.mulDiv(5_000 ether, b.price1Cumulative - a.price1Cumulative, uint256(b.timestamp - a.timestamp) << 112)
                * 9_850
        ) / 10_000;
        assertLt(oldFloor, (fairOut * 88) / 100, "the old floor was ~14% under the market");
        assertGe(floor, (fairOut * 975) / 1_000, "the floor follows the price held since the last observation");
        assertLt(floor, fairOut);
    }

    function test_InitRunsOnce() public {
        FeeRouterInit again = new FeeRouterInit();
        vm.expectRevert(FeeRouterAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(FeeRouterInit.initFeeRouter, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initFeeRouter();
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev The fee is max(1, amount * bps / 10,000) of the ETH side, the
    ///      user gets the rest, and every escrow stays balanced.
    function testFuzz_FeeMath(uint96 amount, uint8 bps, bool ethIn, bool referred) public {
        uint256 b = bound(bps, 0, 100);
        routerAdmin.feeRouterSetFeeBps(b);
        if (referred) {
            setPower(bob, 10_000 ether);
            vm.prank(alice);
            referral.referralSet(bob);
        }
        uint256 a = bound(amount, 1e9, ethIn ? 50 ether : 500_000 ether);
        if (ethIn) giveEth(alice, a);
        else giveSend(alice, a);
        vm.prank(alice);
        (uint256 out, uint256 fee) = router.feeRouterSwap(ethIn ? ethToSend() : sendToEth(), a, 0, alice, 100);
        if (ethIn) {
            uint256 expectedFee = b == 0 ? 0 : LibSendMath.min(a, (a * b) / 10_000 == 0 ? 1 : (a * b) / 10_000);
            assertEq(fee, expectedFee);
            assertEq(out, LibSendAmm.getAmountOut(a - fee, E, S));
        } else {
            uint256 gross = LibSendAmm.getAmountOut(a, S, E);
            assertEq(fee, b == 0 ? 0 : ((gross * b) / 10_000 == 0 ? 1 : (gross * b) / 10_000));
            assertEq(out + fee, gross);
        }
        uint256 share = referred ? (fee * 2_000) / 10_000 : 0;
        assertEq(referral.referralInfo(bob).pending, share);
        assertEq(routerAdmin.feeRouterStats().accumulatedETHFees, fee - share);
        assertEscrowsBalanced();
    }
}
