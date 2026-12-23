// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FaBase} from "./FaBase.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {RevenueFacet} from "../../contracts/farms/RevenueFacet.sol";
import {RevenueInit} from "../../contracts/farms/init/RevenueInit.sol";
import "../../contracts/farms/libraries/LibSendRevenue.sol";

/// @dev Stranded revenue (R4 review) and its roll-over, on the REAL staking
///      module. An epoch is split over the total voting power at its
///      snapshot, but a position counts in an account's history only while it
///      is recorded for that account (staking's lazily repaired voting index).
///      Weight that no account records (a record dropped by `stakeSync` after
///      a plain transfer the new holder has not adopted, a holder over the
///      50-record cap, a position sitting in a module escrow whose old record
///      was dropped) is in the denominator and in nobody's claim: its share
///      stayed in the revenue escrow for good. `revenueRollOver` sends an
///      epoch's unclaimed remainder back to the inbox 52 weeks after its
///      distribution, to be shared among stakers again; never to the treasury.
contract RevenueRollOverTest is FaBase {
    RevenueFacet internal rev;
    uint256 internal pos;

    function setUp() public {
        setUpStaking();
        bytes4[] memory s = new bytes4[](8);
        s[0] = RevenueFacet.revenueDeposit.selector;
        s[1] = RevenueFacet.revenueDistribute.selector;
        s[2] = RevenueFacet.revenueClaim.selector;
        s[3] = RevenueFacet.revenueRollOver.selector;
        s[4] = RevenueFacet.revenueEpochAt.selector;
        s[5] = RevenueFacet.revenueStats.selector;
        s[6] = RevenueFacet.revenueConfig.selector;
        s[7] = RevenueFacet.revenueUserState.selector;
        cutIn(address(new RevenueFacet()), s, address(new RevenueInit()), abi.encodeCall(RevenueInit.initRevenue, ()));
        rev = RevenueFacet(diamond);

        lockAs(carol, 10_000 ether, MAX_LOCK);
        pos = lockAs(alice, 50_000 ether, MAX_LOCK);
        // Alice sells her position with a plain ledger transfer; anyone drops
        // her stale record; Bob, the buyer, has not adopted it yet.
        vm.prank(alice);
        ledger.transfer(bob, stakeId(pos), 1);
        vm.prank(stranger);
        stake.stakeSync(pos);
        vm.warp(block.timestamp + 1);
        _epoch(12 ether); // epoch 0
    }

    function _epoch(uint256 eth) internal {
        giveEth(dave, eth);
        vm.prank(dave);
        rev.revenueDeposit(eth);
        rev.revenueDistribute();
    }

    function _escrowBalanced() internal view {
        RevenueStatsView memory st = rev.revenueStats();
        assertEq(bal(LibLedger.escrow("farms.revenue"), ETH), st.inbox + st.unclaimed, "revenue escrow");
    }

    /// @dev The proof: 5/6 of the epoch is owed to nobody.
    function test_AnUnrecordedPositionsShareIsClaimedByNobody() public {
        assertEq(rev.revenueEpochAt(0).totalLocked, 60_000 ether * 4, "the total counts Bob's position");
        vm.prank(carol);
        assertEq(rev.revenueClaim(), 2 ether, "carol: 10k of 60k");
        vm.prank(alice);
        assertEq(rev.revenueClaim(), 0, "alice's record was dropped before the snapshot");
        vm.prank(bob);
        stake.stakeSync(pos); // adopting later does not reach back to the snapshot
        vm.prank(bob);
        assertEq(rev.revenueClaim(), 0);
        RevenueEpochView memory e = rev.revenueEpochAt(0);
        assertEq(e.totalETH - e.claimed, 10 ether, "stranded in the escrow");
        _escrowBalanced();
    }

    function test_TheRemainderRollsBackIntoTheInboxAfter52Weeks() public {
        vm.prank(carol);
        rev.revenueClaim();
        RevenueEpochView memory e = rev.revenueEpochAt(0);
        assertEq(e.rollOverAt, e.timestamp + 1 + 52 weeks);
        assertEq(rev.revenueConfig().rollOverDelay, 52 weeks);
        vm.warp(e.rollOverAt - 1);
        vm.expectRevert(abi.encodeWithSelector(RevenueRollOverTooEarly.selector, 0, e.rollOverAt));
        rev.revenueRollOver(0);

        vm.warp(e.rollOverAt);
        vm.expectEmit(true, true, true, true, diamond);
        emit ITgRevenueEvents.RevenueEpochRolledOver(0, 10 ether);
        vm.prank(stranger); // anyone
        assertEq(rev.revenueRollOver(0), 10 ether);
        RevenueStatsView memory st = rev.revenueStats();
        assertEq(st.inbox, 10 ether, "back in the inbox, not at the treasury");
        assertEq(st.totalRolledOver, 10 ether);
        assertEq(st.unclaimed, 0);
        assertEq(rev.revenueEpochAt(0).rolledOver, 10 ether);
        _escrowBalanced();
        vm.expectRevert(abi.encodeWithSelector(RevenueNothingToRollOver.selector, 0));
        rev.revenueRollOver(0);

        // Bob adopts; the next epoch shares the remainder among today's stakers.
        vm.prank(bob);
        stake.stakeSync(pos);
        vm.warp(block.timestamp + 1);
        rev.revenueDistribute();
        vm.prank(bob);
        uint256 toBob = rev.revenueClaim();
        vm.prank(carol);
        uint256 toCarol = rev.revenueClaim();
        assertEq(toBob + toCarol, 10 ether - 1, "redistributed (1 wei of rounding stays)");
        assertGt(toBob, toCarol);
        _escrowBalanced();
    }

    /// @dev A holder who never claimed within the year loses that epoch's share.
    function test_ARollOverForfeitsSharesNotClaimedWithinAYear() public {
        vm.warp(rev.revenueEpochAt(0).rollOverAt);
        assertEq(rev.revenueUserState(carol).pending, 2 ether);
        assertEq(rev.revenueRollOver(0), 12 ether, "carol's unclaimed 2 ETH rolls over too");
        assertEq(rev.revenueUserState(carol).pending, 0);
        vm.prank(carol);
        assertEq(rev.revenueClaim(), 0);
        _escrowBalanced();
    }

    function test_RollOverRefusesUnknownAndFullyClaimedEpochs() public {
        vm.expectRevert(abi.encodeWithSelector(RevenueEpochNotFound.selector, 1));
        rev.revenueRollOver(1);
        // epoch 1: everyone recorded, everyone claims
        vm.prank(bob);
        stake.stakeSync(pos);
        vm.warp(block.timestamp + 4 hours);
        _epoch(6 ether);
        vm.prank(bob);
        rev.revenueClaim();
        vm.prank(carol);
        rev.revenueClaim();
        RevenueEpochView memory e = rev.revenueEpochAt(1);
        vm.warp(e.rollOverAt);
        if (e.totalETH == e.claimed) {
            vm.expectRevert(abi.encodeWithSelector(RevenueNothingToRollOver.selector, 1));
            rev.revenueRollOver(1);
        } else {
            assertLt(rev.revenueRollOver(1), 2, "only rounding dust is left");
        }
    }
}
