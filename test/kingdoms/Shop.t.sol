// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KbFixture} from "./KbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdEquip, EquipNoSuchSchema, EquipNoSuchItem} from "../../contracts/kingdoms/libraries/LibKdEquip.sol";
import {
    LibKdShop,
    IKdShopEvents,
    ShopNoSuchOffer,
    ShopOfferClosed,
    ShopBadKind,
    ShopZeroPrice,
    ShopZeroQuantity,
    ShopTooMany,
    ShopNotAPotion,
    ShopCostTooHigh,
    ShopAlreadyInitialized
} from "../../contracts/kingdoms/libraries/LibKdShop.sol";
import {ShopInit} from "../../contracts/kingdoms/init/ShopInit.sol";

contract KbShopTest is KbFixture {
    bytes32 internal constant MODULE = "kingdoms.shop";
    uint256 internal constant HEALTH_OFFER = 9;
    uint256 internal constant MANA_OFFER = 10;

    function setUp() public {
        setUpKb();
        cutEquip();
        cutShop();
        makeHero(alice, 1);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSeedsTheStock() public view {
        assertEq(shop.shopCount(), 10);
        uint256[10] memory prices = [uint256(50), 50, 80, 60, 60, 40, 60, 70, 10, 10];
        for (uint256 i = 0; i < 10; i++) {
            LibKdShop.OfferView memory v = shop.shopAt(i);
            assertEq(v.offer.id, i + 1);
            assertEq(v.offer.price, prices[i] * ONE);
            assertTrue(v.offer.active);
        }
        LibKdShop.OfferView memory sword = shop.shopOffer(SWORD);
        assertEq(sword.offer.kind, LibKdShop.KIND_GEAR);
        assertEq(sword.offer.ref, SWORD);
        assertEq(sword.name, "Sword");
        assertEq(sword.slot, LibKdHero.SLOT_LEFT_HAND);
        assertEq(sword.value, 2);
        assertEq(sword.available, 1000);
        LibKdShop.OfferView memory potion = shop.shopOffer(HEALTH_OFFER);
        assertEq(potion.offer.kind, LibKdShop.KIND_ITEM);
        assertEq(potion.name, "Health Potion");
        assertEq(potion.effect, LibKdEquip.EFFECT_HEAL);
        assertEq(potion.value, 5);
        assertEq(potion.ledgerId, itemId(HEALTH_POTION));
        assertEq(potion.available, type(uint256).max);
        assertEq(shop.shopOffers().length, 10);
    }

    function test_InitRunsOnce() public {
        ShopInit again = new ShopInit();
        vm.expectRevert(ShopAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(ShopInit.initShop, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initShop();
    }

    /// @dev The shop seeds the armoury itself when it is cut in first, and the
    ///      equip init then leaves that armoury alone.
    function test_InitWorksBeforeTheEquipModule() public {
        setUpKb();
        cutShop();
        assertEq(shop.shopCount(), 10);
        cutEquip();
        assertEq(armoury.equipSchemaCount(), 8);
        assertEq(armoury.equipItemCount(), 4);
    }

    // ------------------------------------------------------------------
    // buying
    // ------------------------------------------------------------------

    function test_BuyGearPaysThePotAndMintsRankOnePieces() public {
        giveSend(alice, 130 * ONE);
        uint256 ownerBefore = bal(owner, SEND);
        vm.expectEmit(diamond);
        emit IKdShopEvents.ShopBought(alice, SWORD, 2, 120 * ONE);
        vm.prank(alice);
        shop.shopBuy(SWORD, 2, type(uint256).max);

        assertEq(bal(alice, SEND), 10 * ONE);
        assertEq(shop.shopPotBalance(), 120 * ONE);
        assertEq(bal(owner, SEND), ownerBefore); // not the treasury: the reward pot
        assertEq(equip.equipCount(), 2);
        for (uint256 g = 1; g <= 2; g++) {
            LibKdEquip.GearView memory v = equip.equipGear(g);
            assertEq(v.holder, alice);
            assertEq(v.gear.schemaId, SWORD);
            assertEq(v.gear.rank, 1);
            assertEq(v.gear.value, 2);
            assertEq(v.gear.name, "Sword");
        }
        assertEq(ledger.name(gearId(1)), "Sword");
        assertEq(ledger.symbol(gearId(1)), "GEAR");
        assertEq(armoury.equipSchema(SWORD).minted, 2);
        assertEq(shop.shopOffer(SWORD).offer.sold, 2);
        assertEq(shop.shopOffer(SWORD).available, 998);
        (uint256 sendPaid,) = shop.shopStats();
        assertEq(sendPaid, 120 * ONE);
    }

    function test_BuyPotionsMintsAStack() public {
        buy(alice, HEALTH_OFFER, 5);
        assertEq(bal(alice, itemId(HEALTH_POTION)), 5);
        assertEq(shop.shopPotBalance(), 50 * ONE);
        assertEq(armoury.equipItemBalancesOf(alice)[0], 5);
    }

    /// @dev Omni-Kingdoms paid the shop's takings to a hard-coded fee account
    ///      that funded gold quests; here they always fund the reward pot,
    ///      whatever the treasury is, and no SEND is minted or burned.
    function test_SpendingFundsThePotWhateverTheTreasury() public {
        admin.adminSetTreasury(carol);
        uint256 supply = ledger.totalSupply(SEND);
        buy(alice, MANA_OFFER, 3);
        assertEq(shop.shopPotBalance(), 30 * ONE);
        assertEq(bal(carol, SEND), 0);
        assertEq(ledger.totalSupply(SEND), supply + 30 * ONE); // only giveSend's deposit
        assertEq(bal(alice, SEND), 0);
    }

    /// @dev The audit of 2026-12-08 (LOW): the owner could reprice an offer between a buyer's quote and their
    ///      buy, and the buyer paid the new price. The buy now names the most it will pay.
    function test_APriceRaisedBetweenQuoteAndBuyReverts() public {
        giveSend(alice, 1_000 * ONE);
        // alice reads the quote: two swords, 120 SEND
        (uint256 quoted,) = shop.shopQuote(SWORD, 2);
        assertEq(quoted, 120 * ONE);
        // the owner triples the price before her buy lands
        shop.shopUpdateOffer(SWORD, 180 * ONE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ShopCostTooHigh.selector, 360 * ONE, 120 * ONE));
        shop.shopBuy(SWORD, 2, quoted);
        assertEq(bal(alice, SEND), 1_000 * ONE, "nothing was charged");
        assertEq(shop.shopPotBalance(), 0);
        // one wei under the cost is refused too; the cost itself goes through
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ShopCostTooHigh.selector, 360 * ONE, 360 * ONE - 1));
        shop.shopBuy(SWORD, 2, 360 * ONE - 1);
        vm.prank(alice);
        shop.shopBuy(SWORD, 2, 360 * ONE);
        assertEq(bal(alice, SEND), 640 * ONE);

        // the normal path: the price as quoted (or lowered since) buys at the offer's price, never at maxCost
        shop.shopUpdateOffer(SWORD, 50 * ONE, true);
        vm.expectEmit(diamond);
        emit IKdShopEvents.ShopBought(alice, SWORD, 1, 50 * ONE);
        vm.prank(alice);
        shop.shopBuy(SWORD, 1, 60 * ONE);
        assertEq(bal(alice, SEND), 590 * ONE);
    }

    function test_BuyReverts() public {
        giveSend(alice, 59 * ONE);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 59 * ONE, 60 * ONE));
        shop.shopBuy(SWORD, 1, type(uint256).max);
        vm.expectRevert(ShopZeroQuantity.selector);
        shop.shopBuy(SWORD, 0, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(ShopNoSuchOffer.selector, 11));
        shop.shopBuy(11, 1, type(uint256).max);
        vm.stopPrank();

        giveSend(alice, 21 * 60 * ONE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ShopTooMany.selector, 21, 20));
        shop.shopBuy(SWORD, 21, type(uint256).max);

        shop.shopUpdateOffer(SWORD, 60 * ONE, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ShopOfferClosed.selector, SWORD));
        shop.shopBuy(SWORD, 1, type(uint256).max);
    }

    function test_ItemStacksAreNotCapped() public {
        buy(alice, HEALTH_OFFER, 500);
        assertEq(bal(alice, itemId(HEALTH_POTION)), 500);
    }

    function test_QuoteMatchesBuy() public {
        (uint256 cost, bool buyable) = shop.shopQuote(SWORD, 3);
        assertEq(cost, 180 * ONE);
        assertTrue(buyable);
        (, buyable) = shop.shopQuote(SWORD, 21);
        assertFalse(buyable);
        (, buyable) = shop.shopQuote(SWORD, 0);
        assertFalse(buyable);
        (cost, buyable) = shop.shopQuote(HEALTH_OFFER, 1000);
        assertEq(cost, 10_000 * ONE);
        assertTrue(buyable);
        shop.shopUpdateOffer(HEALTH_OFFER, 12 * ONE, false);
        (cost, buyable) = shop.shopQuote(HEALTH_OFFER, 1);
        assertEq(cost, 12 * ONE);
        assertFalse(buyable);
    }

    // ------------------------------------------------------------------
    // potions
    // ------------------------------------------------------------------

    function test_HealthPotionHealsUpToHealth() public {
        buy(alice, HEALTH_OFFER, 3);
        LibKdHero.Hero memory h = hero(1);
        h.currentHealth = 4;
        setHero(1, h);

        assertEq(shop.shopPotionPreview(1, HEALTH_POTION), 9);
        vm.expectEmit(diamond);
        emit IKdShopEvents.ShopPotionUsed(alice, 1, HEALTH_POTION, 9);
        vm.prank(alice);
        assertEq(shop.shopUsePotion(1, HEALTH_POTION), 9);
        assertEq(hero(1).currentHealth, 9);
        vm.prank(alice);
        shop.shopUsePotion(1, HEALTH_POTION);
        assertEq(hero(1).currentHealth, 12);
        // at full health the potion is still used up, as in Omni-Kingdoms
        vm.prank(alice);
        shop.shopUsePotion(1, HEALTH_POTION);
        assertEq(hero(1).currentHealth, 12);
        assertEq(bal(alice, itemId(HEALTH_POTION)), 0);
        (, uint256 used) = shop.shopStats();
        assertEq(used, 3);
    }

    function test_ManaPotionRestoresUpToMaxMana() public {
        buy(alice, MANA_OFFER, 2);
        LibKdHero.Hero memory h = hero(1);
        h.mana = 2;
        setHero(1, h);
        vm.startPrank(alice);
        shop.shopUsePotion(1, MANA_POTION);
        assertEq(hero(1).mana, 7);
        shop.shopUsePotion(1, MANA_POTION);
        assertEq(hero(1).mana, 10);
        vm.stopPrank();
        assertEq(hero(1).currentHealth, 12);
    }

    function test_PotionAboveTheCapLeavesTheValue() public {
        buy(alice, HEALTH_OFFER, 1);
        LibKdHero.Hero memory h = hero(1);
        h.currentHealth = 20; // above health; Omni-Kingdoms underflowed here
        setHero(1, h);
        vm.prank(alice);
        shop.shopUsePotion(1, HEALTH_POTION);
        assertEq(hero(1).currentHealth, 20);
        assertEq(bal(alice, itemId(HEALTH_POTION)), 0);
    }

    function test_PotionReverts() public {
        uint256 ore = armoury.equipCreateItem(LibKdEquip.EFFECT_NONE, 0, "Iron Ore", "");
        mintTo(alice, itemId(ore), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ShopNotAPotion.selector, ore));
        shop.shopUsePotion(1, ore);
        assertEq(shop.shopPotionPreview(1, ore), 0);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, itemId(HEALTH_POTION), 0, 1));
        shop.shopUsePotion(1, HEALTH_POTION);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchItem.selector, 9));
        shop.shopUsePotion(1, 9);

        buy(bob, HEALTH_OFFER, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 1, bob));
        shop.shopUsePotion(1, HEALTH_POTION);

        buy(alice, HEALTH_OFFER, 1);
        heroes.mockKdHeroSetStatus(1, LibKdHero.HEALTH_TRAIN);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.HEALTH_TRAIN));
        shop.shopUsePotion(1, HEALTH_POTION);
    }

    // ------------------------------------------------------------------
    // pause and admin
    // ------------------------------------------------------------------

    function test_PauseBlocksBuyingAndDrinking() public {
        buy(alice, HEALTH_OFFER, 1);
        giveSend(alice, 10 * ONE);
        admin.adminSetPaused(MODULE, true);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        shop.shopBuy(HEALTH_OFFER, 1, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        shop.shopUsePotion(1, HEALTH_POTION);
        vm.stopPrank();
        admin.adminSetPaused(MODULE, false);
        vm.prank(alice);
        shop.shopBuy(HEALTH_OFFER, 1, type(uint256).max);
    }

    function test_OffersAreOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shop.shopCreateOffer(LibKdShop.KIND_ITEM, HEALTH_POTION, 1);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        shop.shopUpdateOffer(1, 1, true);
        vm.stopPrank();
    }

    function test_CreateAndUpdateOffers() public {
        vm.expectEmit(diamond);
        emit IKdShopEvents.ShopOfferCreated(11, LibKdShop.KIND_ITEM, GREATER_HEALTH, 45);
        assertEq(shop.shopCreateOffer(LibKdShop.KIND_ITEM, GREATER_HEALTH, 45), 11);
        buy(alice, 11, 1);
        assertEq(bal(alice, itemId(GREATER_HEALTH)), 1);

        vm.expectEmit(diamond);
        emit IKdShopEvents.ShopOfferUpdated(SWORD, 75, true);
        shop.shopUpdateOffer(SWORD, 75, true);
        assertEq(shop.shopOffer(SWORD).offer.price, 75);

        vm.expectRevert(abi.encodeWithSelector(ShopBadKind.selector, 2));
        shop.shopCreateOffer(2, 1, 1);
        vm.expectRevert(ShopZeroPrice.selector);
        shop.shopCreateOffer(LibKdShop.KIND_GEAR, SWORD, 0);
        vm.expectRevert(ShopZeroPrice.selector);
        shop.shopUpdateOffer(SWORD, 0, true);
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchSchema.selector, 99));
        shop.shopCreateOffer(LibKdShop.KIND_GEAR, 99, 1);
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchItem.selector, 99));
        shop.shopCreateOffer(LibKdShop.KIND_ITEM, 99, 1);
        vm.expectRevert(abi.encodeWithSelector(ShopNoSuchOffer.selector, 0));
        shop.shopUpdateOffer(0, 1, true);
        vm.expectRevert(abi.encodeWithSelector(ShopNoSuchOffer.selector, 12));
        shop.shopAt(11);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev A heal restores min(health, currentHealth + value), or leaves a
    ///      value already at or above the cap, and always uses one potion.
    function testFuzz_HealIsCapped(uint64 health, uint64 current, uint64 value) public {
        uint256 potion = armoury.equipCreateItem(LibKdEquip.EFFECT_HEAL, value, "Elixir", "");
        mintTo(alice, itemId(potion), 1);
        LibKdHero.Hero memory h = hero(1);
        h.health = health;
        h.currentHealth = current;
        setHero(1, h);
        uint256 expected = current >= health ? current : (uint256(current) + value > health ? health : current + value);
        assertEq(shop.shopPotionPreview(1, potion), expected);
        vm.prank(alice);
        assertEq(shop.shopUsePotion(1, potion), expected);
        assertEq(hero(1).currentHealth, expected);
        assertEq(hero(1).health, health);
        assertEq(bal(alice, itemId(potion)), 0);
    }

    /// @dev Buying n units costs n * price, all of it into the pot.
    function testFuzz_BuyCostsPriceTimesQuantity(uint64 price, uint16 quantity) public {
        price = uint64(bound(price, 1, type(uint64).max));
        quantity = uint16(bound(quantity, 1, 5000));
        uint256 offer = shop.shopCreateOffer(LibKdShop.KIND_ITEM, MANA_POTION, price);
        buy(alice, offer, quantity);
        assertEq(shop.shopPotBalance(), uint256(price) * quantity);
        assertEq(bal(alice, SEND), 0);
        assertEq(bal(alice, itemId(MANA_POTION)), quantity);
    }
}
