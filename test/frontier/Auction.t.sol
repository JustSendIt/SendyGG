// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FarmsFixture} from "../farms/FarmsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibKdHero, KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {AuctionFacet} from "../../contracts/frontier/AuctionFacet.sol";
import {AuctionViewFacet} from "../../contracts/frontier/AuctionViewFacet.sol";
import {AuctionInit} from "../../contracts/frontier/init/AuctionInit.sol";
import "../../contracts/frontier/libraries/LibFrAuction.sol";

contract AuctionTest is FarmsFixture {
    AuctionFacet internal house;
    AuctionViewFacet internal views;
    bytes32 internal constant MODULE = "frontier.auction";
    address internal treasury = makeAddr("treasury");
    address internal dave = makeAddr("dave");

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant START = 1_000_000 ether; // SEND
    uint256 internal constant FLOOR = 100_000 ether;
    uint64 internal constant DECAY = 1 days;

    function setUp() public {
        setUpTd();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new AuctionFacet()), ADD, auctionSelectors());
        cuts[1] = IDiamond.FacetCut(address(new AuctionViewFacet()), ADD, auctionViewSelectors());
        cutIn(cuts, address(new AuctionInit()), abi.encodeCall(AuctionInit.initAuction, ()));
        house = AuctionFacet(diamond);
        views = AuctionViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        vm.warp(T0);
        giveSend(bob, 10_000_000 ether);
        giveSend(carol, 10_000_000 ether);
        giveSend(dave, 10_000_000 ether);
    }

    // ------------------------------------------------------------------
    // helpers
    // ------------------------------------------------------------------

    function esc() internal pure returns (address) {
        return LibLedger.escrow("frontier.auction");
    }

    function lot(uint256 n) internal returns (uint256[] memory ids) {
        ids = mintHeroes(alice, 1, n);
    }

    function create(uint256[] memory ids, uint256 currency, uint256 startPrice, uint256 endPrice, uint64 step)
        internal
        returns (uint256 id)
    {
        vm.prank(alice);
        id = house.auctionCreate(ids, currency, startPrice, endPrice, 0, DECAY, step);
    }

    function buy(address who, uint256 id, uint256 item) internal returns (uint256 price) {
        vm.prank(who);
        price = house.auctionBuy(id, item, type(uint256).max);
    }

    /// @dev The escrow holds exactly what the books say it owes.
    function assertBooks() internal view {
        (uint256 owedSend, uint256 balSend) = views.auctionHeld(SEND);
        (uint256 owedEth, uint256 balEth) = views.auctionHeld(ETH);
        assertEq(balSend, owedSend, "SEND escrow == owed");
        assertEq(balEth, owedEth, "ETH escrow == owed");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheDefaultFee() public view {
        AuctionConfigView memory c = views.auctionConfig();
        assertEq(c.feeBps, 250);
        assertEq(c.defaultFeeBps, 250);
        assertEq(c.maxFeeBps, 1_000);
        assertEq(c.maxLot, 20);
        assertEq(c.minDecay, 10 minutes);
        assertEq(c.maxDecay, 30 days);
        assertEq(c.maxStartDelay, 7 days);
        assertEq(c.minStartPriceSend, 10_000 ether);
        assertEq(c.maxStartPriceSend, 1_000_000_000 ether);
        assertEq(c.minStartPriceEth, 0.001 ether);
        assertEq(c.maxStartPriceEth, 100 ether);
        assertEq(c.escrow, esc());
        assertEq(views.auctionCount(), 0);
    }

    function test_InitRunsOnceAndOnlyByDelegatecall() public {
        AuctionInit again = new AuctionInit();
        vm.expectRevert(AuctionAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(AuctionInit.initAuction, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initAuction();
    }

    // ------------------------------------------------------------------
    // putting a lot up
    // ------------------------------------------------------------------

    function test_CreateEscrowsTheLotAndRecordsTheTerms() public {
        uint256[] memory ids = lot(2);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionCreated(1, alice, SEND, 2, START, FLOOR, uint64(T0), DECAY, 0);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        assertEq(id, 1);
        assertEq(bal(esc(), ids[0]), 1);
        assertEq(bal(esc(), ids[1]), 1);
        assertEq(bal(alice, ids[0]), 0);
        AuctionView memory v = views.auctionGet(id);
        assertEq(v.id, 1);
        assertEq(v.seller, alice);
        assertEq(uint8(v.status), uint8(AuctionStatus.LIVE));
        assertEq(v.currency, SEND);
        assertEq(v.startPrice, START);
        assertEq(v.endPrice, FLOOR);
        assertEq(v.startAt, T0);
        assertEq(v.decay, DECAY);
        assertEq(v.floorAt, T0 + DECAY);
        assertEq(v.price, START);
        assertTrue(v.started);
        assertEq(v.lotSize, 2);
        assertEq(v.sold, 0);
        assertEq(v.feeBps, 250);
        assertEq(v.createdAt, T0);
        assertEq(views.auctionOfItem(ids[0]), 1);
        assertEq(views.auctionsOfSeller(alice).length, 1);
        uint256[] memory open = views.auctionOpen();
        assertEq(open.length, 1);
        assertEq(open[0], 1);
        AuctionLotItem[] memory l = views.auctionLot(id);
        assertEq(l.length, 2);
        assertEq(l[0].id, ids[0]);
        assertEq(l[0].buyer, address(0));
        assertEq(views.auctionGet(99).id, 0, "no auction reads as id 0");
    }

    function test_GearAndDropNftsAreAuctionable() public {
        uint256[] memory ids = two(gearId(7), dropId(3, 9));
        mintTo(alice, ids[0], 1);
        mintTo(alice, ids[1], 1);
        uint256 id = create(ids, ETH, 1 ether, 0.1 ether, 0);
        assertEq(views.auctionLot(id).length, 2);
    }

    function test_RefusesWhatIsNotAnAuctionableNft() public {
        uint256 stake = LibLedger.makeId(LibLedger.KIND_STAKE, 1);
        uint256 potion = LibLedger.makeId(LibLedger.KIND_ITEM, 1);
        uint256 lp = LibLedger.makeId(LibLedger.KIND_LP, 1);
        uint256 treasure = LibLedger.makeId(LibLedger.KIND_TREASURE, 1);
        uint256[4] memory bad = [stake, potion, lp, treasure];
        for (uint256 i; i < bad.length; ++i) {
            vm.prank(alice);
            vm.expectRevert(abi.encodeWithSelector(AuctionNotAuctionable.selector, bad[i]));
            house.auctionCreate(one(bad[i]), SEND, START, FLOOR, 0, DECAY, 0);
        }
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotAuctionable.selector, SEND));
        house.auctionCreate(one(SEND), SEND, START, FLOOR, 0, DECAY, 0);
    }

    function test_RefusesABusyHero() public {
        uint256[] memory ids = lot(1);
        seedHero(1, "Busy", 0, 3);
        kd.mockTdSetHeroStatus(1, LibKdHero.GOLD_QUEST);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 1, LibKdHero.GOLD_QUEST));
        house.auctionCreate(ids, SEND, START, FLOOR, 0, DECAY, 0);
        kd.mockTdSetHeroStatus(1, LibKdHero.IDLE);
        create(ids, SEND, START, FLOOR, 0);
    }

    function test_RefusesItemsTheSellerDoesNotHoldAndDuplicates() public {
        uint256[] memory ids = lot(1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, bob, ids[0], 0, 1));
        house.auctionCreate(ids, SEND, START, FLOOR, 0, DECAY, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, ids[0], 0, 1));
        house.auctionCreate(two(ids[0], ids[0]), SEND, START, FLOOR, 0, DECAY, 0);
    }

    function test_RefusesBadLotsAndTerms() public {
        uint256[] memory ids = lot(1);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadLotSize.selector, 0));
        house.auctionCreate(none(), SEND, START, FLOOR, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadLotSize.selector, 21));
        house.auctionCreate(new uint256[](21), SEND, START, FLOOR, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotCurrency.selector, 3));
        house.auctionCreate(ids, 3, START, FLOOR, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionStartPriceOutOfRange.selector, 9_999 ether, 10_000 ether, 1_000_000_000 ether));
        house.auctionCreate(ids, SEND, 9_999 ether, 0, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionStartPriceOutOfRange.selector, 1_000_000_001 ether, 10_000 ether, 1_000_000_000 ether));
        house.auctionCreate(ids, SEND, 1_000_000_001 ether, 0, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionStartPriceOutOfRange.selector, 101 ether, 0.001 ether, 100 ether));
        house.auctionCreate(ids, ETH, 101 ether, 0, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadPrices.selector, START, START));
        house.auctionCreate(ids, SEND, START, START, 0, DECAY, 0);
        // the price must fall at least one wei a second
        vm.expectRevert(abi.encodeWithSelector(AuctionBadDecay.selector, 9 minutes));
        house.auctionCreate(ids, SEND, START, FLOOR, 0, 9 minutes, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadDecay.selector, 31 days));
        house.auctionCreate(ids, SEND, START, FLOOR, 0, 31 days, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadPrices.selector, 0.001 ether, 0.001 ether - 100));
        house.auctionCreate(ids, ETH, 0.001 ether, 0.001 ether - 100, 0, DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadStep.selector, DECAY + 1));
        house.auctionCreate(ids, SEND, START, FLOOR, 0, DECAY, DECAY + 1);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadStart.selector, T0 - 1));
        house.auctionCreate(ids, SEND, START, FLOOR, uint64(T0 - 1), DECAY, 0);
        vm.expectRevert(abi.encodeWithSelector(AuctionBadStart.selector, T0 + 7 days + 1));
        house.auctionCreate(ids, SEND, START, FLOOR, uint64(T0 + 7 days + 1), DECAY, 0);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------
    // the price curve
    // ------------------------------------------------------------------

    function test_PriceFallsInAStraightLineToTheFloorAndRests() public {
        uint256 id = create(lot(1), SEND, START, FLOOR, 0);
        assertEq(views.auctionPriceAt(id, T0), START);
        assertEq(views.auctionPriceAt(id, T0 + DECAY / 4), START - (START - FLOOR) / 4);
        assertEq(views.auctionPriceAt(id, T0 + DECAY / 2), (START + FLOOR) / 2);
        assertEq(views.auctionPriceAt(id, T0 + 1), START - (START - FLOOR) / DECAY);
        assertEq(views.auctionPriceAt(id, T0 + DECAY), FLOOR);
        assertEq(views.auctionPriceAt(id, T0 + 30 days), FLOOR);
        vm.warp(T0 + DECAY / 2);
        assertEq(views.auctionGet(id).price, (START + FLOOR) / 2);
    }

    function test_StepwisePriceFallsInWholeSteps() public {
        uint64 step = 6 hours; // four steps a day
        uint256 id = create(lot(1), SEND, START, FLOOR, step);
        uint256 drop = START - FLOOR;
        assertEq(views.auctionPriceAt(id, T0 + 6 hours - 1), START);
        assertEq(views.auctionPriceAt(id, T0 + 6 hours), START - drop / 4);
        assertEq(views.auctionPriceAt(id, T0 + 12 hours - 1), START - drop / 4);
        assertEq(views.auctionPriceAt(id, T0 + 18 hours), START - (drop * 3) / 4);
        assertEq(views.auctionPriceAt(id, T0 + 1 days - 1), START - (drop * 3) / 4);
        assertEq(views.auctionPriceAt(id, T0 + 1 days), FLOOR);
    }

    function test_AScheduledLotCannotBeBoughtBeforeItStarts() public {
        uint256[] memory ids = lot(1);
        vm.prank(alice);
        uint256 id = house.auctionCreate(ids, SEND, START, FLOOR, uint64(T0 + 1 hours), DECAY, 0);
        AuctionView memory v = views.auctionGet(id);
        assertFalse(v.started);
        assertEq(v.price, START);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotStarted.selector, id, uint64(T0 + 1 hours)));
        house.auctionBuy(id, ids[0], START);
        vm.warp(T0 + 1 hours);
        assertEq(buy(bob, id, ids[0]), START);
    }

    // ------------------------------------------------------------------
    // buying a single item
    // ------------------------------------------------------------------

    function test_ASingleItemSellsAtTheCurrentPriceAndSettlesAtOnce() public {
        uint256[] memory ids = lot(1);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        vm.warp(T0 + DECAY / 2);
        uint256 price = (START + FLOOR) / 2;
        uint256 fee = (price * 250) / 10_000;
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionBought(id, bob, ids[0], price, 1);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionSettled(id, alice, price, 1, price - fee, fee);
        assertEq(buy(bob, id, ids[0]), price);
        assertEq(bal(bob, ids[0]), 1);
        assertEq(bal(bob, SEND), 10_000_000 ether - price);
        assertEq(bal(alice, SEND), price - fee);
        assertEq(bal(treasury, SEND), fee);
        AuctionView memory v = views.auctionGet(id);
        assertEq(uint8(v.status), uint8(AuctionStatus.SETTLED));
        assertEq(v.sold, 1);
        assertEq(v.lastPrice, price);
        assertEq(v.raised, price);
        assertEq(v.proceeds, price - fee);
        assertEq(v.fee, fee);
        assertEq(v.settledAt, T0 + DECAY / 2);
        assertEq(views.auctionOfItem(ids[0]), 0);
        assertEq(views.auctionOpen().length, 0);
        AuctionLotItem[] memory l = views.auctionLot(id);
        assertEq(l[0].buyer, bob);
        assertEq(l[0].price, price);
        AuctionBidView memory b = views.auctionBidOf(id, bob);
        assertEq(b.paid, price);
        assertEq(b.count, 1);
        assertEq(b.rebateNow, 0, "the one buyer paid the clearing price");
        assertEq(views.auctionsOfBuyer(bob)[0], id);
        assertBooks();
        assertEq(bal(esc(), SEND), 0);
        // and it is over
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotLive.selector, id));
        house.auctionBuy(id, ids[0], type(uint256).max);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNothingToRebate.selector, id, bob));
        house.auctionClaimRebate(id);
    }

    function test_BuyingWithEthUsesMsgValueAndKeepsTheRest() public {
        uint256[] memory ids = lot(1);
        uint256 id = create(ids, ETH, 1 ether, 0.1 ether, 0);
        vm.warp(T0 + DECAY);
        vm.deal(bob, 1 ether);
        vm.prank(bob);
        uint256 price = house.auctionBuy{value: 1 ether}(id, ids[0], 0.1 ether);
        assertEq(price, 0.1 ether);
        assertEq(bal(bob, ETH), 0.9 ether, "the change stays in the ledger");
        assertEq(bal(bob, ids[0]), 1);
        assertEq(bal(alice, ETH), 0.1 ether - 0.0025 ether);
        assertEq(bal(treasury, ETH), 0.0025 ether);
        assertBooks();
    }

    function test_RefusesAPriceAboveTheBuyersMax() public {
        uint256[] memory ids = lot(1);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionPriceAboveMax.selector, START, START - 1));
        house.auctionBuy(id, ids[0], START - 1);
    }

    function test_RefusesTheSellerItemsOutsideTheLotAndShortBuyers() public {
        uint256[] memory ids = lot(2);
        uint256 id = create(one(ids[0]), SEND, START, FLOOR, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionSellerCannotBuy.selector, id));
        house.auctionBuy(id, ids[0], START);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionItemNotInLot.selector, id, ids[1]));
        house.auctionBuy(id, ids[1], START);
        address poor = makeAddr("poor");
        vm.prank(poor);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, poor, SEND, 0, START));
        house.auctionBuy(id, ids[0], START);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNoSuchAuction.selector, 7));
        house.auctionBuy(7, ids[0], START);
    }

    // ------------------------------------------------------------------
    // a lot of several items: the uniform clearing price
    // ------------------------------------------------------------------

    function test_ALotSettlesEveryBuyerAtTheClearingPrice() public {
        uint256[] memory ids = lot(3);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        uint256 p1 = buy(bob, id, ids[0]); // at the start
        vm.warp(T0 + DECAY / 2);
        uint256 p2 = buy(carol, id, ids[1]);
        assertEq(p1, START);
        assertEq(p2, (START + FLOOR) / 2);
        // still live: proceeds wait in the escrow; bob may already claim back
        AuctionView memory v = views.auctionGet(id);
        assertEq(uint8(v.status), uint8(AuctionStatus.LIVE));
        assertEq(v.lastPrice, p2);
        assertEq(views.auctionBidOf(id, bob).rebateNow, p1 - p2);
        assertEq(views.auctionBidOf(id, carol).rebateNow, 0);
        assertEq(bal(alice, SEND), 0);
        assertBooks();

        vm.warp(T0 + DECAY);
        uint256 p3 = buy(dave, id, ids[2]); // sells out at the floor
        assertEq(p3, FLOOR);
        v = views.auctionGet(id);
        assertEq(uint8(v.status), uint8(AuctionStatus.SETTLED));
        uint256 total = FLOOR * 3;
        uint256 fee = (total * 250) / 10_000;
        assertEq(v.proceeds, total - fee);
        assertEq(bal(alice, SEND), total - fee, "the seller gets the clearing price for each item");
        assertEq(bal(treasury, SEND), fee);
        // everyone ends up paying the floor
        assertEq(views.auctionBidOf(id, bob).rebateNow, p1 - FLOOR);
        assertEq(views.auctionBidOf(id, carol).rebateNow, p2 - FLOOR);
        assertEq(views.auctionBidOf(id, dave).rebateNow, 0);
        vm.prank(bob);
        assertEq(house.auctionClaimRebate(id), p1 - FLOOR);
        vm.prank(carol);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionRebated(id, carol, p2 - FLOOR);
        house.auctionClaimRebate(id);
        assertEq(bal(bob, SEND), 10_000_000 ether - FLOOR);
        assertEq(bal(carol, SEND), 10_000_000 ether - FLOOR);
        assertEq(bal(dave, SEND), 10_000_000 ether - FLOOR);
        assertEq(bal(esc(), SEND), 0, "nothing left behind");
        assertEq(views.auctionGet(id).rebated, (p1 - FLOOR) + (p2 - FLOOR));
        assertBooks();
    }

    function test_AnEarlyRebateIsNeverOwedBack() public {
        uint256[] memory ids = lot(3);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        buy(bob, id, ids[0]);
        vm.warp(T0 + DECAY / 4);
        uint256 p2 = buy(carol, id, ids[1]);
        vm.prank(bob);
        uint256 first = house.auctionClaimRebate(id);
        assertEq(first, START - p2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNothingToRebate.selector, id, bob));
        house.auctionClaimRebate(id);
        vm.warp(T0 + DECAY / 2);
        uint256 p3 = buy(dave, id, ids[2]);
        vm.prank(bob);
        assertEq(house.auctionClaimRebate(id), p2 - p3, "the lower clearing price only adds to the rebate");
        vm.prank(carol);
        assertEq(house.auctionClaimRebate(id), p2 - p3);
        assertEq(bal(alice, SEND), p3 * 3 - (p3 * 3 * 250) / 10_000);
        assertEq(bal(esc(), SEND), 0);
        assertBooks();
    }

    function test_TheSellerSettlesAfterASaleAndGetsTheUnsoldBack() public {
        uint256[] memory ids = lot(3);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        vm.warp(T0 + DECAY / 2);
        uint256 p = buy(bob, id, ids[1]);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotSeller.selector, id, bob));
        house.auctionSettle(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionAlreadySold.selector, id));
        house.auctionCancel(id);
        uint256 fee = (p * 250) / 10_000;
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionSettled(id, alice, p, 1, p - fee, fee);
        vm.prank(alice);
        house.auctionSettle(id);
        assertEq(bal(alice, ids[0]), 1);
        assertEq(bal(alice, ids[2]), 1);
        assertEq(bal(bob, ids[1]), 1);
        assertEq(bal(alice, SEND), p - fee);
        assertEq(views.auctionOfItem(ids[0]), 0);
        assertEq(uint8(views.auctionGet(id).status), uint8(AuctionStatus.SETTLED));
        assertBooks();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotLive.selector, id));
        house.auctionSettle(id);
    }

    // ------------------------------------------------------------------
    // cancelling
    // ------------------------------------------------------------------

    function test_CancelBeforeTheFirstSaleReturnsTheWholeLot() public {
        uint256[] memory ids = lot(2);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotSeller.selector, id, bob));
        house.auctionCancel(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionNothingSold.selector, id));
        house.auctionSettle(id);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionCancelled(id, alice, 2);
        vm.prank(alice);
        house.auctionCancel(id);
        assertEq(bal(alice, ids[0]), 1);
        assertEq(bal(alice, ids[1]), 1);
        assertEq(bal(esc(), ids[0]), 0);
        assertEq(uint8(views.auctionGet(id).status), uint8(AuctionStatus.CANCELLED));
        assertEq(views.auctionOfItem(ids[0]), 0);
        assertEq(views.auctionOpen().length, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotLive.selector, id));
        house.auctionCancel(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(AuctionNotLive.selector, id));
        house.auctionBuy(id, ids[0], START);
        // the items can go up again
        create(ids, SEND, START, FLOOR, 0);
    }

    // ------------------------------------------------------------------
    // pause
    // ------------------------------------------------------------------

    function test_PauseStopsNewLotsAndPurchasesOnly() public {
        uint256[] memory ids = lot(4);
        uint256[] memory three = new uint256[](3);
        (three[0], three[1], three[2]) = (ids[0], ids[1], ids[2]);
        uint256 id = create(three, SEND, START, FLOOR, 0);
        buy(bob, id, ids[0]);
        vm.warp(T0 + DECAY / 2);
        uint256 p2 = buy(carol, id, ids[1]);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        house.auctionCreate(one(ids[3]), SEND, START, FLOOR, 0, DECAY, 0);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        house.auctionBuy(id, ids[2], START);
        // what anyone is owed still moves
        vm.prank(alice);
        house.auctionSettle(id);
        assertEq(bal(alice, ids[2]), 1);
        vm.prank(bob);
        assertEq(house.auctionClaimRebate(id), START - p2);
        assertBooks();
        assertEq(bal(esc(), SEND), 0);
    }

    // ------------------------------------------------------------------
    // owner
    // ------------------------------------------------------------------

    function test_OwnerSetsTheFeeWithinItsCapForNewLotsOnly() public {
        uint256[] memory ids = lot(2);
        uint256 a1 = create(one(ids[0]), SEND, START, FLOOR, 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        house.auctionSetFee(0);
        vm.expectRevert(abi.encodeWithSelector(AuctionFeeTooHigh.selector, 1_001, 1_000));
        house.auctionSetFee(1_001);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionFeeSet(250, 1_000);
        house.auctionSetFee(1_000);
        assertEq(views.auctionConfig().feeBps, 1_000);
        uint256 a2 = create(one(ids[1]), SEND, START, FLOOR, 0);
        assertEq(views.auctionGet(a1).feeBps, 250, "a live lot keeps its fee");
        assertEq(views.auctionGet(a2).feeBps, 1_000);
        buy(bob, a1, ids[0]);
        assertEq(bal(treasury, SEND), (START * 250) / 10_000);
        house.auctionSetFee(0);
        uint256[] memory more = mintHeroes(alice, 50, 1);
        uint256 a3 = create(more, SEND, START, FLOOR, 0);
        buy(bob, a3, more[0]);
        assertEq(bal(treasury, SEND), (START * 250) / 10_000, "no fee at 0");
    }

    function test_OwnerSweepsOnlyWhatNoAuctionIsOwed() public {
        uint256[] memory ids = lot(2);
        uint256 id = create(ids, SEND, START, FLOOR, 0);
        buy(bob, id, ids[0]); // START sits in the escrow until the lot settles
        vm.expectRevert(abi.encodeWithSelector(AuctionNothingToSweep.selector, SEND));
        house.auctionSweepStranded(SEND, owner);
        vm.prank(carol);
        ledger.transfer(esc(), SEND, 5 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        house.auctionSweepStranded(SEND, alice);
        vm.expectRevert(AuctionZeroAddress.selector);
        house.auctionSweepStranded(SEND, address(0));
        vm.expectRevert(abi.encodeWithSelector(AuctionNotCurrency.selector, ids[1]));
        house.auctionSweepStranded(ids[1], owner);
        vm.expectEmit(true, true, true, true, diamond);
        emit IAuctionEvents.AuctionStrandedSwept(SEND, owner, 5 ether);
        assertEq(house.auctionSweepStranded(SEND, owner), 5 ether);
        assertBooks();
        assertEq(bal(esc(), SEND), START);
    }

    // ------------------------------------------------------------------
    // value conservation, fuzzed
    // ------------------------------------------------------------------

    /// @dev Up to 6 items bought by three buyers at random times, rebates
    ///      claimed at random moments, the seller settling or the lot selling
    ///      out: every SEND that left the buyers is with the seller, the
    ///      treasury, back with the buyers or in the escrow as owed rebates,
    ///      and the escrow ends empty once every rebate is claimed.
    function testFuzz_ValueIsConserved(uint8 sizeSeed, uint64[6] memory gaps, uint8 claimMask, bool sellerSettles)
        public
    {
        uint256 size = 2 + (uint256(sizeSeed) % 5);
        uint256[] memory ids = lot(size);
        uint256 id = create(ids, SEND, START, FLOOR, 30 minutes);
        address[3] memory buyers = [bob, carol, dave];
        uint256 spent;
        uint256 n = sellerSettles ? size - 1 : size;
        for (uint256 i; i < n; ++i) {
            vm.warp(block.timestamp + (gaps[i] % (DECAY / 2)));
            spent += buy(buyers[i % 3], id, ids[i]);
            if (claimMask & (uint8(1) << uint8(i)) != 0) _tryRebate(buyers[(i + 1) % 3], id);
            assertBooks();
        }
        if (sellerSettles) {
            vm.prank(alice);
            house.auctionSettle(id);
            assertEq(bal(alice, ids[size - 1]), 1);
        }
        for (uint256 k; k < 3; ++k) _tryRebate(buyers[k], id);
        AuctionView memory v = views.auctionGet(id);
        assertEq(uint8(v.status), uint8(AuctionStatus.SETTLED));
        assertEq(v.raised, spent);
        assertEq(v.proceeds + v.fee, v.lastPrice * n);
        assertEq(spent, v.proceeds + v.fee + v.rebated, "every payment accounted for");
        assertEq(bal(alice, SEND), v.proceeds);
        assertEq(bal(treasury, SEND), v.fee);
        uint256 left = bal(bob, SEND) + bal(carol, SEND) + bal(dave, SEND);
        assertEq(left, 30_000_000 ether - v.lastPrice * n, "each buyer paid the clearing price");
        assertEq(bal(esc(), SEND), 0);
        assertBooks();
    }

    function _tryRebate(address who, uint256 id) internal {
        if (views.auctionBidOf(id, who).rebateNow == 0) return;
        vm.prank(who);
        house.auctionClaimRebate(id);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function auctionSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = AuctionFacet.auctionCreate.selector;
        s[1] = AuctionFacet.auctionCancel.selector;
        s[2] = AuctionFacet.auctionSettle.selector;
        s[3] = AuctionFacet.auctionBuy.selector;
        s[4] = AuctionFacet.auctionClaimRebate.selector;
        s[5] = AuctionFacet.auctionSetFee.selector;
        s[6] = AuctionFacet.auctionSweepStranded.selector;
    }

    function auctionViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](11);
        s[0] = AuctionViewFacet.auctionCount.selector;
        s[1] = AuctionViewFacet.auctionGet.selector;
        s[2] = AuctionViewFacet.auctionPriceAt.selector;
        s[3] = AuctionViewFacet.auctionLot.selector;
        s[4] = AuctionViewFacet.auctionBidOf.selector;
        s[5] = AuctionViewFacet.auctionOpen.selector;
        s[6] = AuctionViewFacet.auctionsOfSeller.selector;
        s[7] = AuctionViewFacet.auctionsOfBuyer.selector;
        s[8] = AuctionViewFacet.auctionOfItem.selector;
        s[9] = AuctionViewFacet.auctionHeld.selector;
        s[10] = AuctionViewFacet.auctionConfig.selector;
    }
}
