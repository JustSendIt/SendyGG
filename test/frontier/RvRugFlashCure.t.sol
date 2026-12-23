// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RugEscrowBase} from "./RugEscrow.t.sol";
import "../../contracts/frontier/libraries/LibFrRugEscrow.sol";

/// @dev Regression for the review finding "a broken promise is cured by a
///      holding that exists for one moment": the team got the promised SEND
///      (or LP shares) back for a single transaction, a loan repaid in the
///      same call, confirmed the flag as mended, and returned it. If that
///      landed after the window closed, the promise could not be flagged
///      again and the whole escrow was released. A cure is now two-step:
///      it starts while the promise is kept and clears the flag only once a
///      confirm still finds it kept a whole day after the cure window, and
///      any confirm in that day that finds it broken breaches.
contract RvRugFlashCureTest is RugEscrowBase {
    /// @dev The finding's own scenario: flag near the window's end, then a
    ///      one-transaction holding at confirmation.
    function test_Regression_AOneMomentHoldingCannotCure() public {
        uint256 id = openEth(1);
        vm.warp(block.timestamp + 25 * DAY);
        dump(); // the team's share 50% -> 35%, promised 40%
        vm.prank(stranger);
        rug.rugEscrowFlag(id, 0);

        vm.warp(block.timestamp + 5 * DAY + 1); // the window is over, the flag past its cure window
        // one transaction: bob (any SEND lender) hands the SEND back, the team
        // tries to confirm the mend, starts a cure instead, and returns the SEND
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCureNotStarted.selector, 0));
        rug.rugEscrowConfirm(id, 0);
        vm.prank(team);
        uint256 matureAt = rug.rugEscrowCure(id, 0);
        assertEq(matureAt, block.timestamp + 1 days, "the cure ripens only a day later");
        vm.prank(team);
        ledger.transfer(bob, SEND, 3e26);

        // the flag still holds the escrow, and the next look finds the promise broken
        vm.expectRevert(abi.encodeWithSelector(RugEscrowFlagsPending.selector, 1));
        rug.rugEscrowRelease(id);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(stranger);
        assertTrue(rug.rugEscrowConfirm(id, 0), "breached, not cured");
        RugEscrowView memory v = views.rugEscrowGet(id);
        assertEq(uint8(v.status), uint8(RugEscrowStatus.Breached));
        assertEq(v.seized, 10 ether, "the whole escrow is held for the backers");
        uint256 before = bal(team, ETH);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowRelease(id);
        assertEq(bal(team, ETH), before, "the team takes nothing");
        assertBooks();
    }

    /// @dev Holding for a moment at both ends of the ripening day: any look
    ///      in between finds the promise broken, and that look breaches.
    function test_Regression_AOneMomentHoldingAtBothEndsIsCaughtBetween() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        vm.warp(block.timestamp + 3 * DAY);
        _flash(id, true); // starts the cure inside a one-moment holding
        vm.warp(block.timestamp + 12 hours); // a backer looks in, halfway
        vm.prank(alice);
        assertTrue(rug.rugEscrowConfirm(id, 0));
        // the second moment comes too late
        vm.warp(block.timestamp + 12 hours);
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowWrongStatus.selector, RugEscrowStatus.Active, RugEscrowStatus.Breached));
        rug.rugEscrowConfirm(id, 0);
    }

    /// @dev Re-curing cannot keep a flag hanging: the clock never restarts,
    ///      and the flag does not go stale, so a broken promise breaches
    ///      whenever anyone looks.
    function test_Regression_ReCuringCannotKeepAFlagPending() public {
        uint256 id = openEth(1);
        dump();
        rug.rugEscrowFlag(id, 0);
        _flash(id, true);
        uint256 matureAt = views.rugEscrowCovenant(id, 0).cureMatureAt;
        for (uint256 i; i < 3; ++i) {
            vm.warp(block.timestamp + 5 days);
            vm.prank(bob);
            ledger.transfer(team, SEND, 3e26);
            vm.prank(team);
            vm.expectRevert(abi.encodeWithSelector(RugEscrowAlreadyCuring.selector, 0, matureAt));
            rug.rugEscrowCure(id, 0);
            vm.prank(team);
            ledger.transfer(bob, SEND, 3e26);
        }
        assertEq(views.rugEscrowCovenant(id, 0).cureMatureAt, matureAt);
        vm.prank(stranger);
        assertTrue(rug.rugEscrowConfirm(id, 0), "still breachable 15 days on");
    }

    /// @dev The same with a promise on LP shares: liquidity added for one
    ///      transaction and taken out again cannot cure either.
    function test_Regression_ALiquidityFlashCannotCure() public {
        vm.prank(team);
        uint256 id = rug.rugEscrowOpen(terms(ETH, 10 ether, 30 * DAY, 1), pledge(LP, 7_000, team));
        vm.prank(team);
        ledger.transfer(stranger, LP, 200 ether); // 80% -> 60%, promised 70%
        rug.rugEscrowFlag(id, 0);
        vm.warp(block.timestamp + 3 * DAY);
        vm.prank(stranger);
        ledger.transfer(team, LP, 200 ether);
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(RugEscrowCureNotStarted.selector, 0));
        rug.rugEscrowConfirm(id, 0);
        vm.prank(team);
        rug.rugEscrowCure(id, 0);
        vm.prank(team);
        ledger.transfer(stranger, LP, 200 ether);
        vm.warp(block.timestamp + 1);
        assertTrue(rug.rugEscrowConfirm(id, 0));
    }

    /// @dev One transaction: the team holds the SEND back, optionally starts a cure, and returns it.
    function _flash(uint256 id, bool cure) internal {
        vm.prank(bob);
        ledger.transfer(team, SEND, 3e26);
        if (cure) {
            vm.prank(team);
            rug.rugEscrowCure(id, 0);
        }
        vm.prank(team);
        ledger.transfer(bob, SEND, 3e26);
    }
}
