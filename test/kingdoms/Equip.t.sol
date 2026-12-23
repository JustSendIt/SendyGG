// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KbFixture} from "./KbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibKdHero, KdNoSuchHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {
    LibKdEquip,
    IKdEquipEvents,
    EquipNoSuchSchema,
    EquipNoSuchGear,
    EquipNoSuchItem,
    EquipBadSlot,
    EquipBadStat,
    EquipBadEffect,
    EquipEmptyName,
    EquipSoldOut,
    EquipSupplyBelowMinted,
    EquipNotGearHolder,
    EquipSlotTaken,
    EquipNotEquipped,
    EquipAlreadyInitialized
} from "../../contracts/kingdoms/libraries/LibKdEquip.sol";
import {EquipInit} from "../../contracts/kingdoms/init/EquipInit.sol";

contract KbEquipTest is KbFixture {
    bytes32 internal constant MODULE = "kingdoms.equip";

    function setUp() public {
        setUpKb();
        cutEquip();
        cutShop();
        makeHero(alice, 1);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSeedsTheArmoury() public view {
        assertEq(armoury.equipSchemaCount(), 8);
        assertEq(armoury.equipItemCount(), 4);
        LibKdEquip.Schema memory sword = armoury.equipSchema(SWORD);
        assertEq(sword.name, "Sword");
        assertEq(sword.slot, LibKdHero.SLOT_LEFT_HAND);
        assertEq(sword.stat, LibKdEquip.STAT_STRENGTH);
        assertEq(sword.value, 2);
        assertEq(sword.supply, 1000);
        assertEq(sword.minted, 0);
        assertEq(armoury.equipSchemaAt(7).name, "Amulet");
        assertEq(armoury.equipSchemas().length, 8);

        LibKdEquip.ItemView memory potion = armoury.equipItem(HEALTH_POTION);
        assertEq(potion.item.name, "Health Potion");
        assertEq(potion.item.effect, LibKdEquip.EFFECT_HEAL);
        assertEq(potion.item.value, 5);
        assertEq(potion.ledgerId, itemId(HEALTH_POTION));
        assertEq(armoury.equipItemAt(3).item.name, "Greater Mana Potion");
        assertEq(armoury.equipItems().length, 4);

        assertEq(ledger.name(itemId(MANA_POTION)), "Mana Potion");
        assertEq(ledger.symbol(itemId(MANA_POTION)), "ITEM");
        assertEq(ledger.decimals(itemId(MANA_POTION)), 0);
    }

    function test_InitRunsOnce() public {
        EquipInit again = new EquipInit();
        vm.expectRevert(EquipAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(EquipInit.initEquip, ()));
    }

    function test_InitRefusesDirectCalls() public {
        EquipInit init = new EquipInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initEquip();
    }

    // ------------------------------------------------------------------
    // putting gear on and taking it off
    // ------------------------------------------------------------------

    function test_PutOnAddsTheStatAndEscrowsTheGear() public {
        uint256 g = buyGear(alice, SWORD);
        assertEq(holderOf(gearId(g)), alice);

        vm.expectEmit(diamond);
        emit IKdEquipEvents.EquipPutOn(alice, 1, g, LibKdHero.SLOT_LEFT_HAND);
        putOn(alice, 1, g);

        LibKdHero.Hero memory h = hero(1);
        assertEq(h.strength, 13);
        assertEq(h.gear[LibKdHero.SLOT_LEFT_HAND], g);
        assertEq(holderOf(gearId(g)), equip.equipEscrow());
        assertEq(equip.equipGear(g).gear.heroId, 1);
        assertEq(equip.equipGearOf(alice).length, 0);
        LibKdEquip.GearView[7] memory worn = equip.equipGearOn(1);
        assertEq(worn[LibKdHero.SLOT_LEFT_HAND].gear.name, "Sword");
        assertEq(worn[LibKdHero.SLOT_HEAD].gear.id, 0);
    }

    function test_EverySlotAndStatAddsAndRemovesExactly() public {
        uint256[7] memory pieces;
        pieces[0] = buyGear(alice, HELMET); // defense +2
        pieces[1] = buyGear(alice, ARMOR); // max health +3 (current stays)
        pieces[2] = buyGear(alice, SWORD); // strength +2
        pieces[3] = buyGear(alice, GUITAR); // luck +2
        pieces[4] = buyGear(alice, PANTS); // agility +1
        pieces[5] = buyGear(alice, SHOES); // maxMana +3 (current stays)
        pieces[6] = buyGear(alice, AMULET); // defense +1
        for (uint256 i = 0; i < 7; i++) {
            putOn(alice, 1, pieces[i]);
        }
        LibKdHero.Hero memory h = hero(1);
        assertEq(h.defense, 11 + 2 + 1);
        assertEq(h.health, 15);
        assertEq(h.currentHealth, 12); // gear raises the maximum only
        assertEq(h.strength, 13);
        assertEq(h.luck, 3);
        assertEq(h.agility, 11);
        assertEq(h.maxMana, 13);
        assertEq(h.mana, 10);
        assertEq(h.magic, 10);
        for (uint256 i = 0; i < 7; i++) {
            assertEq(h.gear[i], pieces[i]);
        }

        for (uint256 i = 0; i < 7; i++) {
            takeOff(alice, 1, pieces[i]);
        }
        _assertIsWarrior(hero(1));
        assertEq(equip.equipGearOf(alice).length, 7);
    }

    function test_WizardHatAddsMagic() public {
        uint256 g = buyGear(alice, WIZARD_HAT);
        putOn(alice, 1, g);
        assertEq(hero(1).magic, 12);
    }

    function test_HandItemsFillTheLeftHandThenTheRight() public {
        uint256 a = buyGear(alice, SWORD);
        uint256 b = buyGear(alice, SWORD);
        uint256 c = buyGear(alice, GUITAR);
        putOn(alice, 1, a);
        putOn(alice, 1, b);
        assertEq(hero(1).gear[LibKdHero.SLOT_LEFT_HAND], a);
        assertEq(hero(1).gear[LibKdHero.SLOT_RIGHT_HAND], b);
        assertEq(hero(1).strength, 15);
        vm.expectRevert(abi.encodeWithSelector(EquipSlotTaken.selector, 1, LibKdHero.SLOT_RIGHT_HAND, b));
        putOn(alice, 1, c);
    }

    /// @dev Regression: Omni-Kingdoms routed `unequip` by the item's own slot
    ///      (EquipFacet.sol:211-229), so a right-hand item worn in the left
    ///      hand (and a left-hand item in the right) could never come off.
    function test_RegressionHandItemInTheOtherHandComesOff() public {
        uint256 guitar = buyGear(alice, GUITAR); // slot 3, goes to the free left hand
        uint256 sword = buyGear(alice, SWORD); // slot 2, goes to the right hand
        putOn(alice, 1, guitar);
        putOn(alice, 1, sword);
        assertEq(hero(1).gear[LibKdHero.SLOT_LEFT_HAND], guitar);
        assertEq(hero(1).gear[LibKdHero.SLOT_RIGHT_HAND], sword);

        vm.expectEmit(diamond);
        emit IKdEquipEvents.EquipTakenOff(alice, 1, guitar, LibKdHero.SLOT_LEFT_HAND);
        takeOff(alice, 1, guitar);
        takeOff(alice, 1, sword);
        _assertIsWarrior(hero(1));
        assertEq(holderOf(gearId(guitar)), alice);
        assertEq(holderOf(gearId(sword)), alice);
    }

    function test_ASlotHoldsOnePiece() public {
        uint256 a = buyGear(alice, HELMET);
        uint256 b = buyGear(alice, WIZARD_HAT);
        putOn(alice, 1, a);
        vm.expectRevert(abi.encodeWithSelector(EquipSlotTaken.selector, 1, LibKdHero.SLOT_HEAD, a));
        putOn(alice, 1, b);
    }

    function test_TakeOffReturnsTheGearToTheHerosCurrentHolder() public {
        uint256 g = buyGear(alice, ARMOR);
        putOn(alice, 1, g);
        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(1), 1);

        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 1, alice));
        takeOff(alice, 1, g);

        takeOff(bob, 1, g);
        assertEq(holderOf(gearId(g)), bob);
        assertEq(hero(1).health, 12);
        assertEq(hero(1).gear[LibKdHero.SLOT_BODY], 0);
        assertEq(equip.equipGear(g).gear.heroId, 0);
    }

    function test_WornGearCannotGoOnASecondHero() public {
        makeHero(alice, 2);
        uint256 g = buyGear(alice, SWORD);
        putOn(alice, 1, g);
        vm.expectRevert(abi.encodeWithSelector(EquipNotGearHolder.selector, g, alice));
        putOn(alice, 2, g);
    }

    function test_TakeOffOfGearTheHeroDoesNotWearReverts() public {
        makeHero(alice, 2);
        uint256 g = buyGear(alice, SWORD);
        putOn(alice, 2, g);
        vm.expectRevert(abi.encodeWithSelector(EquipNotEquipped.selector, 1, g));
        takeOff(alice, 1, g);
        vm.expectRevert(abi.encodeWithSelector(EquipNotEquipped.selector, 1, 0));
        takeOff(alice, 1, 0);
    }

    /// @dev Taking gear off never reverts: stats floor at 0 and the current
    ///      health is clamped to the lowered maximum.
    function test_TakeOffFloorsEveryStatAtZero() public {
        uint256 armor = buyGear(alice, ARMOR);
        uint256 sword = buyGear(alice, SWORD);
        putOn(alice, 1, armor);
        putOn(alice, 1, sword);
        LibKdHero.Hero memory h = hero(1);
        h.currentHealth = 1; // hurt in a fight
        h.strength = 1; // lowered by some other module
        h.health = 2; // and its maximum too
        setHero(1, h);
        takeOff(alice, 1, armor);
        takeOff(alice, 1, sword);
        h = hero(1);
        assertEq(h.health, 0);
        assertEq(h.currentHealth, 0);
        assertEq(h.strength, 0);
    }

    /// @dev Health filled up to the gear's raised maximum comes down with it;
    ///      health below the old maximum is kept.
    function test_TakeOffClampsCurrentToTheLoweredMaximum() public {
        uint256 armor = buyGear(alice, ARMOR);
        putOn(alice, 1, armor);
        LibKdHero.Hero memory h = hero(1);
        h.currentHealth = 15; // healed into the armour's room
        setHero(1, h);
        takeOff(alice, 1, armor);
        assertEq(hero(1).health, 12);
        assertEq(hero(1).currentHealth, 12);
        putOn(alice, 1, armor);
        h = hero(1);
        h.currentHealth = 5;
        setHero(1, h);
        takeOff(alice, 1, armor);
        assertEq(hero(1).currentHealth, 5);
    }

    /// @dev Shoes taken off at low mana keep it; mana above the lowered
    ///      maximum is clamped to it.
    function test_ShoesTakenOffClampManaToTheLoweredMaximum() public {
        uint256 shoes = buyGear(alice, SHOES);
        putOn(alice, 1, shoes);
        assertEq(hero(1).mana, 10);
        LibKdHero.Hero memory h = hero(1);
        h.mana = 2;
        setHero(1, h);
        takeOff(alice, 1, shoes);
        assertEq(hero(1).maxMana, 10);
        assertEq(hero(1).mana, 2);
        putOn(alice, 1, shoes);
        h = hero(1);
        h.mana = 13;
        setHero(1, h);
        takeOff(alice, 1, shoes);
        assertEq(hero(1).mana, 10);
    }

    // ------------------------------------------------------------------
    // access, status, pause
    // ------------------------------------------------------------------

    function test_PutOnNeedsTheHerosHolder() public {
        uint256 g = buyGear(bob, SWORD);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 1, bob));
        putOn(bob, 1, g);
    }

    function test_PutOnNeedsTheGearsHolder() public {
        uint256 g = buyGear(bob, SWORD);
        vm.expectRevert(abi.encodeWithSelector(EquipNotGearHolder.selector, g, alice));
        putOn(alice, 1, g);
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchGear.selector, 99));
        putOn(alice, 1, 99);
    }

    function test_PutOnNeedsAnExistingHero() public {
        uint256 g = buyGear(alice, SWORD);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchHero.selector, 7));
        putOn(alice, 7, g);
    }

    function test_BusyHeroesCannotChangeGear() public {
        uint256 a = buyGear(alice, SWORD);
        uint256 b = buyGear(alice, HELMET);
        putOn(alice, 1, a);
        heroes.mockKdHeroSetStatus(1, LibKdHero.GOLD_QUEST);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.GOLD_QUEST));
        putOn(alice, 1, b);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.GOLD_QUEST));
        takeOff(alice, 1, a);
    }

    function test_PauseBlocksPuttingOnButNotTakingOff() public {
        uint256 a = buyGear(alice, SWORD);
        uint256 b = buyGear(alice, HELMET);
        putOn(alice, 1, a);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        putOn(alice, 1, b);
        takeOff(alice, 1, a);
        assertEq(holderOf(gearId(a)), alice);
        admin.adminSetPaused(MODULE, false);
        putOn(alice, 1, b);
    }

    function test_CatalogueIsOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        armoury.equipCreateSchema(0, 0, 1, 0, "Cap", "");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        armoury.equipUpdateSchema(1, 0, 0, 1, 0, "Cap", "");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        armoury.equipCreateItem(1, 1, "Tonic", "");
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // catalogue
    // ------------------------------------------------------------------

    function test_CatalogueValidatesEntries() public {
        vm.expectRevert(abi.encodeWithSelector(EquipBadSlot.selector, 7));
        armoury.equipCreateSchema(7, 0, 1, 0, "Ring", "");
        vm.expectRevert(abi.encodeWithSelector(EquipBadStat.selector, 7));
        armoury.equipCreateSchema(0, 7, 1, 0, "Ring", "");
        vm.expectRevert(EquipEmptyName.selector);
        armoury.equipCreateSchema(0, 0, 1, 0, "", "");
        vm.expectRevert(abi.encodeWithSelector(EquipBadEffect.selector, 3));
        armoury.equipCreateItem(3, 1, "Tonic", "");
        vm.expectRevert(EquipEmptyName.selector);
        armoury.equipCreateItem(1, 1, "", "");
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchSchema.selector, 9));
        armoury.equipUpdateSchema(9, 0, 0, 1, 0, "Cap", "");
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchSchema.selector, 9));
        armoury.equipSchema(9);
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchItem.selector, 5));
        armoury.equipItem(5);
    }

    function test_CreateSchemaAndItem() public {
        vm.expectEmit(diamond);
        emit IKdEquipEvents.EquipSchemaCreated(9, LibKdHero.SLOT_FEET, LibKdEquip.STAT_AGILITY, 4, 5, "Boots");
        uint256 id = armoury.equipCreateSchema(LibKdHero.SLOT_FEET, LibKdEquip.STAT_AGILITY, 4, 5, "Boots", "ipfs://b");
        assertEq(id, 9);
        assertEq(armoury.equipSchema(9).uri, "ipfs://b");
        uint256 item = armoury.equipCreateItem(LibKdEquip.EFFECT_NONE, 0, "Iron Ore", "");
        assertEq(item, 5);
        assertEq(ledger.name(itemId(5)), "Iron Ore");
    }

    function test_SchemaUpdatesOnlyChangeNewPieces() public {
        uint256 old = buyGear(alice, SWORD);
        armoury.equipUpdateSchema(SWORD, LibKdHero.SLOT_RIGHT_HAND, LibKdEquip.STAT_MAGIC, 9, 1000, "Rune Sword", "u");
        uint256 fresh = buyGear(alice, SWORD);
        LibKdEquip.Gear memory a = equip.equipGear(old).gear;
        LibKdEquip.Gear memory b = equip.equipGear(fresh).gear;
        assertEq(a.value, 2);
        assertEq(a.name, "Sword");
        assertEq(a.stat, LibKdEquip.STAT_STRENGTH);
        assertEq(b.value, 9);
        assertEq(b.name, "Rune Sword");
        assertEq(b.slot, LibKdHero.SLOT_RIGHT_HAND);
        assertEq(ledger.name(gearId(fresh)), "Rune Sword");
        assertEq(ledger.name(gearId(old)), "Sword");
    }

    function test_SupplyCapsEveryMint() public {
        uint256 schemaId = armoury.equipCreateSchema(0, 0, 1, 1, "Crown", "");
        uint256 offer = shop.shopCreateOffer(0, schemaId, 5);
        buy(alice, offer, 1);
        giveSend(alice, 5);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(EquipSoldOut.selector, schemaId, 1));
        shop.shopBuy(offer, 1, type(uint256).max);

        buyGear(alice, SWORD);
        buyGear(alice, SWORD);
        vm.expectRevert(abi.encodeWithSelector(EquipSupplyBelowMinted.selector, SWORD, 1, 2));
        armoury.equipUpdateSchema(SWORD, LibKdHero.SLOT_LEFT_HAND, 0, 2, 1, "Sword", "");
        armoury.equipUpdateSchema(SWORD, LibKdHero.SLOT_LEFT_HAND, 0, 2, 2, "Sword", "");
        assertEq(shop.shopOffer(SWORD).available, 0);
    }

    function test_GearViews() public {
        uint256 a = buyGear(alice, SWORD);
        uint256 b = buyGear(bob, HELMET);
        assertEq(equip.equipCount(), 2);
        assertEq(equip.equipAt(0).gear.id, a);
        LibKdEquip.GearView memory v = equip.equipGear(b);
        assertEq(v.ledgerId, gearId(b));
        assertEq(v.holder, bob);
        assertEq(v.gear.schemaId, HELMET);
        assertEq(v.gear.rank, 1);
        assertEq(equip.equipGearOf(alice)[0].gear.id, a);
        vm.prank(bob);
        ledger.transfer(alice, gearId(b), 1);
        assertEq(equip.equipGearOf(alice).length, 2);
        assertEq(equip.equipGearOf(bob).length, 0);
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchGear.selector, 3));
        equip.equipAt(2);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchHero.selector, 9));
        equip.equipGearOn(9);
        uint256[] memory balances = armoury.equipItemBalancesOf(alice);
        assertEq(balances.length, 4);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Putting any piece on and taking it off leaves the hero exactly as it was.
    function testFuzz_PutOnTakeOffRoundTrip(uint8 slot, uint8 stat, uint128 value) public {
        slot = uint8(bound(slot, 0, 6));
        stat = uint8(bound(stat, 0, 6));
        uint256 schemaId = armoury.equipCreateSchema(slot, stat, value, 0, "Relic", "");
        uint256 offer = shop.shopCreateOffer(0, schemaId, 1);
        uint256 g = buy(alice, offer, 1);
        putOn(alice, 1, g);
        LibKdHero.Hero memory h = hero(1);
        uint256 total = h.strength + h.health + h.agility + h.magic + h.defense + h.maxMana + h.luck;
        assertEq(total, 11 + 12 + 10 + 10 + 11 + 10 + 1 + uint256(value));
        takeOff(alice, 1, g);
        _assertIsWarrior(hero(1));
    }

    function _assertIsWarrior(LibKdHero.Hero memory h) internal pure {
        LibKdHero.Hero memory w = warrior();
        assertEq(h.strength, w.strength);
        assertEq(h.health, w.health);
        assertEq(h.currentHealth, w.currentHealth);
        assertEq(h.magic, w.magic);
        assertEq(h.mana, w.mana);
        assertEq(h.maxMana, w.maxMana);
        assertEq(h.agility, w.agility);
        assertEq(h.luck, w.luck);
        assertEq(h.defense, w.defense);
        for (uint256 i = 0; i < 7; i++) {
            assertEq(h.gear[i], 0);
        }
    }
}
