// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {LibKdEquip} from "../../contracts/kingdoms/libraries/LibKdEquip.sol";
import {LibKdPot} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {MockKdHeroFacet} from "../../contracts/mocks/MockKdHeroFacet.sol";
import {EquipFacet} from "../../contracts/kingdoms/EquipFacet.sol";
import {EquipAdminFacet} from "../../contracts/kingdoms/EquipAdminFacet.sol";
import {ShopFacet} from "../../contracts/kingdoms/ShopFacet.sol";
import {CraftFacet} from "../../contracts/kingdoms/CraftFacet.sol";
import {CraftAdminFacet} from "../../contracts/kingdoms/CraftAdminFacet.sol";
import {TreasureFacet} from "../../contracts/kingdoms/TreasureFacet.sol";
import {TreasureDropFacet} from "../../contracts/kingdoms/TreasureDropFacet.sol";
import {ExchangeFacet} from "../../contracts/kingdoms/ExchangeFacet.sol";
import {EquipInit} from "../../contracts/kingdoms/init/EquipInit.sol";
import {ShopInit} from "../../contracts/kingdoms/init/ShopInit.sol";
import {CraftInit} from "../../contracts/kingdoms/init/CraftInit.sol";
import {TreasureInit} from "../../contracts/kingdoms/init/TreasureInit.sol";

/// @dev Stands in for another Kingdoms initialiser (agent KA's) that
///      creates treasure schemas first, with its own spellings.
contract KbForeignTreasureSeed {
    function seedOmniNames() external {
        LibKdTreasure.create(1, "KyberShard", "");
        LibKdTreasure.create(2, "GOrb", "");
        LibKdTreasure.create(4, "Phoenix Feather", "");
    }

    function seedUnknownNames() external {
        LibKdTreasure.create(4, "Phoenix Feather", "");
    }
}

/// @dev Base for agent KB's Kingdoms tests: the Send fixture plus the
///      test-only hero mock, with one `cutX()` per module that adds its
///      facets and runs its initialiser the way lib/world.ts does.
abstract contract KbFixture is SendFixture {
    MockKdHeroFacet internal heroes;
    EquipFacet internal equip;
    EquipAdminFacet internal armoury;
    ShopFacet internal shop;
    CraftFacet internal craft;
    CraftAdminFacet internal recipes;
    TreasureFacet internal treasure;
    TreasureDropFacet internal drops;
    ExchangeFacet internal market;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint256 internal constant SEND = LibLedger.SEND;
    uint256 internal constant ETH = LibLedger.ETH;
    /// @dev The Kingdom's price unit, 1 GOLD = 1,000 SEND (LibKdPot.GOLD);
    ///      the seeded prices are whole numbers of it.
    uint256 internal constant ONE = LibKdPot.GOLD;

    // Default catalogue ids (LibKdEquip.ensureCatalogue, LibKdTreasureSwap.ensureDefaults).
    uint256 internal constant HELMET = 1;
    uint256 internal constant WIZARD_HAT = 2;
    uint256 internal constant ARMOR = 3;
    uint256 internal constant SWORD = 4;
    uint256 internal constant GUITAR = 5;
    uint256 internal constant PANTS = 6;
    uint256 internal constant SHOES = 7;
    uint256 internal constant AMULET = 8;
    uint256 internal constant HEALTH_POTION = 1;
    uint256 internal constant MANA_POTION = 2;
    uint256 internal constant GREATER_HEALTH = 3;
    uint256 internal constant GREATER_MANA = 4;
    uint256 internal constant KYBER = 1;
    uint256 internal constant ORB = 2;
    uint256 internal constant SCALE = 3;

    function setUpKb() internal {
        setUpSend();
        cutIn(address(new MockKdHeroFacet()), heroSelectors(), address(0), "");
        heroes = MockKdHeroFacet(diamond);
        equip = EquipFacet(diamond);
        armoury = EquipAdminFacet(diamond);
        shop = ShopFacet(diamond);
        craft = CraftFacet(diamond);
        recipes = CraftAdminFacet(diamond);
        treasure = TreasureFacet(diamond);
        drops = TreasureDropFacet(diamond);
        market = ExchangeFacet(diamond);
    }

    // ------------------------------------------------------------------
    // module cuts
    // ------------------------------------------------------------------

    function cutTreasure() internal {
        cutIn(
            address(new TreasureFacet()),
            treasureSelectors(),
            address(new TreasureInit()),
            abi.encodeCall(TreasureInit.initTreasure, ())
        );
    }

    function cutEquip() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new EquipFacet()), ADD, equipSelectors());
        cuts[1] = IDiamond.FacetCut(address(new EquipAdminFacet()), ADD, equipAdminSelectors());
        cutIn(cuts, address(new EquipInit()), abi.encodeCall(EquipInit.initEquip, ()));
    }

    function cutShop() internal {
        cutIn(address(new ShopFacet()), shopSelectors(), address(new ShopInit()), abi.encodeCall(ShopInit.initShop, ()));
    }

    function cutCraft() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new CraftFacet()), ADD, craftSelectors());
        cuts[1] = IDiamond.FacetCut(address(new CraftAdminFacet()), ADD, craftAdminSelectors());
        cutIn(cuts, address(new CraftInit()), abi.encodeCall(CraftInit.initCraft, ()));
    }

    function cutTreasureDrop() internal {
        cutIn(address(new TreasureDropFacet()), treasureDropSelectors(), address(0), "");
    }

    function cutExchange() internal {
        cutIn(address(new ExchangeFacet()), exchangeSelectors(), address(0), "");
    }

    /// @dev Every KB module, in world.json order.
    function cutAll() internal {
        cutTreasure();
        cutEquip();
        cutShop();
        cutCraft();
        cutTreasureDrop();
        cutExchange();
    }

    // ------------------------------------------------------------------
    // heroes, gear, items
    // ------------------------------------------------------------------

    /// @dev An Omni-Kingdoms level-1 warrior (PlayerFacet.sol:95-115) held by `to`.
    function makeHero(address to, uint256 heroId) internal {
        mintTo(to, LibKdHero.ledgerId(heroId), 1);
        heroes.mockKdHeroSet(heroId, warrior());
    }

    function warrior() internal pure returns (LibKdHero.Hero memory h) {
        h.level = 1;
        h.strength = 11;
        h.health = 12;
        h.currentHealth = 12;
        h.magic = 10;
        h.mana = 10;
        h.maxMana = 10;
        h.agility = 10;
        h.luck = 1;
        h.wisdom = 1;
        h.haki = 1;
        h.perception = 1;
        h.defense = 11;
        h.name = "Hero";
        h.male = true;
    }

    function hero(uint256 heroId) internal view returns (LibKdHero.Hero memory) {
        return heroes.mockKdHeroGet(heroId);
    }

    function setHero(uint256 heroId, LibKdHero.Hero memory h) internal {
        heroes.mockKdHeroSet(heroId, h);
    }

    /// @dev Gives `who` exactly the SEND for `quantity` of offer `offerId`
    ///      and buys them as `who`. Returns the newest gear id (gear offers).
    function buy(address who, uint256 offerId, uint256 quantity) internal returns (uint256 newest) {
        giveSend(who, shop.shopOffer(offerId).offer.price * quantity);
        vm.prank(who);
        shop.shopBuy(offerId, quantity, type(uint256).max);
        newest = equip.equipCount();
    }

    /// @dev One piece of a default gear schema (its default offer has the same id).
    function buyGear(address who, uint256 schemaId) internal returns (uint256) {
        return buy(who, schemaId, 1);
    }

    function putOn(address who, uint256 heroId, uint256 gear) internal {
        vm.prank(who);
        equip.equipPutOn(heroId, gear);
    }

    function takeOff(address who, uint256 heroId, uint256 gear) internal {
        vm.prank(who);
        equip.equipTakeOff(heroId, gear);
    }

    function gearId(uint256 id) internal pure returns (uint256) {
        return LibKdEquip.gearLedgerId(id);
    }

    function itemId(uint256 id) internal pure returns (uint256) {
        return LibKdEquip.itemLedgerId(id);
    }

    function treasureId(uint256 id) internal pure returns (uint256) {
        return LibKdTreasure.ledgerId(id);
    }

    function holderOf(uint256 ledgerId) internal view returns (address) {
        return ledger.ledgerOwnerOf(ledgerId);
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function heroSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = MockKdHeroFacet.mockKdHeroSet.selector;
        s[1] = MockKdHeroFacet.mockKdHeroSetStatus.selector;
        s[2] = MockKdHeroFacet.mockKdHeroGet.selector;
    }

    function equipSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = EquipFacet.equipPutOn.selector;
        s[1] = EquipFacet.equipTakeOff.selector;
        s[2] = EquipFacet.equipCount.selector;
        s[3] = EquipFacet.equipAt.selector;
        s[4] = EquipFacet.equipGear.selector;
        s[5] = EquipFacet.equipGearOn.selector;
        s[6] = EquipFacet.equipGearOf.selector;
        s[7] = EquipFacet.equipEscrow.selector;
    }

    function equipAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[0] = EquipAdminFacet.equipCreateSchema.selector;
        s[1] = EquipAdminFacet.equipUpdateSchema.selector;
        s[2] = EquipAdminFacet.equipCreateItem.selector;
        s[3] = EquipAdminFacet.equipSchemaCount.selector;
        s[4] = EquipAdminFacet.equipSchemaAt.selector;
        s[5] = EquipAdminFacet.equipSchema.selector;
        s[6] = EquipAdminFacet.equipSchemas.selector;
        s[7] = EquipAdminFacet.equipItemCount.selector;
        s[8] = EquipAdminFacet.equipItemAt.selector;
        s[9] = EquipAdminFacet.equipItem.selector;
        s[10] = EquipAdminFacet.equipItems.selector;
        s[11] = EquipAdminFacet.equipItemBalancesOf.selector;
    }

    function shopSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[0] = ShopFacet.shopCreateOffer.selector;
        s[1] = ShopFacet.shopUpdateOffer.selector;
        s[2] = ShopFacet.shopBuy.selector;
        s[3] = ShopFacet.shopUsePotion.selector;
        s[4] = ShopFacet.shopCount.selector;
        s[5] = ShopFacet.shopAt.selector;
        s[6] = ShopFacet.shopOffer.selector;
        s[7] = ShopFacet.shopOffers.selector;
        s[8] = ShopFacet.shopQuote.selector;
        s[9] = ShopFacet.shopPotionPreview.selector;
        s[10] = ShopFacet.shopStats.selector;
        s[11] = ShopFacet.shopPotBalance.selector;
    }

    function craftSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = CraftFacet.craftMake.selector;
        s[1] = CraftFacet.craftCount.selector;
        s[2] = CraftFacet.craftAt.selector;
        s[3] = CraftFacet.craftRecipe.selector;
        s[4] = CraftFacet.craftRecipes.selector;
        s[5] = CraftFacet.craftTotal.selector;
        s[6] = CraftFacet.craftPreview.selector;
        s[7] = CraftFacet.craftCheck.selector;
    }

    function craftAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = CraftAdminFacet.craftCreate.selector;
        s[1] = CraftAdminFacet.craftSetActive.selector;
    }

    function treasureSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[0] = TreasureFacet.treasureCreateSchema.selector;
        s[1] = TreasureFacet.treasureMint.selector;
        s[2] = TreasureFacet.treasureCreateSwap.selector;
        s[3] = TreasureFacet.treasureSetSwapActive.selector;
        s[4] = TreasureFacet.treasureSwap.selector;
        s[5] = TreasureFacet.treasureCount.selector;
        s[6] = TreasureFacet.treasureAt.selector;
        s[7] = TreasureFacet.treasureSchema.selector;
        s[8] = TreasureFacet.treasureSchemas.selector;
        s[9] = TreasureFacet.treasureFind.selector;
        s[10] = TreasureFacet.treasureBalancesOf.selector;
        s[11] = TreasureFacet.treasureSwapCount.selector;
        s[12] = TreasureFacet.treasureSwapAt.selector;
        s[13] = TreasureFacet.treasureSwaps.selector;
    }

    function treasureDropSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](14);
        s[0] = TreasureDropFacet.treasureDropCreateMerkle.selector;
        s[1] = TreasureDropFacet.treasureDropCreateList.selector;
        s[2] = TreasureDropFacet.treasureDropAddToList.selector;
        s[3] = TreasureDropFacet.treasureDropSetActive.selector;
        s[4] = TreasureDropFacet.treasureDropClaim.selector;
        s[5] = TreasureDropFacet.treasureDropCount.selector;
        s[6] = TreasureDropFacet.treasureDropAt.selector;
        s[7] = TreasureDropFacet.treasureDropGet.selector;
        s[8] = TreasureDropFacet.treasureDropAll.selector;
        s[9] = TreasureDropFacet.treasureDropHasClaimed.selector;
        s[10] = TreasureDropFacet.treasureDropIsListed.selector;
        s[11] = TreasureDropFacet.treasureDropLeaf.selector;
        s[12] = TreasureDropFacet.treasureDropCanClaim.selector;
        s[13] = TreasureDropFacet.treasureDropStatusOf.selector;
    }

    function exchangeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](12);
        s[0] = ExchangeFacet.exchangeListHero.selector;
        s[1] = ExchangeFacet.exchangeBuyHero.selector;
        s[2] = ExchangeFacet.exchangeDelistHero.selector;
        s[3] = ExchangeFacet.exchangeCount.selector;
        s[4] = ExchangeFacet.exchangeAt.selector;
        s[5] = ExchangeFacet.exchangeListing.selector;
        s[6] = ExchangeFacet.exchangeListingOfHero.selector;
        s[7] = ExchangeFacet.exchangeListings.selector;
        s[8] = ExchangeFacet.exchangeListingsOf.selector;
        s[9] = ExchangeFacet.exchangeQuoteHero.selector;
        s[10] = ExchangeFacet.exchangeMarketStats.selector;
        s[11] = ExchangeFacet.exchangeEscrow.selector;
    }
}
