// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "../seasons/SeasonsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {ISendlingView, ISendlingHooks, IWardrobeView, IWardrobeHooks, IPrizeDrawHooks} from
    "../../contracts/sendlings/interfaces/ISendlings.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {WorkshopFacet} from "../../contracts/sendlings/WorkshopFacet.sol";
import {WorkshopEggFacet} from "../../contracts/sendlings/WorkshopEggFacet.sol";
import {WorkshopViewFacet} from "../../contracts/sendlings/WorkshopViewFacet.sol";
import {WorkshopAdminFacet} from "../../contracts/sendlings/WorkshopAdminFacet.sol";
import {WorkshopInit} from "../../contracts/sendlings/WorkshopInit.sol";
import {PrizeDrawFacet} from "../../contracts/sendlings/PrizeDrawFacet.sol";
import {PrizeDrawViewFacet} from "../../contracts/sendlings/PrizeDrawViewFacet.sol";
import {PrizeDrawAdminFacet} from "../../contracts/sendlings/PrizeDrawAdminFacet.sol";
import {PrizeDrawInit} from "../../contracts/sendlings/PrizeDrawInit.sol";
import {RallyFacet} from "../../contracts/sendlings/RallyFacet.sol";
import {RallyViewFacet} from "../../contracts/sendlings/RallyViewFacet.sol";
import {RallyAdminFacet} from "../../contracts/sendlings/RallyAdminFacet.sol";
import {RallyInit} from "../../contracts/sendlings/RallyInit.sol";

/// @dev TEST ONLY. The sendling module's side of ISendlings.sol, as plain records the tests set: who plays each
///      Sendling, its scores, the active Sendling of each Send ID, and what the hooks were asked (XP, Fuel). Each
///      hook is diamond-only like the real one, and can be told to fail.
contract ToyMockSendlingFacet is ISendlingView, ISendlingHooks {
    bytes32 private constant SLOT = keccak256("test.toy.sendling");

    struct S {
        mapping(uint256 => uint256) player;
        mapping(uint256 => uint256) active;
        mapping(uint256 => uint256) shine;
        mapping(uint256 => uint256) friendship;
        mapping(uint256 => uint256) xp;
        mapping(uint256 => uint256) granted;
        mapping(uint256 => uint256) fuel;
        bool failXp;
        bool failFuel;
        uint256 xpCalls;
        mapping(uint256 => bool) gone;
        mapping(uint256 => uint256) earnedAt;
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function toyMockSendling(uint256 id, uint256 player, uint256 shine, uint256 friendship, uint256 xp) external {
        S storage st = _s();
        st.player[id] = player;
        st.shine[id] = shine;
        st.friendship[id] = friendship;
        st.xp[id] = xp;
    }

    function toyMockActive(uint256 account, uint256 id) external {
        _s().active[account] = id;
    }

    function toyMockFail(bool xp, bool fuel) external {
        _s().failXp = xp;
        _s().failFuel = fuel;
    }

    function toyMockSeen(uint256 id) external view returns (uint256 granted, uint256 fuel, uint256 xpCalls) {
        return (_s().granted[id], _s().fuel[id], _s().xpCalls);
    }

    function sendlingActiveOf(uint256 account) external view returns (uint256) {
        return _s().active[account];
    }

    function sendlingPlayerOf(uint256 id) external view returns (uint256) {
        return _s().player[id];
    }

    function sendlingTraitsOf(uint256) external pure returns (int256[6] memory traits) {
        return traits;
    }

    function sendlingShineOf(uint256 id) external view returns (uint256) {
        return _s().shine[id];
    }

    function sendlingFriendshipOf(uint256 id) external view returns (uint256) {
        return _s().friendship[id];
    }

    function sendlingLevelOf(uint256 id) external view returns (uint256 xp, uint256 level) {
        xp = _s().xp[id];
        level = 1;
    }

    function sendlingFuelEarnedOf(uint256 id) external view returns (uint256) {
        return _s().fuel[id];
    }

    function sendlingAdoptedOf(uint256) external pure returns (bool) {
        return true; // the workshop, draws and rally never ask; here for ISendlingView
    }

    /// @dev The Shine of what travels with it: the same figure here (the toy tests don't lend pieces).
    function sendlingKeptShineOf(uint256 id) external view returns (uint256) {
        return _s().shine[id];
    }

    /// @dev Adopted (4), or sent off (5) once the test says so.
    function sendlingStageOf(uint256 id) external view returns (uint8) {
        return _s().gone[id] ? 5 : 4;
    }

    function toyMockSentOff(uint256 id) external {
        _s().gone[id] = true;
    }

    function sendlingTravelHashOf(uint256 id) external view returns (bool, bytes32, uint256) {
        return (true, keccak256(abi.encode(id)), _s().fuel[id]);
    }

    /// @dev Like sendlingFuelCredit; the earned time is recorded for the test to read.
    function sendlingFuelCreditEarned(uint256 id, uint256 amount, uint256 earnedAt) external {
        _s().earnedAt[id] = earnedAt;
        this.sendlingFuelCredit(id, amount);
    }

    function toyMockEarnedAt(uint256 id) external view returns (uint256) {
        return _s().earnedAt[id];
    }

    function sendlingGrantXp(uint256 id, uint256 xp, bytes32) external {
        require(msg.sender == address(this), "diamond only");
        S storage st = _s();
        require(!st.failXp, "xp refused");
        st.granted[id] += xp;
        st.xpCalls += 1;
    }

    function sendlingSetRenter(uint256, uint256, uint64) external view {
        require(msg.sender == address(this), "diamond only");
    }

    /// @dev Like the real hook, it books only SEND that really reached the sendling module's escrow.
    function sendlingFuelCredit(uint256 id, uint256 amount) external {
        require(msg.sender == address(this), "diamond only");
        S storage st = _s();
        require(!st.failFuel, "fuel refused");
        st.fuel[id] += amount;
        uint256 booked;
        // the escrow must hold at least everything credited so far
        for (uint256 i = 1; i < 64; ++i) booked += st.fuel[LibSendlingIds.sendlingId(i)];
        require(LibLedger.balanceOf(LibLedger.escrow("sendlings.sendling"), LibLedger.SEND) >= booked, "fuel not in escrow");
    }

    function sendlingFuelPay(uint256, address, uint256) external view {
        require(msg.sender == address(this), "diamond only");
    }
}

/// @dev TEST ONLY. The wardrobe module's side: per-type caps, a diamond-only mint within them, and switches to make
///      the mint revert, lie (answer without minting) or the view fail.
contract ToyMockWardrobeFacet is IWardrobeView, IWardrobeHooks {
    bytes32 private constant SLOT = keccak256("test.toy.wardrobe");

    struct S {
        mapping(uint256 => uint256) cap;
        mapping(uint256 => uint256) minted;
        bool failMint;
        bool lie;
        bool failView;
        uint256 mints;
        mapping(uint256 => uint64) changed;
    }

    function _s() private pure returns (S storage st) {
        bytes32 slot = SLOT;
        assembly ("memory-safe") {
            st.slot := slot
        }
    }

    function toyMockCap(uint256 typeId, uint256 cap) external {
        _s().cap[typeId] = cap;
    }

    function toyMockWardrobeFail(bool mint, bool lie, bool view_) external {
        S storage st = _s();
        st.failMint = mint;
        st.lie = lie;
        st.failView = view_;
    }

    /// @dev A copy for a player, as a purchase would make one (counts against the cap).
    function toyMockGive(address to, uint256 typeId, uint256 amount) external {
        _mint(to, typeId, amount);
    }

    function toyMockMints() external view returns (uint256) {
        return _s().mints;
    }

    function wardrobeBonusOf(uint256) external pure returns (int256[4] memory mods, uint256 shine) {
        return (mods, shine);
    }

    function wardrobeWornOf(uint256) external pure returns (uint256[16] memory ids) {
        return ids; // nothing worn: the workshop's tests don't dress Sendlings
    }

    function wardrobeKeptOf(uint256) external pure returns (uint256[16] memory ids) {
        return ids;
    }

    function wardrobeKeptBonusOf(uint256) external pure returns (int256[4] memory mods, uint256 shine) {
        return (mods, shine);
    }

    /// @dev When the test says a Sendling's outfit last changed (the Rally's outfit hold reads it).
    function wardrobeStateOf(uint256 id) external view returns (uint64 changedAt, uint256 borrowedSlots) {
        return (_s().changed[id], 0);
    }

    function toyMockOutfitChanged(uint256 id, uint64 at) external {
        _s().changed[id] = at;
    }

    function wardrobeReleaseAll(uint256, address) external pure returns (uint256) {
        return 0;
    }

    function wardrobeMintFor(address to, uint256 typeId, uint256 amount) external {
        require(msg.sender == address(this), "diamond only");
        S storage st = _s();
        require(!st.failMint, "mint refused");
        if (st.lie) return;
        _mint(to, typeId, amount);
        st.mints += 1;
    }

    function wardrobeMintableOf(uint256 typeId) external view returns (uint256) {
        S storage st = _s();
        require(!st.failView, "view refused");
        return st.cap[typeId] - st.minted[typeId];
    }

    function _mint(address to, uint256 typeId, uint256 amount) private {
        S storage st = _s();
        require(st.minted[typeId] + amount <= st.cap[typeId], "past the cap");
        st.minted[typeId] += amount;
        uint256 id = LibSendlingIds.wardrobeId(typeId);
        if (!LibLedger.s().meta[id].set) LibLedger.setMeta(id, "Toy Soldier Cap", "WARDROBE", 0);
        LibLedger.mint(to, id, amount);
    }
}

/// @dev TEST ONLY. Another module of the diamond paying tickets for play through the hook, as a real one would
///      (a self-call).
contract ToyMockCallerFacet {
    function toyCallerEarn(uint256 account, uint256 tickets, bytes32 reason) external {
        IPrizeDrawHooks(address(this)).prizeDrawEarn(account, tickets, reason);
    }

    function toyTestSetUpGame() external {
        LibRhPoints.setUpGame();
    }
}

/**
 * @dev Base of the Sendlings workshop, prizeDraw and rally tests: Season Hall's fixture (test accounts with the
 *      relay, a treasury, season 1 running from T0), the game's Send Power door with the table's kinds, mock
 *      sendling and wardrobe modules, and a caller facet that plays another module. Alice, bob and carol are wallet
 *      Send IDs; alice2 is alice's second wallet.
 */
abstract contract ToyFixture is SeasonsFixture {
    ToyMockSendlingFacet internal sl;
    ToyMockWardrobeFacet internal wr;
    ToyMockCallerFacet internal caller;

    address internal alice;
    address internal bob;
    address internal carol;
    address internal alice2 = makeAddr("alice2");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;

    function setUpToy(bool withSendling, bool withWardrobe) internal {
        setUpToyAt(uint64(T0), withSendling, withWardrobe);
    }

    /// @dev `genesis`: when Season Hall's season 1 starts.
    function setUpToyAt(uint64 genesis, bool withSendling, bool withWardrobe) internal {
        sl = ToyMockSendlingFacet(address(0));
        wr = ToyMockWardrobeFacet(address(0));
        setUpSeasons(genesis);
        cutIn(address(new RhPointsGameFacet()), _one(RhPointsGameFacet.rhAwardGame.selector), address(0), "");
        caller = ToyMockCallerFacet(diamond);
        cutIn(address(new ToyMockCallerFacet()), _callerSelectors(), address(0), "");
        caller.toyTestSetUpGame();
        if (withSendling) cutSendlingMock();
        if (withWardrobe) cutWardrobeMock();
        (aliceId, alice) = open("alice");
        (bobId, bob) = open("bob");
        (carolId, carol) = open("carol");
        t.seasonsTestLink(aliceId, alice2);
    }

    function cutSendlingMock() internal {
        cutIn(address(new ToyMockSendlingFacet()), _sendlingSelectors(), address(0), "");
        sl = ToyMockSendlingFacet(diamond);
    }

    function cutWardrobeMock() internal {
        cutIn(address(new ToyMockWardrobeFacet()), _wardrobeSelectors(), address(0), "");
        wr = ToyMockWardrobeFacet(diamond);
    }

    function cutWorkshop() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        cuts[0] = IDiamond.FacetCut(address(new WorkshopFacet()), ADD, workshopSelectors());
        cuts[1] = IDiamond.FacetCut(address(new WorkshopEggFacet()), ADD, workshopEggSelectors());
        cuts[2] = IDiamond.FacetCut(address(new WorkshopViewFacet()), ADD, workshopViewSelectors());
        cuts[3] = IDiamond.FacetCut(address(new WorkshopAdminFacet()), ADD, workshopAdminSelectors());
        cutIn(cuts, address(new WorkshopInit()), abi.encodeCall(WorkshopInit.initWorkshop, ()));
    }

    function cutPrizeDraw() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new PrizeDrawFacet()), ADD, prizeDrawSelectors());
        cuts[1] = IDiamond.FacetCut(address(new PrizeDrawViewFacet()), ADD, prizeDrawViewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new PrizeDrawAdminFacet()), ADD, prizeDrawAdminSelectors());
        cutIn(cuts, address(new PrizeDrawInit()), abi.encodeCall(PrizeDrawInit.initPrizeDraw, ()));
    }

    function cutRally() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](3);
        cuts[0] = IDiamond.FacetCut(address(new RallyFacet()), ADD, rallySelectors());
        cuts[1] = IDiamond.FacetCut(address(new RallyViewFacet()), ADD, rallyViewSelectors());
        cuts[2] = IDiamond.FacetCut(address(new RallyAdminFacet()), ADD, rallyAdminSelectors());
        cutIn(cuts, address(new RallyInit()), abi.encodeCall(RallyInit.initRally, ()));
    }

    /// @dev The relay (an operator, a relayable selector, one self-call), as rhRelay does it.
    function relay(uint256 account, bytes memory data) internal returns (bytes memory) {
        vm.prank(operator);
        return t.seasonsTestRelay(account, data);
    }

    function points(uint256 account) internal view returns (uint256) {
        return t.seasonsTestPoints(account);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function _callerSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = ToyMockCallerFacet.toyCallerEarn.selector;
        s[1] = ToyMockCallerFacet.toyTestSetUpGame.selector;
    }

    function _sendlingSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](21);
        s[15] = ISendlingView.sendlingKeptShineOf.selector;
        s[16] = ISendlingView.sendlingStageOf.selector;
        s[17] = ToyMockSendlingFacet.toyMockSentOff.selector;
        s[18] = ISendlingView.sendlingTravelHashOf.selector;
        s[19] = ISendlingHooks.sendlingFuelCreditEarned.selector;
        s[20] = ToyMockSendlingFacet.toyMockEarnedAt.selector;
        s[0] = ToyMockSendlingFacet.toyMockSendling.selector;
        s[1] = ToyMockSendlingFacet.toyMockActive.selector;
        s[2] = ToyMockSendlingFacet.toyMockFail.selector;
        s[3] = ToyMockSendlingFacet.toyMockSeen.selector;
        s[4] = ISendlingView.sendlingActiveOf.selector;
        s[5] = ISendlingView.sendlingPlayerOf.selector;
        s[6] = ISendlingView.sendlingTraitsOf.selector;
        s[7] = ISendlingView.sendlingShineOf.selector;
        s[8] = ISendlingView.sendlingFriendshipOf.selector;
        s[9] = ISendlingView.sendlingLevelOf.selector;
        s[10] = ISendlingView.sendlingFuelEarnedOf.selector;
        s[11] = ISendlingHooks.sendlingGrantXp.selector;
        s[12] = ISendlingHooks.sendlingSetRenter.selector;
        s[13] = ISendlingHooks.sendlingFuelCredit.selector;
        s[14] = ISendlingHooks.sendlingFuelPay.selector;
    }

    function _wardrobeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[7] = IWardrobeView.wardrobeKeptOf.selector;
        s[8] = IWardrobeView.wardrobeKeptBonusOf.selector;
        s[9] = IWardrobeView.wardrobeStateOf.selector;
        s[10] = ToyMockWardrobeFacet.toyMockOutfitChanged.selector;
        s[0] = ToyMockWardrobeFacet.toyMockCap.selector;
        s[1] = ToyMockWardrobeFacet.toyMockWardrobeFail.selector;
        s[2] = ToyMockWardrobeFacet.toyMockGive.selector;
        s[3] = ToyMockWardrobeFacet.toyMockMints.selector;
        s[4] = IWardrobeView.wardrobeBonusOf.selector;
        s[5] = IWardrobeHooks.wardrobeMintFor.selector;
        s[6] = IWardrobeHooks.wardrobeMintableOf.selector;
    }

    function workshopSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = WorkshopFacet.workshopRecycle.selector;
        s[1] = WorkshopFacet.workshopBuild.selector;
        s[2] = WorkshopFacet.workshopClaim.selector;
        s[3] = WorkshopFacet.workshopRush.selector;
        s[4] = WorkshopFacet.workshopWithdraw.selector;
    }

    function workshopEggSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = WorkshopEggFacet.workshopCrack.selector;
        s[1] = WorkshopEggFacet.workshopCrackSettle.selector;
        s[2] = WorkshopEggFacet.workshopRestock.selector;
    }

    function workshopViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](13);
        s[0] = WorkshopViewFacet.workshopType.selector;
        s[1] = WorkshopViewFacet.workshopTypes.selector;
        s[2] = WorkshopViewFacet.workshopPool.selector;
        s[3] = WorkshopViewFacet.workshopBuildOf.selector;
        s[4] = WorkshopViewFacet.workshopBuildsOf.selector;
        s[5] = WorkshopViewFacet.workshopRushQuote.selector;
        s[6] = WorkshopViewFacet.workshopCrackOf.selector;
        s[7] = WorkshopViewFacet.workshopTinkerOf.selector;
        s[8] = WorkshopViewFacet.workshopBuildTimeOf.selector;
        s[9] = WorkshopViewFacet.workshopConfig.selector;
        s[10] = WorkshopViewFacet.workshopTotals.selector;
        s[11] = WorkshopViewFacet.workshopBooked.selector;
        s[12] = WorkshopViewFacet.workshopIdsOf.selector;
    }

    function workshopAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = WorkshopAdminFacet.workshopSetTypes.selector;
        s[1] = WorkshopAdminFacet.workshopSetCut.selector;
        s[2] = WorkshopAdminFacet.workshopSetEggYield.selector;
        s[3] = WorkshopAdminFacet.workshopSetEggTable.selector;
        s[4] = WorkshopAdminFacet.workshopSetBuildTimes.selector;
        s[5] = WorkshopAdminFacet.workshopSetRushRate.selector;
        s[6] = WorkshopAdminFacet.workshopSweepStranded.selector;
    }

    function prizeDrawSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[5] = PrizeDrawFacet.prizeDrawCommitSecret.selector;
        s[6] = PrizeDrawFacet.prizeDrawReveal.selector;
        s[0] = PrizeDrawFacet.prizeDrawEnter.selector;
        s[1] = PrizeDrawFacet.prizeDrawCommit.selector;
        s[2] = PrizeDrawFacet.prizeDrawSettle.selector;
        s[3] = PrizeDrawFacet.prizeDrawClaim.selector;
        s[4] = PrizeDrawFacet.prizeDrawEarn.selector;
    }

    function prizeDrawViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[10] = PrizeDrawViewFacet.prizeDrawSecretOf.selector;
        s[0] = PrizeDrawViewFacet.prizeDrawCount.selector;
        s[1] = PrizeDrawViewFacet.prizeDrawGet.selector;
        s[2] = PrizeDrawViewFacet.prizeDrawPrizes.selector;
        s[3] = PrizeDrawViewFacet.prizeDrawTicketsOf.selector;
        s[4] = PrizeDrawViewFacet.prizeDrawEnteredBy.selector;
        s[5] = PrizeDrawViewFacet.prizeDrawWinnerOf.selector;
        s[6] = PrizeDrawViewFacet.prizeDrawWinsOf.selector;
        s[7] = PrizeDrawViewFacet.prizeDrawEntries.selector;
        s[8] = PrizeDrawViewFacet.prizeDrawConfig.selector;
        s[9] = PrizeDrawViewFacet.prizeDrawBooked.selector;
    }

    function prizeDrawAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = PrizeDrawAdminFacet.prizeDrawCreate.selector;
        s[1] = PrizeDrawAdminFacet.prizeDrawGrant.selector;
        s[2] = PrizeDrawAdminFacet.prizeDrawSetEarnCap.selector;
        s[3] = PrizeDrawAdminFacet.prizeDrawReclaim.selector;
        s[4] = PrizeDrawAdminFacet.prizeDrawSweepStranded.selector;
    }

    function rallySelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = RallyFacet.rallySubmit.selector;
        s[1] = RallyFacet.rallyClaim.selector;
        s[2] = RallyFacet.rallySweep.selector;
        s[3] = RallyFacet.rallyDropSentOff.selector;
    }

    function rallyViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](8);
        s[7] = RallyViewFacet.rallyShineCountsFrom.selector;
        s[0] = RallyViewFacet.rallyNow.selector;
        s[1] = RallyViewFacet.rallySeason.selector;
        s[2] = RallyViewFacet.rallyBoard.selector;
        s[3] = RallyViewFacet.rallyStandingOf.selector;
        s[4] = RallyViewFacet.rallyCanSubmit.selector;
        s[5] = RallyViewFacet.rallyShare.selector;
        s[6] = RallyViewFacet.rallyConfig.selector;
    }

    function rallyAdminSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](2);
        s[0] = RallyAdminFacet.rallyFund.selector;
        s[1] = RallyAdminFacet.rallySweepStranded.selector;
    }
}
