// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrF4Fixture} from "./FrF4Fixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {AmmInsufficientOutputAmount} from "../../contracts/farms/libraries/LibSendAmm.sol";
import {FarmStakeView, FarmView} from "../../contracts/farms/libraries/LibSendFarm.sol";
import {HarvestInit} from "../../contracts/frontier/init/HarvestInit.sol";
import "../../contracts/frontier/libraries/LibFrHarvest.sol";

contract HarvestTest is FrF4Fixture {
    bytes32 internal constant MODULE = "frontier.harvest";
    bytes32 internal constant FARM = "farms.farm";

    uint256 internal poolId;
    uint256 internal lpId;
    uint256 internal f1;
    uint256 internal siloId;
    uint256 internal shareId;
    address internal runner = makeAddr("runner");

    function setUp() public {
        setUpF4();
        (poolId,) = seedPool(1_320_000_000 ether, 100 ether); // 13.2M SEND per ETH
        bootstrapTwap(poolId);
        lpId = amm.ammLpTokenId(poolId);
        f1 = farmAdmin.farmAdd(lpId, 100);
        ownerSend(10_000_000 ether);
        farmAdmin.farmNotifyReward(604_800 ether, 7 days); // 1 SEND per second
        siloId = siloAdmin.harvestOpenSilo(f1);
        shareId = siloView.harvestShareId(siloId);
        giveLp(alice, 10e21);
        giveLp(bob, 10e21);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.harvest");
    }

    function giveLp(address to, uint256 amount) internal {
        vm.prank(lp);
        ledger.transfer(to, lpId, amount);
    }

    /// @dev Deposits `amount` LP, first giving `who` the SEND and ETH the
    ///      deposit buys in with (its part of what waits to be pooled).
    function depositAs(address who, uint256 amount) internal returns (uint256 shares) {
        HarvestQuote memory q = siloView.harvestPreviewDeposit(siloId, amount);
        if (q.send != 0) giveSend(who, q.send);
        if (q.eth != 0) giveEth(who, q.eth);
        vm.prank(who);
        (shares,,) = silo.harvestDeposit(siloId, amount);
        assertEq(shares, q.shares, "the preview's shares");
    }

    function withdrawAs(address who, uint256 shares) internal returns (uint256 lpOut, uint256 sendOut, uint256 ethOut) {
        vm.prank(who);
        (lpOut, sendOut, ethOut) = silo.harvestWithdraw(siloId, shares);
    }

    /// @dev Warps `dt`, then keeper observations 15 minutes apart until a
    ///      30-minute TWAP answers again (the first one after a quiet spell
    ///      re-anchors and is bypassed, so it takes four).
    function later(uint256 dt) internal {
        vm.warp(block.timestamp + dt);
        for (uint256 i; i < 4; ++i) {
            keeperUpdate(poolId, 15 minutes);
        }
        (, uint8 status) = twap.twapTryConsult(poolId, SEND, 1e24, 30 minutes);
        assertEq(status, 0, "the TWAP answers");
    }

    function run(address who) internal returns (uint256 lpMinted) {
        vm.prank(who);
        lpMinted = silo.harvestRun(siloId, 0, 0);
    }

    /// @dev The silo's escrow holds exactly its books, the farm records its
    ///      planted LP, and every other module still balances.
    function assertSiloBooks() internal view {
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(bal(esc(), lpId), v.idle, "escrow LP = idle");
        assertEq(bal(esc(), SEND), v.sendHeld + v.tipJar, "escrow SEND = held for shares + tip jar");
        assertEq(bal(esc(), ETH), v.ethHeld, "escrow ETH = held for shares");
        assertEq(farmView.farmStakeOf(f1, esc()).staked, v.staked, "farm stake = planted");
        assertEq(ledger.totalSupply(shareId), v.totalShares, "share supply");
        assertEq(bal(address(diamond), SEND), 0, "nothing left on the diamond's own account");
        assertEq(bal(address(diamond), ETH), 0);
        assertEscrowsBalanced();
    }

    // ------------------------------------------------------------------
    // init, silos
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaults() public view {
        HarvestConfig memory c = siloView.harvestConfig();
        assertEq(c.feeBps, 300);
        assertEq(c.callerRewardBps, 50);
        assertEq(c.slippageBps, 300);
        assertEq(c.twapPeriod, 30 minutes);
        assertEq(c.maxFeeBps, 1_000);
        assertEq(c.maxCallerRewardBps, 100);
        assertEq(c.minSlippageBps, 10);
        assertEq(c.maxSlippageBps, 1_000);
        assertEq(c.minTwapPeriod, 15 minutes);
        assertEq(c.maxTwapPeriod, 12 hours);
        assertEq(c.minHarvest, 1_000 ether);
        assertEq(c.minDeposit, 1e18);
        assertEq(c.farmMinStake, 1_000e18);
        assertEq(c.siloCount, 1);
        assertEq(c.treasury, treasury);
        assertEq(c.escrow, esc());
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        HarvestInit again = new HarvestInit();
        vm.expectRevert(HarvestAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(HarvestInit.initHarvest, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initHarvest();
    }

    function test_OpeningASilo() public {
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(v.id, 1);
        assertEq(v.farmId, f1);
        assertEq(v.lpId, lpId);
        assertEq(v.poolId, poolId);
        assertEq(v.shareId, shareId);
        assertEq(LibLedger.kindOf(shareId), LibLedger.KIND_LP, "shares are LP-kind ledger items");
        assertGt(LibLedger.subOf(shareId), 1 << 64, "far above any pool id");
        assertTrue(v.active);
        assertEq(v.lpPerShareE18, 1e18);
        assertEq(siloView.harvestSiloCount(), 1);
        assertEq(siloView.harvestSiloAt(0).id, 1);
        assertEq(siloView.harvestSiloOfFarm(f1), siloId);
        assertEq(ledger.symbol(shareId), "SILO");

        vm.expectRevert(abi.encodeWithSelector(HarvestFarmHasSilo.selector, f1, siloId));
        siloAdmin.harvestOpenSilo(f1);
        vm.expectRevert(abi.encodeWithSelector(HarvestNoSuchFarm.selector, 9));
        siloAdmin.harvestOpenSilo(9);
        uint256 otherLp = LibLedger.makeId(LibLedger.KIND_LP, 77);
        uint256 f2 = farmAdmin.farmAdd(otherLp, 1);
        vm.expectRevert(abi.encodeWithSelector(HarvestNotSendEthFarm.selector, f2, otherLp));
        siloAdmin.harvestOpenSilo(f2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestOpenSilo(f2);
        vm.expectRevert(abi.encodeWithSelector(HarvestNoSuchSilo.selector, 2));
        siloView.harvestSilo(2);
    }

    // ------------------------------------------------------------------
    // deposits and planting
    // ------------------------------------------------------------------

    function test_DepositMintsSharesAndPlantsThem() public {
        uint256 shares = depositAs(alice, 2e21);
        assertEq(shares, 2e21, "the first deposit is one share per LP");
        assertEq(bal(alice, shareId), 2e21);
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(v.staked, 2e21);
        assertEq(v.idle, 0);
        assertEq(v.totalShares, 2e21);
        FarmStakeView memory fs = farmView.farmStakeOf(f1, esc());
        assertEq(fs.staked, 2e21);
        assertEq(fs.boostBps, 10_000, "the silo has no locks: 1.0x");
        HarvestAccountView memory a = siloView.harvestAccount(siloId, alice);
        assertEq(a.shares, 2e21);
        assertEq(a.lp, 2e21);
        assertEq(siloView.harvestPreviewDeposit(siloId, 1e21).shares, 1e21);
        assertEq(siloView.harvestPreviewWithdraw(siloId, 1e21).lp, 1e21);
        assertSiloBooks();
    }

    function test_SmallDepositsWaitUntilTheFarmsMinimum() public {
        depositAs(alice, 5e20);
        assertEq(siloView.harvestSilo(siloId).idle, 5e20);
        vm.expectRevert(abi.encodeWithSelector(HarvestNothingToMove.selector, siloId));
        silo.harvestPlant(siloId);
        depositAs(bob, 6e20);
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(v.idle, 0);
        assertEq(v.staked, 11e20);
        assertSiloBooks();
    }

    function test_DepositRefusals() public {
        vm.expectRevert(abi.encodeWithSelector(HarvestDepositTooSmall.selector, 1e18 - 1, 1e18));
        vm.prank(alice);
        silo.harvestDeposit(siloId, 1e18 - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HarvestNoSuchSilo.selector, 5));
        silo.harvestDeposit(5, 1e21);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        vm.prank(alice);
        silo.harvestDeposit(siloId, 1e21);
        admin.adminSetPaused(MODULE, false);
        siloAdmin.harvestSetSiloActive(siloId, false);
        vm.expectRevert(abi.encodeWithSelector(HarvestSiloInactive.selector, siloId));
        vm.prank(alice);
        silo.harvestDeposit(siloId, 1e21);
        siloAdmin.harvestSetSiloActive(siloId, true);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, lpId, 0, 2e21));
        silo.harvestDeposit(siloId, 2e21);
    }

    function test_APausedOrClosedFarmLeavesTheLpIdle() public {
        admin.adminSetPaused(FARM, true);
        depositAs(alice, 2e21);
        assertEq(siloView.harvestSilo(siloId).idle, 2e21);
        admin.adminSetPaused(FARM, false);
        assertEq(silo.harvestPlant(siloId), 2e21);
        farmAdmin.farmSetActive(f1, false);
        depositAs(bob, 2e21);
        assertEq(siloView.harvestSilo(siloId).idle, 2e21);
        farmAdmin.farmSetActive(f1, true);
        silo.harvestPlant(siloId);
        assertEq(siloView.harvestSilo(siloId).staked, 4e21);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        silo.harvestPlant(siloId);
        assertSiloBooks();
    }

    // ------------------------------------------------------------------
    // harvests
    // ------------------------------------------------------------------

    function test_AnyoneRunsTheHarvestAndEveryShareGrows() public {
        depositAs(alice, 4e21);
        later(1 days);
        HarvestPreview memory pv = siloView.harvestPreview(siloId);
        assertGt(pv.pending, 80_000 ether, "the silo is the farm's only staker");
        assertEq(pv.fee, (pv.pending * 300) / 10_000);
        assertEq(pv.callerReward, (pv.pending * 50) / 10_000);
        assertEq(pv.toPool, pv.pending - pv.fee - pv.callerReward);
        assertTrue(pv.twapOk);
        assertTrue(pv.priceOk);
        assertFalse(pv.keeperOnly);
        assertTrue(pv.canRun);
        assertEq(pv.swapSend, pv.toPool / 2);
        assertGt(pv.minEthOut, 0);

        uint256 treasuryBefore = bal(treasury, SEND);
        uint256 minted = run(runner);
        assertGt(minted, 0);
        assertEq(bal(runner, SEND), pv.callerReward, "the caller's reward");
        assertEq(bal(treasury, SEND) - treasuryBefore, pv.fee, "the owner's fee");
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(v.staked + v.idle, 4e21 + minted);
        assertEq(v.harvests, 1);
        assertEq(v.totalHarvested, pv.pending);
        assertEq(v.totalFees, pv.fee);
        assertEq(v.totalCallerRewards, pv.callerReward);
        assertEq(v.totalCompounded, minted);
        assertEq(v.lastHarvest, block.timestamp);
        assertGt(v.lpPerShareE18, 1e18, "each share redeems for more LP");
        assertEq(v.pending, 0);
        assertSiloBooks();

        uint256 heldSend = v.sendHeld;
        (uint256 out, uint256 sendOut,) = withdrawAs(alice, 4e21);
        assertEq(out, 4e21 + minted, "the sole shareholder takes every LP");
        assertEq(sendOut, heldSend, "and every SEND left waiting");
        assertEq(bal(alice, lpId), 6e21 + out);
        assertSiloBooks();
    }

    function test_ALaterDepositorBuysInAtTheGrownPrice() public {
        depositAs(alice, 4e21);
        later(1 days);
        run(runner);
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        uint256 shares = depositAs(bob, 2e21);
        assertEq(shares, (2e21 * v.totalShares) / v.totalAssets);
        assertLt(shares, 2e21);
        (uint256 out,,) = withdrawAs(bob, shares);
        assertLe(out, 2e21, "never more than was put in");
        assertApproxEqAbs(out, 2e21, 2, "rounding only");
        assertSiloBooks();
    }

    function test_AMovedPoolMakesTheHarvestRevert() public {
        depositAs(alice, 4e21);
        later(1 days);
        // a whale buys SEND with 10 ETH: the spot leaves the 3% band around the TWAP
        giveEth(carol, 10 ether);
        vm.prank(carol);
        amm.ammSwapExactIn(ethToSend(), 10 ether, 0, carol, type(uint256).max);
        HarvestPreview memory pv = siloView.harvestPreview(siloId);
        assertFalse(pv.priceOk);
        assertFalse(pv.canRun);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(HarvestPriceOff.selector, pv.spotOut, pv.twapOut));
        silo.harvestRun(siloId, 0, 0);
        // the owner is held to the band too
        vm.expectPartialRevert(HarvestPriceOff.selector);
        silo.harvestRun(siloId, 0, 0);
    }

    function test_WithoutATwapOnlyKeepersHarvest() public {
        depositAs(alice, 4e21);
        vm.warp(block.timestamp + 1 days); // no observations for a day: the TWAP is stale
        touch();
        HarvestPreview memory pv = siloView.harvestPreview(siloId);
        assertFalse(pv.twapOk);
        assertTrue(pv.keeperOnly);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(HarvestKeeperOnly.selector, stranger));
        silo.harvestRun(siloId, 0, 0);

        siloAdmin.harvestSetKeeper(keeper, true);
        assertTrue(siloView.harvestIsKeeper(keeper));
        assertTrue(siloView.harvestIsKeeper(owner));
        assertFalse(siloView.harvestIsKeeper(stranger));
        assertEq(siloView.harvestKeepers().length, 1);
        uint256 minted = run(keeper);
        assertGt(minted, 0);
        assertSiloBooks();
        vm.warp(block.timestamp + 1 days);
        touch();
        assertGt(run(owner), 0, "the owner is always a keeper");
        siloAdmin.harvestSetKeeper(keeper, false);
        assertEq(siloView.harvestKeepers().length, 0);
        assertSiloBooks();
    }

    function test_TheCallersOwnFloorsHold() public {
        depositAs(alice, 4e21);
        later(1 days);
        vm.prank(stranger);
        vm.expectPartialRevert(AmmInsufficientOutputAmount.selector);
        silo.harvestRun(siloId, 1 ether, 0);
        vm.prank(stranger);
        vm.expectPartialRevert(HarvestLpBelowMinimum.selector);
        silo.harvestRun(siloId, 0, type(uint256).max);
    }

    function test_HarvestRefusals() public {
        depositAs(alice, 4e21);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(HarvestTooSmall.selector, 0, 1_000 ether));
        silo.harvestRun(siloId, 0, 0);
        later(1 days);
        admin.adminSetPaused(MODULE, true);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        silo.harvestRun(siloId, 0, 0);
        assertFalse(siloView.harvestPreview(siloId).canRun);
    }

    function test_CarriedSendAndEthJoinTheNextHarvest() public {
        depositAs(alice, 4e21);
        for (uint256 i; i < 4; ++i) {
            later(1 days);
            run(runner);
            assertSiloBooks();
        }
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(v.harvests, 4);
        // what one harvest cannot pair waits in the escrow, counted
        assertEq(bal(esc(), SEND), v.sendHeld + v.tipJar);
        assertEq(bal(esc(), ETH), v.ethHeld);
    }

    // ------------------------------------------------------------------
    // withdrawals
    // ------------------------------------------------------------------

    function test_WithdrawTakesIdleLpFirstThenTheFarm() public {
        depositAs(alice, 4e21);
        admin.adminSetPaused(FARM, true);
        depositAs(bob, 5e20); // waits idle while the farm is paused
        admin.adminSetPaused(FARM, false);
        admin.adminSetPaused(MODULE, true); // withdrawals work while paused
        (uint256 out,,) = withdrawAs(alice, 1e21);
        assertEq(out, 1e21);
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertEq(v.idle, 0);
        assertEq(v.staked, 35e20);
        assertSiloBooks();
        vm.prank(alice);
        vm.expectRevert(HarvestZeroAmount.selector);
        silo.harvestWithdraw(siloId, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HarvestInsufficientShares.selector, 3e21, 3e21 + 1));
        silo.harvestWithdraw(siloId, 3e21 + 1);
    }

    function test_SharesAreLedgerItemsThatTravel() public {
        depositAs(alice, 2e21);
        vm.prank(alice);
        ledger.transfer(carol, shareId, 1e21);
        (uint256 got,,) = withdrawAs(carol, 1e21);
        assertEq(got, 1e21);
        assertEq(bal(carol, lpId), 1e21);
        assertSiloBooks();
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_RetiringASiloUnplantsItAndReopeningReplants() public {
        depositAs(alice, 4e21);
        siloAdmin.harvestSetSiloActive(siloId, false);
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        assertFalse(v.active);
        assertEq(v.staked, 0);
        assertEq(v.idle, 4e21);
        assertEq(farmView.farmStakeOf(f1, esc()).staked, 0);
        assertSiloBooks();
        siloAdmin.harvestSetSiloActive(siloId, true);
        assertEq(siloView.harvestSilo(siloId).staked, 4e21);
        assertSiloBooks();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSetSiloActive(siloId, false);
    }

    function test_OwnerSettersAreBounded() public {
        siloAdmin.harvestSetFee(1_000);
        vm.expectRevert(abi.encodeWithSelector(HarvestFeeTooHigh.selector, 1_001, 1_000));
        siloAdmin.harvestSetFee(1_001);
        siloAdmin.harvestSetCallerReward(100);
        vm.expectRevert(abi.encodeWithSelector(HarvestCallerRewardTooHigh.selector, 101, 100));
        siloAdmin.harvestSetCallerReward(101);
        siloAdmin.harvestSetSlippage(10);
        siloAdmin.harvestSetSlippage(1_000);
        vm.expectRevert(abi.encodeWithSelector(HarvestSlippageOutOfRange.selector, 9, 10, 1_000));
        siloAdmin.harvestSetSlippage(9);
        vm.expectRevert(abi.encodeWithSelector(HarvestSlippageOutOfRange.selector, 1_001, 10, 1_000));
        siloAdmin.harvestSetSlippage(1_001);
        siloAdmin.harvestSetTwapPeriod(15 minutes);
        siloAdmin.harvestSetTwapPeriod(12 hours);
        vm.expectRevert(
            abi.encodeWithSelector(HarvestTwapPeriodOutOfRange.selector, 15 minutes - 1, 15 minutes, 12 hours)
        );
        siloAdmin.harvestSetTwapPeriod(15 minutes - 1);
        vm.expectRevert(abi.encodeWithSelector(HarvestTwapPeriodOutOfRange.selector, 12 hours + 1, 15 minutes, 12 hours));
        siloAdmin.harvestSetTwapPeriod(12 hours + 1);
        HarvestConfig memory c = siloView.harvestConfig();
        assertEq(c.feeBps, 1_000);
        assertEq(c.callerRewardBps, 100);
        assertEq(c.slippageBps, 1_000);
        assertEq(c.twapPeriod, 12 hours);

        vm.expectRevert(HarvestZeroAddress.selector);
        siloAdmin.harvestSetKeeper(address(0), true);
        for (uint256 i; i < 20; ++i) {
            siloAdmin.harvestSetKeeper(address(uint160(1000 + i)), true);
        }
        vm.expectRevert(abi.encodeWithSelector(HarvestTooManyKeepers.selector, 20));
        siloAdmin.harvestSetKeeper(carol, true);

        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSetFee(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSetCallerReward(1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSetSlippage(100);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSetTwapPeriod(1 hours);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSetKeeper(alice, true);
        vm.stopPrank();
    }

    function test_AZeroFeeAndRewardRepoolEverything() public {
        siloAdmin.harvestSetFee(0);
        siloAdmin.harvestSetCallerReward(0);
        depositAs(alice, 4e21);
        later(1 days);
        uint256 pending = siloView.harvestPreview(siloId).pending;
        run(runner);
        assertEq(bal(runner, SEND), 0);
        assertEq(siloView.harvestSilo(siloId).totalHarvested, pending);
        assertSiloBooks();
    }

    function test_ValueIsConservedOverAMixedStory() public {
        depositAs(alice, 3e21);
        depositAs(bob, 2e21);
        for (uint256 i; i < 5; ++i) {
            later(17 hours);
            run(runner);
            if (i == 1) {
                vm.prank(bob);
                silo.harvestWithdraw(siloId, 1e21);
            }
            if (i == 3) depositAs(carolLp(), 15e20);
            assertSiloBooks();
        }
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        // every share redeems; the last one out empties the silo's LP
        uint256 a = bal(alice, shareId);
        uint256 b = bal(bob, shareId);
        uint256 c = bal(carol, shareId);
        assertEq(a + b + c, v.totalShares);
        vm.prank(alice);
        silo.harvestWithdraw(siloId, a);
        vm.prank(bob);
        silo.harvestWithdraw(siloId, b);
        vm.prank(carol);
        silo.harvestWithdraw(siloId, c);
        v = siloView.harvestSilo(siloId);
        assertEq(v.totalShares, 0);
        assertEq(v.staked + v.idle, 0);
        assertSiloBooks();
    }

    function carolLp() internal returns (address) {
        giveLp(carol, 15e20);
        return carol;
    }

    // ------------------------------------------------------------------
    // a share is a claim on everything the silo holds for shareholders
    // ------------------------------------------------------------------

    function test_TheFarmsSendIsBookedOnEveryCallFeeAndTipAtOnce() public {
        depositAs(alice, 4e21);
        later(1 days);
        uint256 pending = siloView.harvestPreview(siloId).pending;
        uint256 treasuryBefore = bal(treasury, SEND);
        depositAs(bob, 2e21); // collects first
        HarvestSiloView memory v = siloView.harvestSilo(siloId);
        uint256 fee = (pending * 300) / 10_000;
        uint256 tip = (pending * 50) / 10_000;
        assertEq(bal(treasury, SEND) - treasuryBefore, fee, "the fee leaves as the SEND arrives");
        assertEq(v.tipJar, tip, "the tip waits in the jar");
        assertGe(v.sendHeld, pending - fee - tip, "the rest is held for the shares (bob bought in at par)");
        assertEq(v.totalHarvested, pending);
        assertEq(v.pending, 0);
        assertSiloBooks();
        uint256 minted = run(runner);
        assertGt(minted, 0);
        assertEq(bal(runner, SEND), tip, "the next harvester takes the jar");
        assertEq(siloView.harvestSilo(siloId).tipJar, 0);
        assertSiloBooks();
    }

    function test_DepositBuysIntoTheWaitingSendAtPar() public {
        depositAs(alice, 4e21);
        later(1 days);
        HarvestPreview memory pv = siloView.harvestPreview(siloId);
        HarvestQuote memory q = siloView.harvestPreviewDeposit(siloId, 2e21);
        assertEq(q.shares, 2e21, "no harvest yet: one share per LP");
        uint256 held = pv.toPool; // what the shares hold once the farm's SEND is collected
        assertEq(q.send, (2e21 * held + 4e21 - 1) / 4e21, "its part of the waiting SEND, rounded up");
        assertEq(q.eth, 0);
        giveSend(bob, q.send);
        vm.prank(bob);
        (uint256 shares, uint256 sendIn, uint256 ethIn) = silo.harvestDeposit(siloId, 2e21);
        assertEq(shares, q.shares);
        assertEq(sendIn, q.send);
        assertEq(ethIn, 0);
        assertEq(bal(bob, SEND), 0);
        // an empty-handed depositor is refused by the ledger
        giveLp(carol, 2e21);
        vm.prank(carol);
        vm.expectPartialRevert(LedgerInsufficientBalance.selector);
        silo.harvestDeposit(siloId, 2e21);
        // alice's part of the waiting SEND is what the farm paid for her day, less fee and tip
        HarvestAccountView memory a = siloView.harvestAccount(siloId, alice);
        assertApproxEqAbs(a.send, held, 2);
        assertEq(a.lp, 4e21);
        assertSiloBooks();
    }

    function test_EveryShareRedeemsForItsPartOfEverything() public {
        depositAs(alice, 3e21);
        depositAs(bob, 1e21);
        for (uint256 i; i < 3; ++i) {
            later(19 hours);
            run(runner);
        }
        later(7 hours); // more SEND owed, not yet collected
        HarvestQuote memory qa = siloView.harvestPreviewWithdraw(siloId, 3e21);
        HarvestQuote memory qb = siloView.harvestPreviewWithdraw(siloId, 1e21);
        assertApproxEqAbs(qa.lp, 3 * qb.lp, 3);
        assertApproxEqAbs(qa.send, 3 * qb.send, 3);
        assertApproxEqAbs(qa.eth, 3 * qb.eth, 3);
        (uint256 l, uint256 sOut, uint256 e) = withdrawAs(bob, 1e21);
        assertEq(l, qb.lp);
        assertEq(sOut, qb.send);
        assertEq(e, qb.eth);
        assertSiloBooks();
    }

    // ------------------------------------------------------------------
    // sweeps
    // ------------------------------------------------------------------

    function test_OwnerSweepsOnlyWhatIsOutsideTheBooks() public {
        depositAs(alice, 5e20); // idle: under the farm's minimum
        later(1 days);
        depositAs(alice, 6e20); // planted now; the farm's SEND is collected first (nothing owed yet)
        later(1 days);
        withdrawAs(alice, 1e20); // collects: SEND held for shares + tip jar
        vm.expectRevert(abi.encodeWithSelector(HarvestNothingToSweep.selector, SEND));
        siloAdmin.harvestSweepStranded(SEND, carol);
        vm.expectRevert(abi.encodeWithSelector(HarvestNothingToSweep.selector, lpId));
        siloAdmin.harvestSweepStranded(lpId, carol);
        // plain transfers straight into the escrow
        giveLp(bob, 7e18);
        giveSend(bob, 5 ether);
        giveEth(bob, 2 ether);
        vm.startPrank(bob);
        ledger.transfer(esc(), lpId, 7e18);
        ledger.transfer(esc(), SEND, 5 ether);
        ledger.transfer(esc(), ETH, 2 ether);
        vm.stopPrank();
        assertEq(siloAdmin.harvestSweepStranded(lpId, carol), 7e18);
        assertEq(siloAdmin.harvestSweepStranded(SEND, carol), 5 ether);
        assertEq(siloAdmin.harvestSweepStranded(ETH, carol), 2 ether);
        assertEq(bal(carol, lpId), 7e18);
        assertEq(bal(carol, SEND), 5 ether);
        assertEq(bal(carol, ETH), 2 ether);
        assertSiloBooks();
        // shares sent to the escrow by mistake are a claim like any other
        uint256 aliceShares = bal(alice, shareId);
        vm.prank(alice);
        ledger.transfer(esc(), shareId, 1e18);
        assertEq(siloAdmin.harvestSweepStranded(shareId, carol), 1e18);
        assertEq(bal(carol, shareId), 1e18);
        assertEq(bal(alice, shareId), aliceShares - 1e18);
        vm.expectRevert(HarvestZeroAddress.selector);
        siloAdmin.harvestSweepStranded(SEND, address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        siloAdmin.harvestSweepStranded(SEND, alice);
    }
}
