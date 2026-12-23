// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev What the seed's batches and the worst-case reads cost, so lib/seeds/wardrobe.ts's batch sizes stay well
///      inside a block and the bonus other modules read (the Rarity Rally's entries) stays cheap.
contract WardrobeGasTest is WardrobeFixture {
    uint256 internal constant TYPE_BATCH = 30; // lib/seeds/wardrobe.ts
    uint256 internal constant SET_BATCH = 10;

    function setUp() public {
        setUpWardrobe();
    }

    function test_ASeedBatchOfTypesFitsEasilyInABlock() public {
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](TYPE_BATCH);
        for (uint256 i; i < TYPE_BATCH; ++i) {
            ts[i] = _type(10 + i, "Twenty-two letter item", FIT_HAND, 3, 100, [int8(1), -1, 1, 1], true);
        }
        uint256 g = gasleft();
        wadmin.wardrobeAdminAddTypes(ts);
        uint256 used = g - gasleft();
        emit log_named_uint("gas for a batch of 30 types", used);
        assertLt(used, 3_000_000);
    }

    function test_ASeedBatchOfSetsFitsEasilyInABlock() public {
        // fresh types, so each set's index entries are new storage, as when the catalogue is seeded
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](45);
        for (uint256 i; i < 45; ++i) ts[i] = _type(10 + i, "Item", uint8(i % 4), 0, 1000, [int8(0), 1, 0, 0], false);
        WardrobeTypeInput[] memory a = new WardrobeTypeInput[](25);
        WardrobeTypeInput[] memory b = new WardrobeTypeInput[](20);
        for (uint256 i; i < 25; ++i) a[i] = ts[i];
        for (uint256 i; i < 20; ++i) b[i] = ts[25 + i];
        wadmin.wardrobeAdminAddTypes(a);
        wadmin.wardrobeAdminAddTypes(b);
        WardrobeSetInput[] memory ss = new WardrobeSetInput[](SET_BATCH);
        for (uint256 i; i < SET_BATCH; ++i) {
            uint16[] memory p = new uint16[](3);
            p[0] = uint16(10 + 3 * i);
            p[1] = uint16(11 + 3 * i);
            p[2] = uint16(12 + 3 * i);
            ss[i] = _set(4 + i, "Twenty-three letter set", p, 4, [int8(0), 2, -1, 0]);
        }
        uint256 g = gasleft();
        wadmin.wardrobeAdminAddSets(ss);
        uint256 used = g - gasleft();
        emit log_named_uint("gas for a batch of 10 sets", used);
        assertLt(used, 3_000_000);
    }

    function test_TheBonusOfAFullyDressedSendlingIsCheap() public {
        // the ten named slots: eight wardrobe pieces (two of them borrowed), two Season Hall items, two complete sets
        give(alice, CAP, 1);
        give(alice, PANTS, 1);
        give(alice, SHADES, 1);
        give(alice, MASK, 1);
        give(alice, BACKDROP, 1);
        give(bob, PISTOL, 2);
        give(alice, PUP, 1);
        vm.prank(bob);
        lend.wardrobeLend(PISTOL, 2, aliceId, uint64(block.timestamp + 1 days), false, 0);
        takeFree(aliceId, lastLoan());
        equip(alice, s1, HEAD, CAP);
        equip(alice, s1, EYES, SHADES);
        equip(alice, s1, FACE, MASK);
        equip(alice, s1, BODY, PANTS);
        equip(alice, s1, RIGHT, PISTOL);
        equip(alice, s1, LEFT, PISTOL);
        equip(alice, s1, PET, PUP);
        equip(alice, s1, BACKDROP_SLOT, BACKDROP);
        uint256 back = giveSeason(alice, 13, 2); // legendary
        uint256 trail = giveSeason(alice, 7, 3); // rare
        vm.startPrank(alice);
        wardrobe.wardrobeEquip(s1, BACK, back);
        wardrobe.wardrobeEquip(s1, TRAIL, trail);
        vm.stopPrank();
        uint256 g = gasleft();
        (, uint256 shine) = wview.wardrobeBonusOf(s1);
        uint256 used = g - gasleft();
        emit log_named_uint("gas for the worst bonus read", used);
        assertEq(shine, 1 + 1 + 2 + 2 + 5 + 5 + 20 + 1 + 1 + 3 + 20 + 5);
        assertLt(used, 300_000);
    }

    function test_DressingASendlingCostsABoundedAmount() public {
        give(alice, CAP, 1);
        give(alice, PANTS, 1);
        equip(alice, s1, HEAD, CAP);
        uint256 g = gasleft();
        equip(alice, s1, BODY, PANTS); // completes Toy Soldier: Send Power twice and a Prize Ticket
        uint256 used = g - gasleft();
        emit log_named_uint("gas for an equip that completes a set", used);
        assertLt(used, 900_000);
    }
}
