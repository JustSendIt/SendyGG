// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.21;

/// @title Send's singleton AMM (Send DEX, ported)
/// @notice Served by the AmmFacet. Pools are structs inside the
///         diamond, keyed by an unordered pair of ledger token ids; LP shares
///         are ledger ids of kind LP. Every function trades the CALLER's
///         ledger balances, so another module (the bonding curve, protocol-
///         owned liquidity) uses the AMM with an external self-call,
///         `ISendAmm(address(this))`, after moving the tokens it wants to
///         trade to the diamond's own ledger account, `address(this)`.
interface ISendAmm {
    /// @notice Pool id for the pair, or 0 when there is none. Order does not matter.
    function ammPoolOf(uint256 tokenA, uint256 tokenB) external view returns (uint256 poolId);

    /// @notice Opens an empty pool for the pair. Anyone may, for 0.006 ETH to the treasury.
    function ammCreatePool(uint256 tokenA, uint256 tokenB) external payable returns (uint256 poolId);

    /// @notice Ledger id of the pool's LP share.
    function ammLpTokenId(uint256 poolId) external pure returns (uint256);

    /// @notice Reserves, ordered as the pool stores its two tokens.
    function ammReserves(uint256 poolId)
        external
        view
        returns (uint256 token0, uint256 token1, uint256 reserve0, uint256 reserve1);

    /// @notice Adds liquidity from the caller (creating the pool if needed) and
    ///         mints LP shares to `to`. Reverts once the block time is past
    ///         `deadline` (`AmmExpired`); a module that self-calls passes
    ///         `block.timestamp`.
    function ammAddLiquidity(
        uint256 tokenA,
        uint256 tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external returns (uint256 amountA, uint256 amountB, uint256 liquidity);

    /// @notice Burns the caller's LP shares and pays both tokens to `to`, no
    ///         later than `deadline`.
    function ammRemoveLiquidity(
        uint256 tokenA,
        uint256 tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external returns (uint256 amountA, uint256 amountB);

    /// @notice Swaps exactly `amountIn` of `path[0]` from the caller along
    ///         `path` and pays at least `amountOutMin` of the last token to
    ///         `to`, no later than `deadline`.
    function ammSwapExactIn(uint256[] calldata path, uint256 amountIn, uint256 amountOutMin, address to, uint256 deadline)
        external
        returns (uint256 amountOut);

    /// @notice What `ammSwapExactIn` would pay out now.
    function ammQuoteExactIn(uint256[] calldata path, uint256 amountIn) external view returns (uint256 amountOut);
}
