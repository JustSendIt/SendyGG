// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {FcBase} from "./FcBase.sol";
import {IDiamond} from "../../contracts/interfaces/IDiamond.sol";
import {LibLedger} from "../../contracts/ledger/LibLedger.sol";
import {NotContractOwner} from "../../contracts/libraries/LibDiamond.sol";
import {ModulePaused} from "../../contracts/libraries/LibGuard.sol";
import {DropFacet} from "../../contracts/farms/DropFacet.sol";
import {DropAdminFacet} from "../../contracts/farms/DropAdminFacet.sol";
import {DropViewFacet} from "../../contracts/farms/DropViewFacet.sol";
import {DropInit, DropAlreadyInitialized} from "../../contracts/farms/init/DropInit.sol";
import {PremiumFacet} from "../../contracts/farms/PremiumFacet.sol";
import {PremiumViewFacet} from "../../contracts/farms/PremiumViewFacet.sol";
import "../../contracts/farms/libraries/LibSendDrop.sol";

contract FcDropTest is FcBase {
    DropFacet internal d;
    DropAdminFacet internal da;
    DropViewFacet internal dv;

    address internal artist = makeAddr("artist");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal treasury = makeAddr("treasury");

    uint256 internal constant ETH = LibLedger.ETH;
    uint256 internal constant SEND = LibLedger.SEND;
    bytes32 internal constant KEY = "farms.drop";

    function setUp() public {
        setUpTc();
        cutDrop();
        d = DropFacet(diamond);
        da = DropAdminFacet(diamond);
        dv = DropViewFacet(diamond);
        admin.adminSetTreasury(treasury);
        giveEth(alice, 10 ether);
        giveEth(bob, 10 ether);
    }

    function _cfg(uint8 phase) internal pure returns (LibSendDrop.Config memory c) {
        c.name = "Sendy Gold";
        c.symbol = "TWLG";
        c.maxSupply = 10;
        c.payToken = LibLedger.ETH;
        c.mintPrice = 0.05 ether;
        c.maxPerWallet = 3;
        c.royaltyBps = 500;
        c.placeholderURI = "ipfs://placeholder";
        c.contractURI = "ipfs://collection";
        c.initialPhase = phase;
    }

    function _create(LibSendDrop.Config memory c) internal returns (uint256 id) {
        vm.prank(artist);
        id = d.dropCreate(c);
    }

    function _mint(address who, uint256 id, uint256 qty) internal returns (uint256 first) {
        vm.prank(who);
        first = d.dropMint(id, qty, 0, new bytes32[](0), type(uint256).max);
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    // ------------------------------------------------------------------
    // create
    // ------------------------------------------------------------------

    function test_CreateCollection() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        assertEq(id, 0);
        LibSendDrop.Collection memory c = dv.dropAt(id);
        assertEq(c.creator, artist);
        assertEq(c.name, "Sendy Gold");
        assertEq(c.maxSupply, 10);
        assertEq(c.mintPrice, 0.05 ether);
        assertEq(c.platformFeeBps, 500, "the launchpad's 5% is snapshotted");
        assertEq(c.phase, LibSendDrop.PUBLIC);
        assertEq(dv.dropCount(), 1);
        assertEq(dv.dropCollectionsOf(artist)[0], 0);
        assertEq(dv.dropContractURI(id), "ipfs://collection");
    }

    function test_CreateValidation() public {
        LibSendDrop.Config memory c = _cfg(LibSendDrop.PUBLIC);
        c.name = "";
        vm.expectRevert(DropEmptyName.selector);
        d.dropCreate(c);
        c = _cfg(LibSendDrop.PUBLIC);
        c.symbol = "";
        vm.expectRevert(DropEmptyName.selector);
        d.dropCreate(c);
        c = _cfg(LibSendDrop.PUBLIC);
        c.maxSupply = 0;
        vm.expectRevert(DropBadMaxSupply.selector);
        d.dropCreate(c);
        c.maxSupply = 100_001;
        vm.expectRevert(DropBadMaxSupply.selector);
        d.dropCreate(c);
        c = _cfg(LibSendDrop.PUBLIC);
        c.mintPrice = 100 ether + 1;
        vm.expectRevert(DropPriceTooHigh.selector);
        d.dropCreate(c);
        c.payToken = SEND;
        c.mintPrice = 1_000_000_000 ether + 1;
        vm.expectRevert(DropPriceTooHigh.selector);
        d.dropCreate(c);
        c.payToken = 3;
        vm.expectRevert(abi.encodeWithSelector(DropBadPayToken.selector, 3));
        d.dropCreate(c);
        c = _cfg(LibSendDrop.PUBLIC);
        c.royaltyBps = 1001;
        vm.expectRevert(DropBadRoyalty.selector);
        d.dropCreate(c);
        c = _cfg(LibSendDrop.CANCELLED);
        vm.expectRevert(DropBadPhase.selector);
        d.dropCreate(c);
        c = _cfg(LibSendDrop.ALLOWLIST);
        vm.expectRevert(DropNoMerkleRoot.selector);
        d.dropCreate(c);
        c = _cfg(LibSendDrop.PUBLIC);
        c.maxSupply = 100_000;
        c.mintPrice = 100 ether;
        c.royaltyBps = 1000;
        d.dropCreate(c); // the bounds are inclusive
    }

    // ------------------------------------------------------------------
    // mint
    // ------------------------------------------------------------------

    function test_PublicMint() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        vm.deal(alice, 1 ether);
        vm.prank(alice);
        uint256 first = d.dropMint{value: 0.2 ether}(id, 2, 0, new bytes32[](0), 0.1 ether);
        assertEq(first, 1);
        uint256 t1 = dv.dropTokenId(id, 1);
        assertEq(t1, LibLedger.makeId(LibLedger.KIND_DROP, 1));
        assertEq(ledger.ledgerOwnerOf(t1), alice);
        assertEq(ledger.ledgerOwnerOf(dv.dropTokenId(id, 2)), alice);
        assertEq(bal(alice, ETH), 10 ether + 0.1 ether, "the unspent 0.1 ETH stays in the ledger");
        LibSendDrop.Collection memory c = dv.dropAt(id);
        assertEq(c.minted, 2);
        assertEq(c.proceeds, 0.1 ether);
        assertEq(bal(LibSendDrop.escrow(), ETH), 0.1 ether);
        assertEq(dv.dropMintsOf(alice).length, 2);
        LibSendDrop.Minter memory m = dv.dropMinterOf(id, alice);
        assertEq(m.minted, 2);
        assertEq(m.paid, 0.1 ether);
        (uint256 cid, uint256 serial, address holder) = dv.dropTokenInfo(dv.dropTokenId(id, 2));
        assertEq(cid, id);
        assertEq(serial, 2);
        assertEq(holder, alice);
        assertEq(_mint(bob, id, 1), 3);
    }

    function test_MintGuards() public {
        uint256 id = _create(_cfg(LibSendDrop.CLOSED));
        vm.startPrank(alice);
        vm.expectRevert(DropBadQuantity.selector);
        d.dropMint(id, 0, 0, new bytes32[](0), 1 ether);
        vm.expectRevert(DropBadQuantity.selector);
        d.dropMint(id, 51, 0, new bytes32[](0), 100 ether);
        vm.expectRevert(DropMintClosed.selector);
        d.dropMint(id, 1, 0, new bytes32[](0), 1 ether);
        vm.stopPrank();
        vm.prank(artist);
        da.dropSetPhase(id, LibSendDrop.PUBLIC);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(DropCostAboveMax.selector, 0.1 ether, 0.1 ether - 1));
        d.dropMint(id, 2, 0, new bytes32[](0), 0.1 ether - 1);
        d.dropMint(id, 3, 0, new bytes32[](0), 1 ether);
        vm.expectRevert(DropExceedsWalletLimit.selector);
        d.dropMint(id, 1, 0, new bytes32[](0), 1 ether);
        vm.stopPrank();
        for (uint256 i; i < 2; ++i) {
            address who = address(uint160(0x3000 + i));
            giveEth(who, 1 ether);
            _mint(who, id, 3);
        }
        vm.prank(bob);
        vm.expectRevert(DropExceedsMaxSupply.selector);
        d.dropMint(id, 2, 0, new bytes32[](0), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(DropUnknownCollection.selector, 9));
        d.dropMint(9, 1, 0, new bytes32[](0), 1 ether);
    }

    function test_AllowlistMint() public {
        bytes32 leafA = dv.dropAllowlistLeaf(0, alice, 2);
        bytes32 leafB = dv.dropAllowlistLeaf(0, bob, 1);
        LibSendDrop.Config memory c = _cfg(LibSendDrop.ALLOWLIST);
        c.merkleRoot = _pair(leafA, leafB);
        c.maxPerWallet = 0;
        uint256 id = _create(c);
        bytes32[] memory proofA = new bytes32[](1);
        proofA[0] = leafB;
        bytes32[] memory proofB = new bytes32[](1);
        proofB[0] = leafA;
        assertTrue(dv.dropVerifyProof(id, alice, 2, proofA));
        assertFalse(dv.dropVerifyProof(id, alice, 3, proofA));

        vm.startPrank(alice);
        vm.expectRevert(DropInvalidProof.selector);
        d.dropMint(id, 1, 3, proofA, 1 ether); // claims a bigger allocation
        d.dropMint(id, 1, 2, proofA, 1 ether);
        d.dropMint(id, 1, 2, proofA, 1 ether);
        vm.expectRevert(DropAllowlistExceeded.selector);
        d.dropMint(id, 1, 2, proofA, 1 ether);
        vm.stopPrank();
        vm.prank(bob);
        vm.expectRevert(DropAllowlistExceeded.selector);
        d.dropMint(id, 2, 1, proofB, 1 ether);
        vm.prank(bob);
        d.dropMint(id, 1, 1, proofB, 1 ether);
        assertEq(dv.dropMinterOf(id, alice).allowlistClaimed, 2);
        // the proof is bound to this collection
        vm.prank(artist);
        uint256 other = d.dropCreate(c);
        vm.prank(alice);
        vm.expectRevert(DropInvalidProof.selector);
        d.dropMint(other, 1, 2, proofA, 1 ether);
    }

    function test_SendPricedDrop() public {
        LibSendDrop.Config memory c = _cfg(LibSendDrop.PUBLIC);
        c.payToken = SEND;
        c.mintPrice = 2_000 ether;
        uint256 id = _create(c);
        giveSend(alice, 10_000 ether);
        _mint(alice, id, 3);
        assertEq(bal(alice, SEND), 4_000 ether);
        vm.prank(artist);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        vm.prank(artist);
        d.dropWithdraw(id);
        assertEq(bal(treasury, SEND), 300 ether);
        assertEq(bal(artist, SEND), 5_700 ether);
        (, uint256 escrowedEth, uint256 escrowedSend) = dv.dropEscrow();
        assertEq(escrowedEth, 0);
        assertEq(escrowedSend, 0);
    }

    // ------------------------------------------------------------------
    // withdraw, cancel, creator
    // ------------------------------------------------------------------

    function test_WithdrawSplitsThePlatformFee() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id, 3);
        _mint(bob, id, 3);
        vm.prank(artist);
        vm.expectRevert(DropWithdrawWhileOpen.selector);
        d.dropWithdraw(id);
        vm.prank(artist);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DropNotCreator.selector, alice));
        d.dropWithdraw(id);
        (uint256 cAmt, uint256 pAmt) = dv.dropWithdrawPreview(id);
        assertEq(pAmt, 0.015 ether);
        vm.prank(artist);
        (uint256 creatorAmount, uint256 platformAmount) = d.dropWithdraw(id);
        assertEq(creatorAmount, 0.285 ether);
        assertEq(platformAmount, 0.015 ether);
        assertEq(cAmt, creatorAmount);
        assertEq(bal(artist, ETH), 0.285 ether);
        assertEq(bal(treasury, ETH), 0.015 ether);
        vm.prank(artist);
        vm.expectRevert(DropNothingToWithdraw.selector);
        d.dropWithdraw(id);
    }

    function test_SoldOutWithdrawsWhilePublic() public {
        LibSendDrop.Config memory c = _cfg(LibSendDrop.PUBLIC);
        c.maxSupply = 3;
        uint256 id = _create(c);
        _mint(alice, id, 3);
        vm.prank(artist);
        d.dropWithdraw(id);
        assertEq(bal(artist, ETH), 0.1425 ether);
    }

    /// @dev Regression, withdraw ended the sale for good: unsold supply could
    ///      never be minted. Now the creator can reopen and withdraw again.
    function test_WithdrawDoesNotEndTheSale() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id, 2);
        vm.startPrank(artist);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        d.dropWithdraw(id);
        da.dropSetPhase(id, LibSendDrop.PUBLIC);
        vm.stopPrank();
        _mint(bob, id, 2);
        vm.startPrank(artist);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        d.dropWithdraw(id);
        vm.stopPrank();
        assertEq(bal(artist, ETH), 0.19 ether);
        assertEq(dv.dropAt(id).paidToPlatform, 0.01 ether);
        assertEq(dv.dropAt(id).totalProceeds, 0.2 ether);
    }

    /// @dev Regression, revenue was pinned to the original creator with no
    ///      setter: now proceeds and royalties follow the creator role.
    function test_CreatorTransferMovesTheRevenue() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id, 2);
        address heir = makeAddr("heir");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DropNotCreator.selector, alice));
        d.dropTransferCreator(id, heir);
        vm.prank(artist);
        d.dropTransferCreator(id, heir);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(DropNotPendingCreator.selector, bob));
        d.dropAcceptCreator(id);
        assertEq(dv.dropAt(id).creator, artist, "nothing changes until accepted");
        vm.prank(heir);
        d.dropAcceptCreator(id);
        assertEq(dv.dropAt(id).creator, heir);
        assertEq(dv.dropCollectionsOf(heir)[0], id);
        assertEq(dv.dropCollectionsOf(artist).length, 0);
        vm.prank(artist);
        vm.expectRevert(abi.encodeWithSelector(DropNotCreator.selector, artist));
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        vm.startPrank(heir);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        d.dropWithdraw(id);
        vm.stopPrank();
        assertEq(bal(heir, ETH), 0.095 ether);
        (address receiver, uint256 royalty) = dv.dropRoyaltyInfo(dv.dropTokenId(id, 1), 1 ether);
        assertEq(receiver, heir);
        assertEq(royalty, 0.05 ether);
    }

    function test_CancelOnlyBeforeTheFirstMint() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DropNotCreator.selector, alice));
        d.dropCancel(id);
        vm.prank(artist);
        d.dropCancel(id);
        assertEq(dv.dropAt(id).phase, LibSendDrop.CANCELLED);
        vm.prank(alice);
        vm.expectRevert(DropSaleCancelled.selector);
        d.dropMint(id, 1, 0, new bytes32[](0), 1 ether);
        vm.startPrank(artist);
        vm.expectRevert(DropSaleCancelled.selector);
        da.dropSetPhase(id, LibSendDrop.PUBLIC);
        vm.expectRevert(DropSaleCancelled.selector);
        d.dropCancel(id);
        vm.expectRevert(DropSaleCancelled.selector);
        d.dropWithdraw(id);
        vm.stopPrank();

        uint256 id2 = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id2, 1);
        vm.prank(artist);
        vm.expectRevert(DropCancelAfterFirstMint.selector);
        d.dropCancel(id2);
    }

    // ------------------------------------------------------------------
    // creator settings
    // ------------------------------------------------------------------

    function test_PhaseRules() public {
        uint256 id = _create(_cfg(LibSendDrop.CLOSED));
        vm.startPrank(artist);
        vm.expectRevert(DropNoMerkleRoot.selector);
        da.dropSetPhase(id, LibSendDrop.ALLOWLIST);
        vm.expectRevert(DropUseCancel.selector);
        da.dropSetPhase(id, LibSendDrop.CANCELLED);
        vm.expectRevert(DropBadPhase.selector);
        da.dropSetPhase(id, 4);
        vm.stopPrank();

        // a free genesis drop mints, but cannot reopen free after mints (H19)
        LibSendDrop.Config memory c = _cfg(LibSendDrop.PUBLIC);
        c.mintPrice = 0;
        uint256 free = _create(c);
        _mint(alice, free, 1);
        vm.startPrank(artist);
        da.dropSetPhase(free, LibSendDrop.CLOSED);
        vm.expectRevert(DropZeroPricePostMint.selector);
        da.dropSetPhase(free, LibSendDrop.PUBLIC);
        vm.expectRevert(DropZeroPricePostMint.selector);
        da.dropSetMintPrice(free, 0);
        da.dropSetMintPrice(free, 0.01 ether);
        da.dropSetPhase(free, LibSendDrop.PUBLIC);
        vm.stopPrank();
    }

    function test_SettersOnlyWhileClosed() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        vm.startPrank(artist);
        vm.expectRevert(DropNotClosed.selector);
        da.dropSetMintPrice(id, 1 ether);
        vm.expectRevert(DropNotClosed.selector);
        da.dropSetMerkleRoot(id, bytes32(uint256(1)));
        vm.expectRevert(DropNotClosed.selector);
        da.dropSetMaxPerWallet(id, 9);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        vm.expectRevert(DropPriceTooHigh.selector);
        da.dropSetMintPrice(id, 100 ether + 1);
        da.dropSetMintPrice(id, 1 ether);
        da.dropSetMerkleRoot(id, bytes32(uint256(1)));
        da.dropSetMaxPerWallet(id, 9);
        da.dropSetPhase(id, LibSendDrop.ALLOWLIST);
        vm.stopPrank();
        LibSendDrop.Collection memory c = dv.dropAt(id);
        assertEq(c.mintPrice, 1 ether);
        assertEq(c.maxPerWallet, 9);
        assertEq(c.merkleRoot, bytes32(uint256(1)));
        assertEq(dv.dropQuote(id, 3), 3 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DropNotCreator.selector, alice));
        da.dropSetContractURI(id, "x");
    }

    function test_MetadataAndReveal() public {
        LibSendDrop.Config memory c = _cfg(LibSendDrop.PUBLIC);
        c.placeholderURI = "";
        uint256 id = _create(c);
        _mint(alice, id, 2);
        uint256 t2 = dv.dropTokenId(id, 2);
        string memory card = dv.dropTokenURI(t2);
        assertEq(_prefix(card, 29), "data:application/json;base64,", "on-chain card without a placeholder");
        uint256 t3 = dv.dropTokenId(id, 3);
        vm.expectRevert(abi.encodeWithSelector(DropUnknownToken.selector, t3));
        dv.dropTokenURI(t3);
        vm.expectRevert(abi.encodeWithSelector(DropUnknownToken.selector, SEND));
        dv.dropTokenURI(SEND);

        vm.startPrank(artist);
        vm.expectRevert(DropEmptyURI.selector);
        da.dropFreezePlaceholder(id);
        da.dropSetPlaceholderURI(id, "ipfs://wait");
        assertEq(dv.dropTokenURI(t2), "ipfs://wait");
        da.dropFreezePlaceholder(id);
        vm.expectRevert(DropBaseURIFrozen.selector);
        da.dropSetPlaceholderURI(id, "ipfs://swap");
        vm.expectRevert(DropEmptyURI.selector);
        da.dropReveal(id, "");
        da.dropReveal(id, "ipfs://art/");
        vm.expectRevert(DropAlreadyRevealed.selector);
        da.dropReveal(id, "ipfs://other/");
        da.dropSetContractURI(id, "ipfs://collection2");
        vm.stopPrank();
        assertEq(dv.dropTokenURI(t2), "ipfs://art/2");
        assertEq(dv.dropContractURI(id), "ipfs://collection2");
    }

    function test_PlatformFeeReachesNewCollectionsOnly() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(NotContractOwner.selector, alice, owner));
        da.dropSetPlatformFee(100);
        vm.expectRevert(DropBadFee.selector);
        da.dropSetPlatformFee(1001);
        da.dropSetPlatformFee(1000);
        uint256 id2 = _create(_cfg(LibSendDrop.PUBLIC));
        assertEq(dv.dropAt(id).platformFeeBps, 500);
        assertEq(dv.dropAt(id2).platformFeeBps, 1000);
        assertEq(dv.dropConfig().platformFeeBps, 1000);
    }

    // ------------------------------------------------------------------
    // pause, init, views, premium pass
    // ------------------------------------------------------------------

    function test_PauseBlocksEntriesOnly() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        uint256 id2 = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id, 1);
        admin.adminSetPaused(KEY, true);
        vm.prank(artist);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        d.dropCreate(_cfg(LibSendDrop.PUBLIC));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ModulePaused.selector, KEY));
        d.dropMint(id, 1, 0, new bytes32[](0), 1 ether);
        vm.startPrank(artist);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        d.dropWithdraw(id);
        d.dropCancel(id2);
        vm.stopPrank();
        assertEq(bal(artist, ETH), 0.0475 ether);
    }

    function test_InitRunsOnce() public {
        DropInit again = new DropInit();
        vm.expectRevert(DropAlreadyInitialized.selector);
        cutter.diamondCut(new IDiamond.FacetCut[](0), address(again), abi.encodeCall(DropInit.initDrop, ()));
        DropViewFacet.DropConfig memory c = dv.dropConfig();
        assertEq(c.platformFeeBps, 500);
        assertEq(c.maxSupply, 100_000);
        assertEq(c.maxMintPriceEth, 100 ether);
        assertEq(c.maxRoyaltyBps, 1000);
        assertEq(c.maxMintPerTx, 50);
    }

    function test_OwnedOfFollowsTransfers() public {
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id, 3);
        uint256 t2 = dv.dropTokenId(id, 2);
        vm.prank(alice);
        ledger.transfer(bob, t2, 1);
        uint256[] memory a = dv.dropOwnedOf(alice, id, 0, 100);
        assertEq(a.length, 2);
        assertEq(a[1], dv.dropTokenId(id, 3));
        assertEq(dv.dropOwnedOf(bob, id, 1, 10)[0], dv.dropTokenId(id, 2));
        assertEq(dv.dropOwnedOf(bob, id, 3, 10).length, 0);
        assertEq(dv.dropMintsOf(alice).length, 3, "mint history keeps moved NFTs");
    }

    /// @dev A drop collection works as the premium module's pass.
    function test_DropCollectionAsPremiumPass() public {
        cutPremium();
        uint256 id = _create(_cfg(LibSendDrop.PUBLIC));
        _mint(alice, id, 1);
        PremiumFacet(diamond).premiumSetPass(LibLedger.makeId(LibLedger.KIND_DROP, id << 64));
        uint256 t1 = dv.dropTokenId(id, 1);
        vm.prank(alice);
        PremiumFacet(diamond).premiumLockPass(t1);
        vm.warp(block.timestamp + 16);
        assertTrue(PremiumViewFacet(diamond).premiumIsActive(alice));
    }

    // ------------------------------------------------------------------
    // fuzz
    // ------------------------------------------------------------------

    /// @dev The platform fee and the creator's share add up to the proceeds,
    ///      and the escrow holds exactly what is unwithdrawn.
    function testFuzz_WithdrawSplit(uint64 price, uint8 qty, uint16 feeBps) public {
        uint256 fee = bound(feeBps, 0, 1000);
        da.dropSetPlatformFee(uint16(fee));
        LibSendDrop.Config memory c = _cfg(LibSendDrop.PUBLIC);
        c.mintPrice = bound(price, 1, 1 ether);
        c.maxSupply = 50;
        c.maxPerWallet = 0;
        uint256 id = _create(c);
        uint256 q = bound(qty, 1, 50);
        giveEth(alice, 50 ether);
        _mint(alice, id, q);
        uint256 proceeds = c.mintPrice * q;
        (, uint256 escrowed,) = dv.dropEscrow();
        assertEq(escrowed, proceeds);
        assertEq(bal(LibSendDrop.escrow(), ETH), proceeds);
        vm.startPrank(artist);
        da.dropSetPhase(id, LibSendDrop.CLOSED);
        (uint256 creatorAmount, uint256 platformAmount) = d.dropWithdraw(id);
        vm.stopPrank();
        assertEq(creatorAmount + platformAmount, proceeds);
        assertEq(platformAmount, (proceeds * fee) / 10_000);
        assertEq(bal(LibSendDrop.escrow(), ETH), 0);
    }

    function _prefix(string memory s, uint256 n) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(n);
        for (uint256 i; i < n; ++i) {
            out[i] = b[i];
        }
        return string(out);
    }
}
