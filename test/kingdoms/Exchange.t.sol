// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {KbFixture} from "./KbFixture.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {LibKdHero, KdNotHeroOwner, KdHeroBusy, KdNoSuchHero} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {
    LibKdExchange,
    IKdExchangeEvents,
    ExchangeBadCurrency,
    ExchangeZeroPrice,
    ExchangeNoSuchListing,
    ExchangeNotSeller
} from "../../contracts/kingdoms/libraries/LibKdExchange.sol";

contract KbExchangeTest is KbFixture {
    bytes32 internal constant MODULE = "kingdoms.exchange";

    function setUp() public {
        setUpKb();
        cutEquip();
        cutShop();
        cutExchange();
        makeHero(alice, 1);
        makeHero(alice, 2);
        makeHero(carol, 3);
    }

    function list(address who, uint256 heroId, uint256 currency, uint256 price) internal returns (uint256) {
        vm.prank(who);
        return market.exchangeListHero(heroId, currency, price);
    }

    function buyHero(address who, uint256 listingId) internal {
        vm.prank(who);
        market.exchangeBuyHero(listingId);
    }

    // ------------------------------------------------------------------
    // listing
    // ------------------------------------------------------------------

    /// @dev Ported mechanic: ExchangeFacet.sol:179-194, status 99 while listed.
    function test_ListingEscrowsTheHero() public {
        vm.warp(1_000_000);
        vm.expectEmit(diamond);
        emit IKdExchangeEvents.ExchangeHeroListed(1, 1, alice, SEND, 1000 * ONE);
        uint256 id = list(alice, 1, SEND, 1000 * ONE);
        assertEq(id, 1);
        assertEq(hero(1).status, LibKdHero.LISTED);
        assertEq(holderOf(LibKdHero.ledgerId(1)), market.exchangeEscrow());

        LibKdExchange.Listing memory l = market.exchangeListing(id);
        assertEq(l.heroId, 1);
        assertEq(l.seller, alice);
        assertEq(l.currency, SEND);
        assertEq(l.price, 1000 * ONE);
        assertEq(l.listedAt, 1_000_000);
        assertEq(market.exchangeCount(), 1);
        assertEq(market.exchangeAt(0).id, id);
        assertEq(market.exchangeListingOfHero(1).id, id);
        assertEq(market.exchangeListingOfHero(2).id, 0);
        assertEq(market.exchangeListingsOf(alice).length, 1);
        assertEq(market.exchangeListings().length, 1);
    }

    function test_ListingReverts() public {
        vm.expectRevert(abi.encodeWithSelector(ExchangeBadCurrency.selector, 3));
        list(alice, 1, 3, 1);
        vm.expectRevert(ExchangeZeroPrice.selector);
        list(alice, 1, SEND, 0);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 3, alice));
        list(alice, 3, SEND, 1);
        vm.expectRevert(abi.encodeWithSelector(KdNoSuchHero.selector, 9));
        list(alice, 9, SEND, 1);
        heroes.mockKdHeroSetStatus(2, LibKdHero.ARENA);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 2, LibKdHero.ARENA));
        list(alice, 2, SEND, 1);
        // a listed hero is in escrow, so it cannot be listed twice
        list(alice, 1, SEND, 1);
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 1, alice));
        list(alice, 1, ETH, 1);
    }

    // ------------------------------------------------------------------
    // buying
    // ------------------------------------------------------------------

    /// @dev Ported mechanic: ExchangeFacet.sol:314-328, a royalty (1% here, the
    ///      Send Marketplace's fee; the source's 5%) to the fee account (here the
    ///      treasury), the rest to the seller.
    function test_BuyWithSendSplitsNinetyNineOne() public {
        uint256 id = list(alice, 1, SEND, 1000 * ONE);
        giveSend(bob, 1000 * ONE);
        admin.adminSetTreasury(carol);
        vm.expectEmit(diamond);
        emit IKdExchangeEvents.ExchangeHeroSold(id, 1, bob, alice, SEND, 1000 * ONE, 10 * ONE);
        buyHero(bob, id);

        assertEq(bal(bob, SEND), 0);
        assertEq(bal(alice, SEND), 990 * ONE);
        assertEq(bal(carol, SEND), 10 * ONE);
        assertEq(holderOf(LibKdHero.ledgerId(1)), bob);
        assertEq(hero(1).status, LibKdHero.IDLE);
        assertEq(market.exchangeCount(), 0);
        assertEq(market.exchangeListingOfHero(1).id, 0);
        assertEq(market.exchangeListingsOf(alice).length, 0);
        (uint256 made, uint256 sales, uint256 ethVolume, uint256 sendVolume) = market.exchangeMarketStats();
        assertEq(made, 1);
        assertEq(sales, 1);
        assertEq(ethVolume, 0);
        assertEq(sendVolume, 1000 * ONE);
        vm.expectRevert(abi.encodeWithSelector(ExchangeNoSuchListing.selector, id));
        market.exchangeListing(id);
    }

    function test_BuyWithEthWrapsMsgValue() public {
        uint256 id = list(alice, 1, ETH, 1 ether);
        vm.deal(bob, 1.5 ether);
        vm.prank(bob);
        market.exchangeBuyHero{value: 1.5 ether}(id);
        assertEq(bal(bob, ETH), 0.5 ether); // the excess stays in bob's ledger balance
        assertEq(bal(alice, ETH), 0.99 ether);
        assertEq(bal(owner, ETH), 0.01 ether);
        assertEq(holderOf(LibKdHero.ledgerId(1)), bob);

        uint256 before = alice.balance;
        vm.prank(alice);
        ledger.ledgerWithdrawEth(0.99 ether);
        assertEq(alice.balance, before + 0.99 ether);
        (,, uint256 ethVolume,) = market.exchangeMarketStats();
        assertEq(ethVolume, 1 ether);
    }

    function test_BuyWithLedgerEthAlreadyHeld() public {
        uint256 id = list(alice, 1, ETH, 2 ether);
        giveEth(bob, 2 ether);
        buyHero(bob, id);
        assertEq(bal(bob, ETH), 0);
        assertEq(bal(alice, ETH), 1.98 ether);
    }

    function test_BuyReverts() public {
        uint256 id = list(alice, 1, SEND, 100 * ONE);
        giveSend(bob, 99 * ONE);
        vm.prank(bob);
        // the 1% fee moves first, then the seller's 99% finds too little
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, bob, SEND, 98 * ONE, 99 * ONE));
        market.exchangeBuyHero(id);
        vm.expectRevert(abi.encodeWithSelector(ExchangeNoSuchListing.selector, 7));
        buyHero(bob, 7);

        uint256 ethListing = list(alice, 2, ETH, 1 ether);
        vm.deal(bob, 0.5 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, bob, ETH, 0.49 ether, 0.99 ether));
        market.exchangeBuyHero{value: 0.5 ether}(ethListing);
    }

    /// @dev A buyer pays the price of the listing id they chose: a relist,
    ///      even at a new price, is a new id and the old one is gone.
    function test_RelistMakesANewListingId() public {
        uint256 first = list(alice, 1, SEND, 10 * ONE);
        vm.prank(alice);
        market.exchangeDelistHero(first);
        uint256 second = list(alice, 1, SEND, 500 * ONE);
        assertEq(second, 2);
        giveSend(bob, 500 * ONE);
        vm.expectRevert(abi.encodeWithSelector(ExchangeNoSuchListing.selector, first));
        buyHero(bob, first);
        (uint256 currency, uint256 price, uint256 fee, uint256 toSeller) = market.exchangeQuoteHero(second);
        assertEq(currency, SEND);
        assertEq(price, 500 * ONE);
        assertEq(fee, 5 * ONE);
        assertEq(toSeller, 495 * ONE);
    }

    function test_GearTheHeroWearsGoesWithIt() public {
        uint256 sword = buyGear(alice, SWORD);
        putOn(alice, 1, sword);
        uint256 id = list(alice, 1, SEND, 10 * ONE);

        // listed: nobody can take the gear off
        vm.expectRevert(abi.encodeWithSelector(KdNotHeroOwner.selector, 1, alice));
        takeOff(alice, 1, sword);

        giveSend(bob, 10 * ONE);
        buyHero(bob, id);
        assertEq(hero(1).strength, 13);
        takeOff(bob, 1, sword);
        assertEq(holderOf(gearId(sword)), bob);
    }

    function test_IndexesSurviveRemovalsInAnyOrder() public {
        makeHero(alice, 4);
        uint256 a = list(alice, 1, SEND, 1);
        uint256 b = list(alice, 2, SEND, 2);
        uint256 c = list(carol, 3, SEND, 3);
        uint256 d = list(alice, 4, SEND, 4);
        giveSend(bob, 10);
        buyHero(bob, b);
        LibKdExchange.Listing[] memory all = market.exchangeListings();
        assertEq(all.length, 3);
        assertEq(all[0].id, a);
        assertEq(all[1].id, d);
        assertEq(all[2].id, c);
        LibKdExchange.Listing[] memory mine = market.exchangeListingsOf(alice);
        assertEq(mine.length, 2);
        assertEq(mine[0].id, a);
        assertEq(mine[1].id, d);

        vm.prank(alice);
        market.exchangeDelistHero(d);
        buyHero(bob, a);
        assertEq(market.exchangeListingsOf(alice).length, 0);
        assertEq(market.exchangeCount(), 1);
        assertEq(market.exchangeAt(0).id, c);
        assertEq(market.exchangeListingsOf(carol)[0].id, c);
    }

    // ------------------------------------------------------------------
    // delisting, pause
    // ------------------------------------------------------------------

    function test_DelistReturnsTheHeroIdle() public {
        uint256 id = list(alice, 1, ETH, 1 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ExchangeNotSeller.selector, id, bob));
        market.exchangeDelistHero(id);

        vm.expectEmit(diamond);
        emit IKdExchangeEvents.ExchangeHeroDelisted(id, 1, alice);
        vm.prank(alice);
        market.exchangeDelistHero(id);
        assertEq(holderOf(LibKdHero.ledgerId(1)), alice);
        assertEq(hero(1).status, LibKdHero.IDLE);
        assertEq(market.exchangeCount(), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ExchangeNoSuchListing.selector, id));
        market.exchangeDelistHero(id);
    }

    function test_PauseBlocksListingAndBuyingButNotDelisting() public {
        uint256 id = list(alice, 1, SEND, 10 * ONE);
        giveSend(bob, 10 * ONE);
        admin.adminSetPaused(MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        list(alice, 2, SEND, 10 * ONE);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        buyHero(bob, id);
        vm.prank(alice);
        market.exchangeDelistHero(id);
        assertEq(holderOf(LibKdHero.ledgerId(1)), alice);
    }

    /// @dev Regression for the source's open value mint: `claimGoldfromERC20`
    ///      (ExchangeFacet.sol:164-175, 310-312) trusted any token contract the
    ///      caller named and minted GOLD for it. GOLD and the desk are gone;
    ///      no exchange selector takes a token address, and trading heroes
    ///      mints no currency.
    function test_RegressionNoCurrencyMintPath() public {
        assertEq(loupe.facetAddress(bytes4(keccak256("claimGoldfromERC20(address,uint256)"))), address(0));
        assertEq(loupe.facetAddress(bytes4(keccak256("mintGoldERC20(address,uint256)"))), address(0));
        uint256 id = list(alice, 1, SEND, 40 * ONE);
        giveSend(bob, 40 * ONE);
        uint256 supply = ledger.totalSupply(SEND);
        buyHero(bob, id);
        assertEq(ledger.totalSupply(SEND), supply);
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev For any price, the fee is 1% (`p * 100 / 10_000`, rounded down),
    ///      the seller gets the rest, and nothing is created or lost.
    function testFuzz_FeeSplit(uint96 price) public {
        price = uint96(bound(price, 1, 1_000_000_000 ether)); // the stand-in $SEND supply
        uint256 id = list(alice, 1, SEND, price);
        giveSend(bob, price);
        buyHero(bob, id);
        uint256 p = price;
        uint256 fee = p * 100 / 10_000;
        assertEq(bal(owner, SEND), fee); // the treasury
        assertEq(bal(alice, SEND), p - fee);
        assertEq(bal(bob, SEND), 0);
    }
}
