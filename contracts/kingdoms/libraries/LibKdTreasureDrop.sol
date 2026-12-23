// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice No treasure drop with this id exists.
error TreasureDropNoSuchDrop(uint256 dropId);
/// @notice The drop is closed.
error TreasureDropClosed(uint256 dropId);
/// @notice Each account claims a drop once.
error TreasureDropAlreadyClaimed(uint256 dropId, address account);
/// @notice The account is not on the drop's list, or the proof is wrong.
error TreasureDropNotEligible(uint256 dropId, address account);
/// @notice A drop hands out at least one treasure per claim.
error TreasureDropZeroAmount();
/// @notice Allow-list calls only apply to list drops.
error TreasureDropNotAList(uint256 dropId);

/// @notice Events of the treasureDrop module.
interface IKdTreasureDropEvents {
    event TreasureDropCreated(uint256 indexed dropId, uint256 mode, uint256 schemaId, uint256 amount, string name);
    event TreasureDropListed(uint256 indexed dropId, address indexed account);
    event TreasureDropActiveSet(uint256 indexed dropId, bool active);
    event TreasureDropClaimed(uint256 indexed dropId, address indexed account, uint256 schemaId, uint256 amount);
}

/**
 * @title LibKdTreasureDrop
 * @notice Owner-made treasure drops that each eligible account claims once.
 *         Eligibility is a Merkle proof (Omni-Kingdoms' only kind) or an
 *         on-chain allow-list (easier for a local game).
 * @dev    Merkle leaves are `keccak256(abi.encodePacked(account))` and
 *         pairs are hashed sorted, exactly as Omni-Kingdoms did with
 *         OpenZeppelin's MerkleProof (TreasureDropFacet.sol:149,173-177), so
 *         existing trees still verify. A leaf is 20 bytes and an inner node
 *         64, so an inner node can never pass as a leaf.
 */
library LibKdTreasureDrop {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.treasureDrop")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xff3e1b5ac48672053792a3995c155c9c26e7c547d285b6784b9863573d4e5500;

    /// @dev Pause key of the treasureDrop module.
    bytes32 internal constant MODULE = "kingdoms.treasureDrop";

    uint256 internal constant MODE_MERKLE = 0;
    uint256 internal constant MODE_LIST = 1;

    struct Drop {
        uint256 id;
        uint256 mode; // MODE_MERKLE or MODE_LIST
        uint256 schemaId; // the treasure it hands out
        uint256 amount; // per claim
        bytes32 root; // MODE_MERKLE only
        bool active;
        uint256 listed; // accounts on the list (MODE_LIST)
        uint256 claims;
        string name;
    }

    /// @custom:storage-location erc7201:send.kingdoms.treasureDrop
    struct Storage {
        uint256 dropCount;
        mapping(uint256 => Drop) drops;
        mapping(uint256 => mapping(address => bool)) claimed;
        mapping(uint256 => mapping(address => bool)) listed;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function drop(uint256 dropId) internal view returns (Drop storage d) {
        Storage storage st = s();
        if (dropId == 0 || dropId > st.dropCount) revert TreasureDropNoSuchDrop(dropId);
        d = st.drops[dropId];
    }

    function leaf(address account) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(account));
    }

    /// @dev OpenZeppelin MerkleProof.verify (sorted-pair keccak256).
    function verify(bytes32[] calldata proof, bytes32 root, bytes32 node) internal pure returns (bool) {
        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 p = proof[i];
            node = node < p ? keccak256(abi.encodePacked(node, p)) : keccak256(abi.encodePacked(p, node));
        }
        return node == root;
    }

    function eligible(uint256 dropId, address account, bytes32[] calldata proof) internal view returns (bool) {
        Drop storage d = drop(dropId);
        if (d.mode == MODE_LIST) return s().listed[dropId][account];
        return verify(proof, d.root, leaf(account));
    }
}
