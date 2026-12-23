// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibKdEquip} from "./LibKdEquip.sol";

/// @notice No shop offer with this id exists.
error ShopNoSuchOffer(uint256 offerId);
/// @notice The owner has taken this offer off the shelf.
error ShopOfferClosed(uint256 offerId);
/// @notice Offer kinds are 0 (gear schema) and 1 (item type).
error ShopBadKind(uint256 kind);
/// @notice Offers cost something (a free offer would be an open mint).
error ShopZeroPrice();
/// @notice Buy at least one.
error ShopZeroQuantity();
/// @notice Gear pieces are unique ids minted one by one; at most `max` per call.
error ShopTooMany(uint256 quantity, uint256 max);
/// @notice This item type heals and restores nothing.
error ShopNotAPotion(uint256 itemId);
/// @notice The buy would cost more than the buyer's `maxCost` (the offer's price moved after they looked).
error ShopCostTooHigh(uint256 cost, uint256 maxCost);
/// @notice `initShop` has run already.
error ShopAlreadyInitialized();

/// @notice Events of the shop module.
interface IKdShopEvents {
    event ShopOfferCreated(uint256 indexed offerId, uint256 kind, uint256 ref, uint256 price);
    event ShopOfferUpdated(uint256 indexed offerId, uint256 price, bool active);
    event ShopBought(address indexed buyer, uint256 indexed offerId, uint256 quantity, uint256 cost);
    event ShopPotionUsed(address indexed account, uint256 indexed heroId, uint256 indexed itemId, uint256 restoredTo);
}

/**
 * @title LibKdShop
 * @notice The shop's stock: offers that sell a gear schema or an item type
 *         from the armoury (LibKdEquip) for SEND.
 * @dev    In Omni-Kingdoms the price and the supply lived on the schema
 *         itself (`BasicEquipmentSchema.cost/supply`, `BasicPotionSchema.cost`).
 *         Here the supply cap stays on the gear schema, so every mint path
 *         (shop and crafting) counts against it, and the price moves to the
 *         offer.
 */
library LibKdShop {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.kingdoms.shop")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x698e9fe2e4954dd7a34341dfc67fb153635885af3439ff815ba054ca61e63000;

    /// @dev Pause key of the shop module.
    bytes32 internal constant MODULE = "kingdoms.shop";

    uint256 internal constant KIND_GEAR = 0;
    uint256 internal constant KIND_ITEM = 1;

    /// @dev Bounds the mint loop of one gear purchase.
    uint256 internal constant MAX_GEAR_PER_BUY = 20;

    struct Offer {
        uint256 id;
        uint256 kind; // KIND_GEAR or KIND_ITEM
        uint256 ref; // gear schema id or item type id
        uint256 price; // SEND (wei) per unit
        bool active;
        uint256 sold; // units sold so far
    }

    /// @notice An offer with what it sells, as the UI shows it.
    struct OfferView {
        Offer offer;
        string name;
        string uri;
        uint256 ledgerId; // item ledger id (gear pieces get a fresh id each)
        uint256 slot; // gear only
        uint256 stat; // gear only
        uint256 effect; // items only
        uint256 value;
        uint256 available; // units left, type(uint256).max when unlimited
    }

    /// @custom:storage-location erc7201:send.kingdoms.shop
    struct Storage {
        bool initialized;
        uint256 offerCount;
        mapping(uint256 => Offer) offers;
        uint256 sendPaid; // SEND paid into the Kingdom reward pot, all time
        uint256 potionsUsed;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function offer(uint256 offerId) internal view returns (Offer storage o) {
        Storage storage st = s();
        if (offerId == 0 || offerId > st.offerCount) revert ShopNoSuchOffer(offerId);
        o = st.offers[offerId];
    }

    function createOffer(uint256 kind, uint256 ref, uint256 price) internal returns (uint256 offerId) {
        if (kind == KIND_GEAR) {
            LibKdEquip.schema(ref);
        } else if (kind == KIND_ITEM) {
            LibKdEquip.item(ref);
        } else {
            revert ShopBadKind(kind);
        }
        if (price == 0) revert ShopZeroPrice();
        Storage storage st = s();
        offerId = ++st.offerCount;
        st.offers[offerId] = Offer(offerId, kind, ref, price, true, 0);
        emit IKdShopEvents.ShopOfferCreated(offerId, kind, ref, price);
    }

    function offerView(uint256 offerId) internal view returns (OfferView memory v) {
        Offer storage o = offer(offerId);
        v.offer = o;
        if (o.kind == KIND_GEAR) {
            LibKdEquip.Schema storage sc = LibKdEquip.schema(o.ref);
            v.name = sc.name;
            v.uri = sc.uri;
            v.slot = sc.slot;
            v.stat = sc.stat;
            v.value = sc.value;
            v.available = sc.supply == 0 ? type(uint256).max : sc.supply - sc.minted;
        } else {
            LibKdEquip.Item storage it = LibKdEquip.item(o.ref);
            v.name = it.name;
            v.uri = it.uri;
            v.ledgerId = LibKdEquip.itemLedgerId(o.ref);
            v.effect = it.effect;
            v.value = it.value;
            v.available = type(uint256).max;
        }
    }
}
