// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FrTradeFixture} from "./FrTradeFixture.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import "../../contracts/frontier/libraries/LibFrBazaar.sol";

/// @dev Lots: the bazaar lists every item kind. Stackable items, treasures and season items go out as a lot
///      of `amount`, bought whole, for SEND or ETH, with the fee and the referral cut as for a unique item;
///      cancelling returns the whole lot; the sweep never touches a lot. Unique listings work as they always
///      did, and LP shares, staking positions and the currencies stay out.
contract BazaarLotsTest is FrTradeFixture {
    bytes32 internal constant MODULE = "frontier.bazaar";
    uint256 internal constant PRICE = 300_000 ether;
    uint256 internal constant FEE = PRICE / 100; // 1%
    uint256 internal constant CUT = FEE / 5; // the registry's 20% of it
    /// @dev keccak256(abi.encode(uint256(keccak256("send.frontier.bazaar")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant SLOT = 0x1d1eaf694e4a6a440e37a6319aceae02491ad63a096e4de747576ea61d0ca900;

    address internal dave = makeAddr("dave"); // a referrer with veSEND
    uint256 internal potion = LibLedger.makeId(LibLedger.KIND_ITEM, 1);
    uint256 internal gem = LibLedger.makeId(LibLedger.KIND_TREASURE, 1);
    uint256 internal hat = LibLedger.makeId(LibLedger.KIND_SEASON, (1 << 16) | (1 << 8)); // season 1, week 1, head
    uint256 internal knight;

    function setUp() public {
        setUpTrade();
        mintTo(alice, potion, 10);
        mintTo(alice, gem, 5);
        mintTo(alice, hat, 3);
        knight = hero(alice, 1, 0);
        giveSend(bob, 10 * PRICE);
        giveEth(bob, 10 ether);
        lockAs(dave, 100_000 ether, YEAR); // over the registry's 10,000 veSEND bar
    }

    function esc() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function lot(address who, uint256 id, uint256 amount, uint256 currency, uint256 price) internal returns (uint256 listingId) {
        vm.prank(who);
        listingId = bazaar.bazaarListLot(id, amount, currency, price);
    }

    function buy(address who, uint256 listingId) internal returns (uint256 cut) {
        vm.prank(who);
        cut = bazaar.bazaarBuy(listingId, type(uint256).max);
    }

    /// @dev The escrow holds exactly the open listings' items (a lot's whole amount) and no currency.
    function assertBooksBalanced() internal view {
        BazaarListingView[] memory open = bazaarView.bazaarOpenListings(0, 100);
        uint256[3] memory ids = [potion, gem, hat];
        uint256[3] memory sum;
        for (uint256 i; i < open.length; ++i) {
            for (uint256 k; k < 3; ++k) if (open[i].tokenId == ids[k]) sum[k] += open[i].amount;
            if (!LibFrBazaar.isLotKind(open[i].kind)) assertEq(bal(esc(), open[i].tokenId), 1, "a unique item alone");
        }
        for (uint256 k; k < 3; ++k) {
            assertEq(bazaarView.bazaarEscrowed(ids[k]), sum[k], "escrowed counts the open lots");
            assertEq(bal(esc(), ids[k]), sum[k], "the escrow holds the lots");
        }
        assertEq(bal(esc(), SEND), 0, "no SEND kept");
        assertEq(bal(esc(), ETH), 0, "no ETH kept");
    }

    // ------------------------------------------------------------------
    // each stackable kind, the whole way
    // ------------------------------------------------------------------

    function test_EachStackableKindSellsAsALot() public {
        refer(bob, dave);
        uint256[3] memory ids = [potion, gem, hat];
        uint8[3] memory kinds = [LibLedger.KIND_ITEM, LibLedger.KIND_TREASURE, LibLedger.KIND_SEASON];
        for (uint256 k; k < 3; ++k) {
            uint256 id = ids[k];
            uint256 held = bal(alice, id);
            uint256 next = bazaarView.bazaarListingCount() + 1;
            vm.expectEmit(diamond);
            emit IBazaarEvents.BazaarLotListed(next, id, 2);
            uint256 l = lot(alice, id, 2, SEND, PRICE);
            BazaarListingView memory v = bazaarView.bazaarListing(l);
            assertEq(v.kind, kinds[k]);
            assertEq(v.amount, 2);
            assertEq(v.tokenId, id);
            assertEq(bal(alice, id), held - 2);
            assertEq(bazaarView.bazaarListingOfToken(id), 0, "a stackable id is never single-listed");
            assertBooksBalanced();
            // the seller reprices the lot; the buyer takes the whole of it
            vm.prank(alice);
            bazaar.bazaarUpdatePrice(l, 2 * PRICE);
            uint256 a0 = bal(alice, SEND);
            uint256 t0 = bal(treasury, SEND);
            uint256 d0 = bal(dave, SEND);
            assertEq(buy(bob, l), 2 * CUT);
            assertEq(bal(bob, id), 2);
            assertEq(bal(alice, SEND) - a0, 2 * (PRICE - FEE));
            assertEq(bal(dave, SEND) - d0, 2 * CUT);
            assertEq(bal(treasury, SEND) - t0, 2 * (FEE - CUT));
            v = bazaarView.bazaarListing(l);
            assertEq(uint8(v.status), uint8(BazaarStatus.Sold));
            assertEq(v.buyer, bob);
            assertEq(v.amount, 2, "a closed lot still says what it held");
            assertBooksBalanced();
        }
        BazaarConfigView memory c = bazaarView.bazaarConfig();
        assertEq(c.sales, 3);
        assertEq(c.volumeSend, 6 * PRICE);
        assertEq(c.referralSend, 6 * CUT);
    }

    function test_ALotSellsForEthToo() public {
        refer(carol, dave);
        uint256 l = lot(alice, hat, 3, ETH, 1 ether);
        vm.deal(carol, 1 ether);
        vm.prank(carol);
        bazaar.bazaarBuy{value: 1 ether}(l, 1 ether);
        assertEq(bal(carol, hat), 3);
        assertEq(bal(carol, ETH), 0);
        assertEq(bal(alice, ETH), 0.99 ether);
        assertEq(bal(dave, ETH), 0.002 ether);
        assertEq(bal(treasury, ETH), 0.008 ether);
        assertBooksBalanced();
    }

    function test_CancellingReturnsTheWholeLotEvenWhilePaused() public {
        uint256 a = lot(alice, potion, 4, SEND, PRICE);
        uint256 b = lot(alice, potion, 5, SEND, PRICE);
        assertEq(bal(alice, potion), 1);
        assertEq(bazaarView.bazaarEscrowed(potion), 9);
        admin.adminSetPaused(MODULE, true);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSeller.selector, a, bob));
        bazaar.bazaarCancel(a);
        vm.prank(alice);
        bazaar.bazaarCancel(a);
        assertEq(bal(alice, potion), 5);
        assertEq(bazaarView.bazaarEscrowed(potion), 5);
        assertEq(uint8(bazaarView.bazaarListing(a).status), uint8(BazaarStatus.Cancelled));
        assertEq(uint8(bazaarView.bazaarListing(b).status), uint8(BazaarStatus.Open), "the other lot stands");
        assertBooksBalanced();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        bazaar.bazaarBuy(b, PRICE);
        admin.adminSetPaused(MODULE, false);
        buy(bob, b);
        assertEq(bal(bob, potion), 5);
        assertBooksBalanced();
    }

    function test_LotRefusals() public {
        uint256 share = LibLedger.makeId(LibLedger.KIND_LP, 1);
        mintTo(alice, share, 5);
        uint256 pos = lockAs(alice, 5_000 ether, 30 days);
        uint256 retired = LibLedger.makeId(7, 1);
        mintTo(alice, retired, 1);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(BazaarBadAmount.selector, potion, 0));
        bazaar.bazaarListLot(potion, 0, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarTooFew.selector, potion, 10, 11));
        bazaar.bazaarListLot(potion, 11, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, share));
        bazaar.bazaarListLot(share, 5, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, stakeId(pos)));
        bazaar.bazaarListLot(stakeId(pos), 1, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, SEND));
        bazaar.bazaarListLot(SEND, 1, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotSellable.selector, retired));
        bazaar.bazaarList(retired, SEND, PRICE);
        vm.expectRevert(abi.encodeWithSelector(BazaarBadCurrency.selector, hat));
        bazaar.bazaarListLot(potion, 1, hat, PRICE);
        vm.expectRevert(BazaarZeroPrice.selector);
        bazaar.bazaarListLot(potion, 1, SEND, 0);
        vm.expectRevert(abi.encodeWithSelector(BazaarBadAmount.selector, knight, 0));
        bazaar.bazaarListLot(knight, 0, SEND, PRICE);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(BazaarNotHolder.selector, gem, bob));
        bazaar.bazaarListLot(gem, 1, SEND, PRICE);
        admin.adminSetPaused(MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, MODULE));
        bazaar.bazaarListLot(potion, 1, SEND, PRICE);
    }

    /// @dev bazaarList on a stackable id is a lot of one; bazaarListLot of a unique item takes amount 1.
    function test_BothDoorsTakeEveryKind() public {
        vm.startPrank(alice);
        uint256 one = bazaar.bazaarList(gem, SEND, PRICE);
        uint256 hero1 = bazaar.bazaarListLot(knight, 1, ETH, 1 ether);
        vm.stopPrank();
        assertEq(bazaarView.bazaarListing(one).amount, 1);
        assertEq(bazaarView.bazaarEscrowed(gem), 1);
        assertEq(bazaarView.bazaarListing(hero1).amount, 1);
        assertEq(bazaarView.bazaarListingOfToken(knight), hero1, "a unique item keeps its one-listing rule");
        assertBooksBalanced();
    }

    // ------------------------------------------------------------------
    // unique listings stay as they were
    // ------------------------------------------------------------------

    function test_AUniqueListingIsWhatItAlwaysWas() public {
        vm.prank(alice);
        uint256 l = bazaar.bazaarList(knight, SEND, PRICE);
        // its appended amount slot is never written: 0 reads as one unique item
        bytes32 base = bytes32(uint256(keccak256(abi.encode(l, uint256(SLOT) + 2))));
        assertEq(uint256(vm.load(diamond, bytes32(uint256(base) + 7))), 0, "amount 0 in storage");
        assertEq(uint256(vm.load(diamond, bytes32(uint256(base) + 2))), knight, "the struct's own fields where they were");
        assertEq(bazaarView.bazaarListing(l).amount, 1);
        assertEq(bazaarView.bazaarListingOfToken(knight), l);
        assertEq(bazaarView.bazaarEscrowed(knight), 0, "uniques are not counted as lots");
        uint256 b0 = bal(bob, SEND);
        buy(bob, l);
        assertEq(bal(bob, knight), 1);
        assertEq(b0 - bal(bob, SEND), PRICE);
        assertEq(bazaarView.bazaarListingOfToken(knight), 0);
        assertBooksBalanced();
    }

    // ------------------------------------------------------------------
    // finding the stalls
    // ------------------------------------------------------------------

    function test_StallsByKindAndById() public {
        mintTo(carol, potion, 3);
        uint256 a = lot(alice, potion, 2, SEND, PRICE);
        uint256 b = lot(alice, gem, 1, SEND, PRICE);
        vm.prank(alice);
        uint256 c = bazaar.bazaarList(knight, SEND, PRICE);
        uint256 d = lot(carol, potion, 3, ETH, 1 ether);
        uint256 e = lot(alice, hat, 1, SEND, PRICE);

        (BazaarListingView[] memory page, uint256 next) = bazaarView.bazaarOpenListingsOfToken(potion, 0, 10);
        assertEq(page.length, 2);
        assertEq(page[0].id, a);
        assertEq(page[1].id, d);
        assertEq(page[1].seller, carol);
        assertEq(next, 5, "looked at every stall");
        (page,) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_HERO, 0, 10);
        assertEq(page.length, 1);
        assertEq(page[0].id, c);
        (page,) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_TREASURE, 0, 10);
        assertEq(page[0].id, b);
        (page,) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_SEASON, 0, 10);
        assertEq(page.length, 1);
        assertEq(page[0].id, e);
        // a short page says where to go on
        (page, next) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_ITEM, 0, 1);
        assertEq(page.length, 1);
        assertEq(page[0].id, a);
        assertEq(next, 1);
        (page, next) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_ITEM, next, 1);
        assertEq(page[0].id, d);
        assertEq(next, 4);
        (page, next) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_ITEM, next, 1);
        assertEq(page.length, 0);
        assertEq(next, 5);
        (page, next) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_ITEM, 9, 1);
        assertEq(page.length, 0);
        assertEq(next, 5);
        (page,) = bazaarView.bazaarOpenListingsOfKind(LibLedger.KIND_DROP, 0, 10);
        assertEq(page.length, 0);
    }

    // ------------------------------------------------------------------
    // the sweep
    // ------------------------------------------------------------------

    function test_TheSweepTakesOnlyWhatNoLotHolds() public {
        lot(alice, potion, 4, SEND, PRICE);
        vm.prank(alice);
        ledger.transfer(esc(), potion, 3); // a mistaken plain transfer
        vm.expectRevert(abi.encodeWithSelector(BazaarNothingToSweep.selector, gem));
        bazaar.bazaarSweepStranded(gem, carol);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        bazaar.bazaarSweepStranded(potion, alice);
        assertEq(bazaar.bazaarSweepStranded(potion, alice), 3);
        assertEq(bal(esc(), potion), 4, "the lot stays");
        vm.expectRevert(abi.encodeWithSelector(BazaarNothingToSweep.selector, potion));
        bazaar.bazaarSweepStranded(potion, alice);
        assertBooksBalanced();
    }

    /// @dev Whatever the lot and the price, the price splits exactly and the buyer gets the whole lot.
    function testFuzz_LotsSplitExactly(uint256 price, uint8 amount, uint16 feeBps, bool referred) public {
        price = bound(price, 1, 10 * PRICE);
        uint256 n = bound(amount, 1, 10);
        feeBps = uint16(bound(feeBps, 0, 500));
        bazaar.bazaarSetFee(feeBps);
        if (referred) refer(bob, dave);
        uint256 l = lot(alice, potion, n, SEND, price);
        uint256 d0 = bal(dave, SEND);
        uint256 b0 = bal(bob, SEND);
        uint256 cut = buy(bob, l);
        uint256 fee = (price * feeBps) / 10_000;
        assertEq(bal(bob, potion), n);
        assertEq(b0 - bal(bob, SEND), price);
        assertEq(bal(alice, SEND) + (bal(dave, SEND) - d0) + bal(treasury, SEND), price);
        assertEq(bal(alice, SEND), price - fee);
        assertEq(cut, referred ? fee / 5 : 0);
        assertBooksBalanced();
    }

    function refer(address user, address referrer) internal {
        vm.prank(user);
        referral.referralSet(referrer);
    }
}
