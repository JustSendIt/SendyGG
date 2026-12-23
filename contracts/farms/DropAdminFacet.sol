// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {
    LibSendDrop,
    ITgDropEvents,
    DropBadFee,
    DropBadPhase,
    DropNoMerkleRoot,
    DropSaleCancelled,
    DropUseCancel,
    DropPriceTooHigh,
    DropZeroPricePostMint,
    DropNotClosed,
    DropBaseURIFrozen,
    DropEmptyURI,
    DropAlreadyRevealed
} from "./libraries/LibSendDrop.sol";

/**
 * @title DropAdminFacet
 * @notice A collection creator's controls (phase, price, allowlist root,
 *         wallet cap, metadata, reveal) and the owner's launchpad fee.
 * @dev    Ported from the original `DropV2` and the original `LaunchpadV2`.
 *         The 24 h timelocks on price, root and Dutch curve are dropped:
 *         those settings still change only while the sale is CLOSED, and
 *         every mint carries a `maxCost`, so a price change cannot be
 *         slipped under a pending mint.
 */
contract DropAdminFacet is Guarded {
    /// @notice Creator: opens or closes the sale. ALLOWLIST needs a root, and
    ///         a paid drop cannot open a free phase once anything is minted.
    /// @dev    Ported from setMintPhase (the original `DropV2`).
    function dropSetPhase(uint256 id, uint8 phase) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        if (c.phase == LibSendDrop.CANCELLED) revert DropSaleCancelled();
        if (phase == LibSendDrop.CANCELLED) revert DropUseCancel();
        if (phase > LibSendDrop.CANCELLED) revert DropBadPhase();
        if (phase == LibSendDrop.ALLOWLIST && c.merkleRoot == bytes32(0)) revert DropNoMerkleRoot();
        if (phase != LibSendDrop.CLOSED && c.mintPrice == 0 && c.minted > 0) revert DropZeroPricePostMint();
        c.phase = phase;
        emit ITgDropEvents.DropPhaseSet(id, phase);
    }

    /// @notice Creator: the fixed mint price (≤ 100 ETH, or ≤ 1e9 SEND), while CLOSED.
    ///         It cannot drop to 0 once anything is minted (H19).
    function dropSetMintPrice(uint256 id, uint256 price) external {
        LibSendDrop.Collection storage c = _closed(id);
        if (price > LibSendDrop.maxPrice(c.payToken)) revert DropPriceTooHigh();
        if (price == 0 && c.minted > 0) revert DropZeroPricePostMint();
        c.mintPrice = price;
        emit ITgDropEvents.DropMintPriceSet(id, price);
    }

    /// @notice Creator: the allowlist merkle root, while CLOSED (R023).
    function dropSetMerkleRoot(uint256 id, bytes32 root) external {
        LibSendDrop.Collection storage c = _closed(id);
        c.merkleRoot = root;
        emit ITgDropEvents.DropMerkleRootSet(id, root);
    }

    /// @notice Creator: the per-wallet cap (0 = none), while CLOSED.
    function dropSetMaxPerWallet(uint256 id, uint256 maxPerWallet) external {
        LibSendDrop.Collection storage c = _closed(id);
        c.maxPerWallet = maxPerWallet;
        emit ITgDropEvents.DropMaxPerWalletSet(id, maxPerWallet);
    }

    /// @notice Creator: the pre-reveal metadata URI, until frozen or revealed.
    function dropSetPlaceholderURI(uint256 id, string calldata uri) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        if (c.placeholderFrozen || c.revealed) revert DropBaseURIFrozen();
        c.placeholderURI = uri;
        emit ITgDropEvents.DropPlaceholderSet(id, uri);
    }

    /// @notice Creator: freezes the placeholder URI for good (DEEP-DROP-06).
    function dropFreezePlaceholder(uint256 id) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        if (bytes(c.placeholderURI).length == 0) revert DropEmptyURI();
        c.placeholderFrozen = true;
        emit ITgDropEvents.DropPlaceholderFrozen(id);
    }

    /// @notice Creator: the collection-level (ERC-7572 style) metadata URI.
    function dropSetContractURI(uint256 id, string calldata uri) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        c.contractURI = uri;
        emit ITgDropEvents.DropContractURISet(id, uri);
    }

    /// @notice Creator: one-shot reveal; token URIs become `uri` + serial.
    function dropReveal(uint256 id, string calldata uri) external {
        LibSendDrop.Collection storage c = LibSendDrop.creatorOf(id);
        if (c.revealed) revert DropAlreadyRevealed();
        if (bytes(uri).length == 0) revert DropEmptyURI();
        c.revealed = true;
        c.revealURI = uri;
        emit ITgDropEvents.DropRevealed(id, uri);
    }

    /// @notice Owner: the platform fee (≤ 10%) for collections launched from
    ///         now on. Existing collections keep the fee they launched with.
    /// @dev    Replaces the 48 h propose/execute pair (the original `LaunchpadV2`);
    ///         the fee never reaches an existing collection, so the delay
    ///         protected no one.
    function dropSetPlatformFee(uint16 feeBps) external onlyOwner {
        if (feeBps > LibSendDrop.MAX_PLATFORM_FEE_BPS) revert DropBadFee();
        LibSendDrop.s().platformFeeBps = feeBps;
        emit ITgDropEvents.DropPlatformFeeSet(feeBps);
    }

    function _closed(uint256 id) private view returns (LibSendDrop.Collection storage c) {
        c = LibSendDrop.creatorOf(id);
        if (c.phase != LibSendDrop.CLOSED) revert DropNotClosed();
    }
}
