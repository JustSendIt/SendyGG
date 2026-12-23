// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";
import {MockSendPowerHostFacet} from "./RhPointsGameFixture.sol";

/// @dev TEST ONLY. Stand-ins for rhAwardGame that misbehave: burn every gas unit they get, revert with
///      data, or answer with a 100 KB return.
contract MockGreedyAwardFacet {
    function rhAwardGame(address, bytes32, uint256, bytes32) external pure returns (uint256) {
        assembly ("memory-safe") {
            for {} 1 {} {}
        }
        return 0;
    }
}

contract MockRevertingAwardFacet {
    error MockAwardRefused(string why);

    function rhAwardGame(address, bytes32, uint256, bytes32) external pure returns (uint256) {
        revert MockAwardRefused("no points today");
    }
}

contract MockBombAwardFacet {
    function rhAwardGame(address, bytes32, uint256, bytes32) external pure returns (uint256) {
        assembly ("memory-safe") {
            return(0, 100000)
        }
    }
}

/// @dev LibSendPower's guard: an earn never makes the host action revert, whatever the points module does
///      (absent, refusing, out of its own gas, a return bomb), and costs at most EARN_GAS; only a sender who
///      left less than the earn's whole allowance is refused, up front, so a wallet's gas estimate always
///      includes it.
contract SendPowerGuardTest is SendFixture {
    MockSendPowerHostFacet internal host;
    address internal player = makeAddr("player");
    bytes32 internal constant KIND = LibSendPower.QUEST_GOLD;

    function setUp() public {
        setUpSend();
        bytes4[] memory s = new bytes4[](4);
        s[0] = MockSendPowerHostFacet.mockHostAct.selector;
        s[1] = MockSendPowerHostFacet.mockHostActFor.selector;
        s[2] = MockSendPowerHostFacet.mockHostSelfCall.selector;
        s[3] = MockSendPowerHostFacet.mockHostActs.selector;
        cutIn(address(new MockSendPowerHostFacet()), s, address(0), "");
        host = MockSendPowerHostFacet(diamond);
    }

    function _serve(address facet) internal {
        bytes4[] memory s = new bytes4[](1);
        s[0] = LibSendPower.AWARD_GAME_SELECTOR;
        cutIn(facet, s, address(0), "");
    }

    /// @dev The gas one host action takes.
    function _gasOfAct() internal returns (uint256 used) {
        vm.prank(player);
        uint256 g = gasleft();
        host.mockHostAct(KIND, 0);
        used = g - gasleft();
    }

    function test_WithNoPointsModuleTheActionStands() public {
        vm.prank(player);
        assertEq(host.mockHostAct(KIND, 0), 1);
        vm.prank(player);
        host.mockHostSelfCall(KIND);
        assertEq(host.mockHostActs(), 2);
    }

    function test_ARefusingAwardIsIgnored() public {
        _serve(address(new MockRevertingAwardFacet()));
        vm.prank(player);
        assertEq(host.mockHostAct(KIND, 0), 1);
        // and with just the allowance left: the refusal inside is the award's own, so the action stands
        vm.prank(player);
        assertEq(host.mockHostAct{gas: LibSendPower.EARN_GAS_NEEDED + 100_000}(KIND, 0), 2);
    }

    function test_AReturnBombIsNeverCopied() public {
        _serve(address(new MockBombAwardFacet()));
        uint256 used = _gasOfAct();
        assertEq(host.mockHostActs(), 1);
        assertLt(used, 150_000, "the 100 KB answer is not copied into the host's memory");
    }

    function test_AnAwardOutOfItsOwnGasCostsAtMostTheCap() public {
        _serve(address(new MockGreedyAwardFacet()));
        uint256 used = _gasOfAct();
        assertEq(host.mockHostActs(), 1, "the action stands");
        assertGt(used, LibSendPower.EARN_GAS - 20_000, "the earn had its whole allowance");
        assertLt(used, LibSendPower.EARN_GAS + 150_000, "and no more");
    }

    function test_ASenderWhoLeavesLessThanTheAllowanceIsRefusedUpFront() public {
        // whatever serves the award (here nothing at all): too little gas left for the whole allowance reverts the
        // action, so a gas estimate climbs past it instead of settling where the earn could not run
        vm.prank(player);
        vm.expectPartialRevert(LibSendPower.SendPowerNeedsGas.selector);
        host.mockHostAct{gas: 400_000}(KIND, 0);
        assertEq(host.mockHostActs(), 0);
        _serve(address(new MockGreedyAwardFacet()));
        vm.prank(player);
        vm.expectPartialRevert(LibSendPower.SendPowerNeedsGas.selector);
        host.mockHostAct{gas: LibSendPower.EARN_GAS}(KIND, 0);
    }

    function test_TheEarnGetsItsWholeAllowanceAndTheActionTheRest() public {
        _serve(address(new MockGreedyAwardFacet()));
        // the least limit the guard lets through: the greedy award burns all of EARN_GAS and the action stands
        vm.prank(player);
        host.mockHostAct{gas: LibSendPower.EARN_GAS_NEEDED + 100_000}(KIND, 0);
        assertEq(host.mockHostActs(), 1);
    }
}
