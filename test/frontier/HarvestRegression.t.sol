// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrF4Fixture} from "./FrF4Fixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import "../../contracts/frontier/libraries/LibFrHarvest.sol";

/// @dev Regressions of the review of the Harvest Silo. Before the fix, shares
///      were priced on LP only while the SEND the farm owed the silo was not
///      counted, so a deposit just before a harvest took most of the yield
///      and a withdrawal just before one forfeited it. Now every call collects
///      the farm's SEND first and a share is a claim on it too (a deposit buys
///      its part at par), so neither can happen.
contract HarvestRegressionTest is FrF4Fixture {
    uint256 internal poolId;
    uint256 internal lpId;
    uint256 internal f1;
    uint256 internal siloId;
    address internal sniper = makeAddr("sniper");

    function setUp() public {
        setUpF4();
        (poolId,) = seedPool(1_320_000_000 ether, 100 ether);
        bootstrapTwap(poolId);
        lpId = amm.ammLpTokenId(poolId);
        f1 = farmAdmin.farmAdd(lpId, 100);
        ownerSend(10_000_000 ether);
        farmAdmin.farmNotifyReward(604_800 ether, 7 days);
        siloId = siloAdmin.harvestOpenSilo(f1);
        vm.startPrank(lp);
        ledger.transfer(alice, lpId, 4e21);
        ledger.transfer(bob, lpId, 4e21);
        ledger.transfer(sniper, lpId, 36e21);
        vm.stopPrank();
    }

    function later(uint256 dt) internal {
        vm.warp(block.timestamp + dt);
        for (uint256 i; i < 4; ++i) {
            keeperUpdate(poolId, 15 minutes);
        }
    }

    /// Alice is the silo's only depositor for a whole day. A sniper deposits
    /// 9x her stake, runs the harvest and withdraws, all in one block. The LP
    /// her day of farming produced stays hers; the sniper gains only what the
    /// SEND he had to pay in pooled.
    function test_JustInTimeDepositCannotSnipeTheHarvest() public {
        vm.prank(alice);
        silo.harvestDeposit(siloId, 4e21);
        later(1 days);

        // control: what alice's day yields with nobody else around
        uint256 snap = vm.snapshotState();
        vm.prank(stranger);
        silo.harvestRun(siloId, 0, 0);
        vm.prank(alice);
        (uint256 aloneLp,,) = silo.harvestWithdraw(siloId, 4e21);
        vm.revertToState(snap);

        // the sniper, in one block: he must bring his part of the waiting SEND
        HarvestQuote memory q = siloView.harvestPreviewDeposit(siloId, 36e21);
        assertGt(q.send, 0, "a deposit buys into the SEND already waiting");
        giveSend(sniper, q.send);
        uint256 sendIn;
        uint256 minted;
        uint256 out;
        uint256 sendOut;
        vm.startPrank(sniper);
        {
            uint256 shares;
            (shares, sendIn,) = silo.harvestDeposit(siloId, 36e21);
            minted = silo.harvestRun(siloId, 0, 0);
            (out, sendOut,) = silo.harvestWithdraw(siloId, shares);
        }
        vm.stopPrank();
        vm.prank(alice);
        (uint256 aliceLp,,) = silo.harvestWithdraw(siloId, 4e21);

        emit log_named_uint("alice LP gain alone", aloneLp - 4e21);
        emit log_named_uint("alice LP gain with the sniper", aliceLp - 4e21);
        emit log_named_uint("minted in the sniped run", minted);
        emit log_named_uint("sniper SEND paid in", sendIn);
        emit log_named_uint("sniper LP gain", out - 36e21);
        emit log_named_uint("sniper SEND (tip)", bal(sniper, SEND));
        // alice keeps what her day produced (the bigger swap moves the price a
        // hair more, so at most 1% less LP per SEND)
        assertGe(aliceLp - 4e21, ((aloneLp - 4e21) * 99) / 100, "alice keeps her harvest");
        // the sniper's LP comes from his own SEND: his 9/10 of what was pooled at most
        assertLe(out - 36e21, (minted * 9) / 10 + 1, "the sniper gains only what his own SEND pooled");
        assertLe(sendOut, sendIn, "and leaves with no more SEND than he paid in");
    }

    /// The mirror case: whoever leaves before a harvest takes their part of
    /// the farm's SEND along, and whoever stays inherits none of it.
    function test_LeavingBeforeAHarvestKeepsYourSend() public {
        vm.prank(alice);
        silo.harvestDeposit(siloId, 4e21);
        vm.prank(bob);
        silo.harvestDeposit(siloId, 4e21);
        later(1 days);
        uint256 pending = siloView.harvestPreview(siloId).pending;
        uint256 net = pending - (pending * 300) / 10_000 - (pending * 50) / 10_000;
        vm.prank(bob);
        (uint256 lpOut, uint256 sendOut,) = silo.harvestWithdraw(siloId, 4e21);
        assertEq(lpOut, 4e21);
        assertApproxEqAbs(sendOut, net / 2, 2, "bob takes half the farm's SEND with him");
        assertEq(bal(bob, SEND), sendOut);
        assertApproxEqAbs(siloView.harvestAccount(siloId, alice).send, net / 2, 2, "alice keeps only her half");
        // alice's harvest pools only her half
        vm.prank(stranger);
        silo.harvestRun(siloId, 0, 0);
        vm.prank(alice);
        (, uint256 aliceSend,) = silo.harvestWithdraw(siloId, 4e21);
        assertLe(aliceSend, net / 2, "nothing of bob's was left behind for her");
    }
}
