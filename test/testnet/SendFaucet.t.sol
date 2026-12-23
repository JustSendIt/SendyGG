// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";
import {MockSendToken} from "../../contracts/mocks/MockSendToken.sol";
import {SendFaucet} from "../../contracts/testnet/SendFaucet.sol";

contract SendFaucetTest is Test {
    MockSendToken internal token;
    SendFaucet internal faucet;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant DRIP = 10_000_000 ether;
    uint256 internal constant COOLDOWN = 1 days;

    function setUp() public {
        token = new MockSendToken(10_000_000_000 ether, 100);
        faucet = new SendFaucet(address(token), DRIP, COOLDOWN);
        token.excludeFromFees(address(faucet), true);
        token.transfer(address(faucet), 3 * DRIP + 1 ether);
    }

    function test_DripPaysTheFullAmountAndStartsTheCooldown() public {
        vm.warp(1_000_000);
        vm.prank(alice);
        assertEq(faucet.drip(), DRIP);
        assertEq(token.balanceOf(alice), DRIP, "fee-exempt faucet pays in full");
        assertEq(faucet.nextDripAt(alice), 1_000_000 + COOLDOWN);
        assertEq(faucet.nextDripAt(bob), 0, "a new address may drip at once");
    }

    function test_DripTooSoonReverts() public {
        vm.warp(1_000_000);
        vm.prank(alice);
        faucet.drip();
        vm.warp(1_000_000 + COOLDOWN - 1);
        vm.expectRevert(abi.encodeWithSelector(SendFaucet.TooSoon.selector, 1_000_000 + COOLDOWN));
        vm.prank(alice);
        faucet.drip();
        vm.warp(1_000_000 + COOLDOWN);
        vm.prank(alice);
        faucet.drip();
        assertEq(token.balanceOf(alice), 2 * DRIP);
    }

    function test_DripPaysWhatIsLeftThenRunsDry() public {
        for (uint256 i = 0; i < 3; i++) {
            address who = makeAddr(string(abi.encode(i)));
            vm.prank(who);
            faucet.drip();
        }
        vm.prank(alice);
        assertEq(faucet.drip(), 1 ether, "the last drip pays the remainder");
        assertEq(faucet.remaining(), 0);
        vm.expectRevert(SendFaucet.FaucetEmpty.selector);
        vm.prank(bob);
        faucet.drip();
    }

    function test_OnlyOwnerConfiguresWithdrawsAndHandsOver() public {
        vm.startPrank(alice);
        vm.expectRevert(SendFaucet.NotOwner.selector);
        faucet.configure(1, 1);
        vm.expectRevert(SendFaucet.NotOwner.selector);
        faucet.withdraw(alice, 1);
        vm.expectRevert(SendFaucet.NotOwner.selector);
        faucet.transferOwnership(alice);
        vm.stopPrank();

        faucet.configure(5 ether, 1 hours);
        assertEq(faucet.dripAmount(), 5 ether);
        assertEq(faucet.cooldown(), 1 hours);
        faucet.withdraw(bob, 1 ether);
        assertEq(token.balanceOf(bob), 1 ether, "the faucet is fee-exempt, so a withdrawal arrives whole");

        vm.expectRevert(SendFaucet.ZeroAddress.selector);
        faucet.transferOwnership(address(0));
        faucet.transferOwnership(alice);
        assertEq(faucet.owner(), alice);
    }

    function test_ConstructorRefusesNoToken() public {
        vm.expectRevert(SendFaucet.ZeroAddress.selector);
        new SendFaucet(address(0), DRIP, COOLDOWN);
    }
}
