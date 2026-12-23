// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {MockVotingPowerFacet} from "../../contracts/mocks/MockVotingPowerFacet.sol";
import {BountyFacet} from "../../contracts/farms/BountyFacet.sol";
import {BountyViewFacet} from "../../contracts/farms/BountyViewFacet.sol";
import "../../contracts/farms/libraries/LibSendBounty.sol";

/// @dev Regression (R4 review, F2): the last-24-hour freeze protected a leader
///      "established" by votes alone (>= 30,000e18) even with fewer than 3
///      voters, so it could never be paid. One 30,000e18 sock vote placed just
///      before the freeze froze out a challenger that did qualify, and the
///      bounty ended in a stale refund to the creator. Established now means
///      the leader qualifies for payout (votes AND voters).
contract BountyFreezeTest is FcBase {
    BountyFacet internal b;
    BountyViewFacet internal bv;
    MockVotingPowerFacet internal vp;

    address internal creator = makeAddr("creator");
    address internal sockEntrant = makeAddr("sockEntrant"); // the creator's second wallet
    address internal sockWhale = makeAddr("sockWhale"); // the creator's third wallet
    address internal artist = makeAddr("artist"); // the honest entrant
    address internal v1 = makeAddr("v1");
    address internal v2 = makeAddr("v2");
    address internal v3 = makeAddr("v3");

    uint256 internal constant ETH = LibLedger.ETH;

    function setUp() public {
        setUpTc();
        cutVotingPower();
        vp = MockVotingPowerFacet(diamond);
        vp.mockSetVotingPower(sockEntrant, 5_000e18);
        vp.mockSetVotingPower(artist, 5_000e18);
        vp.mockSetVotingPower(sockWhale, 30_000e18); // ~7,500 SEND locked for 4 years
        vp.mockSetVotingPower(v1, 20_000e18);
        vp.mockSetVotingPower(v2, 20_000e18);
        vp.mockSetVotingPower(v3, 20_000e18);
        cutBounty();
        b = BountyFacet(diamond);
        bv = BountyViewFacet(diamond);
        giveEth(creator, 10 ether);
    }

    /// @dev Junk entry 0 leads with one 30,000e18 vote cast a second before the
    ///      freeze; the real entry 1 then gets 60,000e18 from 3 voters in it.
    function _game() internal returns (uint256 id) {
        vm.prank(creator);
        id = b.bountyCreate("Best meme", block.timestamp + 7 days, ETH, 5 ether);
        vm.prank(sockEntrant);
        b.bountySubmit(id, "junk");
        vm.prank(artist);
        b.bountySubmit(id, "ipfs://real-work");
        vm.warp(START + 7 days - 1 days - 1);
        vm.prank(sockWhale);
        b.bountyVote(id, 0);
        vm.warp(START + 7 days - 12 hours);
        vm.prank(v1);
        b.bountyVote(id, 1);
        vm.prank(v2);
        b.bountyVote(id, 1);
        vm.prank(v3);
        b.bountyVote(id, 1);
    }

    function test_RegressionAnUnqualifiedLeaderDoesNotFreezeOutAQualifiedEntry() public {
        uint256 id = _game();
        assertEq(bv.bountyAt(id).topSubmission, 1, "the qualifying entry takes the lead in the freeze");
        vm.warp(START + 9 days);
        vm.prank(creator);
        b.bountyComplete(id);
        assertEq(bal(artist, ETH), 5 ether);
    }

    function test_RegressionNoStaleRefundWhileAnEntryQualifies() public {
        uint256 id = _game();
        vm.warp(START + 7 days + 32 days);
        vm.expectRevert(BountyWinnerExists.selector);
        b.bountyRefundStale(id);
    }

    /// @dev A qualified leader is still protected in the last 24 hours.
    function test_AQualifiedLeaderStillHoldsTheFreeze() public {
        vm.prank(creator);
        uint256 id = b.bountyCreate("Best meme", block.timestamp + 7 days, ETH, 5 ether);
        vm.prank(artist);
        b.bountySubmit(id, "first");
        vm.prank(sockEntrant);
        b.bountySubmit(id, "late flip");
        vm.prank(v1);
        b.bountyVote(id, 0);
        vm.prank(v2);
        b.bountyVote(id, 0); // 40,000e18 from 2 voters: not yet qualified
        vm.warp(START + 7 days - 1 days - 1);
        vm.prank(v3);
        b.bountyVote(id, 0); // 60,000e18 from 3 voters: qualified before the freeze
        vp.mockSetVotingPower(makeAddr("w2"), 70_000e18);
        vm.warp(START + 7 days - 12 hours);
        vm.prank(makeAddr("w2"));
        b.bountyVote(id, 1); // 70,000e18 in the freeze
        assertEq(bv.bountyAt(id).topSubmission, 0);
    }
}
