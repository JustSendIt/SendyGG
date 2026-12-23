// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture} from "./KaFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibKdEquip} from "../../contracts/kingdoms/libraries/LibKdEquip.sol";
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

/// @dev Every Kingdoms module, the real HeroFacet included, cut in
///      the order of lib/world.json (KA's fixture plus KB's modules).
abstract contract KdWorldFixture is KaFixture {
    EquipFacet internal equip;
    EquipAdminFacet internal armoury;
    ShopFacet internal shop;
    CraftFacet internal craft;
    CraftAdminFacet internal recipes;
    TreasureFacet internal treasure;
    TreasureDropFacet internal drops;
    ExchangeFacet internal market;

    function setUpWorld() internal {
        setUpKa();
        cutHeroDrop();
        cutTrain();
        cutQuest();
        cutMonster();
        cutArena();
        cutIn(address(new TreasureFacet()), kb_treasureSelectors(), address(new TreasureInit()), abi.encodeCall(TreasureInit.initTreasure, ()));
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new EquipFacet()), ADD, kb_equipSelectors());
        cuts[1] = IDiamond.FacetCut(address(new EquipAdminFacet()), ADD, kb_equipAdminSelectors());
        cutIn(cuts, address(new EquipInit()), abi.encodeCall(EquipInit.initEquip, ()));
        cutIn(address(new ShopFacet()), kb_shopSelectors(), address(new ShopInit()), abi.encodeCall(ShopInit.initShop, ()));
        cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new CraftFacet()), ADD, kb_craftSelectors());
        cuts[1] = IDiamond.FacetCut(address(new CraftAdminFacet()), ADD, kb_craftAdminSelectors());
        cutIn(cuts, address(new CraftInit()), abi.encodeCall(CraftInit.initCraft, ()));
        cutIn(address(new TreasureDropFacet()), kb_treasureDropSelectors(), address(0), "");
        cutIn(address(new ExchangeFacet()), kb_exchangeSelectors(), address(0), "");
        equip = EquipFacet(diamond);
        armoury = EquipAdminFacet(diamond);
        shop = ShopFacet(diamond);
        craft = CraftFacet(diamond);
        recipes = CraftAdminFacet(diamond);
        treasure = TreasureFacet(diamond);
        drops = TreasureDropFacet(diamond);
        market = ExchangeFacet(diamond);
    }

    /// @dev Mints a hero of `heroClass` to `to`, paid by `payer`.
    function mintHeroTo(address payer, address to, string memory name, uint256 heroClass) internal returns (uint256 id) {
        vm.deal(payer, payer.balance + PRICE);
        vm.prank(payer);
        id = hero.heroMint{value: PRICE}(name, true, heroClass, to);
    }

    function gearLid(uint256 id) internal pure returns (uint256) {
        return LibKdEquip.gearLedgerId(id);
    }

    function kb_equipSelectors() internal pure returns (bytes4[] memory s) {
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

    function kb_equipAdminSelectors() internal pure returns (bytes4[] memory s) {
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

    function kb_shopSelectors() internal pure returns (bytes4[] memory s) {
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

    function kb_craftSelectors() internal pure returns (bytes4[] memory s) {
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

    function kb_craftAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = CraftAdminFacet.craftCreate.selector;
        s[1] = CraftAdminFacet.craftSetActive.selector;
    }

    function kb_treasureSelectors() internal pure returns (bytes4[] memory s) {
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

    function kb_treasureDropSelectors() internal pure returns (bytes4[] memory s) {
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

    function kb_exchangeSelectors() internal pure returns (bytes4[] memory s) {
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
