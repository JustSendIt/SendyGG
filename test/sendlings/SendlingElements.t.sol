// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import "./SendlingFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import "../../contracts/sendlings/SendlingElementsFacet.sol";
import "../../contracts/sendlings/libraries/LibSendlingStats.sol";

/// @dev Elemental Sendlings (contracts/sendlings/ELEMENTS.md): an element from its box, a gear tier every 10 levels that
///      does nothing at tier 0, and a skill tree whose picks raise every skill and most the element's.
contract SendlingElementsTest is SendlingFixture, ISendlingElementEvents {
    SendlingElementsFacet internal el;
    uint256 internal a;

    function setUp() public {
        setUpSendling();
        bytes4[] memory s = new bytes4[](4);
        s[0] = SendlingElementsFacet.sendlingElementPick.selector;
        s[1] = SendlingElementsFacet.sendlingElementOf.selector;
        s[2] = SendlingElementsFacet.sendlingElementChoicesOf.selector;
        s[3] = SendlingElementsFacet.sendlingElementRules.selector;
        cutIn(address(new SendlingElementsFacet()), s, address(0), "");
        el = SendlingElementsFacet(diamond);
        bytes4[] memory r = new bytes4[](1);
        r[0] = SendlingElementsFacet.sendlingElementPick.selector;
        adm.rhSetRelayable(r, true); // as the seed marks it
        a = adopt(alice, 0);
    }

    function levelTo(uint256 id, uint256 level) internal {
        slt.slTestSetXp(id, uint64(LibSendling.xpForLevel(level)));
    }

    function pick(uint256 id, uint8 tier, uint8 branch) internal {
        vm.prank(alice);
        el.sendlingElementPick(id, tier, branch);
    }

    /// @dev Every Sendling has one of six elements, its box's: the same whatever happens to it, and all six are rolled.
    function test_TheElementIsTheBoxs() public {
        SendlingElementView memory v = el.sendlingElementOf(a);
        SendlingInfo memory i = info(a);
        assertEq(v.element, LibSendlingElements.elementOf(i.seed, i.choice));
        assertLt(v.element, 6);
        assertEq(el.sendlingElementChoicesOf(a)[i.choice], v.element, "the ten choices show it before adopting");
        levelTo(a, 50);
        assertEq(el.sendlingElementOf(a).element, v.element, "levels never change it");
        bool[6] memory seen;
        for (uint256 k; k < 120; ++k) seen[LibSendlingElements.elementOf(keccak256(abi.encode(k)), k % 10)] = true;
        for (uint256 e; e < 6; ++e) assertTrue(seen[e], "every element is rolled");
        SendlingElementRules memory r = el.sendlingElementRules();
        assertEq(r.names[0], "Fire");
        assertEq(r.names[5], "Ice");
        assertEq(r.levelsPerTier, 10);
    }

    function testFuzz_ElementInRange(bytes32 seed, uint8 choice) public pure {
        assertLt(LibSendlingElements.elementOf(seed, choice % 10), 6);
    }

    /// @dev "starting with them doing nothing at level one": tier 0 (levels 1–9) adds nothing; a tier every 10 levels.
    function test_TierZeroDoesNothingATierEvery10Levels() public {
        levelTo(a, 9);
        SendlingElementView memory v = el.sendlingElementOf(a);
        assertEq(v.tier, 0);
        assertEq(v.nextTierAt, 10);
        for (uint256 k; k < 13; ++k) assertEq(v.boosts[k], 0, "the base set does nothing");
        levelTo(a, 10);
        assertEq(el.sendlingElementOf(a).tier, 1);
        assertEq(el.sendlingElementOf(a).toPick, 1, "an upgrade to pick");
        levelTo(a, 99);
        assertEq(el.sendlingElementOf(a).tier, 9);
        assertEq(el.sendlingElementOf(a).nextTierAt, 0);
        assertEq(LibSendlingElements.tierOf(200), 9, "at most 9");
    }

    /// @dev A tier's branch: once its level is reached, once, for good; branch 0 hones the element's first skill, 1 its
    ///      second; a picked tier adds 1 to every skill and the tier's number to its branch's.
    function test_SkillTreePicksRaiseEverySkillAndMostTheElements() public {
        SendlingElementView memory v = el.sendlingElementOf(a);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementTierLocked.selector, a, 1, 10));
        el.sendlingElementPick(a, 1, 0);
        levelTo(a, 30);
        vm.expectEmit(diamond);
        emit SendlingElementPicked(a, v.element, 1, 0);
        pick(a, 1, 0);
        pick(a, 3, 1); // tiers in any order
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementTierPicked.selector, a, 1));
        el.sendlingElementPick(a, 1, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementBadPick.selector, 2, 2));
        el.sendlingElementPick(a, 2, 2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SendlingElementBadPick.selector, 0, 0));
        el.sendlingElementPick(a, 0, 0);
        v = el.sendlingElementOf(a);
        assertTrue(v.picked[0] && !v.picked[1] && v.picked[2]);
        assertEq(v.branch[2], 1);
        assertEq(v.toPick, 1, "tier 2 waits");
        for (uint256 k; k < 13; ++k) {
            uint256 want = 2 + (k == v.first ? 1 : 0) + (k == v.second ? 3 : 0);
            assertEq(v.boosts[k], want, "+1 every skill a picked tier, + the tier to its branch's skill");
        }
    }

    function test_EveryTierOneBranch() public {
        levelTo(a, 90);
        for (uint8 t = 1; t <= 9; ++t) pick(a, t, 1);
        SendlingElementView memory v = el.sendlingElementOf(a);
        for (uint256 k; k < 13; ++k) assertEq(v.boosts[k], k == v.second ? 9 + 45 : 9);
    }

    /// @dev Only the holder picks (relayed for its Send ID), never a stranger, the owner or a renter.
    function test_OnlyTheHolderPicks() public {
        levelTo(a, 10);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SendlingNotHolder.selector, a, bobId));
        el.sendlingElementPick(a, 1, 0);
        mod_.mockModSetRenter(a, bobId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectPartialRevert(SendlingRented.selector);
        el.sendlingElementPick(a, 1, 0);
        vm.warp(block.timestamp + 1 days);
        relay(aliceId, abi.encodeCall(SendlingElementsFacet.sendlingElementPick, (a, 1, 0)));
        assertTrue(el.sendlingElementOf(a).picked[0]);
    }

    function test_PausedRefusesAPick() public {
        levelTo(a, 10);
        admin.adminSetPaused(LibSendling.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibSendling.MODULE));
        el.sendlingElementPick(a, 1, 0);
    }
}
