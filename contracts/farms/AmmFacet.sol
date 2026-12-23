// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.21;

import {ISendAmm} from "../interfaces/ISendAmm.sol";
import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendAmm,
    ITgAmmEvents,
    AmmEthPathRequired,
    AmmZeroAmount,
    AmmOpeningFee,
    AmmExpired
} from "./libraries/LibSendAmm.sol";

/**
 * @title AmmFacet
 * @notice The Send DEX as one singleton AMM inside the diamond: Uniswap V2
 *         constant-product pools keyed by an unordered pair of ledger ids,
 *         0.3% swap fee (0.25% to LPs, 0.05% minted to the treasury as LP),
 *         multi-hop routing, and payable ETH entry points. Pools pair the
 *         diamond's two currencies only, so the one market is SEND/ETH.
 * @dev    Ported from the original `Factory`, the original `Pair` and the original `Router`;
 *         the logic lives in LibSendAmm so the fee router and protocol-owned
 *         liquidity trade through it internally. Every function trades the
 *         CALLER's ledger balances, so another module self-calls it after
 *         moving tokens to the diamond's own account (`ISendAmm(address(this))`).
 *         Every swap and liquidity call carries a `deadline` (a block time):
 *         a signed call that sits unmined and lands later reverts with
 *         `AmmExpired` instead of trading at a stale minimum. A module that
 *         self-calls inside its own transaction passes `block.timestamp`.
 */
contract AmmFacet is ISendAmm, ITgAmmEvents, Guarded {
    bytes32 private constant MODULE = LibSendAmm.MODULE;

    /// @dev The call must land no later than `deadline` (the audit of 2026-12-08).
    modifier ensure(uint256 deadline) {
        if (block.timestamp > deadline) revert AmmExpired(deadline);
        _;
    }

    /// @inheritdoc ISendAmm
    function ammPoolOf(uint256 tokenA, uint256 tokenB) external view returns (uint256 poolId) {
        poolId = LibSendAmm.poolIdOf(tokenA, tokenB);
    }

    /// @inheritdoc ISendAmm
    /// @dev Permissionless and uncapped (the source's 10,000-pair cap was a DoS);
    ///      refuses any pair but SEND/ETH (`AmmNotCurrency`). Costs the opener
    ///      `OPENING_FEE` (0.006 ETH) of ledger ETH, to the treasury: send it
    ///      as `msg.value` or deposit it first.
    function ammCreatePool(uint256 tokenA, uint256 tokenB) external payable nonReentrant(MODULE) returns (uint256 poolId) {
        LibLedger.wrapValue();
        poolId = LibSendAmm.openPool(msg.sender, tokenA, tokenB);
    }

    /// @inheritdoc ISendAmm
    function ammLpTokenId(uint256 poolId) external pure returns (uint256) {
        return LibSendAmm.lpId(poolId);
    }

    /// @inheritdoc ISendAmm
    function ammReserves(uint256 poolId)
        external
        view
        returns (uint256 token0, uint256 token1, uint256 reserve0, uint256 reserve1)
    {
        LibSendAmm.Pool storage p = LibSendAmm.requirePool(poolId);
        return (p.token0, p.token1, p.reserve0, p.reserve1);
    }

    /// @inheritdoc ISendAmm
    function ammAddLiquidity(
        uint256 tokenA,
        uint256 tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external ensure(deadline) nonReentrant(MODULE) returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        (amountA, amountB, liquidity) =
            LibSendAmm.addLiquidity(msg.sender, tokenA, tokenB, amountADesired, amountBDesired, amountAMin, amountBMin, to);
        _earnLiquidity();
    }

    /// @inheritdoc ISendAmm
    /// @dev Open while paused and on disabled pools, so LPs can always exit.
    function ammRemoveLiquidity(
        uint256 tokenA,
        uint256 tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to,
        uint256 deadline
    ) external ensure(deadline) nonReentrant(MODULE) returns (uint256 amountA, uint256 amountB) {
        return LibSendAmm.removeLiquidity(msg.sender, tokenA, tokenB, liquidity, amountAMin, amountBMin, to);
    }

    /// @inheritdoc ISendAmm
    function ammSwapExactIn(uint256[] calldata path, uint256 amountIn, uint256 amountOutMin, address to, uint256 deadline)
        external
        ensure(deadline)
        nonReentrant(MODULE)
        returns (uint256 amountOut)
    {
        amountOut = LibSendAmm.swapExactIn(msg.sender, path, amountIn, amountOutMin, to);
        _earnSwap();
    }

    /// @inheritdoc ISendAmm
    function ammQuoteExactIn(uint256[] calldata path, uint256 amountIn) external view returns (uint256 amountOut) {
        (, uint256[] memory amounts) = LibSendAmm.getAmountsOut(path, amountIn);
        return amounts[amounts.length - 1];
    }

    /// @notice Buys exactly `amountOut` of the last token of `path` for at
    ///         most `amountInMax` of `path[0]` from the caller, no later than
    ///         `deadline`.
    /// @dev Ported from the original `Router` (swapTokensForExactTokens).
    function ammSwapExactOut(uint256[] calldata path, uint256 amountOut, uint256 amountInMax, address to, uint256 deadline)
        external
        ensure(deadline)
        nonReentrant(MODULE)
        returns (uint256 amountIn)
    {
        amountIn = LibSendAmm.swapExactOut(msg.sender, path, amountOut, amountInMax, to);
        _earnSwap();
    }

    /// @notice What `ammSwapExactOut` would charge now.
    function ammQuoteExactOut(uint256[] calldata path, uint256 amountOut) external view returns (uint256 amountIn) {
        (, uint256[] memory amounts) = LibSendAmm.getAmountsIn(path, amountOut);
        return amounts[0];
    }

    /// @notice Pays `msg.value` (wrapped to ledger ETH) into the pool of
    ///         `token`/ETH with up to `amountTokenDesired` of `token`. ETH the
    ///         deposit does not use stays in the caller's ledger balance. When
    ///         this call opens the pool, `OPENING_FEE` comes off the top of
    ///         `msg.value` first and only the rest is liquidity. Reverts past
    ///         `deadline`.
    /// @dev Ported from the original `Router` (addLiquidityETH); the refund
    ///      is the unspent ledger ETH instead of an ETH send.
    function ammAddLiquidityEth(
        uint256 token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountEthMin,
        address to,
        uint256 deadline
    ) external payable ensure(deadline) nonReentrant(MODULE) returns (uint256 amountToken, uint256 amountEth, uint256 liquidity) {
        LibLedger.wrapValue();
        uint256 ethIn = msg.value;
        if (LibSendAmm.poolIdOf(token, LibLedger.ETH) == 0 && msg.sender != address(this)) {
            if (ethIn < LibSendAmm.OPENING_FEE) revert AmmOpeningFee(ethIn, LibSendAmm.OPENING_FEE);
            ethIn -= LibSendAmm.OPENING_FEE;
        }
        (amountToken, amountEth, liquidity) = LibSendAmm.addLiquidity(
            msg.sender, token, LibLedger.ETH, amountTokenDesired, ethIn, amountTokenMin, amountEthMin, to
        );
        _earnLiquidity();
    }

    /// @notice Swaps exactly `msg.value` of ETH along `path` (which starts at
    ///         ETH), no later than `deadline`.
    /// @dev Ported from the original `Router` (swapExactETHForTokens).
    function ammSwapExactEthIn(uint256[] calldata path, uint256 amountOutMin, address to, uint256 deadline)
        external
        payable
        ensure(deadline)
        nonReentrant(MODULE)
        returns (uint256 amountOut)
    {
        if (path.length == 0 || path[0] != LibLedger.ETH) revert AmmEthPathRequired();
        if (msg.value == 0) revert AmmZeroAmount();
        LibLedger.wrapValue();
        amountOut = LibSendAmm.swapExactIn(msg.sender, path, msg.value, amountOutMin, to);
        _earnSwap();
    }

    /// @notice Buys exactly `amountOut` with at most `msg.value` of ETH, no
    ///         later than `deadline`; the rest stays in the caller's ledger ETH.
    /// @dev Ported from the original `Router` (swapETHForExactTokens).
    function ammSwapEthForExactOut(uint256[] calldata path, uint256 amountOut, address to, uint256 deadline)
        external
        payable
        ensure(deadline)
        nonReentrant(MODULE)
        returns (uint256 amountIn)
    {
        if (path.length == 0 || path[0] != LibLedger.ETH) revert AmmEthPathRequired();
        LibLedger.wrapValue();
        amountIn = LibSendAmm.swapExactOut(msg.sender, path, amountOut, msg.value, to);
        _earnSwap();
    }

    // Send Power for the trader. Another module trading through the AMM (a self-call) is the diamond and
    // earns nothing here: that module pays its own player. A swap pays its fee, so a few a day count; adding
    // liquidity counts once a day, so adding and removing again can't be looped for points.
    function _earnSwap() private {
        LibSendPower.earn(msg.sender, LibSendPower.AMM_SWAP, 0);
    }

    function _earnLiquidity() private {
        LibSendPower.earn(msg.sender, LibSendPower.AMM_LIQUIDITY, 0);
    }
}
