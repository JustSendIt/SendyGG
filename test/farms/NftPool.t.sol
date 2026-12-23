// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "./FarmsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {NftPoolFacet} from "../../contracts/farms/NftPoolFacet.sol";
import {NftPoolManageFacet} from "../../contracts/farms/NftPoolManageFacet.sol";
import {NftPoolViewFacet} from "../../contracts/farms/NftPoolViewFacet.sol";
import {NftPoolInit} from "../../contracts/farms/init/NftPoolInit.sol";
import "../../contracts/farms/libraries/LibSendNftPool.sol";
import {LibSendlingIds} from "../../contracts/sendlings/libraries/LibSendlingIds.sol";

/// @dev A contract trader with no receive(), no fallback and no token hooks:
///      if a swap called back into the trader it would revert.
contract FarmsHooklessTrader {
    NftPoolFacet internal immutable pools;

    constructor(address diamond) {
        pools = NftPoolFacet(diamond);
    }

    function buy(uint256 poolId, uint256[] calldata ids, uint256 max) external returns (uint256) {
        return pools.nftPoolBuy(poolId, ids, max, block.timestamp);
    }

    function sell(uint256 poolId, uint256[] calldata ids, uint256 min) external returns (uint256) {
        return pools.nftPoolSell(poolId, ids, min, block.timestamp);
    }
}

contract NftPoolTest is FarmsFixture {
    NftPoolFacet internal pools;
    NftPoolManageFacet internal manage;
    NftPoolViewFacet internal views;
    address internal treasury = makeAddr("treasury");
    bytes32 internal constant MODULE = "farms.nftPool";

    uint256 internal constant T0 = 1_700_000_000;

    function setUp() public {
        setUpTd();
        cutNftPool();
        pools = NftPoolFacet(diamond);
        manage = NftPoolManageFacet(diamond);
        views = NftPoolViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        vm.warp(T0);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function spec(NftPoolType t, NftPoolCurve c, uint256 spot, uint256 delta, uint256 fee)
        internal
        pure
        returns (NftPoolSpec memory)
    {
        return NftPoolSpec({collection: HEROES, poolType: t, curve: c, spotPrice: spot, delta: delta, feeBps: fee});
    }

    /// @dev alice: TRADE, linear, spot 1 ETH, delta 0.1 ETH, 5% LP fee, heroes 1-3, 5 ETH.
    function tradePool() internal returns (uint256 poolId) {
        uint256[] memory ids = mintHeroes(alice, 1, 3);
        giveEth(alice, 5 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        poolId = pools.nftPoolCreate(spec(NftPoolType.TRADE, NftPoolCurve.LINEAR, 1 ether, 0.1 ether, 500), ids, 5 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow("farms.nftPool");
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    /// @dev S26: before the fix a pool took Sendlings at one spot price; a trader bought one, unfuelled it,
    ///      emptied its pocket and took its pieces off, then sold the bare id back. A Sendling, or its collection,
    ///      never goes into a pool now.
    function test_S26_ASendlingNeverGoesIntoAPool() public {
        uint256 sendlings = LibSendlingIds.sendlingId(0); // the collection key
        uint256 sid = LibSendlingIds.sendlingId(7);
        mintTo(alice, sid, 1);
        giveEth(alice, 5 ether);
        NftPoolSpec memory sp = spec(NftPoolType.TRADE, NftPoolCurve.LINEAR, 1 ether, 0.1 ether, 500);
        sp.collection = sendlings;
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolSendlingNotPoolable.selector, sendlings));
        pools.nftPoolCreate(sp, new uint256[](0), 1 ether);
        vm.stopPrank();
        // nor into a pool of another collection
        uint256 poolId = tradePool();
        uint256[] memory ids = new uint256[](1);
        ids[0] = sid;
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolSendlingNotPoolable.selector, sid));
        pools.nftPoolAddLiquidity(poolId, ids, 0);
        assertEq(ledger.ledgerOwnerOf(sid), alice);
    }

    function test_InitSetsTheDeployScriptProtocolFee() public view {
        NftPoolConfigView memory c = views.nftPoolConfig();
        assertEq(c.protocolFeeBps, 25);
        assertEq(c.maxProtocolFeeBps, 1_000);
        assertEq(c.maxFeeBps, 9_000);
        assertEq(c.maxLinearDelta, 10 ether);
        assertEq(c.maxExponentialDelta, 2e18);
        assertEq(c.maxSpotPrice, 1_000_000 ether);
        assertEq(c.minDeposit, 0.05 ether);
        assertEq(c.maxItemsPerSwap, 100);
        assertEq(c.maxPoolsPerCreatorCollection, 20);
        assertEq(c.parameterTimelock, 24 hours);
        assertEq(c.ownerTimelock, 48 hours);
        assertEq(c.withdrawCooldown, 600); // seconds (the source's "..._BLOCKS" constant)
        assertEq(c.treasury, treasury);
        assertEq(c.escrow, esc());
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        NftPoolInit again = new NftPoolInit();
        vm.expectRevert(NftPoolAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(NftPoolInit.initNftPool, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initNftPool();
    }

    // ------------------------------------------------------------------
    // create
    // ------------------------------------------------------------------

    function test_CreateEscrowsNftsAndEthAndIndexesThePool() public {
        uint256 poolId = tradePool();
        assertEq(poolId, 1);
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.collection, HEROES);
        assertEq(v.owner, alice);
        assertEq(v.creator, alice);
        assertEq(uint8(v.poolType), uint8(NftPoolType.TRADE));
        assertEq(v.spotPrice, 1 ether);
        assertEq(v.delta, 0.1 ether);
        assertEq(v.feeBps, 500);
        assertEq(v.protocolFeeBps, 25);
        assertEq(v.ethBalance, 5 ether);
        assertEq(v.heldCount, 3);
        assertEq(v.createdAt, T0);
        assertEq(views.nftPoolCount(), 1);
        assertEq(views.nftPoolAt(0).id, 1);
        assertEq(views.nftPoolsOf(alice), one(1));
        assertEq(views.nftPoolsOfCollection(HEROES), one(1));
        assertEq(views.nftPoolHeldIds(1).length, 3);
        assertEq(views.nftPoolOfToken(heroId(2)), 1);
        assertEq(views.nftPoolEthHeld(), 5 ether);
        assertEq(views.nftPoolCreatedBy(alice, HEROES), 1);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
        assertEq(bal(esc(), ETH), 5 ether);
        assertEq(bal(alice, ETH), 0);
    }

    function test_CreateWrapsMsgValueAndKeepsTheRestAsLedgerEth() public {
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        pools.nftPoolCreate{value: 1 ether}(
            spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.1 ether, 0.01 ether, 0), none(), 0.4 ether
        );
        assertEq(views.nftPoolGet(1).ethBalance, 0.4 ether);
        assertEq(bal(alice, ETH), 0.594 ether, "the rest less the 0.006 ETH opening fee");
    }

    function test_CreateRejectsBadParameters() public {
        giveEth(alice, 10 ether);
        giveEth(alice, 11 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        // not a collection key: SEND, a hero id rather than the hero key, kind ITEM
        vm.expectRevert(abi.encodeWithSelector(NftPoolBadCollection.selector, SEND));
        pools.nftPoolCreate(NftPoolSpec(SEND, NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0, 0), none(), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolBadCollection.selector, heroId(1)));
        pools.nftPoolCreate(NftPoolSpec(heroId(1), NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0, 0), none(), 1 ether);
        uint256 items = uint256(LibLedger.KIND_ITEM) << 248;
        vm.expectRevert(abi.encodeWithSelector(NftPoolBadCollection.selector, items));
        pools.nftPoolCreate(NftPoolSpec(items, NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0, 0), none(), 1 ether);
        // seed
        vm.expectRevert(abi.encodeWithSelector(NftPoolMinDeposit.selector, 0.04 ether, 0));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0, 0), none(), 0.04 ether);
        // spot
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidSpotPrice.selector, 0));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0, 0, 0), none(), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolSpotPriceTooHigh.selector, 1_000_000 ether + 1));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 1_000_000 ether + 1, 0, 0), none(), 1 ether);
        // delta
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidDelta.selector, 10 ether + 1));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 10 ether + 1, 0), none(), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidDelta.selector, 1e18));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.EXPONENTIAL, 1 ether, 1e18, 0), none(), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidDelta.selector, 2e18 + 1));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.EXPONENTIAL, 1 ether, 2e18 + 1, 0), none(), 1 ether);
        // fee: TRADE only, at most 90%
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidFee.selector, 1));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0, 1), none(), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidFee.selector, 9_001));
        pools.nftPoolCreate(spec(NftPoolType.TRADE, NftPoolCurve.LINEAR, 1 ether, 0, 9_001), none(), 1 ether);
        vm.stopPrank();
    }

    function test_CreateRejectsSeedsOutsideTheCollectionOrNotOwned() public {
        mintTo(alice, gearId(1), 1);
        mintTo(bob, heroId(7), 1);
        giveEth(alice, 2 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolWrongCollection.selector, gearId(1), HEROES));
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 1 ether, 0, 0), one(gearId(1)), 0);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, heroId(7), 0, 1));
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 1 ether, 0, 0), one(heroId(7)), 0);
        vm.stopPrank();
    }

    function test_CreateCapsTwentyPoolsPerCreatorPerCollection() public {
        giveEth(alice, 21 ether);
        giveEth(alice, 3 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        for (uint256 i = 0; i < 20; ++i) {
            pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), none(), 0.05 ether);
        }
        vm.expectRevert(abi.encodeWithSelector(NftPoolCreatorCapReached.selector, alice, HEROES));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), none(), 0.05 ether);
        // another collection is a separate cap
        pools.nftPoolCreate(
            NftPoolSpec(GEARS, NftPoolType.BUY, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), none(), 0.05 ether
        );
        vm.stopPrank();
    }

    function test_DropCollectionsAreSeparateRanges() public {
        uint256 drop7 = dropCollection(7);
        assertEq(views.nftPoolCollectionOf(dropId(7, 42)), drop7);
        assertEq(views.nftPoolCollectionOf(dropId(8, 42)), dropCollection(8));
        assertEq(views.nftPoolCollectionOf(heroId(99)), HEROES);
        assertEq(views.nftPoolCollectionOf(gearId(99)), GEARS);
        assertEq(views.nftPoolCollectionOf(LibLedger.makeId(LibLedger.KIND_STAKE, 5)), STAKES);
        assertEq(views.nftPoolCollectionOf(SEND), 0);
        assertEq(views.nftPoolCollectionOf(ETH), 0);
        assertEq(views.nftPoolCollectionOf(LibLedger.makeId(LibLedger.KIND_LP, 1)), 0);
        assertEq(views.nftPoolCollectionOf(LibLedger.makeId(LibLedger.KIND_TREASURE, 1)), 0);

        mintTo(alice, dropId(7, 1), 1);
        mintTo(alice, dropId(8, 1), 1);
        giveEth(alice, 1 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        pools.nftPoolCreate(
            NftPoolSpec(drop7, NftPoolType.SELL, NftPoolCurve.LINEAR, 1 ether, 0, 0), one(dropId(7, 1)), 0
        );
        vm.expectRevert(abi.encodeWithSelector(NftPoolWrongCollection.selector, dropId(8, 1), drop7));
        pools.nftPoolAddLiquidity(1, one(dropId(8, 1)), 0);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // linear swaps, exact numbers
    // ------------------------------------------------------------------

    function test_BuyLinearExactNumbers() public {
        tradePool();
        giveEth(bob, 3 ether);
        // base = 2 × 1 + 0.1 × 2 × 1 / 2 = 2.1; LP 5% = 0.105; protocol 0.25% = 0.00525
        NftPoolQuote memory q = views.nftPoolBuyQuote(1, 2);
        assertEq(q.base, 2.1 ether);
        assertEq(q.lpFee, 0.105 ether);
        assertEq(q.protocolFee, 0.00525 ether);
        assertEq(q.total, 2.21025 ether);
        assertEq(q.newSpotPrice, 1.2 ether);
        assertEq(q.status, 0);

        vm.prank(bob);
        uint256 cost = pools.nftPoolBuy(1, two(heroId(1), heroId(2)), 2.21025 ether, T0);
        assertEq(cost, 2.21025 ether);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), bob);
        assertEq(ledger.ledgerOwnerOf(heroId(2)), bob);
        assertEq(bal(bob, ETH), 3 ether - 2.21025 ether);
        assertEq(bal(treasury, ETH), 0.00525 ether + 0.006 ether, "the protocol fee and the opening fee");
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.spotPrice, 1.2 ether);
        assertEq(v.ethBalance, 7.1 ether);
        assertEq(v.lpFees, 0.105 ether);
        assertEq(v.heldCount, 1);
        assertEq(v.lastSwapAt, T0);
        assertEq(views.nftPoolOfToken(heroId(1)), 0);
        assertEq(views.nftPoolEthHeld(), 7.205 ether);
        assertEq(bal(esc(), ETH), 7.205 ether);
    }

    function test_SellLinearExactNumbers() public {
        tradePool();
        mintHeroes(bob, 10, 2);
        // base = 2 × 1 − 0.1 × 2 × 3 / 2 = 1.7; LP 0.085; protocol 0.00425; payout 1.61075
        NftPoolQuote memory q = views.nftPoolSellQuote(1, 2);
        assertEq(q.base, 1.7 ether);
        assertEq(q.lpFee, 0.085 ether);
        assertEq(q.protocolFee, 0.00425 ether);
        assertEq(q.total, 1.61075 ether);
        assertEq(q.newSpotPrice, 0.8 ether);

        vm.prank(bob);
        uint256 payout = pools.nftPoolSell(1, two(heroId(10), heroId(11)), 1.61075 ether, T0);
        assertEq(payout, 1.61075 ether);
        assertEq(bal(bob, ETH), 1.61075 ether);
        assertEq(bal(treasury, ETH), 0.00425 ether + 0.006 ether, "the protocol fee and the opening fee");
        assertEq(ledger.ledgerOwnerOf(heroId(10)), esc());
        assertEq(views.nftPoolOfToken(heroId(11)), 1);
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.spotPrice, 0.8 ether);
        assertEq(v.ethBalance, 3.3 ether);
        assertEq(v.lpFees, 0.085 ether);
        assertEq(v.heldCount, 5);
        assertEq(views.nftPoolEthHeld(), 3.385 ether);
        assertEq(bal(esc(), ETH), 3.385 ether);
    }

    function test_BuyThenSellIsCurveNeutral() public {
        tradePool();
        giveEth(bob, 2 ether);
        vm.startPrank(bob);
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0);
        vm.warp(T0 + 1);
        pools.nftPoolSell(1, one(heroId(1)), 0, T0 + 1);
        vm.stopPrank();
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.spotPrice, 1 ether);
        assertEq(v.ethBalance, 5 ether); // the curve is neutral; only fees remain
        assertEq(v.lpFees, 0.05 ether + 0.05 ether); // 5% of 1 ETH each way
    }

    function test_BuyPayableKeepsChangeInTheLedger() public {
        tradePool();
        vm.deal(bob, 2 ether);
        vm.prank(bob);
        pools.nftPoolBuy{value: 2 ether}(1, one(heroId(3)), 2 ether, T0);
        // 1 + 0.05 + 0.0025
        assertEq(bal(bob, ETH), 2 ether - 1.0525 ether);
    }

    // ------------------------------------------------------------------
    // exponential curve
    // ------------------------------------------------------------------

    function test_ExponentialBuyAndSellExactNumbers() public {
        uint256[] memory ids = mintHeroes(alice, 1, 3);
        giveEth(alice, 5 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.TRADE, NftPoolCurve.EXPONENTIAL, 1 ether, 1.1e18, 0), ids, 5 ether);

        // buy 3: 1 + 1.1 + 1.21 = 3.31, spot 1.331
        NftPoolQuote memory b = views.nftPoolBuyQuote(1, 3);
        assertEq(b.base, 3.31 ether);
        assertEq(b.newSpotPrice, 1.331 ether);
        assertEq(b.protocolFee, 3.31 ether * 25 / 10_000);
        // sell 2 from spot 1: 1/1.1 + 1/1.21, rounded down
        NftPoolQuote memory s = views.nftPoolSellQuote(1, 2);
        assertEq(s.base, 1735537190082644626);
        assertEq(s.newSpotPrice, 826446280991735536);

        giveEth(bob, 4 ether);
        vm.prank(bob);
        pools.nftPoolBuy(1, ids, b.total, T0);
        assertEq(views.nftPoolGet(1).spotPrice, 1.331 ether);
    }

    function test_ExponentialMaxSellableStopsBeforeZero() public {
        giveEth(alice, 1 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.EXPONENTIAL, 8, 2e18, 0), none(), 1 ether);
        // 8 -> 4 -> 2 -> 1 -> 0: three sells keep the price above zero
        assertEq(views.nftPoolMaxSellable(1), 3);
        assertEq(views.nftPoolSellQuote(1, 4).status, LibSendNftPool.QUOTE_PRICE_UNDERFLOW);
        mintHeroes(bob, 1, 4);
        uint256[] memory four = new uint256[](4);
        for (uint256 i = 0; i < 4; ++i) {
            four[i] = heroId(1 + i);
        }
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolPriceUnderflow.selector, 3));
        pools.nftPoolSell(1, four, 0, T0);
    }

    // ------------------------------------------------------------------
    // pool types and swap guards
    // ------------------------------------------------------------------

    function test_PoolTypesGateTheDirection() public {
        uint256[] memory ids = mintHeroes(alice, 1, 1);
        giveEth(alice, 1 ether);
        giveEth(alice, 2 * 0.006 ether); // the opening fees
        vm.startPrank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), none(), 1 ether);
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), ids, 0);
        vm.stopPrank();
        mintTo(bob, heroId(5), 1);
        giveEth(bob, 1 ether);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolTypeMismatch.selector, 1, NftPoolType.BUY));
        pools.nftPoolBuy(1, one(heroId(1)), 1 ether, T0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolTypeMismatch.selector, 2, NftPoolType.SELL));
        pools.nftPoolSell(2, one(heroId(5)), 0, T0);
        // the right directions work
        pools.nftPoolSell(1, one(heroId(5)), 0, T0);
        pools.nftPoolBuy(2, one(heroId(1)), 1 ether, T0);
        vm.stopPrank();
    }

    function test_SwapGuards() public {
        tradePool();
        giveEth(bob, 10 ether);
        mintHeroes(bob, 10, 1);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolExpired.selector, T0 - 1));
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0 - 1);
        vm.expectRevert(abi.encodeWithSelector(NftPoolExpired.selector, T0 - 1));
        pools.nftPoolSell(1, one(heroId(10)), 0, T0 - 1);
        vm.expectRevert(NftPoolEmptySwap.selector);
        pools.nftPoolBuy(1, none(), 2 ether, T0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolMaxCostExceeded.selector, 1.0525 ether, 1.0525 ether - 1));
        pools.nftPoolBuy(1, one(heroId(1)), 1.0525 ether - 1, T0);
        // 0.9 − 5% − 0.25% = 0.85275
        vm.expectRevert(abi.encodeWithSelector(NftPoolInsufficientPayout.selector, 0.85275 ether, 0.85275 ether + 1));
        pools.nftPoolSell(1, one(heroId(10)), 0.85275 ether + 1, T0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotHeld.selector, 1, heroId(10)));
        pools.nftPoolBuy(1, one(heroId(10)), 2 ether, T0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoSuchPool.selector, 2));
        pools.nftPoolBuy(2, one(heroId(1)), 2 ether, T0);
        // the same id twice in one buy
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotHeld.selector, 1, heroId(1)));
        pools.nftPoolBuy(1, two(heroId(1), heroId(1)), 3 ether, T0);
        vm.stopPrank();
    }

    function test_TooManyItemsInOneSwap() public {
        tradePool();
        uint256[] memory ids = new uint256[](101);
        vm.expectRevert(abi.encodeWithSelector(NftPoolTooManyItems.selector, 101));
        pools.nftPoolBuy(1, ids, type(uint256).max, T0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolTooManyItems.selector, 101));
        views.nftPoolSellQuote(1, 101);
    }

    function test_SpotCapAppliesAfterTheSwap() public {
        uint256[] memory ids = mintHeroes(alice, 1, 2);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 1_000_000 ether - 5 ether, 10 ether, 0), ids, 0);
        giveEth(bob, 2_000_000 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolSpotPriceTooHigh.selector, 1_000_000 ether + 5 ether));
        pools.nftPoolBuy(1, one(heroId(1)), type(uint256).max, T0);
    }

    function test_LinearSellUnderflowReportsMaxSellable() public {
        giveEth(alice, 10 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0.4 ether, 0), none(), 10 ether);
        assertEq(views.nftPoolMaxSellable(1), 2); // (1 − 1 wei) / 0.4
        mintHeroes(bob, 1, 3);
        uint256[] memory three = new uint256[](3);
        three[0] = heroId(1);
        three[1] = heroId(2);
        three[2] = heroId(3);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolPriceUnderflow.selector, 2));
        pools.nftPoolSell(1, three, 0, T0);
    }

    function test_SellNeedsThePoolsOwnEth() public {
        giveEth(alice, 1 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.6 ether, 0, 0), none(), 1 ether);
        mintHeroes(bob, 1, 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInsufficientEth.selector, 1 ether, 1.2 ether));
        pools.nftPoolSell(1, two(heroId(1), heroId(2)), 0, T0);
    }

    function test_BusyHeroCannotBeSoldIntoAPool() public {
        tradePool();
        mintTo(bob, heroId(20), 1);
        seedHero(20, "Questing", LibKdHero.WARRIOR, 3);
        kd.mockTdSetHeroStatus(20, LibKdHero.GOLD_QUEST);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 20, LibKdHero.GOLD_QUEST));
        pools.nftPoolSell(1, one(heroId(20)), 0, T0);
        kd.mockTdSetHeroStatus(20, LibKdHero.IDLE);
        // Idle, but the seeded hero wears gear: a pool takes heroes bare.
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolHeroNotBare.selector, 20));
        pools.nftPoolSell(1, one(heroId(20)), 0, T0);
        LibKdHero.Hero memory h = heroTemplate("Questing", LibKdHero.WARRIOR, 3);
        delete h.gear; // takes its gear off
        kd.mockTdSetHero(20, h);
        vm.prank(bob);
        pools.nftPoolSell(1, one(heroId(20)), 0, T0);
    }

    // ------------------------------------------------------------------
    // pause
    // ------------------------------------------------------------------

    function test_ModulePauseBlocksEntriesNotExits() public {
        tradePool();
        mintHeroes(bob, 10, 1);
        giveEth(bob, 2 ether);
        admin.adminSetPaused(MODULE, true);
        giveEth(bob, 1 * 0.006 ether); // the opening fees
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 1 ether, 0, 0), none(), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        pools.nftPoolSell(1, one(heroId(10)), 0, T0);
        vm.stopPrank();
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        pools.nftPoolAddLiquidity(1, none(), 0);
        // exits stay open
        pools.nftPoolRemoveLiquidity(1, one(heroId(1)), 1 ether);
        manage.nftPoolClaimLpFees(1);
        vm.stopPrank();
        assertEq(ledger.ledgerOwnerOf(heroId(1)), alice);
        assertEq(bal(alice, ETH), 1 ether);
    }

    function test_PoolOwnerPauseHaltsSwapsAndLiftsTheCooldown() public {
        tradePool();
        giveEth(bob, 2 ether);
        vm.prank(bob);
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0);
        vm.prank(alice);
        manage.nftPoolSetPoolPaused(1, true);
        assertTrue(views.nftPoolGet(1).paused);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolIsPaused.selector, 1));
        pools.nftPoolBuy(1, one(heroId(2)), 2 ether, T0);
        // paused: no cooldown
        vm.prank(alice);
        pools.nftPoolRemoveLiquidity(1, one(heroId(2)), 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        manage.nftPoolSetPoolPaused(1, false);
    }

    // ------------------------------------------------------------------
    // liquidity
    // ------------------------------------------------------------------

    function test_AddLiquidityIsOwnerOnly() public {
        tradePool();
        mintTo(alice, heroId(9), 1);
        giveEth(alice, 1 ether);
        vm.prank(alice);
        pools.nftPoolAddLiquidity(1, one(heroId(9)), 1 ether);
        assertEq(views.nftPoolGet(1).ethBalance, 6 ether);
        assertEq(views.nftPoolGet(1).heldCount, 4);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        pools.nftPoolAddLiquidity(1, none(), 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        pools.nftPoolRemoveLiquidity(1, none(), 1);
    }

    function test_WithdrawCooldownAfterASwap() public {
        tradePool();
        giveEth(bob, 2 ether);
        vm.prank(bob);
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0);
        assertEq(views.nftPoolGet(1).withdrawReadyAt, T0 + 601);
        vm.warp(T0 + 600);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolWithdrawCooldown.selector, T0 + 601));
        pools.nftPoolRemoveLiquidity(1, none(), 1 ether);
        vm.warp(T0 + 601);
        vm.prank(alice);
        pools.nftPoolRemoveLiquidity(1, none(), 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInsufficientEth.selector, 5 ether, 5 ether + 1));
        pools.nftPoolRemoveLiquidity(1, none(), 5 ether + 1);
    }

    function test_NoSwapInTheSecondOfAWithdrawal() public {
        tradePool();
        vm.prank(alice);
        pools.nftPoolRemoveLiquidity(1, none(), 1 ether);
        giveEth(bob, 2 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolWithdrawalThisBlock.selector, 1));
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0);
        vm.warp(T0 + 1);
        vm.prank(bob);
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0 + 1);
    }

    // ------------------------------------------------------------------
    // regressions for the explainer's issues
    // ------------------------------------------------------------------

    /// @dev Explainer "LP exit liveness": the source's `_minLiquidityBuffer`
    ///      (the original `NFTPool`) kept 100 × spot (10 ETH here) locked
    ///      until a 24-hour reprice. The port lets the owner take everything.
    function test_Regression_LastEthTrancheLeavesWithoutAReprice() public {
        giveEth(alice, 20 ether);
        mintHeroes(alice, 1, 1);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.TRADE, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), one(heroId(1)), 20 ether);
        giveEth(bob, 1 ether);
        vm.prank(bob);
        pools.nftPoolBuy(1, one(heroId(1)), 1 ether, T0);
        vm.warp(T0 + 601);
        uint256 all = views.nftPoolGet(1).ethBalance;
        assertEq(all, 20.1 ether);
        vm.prank(alice);
        pools.nftPoolRemoveLiquidity(1, none(), all);
        assertEq(views.nftPoolGet(1).ethBalance, 0);
        assertEq(bal(alice, ETH), 20.1 ether);
    }

    /// @dev Explainer "per-pool ledgers are mandatory in the singleton": the
    ///      source read `address(this).balance` (:1157-1167). Here a pool can
    ///      never pay out of another pool's ETH, even in the same escrow.
    function test_Regression_PoolCannotSpendAnotherPoolsEth() public {
        giveEth(alice, 1 ether);
        giveEth(carol, 10 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.6 ether, 0, 0), none(), 1 ether);
        giveEth(carol, 0.006 ether); // the opening fee
        vm.prank(carol);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.6 ether, 0, 0), none(), 10 ether);
        assertEq(bal(esc(), ETH), 11 ether);
        mintHeroes(bob, 1, 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInsufficientEth.selector, 1 ether, 1.2 ether));
        pools.nftPoolSell(1, two(heroId(1), heroId(2)), 0, T0);
    }

    /// @dev ETH sent straight to the escrow is not any pool's liquidity; only
    ///      the owner can recover it, and never more than the stray amount.
    function test_Regression_StrayEthIsNotLiquidityAndCanBeSwept() public {
        tradePool();
        giveEth(carol, 3 ether);
        vm.prank(carol);
        ledger.transfer(esc(), ETH, 3 ether);
        assertEq(views.nftPoolGet(1).ethBalance, 5 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        manage.nftPoolSweepStranded(ETH, alice);
        assertEq(manage.nftPoolSweepStranded(ETH, carol), 3 ether);
        assertEq(bal(carol, ETH), 3 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNothingToSweep.selector, ETH));
        manage.nftPoolSweepStranded(ETH, carol);
        assertEq(bal(esc(), ETH), 5 ether);
    }

    /// @dev Replaces syncNFTs: a stray NFT goes back by the owner's sweep, a
    ///      pool-held one can never be swept.
    function test_Regression_StrayNftIsSweptPoolNftIsNot() public {
        tradePool();
        mintTo(carol, heroId(50), 1);
        vm.prank(carol);
        ledger.transfer(esc(), heroId(50), 1);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNothingToSweep.selector, heroId(1)));
        manage.nftPoolSweepStranded(heroId(1), carol);
        vm.expectRevert(NftPoolZeroAddress.selector);
        manage.nftPoolSweepStranded(heroId(50), address(0));
        assertEq(manage.nftPoolSweepStranded(heroId(50), carol), 1);
        assertEq(ledger.ledgerOwnerOf(heroId(50)), carol);
    }

    /// @dev Explainer "custody index": two pools of one collection can never
    ///      claim the same token.
    function test_Regression_TwoPoolsOfOneCollectionNeverShareAToken() public {
        tradePool();
        mintHeroes(carol, 30, 1);
        giveEth(carol, 0.006 ether); // the opening fee
        vm.prank(carol);
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), one(heroId(30)), 0);
        giveEth(bob, 2 ether);
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotHeld.selector, 1, heroId(30)));
        pools.nftPoolBuy(1, one(heroId(30)), 2 ether, T0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotHeld.selector, 2, heroId(1)));
        pools.nftPoolBuy(2, one(heroId(1)), 2 ether, T0);
        vm.stopPrank();
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotHeld.selector, 2, heroId(1)));
        pools.nftPoolRemoveLiquidity(2, one(heroId(1)), 0);
    }

    /// @dev Explainer re-entry fixes (V2/V3/V4-NFTPOOL-01, onERC721Received):
    ///      ledger moves call nothing, so a trader with no hooks and no
    ///      receive() buys and sells, and nothing can re-enter mid-swap.
    function test_Regression_SwapsMakeNoCallbacks() public {
        tradePool();
        FarmsHooklessTrader trader = new FarmsHooklessTrader(diamond);
        giveEth(address(trader), 2 ether);
        trader.buy(1, one(heroId(1)), 2 ether);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), address(trader));
        vm.warp(T0 + 1);
        trader.sell(1, one(heroId(1)), 0);
        assertEq(ledger.ledgerOwnerOf(heroId(1)), esc());
    }

    /// @dev Sandwich defence: a trader's bound holds when another buy lands
    ///      first, and the owner cannot reprice inside the 24-hour delay.
    function test_Regression_SandwichedBuyRevertsAndRepricingIsDelayed() public {
        tradePool();
        uint256 quoted = views.nftPoolBuyQuote(1, 1).total;
        giveEth(carol, 2 ether);
        vm.prank(carol); // front-runner
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0);
        giveEth(bob, 2 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolMaxCostExceeded.selector, 1.15775 ether, quoted));
        pools.nftPoolBuy(1, one(heroId(2)), quoted, T0);
        vm.startPrank(alice);
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 5 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolTimelockNotElapsed.selector, T0 + 24 hours));
        manage.nftPoolExecute(1, NftPoolParam.SPOT);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // pool owner: repricing
    // ------------------------------------------------------------------

    function test_ProposeExecuteCancelEachParameter() public {
        tradePool();
        vm.startPrank(alice);
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 2 ether);
        manage.nftPoolPropose(1, NftPoolParam.DELTA, 0.2 ether);
        manage.nftPoolPropose(1, NftPoolParam.FEE, 100);
        NftPoolPendingView memory p = views.nftPoolPending(1);
        assertEq(p.value[0], 2 ether);
        assertEq(p.value[1], 0.2 ether);
        assertEq(p.value[2], 100);
        assertEq(p.executeAfter[0], T0 + 24 hours);
        vm.expectRevert(abi.encodeWithSelector(NftPoolProposalPending.selector, 1, NftPoolParam.SPOT));
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 3 ether);
        manage.nftPoolCancel(1, NftPoolParam.FEE);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoPendingChange.selector, 1, NftPoolParam.FEE));
        manage.nftPoolExecute(1, NftPoolParam.FEE);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoPendingChange.selector, 1, NftPoolParam.FEE));
        manage.nftPoolCancel(1, NftPoolParam.FEE);
        vm.warp(T0 + 24 hours);
        manage.nftPoolExecute(1, NftPoolParam.SPOT);
        manage.nftPoolExecute(1, NftPoolParam.DELTA);
        vm.stopPrank();
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.spotPrice, 2 ether);
        assertEq(v.delta, 0.2 ether);
        assertEq(v.feeBps, 500);
        assertEq(views.nftPoolPending(1).executeAfter[0], 0);
    }

    function test_ProposeValidatesAndIsOwnerOnly() public {
        tradePool();
        giveEth(alice, 1 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.EXPONENTIAL, 1 ether, 1.5e18, 0), none(), 1 ether);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidSpotPrice.selector, 0));
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolSpotPriceTooHigh.selector, 1_000_001 ether));
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 1_000_001 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidDelta.selector, 11 ether));
        manage.nftPoolPropose(1, NftPoolParam.DELTA, 11 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidFee.selector, 9_001));
        manage.nftPoolPropose(1, NftPoolParam.FEE, 9_001);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidDelta.selector, 0.5e18));
        manage.nftPoolPropose(2, NftPoolParam.DELTA, 0.5e18); // exponential needs > 1e18
        vm.expectRevert(abi.encodeWithSelector(NftPoolTypeMismatch.selector, 2, NftPoolType.BUY));
        manage.nftPoolPropose(2, NftPoolParam.FEE, 100);
        vm.stopPrank();
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 2 ether);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        manage.nftPoolExecute(1, NftPoolParam.SPOT);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        manage.nftPoolCancel(1, NftPoolParam.SPOT);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // pool owner: handover and LP fees
    // ------------------------------------------------------------------

    function test_HandoverSnapshotsFeesAndCancelsQueuedChanges() public {
        tradePool();
        giveEth(bob, 2 ether);
        vm.prank(bob);
        pools.nftPoolBuy(1, one(heroId(1)), 2 ether, T0); // LP fee 0.05
        vm.startPrank(alice);
        manage.nftPoolPropose(1, NftPoolParam.SPOT, 3 ether);
        manage.nftPoolProposeOwner(1, carol);
        vm.expectRevert(abi.encodeWithSelector(NftPoolOwnerChangePending.selector, 1));
        manage.nftPoolProposeOwner(1, bob);
        vm.stopPrank();
        assertEq(views.nftPoolPending(1).pendingOwner, carol);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPendingOwner.selector, 1, bob));
        manage.nftPoolAcceptOwner(1);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftPoolTimelockNotElapsed.selector, T0 + 48 hours));
        manage.nftPoolAcceptOwner(1);

        vm.warp(T0 + 48 hours);
        vm.prank(carol);
        manage.nftPoolAcceptOwner(1);
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.owner, carol);
        assertEq(v.lpFees, 0);
        assertEq(views.nftPoolPriorOwnerOwed(1, alice), 0.05 ether);
        assertEq(views.nftPoolPending(1).executeAfter[0], 0); // queued spot change cancelled
        assertEq(views.nftPoolsOf(alice).length, 0);
        assertEq(views.nftPoolsOf(carol), one(1));

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, alice));
        manage.nftPoolClaimLpFees(1);
        vm.prank(alice);
        assertEq(manage.nftPoolClaimPriorOwnerFees(1), 0.05 ether);
        assertEq(bal(alice, ETH), 0.05 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoPriorOwnerCredit.selector, 1, alice));
        manage.nftPoolClaimPriorOwnerFees(1);
        assertEq(views.nftPoolEthHeld(), 6 ether);
    }

    function test_HandoverCancelAndZeroAddress() public {
        tradePool();
        vm.startPrank(alice);
        vm.expectRevert(NftPoolZeroAddress.selector);
        manage.nftPoolProposeOwner(1, address(0));
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoPendingOwnerChange.selector, 1));
        manage.nftPoolCancelOwner(1);
        manage.nftPoolProposeOwner(1, carol);
        manage.nftPoolCancelOwner(1);
        vm.stopPrank();
        vm.warp(T0 + 48 hours);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPendingOwner.selector, 1, carol));
        manage.nftPoolAcceptOwner(1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNotPoolOwner.selector, 1, bob));
        manage.nftPoolProposeOwner(1, bob);
    }

    function test_ClaimLpFeesPaysTheOwner() public {
        tradePool();
        vm.prank(alice);
        assertEq(manage.nftPoolClaimLpFees(1), 0);
        giveEth(bob, 4 ether);
        vm.prank(bob);
        pools.nftPoolBuy(1, two(heroId(1), heroId(2)), 4 ether, T0);
        vm.prank(alice);
        assertEq(manage.nftPoolClaimLpFees(1), 0.105 ether);
        assertEq(bal(alice, ETH), 0.105 ether);
        assertEq(views.nftPoolGet(1).lpFees, 0);
        assertEq(views.nftPoolEthHeld(), 7.1 ether);
    }

    // ------------------------------------------------------------------
    // diamond owner
    // ------------------------------------------------------------------

    function test_ProtocolFeeIsSnapshottedPerPool() public {
        tradePool();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        manage.nftPoolSetProtocolFee(50);
        vm.expectRevert(abi.encodeWithSelector(NftPoolInvalidFee.selector, 1_001));
        manage.nftPoolSetProtocolFee(1_001);
        manage.nftPoolSetProtocolFee(1_000);
        giveEth(alice, 1 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 0.1 ether, 0, 0), none(), 1 ether);
        assertEq(views.nftPoolGet(1).protocolFeeBps, 25);
        assertEq(views.nftPoolGet(2).protocolFeeBps, 1_000);
        assertEq(views.nftPoolConfig().protocolFeeBps, 1_000);
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function test_BestBuyAndBestSellPickTheRightPool() public {
        // pool 1: TRADE spot 1 (alice); pool 2: SELL spot 0.5; pool 3: BUY spot 2; pool 4: SELL spot 0.4, paused
        tradePool();
        mintHeroes(carol, 40, 3);
        giveEth(carol, 10 ether);
        giveEth(carol, 3 * 0.006 ether); // the opening fees
        vm.startPrank(carol);
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 0.5 ether, 0, 0), one(heroId(40)), 0);
        pools.nftPoolCreate(spec(NftPoolType.BUY, NftPoolCurve.LINEAR, 2 ether, 0, 0), none(), 10 ether);
        pools.nftPoolCreate(spec(NftPoolType.SELL, NftPoolCurve.LINEAR, 0.4 ether, 0, 0), one(heroId(41)), 0);
        manage.nftPoolSetPoolPaused(4, true);
        vm.stopPrank();
        (uint256 buyPool, uint256 cost) = views.nftPoolBestBuy(HEROES, 1, 0, 200);
        assertEq(buyPool, 2);
        assertEq(cost, 0.5 ether + 0.5 ether * 25 / 10_000);
        (uint256 sellPool, uint256 payout) = views.nftPoolBestSell(HEROES, 1, 0, 200);
        assertEq(sellPool, 3);
        assertEq(payout, 2 ether - 2 ether * 25 / 10_000);
        // two items: pool 2 holds one NFT, so the TRADE pool wins the buy
        (buyPool,) = views.nftPoolBestBuy(HEROES, 2, 0, 200);
        assertEq(buyPool, 1);
        // a window that holds no qualifying pool
        (buyPool, cost) = views.nftPoolBestBuy(HEROES, 1, 2, 2);
        assertEq(buyPool, 0);
        assertEq(cost, type(uint256).max);
        (sellPool, payout) = views.nftPoolBestSell(GEARS, 1, 0, 200);
        assertEq(sellPool, 0);
        assertEq(payout, 0);
        (sellPool,) = views.nftPoolBestSell(HEROES, 1, 9, 5);
        assertEq(sellPool, 0);
    }

    function test_ViewsRejectUnknownPools() public {
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoSuchPool.selector, 1));
        views.nftPoolGet(1);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoSuchPool.selector, 1));
        views.nftPoolAt(0);
        vm.expectRevert(abi.encodeWithSelector(NftPoolNoSuchPool.selector, 0));
        views.nftPoolHeldIds(0);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev Linear quotes equal the item-by-item sum, and buying n then
    ///      selling the same n returns the spot and the curve ETH exactly.
    function testFuzz_LinearRoundTripIsExact(uint256 spot, uint256 delta, uint8 rawN) public {
        uint256 n = bound(rawN, 1, 20);
        spot = bound(spot, 1 gwei, 1_000 ether);
        delta = bound(delta, 0, 10 ether);
        _roundTrip(NftPoolCurve.LINEAR, spot, delta, n);
    }

    /// @dev The exponential curve rounds buys up and sells down, so a round
    ///      trip still lands exactly back on the starting spot and ETH.
    function testFuzz_ExponentialRoundTripIsExact(uint256 spot, uint256 delta, uint8 rawN) public {
        uint256 n = bound(rawN, 1, 20);
        spot = bound(spot, 1 gwei, 1_000 ether);
        delta = bound(delta, 1e18 + 1, 2e18);
        _roundTrip(NftPoolCurve.EXPONENTIAL, spot, delta, n);
    }

    function _roundTrip(NftPoolCurve curve, uint256 spot, uint256 delta, uint256 n) internal {
        uint256[] memory ids = mintHeroes(alice, 1, n);
        giveEth(alice, 1 ether);
        giveEth(alice, 0.006 ether); // the opening fee
        vm.prank(alice);
        pools.nftPoolCreate(spec(NftPoolType.TRADE, curve, spot, delta, 300), ids, 1 ether);
        NftPoolQuote memory b = views.nftPoolBuyQuote(1, n);
        vm.assume(b.status == 0);
        uint256 expected;
        uint256 s = spot;
        for (uint256 i = 0; i < n; ++i) {
            expected += s;
            s = curve == NftPoolCurve.LINEAR ? s + delta : (s * delta + 1e18 - 1) / 1e18;
        }
        assertEq(b.base, expected);
        assertEq(b.newSpotPrice, s);

        giveEth(bob, b.total);
        vm.prank(bob);
        pools.nftPoolBuy(1, ids, b.total, T0);
        vm.warp(T0 + 1);
        NftPoolQuote memory q = views.nftPoolSellQuote(1, n);
        assertEq(q.status, 0);
        assertEq(q.base, b.base);
        vm.prank(bob);
        pools.nftPoolSell(1, ids, q.total, T0 + 1);
        NftPoolView memory v = views.nftPoolGet(1);
        assertEq(v.spotPrice, spot);
        assertEq(v.ethBalance, 1 ether);
        assertEq(v.lpFees, b.lpFee + q.lpFee);
        // module accounting matches the escrow to the wei
        assertEq(bal(esc(), ETH), views.nftPoolEthHeld());
    }
}
