// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendDrop} from "./libraries/LibSendDrop.sol";

/**
 * @title DropViewFacet
 * @notice Reads for the launchpad: collections, NFTs, metadata
 *         (`dropTokenURI`, `dropContractURI`, royalties), quotes, allowlist
 *         helpers and per-account lists.
 */
contract DropViewFacet {
    struct DropConfig {
        uint16 platformFeeBps; // for new collections
        uint256 maxSupply;
        uint256 maxMintPriceEth;
        uint256 maxMintPriceSend;
        uint16 maxPlatformFeeBps;
        uint16 maxRoyaltyBps;
        uint256 maxMintPerTx;
    }

    function dropCount() external view returns (uint256) {
        return LibSendDrop.s().collections.length;
    }

    /// @notice Collection `id` (ids run from 0).
    function dropAt(uint256 id) external view returns (LibSendDrop.Collection memory) {
        return LibSendDrop.collection(id);
    }

    /// @notice Ledger id of NFT `serial` (from 1) of collection `id`.
    function dropTokenId(uint256 id, uint256 serial) external pure returns (uint256) {
        return LibSendDrop.tokenId(id, serial);
    }

    /// @notice Collection, serial and holder of a minted drop NFT.
    function dropTokenInfo(uint256 tokenId) external view returns (uint256 id, uint256 serial, address holder) {
        (id, serial) = LibSendDrop.split(tokenId);
        holder = LibLedger.ownerOf(tokenId);
    }

    /// @notice Metadata URI of a minted drop NFT: `revealURI + serial` once
    ///         revealed, else the placeholder, else an on-chain card.
    /// @dev    Ported from the original `DropV2`.tokenURI (:493-501). The on-chain card
    ///         follows the original `TokenURIReader` (base64 JSON with an SVG image)
    ///         and, like it (L-35), interpolates numbers only, never a
    ///         creator-chosen string.
    function dropTokenURI(uint256 tokenId) external view returns (string memory) {
        (uint256 id, uint256 serial) = LibSendDrop.split(tokenId);
        LibSendDrop.Collection storage c = LibSendDrop.s().collections[id];
        if (c.revealed) return string.concat(c.revealURI, LibSendDrop.toString(serial));
        if (bytes(c.placeholderURI).length != 0) return c.placeholderURI;
        return _card(id, serial);
    }

    /// @notice Collection-level metadata URI (ERC-7572 `contractURI`).
    function dropContractURI(uint256 id) external view returns (string memory) {
        return LibSendDrop.collection(id).contractURI;
    }

    /// @notice ERC-2981-style royalty for a sale of `tokenId`: paid to the
    ///         collection's creator.
    function dropRoyaltyInfo(uint256 tokenId, uint256 salePrice) external view returns (address receiver, uint256 amount) {
        (uint256 id,) = LibSendDrop.split(tokenId);
        LibSendDrop.Collection storage c = LibSendDrop.s().collections[id];
        return (c.creator, (salePrice * c.royaltyBps) / LibSendDrop.BPS);
    }

    /// @notice What minting `quantity` of `id` costs now.
    function dropQuote(uint256 id, uint256 quantity) external view returns (uint256) {
        return LibSendDrop.collection(id).mintPrice * quantity;
    }

    /// @notice How much the platform fee and the creator would get from a
    ///         withdrawal now.
    function dropWithdrawPreview(uint256 id) external view returns (uint256 creatorAmount, uint256 platformAmount) {
        LibSendDrop.Collection storage c = LibSendDrop.collection(id);
        platformAmount = (c.proceeds * c.platformFeeBps) / LibSendDrop.BPS;
        creatorAmount = c.proceeds - platformAmount;
    }

    function dropMinterOf(uint256 id, address minter) external view returns (LibSendDrop.Minter memory) {
        return LibSendDrop.s().minters[id][minter];
    }

    /// @notice Every NFT `account` minted (it may have moved on since).
    function dropMintsOf(address account) external view returns (uint256[] memory) {
        return LibSendDrop.s().mintsOf[account];
    }

    /// @notice Collections `account` is the creator of now.
    function dropCollectionsOf(address account) external view returns (uint256[] memory ids) {
        LibSendDrop.Storage storage st = LibSendDrop.s();
        uint256[] storage all = st.collectionsOf[account];
        uint256[] memory buf = new uint256[](all.length);
        uint256 n;
        for (uint256 i; i < all.length; ++i) {
            uint256 id = all[i];
            if (st.collections[id].creator != account) continue;
            bool seen;
            for (uint256 j; j < n; ++j) {
                if (buf[j] == id) seen = true;
            }
            if (!seen) buf[n++] = id;
        }
        ids = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            ids[i] = buf[i];
        }
    }

    /// @notice NFTs of collection `id` that `account` holds, scanning serials
    ///         `[fromSerial, fromSerial + count)`.
    function dropOwnedOf(address account, uint256 id, uint256 fromSerial, uint256 count)
        external
        view
        returns (uint256[] memory tokens)
    {
        LibSendDrop.Collection storage c = LibSendDrop.collection(id);
        if (fromSerial == 0) fromSerial = 1;
        uint256 end = fromSerial + count;
        if (end > c.minted + 1) end = c.minted + 1;
        if (fromSerial >= end) return tokens;
        uint256[] memory buf = new uint256[](end - fromSerial);
        uint256 n;
        for (uint256 serial = fromSerial; serial < end; ++serial) {
            uint256 token = LibSendDrop.tokenId(id, serial);
            if (LibLedger.ownerOf(token) == account) buf[n++] = token;
        }
        tokens = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            tokens[i] = buf[i];
        }
    }

    /// @notice The allowlist leaf for (`id`, `minter`, `allowedAmount`), for
    ///         building a tree: keccak256(keccak256(abi.encode(diamond, id, minter, amount))).
    function dropAllowlistLeaf(uint256 id, address minter, uint256 allowedAmount) external view returns (bytes32) {
        return LibSendDrop.leaf(id, minter, allowedAmount);
    }

    /// @notice True when `proof` admits `minter` for `allowedAmount` in `id`.
    function dropVerifyProof(uint256 id, address minter, uint256 allowedAmount, bytes32[] calldata proof)
        external
        view
        returns (bool)
    {
        return LibSendDrop.verify(proof, LibSendDrop.collection(id).merkleRoot, LibSendDrop.leaf(id, minter, allowedAmount));
    }

    function dropConfig() external view returns (DropConfig memory) {
        return DropConfig({
            platformFeeBps: LibSendDrop.s().platformFeeBps,
            maxSupply: LibSendDrop.MAX_SUPPLY,
            maxMintPriceEth: LibSendDrop.MAX_MINT_PRICE,
            maxMintPriceSend: LibSendDrop.MAX_MINT_PRICE_SEND,
            maxPlatformFeeBps: LibSendDrop.MAX_PLATFORM_FEE_BPS,
            maxRoyaltyBps: LibSendDrop.MAX_ROYALTY_BPS,
            maxMintPerTx: LibSendDrop.MAX_MINT_PER_TX
        });
    }

    /// @notice Unwithdrawn proceeds of every collection, per currency, and
    ///         the escrow holding them.
    function dropEscrow() external view returns (address account, uint256 escrowedEth, uint256 escrowedSend) {
        LibSendDrop.Storage storage st = LibSendDrop.s();
        return (LibSendDrop.escrow(), st.escrowed[LibLedger.ETH], st.escrowed[LibLedger.SEND]);
    }

    function _card(uint256 id, uint256 serial) private pure returns (string memory) {
        string memory idStr = LibSendDrop.toString(id);
        string memory serialStr = LibSendDrop.toString(serial);
        string memory svg = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" style="background:#0a0e1a">',
            '<rect width="400" height="500" fill="#1a1040" rx="20"/>',
            '<rect x="16" y="16" width="368" height="468" rx="12" fill="none" stroke="#d4a017" stroke-width="1.5" opacity="0.4"/>',
            '<text x="200" y="55" text-anchor="middle" fill="#d4a017" font-family="monospace" font-size="18" font-weight="bold">SEND LAUNCHPAD</text>',
            '<text x="200" y="78" text-anchor="middle" fill="#8b5cf6" font-family="monospace" font-size="12">Drop #',
            idStr,
            '</text><text x="200" y="270" text-anchor="middle" fill="#fff" font-family="monospace" font-size="48" font-weight="bold">#',
            serialStr,
            '</text><text x="200" y="415" text-anchor="middle" fill="#d4a017" font-family="monospace" font-size="16">UNREVEALED</text></svg>'
        );
        string memory json = string.concat(
            '{"name":"Drop ',
            idStr,
            " #",
            serialStr,
            '","description":"Send launchpad drop, not revealed yet.","image":"data:image/svg+xml;base64,',
            LibSendDrop.base64(bytes(svg)),
            '","attributes":[{"trait_type":"Collection","display_type":"number","value":',
            idStr,
            '},{"trait_type":"Serial","display_type":"number","value":',
            serialStr,
            "}]}"
        );
        return string.concat("data:application/json;base64,", LibSendDrop.base64(bytes(json)));
    }
}
