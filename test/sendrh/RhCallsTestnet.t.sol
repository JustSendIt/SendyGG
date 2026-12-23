// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Test} from "forge-std/Test.sol";
import {TestMemeToken} from "../../contracts/testnet/TestMemeToken.sol";
import {MockV2Factory, MockV2Pair} from "../../contracts/testnet/MockV2Pair.sol";

/// @dev The testnet scaffolding: TestMemeToken, MockV2Factory and MockV2Pair
///      (Uniswap v2's reserves, LP shares, fee, K check and cumulative prices).
contract RhCallsTestnetTest is Test {
    TestMemeToken internal a;
    TestMemeToken internal b;
    MockV2Factory internal factory;
    MockV2Pair internal pair;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    uint256 internal constant T0 = 1_800_000_000;

    function setUp() public {
        vm.warp(T0);
        a = new TestMemeToken("Alpha", "ALP", 18, 1e30, address(this));
        b = new TestMemeToken("Beta", "BET", 6, 1e30, address(this));
        factory = new MockV2Factory();
        pair = MockV2Pair(factory.createPair(address(a), address(b)));
        a.approve(address(pair), type(uint256).max);
        b.approve(address(pair), type(uint256).max);
    }

    function _amounts(uint256 amountA, uint256 amountB) internal view returns (uint256, uint256) {
        return pair.token0() == address(a) ? (amountA, amountB) : (amountB, amountA);
    }

    function _seed() internal returns (uint256 liquidity) {
        (uint256 x, uint256 y) = _amounts(4 ether, 9e6);
        liquidity = pair.addLiquidity(x, y, address(this));
    }

    // ------------------------------------------------------------------
    // TestMemeToken
    // ------------------------------------------------------------------

    function test_TokenIsAPlainErc20WithAnOwner() public {
        assertEq(a.name(), "Alpha");
        assertEq(a.symbol(), "ALP");
        assertEq(a.decimals(), 18);
        assertEq(b.decimals(), 6);
        assertEq(a.totalSupply(), 1e30);
        assertEq(a.balanceOf(address(this)), 1e30);
        assertEq(a.owner(), address(this));

        vm.expectEmit(true, true, true, true, address(a));
        emit TestMemeToken.Transfer(address(this), alice, 10);
        assertTrue(a.transfer(alice, 10));
        assertEq(a.balanceOf(alice), 10);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TestMemeToken.InsufficientBalance.selector, alice, 10, 11));
        a.transfer(bob, 11);
        vm.expectRevert(TestMemeToken.ZeroAddress.selector);
        a.transfer(address(0), 1);

        vm.prank(alice);
        a.approve(bob, 6);
        vm.prank(bob);
        a.transferFrom(alice, bob, 4);
        assertEq(a.allowance(alice, bob), 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(TestMemeToken.InsufficientAllowance.selector, bob, 2, 3));
        a.transferFrom(alice, bob, 3);
        vm.prank(alice);
        a.approve(bob, type(uint256).max);
        vm.prank(bob);
        a.transferFrom(alice, bob, 6);
        assertEq(a.allowance(alice, bob), type(uint256).max, "an unlimited allowance stays");

        vm.prank(alice);
        vm.expectRevert(TestMemeToken.NotOwner.selector);
        a.transferOwnership(alice);
        a.transferOwnership(alice);
        assertEq(a.owner(), alice);
        vm.prank(alice);
        a.transferOwnership(address(0));
        assertEq(a.owner(), address(0), "renounced");

        vm.expectRevert(TestMemeToken.ZeroAddress.selector);
        new TestMemeToken("X", "X", 18, 1, address(0));
    }

    // ------------------------------------------------------------------
    // MockV2Factory
    // ------------------------------------------------------------------

    function test_FactoryMakesOneSortedPairPerTokenCouple() public {
        (address t0, address t1) = address(a) < address(b) ? (address(a), address(b)) : (address(b), address(a));
        assertEq(pair.token0(), t0);
        assertEq(pair.token1(), t1);
        assertEq(pair.factory(), address(factory));
        assertEq(factory.getPair(address(a), address(b)), address(pair));
        assertEq(factory.getPair(address(b), address(a)), address(pair));
        assertEq(factory.allPairsLength(), 1);
        assertEq(factory.allPairs(0), address(pair));
        vm.expectRevert(abi.encodeWithSelector(MockV2Factory.PairExists.selector, address(pair)));
        factory.createPair(address(b), address(a));
        vm.expectRevert(MockV2Factory.IdenticalAddresses.selector);
        factory.createPair(address(a), address(a));
        vm.expectRevert(MockV2Factory.ZeroAddress.selector);
        factory.createPair(address(0), address(a));
    }

    // ------------------------------------------------------------------
    // MockV2Pair
    // ------------------------------------------------------------------

    function test_LiquidityMintsAndBurnsLikeV2() public {
        uint256 liquidity = _seed();
        assertEq(liquidity, 6e12 - 1000, "sqrt(4e18 * 9e6) less MINIMUM_LIQUIDITY");
        assertEq(pair.balanceOf(address(0)), 1000, "locked forever");
        assertEq(pair.totalSupply(), 6e12);
        (uint112 r0, uint112 r1, uint32 ts) = pair.getReserves();
        (uint256 x, uint256 y) = _amounts(4 ether, 9e6);
        assertEq(r0, x);
        assertEq(r1, y);
        assertEq(ts, uint32(T0));

        // a second deposit mints by the smaller ratio
        (x, y) = _amounts(2 ether, 9e6);
        uint256 more = pair.addLiquidity(x, y, alice);
        assertEq(more, 3e12, "half again by the first token");
        assertEq(pair.balanceOf(alice), 3e12);

        vm.prank(alice);
        (uint256 o0, uint256 o1) = pair.removeLiquidity(3e12, alice);
        (r0, r1,) = pair.getReserves();
        assertEq(pair.totalSupply(), 6e12);
        assertEq(o0, (3e12 * (uint256(r0) + o0)) / 9e12);
        assertEq(o1, (3e12 * (uint256(r1) + o1)) / 9e12);

        TestMemeToken c = new TestMemeToken("C", "C", 18, 1e30, address(this));
        TestMemeToken d = new TestMemeToken("D", "D", 18, 1e30, address(this));
        MockV2Pair tiny = MockV2Pair(factory.createPair(address(c), address(d)));
        c.approve(address(tiny), 1000);
        d.approve(address(tiny), 1000);
        vm.expectRevert(MockV2Pair.InsufficientLiquidityMinted.selector);
        tiny.addLiquidity(1000, 1000, address(this));
    }

    function test_SwapsPayTheV2AmountAndKeepK() public {
        _seed();
        (uint112 r0, uint112 r1,) = pair.getReserves();
        bool aIs0 = pair.token0() == address(a);
        (uint256 rA, uint256 rB) = aIs0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        uint256 expected = pair.getAmountOut(1 ether, rA, rB);
        uint256 before = b.balanceOf(alice);
        uint256 out = pair.swapExactIn(address(a), 1 ether, expected, alice);
        assertEq(out, expected);
        assertEq(b.balanceOf(alice) - before, expected);
        (r0, r1,) = pair.getReserves();
        (uint256 nA, uint256 nB) = aIs0 ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        assertEq(nA, rA + 1 ether);
        assertEq(nB, rB - expected);
        assertGe(nA * nB, rA * rB, "k only grows");

        vm.expectRevert(abi.encodeWithSelector(MockV2Pair.Slippage.selector, pair.getAmountOut(1 ether, nA, nB), type(uint256).max));
        pair.swapExactIn(address(a), 1 ether, type(uint256).max, alice);
        vm.expectRevert(abi.encodeWithSelector(MockV2Pair.NotAToken.selector, alice));
        pair.swapExactIn(alice, 1, 0, alice);

        // the raw swap: pay in first, take out no more than K allows
        a.transfer(address(pair), 1 ether);
        uint256 fair = pair.getAmountOut(1 ether, nA, nB);
        (uint256 out0, uint256 out1) = aIs0 ? (uint256(0), fair + 1) : (fair + 1, uint256(0));
        vm.expectRevert(MockV2Pair.K.selector);
        pair.swap(out0, out1, alice, "");
        (out0, out1) = aIs0 ? (uint256(0), fair) : (fair, uint256(0));
        vm.expectRevert(MockV2Pair.FlashSwapsUnsupported.selector);
        pair.swap(out0, out1, alice, hex"01");
        vm.expectRevert(MockV2Pair.InvalidTo.selector);
        pair.swap(out0, out1, address(b), "");
        vm.expectRevert(MockV2Pair.InsufficientOutputAmount.selector);
        pair.swap(0, 0, alice, "");
        pair.swap(out0, out1, alice, "");
        vm.expectRevert(MockV2Pair.InsufficientLiquidity.selector);
        pair.swap(type(uint112).max, 0, alice, "");
        vm.expectRevert(MockV2Pair.InsufficientInputAmount.selector);
        pair.swap(out0 == 0 ? 0 : 1, out1 == 0 ? 0 : 1, alice, "");
    }

    function test_CumulativePricesAccrueLikeV2() public {
        _seed();
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 p0 = (uint256(r1) << 112) / r0;
        uint256 p1 = (uint256(r0) << 112) / r1;
        assertEq(pair.price0CumulativeLast(), 0, "nothing accrues before the first reserves");
        vm.warp(T0 + 100);
        pair.sync();
        assertEq(pair.price0CumulativeLast(), p0 * 100);
        assertEq(pair.price1CumulativeLast(), p1 * 100);
        // a trade, then another update in the same second: no time, no accrual
        pair.swapExactIn(address(a), 1 ether, 0, alice);
        uint256 c0 = pair.price0CumulativeLast();
        pair.sync();
        assertEq(pair.price0CumulativeLast(), c0);
        (r0, r1,) = pair.getReserves();
        uint256 q0 = (uint256(r0) == 0) ? 0 : (uint256(r1) << 112) / r0;
        vm.warp(T0 + 160);
        pair.sync();
        assertEq(pair.price0CumulativeLast(), c0 + q0 * 60, "the new price from its first second");
    }

    function test_SyncAndSkimSettleDonations() public {
        _seed();
        a.transfer(address(pair), 5);
        pair.skim(bob);
        assertEq(a.balanceOf(bob), 5);
        a.transfer(address(pair), 7);
        pair.sync();
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(pair.token0() == address(a) ? r0 : r1, 4 ether + 7, "the donation joined the reserves");
    }

    function test_LpSharesTransfer() public {
        uint256 liquidity = _seed();
        assertTrue(pair.transfer(alice, 10));
        assertTrue(pair.approve(bob, 5));
        vm.prank(bob);
        pair.transferFrom(address(this), bob, 5);
        assertEq(pair.balanceOf(bob), 5);
        assertEq(pair.balanceOf(address(this)), liquidity - 15);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(MockV2Pair.InsufficientAllowance.selector, bob, 0, 1));
        pair.transferFrom(address(this), bob, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(MockV2Pair.InsufficientBalance.selector, alice, 10, 11));
        pair.transfer(bob, 11);
    }
}
