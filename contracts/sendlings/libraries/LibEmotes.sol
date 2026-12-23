// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSendling} from "./LibSendling.sol";
import {LibWardrobe} from "./LibWardrobe.sol";

/// @notice No emote type `typeId` (types run 1..types).
error EmotesBadType(uint256 typeId);
/// @notice Send ID `account` holds no copy of emote type `typeId` (in a linked wallet or its vault).
error EmotesNotHeld(uint256 account, uint256 typeId);
/// @notice Emote type `typeId` named in two of the six slots.
error EmotesTwice(uint256 typeId);
/// @notice Send ID `account` has had its starter emotes already.
error EmotesStarterAlreadyClaimed(uint256 account);
/// @notice No Send ID `account`.
error EmotesNoAccount(uint256 account);
/// @notice An emote type's name must be 1 to 32 bytes.
error EmotesBadName();
/// @notice There are 255 emote types at most.
error EmotesFull();

interface IEmotesEvents {
    // ERC-1155 (EIP-1155): every emote minted
    event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value);
    /// @notice Emote type `typeId` exists, called `name`; `starter`: every Send ID's free starter set has a copy.
    event EmotesTypeAdded(uint256 indexed typeId, string name, bool starter);
    /// @notice Emote type `typeId` is in the free starter set (or no longer is).
    event EmotesStarterSet(uint256 indexed typeId, bool starter);
    /// @notice Send ID `account` had its starter set: a copy of each starter type, to `to`.
    event EmotesStarterClaimed(uint256 indexed account, address to);
    /// @notice The game server gave Send ID `account` a copy of emote type `typeId` it earned in the game, to `to`.
    event EmotesGiven(uint256 indexed account, uint256 indexed typeId, address to);
    /// @notice Sendling `sendlingId`'s six emote slots now hold `types` (0: empty), set by its holder's Send ID.
    event EmotesSet(uint256 indexed sendlingId, uint256 indexed account, uint16[6] types);
}

/**
 * @title  LibEmotes
 * @notice Emotes as items (the owner, 2026-12-05: "making the emotes a 1155 that gets 6 slots on the sendling for users
 *         to put on emotes like they put on wearables to sendlings"). An emote type is a fungible ledger item (ERC-1155,
 *         `makeId(KIND_ITEM, EMOTE_BASE | type)`, named at its first mint), and every Sendling has six emote slots,
 *         apart from its sixteen wardrobe slots: its holder's Send ID puts on emotes it holds, as it dresses it.
 *
 *         Putting an emote on moves nothing: a copy is something the player has (a wave, a dance), so one copy plays
 *         on every Sendling its Send ID holds, and nothing is ever left in an escrow (a Sendling sold or sent off takes
 *         no emote with it, and needs no hook). A slot counts while the Sendling's holder holds a copy of what's in it
 *         (`emotesOf` reads 0 for one it no longer does), as a borrowed wardrobe copy past its loan reads 0.
 *
 *         Nobody pays for today's emotes: a Send ID claims the starter set once, free (the six world emotes and Grin,
 *         as everyone has them today), and the game server gives the ones a player earns in the game (the Forge Pass,
 *         its day-7 chest, the shard shop) as it gives wearables' gifts: the operator's own wallet only, each type
 *         once per Send ID. The wardrobe, the Sendling and their slots are untouched.
 */
library LibEmotes {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.emotes")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x4983d1e81c594b927fc5242da559337de7cf879bbd4c08016edd4b9a48ba2b00;
    bytes32 internal constant MODULE = "sendlings.emotes";
    /// @dev The emote range of KIND_ITEM's sub-ids (the wardrobe is 1 << 200, the workshop 2, the realm 3, the Citadel 4).
    uint256 internal constant EMOTE_BASE = 5 << 200;
    uint256 internal constant SLOTS = 6;
    uint256 internal constant MAX_TYPES = 255;

    /// @custom:storage-location erc7201:send.sendlings.emotes
    struct Storage {
        uint256 types; // emote types 1..types
        mapping(uint256 => string) name;
        mapping(uint256 => bool) starter;
        mapping(uint256 => uint256) slots; // sendling id => six 16-bit type ids, slot 0 lowest
        mapping(uint256 => bool) claimed; // account => had its starter set
        mapping(uint256 => uint256) given; // account => a bit per type the operator gave
        uint256 claims;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function idOf(uint256 typeId) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_ITEM, EMOTE_BASE | typeId);
    }

    function requireType(uint256 typeId) internal view {
        if (typeId == 0 || typeId > s().types) revert EmotesBadType(typeId);
    }

    /// @notice How many copies of `typeId` Send ID `account` holds: its linked wallets and its vault.
    function heldBy(uint256 account, uint256 typeId) internal view returns (uint256 n) {
        if (account == 0) return 0;
        uint256 id = idOf(typeId);
        address[] storage ws = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < ws.length; ++i) n += LibLedger.balanceOf(ws[i], id);
        n += LibLedger.balanceOf(LibWardrobe.vaultOf(account), id);
    }

    /// @notice Where a Send ID's new emotes land: its first linked wallet, else its vault.
    function deliveryOf(uint256 account) internal view returns (address) {
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : LibWardrobe.vaultOf(account);
    }

    function mintTo(address to, uint256 typeId) private returns (uint256 id) {
        id = idOf(typeId);
        if (LibLedger.totalSupply(id) == 0) LibLedger.setMeta(id, s().name[typeId], "EMOTE", 0);
        LibLedger.mint(to, id, 1);
        emit IEmotesEvents.TransferSingle(msg.sender, address(0), to, id, 1);
    }

    function addType(string memory name, bool starter) internal returns (uint256 typeId) {
        uint256 len = bytes(name).length;
        if (len == 0 || len > 32) revert EmotesBadName();
        Storage storage st = s();
        if (st.types >= MAX_TYPES) revert EmotesFull();
        typeId = ++st.types;
        st.name[typeId] = name;
        st.starter[typeId] = starter;
        emit IEmotesEvents.EmotesTypeAdded(typeId, name, starter);
    }

    function setStarter(uint256 typeId, bool starter) internal {
        requireType(typeId);
        s().starter[typeId] = starter;
        emit IEmotesEvents.EmotesStarterSet(typeId, starter);
    }

    /// @notice Send ID `account`'s free starter set, once: a copy of each starter type.
    function claimStarter(uint256 account) internal returns (address to, uint256[] memory ids) {
        Storage storage st = s();
        if (st.claimed[account]) revert EmotesStarterAlreadyClaimed(account);
        st.claimed[account] = true;
        ++st.claims;
        to = deliveryOf(account);
        uint256 n;
        for (uint256 t = 1; t <= st.types; ++t) if (st.starter[t]) ++n;
        ids = new uint256[](n);
        n = 0;
        for (uint256 t = 1; t <= st.types; ++t) if (st.starter[t]) ids[n++] = mintTo(to, t);
        emit IEmotesEvents.EmotesStarterClaimed(account, to);
    }

    /// @notice The game server gives Send ID `account` the emote types it earned: a copy of each it was never given
    ///         (one given before is skipped, so the server may ask again safely).
    function give(uint256 account, uint256[] calldata typeIds) internal returns (address to, uint256 gave) {
        if (!LibRhAccounts.exists(account)) revert EmotesNoAccount(account);
        Storage storage st = s();
        to = deliveryOf(account);
        uint256 got = st.given[account];
        for (uint256 i; i < typeIds.length; ++i) {
            uint256 t = typeIds[i];
            requireType(t);
            if ((got >> t) & 1 == 1) continue;
            got |= 1 << t;
            mintTo(to, t);
            ++gave;
            emit IEmotesEvents.EmotesGiven(account, t, to);
        }
        st.given[account] = got;
    }

    /// @notice Sendling `sendlingId`'s six emote slots, set by its holder's Send ID `account`: each a type it holds a
    ///         copy of (0: empty), none twice.
    function setAll(uint256 sendlingId, uint256 account, uint16[6] calldata types) internal {
        LibWardrobe.requireHolder(sendlingId, account);
        uint256 packed;
        for (uint256 i; i < SLOTS; ++i) {
            uint256 t = types[i];
            if (t == 0) continue;
            requireType(t);
            if (heldBy(account, t) == 0) revert EmotesNotHeld(account, t);
            for (uint256 j; j < i; ++j) if (types[j] == t) revert EmotesTwice(t);
            packed |= t << (16 * i);
        }
        s().slots[sendlingId] = packed;
        emit IEmotesEvents.EmotesSet(sendlingId, account, types);
    }

    /// @notice Sendling `sendlingId`'s six emote slots as they count now: one whose emote its holder no longer holds
    ///         reads 0.
    function slotsOf(uint256 sendlingId) internal view returns (uint16[6] memory out) {
        uint256 packed = s().slots[sendlingId];
        if (packed == 0) return out;
        uint256 account = LibSendling.holderAccountOf(sendlingId);
        for (uint256 i; i < SLOTS; ++i) {
            uint256 t = (packed >> (16 * i)) & 0xffff;
            if (t != 0 && heldBy(account, t) != 0) out[i] = uint16(t);
        }
    }
}
