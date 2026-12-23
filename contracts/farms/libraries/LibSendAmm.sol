// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendMath} from "./LibSendMath.sol";

/// @notice A pool needs two different tokens.
error AmmIdenticalTokens(uint256 token);
/// @notice Pools pair the two currencies only (ETH and SEND), so the one market is SEND/ETH.
error AmmNotCurrency(uint256 token);
/// @notice The owner has blocked this token from trading.
error AmmTokenBlocked(uint256 token);
/// @notice The pair already has a pool.
error AmmPoolExists(uint256 poolId);
/// @notice No pool has this id.
error AmmPoolNotFound(uint256 poolId);
/// @notice The pair has no pool.
error AmmNoPool(uint256 tokenA, uint256 tokenB);
/// @notice The owner has disabled this pool; only withdrawals work.
error AmmPoolDisabled(uint256 poolId);
/// @notice A path needs at least two tokens.
error AmmInvalidPath();
/// @notice A path may hold at most `MAX_PATH_LENGTH` tokens.
error AmmPathTooLong(uint256 length);
/// @notice A path may use each pool once.
error AmmCyclicPath(uint256 poolId);
/// @notice An amount that must be positive was zero.
error AmmZeroAmount();
/// @notice The pool cannot pay that much out.
error AmmInsufficientLiquidity();
/// @notice The swap pays less than the caller's minimum.
error AmmInsufficientOutputAmount(uint256 amountOut, uint256 amountOutMin);
/// @notice The swap costs more than the caller's maximum.
error AmmExcessiveInputAmount(uint256 amountIn, uint256 amountInMax);
/// @notice The deposit of token A comes out below its minimum.
error AmmInsufficientAAmount(uint256 amount, uint256 amountMin);
/// @notice The deposit of token B comes out below its minimum.
error AmmInsufficientBAmount(uint256 amount, uint256 amountMin);
/// @notice The first deposit needs at least 1,000 wei of each token.
error AmmMinInitialTokens();
/// @notice The first deposit needs sqrt(amount0 * amount1) above 1,000,000.
error AmmInsufficientInitialLiquidity(uint256 rawLiquidity);
/// @notice The deposit is too small to mint a single LP share.
error AmmInsufficientLiquidityMinted();
/// @notice The withdrawal is too small to pay out both tokens.
error AmmInsufficientLiquidityBurned();
/// @notice The call landed after the `deadline` (a block time) its sender gave it.
error AmmExpired(uint256 deadline);
/// @notice The constant-product check (with the 0.3% fee) failed.
error AmmK();
/// @notice Reserves must fit in 112 bits (the cumulative-price format).
error AmmOverflow();
/// @notice Tokens cannot be paid into the AMM's own escrow accounts.
error AmmInvalidRecipient(address to);
/// @notice `ammHarvest` runs at most every five minutes per pool.
error AmmHarvestTooSoon(uint256 readyAt);
/// @notice The pool holds no liquidity.
error AmmEmptyPool(uint256 poolId);
/// @notice No protocol fee has accrued since the last liquidity event or harvest.
error AmmNothingToHarvest(uint256 poolId);
/// @notice The escrow holds nothing beyond the pools' reserves of this token.
error AmmNothingToSkim(uint256 token);
/// @notice The ETH entry points need ETH (ledger id 1) as the first token.
error AmmEthPathRequired();
/// @notice Opening a pool costs `OPENING_FEE` of the opener's ledger ETH (send it with the call).
error AmmOpeningFee(uint256 available, uint256 fee);
/// @notice Only a pool nobody owns any share of (the locked MINIMUM_LIQUIDITY alone) can be restarted.
error AmmNotRestartable(uint256 poolId, uint256 totalSupply);

/// @notice Everything about one pool, for the game UI.
struct AmmPoolView {
    uint256 poolId;
    uint256 token0;
    uint256 token1;
    uint256 reserve0;
    uint256 reserve1;
    uint256 lpTokenId;
    uint256 totalSupply; // LP shares, MINIMUM_LIQUIDITY in the dead escrow included
    uint256 kLast;
    uint256 price0CumulativeLast;
    uint256 price1CumulativeLast;
    uint32 blockTimestampLast;
    uint64 lastHarvestAt;
    uint64 createdAt;
    bool disabled;
    uint256 pendingProtocolFeeLp; // LP the treasury would receive at the next mint, burn or harvest
}

/// @notice One account's share of one pool.
struct AmmPosition {
    uint256 poolId;
    uint256 lpTokenId;
    uint256 liquidity;
    uint256 amount0; // what burning `liquidity` would pay now
    uint256 amount1;
}

/// @notice The AMM's fixed numbers and where its tokens sit.
struct AmmConfigView {
    uint256 feeBps;
    uint256 lpFeeBps;
    uint256 protocolFeeBps;
    uint256 minimumLiquidity;
    uint256 harvestInterval;
    uint256 maxPathLength;
    address treasury;
    address escrow;
    address deadEscrow;
    bool paused;
}

/// @title Events of Send AMM module
interface ITgAmmEvents {
    event AmmPoolCreated(uint256 indexed poolId, uint256 indexed token0, uint256 indexed token1, uint256 poolCount);
    event AmmMint(
        uint256 indexed poolId, address indexed sender, address indexed to, uint256 amount0, uint256 amount1, uint256 liquidity
    );
    event AmmBurn(
        uint256 indexed poolId, address indexed sender, address indexed to, uint256 amount0, uint256 amount1, uint256 liquidity
    );
    event AmmSwap(
        uint256 indexed poolId,
        address indexed sender,
        address indexed to,
        uint256 amount0In,
        uint256 amount1In,
        uint256 amount0Out,
        uint256 amount1Out
    );
    event AmmSync(uint256 indexed poolId, uint112 reserve0, uint112 reserve1);
    event AmmProtocolFeeMinted(uint256 indexed poolId, address indexed treasury, uint256 liquidity);
    event AmmProtocolFeeHarvested(uint256 indexed poolId, address indexed caller, uint256 lpMinted, uint256 kLast);
    event AmmSkimmed(uint256 indexed token, address indexed to, uint256 amount);
    event AmmPoolDisabledSet(uint256 indexed poolId, bool disabled);
    event AmmTokenBlockedSet(uint256 indexed token, bool blocked);
    event AmmOpeningFeePaid(uint256 indexed poolId, address indexed opener, address indexed treasury, uint256 fee);
    event AmmPoolRestarted(
        uint256 indexed poolId, address indexed caller, uint256 dust0, uint256 dust1, uint256 amount0, uint256 amount1
    );
}

/**
 * @title LibSendAmm
 * @notice State and logic of Send's singleton constant-product AMM, the port
 *         of the original `Factory` + the original `Pair` + the original `Router`. Every pool is a
 *         struct in this namespace; every pool's tokens sit together in the
 *         module escrow `escrow()`, and `reserveTotal[token]` (the sum of all
 *         pools' reserves of a token) is what that escrow must hold. Pools
 *         pair currencies only, and the diamond has two (ETH and SEND), so in
 *         practice there is one pool, SEND/ETH; the code stays general (a
 *         registry, multi-hop paths) as the source is.
 * @dev    Pool ids are 1, 2, 3, ... in creation order, so 0 means "no pool".
 *         LP shares are ledger id `makeId(KIND_LP, poolId)`.
 *
 *         Fees, as Uniswap V2 with the protocol fee switched on: swaps pay
 *         0.3% of the input into the reserves; one sixth of the growth of
 *         sqrt(k) (0.05% of volume) is minted as LP to `LibGuard.treasury()`
 *         at the next liquidity event or `harvest`, leaving 0.25% to LPs.
 *         `kLast` is written on every mint and burn from the very first
 *         deposit, so the protocol fee is on from pool creation (the source
 *         left it off until a gated `harvest()` bootstrap, the original `Pair`).
 *
 *         Other modules call these functions internally (the fee router and
 *         protocol-owned liquidity) with an explicit `payer`, or go through
 *         `ISendAmm` with an external self-call.
 */
library LibSendAmm {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.amm")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x4c93a941448c108aee496df82499d775ecbc73cec0cd1eeb74e14f7fa19b4500;

    /// @dev Pause key, reentrancy lock and escrow name of the module.
    bytes32 internal constant MODULE = "farms.amm";
    /// @dev Keyless account that holds each pool's locked MINIMUM_LIQUIDITY (the source's 0xdead).
    bytes32 internal constant DEAD = "farms.amm.dead";

    /// @dev Ported from the original `Pair` and the original `Router` (997/1000).
    uint256 internal constant FEE_BPS = 30;
    uint256 internal constant LP_FEE_BPS = 25;
    uint256 internal constant PROTOCOL_FEE_BPS = 5;
    /// @dev Ported from the original `Pair`,161-169.
    uint256 internal constant MINIMUM_LIQUIDITY = 1000;
    /// @dev Ported from the original `Pair`.
    uint256 internal constant HARVEST_INTERVAL = 5 minutes;
    /// @dev Ported from the original `Router` (L-06 path length limit).
    uint256 internal constant MAX_PATH_LENGTH = 10;
    uint256 internal constant Q112 = 2 ** 112;
    /// @dev The upstream ruling of 2026-10-25 (the original `Factory`, POOL_OPENING_FEE): opening a pool costs
    ///      exactly 0.006 ETH, paid by the opener to the treasury. A module opening a pool from the diamond's own
    ///      account (curve graduation, protocol-owned liquidity) pays nothing: that ETH is already the treasury's side.
    uint256 internal constant OPENING_FEE = 0.006 ether;

    struct Pool {
        uint256 token0; // the smaller ledger id
        uint256 token1;
        uint112 reserve0;
        uint112 reserve1;
        uint32 blockTimestampLast;
        uint256 kLast; // reserve0 * reserve1 after the latest liquidity event or harvest
        uint256 price0CumulativeLast; // token1 per token0, UQ112x112 * seconds
        uint256 price1CumulativeLast; // token0 per token1, UQ112x112 * seconds
        uint64 lastHarvestAt;
        uint64 createdAt; // non-zero once the pool exists
        bool disabled;
    }

    /// @custom:storage-location erc7201:send.farms.amm
    struct Storage {
        uint256 poolCount;
        mapping(uint256 => Pool) pools;
        mapping(uint256 => mapping(uint256 => uint256)) poolOf; // token0 => token1 => poolId
        mapping(uint256 => uint256) reserveTotal; // token => sum of every pool's reserve of it
        mapping(uint256 => bool) blocked;
        mapping(uint256 => uint256[]) poolsOfToken;
        bool initialized;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // ids and lookups
    // ------------------------------------------------------------------

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function deadEscrow() internal pure returns (address) {
        return LibLedger.escrow(DEAD);
    }

    function lpId(uint256 poolId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_LP, poolId);
    }

    function sortTokens(uint256 a, uint256 b) internal pure returns (uint256, uint256) {
        if (a == b) revert AmmIdenticalTokens(a);
        return a < b ? (a, b) : (b, a);
    }

    /// @notice Pool id of the pair, 0 when there is none (or a == b).
    function poolIdOf(uint256 a, uint256 b) internal view returns (uint256) {
        if (a == b) return 0;
        return a < b ? s().poolOf[a][b] : s().poolOf[b][a];
    }

    function requirePool(uint256 poolId) internal view returns (Pool storage p) {
        p = s().pools[poolId];
        if (p.createdAt == 0) revert AmmPoolNotFound(poolId);
    }

    /// @dev Swaps, deposits and harvests need the module unpaused, the pool
    ///      enabled and neither token blocked (the original `Pair`,259-261).
    ///      Withdrawals skip this check, so LPs can always exit (:211-251).
    function requireTradable(uint256 poolId) internal view returns (Pool storage p) {
        LibGuard.enforceNotPaused(MODULE);
        p = requirePool(poolId);
        if (p.disabled) revert AmmPoolDisabled(poolId);
        Storage storage st = s();
        if (st.blocked[p.token0]) revert AmmTokenBlocked(p.token0);
        if (st.blocked[p.token1]) revert AmmTokenBlocked(p.token1);
    }

    function checkRecipient(address to) internal pure {
        if (to == escrow() || to == deadEscrow()) revert AmmInvalidRecipient(to);
    }

    /// @notice Reserves of `p` as (reserve of tokenIn, reserve of the other token).
    function reservesFor(Pool storage p, uint256 tokenIn) internal view returns (uint256 rIn, uint256 rOut) {
        return tokenIn == p.token0 ? (uint256(p.reserve0), uint256(p.reserve1)) : (uint256(p.reserve1), uint256(p.reserve0));
    }

    // ------------------------------------------------------------------
    // pool creation
    // ------------------------------------------------------------------

    /// @dev Ported from the original `Factory`. A pool is a struct, not a
    ///      contract, so nothing is deployed. There is no MAX_PAIRS: the
    ///      source's fixed 10,000-pair cap (:79,249) could be filled by
    ///      strangers with throwaway tokens and then block every later pair.
    ///      Here strangers have nothing to fill it with: the diamond's only
    ///      tokens are its two currencies, so the only pool that can exist
    ///      is SEND/ETH. The source's EOA / ERC-777 checks become "both ids
    ///      are currencies and neither is blocked".
    function createPool(uint256 tokenA, uint256 tokenB) internal returns (uint256 poolId) {
        LibGuard.enforceNotPaused(MODULE);
        (uint256 t0, uint256 t1) = sortTokens(tokenA, tokenB);
        _checkPoolable(t0);
        _checkPoolable(t1);
        Storage storage st = s();
        uint256 existing = st.poolOf[t0][t1];
        if (existing != 0) revert AmmPoolExists(existing);
        poolId = ++st.poolCount;
        Pool storage p = st.pools[poolId];
        p.token0 = t0;
        p.token1 = t1;
        p.createdAt = uint64(block.timestamp);
        st.poolOf[t0][t1] = poolId;
        st.poolsOfToken[t0].push(poolId);
        st.poolsOfToken[t1].push(poolId);
        // The source gave every pair the same name; name each market.
        LibLedger.setMeta(lpId(poolId), string.concat("Send LP ", _symbol(t0), "/", _symbol(t1)), "SLP", 18);
        emit ITgAmmEvents.AmmPoolCreated(poolId, t0, t1, poolId);
    }

    /// @notice Opens the pool for `opener`, who pays `OPENING_FEE` of ledger ETH to the treasury first.
    /// @dev Ported from the original `Factory` (createPair, payable) and the original `Router` (_pairOrOpen):
    ///      the fee moves after the pool exists, as the source pays it last. The diamond itself pays nothing.
    function openPool(address opener, uint256 tokenA, uint256 tokenB) internal returns (uint256 poolId) {
        poolId = createPool(tokenA, tokenB);
        if (opener == address(this)) return poolId;
        uint256 have = LibLedger.balanceOf(opener, LibLedger.ETH);
        if (have < OPENING_FEE) revert AmmOpeningFee(have, OPENING_FEE);
        address treasury = LibGuard.treasury();
        LibLedger.move(opener, treasury, LibLedger.ETH, OPENING_FEE);
        emit ITgAmmEvents.AmmOpeningFeePaid(poolId, opener, treasury, OPENING_FEE);
    }

    function _checkPoolable(uint256 token) private view {
        if (!LibLedger.isCurrency(token)) revert AmmNotCurrency(token);
        if (s().blocked[token]) revert AmmTokenBlocked(token);
    }

    function _symbol(uint256 token) private view returns (string memory) {
        LibLedger.Meta storage m = LibLedger.s().meta[token];
        return m.set ? m.symbol : "?";
    }

    // ------------------------------------------------------------------
    // pricing (the original `Router`, 553-570)
    // ------------------------------------------------------------------

    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) internal pure returns (uint256) {
        if (amountIn == 0) revert AmmZeroAmount();
        if (reserveIn == 0 || reserveOut == 0) revert AmmInsufficientLiquidity();
        uint256 amountInWithFee = amountIn * 997;
        return (amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee);
    }

    function getAmountIn(uint256 amountOut, uint256 reserveIn, uint256 reserveOut) internal pure returns (uint256) {
        if (amountOut == 0) revert AmmZeroAmount();
        if (reserveIn == 0 || reserveOut <= amountOut) revert AmmInsufficientLiquidity();
        return (reserveIn * amountOut * 1000) / ((reserveOut - amountOut) * 997) + 1;
    }

    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) internal pure returns (uint256) {
        if (amountA == 0) revert AmmZeroAmount();
        if (reserveA == 0 || reserveB == 0) revert AmmInsufficientLiquidity();
        return (amountA * reserveB) / reserveA;
    }

    /// @dev One pool per hop, each enabled, none used twice (the original `Router`,538-542).
    function pathPools(uint256[] memory path) internal view returns (uint256[] memory ids) {
        uint256 n = path.length;
        if (n < 2) revert AmmInvalidPath();
        if (n > MAX_PATH_LENGTH) revert AmmPathTooLong(n);
        ids = new uint256[](n - 1);
        for (uint256 i; i < n - 1; ++i) {
            if (path[i] == path[i + 1]) revert AmmIdenticalTokens(path[i]);
            uint256 id = poolIdOf(path[i], path[i + 1]);
            if (id == 0) revert AmmNoPool(path[i], path[i + 1]);
            if (s().pools[id].disabled) revert AmmPoolDisabled(id);
            for (uint256 j; j < i; ++j) {
                if (ids[j] == id) revert AmmCyclicPath(id);
            }
            ids[i] = id;
        }
    }

    function getAmountsOut(uint256[] memory path, uint256 amountIn)
        internal
        view
        returns (uint256[] memory ids, uint256[] memory amounts)
    {
        ids = pathPools(path);
        amounts = new uint256[](path.length);
        amounts[0] = amountIn;
        for (uint256 i; i < ids.length; ++i) {
            (uint256 rIn, uint256 rOut) = reservesFor(s().pools[ids[i]], path[i]);
            amounts[i + 1] = getAmountOut(amounts[i], rIn, rOut);
        }
    }

    function getAmountsIn(uint256[] memory path, uint256 amountOut)
        internal
        view
        returns (uint256[] memory ids, uint256[] memory amounts)
    {
        ids = pathPools(path);
        amounts = new uint256[](path.length);
        amounts[path.length - 1] = amountOut;
        for (uint256 i = ids.length; i > 0; --i) {
            (uint256 rIn, uint256 rOut) = reservesFor(s().pools[ids[i - 1]], path[i - 1]);
            amounts[i - 1] = getAmountIn(amounts[i], rIn, rOut);
        }
    }

    // ------------------------------------------------------------------
    // swaps
    // ------------------------------------------------------------------

    /// @notice Swaps exactly `amountIn` of `path[0]` from `payer` and pays the
    ///         output to `to`. Intermediate amounts never leave the escrow.
    function swapExactIn(address payer, uint256[] memory path, uint256 amountIn, uint256 amountOutMin, address to)
        internal
        returns (uint256 amountOut)
    {
        checkRecipient(to);
        (uint256[] memory ids, uint256[] memory amounts) = getAmountsOut(path, amountIn);
        amountOut = amounts[amounts.length - 1];
        if (amountOut < amountOutMin) revert AmmInsufficientOutputAmount(amountOut, amountOutMin);
        _execute(payer, path, ids, amounts, to);
    }

    /// @notice Buys exactly `amountOut` of the last token for at most `amountInMax`.
    function swapExactOut(address payer, uint256[] memory path, uint256 amountOut, uint256 amountInMax, address to)
        internal
        returns (uint256 amountIn)
    {
        checkRecipient(to);
        (uint256[] memory ids, uint256[] memory amounts) = getAmountsIn(path, amountOut);
        amountIn = amounts[0];
        if (amountIn > amountInMax) revert AmmExcessiveInputAmount(amountIn, amountInMax);
        _execute(payer, path, ids, amounts, to);
    }

    function _execute(address payer, uint256[] memory path, uint256[] memory ids, uint256[] memory amounts, address to)
        private
    {
        address esc = escrow();
        LibLedger.move(payer, esc, path[0], amounts[0]);
        for (uint256 i; i < ids.length; ++i) {
            _swapHop(ids[i], path[i], amounts[i], amounts[i + 1], payer, i + 1 == ids.length ? to : esc);
        }
        LibLedger.move(esc, to, path[path.length - 1], amounts[amounts.length - 1]);
    }

    /// @dev Ported from the original `Pair`: the k check with the 0.3%
    ///      input fee, then reserves and cumulative prices, then the event.
    ///      No flash swaps (the source refuses callback data, :263).
    function _swapHop(uint256 poolId, uint256 tokenIn, uint256 amountIn, uint256 amountOut, address sender, address to)
        private
    {
        Pool storage p = requireTradable(poolId);
        bool zeroForOne = tokenIn == p.token0;
        (uint256 b0, uint256 b1) = _hopBalances(p.reserve0, p.reserve1, zeroForOne, amountIn, amountOut);
        _update(poolId, p, b0, b1);
        Storage storage st = s();
        st.reserveTotal[tokenIn] += amountIn;
        st.reserveTotal[zeroForOne ? p.token1 : p.token0] -= amountOut;
        if (zeroForOne) emit ITgAmmEvents.AmmSwap(poolId, sender, to, amountIn, 0, 0, amountOut);
        else emit ITgAmmEvents.AmmSwap(poolId, sender, to, 0, amountIn, amountOut, 0);
    }

    /// @dev New balances after one hop, checked against x*y=k with the 0.3%
    ///      fee on the input side (the original `Pair`,292-304).
    function _hopBalances(uint256 r0, uint256 r1, bool zeroForOne, uint256 amountIn, uint256 amountOut)
        private
        pure
        returns (uint256 b0, uint256 b1)
    {
        if (amountOut == 0) revert AmmZeroAmount();
        if (zeroForOne) {
            if (amountOut >= r1) revert AmmInsufficientLiquidity();
            b0 = r0 + amountIn;
            b1 = r1 - amountOut;
            if ((b0 * 1000 - amountIn * 3) * (b1 * 1000) < r0 * r1 * 1_000_000) revert AmmK();
        } else {
            if (amountOut >= r0) revert AmmInsufficientLiquidity();
            b0 = r0 - amountOut;
            b1 = r1 + amountIn;
            if ((b0 * 1000) * (b1 * 1000 - amountIn * 3) < r0 * r1 * 1_000_000) revert AmmK();
        }
    }

    // ------------------------------------------------------------------
    // liquidity
    // ------------------------------------------------------------------

    /// @notice Router-style deposit (the original `Router`,578-598): creates
    ///         the pool if missing, sizes the deposit to the reserves, takes
    ///         both tokens from `payer` and mints LP to `to`.
    function addLiquidity(
        address payer,
        uint256 tokenA,
        uint256 tokenB,
        uint256 amountADesired,
        uint256 amountBDesired,
        uint256 amountAMin,
        uint256 amountBMin,
        address to
    ) internal returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        checkRecipient(to);
        uint256 poolId = poolIdOf(tokenA, tokenB);
        if (poolId == 0) poolId = openPool(payer, tokenA, tokenB);
        {
            (uint256 rA, uint256 rB) = reservesFor(requireTradable(poolId), tokenA);
            (amountA, amountB) = optimalAmounts(rA, rB, amountADesired, amountBDesired, amountAMin, amountBMin);
        }
        liquidity = _deposit(payer, poolId, tokenA, tokenB, amountA, amountB, to);
    }

    function _deposit(address payer, uint256 poolId, uint256 tokenA, uint256 tokenB, uint256 amountA, uint256 amountB, address to)
        private
        returns (uint256)
    {
        address esc = escrow();
        LibLedger.move(payer, esc, tokenA, amountA);
        LibLedger.move(payer, esc, tokenB, amountB);
        Pool storage p = s().pools[poolId];
        return tokenA == p.token0
            ? _mint(poolId, p, amountA, amountB, payer, to)
            : _mint(poolId, p, amountB, amountA, payer, to);
    }

    /// @dev Ported from the original `Router` (_calculateLiquidity).
    function optimalAmounts(uint256 rA, uint256 rB, uint256 aDesired, uint256 bDesired, uint256 aMin, uint256 bMin)
        internal
        pure
        returns (uint256, uint256)
    {
        if (rA == 0 && rB == 0) return (aDesired, bDesired);
        uint256 bOptimal = quote(aDesired, rA, rB);
        if (bOptimal <= bDesired) {
            if (bOptimal < bMin) revert AmmInsufficientBAmount(bOptimal, bMin);
            return (aDesired, bOptimal);
        }
        uint256 aOptimal = quote(bDesired, rB, rA);
        if (aOptimal < aMin) revert AmmInsufficientAAmount(aOptimal, aMin);
        return (aOptimal, bDesired);
    }

    /// @dev Ported from the original `Pair`. The tokens are already in
    ///      the escrow. The first deposit locks MINIMUM_LIQUIDITY in the dead
    ///      escrow and needs sqrt(a0*a1) > 1,000,000.
    function _mint(uint256 poolId, Pool storage p, uint256 amount0, uint256 amount1, address sender, address to)
        private
        returns (uint256 liquidity)
    {
        uint256 r0 = p.reserve0;
        uint256 r1 = p.reserve1;
        if (r0 + amount0 > type(uint112).max || r1 + amount1 > type(uint112).max) revert AmmOverflow();
        _mintFee(poolId, p);
        uint256 lp = lpId(poolId);
        uint256 supply = LibLedger.totalSupply(lp);
        if (supply == 0) {
            if (amount0 < 1000 || amount1 < 1000) revert AmmMinInitialTokens();
            uint256 raw = LibSendMath.sqrt(amount0 * amount1);
            if (raw <= MINIMUM_LIQUIDITY * 1000) revert AmmInsufficientInitialLiquidity(raw);
            liquidity = raw - MINIMUM_LIQUIDITY;
            LibLedger.mint(deadEscrow(), lp, MINIMUM_LIQUIDITY);
        } else {
            if (r0 == 0 || r1 == 0) revert AmmEmptyPool(poolId);
            liquidity = LibSendMath.min((amount0 * supply) / r0, (amount1 * supply) / r1);
        }
        if (liquidity == 0) revert AmmInsufficientLiquidityMinted();
        LibLedger.mint(to, lp, liquidity);
        _update(poolId, p, r0 + amount0, r1 + amount1);
        Storage storage st = s();
        st.reserveTotal[p.token0] += amount0;
        st.reserveTotal[p.token1] += amount1;
        p.kLast = uint256(p.reserve0) * uint256(p.reserve1);
        emit ITgAmmEvents.AmmMint(poolId, sender, to, amount0, amount1, liquidity);
    }

    /// @notice Burns `holder`'s LP and pays both tokens to `to`
    ///         (the original `Router` + the original `Pair`). Works on
    ///         disabled pools, with blocked tokens and while the module is paused.
    function removeLiquidity(
        address holder,
        uint256 tokenA,
        uint256 tokenB,
        uint256 liquidity,
        uint256 amountAMin,
        uint256 amountBMin,
        address to
    ) internal returns (uint256 amountA, uint256 amountB) {
        checkRecipient(to);
        uint256 poolId = poolIdOf(tokenA, tokenB);
        if (poolId == 0) revert AmmNoPool(tokenA, tokenB);
        (uint256 amount0, uint256 amount1) = _burn(poolId, holder, liquidity, to);
        (amountA, amountB) = tokenA < tokenB ? (amount0, amount1) : (amount1, amount0);
        if (amountA < amountAMin) revert AmmInsufficientAAmount(amountA, amountAMin);
        if (amountB < amountBMin) revert AmmInsufficientBAmount(amountB, amountBMin);
    }

    function _burn(uint256 poolId, address holder, uint256 liquidity, address to)
        private
        returns (uint256 amount0, uint256 amount1)
    {
        Pool storage p = requirePool(poolId);
        (amount0, amount1) = _burnAmounts(poolId, p, liquidity);
        LibLedger.burn(holder, lpId(poolId), liquidity);
        _update(poolId, p, uint256(p.reserve0) - amount0, uint256(p.reserve1) - amount1);
        Storage storage st = s();
        st.reserveTotal[p.token0] -= amount0;
        st.reserveTotal[p.token1] -= amount1;
        // V2 refreshes kLast after every burn; the source skipped it on disabled pairs (:242).
        p.kLast = uint256(p.reserve0) * uint256(p.reserve1);
        LibLedger.move(escrow(), to, p.token0, amount0);
        LibLedger.move(escrow(), to, p.token1, amount1);
        emit ITgAmmEvents.AmmBurn(poolId, holder, to, amount0, amount1, liquidity);
    }

    /// @dev Mints the pending protocol fee first, then sizes the burn pro rata.
    function _burnAmounts(uint256 poolId, Pool storage p, uint256 liquidity)
        private
        returns (uint256 amount0, uint256 amount1)
    {
        _mintFee(poolId, p);
        uint256 supply = LibLedger.totalSupply(lpId(poolId));
        if (supply == 0) revert AmmEmptyPool(poolId);
        amount0 = (liquidity * p.reserve0) / supply;
        amount1 = (liquidity * p.reserve1) / supply;
        if (amount0 == 0 || amount1 == 0) revert AmmInsufficientLiquidityBurned();
    }

    /// @notice Whether nobody owns any share of the pool: only the MINIMUM_LIQUIDITY locked at its first
    ///         deposit is left, so its reserves (the dust) belong to no one. A protocol fee still pending on
    ///         the dust doesn't matter: a restart sends all of the dust to the treasury.
    function restartable(uint256 poolId) internal view returns (bool can, uint256 supply) {
        requirePool(poolId);
        supply = LibLedger.totalSupply(lpId(poolId));
        can = supply == MINIMUM_LIQUIDITY;
    }

    /// @notice Starts a pool nobody owns again at the caller's price: the dust its reserves still hold goes to
    ///         the treasury, then the caller's deposit is minted as a first deposit (sqrt(a0 * a1) less the
    ///         MINIMUM_LIQUIDITY already locked), so the pool's price is exactly the caller's ratio.
    /// @dev Upstream restarts an almost empty pool at the market price from the site (2026-11-26, lp-restart:
    ///      top-up, deposit, check-back). Inside the diamond the reserves are state, so the restart is one exact
    ///      step: nothing a swap leaves in the dust before it can move the caller's price.
    function restart(address payer, uint256 poolId, uint256 tokenA, uint256 amountA, uint256 amountB, address to)
        internal
        returns (uint256 liquidity)
    {
        checkRecipient(to);
        Pool storage p = requireTradable(poolId);
        (bool can, uint256 supply) = restartable(poolId);
        if (!can) revert AmmNotRestartable(poolId, supply);
        if (tokenA != p.token0) (amountA, amountB) = (amountB, amountA);
        if (amountA < 1000 || amountB < 1000) revert AmmMinInitialTokens();
        uint256 raw = LibSendMath.sqrt(amountA * amountB);
        if (raw <= MINIMUM_LIQUIDITY * 1000) revert AmmInsufficientInitialLiquidity(raw);
        liquidity = raw - MINIMUM_LIQUIDITY;
        _restart(poolId, p, payer, amountA, amountB);
        LibLedger.mint(to, lpId(poolId), liquidity);
        emit ITgAmmEvents.AmmMint(poolId, payer, to, amountA, amountB, liquidity);
    }

    function _restart(uint256 poolId, Pool storage p, address payer, uint256 amount0, uint256 amount1) private {
        (uint256 dust0, uint256 dust1) = _clearDust(p);
        _restartDeposit(p, payer, amount0, amount1);
        _update(poolId, p, amount0, amount1);
        p.kLast = amount0 * amount1;
        emit ITgAmmEvents.AmmPoolRestarted(poolId, payer, dust0, dust1, amount0, amount1);
    }

    /// @dev Sends a restarting pool's reserves (owned by nobody) to the treasury; the reserves are rewritten next.
    function _clearDust(Pool storage p) private returns (uint256 dust0, uint256 dust1) {
        (dust0, dust1) = (p.reserve0, p.reserve1);
        Storage storage st = s();
        address treasury = LibGuard.treasury();
        st.reserveTotal[p.token0] -= dust0;
        st.reserveTotal[p.token1] -= dust1;
        if (dust0 != 0) LibLedger.move(escrow(), treasury, p.token0, dust0);
        if (dust1 != 0) LibLedger.move(escrow(), treasury, p.token1, dust1);
    }

    function _restartDeposit(Pool storage p, address payer, uint256 amount0, uint256 amount1) private {
        Storage storage st = s();
        st.reserveTotal[p.token0] += amount0;
        st.reserveTotal[p.token1] += amount1;
        LibLedger.move(payer, escrow(), p.token0, amount0);
        LibLedger.move(payer, escrow(), p.token1, amount1);
    }

    // ------------------------------------------------------------------
    // reserves, oracle accumulators, protocol fee
    // ------------------------------------------------------------------

    /// @dev Ported from the original `Pair`.
    function _update(uint256 poolId, Pool storage p, uint256 balance0, uint256 balance1) private {
        if (balance0 > type(uint112).max || balance1 > type(uint112).max) revert AmmOverflow();
        uint32 ts = uint32(block.timestamp);
        uint256 r0 = p.reserve0;
        uint256 r1 = p.reserve1;
        unchecked {
            uint32 elapsed = ts - p.blockTimestampLast;
            if (elapsed > 0 && r0 != 0 && r1 != 0) {
                p.price0CumulativeLast += ((r1 * Q112) / r0) * elapsed;
                p.price1CumulativeLast += ((r0 * Q112) / r1) * elapsed;
            }
        }
        p.reserve0 = uint112(balance0);
        p.reserve1 = uint112(balance1);
        p.blockTimestampLast = ts;
        emit ITgAmmEvents.AmmSync(poolId, uint112(balance0), uint112(balance1));
    }

    /// @notice LP the treasury is owed for fee growth since `kLast`:
    ///         supply * (sqrt(k) - sqrt(kLast)) / (5 * sqrt(k) + sqrt(kLast)).
    /// @dev Ported from the original `Pair`, with the fee always on.
    function pendingProtocolFee(Pool storage p, uint256 supply) internal view returns (uint256) {
        uint256 kl = p.kLast;
        if (kl == 0) return 0;
        uint256 rootK = LibSendMath.sqrt(uint256(p.reserve0) * uint256(p.reserve1));
        uint256 rootKLast = LibSendMath.sqrt(kl);
        if (rootK <= rootKLast) return 0;
        return (supply * (rootK - rootKLast)) / (rootK * 5 + rootKLast);
    }

    function _mintFee(uint256 poolId, Pool storage p) private {
        uint256 lp = lpId(poolId);
        uint256 liquidity = pendingProtocolFee(p, LibLedger.totalSupply(lp));
        if (liquidity != 0) {
            address treasury = LibGuard.treasury();
            LibLedger.mint(treasury, lp, liquidity);
            emit ITgAmmEvents.AmmProtocolFeeMinted(poolId, treasury, liquidity);
        }
    }

    /// @notice Mints the accrued protocol fee without a liquidity event.
    /// @dev Ported from the original `Pair` minus the feeToSetter-only
    ///      bootstrap (:467-469): kLast already exists from the first deposit.
    function harvest(uint256 poolId, address caller) internal returns (uint256 minted) {
        Pool storage p = requireTradable(poolId);
        uint256 readyAt = uint256(p.lastHarvestAt) + HARVEST_INTERVAL;
        if (p.lastHarvestAt != 0 && block.timestamp < readyAt) revert AmmHarvestTooSoon(readyAt);
        if (p.reserve0 == 0 || p.reserve1 == 0) revert AmmEmptyPool(poolId);
        uint256 lp = lpId(poolId);
        uint256 supplyBefore = LibLedger.totalSupply(lp);
        _mintFee(poolId, p);
        minted = LibLedger.totalSupply(lp) - supplyBefore;
        if (minted == 0) revert AmmNothingToHarvest(poolId);
        p.lastHarvestAt = uint64(block.timestamp);
        p.kLast = uint256(p.reserve0) * uint256(p.reserve1);
        emit ITgAmmEvents.AmmProtocolFeeHarvested(poolId, caller, minted, p.kLast);
    }

    /// @notice Cumulative prices extrapolated to now (the method of Uniswap V2's `UniswapV2OracleLibrary`).
    function currentCumulativePrices(Pool storage p)
        internal
        view
        returns (uint256 price0Cumulative, uint256 price1Cumulative, uint32 blockTimestamp)
    {
        blockTimestamp = uint32(block.timestamp);
        price0Cumulative = p.price0CumulativeLast;
        price1Cumulative = p.price1CumulativeLast;
        uint256 r0 = p.reserve0;
        uint256 r1 = p.reserve1;
        if (p.blockTimestampLast != blockTimestamp && r0 != 0 && r1 != 0) {
            unchecked {
                uint32 elapsed = blockTimestamp - p.blockTimestampLast;
                price0Cumulative += ((r1 * Q112) / r0) * elapsed;
                price1Cumulative += ((r0 * Q112) / r1) * elapsed;
            }
        }
    }
}
