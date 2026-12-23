// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {MockVotingPowerFacet} from "../../contracts/mocks/MockVotingPowerFacet.sol";
import {GrantFacet} from "../../contracts/farms/GrantFacet.sol";
import {GrantPayFacet} from "../../contracts/farms/GrantPayFacet.sol";
import {GrantViewFacet} from "../../contracts/farms/GrantViewFacet.sol";
import "../../contracts/farms/libraries/LibSendGrant.sol";

/// @dev Regressions for the rolling-cap ring (R4 review, F3). The ring counts
///      PAYMENTS and refuses to evict one still inside the 30-day window; with
///      milestones a grant pays up to ten times. Ten approved grants of one
///      0.01 ETH milestone and nine 1-wei ones filled the old 99-entry ring and
///      starved every other approved grant until it lapsed. Now every
///      milestone pays at least 0.01 ETH / 100,000 SEND per asset it pays, and the
///      ring holds 50 grants x 10 milestones of payments.
contract GrantRingTest is FcBase {
    GrantFacet internal g;
    GrantPayFacet internal pay;
    GrantViewFacet internal gv;
    MockVotingPowerFacet internal vp;

    address internal funder = makeAddr("funder");
    address internal honest = makeAddr("honest");
    address internal honestRecipient = makeAddr("honestRecipient");
    address internal manyRecipient = makeAddr("manyRecipient");
    address internal v1 = makeAddr("v1");
    address internal v2 = makeAddr("v2");
    address internal v3 = makeAddr("v3");

    uint256 internal constant ETH = LibLedger.ETH;

    function setUp() public {
        setUpTc();
        cutVotingPower();
        vp = MockVotingPowerFacet(diamond);
        vp.mockSetVotingPower(honest, 1000e18);
        vp.mockSetVotingPower(v1, 100_000e18);
        vp.mockSetVotingPower(v2, 100_000e18);
        vp.mockSetVotingPower(v3, 100_000e18);
        cutGrant();
        g = GrantFacet(diamond);
        pay = GrantPayFacet(diamond);
        gv = GrantViewFacet(diamond);
        giveEth(funder, 100 ether);
        vm.prank(funder);
        g.grantFund(100 ether, 0);
        giveSend(honest, 1_000_000 ether); // the 420,690 SEND fee
    }

    function _plan(uint256 each) internal pure returns (LibSendGrant.MilestonePlan[] memory p) {
        p = new LibSendGrant.MilestonePlan[](10);
        for (uint256 i; i < 10; ++i) {
            p[i] = LibSendGrant.MilestonePlan(each, 0, 0);
        }
    }

    function _approveAll(uint256[] memory ids) internal {
        vm.warp(block.timestamp + 1 days);
        for (uint256 i; i < ids.length; ++i) {
            vm.prank(v1);
            g.grantVote(ids[i], true);
            vm.prank(v2);
            g.grantVote(ids[i], true);
            vm.prank(v3);
            g.grantVote(ids[i], true);
        }
        vm.warp(gv.grantAt(ids[0]).deadline + 1);
        for (uint256 i; i < ids.length; ++i) {
            g.grantFinalize(ids[i]);
        }
    }

    function test_RegressionDustMilestonesAreRefused() public {
        LibSendGrant.MilestonePlan[] memory p = _plan(1); // 1 wei each
        p[0].eth = 0.01 ether; // the old rule only checked the 0.01 total
        vm.prank(honest);
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneTooSmall.selector, 1, 1, 1, 0.01 ether));
        g.grantPropose(manyRecipient, "dust", p);
        LibSendGrant.MilestonePlan[] memory s = new LibSendGrant.MilestonePlan[](2);
        s[0] = LibSendGrant.MilestonePlan(0, 100_000 ether, 0);
        s[1] = LibSendGrant.MilestonePlan(1 ether, 1, 0);
        vm.prank(honest);
        vm.expectRevert(abi.encodeWithSelector(GrantMilestoneTooSmall.selector, 1, 2, 1, 100_000 ether));
        g.grantPropose(manyRecipient, "dust", s);
    }

    /// @dev 50 approved grants of 10 minimum milestones each all pay inside
    ///      one 30-day window (500 payments); the old ring stopped at 99.
    function test_RegressionTheRingHoldsFiftyGrantsOfTenMilestones() public {
        assertEq(gv.grantConfig().maxRollingPayments, 500);
        assertEq(gv.grantConfig().minMilestoneEth, 0.01 ether);
        assertEq(gv.grantConfig().minMilestoneSend, 100_000 ether); // 0.01 ETH at 10,000,000 SEND/ETH
        uint256[] memory ids = new uint256[](50);
        for (uint256 i; i < 49; ++i) {
            address p = address(uint160(0xD00D00 + i));
            vp.mockSetVotingPower(p, 1000e18);
            giveSend(p, 1_000_000 ether);
            vm.prank(p);
            ids[i] = g.grantPropose(manyRecipient, "small steps", _plan(0.01 ether));
        }
        vm.prank(honest);
        ids[49] = g.grantPropose(honestRecipient, "a real grant", _plan(0.5 ether));
        _approveAll(ids);

        vm.warp(gv.grantAt(ids[0]).deadline + 3 days);
        for (uint256 i; i < 50; ++i) {
            for (uint256 m; m < 10; ++m) {
                pay.grantRelease(ids[i]);
            }
        }
        assertEq(bal(manyRecipient, ETH), 49 * 10 * 0.01 ether);
        assertEq(bal(honestRecipient, ETH), 5 ether, "the 500th payment of the window still goes through");
    }
}
