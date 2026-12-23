// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @dev Test-only stand-in for the $SEND ERC-20 (Robinhood Chain
///      0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105, "SEND_IT"), for tests and
///      the local game's private chain. Fixed supply minted to the deployer.
///
///      It mirrors the fee surface of the real token, so the ledger's previews
///      and tests read it the same way: a fee in bps per transfer type
///      (`totalFees(0)` buy from an AMM, `(1)` sell to an AMM, `(2)` wallet to
///      wallet), taken out of the amount and kept by the token contract;
///      fee exemptions; AMM flags; and a blacklist that refuses transfers.
///      The constructor's `_taxBps` sets all three rates (0 = no fee, as in
///      the local game). It leaves out the real token's swap-and-add-liquidity,
///      which needs a DEX (test/robinhood-fork.ts covers it on a fork).
contract MockSendToken {
    string public constant name = "Send";
    string public constant symbol = "SEND";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    address public owner;

    uint16[3] public totalFees;
    mapping(address => bool) public isExcludedFromFees;
    mapping(address => bool) public AMMs;
    mapping(address => bool) public blacklisted;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    error TransactionBlacklisted(address from, address to);

    constructor(uint256 supply, uint256 _taxBps) {
        require(_taxBps <= 2_500, "tax too high"); // the real token's cap
        totalFees = [uint16(_taxBps), uint16(_taxBps), uint16(_taxBps)];
        owner = msg.sender;
        totalSupply = supply;
        balanceOf[msg.sender] = supply;
        emit Transfer(address(0), msg.sender, supply);
    }

    /// @dev The tax every transfer type pays (all three are equal unless set apart).
    function taxBps() external view returns (uint256) {
        return totalFees[2];
    }

    function setFees(uint16 buy, uint16 sell, uint16 transferFee) external {
        require(msg.sender == owner, "owner");
        require(buy <= 2_500 && sell <= 2_500 && transferFee <= 2_500, "tax too high");
        totalFees = [buy, sell, transferFee];
    }

    function excludeFromFees(address account, bool excluded) external {
        require(msg.sender == owner, "owner");
        isExcludedFromFees[account] = excluded;
    }

    function setAMM(address account, bool isAmm) external {
        require(msg.sender == owner, "owner");
        AMMs[account] = isAmm;
    }

    function blacklist(address account, bool isBlacklisted) external {
        require(msg.sender == owner, "owner");
        blacklisted[account] = isBlacklisted;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            require(allowed >= amount, "allowance");
            allowance[from][msg.sender] = allowed - amount;
        }
        _move(from, to, amount);
        return true;
    }

    /// @dev The real token's rule: no fee if either side is exempt; otherwise a
    ///      buy, a sell or a plain transfer pays its rate, out of the amount.
    function _move(address from, address to, uint256 amount) private {
        if (blacklisted[from] || blacklisted[to]) revert TransactionBlacklisted(from, to);
        require(balanceOf[from] >= amount, "balance");
        uint256 fee;
        if (!isExcludedFromFees[from] && !isExcludedFromFees[to]) {
            bool fromAmm = AMMs[from];
            bool toAmm = AMMs[to];
            uint256 txType = fromAmm && !toAmm ? 0 : toAmm && !fromAmm ? 1 : !fromAmm && !toAmm ? 2 : 3;
            if (txType < 3) fee = (amount * totalFees[txType]) / 10_000;
        }
        balanceOf[from] -= amount;
        balanceOf[to] += amount - fee;
        emit Transfer(from, to, amount - fee);
        if (fee != 0) {
            balanceOf[address(this)] += fee;
            emit Transfer(from, address(this), fee);
        }
    }
}
