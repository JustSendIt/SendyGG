// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/**
 * @title LibRandom
 * @notice Game randomness for Send's modules (fights, loot, crafting rolls).
 * @dev    PREDICTABLE. Each draw hashes a diamond-wide counter with the
 *         caller, the block timestamp and a salt, so anyone can compute the
 *         outcome before sending a transaction. That is acceptable for a
 *         local game and for anything with no value at stake. It is the same
 *         class of weakness as Omni-Kingdoms' `block.prevrandao` rolls (which
 *         is the constant 1 on Arbitrum chains such as Robinhood Chain).
 *         Before real value depends on a roll, replace this with
 *         commit-reveal or a VRF.
 *
 *         It deliberately avoids `blockhash` and `prevrandao`, so a chain
 *         that replays the same transactions with the same timestamps gets
 *         the same rolls (the local game rebuilds its chain that way).
 */
library LibRandom {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.random")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xf14e526db771e061d7659f0e91732952417e3f7f5cdde915242b88b84af18000;

    /// @custom:storage-location erc7201:send.random
    struct Storage {
        uint256 nonce;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function next(bytes32 salt) internal returns (uint256) {
        uint256 n = ++s().nonce;
        return uint256(keccak256(abi.encode(n, salt, msg.sender, block.timestamp)));
    }

    /// @notice A roll in [0, range).
    function below(bytes32 salt, uint256 range) internal returns (uint256) {
        return next(salt) % range;
    }

    /// @notice A roll in [0, range) drawn from a seed fixed elsewhere, e.g. a
    ///         block hash that did not exist yet when the outcome was
    ///         committed to (commit, then settle in a later block). Pure: the
    ///         same seed and salt always give the same roll, so a settlement
    ///         cannot be re-rolled by whoever sends it.
    function fromSeed(bytes32 seed, bytes32 salt, uint256 range) internal pure returns (uint256) {
        return uint256(keccak256(abi.encode(seed, salt))) % range;
    }
}
