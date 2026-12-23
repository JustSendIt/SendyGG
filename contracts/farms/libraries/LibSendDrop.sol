// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";

/// @notice `id` is not a collection.
error DropUnknownCollection(uint256 id);
/// @notice `tokenId` is not a minted drop NFT.
error DropUnknownToken(uint256 tokenId);
/// @notice Name and symbol must not be empty.
error DropEmptyName();
/// @notice Max supply must be 1 to 100,000.
error DropBadMaxSupply();
/// @notice The mint price is capped at 100 ETH (1,000,000,000 SEND).
error DropPriceTooHigh();
/// @notice Mint prices are in ETH (id 1) or SEND (id 2).
error DropBadPayToken(uint256 token);
/// @notice Royalties are capped at 10%.
error DropBadRoyalty();
/// @notice Platform fees are capped at 10%.
error DropBadFee();
/// @notice The phase is not one a collection can be set to here.
error DropBadPhase();
/// @notice The allowlist phase needs a merkle root.
error DropNoMerkleRoot();
/// @notice Only the collection's creator may do this.
error DropNotCreator(address caller);
/// @notice Only the pending creator may accept.
error DropNotPendingCreator(address caller);
/// @notice Minting is closed.
error DropMintClosed();
/// @notice The sale was cancelled.
error DropSaleCancelled();
/// @notice Use `dropCancel` to cancel a sale.
error DropUseCancel();
/// @notice Mint 1 to 50 per call.
error DropBadQuantity();
/// @notice The mint would pass max supply.
error DropExceedsMaxSupply();
/// @notice The mint would pass the per-wallet cap.
error DropExceedsWalletLimit();
/// @notice The cost is above the caller's `maxCost`.
error DropCostAboveMax(uint256 cost, uint256 maxCost);
/// @notice The allowlist proof does not match the root.
error DropInvalidProof();
/// @notice The caller's allowlist allocation is used up.
error DropAllowlistExceeded();
/// @notice A paid drop cannot open a free phase once anything is minted.
error DropZeroPricePostMint();
/// @notice Price, root and wallet cap change only while the sale is CLOSED.
error DropNotClosed();
/// @notice The placeholder URI is frozen (or the drop is revealed).
error DropBaseURIFrozen();
/// @notice Freezing or revealing needs a non-empty URI.
error DropEmptyURI();
/// @notice The collection is revealed already.
error DropAlreadyRevealed();
/// @notice Withdraw when the sale is CLOSED or sold out.
error DropWithdrawWhileOpen();
/// @notice There are no proceeds to withdraw.
error DropNothingToWithdraw();
/// @notice A sale can be cancelled only before its first mint and withdrawal.
error DropCancelAfterFirstMint();

/// @notice Events of the drop (launchpad) module.
interface ITgDropEvents {
    event DropCreated(uint256 indexed id, address indexed creator, string name, string symbol, uint256 maxSupply);
    event DropMinted(uint256 indexed id, address indexed minter, uint256 firstSerial, uint256 quantity, uint256 paid);
    event DropPhaseSet(uint256 indexed id, uint8 phase);
    event DropMintPriceSet(uint256 indexed id, uint256 price);
    event DropMerkleRootSet(uint256 indexed id, bytes32 root);
    event DropMaxPerWalletSet(uint256 indexed id, uint256 maxPerWallet);
    event DropPlaceholderSet(uint256 indexed id, string uri);
    event DropPlaceholderFrozen(uint256 indexed id);
    event DropContractURISet(uint256 indexed id, string uri);
    event DropRevealed(uint256 indexed id, string uri);
    event DropWithdrawn(uint256 indexed id, address indexed creator, uint256 creatorAmount, address treasury, uint256 platformAmount);
    event DropCancelled(uint256 indexed id);
    event DropCreatorTransferStarted(uint256 indexed id, address indexed from, address indexed to);
    event DropCreatorTransferred(uint256 indexed id, address indexed from, address indexed to);
    event DropPlatformFeeSet(uint16 feeBps);
}

/**
 * @title LibSendDrop
 * @notice Storage and shared rules of the drop module, the port of the original *         the original `LaunchpadV2` + the original `DropV2`: NFT collections as structs in
 *         one namespace instead of one ERC-721 clone per drop.
 *         Mints are paid in ETH or SEND, chosen per collection.
 * @dev    An NFT is the unique ledger id `makeId(KIND_DROP, collection << 64 | serial)`,
 *         serials running from 1. Sale proceeds are counted per collection
 *         (the original `DropV2` `totalProceeds`, M-7), never read from a balance.
 */
library LibSendDrop {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.farms.drop")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x51e8543bb24d5d51129ef217cafa5cbf29eaf9d1a3d2b0d4a0d58854fae19500;

    bytes32 internal constant MODULE = "farms.drop";

    uint256 internal constant MAX_SUPPLY = 100_000; // the original `LaunchpadV2`
    uint256 internal constant MAX_MINT_PRICE = 100 ether; // :216
    /// @dev Port choice: SEND prices, which the source did not have, are
    ///      capped at 1,000,000,000 SEND.
    uint256 internal constant MAX_MINT_PRICE_SEND = 1_000_000_000 ether;
    uint16 internal constant MAX_PLATFORM_FEE_BPS = 1000; // :85, the original `DropV2`
    uint16 internal constant MAX_ROYALTY_BPS = 1000; // the original `DropV2`
    uint256 internal constant MAX_MINT_PER_TX = 50; // the original `DropV2`
    uint16 internal constant DEFAULT_PLATFORM_FEE_BPS = 500; // DeployLaunchpadV2.s.sol:20
    uint256 internal constant SERIAL_BITS = 64;
    uint256 internal constant BPS = 10_000;

    // Mint phases (the original `DropV2`; DUTCH_AUCTION is not ported).
    uint8 internal constant CLOSED = 0;
    uint8 internal constant ALLOWLIST = 1;
    uint8 internal constant PUBLIC = 2;
    uint8 internal constant CANCELLED = 3;

    /// @notice Everything a creator sets when launching a collection.
    struct Config {
        string name;
        string symbol;
        uint256 maxSupply;
        uint256 payToken; // LibLedger.ETH or LibLedger.SEND
        uint256 mintPrice; // in `payToken`, per NFT
        uint256 maxPerWallet; // 0 = no cap
        uint16 royaltyBps;
        string placeholderURI;
        string contractURI;
        bytes32 merkleRoot;
        uint8 initialPhase; // CLOSED, ALLOWLIST or PUBLIC
    }

    struct Collection {
        address creator; // owner and revenue recipient
        address pendingCreator;
        string name;
        string symbol;
        uint256 maxSupply;
        uint256 minted;
        uint256 payToken; // the currency mints are paid in
        uint256 mintPrice;
        uint256 maxPerWallet;
        uint16 royaltyBps;
        uint16 platformFeeBps; // snapshotted at creation
        uint8 phase;
        bool revealed;
        bool placeholderFrozen;
        bool everWithdrawn;
        bytes32 merkleRoot;
        string placeholderURI;
        string revealURI;
        string contractURI;
        uint256 proceeds; // not yet withdrawn
        uint256 totalProceeds; // lifetime sales
        uint256 paidToCreator;
        uint256 paidToPlatform;
        uint64 createdAt;
    }

    struct Minter {
        uint256 minted;
        uint256 paid;
        uint256 allowlistClaimed;
    }

    /// @custom:storage-location erc7201:send.farms.drop
    struct Storage {
        bool initialized;
        uint16 platformFeeBps; // for new collections
        Collection[] collections;
        mapping(uint256 => mapping(address => Minter)) minters;
        mapping(address => uint256[]) collectionsOf; // every collection an address created or took over
        mapping(address => uint256[]) mintsOf; // every NFT an address minted
        mapping(uint256 => uint256) escrowed; // unwithdrawn proceeds, per currency
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function collection(uint256 id) internal view returns (Collection storage c) {
        Storage storage st = s();
        if (id >= st.collections.length) revert DropUnknownCollection(id);
        c = st.collections[id];
    }

    function creatorOf(uint256 id) internal view returns (Collection storage c) {
        c = collection(id);
        if (msg.sender != c.creator) revert DropNotCreator(msg.sender);
    }

    /// @dev The price cap for a currency (0 for anything that is not one).
    function maxPrice(uint256 token) internal pure returns (uint256) {
        if (token == LibLedger.ETH) return MAX_MINT_PRICE;
        if (token == LibLedger.SEND) return MAX_MINT_PRICE_SEND;
        return 0;
    }

    function tokenId(uint256 id, uint256 serial) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_DROP, (id << SERIAL_BITS) | serial);
    }

    /// @dev (collection, serial) of a drop NFT id; reverts for anything else.
    function split(uint256 token) internal view returns (uint256 id, uint256 serial) {
        if (LibLedger.kindOf(token) != LibLedger.KIND_DROP) revert DropUnknownToken(token);
        uint256 sub = LibLedger.subOf(token);
        id = sub >> SERIAL_BITS;
        serial = sub & ((uint256(1) << SERIAL_BITS) - 1);
        Storage storage st = s();
        if (id >= st.collections.length || serial == 0 || serial > st.collections[id].minted) {
            revert DropUnknownToken(token);
        }
    }

    /// @dev Leaf binding the diamond, the collection, the minter and its
    ///      allocation, double-hashed (the original `DropV2`, NEW-L5).
    function leaf(uint256 id, address minter, uint256 allowedAmount) internal view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(address(this), id, minter, allowedAmount))));
    }

    /// @dev OpenZeppelin MerkleProof.verify (sorted-pair keccak).
    function verify(bytes32[] calldata proof, bytes32 root, bytes32 node) internal pure returns (bool) {
        bytes32 computed = node;
        for (uint256 i; i < proof.length; ++i) {
            bytes32 p = proof[i];
            computed = computed < p ? keccak256(abi.encodePacked(computed, p)) : keccak256(abi.encodePacked(p, computed));
        }
        return computed == root;
    }

    // ------------------------------------------------------------------
    // metadata helpers
    // ------------------------------------------------------------------

    function toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 digits;
        for (uint256 v = value; v != 0; v /= 10) {
            digits++;
        }
        bytes memory buf = new bytes(digits);
        while (value != 0) {
            buf[--digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buf);
    }

    /// @dev RFC 4648 base64 with padding.
    function base64(bytes memory data) internal pure returns (string memory) {
        if (data.length == 0) return "";
        bytes memory table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        bytes memory out = new bytes(4 * ((data.length + 2) / 3));
        uint256 j;
        for (uint256 i; i < data.length; i += 3) {
            uint256 a = uint8(data[i]);
            uint256 b = i + 1 < data.length ? uint8(data[i + 1]) : 0;
            uint256 c = i + 2 < data.length ? uint8(data[i + 2]) : 0;
            uint256 triple = (a << 16) | (b << 8) | c;
            out[j++] = table[(triple >> 18) & 63];
            out[j++] = table[(triple >> 12) & 63];
            out[j++] = i + 1 < data.length ? table[(triple >> 6) & 63] : bytes1("=");
            out[j++] = i + 2 < data.length ? table[triple & 63] : bytes1("=");
        }
        return string(out);
    }
}
