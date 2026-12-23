// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice Events of the heroDrop module, emitted qualified.
interface IKdHeroDropEvents {
    event HeroDropCreated(uint256 indexed dropId, bytes32 merkleRoot, string name, uint256 price);
    event HeroDropRootSet(uint256 indexed dropId, bytes32 merkleRoot);
    event HeroDropClaimed(uint256 indexed dropId, address indexed account, uint256 indexed heroId);
}

/**
 * @title LibKdHeroDrop
 * @notice Storage of the heroDrop module: allowlisted hero mints, one claim
 *         per account per drop, plus the Merkle check.
 * @dev    Ported from Omni-Kingdoms PlayerDropFacet.sol:14-49 (`PlayerDrop`,
 *         `PlayerDropStorage`). Omni's `addressToDrops` was never written
 *         and is not kept.
 */
library LibKdHeroDrop {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.heroDrop")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x073118e979dd3e5bbad4c642c00220e86f234c46cf39c313a947fa21482bde00;

    /// @dev PlayerDropFacet.sol:220: only a drop of this name mints paladins.
    bytes32 internal constant PALADIN_DROP_NAME = keccak256("Scroll");

    struct Drop {
        uint256 id;
        uint256 price; // ledger ETH (wei) per claim, paid to the treasury
        bytes32 merkleRoot; // leaves are keccak256(abi.encodePacked(account)); 0 = closed
        string name;
        uint256 claims; // accounts that have claimed
    }

    /// @custom:storage-location erc7201:send.kingdoms.heroDrop
    struct Storage {
        uint256 dropCount;
        mapping(uint256 => Drop) drops;
        mapping(uint256 => mapping(address => bool)) claimed;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function leaf(address account) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(account));
    }

    /// @notice OpenZeppelin-compatible Merkle proof check (sorted pairs).
    /// @dev    Leaves are 20-byte preimages, so no 64-byte inner node can be
    ///         passed off as a leaf.
    function verify(bytes32[] calldata proof, bytes32 root, bytes32 node) internal pure returns (bool) {
        for (uint256 i; i < proof.length; ++i) {
            bytes32 p = proof[i];
            node = node < p ? keccak256(abi.encodePacked(node, p)) : keccak256(abi.encodePacked(p, node));
        }
        return node == root;
    }
}
