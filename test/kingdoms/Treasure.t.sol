// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KbFixture, KbForeignTreasureSeed} from "./KbFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdTreasure, KdNoSuchTreasure} from "../../contracts/kingdoms/libraries/LibKdTreasure.sol";
import {
    LibKdTreasureSwap,
    IKdTreasureEvents,
    TreasureEmptyName,
    TreasureNameTaken,
    TreasureZeroAmount,
    TreasureSameTreasure,
    TreasureNoSuchSwap,
    TreasureSwapClosed,
    TreasureAlreadyInitialized
} from "../../contracts/kingdoms/libraries/LibKdTreasureSwap.sol";
import {TreasureInit} from "../../contracts/kingdoms/init/TreasureInit.sol";

contract KbTreasureTest is KbFixture {
    bytes32 internal constant MODULE = "kingdoms.treasure";

    function setUp() public {
        setUpKb();
        cutTreasure();
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitCreatesTheDefaultTreasuresAndSwap() public view {
        assertEq(treasure.treasureCount(), 3);
        LibKdTreasureSwap.SchemaView memory k = treasure.treasureSchema(KYBER);
        assertEq(k.name, "Kyber Shard");
        assertEq(k.rank, 1);
        assertEq(k.ledgerId, treasureId(KYBER));
        assertEq(treasure.treasureAt(1).name, "Gravity Orb");
        assertEq(treasure.treasureAt(1).rank, 2);
        assertEq(treasure.treasureAt(2).name, "Dragon Scale");
        assertEq(treasure.treasureAt(2).rank, 2);
        assertEq(ledger.name(treasureId(ORB)), "Gravity Orb");
        assertEq(ledger.symbol(treasureId(ORB)), "TREASURE");
        assertEq(ledger.decimals(treasureId(ORB)), 0);

        assertEq(treasure.treasureSwapCount(), 1);
        LibKdTreasureSwap.Swap memory sw = treasure.treasureSwapAt(0);
        assertEq(sw.id, 1);
        assertEq(sw.fromId, KYBER);
        assertEq(sw.toId, ORB);
        assertEq(sw.quantity, 3);
        assertTrue(sw.active);
    }

    function test_InitRunsOnce() public {
        TreasureInit again = new TreasureInit();
        vm.expectRevert(TreasureAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(TreasureInit.initTreasure, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initTreasure();
    }

    /// @dev Another module created the schemas first: the init creates none
    ///      and finds Omni-Kingdoms' spellings by name.
    function test_InitReusesSchemasAnotherModuleCreated() public {
        setUpKb();
        KbForeignTreasureSeed seed = new KbForeignTreasureSeed();
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(seed), abi.encodeCall(seed.seedOmniNames, ()));
        cutTreasure();
        assertEq(treasure.treasureCount(), 4);
        assertEq(treasure.treasureSchema(3).name, "Phoenix Feather");
        assertEq(treasure.treasureSchema(4).name, "Dragon Scale"); // the one default missing
        LibKdTreasureSwap.Swap memory sw = treasure.treasureSwapAt(0);
        assertEq(sw.fromId, 1);
        assertEq(sw.toId, 2);
        assertEq(treasure.treasureFind("Kyber Shard"), 1);
        assertEq(treasure.treasureFind("gravity orb"), 0);
    }

    function test_InitCreatesMissingDefaultsAfterAForeignSeed() public {
        setUpKb();
        KbForeignTreasureSeed seed = new KbForeignTreasureSeed();
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(seed), abi.encodeCall(seed.seedUnknownNames, ()));
        cutTreasure();
        assertEq(treasure.treasureCount(), 4);
        assertEq(treasure.treasureFind("Kyber Shard"), 2);
        assertEq(treasure.treasureFind("Gravity Orb"), 3);
        assertEq(treasure.treasureFind("Dragon Scale"), 4);
        assertEq(treasure.treasureSwapCount(), 1);
        LibKdTreasureSwap.Swap memory sw = treasure.treasureSwapAt(0);
        assertEq(sw.fromId, 2);
        assertEq(sw.toId, 3);
    }

    // ------------------------------------------------------------------
    // schemas
    // ------------------------------------------------------------------

    function test_CreateSchema() public {
        vm.expectEmit(diamond);
        emit IKdTreasureEvents.TreasureSchemaCreated(4, 3, "Phoenix Feather");
        assertEq(treasure.treasureCreateSchema(3, "Phoenix Feather", "ipfs://p"), 4);
        assertEq(treasure.treasureSchema(4).uri, "ipfs://p");
        assertEq(treasure.treasureSchemas().length, 4);
        assertEq(treasure.treasureFind("phoenix-feather"), 4);
    }

    function test_CreateSchemaRejectsEmptyAndRepeatedNames() public {
        vm.expectRevert(TreasureEmptyName.selector);
        treasure.treasureCreateSchema(1, "", "");
        vm.expectRevert(abi.encodeWithSelector(TreasureNameTaken.selector, "kyber shard"));
        treasure.treasureCreateSchema(1, "kyber shard", "");
        vm.expectRevert(abi.encodeWithSelector(TreasureNameTaken.selector, "KYBER-SHARD"));
        treasure.treasureCreateSchema(1, "KYBER-SHARD", "");
    }

    function test_AdminIsOwnerOnly() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        treasure.treasureCreateSchema(1, "Pebble", "");
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        treasure.treasureCreateSwap(ORB, SCALE, 2);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        treasure.treasureSetSwapActive(1, false);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // minting
    // ------------------------------------------------------------------

    /// @dev Regression: Omni-Kingdoms' `mintTreasure` (TreasureFacet.sol:104-107)
    ///      let anyone mint any treasure to any player.
    function test_RegressionMintIsOwnerOnly() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        treasure.treasureMint(alice, ORB, 1);
        assertEq(bal(alice, treasureId(ORB)), 0);
    }

    function test_OwnerMintsToAnAccount() public {
        vm.expectEmit(diamond);
        emit IKdTreasureEvents.TreasureMinted(alice, ORB, 5);
        treasure.treasureMint(alice, ORB, 5);
        assertEq(bal(alice, treasureId(ORB)), 5);
        assertEq(ledger.totalSupply(treasureId(ORB)), 5);
        uint256[] memory balances = treasure.treasureBalancesOf(alice);
        assertEq(balances.length, 3);
        assertEq(balances[1], 5);
        // account-held, so it trades like any ledger token
        vm.prank(alice);
        ledger.transfer(bob, treasureId(ORB), 2);
        assertEq(bal(bob, treasureId(ORB)), 2);
    }

    function test_MintReverts() public {
        vm.expectRevert(TreasureZeroAmount.selector);
        treasure.treasureMint(alice, ORB, 0);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 9));
        treasure.treasureMint(alice, 9, 1);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        treasure.treasureMint(alice, ORB, 1);
    }

    // ------------------------------------------------------------------
    // swaps
    // ------------------------------------------------------------------

    function test_SwapBurnsQuantityTimesAndMints() public {
        treasure.treasureMint(alice, KYBER, 7);
        vm.expectEmit(diamond);
        emit IKdTreasureEvents.TreasureSwapped(alice, 1, 2);
        vm.prank(alice);
        treasure.treasureSwap(1, 2);
        assertEq(bal(alice, treasureId(KYBER)), 1);
        assertEq(bal(alice, treasureId(ORB)), 2);
        assertEq(ledger.totalSupply(treasureId(KYBER)), 1);
        assertEq(treasure.treasureSwaps()[0].swapped, 2);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, treasureId(KYBER), 1, 3));
        treasure.treasureSwap(1, 1);
    }

    function test_SwapReverts() public {
        treasure.treasureMint(alice, KYBER, 9);
        vm.startPrank(alice);
        vm.expectRevert(TreasureZeroAmount.selector);
        treasure.treasureSwap(1, 0);
        vm.expectRevert(abi.encodeWithSelector(TreasureNoSuchSwap.selector, 2));
        treasure.treasureSwap(2, 1);
        vm.stopPrank();

        treasure.treasureSetSwapActive(1, false);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(TreasureSwapClosed.selector, 1));
        treasure.treasureSwap(1, 1);
        treasure.treasureSetSwapActive(1, true);

        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        treasure.treasureSwap(1, 1);
    }

    /// @dev Regression: `_createTreasureSwap` stored the schema count as the
    ///      swap's id (TreasureFacet.sol:57-58); ids now count swaps.
    function test_RegressionSwapIdsCountSwaps() public {
        vm.expectEmit(diamond);
        emit IKdTreasureEvents.TreasureSwapCreated(2, ORB, SCALE, 2);
        uint256 id = treasure.treasureCreateSwap(ORB, SCALE, 2);
        assertEq(id, 2);
        assertEq(treasure.treasureSwapAt(1).id, 2);
        assertEq(treasure.treasureCount(), 3);
    }

    function test_CreateSwapValidates() public {
        vm.expectRevert(abi.encodeWithSelector(TreasureSameTreasure.selector, ORB));
        treasure.treasureCreateSwap(ORB, ORB, 2);
        vm.expectRevert(TreasureZeroAmount.selector);
        treasure.treasureCreateSwap(ORB, SCALE, 0);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 4));
        treasure.treasureCreateSwap(4, SCALE, 1);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchTreasure.selector, 0));
        treasure.treasureSchema(0);
    }

    /// @dev A swap run t times burns exactly q * t and mints exactly t.
    function testFuzz_SwapConservesUnits(uint8 quantity, uint16 times, uint32 extra) public {
        quantity = uint8(bound(quantity, 1, 50));
        times = uint16(bound(times, 1, 1000));
        uint256 id = treasure.treasureCreateSwap(ORB, SCALE, quantity);
        uint256 start = uint256(quantity) * times + extra;
        treasure.treasureMint(alice, ORB, start);
        vm.prank(alice);
        treasure.treasureSwap(id, times);
        assertEq(bal(alice, treasureId(ORB)), extra);
        assertEq(bal(alice, treasureId(SCALE)), times);
        assertEq(ledger.totalSupply(treasureId(ORB)), extra);
    }
}
