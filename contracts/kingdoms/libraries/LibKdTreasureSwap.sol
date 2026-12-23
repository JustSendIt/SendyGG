// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdTreasure, KdNoSuchTreasure} from "./LibKdTreasure.sol";

/// @notice Treasure names cannot be empty.
error TreasureEmptyName();
/// @notice A schema with this name exists already (case, spaces and
///         punctuation are ignored, so "Kyber Shard" and "KyberShard" clash).
error TreasureNameTaken(string name);
/// @notice Mints, swaps and swap recipes need a non-zero amount.
error TreasureZeroAmount();
/// @notice A swap turns one treasure into a different one.
error TreasureSameTreasure(uint256 schemaId);
/// @notice No treasure swap with this id exists.
error TreasureNoSuchSwap(uint256 swapId);
/// @notice The owner has closed this swap.
error TreasureSwapClosed(uint256 swapId);
/// @notice `initTreasure` has run already.
error TreasureAlreadyInitialized();

/// @notice Events of the treasure module.
interface IKdTreasureEvents {
    event TreasureSchemaCreated(uint256 indexed schemaId, uint256 rank, string name);
    event TreasureMinted(address indexed to, uint256 indexed schemaId, uint256 amount);
    event TreasureSwapCreated(uint256 indexed swapId, uint256 fromId, uint256 toId, uint256 quantity);
    event TreasureSwapActiveSet(uint256 indexed swapId, bool active);
    event TreasureSwapped(address indexed account, uint256 indexed swapId, uint256 times);
}

/**
 * @title LibKdTreasureSwap
 * @notice State of the treasure module that is not the shared catalogue:
 *         treasure swap recipes (Omni-Kingdoms `TreasureSwapSchema`) and the
 *         one-shot init flag. The catalogue itself is `LibKdTreasure`.
 * @dev    Also holds the helpers every Kingdoms initialiser uses to find the
 *         default treasures by name, whichever module created them.
 */
library LibKdTreasureSwap {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.treasureSwap")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xc72d2836666dbdfd992d73ce553d117ed21c976c4765fb9a5bf86763d9b5a200;

    /// @dev Pause key of the treasure module.
    bytes32 internal constant MODULE = "kingdoms.treasure";

    struct Swap {
        uint256 id;
        uint256 fromId; // treasure schema burned
        uint256 toId; // treasure schema minted
        uint256 quantity; // `fromId` burned per `toId` minted
        bool active;
        uint256 swapped; // `toId` minted through this swap so far
    }

    /// @notice A treasure schema as the UI shows it.
    struct SchemaView {
        uint256 id;
        uint256 ledgerId;
        uint256 rank;
        string name;
        string uri;
    }

    /// @custom:storage-location erc7201:send.kingdoms.treasureSwap
    struct Storage {
        bool initialized;
        uint256 swapCount;
        mapping(uint256 => Swap) swaps;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function swap(uint256 swapId) internal view returns (Swap storage sw) {
        Storage storage st = s();
        if (swapId == 0 || swapId > st.swapCount) revert TreasureNoSuchSwap(swapId);
        sw = st.swaps[swapId];
    }

    function enforceSchema(uint256 schemaId) internal view {
        if (!LibKdTreasure.s().schemas[schemaId].exists) revert KdNoSuchTreasure(schemaId);
    }

    function schemaView(uint256 schemaId) internal view returns (SchemaView memory v) {
        enforceSchema(schemaId);
        LibKdTreasure.Schema storage sc = LibKdTreasure.s().schemas[schemaId];
        v = SchemaView(schemaId, LibKdTreasure.ledgerId(schemaId), sc.rank, sc.name, sc.uri);
    }

    // ------------------------------------------------------------------
    // names
    // ------------------------------------------------------------------

    /// @notice keccak256 of `name` lower-cased with everything but letters
    ///         and digits dropped: "Kyber Shard", "KyberShard" and
    ///         "kyber-shard" share one key.
    function nameKey(string memory name) internal pure returns (bytes32) {
        bytes memory b = bytes(name);
        bytes memory out = new bytes(b.length);
        uint256 n;
        for (uint256 i = 0; i < b.length; i++) {
            bytes1 c = b[i];
            if (c >= 0x41 && c <= 0x5a) {
                out[n++] = bytes1(uint8(c) + 32);
            } else if ((c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39)) {
                out[n++] = c;
            }
        }
        assembly ("memory-safe") {
            mstore(out, n)
        }
        return keccak256(out);
    }

    /// @notice Id of the first treasure schema whose name has `key`, or 0.
    function findByKey(bytes32 key) internal view returns (uint256) {
        LibKdTreasure.Storage storage ts = LibKdTreasure.s();
        for (uint256 i = 1; i <= ts.schemaCount; i++) {
            if (ts.schemas[i].exists && nameKey(ts.schemas[i].name) == key) return i;
        }
        return 0;
    }

    // ------------------------------------------------------------------
    // writes
    // ------------------------------------------------------------------

    /// @dev Ported from TreasureFacet.sol:39-52 (`_createTreasureSchema`),
    ///      which also kept a name index that silently overwrote on a
    ///      repeated name; here a repeated name reverts.
    function createSchema(uint256 rank, string memory name, string memory uri) internal returns (uint256 schemaId) {
        if (bytes(name).length == 0) revert TreasureEmptyName();
        if (findByKey(nameKey(name)) != 0) revert TreasureNameTaken(name);
        schemaId = LibKdTreasure.create(rank, name, uri);
        emit IKdTreasureEvents.TreasureSchemaCreated(schemaId, rank, name);
    }

    /// @dev Ported from TreasureFacet.sol:54-63 (`_createTreasureSwap`),
    ///      which stored the schema count as the swap's id instead of the
    ///      swap count; ids here run 1, 2, 3...
    function createSwap(uint256 fromId, uint256 toId, uint256 quantity) internal returns (uint256 swapId) {
        enforceSchema(fromId);
        enforceSchema(toId);
        if (fromId == toId) revert TreasureSameTreasure(fromId);
        if (quantity == 0) revert TreasureZeroAmount();
        Storage storage st = s();
        swapId = ++st.swapCount;
        st.swaps[swapId] = Swap(swapId, fromId, toId, quantity, true, 0);
        emit IKdTreasureEvents.TreasureSwapCreated(swapId, fromId, toId, quantity);
    }

    // ------------------------------------------------------------------
    // defaults
    // ------------------------------------------------------------------

    /// @notice Finds each default treasure by name, whichever Kingdoms module
    ///         created it, and creates the ones the catalogue lacks. On an
    ///         empty catalogue they become ids 1, 2, 3; after the quest and
    ///         monster seed (Gem, Dragon Scale, ...) Dragon Scale is reused and
    ///         only Kyber Shard and Gravity Orb are added.
    /// @dev    Names and ranks are Omni-Kingdoms': KyberShard rank 1
    ///         (TreasureDropFacet.sol:153), Gravity Orb ("GOrb") rank 2
    ///         (TreasureDropFacet.sol:168), Dragon Scale ("Dscale") rank 2
    ///         (MonsterFacet.sol:336).
    function ensureDefaults() internal returns (uint256 kyber, uint256 orb, uint256 scale) {
        kyber = _findOrCreate(1, "Kyber Shard", "kybershard", "");
        orb = _findOrCreate(2, "Gravity Orb", "gravityorb", "gorb");
        scale = _findOrCreate(2, "Dragon Scale", "dragonscale", "dscale");
    }

    function _findOrCreate(uint256 rank, string memory name, string memory key, string memory alias_)
        private
        returns (uint256 id)
    {
        id = findByKey(keccak256(bytes(key)));
        if (id == 0 && bytes(alias_).length != 0) id = findByKey(keccak256(bytes(alias_)));
        if (id == 0) id = createSchema(rank, name, "");
    }
}
