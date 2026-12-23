// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbFixture} from "./base/FbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {RevenueInit, RevenueAlreadyInitialized} from "../../contracts/farms/init/RevenueInit.sol";
import {
    ITgRevenueEvents,
    RevenueEpochView,
    RevenueStatsView,
    RevenueConfigView,
    RevenueUserView,
    RevenueDistributeTooSoon,
    RevenueNothingToDistribute,
    RevenueAmountTooSmall,
    RevenueStakeTooLow,
    RevenueStakingPaused,
    RevenueNothingToClaim,
    RevenueTooManyUnclaimedEpochs,
    RevenueEpochNotFound,
    RevenueZeroAmount
} from "../../contracts/farms/libraries/LibSendRevenue.sol";

/// @dev Revenue with the shared MockVotingPowerFacet (power without history).
contract RevenueTest is FbFixture {
    bytes32 internal constant REV = "farms.revenue";

    function setUp() public {
        setUpTb(false);
        setPower(alice, 30_000 ether);
        setPower(bob, 10_000 ether);
    }

    function _deposit(uint256 amount) internal {
        vm.deal(stranger, amount);
        vm.prank(stranger);
        revenue.revenueDeposit{value: amount}(amount);
    }

    function test_DepositsFillTheInbox() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgRevenueEvents.RevenueReceived(stranger, 2 ether);
        _deposit(2 ether);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        revenue.revenueDeposit(1 ether); // from ledger ETH, no msg.value
        RevenueStatsView memory st = revenue.revenueStats();
        assertEq(st.inbox, 3 ether);
        assertEq(st.totalReceived, 3 ether);
        assertEq(st.escrow, LibLedger.escrow(REV));
        vm.expectRevert(RevenueZeroAmount.selector);
        revenue.revenueDeposit(0);
        assertEscrowsBalanced();
    }

    function test_EpochSplitsProRataBySnapshotPower() public {
        _deposit(4 ether);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgRevenueEvents.RevenueEpochDistributed(0, 4 ether, 40_000 ether, START - 1);
        vm.prank(stranger);
        assertEq(revenue.revenueDistribute(), 0);
        RevenueEpochView memory e = revenue.revenueEpochAt(0);
        assertEq(e.totalETH, 4 ether);
        assertEq(e.totalLocked, 40_000 ether);
        assertEq(e.timestamp, START - 1, "snapshot at block.timestamp - 1, as in the source");
        assertEq(revenue.revenueStats().inbox, 0);
        RevenueUserView memory u = revenue.revenueUserState(alice);
        assertEq(u.pending, 3 ether);
        assertEq(u.epochsScanned, 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgRevenueEvents.RevenueClaimed(alice, 3 ether, 0, 1);
        vm.prank(alice);
        assertEq(revenue.revenueClaim(), 3 ether);
        vm.prank(bob);
        assertEq(revenue.revenueClaim(), 1 ether);
        assertEq(bal(alice, ETH), 3 ether);
        assertEq(bal(bob, ETH), 1 ether);
        assertEq(revenue.revenueClaimedIn(alice, 0), 3 ether);
        assertEq(revenue.revenueEpochAt(0).claimed, 4 ether);
        assertEq(revenue.revenueUserState(alice).nextEpoch, 1);
        assertEq(revenue.revenueUserState(alice).totalClaimed, 3 ether);
        vm.prank(alice);
        vm.expectRevert(RevenueNothingToClaim.selector);
        revenue.revenueClaim();
        assertEscrowsBalanced();
    }

    function test_DistributionRules() public {
        vm.expectRevert(RevenueNothingToDistribute.selector);
        revenue.revenueDistribute();
        _deposit(0.5 ether);
        vm.expectRevert(abi.encodeWithSelector(RevenueAmountTooSmall.selector, 0.5 ether, 1 ether));
        revenue.revenueDistribute();
        _deposit(0.5 ether);
        setPower(alice, 0);
        setPower(bob, 9_999 ether);
        vm.expectRevert(abi.encodeWithSelector(RevenueStakeTooLow.selector, 9_999 ether, 10_000 ether));
        revenue.revenueDistribute();
        setPower(bob, 10_000 ether);
        revenue.revenueDistribute();
        _deposit(1 ether);
        vm.expectRevert(abi.encodeWithSelector(RevenueDistributeTooSoon.selector, START + 4 hours));
        revenue.revenueDistribute();
        vm.warp(START + 4 hours);
        assertEq(revenue.revenueDistribute(), 1);
        assertEq(revenue.revenueEpochCount(), 2);
        assertEq(revenue.revenueStats().nextDistributeAt, START + 8 hours);
        vm.expectRevert(abi.encodeWithSelector(RevenueEpochNotFound.selector, 2));
        revenue.revenueEpochAt(2);
    }

    function test_StakingPauseHoldsEpochsBack() public {
        _deposit(1 ether);
        admin.adminSetPaused("farms.staking", true);
        vm.expectRevert(RevenueStakingPaused.selector);
        revenue.revenueDistribute();
        admin.adminSetPaused("farms.staking", false);
        revenue.revenueDistribute();
    }

    function test_PauseBlocksEntriesNotClaims() public {
        _deposit(4 ether);
        revenue.revenueDistribute();
        admin.adminSetPaused(REV, true);
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, REV));
        revenue.revenueDeposit{value: 1 ether}(1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, REV));
        revenue.revenueDistribute();
        vm.prank(alice);
        assertEq(revenue.revenueClaim(), 3 ether, "claims stay open");
    }

    /// @dev Regression, distributor issue 2: the source's dust sweep, excess
    ///      withdrawal and emergency withdrawal sent every un-epoched wei to
    ///      the treasury. Here un-epoched revenue only ever becomes an epoch:
    ///      it waits through a year with no stakers and then goes to them.
    function test_RegressionUnepochedRevenueCannotBeSwept() public {
        setPower(alice, 0);
        setPower(bob, 0);
        _deposit(5 ether);
        vm.expectRevert(abi.encodeWithSelector(RevenueStakeTooLow.selector, 0, 10_000 ether));
        revenue.revenueDistribute();
        vm.warp(START + 365 days);
        assertEq(revenue.revenueStats().inbox, 5 ether);
        assertEq(bal(LibLedger.escrow(REV), ETH), 5 ether, "still in the revenue escrow");
        assertEq(bal(owner, ETH), 0, "nothing reached the owner/treasury");
        setPower(carolOf(), 10_000 ether);
        revenue.revenueDistribute();
        vm.prank(carolOf());
        assertEq(revenue.revenueClaim(), 5 ether);
    }

    function carolOf() internal returns (address) {
        return makeAddr("carol");
    }

    function test_ClaimUpToPagesThroughEpochs() public {
        for (uint256 i; i < 5; ++i) {
            if (i > 0) vm.warp(block.timestamp + 4 hours);
            _deposit(4 ether);
            revenue.revenueDistribute();
        }
        vm.prank(alice);
        assertEq(revenue.revenueClaimUpTo(2), 6 ether);
        assertEq(revenue.revenueUserState(alice).nextEpoch, 2);
        vm.prank(alice);
        assertEq(revenue.revenueClaimUpTo(1_000), 9 ether, "capped at 250, here the 3 left");
        vm.prank(alice);
        vm.expectRevert(RevenueNothingToClaim.selector);
        revenue.revenueClaimUpTo(10);
    }

    function test_MoreThan250UnclaimedEpochsNeedClaimUpTo() public {
        for (uint256 i; i < 251; ++i) {
            if (i > 0) vm.warp(block.timestamp + 4 hours);
            _deposit(1 ether);
            revenue.revenueDistribute();
        }
        RevenueUserView memory u = revenue.revenueUserState(bob);
        assertTrue(u.more);
        assertEq(u.epochsScanned, 250);
        assertEq(u.pending, 250 * 0.25 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RevenueTooManyUnclaimedEpochs.selector, 251));
        revenue.revenueClaim();
        vm.prank(bob);
        assertEq(revenue.revenueClaimUpTo(250), 250 * 0.25 ether);
        vm.prank(bob);
        assertEq(revenue.revenueClaim(), 0.25 ether);
    }

    function test_NoPowerAtTheSnapshotSkipsTheEpoch() public {
        _deposit(4 ether);
        revenue.revenueDistribute();
        address carol = makeAddr("carol");
        vm.prank(carol);
        assertEq(revenue.revenueClaim(), 0, "nothing owed: the cursor moves on");
        assertEq(revenue.revenueUserState(carol).nextEpoch, 1);
    }

    function test_ConfigAndInit() public {
        RevenueConfigView memory c = revenue.revenueConfig();
        assertEq(c.minDistributeInterval, 4 hours);
        assertEq(c.minDistributeAmount, 1 ether);
        assertEq(c.minDistributeStake, 10_000 ether);
        assertEq(c.maxClaimEpochs, 250);
        RevenueInit again = new RevenueInit();
        vm.expectRevert(RevenueAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(RevenueInit.initRevenue, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initRevenue();
    }

    /// @dev Claims never exceed the epoch, and each is total * power / sum.
    function testFuzz_ProRataClaims(uint64 pa, uint64 pb, uint64 pc, uint96 amount) public {
        address carol = makeAddr("carol");
        uint256 a = bound(pa, 0, 1e30);
        uint256 b = bound(pb, 0, 1e30);
        uint256 c = bound(pc, 10_000 ether, 1e30);
        setPower(alice, a);
        setPower(bob, b);
        setPower(carol, c);
        uint256 total = bound(amount, 1 ether, 1_000 ether);
        _deposit(total);
        revenue.revenueDistribute();
        uint256 sum = a + b + c;
        uint256 paid;
        address[3] memory who = [alice, bob, carol];
        uint256[3] memory power = [a, b, c];
        for (uint256 i; i < 3; ++i) {
            vm.prank(who[i]);
            uint256 got = revenue.revenueClaim();
            assertEq(got, (total * power[i]) / sum);
            paid += got;
        }
        assertLe(paid, total);
        assertEscrowsBalanced();
    }
}

/// @dev Revenue with MockFbVotingPowerFacet, whose power has history, for the
///      snapshot rules.
contract RevenueSnapshotTest is FbFixture {
    function setUp() public {
        setUpTb(true);
        setPowerTb(alice, 10_000 ether);
        setPowerTb(bob, 10_000 ether);
    }

    function _deposit(uint256 amount) internal {
        vm.deal(stranger, amount);
        vm.prank(stranger);
        revenue.revenueDeposit{value: amount}(amount);
    }

    /// @dev Regression, distributor issue 1: the source refused claims from
    ///      anyone without live voting power (or within 7 days of lock end),
    ///      so unstaking before claiming lost every unclaimed epoch. Claim
    ///      rights now come from power at each epoch's snapshot.
    function test_RegressionUnstakingBeforeClaimingKeepsTheRevenue() public {
        vm.warp(START + 1);
        _deposit(2 ether);
        revenue.revenueDistribute();
        vm.warp(START + 4 hours + 1);
        _deposit(2 ether);
        revenue.revenueDistribute();
        vm.warp(START + 30 days);
        setPowerTb(alice, 0); // alice unstakes her whole position
        assertEq(votesTb.stakeVotingPower(alice), 0);
        vm.prank(alice);
        assertEq(revenue.revenueClaim(), 2 ether, "both epochs she was in");
    }

    function test_PowerGainedAfterTheSnapshotDoesNotCount() public {
        vm.warp(START + 1);
        _deposit(2 ether);
        revenue.revenueDistribute();
        setPowerTb(bob, 10_000_000 ether); // after the snapshot (START), in the same block
        vm.warp(START + 2);
        vm.prank(bob);
        assertEq(revenue.revenueClaim(), 1 ether);
        vm.prank(alice);
        assertEq(revenue.revenueClaim(), 1 ether);
    }

    /// @dev The denominator is the total power at the snapshot, the same moment
    ///      the shares are read at, so power that leaves in the distribution
    ///      block neither inflates the other shares nor loses its own: every
    ///      holder at the snapshot is paid in full and the epoch adds up.
    function test_RegressionSnapshotTotalKeepsSharesAtOneHundredPercent() public {
        vm.warp(START + 1);
        setPowerTb(bob, 0); // leaves in the distribution block: total now 10,000e18, 20,000e18 at the snapshot
        _deposit(2 ether);
        revenue.revenueDistribute();
        assertEq(revenue.revenueEpochAt(0).totalLocked, 20_000 ether);
        vm.prank(alice);
        assertEq(revenue.revenueClaim(), 1 ether);
        vm.prank(bob);
        assertEq(revenue.revenueClaim(), 1 ether, "bob held power at the snapshot");
        assertEq(revenue.revenueEpochAt(0).claimed, 2 ether);
        assertEscrowsBalanced();
    }
}
