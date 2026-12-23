// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {RhAccountsFixture} from "../sendrh/RhAccountsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhPointsFacet} from "../../contracts/sendrh/RhPointsFacet.sol";
import {RhPointsViewFacet} from "../../contracts/sendrh/RhPointsViewFacet.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {RhPointsInit} from "../../contracts/sendrh/init/RhPointsInit.sol";
import {SendlingFacet} from "../../contracts/sendlings/SendlingFacet.sol";
import {SendlingCareFacet} from "../../contracts/sendlings/SendlingCareFacet.sol";
import {SendlingFuelFacet} from "../../contracts/sendlings/SendlingFuelFacet.sol";
import {SendlingAdminFacet} from "../../contracts/sendlings/SendlingAdminFacet.sol";
import {SendlingJobsFacet} from "../../contracts/sendlings/SendlingJobsFacet.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {SeasonsInit} from "../../contracts/seasons/SeasonsInit.sol";
import {LibSeasons} from "../../contracts/seasons/libraries/LibSeasons.sol";
import {LibKdHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import "../../contracts/sendlings/SendlingViewFacet.sol";
import {SendlingRulesViewFacet} from "../../contracts/sendlings/SendlingRulesViewFacet.sol";
import {SendlingInit} from "../../contracts/sendlings/SendlingInit.sol";
import "../../contracts/sendlings/SendlingPlayFacet.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import "../../contracts/sendlings/libraries/LibSendling.sol";

/// @dev TEST ONLY. Shortcuts into shared storage the tests need: an email account with no wallet, a sanction,
///      a Send Power balance set outright, a selector forced relayable past setRelayable's checks, and XP written
///      directly (for the level edges, far beyond what the capped sources reach in a test).
contract SendlingTestFacet {
    function slTestOpenEmail() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }

    function slTestLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function slTestUnlink(uint256 account, address wallet) external {
        LibRhAccounts.unlinkWallet(account, wallet);
    }

    function slTestSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function slTestSetPoints(uint256 account, uint256 points) external {
        LibRhPoints.s().points[account] = points;
    }

    function slTestForceRelayable(bytes4 selector, bool on) external {
        LibRhAccounts.s().relayable[selector] = on;
    }

    function slTestSetXp(uint256 id, uint64 xp) external {
        LibSendling.s().sendlings[id].xp = xp;
    }

    function slTestRecord(uint256 id) external view returns (SendlingRecord memory) {
        return LibSendling.s().sendlings[id];
    }

    /// @dev Game XP (base Send Power from playing) for `account` today, as LibRhPoints.awardGame books it: what a
    ///      Frenship point needs (LibSendlingPlay).
    function slTestPlayed(uint256 account, uint256 base) external {
        LibRhPoints.s().gameBaseToday[account][block.timestamp / 1 days] += base;
    }

    /// @dev Season XP for `account` in the season running now, as Season Hall's own credit writes it.
    function slTestSeasonXp(uint256 account, uint256 amount) external {
        LibSeasons.credit(LibSeasons.current(), account, amount);
    }

    /// @dev A Kingdoms hero of `level`, minted to `to` (the hero record and its ledger id, as heroMint leaves them).
    function slTestHero(uint256 heroId, uint256 level, address to) external {
        LibKdHero.Storage storage hs = LibKdHero.s();
        if (heroId > hs.heroCount) hs.heroCount = heroId;
        hs.heroes[heroId].level = level;
        LibLedger.mint(to, LibKdHero.ledgerId(heroId), 1);
    }

    /// @dev Writes an adopted Sendling's rolled base and tint pack (to put a trait at an edge).
    function slTestSetLook(uint256 id, uint8[6] calldata base, uint8 tint) external {
        LibSendling.s().sendlings[id].base = base;
        LibSendling.s().sendlings[id].tint = tint;
    }

    function slTestHeroLevel(uint256 heroId, uint256 level) external {
        LibKdHero.s().heroes[heroId].level = level;
    }
}

/// @dev TEST ONLY. The wardrobe module's side of IWardrobeView / IWardrobeHooks: what each Sendling wears, set by
///      hand (`mods`, `shine`, and `worn` copies of one wardrobe item held in the mock's escrow, booked to the
///      Sendling), a wardrobe that reverts or answers short, and the release hook that hands worn items back.
contract MockWardrobeFacet {
    bytes32 private constant SLOT = keccak256("test.sendlings.wardrobe");
    bytes32 internal constant ESCROW = "test.sendlings.wardrobe";

    struct Store {
        mapping(uint256 => int256[4]) mods;
        mapping(uint256 => uint256) shine;
        mapping(uint256 => uint256) worn; // Sendling => copies of the test item worn
        uint8 mode; // 0 answer, 1 revert, 2 answer short
        bool releaseBroken;
    }

    function _s() private pure returns (Store storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function mockWardrobeItem() public pure returns (uint256) {
        return LibSendlingIds.wardrobeId(7);
    }

    function mockWardrobeSet(uint256 sendlingId, int256[4] calldata mods, uint256 shine) external {
        _s().mods[sendlingId] = mods;
        _s().shine[sendlingId] = shine;
    }

    /// @dev Puts `n` copies of the test item on Sendling `sendlingId` (minted into the wardrobe's escrow).
    function mockWardrobeWear(uint256 sendlingId, uint256 n) external {
        _s().worn[sendlingId] += n;
        LibLedger.mint(LibLedger.escrow(ESCROW), mockWardrobeItem(), n);
    }

    function mockWardrobeMode(uint8 mode) external {
        _s().mode = mode;
    }

    function mockWardrobeBreakRelease(bool broken) external {
        _s().releaseBroken = broken;
    }

    function wardrobeBonusOf(uint256 sendlingId) external view returns (int256[4] memory mods, uint256 shine) {
        uint8 mode = _s().mode;
        if (mode == 1) revert("wardrobe says no");
        if (mode == 2) {
            assembly {
                mstore(0, 7)
                return(0, 32)
            }
        }
        return (_s().mods[sendlingId], _s().shine[sendlingId]);
    }

    function wardrobeReleaseAll(uint256 sendlingId, address to) external returns (uint256 moved) {
        require(msg.sender == address(this), "diamond only");
        require(!_s().releaseBroken, "release broken");
        moved = _s().worn[sendlingId];
        _s().worn[sendlingId] = 0;
        delete _s().mods[sendlingId];
        delete _s().shine[sendlingId];
        if (moved != 0) LibLedger.move(LibLedger.escrow(ESCROW), to, mockWardrobeItem(), moved);
    }
}

/// @dev TEST ONLY. The prize draw module's side of IPrizeDrawHooks: it counts the tickets each Send ID earned
///      (diamond only), or reverts.
contract MockPrizeDrawFacet {
    bytes32 private constant SLOT = keccak256("test.sendlings.prizedraw");

    struct Store {
        mapping(uint256 => uint256) tickets;
        bool broken;
        bytes32 lastReason;
    }

    function _s() private pure returns (Store storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function prizeDrawEarn(uint256 account, uint256 tickets, bytes32 reason) external {
        require(msg.sender == address(this), "diamond only");
        if (_s().broken) revert("prize draw broken");
        _s().tickets[account] += tickets;
        _s().lastReason = reason;
    }

    function mockPrizeBreak(bool broken) external {
        _s().broken = broken;
    }

    function mockPrizeTickets(uint256 account) external view returns (uint256, bytes32) {
        return (_s().tickets[account], _s().lastReason);
    }
}

/// @dev TEST ONLY. Another Sendlings module, as far as the hooks see it: it self-calls them, moves SEND into the
///      sendling escrow before a credit (or forgets to), and holds a Sendling in an escrow of its own (a listing).
contract MockSendlingsModuleFacet {
    bytes32 internal constant ESCROW = "test.sendlings.module";

    function mockModGrantXp(uint256 id, uint256 xp) external {
        SendlingFuelFacet(address(this)).sendlingGrantXp(id, xp, "test");
    }

    function mockModSetRenter(uint256 id, uint256 account, uint64 until) external {
        SendlingFuelFacet(address(this)).sendlingSetRenter(id, account, until);
    }

    /// @dev Pays `amount` of the caller's ledger SEND into the sendling escrow, then credits it as Fuel.
    function mockModCredit(uint256 id, uint256 amount) external {
        LibLedger.move(msg.sender, LibSendling.escrow(), LibLedger.SEND, amount);
        SendlingFuelFacet(address(this)).sendlingFuelCredit(id, amount);
    }

    /// @dev A module's credit of something earned at `earnedAt` (a Rally place: its season's end).
    function mockModCreditEarned(uint256 id, uint256 amount, uint256 earnedAt) external {
        LibLedger.move(msg.sender, LibSendling.escrow(), LibLedger.SEND, amount);
        SendlingFuelFacet(address(this)).sendlingFuelCreditEarned(id, amount, earnedAt);
    }

    /// @dev A credit with no SEND moved first.
    function mockModCreditUnbacked(uint256 id, uint256 amount) external {
        SendlingFuelFacet(address(this)).sendlingFuelCredit(id, amount);
    }

    function mockModPay(uint256 id, address to, uint256 amount) external {
        SendlingFuelFacet(address(this)).sendlingFuelPay(id, to, amount);
    }

    /// @dev Takes the caller's Sendling into this module's escrow (as a listing would).
    function mockModTake(uint256 id) external {
        LibLedger.move(msg.sender, LibLedger.escrow(ESCROW), id, 1);
    }

    function mockModGiveBack(uint256 id, address to) external {
        LibLedger.move(LibLedger.escrow(ESCROW), to, id, 1);
    }
}

/**
 * @dev Base of the sendling module's tests: the real rhAccounts module (rhJoin, rhRelay, rhSetRelayable) and the
 *      real Send Power (rhPoints with its game door, so every earn pays and `rhPointsOf` answers), then the
 *      sendling module cut in with SendlingInit as world.json does, its relayable moves marked as the seed
 *      marks them, Season Hall's credit and views (genesis now: season 1 runs), and the mock wardrobe, prize draw
 *      and other module. Alice (Send ID 1) has two wallets, Bob
 *      and Carol one each, and Emma is an email account with none.
 */
abstract contract SendlingFixture is RhAccountsFixture, ISendlingEvents {
    uint256 internal constant ALICE_PK = 0xA11CE;
    uint256 internal constant BOB_PK = 0xB0B;
    uint256 internal constant CAROL_PK = 0xCA401;
    uint256 internal constant E18 = 1e18;
    uint256 internal constant SHOP_PRICE = 50_000e18;
    uint256 internal constant STAKE_UNIT = 5_000e18;

    SendlingFacet internal sl;
    SendlingCareFacet internal care;
    SendlingFuelFacet internal fuel;
    SendlingAdminFacet internal sladmin;
    SendlingJobsFacet internal jobs;
    SeasonsViewFacet internal seasons;
    SendlingViewFacet internal slv;
    SendlingRulesViewFacet internal slr;
    SendlingTestFacet internal slt;
    MockWardrobeFacet internal wardrobe;
    MockPrizeDrawFacet internal prize;
    MockSendlingsModuleFacet internal mod_;
    SendlingPlayFacet internal play_;
    RhPointsViewFacet internal pv;

    address internal alice;
    address internal alice2 = makeAddr("alice2");
    address internal bob;
    address internal carol;
    address internal stranger = makeAddr("stranger");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;
    uint256 internal emmaId;
    address internal escrow;
    address internal treasury = makeAddr("treasury");
    uint256 internal shop; // batch 2: on sale, 100 boxes, a stake unit of 5,000 SEND

    function setUpSendling() internal {
        setUpRh(false);
        vm.roll(1_000);
        IDiamond.FacetCut[] memory pc = new IDiamond.FacetCut[](3);
        pc[0] = IDiamond.FacetCut(address(new RhPointsFacet()), ADD, _pointsSelectors());
        pc[1] = IDiamond.FacetCut(address(new RhPointsViewFacet()), ADD, _pointsViewSelectors());
        pc[2] = IDiamond.FacetCut(address(new RhPointsGameFacet()), ADD, _one(RhPointsGameFacet.rhAwardGame.selector));
        cutIn(pc, address(new RhPointsInit()), abi.encodeCall(RhPointsInit.initRhPoints, ()));
        pv = RhPointsViewFacet(diamond);

        // Season Hall, as far as the ride-along reads it: its credit hook (so every award counts) and its views
        IDiamond.FacetCut[] memory sc = new IDiamond.FacetCut[](2);
        bytes4[] memory sf = new bytes4[](1);
        sf[0] = SeasonsFacet.seasonCredit.selector;
        bytes4[] memory sv = new bytes4[](2);
        sv[0] = SeasonsViewFacet.seasonNow.selector;
        sv[1] = SeasonsViewFacet.seasonXp.selector;
        sc[0] = IDiamond.FacetCut(address(new SeasonsFacet()), ADD, sf);
        sc[1] = IDiamond.FacetCut(address(new SeasonsViewFacet()), ADD, sv);
        cutIn(sc, address(new SeasonsInit()), abi.encodeCall(SeasonsInit.initSeasons, (uint64(0))));
        seasons = SeasonsViewFacet(diamond);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](7);
        cuts[0] = IDiamond.FacetCut(address(new SendlingFacet()), ADD, slSelectors());
        cuts[1] = IDiamond.FacetCut(address(new SendlingCareFacet()), ADD, careSelectors());
        cuts[2] = IDiamond.FacetCut(address(new SendlingFuelFacet()), ADD, fuelSelectors());
        cuts[3] = IDiamond.FacetCut(address(new SendlingViewFacet()), ADD, viewSelectors());
        cuts[4] = IDiamond.FacetCut(address(new SendlingAdminFacet()), ADD, adminSlSelectors());
        cuts[5] = IDiamond.FacetCut(address(new SendlingJobsFacet()), ADD, jobsSelectors());
        cuts[6] = IDiamond.FacetCut(address(new SendlingRulesViewFacet()), ADD, rulesSelectors());
        cutIn(cuts, address(new SendlingInit()), abi.encodeCall(SendlingInit.initSendling, ()));
        sl = SendlingFacet(diamond);
        care = SendlingCareFacet(diamond);
        fuel = SendlingFuelFacet(diamond);
        slv = SendlingViewFacet(diamond);
        slr = SendlingRulesViewFacet(diamond);
        sladmin = SendlingAdminFacet(diamond);
        jobs = SendlingJobsFacet(diamond);
        escrow = ledger.ledgerEscrowOf(LibSendling.MODULE);

        // Frenship from play (module sendlingPlay, SendlingPlayFacet: no init needed on a world with no Sendlings yet)
        cutIn(address(new SendlingPlayFacet()), playSelectors(), address(0), "");
        play_ = SendlingPlayFacet(diamond);

        IDiamond.FacetCut[] memory mocks = new IDiamond.FacetCut[](4);
        mocks[0] = IDiamond.FacetCut(address(new SendlingTestFacet()), ADD, testSelectors());
        mocks[1] = IDiamond.FacetCut(address(new MockWardrobeFacet()), ADD, wardrobeSelectors());
        mocks[2] = IDiamond.FacetCut(address(new MockPrizeDrawFacet()), ADD, prizeSelectors());
        mocks[3] = IDiamond.FacetCut(address(new MockSendlingsModuleFacet()), ADD, modSelectors());
        cutIn(mocks, address(0), "");
        slt = SendlingTestFacet(diamond);
        wardrobe = MockWardrobeFacet(diamond);
        prize = MockPrizeDrawFacet(diamond);
        mod_ = MockSendlingsModuleFacet(diamond);

        // the seed's relayable moves (lib/seeds/sendling.ts)
        adm.rhSetRelayable(relayable(), true);
        admin.adminSetTreasury(treasury);

        alice = vm.addr(ALICE_PK);
        bob = vm.addr(BOB_PK);
        carol = vm.addr(CAROL_PK);
        aliceId = join(ALICE_PK, "alice");
        bobId = join(BOB_PK, "bob");
        carolId = join(CAROL_PK, "carol");
        slt.slTestLink(aliceId, alice2);
        emmaId = slt.slTestOpenEmail();

        shop = sladmin.sendlingBatchCreate(100, uint128(SHOP_PRICE), SL_ALL_TINTS, SL_RULE_TILT, true, uint128(STAKE_UNIT));
        giveSend(alice, 10_000_000e18);
        giveSend(bob, 10_000_000e18);
    }

    // ------------------------------------------------------------------
    // acting
    // ------------------------------------------------------------------

    /// @dev The relay as the game server sends it: the operator, one call for `account`.
    function relay(uint256 account, bytes memory call) internal returns (bytes memory) {
        vm.prank(operator);
        return acc.rhRelay(account, call);
    }

    function claim(address wallet) internal returns (uint256 id) {
        vm.prank(wallet);
        id = sl.sendlingClaimStarter();
    }

    /// @dev Opens `id` (held by `wallet`) and settles it two blocks on.
    function openAndSettle(address wallet, uint256 id) internal {
        vm.prank(wallet);
        sl.sendlingOpen(id);
        vm.roll(block.number + 2);
        assertTrue(sl.sendlingSettle(id), "settled");
    }

    /// @dev `wallet` claims its starter box, opens it, settles it and adopts `choice`.
    function adopt(address wallet, uint256 choice) internal returns (uint256 id) {
        id = claim(wallet);
        openAndSettle(wallet, id);
        vm.prank(wallet);
        sl.sendlingAdopt(id, choice);
    }

    /// @dev `wallet` buys one shop box and adopts it.
    function adoptBought(address wallet, uint256 choice) internal returns (uint256 id) {
        vm.prank(wallet);
        id = sl.sendlingBuyBox(shop, 1, SHOP_PRICE);
        openAndSettle(wallet, id);
        vm.prank(wallet);
        sl.sendlingAdopt(id, choice);
    }

    /// @dev `account` earns game XP today and its Sendling `id` (its active one) gets today's Frenship point.
    function play(uint256 account, uint256 id) internal returns (uint256) {
        slt.slTestPlayed(account, 5);
        return play_.sendlingPlayCredit(id);
    }

    /// @dev `account`'s season XP in the season running now.
    function seasonXpNow(uint256 account) internal view returns (uint256) {
        (uint256 season,,,) = seasons.seasonNow();
        return seasons.seasonXp(season, account);
    }

    /// @dev The stake adopting choice `choice` of opened box `id` takes.
    function stakeOf(uint256 id, uint256 choice) internal view returns (uint256) {
        return slv.sendlingChoices(id)[choice].minFuel;
    }

    function info(uint256 id) internal view returns (SendlingInfo memory) {
        return slv.sendlingInfo(id);
    }

    /// @dev Send Power now, as the points module answers it.
    function sp(uint256 account) internal view returns (uint256) {
        return pv.rhPointsOf(account);
    }

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function relayable() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = SendlingFacet.sendlingClaimStarter.selector;
        s[1] = SendlingFacet.sendlingOpen.selector;
        s[2] = SendlingFacet.sendlingAdopt.selector;
        s[3] = SendlingFacet.sendlingWithdraw.selector;
        s[4] = SendlingCareFacet.sendlingPat.selector;
        s[5] = SendlingCareFacet.sendlingSpendPoints.selector;
        s[6] = SendlingCareFacet.sendlingRespec.selector;
        s[7] = SendlingCareFacet.sendlingSettleXp.selector;
        s[8] = SendlingCareFacet.sendlingName.selector;
        s[9] = SendlingCareFacet.sendlingSetActive.selector;
        s[10] = SendlingFacet.sendlingSettle.selector;
        s[11] = SendlingJobsFacet.sendlingSetJobs.selector;
        s[12] = SendlingJobsFacet.sendlingFeedTreat.selector;
    }

    function jobsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = SendlingJobsFacet.sendlingSetJobs.selector;
        s[1] = SendlingJobsFacet.sendlingFeedTreat.selector;
    }

    function slSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](6);
        s[0] = SendlingFacet.sendlingBuyBox.selector;
        s[1] = SendlingFacet.sendlingClaimStarter.selector;
        s[2] = SendlingFacet.sendlingOpen.selector;
        s[3] = SendlingFacet.sendlingSettle.selector;
        s[4] = SendlingFacet.sendlingAdopt.selector;
        s[5] = SendlingFacet.sendlingWithdraw.selector;
    }

    function careSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = SendlingCareFacet.sendlingPat.selector;
        s[1] = SendlingCareFacet.sendlingSpendPoints.selector;
        s[2] = SendlingCareFacet.sendlingRespec.selector;
        s[3] = SendlingCareFacet.sendlingSettleXp.selector;
        s[4] = SendlingCareFacet.sendlingClaimXpDrop.selector;
        s[5] = SendlingCareFacet.sendlingName.selector;
        s[6] = SendlingCareFacet.sendlingSetActive.selector;
    }

    function fuelSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = SendlingFuelFacet.sendlingFuelCreditEarned.selector;
        s[0] = SendlingFuelFacet.sendlingFuel.selector;
        s[1] = SendlingFuelFacet.sendlingUnfuel.selector;
        s[2] = SendlingFuelFacet.sendlingSendOff.selector;
        s[3] = SendlingFuelFacet.sendlingGrantXp.selector;
        s[4] = SendlingFuelFacet.sendlingSetRenter.selector;
        s[5] = SendlingFuelFacet.sendlingFuelCredit.selector;
        s[6] = SendlingFuelFacet.sendlingFuelPay.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](16);
        s[0] = SendlingViewFacet.sendlingActiveOf.selector;
        s[1] = SendlingViewFacet.sendlingPlayerOf.selector;
        s[2] = SendlingViewFacet.sendlingTraitsOf.selector;
        s[3] = SendlingViewFacet.sendlingShineOf.selector;
        s[4] = SendlingViewFacet.sendlingFriendshipOf.selector;
        s[5] = SendlingViewFacet.sendlingLevelOf.selector;
        s[6] = SendlingViewFacet.sendlingFuelEarnedOf.selector;
        s[7] = SendlingViewFacet.sendlingInfo.selector;
        s[8] = SendlingViewFacet.sendlingChoices.selector;
        s[9] = SendlingViewFacet.sendlingFuelOf.selector;
        s[10] = SendlingViewFacet.sendlingSkillPointsOf.selector;
        s[11] = SendlingViewFacet.sendlingIdsOf.selector;
        s[12] = SendlingViewFacet.sendlingAccount.selector;
        s[13] = SendlingViewFacet.sendlingRideAlongOf.selector;
        s[14] = SendlingViewFacet.sendlingJobsOf.selector;
        s[15] = SendlingViewFacet.sendlingAdoptedOf.selector;
    }

    function rulesSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](17);
        s[0] = SendlingRulesViewFacet.sendlingBatch.selector;
        s[1] = SendlingRulesViewFacet.sendlingBatches.selector;
        s[2] = SendlingRulesViewFacet.sendlingTintPacks.selector;
        s[3] = SendlingRulesViewFacet.sendlingNameAvailable.selector;
        s[4] = SendlingRulesViewFacet.sendlingIdOfName.selector;
        s[5] = SendlingRulesViewFacet.sendlingXpDrop.selector;
        s[6] = SendlingRulesViewFacet.sendlingXpDropClaimed.selector;
        s[7] = SendlingRulesViewFacet.sendlingXpDropLeaf.selector;
        s[8] = SendlingRulesViewFacet.sendlingConfig.selector;
        s[9] = SendlingRulesViewFacet.sendlingLevelForXp.selector;
        s[10] = SendlingRulesViewFacet.sendlingXpForLevel.selector;
        s[11] = SendlingRulesViewFacet.sendlingRarityOf.selector;
        s[12] = SendlingRulesViewFacet.sendlingTreats.selector;
        s[13] = SendlingRulesViewFacet.sendlingNameBlocked.selector;
        s[14] = SendlingRulesViewFacet.sendlingNameAvailableFor.selector;
        s[15] = SendlingRulesViewFacet.sendlingNameBlockedBy.selector;
        s[16] = SendlingRulesViewFacet.sendlingNameHeldFor.selector;
    }

    function adminSlSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[8] = SendlingAdminFacet.sendlingAdminClearName.selector;
        s[0] = SendlingAdminFacet.sendlingBatchCreate.selector;
        s[1] = SendlingAdminFacet.sendlingBatchSet.selector;
        s[2] = SendlingAdminFacet.sendlingSetStarterBatch.selector;
        s[3] = SendlingAdminFacet.sendlingGrantBoxes.selector;
        s[4] = SendlingAdminFacet.sendlingSetConfig.selector;
        s[5] = SendlingAdminFacet.sendlingXpDropCreate.selector;
        s[6] = SendlingAdminFacet.sendlingXpDropClose.selector;
        s[7] = SendlingAdminFacet.sendlingMintTreats.selector;
        s[9] = SendlingAdminFacet.sendlingAdminLiftName.selector;
        s[10] = SendlingAdminFacet.sendlingAdminReleaseName.selector;
    }

    function playSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = SendlingPlayFacet.sendlingPlayCredit.selector;
        s[1] = SendlingPlayFacet.sendlingPlayOf.selector;
        s[2] = SendlingPlayFacet.sendlingPlayDue.selector;
        s[3] = SendlingPlayFacet.sendlingPlayMove.selector;
    }

    function testSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = SendlingTestFacet.slTestOpenEmail.selector;
        s[1] = SendlingTestFacet.slTestLink.selector;
        s[2] = SendlingTestFacet.slTestSetReadOnly.selector;
        s[3] = SendlingTestFacet.slTestSetPoints.selector;
        s[4] = SendlingTestFacet.slTestForceRelayable.selector;
        s[5] = SendlingTestFacet.slTestSetXp.selector;
        s[6] = SendlingTestFacet.slTestRecord.selector;
        s[7] = SendlingTestFacet.slTestSeasonXp.selector;
        s[8] = SendlingTestFacet.slTestHero.selector;
        s[9] = SendlingTestFacet.slTestHeroLevel.selector;
        s[10] = SendlingTestFacet.slTestSetLook.selector;
    s[11] = SendlingTestFacet.slTestUnlink.selector;
        s[12] = SendlingTestFacet.slTestPlayed.selector;
    }

    function wardrobeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = MockWardrobeFacet.mockWardrobeSet.selector;
        s[1] = MockWardrobeFacet.mockWardrobeMode.selector;
        s[2] = MockWardrobeFacet.wardrobeBonusOf.selector;
        s[3] = MockWardrobeFacet.mockWardrobeItem.selector;
        s[4] = MockWardrobeFacet.mockWardrobeWear.selector;
        s[5] = MockWardrobeFacet.mockWardrobeBreakRelease.selector;
        s[6] = MockWardrobeFacet.wardrobeReleaseAll.selector;
    }

    function prizeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = MockPrizeDrawFacet.prizeDrawEarn.selector;
        s[1] = MockPrizeDrawFacet.mockPrizeBreak.selector;
        s[2] = MockPrizeDrawFacet.mockPrizeTickets.selector;
    }

    function modSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = MockSendlingsModuleFacet.mockModCreditEarned.selector;
        s[0] = MockSendlingsModuleFacet.mockModGrantXp.selector;
        s[1] = MockSendlingsModuleFacet.mockModSetRenter.selector;
        s[2] = MockSendlingsModuleFacet.mockModCredit.selector;
        s[3] = MockSendlingsModuleFacet.mockModCreditUnbacked.selector;
        s[4] = MockSendlingsModuleFacet.mockModPay.selector;
        s[5] = MockSendlingsModuleFacet.mockModTake.selector;
        s[6] = MockSendlingsModuleFacet.mockModGiveBack.selector;
    }

    function _pointsSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RhPointsFacet.rhCheckIn.selector;
        s[1] = RhPointsFacet.rhEggCommit.selector;
        s[2] = RhPointsFacet.rhEggReveal.selector;
        s[3] = RhPointsFacet.rhEggPayUnpaid.selector;
    }

    function _pointsViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = RhPointsViewFacet.rhPointsOf.selector;
        s[1] = RhPointsViewFacet.rhTodayCounts.selector;
    }
}
