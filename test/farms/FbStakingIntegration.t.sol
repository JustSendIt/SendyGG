// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FbWorldFixture} from "./base/FbWorldFixture.sol";
import {RevenueEpochView} from "../../contracts/farms/libraries/LibSendRevenue.sol";
import {LibSendReferral, ReferralInfoView} from "../../contracts/farms/libraries/LibSendReferral.sol";

/// @dev Revenue epochs against the REAL staking module (Revenue.t.sol uses
///      voting-power mocks). The `stakeTotalVotingPowerAt` denominator and the
///      per-account snapshots agree through a ledger transfer and adoption, a
///      lapsed lock, a same-second stake and an exit after the cut.
contract RevenueRealStakingTest is FbWorldFixture {
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave");

    function setUp() public {
        setUpWorldWithStaking();
    }

    function _lock(address who, uint256 amount, uint256 duration) internal returns (uint256 id) {
        giveSend(who, amount);
        vm.prank(who);
        id = stake.stakeLock(amount, duration);
    }

    function test_SnapshotSharesAddUpToTheEpochWithRealStaking() public {
        uint256 a = _lock(alice, 10_000e18, 365 days);
        _lock(bob, 5_000e18, 4 * 365 days);
        uint256 c = _lock(carol, 2_000e18, 7 days);
        vm.warp(block.timestamp + 1 hours);
        // alice hands her position to dave by a plain ledger transfer; dave adopts it
        uint256 aId = stakeView.stakeLedgerId(a);
        vm.prank(alice);
        ledger.transfer(dave, aId, 1);
        vm.prank(dave);
        stake.stakeSync(a);

        giveEth(stranger, 3 ether);
        vm.prank(stranger);
        revenue.revenueDeposit(3 ether);
        // carol's 7-day lock lapses before the cut, with no staking activity after it
        vm.warp(block.timestamp + 8 days);
        // a same-second stake right before the cut must not count
        _lock(stranger, 1_000e18, 7 days);
        uint256 epoch = revenue.revenueDistribute();
        RevenueEpochView memory e = revenue.revenueEpochAt(epoch);

        address[5] memory who = [alice, bob, carol, dave, stranger];
        uint256 sum;
        for (uint256 i; i < 5; ++i) {
            sum += stakeView.stakeVotingPowerAt(who[i], e.timestamp);
        }
        assertEq(sum, e.totalLocked, "accounts at the snapshot add up to the total");
        assertEq(stakeView.stakeVotingPowerAt(carol, e.timestamp), 0, "a lapsed lock has no power");
        assertEq(stakeView.stakeVotingPowerAt(stranger, e.timestamp), 0, "a same-second stake does not count");
        assertEq(stakeView.stakeVotingPowerAt(alice, e.timestamp), 0, "the adopted position counts for dave only");

        // positions closing after the cut keep their claims
        vm.warp(block.timestamp + 1 hours);
        vm.prank(carol);
        stakeExit.stakeWithdraw(c);
        uint256 claimed;
        for (uint256 i; i < 5; ++i) {
            vm.prank(who[i]);
            try revenue.revenueClaim() returns (uint256 amt) {
                claimed += amt;
            } catch {}
        }
        assertLe(claimed, e.totalETH, "claims stay within the epoch");
        assertGe(claimed, e.totalETH - 10, "only rounding dust is left");
        assertEscrowsBalanced();
    }
}

/// @dev The referral module's gas-capped veSEND read against the real staking
///      module, at the 50-position maximum and with cold storage, as on chain.
contract ReferralRealStakingTest is FbWorldFixture {
    address internal ref = makeAddr("ref");

    function setUp() public {
        setUpWorldWithStaking();
        seedPool(30_000_000e18, 10 ether);
    }

    function _positions(address who, uint256 n) internal {
        giveSend(who, n * 1_000e18); // the minimum stake
        vm.startPrank(who);
        for (uint256 i; i < n; ++i) {
            stake.stakeLock(1_000e18, 4 * 365 days);
        }
        vm.stopPrank();
    }

    /// @dev Regression, R3 (headroom): a referrer at the maximum 50 positions
    ///      costs ~491k gas to read cold, which left ~9k under the old 500k
    ///      cap: any growth in that read would silently disqualify heavy
    ///      referrers. The cap is now 1M.
    function test_RegressionPowerReadHasHeadroomUnderTheGasCap() public {
        _positions(ref, 50);
        vm.cool(diamond);
        uint256 g = gasleft();
        uint256 power = stakeView.stakeVotingPower(ref);
        uint256 used = g - gasleft();
        assertEq(power, 200_000e18);
        assertGt(used, 400_000, "the read is as heavy as measured");
        assertLt(used * 10, LibSendReferral.VOTING_POWER_GAS * 6, "at most 60% of the cap");
    }

    function test_ColdReferrerAtThePositionCapEarnsTheShare() public {
        _positions(ref, 50);
        vm.prank(alice);
        referral.referralSet(ref);
        giveEth(alice, 1 ether);
        vm.cool(diamond);
        vm.prank(alice);
        router.feeRouterSwap(ethToSend(), 1 ether, 0, alice, 100);
        ReferralInfoView memory v = referral.referralInfo(ref);
        assertEq(v.votingPower, 200_000e18);
        assertEq(v.pending, 0.001 ether, "20% of the 0.5% fee on 1 ETH");
    }
}
