// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrTradeFixture} from "./FrTradeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner, NotDelegatecalled} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {KdHeroBusy} from "../../contracts/kingdoms/libraries/LibKdHero.sol";
import {ReferralFacet} from "../../contracts/farms/ReferralFacet.sol";
import {BazaarInit} from "../../contracts/frontier/init/BazaarInit.sol";
import "../../contracts/frontier/libraries/LibFrBazaar.sol";

contract BazaarTest is FrTradeFixture {
    bytes32 internal constant MODULE = "frontier.bazaar";
    uint256 internal constant PRICE = 1_000_000 ether;
    uint256 internal constant FEE = PRICE / 100; // 1%
    uint256 internal constant CUT = FEE / 5; // the registry's 20% of it

    address internal dave = makeAddr("dave"); // a referrer with veSEND
    uint256 internal knight;
    uint256 internal sword;
    uint256 internal art;

    function setUp() public {
        setUpTrade();
        knight = hero(alice, 1, 0);
        sword = gearId(4);
        mintTo(alice, sword, 1);
        art = dropId(3, 17);
        mintTo(alice, art, 1);
        giveSend(bob, 10 * PRICE);
        giveEth(bob, 10 ether);
        lockAs(dave, 100_000 ether, YEAR); // well over the registry's 10,000 veSEND bar
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function list(address who, uint256 id, uint256 currency, uint256 price) internal returns (uint256 listingId) {
        vm.prank(who);
        listingId = bazaar.bazaarList(id, currency, price);
    }

    function buy(address who, uint256 listingId) internal returns (uint256 cut) {
        vm.prank(who);
        cut = bazaar.bazaarBuy(listingId, type(uint256).max);
    }

    function refer(address user, address referrer) internal {
        vm.prank(user);
        referral.referralSet(referrer);
    }

    /// @dev The escrow holds exactly the items of the open listings and no currency.
    function assertBooksBalanced() internal view {
        BazaarListingView[] memory open = bazaarView.bazaarOpenListings(0, 100);
        assertEq(open.length, bazaarView.bazaarOpenCount());
        for (uint256 i; i < open.length; ++i) {
            assertEq(bal(esc(), open[i].tokenId), 1, "listed item in escrow");
        }
        assertEq(bal(esc(), SEND), 0, "no SEND kept");
        assertEq(bal(esc(), ETH), 0, "no ETH kept");
    }

    // ------------------------------------------------------------------
    // init
    // ------------------------------------------------------------------

    function test_InitSetsTheFeeAndRunsOnce() public {
        BazaarConfigView memory c = bazaarView.bazaarConfig();
        assertEq(c.feeBps, 100);
        assertEq(c.maxFeeBps, 500);
        assertEq(c.maxPrice, 10_000_000_000 ether);
        assertEq(c.escrow, esc());
        assertEq(c.treasury, treasury);
        BazaarInit again = new BazaarInit();
        vm.expectRevert(BazaarAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(BazaarInit.initBazaar, ()));
        vm.expectRevert(NotDelegatecalled.selector);
        again.initBazaar();
    }

    // ------------------------------------------------------------------
    // listing
    // ------------------------------------------------------------------

    function test_ListsHeroesGearAndDrops() public {
        uint256 a = list(alice, knight, SEND, PRICE);
        uint256 b = list(alice, sword, ETH, 1 ether);
        uint256 c = list(alice, art, SEND, 5_000 ether);
        assertEq(bal(esc(), knight) + bal(esc(), sword) + bal(esc(), art), 3);
        assertEq(bal(alice, knight), 0);
        BazaarListingView memory v = bazaarView.bazaarListing(a);
        assertEq(v.id, a);
        assertEq(uint8(v.status), uint8(BazaarStatus.Open));
        assertEq(v.seller, alice);
        assertEq(v.tokenId, knight);
        assertEq(v.kind, LibLedger.KIND_HERO);
        assertEq(v.currency, SEND);
        assertEq(v.price, PRICE);
        assertEq(v.feeBps, 100);
        assertEq(v.listedAt, block.timestamp);
        assertEq(bazaarView.bazaarListing(b).kind, LibLedger.KIND_GEAR);
        assertEq(bazaarView.bazaarListing(c).kind, LibLedger.KIND_DROP);
        assertEq(bazaarView.bazaarListingOfToken(sword), b);
        assertEq(bazaarView.bazaarListingsOf(alice).length, 3);
        assertEq(bazaarView.bazaarListingCount(), 3);
        assertBooksBalanced();
    }

    function test_ListRefusals() public {
        uint256 pos = lockAs(alice, 5_000 ether, 30 days);
        uint256 busy = hero(alice, 2, 2); // on a gold quest
        uint256 share = LibLedger.makeId(LibLedger.KIND_LP, 1);
        mintTo(alice, share, 5);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarBadCurrency.selector, 0));
        bazaar.bazaarList(knight, 0, PRICE);
        vm.expectRevert(BazaarZeroPrice.selector);
        bazaar.bazaarList(knight, SEND, 0);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceTooHigh.selector, 10_000_000_001 ether, 10_000_000_000 ether));
        bazaar.bazaarList(knight, SEND, 10_000_000_001 ether);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, stakeId(pos)));
        bazaar.bazaarList(stakeId(pos), SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, SEND));
        bazaar.bazaarList(SEND, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, share));
        bazaar.bazaarList(share, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarBadAmount.selector, knight, 2));
        bazaar.bazaarListLot(knight, 2, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(KdHeroBusy.selector, 2, 2));
        bazaar.bazaarList(busy, SEND, PRICE);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotHolder.selector, knight, bob));
        bazaar.bazaarList(knight, SEND, PRICE);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        bazaar.bazaarList(knight, SEND, PRICE);
    }

    // ------------------------------------------------------------------
    // buying and the referral cut
    // ------------------------------------------------------------------

    function test_BuyWithoutAReferrerSendsTheWholeFeeToTheTreasury() public {
        uint256 id = list(alice, knight, SEND, PRICE);
        uint256 before = bal(bob, SEND);
        assertEq(buy(bob, id), 0);
        assertEq(bal(bob, knight), 1);
        assertEq(before - bal(bob, SEND), PRICE);
        assertEq(bal(alice, SEND), PRICE - FEE);
        assertEq(bal(treasury, SEND), FEE);
        BazaarListingView memory v = bazaarView.bazaarListing(id);
        assertEq(uint8(v.status), uint8(BazaarStatus.Sold));
        assertEq(v.buyer, bob);
        assertEq(v.referrer, address(0));
        assertEq(v.referralCut, 0);
        assertEq(v.closedAt, block.timestamp);
        assertEq(bazaarView.bazaarListingOfToken(knight), 0);
        assertBooksBalanced();
    }

    function test_AQualifiedReferrerGetsTheRegistrysShareOfTheFee() public {
        refer(bob, dave);
        uint256 id = list(alice, knight, SEND, PRICE);
        BazaarQuoteView memory q = bazaarView.bazaarQuote(id, bob);
        assertEq(q.price, PRICE);
        assertEq(q.fee, FEE);
        assertEq(q.referrer, dave);
        assertEq(q.referralCut, CUT);
        assertEq(q.toTreasury, FEE - CUT);
        assertEq(q.sellerGets, PRICE - FEE);
        uint256 daveBefore = bal(dave, SEND);
        assertEq(buy(bob, id), CUT);
        assertEq(bal(dave, SEND) - daveBefore, CUT);
        assertEq(bal(treasury, SEND), FEE - CUT);
        assertEq(bal(alice, SEND), PRICE - FEE);
        BazaarListingView memory v = bazaarView.bazaarListing(id);
        assertEq(v.referrer, dave);
        assertEq(v.referralCut, CUT);
        BazaarConfigView memory c = bazaarView.bazaarConfig();
        assertEq(c.sales, 1);
        assertEq(c.volumeSend, PRICE);
        assertEq(c.feesSend, FEE);
        assertEq(c.referralSend, CUT);
        // the cut follows the registry's own setting
        referral.referralSetFeeBps(3_000);
        uint256 id2 = list(alice, sword, ETH, 1 ether);
        assertEq(buy(bob, id2), (0.01 ether * 3_000) / 10_000);
        assertEq(bazaarView.bazaarConfig().referralEth, 0.003 ether);
        assertBooksBalanced();
    }

    function test_AReferrerWithoutVeSendOrBannedGetsNothing() public {
        refer(bob, carol); // carol holds no veSEND
        uint256 id = list(alice, knight, SEND, PRICE);
        assertEq(bazaarView.bazaarQuote(id, bob).referralCut, 0);
        assertEq(buy(bob, id), 0);
        assertEq(bal(treasury, SEND), FEE);
        assertEq(bal(carol, SEND), 0);
        // a referrer under the registry's ban earns nothing either
        address erin = makeAddr("erin");
        giveSend(erin, PRICE);
        refer(erin, dave);
        referral.referralSetBanned(dave, true);
        uint256 id2 = list(alice, sword, SEND, PRICE);
        assertEq(buy(erin, id2), 0);
        assertEq(bal(treasury, SEND), 2 * FEE);
    }

    function test_ABrokenReferralRegistryNeverBlocksASale() public {
        refer(bob, dave);
        bytes4[] memory gone = new bytes4[](2);
        gone[0] = ReferralFacet.referralPreviewShare.selector;
        gone[1] = ReferralFacet.referralInfo.selector;
        IDiamond.FacetCut[] memory rm = new IDiamond.FacetCut[](1);
        rm[0] = IDiamond.FacetCut(address(0), IDiamond.FacetCutAction.Remove, gone);
        cutter.diamondCut(rm, address(0), "");
        uint256 id = list(alice, knight, SEND, PRICE);
        assertEq(buy(bob, id), 0);
        assertEq(bal(treasury, SEND), FEE, "the whole fee went to the treasury");
        assertEq(bal(bob, knight), 1);
    }

    function test_BuyInEthWrapsTheValueSent() public {
        refer(carol, dave);
        uint256 id = list(alice, sword, ETH, 1 ether);
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        bazaar.bazaarBuy{value: 1 ether}(id, 1 ether);
        assertEq(bal(carol, sword), 1);
        assertEq(bal(carol, ETH), 0);
        assertEq(bal(alice, ETH), 0.99 ether);
        assertEq(bal(dave, ETH), 0.002 ether);
        assertEq(bal(treasury, ETH), 0.008 ether);
        BazaarConfigView memory c = bazaarView.bazaarConfig();
        assertEq(c.volumeEth, 1 ether);
        assertEq(c.feesEth, 0.01 ether);
        assertEq(c.referralEth, 0.002 ether);
        assertBooksBalanced();
    }

    function test_BuyRefusals() public {
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNoSuchListing.selector, 1));
        bazaar.bazaarBuy(1, PRICE);
        uint256 id = list(alice, knight, SEND, PRICE);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarOwnListing.selector, id));
        bazaar.bazaarBuy(id, PRICE);
        vm.prank(alice);
        bazaar.bazaarUpdatePrice(id, PRICE * 3);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceAboveMax.selector, PRICE * 3, PRICE));
        bazaar.bazaarBuy(id, PRICE);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, carol, SEND, 0, (PRICE * 3) / 100));
        bazaar.bazaarBuy(id, PRICE * 3);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        bazaar.bazaarBuy(id, PRICE * 3);
        admin.adminSetPaused(MODULE, false);
        buy(bob, id);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, id));
        bazaar.bazaarBuy(id, PRICE * 3);
    }

    // ------------------------------------------------------------------
    // cancelling and repricing
    // ------------------------------------------------------------------

    function test_CancelAndRepriceWorkEvenWhilePaused() public {
        uint256 id = list(alice, knight, SEND, PRICE);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSeller.selector, id, bob));
        bazaar.bazaarCancel(id);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSeller.selector, id, bob));
        bazaar.bazaarUpdatePrice(id, 1);
        vm.startPrank(alice);
        vm.expectRevert(BazaarZeroPrice.selector);
        bazaar.bazaarUpdatePrice(id, 0);
        vm.expectRevert(abi.encodeWithSelector(BazaarPriceTooHigh.selector, 10_000_000_001 ether, 10_000_000_000 ether));
        bazaar.bazaarUpdatePrice(id, 10_000_000_001 ether);
        bazaar.bazaarUpdatePrice(id, 2 * PRICE);
        assertEq(bazaarView.bazaarListing(id).price, 2 * PRICE);
        bazaar.bazaarCancel(id);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, id));
        bazaar.bazaarCancel(id);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, id));
        bazaar.bazaarUpdatePrice(id, PRICE);
        vm.stopPrank();
        assertEq(bal(alice, knight), 1);
        assertEq(uint8(bazaarView.bazaarListing(id).status), uint8(BazaarStatus.Cancelled));
        assertEq(bazaarView.bazaarOpenCount(), 0);
        assertBooksBalanced();
    }

    // ------------------------------------------------------------------
    // the fee and the owner
    // ------------------------------------------------------------------

    function test_FeeIsCappedAndNeverRaisedOnAStandingListing() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        bazaar.bazaarSetFee(50);
        vm.expectRevert(abi.encodeWithSelector(BazaarFeeTooHigh.selector, 501, 500));
        bazaar.bazaarSetFee(501);
        uint256 id = list(alice, knight, SEND, PRICE);
        bazaar.bazaarSetFee(500);
        assertEq(bazaarView.bazaarListing(id).feeBps, 100, "a raise does not reach it");
        uint256 id2 = list(alice, sword, SEND, PRICE);
        assertEq(bazaarView.bazaarListing(id2).feeBps, 500, "new listings take the new fee");
        bazaar.bazaarSetFee(0);
        assertEq(bazaarView.bazaarListing(id).feeBps, 0, "a cut does");
        refer(bob, dave);
        assertEq(buy(bob, id), 0, "no fee, no cut");
        assertEq(bal(alice, SEND), PRICE);
        assertEq(bal(treasury, SEND), 0);
    }

    function test_SweepReturnsStrandedItemsButNeverAListing() public {
        uint256 id = list(alice, knight, SEND, PRICE);
        vm.prank(alice);
        ledger.transfer(esc(), sword, 1); // a mistaken plain transfer
        giveEth(carol, 1 ether);
        vm.prank(carol);
        ledger.transfer(esc(), ETH, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        bazaar.bazaarSweepStranded(sword, alice);
        vm.expectRevert(BazaarZeroAddress.selector);
        bazaar.bazaarSweepStranded(sword, address(0));
        vm.expectRevert(abi.encodeWithSelector(BazaarNothingToSweep.selector, knight));
        bazaar.bazaarSweepStranded(knight, carol);
        vm.expectRevert(abi.encodeWithSelector(BazaarNothingToSweep.selector, art));
        bazaar.bazaarSweepStranded(art, carol);
        assertEq(bazaar.bazaarSweepStranded(sword, alice), 1);
        assertEq(bal(alice, sword), 1);
        assertEq(bazaar.bazaarSweepStranded(ETH, carol), 1 ether);
        assertEq(bal(carol, ETH), 1 ether);
        assertEq(uint8(bazaarView.bazaarListing(id).status), uint8(BazaarStatus.Open));
        assertBooksBalanced();
    }

    function test_OpenStallsPage() public {
        uint256 a = list(alice, knight, SEND, PRICE);
        uint256 b = list(alice, sword, ETH, 1 ether);
        uint256 c = list(alice, art, SEND, 5_000 ether);
        BazaarListingView[] memory page = bazaarView.bazaarOpenListings(1, 1);
        assertEq(page.length, 1);
        assertEq(page[0].id, b);
        assertEq(bazaarView.bazaarOpenListings(9, 1).length, 0);
        buy(bob, a);
        page = bazaarView.bazaarOpenListings(0, 10);
        assertEq(page.length, 2);
        assertEq(page[0].id, c);
        assertEq(page[1].id, b);
        vm.expectRevert(abi.encodeWithSelector(BazaarNoSuchListing.selector, 4));
        bazaarView.bazaarListing(4);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotOpen.selector, a));
        bazaarView.bazaarQuote(a, bob);
    }

    /// @dev Whoever pays, the price splits exactly into seller, referrer and treasury.
    function testFuzz_PriceSplitsExactly(uint256 price, uint16 feeBps, bool referred) public {
        price = bound(price, 1, 10 * PRICE);
        feeBps = uint16(bound(feeBps, 0, 500));
        bazaar.bazaarSetFee(feeBps);
        if (referred) refer(bob, dave);
        uint256 id = list(alice, knight, SEND, price);
        uint256 d0 = bal(dave, SEND);
        uint256 b0 = bal(bob, SEND);
        uint256 cut = buy(bob, id);
        uint256 fee = (price * feeBps) / 10_000;
        assertEq(b0 - bal(bob, SEND), price);
        assertEq(bal(alice, SEND) + (bal(dave, SEND) - d0) + bal(treasury, SEND), price);
        assertEq(bal(alice, SEND), price - fee);
        assertEq(bal(dave, SEND) - d0, cut);
        assertEq(cut, referred ? fee / 5 : 0);
        assertBooksBalanced();
    }
}
