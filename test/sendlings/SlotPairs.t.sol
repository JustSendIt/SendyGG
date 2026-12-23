// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev No slot knocks another off (the owner, 2026-12-02): for every two of the ten named slots, a piece on in one
///      stays on while a piece goes on in the other, and comes off only from its own slot.
contract SlotPairsTest is WardrobeFixture {
    uint256 internal constant BACKPACK = 10; // a back piece (the fixture's catalogue runs to 9)
    uint256 internal constant SPARKS = 11; // a trail
    uint256[10] internal pieceAt; // slot -> a wardrobe type that fills it alone

    function setUp() public {
        setUpWardrobe();
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(BACKPACK, "Toy Backpack", uint16(1) << BACK, false, 0, 1000, [int8(0), 0, 0, 0], false)));
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(SPARKS, "Spark Trail", uint16(1) << TRAIL, false, 0, 1000, [int8(0), 0, 0, 0], false)));
        pieceAt = [PANTS, MASK, SHADES, CAP, SHIELD, PISTOL, BACKPACK, SPARKS, PUP, BACKDROP];
        for (uint256 s; s < 10; ++s) give(alice, pieceAt[s], 1);
    }

    function test_EveryPairOfSlots_PuttingOnNeverTakesAnotherOff() public {
        uint256 pairs;
        for (uint8 x; x < 10; ++x) {
            for (uint8 y; y < 10; ++y) {
                if (x == y) continue;
                equip(alice, s1, x, pieceAt[x]);
                equip(alice, s1, y, pieceAt[y]);
                uint256[16] memory w = wornOf(s1);
                assertEq(w[x], pieceAt[x], string.concat("slot ", vm.toString(x), " kept its piece as slot ", vm.toString(y), " filled"));
                assertEq(w[y], pieceAt[y]);
                // and taking one off leaves the other on
                vm.prank(alice);
                wardrobe.wardrobeUnequip(s1, y);
                assertEq(wornOf(s1)[x], pieceAt[x], "the other stays on as one comes off");
                vm.prank(alice);
                wardrobe.wardrobeUnequip(s1, x);
                ++pairs;
            }
        }
        assertEq(pairs, 90);
    }

    function test_AllTenAtOnce() public {
        for (uint8 s; s < 10; ++s) equip(alice, s1, s, pieceAt[s]);
        uint256[16] memory w = wornOf(s1);
        for (uint8 s; s < 10; ++s) assertEq(w[s], pieceAt[s]);
    }
}
