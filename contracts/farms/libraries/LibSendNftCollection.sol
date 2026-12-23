// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../../kingdoms/libraries/LibKdHero.sol";

/**
 * @title LibSendNftCollection
 * @notice What a "collection" is inside the Send ledger, for the NFT pool and
 *         NFT lending modules. the original pools and loans each named one
 *         ERC-721 contract; Send has no ERC-721 contracts, only unique ledger
 *         ids, so a collection is a range of unique ids:
 *
 *           - every hero        (kind HERO)  is one collection,
 *           - every gear piece  (kind GEAR)  is one collection,
 *           - every stake position (kind STAKE) is one collection (loans
 *             only: the NFT pool refuses positions, LibSendNftPool.checkPoolable),
 *           - each launchpad drop is its own collection: a DROP id's sub-id
 *             is `collection << 64 | serial`, so the drop's collection is the
 *             id with its 64 serial bits cleared.
 *
 *         A collection key is the lowest id of its range: `makeId(kind, 0)`
 *         for HERO/GEAR/STAKE and `makeId(DROP, collection << 64)` for a drop.
 *         Key 0 means "not collectible": the two currencies (ETH, SEND)
 *         and the fungible kinds (LP shares, items, treasures).
 * @dev    No storage. Pure helpers shared by both modules so they cannot
 *         disagree about which ids belong together.
 */
library LibSendNftCollection {
    /// @dev Low bits of a DROP sub-id that hold the serial within its drop.
    uint256 internal constant DROP_SERIAL_BITS = 64;

    /// @notice The collection key of `id`, or 0 when `id` is not a unique
    ///         kind that can be pooled or pledged.
    function collectionOf(uint256 id) internal pure returns (uint256) {
        uint8 kind = LibLedger.kindOf(id);
        if (kind == LibLedger.KIND_HERO || kind == LibLedger.KIND_GEAR || kind == LibLedger.KIND_STAKE) {
            return uint256(kind) << 248;
        }
        if (kind == LibLedger.KIND_DROP) return (id >> DROP_SERIAL_BITS) << DROP_SERIAL_BITS;
        return 0;
    }

    /// @notice True when `key` is a well-formed collection key.
    function isCollection(uint256 key) internal pure returns (bool) {
        return key != 0 && collectionOf(key) == key;
    }

    /// @notice Kingdoms heroes that are busy (training, questing, in the arena,
    ///         listed) cannot be sold into a pool or pledged: their status would
    ///         travel with them into an escrow that cannot end it.
    function enforceIdleIfHero(uint256 id) internal view {
        if (LibLedger.kindOf(id) != LibLedger.KIND_HERO) return;
        uint256 heroId = LibLedger.subOf(id);
        if (!LibKdHero.exists(heroId)) return;
        uint256 status = LibKdHero.s().heroes[heroId].status;
        if (status != LibKdHero.IDLE) revert KdHeroBusy(heroId, status);
    }
}
