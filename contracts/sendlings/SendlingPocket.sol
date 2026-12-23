// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice The slice of an ERC-20 the pocket needs. Return data is checked, so a token that returns nothing (the
///         old way) is accepted, and one that returns false is refused.
interface ISendlingErc20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice A pocket move was refused: by the token, or because its caller is not the diamond.
error SendlingPocketTransferFailed();

/**
 * @title SendlingPocket
 * @notice The Sendlings' pocket (contracts/sendlings/SENDLINGPOCKET.md): one contract that holds the ERC-20s every
 *         Sendling carries. The tokens sit here, never in the diamond, so a strange token can't land in the ledger
 *         that only ever holds SEND and ETH. Only the diamond may pull or push, and the diamond keeps the books (whose
 *         Sendling holds how much of each token). What actually arrived is what is credited: a fee-on-transfer
 *         token credits the pocket's gain, not the amount asked for. Deployed once by SendlingPocketInit.
 */
contract SendlingPocket {
    address public immutable diamond;

    constructor(address diamond_) {
        diamond = diamond_;
    }

    /// @notice Pulls `token` from `from` (who approved this contract, not the diamond) into the pocket. Returns how
    ///         much arrived.
    function pull(address token, address from, uint256 amount) external returns (uint256 got) {
        if (msg.sender != diamond) revert SendlingPocketTransferFailed();
        uint256 before = ISendlingErc20(token).balanceOf(address(this));
        _call(token, abi.encodeCall(ISendlingErc20.transferFrom, (from, address(this), amount)));
        got = ISendlingErc20(token).balanceOf(address(this)) - before;
    }

    /// @notice Pushes `amount` of `token` to `to`. Returns how much left the pocket.
    function push(address token, address to, uint256 amount) external returns (uint256 sent) {
        if (msg.sender != diamond) revert SendlingPocketTransferFailed();
        uint256 before = ISendlingErc20(token).balanceOf(address(this));
        _call(token, abi.encodeCall(ISendlingErc20.transfer, (to, amount)));
        sent = before - ISendlingErc20(token).balanceOf(address(this));
    }

    /// @notice What the pocket holds of `token` (every Sendling's share, and anything sent here directly).
    function held(address token) external view returns (uint256) {
        return ISendlingErc20(token).balanceOf(address(this));
    }

    function _call(address token, bytes memory data) private {
        if (token.code.length == 0) revert SendlingPocketTransferFailed();
        (bool ok, bytes memory ret) = token.call(data);
        if (!ok || (ret.length != 0 && (ret.length != 32 || !abi.decode(ret, (bool))))) revert SendlingPocketTransferFailed();
    }
}
