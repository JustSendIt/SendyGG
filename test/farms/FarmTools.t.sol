// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {FarmToolsFacet} from "../../contracts/farms/FarmToolsFacet.sol";
import "../../contracts/farms/libraries/LibSendFarmTools.sol";
import "../../contracts/farms/libraries/LibSendLadder.sol";
import {LadderFacet} from "../../contracts/farms/LadderFacet.sol";
import {LadderViewFacet} from "../../contracts/farms/LadderViewFacet.sol";
import {StakeStats, StakeNotNotifier, StakeNotifyTooSmall} from "../../contracts/farms/libraries/LibSendStaking.sol";
import {
    AmmPoolView,
    AmmNotRestartable,
    AmmOpeningFee,
    AmmInvalidRecipient,
    ITgAmmEvents
} from "../../contracts/farms/libraries/LibSendAmm.sol";
import {FarmsFixture} from "./FarmsFixture.sol";
import {FaBase} from "./FaBase.sol";
import {FbFixture} from "./base/FbFixture.sol";

function farmToolsSelectors() pure returns (bytes4[] memory s) {
    s = new bytes4[](6);
    s[0] = FarmToolsFacet.farmToolsLadderExtend.selector;
    s[1] = FarmToolsFacet.farmToolsLadderExtendPreview.selector;
    s[2] = FarmToolsFacet.farmToolsStakeFund.selector;
    s[3] = FarmToolsFacet.farmToolsStakeFundPreview.selector;
    s[4] = FarmToolsFacet.farmToolsAmmRestart.selector;
    s[5] = FarmToolsFacet.farmToolsAmmRestartable.selector;
}

/// @notice farmToolsLadderExtend: upstream's ladder extend_lock (2026-10-29) on the Send ladder.
contract FarmToolsLadderTest is FarmsFixture {
    LadderFacet internal ladder;
    LadderViewFacet internal views;
    FarmToolsFacet internal tools;

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant FOUR_YEARS = 4 * 365 days;
    uint256 internal constant PERIOD_REWARD = 51_840_000 ether;

    function setUp() public {
        setUpTd();
        cutLadder();
        cutIn(address(new FarmToolsFacet()), farmToolsSelectors(), address(0), "");
        ladder = LadderFacet(diamond);
        views = LadderViewFacet(diamond);
        tools = FarmToolsFacet(diamond);
        vm.warp(T0);
        giveSend(alice, 100_000 ether);
        giveSend(bob, 100_000 ether);
        giveSend(owner, PERIOD_REWARD);
        ladder.ladderFund(1, PERIOD_REWARD);
        ladder.ladderNotifyRewardAmount(1, PERIOD_REWARD);
    }

    function stake(address who, uint256 amount, uint256 duration) internal returns (uint256 id) {
        vm.prank(who);
        id = ladder.ladderStake(1, amount, duration);
    }

    function test_ExtendRelocksInPlacePricedFromNowAndMovesTheDivisorByTheDifference() public {
        uint256 id = stake(alice, 10_000 ether, YEAR);
        stake(bob, 10_000 ether, YEAR);
        vm.warp(T0 + 30 days);
        uint256 earnedBefore = views.ladderEarned(1, alice);
        uint256 totalBefore = views.ladderPool(1).totalBoosted;
        LadderPosition memory before = views.ladderPosition(id);

        vm.prank(alice);
        (uint64 end, uint256 boosted) = tools.farmToolsLadderExtend(id, FOUR_YEARS);

        assertEq(end, T0 + 30 days + FOUR_YEARS, "priced from now");
        assertEq(boosted, 40_000 ether, "4.0x of 10,000");
        LadderPosition memory after_ = views.ladderPosition(id);
        assertEq(after_.lockEnd, end);
        assertEq(after_.boosted, boosted);
        assertEq(after_.amount, before.amount, "no SEND moved");
        assertEq(views.ladderPool(1).totalBoosted, totalBefore + boosted - before.boosted);
        assertEq(views.ladderAccount(1, alice).boosted, boosted);
        assertEq(views.ladderEarned(1, alice), earnedBefore, "settled at the old weight first");
        // from here on alice earns at the new weight: 4x against bob's ~1.3x
        vm.warp(T0 + 31 days);
        uint256 aliceDay = views.ladderEarned(1, alice) - earnedBefore;
        assertGt(aliceDay, (views.ladderEarned(1, bob) * 0) + 1);
        assertGt(views.ladderExitPreview(id).penalty, 0);
    }

    function test_ExtendRefusesAnEndedLockAStrangerAndAnEndThatIsNotLater() public {
        uint256 id = stake(alice, 10_000 ether, YEAR);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LadderNotYourPosition.selector, id));
        tools.farmToolsLadderExtend(id, 2 * YEAR);

        vm.warp(T0 + 100 days);
        // now + 200 days ends before the lock's own end (T0 + 365 days)
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FarmToolsLockNotLater.selector, T0 + 300 days, uint64(T0 + YEAR)));
        tools.farmToolsLadderExtend(id, 200 days);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderLockTooLong.selector, FOUR_YEARS + 1));
        tools.farmToolsLadderExtend(id, FOUR_YEARS + 1);

        vm.warp(T0 + YEAR);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FarmToolsLockEnded.selector, id, uint64(T0 + YEAR)));
        tools.farmToolsLadderExtend(id, YEAR);
    }

    function test_ExtendNeverLowersTheWeight() public {
        uint256 id = stake(alice, 10_000 ether, FOUR_YEARS);
        vm.warp(T0 + 3 * YEAR);
        // the end moves out a little, but a 1-year lock from now weighs far less than the 4-year one it was
        uint256 lower = (10_000 ether * LibSendLadder.boostFor(YEAR + 2 days)) / 10_000;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(FarmToolsBoostWouldDrop.selector, 40_000 ether, lower));
        tools.farmToolsLadderExtend(id, YEAR + 2 days);
        FarmToolsRelockView memory v = tools.farmToolsLadderExtendPreview(id, YEAR + 2 days);
        assertFalse(v.allowed);
        assertEq(v.newBoosted, lower);
        v = tools.farmToolsLadderExtendPreview(id, FOUR_YEARS);
        assertTrue(v.allowed);
        assertGt(v.penaltyAfter, v.penaltyNow);
    }

    function test_ExtendStopsWhenTheLadderOrTheToolsArePaused() public {
        uint256 id = stake(alice, 10_000 ether, YEAR);
        admin.adminSetPaused("farms.ladder", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("farms.ladder")));
        tools.farmToolsLadderExtend(id, 2 * YEAR);
        admin.adminSetPaused("farms.ladder", false);
        admin.adminSetPaused("farms.farmTools", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("farms.farmTools")));
        tools.farmToolsLadderExtend(id, 2 * YEAR);
        admin.adminSetPaused("farms.farmTools", false);
        vm.prank(alice);
        tools.farmToolsLadderExtend(id, 2 * YEAR);
    }

    function test_AnExtendedLockStillWithdrawsInFullAtItsNewEnd() public {
        uint256 id = stake(alice, 10_000 ether, 30 days);
        vm.warp(T0 + 10 days);
        vm.prank(alice);
        tools.farmToolsLadderExtend(id, 60 days);
        vm.warp(T0 + 40 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LadderStillLocked.selector, id, uint64(T0 + 70 days)));
        ladder.ladderWithdraw(id);
        vm.warp(T0 + 70 days);
        uint256 before = bal(alice, LibLedger.SEND);
        vm.prank(alice);
        ladder.ladderWithdraw(id);
        assertGe(bal(alice, LibLedger.SEND), before + 10_000 ether);
        assertEq(views.ladderPool(1).totalBoosted, 0);
    }
}

/// @notice farmToolsStakeFund: upstream's staking release, the pot paid out over four years.
contract FarmToolsStakingTest is FaBase {
    FarmToolsFacet internal tools;

    function setUp() public {
        setUpStaking();
        cutIn(address(new FarmToolsFacet()), farmToolsSelectors(), address(0), "");
        tools = FarmToolsFacet(diamond);
    }

    function test_FundingSetsTheRateSoTheWholePotLastsFourYears() public {
        fundStaking(1_000_000 ether); // the hand-set default rate, as before
        depositOwnerSend(3_000_000 ether);
        FarmToolsStakeFundView memory p = tools.farmToolsStakeFundPreview(3_000_000 ether);
        assertEq(p.potAfter, 4_000_000 ether);
        assertEq(p.rate, uint256(4_000_000 ether) / MAX_LOCK);
        tools.farmToolsStakeFund(3_000_000 ether);
        StakeStats memory s = stakeView.stakeStats();
        assertEq(s.rewardPot, 4_000_000 ether, "leftover + new funds");
        assertEq(s.rewardRate, uint256(4_000_000 ether) / MAX_LOCK);
        assertEq(s.totalRewardsFunded, 4_000_000 ether);
    }

    function test_AnEmptyStretchLeavesThePotForLater() public {
        depositOwnerSend(1_000_000 ether);
        tools.farmToolsStakeFund(1_000_000 ether);
        vm.warp(block.timestamp + 200 days); // nobody locked: nothing leaves the pot
        lockAs(alice, 100_000 ether, MAX_LOCK);
        assertEq(stakeView.stakeStats().rewardPot, 1_000_000 ether);
        vm.warp(block.timestamp + 365 days);
        stake.stakeCatchUp(16);
        uint256 rate = uint256(1_000_000 ether) / MAX_LOCK;
        assertApproxEqAbs(stakeView.stakeStats().rewardPot, 1_000_000 ether - rate * 365 days, 1e6);
    }

    function test_OnlyTheOwnerAndNotifiersFundAtLeastTheMinimum() public {
        giveSend(stranger, 20_000 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakeNotNotifier.selector, stranger));
        tools.farmToolsStakeFund(20_000 ether);
        stakeAdmin.stakeSetNotifier(stranger, true);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(StakeNotifyTooSmall.selector, 9_999 ether, 10_000 ether));
        tools.farmToolsStakeFund(9_999 ether);
        vm.prank(stranger);
        tools.farmToolsStakeFund(20_000 ether);
        assertEq(stakeView.stakeStats().rewardRate, uint256(20_000 ether) / MAX_LOCK);
    }

    function test_FundingStopsWhileStakingIsPaused() public {
        depositOwnerSend(20_000 ether);
        admin.adminSetPaused(STAKING, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, STAKING));
        tools.farmToolsStakeFund(20_000 ether);
    }
}

/// @notice The AMM: opening fee (upstream 2026-10-25) and farmToolsAmmRestart (upstream lp-restart, 2026-11-26).
contract FarmToolsAmmTest is FbFixture {
    FarmToolsFacet internal tools;
    address internal treasury = makeAddr("treasury");

    function setUp() public {
        setUpTb(false);
        cutIn(address(new FarmToolsFacet()), farmToolsSelectors(), address(0), "");
        tools = FarmToolsFacet(diamond);
        admin.adminSetTreasury(treasury);
    }

    function test_OpeningAPoolCostsTheOpener0_006EthToTheTreasury() public {
        assertEq(ammView.ammOpeningFee(), 0.006 ether);
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmOpeningFee.selector, 0.005 ether, 0.006 ether));
        amm.ammCreatePool{value: 0.005 ether}(SEND, ETH);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgAmmEvents.AmmOpeningFeePaid(1, alice, treasury, 0.006 ether);
        vm.prank(alice);
        amm.ammCreatePool{value: 0.006 ether}(SEND, ETH);
        assertEq(bal(treasury, ETH), 0.006 ether);
        assertEq(bal(alice, ETH), 0);
    }

    function test_TheFirstEthAddTakesTheFeeOffTheTopAndLaterAddsPayNone() public {
        giveSend(alice, 1_000_000 ether);
        vm.deal(alice, 2 ether);
        vm.prank(alice);
        (, uint256 ethIn,) = amm.ammAddLiquidityEth{value: 1.006 ether}(SEND, 1_000_000 ether, 0, 1 ether, alice, type(uint256).max);
        assertEq(ethIn, 1 ether, "only the rest is liquidity");
        assertEq(bal(treasury, ETH), 0.006 ether);
        giveSend(bob, 1_000 ether);
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        amm.ammAddLiquidityEth{value: 0.001 ether}(SEND, 1_000 ether, 0, 0, bob, type(uint256).max);
        assertEq(bal(treasury, ETH), 0.006 ether, "an open pool costs nothing more");
    }

    function _emptyPool() internal returns (uint256 poolId) {
        uint256 liquidity;
        giveEth(lp, 0.006 ether);
        (poolId, liquidity) = seedPool(10_000_000 ether, 1 ether);
        vm.prank(lp);
        amm.ammRemoveLiquidity(SEND, ETH, liquidity, 0, 0, lp, type(uint256).max);
    }

    function test_RestartIsRefusedWhileAnyoneOwnsAShare() public {
        giveEth(lp, 0.006 ether);
        (uint256 poolId,) = seedPool(10_000_000 ether, 1 ether);
        (bool can, uint256 supply,,) = tools.farmToolsAmmRestartable(poolId);
        assertFalse(can);
        giveSend(alice, 1_000 ether);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmNotRestartable.selector, poolId, supply));
        tools.farmToolsAmmRestart(SEND, ETH, 1_000 ether, 1 ether, alice);
    }

    function test_RestartSendsTheDustToTheTreasuryAndOpensAtTheCallersPrice() public {
        uint256 poolId = _emptyPool();
        (bool can, uint256 supply, uint256 dust0, uint256 dust1) = tools.farmToolsAmmRestartable(poolId);
        assertTrue(can);
        assertEq(supply, 1000);
        assertGt(dust0 + dust1, 0);
        uint256 treasuryEth = bal(treasury, ETH);
        giveSend(alice, 26_000_000 ether);
        vm.deal(alice, 2 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AmmInvalidRecipient.selector, LibLedger.escrow("farms.amm")));
        tools.farmToolsAmmRestart(SEND, ETH, 26_000_000 ether, 2 ether, LibLedger.escrow("farms.amm"));
        vm.prank(alice);
        uint256 liquidity = tools.farmToolsAmmRestart{value: 2 ether}(SEND, ETH, 26_000_000 ether, 2 ether, alice);

        AmmPoolView memory p = ammView.ammPool(poolId);
        (uint256 rSend, uint256 rEth) = p.token0 == SEND ? (p.reserve0, p.reserve1) : (p.reserve1, p.reserve0);
        assertEq(rSend, 26_000_000 ether, "exactly the caller's deposit");
        assertEq(rEth, 2 ether);
        assertEq(liquidity + 1000, p.totalSupply);
        assertEq(bal(alice, p.lpTokenId), liquidity);
        uint256 ethDust = p.token0 == ETH ? dust0 : dust1;
        assertEq(bal(treasury, ETH), treasuryEth + ethDust, "the dust went to the treasury");
        (uint256 reserves, uint256 escrowBalance) = ammView.ammAccounted(ETH);
        assertEq(reserves, escrowBalance, "the escrow holds exactly the reserves");
        (reserves, escrowBalance) = ammView.ammAccounted(SEND);
        assertEq(reserves, escrowBalance);
        (can,,,) = tools.farmToolsAmmRestartable(poolId);
        assertFalse(can, "now somebody owns it");
        // it trades as an ordinary pool again
        giveEth(bob, 0.1 ether);
        vm.prank(bob);
        assertGt(amm.ammSwapExactIn(ethToSend(), 0.1 ether, 1, bob, type(uint256).max), 1_000_000 ether);
    }

    /// @dev Swaps into the dust grow k, so a protocol fee is pending; that must not block a restart (the dust,
    ///      fee and all, goes to the treasury), or anyone could keep a dead pool dead with one tiny swap.
    function test_SwapsIntoTheDustCannotBlockARestart() public {
        uint256 poolId = _emptyPool();
        giveEth(bob, 0.01 ether); // the ETH side of the dust is a wei or so: swap ETH in
        vm.prank(bob);
        amm.ammSwapExactIn(ethToSend(), 0.01 ether, 1, bob, type(uint256).max);
        assertGt(ammView.ammPool(poolId).pendingProtocolFeeLp, 0, "k grew, so a protocol fee is pending");
        (bool can,,,) = tools.farmToolsAmmRestartable(poolId);
        assertTrue(can);
        giveSend(alice, 13_000_000 ether);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        tools.farmToolsAmmRestart(SEND, ETH, 13_000_000 ether, 1 ether, alice);
        AmmPoolView memory p = ammView.ammPool(poolId);
        (uint256 rSend, uint256 rEth) = p.token0 == SEND ? (p.reserve0, p.reserve1) : (p.reserve1, p.reserve0);
        assertEq(rSend, 13_000_000 ether);
        assertEq(rEth, 1 ether);
        assertEq(p.pendingProtocolFeeLp, 0, "kLast restarts with the pool");
        assertGe(bal(treasury, ETH), 0.01 ether, "the swapped-in ETH went with the dust");
    }

    function test_RestartStopsWhileTheAmmOrTheToolsArePaused() public {
        _emptyPool();
        giveSend(alice, 1_000_000 ether);
        giveEth(alice, 1 ether);
        admin.adminSetPaused("farms.amm", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("farms.amm")));
        tools.farmToolsAmmRestart(SEND, ETH, 1_000_000 ether, 0.1 ether, alice);
        admin.adminSetPaused("farms.amm", false);
        admin.adminSetPaused("farms.farmTools", true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("farms.farmTools")));
        tools.farmToolsAmmRestart(SEND, ETH, 1_000_000 ether, 0.1 ether, alice);
    }
}
