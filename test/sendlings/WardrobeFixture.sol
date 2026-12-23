// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SendFixture} from "../base/SendFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {LibRhAccounts, RH_KIND_WALLET, RH_KIND_VOUCHED} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibRhPoints} from "../../contracts/sendrh/libraries/LibRhPoints.sol";
import {RhAccountsFacet} from "../../contracts/sendrh/RhAccountsFacet.sol";
import {RhPointsGameFacet} from "../../contracts/sendrh/RhPointsGameFacet.sol";
import {IWardrobeHooks} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import {WardrobeFacet} from "../../contracts/sendlings/WardrobeFacet.sol";
import {WardrobeLookFacet} from "../../contracts/sendlings/WardrobeLookFacet.sol";
import {WardrobeLendFacet} from "../../contracts/sendlings/WardrobeLendFacet.sol";
import {WardrobeViewFacet} from "../../contracts/sendlings/WardrobeViewFacet.sol";
import {WardrobeAdminFacet} from "../../contracts/sendlings/WardrobeAdminFacet.sol";
import {WardrobeInit} from "../../contracts/sendlings/WardrobeInit.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {LibSeasons} from "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsViewFacet} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {SeasonsInit} from "../../contracts/seasons/SeasonsInit.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/**
 * @dev TEST ONLY. Stands in for rhAccounts and rhPoints through the shared libraries: opens accounts (wallet and
 *      email), links wallets, sanctions, names operators and relayable selectors (through LibRhAccounts'
 *      own `setRelayable`), registers the game's Send Power kinds as RhPointsInit does, and reads points.
 */
contract WardrobeTestFacet {
    function wtOpen(address wallet) external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_WALLET, wallet);
    }

    function wtOpenEmail() external returns (uint256) {
        return LibRhAccounts.create(RH_KIND_VOUCHED, address(0));
    }

    function wtLink(uint256 account, address wallet) external {
        LibRhAccounts.linkWallet(account, wallet);
    }

    function wtUnlink(uint256 account, address wallet) external {
        LibRhAccounts.unlinkWallet(account, wallet);
    }

    function wtSetOperator(address who, bool allowed) external {
        LibRhAccounts.s().operator[who] = allowed;
    }

    function wtSetReadOnly(uint256 account, uint64 until) external {
        LibRhAccounts.s().accounts[account].readOnlyUntil = until;
    }

    function wtSetRelayable(bytes4 selector, bool allowed) external {
        LibRhAccounts.setRelayable(selector, allowed);
    }

    /// @dev A mark forced past setRelayable's checks (which refuse every diamond-only hook): for the hooks' own
    ///      refusal while marked, the second line of defence.
    function wtForceRelayable(bytes4 selector, bool on) external {
        LibRhAccounts.s().relayable[selector] = on;
    }

    function wtSetUpGame() external {
        LibRhPoints.setUpGame();
    }

    function wtPoints(uint256 account) external view returns (uint256) {
        return LibRhPoints.s().points[account];
    }
}

/// @dev TEST ONLY. The prizeDraw module's hook, recording the tickets it is told of; it can be told to refuse
///      (revert) or to burn all its gas, to show the wardrobe never depends on it.
contract MockPrizeDrawFacet {
    bytes32 private constant SLOT = keccak256("send.test.wardrobe.prizedraw");

    struct Store {
        mapping(uint256 => uint256) tickets;
        uint256 calls;
        uint8 mode; // 0 records, 1 reverts, 2 burns its gas
        bytes32 lastReason;
        address lastSender;
    }

    function _s() private pure returns (Store storage st) {
        bytes32 position = SLOT;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function prizeDrawEarn(uint256 account, uint256 tickets, bytes32 reason) external {
        Store storage st = _s();
        if (st.mode == 1) revert("prize draw says no");
        if (st.mode == 2) {
            while (true) st.calls++;
        }
        st.tickets[account] += tickets;
        st.calls++;
        st.lastReason = reason;
        st.lastSender = msg.sender;
    }

    function mockPrizeMode(uint8 mode) external {
        _s().mode = mode;
    }

    function mockPrizeTickets(uint256 account) external view returns (uint256) {
        return _s().tickets[account];
    }

    function mockPrizeLast() external view returns (uint256 calls, bytes32 reason, address sender) {
        Store storage st = _s();
        return (st.calls, st.lastReason, st.lastSender);
    }
}

/// @dev TEST ONLY. Another module (the workshop) minting through the wardrobe's hook by self-call.
contract MockWorkshopFacet {
    function mockWorkshopBuild(address to, uint256 typeId, uint256 amount) external {
        IWardrobeHooks(address(this)).wardrobeMintFor(to, typeId, amount);
    }
}

/**
 * @dev Base of the wardrobe tests: a Send diamond with the test accounts facet, the real `rhRelay`, the game's
 *      Send Power door (RhPointsGameFacet with every kind registered), a stand-in prize draw, Season Hall's real
 *      `seasonItem` view (season 1 starts at the cut), then the wardrobe cut in with WardrobeInit as
 *      lib/world.json does, a small catalogue, and Sendlings as the sendling module mints them (unique ledger
 *      ids, LibSendlingIds.sendlingId): #1 in Alice's wallet, #2 in Bob's, #3 in Erin's vault:
 *        1 Toy Cap       head      common    1000  [0,1,0,0]  for sale
 *        2 Toy Pants     body      common    1000  [0,1,0,0]  for sale
 *        3 Star Shades   eyes      uncommon   500  [1,0,1,0]  for sale
 *        4 Squirt Pistol hand      rare       250  [0,2,0,1]  for sale
 *        5 Tin Shield    left hand epic       100  [0,3,0,1]
 *        6 Robo Pup      pet       legendary   50  [1,1,1,2]  for sale
 *        7 Launch Day    backdrop  common   10000  [0,0,0,0]
 *        8 Comet Crown   head      cosmic       5  [2,2,1,1]  for sale
 *        9 Grin Mask     face      uncommon   500  [-1,0,1,0] for sale
 *      Sets: 1 Toy Soldier [1, 2] (shine 1, [0,1,0,0]); 2 Squirt Slinger [4, 4, 2] (a pistol in each hand; shine 3,
 *      [0,2,0,0]); 3 Castle Guard [1, 5, 4] (shine 2, [1,0,0,0]).
 *      Alice plays with two wallets (alice, alice2), Bob and Carol with one, Erin is an email account with none.
 */
abstract contract WardrobeFixture is SendFixture, IWardrobeEvents {
    // The catalogue's slot names as the tests' shorthand (a type's slots are a mask over the sixteen; FIT_HAND is
    // an either-hand item, its mask the right hand)
    uint8 internal constant FIT_BODY = 0;
    uint8 internal constant FIT_FACE = 1;
    uint8 internal constant FIT_EYES = 2;
    uint8 internal constant FIT_HEAD = 3;
    uint8 internal constant FIT_HAND_LEFT = 4;
    uint8 internal constant FIT_HAND_RIGHT = 5;
    uint8 internal constant FIT_BACK = 6;
    uint8 internal constant FIT_TRAIL = 7;
    uint8 internal constant FIT_PET = 8;
    uint8 internal constant FIT_BACKDROP = 9;
    uint8 internal constant FIT_HAND = 16;
    uint16 internal constant BOTH_HANDS = uint16(1 << 4) | uint16(1 << 5);

    uint256 internal constant T0 = 1_800_000_000;
    uint256 internal constant E18 = 1e18;

    WardrobeFacet internal wardrobe;
    WardrobeLookFacet internal looks;
    WardrobeLendFacet internal lend;
    WardrobeViewFacet internal wview;
    WardrobeAdminFacet internal wadmin;
    WardrobeTestFacet internal t;
    MockPrizeDrawFacet internal prize;
    MockWorkshopFacet internal workshop;
    RhAccountsFacet internal relay;

    address internal alice = makeAddr("alice");
    address internal alice2 = makeAddr("alice2");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal operator = makeAddr("operator");
    address internal stranger = makeAddr("stranger");
    address internal treasury = makeAddr("treasury");
    uint256 internal aliceId;
    uint256 internal bobId;
    uint256 internal carolId;
    uint256 internal erinId;
    address internal escrow;

    // the test catalogue
    uint256 internal constant CAP = 1;
    uint256 internal constant PANTS = 2;
    uint256 internal constant SHADES = 3;
    uint256 internal constant PISTOL = 4;
    uint256 internal constant SHIELD = 5;
    uint256 internal constant PUP = 6;
    uint256 internal constant BACKDROP = 7;
    uint256 internal constant CROWN = 8;
    uint256 internal constant MASK = 9;
    uint256 internal constant SOLDIER = 1;
    uint256 internal constant SLINGER = 2;
    uint256 internal constant GUARD = 3;

    // the slots, in wardrobeWornOf's order
    uint8 internal constant BODY = 0;
    uint8 internal constant FACE = 1;
    uint8 internal constant EYES = 2;
    uint8 internal constant HEAD = 3;
    uint8 internal constant LEFT = 4;
    uint8 internal constant RIGHT = 5;
    uint8 internal constant BACK = 6;
    uint8 internal constant TRAIL = 7;
    uint8 internal constant PET = 8;
    uint8 internal constant BACKDROP_SLOT = 9;

    uint256 internal s1; // Alice's Sendling
    uint256 internal s2; // Bob's
    uint256 internal s3; // Erin's, in her vault

    function setUpWardrobe() internal {
        vm.warp(T0);
        setUpSend();
        cutIn(address(new WardrobeTestFacet()), _testSelectors(), address(0), "");
        t = WardrobeTestFacet(diamond);
        cutIn(address(new RhAccountsFacet()), _one(RhAccountsFacet.rhRelay.selector), address(0), "");
        relay = RhAccountsFacet(diamond);
        cutIn(address(new RhPointsGameFacet()), _one(RhPointsGameFacet.rhAwardGame.selector), address(0), "");
        t.wtSetUpGame();
        cutIn(address(new MockPrizeDrawFacet()), _prizeSelectors(), address(0), "");
        prize = MockPrizeDrawFacet(diamond);
        cutIn(address(new MockWorkshopFacet()), _one(MockWorkshopFacet.mockWorkshopBuild.selector), address(0), "");
        workshop = MockWorkshopFacet(diamond);
        cutIn(address(new SeasonsViewFacet()), _seasonSelectors(), address(new SeasonsInit()), abi.encodeCall(SeasonsInit.initSeasons, (0)));
        t.wtSetOperator(operator, true);
        admin.adminSetTreasury(treasury);

        cutWardrobe();
        escrow = ledger.ledgerEscrowOf(LibWardrobe.MODULE);

        aliceId = t.wtOpen(alice);
        t.wtLink(aliceId, alice2);
        bobId = t.wtOpen(bob);
        carolId = t.wtOpen(carol);
        erinId = t.wtOpenEmail();
        _markRelayable();
        _seedCatalogue();
        s1 = giveSendling(alice, 1);
        s2 = giveSendling(bob, 2);
        s3 = giveSendling(vaultOf(erinId), 3);
    }

    function cutWardrobe() internal {
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](5);
        cuts[0] = IDiamond.FacetCut(address(new WardrobeFacet()), ADD, wardrobeSelectors());
        cuts[1] = IDiamond.FacetCut(address(new WardrobeLookFacet()), ADD, lookSelectors());
        cuts[2] = IDiamond.FacetCut(address(new WardrobeLendFacet()), ADD, lendSelectors());
        cuts[3] = IDiamond.FacetCut(address(new WardrobeViewFacet()), ADD, viewSelectors());
        cuts[4] = IDiamond.FacetCut(address(new WardrobeAdminFacet()), ADD, adminWardrobeSelectors());
        cutIn(cuts, address(new WardrobeInit()), abi.encodeCall(WardrobeInit.initWardrobe, ()));
        wardrobe = WardrobeFacet(diamond);
        looks = WardrobeLookFacet(diamond);
        lend = WardrobeLendFacet(diamond);
        wview = WardrobeViewFacet(diamond);
        wadmin = WardrobeAdminFacet(diamond);
    }

    /// @dev The relayable moves, as lib/seeds/wardrobe.ts marks them.
    function _markRelayable() internal {
        bytes4[10] memory sel = [
            WardrobeFacet.wardrobeEquip.selector,
            WardrobeFacet.wardrobeUnequip.selector,
            WardrobeFacet.wardrobeWithdraw.selector,
            WardrobeLookFacet.wardrobeSaveLook.selector,
            WardrobeLookFacet.wardrobeWearLook.selector,
            WardrobeLookFacet.wardrobeRenameLook.selector,
            WardrobeLookFacet.wardrobeDeleteLook.selector,
            WardrobeLendFacet.wardrobeReturn.selector,
            WardrobeLendFacet.wardrobeReclaim.selector,
            WardrobeLendFacet.wardrobeTakeFreeLoan.selector
        ];
        for (uint256 i; i < sel.length; ++i) t.wtSetRelayable(sel[i], true);
    }

    function _seedCatalogue() internal {
        WardrobeTypeInput[] memory ts = new WardrobeTypeInput[](9);
        ts[0] = _type(CAP, "Toy Cap", FIT_HEAD, 0, 1000, [int8(0), 1, 0, 0], true);
        ts[1] = _type(PANTS, "Toy Pants", FIT_BODY, 0, 1000, [int8(0), 1, 0, 0], true);
        ts[2] = _type(SHADES, "Star Shades", FIT_EYES, 1, 500, [int8(1), 0, 1, 0], true);
        ts[3] = _type(PISTOL, "Squirt Pistol", FIT_HAND, 2, 250, [int8(0), 2, 0, 1], true);
        ts[4] = _type(SHIELD, "Tin Shield", FIT_HAND_LEFT, 3, 100, [int8(0), 3, 0, 1], false);
        ts[5] = _type(PUP, "Robo Pup", FIT_PET, 4, 50, [int8(1), 1, 1, 2], true);
        ts[6] = _type(BACKDROP, "Launch Day", FIT_BACKDROP, 0, 10_000, [int8(0), 0, 0, 0], false);
        ts[7] = _type(CROWN, "Comet Crown", FIT_HEAD, 5, 5, [int8(2), 2, 1, 1], true);
        ts[8] = _type(MASK, "Grin Mask", FIT_FACE, 1, 500, [int8(-1), 0, 1, 0], true);
        wadmin.wardrobeAdminAddTypes(ts);
        WardrobeSetInput[] memory ss = new WardrobeSetInput[](3);
        ss[0] = _set(SOLDIER, "Toy Soldier", _pieces2(CAP, PANTS), 1, [int8(0), 1, 0, 0]);
        ss[1] = _set(SLINGER, "Squirt Slinger", _pieces3(PISTOL, PISTOL, PANTS), 3, [int8(0), 2, 0, 0]);
        ss[2] = _set(GUARD, "Castle Guard", _pieces3(CAP, SHIELD, PISTOL), 2, [int8(1), 0, 0, 0]);
        wadmin.wardrobeAdminAddSets(ss);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function _type(uint256 id, string memory name, uint8 fit, uint8 tier, uint32 supply, int8[4] memory mods, bool forSale)
        internal
        pure
        returns (WardrobeTypeInput memory)
    {
        bool either = fit == FIT_HAND;
        uint16 slots = either ? uint16(1) << 5 : uint16(1) << fit;
        return _typeSlots(id, name, slots, either, tier, supply, mods, forSale);
    }

    /// @dev A type that fills `slots` (a mask over the sixteen; `eitherHand` with the right hand alone).
    function _typeSlots(uint256 id, string memory name, uint16 slots, bool eitherHand, uint8 tier, uint32 supply, int8[4] memory mods, bool forSale)
        internal
        pure
        returns (WardrobeTypeInput memory)
    {
        return WardrobeTypeInput({id: id, name: name, slots: slots, eitherHand: eitherHand, tier: tier, maxSupply: supply, mods: mods, forSale: forSale});
    }

    function _set(uint256 id, string memory name, uint16[] memory pieces, uint8 shine, int8[4] memory mods)
        internal
        pure
        returns (WardrobeSetInput memory)
    {
        return WardrobeSetInput({id: id, name: name, pieces: pieces, shine: shine, mods: mods});
    }

    function _pieces2(uint256 a, uint256 b) internal pure returns (uint16[] memory p) {
        p = new uint16[](2);
        p[0] = uint16(a);
        p[1] = uint16(b);
    }

    function _pieces3(uint256 a, uint256 b, uint256 c) internal pure returns (uint16[] memory p) {
        p = new uint16[](3);
        p[0] = uint16(a);
        p[1] = uint16(b);
        p[2] = uint16(c);
    }

    function _types1(WardrobeTypeInput memory x) internal pure returns (WardrobeTypeInput[] memory l) {
        l = new WardrobeTypeInput[](1);
        l[0] = x;
    }

    function _sets1(WardrobeSetInput memory x) internal pure returns (WardrobeSetInput[] memory l) {
        l = new WardrobeSetInput[](1);
        l[0] = x;
    }

    function _ids1(uint256 a) internal pure returns (uint256[] memory l) {
        l = new uint256[](1);
        l[0] = a;
    }

    function lid(uint256 typeId) internal pure returns (uint256) {
        return LibWardrobe.ledgerId(typeId);
    }

    /// @dev The owner mints `amount` copies of `typeId` to `to`.
    function give(address to, uint256 typeId, uint256 amount) internal {
        wadmin.wardrobeAdminMint(to, typeId, amount);
    }

    /// @dev The borrower Send ID `account` takes free loan `loanId` (by its wallet, or relayed for one with none).
    function takeFree(uint256 account, uint256 loanId) internal {
        address w = account == aliceId ? alice : account == bobId ? bob : account == carolId ? carol : address(0);
        if (w != address(0)) {
            vm.prank(w);
            lend.wardrobeTakeFreeLoan(loanId);
        } else {
            vm.prank(operator);
            relay.rhRelay(account, abi.encodeCall(WardrobeLendFacet.wardrobeTakeFreeLoan, (loanId)));
        }
    }

    /// @dev The last loan made (wardrobeConfig's count).
    function lastLoan() internal view returns (uint256) {
        return wview.wardrobeConfig().loans;
    }

    /// @dev `wallet` puts a copy of wardrobe type `typeId` on Sendling `sid` in `slot`.
    function equip(address wallet, uint256 sid, uint8 slot, uint256 typeId) internal {
        vm.prank(wallet);
        wardrobe.wardrobeEquip(sid, slot, lid(typeId));
    }

    /// @dev What Sendling `sid` wears that counts now, as wardrobe type ids (Season items as their ledger ids).
    function wornOf(uint256 sid) internal view returns (uint256[16] memory w) {
        uint256[16] memory ids = wview.wardrobeWornOf(sid);
        for (uint256 i; i < 16; ++i) w[i] = ids[i] != 0 && LibSendlingIds.isWardrobe(ids[i]) ? LibSendlingIds.wardrobeTypeOf(ids[i]) : ids[i];
    }

    function bonus(uint256 sid) internal view returns (int256[4] memory mods, uint256 shine) {
        return wview.wardrobeBonusOf(sid);
    }

    /// @dev A Sendling as the sendling module mints it: a unique ledger id in its collection.
    function giveSendling(address to, uint256 serial) internal returns (uint256 id) {
        id = LibSendlingIds.sendlingId(serial);
        mintTo(to, id, 1);
    }

    /// @dev A Send ID's vault (Season Hall's).
    function vaultOf(uint256 account) internal pure returns (address) {
        return LibSeasons.vaultOf(account);
    }

    /// @dev Season 1's item `week`/`idx` (idx 0 head, 1 face, 2 back, 3 trail; 252..255 crowns of week 13).
    function seasonItemId(uint256 week, uint256 idx) internal pure returns (uint256) {
        return (1 << 16) | (week << 8) | idx;
    }

    /// @dev The piece the wardrobe takes for a Season item: its ledger id (kind 9).
    function seasonPiece(uint256 week, uint256 idx) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_SEASON, seasonItemId(week, idx));
    }

    /// @dev One Season item token to `to`, as a claim or a Bazaar purchase leaves it.
    function giveSeason(address to, uint256 week, uint256 idx) internal returns (uint256 piece) {
        piece = seasonPiece(week, idx);
        mintTo(to, piece, 1);
    }

    /// @dev The operator relays `data` for `account` through the real rhRelay.
    function relayAs(uint256 account, bytes memory data) internal returns (bytes memory) {
        vm.prank(operator);
        return relay.rhRelay(account, data);
    }

    function points(uint256 account) internal view returns (uint256) {
        return t.wtPoints(account);
    }

    function noItems() internal pure returns (uint256[16] memory items) {}

    // ------------------------------------------------------------------
    // selectors
    // ------------------------------------------------------------------

    function wardrobeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = WardrobeFacet.wardrobeBuy.selector;
        s[1] = WardrobeFacet.wardrobeEquip.selector;
        s[2] = WardrobeFacet.wardrobeUnequip.selector;
        s[3] = WardrobeFacet.wardrobeWithdraw.selector;
        s[4] = WardrobeFacet.wardrobeMintFor.selector;
        s[5] = WardrobeFacet.wardrobeMintableOf.selector;
        s[6] = WardrobeFacet.wardrobeReleaseAll.selector;
    }

    function lookSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = WardrobeLookFacet.wardrobeSaveLook.selector;
        s[1] = WardrobeLookFacet.wardrobeWearLook.selector;
        s[2] = WardrobeLookFacet.wardrobeRenameLook.selector;
        s[3] = WardrobeLookFacet.wardrobeDeleteLook.selector;
        s[4] = WardrobeLookFacet.wardrobeBuyLookRoom.selector;
    }

    function lendSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](5);
        s[0] = WardrobeLendFacet.wardrobeLend.selector;
        s[1] = WardrobeLendFacet.wardrobeAcceptLoan.selector;
        s[2] = WardrobeLendFacet.wardrobeReturn.selector;
        s[3] = WardrobeLendFacet.wardrobeReclaim.selector;
        s[4] = WardrobeLendFacet.wardrobeTakeFreeLoan.selector;
    }

    function viewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](26);
        s[22] = WardrobeViewFacet.wardrobeKeptOf.selector;
        s[23] = WardrobeViewFacet.wardrobeKeptBonusOf.selector;
        s[24] = WardrobeViewFacet.wardrobeStateOf.selector;
        s[25] = WardrobeViewFacet.wardrobeHoldingsOf.selector;
        s[0] = WardrobeViewFacet.wardrobeConfig.selector;
        s[1] = WardrobeViewFacet.wardrobeType.selector;
        s[2] = WardrobeViewFacet.wardrobeTypes.selector;
        s[3] = WardrobeViewFacet.wardrobeSet.selector;
        s[4] = WardrobeViewFacet.wardrobeSets.selector;
        s[5] = WardrobeViewFacet.wardrobeLedgerId.selector;
        s[6] = WardrobeViewFacet.wardrobeSeasonPiece.selector;
        s[7] = WardrobeViewFacet.wardrobeWornOf.selector;
        s[8] = WardrobeViewFacet.wardrobeLoadoutOf.selector;
        s[9] = WardrobeViewFacet.wardrobeLoadoutsOf.selector;
        s[10] = WardrobeViewFacet.wardrobeBonusOf.selector;
        s[11] = WardrobeViewFacet.wardrobeSetsWornOf.selector;
        s[12] = WardrobeViewFacet.wardrobeSetsDoneOf.selector;
        s[13] = WardrobeViewFacet.wardrobeLooksOf.selector;
        s[14] = WardrobeViewFacet.wardrobeLook.selector;
        s[15] = WardrobeViewFacet.wardrobeVaultOf.selector;
        s[16] = WardrobeViewFacet.wardrobeHeldOf.selector;
        s[17] = WardrobeViewFacet.wardrobeLoan.selector;
        s[18] = WardrobeViewFacet.wardrobeLoanWornAt.selector;
        s[19] = WardrobeViewFacet.wardrobeLoansOf.selector;
        s[20] = WardrobeViewFacet.wardrobeLentOf.selector;
        s[21] = WardrobeViewFacet.wardrobeEscrowBooks.selector;
    }

    function adminWardrobeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = WardrobeAdminFacet.wardrobeAdminAddTypes.selector;
        s[1] = WardrobeAdminFacet.wardrobeAdminAddSets.selector;
        s[2] = WardrobeAdminFacet.wardrobeAdminSetForSale.selector;
        s[3] = WardrobeAdminFacet.wardrobeAdminSetMaxSupply.selector;
        s[4] = WardrobeAdminFacet.wardrobeAdminSetTypePrice.selector;
        s[5] = WardrobeAdminFacet.wardrobeAdminSetTierPrice.selector;
        s[6] = WardrobeAdminFacet.wardrobeAdminSetArt.selector;
        s[7] = WardrobeAdminFacet.wardrobeAdminSetLookFee.selector;
        s[8] = WardrobeAdminFacet.wardrobeAdminMint.selector;
        s[9] = WardrobeAdminFacet.wardrobeAdminSweepStranded.selector;
    }

    function _testSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](10);
        s[0] = WardrobeTestFacet.wtOpen.selector;
        s[1] = WardrobeTestFacet.wtOpenEmail.selector;
        s[2] = WardrobeTestFacet.wtLink.selector;
        s[3] = WardrobeTestFacet.wtUnlink.selector;
        s[4] = WardrobeTestFacet.wtSetOperator.selector;
        s[5] = WardrobeTestFacet.wtSetReadOnly.selector;
        s[6] = WardrobeTestFacet.wtSetRelayable.selector;
        s[7] = WardrobeTestFacet.wtSetUpGame.selector;
        s[8] = WardrobeTestFacet.wtPoints.selector;
        s[9] = WardrobeTestFacet.wtForceRelayable.selector;
    }

    function _seasonSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](1);
        s[0] = SeasonsViewFacet.seasonItem.selector;
    }

    function _prizeSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](4);
        s[0] = MockPrizeDrawFacet.prizeDrawEarn.selector;
        s[1] = MockPrizeDrawFacet.mockPrizeMode.selector;
        s[2] = MockPrizeDrawFacet.mockPrizeTickets.selector;
        s[3] = MockPrizeDrawFacet.mockPrizeLast.selector;
    }
}
