// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RealmFixture} from "./RealmFixture.sol";
import {RealmFacet} from "../../contracts/realm/RealmFacet.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibRhAccounts, RhNoAccount, RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {RealmInit} from "../../contracts/realm/RealmInit.sol";
import "../../contracts/realm/libraries/LibRealm.sol";

/// @dev The Kingdom Realm's on-chain half (contracts/realm/REALM.md): heroes, dressing, the shop, crafting, the
///      operator's capped grants and the plot leases.
contract RealmTest is RealmFixture {
    function setUp() public {
        setUpRealm();
    }

    function _empty() internal pure returns (uint16[7] memory w) {}

    // ------------------------------------------------------------------
    // set-up and the catalogue
    // ------------------------------------------------------------------

    function test_InitSetsSixPlotsOnWeekLeases() public view {
        (uint32 plots, uint32 lease, uint256 items, uint256 materials, uint256 recipes,,,) = rview.realmConfig();
        assertEq(plots, 6);
        assertEq(lease, 7 days);
        assertEq(items, 5);
        assertEq(materials, 2);
        assertEq(recipes, 1);
    }

    function test_InitRunsOnce() public {
        RealmInit init = new RealmInit();
        vm.expectRevert(RealmAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(RealmInit.initRealm, ()));
    }

    function test_CommonIsFreeAndNeverOnTheLedger() public view {
        RealmItemView memory sword = rview.realmItem(SWORD);
        assertEq(sword.ledgerId, 0);
        assertEq(sword.price, 0);
        assertEq(rview.realmHeldOf(aliceId, SWORD), type(uint256).max);
        RealmItemView memory cutlass = rview.realmItem(CUTLASS);
        assertEq(cutlass.ledgerId, LibLedger.makeId(LibLedger.KIND_ITEM, LibRealm.REALM_BASE | CUTLASS));
        assertEq(rview.realmGearId(CUTLASS), cutlass.ledgerId);
        assertEq(rview.realmMaterialId(GEL), LibLedger.makeId(LibLedger.KIND_ITEM, LibRealm.REALM_BASE | LibRealm.MATERIAL_BIT | GEL));
    }

    function test_AdminRulesForTheCatalogue() public {
        // a common can't be priced, supplied or sold; anything else needs a supply
        vm.expectRevert(RealmBadConfig.selector);
        radmin.realmAddItem(0, 0, _stats(0, 1, 0, 0, 0), 1, 0, false, "Cap");
        vm.expectRevert(RealmBadConfig.selector);
        radmin.realmAddItem(0, 1, _stats(0, 1, 0, 0, 0), 1, 0, true, "Cap");
        vm.expectRevert(abi.encodeWithSelector(RealmBadSlot.selector, 7));
        radmin.realmAddItem(7, 1, _stats(0, 1, 0, 0, 0), 1, 1, true, "Cap");
        vm.expectRevert(abi.encodeWithSelector(RealmBadStat.selector, int256(101)));
        radmin.realmAddItem(0, 1, _stats(0, 101, 0, 0, 0), 1, 1, true, "Cap");
        // a recipe for a common, with no lines or a repeated material is refused
        uint16[] memory mats = new uint16[](2);
        uint32[] memory amts = new uint32[](2);
        (mats[0], mats[1], amts[0], amts[1]) = (GEL, GEL, 1, 1);
        vm.expectRevert(RealmBadRecipe.selector);
        radmin.realmAddRecipe(CUTLASS, 0, mats, amts);
        vm.expectRevert(RealmBadRecipe.selector);
        radmin.realmAddRecipe(SWORD, 0, new uint16[](0), new uint32[](0));
        // only the owner
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        radmin.realmAddMaterial(1, "Ooze");
        vm.expectRevert(RealmBadConfig.selector);
        radmin.realmSetItemSale(SWORD, 1, true);
        radmin.realmSetItemSale(CUTLASS, 1 ether, false);
        assertFalse(rview.realmItem(CUTLASS).forSale);
        vm.expectRevert(RealmBadConfig.selector);
        radmin.realmSetConfig(0, 7 days);
        vm.expectRevert(RealmBadConfig.selector);
        radmin.realmSetConfig(6, 1 hours);
    }

    // ------------------------------------------------------------------
    // heroes
    // ------------------------------------------------------------------

    function test_JoinThroughTheRelayMakesOneHeroAndEarnsOnce() public {
        uint256 before = acct.rhCallsTestPoints(aliceId);
        vm.expectEmit(true, false, false, true, diamond);
        emit RealmJoined(aliceId, 1, 1, 0, 2, "Hero", true);
        _join(aliceId, 1);
        RealmHeroView memory h = rview.realmHeroOf(aliceId);
        assertTrue(h.joined);
        assertEq(h.cls, 1);
        assertEq(h.name, "Hero");
        uint256 earned = acct.rhCallsTestPoints(aliceId) - before;
        assertGt(earned, 0, "join earns Send Power");
        // a restyle changes the look and earns nothing more
        _relay(aliceId, abi.encodeCall(RealmFacet.realmJoin, (3, 4, 2, 5, "Rogue Alice")));
        h = rview.realmHeroOf(aliceId);
        assertEq(h.cls, 3);
        assertEq(h.hairStyle, 2);
        assertEq(acct.rhCallsTestPoints(aliceId) - before, earned);
        (,,,,, uint256 heroes,,) = rview.realmConfig();
        assertEq(heroes, 1);
    }

    function test_JoinRefusesBadClassLookAndName() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(RealmBadClass.selector, 4));
        realm.realmJoin(4, 0, 0, 0, "A");
        vm.expectRevert(abi.encodeWithSelector(RealmBadLook.selector, 5, 0, 0));
        realm.realmJoin(0, 5, 0, 0, "A");
        vm.expectRevert(abi.encodeWithSelector(RealmBadLook.selector, 0, 3, 0));
        realm.realmJoin(0, 0, 3, 0, "A");
        vm.expectRevert(RealmBadName.selector);
        realm.realmJoin(0, 0, 0, 0, "");
        vm.expectRevert(RealmBadName.selector);
        realm.realmJoin(0, 0, 0, 0, "Seventeen letters");
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        realm.realmJoin(0, 0, 0, 0, "A");
    }

    // ------------------------------------------------------------------
    // dressing and stats
    // ------------------------------------------------------------------

    function test_CommonsAreWornFreelyAndStatsAddUp() public {
        _join(aliceId, 0); // knight: 120 hp, 10 atk, 10 def, 2 mag, 4 spd
        uint16[7] memory w;
        w[3] = SWORD;
        w[4] = SWORD; // a pair of commons, one in each hand
        _equip(aliceId, w);
        uint256[5] memory st = rview.realmStatsOf(aliceId);
        assertEq(st[0], 120);
        assertEq(st[1], 20);
        assertEq(st[2], 10);
    }

    function test_GearMustBeHeldAcrossTheSendIDsWallets() public {
        _join(aliceId, 0);
        uint16[7] memory w;
        w[3] = CUTLASS;
        vm.expectRevert(abi.encodeWithSelector(RealmNotHeld.selector, CUTLASS, 1, 0));
        _equip(aliceId, w);
        // a copy in her second wallet counts
        uint256 cutlassId = rview.realmGearId(CUTLASS);
        vm.prank(bob);
        realm.realmBuy(CUTLASS, 1, CUTLASS_PRICE);
        vm.prank(bob);
        ledger.transfer(alice2, cutlassId, 1);
        _equip(aliceId, w);
        assertEq(rview.realmLoadoutOf(aliceId)[3], CUTLASS);
        uint256[] memory owned = rview.realmOwnedOf(aliceId);
        assertEq(owned[CUTLASS - 1], 1);
        assertEq(owned[SWORD - 1], 0, "a common reads 0: free, never held");
        assertEq(rview.realmStatsOf(aliceId)[1], 17);
        // a pair needs two copies
        w[4] = CUTLASS;
        vm.expectRevert(abi.encodeWithSelector(RealmNotHeld.selector, CUTLASS, 2, 1));
        _equip(aliceId, w);
        // a piece that leaves stops counting at once
        vm.prank(alice2);
        ledger.transfer(bob, cutlassId, 1);
        assertEq(rview.realmLoadoutOf(aliceId)[3], 0);
        assertEq(rview.realmStatsOf(aliceId)[1], 10);
    }

    function test_EquipChecksSlotsAndNeedsAHero() public {
        uint16[7] memory w;
        w[0] = SWORD; // a sword is no hat
        vm.expectRevert(abi.encodeWithSelector(RealmNoHero.selector, aliceId));
        _equip(aliceId, w);
        _join(aliceId, 0);
        vm.expectRevert(abi.encodeWithSelector(RealmItemDoesNotFit.selector, SWORD, 0));
        _equip(aliceId, w);
        w[0] = 0;
        w[5] = 99;
        vm.expectRevert(abi.encodeWithSelector(RealmNoItem.selector, 99));
        _equip(aliceId, w);
        vm.expectRevert(abi.encodeWithSelector(RealmNoHero.selector, bobId));
        rview.realmStatsOf(bobId);
    }

    // ------------------------------------------------------------------
    // the shop and the forge
    // ------------------------------------------------------------------

    function test_BuyPaysTheTreasuryWithinSupply() public {
        address treasury = makeAddr("treasury");
        admin.adminSetTreasury(treasury);
        vm.prank(alice);
        uint256 paid = realm.realmBuy(CUTLASS, 2, CUTLASS_PRICE);
        assertEq(paid, 2 * CUTLASS_PRICE);
        assertEq(bal(treasury, LibLedger.SEND), 2 * CUTLASS_PRICE);
        assertEq(bal(alice, rview.realmGearId(CUTLASS)), 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RealmSoldOut.selector, CUTLASS, 1));
        realm.realmBuy(CUTLASS, 2, CUTLASS_PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RealmPriceAbove.selector, AEGIS, AEGIS_PRICE, 1));
        realm.realmBuy(AEGIS, 1, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RealmNotForSale.selector, STAFF));
        realm.realmBuy(STAFF, 1, type(uint256).max);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(RealmBadAmount.selector, 0, 100));
        realm.realmBuy(AEGIS, 0, AEGIS_PRICE);
    }

    function test_BuyIsTheWalletsOwnNeverRelayed() public {
        rtest.realmTestSetRelayable(RealmFacet.realmBuy.selector, true); // even if someone marked it
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        _relay(aliceId, abi.encodeCall(RealmFacet.realmBuy, (CUTLASS, 1, CUTLASS_PRICE)));
    }

    function test_CraftBurnsMaterialsAndPaysTheFee() public {
        _grant(aliceId, 1, 1, "drops-1");
        vm.prank(alice);
        uint256 made = realm.realmCraft(1, STAFF_FEE);
        assertEq(made, STAFF);
        assertEq(bal(alice, rview.realmGearId(STAFF)), 1);
        assertEq(bal(alice, rview.realmMaterialId(GEL)), 0);
        assertEq(bal(alice, LibLedger.SEND), WALLET_SEND - STAFF_FEE);
        // without the materials, over the fee, or switched off: refused
        vm.prank(alice);
        vm.expectRevert();
        realm.realmCraft(1, STAFF_FEE);
        _grant(aliceId, 1, 1, "drops-2");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RealmFeeAbove.selector, 1, STAFF_FEE, 1));
        realm.realmCraft(1, 1);
        radmin.realmSetRecipeActive(1, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RealmRecipeOff.selector, 1));
        realm.realmCraft(1, STAFF_FEE);
    }

    // ------------------------------------------------------------------
    // the operator's grants
    // ------------------------------------------------------------------

    function test_GrantIsTheOperatorsAndCappedPerDay() public {
        uint256[] memory mats = new uint256[](1);
        uint256[] memory amts = new uint256[](1);
        (mats[0], amts[0]) = (GEL, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        realm.realmGrant(aliceId, mats, amts, "x");

        _grant(aliceId, 30, 1, "a");
        (uint256 got, uint256 left) = rview.realmGrantedToday(aliceId, GEL);
        assertEq(got, 30);
        assertEq(left, 10);
        assertEq(bal(alice, rview.realmMaterialId(GEL)), 30, "to the Send ID's first wallet");
        // over today's cap is refused whole, never trimmed
        vm.expectRevert(RealmBadGrant.selector);
        _grant(aliceId, 11, 1, "b");
        // the same batch twice is refused
        vm.expectRevert(abi.encodeWithSelector(RealmBatchUsed.selector, bytes32("a")));
        _grant(aliceId, 1, 1, "a");
        // a Send ID that doesn't exist gets nothing
        vm.expectRevert(abi.encodeWithSelector(RealmNoAccount.selector, 999));
        _grant(999, 1, 1, "c");
        // a new UTC day opens the cap again; her second wallet's copies count with her first's
        vm.warp(block.timestamp + 1 days);
        _grant(aliceId, 40, 1, "d");
        uint256 gelId = rview.realmMaterialId(GEL);
        vm.prank(alice);
        ledger.transfer(alice2, gelId, 20);
        uint256[] memory held = rview.realmMaterialsOf(aliceId);
        assertEq(held[GEL - 1], 70);
        assertEq(held[FANG - 1], 2);
        assertGt(acct.rhCallsTestPoints(aliceId), 0, "loot earns Send Power");
    }

    function test_AWalletlessSendIDsLootWaitsInItsVault() public {
        uint256 eve = rtest.realmTestOpenNoWallet();
        (address vault, address delivery) = rview.realmVaultOf(eve);
        assertEq(delivery, vault);
        _grant(eve, 2, 1, "eve-1");
        assertEq(bal(vault, rview.realmMaterialId(GEL)), 2);
        assertEq(rview.realmMaterialsOf(eve)[GEL - 1], 2);
        // once she links a wallet, she withdraws it (relayed); only to a wallet of her own
        address eveWallet = makeAddr("eveWallet");
        acct.rhCallsTestLink(eve, eveWallet);
        vm.expectRevert(abi.encodeWithSelector(RealmNotYourWallet.selector, bob, eve));
        _relay(eve, abi.encodeCall(RealmFacet.realmWithdraw, (GEL, 1, bob)));
        _relay(eve, abi.encodeCall(RealmFacet.realmWithdraw, (GEL, 1, eveWallet)));
        assertEq(bal(eveWallet, rview.realmMaterialId(GEL)), 1);
        // crafting takes the vault's first, then the wallet's
        giveSend(eveWallet, STAFF_FEE);
        vm.prank(eveWallet);
        realm.realmCraft(1, STAFF_FEE);
        assertEq(bal(vault, rview.realmMaterialId(GEL)), 0);
        assertEq(bal(vault, rview.realmMaterialId(FANG)), 0);
        assertEq(bal(eveWallet, rview.realmMaterialId(GEL)), 1, "the vault's gel went first");
        assertEq(bal(eveWallet, rview.realmGearId(STAFF)), 1);
    }

    // ------------------------------------------------------------------
    // plots
    // ------------------------------------------------------------------

    function test_PlotLeaseClaimRenewLeave() public {
        _join(aliceId, 2);
        _join(bobId, 3);
        _relay(aliceId, abi.encodeCall(RealmFacet.realmClaimPlot, (3)));
        (uint256 plot, uint64 until) = rview.realmPlotOf(aliceId);
        assertEq(plot, 3);
        assertEq(until, block.timestamp + 7 days);
        // one plot a Send ID, and a live lease is nobody else's
        vm.expectRevert(abi.encodeWithSelector(RealmHasPlot.selector, aliceId, 3));
        _relay(aliceId, abi.encodeCall(RealmFacet.realmClaimPlot, (4)));
        vm.expectRevert(abi.encodeWithSelector(RealmPlotTaken.selector, 3, aliceId, until));
        _relay(bobId, abi.encodeCall(RealmFacet.realmClaimPlot, (3)));
        vm.expectRevert(abi.encodeWithSelector(RealmBadPlot.selector, 7));
        _relay(bobId, abi.encodeCall(RealmFacet.realmClaimPlot, (7)));
        // renewing opens in the last two days
        vm.expectRevert(abi.encodeWithSelector(RealmRenewTooEarly.selector, uint256(until) - 2 days));
        _relay(aliceId, abi.encodeCall(RealmFacet.realmRenewPlot, ()));
        vm.warp(until - 1 days);
        _relay(aliceId, abi.encodeCall(RealmFacet.realmRenewPlot, ()));
        (, uint64 until2) = rview.realmPlotOf(aliceId);
        assertEq(until2, block.timestamp + 7 days);
        // an ended lease is anyone's
        vm.warp(until2 + 1);
        (plot,) = rview.realmPlotOf(aliceId);
        assertEq(plot, 0);
        _relay(bobId, abi.encodeCall(RealmFacet.realmClaimPlot, (3)));
        (uint256 holder,, bool live) = rview.realmPlot(3);
        assertEq(holder, bobId);
        assertTrue(live);
        vm.expectRevert(abi.encodeWithSelector(RealmNoPlot.selector, aliceId));
        _relay(aliceId, abi.encodeCall(RealmFacet.realmLeavePlot, ()));
        // alice moves to another plot; bob leaves his
        _relay(aliceId, abi.encodeCall(RealmFacet.realmClaimPlot, (1)));
        _relay(bobId, abi.encodeCall(RealmFacet.realmLeavePlot, ()));
        (holder,, live) = rview.realmPlot(3);
        assertEq(holder, 0);
        assertFalse(live);
    }

    function test_PlotNeedsAHero() public {
        vm.expectRevert(abi.encodeWithSelector(RealmNoHero.selector, aliceId));
        _relay(aliceId, abi.encodeCall(RealmFacet.realmClaimPlot, (1)));
    }

    // ------------------------------------------------------------------
    // the pause
    // ------------------------------------------------------------------

    function test_PauseStopsPlayButNotLeaving() public {
        _join(aliceId, 0);
        _relay(aliceId, abi.encodeCall(RealmFacet.realmClaimPlot, (2)));
        admin.adminSetPaused(LibRealm.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRealm.MODULE));
        _join(aliceId, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibRealm.MODULE));
        realm.realmBuy(CUTLASS, 1, CUTLASS_PRICE);
        _relay(aliceId, abi.encodeCall(RealmFacet.realmLeavePlot, ()));
        (uint256 plot,) = rview.realmPlotOf(aliceId);
        assertEq(plot, 0);
    }
}
