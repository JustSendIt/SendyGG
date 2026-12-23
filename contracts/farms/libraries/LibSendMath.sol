// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice `x * y / denominator` does not fit in 256 bits, or the denominator is zero (AMM module maths).
error AmmMathOverflow();

/**
 * @title LibSendMath
 * @notice Integer maths shared by Send DEX and revenue modules: the
 *         square root the pools mint LP shares with, and a full-precision
 *         `mulDiv` for TWAP quotes (UQ112x112 cumulative prices times large
 *         amounts overflow 256 bits).
 */
library LibSendMath {
    /// @dev Ported from solmate FixedPointMathLib.sqrt (the original `Pair`,551 uses it).
    ///      Returns floor(sqrt(x)).
    function sqrt(uint256 x) internal pure returns (uint256 z) {
        assembly ("memory-safe") {
            let y := x
            z := 181
            if iszero(lt(y, 0x10000000000000000000000000000000000)) {
                y := shr(128, y)
                z := shl(64, z)
            }
            if iszero(lt(y, 0x1000000000000000000)) {
                y := shr(64, y)
                z := shl(32, z)
            }
            if iszero(lt(y, 0x10000000000)) {
                y := shr(32, y)
                z := shl(16, z)
            }
            if iszero(lt(y, 0x1000000)) {
                y := shr(16, y)
                z := shl(8, z)
            }
            z := shr(18, mul(z, add(y, 65536)))
            z := shr(1, add(z, div(x, z)))
            z := shr(1, add(z, div(x, z)))
            z := shr(1, add(z, div(x, z)))
            z := shr(1, add(z, div(x, z)))
            z := shr(1, add(z, div(x, z)))
            z := shr(1, add(z, div(x, z)))
            z := shr(1, add(z, div(x, z)))
            z := sub(z, lt(div(x, z), z))
        }
    }

    /// @dev floor(x * y / denominator) with a 512-bit intermediate product
    ///      (Remco Bloemen's method, as in OpenZeppelin Math.mulDiv, which
    ///      the original `TWAP` and the original `SwapFeeRouterConvertLib` use).
    function mulDiv(uint256 x, uint256 y, uint256 denominator) internal pure returns (uint256 result) {
        unchecked {
            uint256 prod0;
            uint256 prod1;
            assembly ("memory-safe") {
                let mm := mulmod(x, y, not(0))
                prod0 := mul(x, y)
                prod1 := sub(sub(mm, prod0), lt(mm, prod0))
            }
            if (prod1 == 0) {
                if (denominator == 0) revert AmmMathOverflow();
                return prod0 / denominator;
            }
            if (denominator <= prod1) revert AmmMathOverflow();
            uint256 remainder;
            assembly ("memory-safe") {
                remainder := mulmod(x, y, denominator)
                prod1 := sub(prod1, gt(remainder, prod0))
                prod0 := sub(prod0, remainder)
            }
            uint256 twos = denominator & (~denominator + 1);
            assembly ("memory-safe") {
                denominator := div(denominator, twos)
                prod0 := div(prod0, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            prod0 |= prod1 * twos;
            uint256 inverse = (3 * denominator) ^ 2;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            result = prod0 * inverse;
        }
    }

    function min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}
