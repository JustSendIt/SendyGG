// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {LibKdTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {LibKdPot} from "../../contracts/kingdoms/libraries/LibKdPot.sol";
import {HeroFacet} from "../../contracts/kingdoms/HeroFacet.sol";
import {HeroViewFacet} from "../../contracts/kingdoms/HeroViewFacet.sol";
import {HeroDropFacet} from "../../contracts/kingdoms/HeroDropFacet.sol";
import {TrainFacet} from "../../contracts/kingdoms/TrainFacet.sol";
import {QuestFacet} from "../../contracts/kingdoms/QuestFacet.sol";
import {MonsterFacet} from "../../contracts/kingdoms/MonsterFacet.sol";
import {MonsterAdminFacet} from "../../contracts/kingdoms/MonsterAdminFacet.sol";
import {ArenaFacet} from "../../contracts/kingdoms/ArenaFacet.sol";
import {QuestInit} from "../../contracts/kingdoms/init/QuestInit.sol";
import {MonsterInit} from "../../contracts/kingdoms/init/MonsterInit.sol";
import {ArenaInit} from "../../contracts/kingdoms/init/ArenaInit.sol";
import {MockKaHeroFacet} from "../../contracts/mocks/MockKaHeroFacet.sol";

/// @dev Creates a treasure schema from inside a cut, standing in for another
///      Kingdoms module whose init ran before MonsterInit.
contract KaSchemaSeeder {
    function seed() external {
        LibKdTreasure.create(5, "Other Module's Relic", "");
    }
}

/// @dev Base for agent KA's Kingdoms tests (hero, heroDrop, train, quest,
///      monster, arena). `setUpKa()` deploys Send with the shared facets,
///      warps to a realistic time (Omni's cooldowns count from 0), and cuts in
///      the hero module (which has no initialiser) plus the test-only stat
///      setter. Each test file then
///      cuts in the modules it needs, the way lib/world.ts does.
abstract contract KaFixture is SendFixture {
    HeroFacet internal hero;
    HeroViewFacet internal heroView;
    HeroDropFacet internal heroDrop;
    TrainFacet internal train;
    QuestFacet internal quest;
    MonsterFacet internal monster;
    MonsterAdminFacet internal monsterAdmin;
    ArenaFacet internal arena;
    MockKaHeroFacet internal mockHero;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant PRICE = 0.016 ether;
    /// @dev The Kingdom's price unit, 1,000 SEND (LibKdPot.GOLD).
    uint256 internal constant GOLD = LibKdPot.GOLD;
    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;

    // MockKaHeroFacet field numbers
    uint256 internal constant F_LEVEL = 0;
    uint256 internal constant F_XP = 1;
    uint256 internal constant F_STATUS = 2;
    uint256 internal constant F_STRENGTH = 3;
    uint256 internal constant F_HEALTH = 4;
    uint256 internal constant F_CUR_HEALTH = 5;
    uint256 internal constant F_MAGIC = 6;
    uint256 internal constant F_MANA = 7;
    uint256 internal constant F_MAX_MANA = 8;
    uint256 internal constant F_AGILITY = 9;
    uint256 internal constant F_LUCK = 10;
    uint256 internal constant F_DEFENSE = 14;

    function setUpKa() internal {
        setUpSend();
        vm.warp(T0);
        admin.adminSetTreasury(treasury);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new HeroFacet()), ADD, heroSelectors());
        cuts[1] = IDiamond.FacetCut(address(new HeroViewFacet()), ADD, heroViewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new MockKaHeroFacet()), ADD, _one(MockKaHeroFacet.mockKaSetStat.selector));
        cutIn(cuts, address(0), "");
        hero = HeroFacet(diamond);
        heroView = HeroViewFacet(diamond);
        mockHero = MockKaHeroFacet(diamond);
    }

    function cutHeroDrop() internal {
        cutIn(address(new HeroDropFacet()), heroDropSelectors(), address(0), "");
        heroDrop = HeroDropFacet(diamond);
    }

    function cutTrain() internal {
        cutIn(address(new TrainFacet()), trainSelectors(), address(0), "");
        train = TrainFacet(diamond);
    }

    function cutQuest() internal {
        cutIn(address(new QuestFacet()), questSelectors(), address(new QuestInit()), abi.encodeCall(QuestInit.initQuest, ()));
        quest = QuestFacet(diamond);
    }

    function cutMonster() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new MonsterFacet()), ADD, monsterSelectors());
        cuts[1] = IDiamond.FacetCut(address(new MonsterAdminFacet()), ADD, monsterAdminSelectors());
        cutIn(cuts, address(new MonsterInit()), abi.encodeCall(MonsterInit.initMonster, ()));
        monster = MonsterFacet(diamond);
        monsterAdmin = MonsterAdminFacet(diamond);
    }

    function cutArena() internal {
        cutIn(address(new ArenaFacet()), arenaSelectors(), address(new ArenaInit()), abi.encodeCall(ArenaInit.initArena, ()));
        arena = ArenaFacet(diamond);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    /// @dev Mints a hero of `heroClass` for `who`, paying the price in ETH.
    function mintHero(address who, string memory name, uint256 heroClass) internal returns (uint256 heroId) {
        vm.deal(who, who.balance + PRICE);
        vm.prank(who);
        heroId = hero.heroMint{value: PRICE}(name, true, heroClass, who);
    }

    /// @dev Puts `amount` of backed SEND into the Kingdom reward pot.
    function fundPot(uint256 amount) internal {
        giveSend(owner, amount);
        hero.heroFundPot(amount);
    }

    function potBalance() internal view returns (uint256) {
        return heroView.heroPot().balance;
    }

    function setStat(uint256 heroId, uint256 field, uint256 value) internal {
        mockHero.mockKaSetStat(heroId, field, value);
    }

    function heroOf(uint256 heroId) internal view returns (LibKdHero.Hero memory) {
        return heroView.heroGet(heroId);
    }

    function treasureId(uint256 schemaId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_TREASURE, schemaId);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function heroSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = HeroFacet.heroMint.selector;
        s[1] = HeroFacet.heroLevelUp.selector;
        s[2] = HeroFacet.heroChangeName.selector;
        s[3] = HeroFacet.heroFundPot.selector;
        s[4] = HeroFacet.heroSetDailyCap.selector;
    }

    function heroViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[14] = HeroViewFacet.heroDailyCap.selector;
        s[15] = HeroViewFacet.heroDailyCapLeft.selector;
        s[16] = HeroViewFacet.heroSettledAt.selector;
        s[12] = HeroViewFacet.heroPot.selector;
        s[13] = HeroViewFacet.heroPotEscrow.selector;
        s[0] = HeroViewFacet.heroCount.selector;
        s[1] = HeroViewFacet.heroGet.selector;
        s[2] = HeroViewFacet.heroGetMany.selector;
        s[3] = HeroViewFacet.heroOwnerOf.selector;
        s[4] = HeroViewFacet.heroLedgerId.selector;
        s[5] = HeroViewFacet.heroIdsOf.selector;
        s[6] = HeroViewFacet.heroIdsOfRange.selector;
        s[7] = HeroViewFacet.heroNameAvailable.selector;
        s[8] = HeroViewFacet.heroXpToLevel.selector;
        s[9] = HeroViewFacet.heroTokenUri.selector;
        s[10] = HeroViewFacet.heroConfig.selector;
        s[11] = HeroViewFacet.heroBlockTime.selector;
    }

    function heroDropSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](9);
        s[0] = HeroDropFacet.heroDropCreate.selector;
        s[1] = HeroDropFacet.heroDropSetRoot.selector;
        s[2] = HeroDropFacet.heroDropClaim.selector;
        s[3] = HeroDropFacet.heroDropClaimPaladin.selector;
        s[4] = HeroDropFacet.heroDropCount.selector;
        s[5] = HeroDropFacet.heroDropGet.selector;
        s[6] = HeroDropFacet.heroDropClaimed.selector;
        s[7] = HeroDropFacet.heroDropVerify.selector;
        s[8] = HeroDropFacet.heroDropLeaf.selector;
    }

    function trainSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[0] = TrainFacet.trainStartHealth.selector;
        s[1] = TrainFacet.trainEndHealth.selector;
        s[2] = TrainFacet.trainStartMana.selector;
        s[3] = TrainFacet.trainEndMana.selector;
        s[4] = TrainFacet.trainHealthStart.selector;
        s[5] = TrainFacet.trainManaStart.selector;
        s[6] = TrainFacet.trainPreview.selector;
        s[7] = TrainFacet.trainConfig.selector;
    }

    function questSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[16] = QuestFacet.questSetGemTreasure.selector;
        s[0] = QuestFacet.questCreateGold.selector;
        s[1] = QuestFacet.questEditGold.selector;
        s[2] = QuestFacet.questStartGold.selector;
        s[3] = QuestFacet.questEndGold.selector;
        s[4] = QuestFacet.questStartGem.selector;
        s[5] = QuestFacet.questEndGem.selector;
        s[6] = QuestFacet.questGoldCount.selector;
        s[7] = QuestFacet.questGoldAt.selector;
        s[8] = QuestFacet.questGoldAll.selector;
        s[9] = QuestFacet.questGoldStart.selector;
        s[10] = QuestFacet.questGemStart.selector;
        s[11] = QuestFacet.questGemCooldown.selector;
        s[12] = QuestFacet.questGoldTime.selector;
        s[13] = QuestFacet.questGoldDamage.selector;
        s[14] = QuestFacet.questPreview.selector;
        s[15] = QuestFacet.questConfig.selector;
    }

    function monsterSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](18);
        s[16] = MonsterFacet.monsterStakeUnlockAt.selector;
        s[17] = MonsterFacet.monsterTreasureLuck.selector;
        s[0] = MonsterFacet.monsterFightBasic.selector;
        s[1] = MonsterFacet.monsterFightMagic.selector;
        s[2] = MonsterFacet.monsterFightTreasure.selector;
        s[3] = MonsterFacet.monsterStake.selector;
        s[4] = MonsterFacet.monsterUnstake.selector;
        s[5] = MonsterFacet.monsterBasicCount.selector;
        s[6] = MonsterFacet.monsterBasicAt.selector;
        s[7] = MonsterFacet.monsterMagicCount.selector;
        s[8] = MonsterFacet.monsterMagicAt.selector;
        s[9] = MonsterFacet.monsterTreasureCount.selector;
        s[10] = MonsterFacet.monsterTreasureAt.selector;
        s[11] = MonsterFacet.monsterLastFight.selector;
        s[12] = MonsterFacet.monsterStakeOf.selector;
        s[13] = MonsterFacet.monsterStakedSend.selector;
        s[14] = MonsterFacet.monsterStakeUnit.selector;
        s[15] = MonsterFacet.monsterPreview.selector;
    }

    function monsterAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = MonsterAdminFacet.monsterCreateBasic.selector;
        s[1] = MonsterAdminFacet.monsterEditBasic.selector;
        s[2] = MonsterAdminFacet.monsterCreateMagic.selector;
        s[3] = MonsterAdminFacet.monsterEditMagic.selector;
        s[4] = MonsterAdminFacet.monsterCreateTreasure.selector;
        s[5] = MonsterAdminFacet.monsterEditTreasure.selector;
    }

    function arenaSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](24);
        s[21] = ArenaFacet.arenaSettleBasic.selector;
        s[22] = ArenaFacet.arenaSettleHill.selector;
        s[23] = ArenaFacet.arenaChallengeOf.selector;
        s[19] = ArenaFacet.arenaSetFee.selector;
        s[20] = ArenaFacet.arenaSetDailyReward.selector;
        s[0] = ArenaFacet.arenaCreateBasic.selector;
        s[1] = ArenaFacet.arenaCreateHill.selector;
        s[2] = ArenaFacet.arenaEnterBasic.selector;
        s[3] = ArenaFacet.arenaFightBasic.selector;
        s[4] = ArenaFacet.arenaLeaveBasic.selector;
        s[5] = ArenaFacet.arenaEnterHill.selector;
        s[6] = ArenaFacet.arenaFightHill.selector;
        s[7] = ArenaFacet.arenaLeaveHill.selector;
        s[8] = ArenaFacet.arenaDailyReward.selector;
        s[9] = ArenaFacet.arenaBasicCount.selector;
        s[10] = ArenaFacet.arenaBasicAt.selector;
        s[11] = ArenaFacet.arenaHillCount.selector;
        s[12] = ArenaFacet.arenaHillAt.selector;
        s[13] = ArenaFacet.arenaPreview.selector;
        s[14] = ArenaFacet.arenaLastFight.selector;
        s[15] = ArenaFacet.arenaRecord.selector;
        s[16] = ArenaFacet.arenaEscrowedSend.selector;
        s[17] = ArenaFacet.arenaDailyReadyAt.selector;
        s[18] = ArenaFacet.arenaConfig.selector;
    }
}
