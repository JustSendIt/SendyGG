// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrF4Fixture} from "./FrF4Fixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import "../../contracts/frontier/libraries/LibFrStream.sol";

/// @dev Regressions of the review of the Revenue Stream. Before the fix the
///      stream counted each ACCOUNT's veSEND until its earliest lock end, and
///      moving a position never touched the stream, so one position hopped
///      through several accounts was counted once per account. Now the stream
///      counts each POSITION: however it moves, it is one count, and only its
///      holder at claim time collects what it earned.
contract StreamRegressionTest is FrF4Fixture {
    uint256 internal constant YEAR = 365 days;

    function setUp() public {
        setUpF4();
        giveEth(owner, 1_000 ether);
    }

    function sync(uint256 id) internal {
        stream.streamSync(id);
    }

    function ids(uint256 a) internal pure returns (uint256[] memory r) {
        r = new uint256[](1);
        r[0] = a;
    }

    function ids(uint256 a, uint256 b) internal pure returns (uint256[] memory r) {
        r = new uint256[](2);
        r[0] = a;
        r[1] = b;
    }

    function claim(address who, uint256 id) internal returns (uint256) {
        vm.prank(who);
        return stream.streamClaim(ids(id));
    }

    function start(uint256 amount) internal returns (uint256 rate) {
        stream.streamFund(amount);
        rate = stream.streamNotify();
    }

    function assertBooks() internal view {
        StreamStats memory s = streamView.streamStats();
        address esc = LibLedger.escrow("frontier.stream");
        assertEq(bal(esc, ETH), s.pot + s.reserved + s.unscheduled, "escrow = pot + reserved + waiting");
        assertEq(s.totalFunded, s.totalStreamed + s.pot + s.unscheduled, "funded = streamed + promised + waiting");
        assertLe(s.totalClaimed, s.totalStreamed);
    }

    /// @dev Regression of the review's hop: alice hops her one position
    ///      through two fresh accounts, syncing at each stop a second later.
    ///      Per-position counting keeps it one position: it earns what bob's
    ///      equal position earns, and the old accounts can claim nothing.
    function test_OnePositionHoppingThroughAccountsIsCountedOnce() public {
        address a2 = makeAddr("a2");
        address a3 = makeAddr("a3");
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));

        vm.prank(alice);
        ledger.transfer(a2, stakeId(a), 1);
        vm.prank(a2);
        stake.stakeSync(a);
        vm.warp(block.timestamp + 1);
        sync(a);

        vm.prank(a2);
        ledger.transfer(a3, stakeId(a), 1);
        vm.prank(a3);
        stake.stakeSync(a);
        vm.warp(block.timestamp + 1);
        sync(a);

        assertEq(streamView.streamStats().totalCounted, stakeView.stakeTotalVotingPower(), "counted = real veSEND");
        start(7 ether);
        vm.warp(block.timestamp + 7 days);

        uint256 attacker = streamView.streamEarned(alice) + streamView.streamEarned(a2) + streamView.streamEarned(a3);
        uint256 honest = streamView.streamEarned(bob);
        assertApproxEqRel(attacker, honest, 1e12, "one position earns one share");
        assertEq(streamView.streamEarned(alice) + streamView.streamEarned(a2), 0, "the old holders hold nothing");
        vm.expectRevert(abi.encodeWithSelector(StreamNotClaimer.selector, a, alice));
        claim(alice, a);
        vm.expectRevert(abi.encodeWithSelector(StreamNotClaimer.selector, a, a2));
        claim(a2, a);
        uint256 got = claim(a3, a) + claim(bob, b);
        assertLe(got, 7 ether);
        assertApproxEqAbs(got, 7 ether, 1e9);
        assertBooks();
    }

    /// @dev Positions hop between accounts at random (plain transfers, voting
    ///      syncs, stream syncs by anyone, claims along the way); however they
    ///      move, the two equal positions are paid equally and never more than
    ///      was funded.
    function testFuzz_HopsNeverMultiplyAShare(uint256 seed) public {
        address[4] memory folk = [alice, makeAddr("h1"), makeAddr("h2"), makeAddr("h3")];
        uint256 a = lockAs(alice, 100_000 ether, YEAR);
        uint256 b = lockAs(bob, 100_000 ether, YEAR);
        vm.warp(block.timestamp + 1);
        stream.streamSyncMany(ids(a, b));
        start(10 ether);
        uint256 paidA;
        address holder = alice;
        for (uint256 i; i < 12; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            vm.warp(block.timestamp + 1 + (seed % 12 hours));
            uint256 op = seed % 4;
            if (op == 0) {
                address to = folk[(seed >> 8) % 4];
                if (to != holder) {
                    vm.prank(holder);
                    ledger.transfer(to, stakeId(a), 1);
                    holder = to;
                }
            } else if (op == 1) {
                vm.prank(holder);
                stake.stakeSync(a);
            } else if (op == 2) {
                sync(a);
            } else if (streamView.streamPosition(a).earned > 0) {
                paidA += claim(holder, a);
            }
            assertLe(streamView.streamStats().totalCounted, stakeView.stakeTotalVotingPower(), "never more than real veSEND");
            assertBooks();
        }
        vm.warp(block.timestamp + 8 days);
        if (streamView.streamPosition(a).earned > 0) paidA += claim(holder, a);
        uint256 paidB = claim(bob, b);
        assertApproxEqRel(paidA, paidB, 1e12, "equal positions, equal pay");
        assertLe(paidA + paidB, 10 ether, "never more than was funded");
        for (uint256 i; i < 4; ++i) {
            assertEq(streamView.streamEarned(folk[i]), 0);
        }
        assertBooks();
    }
}
