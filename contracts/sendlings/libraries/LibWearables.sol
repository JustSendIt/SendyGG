// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {LibWardrobe} from "./LibWardrobe.sol";

error WearablesAlreadyInitialized();
error WearablesNotWearable(uint256 id);
error WearablesNotApproved(address owner, address caller);
error WearablesZeroAddress();
error WearablesLengthMismatch(uint256 ids, uint256 amounts);
error WearablesRefused(address receiver);
error WearablesSelfApproval();
error WearablesUriTooLong(uint256 length);
error WearablesBadGift(uint256 giftId);
error WearablesGiftClosed(uint256 giftId, uint64 start, uint64 end);
error WearablesAlreadyGiven(uint256 giftId, uint256 account);
error WearablesNoAccount(uint256 account);

/// @notice A gift every Send ID gets once (the game server gives it, as the operator, the first time it sees the
///         player back in the world while the gift is open).
struct WearablesGift {
    uint256 typeId; // the wardrobe type given (one copy)
    uint64 start; // given from this UTC second
    uint64 end; // until this one (0: until the owner closes it)
    uint32 given; // Send IDs that got it
}

/// @dev ERC-1155's receiver hooks (EIP-1155).
interface IERC1155Receiver {
    function onERC1155Received(address operator, address from, uint256 id, uint256 value, bytes calldata data) external returns (bytes4);
    function onERC1155BatchReceived(address operator, address from, uint256[] calldata ids, uint256[] calldata values, bytes calldata data)
        external
        returns (bytes4);
}

interface IWearablesEvents {
    // ERC-1155 (EIP-1155)
    event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value);
    event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values);
    event ApprovalForAll(address indexed account, address indexed operator, bool approved);
    event URI(string value, uint256 indexed id);
    // the module's own
    event WearablesUriSet(string uri);
    event WearablesGiftSet(uint256 indexed giftId, uint256 typeId, uint64 start, uint64 end);
    event WearablesGiftGiven(uint256 indexed giftId, uint256 indexed account, uint256 typeId, address to);
}

/**
 * @title LibWearables
 * @notice Wearables (contracts/sendlings/WEARABLES.md): the ERC-1155 face of every wearable in the ledger, and the
 *         gifts every Send ID gets once. A wearable is a wardrobe copy (`LibSendlingIds.isWardrobe`) or a Season Hall
 *         item (ledger kind 9); both already live in the one ERC-6909 ledger, so the same balances answer both
 *         standards and nothing moves to make them ERC-1155 tokens.
 * @dev    ERC-1155 approvals are this module's own (`approved`), never the ledger's ERC-6909 operators: approving a
 *         marketplace for your wearables must never let it move your SEND. An ERC-1155 transfer moves wearables only.
 */
library LibWearables {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.wearables")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x83f78f9f5999c79bd37d7e88632dda5dea4766ca1d0c791ffdad085ba6e37c00;
    /// @dev Pause key (and reentrancy lock) of the module.
    bytes32 internal constant MODULE = "sendlings.wearables";
    /// @dev ERC-165 ids: ERC-1155 and its metadata URI extension.
    bytes4 internal constant ERC1155_ID = 0xd9b67a26;
    bytes4 internal constant ERC1155_METADATA_ID = 0x0e89341c;
    uint256 internal constant MAX_BATCH = 100;
    uint256 internal constant MAX_URI = 256;

    /// @custom:storage-location erc7201:send.sendlings.wearables
    struct Storage {
        bool initialized;
        string uri; // ERC-1155 `uri`: the same for every id, `{id}` the id in 64 hex digits (EIP-1155 "Metadata")
        mapping(address => mapping(address => bool)) approved; // ERC-1155 approvals: owner => operator => approved
        uint256 gifts; // gift ids run from 1
        mapping(uint256 => WearablesGift) gift;
        mapping(uint256 => mapping(uint256 => bool)) got; // gift id => Send ID => given
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice A wardrobe copy of a type that exists, or a Season Hall item.
    function isWearable(uint256 id) internal view returns (bool) {
        if (LibSendlingIds.isWardrobe(id)) return LibWardrobe.exists(LibSendlingIds.wardrobeTypeOf(id));
        return LibLedger.kindOf(id) == LibLedger.KIND_SEASON;
    }

    function requireWearable(uint256 id) internal view {
        if (!isWearable(id)) revert WearablesNotWearable(id);
    }

    /// @notice Where a gift for `account` lands: its first linked wallet, else its vault (as Season Hall's pieces).
    function deliveryOf(uint256 account) internal view returns (address) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : LibWardrobe.vaultOf(account);
    }

    function setUri(string memory uri) internal {
        if (bytes(uri).length > MAX_URI) revert WearablesUriTooLong(bytes(uri).length);
        s().uri = uri;
        emit IWearablesEvents.WearablesUriSet(uri);
    }

    /// @notice Adds gift `giftId` (the next id) or changes one: a wardrobe type that exists, open from `start` until
    ///         `end` (0: no end). A gift's type never changes once someone got it.
    function setGift(uint256 giftId, uint256 typeId, uint64 start, uint64 end) internal {
        Storage storage st = s();
        if (giftId == 0 || giftId > st.gifts + 1 || (end != 0 && end <= start)) revert WearablesBadGift(giftId);
        LibWardrobe.typeOf(typeId); // (an unknown type is refused by the wardrobe)
        WearablesGift storage g = st.gift[giftId];
        if (g.given != 0 && g.typeId != typeId) revert WearablesBadGift(giftId);
        if (giftId > st.gifts) st.gifts = giftId;
        (g.typeId, g.start, g.end) = (typeId, start, end);
        emit IWearablesEvents.WearablesGiftSet(giftId, typeId, start, end);
    }
}
