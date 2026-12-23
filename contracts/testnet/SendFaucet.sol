// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

interface IFaucetToken {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @title SendFaucet
/// @notice Testnet scaffolding, not part of the Send world: hands out the
///         stand-in $SEND (MockSendToken) on Robinhood Chain Testnet so a
///         player with only faucet ETH can play. Anyone may call `drip` once
///         per `cooldown`; it pays `dripAmount`, or what is left when the
///         faucet holds less. The owner refills it with plain transfers and
///         may change the drip or take the tokens back.
contract SendFaucet {
    IFaucetToken public immutable token;
    address public owner;
    uint256 public dripAmount;
    uint256 public cooldown;
    mapping(address => uint256) public lastDrip;

    event Dripped(address indexed to, uint256 amount);
    event Configured(uint256 dripAmount, uint256 cooldown);
    event Withdrawn(address indexed to, uint256 amount);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error NotOwner();
    error TooSoon(uint256 nextAt);
    error FaucetEmpty();
    error ZeroAddress();
    error TransferFailed();

    constructor(address token_, uint256 dripAmount_, uint256 cooldown_) {
        if (token_ == address(0)) revert ZeroAddress();
        token = IFaucetToken(token_);
        owner = msg.sender;
        dripAmount = dripAmount_;
        cooldown = cooldown_;
        emit OwnershipTransferred(address(0), msg.sender);
        emit Configured(dripAmount_, cooldown_);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @notice Sends the caller this period's $SEND.
    function drip() external returns (uint256 amount) {
        uint256 next = nextDripAt(msg.sender);
        if (block.timestamp < next) revert TooSoon(next);
        uint256 held = token.balanceOf(address(this));
        if (held == 0) revert FaucetEmpty();
        amount = held < dripAmount ? held : dripAmount;
        lastDrip[msg.sender] = block.timestamp;
        if (!token.transfer(msg.sender, amount)) revert TransferFailed();
        emit Dripped(msg.sender, amount);
    }

    /// @notice When `account` may next call `drip` (0 if it never has).
    function nextDripAt(address account) public view returns (uint256) {
        uint256 last = lastDrip[account];
        return last == 0 ? 0 : last + cooldown;
    }

    /// @notice The $SEND the faucet has left to hand out.
    function remaining() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    function configure(uint256 dripAmount_, uint256 cooldown_) external onlyOwner {
        dripAmount = dripAmount_;
        cooldown = cooldown_;
        emit Configured(dripAmount_, cooldown_);
    }

    function withdraw(address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (!token.transfer(to, amount)) revert TransferFailed();
        emit Withdrawn(to, amount);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }
}
