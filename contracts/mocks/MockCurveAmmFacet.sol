// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";

/// @notice The mock AMM refused (a test switch, or a minimum not met).
error MockCurveAmmRefused();

/// @dev Test-only storage of MockCurveAmmFacet.
library LibMockCurveAmm {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.mock.curveamm")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x7818818b2434c7a842e9c532569de314eb64f235a4c0c1b9f35f5d738f1eaf00;

    struct Pool {
        uint256 token0;
        uint256 token1;
        uint256 reserve0;
        uint256 reserve1;
    }

    /// @custom:storage-location erc7201:send.mock.curveamm
    struct Storage {
        mapping(uint256 => mapping(uint256 => uint256)) poolOf; // token0 => token1 => pool id
        mapping(uint256 => Pool) pools; // ids from 1
        uint256 poolCount;
        bool refuse;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}

/// @dev Test-only stand-in for the Send AMM, implementing just the ISendAmm
///      functions the curve module calls (the SEND/ETH pool), as a plain
///      constant-product pool that keeps its tokens in its own escrow. Never cut into a real
///      diamond: its selectors are the AMM module's.
contract MockCurveAmmFacet is Guarded {
    bytes32 private constant ESCROW = "mock.curveamm";

    /// @dev Test switch: make every ammAddLiquidity revert.
    function mockCurveAmmSetRefuse(bool refuse) external onlyOwner {
        LibMockCurveAmm.s().refuse = refuse;
    }

    function ammPoolOf(uint256 tokenA, uint256 tokenB) public view returns (uint256 poolId) {
        (uint256 t0, uint256 t1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        return LibMockCurveAmm.s().poolOf[t0][t1];
    }

    function ammCreatePool(uint256 tokenA, uint256 tokenB) public returns (uint256 poolId) {
        poolId = ammPoolOf(tokenA, tokenB);
        if (poolId != 0) return poolId;
        LibMockCurveAmm.Storage storage st = LibMockCurveAmm.s();
        (uint256 t0, uint256 t1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        poolId = ++st.poolCount;
        st.poolOf[t0][t1] = poolId;
        st.pools[poolId] = LibMockCurveAmm.Pool(t0, t1, 0, 0);
    }

    function ammLpTokenId(uint256 poolId) public pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_LP, poolId);
    }

    function ammReserves(uint256 poolId)
        external
        view
        returns (uint256 token0, uint256 token1, uint256 reserve0, uint256 reserve1)
    {
        LibMockCurveAmm.Pool storage p = LibMockCurveAmm.s().pools[poolId];
        return (p.token0, p.token1, p.reserve0, p.reserve1);
    }

    /// @dev Takes amounts in the pool ratio (all of them for an empty pool) from
    ///      the caller and mints sqrt(a * b) LP to `to` on the first deposit.
    function ammAddLiquidity(
        uint256 tokenA,
        uint256 tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 /* deadline */
    ) external returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        if (LibMockCurveAmm.s().refuse) revert MockCurveAmmRefused();
        uint256 poolId = ammCreatePool(tokenA, tokenB);
        (amountA, amountB, liquidity) =
            _amounts(poolId, LibMockCurveAmm.s().pools[poolId].token0 == tokenA, amountADesired, amountBDesired);
        if (amountA < amountAMin || amountB < amountBMin || liquidity == 0) revert MockCurveAmmRefused();
        _deposit(poolId, tokenA, tokenB, amountA, amountB);
        LibLedger.mint(to, ammLpTokenId(poolId), liquidity);
    }

    /// @dev The pool and the side are read here, not passed: `ammAddLiquidity` has no stack to spare.
    function _deposit(uint256 poolId, uint256 tokenA, uint256 tokenB, uint256 amountA, uint256 amountB) private {
        LibMockCurveAmm.Pool storage p = LibMockCurveAmm.s().pools[poolId];
        bool aIs0 = p.token0 == tokenA;
        address esc = LibLedger.escrow(ESCROW);
        LibLedger.move(msg.sender, esc, tokenA, amountA);
        LibLedger.move(msg.sender, esc, tokenB, amountB);
        if (aIs0) {
            p.reserve0 += amountA;
            p.reserve1 += amountB;
        } else {
            p.reserve1 += amountA;
            p.reserve0 += amountB;
        }
    }

    function _amounts(uint256 poolId, bool aIs0, uint256 wantA, uint256 wantB)
        private
        view
        returns (uint256 amountA, uint256 amountB, uint256 liquidity)
    {
        LibMockCurveAmm.Pool storage p = LibMockCurveAmm.s().pools[poolId];
        (uint256 rA, uint256 rB) = aIs0 ? (p.reserve0, p.reserve1) : (p.reserve1, p.reserve0);
        if (rA == 0 && rB == 0) return (wantA, wantB, _sqrt(wantA * wantB));
        amountA = wantA;
        amountB = (wantA * rB) / rA;
        if (amountB > wantB) {
            amountB = wantB;
            amountA = (wantB * rA) / rB;
        }
        uint256 supply = LibLedger.totalSupply(ammLpTokenId(poolId));
        uint256 la = (amountA * supply) / rA;
        uint256 lb = (amountB * supply) / rB;
        liquidity = la < lb ? la : lb;
    }

    function _sqrt(uint256 x) private pure returns (uint256 z) {
        if (x == 0) return 0;
        z = x;
        uint256 y = (x + 1) / 2;
        while (y < z) {
            z = y;
            y = (x / y + y) / 2;
        }
    }
}
