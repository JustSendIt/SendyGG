// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {SeasonsFixture} from "./SeasonsFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {RhNoAccount} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import "../../contracts/seasons/libraries/LibSeasons.sol";
import {SeasonsFacet} from "../../contracts/seasons/SeasonsFacet.sol";
import {SeasonHolding} from "../../contracts/seasons/SeasonsViewFacet.sol";
import {BazaarFacet} from "../../contracts/frontier/BazaarFacet.sol";
import {BazaarViewFacet} from "../../contracts/frontier/BazaarViewFacet.sol";
import {BazaarInit} from "../../contracts/frontier/init/BazaarInit.sol";
import {BazaarListingView} from "../../contracts/frontier/libraries/LibFrBazaar.sol";
import {UriCardFacet} from "../../contracts/farms/UriCardFacet.sol";
import {UriCard} from "../../contracts/farms/libraries/LibSendUriCard.sol";

/// @dev Season items as ledger tokens: where a claim lands (the calling wallet, a relayed claim's first linked
///      wallet, an email account's vault), the vault's withdrawals, wearing what you hold (bought or claimed), a
///      sold item leaving its old owner's look, crowns, the holdings view, the metadata card, and a whole trip
///      through the Bazaar: claim, list for SEND, buy, wear.
contract SeasonsTradeTest is SeasonsFixture {
    uint256 internal constant PRICE = 50_000 ether;

    uint256 internal alice;
    address internal aliceW;
    address internal aliceW2 = makeAddr("alice2");
    uint256 internal bob;
    address internal bobW;
    uint256 internal erin; // an email account: no wallet
    address internal erinW = makeAddr("erinW");

    BazaarFacet internal bazaar;
    BazaarViewFacet internal bazaarView;
    UriCardFacet internal cards;

    function setUp() public {
        setUpSeasons();
        (alice, aliceW) = open("alice");
        t.seasonsTestLink(alice, aliceW2);
        (bob, bobW) = open("bob");
        erin = t.seasonsTestOpenEmail();
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimItem.selector, true);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonEquip.selector, true);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimCrown.selector, true);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonWithdrawItem.selector, true);

        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        cuts[0] = IDiamond.FacetCut(address(new BazaarFacet()), ADD, bazaarSelectors());
        cuts[1] = IDiamond.FacetCut(address(new BazaarViewFacet()), ADD, bazaarViewSelectors());
        cutIn(cuts, address(new BazaarInit()), abi.encodeCall(BazaarInit.initBazaar, ()));
        bytes4[] memory card = new bytes4[](1);
        card[0] = UriCardFacet.uriCardOf.selector;
        cutIn(address(new UriCardFacet()), card, address(0), "");
        bazaar = BazaarFacet(diamond);
        bazaarView = BazaarViewFacet(diamond);
        cards = UriCardFacet(diamond);
    }

    function relay(uint256 account, bytes memory data) internal {
        vm.prank(operator);
        t.seasonsTestRelay(account, data);
    }

    function equip(address wallet, uint8 slot, uint256 id) internal {
        vm.prank(wallet);
        seasons.seasonEquip(slot, id);
    }

    function give(address from, address to, uint256 id, uint256 amount) internal {
        vm.prank(from);
        ledger.transfer(to, lid(id), amount);
    }

    // ------------------------------------------------------------------
    // where a claim lands
    // ------------------------------------------------------------------

    function test_AWalletClaimLandsInTheCallingWallet() public {
        credit(alice, 1_000);
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonItemDelivered(alice, item(1, 1, 0), aliceW2);
        claimItem(aliceW2, item(1, 1, 0)); // the second wallet signs: the item goes there
        claimItem(aliceW, item(1, 1, 1));
        assertEq(bal(aliceW2, lid(item(1, 1, 0))), 1);
        assertEq(bal(aliceW, lid(item(1, 1, 0))), 0);
        assertEq(bal(aliceW, lid(item(1, 1, 1))), 1);
        assertEq(ledger.totalSupply(lid(item(1, 1, 0))), 1, "one token per claim");
        assertTrue(views.seasonOwns(alice, item(1, 1, 0)), "any linked wallet counts");
        // a wallet of no account can't claim at all
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        seasons.seasonClaimItem(item(1, 1, 2));
    }

    function test_ARelayedClaimLandsInTheFirstLinkedWallet() public {
        credit(alice, 1_000);
        relay(alice, abi.encodeCall(SeasonsFacet.seasonClaimItem, (item(1, 1, 0))));
        assertEq(bal(aliceW, lid(item(1, 1, 0))), 1, "the first wallet linked");
        assertEq(bal(aliceW2, lid(item(1, 1, 0))), 0);
        // the first wallet unlinked: the next linked one is first now
        t.seasonsTestUnlink(alice, aliceW);
        relay(alice, abi.encodeCall(SeasonsFacet.seasonClaimItem, (item(1, 1, 1))));
        assertEq(bal(aliceW2, lid(item(1, 1, 1))), 1);
        assertFalse(views.seasonOwns(alice, item(1, 1, 0)), "an unlinked wallet's items are no longer the account's");
        assertTrue(views.seasonClaimed(alice, item(1, 1, 0)), "the claim stands");
    }

    function test_AHoldingCheckReadsAtMostSixBalances() public pure {
        assertEq(SEASON_HOLDERS_MAX, 6, "five linked wallets and the vault");
    }

    function test_AnAccountWithNoWalletGetsItsVault() public {
        address vault = views.seasonVaultOf(erin);
        assertEq(vault, address(uint160(uint256(keccak256(abi.encode("send.season.vault", erin))))));
        assertTrue(vault != views.seasonVaultOf(alice), "one vault per account");
        assertTrue(vault != ledger.ledgerEscrowOf("season"), "apart from the pot's escrow");
        credit(erin, 300);
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonItemDelivered(erin, item(1, 1, 0), vault);
        relay(erin, abi.encodeCall(SeasonsFacet.seasonClaimItem, (item(1, 1, 0))));
        assertEq(bal(vault, lid(item(1, 1, 0))), 1);
        assertTrue(views.seasonOwns(erin, item(1, 1, 0)));
        relay(erin, abi.encodeCall(SeasonsFacet.seasonEquip, (0, item(1, 1, 0))));
        assertEq(views.seasonLoadout(erin).head, item(1, 1, 0), "a vault item is worn like any other");
        SeasonHolding[] memory h = views.seasonHoldingsOf(erin, 1);
        assertEq(h.length, 1);
        assertEq(h[0].itemId, item(1, 1, 0));
        assertEq(h[0].ledgerId, lid(item(1, 1, 0)));
        assertEq(h[0].inVault, 1);
        assertEq(h[0].inWallets, 0);
        assertEq(h[0].wallet, address(0));
        assertTrue(h[0].claimed);
    }

    // ------------------------------------------------------------------
    // the vault's withdrawals
    // ------------------------------------------------------------------

    function test_TheVaultPaysOutOnlyToTheAccountsOwnWallets() public {
        uint256 id = item(1, 1, 0);
        credit(erin, 300);
        relay(erin, abi.encodeCall(SeasonsFacet.seasonClaimItem, (id)));
        address vault = views.seasonVaultOf(erin);
        // no wallet yet: nowhere to send it
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotYourWallet.selector, erinW));
        t.seasonsTestRelay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (id, 1, erinW)));
        t.seasonsTestLink(erin, erinW);
        // never to another account's wallet, or to nobody
        vm.startPrank(operator);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotYourWallet.selector, bobW));
        t.seasonsTestRelay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (id, 1, bobW)));
        vm.expectRevert(abi.encodeWithSelector(SeasonNotYourWallet.selector, address(0)));
        t.seasonsTestRelay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (id, 1, address(0))));
        vm.expectRevert(SeasonZeroAmount.selector);
        t.seasonsTestRelay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (id, 0, erinW)));
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, item(1, 1, 9)));
        t.seasonsTestRelay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (item(1, 1, 9), 1, erinW)));
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, vault, lid(id), 1, 2));
        t.seasonsTestRelay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (id, 2, erinW)));
        vm.stopPrank();
        // another account's actor reaches only its own vault: alice's is empty, and erin's wallet isn't hers
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotYourWallet.selector, erinW));
        seasons.seasonWithdrawItem(id, 1, erinW);
        address aliceVault = views.seasonVaultOf(alice);
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, aliceVault, lid(id), 0, 1));
        seasons.seasonWithdrawItem(id, 1, aliceW);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(RhNoAccount.selector, stranger));
        seasons.seasonWithdrawItem(id, 1, stranger);

        // a gift into the vault comes out too; a pause or a read-only sanction never locks the vault
        credit(bob, 300);
        claimItem(bobW, id);
        give(bobW, vault, id, 1);
        admin.adminSetPaused("season", true);
        t.seasonsTestSetReadOnly(erin, uint64(block.timestamp + 1 days));
        vm.expectEmit(diamond);
        emit ISeasonEvents.SeasonItemWithdrawn(erin, id, erinW, 2);
        relay(erin, abi.encodeCall(SeasonsFacet.seasonWithdrawItem, (id, 2, erinW)));
        assertEq(bal(erinW, lid(id)), 2);
        assertEq(bal(vault, lid(id)), 0);
        assertTrue(views.seasonOwns(erin, id), "in the wallet now");
    }

    function test_TheWalletItselfMayEmptyTheVault() public {
        uint256 id = item(1, 1, 0);
        credit(erin, 300);
        relay(erin, abi.encodeCall(SeasonsFacet.seasonClaimItem, (id)));
        t.seasonsTestLink(erin, erinW);
        vm.prank(erinW);
        seasons.seasonWithdrawItem(id, 1, erinW);
        assertEq(bal(erinW, lid(id)), 1);
    }

    // ------------------------------------------------------------------
    // wearing what you hold
    // ------------------------------------------------------------------

    function test_ANewHolderWearsItAndTheOldOwnersLookLetsGo() public {
        uint256 id = item(1, 1, 0);
        credit(alice, 300);
        claimItem(aliceW, id);
        equip(aliceW, 0, id);
        assertEq(views.seasonLoadout(alice).head, id);
        // bob can't wear what he doesn't hold
        vm.prank(bobW);
        vm.expectRevert(abi.encodeWithSelector(SeasonNotOwned.selector, id));
        seasons.seasonEquip(0, id);
        // alice sends it with the ledger's plain transfer: no rules of the module's
        give(aliceW, bobW, id, 1);
        equip(bobW, 0, id);
        uint256[] memory who = new uint256[](2);
        who[0] = alice;
        who[1] = bob;
        uint256[4][] memory looks = views.seasonLoadouts(who);
        assertEq(looks[0][0], 0, "alice no longer holds it: gone from her look");
        assertEq(looks[1][0], id, "season item ids, not ledger ids");
        assertEq(views.seasonLoadout(alice).head, 0);
        assertFalse(views.seasonOwns(alice, id));
        assertTrue(views.seasonClaimed(alice, id));
        // one claim per account stays: alice can't claim it again, and bob may claim his own
        vm.expectRevert(abi.encodeWithSelector(SeasonAlreadyOwned.selector, id));
        claimItem(aliceW, id);
        credit(bob, 300);
        claimItem(bobW, id);
        assertEq(bal(bobW, lid(id)), 2);
        // her slot still names it: one coming back puts it on again
        give(bobW, aliceW2, id, 1);
        assertEq(views.seasonLoadout(alice).head, id);
        assertEq(views.seasonLoadout(bob).head, id, "bob still holds one");
    }

    function test_ACrownIsMintedWornAndTraded() public {
        credit(alice, 2_000);
        credit(bob, 1_000);
        vm.warp(T0 + 90 days);
        vm.prank(aliceW);
        seasons.seasonClaimCrown(1);
        relay(bob, abi.encodeCall(SeasonsFacet.seasonClaimCrown, (1)));
        uint256 gold = crown(1, SEASON_CROWN_GOLD);
        uint256 silver = crown(1, SEASON_CROWN_SILVER);
        assertEq(bal(aliceW, lid(gold)), 1);
        assertEq(bal(bobW, lid(silver)), 1);
        assertEq(ledger.name(lid(gold)), "Season 1 Gold Crown");
        assertEq(ledger.name(lid(silver)), "Season 1 Silver Crown");
        equip(aliceW, 0, gold);
        assertEq(views.seasonLoadout(alice).crown, SEASON_CROWN_GOLD);
        // the gold crown changes hands: alice's head is bare, bob wears gold
        give(aliceW, bobW, gold, 1);
        assertEq(views.seasonLoadout(alice).head, 0);
        assertEq(views.seasonLoadout(alice).crown, 0, "no crown tier on a bare head");
        equip(bobW, 0, gold);
        assertEq(views.seasonLoadout(bob).crown, SEASON_CROWN_GOLD);
        assertTrue(views.seasonOwns(bob, gold));
        assertFalse(views.seasonClaimed(bob, gold), "bought, not claimed");
    }

    function test_PausingStopsWearingButNotTheLedger() public {
        uint256 id = item(1, 1, 0);
        credit(alice, 300);
        claimItem(aliceW, id);
        admin.adminSetPaused("season", true);
        vm.prank(aliceW);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, bytes32("season")));
        seasons.seasonEquip(0, id);
        give(aliceW, bobW, id, 1); // the ledger's own transfer knows nothing of the module's pause
        assertEq(bal(bobW, lid(id)), 1);
    }

    // ------------------------------------------------------------------
    // holdings, metadata and the card
    // ------------------------------------------------------------------

    function test_HoldingsSayWhereEachItemIs() public {
        credit(alice, 1_000);
        credit(bob, 300);
        claimItem(aliceW2, item(1, 1, 1));
        claimItem(aliceW, item(1, 1, 0));
        claimItem(bobW, item(1, 1, 0));
        give(bobW, aliceW2, item(1, 1, 0), 1); // alice buys bob's: two in two wallets
        give(aliceW2, bobW, item(1, 1, 1), 1); // and sells her own face item
        SeasonHolding[] memory h = views.seasonHoldingsOf(alice, 1);
        assertEq(h.length, 2);
        assertEq(h[0].itemId, item(1, 1, 0));
        assertEq(h[0].inWallets, 2);
        assertEq(h[0].wallet, aliceW, "the first linked wallet holding one");
        assertTrue(h[0].claimed);
        assertEq(h[1].itemId, item(1, 1, 1));
        assertEq(h[1].inWallets, 0, "claimed, then sold");
        assertTrue(h[1].claimed);
        h = views.seasonHoldingsOf(bob, 1);
        assertEq(h.length, 2);
        assertEq(h[1].itemId, item(1, 1, 1));
        assertFalse(h[1].claimed, "bought");
        assertEq(h[1].wallet, bobW);
        (uint256[] memory ids, uint256[] memory amounts) = views.seasonItemsHeldBy(aliceW2, 1);
        assertEq(ids.length, 1);
        assertEq(ids[0], item(1, 1, 0));
        assertEq(amounts[0], 1);
        (ids, amounts) = views.seasonItemsHeldBy(bobW, 1);
        assertEq(ids.length, 1);
        assertEq(ids[0], item(1, 1, 1));
        (ids,) = views.seasonItemsHeldBy(stranger, 1);
        assertEq(ids.length, 0);
        assertEq(views.seasonHoldingsOf(alice, 0).length, 0);
        assertEq(views.seasonHoldingsOf(alice, 2).length, 0);
        vm.expectRevert(abi.encodeWithSelector(SeasonBadItem.selector, item(1, 14, 0)));
        views.seasonLedgerId(item(1, 14, 0));
    }

    function test_TheCardColoursEachItemByRarity() public {
        credit(alice, 20_000);
        claimItem(aliceW, item(1, 1, 3));
        UriCard memory c = cards.uriCardOf(lid(item(1, 1, 3)));
        assertEq(c.accent, "#a7b4c2", "common");
        assertEq(c.kicker, "SEASON 1 WEEK 1");
        assertEq(c.title, "Season 1 Week 1 Trail");
        assertEq(c.rows.length, 7);
        assertEq(c.rows[2].value, "Trail");
        assertEq(c.rows[3].value, "13");
        assertEq(c.rows[4].value, "common");
        assertEq(c.rows[5].value, "1");
        warpWeek(1, 4);
        claimItem(aliceW, item(1, 4, 0));
        assertEq(cards.uriCardOf(lid(item(1, 4, 0))).accent, "#38c172", "uncommon");
        vm.warp(T0 + 90 days);
        vm.prank(aliceW);
        seasons.seasonClaimCrown(1);
        c = cards.uriCardOf(lid(crown(1, SEASON_CROWN_GOLD)));
        assertEq(c.accent, "#ffb340", "legendary");
        assertEq(c.kicker, "SEASON 1 CROWN");
        assertEq(c.title, "Season 1 Gold Crown");
        assertEq(c.rows[1].value, "Crown");
        assertEq(c.rows[3].value, "150");
        // an id never minted has no card, and the ledger still names its kind
        assertEq(ledger.name(lid(item(9, 1, 0))), "Season item");
    }

    // ------------------------------------------------------------------
    // the market: claim, list for SEND, buy, wear
    // ------------------------------------------------------------------

    function test_ClaimSellAtTheBazaarAndTheBuyerWearsIt() public {
        uint256 id = item(1, 1, 0);
        credit(alice, 300);
        claimItem(aliceW, id);
        equip(aliceW, 0, id);
        vm.prank(aliceW);
        uint256 listing = bazaar.bazaarListLot(lid(id), 1, LibLedger.SEND, PRICE);
        BazaarListingView memory v = bazaarView.bazaarListing(listing);
        assertEq(v.kind, 9);
        assertEq(v.amount, 1);
        assertEq(views.seasonLoadout(alice).head, 0, "on a stall, so off her look");
        (BazaarListingView[] memory page,) = bazaarView.bazaarOpenListingsOfKind(9, 0, 10);
        assertEq(page.length, 1);
        assertEq(page[0].id, listing);
        // bob buys with SEND and wears it
        giveSend(bobW, PRICE);
        vm.prank(bobW);
        bazaar.bazaarBuy(listing, PRICE);
        assertEq(bal(bobW, lid(id)), 1);
        assertEq(bal(aliceW, LibLedger.SEND), PRICE - PRICE / 100);
        assertEq(bal(treasury, LibLedger.SEND), PRICE / 100);
        equip(bobW, 0, id);
        uint256[] memory who = new uint256[](2);
        who[0] = alice;
        who[1] = bob;
        uint256[4][] memory looks = views.seasonLoadouts(who);
        assertEq(looks[0][0], 0);
        assertEq(looks[1][0], id);
    }

    // ------------------------------------------------------------------
    // selector lists
    // ------------------------------------------------------------------

    function bazaarSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](7);
        s[0] = BazaarFacet.bazaarList.selector;
        s[1] = BazaarFacet.bazaarCancel.selector;
        s[2] = BazaarFacet.bazaarUpdatePrice.selector;
        s[3] = BazaarFacet.bazaarBuy.selector;
        s[4] = BazaarFacet.bazaarSetFee.selector;
        s[5] = BazaarFacet.bazaarSweepStranded.selector;
        s[6] = BazaarFacet.bazaarListLot.selector;
    }

    function bazaarViewSelectors() internal pure returns (bytes4[] memory s) {
        s = new bytes4[](3);
        s[0] = BazaarViewFacet.bazaarListing.selector;
        s[1] = BazaarViewFacet.bazaarOpenListingsOfKind.selector;
        s[2] = BazaarViewFacet.bazaarOpenCount.selector;
    }
}

/// @dev What every nameplate in the 3D world reads: seasonLoadouts for 64 accounts, each wearing four items. Set
///      up in `setUp`, so the measured read finds its storage cold, as a real eth_call does.
contract SeasonsLoadoutsGasTest is SeasonsFixture {
    uint256 internal constant N = 64;
    uint256[] internal typical; // items in the account's one wallet: two balance reads at most per slot
    uint256[] internal worst; // five wallets, every item in the vault: six reads per slot

    function setUp() public {
        setUpSeasons();
        t.seasonsTestSetRelayable(SeasonsFacet.seasonClaimItem.selector, true);
        t.seasonsTestSetRelayable(SeasonsFacet.seasonEquip.selector, true);
        for (uint256 k; k < N; ++k) {
            (uint256 a, address w) = open(string.concat("t", vm.toString(k)));
            typical.push(a);
            credit(a, 1_200);
            for (uint256 i; i < 4; ++i) claimItem(w, item(1, 1, i));
            for (uint256 i; i < 4; ++i) {
                vm.prank(w);
                seasons.seasonEquip(uint8(i), item(1, 1, i));
            }
            // the worst case: an email account whose items went to its vault, then five wallets linked
            uint256 e = t.seasonsTestOpenEmail();
            worst.push(e);
            credit(e, 1_200);
            vm.startPrank(operator);
            for (uint256 i; i < 4; ++i) t.seasonsTestRelay(e, abi.encodeCall(SeasonsFacet.seasonClaimItem, (item(1, 1, i))));
            for (uint256 i; i < 4; ++i) t.seasonsTestRelay(e, abi.encodeCall(SeasonsFacet.seasonEquip, (uint8(i), item(1, 1, i))));
            vm.stopPrank();
            for (uint256 j; j < 5; ++j) t.seasonsTestLink(e, makeAddr(string.concat("w", vm.toString(k), "-", vm.toString(j))));
        }
    }

    function test_SixtyFourNameplatesInOneRead() public {
        uint256 g = gasleft();
        uint256[4][] memory looks = views.seasonLoadouts(typical);
        uint256 used = g - gasleft();
        emit log_named_uint("seasonLoadouts, 64 accounts wearing 4 items each from their wallet", used);
        assertEq(looks.length, N);
        for (uint256 k; k < N; ++k) {
            for (uint256 i; i < 4; ++i) assertEq(looks[k][i], item(1, 1, i));
        }
        assertLt(used, 2_500_000);

        g = gasleft();
        looks = views.seasonLoadouts(worst);
        used = g - gasleft();
        emit log_named_uint("seasonLoadouts, 64 accounts with 5 wallets each, every item in the vault", used);
        for (uint256 i; i < 4; ++i) assertEq(looks[N - 1][i], item(1, 1, i));
        assertLt(used, 6_500_000);
    }
}
