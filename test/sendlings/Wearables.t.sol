// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {WardrobeFixture} from "./WardrobeFixture.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {IERC165} from "../../contracts/interfaces/IERC165.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {LibLedger, LedgerInsufficientBalance} from "../../contracts/ledger/LibLedger.sol";
import {RhNotOperator} from "../../contracts/sendrh/libraries/LibRhAccounts.sol";
import {WearablesFacet} from "../../contracts/sendlings/WearablesFacet.sol";
import {WearablesGiftFacet} from "../../contracts/sendlings/WearablesGiftFacet.sol";
import {WearablesViewFacet} from "../../contracts/sendlings/WearablesViewFacet.sol";
import {WearablesAdminFacet} from "../../contracts/sendlings/WearablesAdminFacet.sol";
import {WearablesInit} from "../../contracts/sendlings/WearablesInit.sol";
import "../../contracts/sendlings/libraries/LibWearables.sol";
import "../../contracts/sendlings/libraries/LibWardrobe.sol";

/// @dev A contract that takes ERC-1155 wearables (or refuses them, or answers the wrong word).
contract Receiver1155 {
    uint8 public mode; // 0 takes, 1 reverts, 2 answers the wrong word
    uint256 public got;

    function setMode(uint8 m) external {
        mode = m;
    }

    function onERC1155Received(address, address, uint256, uint256 value, bytes calldata) external returns (bytes4) {
        if (mode == 1) revert("no thanks");
        got += value;
        return mode == 2 ? bytes4(0xdeadbeef) : this.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata values, bytes calldata) external returns (bytes4) {
        if (mode == 1) revert("no thanks");
        for (uint256 i; i < values.length; ++i) got += values[i];
        return mode == 2 ? bytes4(0xdeadbeef) : this.onERC1155BatchReceived.selector;
    }
}

/// @dev Wearables (contracts/sendlings/WEARABLES.md): every wearable answers ERC-1155 over the ledger's balances; its
///      approvals are its own and move wearables only; gifts reach each Send ID once; and the Vehicle wrap slot (9, the backdrop's before)
///      takes a wrap the holder owns, like any slot.
contract WearablesTest is WardrobeFixture, IWearablesEvents {
    WearablesFacet internal w1155;
    WearablesGiftFacet internal gifts;
    WearablesViewFacet internal wv;
    WearablesAdminFacet internal wa;

    uint256 internal constant WRAP = 10; // a wardrobe type for the Vehicle wrap slot
    uint8 internal constant WRAP_SLOT = 9;
    string internal constant META_URI = "https://sendy.gg/api/rh/meta/wearables/{id}.json";

    function setUp() public {
        setUpWardrobe();
        IDiamond.FacetCut[] memory cuts = new IDiamond.FacetCut[](4);
        bytes4[] memory e = new bytes4[](6);
        (e[0], e[1], e[2], e[3], e[4], e[5]) = (
            WearablesFacet.balanceOfBatch.selector,
            WearablesFacet.isApprovedForAll.selector,
            WearablesFacet.uri.selector,
            WearablesFacet.setApprovalForAll.selector,
            WearablesFacet.safeTransferFrom.selector,
            WearablesFacet.safeBatchTransferFrom.selector
        );
        cuts[0] = IDiamond.FacetCut(address(new WearablesFacet()), ADD, e);
        cuts[1] = IDiamond.FacetCut(address(new WearablesGiftFacet()), ADD, _one(WearablesGiftFacet.wearablesGive.selector));
        bytes4[] memory v = new bytes4[](3);
        (v[0], v[1], v[2]) = (WearablesViewFacet.wearablesIsWearable.selector, WearablesViewFacet.wearablesGifts.selector, WearablesViewFacet.wearablesGiftOf.selector);
        cuts[2] = IDiamond.FacetCut(address(new WearablesViewFacet()), ADD, v);
        bytes4[] memory a = new bytes4[](2);
        (a[0], a[1]) = (WearablesAdminFacet.wearablesAdminSetUri.selector, WearablesAdminFacet.wearablesAdminSetGift.selector);
        cuts[3] = IDiamond.FacetCut(address(new WearablesAdminFacet()), ADD, a);
        cutIn(cuts, address(new WearablesInit()), abi.encodeCall(WearablesInit.initWearables, ()));
        w1155 = WearablesFacet(diamond);
        gifts = WearablesGiftFacet(diamond);
        wv = WearablesViewFacet(diamond);
        wa = WearablesAdminFacet(diamond);
        wadmin.wardrobeAdminAddTypes(_types1(_typeSlots(WRAP, "Sendmas Wrap", uint16(1) << WRAP_SLOT, false, 0, 100_000, [int8(0), 0, 0, 0], false)));
        wa.wearablesAdminSetUri(META_URI);
        wa.wearablesAdminSetGift(1, WRAP, uint64(T0), 0);
    }

    function _give(uint256 account) internal {
        vm.prank(operator);
        gifts.wearablesGive(account, 1);
    }

    // --- ERC-165 and reads ------------------------------------------------------------------------------------------

    function test_InitRunsOnceAndAnswersErc165() public {
        assertTrue(IERC165(diamond).supportsInterface(0xd9b67a26), "ERC-1155");
        assertTrue(IERC165(diamond).supportsInterface(0x0e89341c), "ERC-1155 metadata URI");
        assertTrue(IERC165(diamond).supportsInterface(0x0f632fb3), "and still ERC-6909");
        WearablesInit init = new WearablesInit();
        vm.expectRevert(WearablesAlreadyInitialized.selector);
        cutIn(new IDiamond.FacetCut[](0), address(init), abi.encodeCall(WearablesInit.initWearables, ()));
    }

    function test_BalancesAreTheLedgersOwn() public {
        give(alice, CAP, 3);
        give(bob, SHADES, 1);
        mintTo(alice, seasonPiece(1, 0), 1);
        address[] memory who = new address[](3);
        uint256[] memory ids = new uint256[](3);
        (who[0], who[1], who[2]) = (alice, bob, alice);
        (ids[0], ids[1], ids[2]) = (lid(CAP), lid(SHADES), seasonPiece(1, 0));
        uint256[] memory b = w1155.balanceOfBatch(who, ids);
        assertEq(b[0], 3);
        assertEq(b[1], 1);
        assertEq(b[2], 1);
        assertEq(ledger.balanceOf(alice, lid(CAP)), 3, "balanceOf(address,uint256) is ERC-6909's and ERC-1155's at once");
        vm.expectRevert(abi.encodeWithSelector(WearablesLengthMismatch.selector, 2, 3));
        w1155.balanceOfBatch(new address[](2), ids);
    }

    function test_EveryWearableHasAUriAndNothingElseIsAWearable() public {
        assertEq(w1155.uri(lid(CAP)), META_URI);
        assertEq(w1155.uri(seasonPiece(2, 1)), META_URI, "a Season Hall item is a wearable");
        assertTrue(wv.wearablesIsWearable(lid(WRAP)));
        assertFalse(wv.wearablesIsWearable(lid(99)), "a type that doesn't exist");
        assertFalse(wv.wearablesIsWearable(LibLedger.SEND));
        vm.expectRevert(abi.encodeWithSelector(WearablesNotWearable.selector, LibLedger.SEND));
        w1155.uri(LibLedger.SEND);
        vm.expectEmit(false, false, false, true, diamond);
        emit WearablesUriSet("ipfs://x/{id}.json");
        wa.wearablesAdminSetUri("ipfs://x/{id}.json");
        assertEq(w1155.uri(lid(CAP)), "ipfs://x/{id}.json");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, address(this)));
        wa.wearablesAdminSetUri("");
    }

    // --- transfers and approvals ------------------------------------------------------------------------------------

    function test_TheHolderSendsAWearable() public {
        give(alice, CAP, 2);
        vm.expectEmit(true, true, true, true, diamond);
        emit TransferSingle(alice, alice, bob, lid(CAP), 1);
        vm.prank(alice);
        w1155.safeTransferFrom(alice, bob, lid(CAP), 1, "");
        assertEq(ledger.balanceOf(alice, lid(CAP)), 1);
        assertEq(ledger.balanceOf(bob, lid(CAP)), 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, lid(CAP), 1, 2));
        w1155.safeTransferFrom(alice, bob, lid(CAP), 2, "");
        vm.prank(alice);
        vm.expectRevert(WearablesZeroAddress.selector);
        w1155.safeTransferFrom(alice, address(0), lid(CAP), 1, "");
    }

    function test_AnApprovedOperatorMovesWearablesButNeverSend() public {
        give(alice, CAP, 2);
        deal(alice, 1 ether);
        vm.prank(alice);
        ledger.ledgerDepositEth{value: 1 ether}();
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(WearablesNotApproved.selector, alice, carol));
        w1155.safeTransferFrom(alice, carol, lid(CAP), 1, "");
        vm.expectEmit(true, true, false, true, diamond);
        emit ApprovalForAll(alice, carol, true);
        vm.prank(alice);
        w1155.setApprovalForAll(carol, true);
        assertTrue(w1155.isApprovedForAll(alice, carol));
        assertFalse(ledger.isOperator(alice, carol), "an ERC-1155 approval is never an ERC-6909 operator");
        vm.prank(carol);
        w1155.safeTransferFrom(alice, carol, lid(CAP), 1, "");
        assertEq(ledger.balanceOf(carol, lid(CAP)), 1);
        // the approval reaches wearables only: ETH and SEND never move this way
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(WearablesNotWearable.selector, LibLedger.ETH));
        w1155.safeTransferFrom(alice, carol, LibLedger.ETH, 1, "");
        vm.prank(carol);
        vm.expectRevert();
        ledger.transferFrom(alice, carol, LibLedger.ETH, 1);
        vm.prank(alice);
        w1155.setApprovalForAll(carol, false);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(WearablesNotApproved.selector, alice, carol));
        w1155.safeTransferFrom(alice, carol, lid(CAP), 1, "");
        vm.prank(alice);
        vm.expectRevert(WearablesSelfApproval.selector);
        w1155.setApprovalForAll(alice, true);
    }

    function test_AContractMustTakeIt() public {
        give(alice, CAP, 5);
        Receiver1155 r = new Receiver1155();
        vm.prank(alice);
        w1155.safeTransferFrom(alice, address(r), lid(CAP), 2, "hi");
        assertEq(r.got(), 2);
        r.setMode(1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WearablesRefused.selector, address(r)));
        w1155.safeTransferFrom(alice, address(r), lid(CAP), 1, "");
        r.setMode(2);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WearablesRefused.selector, address(r)));
        w1155.safeTransferFrom(alice, address(r), lid(CAP), 1, "");
        // the diamond itself takes none (it answers no receiver hook)
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WearablesRefused.selector, diamond));
        w1155.safeTransferFrom(alice, diamond, lid(CAP), 1, "");
        assertEq(ledger.balanceOf(alice, lid(CAP)), 3);
    }

    function test_ABatchMovesTogetherOrNotAtAll() public {
        give(alice, CAP, 2);
        give(alice, SHADES, 1);
        uint256[] memory ids = new uint256[](2);
        uint256[] memory vals = new uint256[](2);
        (ids[0], ids[1], vals[0], vals[1]) = (lid(CAP), lid(SHADES), 2, 1);
        Receiver1155 r = new Receiver1155();
        vm.expectEmit(true, true, true, true, diamond);
        emit TransferBatch(alice, alice, address(r), ids, vals);
        vm.prank(alice);
        w1155.safeBatchTransferFrom(alice, address(r), ids, vals, "");
        assertEq(r.got(), 3);
        vals[1] = 5;
        vm.prank(address(r));
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, address(r), lid(SHADES), 1, 5));
        w1155.safeBatchTransferFrom(address(r), bob, ids, vals, "");
        assertEq(ledger.balanceOf(address(r), lid(CAP)), 2, "nothing moved");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WearablesLengthMismatch.selector, 2, 1));
        w1155.safeBatchTransferFrom(alice, bob, ids, new uint256[](1), "");
    }

    function test_AWornPieceNeverMovesThisWay() public {
        give(alice, CAP, 1);
        equip(alice, s1, HEAD, CAP);
        assertEq(ledger.balanceOf(alice, lid(CAP)), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(LedgerInsufficientBalance.selector, alice, lid(CAP), 0, 1));
        w1155.safeTransferFrom(alice, bob, lid(CAP), 1, "");
        assertFalse(w1155.isApprovedForAll(escrow, alice), "nobody can approve the escrow");
    }

    function test_PausedOrAPausedLedgerStopsTransfersNotApprovals() public {
        give(alice, CAP, 1);
        admin.adminSetPaused(LibWearables.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWearables.MODULE));
        w1155.safeTransferFrom(alice, bob, lid(CAP), 1, "");
        vm.prank(alice);
        w1155.setApprovalForAll(bob, true);
        admin.adminSetPaused(LibWearables.MODULE, false);
        admin.adminSetPaused(LibLedger.MODULE, true);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibLedger.MODULE));
        w1155.safeTransferFrom(alice, bob, lid(CAP), 1, "");
    }

    // --- gifts ------------------------------------------------------------------------------------------------------

    function test_AGiftReachesEachSendIdOnce() public {
        vm.expectEmit(true, true, true, true, diamond);
        emit TransferSingle(operator, address(0), alice, lid(WRAP), 1);
        vm.expectEmit(true, true, false, true, diamond);
        emit WearablesGiftGiven(1, aliceId, WRAP, alice);
        _give(aliceId);
        assertEq(ledger.balanceOf(alice, lid(WRAP)), 1);
        assertGt(t.wtPoints(aliceId), 0, "it earns Send Power");
        vm.expectRevert(abi.encodeWithSelector(WearablesAlreadyGiven.selector, 1, aliceId));
        _give(aliceId);
        _give(erinId); // no wallet: its vault
        assertEq(ledger.balanceOf(vaultOf(erinId), lid(WRAP)), 1);
        (WearablesGift memory g, bool got) = wv.wearablesGiftOf(1, aliceId);
        assertEq(g.typeId, WRAP);
        assertEq(g.given, 2);
        assertTrue(got);
        (, got) = wv.wearablesGiftOf(1, bobId);
        assertFalse(got);
        assertEq(wv.wearablesGifts(), 1);
    }

    function test_OnlyTheOperatorGivesWhileTheGiftIsOpen() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, alice));
        gifts.wearablesGive(aliceId, 1);
        vm.prank(diamond);
        vm.expectRevert(abi.encodeWithSelector(RhNotOperator.selector, diamond));
        gifts.wearablesGive(aliceId, 1);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WearablesBadGift.selector, 2));
        gifts.wearablesGive(aliceId, 2);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WearablesNoAccount.selector, 999));
        gifts.wearablesGive(999, 1);
        wa.wearablesAdminSetGift(1, WRAP, uint64(T0 + 1 days), uint64(T0 + 2 days));
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WearablesGiftClosed.selector, 1, uint64(T0 + 1 days), uint64(T0 + 2 days)));
        gifts.wearablesGive(aliceId, 1);
        vm.warp(T0 + 1 days);
        _give(aliceId);
        vm.warp(T0 + 2 days);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(WearablesGiftClosed.selector, 1, uint64(T0 + 1 days), uint64(T0 + 2 days)));
        gifts.wearablesGive(bobId, 1);
    }

    function test_TheOwnersGiftsDesk() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, address(this)));
        wa.wearablesAdminSetGift(2, CAP, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(WearablesBadGift.selector, 3));
        wa.wearablesAdminSetGift(3, CAP, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNoSuchType.selector, 99));
        wa.wearablesAdminSetGift(2, 99, 0, 0);
        vm.expectRevert(abi.encodeWithSelector(WearablesBadGift.selector, 2));
        wa.wearablesAdminSetGift(2, CAP, 10, 10);
        _give(aliceId);
        vm.expectRevert(abi.encodeWithSelector(WearablesBadGift.selector, 1));
        wa.wearablesAdminSetGift(1, CAP, uint64(T0), 0); // a gift someone got keeps its piece
        wa.wearablesAdminSetGift(1, WRAP, uint64(T0), uint64(T0 + 1)); // it may close
    }

    function test_PausedOrAPausedWardrobeStopsGiving() public {
        admin.adminSetPaused(LibWearables.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWearables.MODULE));
        _give(aliceId);
        admin.adminSetPaused(LibWearables.MODULE, false);
        admin.adminSetPaused(LibWardrobe.MODULE, true);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, LibWardrobe.MODULE));
        _give(aliceId);
    }

    // --- the Vehicle wrap slot --------------------------------------------------------------------------------------

    function test_AWrapGoesInTheWrapSlotOnlyAndOnlyFromItsHolder() public {
        _give(aliceId);
        // equipping checks ownership: bob holds no wrap
        give(bob, CAP, 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(WardrobeNotHeld.selector, lid(WRAP)));
        wardrobe.wardrobeEquip(s2, WRAP_SLOT, lid(WRAP));
        // and only the Sendling's holder dresses it
        vm.prank(bob);
        vm.expectRevert();
        wardrobe.wardrobeEquip(s1, WRAP_SLOT, lid(WRAP));
        // a wrap never goes on the body, nor a body piece in the wrap slot
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(WRAP), HEAD));
        wardrobe.wardrobeEquip(s1, HEAD, lid(WRAP));
        give(alice, CAP, 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(WardrobeWrongSlot.selector, lid(CAP), WRAP_SLOT));
        wardrobe.wardrobeEquip(s1, WRAP_SLOT, lid(CAP));
        equip(alice, s1, WRAP_SLOT, WRAP);
        assertEq(wornOf(s1)[WRAP_SLOT], WRAP, "the wrap is worn in slot 9, read with the rest of its look");
        assertEq(ledger.balanceOf(alice, lid(WRAP)), 0);
        assertEq(ledger.balanceOf(escrow, lid(WRAP)), 1, "in the worn escrow like any piece");
        vm.prank(alice);
        wardrobe.wardrobeUnequip(s1, WRAP_SLOT);
        assertEq(ledger.balanceOf(alice, lid(WRAP)), 1, "taken off, it comes back");
        assertEq(wornOf(s1)[WRAP_SLOT], 0);
    }
}
