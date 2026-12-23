// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhCallsFixture} from "../sendrh/RhCallsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibSendPower} from "../../contracts/libraries/LibSendPower.sol";
import {LibRhAccounts, RH_KIND_VOUCHED, RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {CitadelFacet} from "../../contracts/citadel/CitadelFacet.sol";
import {CitadelViewFacet} from "../../contracts/citadel/CitadelViewFacet.sol";
import {CitadelAdminFacet} from "../../contracts/citadel/CitadelAdminFacet.sol";
import {CitadelInit} from "../../contracts/citadel/CitadelInit.sol";
import "../../contracts/citadel/libraries/LibCitadel.sol";

/// @dev TEST ONLY. What the citadel tests need of rhAccounts and rhPoints: marking a move relayable (the seed's
///      rhSetRelayable), the game's Send Power kinds as RhPointsInit registers them, and a Send ID with no wallet.
contract CitadelTestFacet {
    function citadelTestSetRelayable(bytes4 selector, bool on) external {
        LibRhAccounts.s().relayable[selector] = on;
    }

    function citadelTestSetUpGame() external {
        LibRhPoints.setUpGame();
    }

    function citadelTestOpenNoWallet() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }
}

/**
 * @dev The Sendlands' on-chain half (contracts/citadel/CITADEL.md): the rhCalls fixture (Send IDs alice, bob, carol,
 *      an operator, the test relay) plus the citadel module cut in with CitadelInit as world.json does, the game's
 *      Send Power door, the seed's relayable moves and a small catalogue in the seed's shape:
 *        types  1 Spark Hash Crystal (hashing, value 5, 400 a day), 2 Glow Hash Crystal (hashing tier 2, level 10,
 *               value 20), 3 Spark Blade (attack gear, rhand, atk 11, value 45, 8 a day), 4 Citadel Writ (bound key,
 *               value 1, 1 a day), 5 Nova Blade (attack gear tier 6, level 50, value 1,000, 8 a day)
 *        shops  1 open, stocks the two blades; 2 closed, stocks the crystal
 *        quests 1 (1 point), 2 (2 points), 60 daily (0 points)
 *      Alice's second wallet alice2 is linked to her Send ID.
 */
contract CitadelTest is RhCallsFixture, ICitadelEvents {
    uint16 internal constant CRYSTAL = 1;
    uint16 internal constant GLOW = 2;
    uint16 internal constant BLADE = 3;
    uint16 internal constant WRIT = 4;
    uint16 internal constant NOVA = 5;
    uint8 internal constant ATTACK = 0;
    uint8 internal constant HASHING = 4;
    uint8 internal constant TRADING = 8;

    CitadelFacet internal cit;
    CitadelViewFacet internal cview;
    CitadelAdminFacet internal cadmin;
    CitadelTestFacet internal ctest;
    address internal alice2 = makeAddr("alice2");
    uint256 internal batchN;

    function setUp() public {
        setUpCalls();
        cutIn(address(new CitadelTestFacet()), _ctestSelectors(), address(0), "");
        ctest = CitadelTestFacet(diamond);
        cutIn(address(new RhPointsGameFacet()), _one(RhPointsGameFacet.rhAwardGame.selector), address(0), "");
        ctest.citadelTestSetUpGame();

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new CitadelFacet()), ADD, _citadelSelectors());
        cuts[1] = IDiamond.FacetCut(address(new CitadelViewFacet()), ADD, _viewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new CitadelAdminFacet()), ADD, _adminSelectors());
        cutIn(cuts, address(new CitadelInit()), abi.encodeCall(CitadelInit.initCitadel, ()));
        cit = CitadelFacet(diamond);
        cview = CitadelViewFacet(diamond);
        cadmin = CitadelAdminFacet(diamond);

        ctest.citadelTestSetRelayable(CitadelFacet.citadelDeposit.selector, true);
        ctest.citadelTestSetRelayable(CitadelFacet.citadelWithdraw.selector, true);
        ctest.citadelTestSetRelayable(CitadelFacet.citadelBarter.selector, true);

        CitadelType[] memory ts = new CitadelType[](5);
        ts[0] = _type(HASHING, 1, 1, 0, 0, false, 0, 5, 400, "Spark Hash Crystal");
        ts[1] = _type(HASHING, 2, 10, 0, 0, false, 0, 20, 300, "Glow Hash Crystal");
        ts[2] = _type(ATTACK, 1, 1, 2, 1, false, 11, 45, 8, "Spark Blade");
        ts[3] = _type(12, 1, 1, 5, 0, true, 0, 1, 1, "Citadel Writ");
        ts[4] = _type(ATTACK, 6, 50, 2, 1, false, 66, 1000, 8, "Nova Blade");
        assertEq(cadmin.citadelAddTypes(ts), 1);
        cadmin.citadelSetShop(1, true, _ids(BLADE, NOVA));
        cadmin.citadelSetShop(2, false, _ids(CRYSTAL));
        uint16[] memory qs = new uint16[](3);
        uint16[] memory pts = new uint16[](3);
        bool[] memory daily = new bool[](3);
        (qs[0], qs[1], qs[2], pts[0], pts[1], daily[2]) = (1, 2, 60, 1, 2, true);
        cadmin.citadelSetQuests(qs, pts, daily);

        acct.rhCallsTestLink(aliceId, alice2);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function _type(uint8 skill, uint8 tier, uint8 level, uint8 kind, uint8 slot, bool bound, int16 atk, uint64 value, uint32 cap, string memory name)
        internal
        pure
        returns (CitadelType memory)
    {
        return CitadelType(skill, tier, level, kind, slot, bound, atk, 0, 0, 0, 0, value, cap, name);
    }

    function _ids(uint16 a) internal pure returns (uint16[] memory v) {
        v = new uint16[](1);
        v[0] = a;
    }

    function _ids(uint16 a, uint16 b) internal pure returns (uint16[] memory v) {
        v = new uint16[](2);
        (v[0], v[1]) = (a, b);
    }

    function _amts(uint256 a) internal pure returns (uint256[] memory v) {
        v = new uint256[](1);
        v[0] = a;
    }

    function _amts(uint256 a, uint256 b) internal pure returns (uint256[] memory v) {
        v = new uint256[](2);
        (v[0], v[1]) = (a, b);
    }

    function _batch() internal returns (bytes32) {
        return keccak256(abi.encode("batch", ++batchN));
    }

    function _bank(uint256 account, uint16 id, uint256 amount) internal {
        vm.prank(operator);
        cit.citadelBank(account, _ids(id), _amts(amount), _batch());
    }

    function _xp(uint256 account, uint8 skill, uint256 amount) internal {
        uint8[] memory skills = new uint8[](1);
        skills[0] = skill;
        vm.prank(operator);
        cit.citadelRecordXp(account, skills, _amts(amount), _batch());
    }

    function _relay(uint256 account, bytes memory data) internal returns (bytes memory) {
        vm.prank(operator);
        return acct.rhCallsTestRelay(account, data);
    }

    function _id(uint16 id) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, (4 << 200) | id);
    }

    function _held(uint256 account, uint16 id) internal view returns (uint256) {
        return cview.citadelHeldOf(account, _ids(id))[0];
    }

    /// @dev The catalogue's `xp` (game/public/meta/citadel-catalogue.json), as game/tools/citadel-catalogue.mjs writes it.
    function _catalogueXp() internal pure returns (uint256[100] memory) {
        return [
            uint256(0), 0, 83, 174, 276, 388, 512, 650, 801, 969, 1154, 1358, 1584, 1833, 2107, 2411, 2746, 3115, 3523, 3973, 4470,
            5018, 5624, 6291, 7028, 7842, 8740, 9730, 10824, 12031, 13363, 14833, 16456, 18247, 20224, 22406, 24815, 27473, 30408,
            33648, 37224, 41171, 45529, 50339, 55649, 61512, 67983, 75127, 83014, 91721, 101333, 111945, 123660, 136594, 150872,
            166636, 184040, 203254, 224466, 247886, 273742, 302288, 333804, 368599, 407015, 449428, 496254, 547953, 605032,
            668051, 737627, 814445, 899257, 992895, 1096278, 1210421, 1336443, 1475581, 1629200, 1798808, 1986068, 2192818,
            2421087, 2673114, 2951373, 3258594, 3597792, 3972294, 4385776, 4842295, 5346332, 5902831, 6517253, 7195629,
            7944614, 8771558, 9684577, 10692629, 11805606, 13034431
        ];
    }

    // ------------------------------------------------------------------
    // set-up and the catalogue
    // ------------------------------------------------------------------

    function test_InitAndTheCatalogue() public view {
        (uint256 types, uint256 shops, uint256 questMax, uint256 xpCap) = cview.citadelConfig();
        assertEq(types, 5);
        assertEq(shops, 2);
        assertEq(questMax, 60);
        assertEq(xpCap, 2_000_000);
        assertEq(cview.citadelTypeCount(), 5);
        CitadelType memory b = cview.citadelType(BLADE);
        assertEq(b.name, "Spark Blade");
        assertEq(b.atk, 11);
        assertEq(b.value, 45);
        assertEq(b.slot, 1);
        assertEq(cview.citadelTypes().length, 5);
        assertEq(cview.citadelItemId(BLADE), _id(BLADE));
        assertEq(cview.citadelItemId(BLADE), LibLedger.makeId(LibLedger.KIND_ITEM, LibCitadel.CITADEL_BASE | BLADE));
        CitadelShopView memory s1 = cview.citadelShop(1);
        assertTrue(s1.open);
        assertEq(s1.stock.length, 2);
        assertEq(cview.citadelShops().length, 2);
        (bool set, bool daily, uint16 points) = cview.citadelQuestInfo(60);
        assertTrue(set && daily);
        assertEq(points, 0);
        assertEq(cview.citadelQuestDayOf(aliceId, 60), type(uint256).max);
    }

    function test_InitRunsOnce() public {
        CitadelInit init = new CitadelInit();
        vm.expectRevert(CitadelAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(CitadelInit.initCitadel, ()));
    }

    function test_XpTableIsTheCatalogues() public view {
        uint256[100] memory want = _catalogueXp();
        uint256[100] memory table = cview.citadelXpTable();
        for (uint256 l; l < 100; ++l) assertEq(table[l], want[l], "xp table");
        assertEq(table[99], 13_034_431);
        for (uint256 l = 1; l <= 99; ++l) {
            assertEq(cview.citadelLevelOf(want[l]), l, "level at xp[L]");
            if (l > 1) assertEq(cview.citadelLevelOf(want[l] - 1), l - 1, "level just below xp[L]");
        }
        assertEq(cview.citadelLevelOf(0), 1);
        assertEq(cview.citadelLevelOf(type(uint256).max), 99);
    }

    function test_LevelViewAgainstTheCatalogueAt1_2_50_92_99() public {
        cadmin.citadelSetXpCap(100_000_000);
        uint256[100] memory want = _catalogueXp();
        assertEq(cview.citadelLevelsOf(aliceId)[ATTACK], 1);
        uint8[5] memory at = [1, 2, 50, 92, 99];
        uint8[5] memory skill = [0, 1, 2, 3, 12];
        for (uint256 i; i < 5; ++i) if (want[at[i]] != 0) _xp(aliceId, skill[i], want[at[i]]);
        uint8[13] memory levels = cview.citadelLevelsOf(aliceId);
        uint256[13] memory xp = cview.citadelXpOf(aliceId);
        for (uint256 i; i < 5; ++i) {
            assertEq(levels[skill[i]], at[i]);
            assertEq(xp[skill[i]], want[at[i]]);
        }
        // one short of the next level stays below it
        _xp(bobId, ATTACK, want[50] - 1);
        assertEq(cview.citadelLevelsOf(bobId)[ATTACK], 49);
    }

    // ------------------------------------------------------------------
    // banking
    // ------------------------------------------------------------------

    function test_BankCapsPerTypePerDay() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit CitadelBanked(aliceId, alice, keccak256(abi.encode("batch", batchN + 1)), _ids(CRYSTAL), _amts(400));
        _bank(aliceId, CRYSTAL, 400);
        assertEq(bal(alice, _id(CRYSTAL)), 400, "to the Send ID's first wallet");
        (uint256 banked, uint256 left) = cview.citadelBankedToday(aliceId, CRYSTAL);
        assertEq(banked, 400);
        assertEq(left, 0);
        // one past today's cap is refused, and so is the whole bank
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelOverCap.selector, CRYSTAL, 1, 0));
        cit.citadelBank(aliceId, _ids(BLADE, CRYSTAL), _amts(1, 1), _batch());
        assertEq(bal(alice, _id(BLADE)), 0);
        // the cap is per type and per Send ID
        _bank(aliceId, BLADE, 8);
        _bank(bobId, CRYSTAL, 400);
        // a type named twice counts twice
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelOverCap.selector, NOVA, 5, 4));
        cit.citadelBank(carolId, _ids(NOVA, NOVA), _amts(4, 5), _batch());
        // a new UTC day opens the cap again
        vm.warp(block.timestamp + 1 days);
        _bank(aliceId, CRYSTAL, 400);
        assertEq(bal(alice, _id(CRYSTAL)), 800);
    }

    function test_BankRefusals() public {
        bytes32 b = _batch();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(1), b);
        vm.startPrank(operator);
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(1), b);
        vm.expectRevert(abi.encodeWithSelector(CitadelBatchUsed.selector, b));
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(1), b);
        assertTrue(cview.citadelBatchUsed(b));
        vm.expectRevert(abi.encodeWithSelector(CitadelNoAccount.selector, 999));
        cit.citadelBank(999, _ids(CRYSTAL), _amts(1), "x");
        vm.expectRevert(abi.encodeWithSelector(CitadelNoType.selector, 6));
        cit.citadelBank(aliceId, _ids(6), _amts(1), "y");
        vm.expectRevert(abi.encodeWithSelector(CitadelNoType.selector, 0));
        cit.citadelBank(aliceId, _ids(0), _amts(1), "y");
        vm.expectRevert(CitadelBadLines.selector);
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(1, 1), "z");
        vm.expectRevert(CitadelBadLines.selector);
        cit.citadelBank(aliceId, new uint16[](0), new uint256[](0), "z");
        vm.expectRevert(CitadelBadLines.selector);
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(1), bytes32(0));
        vm.expectRevert(abi.encodeWithSelector(CitadelBadAmount.selector, 0));
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(0), "w");
        vm.stopPrank();
    }

    function test_AllowanceFirstThenTheCap() public {
        _bank(aliceId, BLADE, 8);
        // she takes five back into her pack (her wallet signs): they burn and become re-bank allowance
        vm.expectEmit(true, false, false, true, diamond);
        emit CitadelDeposited(aliceId, _ids(BLADE), _amts(5), alice);
        vm.prank(alice);
        cit.citadelDeposit(_ids(BLADE), _amts(5));
        assertEq(bal(alice, _id(BLADE)), 3);
        assertEq(cview.citadelAllowance(aliceId, BLADE), 5);
        assertEq(cview.citadelBankRoomOf(aliceId, _ids(BLADE))[0], 5);
        // banking them again today spends the allowance, not the spent cap
        _bank(aliceId, BLADE, 5);
        assertEq(cview.citadelAllowance(aliceId, BLADE), 0);
        assertEq(bal(alice, _id(BLADE)), 8);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelOverCap.selector, BLADE, 1, 0));
        cit.citadelBank(aliceId, _ids(BLADE), _amts(1), _batch());
        // allowance and cap together: 2 deposited, then tomorrow 2 + 8 bank at once and 11 is refused
        vm.prank(alice);
        cit.citadelDeposit(_ids(BLADE), _amts(2));
        vm.warp(block.timestamp + 1 days);
        assertEq(cview.citadelBankRoomOf(aliceId, _ids(BLADE))[0], 10);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelOverCap.selector, BLADE, 11, 10));
        cit.citadelBank(aliceId, _ids(BLADE), _amts(11), _batch());
        _bank(aliceId, BLADE, 10);
        (uint256 banked,) = cview.citadelBankedToday(aliceId, BLADE);
        assertEq(banked, 8, "the allowance went first");
    }

    function test_VaultDeliveryWhenThereIsNoWallet() public {
        uint256 eve = ctest.citadelTestOpenNoWallet();
        (address vault, address delivery) = cview.citadelVaultOf(eve);
        assertEq(delivery, vault);
        assertEq(vault, LibCitadel.vaultOf(eve));
        _bank(eve, CRYSTAL, 7);
        assertEq(bal(vault, _id(CRYSTAL)), 7);
        assertEq(_held(eve, CRYSTAL), 7);
        // once she links a wallet she withdraws (relayed), only to a wallet of her own
        address eveWallet = makeAddr("eveWallet");
        acct.rhCallsTestLink(eve, eveWallet);
        vm.expectRevert(abi.encodeWithSelector(CitadelNotYourWallet.selector, bob, eve));
        _relay(eve, abi.encodeCall(CitadelFacet.citadelWithdraw, (CRYSTAL, 1, bob)));
        vm.expectRevert(abi.encodeWithSelector(CitadelNotYourWallet.selector, address(0), eve));
        _relay(eve, abi.encodeCall(CitadelFacet.citadelWithdraw, (CRYSTAL, 1, address(0))));
        _relay(eve, abi.encodeCall(CitadelFacet.citadelWithdraw, (CRYSTAL, 3, eveWallet)));
        assertEq(bal(eveWallet, _id(CRYSTAL)), 3);
        assertEq(_held(eve, CRYSTAL), 7, "vault and wallets together");
        // her next bank goes to the wallet
        _bank(eve, CRYSTAL, 1);
        assertEq(bal(eveWallet, _id(CRYSTAL)), 4);
    }

    function test_BoundItemsStayInTheVault() public {
        _bank(aliceId, WRIT, 1);
        address vault = LibCitadel.vaultOf(aliceId);
        assertEq(bal(vault, _id(WRIT)), 1, "a bound type banks into the vault");
        assertEq(bal(alice, _id(WRIT)), 0);
        assertEq(_held(aliceId, WRIT), 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelBound.selector, WRIT));
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelWithdraw, (WRIT, 1, alice)));
        // it can be deposited into the pack, though, whoever signs
        vm.prank(alice);
        cit.citadelDeposit(_ids(WRIT), _amts(1));
        assertEq(bal(vault, _id(WRIT)), 0);
        assertEq(cview.citadelAllowance(aliceId, WRIT), 1);
    }

    // ------------------------------------------------------------------
    // deposit and withdraw
    // ------------------------------------------------------------------

    function test_DepositBurnsFromTheRightHolder() public {
        _bank(aliceId, CRYSTAL, 10); // into her first wallet
        address vault = LibCitadel.vaultOf(aliceId);
        // relayed, it spends the vault only: hers is empty
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, vault, _id(CRYSTAL), 0, 2));
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelDeposit, (_ids(CRYSTAL), _amts(2))));
        // her second wallet signs for what it holds
        vm.prank(alice);
        ledger.transfer(alice2, _id(CRYSTAL), 4);
        vm.prank(alice2);
        cit.citadelDeposit(_ids(CRYSTAL), _amts(4));
        assertEq(bal(alice2, _id(CRYSTAL)), 0);
        assertEq(bal(alice, _id(CRYSTAL)), 6);
        // with some in the vault, a signed deposit takes the vault's first, then the wallet's
        mintTo(vault, _id(CRYSTAL), 3);
        vm.prank(alice);
        cit.citadelDeposit(_ids(CRYSTAL), _amts(5));
        assertEq(bal(vault, _id(CRYSTAL)), 0);
        assertEq(bal(alice, _id(CRYSTAL)), 4);
        // relayed, with the vault holding enough
        mintTo(vault, _id(CRYSTAL), 2);
        vm.expectEmit(true, false, false, true, diamond);
        emit CitadelDeposited(aliceId, _ids(CRYSTAL), _amts(2), vault);
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelDeposit, (_ids(CRYSTAL), _amts(2))));
        assertEq(bal(alice, _id(CRYSTAL)), 4, "a relay never touches a wallet");
        assertEq(cview.citadelAllowance(aliceId, CRYSTAL), 11);
        // a wallet with no Send ID can't deposit
        vm.prank(stranger);
        vm.expectRevert();
        cit.citadelDeposit(_ids(CRYSTAL), _amts(1));
    }

    function test_WithdrawOnlyToOwnWallets() public {
        mintTo(LibCitadel.vaultOf(aliceId), _id(BLADE), 2);
        vm.expectRevert(abi.encodeWithSelector(CitadelNotYourWallet.selector, bob, aliceId));
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelWithdraw, (BLADE, 1, bob)));
        vm.prank(alice);
        cit.citadelWithdraw(BLADE, 1, alice2);
        assertEq(bal(alice2, _id(BLADE)), 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoType.selector, 9));
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelWithdraw, (9, 1, alice)));
    }

    // ------------------------------------------------------------------
    // barter
    // ------------------------------------------------------------------

    function test_BarterTheValueRuleWithNoChange() public {
        _bank(aliceId, CRYSTAL, 20);
        // a Spark Blade is 45 Sparks: 8 crystals (40) are too few
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelTooLittle.selector, 40, 45));
        cit.citadelBarter(1, _ids(CRYSTAL), _amts(8), BLADE, 1);
        // 10 crystals (50) buy one: all 10 burn, no change
        vm.expectEmit(true, true, true, true, diamond);
        emit CitadelBartered(aliceId, 1, alice, _ids(CRYSTAL), _amts(10), BLADE, 1, 50, 45);
        vm.prank(alice);
        cit.citadelBarter(1, _ids(CRYSTAL), _amts(10), BLADE, 1);
        assertEq(bal(alice, _id(CRYSTAL)), 10);
        assertEq(bal(alice, _id(BLADE)), 1);
        // lines add up: 1 crystal (5) + 2 glow crystals (40) = 45
        mintTo(alice, _id(GLOW), 2);
        vm.prank(alice);
        cit.citadelBarter(1, _ids(CRYSTAL, GLOW), _amts(1, 2), BLADE, 1);
        assertEq(bal(alice, _id(BLADE)), 2);
        assertEq(bal(alice, _id(GLOW)), 0);
    }

    function test_BarterLevelGateBySkillOrTrading() public {
        mintTo(alice, _id(BLADE), 100);
        mintTo(bob, _id(BLADE), 100);
        // a Nova Blade (1,000 Sparks) needs Attack 50, or Trading 50
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelLevelTooLow.selector, NOVA, 50, 1));
        cit.citadelBarter(1, _ids(BLADE), _amts(23), NOVA, 1);
        uint256 at49 = _catalogueXp()[50] - 1;
        _xp(aliceId, ATTACK, at49);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelLevelTooLow.selector, NOVA, 50, 49));
        cit.citadelBarter(1, _ids(BLADE), _amts(23), NOVA, 1);
        _xp(aliceId, ATTACK, 1);
        vm.prank(alice);
        cit.citadelBarter(1, _ids(BLADE), _amts(23), NOVA, 1);
        assertEq(bal(alice, _id(NOVA)), 1);
        // Trading opens other skills' goods
        _xp(bobId, TRADING, _catalogueXp()[50]);
        vm.prank(bob);
        cit.citadelBarter(1, _ids(BLADE), _amts(23), NOVA, 1);
        assertEq(bal(bob, _id(NOVA)), 1);
    }

    function test_BarterRefusesBoundClosedAndUnstocked() public {
        mintTo(alice, _id(CRYSTAL), 100);
        mintTo(LibCitadel.vaultOf(aliceId), _id(WRIT), 1);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelBound.selector, WRIT));
        cit.citadelBarter(1, _ids(WRIT, CRYSTAL), _amts(1, 9), BLADE, 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelNotStocked.selector, 1, CRYSTAL));
        cit.citadelBarter(1, _ids(BLADE), _amts(1), CRYSTAL, 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelShopClosed.selector, 2));
        cit.citadelBarter(2, _ids(BLADE), _amts(1), CRYSTAL, 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoShop.selector, 3));
        cit.citadelBarter(3, _ids(CRYSTAL), _amts(9), BLADE, 1);
        vm.expectRevert(CitadelBadLines.selector);
        cit.citadelBarter(1, _ids(BLADE), _amts(1), BLADE, 1);
        vm.expectRevert(CitadelBadLines.selector);
        cit.citadelBarter(1, new uint16[](0), new uint256[](0), BLADE, 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelBadAmount.selector, 0));
        cit.citadelBarter(1, _ids(CRYSTAL), _amts(9), BLADE, 0);
        vm.stopPrank();
        // a stocked type made bound is refused as the wanted side
        cadmin.citadelSetType(BLADE, 45, 8, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelBound.selector, BLADE));
        cit.citadelBarter(1, _ids(CRYSTAL), _amts(9), BLADE, 1);
        // the owner can't stock a bound type
        vm.expectRevert(abi.encodeWithSelector(CitadelBound.selector, WRIT));
        cadmin.citadelSetShop(1, true, _ids(WRIT));
    }

    function test_BarterRelayedSpendsAndPaysTheVault() public {
        address vault = LibCitadel.vaultOf(aliceId);
        mintTo(vault, _id(CRYSTAL), 9);
        mintTo(alice, _id(CRYSTAL), 50);
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelBarter, (1, _ids(CRYSTAL), _amts(9), BLADE, 1)));
        assertEq(bal(vault, _id(CRYSTAL)), 0);
        assertEq(bal(vault, _id(BLADE)), 1);
        assertEq(bal(alice, _id(CRYSTAL)), 50, "a relay never touches a wallet");
    }

    function test_BarterMathsNeverOverflows() public {
        // the dearest type at the largest amount: value × amount < 2^128, and 32 lines of it < 2^133
        uint64 top = type(uint64).max;
        cadmin.citadelSetType(CRYSTAL, top, 400, false);
        cadmin.citadelSetType(NOVA, top, 8, false);
        mintTo(alice, _id(CRYSTAL), uint256(top) * 2);
        _xp(aliceId, TRADING, _catalogueXp()[50]);
        vm.prank(alice);
        cit.citadelBarter(1, _ids(CRYSTAL, CRYSTAL), _amts(top, top), NOVA, top);
        assertEq(bal(alice, _id(NOVA)), top);
        // past 2^64 - 1 a line is refused before any sum
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelBadAmount.selector, uint256(top) + 1));
        cit.citadelBarter(1, _ids(NOVA), _amts(uint256(top) + 1), BLADE, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelBadAmount.selector, uint256(top) + 1));
        cit.citadelBarter(1, _ids(NOVA), _amts(1), BLADE, uint256(top) + 1);
    }

    // ------------------------------------------------------------------
    // XP and quests
    // ------------------------------------------------------------------

    function test_XpCapPerSkillPerDay() public {
        _xp(aliceId, HASHING, 1_500_000);
        _xp(aliceId, HASHING, 500_000);
        vm.prank(operator);
        uint8[] memory one = new uint8[](1);
        one[0] = HASHING;
        vm.expectRevert(abi.encodeWithSelector(CitadelXpOverCap.selector, HASHING, 1, 0));
        cit.citadelRecordXp(aliceId, one, _amts(1), _batch());
        // another skill, or another Send ID, has its own cap
        _xp(aliceId, ATTACK, 2_000_000);
        _xp(bobId, HASHING, 2_000_000);
        // tomorrow it opens again
        vm.warp(block.timestamp + 1 days);
        _xp(aliceId, HASHING, 2_000_000);
        assertEq(cview.citadelXpOf(aliceId)[HASHING], 4_000_000);
        // refusals: a skill past 12, a used batch, the operator only, an unknown Send ID
        one[0] = 13;
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelBadSkill.selector, 13));
        cit.citadelRecordXp(aliceId, one, _amts(1), "s");
        one[0] = HASHING;
        bytes32 b = _batch();
        _bankWith(b);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelBatchUsed.selector, b));
        cit.citadelRecordXp(bobId, one, _amts(1), b);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        cit.citadelRecordXp(aliceId, one, _amts(1), "t");
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoAccount.selector, 999));
        cit.citadelRecordXp(999, one, _amts(1), "u");
        // the owner's cap is bounded
        vm.expectRevert(CitadelBadConfig.selector);
        cadmin.citadelSetXpCap(0);
        vm.expectRevert(CitadelBadConfig.selector);
        cadmin.citadelSetXpCap(100_000_001);
    }

    /// @dev Banks and XP records share batch ids.
    function _bankWith(bytes32 b) internal {
        vm.prank(operator);
        cit.citadelBank(bobId, _ids(CRYSTAL), _amts(1), b);
    }

    function test_QuestBitmapRepeatsAndDailies() public {
        vm.startPrank(operator);
        vm.expectEmit(true, true, false, true, diamond);
        emit CitadelQuestDone(aliceId, 1, 1, block.timestamp / 1 days);
        cit.citadelQuest(aliceId, 1);
        vm.expectRevert(abi.encodeWithSelector(CitadelQuestRepeat.selector, aliceId, 1));
        cit.citadelQuest(aliceId, 1);
        cit.citadelQuest(aliceId, 2);
        cit.citadelQuest(aliceId, 60);
        vm.expectRevert(abi.encodeWithSelector(CitadelQuestRepeat.selector, aliceId, 60));
        cit.citadelQuest(aliceId, 60);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoQuest.selector, 3));
        cit.citadelQuest(aliceId, 3);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoAccount.selector, 999));
        cit.citadelQuest(999, 1);
        vm.stopPrank();
        (uint256[] memory bits, uint256 points) = cview.citadelQuestsOf(aliceId);
        assertEq(bits.length, 1);
        assertEq(bits[0], (1 << 1) | (1 << 2) | (1 << 60));
        assertEq(points, 3);
        assertEq(cview.citadelQuestDayOf(aliceId, 60), block.timestamp / 1 days);
        // a daily comes back each UTC day; a one-off never does
        vm.warp(block.timestamp + 1 days);
        vm.startPrank(operator);
        cit.citadelQuest(aliceId, 60);
        vm.expectRevert(abi.encodeWithSelector(CitadelQuestRepeat.selector, aliceId, 2));
        cit.citadelQuest(aliceId, 2);
        vm.stopPrank();
        // the owner marks a quest daily (or not); a quest past 255 lands in the next word
        cadmin.citadelSetDaily(2, true);
        vm.prank(operator);
        cit.citadelQuest(aliceId, 2);
        uint16[] memory q = new uint16[](1);
        uint16[] memory p = new uint16[](1);
        (q[0], p[0]) = (300, 5);
        cadmin.citadelSetQuests(q, p, new bool[](1));
        vm.prank(operator);
        cit.citadelQuest(aliceId, 300);
        (bits, points) = cview.citadelQuestsOf(aliceId);
        assertEq(bits.length, 2);
        assertEq(bits[1], 1 << (300 - 256));
        assertEq(points, 10);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoQuest.selector, 4));
        cadmin.citadelSetDaily(4, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        cit.citadelQuest(aliceId, 1);
    }

    // ------------------------------------------------------------------
    // the pause and the owner
    // ------------------------------------------------------------------

    function test_PauseStopsPlayButNotWithdrawing() public {
        mintTo(LibCitadel.vaultOf(aliceId), _id(CRYSTAL), 20);
        admin.adminSetPaused(LibCitadel.MODULE, true);
        bytes memory paused = abi.encodeWithSelector(ModulePaused.selector, LibCitadel.MODULE);
        vm.prank(operator);
        vm.expectRevert(paused);
        cit.citadelBank(aliceId, _ids(CRYSTAL), _amts(1), "p");
        uint8[] memory one = new uint8[](1);
        vm.prank(operator);
        vm.expectRevert(paused);
        cit.citadelRecordXp(aliceId, one, _amts(1), "q");
        vm.prank(operator);
        vm.expectRevert(paused);
        cit.citadelQuest(aliceId, 1);
        vm.expectRevert(paused);
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelDeposit, (_ids(CRYSTAL), _amts(1))));
        vm.expectRevert(paused);
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelBarter, (1, _ids(CRYSTAL), _amts(9), BLADE, 1)));
        // withdrawing to her own wallet stays open
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelWithdraw, (CRYSTAL, 5, alice)));
        assertEq(bal(alice, _id(CRYSTAL)), 5);
        admin.adminSetPaused(LibCitadel.MODULE, false);
        _bank(aliceId, CRYSTAL, 1);
    }

    function test_OwnerLimitsAndImmutableStats() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        cadmin.citadelAddType(_type(HASHING, 1, 1, 0, 0, false, 0, 5, 400, "Ore"));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        cadmin.citadelSetType(BLADE, 1, 1, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        cadmin.citadelSetShop(1, false, new uint16[](0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        cadmin.citadelSetXpCap(1);
        // a set changes only the value, the daily cap and the bound flag
        cadmin.citadelSetType(BLADE, 90, 2, false);
        CitadelType memory b = cview.citadelType(BLADE);
        assertEq(b.value, 90);
        assertEq(b.dailyCap, 2);
        assertEq(b.atk, 11);
        assertEq(b.skill, ATTACK);
        assertEq(b.level, 1);
        assertEq(b.slot, 1);
        assertEq(b.name, "Spark Blade");
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelSetType(BLADE, 0, 2, false);
        vm.expectRevert(abi.encodeWithSelector(CitadelNoType.selector, 6));
        cadmin.citadelSetType(6, 1, 1, false);
        // bad types
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(13, 1, 1, 0, 0, false, 0, 5, 1, "Ore"));
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(1, 0, 1, 0, 0, false, 0, 5, 1, "Ore"));
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(1, 11, 1, 0, 0, false, 0, 5, 1, "Ore"));
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(1, 1, 100, 0, 0, false, 0, 5, 1, "Ore"));
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(1, 1, 1, 6, 0, false, 0, 5, 1, "Ore"));
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(1, 1, 1, 0, 8, false, 0, 5, 1, "Ore"));
        vm.expectRevert(CitadelBadType.selector);
        cadmin.citadelAddType(_type(1, 1, 1, 0, 0, false, 0, 0, 1, "Ore"));
        vm.expectRevert(CitadelBadName.selector);
        cadmin.citadelAddType(_type(1, 1, 1, 0, 0, false, 0, 5, 1, ""));
        vm.expectRevert(CitadelBadName.selector);
        cadmin.citadelAddType(_type(1, 1, 1, 0, 0, false, 0, 5, 1, "An Ore Whose Name Runs Past The Limit"));
        assertEq(cadmin.citadelAddType(_type(1, 1, 1, 0, 0, false, 0, 5, 1, "Ore")), 6);
        // shops: the next id adds one, a gap is refused; a new stock replaces the old
        vm.expectRevert(abi.encodeWithSelector(CitadelNoShop.selector, 4));
        cadmin.citadelSetShop(4, true, _ids(BLADE));
        vm.expectRevert(abi.encodeWithSelector(CitadelNoShop.selector, 0));
        cadmin.citadelSetShop(0, true, _ids(BLADE));
        cadmin.citadelSetShop(1, true, _ids(CRYSTAL));
        mintTo(alice, _id(BLADE), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(CitadelNotStocked.selector, 1, BLADE));
        cit.citadelBarter(1, _ids(CRYSTAL), _amts(1), BLADE, 1);
        vm.prank(alice);
        cit.citadelBarter(1, _ids(BLADE), _amts(1), CRYSTAL, 18); // 90 Sparks for 18 × 5
        assertEq(bal(alice, _id(CRYSTAL)), 18);
    }

    // ------------------------------------------------------------------
    // Send Power
    // ------------------------------------------------------------------

    function test_SendPowerKindsPaid() public {
        uint256 p0 = acct.rhCallsTestPoints(aliceId);
        _bank(aliceId, CRYSTAL, 30);
        assertEq(acct.rhCallsTestDayCount(aliceId, LibSendPower.CITADEL_BANK), 1, "bank");
        vm.prank(alice);
        cit.citadelBarter(1, _ids(CRYSTAL), _amts(9), BLADE, 1);
        assertEq(acct.rhCallsTestDayCount(aliceId, LibSendPower.CITADEL_BARTER), 1, "barter");
        // relayed, the barter pays the relayed Send ID
        mintTo(LibCitadel.vaultOf(aliceId), _id(CRYSTAL), 9);
        _relay(aliceId, abi.encodeCall(CitadelFacet.citadelBarter, (1, _ids(CRYSTAL), _amts(9), BLADE, 1)));
        assertEq(acct.rhCallsTestDayCount(aliceId, LibSendPower.CITADEL_BARTER), 2, "relayed barter");
        // level 1 to 50 crosses 49 levels: at most four earns a record, each level once
        _xp(aliceId, ATTACK, _catalogueXp()[50]);
        assertEq(acct.rhCallsTestDayCount(aliceId, LibSendPower.CITADEL_LEVEL), 4, "level");
        _xp(aliceId, ATTACK, 1); // no level crossed
        assertEq(acct.rhCallsTestDayCount(aliceId, LibSendPower.CITADEL_LEVEL), 4);
        vm.prank(operator);
        cit.citadelQuest(aliceId, 1);
        assertEq(acct.rhCallsTestDayCount(aliceId, LibSendPower.CITADEL_QUEST), 1, "quest");
        assertGt(acct.rhCallsTestPoints(aliceId), p0);
        // a Send ID with no wallet earns nothing (its vault has no Send ID)
        uint256 eve = ctest.citadelTestOpenNoWallet();
        _bank(eve, CRYSTAL, 1);
        assertEq(acct.rhCallsTestDayCount(eve, LibSendPower.CITADEL_BANK), 0);
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function _citadelSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = CitadelFacet.citadelBank.selector;
        s[1] = CitadelFacet.citadelDeposit.selector;
        s[2] = CitadelFacet.citadelWithdraw.selector;
        s[3] = CitadelFacet.citadelBarter.selector;
        s[4] = CitadelFacet.citadelRecordXp.selector;
        s[5] = CitadelFacet.citadelQuest.selector;
    }

    function _viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](20);
        s[0] = CitadelViewFacet.citadelConfig.selector;
        s[1] = CitadelViewFacet.citadelType.selector;
        s[2] = CitadelViewFacet.citadelTypes.selector;
        s[3] = CitadelViewFacet.citadelTypeCount.selector;
        s[4] = CitadelViewFacet.citadelItemId.selector;
        s[5] = CitadelViewFacet.citadelHeldOf.selector;
        s[6] = CitadelViewFacet.citadelVaultOf.selector;
        s[7] = CitadelViewFacet.citadelXpOf.selector;
        s[8] = CitadelViewFacet.citadelLevelsOf.selector;
        s[9] = CitadelViewFacet.citadelXpTable.selector;
        s[10] = CitadelViewFacet.citadelLevelOf.selector;
        s[11] = CitadelViewFacet.citadelQuestsOf.selector;
        s[12] = CitadelViewFacet.citadelQuestInfo.selector;
        s[13] = CitadelViewFacet.citadelQuestDayOf.selector;
        s[14] = CitadelViewFacet.citadelShop.selector;
        s[15] = CitadelViewFacet.citadelShops.selector;
        s[16] = CitadelViewFacet.citadelBankedToday.selector;
        s[17] = CitadelViewFacet.citadelAllowance.selector;
        s[18] = CitadelViewFacet.citadelBankRoomOf.selector;
        s[19] = CitadelViewFacet.citadelBatchUsed.selector;
    }

    function _adminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = CitadelAdminFacet.citadelAddType.selector;
        s[1] = CitadelAdminFacet.citadelAddTypes.selector;
        s[2] = CitadelAdminFacet.citadelSetType.selector;
        s[3] = CitadelAdminFacet.citadelSetShop.selector;
        s[4] = CitadelAdminFacet.citadelSetQuests.selector;
        s[5] = CitadelAdminFacet.citadelSetDaily.selector;
        s[6] = CitadelAdminFacet.citadelSetXpCap.selector;
    }

    function _ctestSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = CitadelTestFacet.citadelTestSetRelayable.selector;
        s[1] = CitadelTestFacet.citadelTestSetUpGame.selector;
        s[2] = CitadelTestFacet.citadelTestOpenNoWallet.selector;
    }
}
