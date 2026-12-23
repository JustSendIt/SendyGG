// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/**
 * @title LibSendlingIds
 * @notice The ledger ids of the Sendlings group (contracts/sendlings/SENDLINGS.md), shared by its modules so they
 *         agree on every id without reaching into each other's storage.
 * @dev    Every id lives in a ledger kind that already exists, so the Bazaar, Auction, NFT pools and loans, layaway
 *         and the uri card take them with no change to their code:
 *         - a Sendling is a unique drop id (`KIND_DROP`) in the reserved collection `SENDLING_COLLECTION`, far above
 *           any index the drop module's collection list can reach (one launch per collection);
 *         - a wardrobe item copy is a stackable item (`KIND_ITEM`) with `WARDROBE_BASE` set in its sub-id;
 *         - a workshop material is a stackable item with `WORKSHOP_BASE` set. Kingdoms' own items use small
 *           sub-ids, so neither range can meet them.
 */
library LibSendlingIds {
    /// @dev The drop collection number that holds every Sendling (serials from 1).
    uint256 internal constant SENDLING_COLLECTION = 7_777_777;
    uint256 internal constant WARDROBE_BASE = 1 << 200;
    uint256 internal constant WORKSHOP_BASE = 2 << 200;
    uint256 private constant SERIAL_BITS = 64;
    uint256 private constant LOW = (1 << 200) - 1;

    // Workshop materials (the sub-id below WORKSHOP_BASE)
    uint256 internal constant PELLETS = 1; // Toy Pellets (recycling's main yield)
    uint256 internal constant SPARK = 2; // Sendy Spark (a Send-off's yield; the top builds need one)
    uint256 internal constant CORE_BASE = 0x100; // Spring Core: CORE_BASE | slot << 4 | tier
    uint256 internal constant EGG_BASE = 0x200; // Capsule Egg: EGG_BASE | tier
    uint256 internal constant TREAT_BASE = 0x300; // a Sendling treat: TREAT_BASE | kind (the sendling module mints and feeds them)
    uint256 internal constant BLUEPRINT_BASE = 0x10000; // Blueprint: BLUEPRINT_BASE | wardrobe type id

    function sendlingId(uint256 serial) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_DROP, (SENDLING_COLLECTION << SERIAL_BITS) | serial);
    }

    function isSendling(uint256 id) internal pure returns (bool) {
        return LibLedger.kindOf(id) == LibLedger.KIND_DROP && ((id & ((1 << 248) - 1)) >> SERIAL_BITS) == SENDLING_COLLECTION;
    }

    function serialOf(uint256 id) internal pure returns (uint256) {
        return id & type(uint64).max;
    }

    function wardrobeId(uint256 typeId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, WARDROBE_BASE | (typeId & LOW));
    }

    function isWardrobe(uint256 id) internal pure returns (bool) {
        return LibLedger.kindOf(id) == LibLedger.KIND_ITEM && ((id & ((1 << 248) - 1)) >> 200) == 1;
    }

    function wardrobeTypeOf(uint256 id) internal pure returns (uint256) {
        return id & LOW;
    }

    function workshopId(uint256 material) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, WORKSHOP_BASE | (material & LOW));
    }

    function isWorkshop(uint256 id) internal pure returns (bool) {
        return LibLedger.kindOf(id) == LibLedger.KIND_ITEM && ((id & ((1 << 248) - 1)) >> 200) == 2;
    }

    function coreId(uint256 slot, uint256 tier) internal pure returns (uint256) {
        return workshopId(CORE_BASE | (slot << 4) | tier);
    }

    function eggId(uint256 tier) internal pure returns (uint256) {
        return workshopId(EGG_BASE | tier);
    }

    function treatId(uint256 kind) internal pure returns (uint256) {
        return workshopId(TREAT_BASE | kind);
    }

    function blueprintId(uint256 typeId) internal pure returns (uint256) {
        return workshopId(BLUEPRINT_BASE | typeId);
    }
}
