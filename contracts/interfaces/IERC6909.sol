// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @title ERC-6909 Minimal Multi-Token
/// @dev   https://eips.ethereum.org/EIPS/eip-6909 — interface id 0x0f632fb3.
///        Send keeps its two currencies (deposited ETH and $SEND) and every
///        item its modules create (LP shares, staking positions, heroes, gear,
///        drops) in one ERC-6909 ledger inside the diamond. ERC-6909's
///        signatures differ from ERC-20's and ERC-721's, so the ledger never
///        clashes with either.
interface IERC6909 {
    event Transfer(address caller, address indexed sender, address indexed receiver, uint256 indexed id, uint256 amount);
    event OperatorSet(address indexed owner, address indexed spender, bool approved);
    event Approval(address indexed owner, address indexed spender, uint256 indexed id, uint256 amount);

    function balanceOf(address owner, uint256 id) external view returns (uint256 amount);
    function allowance(address owner, address spender, uint256 id) external view returns (uint256 amount);
    function isOperator(address owner, address spender) external view returns (bool approved);
    function transfer(address receiver, uint256 id, uint256 amount) external returns (bool);
    function transferFrom(address sender, address receiver, uint256 id, uint256 amount) external returns (bool);
    function approve(address spender, uint256 id, uint256 amount) external returns (bool);
    function setOperator(address spender, bool approved) external returns (bool);
}

/// @dev ERC-6909 content extension (metadata per id) and total supply extension.
interface IERC6909Metadata {
    function name(uint256 id) external view returns (string memory);
    function symbol(uint256 id) external view returns (string memory);
    function decimals(uint256 id) external view returns (uint8);
    function totalSupply(uint256 id) external view returns (uint256);
}
