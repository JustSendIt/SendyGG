// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

interface IMockV2Token {
    function balanceOf(address account) external view returns (uint256);
}

/// @title MockV2Factory
/// @notice Testnet scaffolding, not part of the Send world (never deploy to
///         mainnet, never list in lib/world.json): makes MockV2Pairs and
///         answers `getPair` the way a Uniswap-v2 factory does, so rhCalls can
///         check a pair is the factory's. The owner names this factory with
///         `rhCallsSetFactory` (or in `initRhCalls`) on testnet only.
contract MockV2Factory {
    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;

    event PairCreated(address indexed token0, address indexed token1, address pair, uint256 count);

    error IdenticalAddresses();
    error ZeroAddress();
    error PairExists(address pair);

    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }

    function createPair(address tokenA, address tokenB) external returns (address pair) {
        if (tokenA == tokenB) revert IdenticalAddresses();
        (address t0, address t1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        if (t0 == address(0)) revert ZeroAddress();
        if (getPair[t0][t1] != address(0)) revert PairExists(getPair[t0][t1]);
        pair = address(new MockV2Pair(t0, t1));
        getPair[t0][t1] = pair;
        getPair[t1][t0] = pair;
        allPairs.push(pair);
        emit PairCreated(t0, t1, pair, allPairs.length);
    }
}

/// @title MockV2Pair
/// @notice Testnet scaffolding, not part of the Send world (never deploy to
///         mainnet, never list in lib/world.json): a minimal Uniswap-v2 pair
///         for Robinhood Chain Testnet, so players have tokens to make Send
///         Calls on. Reserves, LP shares (MINIMUM_LIQUIDITY locked at address
///         0), the 0.3% fee and its K check, and the cumulative prices are
///         Uniswap v2's (`_update`): each block's first change adds the old
///         price × the seconds since the last one, so trades in the current
///         block add nothing until time passes.
/// @dev    Flash swaps are left out (`swap` refuses callback data). Two
///         conveniences a router would normally give: `addLiquidity` /
///         `removeLiquidity` pull and return tokens in one call, and
///         `swapExactIn` pulls `amountIn` and pays the v2 amount out.
contract MockV2Pair {
    uint256 public constant MINIMUM_LIQUIDITY = 1000;
    string public constant name = "Mock V2 LP";
    string public constant symbol = "MV2-LP";
    uint8 public constant decimals = 18;

    address public immutable factory;
    address public immutable token0;
    address public immutable token1;

    uint112 private reserve0;
    uint112 private reserve1;
    uint32 private blockTimestampLast;

    uint256 public price0CumulativeLast;
    uint256 public price1CumulativeLast;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    uint256 private unlocked = 1;

    event Mint(address indexed sender, uint256 amount0, uint256 amount1);
    event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to);
    event Swap(
        address indexed sender,
        uint256 amount0In,
        uint256 amount1In,
        uint256 amount0Out,
        uint256 amount1Out,
        address indexed to
    );
    event Sync(uint112 reserve0, uint112 reserve1);
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    error Locked();
    error InsufficientLiquidityMinted();
    error InsufficientLiquidityBurned();
    error InsufficientOutputAmount();
    error InsufficientInputAmount();
    error InsufficientLiquidity();
    error InvalidTo();
    error K();
    error Overflow();
    error TransferFailed(address token);
    error FlashSwapsUnsupported();
    error NotAToken(address token);
    error Slippage(uint256 amountOut, uint256 minOut);
    error InsufficientBalance(address from, uint256 balance, uint256 needed);
    error InsufficientAllowance(address spender, uint256 allowance, uint256 needed);

    modifier lock() {
        if (unlocked != 1) revert Locked();
        unlocked = 0;
        _;
        unlocked = 1;
    }

    constructor(address token0_, address token1_) {
        factory = msg.sender;
        token0 = token0_;
        token1 = token1_;
    }

    function getReserves() public view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, blockTimestampLast);
    }

    // ------------------------------------------------------------------
    // Uniswap v2
    // ------------------------------------------------------------------

    function mint(address to) external lock returns (uint256 liquidity) {
        return _mintShares(to);
    }

    function burn(address to) external lock returns (uint256 amount0, uint256 amount1) {
        return _burnShares(to);
    }

    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external lock {
        if (data.length != 0) revert FlashSwapsUnsupported();
        _swap(amount0Out, amount1Out, to);
    }

    /// @notice Sends what the pair holds beyond its reserves to `to`.
    function skim(address to) external lock {
        _send(token0, to, _bal(token0) - reserve0);
        _send(token1, to, _bal(token1) - reserve1);
    }

    /// @notice Sets the reserves to the balances.
    function sync() external lock {
        _update(_bal(token0), _bal(token1), reserve0, reserve1);
    }

    // ------------------------------------------------------------------
    // conveniences (what a router does)
    // ------------------------------------------------------------------

    /// @notice Pulls both amounts from the caller (approve the pair first) and mints LP to `to`.
    function addLiquidity(uint256 amount0, uint256 amount1, address to) external lock returns (uint256 liquidity) {
        _pull(token0, amount0);
        _pull(token1, amount1);
        return _mintShares(to);
    }

    /// @notice Burns `liquidity` of the caller's LP and sends both tokens to `to`.
    function removeLiquidity(uint256 liquidity, address to) external lock returns (uint256 amount0, uint256 amount1) {
        _moveShares(msg.sender, address(this), liquidity);
        return _burnShares(to);
    }

    /// @notice Pulls `amountIn` of `tokenIn` from the caller (approve the pair
    ///         first) and sends the v2 amount out (0.3% fee) to `to`.
    function swapExactIn(address tokenIn, uint256 amountIn, uint256 minOut, address to)
        external
        lock
        returns (uint256 amountOut)
    {
        bool zeroIn = tokenIn == token0;
        if (!zeroIn && tokenIn != token1) revert NotAToken(tokenIn);
        _pull(tokenIn, amountIn);
        (uint256 rIn, uint256 rOut) = zeroIn ? (uint256(reserve0), uint256(reserve1)) : (uint256(reserve1), uint256(reserve0));
        amountOut = getAmountOut(_bal(tokenIn) - rIn, rIn, rOut);
        if (amountOut < minOut) revert Slippage(amountOut, minOut);
        _swap(zeroIn ? 0 : amountOut, zeroIn ? amountOut : 0, to);
    }

    /// @notice Uniswap v2's `getAmountOut` (0.3% fee).
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) public pure returns (uint256) {
        if (amountIn == 0) revert InsufficientInputAmount();
        if (reserveIn == 0 || reserveOut == 0) revert InsufficientLiquidity();
        uint256 inWithFee = amountIn * 997;
        return (inWithFee * reserveOut) / (reserveIn * 1000 + inWithFee);
    }

    // ------------------------------------------------------------------
    // LP shares (ERC-20)
    // ------------------------------------------------------------------

    function transfer(address to, uint256 value) external returns (bool) {
        _moveShares(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            if (allowed < value) revert InsufficientAllowance(msg.sender, allowed, value);
            allowance[from][msg.sender] = allowed - value;
        }
        _moveShares(from, to, value);
        return true;
    }

    // ------------------------------------------------------------------

    function _mintShares(address to) private returns (uint256 liquidity) {
        (uint112 r0, uint112 r1) = (reserve0, reserve1);
        uint256 b0 = _bal(token0);
        uint256 b1 = _bal(token1);
        uint256 a0 = b0 - r0;
        uint256 a1 = b1 - r1;
        uint256 supply = totalSupply;
        if (supply == 0) {
            uint256 root = _sqrt(a0 * a1);
            if (root <= MINIMUM_LIQUIDITY) revert InsufficientLiquidityMinted();
            liquidity = root - MINIMUM_LIQUIDITY;
            _mintLp(address(0), MINIMUM_LIQUIDITY); // locked forever
        } else {
            uint256 l0 = (a0 * supply) / r0;
            uint256 l1 = (a1 * supply) / r1;
            liquidity = l0 < l1 ? l0 : l1;
        }
        if (liquidity == 0) revert InsufficientLiquidityMinted();
        _mintLp(to, liquidity);
        _update(b0, b1, r0, r1);
        emit Mint(msg.sender, a0, a1);
    }

    function _burnShares(address to) private returns (uint256 amount0, uint256 amount1) {
        (uint112 r0, uint112 r1) = (reserve0, reserve1);
        uint256 b0 = _bal(token0);
        uint256 b1 = _bal(token1);
        uint256 liquidity = balanceOf[address(this)];
        uint256 supply = totalSupply;
        amount0 = (liquidity * b0) / supply;
        amount1 = (liquidity * b1) / supply;
        if (amount0 == 0 || amount1 == 0) revert InsufficientLiquidityBurned();
        balanceOf[address(this)] = 0;
        totalSupply = supply - liquidity;
        emit Transfer(address(this), address(0), liquidity);
        _send(token0, to, amount0);
        _send(token1, to, amount1);
        _update(_bal(token0), _bal(token1), r0, r1);
        emit Burn(msg.sender, amount0, amount1, to);
    }

    function _swap(uint256 amount0Out, uint256 amount1Out, address to) private {
        if (amount0Out == 0 && amount1Out == 0) revert InsufficientOutputAmount();
        (uint112 r0, uint112 r1) = (reserve0, reserve1);
        if (amount0Out >= r0 || amount1Out >= r1) revert InsufficientLiquidity();
        if (to == token0 || to == token1) revert InvalidTo();
        if (amount0Out > 0) _send(token0, to, amount0Out);
        if (amount1Out > 0) _send(token1, to, amount1Out);
        uint256 b0 = _bal(token0);
        uint256 b1 = _bal(token1);
        uint256 a0In = b0 > r0 - amount0Out ? b0 - (r0 - amount0Out) : 0;
        uint256 a1In = b1 > r1 - amount1Out ? b1 - (r1 - amount1Out) : 0;
        if (a0In == 0 && a1In == 0) revert InsufficientInputAmount();
        uint256 adj0 = b0 * 1000 - a0In * 3;
        uint256 adj1 = b1 * 1000 - a1In * 3;
        if (adj0 * adj1 < uint256(r0) * uint256(r1) * 1_000_000) revert K();
        _update(b0, b1, r0, r1);
        emit Swap(msg.sender, a0In, a1In, amount0Out, amount1Out, to);
    }

    /// @dev Uniswap v2's `_update`: the old price × the seconds since the last update, then the new reserves.
    function _update(uint256 b0, uint256 b1, uint112 r0, uint112 r1) private {
        if (b0 > type(uint112).max || b1 > type(uint112).max) revert Overflow();
        uint32 nowT = uint32(block.timestamp);
        unchecked {
            uint32 elapsed = nowT - blockTimestampLast; // wraps, as in v2
            if (elapsed > 0 && r0 != 0 && r1 != 0) {
                price0CumulativeLast += ((uint256(r1) << 112) / r0) * elapsed;
                price1CumulativeLast += ((uint256(r0) << 112) / r1) * elapsed;
            }
        }
        reserve0 = uint112(b0);
        reserve1 = uint112(b1);
        blockTimestampLast = nowT;
        emit Sync(reserve0, reserve1);
    }

    function _mintLp(address to, uint256 value) private {
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function _moveShares(address from, address to, uint256 value) private {
        uint256 held = balanceOf[from];
        if (held < value) revert InsufficientBalance(from, held, value);
        unchecked {
            balanceOf[from] = held - value;
        }
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }

    function _bal(address token) private view returns (uint256) {
        return IMockV2Token(token).balanceOf(address(this));
    }

    function _send(address token, address to, uint256 value) private {
        if (value == 0) return;
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0xa9059cbb, to, value)); // transfer
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed(token);
    }

    function _pull(address token, uint256 value) private {
        (bool ok, bytes memory ret) = token.call(abi.encodeWithSelector(0x23b872dd, msg.sender, address(this), value)); // transferFrom
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed(token);
    }

    function _sqrt(uint256 y) private pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }
}
