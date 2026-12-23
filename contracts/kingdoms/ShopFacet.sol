// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibKdHero} from "./libraries/LibKdHero.sol";
import {LibKdEquip} from "./libraries/LibKdEquip.sol";
import {LibKdPot} from "./libraries/LibKdPot.sol";
import {
    LibKdShop,
    IKdShopEvents,
    ShopOfferClosed,
    ShopZeroPrice,
    ShopZeroQuantity,
    ShopTooMany,
    ShopNotAPotion,
    ShopCostTooHigh
} from "./libraries/LibKdShop.sol";

/**
 * @title ShopFacet
 * @notice Buy gear, potions and other items for SEND; drink potions to heal
 *         a hero's currentHealth or restore its mana.
 * @dev    Ported from Omni-Kingdoms ShopFacet.sol (potions) and the
 *         purchase half of CraftFacet.sol (`purchaseBasicEquipment`).
 *         Omni-Kingdoms priced the shop in its in-game GOLD and credited the
 *         GOLD to a hard-coded fee account (ShopFacet.sol:105-106,
 *         CraftFacet.sol:197-198), whose balance in turn funded gold-quest
 *         rewards (QuestFacet.sol:148-149,187-188). Here the only currency
 *         is SEND: prices are SEND and what the shop takes is paid into the
 *         Kingdom reward pot (LibKdPot), which funds quest and monster
 *         rewards: the same loop without a hard-coded account. Purchases no
 *         longer name a hero: what you buy belongs to your account, so the
 *         source's "player idle and owned" checks only remain where a hero
 *         is touched (drinking).
 *         Dropped: `_stakePotionBasic` (ShopFacet.sol:131-139), internal and
 *         never exposed, which took 1000 GOLD and recorded nothing (`==`
 *         instead of `=`). Pause blocks buying and drinking.
 */
contract ShopFacet is Guarded, IKdShopEvents {
    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    /// @notice Puts a gear schema (`kind` 0) or an item type (`kind` 1) on
    ///         sale for `price` SEND (wei) each.
    function shopCreateOffer(uint256 kind, uint256 ref, uint256 price) external onlyOwner returns (uint256 offerId) {
        offerId = LibKdShop.createOffer(kind, ref, price);
    }

    function shopUpdateOffer(uint256 offerId, uint256 price, bool active) external onlyOwner {
        if (price == 0) revert ShopZeroPrice();
        LibKdShop.Offer storage o = LibKdShop.offer(offerId);
        o.price = price;
        o.active = active;
        emit ShopOfferUpdated(offerId, price, active);
    }

    // ------------------------------------------------------------------
    // players
    // ------------------------------------------------------------------

    /// @notice Buys `quantity` units of an offer for at most `maxCost` SEND
    ///         (wei) in all. Gear arrives as new rank-1 pieces (at most 20 per
    ///         call), items as a stack.
    /// @dev Ported from CraftFacet.sol:173-199 (`_purchaseBasicEquipment`:
    ///      supply cap, rank 1, payment to the fee account, now the pot) and
    ///      ShopFacet.sol:95-107 (`_purchaseBasicPotion`). `maxCost` (the audit
    ///      of 2026-12-08): the owner can reprice an offer between a buyer's
    ///      quote and their buy (`shopUpdateOffer`); the buy then reverts
    ///      (`ShopCostTooHigh`) instead of charging the new price.
    function shopBuy(uint256 offerId, uint256 quantity, uint256 maxCost) external whenNotPaused(LibKdShop.MODULE) {
        LibKdShop.Offer storage o = LibKdShop.offer(offerId);
        if (!o.active) revert ShopOfferClosed(offerId);
        if (quantity == 0) revert ShopZeroQuantity();
        uint256 cost = o.price * quantity;
        if (cost > maxCost) revert ShopCostTooHigh(cost, maxCost);
        LibKdPot.fund(msg.sender, cost);
        if (o.kind == LibKdShop.KIND_GEAR) {
            if (quantity > LibKdShop.MAX_GEAR_PER_BUY) revert ShopTooMany(quantity, LibKdShop.MAX_GEAR_PER_BUY);
            for (uint256 i = 0; i < quantity; i++) {
                LibKdEquip.mintGear(msg.sender, o.ref);
            }
        } else {
            LibKdEquip.mintItem(msg.sender, o.ref, quantity);
        }
        o.sold += quantity;
        LibKdShop.s().sendPaid += cost;
        emit ShopBought(msg.sender, offerId, quantity, cost);
        LibSendPower.earn(msg.sender, LibSendPower.SHOP_BUY, 0);
    }

    /// @notice Drinks one potion on the caller's idle hero. A heal potion
    ///         restores `value` currentHealth, capped at health; a mana
    ///         potion restores `value` mana, capped at maxMana.
    /// @dev Ported from ShopFacet.sol:109-129 (`_consumeBasicPotion`); as
    ///      there, a potion drunk at full health or mana is used up. The
    ///      source's `health - currentHealth` reverted if currentHealth ever
    ///      exceeded health; here that case leaves the value unchanged.
    function shopUsePotion(uint256 heroId, uint256 itemId)
        external
        whenNotPaused(LibKdShop.MODULE)
        returns (uint256 restoredTo)
    {
        LibKdHero.Hero storage h = LibKdHero.enforceIdleOwner(heroId);
        LibKdEquip.Item storage it = LibKdEquip.item(itemId);
        if (it.effect == LibKdEquip.EFFECT_HEAL) {
            restoredTo = _restore(h.currentHealth, h.health, it.value);
            h.currentHealth = restoredTo;
        } else if (it.effect == LibKdEquip.EFFECT_MANA) {
            restoredTo = _restore(h.mana, h.maxMana, it.value);
            h.mana = restoredTo;
        } else {
            revert ShopNotAPotion(itemId);
        }
        LibKdEquip.burnItem(msg.sender, itemId, 1);
        LibKdShop.s().potionsUsed++;
        emit ShopPotionUsed(msg.sender, heroId, itemId, restoredTo);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function shopCount() external view returns (uint256) {
        return LibKdShop.s().offerCount;
    }

    /// @notice Offer number `index` (0-based: index 0 is offer id 1).
    function shopAt(uint256 index) external view returns (LibKdShop.OfferView memory) {
        return LibKdShop.offerView(index + 1);
    }

    function shopOffer(uint256 offerId) external view returns (LibKdShop.OfferView memory) {
        return LibKdShop.offerView(offerId);
    }

    function shopOffers() external view returns (LibKdShop.OfferView[] memory list) {
        list = new LibKdShop.OfferView[](LibKdShop.s().offerCount);
        for (uint256 i = 0; i < list.length; i++) {
            list[i] = LibKdShop.offerView(i + 1);
        }
    }

    /// @notice SEND that `quantity` units cost, and whether they can be
    ///         bought now (offer open, enough supply, within the per-call cap).
    function shopQuote(uint256 offerId, uint256 quantity) external view returns (uint256 cost, bool buyable) {
        LibKdShop.OfferView memory v = LibKdShop.offerView(offerId);
        cost = v.offer.price * quantity;
        buyable = v.offer.active && quantity != 0 && quantity <= v.available
            && (v.offer.kind != LibKdShop.KIND_GEAR || quantity <= LibKdShop.MAX_GEAR_PER_BUY);
    }

    /// @notice What drinking item `itemId` would restore the hero to (0 if not a potion).
    function shopPotionPreview(uint256 heroId, uint256 itemId) external view returns (uint256) {
        LibKdHero.Hero storage h = LibKdHero.hero(heroId);
        LibKdEquip.Item storage it = LibKdEquip.item(itemId);
        if (it.effect == LibKdEquip.EFFECT_HEAL) return _restore(h.currentHealth, h.health, it.value);
        if (it.effect == LibKdEquip.EFFECT_MANA) return _restore(h.mana, h.maxMana, it.value);
        return 0;
    }

    /// @notice All-time totals: SEND paid into the pot and potions drunk.
    function shopStats() external view returns (uint256 sendPaid, uint256 potionsUsed) {
        LibKdShop.Storage storage st = LibKdShop.s();
        return (st.sendPaid, st.potionsUsed);
    }

    /// @notice SEND in the Kingdom reward pot the shop pays into.
    function shopPotBalance() external view returns (uint256) {
        return LibKdPot.balance();
    }

    function _restore(uint256 current, uint256 max, uint256 value) private pure returns (uint256) {
        if (current >= max) return current;
        return value >= max - current ? max : current + value;
    }
}
