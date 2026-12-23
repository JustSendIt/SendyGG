// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice No treasure schema with this id exists.
error KdNoSuchTreasure(uint256 schemaId);

/**
 * @title LibKdTreasure
 * @notice The Kingdoms treasure catalogue (Omni-Kingdoms `TreasureSchema`):
 *         monsters and quests mint treasures, crafting burns them, drops hand
 *         them out. Shared so no facet re-declares it.
 * @dev    A treasure of schema N is the fungible ledger id
 *         `LibLedger.makeId(KIND_TREASURE, N)` (0 decimals) held by the
 *         player's address. In Omni-Kingdoms treasures were bound to a hero;
 *         here they belong to the account, so they can be traded and pooled.
 */
library LibKdTreasure {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.treasure")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xc607858073830813ddfcfc9c350c74b1e3b795e1b69aae4b32daa438f5027c00;

    struct Schema {
        uint256 rank;
        string name;
        string uri;
        bool exists;
    }

    /// @custom:storage-location erc7201:send.kingdoms.treasure
    struct Storage {
        uint256 schemaCount;
        mapping(uint256 => Schema) schemas;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function ledgerId(uint256 schemaId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_TREASURE, schemaId);
    }

    function create(uint256 rank, string memory name, string memory uri) internal returns (uint256 schemaId) {
        Storage storage st = s();
        schemaId = ++st.schemaCount;
        st.schemas[schemaId] = Schema({rank: rank, name: name, uri: uri, exists: true});
        LibLedger.setMeta(ledgerId(schemaId), name, "TREASURE", 0);
    }

    function mint(address to, uint256 schemaId, uint256 amount) internal {
        if (!s().schemas[schemaId].exists) revert KdNoSuchTreasure(schemaId);
        LibLedger.mint(to, ledgerId(schemaId), amount);
    }

    function burn(address from, uint256 schemaId, uint256 amount) internal {
        if (!s().schemas[schemaId].exists) revert KdNoSuchTreasure(schemaId);
        LibLedger.burn(from, ledgerId(schemaId), amount);
    }
}
