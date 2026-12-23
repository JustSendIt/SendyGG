// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhArcadeFixture} from "./RhArcadeFixture.sol";
import "../../contracts/sendrh/libraries/LibRhArcade.sol";

/// @dev Just Spin It against the site's machine (JustSendIt public/slots.js 51-90).
contract RhArcadeSpinTest is RhArcadeFixture {
    uint8 internal constant ROCKET = 0;
    uint8 internal constant DIAMOND = 1;
    uint8 internal constant BELL = 2;
    uint8 internal constant GRAPES = 3;
    uint8 internal constant ORANGE = 4;
    uint8 internal constant LEMON = 5;
    uint8 internal constant CHERRY = 6;

    function setUp() public {
        setUpArcade();
    }

    /// @dev A stop on `reel` that shows `symbol` on the payline.
    function _stop(uint256 reel, uint8 symbol) internal pure returns (uint8) {
        for (uint8 k; k < 20; ++k) if (LibRhSpin.symbolAt(reel, k) == symbol) return k;
        revert("no such symbol");
    }

    function _spin(uint8 a, uint8 b, uint8 c) internal view returns (RhSpinView memory) {
        return views.rhSpinStops([_stop(0, a), _stop(1, b), _stop(2, c)]);
    }

    function test_TheMachineIsTheSites() public view {
        (uint8[20] memory strip, uint8[3] memory offsets, uint256[10] memory points, uint256[10] memory hits, uint256 wins, uint256 outcomes) =
            views.rhSpinPaytable();
        // STRIP: cherry lemon bell orange rocket grapes cherry diamond lemon orange bell grapes cherry lemon rocket orange grapes bell cherry diamond
        uint8[20] memory want = [CHERRY, LEMON, BELL, ORANGE, ROCKET, GRAPES, CHERRY, DIAMOND, LEMON, ORANGE, BELL, GRAPES, CHERRY, LEMON, ROCKET, ORANGE, GRAPES, BELL, CHERRY, DIAMOND];
        uint256[7] memory count;
        for (uint256 i; i < 20; ++i) {
            assertEq(strip[i], want[i]);
            count[strip[i]]++;
        }
        // 🚀2 💎2 🔔3 🍇3 🍊3 🍋3 🍒4
        assertEq(count[ROCKET], 2);
        assertEq(count[DIAMOND], 2);
        assertEq(count[BELL], 3);
        assertEq(count[GRAPES], 3);
        assertEq(count[ORANGE], 3);
        assertEq(count[LEMON], 3);
        assertEq(count[CHERRY], 4);
        assertEq(offsets[0], 0);
        assertEq(offsets[1], 7);
        assertEq(offsets[2], 13);
        uint256[10] memory pts = [uint256(1000), 250, 100, 60, 40, 30, 25, 10, 5, 2];
        for (uint256 i; i < 10; ++i) assertEq(points[i], pts[i]);
        assertEq(hits[0], 8, "the jackpot: 1 in 1,000");
        assertEq(hits[9], 1264, "a cherry on reel 1: 1 in 6.3");
        assertEq(wins, 1924, "1 in 4.16 scores");
        assertEq(outcomes, 8000);
        // REELS: each reel is the strip turned by its offset
        for (uint256 r; r < 3; ++r) {
            for (uint256 k; k < 20; ++k) assertEq(LibRhSpin.symbolAt(r, k), want[(k + offsets[r]) % 20]);
        }
    }

    /// @dev The page counts every outcome to print its odds (slots.js 85-90); so does this.
    function test_EveryOneOfThe8000OutcomesMatchesThePaytable() public pure {
        uint256[11] memory byPay;
        uint256 total;
        uint256 wins;
        for (uint8 a; a < 20; ++a) {
            for (uint8 b; b < 20; ++b) {
                for (uint8 c; c < 20; ++c) {
                    RhSpinView memory v = LibRhSpin.settle([a, b, c]);
                    byPay[v.pay]++;
                    total += v.points;
                    if (v.pay != 0) wins++;
                }
            }
        }
        uint256[10] memory hits = [uint256(8), 8, 27, 27, 27, 27, 64, 216, 256, 1264];
        for (uint256 i; i < 10; ++i) assertEq(byPay[i + 1], hits[i]);
        assertEq(byPay[0], 8000 - 1924);
        assertEq(wins, LibRhSpin.WINS);
        assertEq(total, LibRhSpin.TOTAL_POINTS, "2.97 points a spin on average");
    }

    function test_OnlyTheBestLinePays() public view {
        RhSpinView memory v = _spin(ROCKET, ROCKET, ROCKET);
        assertEq(v.pay, 1);
        assertEq(v.points, 1000, "the jackpot");
        assertEq(v.lit, 7);
        assertTrue(v.tense);
        v = _spin(CHERRY, CHERRY, CHERRY);
        assertEq(v.points, 25, "three cherries pay 25, not 25 plus the cherry lines");
        assertEq(v.pay, 7);
        v = _spin(DIAMOND, DIAMOND, DIAMOND);
        assertEq(v.points, 250);
        v = _spin(LEMON, LEMON, LEMON);
        assertEq(v.points, 30);
        v = _spin(ROCKET, BELL, ROCKET);
        assertEq(v.points, 10, "any two rockets, on any reels");
        assertEq(v.lit, 5, "reels 1 and 3 light");
        assertFalse(v.tense);
        v = _spin(CHERRY, ROCKET, ROCKET);
        assertEq(v.pay, 8, "two rockets beat a cherry on reel 1");
        assertEq(v.lit, 6);
        v = _spin(CHERRY, CHERRY, ROCKET);
        assertEq(v.points, 5, "cherries on the first two reels");
        assertEq(v.lit, 3);
        v = _spin(CHERRY, LEMON, CHERRY);
        assertEq(v.points, 2, "a cherry on the first reel");
        assertEq(v.lit, 1);
        v = _spin(LEMON, CHERRY, CHERRY);
        assertEq(v.points, 0, "cherries count from reel 1 only");
        assertEq(v.pay, 0);
        assertEq(v.lit, 0);
        v = _spin(ROCKET, ROCKET, BELL);
        assertTrue(v.tense, "rockets on reels 1 and 2: reel 3 is held longer");
        assertEq(v.points, 10);
    }

    function test_ASpinIsAPureFunctionOfItsSeed() public view {
        bytes32 seed = keccak256("my own randomness");
        RhSpinView memory a = views.rhSpin(seed);
        RhSpinView memory b = views.rhSpin(seed);
        for (uint256 i; i < 3; ++i) {
            assertEq(a.stops[i], b.stops[i]);
            assertEq(a.stops[i], uint256(keccak256(abi.encode(seed, i))) % 20);
        }
        assertEq(a.points, b.points);
        RhSpinView memory c = views.rhSpinStops(a.stops);
        assertEq(c.points, a.points);
        assertEq(c.pay, a.pay);
    }

    function testFuzz_ASpinScoresItsOwnStops(bytes32 seed) public view {
        RhSpinView memory v = views.rhSpin(seed);
        RhSpinView memory w = views.rhSpinStops(v.stops);
        assertEq(v.pay, w.pay);
        assertEq(v.points, w.points);
        assertEq(v.lit, w.lit);
        for (uint256 i; i < 3; ++i) {
            assertLt(v.stops[i], 20);
            assertEq(v.symbols[i], LibRhSpin.symbolAt(i, v.stops[i]));
        }
    }

    function test_AStopPastTheStripIsRefused() public {
        vm.expectRevert(abi.encodeWithSelector(RhSpinNoSuchStop.selector, 20));
        views.rhSpinStops([uint8(0), 20, 0]);
    }

    function test_SpinningStoresNothing() public {
        vm.record();
        views.rhSpin(keccak256("spin"));
        (, bytes32[] memory writes) = vm.accesses(diamond);
        assertEq(writes.length, 0);
    }
}
