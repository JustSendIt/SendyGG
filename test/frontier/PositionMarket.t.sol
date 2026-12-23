// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrTradeFixture} from "./FrTradeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {StakePositionView} from "../../contracts/farms/libraries/LibSendStaking.sol";
import {PositionMarketInit} from "../../contracts/frontier/init/PositionMarketInit.sol";
import "../../contracts/frontier/libraries/LibFrPositionMarket.sol";

contract PositionMarketTest is FrTradeFixture {
    bytes32 internal constant MODULE = "frontier.positionMarket";
    uint256 internal constant LOCKED = 1_000_000 ether;
    uint256 internal constant PRICE = 900_000 ether;

    uint256 internal pos; // alice's 1-year position

    function setUp() public {
        setUpTrade();
        fundStaking(50_000_000 ether);
        pos = lockAs(alice, LOCKED, YEAR);
        giveSend(bob, 10_000_000 ether);
        giveEth(bob, 10 ether);
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function list(address who, uint256 id, uint256 currency, uint256 price) internal returns (uint256 orderId) {
        vm.prank(who);
        orderId = market.positionMarketList(id, currency, price);
    }

    function buy(address who, uint256 orderId) internal returns (uint256 reward) {
        vm.prank(who);
        reward = market.positionMarketBuy(orderId, type(uint256).max);
    }

    /// @dev The escrow holds exactly the positions of the open orders and no currency.
    function assertBooksBalanced() internal view {
        PositionMarketOrderView[] memory open = marketView.positionMarketOpenOrders(0, 100);
        assertEq(open.length, marketView.positionMarketOpenCount());
        for (uint256 i; i < open.length; ++i) {
            assertEq(bal(esc(), stakeId(open[i].positionId)), 1, "listed position in escrow");
            assertEq(uint8(open[i].status), uint8(PositionMarketStatus.Open));
        }
        assertEq(bal(esc(), SEND), 0, "no SEND kept");
        assertEq(bal(esc(), ETH), 0, "no ETH kept");
    }

    // ------------------------------------------------------------------
    // init and config
    // ------------------------------------------------------------------

    function test_InitSetsTheFeeAndRunsOnce() public {
        PositionMarketConfigView memory c = marketView.positionMarketConfig();
        assertEq(c.feeBps, 100);
        assertEq(c.maxFeeBps, 250);
        assertEq(c.maxPrice, 10_000_000_000 ether);
        assertEq(c.escrow, esc());
        assertEq(c.treasury, treasury);
        assertEq(c.orderCount, 0);
        PositionMarketInit again = new PositionMarketInit();
        vm.expectRevert(PositionMarketAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(PositionMarketInit.initPositionMarket, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initPositionMarket();
    }

    // ------------------------------------------------------------------
    // listing
    // ------------------------------------------------------------------

    function test_ListEscrowsThePositionAndDropsTheSellersVotes() public {
        StakePositionView memory p = stakeView.stakePosition(pos);
        assertEq(stakeView.stakeVotingPower(alice), p.boostedAmount);
        vm.warp(block.timestamp + 1 days);
        uint256 before = block.timestamp - 1;
        uint256 id = list(alice, pos, SEND, PRICE);
        assertEq(id, 1);
        assertEq(bal(alice, stakeId(pos)), 0);
        assertEq(bal(esc(), stakeId(pos)), 1);
        // the seller votes with it no more, now or in any later snapshot
        assertEq(stakeView.stakeVotingPower(alice), 0);
        assertEq(stakeView.stakeVotingPowerAt(alice, block.timestamp), 0);
        assertEq(stakeView.stakeVotingPositionsOf(alice).length, 0);
        // but a snapshot taken before the listing still counts it
        assertEq(stakeView.stakeVotingPowerAt(alice, before), p.boostedAmount);

        PositionMarketOrderView memory o = marketView.positionMarketOrder(id);
        assertEq(o.id, 1);
        assertEq(uint8(o.status), uint8(PositionMarketStatus.Open));
        assertEq(o.seller, alice);
        assertEq(o.positionId, pos);
        assertEq(o.currency, SEND);
        assertEq(o.price, PRICE);
        assertEq(o.feeBps, 100);
        assertEq(o.fee, PRICE / 100);
        assertEq(o.sellerGets, PRICE - PRICE / 100);
        assertEq(o.listedAt, block.timestamp);
        assertTrue(o.position.exists);
        assertEq(o.position.owner, esc());
        assertEq(o.position.amount, LOCKED);
        assertGt(o.position.pendingReward, 0, "the year's first day of reward rides on it");
        assertEq(marketView.positionMarketOrderOfPosition(pos), id);
        assertEq(marketView.positionMarketOrdersOf(alice).length, 1);
        assertEq(marketView.positionMarketOrdersOf(bob).length, 0);
        assertEq(marketView.positionMarketOrderCount(), 1);
        assertBooksBalanced();
    }

    function test_ListRefusals() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketBadCurrency.selector, 3));
        market.positionMarketList(pos, 3, PRICE);
        vm.expectRevert(PositionMarketZeroPrice.selector);
        market.positionMarketList(pos, SEND, 0);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketPriceTooHigh.selector, 10_000_000_001 ether, 10_000_000_000 ether));
        market.positionMarketList(pos, SEND, 10_000_000_001 ether);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotHolder.selector, pos, bob));
        market.positionMarketList(pos, SEND, PRICE);
        // a position that does not exist has no holder
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotHolder.selector, 99, alice));
        market.positionMarketList(99, SEND, PRICE);
        // listed once, it cannot be listed again (the escrow holds it)
        list(alice, pos, SEND, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotHolder.selector, pos, alice));
        market.positionMarketList(pos, SEND, PRICE);
    }

    function test_PauseStopsListingAndBuyingButNeverCancelOrReprice() public {
        uint256 id = list(alice, pos, SEND, PRICE);
        uint256 other = lockAs(carol, 5_000 ether, 30 days);
        admin.adminSetPaused(MODULE, true);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        market.positionMarketList(other, SEND, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        market.positionMarketBuy(id, PRICE);
        vm.prank(alice);
        market.positionMarketUpdatePrice(id, PRICE * 2);
        vm.prank(alice);
        market.positionMarketCancel(id);
        assertEq(bal(alice, stakeId(pos)), 1);
    }

    // ------------------------------------------------------------------
    // buying
    // ------------------------------------------------------------------

    function test_BuyPaysSellerAndTreasuryAndHandsOverVotesAndReward() public {
        vm.warp(block.timestamp + 10 days);
        uint256 id = list(alice, pos, SEND, PRICE);
        vm.warp(block.timestamp + 5 days);
        uint256 pending = stakeView.stakePending(pos);
        assertGt(pending, 0);
        uint256 sellerBefore = bal(alice, SEND);
        uint256 buyerBefore = bal(bob, SEND);
        uint256 t0 = block.timestamp;

        uint256 reward = buy(bob, id);

        uint256 fee = PRICE / 100;
        assertEq(reward, pending, "the seller gets everything the position earned up to the sale");
        assertEq(bal(alice, SEND) - sellerBefore, PRICE - fee + pending);
        assertEq(buyerBefore - bal(bob, SEND), PRICE);
        assertEq(bal(treasury, SEND), fee);
        assertEq(bal(bob, stakeId(pos)), 1);
        assertEq(stakeView.stakePending(pos), 0, "the buyer starts from zero");
        // the buyer votes with it at once, the seller not at all
        StakePositionView memory p = stakeView.stakePosition(pos);
        assertEq(p.owner, bob);
        assertEq(p.votingHolder, bob);
        assertEq(stakeView.stakeVotingPower(bob), p.boostedAmount);
        assertEq(stakeView.stakeVotingPositionsOf(bob)[0], pos);
        assertEq(stakeView.stakeVotingPower(alice), 0);

        PositionMarketOrderView memory o = marketView.positionMarketOrder(id);
        assertEq(uint8(o.status), uint8(PositionMarketStatus.Sold));
        assertEq(o.buyer, bob);
        assertEq(o.closedAt, t0);
        assertEq(marketView.positionMarketOrderOfPosition(pos), 0);
        assertEq(marketView.positionMarketOpenCount(), 0);
        PositionMarketConfigView memory c = marketView.positionMarketConfig();
        assertEq(c.sales, 1);
        assertEq(c.volumeSend, PRICE);
        assertEq(c.feesSend, fee);
        assertEq(c.rewardsToSellers, pending);
        assertBooksBalanced();

        // the buyer now controls it: claim later rewards, extend the lock
        vm.warp(block.timestamp + 1 days);
        vm.prank(bob);
        assertGt(stake.stakeClaim(pos), 0);
        vm.prank(bob);
        stake.stakeExtendLock(pos, 2 * YEAR);
    }

    function test_ASnapshotBeforeTheSaleCountsThePositionOnceAndForTheSeller() public {
        uint256 boosted = stakeView.stakePosition(pos).boostedAmount;
        vm.warp(block.timestamp + 1 hours);
        uint256 snapshot = block.timestamp;
        vm.warp(block.timestamp + 1 hours);
        uint256 id = list(alice, pos, ETH, 1 ether);
        vm.warp(block.timestamp + 1 hours);
        buy(bob, id);
        assertEq(stakeView.stakeVotingPowerAt(alice, snapshot), boosted);
        assertEq(stakeView.stakeVotingPowerAt(bob, snapshot), 0, "a buyer cannot vote again in a past snapshot");
        assertEq(stakeView.stakeVotingPowerAt(bob, block.timestamp), boosted);
        // while it was listed, nobody voted with it
        assertEq(stakeView.stakeVotingPowerAt(alice, block.timestamp - 30 minutes), 0);
        assertEq(stakeView.stakeVotingPowerAt(bob, block.timestamp - 30 minutes), 0);
    }

    function test_BuyInEthWrapsTheValueSent() public {
        uint256 id = list(alice, pos, ETH, 2 ether);
        vm.deal(carol, 2 ether);
        vm.prank(carol);
        market.positionMarketBuy{value: 2 ether}(id, 2 ether);
        assertEq(bal(carol, stakeId(pos)), 1);
        assertEq(bal(carol, ETH), 0);
        assertEq(bal(alice, ETH), 2 ether - 0.02 ether);
        assertEq(bal(treasury, ETH), 0.02 ether);
        PositionMarketConfigView memory c = marketView.positionMarketConfig();
        assertEq(c.volumeEth, 2 ether);
        assertEq(c.feesEth, 0.02 ether);
        assertBooksBalanced();
    }

    function test_BuyRefusals() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNoSuchOrder.selector, 1));
        market.positionMarketBuy(1, PRICE);
        uint256 id = list(alice, pos, SEND, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketOwnOrder.selector, id));
        market.positionMarketBuy(id, PRICE);
        // the seller raises the price under the buyer: the buyer's ceiling holds
        vm.prank(alice);
        market.positionMarketUpdatePrice(id, PRICE * 2);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketPriceAboveMax.selector, PRICE * 2, PRICE));
        market.positionMarketBuy(id, PRICE);
        // a buyer short of funds is refused by the ledger
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, SEND, 0, (PRICE * 2) / 100));
        market.positionMarketBuy(id, PRICE * 2);
        buy(bob, id);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotOpen.selector, id));
        market.positionMarketBuy(id, PRICE * 2);
    }

    // ------------------------------------------------------------------
    // cancelling and repricing
    // ------------------------------------------------------------------

    function test_CancelReturnsThePositionWithItsVotesAndReward() public {
        uint256 id = list(alice, pos, SEND, PRICE);
        vm.warp(block.timestamp + 3 days);
        uint256 pending = stakeView.stakePending(pos);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotSeller.selector, id, bob));
        market.positionMarketCancel(id);
        vm.prank(alice);
        market.positionMarketCancel(id);
        assertEq(bal(alice, stakeId(pos)), 1);
        StakePositionView memory p = stakeView.stakePosition(pos);
        assertEq(p.votingHolder, alice, "recorded for the seller again");
        assertEq(stakeView.stakeVotingPower(alice), p.boostedAmount);
        assertEq(stakeView.stakePending(pos), pending, "the escrow-period reward came back with it");
        assertEq(uint8(marketView.positionMarketOrder(id).status), uint8(PositionMarketStatus.Cancelled));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotOpen.selector, id));
        market.positionMarketCancel(id);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotOpen.selector, id));
        market.positionMarketUpdatePrice(id, PRICE);
        assertBooksBalanced();
        // and it can be listed again
        uint256 again = list(alice, pos, ETH, 1 ether);
        assertEq(again, 2);
    }

    function test_UpdatePriceRefusals() public {
        uint256 id = list(alice, pos, SEND, PRICE);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotSeller.selector, id, bob));
        market.positionMarketUpdatePrice(id, 1 ether);
        vm.startPrank(alice);
        vm.expectRevert(PositionMarketZeroPrice.selector);
        market.positionMarketUpdatePrice(id, 0);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketPriceTooHigh.selector, 10_000_000_001 ether, 10_000_000_000 ether));
        market.positionMarketUpdatePrice(id, 10_000_000_001 ether);
        market.positionMarketUpdatePrice(id, 500_000 ether);
        vm.stopPrank();
        assertEq(marketView.positionMarketOrder(id).price, 500_000 ether);
        (uint256 cur, uint256 price, uint256 fee, uint256 sellerGets) = marketView.positionMarketQuote(id);
        assertEq(cur, SEND);
        assertEq(price, 500_000 ether);
        assertEq(fee, 5_000 ether);
        assertEq(sellerGets, 495_000 ether);
    }

    // ------------------------------------------------------------------
    // the fee and the owner
    // ------------------------------------------------------------------

    function test_FeeIsCappedAndNeverRaisedOnAStandingOrder() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        market.positionMarketSetFee(50);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketFeeTooHigh.selector, 251, 250));
        market.positionMarketSetFee(251);
        uint256 id = list(alice, pos, SEND, PRICE); // listed at 1%
        market.positionMarketSetFee(250);
        assertEq(marketView.positionMarketOrder(id).feeBps, 100, "a raise does not reach it");
        market.positionMarketSetFee(40);
        assertEq(marketView.positionMarketOrder(id).feeBps, 40, "a cut does");
        buy(bob, id);
        assertEq(bal(treasury, SEND), (PRICE * 40) / 10_000);
        market.positionMarketSetFee(0);
        uint256 p2 = lockAs(carol, 5_000 ether, 30 days);
        uint256 id2 = list(carol, p2, SEND, 1_000 ether);
        uint256 t = bal(treasury, SEND);
        buy(bob, id2);
        assertEq(bal(treasury, SEND), t, "a zero fee sends nothing");
        assertEq(bal(carol, SEND), 1_000 ether);
    }

    function test_SweepReturnsStrandedPositionsAndCoinsButNeverAListing() public {
        uint256 id = list(alice, pos, SEND, PRICE);
        uint256 stray = lockAs(carol, 5_000 ether, 30 days);
        vm.prank(carol);
        ledger.transfer(esc(), stakeId(stray), 1); // a mistaken plain transfer
        giveSend(carol, 7 ether);
        vm.prank(carol);
        ledger.transfer(esc(), SEND, 7 ether);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        market.positionMarketSweepStranded(stakeId(stray), carol);
        vm.expectRevert(PositionMarketZeroAddress.selector);
        market.positionMarketSweepStranded(stakeId(stray), address(0));
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNothingToSweep.selector, stakeId(pos)));
        market.positionMarketSweepStranded(stakeId(pos), carol);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNothingToSweep.selector, ETH));
        market.positionMarketSweepStranded(ETH, carol);

        assertEq(market.positionMarketSweepStranded(stakeId(stray), carol), 1);
        assertEq(bal(carol, stakeId(stray)), 1);
        assertEq(stakeView.stakePosition(stray).votingHolder, carol, "recorded for whoever it is returned to");
        assertEq(market.positionMarketSweepStranded(SEND, carol), 7 ether);
        assertEq(bal(carol, SEND), 7 ether);
        assertEq(bal(esc(), stakeId(pos)), 1, "the listing is untouched");
        assertEq(uint8(marketView.positionMarketOrder(id).status), uint8(PositionMarketStatus.Open));
        assertBooksBalanced();
    }

    // ------------------------------------------------------------------
    // the book
    // ------------------------------------------------------------------

    function test_OpenBookPagesAndSellersLists() public {
        uint256 p2 = lockAs(alice, 5_000 ether, 30 days);
        uint256 p3 = lockAs(carol, 5_000 ether, 60 days);
        uint256 a = list(alice, pos, SEND, PRICE);
        uint256 b = list(alice, p2, ETH, 1 ether);
        uint256 c = list(carol, p3, SEND, 3_000 ether);
        assertEq(marketView.positionMarketOpenCount(), 3);
        PositionMarketOrderView[] memory page = marketView.positionMarketOpenOrders(1, 5);
        assertEq(page.length, 2);
        assertEq(page[0].id, b);
        assertEq(page[1].id, c);
        assertEq(marketView.positionMarketOpenOrders(3, 5).length, 0);
        assertEq(marketView.positionMarketOrdersOf(alice).length, 2);
        buy(bob, a); // swap-and-pop keeps the book tight
        uint256[] memory left = marketView.positionMarketOrdersOf(alice);
        assertEq(left.length, 1);
        assertEq(left[0], b);
        page = marketView.positionMarketOpenOrders(0, 10);
        assertEq(page.length, 2);
        assertEq(page[0].id, c);
        assertEq(page[1].id, b);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNoSuchOrder.selector, 0));
        marketView.positionMarketOrder(0);
        vm.expectRevert(abi.encodeWithSelector(PositionMarketNotOpen.selector, a));
        marketView.positionMarketQuote(a);
        assertBooksBalanced();
    }

    /// @dev The staking module records at most 50 positions per account; a
    ///      buyer at that cap still gets the position, unrecorded until it
    ///      makes room and adopts it with `stakeSync`.
    function test_ABuyerAtTheRecordCapStillGetsThePosition() public {
        giveSend(carol, 50 * 1_000 ether);
        vm.startPrank(carol);
        for (uint256 i; i < 50; ++i) {
            stake.stakeLock(1_000 ether, 7 days);
        }
        vm.stopPrank();
        uint256 id = list(alice, pos, SEND, PRICE);
        giveSend(carol, PRICE);
        buy(carol, id);
        assertEq(bal(carol, stakeId(pos)), 1);
        assertEq(stakeView.stakePosition(pos).votingHolder, address(0), "not recorded: carol is at the cap");
        assertEq(stakeView.stakeVotingPositionsOf(carol).length, 50);
        // once a lock ends and carol acts, the stale record goes and she adopts it
        vm.warp(block.timestamp + 7 days);
        vm.prank(carol);
        stakeExit.stakeWithdraw(1 + 1); // one of her 1,000 SEND locks (ids 2..51)
        vm.prank(carol);
        assertTrue(stake.stakeSync(pos));
        assertEq(stakeView.stakePosition(pos).votingHolder, carol);
    }

    function test_TradingWorksWhileStakingIsPaused() public {
        vm.warp(block.timestamp + 1 days);
        admin.adminSetPaused("farms.staking", true);
        uint256 id = list(alice, pos, SEND, PRICE);
        vm.warp(block.timestamp + 1 days);
        assertGt(buy(bob, id), 0, "the seller's reward is paid even while staking is paused");
        uint256 p2 = lockAsUnpaused(carol);
        uint256 id2 = list(carol, p2, ETH, 1 ether);
        vm.prank(carol);
        market.positionMarketCancel(id2);
        assertEq(bal(carol, stakeId(p2)), 1);
    }

    function lockAsUnpaused(address who) internal returns (uint256 id) {
        admin.adminSetPaused("farms.staking", false);
        id = lockAs(who, 5_000 ether, 30 days);
        admin.adminSetPaused("farms.staking", true);
    }

    /// @dev A sold position keeps its hero boost: the buyer gets the hero when it closes.
    function test_AHeroBoostedRelicSellsWithItsHero() public {
        uint256 h = hero(carol, 7, 0);
        giveSend(carol, 10_000 ether);
        vm.prank(carol);
        uint256 p = stake.stakeLockWithHero(10_000 ether, 7 days, 7);
        uint256 id = list(carol, p, SEND, 9_000 ether);
        assertEq(marketView.positionMarketOrder(id).position.heroId, 7);
        buy(bob, id);
        vm.warp(block.timestamp + 7 days);
        vm.prank(bob);
        stakeExit.stakeWithdraw(p);
        assertEq(bal(bob, h), 1);
    }
}
