// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {GroupFixture} from "./GroupFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {SendlingInfo} from "../../contracts/sendlings/SendlingViewFacet.sol";
import {WardrobeTypeInput} from "../../contracts/sendlings/libraries/LibWardrobe.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import "../../contracts/sendlings/SendlingElementSetsFacet.sol";

/// @dev The element sets (contracts/sendlings/ELEMENTS.md "The element sets"): eleven wardrobe pieces an element, one a
///      slot; each Sendling's holder gets its element's set once, from the operator or the owner; nothing is put on.
contract SendlingElementSetsTest is GroupFixture, ISendlingElementSetEvents {
    SendlingElementSetsFacet internal es;
    uint256 internal constant FIRST = 5; // element e's piece k is wardrobe type FIRST + e * 11 + k

    function setUp() public {
        setUpGroup();
        bytes4[] memory s = new bytes4[](5);
        s[0] = SendlingElementSetsFacet.sendlingElementSetGive.selector;
        s[1] = SendlingElementSetsFacet.sendlingElementSetsAdminSetTypes.selector;
        s[2] = SendlingElementSetsFacet.sendlingElementSetOf.selector;
        s[3] = SendlingElementSetsFacet.sendlingElementSetsGiven.selector;
        s[4] = SendlingElementSetsFacet.sendlingElementSetsInfo.selector;
        cutIn(address(new SendlingElementSetsFacet()), s, address(0), "");
        es = SendlingElementSetsFacet(diamond);
        // the catalogue's element pieces, right after the group's own four types (two batches: at most 50 a call)
        assertEq(wv.wardrobeConfig().types, FIRST - 1);
        for (uint256 half; half < 2; ++half) {
            WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](33);
            for (uint256 i; i < 33; ++i) {
                uint256 n = half * 33 + i;
                ts[i] = piece_(FIRST + n, n % 11, n % 11 == 5, 0, false);
            }
            wadm.wardrobeAdminAddTypes(ts);
        }
    }

    function piece_(uint256 id, uint256 slot, bool either, uint8 tier, bool sale) internal pure returns (WardrobeTypeInput memory) {
        return WardrobeTypeInput({id: id, name: string.concat("Piece ", vm.toString(id)), slots: uint16(1 << slot), eitherHand: either, tier: tier, maxSupply: tier == 0 ? 100_000 : 1_000, mods: [int8(0), 0, 0, 0], forSale: sale});
    }

    function typesOf(uint256 e) internal pure returns (uint32[11] memory t) {
        for (uint256 k; k < 11; ++k) t[k] = uint32(FIRST + e * 11 + k);
    }

    function setAll() internal {
        for (uint8 e; e < 6; ++e) es.sendlingElementSetsAdminSetTypes(e, typesOf(e));
    }

    function elementOf(uint256 id) internal view returns (uint8) {
        SendlingInfo memory i = info(id);
        return LibSendlingElements.elementOf(i.seed, i.choice);
    }

    function give_(uint256 id) internal {
        vm.prank(operator);
        es.sendlingElementSetGive(id);
    }

    /// @dev The holder gets one copy of each of its element's eleven pieces, in its wallet, and nothing goes on.
    function test_GiveMintsTheElementsElevenToTheHolder() public {
        setAll();
        uint256 a = adopt(alice, 0);
        uint8 e = elementOf(a);
        uint256[16] memory before = wv.wardrobeWornOf(a);
        vm.expectEmit(diamond);
        emit SendlingElementSetGivenTo(a, e, aliceId, alice);
        give_(a);
        uint32[11] memory t = typesOf(e);
        for (uint256 k; k < 11; ++k) assertEq(ledger.balanceOf(alice, LibSendlingIds.wardrobeId(t[k])), 1, "one copy a slot");
        uint256[16] memory after_ = wv.wardrobeWornOf(a);
        for (uint256 k; k < 16; ++k) assertEq(after_[k], before[k], "nothing is put on");
        SendlingElementSetView memory v = es.sendlingElementSetOf(a);
        assertTrue(v.given && v.ready);
        assertEq(v.element, e);
        assertEq(v.types[5], t[5]);
        (, uint8 set, uint256 n) = es.sendlingElementSetsInfo();
        assertEq(set, 63);
        assertEq(n, 1);
    }

    /// @dev Once per Sendling: a second give is refused, and a second Sendling gets a set of its own.
    function test_OneSetPerSendling() public {
        setAll();
        uint256 a = adopt(alice, 0);
        uint256 b = adoptBought(alice, 1);
        give_(a);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetGiven.selector, a));
        es.sendlingElementSetGive(a);
        give_(b);
        uint256[] memory ids = new uint256[](2);
        (ids[0], ids[1]) = (a, b);
        bool[] memory got = es.sendlingElementSetsGiven(ids);
        assertTrue(got[0] && got[1]);
        uint32[11] memory ta = typesOf(elementOf(a));
        uint256 want = elementOf(a) == elementOf(b) ? 2 : 1; // two Sendlings of one element: two sets
        assertEq(ledger.balanceOf(alice, LibSendlingIds.wardrobeId(ta[0])), want);
    }

    /// @dev Only the operator or the diamond's owner gives; never the holder, never relayed.
    function test_OnlyTheOperatorOrOwnerGives() public {
        setAll();
        uint256 a = adopt(alice, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetNotOperator.selector, alice));
        es.sendlingElementSetGive(a);
        es.sendlingElementSetGive(a); // the owner (the live upgrade's sweep)
        assertTrue(es.sendlingElementSetOf(a).given);
    }

    /// @dev Types are set once an element, each its slot's piece: common, never for sale, the right hand's either-hand.
    function test_TypesAreSetOnceAndChecked() public {
        uint32[11] memory t = typesOf(0);
        vm.prank(alice);
        vm.expectRevert();
        es.sendlingElementSetsAdminSetTypes(0, t);
        (t[2], t[3]) = (t[3], t[2]); // eyes and head swapped
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 0, 2));
        es.sendlingElementSetsAdminSetTypes(0, t);
        t = typesOf(0);
        t[4] = uint32(FIRST + 5); // the either-hand piece in the left-only place
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 0, 4));
        es.sendlingElementSetsAdminSetTypes(0, t);
        t = typesOf(0);
        t[0] = 9_999;
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 0, 0));
        es.sendlingElementSetsAdminSetTypes(0, t);
        WardrobeTypeInput[] memory rare = new WardrobeTypeInput[](2);
        rare[0] = piece_(FIRST + 66, 0, false, 2, false);
        rare[1] = piece_(FIRST + 67, 0, false, 0, true);
        wadm.wardrobeAdminAddTypes(rare);
        t = typesOf(0);
        t[0] = uint32(FIRST + 66);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 0, 0));
        es.sendlingElementSetsAdminSetTypes(0, t); // not common
        t[0] = uint32(FIRST + 67);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 0, 0));
        es.sendlingElementSetsAdminSetTypes(0, t); // for sale
        es.sendlingElementSetsAdminSetTypes(0, typesOf(0));
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 0, 11));
        es.sendlingElementSetsAdminSetTypes(0, typesOf(0));
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetBadTypes.selector, 6, 11));
        es.sendlingElementSetsAdminSetTypes(6, typesOf(0));
    }

    /// @dev Before its element's types are set a set waits; a box is no Sendling yet.
    function test_WaitsForItsTypesAndForAdoption() public {
        uint256 a = adopt(alice, 0);
        uint8 e = elementOf(a);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementSetNoTypes.selector, e));
        es.sendlingElementSetGive(a);
        assertFalse(es.sendlingElementSetOf(a).ready);
        setAll();
        give_(a);
        uint256 box = claim(bob);
        vm.prank(operator);
        vm.expectRevert();
        es.sendlingElementSetGive(box);
    }

    /// @dev A paused sendling module or wardrobe gives nothing.
    function test_PausedRefuses() public {
        setAll();
        uint256 a = adopt(alice, 0);
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        es.sendlingElementSetGive(a);
        admin.adminSetPaused(LibSendling.MODULE, false);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        es.sendlingElementSetGive(a);
    }
}
