// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {
    LibSendDrop,
    ITgDropEvents,
    DropEmptyName,
    DropBadMaxSupply,
    DropPriceTooHigh,
    DropBadPayToken,
    DropBadRoyalty,
    DropBadPhase,
    DropNoMerkleRoot,
    DropNotPendingCreator,
    DropMintClosed,
    DropSaleCancelled,
    DropBadQuantity,
    DropExceedsMaxSupply,
    DropExceedsWalletLimit,
    DropCostAboveMax,
    DropInvalidProof,
    DropAllowlistExceeded,
    DropWithdrawWhileOpen,
    DropNothingToWithdraw,
    DropCancelAfterFirstMint
} from "./libraries/LibSendDrop.sol";

/**
 * @title DropFacet
 * @notice The NFT launchpad (the original `LaunchpadV2` + the original `DropV2`):
 *         anyone launches a collection, minters buy in an allowlist (merkle)
 *         or a public phase with ledger ETH or SEND, the creator withdraws the
 *         proceeds minus the platform fee, which goes to the treasury.
 * @dev    Collections are structs, not clones. Creator-side settings live in
 *         DropAdminFacet, reads in DropViewFacet. Pausing the module stops
 *         new collections and mints; withdrawals and cancels stay open.
 */
contract DropFacet is Guarded {
    bytes32 private constant MODULE = LibSendDrop.MODULE;

    /// @notice Launches a collection owned by the caller. Its platform fee is
    ///         the launchpad's current fee, fixed for the collection's life.
    /// @dev    Ported from createCollection (the original `LaunchpadV2`)
    ///         and initialize (the original `DropV2`).
    function dropCreate(LibSendDrop.Config calldata cfg) external whenNotPaused(MODULE) returns (uint256 id) {
        if (bytes(cfg.name).length == 0 || bytes(cfg.symbol).length == 0) revert DropEmptyName();
        if (cfg.maxSupply == 0 || cfg.maxSupply > LibSendDrop.MAX_SUPPLY) revert DropBadMaxSupply();
        if (!LibLedger.isCurrency(cfg.payToken)) revert DropBadPayToken(cfg.payToken);
        if (cfg.mintPrice > LibSendDrop.maxPrice(cfg.payToken)) revert DropPriceTooHigh();
        if (cfg.royaltyBps > LibSendDrop.MAX_ROYALTY_BPS) revert DropBadRoyalty();
        if (cfg.initialPhase > LibSendDrop.PUBLIC) revert DropBadPhase();
        if (cfg.initialPhase == LibSendDrop.ALLOWLIST && cfg.merkleRoot == bytes32(0)) revert DropNoMerkleRoot();

        LibSendDrop.Storage storage st = LibSendDrop.s();
        id = st.collections.length;
        LibSendDrop.Collection storage c = st.collections.push();
        c.creator = msg.sender;
        c.name = cfg.name;
        c.symbol = cfg.symbol;
        c.maxSupply = cfg.maxSupply;
        c.payToken = cfg.payToken;
        c.mintPrice = cfg.mintPrice;
        c.maxPerWallet = cfg.maxPerWallet;
        c.royaltyBps = cfg.royaltyBps;
        c.platformFeeBps = st.platformFeeBps;
        c.phase = cfg.initialPhase;
        c.merkleRoot = cfg.merkleRoot;
        c.placeholderURI = cfg.placeholderURI;
        c.contractURI = cfg.contractURI;
        c.createdAt = uint64(block.timestamp);
        st.collectionsOf[msg.sender].push(id);
        emit ITgDropEvents.DropCreated(id, msg.sender, cfg.name, cfg.symbol, cfg.maxSupply);
        if (cfg.initialPhase != LibSendDrop.CLOSED) emit ITgDropEvents.DropPhaseSet(id, cfg.initialPhase);
    }

    /// @notice Mints `quantity` (1–50) NFTs of collection `id` for
    ///         `price × quantity` of the collection's currency (ledger ETH or
    ///         SEND), at most `maxCost`. ETH sent with the call is credited
    ///         first; anything not spent stays in the caller's ledger balance. In the allowlist phase the caller
    ///         proves `allowedAmount` with `proof` against the root.
    /// @return firstSerial Serial of the first NFT minted (serials run from 1).
    /// @dev    Ported from mint (the original `DropV2`), fixed price only.
    function dropMint(uint256 id, uint256 quantity, uint256 allowedAmount, bytes32[] calldata proof, uint256 maxCost)
        external
        payable
        whenNotPaused(MODULE)
        nonReentrant(MODULE)
        returns (uint256 firstSerial)
    {
        LibLedger.wrapValue();
        if (quantity == 0 || quantity > LibSendDrop.MAX_MINT_PER_TX) revert DropBadQuantity();
        LibSendDrop.Collection storage c = LibSendDrop.collection(id);
        if (c.phase == LibSendDrop.CLOSED) revert DropMintClosed();
        if (c.phase == LibSendDrop.CANCELLED) revert DropSaleCancelled();
        if (c.minted + quantity > c.maxSupply) revert DropExceedsMaxSupply();
        LibSendDrop.Minter storage m = LibSendDrop.s().minters[id][msg.sender];
        if (c.maxPerWallet != 0 && m.minted + quantity > c.maxPerWallet) revert DropExceedsWalletLimit();
        uint256 cost = c.mintPrice * quantity;
        if (cost > maxCost) revert DropCostAboveMax(cost, maxCost);
        if (c.phase == LibSendDrop.ALLOWLIST) _claimAllowlist(id, c.merkleRoot, m, quantity, allowedAmount, proof);

        if (cost != 0) LibLedger.move(msg.sender, LibSendDrop.escrow(), c.payToken, cost);
        firstSerial = c.minted + 1;
        c.minted += quantity;
        c.proceeds += cost;
        c.totalProceeds += cost;
        LibSendDrop.s().escrowed[c.payToken] += cost;
        m.minted += quantity;
        m.paid += cost;
        _mintTokens(id, firstSerial, quantity);
        emit ITgDropEvents.DropMinted(id, msg.sender, firstSerial, quantity, cost);
        // a paid mint from someone else's collection (a free one, or your own proceeds, cost nothing): once per drop
        if (cost != 0 && msg.sender != c.creator) LibSendPower.earn(msg.sender, LibSendPower.DROP_MINT, LibSendPower.ref1(id));
    }

    /// @dev C1: the allocation is bound into the leaf, independent of the wallet cap.
    function _claimAllowlist(
        uint256 id,
        bytes32 root,
        LibSendDrop.Minter storage m,
        uint256 quantity,
        uint256 allowedAmount,
        bytes32[] calldata proof
    ) private {
        if (!LibSendDrop.verify(proof, root, LibSendDrop.leaf(id, msg.sender, allowedAmount))) revert DropInvalidProof();
        if (m.allowlistClaimed + quantity > allowedAmount) revert DropAllowlistExceeded();
        m.allowlistClaimed += quantity;
    }

    function _mintTokens(uint256 id, uint256 firstSerial, uint256 quantity) private {
        uint256[] storage mine = LibSendDrop.s().mintsOf[msg.sender];
        for (uint256 i; i < quantity; ++i) {
            uint256 token = LibSendDrop.tokenId(id, firstSerial + i);
            LibLedger.mint(msg.sender, token, 1);
            mine.push(token);
        }
    }

    /// @notice Creator: takes the proceeds since the last withdrawal, minus
    ///         the collection's platform fee, which goes to the treasury.
    ///         Allowed while the sale is CLOSED or sold out.
    /// @dev    Ported from withdraw (the original `DropV2`). The source
    ///         then locked the phase to CLOSED for good (NEW-L1), so unsold
    ///         supply could never be minted; that lock only protected the
    ///         refund path, which already ends at the first mint (DEEP-DROP-05),
    ///         so here the creator may reopen the sale and withdraw again.
    function dropWithdraw(uint256 id) external nonReentrant(MODULE) returns (uint256 creatorAmount, uint256 platformAmount) {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        if (c.phase == LibSendDrop.CANCELLED) revert DropSaleCancelled();
        if (c.phase != LibSendDrop.CLOSED && c.minted < c.maxSupply) revert DropWithdrawWhileOpen();
        uint256 amount = c.proceeds;
        if (amount == 0) revert DropNothingToWithdraw();
        c.proceeds = 0;
        c.everWithdrawn = true;
        LibSendDrop.s().escrowed[c.payToken] -= amount;
        platformAmount = (amount * c.platformFeeBps) / LibSendDrop.BPS;
        creatorAmount = amount - platformAmount;
        c.paidToCreator += creatorAmount;
        c.paidToPlatform += platformAmount;
        address treasury = LibGuard.treasury();
        address esc = LibSendDrop.escrow();
        if (platformAmount != 0) LibLedger.move(esc, treasury, c.payToken, platformAmount);
        if (creatorAmount != 0) LibLedger.move(esc, c.creator, c.payToken, creatorAmount);
        emit ITgDropEvents.DropWithdrawn(id, c.creator, creatorAmount, treasury, platformAmount);
    }

    /// @notice Creator: cancels a sale before its first mint (and before any
    ///         withdrawal). A cancelled collection never mints.
    /// @dev    Ported from cancelSale (the original `DropV2`). With no
    ///         mints there is nothing to refund, so refund() and
    ///         rescueAfterCancellation() are not ported.
    function dropCancel(uint256 id) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        if (c.phase == LibSendDrop.CANCELLED) revert DropSaleCancelled();
        if (c.everWithdrawn || c.minted != 0) revert DropCancelAfterFirstMint();
        c.phase = LibSendDrop.CANCELLED;
        emit ITgDropEvents.DropPhaseSet(id, LibSendDrop.CANCELLED);
        emit ITgDropEvents.DropCancelled(id);
    }

    /// @notice Creator: nominates `to` as the collection's new creator (owner,
    ///         proceeds and royalties). Nothing changes until `to` accepts.
    /// @dev    The source pinned revenue to the original `creator` with no
    ///         setter (the original `DropV2`); here it moves with
    ///         ownership. address(0) cancels a nomination.
    function dropTransferCreator(uint256 id, address to) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        c.pendingCreator = to;
        emit ITgDropEvents.DropCreatorTransferStarted(id, msg.sender, to);
    }

    /// @notice The nominee becomes the collection's creator.
    function dropAcceptCreator(uint256 id) external {
        LibSendDrop.Collection storage c = LibSendDrop.collection(id);
        if (msg.sender != c.pendingCreator) revert DropNotPendingCreator(msg.sender);
        address from = c.creator;
        c.creator = msg.sender;
        c.pendingCreator = address(0);
        LibSendDrop.s().collectionsOf[msg.sender].push(id);
        emit ITgDropEvents.DropCreatorTransferred(id, from, msg.sender);
    }
}
