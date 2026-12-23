// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {ToyFixture} from "./ToyFixture.sol";
import {SeasonsTestNotRelayable} from "../seasons/SeasonsFixture.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {LibRhAccounts, RhNoAccount, RhReadOnly} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";
import {WorkshopFacet} from "../../contracts/sendlings/WorkshopFacet.sol";
import {WorkshopEggFacet} from "../../contracts/sendlings/WorkshopEggFacet.sol";
import {WorkshopViewFacet} from "../../contracts/sendlings/WorkshopViewFacet.sol";
import {WorkshopAdminFacet} from "../../contracts/sendlings/WorkshopAdminFacet.sol";
import {WorkshopInit} from "../../contracts/sendlings/WorkshopInit.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import "../../contracts/sendlings/libraries/LibWorkshop.sol";

/// @dev The Toy Workshop: recycling, building, Tinkering, rushing, Capsule Eggs, the owner's bounded levers, the
///      pause and the books, with mock sendling and wardrobe modules (ISendlings.sol).
contract WorkshopTest is ToyFixture, IWorkshopEvents {
    WorkshopFacet internal ws;
    WorkshopEggFacet internal eggs;
    WorkshopViewFacet internal wv;
    WorkshopAdminFacet internal wa;
    address internal esc;

    // the test catalogue: (type, slot, tier, egg prize)
    uint256 internal constant CAP = 1; // head, common
    uint256 internal constant PANTS = 2; // body, common
    uint256 internal constant SNOW_CAP = 4; // head, uncommon
    uint256 internal constant PHONE = 7; // hand, rare, sold in the shop (not an egg prize)
    uint256 internal constant MITT = 8; // left hand, rare
    uint256 internal constant PUP = 20; // pet, common
    uint256 internal constant CROWN = 30; // head, legendary
    uint256 internal constant STAR = 31; // head, cosmic

    function setUp() public {
        setUpToy(true, true);
        _workshop();
    }

    function _workshop() internal {
        cutWorkshop();
        ws = WorkshopFacet(diamond);
        eggs = WorkshopEggFacet(diamond);
        wv = WorkshopViewFacet(diamond);
        wa = WorkshopAdminFacet(diamond);
        esc = ledger.ledgerEscrowOf(LibWorkshop.MODULE);
        uint256[] memory ids = new uint256[](8);
        uint8[] memory slots = new uint8[](8);
        uint8[] memory tiers = new uint8[](8);
        bool[] memory prize = new bool[](8);
        (ids[0], slots[0], tiers[0], prize[0]) = (CAP, 0, 0, true);
        (ids[1], slots[1], tiers[1], prize[1]) = (PANTS, 3, 0, true);
        (ids[2], slots[2], tiers[2], prize[2]) = (SNOW_CAP, 0, 1, true);
        (ids[3], slots[3], tiers[3], prize[3]) = (PHONE, 4, 2, false);
        (ids[4], slots[4], tiers[4], prize[4]) = (MITT, 5, 2, true);
        (ids[5], slots[5], tiers[5], prize[5]) = (PUP, 6, 0, true);
        (ids[6], slots[6], tiers[6], prize[6]) = (CROWN, 0, 4, true);
        (ids[7], slots[7], tiers[7], prize[7]) = (STAR, 0, 5, true);
        wa.workshopSetTypes(ids, slots, tiers, prize);
        if (address(wr) != address(0)) {
            for (uint256 i; i < 8; ++i) wr.toyMockCap(ids[i], 1000);
        }
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function copy(uint256 typeId) internal pure returns (uint256) {
        return LibSendlingIds.wardrobeId(typeId);
    }

    function pellets() internal pure returns (uint256) {
        return LibSendlingIds.workshopId(LibSendlingIds.PELLETS);
    }

    function spark() internal pure returns (uint256) {
        return LibSendlingIds.workshopId(LibSendlingIds.SPARK);
    }

    /// @dev Everything a build of `typeId` takes, minted straight to `to` (the materials, no stock).
    function kit(address to, uint256 typeId) internal {
        WorkshopTypeView memory v = wv.workshopType(typeId);
        mintTo(to, pellets(), v.pellets);
        mintTo(to, v.coreId, 1);
        mintTo(to, v.blueprintId, 1);
        if (v.spark) mintTo(to, spark(), 1);
    }

    function build(address who, uint256 typeId) internal returns (uint256 id) {
        vm.prank(who);
        id = ws.workshopBuild(typeId);
    }

    function recycle(address who, uint256 typeId, uint256 amount) internal returns (uint256 p, uint256 e) {
        vm.prank(who);
        return ws.workshopRecycle(typeId, amount);
    }

    function crack(address who, uint256 tier) internal returns (uint256 id) {
        mintTo(who, LibSendlingIds.eggId(tier), 1);
        vm.prank(who);
        id = eggs.workshopCrack(tier);
    }

    function settle(uint256 crackId) internal returns (uint8) {
        WorkshopCrackView memory c = wv.workshopCrackOf(crackId);
        if (block.number < c.commitBlock + 2) vm.roll(c.commitBlock + 2);
        return eggs.workshopCrackSettle(crackId);
    }

    function soldOut(uint256 typeId) internal {
        uint256 left = wv.workshopType(typeId).set ? _left(typeId) : 0;
        if (left != 0) wr.toyMockGive(stranger, typeId, left);
    }

    /// @dev The owner raises the type's supply cap (the wardrobe can mint it again).
    function restock(uint256 typeId) internal {
        wr.toyMockCap(typeId, 1_000_000);
    }

    function _left(uint256 typeId) private view returns (uint256) {
        (bool ok, bytes memory ret) = diamond.staticcall(abi.encodeWithSignature("wardrobeMintableOf(uint256)", typeId));
        return ok ? abi.decode(ret, (uint256)) : 0;
    }

    /// @dev No egg progress at any tier: the loop rule then lets a test set any valid egg table.
    function quietEggs() internal {
        for (uint8 t; t < 6; ++t) wa.workshopSetEggYield(t, 0);
    }

    function assertBooks(uint256 id) internal view {
        (uint256 booked, uint256 held) = wv.workshopBooked(id);
        assertEq(held, booked, "escrow == booked");
    }

    /// @dev The test's own price list (written here, never read from the contracts): the Toy Pellets a build of each
    ///      tier takes, the measure the egg tests value a prize with.
    function priceOf(uint256 tier) internal pure returns (uint256) {
        uint256[6] memory p = [uint256(100), 300, 1_300, 5_300, 25_000, 130_000];
        return p[tier];
    }

    /// @dev What an egg of `row` is worth by the test's prices (× 10,000): Σ row × price.
    function worthOf(uint16[6] memory row) internal pure returns (uint256 w) {
        for (uint256 t; t < 6; ++t) w += uint256(row[t]) * priceOf(t);
    }

    /// @dev The tier an on-time settle of `crackId` rolls, worked out here the way the facet does (the hash of the
    ///      block after its commit, against the crack's own row): call it once that hash exists.
    function rolledTier(uint256 crackId) internal view returns (uint8) {
        WorkshopCrackView memory c = wv.workshopCrackOf(crackId);
        bytes32 hash = blockhash(uint256(c.commitBlock) + 1);
        assertTrue(hash != bytes32(0), "the seed block is still readable");
        uint256 roll = uint256(keccak256(abi.encode(hash, keccak256(abi.encode("workshop.crack.tier", crackId))))) % 10_000;
        uint256 acc;
        for (uint8 t; t < 6; ++t) {
            acc += c.row[t];
            if (roll < acc) return t;
        }
        return 5;
    }

    /// @dev One settled crack as a test reads it.
    struct Hatch {
        uint256 id;
        uint8 rolled; // the tier its roll landed in
        uint8 state;
        uint8 prizeTier;
        uint256 typeId;
        uint256 pellets;
    }

    /// @dev `batches` × `per` eggs of `eggTier` cracked by `who`, one batch a block from `start`, all of them before
    ///      the first is settled (a bot cracking a whole batch inside a window); then every one settled on time, in
    ///      crack order.
    function crackAll(address who, uint8 eggTier, uint256 batches, uint256 per, uint256 start) internal returns (Hatch[] memory xs) {
        return crackAll(who, eggTier, batches, per, start, true);
    }

    /// @dev As above; `mint` false cracks eggs `who` already holds (earned by a loop).
    function crackAll(address who, uint8 eggTier, uint256 batches, uint256 per, uint256 start, bool mint)
        internal
        returns (Hatch[] memory xs)
    {
        xs = new Hatch[](batches * per);
        for (uint256 b; b < batches; ++b) {
            vm.roll(start + b);
            for (uint256 k; k < per; ++k) {
                if (mint) {
                    xs[b * per + k].id = crack(who, eggTier);
                } else {
                    vm.prank(who);
                    xs[b * per + k].id = eggs.workshopCrack(eggTier);
                }
            }
        }
        vm.roll(start + batches + 1);
        for (uint256 i; i < xs.length; ++i) settleOne(xs[i]);
    }

    /// @dev Settles `x.id` on time and reads what it did into `x` (its rolled tier first, while the hash is readable).
    function settleOne(Hatch memory x) internal {
        x.rolled = rolledTier(x.id);
        x.state = eggs.workshopCrackSettle(x.id);
        WorkshopCrackView memory c = wv.workshopCrackOf(x.id);
        x.prizeTier = c.prizeTier;
        x.typeId = c.typeId;
        x.pellets = c.pellets;
    }

    /// @dev Checks every hatch against the tier its roll landed in, by the test's prices: never the egg back, never
    ///      worth more than the rolled tier, and a roll worth the same whichever crack made it. Returns each roll's worth
    ///      as met, the total realized and the total the rolls were worth.
    function rollWorths(Hatch[] memory xs)
        internal
        pure
        returns (uint256[6] memory val, bool[6] memory seen, uint256 realized, uint256 rolls)
    {
        for (uint256 i; i < xs.length; ++i) {
            Hatch memory x = xs[i];
            assertTrue(x.state != LibWorkshop.CRACK_RETURNED, "never the egg back to roll again");
            assertTrue(x.state == LibWorkshop.CRACK_WON || x.state == LibWorkshop.CRACK_PAID, "settled");
            uint256 v = x.state == LibWorkshop.CRACK_WON ? priceOf(x.prizeTier) : x.pellets;
            assertLe(v, priceOf(x.rolled), "never more than the rolled tier is worth");
            if (seen[x.rolled]) assertEq(v, val[x.rolled], "a roll is worth the same whichever crack made it");
            (seen[x.rolled], val[x.rolled]) = (true, v);
            realized += v;
            rolls += priceOf(x.rolled);
        }
    }

    /// @dev An egg's exact expected worth over every roll of `row` (× 10,000), from what each roll was met paying.
    function expectedWorth(uint16[6] memory row, uint256[6] memory val, bool[6] memory seen) internal pure returns (uint256 ev) {
        for (uint256 t; t < 6; ++t) {
            if (row[t] == 0) continue;
            assertTrue(seen[t], "every roll of the row was met");
            ev += uint256(row[t]) * val[t];
        }
    }

    /// @dev Marks every egg prize of tiers 0..k sold out the way a settle does when it meets them (an on-time cosmic
    ///      crack forced onto tier k walks down through every one of them and pays), then puts the cosmic row back.
    function markSoldOut(uint8 k) internal {
        uint16[6] memory keep = wv.workshopConfig().eggTable[5];
        uint16[6] memory row;
        row[k] = 10_000;
        wa.workshopSetEggTable(5, row);
        assertEq(settle(crack(bob, 5)), LibWorkshop.CRACK_PAID, "tiers 0..k really are sold out");
        wa.workshopSetEggTable(5, keep);
    }

    /// @dev What an on-time crack whose roll lands in `tier` hatches or pays, by the test's prices, with the pools as
    ///      they are (a cosmic crack forced onto that tier; the cosmic row goes back after).
    function onTimeWorth(uint8 tier) internal returns (uint256) {
        uint16[6] memory keep = wv.workshopConfig().eggTable[5];
        uint16[6] memory row;
        row[tier] = 10_000;
        wa.workshopSetEggTable(5, row);
        uint256 id = crack(bob, 5);
        uint8 state = settle(id);
        wa.workshopSetEggTable(5, keep);
        WorkshopCrackView memory c = wv.workshopCrackOf(id);
        if (state == LibWorkshop.CRACK_WON) return priceOf(c.prizeTier);
        assertEq(state, LibWorkshop.CRACK_PAID);
        return c.pellets;
    }

    // ------------------------------------------------------------------
    // the cut and the init
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaults() public view {
        WorkshopConfigView memory c = wv.workshopConfig();
        assertEq(c.cutBps, 1_000);
        assertEq(c.rushRate, 1e17);
        assertEq(c.buildTime[0], 65_844);
        assertEq(c.buildTime[5], 16_000_000);
        assertEq(c.eggBps[0], 600);
        assertEq(c.eggBps[5], 2_100);
        uint16[6] memory want = [uint16(699), 1_033, 1_427, 1_754, 2_179, 2_495];
        for (uint256 t; t < 6; ++t) {
            assertEq(c.eggBpsLimit[t], want[t], "the loop rule's limit at the defaults");
            assertLt(c.eggBps[t], c.eggBpsLimit[t], "the defaults keep the loop costing more than it pays");
        }
        assertEq(c.pelletCost[0], 100);
        assertEq(c.pelletYield[0], 90);
        assertEq(c.pelletYield[5], 117_000);
        assertEq(c.escrow, esc);
        assertEq(c.treasury, treasury);
        assertEq(c.typeCount, 8);
        assertEq(c.poolSize[0], 3); // cap, pants, pup
        assertEq(c.poolSize[2], 1); // the mitt (the phone is sold in the shop)
        for (uint256 e; e < 6; ++e) {
            uint256 sum;
            for (uint256 p; p < 6; ++p) {
                sum += c.eggTable[e][p];
                if (p > e + 1) assertEq(c.eggTable[e][p], 0, "nothing above the next tier");
            }
            assertEq(sum, 10_000, "every row sums to 10,000");
        }
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        WorkshopInit init = new WorkshopInit();
        vm.expectRevert(NotDelegatecalled.selector);
        init.initWorkshop();
        vm.expectRevert(WorkshopAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(WorkshopInit.initWorkshop, ()));
    }

    // ------------------------------------------------------------------
    // types
    // ------------------------------------------------------------------

    function test_TypesAreSetOnceWithinBounds() public {
        uint256[] memory ids = new uint256[](1);
        uint8[] memory slots = new uint8[](1);
        uint8[] memory tiers = new uint8[](1);
        bool[] memory prize = new bool[](1);
        ids[0] = CAP;
        vm.expectRevert(abi.encodeWithSelector(WorkshopTypeAlreadySet.selector, CAP));
        wa.workshopSetTypes(ids, slots, tiers, prize);
        ids[0] = 0;
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadType.selector, 0, 0, 0));
        wa.workshopSetTypes(ids, slots, tiers, prize);
        ids[0] = 0x10000;
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadType.selector, 0x10000, 0, 0));
        wa.workshopSetTypes(ids, slots, tiers, prize);
        (ids[0], slots[0]) = (99, 8);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadType.selector, 99, 8, 0));
        wa.workshopSetTypes(ids, slots, tiers, prize);
        (slots[0], tiers[0]) = (0, 6);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadType.selector, 99, 0, 6));
        wa.workshopSetTypes(ids, slots, tiers, prize);
        vm.expectRevert(WorkshopLengthMismatch.selector);
        wa.workshopSetTypes(ids, new uint8[](2), tiers, prize);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBatchTooLarge.selector, 0, 100));
        wa.workshopSetTypes(new uint256[](0), new uint8[](0), new uint8[](0), new bool[](0));
        vm.expectRevert(abi.encodeWithSelector(WorkshopBatchTooLarge.selector, 101, 100));
        wa.workshopSetTypes(new uint256[](101), new uint8[](101), new uint8[](101), new bool[](101));
        tiers[0] = 3;
        vm.prank(alice);
        vm.expectRevert();
        wa.workshopSetTypes(ids, slots, tiers, prize);
        wa.workshopSetTypes(ids, slots, tiers, prize);
        assertTrue(wv.workshopType(99).set);
        assertEq(wv.workshopType(99).tier, 3);
    }

    function test_AnEggPoolHoldsAtMost128Types() public {
        for (uint256 b; b < 2; ++b) {
            uint256 n = b == 0 ? 100 : 28;
            uint256[] memory ids = new uint256[](n);
            uint8[] memory slots = new uint8[](n);
            uint8[] memory tiers = new uint8[](n);
            bool[] memory prize = new bool[](n);
            for (uint256 i; i < n; ++i) {
                ids[i] = 1000 + b * 100 + i;
                tiers[i] = 3;
                prize[i] = true;
            }
            wa.workshopSetTypes(ids, slots, tiers, prize);
        }
        assertEq(wv.workshopPool(3).length, 128);
        uint256[] memory one = new uint256[](1);
        uint8[] memory s1 = new uint8[](1);
        uint8[] memory t1 = new uint8[](1);
        bool[] memory p1 = new bool[](1);
        (one[0], t1[0], p1[0]) = (2000, 3, true);
        vm.expectRevert(abi.encodeWithSelector(WorkshopPoolFull.selector, 3));
        wa.workshopSetTypes(one, s1, t1, p1);
        p1[0] = false; // not an egg prize: no room needed
        wa.workshopSetTypes(one, s1, t1, p1);
    }

    // ------------------------------------------------------------------
    // recycling
    // ------------------------------------------------------------------

    function test_RecycleStocksTheCopiesAndMintsTheMaterials() public {
        wr.toyMockGive(alice, CAP, 18);
        vm.expectEmit(true, true, true, true, diamond);
        emit WorkshopRecycled(aliceId, alice, CAP, 3, 270, 0);
        (uint256 p, uint256 e) = recycle(alice, CAP, 3);
        assertEq(p, 270);
        assertEq(e, 0);
        assertEq(bal(alice, copy(CAP)), 15);
        assertEq(bal(esc, copy(CAP)), 3);
        assertEq(wv.workshopType(CAP).stock, 3);
        assertEq(bal(alice, pellets()), 270);
        assertEq(bal(alice, LibSendlingIds.blueprintId(CAP)), 3);
        assertEq(bal(alice, LibSendlingIds.coreId(0, 0)), 3);
        assertEq(wv.workshopTinkerOf(aliceId).eggProgress[0], 1_800);
        assertEq(wv.workshopTinkerOf(aliceId).xp, 6);
        // the seventeenth copy completes an egg (600 basis points a common copy)
        (, e) = recycle(alice, CAP, 14);
        assertEq(e, 1);
        assertEq(bal(alice, LibSendlingIds.eggId(0)), 1);
        assertEq(wv.workshopTinkerOf(aliceId).eggProgress[0], 200);
        // the ledger names what it minted
        assertEq(ledger.name(pellets()), "Toy Pellets");
        assertEq(ledger.symbol(pellets()), "PELLET");
        assertEq(ledger.name(LibSendlingIds.blueprintId(CAP)), "Blueprint: Toy Soldier Cap");
        assertEq(ledger.name(LibSendlingIds.coreId(0, 0)), "Spring Core (head, common)");
        assertEq(ledger.name(LibSendlingIds.eggId(0)), "Capsule Egg (common)");
        assertBooks(copy(CAP));
        assertGt(points(aliceId), 0, "recycling earns Send Power");
        (uint256 recycled,,,,,) = wv.workshopTotals();
        assertEq(recycled, 17);
    }

    function test_RecycleNamesABlueprintByTypeWhenTheCopyIsUnnamed() public {
        mintTo(alice, copy(PANTS), 1); // a copy the wardrobe never named
        recycle(alice, PANTS, 1);
        assertEq(ledger.name(LibSendlingIds.blueprintId(PANTS)), "Blueprint #2");
    }

    function test_BothHandsShareTheHandsCore() public {
        wr.toyMockGive(alice, MITT, 1);
        recycle(alice, MITT, 1);
        assertEq(bal(alice, LibSendlingIds.coreId(4, 2)), 1);
        assertEq(ledger.name(LibSendlingIds.coreId(4, 2)), "Spring Core (hand, rare)");
        assertEq(wv.workshopType(MITT).coreId, LibSendlingIds.coreId(4, 2));
    }

    function test_RecycleRefusals() public {
        wr.toyMockGive(alice, CAP, 30);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadAmount.selector, 0, 25));
        ws.workshopRecycle(CAP, 0);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadAmount.selector, 26, 25));
        ws.workshopRecycle(CAP, 26);
        vm.expectRevert(abi.encodeWithSelector(WorkshopUnknownType.selector, 3));
        ws.workshopRecycle(3, 1);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, copy(PANTS), 0, 1));
        ws.workshopRecycle(PANTS, 1);
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        ws.workshopRecycle(CAP, 1);
        t.seasonsTestSetReadOnly(aliceId, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhReadOnly.selector, aliceId, uint64(block.timestamp + 1 days)));
        ws.workshopRecycle(CAP, 1);
    }

    function test_MovesThatTakeAWalletsItemsAreNeverRelayed() public {
        wr.toyMockGive(alice, CAP, 1);
        // not relayable: the relay refuses them
        bytes[4] memory calls = [
            abi.encodeCall(WorkshopFacet.workshopRecycle, (CAP, 1)),
            abi.encodeCall(WorkshopFacet.workshopBuild, (CAP)),
            abi.encodeCall(WorkshopFacet.workshopRush, (1, 1e18)),
            abi.encodeCall(WorkshopEggFacet.workshopCrack, (0))
        ];
        for (uint256 i; i < 4; ++i) {
            vm.prank(operator);
            vm.expectRevert(abi.encodeWithSelector(SeasonsTestNotRelayable.selector, bytes4(calls[i])));
            t.seasonsTestRelay(aliceId, calls[i]);
        }
        // and even marked relayable by mistake, they take only a wallet's own call
        t.seasonsTestSetRelayable(WorkshopFacet.workshopRecycle.selector, true);
        vm.prank(operator);
        vm.expectRevert(LibRhAccounts.RhWalletOnly.selector);
        t.seasonsTestRelay(aliceId, calls[0]);
    }

    // ------------------------------------------------------------------
    // building
    // ------------------------------------------------------------------

    function test_BuildIdsStartAtOneAndTheFirstIsClaimable() public {
        wr.toyMockGive(alice, CAP, 2);
        recycle(alice, CAP, 2); // 180 pellets, 2 blueprints, 2 cores, stock 2
        uint256 id = build(alice, CAP);
        assertEq(id, 1, "the first build is id 1");
        vm.warp(block.timestamp + 65_844);
        vm.prank(alice);
        assertTrue(ws.workshopClaim(id));
    }

    function test_BuildEscrowsTheMaterialsAndClaimDeliversFromStock() public {
        wr.toyMockGive(alice, CAP, 2);
        recycle(alice, CAP, 2);
        uint256 sid = LibSendlingIds.sendlingId(1);
        sl.toyMockActive(aliceId, sid);
        uint64 readyAt = uint64(block.timestamp + 65_844);
        vm.expectEmit(true, true, true, true, diamond);
        emit WorkshopBuildQueued(1, aliceId, CAP, alice, readyAt, false);
        uint256 id = build(alice, CAP);
        assertEq(bal(alice, pellets()), 80);
        assertEq(bal(esc, pellets()), 100);
        assertEq(bal(esc, LibSendlingIds.coreId(0, 0)), 1);
        assertEq(bal(esc, LibSendlingIds.blueprintId(CAP)), 1);
        WorkshopBuildView memory b = wv.workshopBuildOf(id);
        assertEq(b.readyAt, readyAt);
        assertEq(b.state, LibWorkshop.BUILD_OPEN);
        assertFalse(b.ready);
        assertEq(wv.workshopBuildsOf(aliceId).length, 1);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotReady.selector, id, readyAt));
        ws.workshopClaim(id);
        vm.warp(readyAt);
        assertTrue(wv.workshopBuildOf(id).ready);
        uint256 before = points(aliceId);
        vm.expectEmit(true, true, true, true, diamond);
        emit WorkshopBuildDelivered(id, aliceId, alice, CAP, true);
        vm.prank(alice);
        assertTrue(ws.workshopClaim(id));
        assertEq(bal(alice, copy(CAP)), 1);
        assertEq(wv.workshopType(CAP).stock, 1);
        assertEq(bal(esc, pellets()), 0, "the materials are spent");
        assertEq(bal(esc, LibSendlingIds.coreId(0, 0)), 0);
        assertEq(ledger.totalSupply(pellets()), 80);
        assertEq(wv.workshopBuildOf(id).state, LibWorkshop.BUILD_DELIVERED);
        assertTrue(wv.workshopBuildOf(id).fromStock);
        assertEq(wv.workshopBuildsOf(aliceId).length, 0);
        assertEq(wv.workshopTinkerOf(aliceId).xp, 4 + 4, "two recycles and a build");
        (uint256 granted,,) = sl.toyMockSeen(sid);
        assertEq(granted, 10, "the active Sendling's XP");
        assertGt(points(aliceId), before, "a delivered build earns Send Power");
        assertEq(wr.toyMockMints(), 0, "nothing minted");
        assertBooks(copy(CAP));
        assertBooks(pellets());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBuildNotOpen.selector, id));
        ws.workshopClaim(id);
    }

    /// @dev The Pellet worth (× 10,000) of what `account`'s wallet `who` holds that the loop touches: its Toy Pellets,
    ///      its Capsule Eggs of `tier` and its egg progress there, each egg valued as the loop rule values it (the
    ///      Pellets building what it hatches would take, by the egg table). A copy, a Blueprint and a Spring Core go
    ///      round the loop and back, so they cancel.
    function loopWorth(address who, uint256 account, uint8 tier) internal view returns (uint256) {
        uint256 egg = LibWorkshop.eggWorth(wv.workshopConfig().eggTable[tier]);
        return bal(who, pellets()) * 10_000 + bal(who, LibSendlingIds.eggId(tier)) * egg
            + (wv.workshopTinkerOf(account).eggProgress[tier] * egg) / 10_000;
    }

    /// @dev #2 (B): the per-type debit of round 1 is gone. Every recycle earns its tier's egg progress, and the
    ///      owner's levers are bounded so that a recycle's Pellets plus its egg progress are worth less than the build
    ///      that returns the copy: recycle → build (from stock) → claim → recycle loses value every round, for each
    ///      tier at the defaults, whoever recycles in between.
    function test_B_TheRecycleBuildLoopCostsMoreThanItPaysAtEveryTier() public {
        _epicPrize(); // T11: a cosmic egg's row starts at the epic tier: with an epic prize in stock its recycles earn progress
        uint256[6] memory types = [CAP, SNOW_CAP, MITT, uint256(0), CROWN, STAR];
        for (uint256 i; i < 6; ++i) {
            if (types[i] == 0) continue; // no epic type in the test catalogue
            uint256 typeId = types[i];
            uint8 tier = wv.workshopType(typeId).tier;
            wr.toyMockGive(alice, typeId, 1);
            if (wv.workshopType(typeId).spark) mintTo(alice, spark(), 20);
            for (uint256 round; round < 5; ++round) {
                mintTo(alice, pellets(), wv.workshopType(typeId).pellets); // what the cut leaves short
                uint256 before = loopWorth(alice, aliceId, tier);
                (uint256 p,) = recycle(alice, typeId, 1);
                assertEq(p, (wv.workshopType(typeId).pellets * 9_000) / 10_000, "the cut is kept");
                uint256 id = build(alice, typeId);
                vm.warp(wv.workshopBuildOf(id).readyAt);
                vm.prank(alice);
                ws.workshopClaim(id);
                assertTrue(wv.workshopBuildOf(id).fromStock, "the same copy comes back");
                assertEq(bal(alice, copy(typeId)), 1);
                assertLt(loopWorth(alice, aliceId, tier), before, "a round of the loop loses value");
            }
            assertGt(wv.workshopTinkerOf(aliceId).eggProgress[tier] + bal(alice, LibSendlingIds.eggId(tier)), 0, "the tier earned egg progress");
        }
    }

    uint256 internal constant EPIC_HAT = 41; // head, epic: an egg prize registered by the tests that need one

    function _epicPrize() internal {
        uint256[] memory one = new uint256[](1);
        uint8[] memory slots = new uint8[](1);
        uint8[] memory tiers = new uint8[](1);
        bool[] memory prize = new bool[](1);
        (one[0], tiers[0], prize[0]) = (EPIC_HAT, 3, true);
        wa.workshopSetTypes(one, slots, tiers, prize);
        wr.toyMockCap(EPIC_HAT, 1000);
    }

    /// @dev T11 and U30: what common eggs earned by a real loop realize once the common prizes are sold out, valued
    ///      with the test's own price list (`priceOf`: a won uncommon at the 300 Pellets building one takes, never its
    ///      recycle's 270, so its Blueprint and Spring Core count too; never the rule's eggWorth) against the Pellets
    ///      the loop really spent. On time, the same twelve eggs cracked from five different blocks (five seeds): a
    ///      common roll pays a common recycle's Pellets, an uncommon roll hatches the uncommon; nothing comes back to
    ///      roll again and no crack is worth more than its rolled tier. An egg's exact worth over every roll of its row
    ///      stays within the row's worth, twelve of them under what the loop cost, and the five samples' realized
    ///      total within N × eggWorth and under N × the loop's cost. Lapsed: the row's lowest tier (common) is sold
    ///      out, so they wait (no climb, T24 and U24) and realize nothing.
    function test_T11_T24_U30_EggsALoopEarnedNeverRealizeWhatTheLoopSpent() public {
        uint256 spent = loopCommonEggs(12); // Pellets the loop took, net of what its recycles paid
        assertGt(spent, 0);
        // every common prize sells out
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        uint256 worth = worthOf(wv.workshopConfig().eggTable[0]);
        uint256 snap = vm.snapshotState();
        (uint256 sum, uint256 ev) = crackFromSeeds(snap, 5);
        assertLe(ev, worth, "an egg's worth over every roll stays within its row's");
        assertLt(ev * 12, spent * 10_000, "twelve eggs are worth less than the loop spent on them");
        assertLe(sum * 10_000, 5 * 12 * worth, "the realized total stays within N x eggWorth");
        assertLt(sum, 5 * spent, "the realized total stays under what the loop spent");
        // the same eggs lapsed: the row's lowest tier (common) is sold out, so they wait, never climbing to the uncommon
        vm.revertToState(snap);
        uint256 pellets0 = bal(alice, pellets());
        uint256[] memory ids = new uint256[](12);
        for (uint256 k; k < 12; ++k) {
            vm.prank(alice);
            ids[k] = eggs.workshopCrack(0);
        }
        vm.roll(block.number + 300);
        for (uint256 k; k < 12; ++k) {
            vm.prank(operator);
            vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, ids[k]));
            eggs.workshopCrackSettle(ids[k]);
        }
        assertEq(bal(alice, copy(SNOW_CAP)), 0, "no lapse climbed");
        assertEq(bal(alice, pellets()), pellets0, "nor paid anything");
    }

    /// @dev Alice loops one common cap (recycle, build, claim) until she holds `n` common eggs; the Pellets it took.
    function loopCommonEggs(uint256 n) internal returns (uint256 spent) {
        uint256 eggId = LibSendlingIds.eggId(0);
        wr.toyMockGive(alice, CAP, 1);
        while (bal(alice, eggId) < n) {
            mintTo(alice, pellets(), priceOf(0));
            (uint256 p,) = recycle(alice, CAP, 1);
            spent += priceOf(0) - p;
            uint256 b = build(alice, CAP);
            vm.warp(wv.workshopBuildOf(b).readyAt);
            vm.prank(alice);
            ws.workshopClaim(b);
        }
    }

    /// @dev Alice's twelve common eggs cracked from `seeds` different blocks, each time from snapshot `snap`: the
    ///      realized total over every seed, and an egg's exact worth over every roll of its row (× 10,000).
    function crackFromSeeds(uint256 snap, uint256 seeds) internal returns (uint256 sum, uint256 ev) {
        uint256 at = block.number + 1;
        uint256[6] memory val;
        bool[6] memory seen;
        for (uint256 s; s < seeds; ++s) {
            vm.revertToState(snap);
            sum += seedChecks(crackAll(alice, 0, 1, 12, at + s * 7, false), val, seen);
        }
        ev = expectedWorth(wv.workshopConfig().eggTable[0], val, seen);
    }

    /// @dev One seed's twelve hatches: each worth no more than its roll, a roll worth the same from every seed (into
    ///      `val` / `seen`), a common roll paid and an uncommon one the uncommon, every egg spent once.
    function seedChecks(Hatch[] memory xs, uint256[6] memory val, bool[6] memory seen) internal view returns (uint256 realized) {
        (uint256[6] memory v, bool[6] memory met, uint256 r,) = rollWorths(xs);
        for (uint256 t; t < 6; ++t) {
            if (!met[t]) continue;
            if (seen[t]) assertEq(v[t], val[t], "a roll is worth the same from every seed");
            (seen[t], val[t]) = (true, v[t]);
        }
        for (uint256 k; k < xs.length; ++k) {
            if (xs[k].state == LibWorkshop.CRACK_WON) assertEq(xs[k].typeId, SNOW_CAP);
            else assertEq(xs[k].rolled, 0, "only a common roll pays Pellets");
        }
        assertEq(bal(alice, LibSendlingIds.eggId(0)), 0, "every egg spent once");
        realized = r;
    }

    /// @dev #2/#49 (B): recycles interleave freely: a second Send ID recycling a fresh copy between Alice's stock
    ///      build and her next recycle is paid its full egg progress (never charged for her build, as the per-type
    ///      debit did), and Alice's own recycles are paid too, while her loop still costs more than it pays.
    function test_B_EveryRecyclePaysWhoeverRecyclesBetween() public {
        uint256 bps = wv.workshopConfig().eggBps[2];
        wr.toyMockGive(alice, MITT, 1);
        recycle(alice, MITT, 1);
        assertEq(wv.workshopTinkerOf(aliceId).eggProgress[2], bps);
        for (uint256 round; round < 4; ++round) {
            mintTo(alice, pellets(), wv.workshopType(MITT).pellets);
            uint256 before = loopWorth(alice, aliceId, 2);
            uint256 id = build(alice, MITT);
            vm.warp(wv.workshopBuildOf(id).readyAt);
            vm.prank(alice);
            ws.workshopClaim(id);
            assertTrue(wv.workshopBuildOf(id).fromStock);
            // Bob recycles a fresh copy of the same type in between: full progress, nothing taken for Alice's build
            uint256 bob0 = wv.workshopTinkerOf(bobId).eggProgress[2] + bal(bob, LibSendlingIds.eggId(2)) * 10_000;
            wr.toyMockGive(bob, MITT, 1);
            recycle(bob, MITT, 1);
            assertEq(wv.workshopTinkerOf(bobId).eggProgress[2] + bal(bob, LibSendlingIds.eggId(2)) * 10_000, bob0 + bps, "Bob is paid");
            // Alice recycles the copy that came back: she is paid too, and the round still lost value
            uint256 alice0 = wv.workshopTinkerOf(aliceId).eggProgress[2] + bal(alice, LibSendlingIds.eggId(2)) * 10_000;
            recycle(alice, MITT, 1);
            assertEq(wv.workshopTinkerOf(aliceId).eggProgress[2] + bal(alice, LibSendlingIds.eggId(2)) * 10_000, alice0 + bps, "Alice is paid");
            assertLt(loopWorth(alice, aliceId, 2), before, "her round lost value");
        }
        // alternating recycle / build-to-keep: each fresh copy pays once, every time
        for (uint256 k; k < 3; ++k) {
            uint256 p0 = wv.workshopTinkerOf(carolId).eggProgress[2] + bal(carol, LibSendlingIds.eggId(2)) * 10_000;
            wr.toyMockGive(carol, MITT, 1);
            recycle(carol, MITT, 1);
            assertEq(wv.workshopTinkerOf(carolId).eggProgress[2] + bal(carol, LibSendlingIds.eggId(2)) * 10_000, p0 + bps);
            kit(bob, MITT);
            uint256 kept = build(bob, MITT);
            vm.warp(wv.workshopBuildOf(kept).readyAt);
            vm.prank(bob);
            ws.workshopClaim(kept); // Bob keeps (wears) it: the stock copy never comes back to be recycled
        }
    }

    /// @dev #2 (B): the cut, the egg yields and the egg tables are bounded together: any setting under which a
    ///      recycle's Pellets plus its egg progress would be worth as much as the build is refused.
    function test_B_TheLeversNeverLetTheLoopPay() public {
        WorkshopConfigView memory c = wv.workshopConfig();
        // an egg yield at its limit is fine, one above is refused
        wa.workshopSetEggYield(2, c.eggBpsLimit[2]);
        vm.expectRevert(abi.encodeWithSelector(WorkshopEggLoopPays.selector, 2, c.eggBpsLimit[2] + 1, c.eggBpsLimit[2]));
        wa.workshopSetEggYield(2, c.eggBpsLimit[2] + 1);
        // a lower cut shrinks every limit: refused while the yields stand above the new limits
        vm.expectRevert();
        wa.workshopSetCut(500);
        for (uint8 t; t < 6; ++t) wa.workshopSetEggYield(t, 0);
        wa.workshopSetCut(500);
        assertEq(wv.workshopConfig().eggBpsLimit[0], 349, "half the cut, half the limit");
        // a richer egg table makes eggs worth more: refused while the tier's yield would then pay
        wa.workshopSetCut(1_000);
        wa.workshopSetEggYield(1, 1_000);
        uint16[6] memory rich = [uint16(0), 0, 10_000, 0, 0, 0]; // every uncommon egg hatches a rare
        vm.expectRevert(abi.encodeWithSelector(WorkshopEggLoopPays.selector, 1, 1_000, 230));
        wa.workshopSetEggTable(1, rich);
        wa.workshopSetEggYield(1, 230);
        wa.workshopSetEggTable(1, rich);
        // and a higher cut lets the owner give more egg progress
        wa.workshopSetCut(3_000);
        assertEq(wv.workshopConfig().eggBpsLimit[0], 2_099);
    }

    function test_ClaimMintsWithinTheCapWithoutStock() public {
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.expectEmit(true, true, true, true, diamond);
        emit WorkshopBuildDelivered(id, aliceId, alice, PANTS, false);
        vm.prank(alice);
        assertTrue(ws.workshopClaim(id));
        assertEq(bal(alice, copy(PANTS)), 1);
        assertEq(wr.toyMockMints(), 1);
        assertFalse(wv.workshopBuildOf(id).fromStock);
    }

    function test_ClaimRefundsWhenNeitherStockNorCapIsLeft() public {
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        soldOut(PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.expectEmit(true, true, true, true, diamond);
        emit WorkshopBuildRefunded(id, aliceId, alice, PANTS);
        vm.prank(alice);
        assertFalse(ws.workshopClaim(id));
        assertEq(bal(alice, pellets()), 100, "every material back");
        assertEq(bal(alice, LibSendlingIds.coreId(3, 0)), 1);
        assertEq(bal(alice, LibSendlingIds.blueprintId(PANTS)), 1);
        assertEq(bal(esc, pellets()), 0);
        assertEq(wv.workshopBuildOf(id).state, LibWorkshop.BUILD_REFUNDED);
        assertEq(wv.workshopTinkerOf(aliceId).xp, 0, "no XP for a refund");
        assertBooks(pellets());
    }

    function test_ClaimRefundsWhenTheWardrobeLiesOrRefuses() public {
        kit(alice, PANTS);
        kit(alice, PANTS);
        uint256 a = build(alice, PANTS);
        uint256 b = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        wr.toyMockWardrobeFail(false, true, false); // answers success, mints nothing
        vm.prank(alice);
        assertFalse(ws.workshopClaim(a), "a mint that never arrived is not a delivery");
        wr.toyMockWardrobeFail(true, false, false); // reverts
        vm.prank(alice);
        assertFalse(ws.workshopClaim(b));
        assertEq(bal(alice, pellets()), 200);
        assertEq(bal(alice, copy(PANTS)), 0);
    }

    function test_ClaimRefundsWithoutAWardrobeModule() public {
        setUpToy(true, false);
        _workshop();
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.prank(alice);
        assertFalse(ws.workshopClaim(id));
        assertEq(bal(alice, pellets()), 100);
    }

    function test_DeliveryStandsWithoutTheSendlingModuleOrWhenItRefusesXp() public {
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        uint256 sid = LibSendlingIds.sendlingId(1);
        sl.toyMockActive(aliceId, sid);
        sl.toyMockFail(true, false);
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopSendlingXpSkipped(aliceId, sid, 10);
        vm.prank(alice);
        assertTrue(ws.workshopClaim(id));

        setUpToy(false, true);
        _workshop();
        kit(alice, PANTS);
        id = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopSendlingXpSkipped(aliceId, 0, 10);
        vm.prank(alice);
        assertTrue(ws.workshopClaim(id));
    }

    function test_ClaimIsRelayableAndGoesToTheBuildersWallet() public {
        kit(alice2, PANTS);
        uint256 id = build(alice2, PANTS);
        vm.warp(block.timestamp + 65_844);
        t.seasonsTestSetRelayable(WorkshopFacet.workshopClaim.selector, true);
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopClaim, (id)));
        assertEq(bal(alice2, copy(PANTS)), 1, "to the wallet that built it");
        // only the builder's Send ID
        kit(alice, PANTS);
        id = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotYourBuild.selector, id, bobId));
        t.seasonsTestRelay(bobId, abi.encodeCall(WorkshopFacet.workshopClaim, (id)));
    }

    function test_ClaimGoesToTheFirstWalletOnceTheBuildersIsUnlinked() public {
        kit(alice2, PANTS);
        uint256 id = build(alice2, PANTS);
        t.seasonsTestUnlink(aliceId, alice2);
        vm.warp(block.timestamp + 65_844);
        vm.prank(alice);
        ws.workshopClaim(id);
        assertEq(bal(alice, copy(PANTS)), 1);
        assertEq(bal(alice2, copy(PANTS)), 0);
    }

    /// @dev S18: a Send ID left with no wallet (an email account's last wallet unlinked). Before the fix the
    ///      copy, a refund or an egg prize went to the old, unlinked wallet; now to the Send ID's vault, and the
    ///      workshop's own items come back out to one of its wallets by `workshopWithdraw`.
    function test_S18_ADeliveryWithNoWalletLeftGoesToTheVault() public {
        address vault = address(uint160(uint256(keccak256(abi.encode("send.season.vault", aliceId)))));
        t.seasonsTestSetRelayable(WorkshopFacet.workshopClaim.selector, true);
        t.seasonsTestSetRelayable(WorkshopFacet.workshopWithdraw.selector, true);
        kit(alice2, PANTS);
        uint256 id = build(alice2, PANTS);
        uint256 crackId = crack(alice2, 0);
        // a refund too: a build of a type the wardrobe can't mint and with no stock
        kit(alice2, CAP);
        uint256 refunded = build(alice2, CAP);
        soldOut(CAP);
        t.seasonsTestUnlink(aliceId, alice);
        t.seasonsTestUnlink(aliceId, alice2);
        vm.warp(block.timestamp + 65_844);
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopClaim, (id)));
        assertEq(bal(vault, copy(PANTS)), 1, "the copy waits in the vault");
        assertEq(bal(alice2, copy(PANTS)), 0, "never the unlinked wallet");
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopClaim, (refunded)));
        assertEq(bal(vault, pellets()), wv.workshopType(CAP).pellets, "the refund too");
        settle(crackId);
        uint256 prize = wv.workshopCrackOf(crackId).typeId;
        assertGt(bal(vault, copy(prize)), 0, "and the egg's prize");
        assertEq(bal(alice2, copy(prize)), 0);

        // the Send ID links a wallet again and takes its pellets out
        t.seasonsTestLink(aliceId, alice);
        uint256 p = bal(vault, pellets());
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotYourWallet.selector, bob));
        t.seasonsTestRelay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (pellets(), p, bob)));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotWorkshopItem.selector, copy(PANTS)));
        t.seasonsTestRelay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (copy(PANTS), 1, alice)));
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopWithdrawn(aliceId, pellets(), alice, p);
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (pellets(), p, alice)));
        assertEq(bal(alice, pellets()), p);
        assertEq(bal(vault, pellets()), 0);

        // #29: the refund's Spring Core and Blueprint wait in the vault too, and come out the same way
        uint256 core = wv.workshopType(CAP).coreId;
        uint256 blueprint = wv.workshopType(CAP).blueprintId;
        assertEq(bal(vault, core), 1, "the refunded Spring Core");
        assertEq(bal(vault, blueprint), 1, "the refunded Blueprint");
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (core, 1, alice)));
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (blueprint, 1, alice)));
        assertEq(bal(alice, core), 1);
        assertEq(bal(alice, blueprint), 1);
        assertEq(bal(vault, core) + bal(vault, blueprint), 0);
    }

    /// @dev #29: what a settle hands a Send ID with no wallet left waits in its vault and comes out by
    ///      `workshopWithdraw`: the Pellets a sold-out roll pays (R3: never the egg back), and an egg the wardrobe
    ///      couldn't hatch (it can't mint), which does come back.
    function test_29_ASettlesPaymentWaitsInTheVault() public {
        address vault = address(uint160(uint256(keccak256(abi.encode("send.season.vault", aliceId)))));
        t.seasonsTestSetRelayable(WorkshopFacet.workshopWithdraw.selector, true);
        uint16[6] memory row = [uint16(10_000), 0, 0, 0, 0, 0];
        wa.workshopSetEggTable(0, row);
        uint256 back = crack(alice2, 0);
        uint256 id = crack(alice2, 0);
        t.seasonsTestUnlink(aliceId, alice);
        t.seasonsTestUnlink(aliceId, alice2);
        uint256 egg = LibSendlingIds.eggId(0);
        wr.toyMockWardrobeFail(true, false, false);
        assertEq(settle(back), LibWorkshop.CRACK_RETURNED);
        assertEq(bal(vault, egg), 1, "an egg the wardrobe couldn't hatch waits in the vault");
        assertEq(bal(alice2, egg), 0, "never the unlinked wallet");
        wr.toyMockWardrobeFail(false, false, false);
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        assertEq(settle(id), LibWorkshop.CRACK_PAID);
        uint256 paid = LibWorkshop.pelletCost(0) * 9_000 / 10_000;
        assertEq(bal(vault, pellets()), paid, "the Pellets wait in the vault");
        assertEq(bal(vault, egg), 1, "and that egg is spent");
        t.seasonsTestLink(aliceId, alice);
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (egg, 1, alice)));
        relay(aliceId, abi.encodeCall(WorkshopFacet.workshopWithdraw, (pellets(), paid, alice)));
        assertEq(bal(alice, egg), 1);
        assertEq(bal(alice, pellets()), paid);
        assertEq(bal(vault, egg) + bal(vault, pellets()), 0);
    }

    function test_ClaimRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNoSuchBuild.selector, 1));
        ws.workshopClaim(1);
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotYourBuild.selector, id, bobId));
        ws.workshopClaim(id);
    }

    function test_BuildRefusals() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopUnknownType.selector, 3));
        ws.workshopBuild(3);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, pellets(), 0, 100));
        ws.workshopBuild(CAP);
        vm.stopPrank();
        mintTo(alice, pellets(), 100);
        mintTo(alice, LibSendlingIds.coreId(0, 0), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, LibSendlingIds.blueprintId(CAP), 0, 1));
        ws.workshopBuild(CAP);
    }

    function test_PetsAndTheTopTwoTiersTakeASendySpark() public {
        WorkshopTypeView memory pup = wv.workshopType(PUP);
        assertTrue(pup.spark);
        assertTrue(wv.workshopType(CROWN).spark);
        assertTrue(wv.workshopType(STAR).spark);
        assertFalse(wv.workshopType(CAP).spark);
        assertFalse(wv.workshopType(MITT).spark);
        mintTo(alice, pellets(), pup.pellets);
        mintTo(alice, pup.coreId, 1);
        mintTo(alice, pup.blueprintId, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, spark(), 0, 1));
        ws.workshopBuild(PUP);
        mintTo(alice, spark(), 1);
        uint256 id = build(alice, PUP);
        assertEq(bal(esc, spark()), 1);
        assertTrue(wv.workshopBuildOf(id).spark);
        kit(alice, CROWN);
        id = build(alice, CROWN);
        assertEq(bal(esc, spark()), 2);
        assertEq(bal(esc, pellets()), 100 + 25_000);
    }

    function test_ASendIdQueuesAtMostEightBuilds() public {
        for (uint256 i; i < 8; ++i) {
            kit(alice, PANTS);
            build(alice, PANTS);
        }
        kit(alice, PANTS);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopTooManyBuilds.selector, aliceId, 8));
        ws.workshopBuild(PANTS);
        // a second wallet is the same Send ID
        kit(alice2, PANTS);
        vm.prank(alice2);
        vm.expectRevert(abi.encodeWithSelector(WorkshopTooManyBuilds.selector, aliceId, 8));
        ws.workshopBuild(PANTS);
        vm.warp(block.timestamp + 65_844);
        vm.prank(alice);
        ws.workshopClaim(3);
        build(alice, PANTS); // room again
        assertEq(wv.workshopBuildsOf(aliceId).length, 8);
    }

    function test_TinkeringShortensBuilds() public {
        assertEq(wv.workshopBuildTimeOf(aliceId, STAR), 16_000_000);
        wr.toyMockGive(alice, STAR, 1);
        recycle(alice, STAR, 1); // 2,600 XP: level 13 (2,189 .. 3,077)
        WorkshopTinkerView memory tv = wv.workshopTinkerOf(aliceId);
        assertEq(tv.xp, 2_600);
        assertEq(tv.level, 13);
        assertEq(tv.nextLevelXp, 3_078);
        assertEq(tv.timeMul1000, 694);
        assertEq(wv.workshopBuildTimeOf(aliceId, STAR), (16_000_000 * 694) / 1000);
        assertEq(wv.workshopBuildTimeOf(aliceId, 3), 0, "an unknown type");
        // the top of the curve
        wr.toyMockGive(alice, STAR, 300);
        for (uint256 i; i < 12; ++i) recycle(alice, STAR, 25);
        tv = wv.workshopTinkerOf(aliceId);
        assertEq(tv.level, 30);
        assertEq(tv.nextLevelXp, 0);
        assertEq(tv.timeMul1000, 413);
    }

    function test_LevelsFollowTheThresholds() public {
        // recycling commons: 2 XP a copy
        wr.toyMockGive(alice, CAP, 8);
        recycle(alice, CAP, 7); // 14 XP
        assertEq(wv.workshopTinkerOf(aliceId).level, 1);
        recycle(alice, CAP, 1); // 16 XP
        assertEq(wv.workshopTinkerOf(aliceId).level, 2);
        assertEq(wv.workshopTinkerOf(aliceId).timeMul1000, 970);
    }

    // ------------------------------------------------------------------
    // rushing
    // ------------------------------------------------------------------

    function test_RushPaysSendPerSecondToTheTreasury() public {
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        giveSend(alice, 1_000_000 ether);
        uint64 readyAt = wv.workshopBuildOf(id).readyAt;
        (uint256 left, uint256 full,) = wv.workshopRushQuote(id);
        assertEq(left, 65_844);
        assertEq(full, 65_844 * 1e17);
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopBuildRushed(id, aliceId, 1_000, 100 ether, readyAt - 1_000);
        vm.prank(alice);
        (uint256 secs, uint256 cost) = ws.workshopRush(id, 100 ether + 5); // a remainder below a second is not taken
        assertEq(secs, 1_000);
        assertEq(cost, 100 ether);
        assertEq(bal(treasury, LibLedger.SEND), 100 ether);
        // more than is left: only what is left
        vm.prank(alice);
        (secs, cost) = ws.workshopRush(id, 1_000_000 ether);
        assertEq(secs, 64_844);
        assertEq(cost, 64_844 * 1e17);
        assertTrue(wv.workshopBuildOf(id).ready);
        assertEq(wv.workshopBuildOf(id).rushedSeconds, 65_844);
        (,,,,, uint256 rushPaid) = wv.workshopTotals();
        assertEq(rushPaid, 65_844 * 1e17);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNothingToRush.selector, id));
        ws.workshopRush(id, 1 ether);
        vm.prank(alice);
        ws.workshopClaim(id);
    }

    function test_RushRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNoSuchBuild.selector, 1));
        ws.workshopRush(1, 1 ether);
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        giveSend(bob, 10 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotYourBuild.selector, id, bobId));
        ws.workshopRush(id, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopRushTooSmall.selector, 1e17 - 1, 1e17));
        ws.workshopRush(id, 1e17 - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, LibLedger.SEND, 0, 1e17));
        ws.workshopRush(id, 1e17);
    }

    // ------------------------------------------------------------------
    // Capsule Eggs
    // ------------------------------------------------------------------

    function test_CrackCommitsThenSettlesFromTheNextBlocksHash() public {
        uint256 id = crack(alice, 0);
        assertEq(id, 1);
        assertEq(bal(esc, LibSendlingIds.eggId(0)), 1);
        WorkshopCrackView memory c = wv.workshopCrackOf(id);
        assertEq(c.commitBlock, block.number);
        assertEq(c.state, LibWorkshop.CRACK_PENDING);
        assertFalse(c.settleable);
        vm.expectRevert(abi.encodeWithSelector(WorkshopTooEarly.selector, id, block.number + 2));
        eggs.workshopCrackSettle(id);
        vm.roll(block.number + 1);
        vm.expectRevert(abi.encodeWithSelector(WorkshopTooEarly.selector, id, block.number + 1));
        eggs.workshopCrackSettle(id);
        vm.roll(block.number + 1);
        assertTrue(wv.workshopCrackOf(id).settleable);
        vm.prank(stranger); // anyone settles
        assertEq(eggs.workshopCrackSettle(id), LibWorkshop.CRACK_WON);
        c = wv.workshopCrackOf(id);
        assertEq(c.state, LibWorkshop.CRACK_WON);
        assertTrue(c.prizeTier <= 1, "a common egg hatches common or uncommon");
        assertEq(bal(alice, copy(c.typeId)), 1, "the prize is the cracker's");
        assertEq(bal(esc, LibSendlingIds.eggId(0)), 0);
        assertEq(ledger.totalSupply(LibSendlingIds.eggId(0)), 0, "the egg is spent");
        assertBooks(LibSendlingIds.eggId(0));
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackNotPending.selector, id));
        eggs.workshopCrackSettle(id);
        (,,, uint256 cracks, uint256 hatched,) = wv.workshopTotals();
        assertEq(cracks, 1);
        assertEq(hatched, 1);
    }

    function test_TheSettleIsFixedByTheHashNotBySettler() public {
        uint256 id = crack(alice, 2);
        vm.roll(block.number + 2);
        uint256 snap = vm.snapshotState();
        vm.prank(bob);
        eggs.workshopCrackSettle(id);
        WorkshopCrackView memory a = wv.workshopCrackOf(id);
        vm.revertToState(snap);
        vm.prank(carol);
        eggs.workshopCrackSettle(id);
        WorkshopCrackView memory b = wv.workshopCrackOf(id);
        assertEq(a.typeId, b.typeId);
        assertEq(a.prizeTier, b.prizeTier);
    }

    function test_ACrackKeepsTheTableItWasCrackedWith() public {
        quietEggs();
        uint256 id = crack(alice, 0);
        uint16[6] memory row = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(0, row); // after the crack: not this one's
        assertEq(wv.workshopCrackOf(id).row[0], 7_857);
        uint256 later = crack(alice, 0);
        assertEq(wv.workshopCrackOf(later).row[1], 10_000);
        settle(later);
        assertEq(wv.workshopCrackOf(later).prizeTier, 1, "the new table: uncommon every time");
        assertEq(wv.workshopCrackOf(later).typeId, SNOW_CAP);
    }

    /// @dev S4, R16 and U24: past 256 blocks the seed is gone. Before S4 a settle re-armed it from a fresh block, so a
    ///      cracker who saw a poor roll coming could wait it out and roll again; in round 2 a lapse hatched from tier 0
    ///      up (R16: a lapsed rare egg became a common, a cosmic one a common); in rounds 3 and 4 it climbed to a dearer
    ///      tier of its row when the lowest was sold out (U24: a cosmic lapse took a legendary). Now it hatches only its
    ///      ROW's lowest tier (its first non-zero weight), the item from a seed the crack fixed, and waits while that
    ///      tier has no stock: no re-roll and no climb, ever.
    function test_S4_R16_U24_ALapsedCrackHatchesOnlyItsRowsLowestTierWithNoReroll() public {
        quietEggs();
        uint16[6] memory row = [uint16(0), 2_000, 8_000, 0, 0, 0];
        wa.workshopSetEggTable(2, row);
        uint256 id = crack(alice, 2);
        uint256 committed = block.number;
        vm.roll(committed + 258);
        assertTrue(wv.workshopCrackOf(id).rearmDue);
        uint256 snap = vm.snapshotState();
        vm.expectEmit(true, false, false, true, diamond);
        emit WorkshopCrackLapsed(id, 1);
        assertEq(eggs.workshopCrackSettle(id), LibWorkshop.CRACK_WON, "it settles at once, never waits again");
        WorkshopCrackView memory c = wv.workshopCrackOf(id);
        assertEq(c.prizeTier, 1, "its row's lowest tier (uncommon), never below its row");
        assertEq(c.typeId, SNOW_CAP);
        assertTrue(c.lapsed);
        assertEq(c.rearms, 0, "no re-arm: it had stock");
        assertEq(bal(alice, copy(c.typeId)), 1);
        assertEq(bal(esc, LibSendlingIds.eggId(2)), 0, "the egg is spent");
        // the same lapse, settled much later, hatches the same thing: waiting buys nothing
        vm.revertToState(snap);
        vm.roll(committed + 5_000);
        eggs.workshopCrackSettle(id);
        assertEq(wv.workshopCrackOf(id).typeId, c.typeId);
        assertEq(wv.workshopCrackOf(id).prizeTier, 1);
        // U24 (reversing R16's climb): a lapsed cosmic egg (row [0,0,0,1700,5400,2900] by default; no epic prize in
        // this catalogue yet) hatches only its row's lowest tier, the epic. With none it waits, never taking the
        // legendary crown in stock (nor a common below its row); once an epic prize joins, the game's operator
        // re-arms it and it hatches the epic
        uint256 cosmic = crack(alice, 5);
        vm.roll(block.number + 300);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, cosmic));
        eggs.workshopCrackSettle(cosmic);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, cosmic));
        eggs.workshopCrackSettle(cosmic);
        assertEq(bal(alice, copy(CROWN)), 0, "never the legendary");
        assertEq(wv.workshopCrackOf(cosmic).state, LibWorkshop.CRACK_PENDING, "still cracked");
        _epicPrize();
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(cosmic), LibWorkshop.CRACK_PENDING, "re-armed once an epic prize joined");
        vm.roll(block.number + 2);
        assertEq(eggs.workshopCrackSettle(cosmic), LibWorkshop.CRACK_WON);
        assertEq(wv.workshopCrackOf(cosmic).prizeTier, 3, "its row's lowest tier");
        assertEq(wv.workshopCrackOf(cosmic).typeId, EPIC_HAT);
        assertEq(bal(alice, copy(CROWN)), 0);
    }

    /// @dev #12, R18, T24 and U24: a lapsed crack never gives the egg back. It hatches only its row's lowest tier (this
    ///      row [0, 2000, 8000]: the uncommon), so with the uncommons sold out it waits, still cracked, rather than climb
    ///      to a rare. Once a cap is raised the game's operator re-arms it; a wardrobe that can't mint, or
    ///      can't answer, at the moment it would hatch keeps it waiting too (the pick is found and the mint attempted).
    function test_12_R18_T24_ALapsedCrackNeverGivesTheEggBackNorClimbsAboveItsRow() public {
        quietEggs();
        uint16[6] memory row = [uint16(0), 2_000, 8_000, 0, 0, 0];
        wa.workshopSetEggTable(2, row);
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        soldOut(SNOW_CAP);
        uint16[6] memory unc = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(1, unc);
        assertEq(settle(crack(bob, 1)), LibWorkshop.CRACK_PAID); // an on-time settle marks SNOW_CAP and the commons
        uint256 w = crack(alice, 2);
        vm.roll(block.number + 300);
        // the rare MITT has stock, but a rare is dearer than this egg's average: it waits
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        assertEq(wv.workshopCrackOf(w).state, LibWorkshop.CRACK_PENDING, "still cracked");
        assertEq(bal(esc, LibSendlingIds.eggId(2)), 1, "the egg stays in the escrow");
        assertEq(bal(alice, LibSendlingIds.eggId(2)), 0);
        assertEq(bal(alice, copy(MITT)), 0, "never the rare");
        // a common restocked doesn't help: below its row
        restock(CAP);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        // the owner raises SNOW_CAP's cap: the operator's settle re-arms it from this block (restocking its prizes)
        restock(SNOW_CAP);
        vm.expectEmit(true, false, false, true, diamond);
        emit WorkshopCrackRearmed(w, uint64(block.number), 1);
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_PENDING, "re-armed, not hatched");
        assertFalse(wv.workshopType(SNOW_CAP).soldOut, "restocked by the re-arm");
        // R18: from two blocks on the pick is found (SNOW_CAP) and the mint is attempted: a wardrobe that can't mint
        // keeps it waiting, the egg still booked
        vm.roll(block.number + 2);
        wr.toyMockWardrobeFail(true, false, false);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        assertEq(bal(esc, LibSendlingIds.eggId(2)), 1, "still booked");
        (uint256 booked,) = wv.workshopBooked(LibSendlingIds.eggId(2));
        assertEq(booked, 1);
        // and a wardrobe that can't answer, the same
        wr.toyMockWardrobeFail(false, false, true);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        assertEq(bal(esc, LibSendlingIds.eggId(2)), 1);
        wr.toyMockWardrobeFail(false, false, false);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_WON);
        assertEq(wv.workshopCrackOf(w).typeId, SNOW_CAP);
        assertEq(wv.workshopCrackOf(w).prizeTier, 1);
        assertEq(bal(esc, LibSendlingIds.eggId(2)), 0);
    }

    /// @dev R17 and T12: a waiting crack is re-armed only by the game's operator (its keeper) or the owner, from a block
    ///      neither the holder nor anyone who gains from the pick chooses: the holder's settle (or a stranger's) leaves it
    ///      waiting whatever is in stock, and the operator's re-arm restocks every restockable prize itself, so what the
    ///      holder restocked first changes nothing.
    function test_R17_T12_OnlyTheOperatorReArmsAWaitingCrack() public {
        quietEggs();
        uint16[6] memory row = [uint16(10_000), 0, 0, 0, 0, 0];
        wa.workshopSetEggTable(0, row);
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        assertEq(settle(crack(bob, 0)), LibWorkshop.CRACK_PAID); // an on-time settle marks the three sold out
        uint256 w = crack(alice, 0);
        vm.roll(block.number + 300);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        // the owner raises two caps; the marks stay until someone restocks
        restock(CAP);
        restock(PANTS);
        uint256 start = block.number;
        uint256 snap = vm.snapshotState();
        // Alice restocks only PANTS and settles herself: still waiting, she can't re-arm it (nor can a stranger)
        vm.prank(alice);
        eggs.workshopRestock(PANTS);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        // the operator re-arms it, restocking CAP too
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_PENDING, "re-armed by the operator");
        assertFalse(wv.workshopType(CAP).soldOut, "the re-arm restocked CAP too");
        assertEq(wv.workshopCrackOf(w).commitBlock, start);
        vm.roll(start + 2);
        eggs.workshopCrackSettle(w);
        uint256 a = wv.workshopCrackOf(w).typeId;
        // the same blocks, Alice restocking nothing: the same prize
        vm.revertToState(snap);
        vm.prank(operator);
        eggs.workshopCrackSettle(w);
        vm.roll(start + 2);
        eggs.workshopCrackSettle(w);
        assertEq(wv.workshopCrackOf(w).typeId, a, "what she restocked first changed nothing");
        assertTrue(a == CAP || a == PANTS);
        assertEq(wv.workshopCrackOf(w).rearms, 1);
    }

    /// @dev T13: before, a re-armed crack whose fresh block lapsed too picked with a seed keyed on the re-arm block,
    ///      which its re-armer chose, so the holder could re-arm in a block whose seed picked the prize it wanted and let
    ///      the crack lapse again. Now such a crack is never picked by that seed: only the operator re-arms it again,
    ///      from a later block, and the next hash picks.
    function test_T13_AReArmedCrackThatLapsesAgainIsReArmedNeverPickedBySeed() public {
        quietEggs();
        uint16[6] memory row = [uint16(10_000), 0, 0, 0, 0, 0];
        wa.workshopSetEggTable(0, row);
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        assertEq(settle(crack(bob, 0)), LibWorkshop.CRACK_PAID);
        uint256 w = crack(alice, 0);
        vm.roll(block.number + 300);
        restock(CAP);
        restock(PANTS);
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_PENDING);
        uint256 first = wv.workshopCrackOf(w).commitBlock;
        // nobody settles in time: the fresh block lapses too
        vm.roll(block.number + 300);
        assertTrue(wv.workshopCrackOf(w).rearmDue);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w); // never hatched by a seed of the block she might have chosen
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_PENDING, "re-armed again");
        assertGt(wv.workshopCrackOf(w).commitBlock, first);
        assertEq(wv.workshopCrackOf(w).rearms, 2);
        vm.roll(block.number + 2);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_WON);
    }

    /// @dev T25 and U7: an on-time crack whose rolled tier (and those below) carry stale sold-out marks (the owner
    ///      raised a cap, nobody restocked). Before T25 it burned the egg for Pellets while the wardrobe could still
    ///      mint the prize; T25 gave the egg back, a free re-roll of the sold-out band (U7). Now the settle checks
    ///      those marks with the wardrobe, restocks them, and the SAME roll picks again: it hatches the restocked
    ///      prize, the egg spent; only a sell-out the wardrobe confirms pays Pellets.
    function test_T25_U7_AStaleSellOutRestocksAndTheSameRollHatches() public {
        quietEggs();
        uint16[6] memory row = [uint16(10_000), 0, 0, 0, 0, 0];
        wa.workshopSetEggTable(0, row);
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        assertEq(settle(crack(bob, 0)), LibWorkshop.CRACK_PAID, "a real sell-out pays");
        assertTrue(wv.workshopType(CAP).soldOut && wv.workshopType(PANTS).soldOut && wv.workshopType(PUP).soldOut);
        restock(PANTS); // the owner raises PANTS's cap; nobody calls workshopRestock
        uint256 id = crack(alice, 0);
        assertEq(settle(id), LibWorkshop.CRACK_WON, "hatched, never the egg back");
        assertEq(wv.workshopCrackOf(id).typeId, PANTS, "the restocked prize");
        assertEq(wv.workshopCrackOf(id).prizeTier, 0);
        assertEq(bal(alice, copy(PANTS)), 1);
        assertEq(bal(alice, LibSendlingIds.eggId(0)), 0, "the egg is spent");
        assertEq(ledger.totalSupply(LibSendlingIds.eggId(0)), 0);
        assertEq(bal(alice, pellets()), 0, "no Pellets for it");
        assertFalse(wv.workshopType(PANTS).soldOut, "its mark refreshed");
        assertTrue(wv.workshopType(CAP).soldOut, "the others stay marked");
        assertBooks(LibSendlingIds.eggId(0));
    }

    /// @dev U7, at every tier of the walk: the rolled tier's only prize is stale-marked (the owner raised its cap, nobody
    ///      restocked it) while the tier below has stock. Before, the walk rolled down past the stale mark to a common;
    ///      now the tier's marks are checked with the wardrobe before it rolls down, and the same roll hatches the
    ///      uncommon, as an up-to-date pool (the prize restocked before the crack) gives the same seed.
    function test_U7_AStaleRolledTierAboveStockHatchesTheRolledTier() public {
        quietEggs();
        uint16[6] memory row = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(1, row);
        soldOut(SNOW_CAP);
        uint256 first = crack(bob, 1);
        settle(first);
        assertEq(wv.workshopCrackOf(first).prizeTier, 0, "a real sell-out rolls down to a common");
        assertTrue(wv.workshopType(SNOW_CAP).soldOut);
        restock(SNOW_CAP); // the owner raises SNOW_CAP's cap; nobody calls workshopRestock
        uint256 at = block.number + 1;
        uint256 snap = vm.snapshotState();
        vm.roll(at);
        uint256 id = crack(alice, 1);
        assertEq(settle(id), LibWorkshop.CRACK_WON);
        WorkshopCrackView memory c = wv.workshopCrackOf(id);
        assertEq(c.prizeTier, 1, "the rolled tier: never rolled down past a stale mark");
        assertEq(c.typeId, SNOW_CAP);
        assertFalse(wv.workshopType(SNOW_CAP).soldOut, "its mark refreshed");
        assertEq(bal(alice, LibSendlingIds.eggId(1)), 0, "the egg is spent");
        // the same crack and seed with the pool up to date: SNOW_CAP restocked before the crack
        vm.revertToState(snap);
        eggs.workshopRestock(SNOW_CAP);
        vm.roll(at);
        uint256 again = crack(alice, 1);
        assertEq(again, id);
        assertEq(settle(again), LibWorkshop.CRACK_WON);
        assertEq(wv.workshopCrackOf(again).typeId, c.typeId, "what an up-to-date pool gives the same seed");
        assertEq(wv.workshopCrackOf(again).prizeTier, c.prizeTier);
    }

    /// @dev The same with real rolls: legendary eggs (row [0, 930, 2093, 4419, 2326, 232]) while the uncommons are sold
    ///      out and marked, the commons in stock, and the owner has raised SNOW_CAP's cap. A roll of 1 now hatches the
    ///      uncommon (before, it rolled down to a common, below the egg's row); every crack is what an up-to-date pool
    ///      gives the same seed, and none is worth more than its roll.
    function test_U7_LegendaryRollsOfOneHatchTheUncommonOverAStaleMark() public {
        _epicPrize();
        soldOut(SNOW_CAP);
        meetSoldOut(1); // a settle meets SNOW_CAP sold out and marks it (rolling down to a common)
        assertTrue(wv.workshopType(SNOW_CAP).soldOut);
        restock(SNOW_CAP);
        uint256 start = block.number + 1;
        uint256 snap = vm.snapshotState();
        Hatch[] memory win = crackAll(alice, 4, 6, 10, start);
        windowChecks(win, 4, false);
        uint256 ones;
        for (uint256 i; i < win.length; ++i) {
            if (win[i].rolled != 1) continue;
            ++ones;
            assertEq(win[i].prizeTier, 1, "a roll of 1 hatches the uncommon, never a common below the row");
            assertEq(win[i].typeId, SNOW_CAP);
        }
        assertGt(ones, 0, "some rolled 1");
        vm.revertToState(snap);
        eggs.workshopRestock(SNOW_CAP);
        sameHatches(win, crackAll(alice, 4, 6, 10, start));
    }

    /// @dev A settle that meets tier k's prizes: an on-time cosmic crack forced onto tier k (whatever it hatches or
    ///      pays), then the cosmic row goes back.
    function meetSoldOut(uint8 k) internal {
        uint16[6] memory keep = wv.workshopConfig().eggTable[5];
        uint16[6] memory row;
        row[k] = 10_000;
        wa.workshopSetEggTable(5, row);
        settle(crack(bob, 5));
        wa.workshopSetEggTable(5, keep);
    }

    /// @dev U7: T25 handed the egg back during a cap-raise window: every common prize sold out and marked, the owner
    ///      raises CAP's cap, and before anyone restocks it a bot cracks a batch of eggs. Each common roll came back
    ///      (RETURN_STALE) to be cracked again while each uncommon roll was kept: a free re-roll of the bottom band,
    ///      worth 176.5 Pellets an egg against the row's 142.9. Now no egg comes back: every crack hatches what an
    ///      up-to-date pool (CAP restocked before the batch) gives the same seed, no crack is worth more than its rolled
    ///      tier (by the test's prices), and an egg's exact worth over every roll stays within the row's worth.
    function test_U7_ACapRaiseWindowNeverHandsTheEggBackNorReRolls() public {
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        markSoldOut(0);
        restock(CAP); // the owner raises CAP's cap: the Loom's restock is a second transaction, not sent yet
        assertTrue(wv.workshopType(CAP).soldOut, "a stale mark");
        uint256 start = block.number + 1;
        uint256 snap = vm.snapshotState();
        Hatch[] memory win = crackAll(alice, 0, 4, 12, start); // 48 eggs over four blocks, all before any settle
        uint256[6] memory val = windowChecks(win, 0, true);
        assertEq(val[0], priceOf(0), "a common roll hatches the restocked CAP");
        // the same seeds with the pool up to date: CAP restocked before the batch was cracked
        vm.revertToState(snap);
        eggs.workshopRestock(CAP);
        sameHatches(win, crackAll(alice, 0, 4, 12, start));
    }

    /// @dev A cap-raise window's hatches: no egg came back, the books balance, the batch realized no more than its rolls
    ///      were worth, and (`everyRoll`) an egg's exact worth over every roll of its row stays within the row's worth.
    function windowChecks(Hatch[] memory win, uint8 eggTier, bool everyRoll) internal view returns (uint256[6] memory val) {
        bool[6] memory seen;
        uint256 realized;
        uint256 rolls;
        (val, seen, realized, rolls) = rollWorths(win);
        assertEq(bal(alice, LibSendlingIds.eggId(eggTier)), 0, "no egg came back");
        assertBooks(LibSendlingIds.eggId(eggTier));
        assertLe(realized, rolls, "the batch realized no more than its rolls were worth");
        if (everyRoll) {
            uint16[6] memory row = wv.workshopConfig().eggTable[eggTier];
            assertLe(expectedWorth(row, val, seen), worthOf(row), "an egg's worth over every roll stays within its row's");
        }
    }

    /// @dev The window's hatches are what an up-to-date pool gave the same cracks and seeds.
    function sameHatches(Hatch[] memory win, Hatch[] memory fresh) internal pure {
        assertEq(win.length, fresh.length);
        for (uint256 i; i < win.length; ++i) {
            assertEq(win[i].id, fresh[i].id);
            assertEq(win[i].rolled, fresh[i].rolled, "the same roll");
            assertEq(win[i].state, fresh[i].state, "what an up-to-date pool gives the same seed");
            assertEq(win[i].prizeTier, fresh[i].prizeTier);
            assertEq(win[i].typeId, fresh[i].typeId);
            assertEq(win[i].pellets, fresh[i].pellets);
        }
    }

    /// @dev U7, the legendary case: tiers 0-3 sold out and marked, the owner raises one epic's cap, and a batch of
    ///      legendary eggs is cracked before anyone restocks it. A roll of 3 came back to be cracked again; now it
    ///      hatches the epic, as an up-to-date pool gives the same seed, and rolls of 1 and 2 pay their tier's Pellets.
    function test_U7_LegendaryEggsInACapRaiseWindowHatchWhatTheirRollsGive() public {
        _epicPrize();
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        soldOut(SNOW_CAP);
        soldOut(MITT);
        soldOut(EPIC_HAT);
        markSoldOut(3);
        restock(EPIC_HAT);
        uint256 start = block.number + 1;
        uint256 snap = vm.snapshotState();
        Hatch[] memory win = crackAll(alice, 4, 4, 10, start);
        uint256[6] memory val = windowChecks(win, 4, false); // a cosmic roll (2.3 %) may be missing from the sample
        assertEq(val[3], priceOf(3), "a roll of 3 hatches the restocked epic");
        vm.revertToState(snap);
        eggs.workshopRestock(EPIC_HAT);
        sameHatches(win, crackAll(alice, 4, 4, 10, start));
    }

    /// @dev U24, the cosmic case: epics sold out, legendaries in stock, and the keeper down past 256 blocks. Before, a
    ///      holder who saw an on-time roll of 3 (walking down to a rare) let the crack lapse instead, and the lapse
    ///      climbed to the legendary: best of the two worth 55,450 Pellets an egg against the row's 52,101. Now the
    ///      lapse takes only the row's lowest tier, the epic, and waits while it has none (the legendary untouched).
    ///      For every roll the better of the on-time settle and the lapse is worth no more than the rolled tier, so
    ///      the best of the two over the row stays within the row's worth.
    function test_U24_ACosmicLapseWaitsForAnEpicNeverClimbsToALegendary() public {
        quietEggs(); // the test forces rolls with egg tables of its own
        _epicPrize();
        soldOut(EPIC_HAT);
        uint16[6] memory row = wv.workshopConfig().eggTable[5];
        uint256 w = crack(alice, 5);
        vm.roll(block.number + 300);
        // nobody's settle hatches it: not the holder's, not a stranger's, not the operator's (no epic to re-arm with)
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        assertEq(bal(alice, copy(CROWN)), 0, "never climbs to the legendary in stock");
        assertEq(wv.workshopCrackOf(w).state, LibWorkshop.CRACK_PENDING, "it waits, still cracked");
        // what an on-time crack pays for each roll of the row, the pools as they are
        uint256[6] memory onTime;
        for (uint8 t = 3; t < 6; ++t) onTime[t] = onTimeWorth(t);
        assertEq(onTime[3], priceOf(2), "a roll of 3 walks down to the rare");
        // the lapse's own worth: once an epic is back, the operator re-arms it and it hatches the epic
        restock(EPIC_HAT);
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_PENDING);
        vm.roll(block.number + 2);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_WON);
        assertEq(wv.workshopCrackOf(w).prizeTier, 3);
        uint256 lapse = priceOf(wv.workshopCrackOf(w).prizeTier);
        _bestOfTwo(row, onTime, lapse);
    }

    /// @dev U24, the legendary case: uncommons sold out, commons, rares and dearer in stock. Before, an on-time roll of
    ///      1 walked down to a common while the lapse climbed to a rare. Now the lapse waits for an uncommon.
    function test_U24_ALegendaryLapseWaitsForAnUncommonNeverClimbsToARare() public {
        quietEggs();
        _epicPrize();
        soldOut(SNOW_CAP);
        uint16[6] memory row = wv.workshopConfig().eggTable[4];
        uint256 w = crack(alice, 4);
        vm.roll(block.number + 300);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WorkshopCrackWaiting.selector, w));
        eggs.workshopCrackSettle(w);
        assertEq(bal(alice, copy(MITT)), 0, "never climbs to the rare in stock");
        uint256[6] memory onTime;
        for (uint8 t = 1; t < 6; ++t) onTime[t] = onTimeWorth(t);
        assertEq(onTime[1], priceOf(0), "a roll of 1 walks down to a common");
        restock(SNOW_CAP);
        vm.prank(operator);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_PENDING);
        vm.roll(block.number + 2);
        assertEq(eggs.workshopCrackSettle(w), LibWorkshop.CRACK_WON);
        assertEq(wv.workshopCrackOf(w).typeId, SNOW_CAP, "its row's lowest tier");
        _bestOfTwo(row, onTime, priceOf(wv.workshopCrackOf(w).prizeTier));
    }

    /// @dev For every roll of `row`, the better of the on-time settle and the lapse is worth no more than the rolled
    ///      tier (the test's prices), so the holder's best of the two over the row stays within the row's worth.
    function _bestOfTwo(uint16[6] memory row, uint256[6] memory onTime, uint256 lapse) internal pure {
        uint256 best;
        for (uint256 t; t < 6; ++t) {
            if (row[t] == 0) continue;
            uint256 b = onTime[t] > lapse ? onTime[t] : lapse;
            assertLe(b, priceOf(t), "the better of on time and lapsed is worth no more than the roll");
            best += uint256(row[t]) * b;
        }
        assertLe(best, worthOf(row), "the best of the two over the row stays within its worth");
    }

    uint256 internal constant EYES_UNC = 42; // eyes, uncommon: a second uncommon egg prize for the tests that need one

    /// @dev T14 and U7: the views carry the restock rule: a type's restockSeq and a crack's seqAt. A crack armed before
    ///      a restock never sees the restocked prize while its tier has another in stock for it (T14: here every crack
    ///      armed before it hatches the other uncommon); cracks armed after it may hatch it. (A tier with nothing else in
    ///      stock for the crack counts it, restocked or not: the stale re-pick of U7.)
    function test_T14_TheViewsCarryTheRestockRule() public {
        quietEggs();
        uint16[6] memory row = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(1, row);
        soldOut(SNOW_CAP);
        settle(crack(alice, 1)); // rolls down to a common, marks SNOW_CAP
        assertEq(wv.workshopType(SNOW_CAP).restockSeq, 0);
        assertTrue(wv.workshopType(SNOW_CAP).soldOut);
        uint256[] memory one = new uint256[](1);
        uint8[] memory slots = new uint8[](1);
        uint8[] memory tiers = new uint8[](1);
        bool[] memory prize = new bool[](1);
        (one[0], slots[0], tiers[0], prize[0]) = (EYES_UNC, 1, 1, true);
        wa.workshopSetTypes(one, slots, tiers, prize);
        wr.toyMockCap(EYES_UNC, 1000);
        uint256[] memory mids = new uint256[](8);
        for (uint256 k; k < 8; ++k) mids[k] = crack(alice, 1);
        restock(SNOW_CAP);
        eggs.workshopRestock(SNOW_CAP);
        assertEq(wv.workshopType(SNOW_CAP).restockSeq, 1, "the restock counter");
        uint256 late = crack(alice, 1);
        assertEq(wv.workshopCrackOf(mids[0]).seqAt, 0, "armed before the restock: never sees it");
        assertEq(wv.workshopCrackOf(late).seqAt, 1, "armed after it: may hatch it");
        for (uint256 k; k < 8; ++k) {
            settle(mids[k]);
            assertEq(wv.workshopCrackOf(mids[k]).typeId, EYES_UNC, "armed before the restock: the other uncommon");
        }
        settle(late);
        bool sawIt = wv.workshopCrackOf(late).typeId == SNOW_CAP;
        for (uint256 k; k < 40 && !sawIt; ++k) {
            uint256 later = crack(alice, 1);
            settle(later);
            sawIt = wv.workshopCrackOf(later).typeId == SNOW_CAP;
        }
        assertTrue(sawIt, "cracks armed after the restock see it");
    }

    /// @dev #27: before, a restock (anyone's, once the owner raised a cap) changed the pool a pending crack picks
    ///      from after its seed was known, so the cracker could choose the better of two picks. Now a crack picks from
    ///      its tiers' pools as they were when it was cracked: a type restocked (or added) after it never reaches it.
    function test_27_ARestockAfterACrackNeverChangesItsPick() public {
        uint16[6] memory row = [uint16(10_000), 0, 0, 0, 0, 0];
        wa.workshopSetEggTable(0, row);
        soldOut(PANTS);
        // a settle finds PANTS sold out and marks it (the list keeps it)
        for (uint256 k; k < 30 && !wv.workshopType(PANTS).soldOut; ++k) settle(crack(bob, 0));
        assertTrue(wv.workshopType(PANTS).soldOut);
        assertEq(wv.workshopPool(0).length, 3, "a sold-out type stays listed, marked");
        // twelve cracks are committed; their seeds are known from two blocks on
        uint256[] memory ids = new uint256[](12);
        for (uint256 k; k < 12; ++k) ids[k] = crack(alice, 0);
        vm.roll(block.number + 2);
        uint256[] memory picks = new uint256[](12);
        uint256 snap = vm.snapshotState();
        for (uint256 k; k < 12; ++k) {
            settle(ids[k]);
            picks[k] = wv.workshopCrackOf(ids[k]).typeId;
        }
        vm.revertToState(snap);
        // the owner raises the cap, anyone restocks, and a new prize type joins the pool: after the cracks
        restock(PANTS);
        (,,, uint256 cracks,,) = wv.workshopTotals();
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopPoolRestocked(0, PANTS, cracks);
        vm.prank(alice);
        eggs.workshopRestock(PANTS);
        assertEq(wv.workshopType(PANTS).restockedAt, cracks);
        uint256[] memory one = new uint256[](1);
        uint8[] memory slots = new uint8[](1);
        uint8[] memory tiers = new uint8[](1);
        bool[] memory prize = new bool[](1);
        (one[0], prize[0]) = (40, true);
        wa.workshopSetTypes(one, slots, tiers, prize);
        wr.toyMockCap(40, 1000);
        for (uint256 k; k < 12; ++k) {
            settle(ids[k]);
            assertEq(wv.workshopCrackOf(ids[k]).typeId, picks[k], "a restock after the crack never changes its pick");
            assertTrue(picks[k] != PANTS && picks[k] != 40);
        }
        // a crack made after the restock may hatch it
        bool sawPants;
        for (uint256 k; k < 40 && !sawPants; ++k) {
            uint256 later = crack(alice, 0);
            settle(later);
            sawPants = wv.workshopCrackOf(later).typeId == PANTS;
        }
        assertTrue(sawPants, "later cracks see the restocked prize");
    }

    function test_ASoldOutTierRollsDownAndIsMarked() public {
        uint16[6] memory row = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(1, row);
        soldOut(SNOW_CAP); // the only uncommon prize
        uint256 id = crack(alice, 1);
        vm.roll(block.number + 2);
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopPoolSoldOut(1, SNOW_CAP);
        assertEq(eggs.workshopCrackSettle(id), LibWorkshop.CRACK_WON);
        WorkshopCrackView memory c = wv.workshopCrackOf(id);
        assertEq(c.prizeTier, 0, "rolled down to common");
        assertTrue(c.typeId == CAP || c.typeId == PANTS || c.typeId == PUP);
        assertEq(wv.workshopPool(1).length, 1, "the list keeps it");
        assertTrue(wv.workshopType(SNOW_CAP).soldOut, "marked: no egg hatches it");
    }

    /// @dev S17: before the fix a sold-out type left its pool for good, so a prize the owner restocked (a higher
    ///      supply cap) never hatched again. `workshopRestock` lets it hatch again (for cracks made after it), only
    ///      when the wardrobe can mint it.
    function test_S17_ARestockedPrizeHatchesAgain() public {
        uint16[6] memory row = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(1, row);
        soldOut(SNOW_CAP);
        uint256 id = crack(alice, 1);
        settle(id);
        assertTrue(wv.workshopType(SNOW_CAP).soldOut);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotRestockable.selector, SNOW_CAP));
        eggs.workshopRestock(SNOW_CAP); // still sold out
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotRestockable.selector, CAP));
        eggs.workshopRestock(CAP); // never sold out
        restock(SNOW_CAP);
        vm.expectEmit(true, true, false, true, diamond);
        emit WorkshopPoolRestocked(1, SNOW_CAP, id);
        vm.prank(stranger); // anyone
        eggs.workshopRestock(SNOW_CAP);
        assertEq(wv.workshopPool(1).length, 1);
        assertFalse(wv.workshopType(SNOW_CAP).soldOut);
        assertEq(wv.workshopType(SNOW_CAP).restockedAt, id);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNotRestockable.selector, SNOW_CAP));
        eggs.workshopRestock(SNOW_CAP); // never twice
        uint256 again = crack(alice, 1);
        assertEq(settle(again), LibWorkshop.CRACK_WON);
        assertEq(wv.workshopCrackOf(again).typeId, SNOW_CAP, "it hatches again");
    }

    /// @dev R3: before, a roll whose tier and every tier below were sold out gave the egg back, so with the low
    ///      tiers sold out every egg could be cracked again until it rolled high: an egg worth more than its row says,
    ///      and the recycle → build loop paid again. Now the egg is spent and pays what recycling a copy of the rolled
    ///      tier pays in Pellets.
    function test_R3_AllSoldOutPaysTheRolledTiersPellets() public {
        uint16[6] memory row = [uint16(0), 10_000, 0, 0, 0, 0];
        wa.workshopSetEggTable(1, row);
        soldOut(SNOW_CAP);
        soldOut(CAP);
        soldOut(PANTS);
        soldOut(PUP);
        uint256 id = crack(alice, 1);
        vm.roll(block.number + 2);
        uint256 paid = LibWorkshop.pelletCost(1) * 9_000 / 10_000;
        vm.expectEmit(true, true, true, true, diamond);
        emit WorkshopCrackPaid(id, aliceId, alice, 1, 1, paid);
        assertEq(eggs.workshopCrackSettle(id), LibWorkshop.CRACK_PAID);
        assertEq(bal(alice, LibSendlingIds.eggId(1)), 0, "the egg never comes back");
        assertEq(bal(alice, pellets()), paid);
        WorkshopCrackView memory c = wv.workshopCrackOf(id);
        assertEq(c.pellets, paid);
        assertEq(c.prizeTier, 1, "the rolled tier");
        assertEq(c.returnReason, LibWorkshop.RETURN_SOLD_OUT);
        assertBooks(LibSendlingIds.eggId(1));
    }

    /// @dev R3 and R11: what eggs actually pay with the common prizes sold out, valued with the test's own price list
    ///      (never the rule's eggWorth): (a) the common loop earns no egg progress at all while the common prizes are
    ///      sold out, so it only ever costs the cut; (b) common eggs earned before are each spent once, paying a
    ///      common recycle's Pellets on a common roll or an uncommon item, never coming back to roll again.
    function test_R3_R11_WithTheCommonPrizesSoldOutTheLoopAndItsEggsNeverPay() public {
        uint256[6] memory price = [uint256(100), 300, 1_300, 5_300, 25_000, 130_000]; // Pellets a build takes
        // eggs earned while the common prizes had stock
        uint256 held = 12;
        mintTo(alice, LibSendlingIds.eggId(0), held);
        soldOut(PANTS);
        soldOut(PUP);
        // (a) Alice loops her own common cap 20 times with every common prize sold out (CAP too, once she has hers)
        wr.toyMockGive(alice, CAP, 1);
        soldOut(CAP);
        uint256 spent;
        uint256 got;
        for (uint256 round; round < 20; ++round) {
            mintTo(alice, pellets(), price[0]);
            spent += price[0];
            (uint256 p, uint256 e) = recycle(alice, CAP, 1);
            got += p;
            assertEq(e, 0, "no egg");
            uint256 id = build(alice, CAP);
            vm.warp(wv.workshopBuildOf(id).readyAt);
            vm.prank(alice);
            ws.workshopClaim(id);
        }
        assertEq(wv.workshopTinkerOf(aliceId).eggProgress[0], 0, "no egg progress while the common prizes are sold out");
        assertLt(got, spent, "the loop only ever costs the cut");
        // (b) the eggs she held: each cracked once and spent, never back to roll again; a common roll pays a common
        // recycle's Pellets (less than a common is worth), an uncommon roll hatches the uncommon
        uint256[] memory ids = new uint256[](held);
        for (uint256 k; k < held; ++k) {
            vm.prank(alice);
            ids[k] = eggs.workshopCrack(0);
        }
        vm.roll(block.number + 2);
        uint256 paidN;
        for (uint256 k; k < held; ++k) {
            uint8 state = eggs.workshopCrackSettle(ids[k]);
            WorkshopCrackView memory c = wv.workshopCrackOf(ids[k]);
            if (state == LibWorkshop.CRACK_PAID) {
                ++paidN;
                assertEq(c.prizeTier, 0, "a common roll");
                assertEq(c.pellets, (price[0] * 9_000) / 10_000, "a common recycle's Pellets");
                assertLt(c.pellets, price[0], "worth less than the common it rolled");
            } else {
                assertEq(state, LibWorkshop.CRACK_WON, "never the egg back");
                assertEq(c.prizeTier, 1, "an uncommon roll hatches the uncommon");
                assertEq(c.typeId, SNOW_CAP);
            }
        }
        assertGt(paidN, 0, "some rolled common");
        assertEq(bal(alice, LibSendlingIds.eggId(0)), 0, "every egg spent once");
        assertEq(bal(esc, LibSendlingIds.eggId(0)), 0);
        // and once a common prize is back in stock (the owner raised CAP's cap and anyone restocked), progress resumes
        restock(CAP);
        eggs.workshopRestock(CAP);
        (, uint256 e2) = recycle(alice, CAP, 1);
        e2;
        assertEq(wv.workshopTinkerOf(aliceId).eggProgress[0], wv.workshopConfig().eggBps[0]);
    }

    /// @dev R41: eggs are one ledger id and crack with the row in force at the crack. Before, the owner could lower a
    ///      yield and then set a richer row the rule allowed at the new yield, so eggs (and progress) earned at the
    ///      old yield, which cost fewer Pellets, became worth more than they cost. Valued with the test's own prices:
    ///      an uncommon egg earned at 8.75 % of an egg a copy cost 10 % × 300 ÷ 0.0875 = 342 Pellets; a row hatching
    ///      only rares would make it worth 1,300.
    function test_R41_ARicherRowNeverRevaluesEggsAlreadyEarned() public {
        assertEq(wv.workshopConfig().eggBps[1], 875);
        wr.toyMockGive(alice, SNOW_CAP, 3);
        recycle(alice, SNOW_CAP, 3); // progress earned at 875 bps a copy, 10 % cut
        assertEq(wv.workshopTinkerOf(aliceId).eggProgress[1], 2_625);
        uint256 cutBps = 1_000;
        uint256 costPerEgg = (cutBps * 300 * 10_000) / (uint256(875) * 10_000); // Pellets the cut kept per egg (342)
        wa.workshopSetEggYield(1, 230); // allowed: below the rule at the rich row below
        uint16[6] memory rich = [uint16(0), 0, 10_000, 0, 0, 0];
        uint256 worth = uint256(10_000) * 1_300; // that row's worth (× 10,000), by the test's prices
        assertGt(worth / 10_000, costPerEgg, "that row would pay for eggs already earned");
        uint256 max = wv.workshopConfig().eggWorthMax[1];
        assertLe(max / 10_000, costPerEgg, "the most a row may be worth is what those eggs cost");
        vm.expectRevert(abi.encodeWithSelector(WorkshopEggTableTooRich.selector, 1, worth, max));
        wa.workshopSetEggTable(1, rich);
        // a row no richer than the eggs cost is fine
        uint16[6] memory fair = [uint16(5_000), 4_000, 1_000, 0, 0, 0]; // worth 300 Pellets
        assertLe(uint256(5_000) * 100 + 4_000 * 300 + 1_000 * 1_300, max);
        wa.workshopSetEggTable(1, fair);
    }

    function test_AWardrobeThatCantMintOrAnswerGivesTheEggBack() public {
        uint256 a = crack(alice, 0);
        uint256 b = crack(alice, 0);
        vm.roll(block.number + 2);
        wr.toyMockWardrobeFail(true, false, false);
        assertEq(eggs.workshopCrackSettle(a), LibWorkshop.CRACK_RETURNED);
        assertEq(wv.workshopCrackOf(a).returnReason, LibWorkshop.RETURN_MINT_FAILED);
        wr.toyMockWardrobeFail(false, false, true);
        assertEq(eggs.workshopCrackSettle(b), LibWorkshop.CRACK_RETURNED);
        assertEq(wv.workshopPool(0).length, 3, "a wardrobe that can't answer empties no pool");
        assertEq(bal(alice, LibSendlingIds.eggId(0)), 2);
    }

    function test_ACrackWithoutAWardrobeModuleGivesTheEggBack() public {
        setUpToy(true, false);
        _workshop();
        uint256 id = crack(alice, 3);
        assertEq(settle(id), LibWorkshop.CRACK_RETURNED);
        assertEq(bal(alice, LibSendlingIds.eggId(3)), 1);
    }

    function test_ASettleCantBeStarvedIntoGivingTheEggBack() public {
        uint256 id = crack(alice, 0);
        vm.roll(block.number + 2);
        (bool ok,) = diamond.call{gas: 400_000}(abi.encodeCall(WorkshopEggFacet.workshopCrackSettle, (id)));
        assertFalse(ok, "too little gas reverts the settle");
        assertEq(wv.workshopCrackOf(id).state, LibWorkshop.CRACK_PENDING, "it waits for a settle with gas");
        assertEq(eggs.workshopCrackSettle(id), LibWorkshop.CRACK_WON);
    }

    /// @dev A settle walks a whole tier when its random draws only meet sold-out types: 70 of them never make it give
    ///      the egg back, and its gas stays bounded.
    function test_ASettleWalksAWholeTierOfSoldOutTypes() public {
        quietEggs();
        // 70 epic types the wardrobe has no copies left of (no cap)
        uint256[] memory ids = new uint256[](70);
        uint8[] memory slots = new uint8[](70);
        uint8[] memory tiers = new uint8[](70);
        bool[] memory prize = new bool[](70);
        for (uint256 i; i < 70; ++i) (ids[i], tiers[i], prize[i]) = (500 + i, 3, true);
        wa.workshopSetTypes(ids, slots, tiers, prize);
        uint16[6] memory row = [uint16(0), 0, 0, 10_000, 0, 0];
        wa.workshopSetEggTable(3, row);
        uint256 a = crack(alice, 3);
        vm.roll(block.number + 2);
        uint256 g = gasleft();
        assertEq(eggs.workshopCrackSettle(a), LibWorkshop.CRACK_WON, "rolled down to the mitt at once");
        assertLt(g - gasleft(), 6_000_000, "bounded");
        assertEq(wv.workshopCrackOf(a).typeId, MITT);
        assertEq(wv.workshopPool(3).length, 70, "the list keeps them, marked");
        for (uint256 i; i < 70; ++i) assertTrue(wv.workshopType(500 + i).soldOut);
        // the next crack skips the marked ones cheaply
        uint256 b = crack(alice, 3);
        vm.roll(block.number + 2);
        g = gasleft();
        assertEq(eggs.workshopCrackSettle(b), LibWorkshop.CRACK_WON);
        assertLt(g - gasleft(), 1_500_000);
    }

    /// @dev R36: before, when a tier's random draws only met sold-out types, the settle walked the list from its
    ///      start and hatched the FIRST listed type with stock, so in a mostly sold-out tier one type took most of the
    ///      hatches. Now that fallback draws among the types not marked sold out: 64 epic types, two with stock (the
    ///      first two listed), and 60 cracks share out about evenly.
    function test_R36_TheItemPickStaysUniformInAMostlySoldOutTier() public {
        quietEggs();
        uint256[] memory ids = new uint256[](64);
        uint8[] memory slots = new uint8[](64);
        uint8[] memory tiers = new uint8[](64);
        bool[] memory prize = new bool[](64);
        for (uint256 i; i < 64; ++i) (ids[i], tiers[i], prize[i]) = (600 + i, 3, true);
        wa.workshopSetTypes(ids, slots, tiers, prize);
        wr.toyMockCap(600, 1_000);
        wr.toyMockCap(601, 1_000);
        uint16[6] memory row = [uint16(0), 0, 0, 10_000, 0, 0];
        wa.workshopSetEggTable(3, row);
        // a first crack marks the 62 sold-out types as it meets them
        settle(crack(alice, 3));
        uint256[] memory cracks = new uint256[](60);
        for (uint256 k; k < 60; ++k) cracks[k] = crack(alice, 3);
        vm.roll(block.number + 2);
        uint256 first;
        for (uint256 k; k < 60; ++k) {
            assertEq(eggs.workshopCrackSettle(cracks[k]), LibWorkshop.CRACK_WON);
            uint256 got = wv.workshopCrackOf(cracks[k]).typeId;
            assertTrue(got == 600 || got == 601);
            if (got == 600) ++first;
        }
        assertGe(first, 18, "the first listed type gets about half");
        assertLe(first, 42, "never most of them");
    }

    function test_CrackRefusals() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadTier.selector, 6));
        eggs.workshopCrack(6);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, LibSendlingIds.eggId(2), 0, 1));
        eggs.workshopCrack(2);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNoSuchCrack.selector, 9));
        eggs.workshopCrackSettle(9);
        assertEq(wv.workshopCrackOf(9).id, 0);
    }

    function test_CrackingEarnsSendPowerOncePerCrack() public {
        uint256 before = points(aliceId);
        crack(alice, 0);
        assertGt(points(aliceId), before);
    }

    // ------------------------------------------------------------------
    // the owner's levers
    // ------------------------------------------------------------------

    function test_TheLeversAreBounded() public {
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetCut(499);
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetCut(5_001);
        wa.workshopSetCut(5_000);
        assertEq(wv.workshopConfig().pelletYield[0], 50);
        for (uint8 t; t < 6; ++t) wa.workshopSetEggYield(t, 0); // the loop rule: a 5 % cut leaves room for less
        wa.workshopSetCut(500);
        assertEq(wv.workshopConfig().pelletYield[0], 95);

        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetEggYield(0, 5_001);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadTier.selector, 6));
        wa.workshopSetEggYield(6, 0);
        wa.workshopSetEggYield(0, 0);
        assertEq(wv.workshopConfig().eggBps[0], 0);

        uint16[6] memory row = [uint16(5_000), 5_000, 1, 0, 0, 0];
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetEggTable(0, row); // 10,001
        row = [uint16(5_000), 0, 5_000, 0, 0, 0];
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetEggTable(0, row); // rare from a common egg
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadTier.selector, 6));
        wa.workshopSetEggTable(6, row);
        wa.workshopSetEggTable(1, row);

        uint32[6] memory times = [uint32(600), 600, 600, 600, 600, 400 days];
        wa.workshopSetBuildTimes(times);
        times[0] = 599;
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetBuildTimes(times);
        times[0] = 600;
        times[5] = 400 days + 1;
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetBuildTimes(times);

        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetRushRate(1e15 - 1);
        vm.expectRevert(WorkshopBadConfig.selector);
        wa.workshopSetRushRate(1_000e18 + 1);
        wa.workshopSetRushRate(1e18);
        assertEq(wv.workshopConfig().rushRate, 1e18);
    }

    function test_OnlyTheOwnerPullsTheLevers() public {
        uint16[6] memory row = LibWorkshop.defaultEggTable()[0];
        uint32[6] memory times = LibWorkshop.defaultBuildTimes();
        vm.startPrank(alice);
        vm.expectRevert();
        wa.workshopSetCut(1_000);
        vm.expectRevert();
        wa.workshopSetEggYield(0, 1);
        vm.expectRevert();
        wa.workshopSetEggTable(0, row);
        vm.expectRevert();
        wa.workshopSetBuildTimes(times);
        vm.expectRevert();
        wa.workshopSetRushRate(1e18);
        vm.expectRevert();
        wa.workshopSweepStranded(pellets());
        vm.stopPrank();
    }

    function test_AQueuedBuildKeepsItsTime() public {
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        uint64 readyAt = wv.workshopBuildOf(id).readyAt;
        uint32[6] memory times = [uint32(400 days), 400 days, 400 days, 400 days, 400 days, 400 days];
        wa.workshopSetBuildTimes(times);
        assertEq(wv.workshopBuildOf(id).readyAt, readyAt);
    }

    function test_SweepTakesOnlyWhatIsOutsideTheBooks() public {
        wr.toyMockGive(alice, CAP, 3);
        recycle(alice, CAP, 2);
        vm.expectRevert(abi.encodeWithSelector(WorkshopNothingToSweep.selector, copy(CAP)));
        wa.workshopSweepStranded(copy(CAP));
        vm.prank(alice);
        ledger.transfer(esc, copy(CAP), 1); // a stray copy
        assertEq(wa.workshopSweepStranded(copy(CAP)), 1);
        assertEq(bal(treasury, copy(CAP)), 1);
        assertEq(bal(esc, copy(CAP)), 2, "the stock stays");
        assertBooks(copy(CAP));
    }

    // ------------------------------------------------------------------
    // the pause
    // ------------------------------------------------------------------

    function test_ThePauseStopsMovesForEveryoneButNotTheExits() public {
        wr.toyMockGive(alice, CAP, 1);
        kit(alice, PANTS);
        uint256 id = build(alice, PANTS);
        uint256 c = crack(alice, 0);
        mintTo(alice, LibSendlingIds.eggId(0), 1);
        giveSend(alice, 10 ether);
        admin.adminSetPaused(LibWorkshop.MODULE, true);
        bytes32 m = LibWorkshop.MODULE;
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        ws.workshopRecycle(CAP, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        ws.workshopBuild(PANTS);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        ws.workshopRush(id, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        eggs.workshopCrack(0);
        vm.stopPrank();
        // the owner is not exempt from a player's move either
        wr.toyMockGive(owner, CAP, 1);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, m));
        ws.workshopRecycle(CAP, 1);
        // the exits stay open
        vm.roll(block.number + 2);
        eggs.workshopCrackSettle(c);
        vm.warp(block.timestamp + 65_844);
        vm.prank(alice);
        assertTrue(ws.workshopClaim(id));
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function test_Views() public {
        WorkshopTypeView memory none = wv.workshopType(3);
        assertFalse(none.set);
        uint256[] memory ids = new uint256[](2);
        (ids[0], ids[1]) = (CAP, 3);
        WorkshopTypeView[] memory list = wv.workshopTypes(ids);
        assertEq(list.length, 2);
        assertTrue(list[0].set);
        assertEq(list[0].pellets, 100);
        (uint256 p, uint256 s_, uint256 core, uint256 egg, uint256 bp, uint256 cp) = wv.workshopIdsOf(MITT);
        assertEq(p, pellets());
        assertEq(s_, spark());
        assertEq(core, LibSendlingIds.coreId(4, 2));
        assertEq(egg, LibSendlingIds.eggId(2));
        assertEq(bp, LibSendlingIds.blueprintId(MITT));
        assertEq(cp, copy(MITT));
        uint256[] memory pool = wv.workshopPool(0);
        assertEq(pool.length, 3);
        assertEq(pool[0], CAP);
        vm.expectRevert(abi.encodeWithSelector(WorkshopBadTier.selector, 6));
        wv.workshopPool(6);
        assertEq(wv.workshopBuildOf(1).id, 0);
        (uint256 left, uint256 cost, uint256 rate) = wv.workshopRushQuote(1);
        assertEq(left + cost, 0);
        assertEq(rate, 1e17);
    }
}
