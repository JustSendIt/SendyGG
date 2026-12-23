// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {OffersFacet} from "../../contracts/frontier/OffersFacet.sol";
import {OffersViewFacet} from "../../contracts/frontier/OffersViewFacet.sol";
import {OffersInit} from "../../contracts/frontier/init/OffersInit.sol";
import {ISendlingView} from "../../contracts/sendlings/interfaces/ISendlings.sol";
import "../../contracts/frontier/libraries/LibFrOffers.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";
import {WardrobeHoldingView} from "../../contracts/sendlings/WardrobeViewFacet.sol";

/**
 * @dev S1 (audit of 78d93b3), with the REAL wardrobe and its loans: a Bazaar Offers bid that pins a Sendling's outfit
 *      sees only what travels with it. A borrowed copy shows on the Sendling but never counts in the pin, so a seller
 *      can't dress a Sendling in a friend's loan, sell it to a bid that pinned the outfit, then have the loan pulled
 *      back off the buyer's Sendling. Before the fix the pin hashed every counted piece, the borrowed one included.
 */
contract WardrobeOffersTest is WardrobeFixture {
    /// @dev The stage a bidder looking now is shown (offersPlaceItem's last argument, V19). Read it before a vm.prank: as a
    ///      view call it would take the prank meant for the bid.
    function stageShown(uint256 tokenId) internal view returns (uint8) {
        try ISendlingView(address(offers)).sendlingStageOf(tokenId) returns (uint8 st) {
            return st;
        } catch {
            return 0; // no stage view on this diamond: the facet reads 0 too
        }
    }

    OffersFacet internal offers;
    OffersViewFacet internal oview;
    uint256 internal constant PRICE = 10_000 ether;

    function setUp() public {
        setUpWardrobe();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](2);
        bytes4[] memory o = new bytes4[](2);
        o[0] = OffersFacet.offersPlaceItem.selector;
        o[1] = OffersFacet.offersAccept.selector;
        bytes4[] memory v = new bytes4[](3);
        v[0] = OffersViewFacet.offersOutfitHash.selector;
        v[1] = OffersViewFacet.offersConditionMet.selector;
        v[2] = OffersViewFacet.offersGet.selector;
        cuts[0] = IDiamond.FacetCut(address(new OffersFacet()), IDiamond.FacetCutAction.Add, o);
        cuts[1] = IDiamond.FacetCut(address(new OffersViewFacet()), IDiamond.FacetCutAction.Add, v);
        cutIn(cuts, address(new OffersInit()), abi.encodeCall(OffersInit.initOffers, ()));
        offers = OffersFacet(diamond);
        oview = OffersViewFacet(diamond);
    }

    function test_S1_AnOutfitPinSeesOnlyWhatTravelsNeverABorrowedCopy() public {
        // Alice wears her own pants, and a cap Bob lends her (free, revocable: he can pull it back at any time)
        give(alice, PANTS, 1);
        equip(alice, s1, BODY, PANTS);
        give(bob, CAP, 1);
        vm.prank(bob);
        uint256 loan = lend.wardrobeLend(CAP, 1, aliceId, uint64(block.timestamp + 7 days), true, 0);
        takeFree(aliceId, loan);
        equip(alice, s1, HEAD, CAP);
        assertEq(wornOf(s1)[HEAD], CAP, "the borrowed cap shows");
        assertEq(wview.wardrobeKeptOf(s1)[HEAD], 0, "but it doesn't travel");
        assertEq(wview.wardrobeKeptOf(s1)[BODY], lid(PANTS), "her own pants do");
        (, uint256 borrowedSlots) = wview.wardrobeStateOf(s1);
        assertEq(borrowedSlots, 1);

        // Carol bids, pinning the outfit as it reads now
        (bool readable, bytes32 pin) = oview.offersOutfitHash(s1);
        assertTrue(readable);
        uint256[16] memory kept;
        kept[BODY] = lid(PANTS);
        assertEq(pin, keccak256(abi.encode(kept)), "the pin is the pants alone");
        OffersCondition memory c;
        c.outfitHash = pin;
        giveSend(carol, PRICE);
        uint8 atStage = stageShown(s1);
        vm.prank(carol);
        uint256 id = offers.offersPlaceItem(s1, LibLedger.SEND, PRICE, uint64(block.timestamp + 1 days), c, atStage);
        vm.prank(alice);
        offers.offersAccept(id, s1, LibLedger.SEND, PRICE);
        assertEq(bal(carol, s1), 1, "Carol holds it");

        // Bob pulls his cap back: Carol still has exactly what her pin promised
        vm.prank(bob);
        lend.wardrobeReclaim(loan);
        assertEq(wornOf(s1)[HEAD], 0);
        (, bytes32 after_) = oview.offersOutfitHash(s1);
        assertEq(after_, pin, "nothing she paid for left");
        assertEq(wornOf(s1)[BODY], PANTS);
    }

    /// @dev S11: the Fitting Room, the Slots HUD and My Sendling read one `wardrobeHeldOf` per catalogue type on
    ///      every draw (~600 calls each). `wardrobeHoldingsOf` answers a whole page in one read, only the types the
    ///      Send ID has (owned in any wallet or its vault, or borrowed), and agrees with `wardrobeHeldOf`.
    function test_S11_OneReadListsWhatASendIdHolds() public {
        give(alice, PANTS, 2);
        give(alice2, PANTS, 1);
        give(alice, MASK, 1);
        give(bob, CAP, 3);
        vm.prank(bob);
        uint256 loan = lend.wardrobeLend(CAP, 2, aliceId, uint64(block.timestamp + 7 days), true, 0);
        takeFree(aliceId, loan);
        (WardrobeHoldingView[] memory list, uint256 next) = wview.wardrobeHoldingsOf(aliceId, 0, 500);
        assertEq(next, 0, "the whole catalogue in one page");
        assertEq(list.length, 3);
        assertEq(list[0].typeId, CAP);
        assertEq(list[0].owned, 0);
        assertEq(list[0].borrowed, 2);
        assertEq(list[1].typeId, PANTS);
        assertEq(list[1].owned, 3, "both wallets");
        assertEq(list[2].typeId, MASK);
        for (uint256 i; i < list.length; ++i) {
            (uint256 o, uint256 b) = wview.wardrobeHeldOf(aliceId, list[i].typeId);
            assertEq(o, list[i].owned);
            assertEq(b, list[i].borrowed);
        }
        // paged
        (list, next) = wview.wardrobeHoldingsOf(aliceId, 1, 2);
        assertEq(list.length, 2);
        assertEq(next, 3);
        (list, next) = wview.wardrobeHoldingsOf(aliceId, next, 500);
        assertEq(list.length, 1);
        assertEq(list[0].typeId, MASK);
        assertEq(next, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeBadPage.selector, 501, 500));
        wview.wardrobeHoldingsOf(aliceId, 0, 501);
    }

    /// @dev #19 and #21: the vault's share comes with each row (`inVault`, so the Fitting Room needs no balanceOf per
    ///      type), and the branches S11's test never reached agree with `wardrobeHeldOf`: copies held only in the
    ///      vault, a loan with one copy worn (only the unworn one is borrowed to put on) and a loan past its expiry
    ///      (nothing).
    function test_19_21_HoldingsCountTheVaultWornAndExpiredLoans() public {
        give(vaultOf(aliceId), SHADES, 2); // only in the vault
        give(alice, PANTS, 1);
        give(vaultOf(aliceId), PANTS, 3);
        give(bob, CAP, 2);
        vm.prank(bob);
        uint256 live = lend.wardrobeLend(CAP, 2, aliceId, uint64(block.timestamp + 30 days), true, 0);
        takeFree(aliceId, live);
        equip(alice, s1, HEAD, CAP); // one of the two lent caps worn
        give(carol, MASK, 1);
        vm.prank(carol);
        uint256 short = lend.wardrobeLend(MASK, 1, aliceId, uint64(block.timestamp + 1 days), true, 0);
        takeFree(aliceId, short);
        vm.warp(block.timestamp + 2 days); // the mask's loan has expired
        (WardrobeHoldingView[] memory list,) = wview.wardrobeHoldingsOf(aliceId, 0, 500);
        assertEq(list.length, 3, "the cap, the pants and the shades; the expired mask isn't there");
        for (uint256 i; i < list.length; ++i) {
            (uint256 o, uint256 b) = wview.wardrobeHeldOf(aliceId, list[i].typeId);
            assertEq(o, list[i].owned);
            assertEq(b, list[i].borrowed);
            assertEq(list[i].inVault, ledger.balanceOf(vaultOf(aliceId), LibWardrobe.ledgerId(list[i].typeId)), "the vault's share");
        }
        assertEq(list[0].typeId, CAP);
        assertEq(list[0].borrowed, 1, "one lent copy is worn, one left to put on");
        assertEq(list[1].typeId, PANTS);
        assertEq(list[1].owned, 4);
        assertEq(list[1].inVault, 3);
        assertEq(list[2].typeId, SHADES);
        assertEq(list[2].owned, 2);
        assertEq(list[2].inVault, 2, "held only in the vault");
        (uint256 maskOwned, uint256 maskBorrowed) = wview.wardrobeHeldOf(aliceId, MASK);
        assertEq(maskOwned + maskBorrowed, 0, "an expired loan lends nothing");
    }

    function test_S1_KeptBonusLeavesOutBorrowedCopies() public {
        give(bob, CAP, 1);
        vm.prank(bob);
        uint256 loan = lend.wardrobeLend(CAP, 1, aliceId, uint64(block.timestamp + 7 days), true, 0);
        takeFree(aliceId, loan);
        equip(alice, s1, HEAD, CAP);
        (, uint256 shown) = wview.wardrobeBonusOf(s1);
        (, uint256 kept) = wview.wardrobeKeptBonusOf(s1);
        assertGt(shown, 0, "the cap's Shine shows");
        assertEq(kept, 0, "and never counts for what travels");
    }
}
