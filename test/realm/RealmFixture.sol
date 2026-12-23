// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCallsFixture} from "../sendrh/RhCallsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibRhAccounts, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {RealmFacet} from "../../contracts/realm/RealmFacet.sol";
import {RealmViewFacet} from "../../contracts/realm/RealmViewFacet.sol";
import {RealmAdminFacet} from "../../contracts/realm/RealmAdminFacet.sol";
import {RealmInit} from "../../contracts/realm/RealmInit.sol";
import "../../contracts/realm/libraries/LibRealm.sol";

/// @dev TEST ONLY. What the realm tests need of rhAccounts and rhPoints: marking a move relayable (the seed's
///      rhSetRelayable) and the game's Send Power kinds as RhPointsInit registers them.
contract RealmTestFacet {
    function realmTestSetRelayable(bytes4 selector, bool on) external {
        LibRhAccounts.s().relayable[selector] = on;
    }

    function realmTestSetUpGame() external {
        LibRhPoints.setUpGame();
    }

    /// @dev A vouched Send ID with no wallet (an email sign-up's).
    function realmTestOpenNoWallet() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }
}

/**
 * @dev Base of the Kingdom Realm tests: the rhCalls fixture (Send IDs alice = 1, bob = 2, carol = 3, an operator,
 *      the test relay) plus the realm module cut in with RealmInit as world.json does, the game's Send Power door,
 *      the relayable moves the seed marks, and a small catalogue in the seed's shape:
 *        items     1 Iron Sword (common, right hand, atk 5), 2 Cutlass (uncommon, right hand, 110,000 SEND, supply 3),
 *                  3 Aegis (legendary, left hand, 1,000,000 SEND, supply 100), 4 Inferno Staff (legendary, right
 *                  hand, crafted only, supply 50), 5 Swift Sandals (uncommon, feet, spd 4)
 *        materials 1 Slime Gel (40 a day), 2 Bat Fang (40 a day)
 *        recipe    1 Inferno Staff from 1 Slime Gel + 1 Bat Fang and 10,000 SEND
 *      Alice's second wallet alice2 is linked to her Send ID; alice and bob hold 5,000,000 ledger SEND each. The
 *      operator's grants name a Send ID and land in its first wallet (alice's), else its realm vault.
 */
abstract contract RealmFixture is RhCallsFixture, IRealmEvents {
    uint256 internal constant WALLET_SEND = 5_000_000 ether;
    uint256 internal constant CUTLASS_PRICE = 110_000 ether;
    uint256 internal constant AEGIS_PRICE = 1_000_000 ether;
    uint256 internal constant STAFF_FEE = 10_000 ether;
    uint16 internal constant SWORD = 1;
    uint16 internal constant CUTLASS = 2;
    uint16 internal constant AEGIS = 3;
    uint16 internal constant STAFF = 4;
    uint16 internal constant SANDALS = 5;
    uint16 internal constant GEL = 1;
    uint16 internal constant FANG = 2;

    RealmFacet internal realm;
    RealmViewFacet internal rview;
    RealmAdminFacet internal radmin;
    RealmTestFacet internal rtest;
    address internal alice2 = makeAddr("alice2");

    function setUpRealm() internal {
        setUpCalls();
        cutIn(address(new RealmTestFacet()), _rtestSelectors(), address(0), "");
        rtest = RealmTestFacet(diamond);
        cutIn(address(new RhPointsGameFacet()), _one(RhPointsGameFacet.rhAwardGame.selector), address(0), "");
        rtest.realmTestSetUpGame();

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new RealmFacet()), ADD, _realmSelectors());
        cuts[1] = IDiamond.FacetCut(address(new RealmViewFacet()), ADD, _realmViewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new RealmAdminFacet()), ADD, _realmAdminSelectors());
        cutIn(cuts, address(new RealmInit()), abi.encodeCall(RealmInit.initRealm, ()));
        realm = RealmFacet(diamond);
        rview = RealmViewFacet(diamond);
        radmin = RealmAdminFacet(diamond);

        bytes4[6] memory relayable = [
            RealmFacet.realmWithdraw.selector,
            RealmFacet.realmJoin.selector,
            RealmFacet.realmEquip.selector,
            RealmFacet.realmClaimPlot.selector,
            RealmFacet.realmRenewPlot.selector,
            RealmFacet.realmLeavePlot.selector
        ];
        for (uint256 i; i < relayable.length; ++i) rtest.realmTestSetRelayable(relayable[i], true);

        radmin.realmAddItem(3, 0, _stats(0, 5, 0, 0, 0), 0, 0, false, "Iron Sword");
        radmin.realmAddItem(3, 1, _stats(0, 7, 0, 0, 1), CUTLASS_PRICE, 3, true, "Cutlass");
        radmin.realmAddItem(4, 3, _stats(30, 0, 10, 3, 0), AEGIS_PRICE, 100, true, "Aegis");
        radmin.realmAddItem(3, 3, _stats(0, 4, 0, 12, 0), 1_000_000 ether, 50, false, "Inferno Staff");
        radmin.realmAddItem(5, 1, _stats(0, 0, 0, 0, 4), 50_000 ether, 5000, true, "Swift Sandals");
        radmin.realmAddMaterial(40, "Slime Gel");
        radmin.realmAddMaterial(40, "Bat Fang");
        uint16[] memory mats = new uint16[](2);
        uint32[] memory amts = new uint32[](2);
        (mats[0], mats[1], amts[0], amts[1]) = (GEL, FANG, 1, 1);
        radmin.realmAddRecipe(STAFF, STAFF_FEE, mats, amts);

        acct.rhCallsTestLink(aliceId, alice2);
        giveSend(alice, WALLET_SEND);
        giveSend(bob, WALLET_SEND);
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    function _stats(int16 hp, int16 atk, int16 def, int16 mag, int16 spd) internal pure returns (int16[5] memory s) {
        s = [hp, atk, def, mag, spd];
    }

    /// @dev The operator relays `data` for Send ID `account`, as the game server's POST /api/rh/relay does.
    function _relay(uint256 account, bytes memory data) internal returns (bytes memory) {
        vm.prank(operator);
        return acct.rhCallsTestRelay(account, data);
    }

    function _join(uint256 account, uint8 cls) internal {
        _relay(account, abi.encodeCall(RealmFacet.realmJoin, (cls, 1, 0, 2, "Hero")));
    }

    function _equip(uint256 account, uint16[7] memory items) internal {
        _relay(account, abi.encodeCall(RealmFacet.realmEquip, (items)));
    }

    function _grant(uint256 account, uint256 gel, uint256 fang, bytes32 batch) internal {
        uint256[] memory mats = new uint256[](2);
        uint256[] memory amts = new uint256[](2);
        (mats[0], mats[1], amts[0], amts[1]) = (GEL, FANG, gel, fang);
        vm.prank(operator);
        realm.realmGrant(account, mats, amts, batch);
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function _realmSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[8] = RealmFacet.realmWithdraw.selector;
        s[0] = RealmFacet.realmJoin.selector;
        s[1] = RealmFacet.realmEquip.selector;
        s[2] = RealmFacet.realmBuy.selector;
        s[3] = RealmFacet.realmCraft.selector;
        s[4] = RealmFacet.realmGrant.selector;
        s[5] = RealmFacet.realmClaimPlot.selector;
        s[6] = RealmFacet.realmRenewPlot.selector;
        s[7] = RealmFacet.realmLeavePlot.selector;
    }

    function _realmViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](20);
        s[19] = RealmViewFacet.realmVaultOf.selector;
        s[0] = RealmViewFacet.realmConfig.selector;
        s[1] = RealmViewFacet.realmItem.selector;
        s[2] = RealmViewFacet.realmItems.selector;
        s[3] = RealmViewFacet.realmMaterial.selector;
        s[4] = RealmViewFacet.realmMaterials.selector;
        s[5] = RealmViewFacet.realmRecipe.selector;
        s[6] = RealmViewFacet.realmRecipes.selector;
        s[7] = RealmViewFacet.realmGearId.selector;
        s[8] = RealmViewFacet.realmMaterialId.selector;
        s[9] = RealmViewFacet.realmHeroOf.selector;
        s[10] = RealmViewFacet.realmLoadoutOf.selector;
        s[11] = RealmViewFacet.realmStatsOf.selector;
        s[12] = RealmViewFacet.realmHeldOf.selector;
        s[13] = RealmViewFacet.realmPlot.selector;
        s[14] = RealmViewFacet.realmPlotOf.selector;
        s[15] = RealmViewFacet.realmGrantedToday.selector;
        s[16] = RealmViewFacet.realmBatchUsed.selector;
        s[17] = RealmViewFacet.realmOwnedOf.selector;
        s[18] = RealmViewFacet.realmMaterialsOf.selector;
    }

    function _realmAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = RealmAdminFacet.realmAddItem.selector;
        s[1] = RealmAdminFacet.realmSetItemSale.selector;
        s[2] = RealmAdminFacet.realmAddMaterial.selector;
        s[3] = RealmAdminFacet.realmSetMaterialCap.selector;
        s[4] = RealmAdminFacet.realmAddRecipe.selector;
        s[5] = RealmAdminFacet.realmSetRecipeActive.selector;
        s[6] = RealmAdminFacet.realmSetConfig.selector;
    }

    function _rtestSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = RealmTestFacet.realmTestSetRelayable.selector;
        s[1] = RealmTestFacet.realmTestSetUpGame.selector;
        s[2] = RealmTestFacet.realmTestOpenNoWallet.selector;
    }
}
