// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KbFixture, KbForeignTreasureSeed} from "./KbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {KdNoSuchTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {
    LibKdEquip,
    EquipNotGearHolder,
    EquipEmptyName,
    EquipBadSlot,
    EquipBadStat,
    EquipNoSuchItem,
    EquipNoSuchSchema
} from "../../contracts/kingdoms/libraries/LibKdEquip.sol";
import {
    LibKdCraft,
    IKdCraftEvents,
    CraftNoSuchRecipe,
    CraftRecipeClosed,
    CraftBadBook,
    CraftBookCost,
    CraftBadResult,
    CraftUpgradeNeedsGear,
    CraftZeroAmount,
    CraftWrongGear,
    CraftNotEnoughMana,
    CraftAlreadyInitialized
} from "../../contracts/kingdoms/libraries/LibKdCraft.sol";
import {CraftInit} from "../../contracts/kingdoms/init/CraftInit.sol";

contract KbCraftTest is KbFixture {
    bytes32 internal constant MODULE = "kingdoms.craft";

    uint256 internal constant GEM_SWORD = 1;
    uint256 internal constant STEEL_HELMET = 2;
    uint256 internal constant PLATE_ARMOR = 3;
    uint256 internal constant SWORD_PENDANT = 4;
    uint256 internal constant BREW_HEALTH = 5;
    uint256 internal constant KYBER_BLADE = 6;
    uint256 internal constant GRAVITY_STAFF = 7;
    uint256 internal constant DRAGON_ARMOR = 8;
    uint256 internal constant GREATER_HEALTH_RECIPE = 9;
    uint256 internal constant GREATER_MANA_RECIPE = 10;
    uint256 internal constant FORGE_AMULET = 11;

    function setUp() public {
        setUpKb();
        cutAll();
        makeHero(alice, 1);
    }

    function make(address who, uint256 recipeId, uint256 gear, uint256 heroId) internal returns (uint256) {
        vm.prank(who);
        return craft.craftMake(recipeId, gear, heroId);
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSeedsTheRecipeBook() public view {
        assertEq(craft.craftCount(), 11);
        LibKdCraft.Recipe memory r = craft.craftRecipe(GEM_SWORD);
        assertEq(r.book, LibKdCraft.BOOK_BASIC);
        assertEq(r.gear, "Sword");
        assertEq(r.cost.send, 15 * ONE);
        assertEq(r.result.kind, LibKdCraft.RESULT_UPGRADE);
        assertEq(r.result.value, 5);
        assertEq(r.result.name, "Gem Sword");
        assertTrue(r.active);

        r = craft.craftAt(KYBER_BLADE - 1);
        assertEq(r.book, LibKdCraft.BOOK_ADVANCED);
        assertEq(r.gear, "Gem Sword");
        assertEq(r.cost.treasureId, KYBER);
        assertEq(r.cost.treasureAmount, 2);
        assertEq(r.result.value, 8);

        r = craft.craftRecipe(SWORD_PENDANT);
        assertEq(r.book, LibKdCraft.BOOK_MANA);
        assertEq(r.cost.mana, 5);
        assertEq(r.result.slot, LibKdHero.SLOT_NECK);

        r = craft.craftRecipe(DRAGON_ARMOR);
        assertEq(r.cost.send, 100 * ONE);
        assertEq(r.cost.treasureId, SCALE);

        r = craft.craftRecipe(FORGE_AMULET);
        assertEq(r.result.kind, LibKdCraft.RESULT_GEAR);
        assertEq(r.result.ref, AMULET);
        assertEq(craft.craftRecipes().length, 11);
    }

    function test_InitRunsOnce() public {
        CraftInit again = new CraftInit();
        vm.expectRevert(CraftAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(CraftInit.initCraft, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initCraft();
    }

    /// @dev Cut alone, the craft init seeds the armoury and treasures itself.
    function test_InitDependsOnNoOtherModule() public {
        setUpKb();
        cutCraft();
        assertEq(craft.craftCount(), 11);
        cutTreasure();
        cutEquip();
        assertEq(treasure.treasureCount(), 3);
        assertEq(armoury.equipSchemaCount(), 8);
    }

    /// @dev Another module created the treasures first, under Omni-Kingdoms'
    ///      spellings and without a Dragon Scale: the init finds Kyber Shard
    ///      and Gravity Orb by name, creates no schema, and skips the one
    ///      recipe whose treasure is missing.
    function test_InitReusesForeignTreasuresAndCreatesMissingOnes() public {
        setUpKb();
        KbForeignTreasureSeed seed = new KbForeignTreasureSeed();
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(seed), abi.encodeCall(seed.seedOmniNames, ()));
        cutTreasure();
        cutCraft();
        assertEq(treasure.treasureCount(), 4); // KyberShard, GOrb, Phoenix Feather + Dragon Scale
        assertEq(craft.craftCount(), 11);
        assertEq(craft.craftRecipe(KYBER_BLADE).cost.treasureId, 1);
        assertEq(craft.craftRecipe(GRAVITY_STAFF).cost.treasureId, 2);
        assertEq(craft.craftRecipe(DRAGON_ARMOR).cost.treasureId, 4);
        assertEq(craft.craftRecipe(GREATER_HEALTH_RECIPE).result.name, "Greater Health Potion");
    }

    // ------------------------------------------------------------------
    // the three books
    // ------------------------------------------------------------------

    /// @dev Ported mechanic: CraftFacet.sol:240-260, cost now SEND into the pot.
    function test_BasicCraftUpgradesValueNameAndRank() public {
        uint256 g = buyGear(alice, SWORD);
        uint256 potBefore = shop.shopPotBalance();
        giveSend(alice, 15 * ONE);
        vm.expectEmit(diamond);
        emit IKdCraftEvents.CraftCrafted(alice, GEM_SWORD, g, 0, g);
        assertEq(make(alice, GEM_SWORD, g, 0), g);

        LibKdEquip.Gear memory gear = equip.equipGear(g).gear;
        assertEq(gear.rank, 2);
        assertEq(gear.value, 5);
        assertEq(gear.name, "Gem Sword");
        assertEq(gear.slot, LibKdHero.SLOT_LEFT_HAND);
        assertEq(gear.stat, LibKdEquip.STAT_STRENGTH);
        assertEq(ledger.name(gearId(g)), "Gem Sword");
        assertEq(bal(alice, SEND), 0);
        assertEq(shop.shopPotBalance(), potBefore + 15 * ONE);
        assertEq(craft.craftRecipe(GEM_SWORD).crafted, 1);
        assertEq(craft.craftTotal(), 1);

        putOn(alice, 1, g);
        assertEq(hero(1).strength, 16);
    }

    /// @dev The source's ManaCraft fields: the hero's mana pays, the piece
    ///      moves to the recipe's slot and keeps its value and stat.
    function test_ManaCraftSpendsHeroManaAndMovesTheSlot() public {
        uint256 g = buyGear(alice, SWORD);
        vm.expectEmit(diamond);
        emit IKdCraftEvents.CraftCrafted(alice, SWORD_PENDANT, g, 1, g);
        make(alice, SWORD_PENDANT, g, 1);
        assertEq(hero(1).mana, 5);
        LibKdEquip.Gear memory gear = equip.equipGear(g).gear;
        assertEq(gear.slot, LibKdHero.SLOT_NECK);
        assertEq(gear.value, 2);
        assertEq(gear.stat, LibKdEquip.STAT_STRENGTH);
        assertEq(gear.rank, 2);
        assertEq(gear.name, "Sword Pendant");

        uint256 sword = buyGear(alice, SWORD);
        putOn(alice, 1, g);
        putOn(alice, 1, sword);
        assertEq(hero(1).gear[LibKdHero.SLOT_NECK], g);
        assertEq(hero(1).strength, 15);
    }

    function test_ManaRecipeBrewsAPotion() public {
        giveSend(alice, 2 * ONE);
        assertEq(make(alice, BREW_HEALTH, 0, 1), HEALTH_POTION);
        assertEq(bal(alice, itemId(HEALTH_POTION)), 1);
        assertEq(hero(1).mana, 6);
        assertEq(bal(alice, SEND), 0);
    }

    /// @dev Ported mechanic: CraftFacet.sol:262-283.
    function test_AdvancedCraftResetsSlotStatAndValue() public {
        uint256 g = buyGear(alice, SWORD);
        giveSend(alice, 15 * ONE);
        make(alice, GEM_SWORD, g, 0);
        treasure.treasureMint(alice, KYBER, 2);
        make(alice, KYBER_BLADE, g, 0);
        LibKdEquip.Gear memory gear = equip.equipGear(g).gear;
        assertEq(gear.rank, 3);
        assertEq(gear.value, 8);
        assertEq(gear.name, "Kyber Blade");
        assertEq(bal(alice, treasureId(KYBER)), 0);
        assertEq(ledger.totalSupply(treasureId(KYBER)), 0);

        uint256 guitar = buyGear(alice, GUITAR);
        treasure.treasureMint(alice, ORB, 1);
        make(alice, GRAVITY_STAFF, guitar, 0);
        gear = equip.equipGear(guitar).gear;
        assertEq(gear.stat, LibKdEquip.STAT_MAGIC);
        assertEq(gear.value, 6);
        assertEq(gear.slot, LibKdHero.SLOT_RIGHT_HAND);
        putOn(alice, 1, guitar);
        assertEq(hero(1).magic, 16);
        assertEq(hero(1).luck, 1);
    }

    function test_AdvancedCraftCanCostSendToo() public {
        uint256 g = buyGear(alice, ARMOR);
        giveSend(alice, 115 * ONE);
        make(alice, PLATE_ARMOR, g, 0);
        treasure.treasureMint(alice, SCALE, 1);
        make(alice, DRAGON_ARMOR, g, 0);
        LibKdEquip.Gear memory gear = equip.equipGear(g).gear;
        assertEq(gear.name, "Dragon Scale Armor");
        assertEq(gear.stat, LibKdEquip.STAT_DEFENSE);
        assertEq(gear.value, 8);
        assertEq(gear.rank, 3);
        assertEq(bal(alice, SEND), 0);
    }

    function test_ItemRecipeBurnsItemsAndMintsAPotion() public {
        buy(alice, 9, 2); // two Health Potions
        treasure.treasureMint(alice, KYBER, 1);
        assertEq(make(alice, GREATER_HEALTH_RECIPE, 0, 0), GREATER_HEALTH);
        assertEq(bal(alice, itemId(HEALTH_POTION)), 0);
        assertEq(bal(alice, itemId(GREATER_HEALTH)), 1);
        assertEq(bal(alice, treasureId(KYBER)), 0);

        buy(alice, 10, 2);
        treasure.treasureMint(alice, KYBER, 1);
        make(alice, GREATER_MANA_RECIPE, 0, 0);
        assertEq(bal(alice, itemId(GREATER_MANA)), 1);
    }

    function test_GearRecipeMintsAFreshPiece() public {
        giveSend(alice, 20 * ONE);
        treasure.treasureMint(alice, KYBER, 1);
        uint256 minted = armoury.equipSchema(AMULET).minted;
        uint256 g = make(alice, FORGE_AMULET, 0, 0);
        LibKdEquip.GearView memory v = equip.equipGear(g);
        assertEq(v.holder, alice);
        assertEq(v.gear.schemaId, AMULET);
        assertEq(v.gear.rank, 1);
        assertEq(armoury.equipSchema(AMULET).minted, minted + 1);
    }

    function test_AGearRecipeCanConsumeAPiece() public {
        LibKdCraft.Result memory out = LibKdCraft.Result(LibKdCraft.RESULT_GEAR, HELMET, 0, 0, 0, 0, "Melt Sword", "");
        uint256 id = recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", _cost(ONE, 0, 0, 0, 0, 0), out);
        uint256 sword = buyGear(alice, SWORD);
        giveSend(alice, ONE);
        uint256 helmet = make(alice, id, sword, 0);
        assertEq(holderOf(gearId(sword)), address(0));
        assertEq(equip.equipGear(sword).holder, address(0));
        assertEq(holderOf(gearId(helmet)), alice);
        assertEq(equip.equipGearOf(alice).length, 1);
    }

    // ------------------------------------------------------------------
    // reverts
    // ------------------------------------------------------------------

    function test_CraftNeedsTheNamedGearInHand() public {
        uint256 helmet = buyGear(alice, HELMET);
        giveSend(alice, 15 * ONE);
        vm.expectRevert(abi.encodeWithSelector(CraftWrongGear.selector, helmet, "Sword"));
        make(alice, GEM_SWORD, helmet, 0);

        uint256 sword = buyGear(bob, SWORD);
        vm.expectRevert(abi.encodeWithSelector(EquipNotGearHolder.selector, sword, alice));
        make(alice, GEM_SWORD, sword, 0);

        // worn gear sits in the equip escrow, so it cannot be crafted (source: `!isEquiped`)
        uint256 own = buyGear(alice, SWORD);
        putOn(alice, 1, own);
        vm.expectRevert(abi.encodeWithSelector(EquipNotGearHolder.selector, own, alice));
        make(alice, GEM_SWORD, own, 0);
    }

    /// @dev Regression: `_advancedCraft` (CraftFacet.sol:262-283) never checked
    ///      that the player owned the equipment, so anyone could re-forge
    ///      someone else's piece with their own treasure.
    function test_RegressionAdvancedCraftNeedsTheGearsHolder() public {
        uint256 g = buyGear(alice, GUITAR);
        treasure.treasureMint(bob, ORB, 1);
        vm.expectRevert(abi.encodeWithSelector(EquipNotGearHolder.selector, g, bob));
        make(bob, GRAVITY_STAFF, g, 0);
        assertEq(equip.equipGear(g).gear.name, "Guitar");
    }

    function test_CraftNeedsEveryCost() public {
        uint256 g = buyGear(alice, SWORD);
        giveSend(alice, 14 * ONE);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, SEND, 14 * ONE, 15 * ONE));
        make(alice, GEM_SWORD, g, 0);

        uint256 guitar = buyGear(alice, GUITAR);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, treasureId(ORB), 0, 1));
        make(alice, GRAVITY_STAFF, guitar, 0);

        treasure.treasureMint(alice, KYBER, 1);
        buy(alice, 9, 1);
        vm.expectRevert(
            abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, itemId(HEALTH_POTION), 1, 2)
        );
        make(alice, GREATER_HEALTH_RECIPE, 0, 0);
    }

    function test_ManaRecipesNeedAnIdleOwnedHeroWithMana() public {
        uint256 g = buyGear(alice, SWORD);
        LibKdHero.Hero memory h = hero(1);
        h.mana = 3;
        setHero(1, h);
        vm.expectRevert(abi.encodeWithSelector(CraftNotEnoughMana.selector, 1, 3, 5));
        make(alice, SWORD_PENDANT, g, 1);

        makeHero(bob, 2);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 2, alice));
        make(alice, SWORD_PENDANT, g, 2);

        h.mana = 10;
        h.status = LibKdHero.MANA_TRAIN;
        setHero(1, h);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.MANA_TRAIN));
        make(alice, SWORD_PENDANT, g, 1);
    }

    function test_ClosedAndMissingRecipes() public {
        vm.expectRevert(abi.encodeWithSelector(CraftNoSuchRecipe.selector, 12));
        make(alice, 12, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(CraftNoSuchRecipe.selector, 0));
        craft.craftRecipe(0);

        vm.expectEmit(diamond);
        emit IKdCraftEvents.CraftRecipeActiveSet(BREW_HEALTH, false);
        recipes.craftSetActive(BREW_HEALTH, false);
        giveSend(alice, 2 * ONE);
        vm.expectRevert(abi.encodeWithSelector(CraftRecipeClosed.selector, BREW_HEALTH));
        make(alice, BREW_HEALTH, 0, 1);
        recipes.craftSetActive(BREW_HEALTH, true);
        make(alice, BREW_HEALTH, 0, 1);
    }

    function test_PauseBlocksCrafting() public {
        giveSend(alice, 2 * ONE);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        make(alice, BREW_HEALTH, 0, 1);
        assertFalse(craft.craftCheck(BREW_HEALTH, alice, 0, 1).open);
    }

    // ------------------------------------------------------------------
    // the recipe book is the owner's
    // ------------------------------------------------------------------

    /// @dev Regression: `createBasicCraft` and `createAdvancedCraft`
    ///      (CraftFacet.sol:412-436) were open to anyone.
    function test_RegressionRecipesAreOwnerOnly() public {
        LibKdCraft.Result memory out = _up(0, 0, 1_000_000, "God Sword");
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", _cost(1, 0, 0, 0, 0, 0), out);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        recipes.craftCreate(LibKdCraft.BOOK_ADVANCED, "Sword", _cost(0, 0, KYBER, 1, 0, 0), out);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        recipes.craftSetActive(1, false);
        vm.stopPrank();
    }

    function test_OwnerCreatesARecipe() public {
        vm.expectEmit(diamond);
        emit IKdCraftEvents.CraftRecipeCreated(12, LibKdCraft.BOOK_ADVANCED, LibKdCraft.RESULT_UPGRADE, "Orb Helm");
        uint256 id = recipes.craftCreate(
            LibKdCraft.BOOK_ADVANCED,
            "Helmet",
            _cost(3 * ONE, 0, ORB, 2, 0, 0),
            _up(LibKdHero.SLOT_HEAD, LibKdEquip.STAT_LUCK, 7, "Orb Helm")
        );
        assertEq(id, 12);
        uint256 g = buyGear(alice, HELMET);
        giveSend(alice, 3 * ONE);
        treasure.treasureMint(alice, ORB, 2);
        make(alice, id, g, 0);
        assertEq(equip.equipGear(g).gear.stat, LibKdEquip.STAT_LUCK);
    }

    function test_RecipesAreValidatedAgainstTheirBook() public {
        LibKdCraft.Result memory up = _up(0, 0, 1, "X");
        vm.expectRevert(abi.encodeWithSelector(CraftBadBook.selector, 3));
        recipes.craftCreate(3, "Sword", _cost(1, 0, 0, 0, 0, 0), up);
        // basic: SEND, no mana, no treasure
        vm.expectRevert(abi.encodeWithSelector(CraftBookCost.selector, 0));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", _cost(0, 0, 0, 0, 0, 0), up);
        vm.expectRevert(abi.encodeWithSelector(CraftBookCost.selector, 0));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", _cost(1, 1, 0, 0, 0, 0), up);
        vm.expectRevert(abi.encodeWithSelector(CraftBookCost.selector, 0));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", _cost(1, 0, KYBER, 1, 0, 0), up);
        // mana: mana, no treasure
        vm.expectRevert(abi.encodeWithSelector(CraftBookCost.selector, 1));
        recipes.craftCreate(LibKdCraft.BOOK_MANA, "Sword", _cost(1, 0, 0, 0, 0, 0), up);
        vm.expectRevert(abi.encodeWithSelector(CraftBookCost.selector, 1));
        recipes.craftCreate(LibKdCraft.BOOK_MANA, "Sword", _cost(0, 1, KYBER, 1, 0, 0), up);
        // advanced: treasure
        vm.expectRevert(abi.encodeWithSelector(CraftBookCost.selector, 2));
        recipes.craftCreate(LibKdCraft.BOOK_ADVANCED, "Sword", _cost(1, 1, 0, 0, 0, 0), up);
    }

    function test_RecipesAreValidatedAgainstTheCatalogue() public {
        LibKdCraft.Cost memory c = _cost(1, 0, 0, 0, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 9));
        recipes.craftCreate(LibKdCraft.BOOK_ADVANCED, "Sword", _cost(0, 0, 9, 1, 0, 0), _up(0, 0, 1, "X"));
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchItem.selector, 9));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", _cost(1, 0, 0, 0, 9, 1), _up(0, 0, 1, "X"));
        vm.expectRevert(CraftUpgradeNeedsGear.selector);
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "", c, _up(0, 0, 1, "X"));
        vm.expectRevert(EquipEmptyName.selector);
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", c, _up(0, 0, 1, ""));
        vm.expectRevert(abi.encodeWithSelector(EquipBadSlot.selector, 7));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", c, _up(7, 0, 1, "X"));
        vm.expectRevert(abi.encodeWithSelector(EquipBadStat.selector, 9));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "Sword", c, _up(0, 9, 1, "X"));
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchSchema.selector, 99));
        recipes.craftCreate(
            LibKdCraft.BOOK_BASIC, "", c, LibKdCraft.Result(LibKdCraft.RESULT_GEAR, 99, 0, 0, 0, 0, "X", "")
        );
        vm.expectRevert(abi.encodeWithSelector(EquipNoSuchItem.selector, 99));
        recipes.craftCreate(
            LibKdCraft.BOOK_BASIC, "", c, LibKdCraft.Result(LibKdCraft.RESULT_ITEM, 99, 1, 0, 0, 0, "X", "")
        );
        vm.expectRevert(CraftZeroAmount.selector);
        recipes.craftCreate(
            LibKdCraft.BOOK_BASIC, "", c, LibKdCraft.Result(LibKdCraft.RESULT_ITEM, 1, 0, 0, 0, 0, "X", "")
        );
        vm.expectRevert(abi.encodeWithSelector(CraftBadResult.selector, 3));
        recipes.craftCreate(LibKdCraft.BOOK_BASIC, "", c, LibKdCraft.Result(3, 1, 1, 0, 0, 0, "X", ""));
    }

    // ------------------------------------------------------------------
    // previews
    // ------------------------------------------------------------------

    function test_PreviewShowsTheResult() public {
        uint256 g = buyGear(alice, SWORD);
        LibKdEquip.Gear memory p = craft.craftPreview(GEM_SWORD, g);
        assertEq(p.value, 5);
        assertEq(p.rank, 2);
        assertEq(p.name, "Gem Sword");
        p = craft.craftPreview(SWORD_PENDANT, g);
        assertEq(p.slot, LibKdHero.SLOT_NECK);
        assertEq(p.value, 2);
        p = craft.craftPreview(FORGE_AMULET, 0);
        assertEq(p.schemaId, AMULET);
        assertEq(p.rank, 1);
        p = craft.craftPreview(BREW_HEALTH, 0);
        assertEq(p.rank, 0);
        // the preview did not touch the piece
        assertEq(equip.equipGear(g).gear.value, 2);
    }

    function test_CheckListsWhatIsMissing() public {
        uint256 g = buyGear(alice, ARMOR);
        LibKdCraft.Check memory c = craft.craftCheck(DRAGON_ARMOR, alice, g, 0);
        assertTrue(c.open);
        assertFalse(c.gearOk); // an Armor, not a Plate Armor
        assertTrue(c.heroOk);
        assertEq(c.sendShort, 100 * ONE);
        assertEq(c.treasureShort, 1);
        assertFalse(c.ready);

        giveSend(alice, 15 * ONE);
        make(alice, PLATE_ARMOR, g, 0);
        giveSend(alice, 40 * ONE);
        treasure.treasureMint(alice, SCALE, 1);
        c = craft.craftCheck(DRAGON_ARMOR, alice, g, 0);
        assertTrue(c.gearOk);
        assertEq(c.sendShort, 60 * ONE);
        assertEq(c.treasureShort, 0);
        giveSend(alice, 60 * ONE);
        assertTrue(craft.craftCheck(DRAGON_ARMOR, alice, g, 0).ready);

        c = craft.craftCheck(SWORD_PENDANT, alice, 0, 1);
        assertFalse(c.gearOk);
        assertTrue(c.heroOk);
        assertEq(c.manaShort, 0);
        c = craft.craftCheck(SWORD_PENDANT, bob, 0, 1);
        assertFalse(c.heroOk);
        c = craft.craftCheck(BREW_HEALTH, alice, 0, 9);
        assertFalse(c.heroOk);
        assertEq(c.manaShort, 4);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Any mana cost a hero can afford is subtracted exactly; a higher
    ///      one reverts and leaves the hero untouched.
    function testFuzz_ManaCostIsExact(uint64 mana, uint64 cost) public {
        cost = uint64(bound(cost, 1, type(uint64).max));
        uint256 id = recipes.craftCreate(
            LibKdCraft.BOOK_MANA,
            "",
            _cost(0, cost, 0, 0, 0, 0),
            LibKdCraft.Result(LibKdCraft.RESULT_ITEM, MANA_POTION, 1, 0, 0, 0, "Distil", "")
        );
        LibKdHero.Hero memory h = hero(1);
        h.mana = mana;
        setHero(1, h);
        if (mana < cost) {
            vm.expectRevert(abi.encodeWithSelector(CraftNotEnoughMana.selector, 1, mana, cost));
            make(alice, id, 0, 1);
            assertEq(hero(1).mana, mana);
        } else {
            make(alice, id, 0, 1);
            assertEq(hero(1).mana, uint256(mana) - cost);
            assertEq(bal(alice, itemId(MANA_POTION)), 1);
        }
    }

    function _cost(uint256 send, uint256 mana, uint256 tId, uint256 tAmount, uint256 iId, uint256 iAmount)
        internal
        pure
        returns (LibKdCraft.Cost memory)
    {
        return LibKdCraft.Cost(send, mana, tId, tAmount, iId, iAmount);
    }

    function _up(uint256 slot, uint256 stat, uint256 value, string memory name)
        internal
        pure
        returns (LibKdCraft.Result memory)
    {
        return LibKdCraft.Result(LibKdCraft.RESULT_UPGRADE, 0, 0, slot, stat, value, name, "");
    }
}
