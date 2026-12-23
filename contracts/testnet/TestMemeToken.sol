// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @title TestMemeToken
/// @notice Testnet scaffolding, not part of the Send world (never deploy to
///         mainnet, never list in lib/world.json): a plain ERC-20 for Robinhood
///         Chain Testnet, where no Uniswap-v2 pairs may exist for players to
///         make Send Calls on. Pair it with a stand-in WETH (another
///         TestMemeToken) in a MockV2Pair. The whole supply goes to `holder`.
///         It has an `owner()`, as many real meme tokens do, so the "not on
///         your own token" rule can be played; the owner can hand it on or
///         renounce it (address 0) and has no other power.
contract TestMemeToken {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    uint256 public totalSupply;
    address public owner;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error InsufficientBalance(address from, uint256 balance, uint256 needed);
    error InsufficientAllowance(address spender, uint256 allowance, uint256 needed);
    error ZeroAddress();
    error NotOwner();

    constructor(string memory name_, string memory symbol_, uint8 decimals_, uint256 supply, address holder) {
        if (holder == address(0)) revert ZeroAddress();
        name = name_;
        symbol = symbol_;
        decimals = decimals_;
        owner = msg.sender;
        totalSupply = supply;
        balanceOf[holder] = supply;
        emit OwnershipTransferred(address(0), msg.sender);
        emit Transfer(address(0), holder, supply);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            if (allowed < amount) revert InsufficientAllowance(msg.sender, allowed, amount);
            allowance[from][msg.sender] = allowed - amount;
        }
        _move(from, to, amount);
        return true;
    }

    /// @notice Hands the token on; address 0 renounces it.
    function transferOwnership(address newOwner) external {
        if (msg.sender != owner) revert NotOwner();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    function _move(address from, address to, uint256 amount) private {
        if (to == address(0)) revert ZeroAddress();
        uint256 held = balanceOf[from];
        if (held < amount) revert InsufficientBalance(from, held, amount);
        unchecked {
            balanceOf[from] = held - amount;
        }
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}
