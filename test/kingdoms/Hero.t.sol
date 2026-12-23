// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KaFixture} from "./KaFixture.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdNoSuchHero, KdNotHeroOwner} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {
    LibKdHeroMint,
    IKdHeroEvents,
    HeroBadName,
    HeroNameTaken,
    HeroBadClass,
    HeroZeroRecipient
} from "../../contracts/kingdoms/libraries/LibKdHeroMint.sol";
import {LibKdHeroUri} from "../../contracts/kingdoms/libraries/LibKdHeroUri.sol";
import {HeroSoldOut, HeroNotEnoughXp, HeroBadStat} from "../../contracts/kingdoms/HeroFacet.sol";
import {HeroViewFacet} from "../../contracts/kingdoms/HeroViewFacet.sol";
import {IKdPotEvents} from "../../contracts/kingdoms/libraries/LibKdPot.sol";

/// @dev Exposes LibKdHeroUri's pure helpers.
contract KaUriHarness {
    function base64(bytes memory data) external pure returns (string memory) {
        return LibKdHeroUri.base64(data);
    }

    function toString(uint256 v) external pure returns (string memory) {
        return LibKdHeroUri.toString(v);
    }
}

contract HeroTest is KaFixture {
    bytes32 internal constant MODULE = "kingdoms.hero";

    function setUp() public {
        setUpKa();
    }

    // ------------------------------------------------------------------
    // reward pot
    // ------------------------------------------------------------------

    function test_OwnerFundsThePotWithBackedSend() public {
        giveSend(owner, 500 ether);
        vm.expectEmit(diamond);
        emit IKdPotEvents.HeroPotFunded(owner, 500 ether, 500 ether);
        hero.heroFundPot(500 ether);
        HeroViewFacet.HeroPotView memory p = heroView.heroPot();
        assertEq(p.balance, 500 ether);
        assertEq(p.totalFunded, 500 ether);
        assertEq(p.totalPaid, 0);
        address potEscrow = heroView.heroPotEscrow();
        assertEq(potEscrow, ledger.ledgerEscrowOf("kingdoms.pot"));
        assertEq(bal(potEscrow, SEND), 500 ether);
        assertEq(bal(owner, SEND), 0);
        hero.heroFundPot(0); // no-op
        assertEq(potBalance(), 500 ether);
    }

    function test_FundPotIsOwnerOnlyAndNeedsTheSend() public {
        giveSend(alice, 10 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        hero.heroFundPot(10 ether);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, owner, SEND, 0, 1 ether));
        hero.heroFundPot(1 ether);
    }

    /// @dev The diamond never mints SEND: the hero module adds no SEND supply.
    function test_HeroModuleMintsNoCurrency() public {
        uint256 supply = ledger.totalSupply(SEND);
        mintHero(alice, "Arthur", 0);
        assertEq(ledger.totalSupply(SEND), supply);
    }

    // ------------------------------------------------------------------
    // mint
    // ------------------------------------------------------------------

    function test_MintWarriorWithSourceStatsPaysTreasury() public {
        vm.deal(alice, PRICE);
        vm.expectEmit(diamond);
        emit IKdHeroEvents.HeroMinted(1, alice, "Arthur", 0);
        vm.prank(alice);
        uint256 id = hero.heroMint{value: PRICE}("Arthur", true, 0, alice);
        assertEq(id, 1);
        assertEq(heroView.heroCount(), 1);
        assertEq(bal(treasury, ETH), PRICE);
        assertEq(bal(alice, ETH), 0);
        assertEq(heroView.heroOwnerOf(1), alice);
        assertEq(ledger.ledgerOwnerOf(LibKdHero.ledgerId(1)), alice);
        assertEq(heroView.heroLedgerId(1), (uint256(LibLedger.KIND_HERO) << 248) | 1);
        assertEq(ledger.name(LibKdHero.ledgerId(1)), "Arthur");
        assertEq(ledger.symbol(LibKdHero.ledgerId(1)), "HERO");

        LibKdHero.Hero memory h = heroOf(1);
        _assertStats(h, [uint256(11), 12, 10, 10, 10, 11]);
        assertEq(h.level, 1);
        assertEq(h.xp, 0);
        assertEq(h.status, 0);
        assertEq(h.luck, 1);
        assertEq(h.wisdom, 1);
        assertEq(h.haki, 1);
        assertEq(h.perception, 1);
        assertEq(h.name, "Arthur");
        assertTrue(h.male);
        assertEq(h.heroClass, 0);
        assertEq(h.bornAt, T0);
        assertEq(h.uri, "https://ipfs.io/ipfs/QmV5pSsMGGMLW3Y9yQ8qSLSMDQakdnjhjS4k5he6mJyPeH");
        for (uint256 i; i < 7; ++i) assertEq(h.gear[i], 0);
    }

    function test_MintAssassinAndMageWithSourceStats() public {
        vm.deal(alice, 2 * PRICE);
        vm.startPrank(alice);
        hero.heroMint{value: PRICE}("Shadow", false, 1, alice);
        hero.heroMint{value: PRICE}("Merlin", false, 2, alice);
        vm.stopPrank();
        LibKdHero.Hero memory a = heroOf(1);
        _assertStats(a, [uint256(11), 11, 10, 10, 12, 10]);
        assertEq(a.uri, "https://ipfs.io/ipfs/QmUqZKRudnang1GXbD2nHHwmJfNNBFQVdmoH8WAneaii5h");
        assertFalse(a.male);
        LibKdHero.Hero memory m = heroOf(2);
        _assertStats(m, [uint256(10), 10, 12, 12, 10, 10]);
        assertEq(m.uri, "https://ipfs.io/ipfs/QmbVABt9sKpNUa8DgMJde3DBCQyorSCT9V1Dzd6cJ8ZUmP");
        assertEq(bal(treasury, ETH), 2 * PRICE);
    }

    function test_MintKeepsOverpaymentAsLedgerEth() public {
        vm.deal(alice, 0.02 ether);
        vm.prank(alice);
        hero.heroMint{value: 0.02 ether}("Arthur", true, 0, alice);
        assertEq(bal(treasury, ETH), PRICE);
        assertEq(bal(alice, ETH), 0.004 ether);
    }

    function test_MintCanPayFromDepositedEthAndMintToAnother() public {
        giveEth(alice, PRICE);
        vm.prank(alice);
        uint256 id = hero.heroMint("Gift", true, 0, bob);
        assertEq(heroView.heroOwnerOf(id), bob);
        assertEq(bal(alice, ETH), 0);
        assertEq(bal(treasury, ETH), PRICE);
    }

    function test_MintRevertsUnderpaid() public {
        vm.deal(alice, PRICE - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, ETH, PRICE - 1, PRICE));
        hero.heroMint{value: PRICE - 1}("Arthur", true, 0, alice);
    }

    function test_MintRevertsOnBadClassBadNameTakenNameZeroRecipient() public {
        giveEth(alice, 10 * PRICE);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadClass.selector, 3));
        hero.heroMint("Paladin", true, 3, alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, "ab"));
        hero.heroMint("ab", true, 0, alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, "abcdefghijk"));
        hero.heroMint("abcdefghijk", true, 0, alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, 'a"b'));
        hero.heroMint('a"b', true, 0, alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, "a\\b"));
        hero.heroMint("a\\b", true, 0, alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, "a\nb"));
        hero.heroMint("a\nb", true, 0, alice);
        vm.expectRevert(HeroZeroRecipient.selector);
        hero.heroMint("Arthur", true, 0, address(0));
        hero.heroMint("abc", true, 0, alice); // 3 bytes: shortest allowed
        hero.heroMint("abcdefghij", true, 0, alice); // 10 bytes: longest allowed
        vm.expectRevert(abi.encodeWithSelector(HeroNameTaken.selector, "abc"));
        hero.heroMint("abc", true, 1, alice);
        hero.heroMint("ABC", true, 1, alice); // names are case-sensitive
        vm.stopPrank();
        assertEq(heroView.heroCount(), 3);
    }

    /// @dev Regression: Omni's `playerCount <= 8000` check let an 8,001st hero mint.
    function test_MintStopsAt8000Heroes() public {
        vm.store(diamond, LibKdHero.STORAGE_POSITION, bytes32(uint256(7999)));
        uint256 id = mintHero(alice, "Last", 0);
        assertEq(id, 8000);
        vm.deal(bob, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(HeroSoldOut.selector, 8000));
        hero.heroMint{value: PRICE}("TooLate", true, 0, bob);
    }

    function test_MintPausedButLevelAndRenameStayOpen() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        admin.adminSetPaused(MODULE, true);
        vm.deal(bob, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        hero.heroMint{value: PRICE}("Bobby", true, 0, bob);
        setStat(id, F_XP, 10);
        vm.startPrank(alice);
        hero.heroLevelUp(id, 0);
        hero.heroChangeName(id, "Lancelot");
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // level up
    // ------------------------------------------------------------------

    function test_LevelUpSpendsLevelTimesTenXp() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        setStat(id, F_XP, 35);
        setStat(id, F_CUR_HEALTH, 3);
        vm.expectEmit(diamond);
        emit IKdHeroEvents.HeroLeveledUp(id, 0, 2);
        vm.prank(alice);
        hero.heroLevelUp(id, 0);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.level, 2);
        assertEq(h.xp, 25);
        assertEq(h.strength, 12);
        assertEq(h.currentHealth, 12); // restored to full
        assertEq(heroView.heroXpToLevel(id), 20);

        vm.prank(alice);
        hero.heroLevelUp(id, 1); // health
        h = heroOf(id);
        assertEq(h.level, 3);
        assertEq(h.xp, 5);
        assertEq(h.health, 13);
        assertEq(h.currentHealth, 13);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroNotEnoughXp.selector, id, 5, 30));
        hero.heroLevelUp(id, 2);
    }

    function test_LevelUpEveryStat() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        setStat(id, F_XP, 1000);
        vm.startPrank(alice);
        for (uint256 stat; stat <= 6; ++stat) hero.heroLevelUp(id, stat);
        vm.stopPrank();
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.strength, 12);
        assertEq(h.health, 13);
        assertEq(h.agility, 11);
        assertEq(h.magic, 11);
        assertEq(h.defense, 12);
        assertEq(h.luck, 2);
        assertEq(h.maxMana, 11);
        assertEq(h.mana, 11);
        assertEq(h.level, 8);
        assertEq(h.xp, 1000 - (10 + 20 + 30 + 40 + 50 + 60 + 70));
    }

    function test_LevelUpRejectsUnknownStat() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        setStat(id, F_XP, 10);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadStat.selector, 7));
        hero.heroLevelUp(id, 7);
    }

    /// @dev Regression: Omni's `levelUp` had no owner check, so anyone could
    ///      spend another player's xp on the stat of their choice.
    function test_LevelUpOnlyByHolder() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        setStat(id, F_XP, 10);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, id, bob));
        hero.heroLevelUp(id, 0);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchHero.selector, 9));
        hero.heroLevelUp(9, 0);
    }

    function testFuzz_LevelUpCurve(uint256 level, uint256 xp, uint8 stat) public {
        level = bound(level, 1, 1e30);
        xp = bound(xp, 0, 1e32);
        stat = uint8(bound(stat, 0, 6));
        uint256 id = mintHero(alice, "Arthur", 0);
        setStat(id, F_LEVEL, level);
        setStat(id, F_XP, xp);
        vm.prank(alice);
        if (xp < level * 10) {
            vm.expectRevert(abi.encodeWithSelector(HeroNotEnoughXp.selector, id, xp, level * 10));
            hero.heroLevelUp(id, stat);
            return;
        }
        hero.heroLevelUp(id, stat);
        LibKdHero.Hero memory h = heroOf(id);
        assertEq(h.level, level + 1);
        assertEq(h.xp, xp - level * 10);
        assertEq(h.currentHealth, h.health);
    }

    // ------------------------------------------------------------------
    // rename
    // ------------------------------------------------------------------

    function test_ChangeNameFreesTheOldName() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        assertFalse(heroView.heroNameAvailable("Arthur"));
        assertTrue(heroView.heroNameAvailable("Lancelot"));
        vm.expectEmit(diamond);
        emit IKdHeroEvents.HeroNameChanged(alice, id, "Lancelot");
        vm.prank(alice);
        hero.heroChangeName(id, "Lancelot");
        assertEq(heroOf(id).name, "Lancelot");
        assertEq(ledger.name(LibKdHero.ledgerId(id)), "Lancelot");
        assertTrue(heroView.heroNameAvailable("Arthur"));
        assertFalse(heroView.heroNameAvailable("Lancelot"));
        mintHero(bob, "Arthur", 1); // the old name is free again
    }

    function test_ChangeNameRules() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        mintHero(bob, "Bobby", 0);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, "abc")); // 3 bytes: Omni needs > 3
        hero.heroChangeName(id, "abc");
        vm.expectRevert(abi.encodeWithSelector(HeroBadName.selector, "abcdefghij")); // 10 bytes: Omni needs < 10
        hero.heroChangeName(id, "abcdefghij");
        vm.expectRevert(abi.encodeWithSelector(HeroNameTaken.selector, "Bobby"));
        hero.heroChangeName(id, "Bobby");
        hero.heroChangeName(id, "abcd");
        hero.heroChangeName(id, "abcdefghi");
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, id, bob));
        hero.heroChangeName(id, "Stolen");
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    /// @dev Regression: Omni's `nameAvailable` answered true for TAKEN names.
    function test_NameAvailableIsNotInverted() public {
        assertTrue(heroView.heroNameAvailable("Arthur"));
        mintHero(alice, "Arthur", 0);
        assertFalse(heroView.heroNameAvailable("Arthur"));
    }

    function test_IdsOfFollowsLedgerTransfers() public {
        uint256 a1 = mintHero(alice, "Arthur", 0);
        uint256 b1 = mintHero(bob, "Bobby", 1);
        uint256 a2 = mintHero(alice, "Alicia", 2);
        uint256[] memory ids = heroView.heroIdsOf(alice);
        assertEq(ids.length, 2);
        assertEq(ids[0], a1);
        assertEq(ids[1], a2);

        vm.prank(alice);
        ledger.transfer(bob, LibKdHero.ledgerId(a1), 1);
        ids = heroView.heroIdsOf(alice);
        assertEq(ids.length, 1);
        assertEq(ids[0], a2);
        ids = heroView.heroIdsOf(bob);
        assertEq(ids.length, 2);
        assertEq(ids[0], a1);
        assertEq(ids[1], b1);
        assertEq(heroView.heroIdsOf(carol).length, 0);

        ids = heroView.heroIdsOfRange(bob, 2, 99);
        assertEq(ids.length, 1);
        assertEq(ids[0], b1);
        ids = heroView.heroIdsOfRange(bob, 0, 1);
        assertEq(ids.length, 1);
        assertEq(ids[0], a1);
        assertEq(heroView.heroIdsOfRange(bob, 5, 9).length, 0);
    }

    function test_GetManyAndUnknownHero() public {
        mintHero(alice, "Arthur", 0);
        mintHero(bob, "Bobby", 2);
        uint256[] memory ids = new uint256[](2);
        ids[0] = 2;
        ids[1] = 1;
        LibKdHero.Hero[] memory hs = heroView.heroGetMany(ids);
        assertEq(hs[0].name, "Bobby");
        assertEq(hs[1].name, "Arthur");
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchHero.selector, 0));
        heroView.heroGet(0);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchHero.selector, 3));
        heroView.heroGet(3);
        assertEq(heroView.heroOwnerOf(3), address(0));
    }

    function test_ConfigAndBlockTime() public view {
        HeroViewFacet.HeroConfig memory c = heroView.heroConfig();
        assertEq(c.mintPrice, 0.016 ether);
        assertEq(c.mintCap, 8000);
        assertEq(c.xpPerLevel, 10);
        assertEq(c.nameMin, 3);
        assertEq(c.nameMax, 10);
        assertEq(c.renameMin, 4);
        assertEq(c.renameMax, 9);
        assertEq(heroView.heroBlockTime(), T0);
    }

    function test_Base64AndToString() public {
        KaUriHarness h = new KaUriHarness();
        assertEq(h.base64(""), "");
        assertEq(h.base64("M"), "TQ==");
        assertEq(h.base64("Ma"), "TWE=");
        assertEq(h.base64("Man"), "TWFu");
        assertEq(h.base64("hello world"), "aGVsbG8gd29ybGQ=");
        assertEq(h.toString(0), "0");
        assertEq(h.toString(7), "7");
        assertEq(h.toString(1234567890), "1234567890");
    }

    function test_TokenUriIsTheSourceJson() public {
        uint256 id = mintHero(alice, "Arthur", 0);
        KaUriHarness h = new KaUriHarness();
        string memory json = string.concat(
            '{"name":"Arthur", "attributes":[{"trait_type":"Level","value":"1"},',
            '{"trait_type":"XP","value":"0"},{"trait_type":"Status","value":"0"},',
            '{"trait_type":"Gender","value":"Male"},{"trait_type":"Class","value":"0"},',
            '{"trait_type":"Strength","value":"11"}], "image":"https://ipfs.io/ipfs/QmV5pSsMGGMLW3Y9yQ8qSLSMDQakdnjhjS4k5he6mJyPeH"}'
        );
        assertEq(heroView.heroTokenUri(id), string.concat("data:application/json;base64,", h.base64(bytes(json))));
    }

    function _assertStats(LibKdHero.Hero memory h, uint256[6] memory s) internal pure {
        assertEq(h.strength, s[0], "strength");
        assertEq(h.health, s[1], "health");
        assertEq(h.currentHealth, s[1], "currentHealth");
        assertEq(h.magic, s[2], "magic");
        assertEq(h.mana, s[3], "mana");
        assertEq(h.maxMana, s[3], "maxMana");
        assertEq(h.agility, s[4], "agility");
        assertEq(h.defense, s[5], "defense");
    }
}
