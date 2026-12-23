// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSendling} from "./LibSendling.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {LibWardrobe, WardrobeLook, WardrobeWornAt} from "./LibWardrobe.sol";

error WrapSlotAlreadyMoved();
/// @dev A wrap worn where the Vehicle wrap slot is taken, on a Sendling whose holder is no Send ID's wallet: there is
///      nowhere safe to hand the copy back, so the move stops (the owner takes it off first).
error WrapSlotStuck(uint256 sendlingId, address holder);

interface IWrapSlotEvents {
    /// @notice Wardrobe type `typeId`, a wrap that filled slot 10, fills the Vehicle wrap slot (9) now.
    event WrapSlotTypeMoved(uint256 indexed typeId);
    /// @notice The wrap Sendling `sendlingId` wore in slot 10 is worn in slot 9 now (`loanId` 0: its own copy).
    event WrapSlotWornMoved(uint256 indexed sendlingId, uint256 indexed ledgerId, uint256 loanId);
    /// @notice Slot 9 was taken, so the wrap Sendling `sendlingId` wore in slot 10 came off: its own copy to `to`, its
    ///         holder (a borrowed one back to its loan, `to` 0).
    event WrapSlotWornReturned(uint256 indexed sendlingId, uint256 indexed ledgerId, address to);
    /// @notice Wardrobe type `typeId`, a backdrop named "… Backdrop", is named `name` ("… Wrap") now, its ledger name too.
    event WrapSlotTypeRenamed(uint256 indexed typeId, string name);
    /// @notice The one-time move is done: wrap types moved, worn wraps moved and handed back, saved looks changed,
    ///         backdrops renamed.
    event WrapSlotDone(uint256 types, uint256 moved, uint256 returned, uint256 looks, uint256 renamed);
}

/**
 * @title  LibWrapSlot
 * @notice One Vehicle wrap slot (the owner, 2026-12-02: "combine the background slot and vehicle wraps slot on sendlings
 *         and make the backgrounds vehicle wraps instead"). The wardrobe's slot 9, the backdrop's, is the Vehicle wrap
 *         slot now: every piece that filled it (a backdrop) is a wrap where it is, worn or not, with the same ledger id.
 *         The first wraps (2026-12-01) filled slot 10, a spare one: once, as this module is cut in, each type that
 *         fills slot 10 alone fills slot 9 instead, a copy worn in slot 10 moves to slot 9 (or, where slot 9 is taken,
 *         comes off to its holder, a borrowed one back to its loan) and a saved look's slot 10 does the same (dropped
 *         where its slot 9 is taken: a look is a wish list, it holds no copy). A type of the wrap slot named
 *         "… Backdrop" is named "… Wrap", in the ledger too. Nothing is minted or burnt.
 * @dev    The worn copies move before the types: `LibWardrobe.wornMask` reads a type's slots, so a copy still in slot
 *         10 must come off while its type names slot 10. Every Sendling serial is read once (a practice world's few).
 */
library LibWrapSlot {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.wrapslot")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x264646f3bf5208f689282d1b6be4c88997cedb9507ae71978ea1510937e8ad00;
    /// @dev The Vehicle wrap slot (the backdrop's, before) and the spare slot the first wraps filled.
    uint8 internal constant WRAP = 9;
    uint8 internal constant OLD = 10;

    /// @custom:storage-location erc7201:send.sendlings.wrapslot
    struct Storage {
        bool moved;
        uint32 types;
        uint32 worn;
        uint32 returned;
        uint32 looks;
        uint32 renamed;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The one-time move (WrapSlotInit): the slot-10 wraps, their worn copies and saved looks, to slot 9.
    function move() internal {
        Storage storage st = s();
        if (st.moved) revert WrapSlotAlreadyMoved();
        st.moved = true;
        LibWardrobe.Storage storage w = LibWardrobe.s();
        uint256 n = w.typeCount;
        bool[] memory wrap = new bool[](n + 1);
        uint256 types;
        for (uint256 t = 1; t <= n; ++t) {
            if (w.types[t].slots == LibWardrobe.bit(OLD) && !w.types[t].eitherHand) {
                wrap[t] = true;
                ++types;
            }
        }
        if (types != 0) {
            uint256 serials = LibSendling.s().serials;
            for (uint256 serial = 1; serial <= serials; ++serial) {
                uint256 sid = LibSendlingIds.sendlingId(serial);
                uint64 v = w.worn[sid][OLD];
                if (_isWrap(v, wrap, n)) {
                    if (w.worn[sid][WRAP] == 0) _moveWorn(w, sid, v);
                    else _handBack(w, sid, v);
                }
                if (w.lookCount[sid] != 0) _moveLooks(w, sid, wrap, n);
            }
            for (uint256 t = 1; t <= n; ++t) {
                if (!wrap[t]) continue;
                w.types[t].slots = LibWardrobe.bit(WRAP);
                emit IWrapSlotEvents.WrapSlotTypeMoved(t);
            }
        }
        st.types = uint32(types);
        for (uint256 t = 1; t <= n; ++t) if (w.types[t].slots == LibWardrobe.bit(WRAP)) _rename(w, t);
        emit IWrapSlotEvents.WrapSlotDone(types, st.worn, st.returned, st.looks, st.renamed);
    }

    /// @dev "… Backdrop" → "… Wrap", for the type and its ledger id (named at its first mint).
    function _rename(LibWardrobe.Storage storage w, uint256 t) private {
        bytes memory b = bytes(w.types[t].name);
        bytes memory suffix = " Backdrop";
        if (b.length <= suffix.length) return;
        uint256 cut = b.length - suffix.length;
        for (uint256 i; i < suffix.length; ++i) if (b[cut + i] != suffix[i]) return;
        bytes memory head = new bytes(cut);
        for (uint256 i; i < cut; ++i) head[i] = b[i];
        string memory name = string.concat(string(head), " Wrap");
        w.types[t].name = name;
        LibLedger.Meta storage m = LibLedger.s().meta[LibWardrobe.ledgerId(t)];
        if (m.set) m.name = name;
        ++s().renamed;
        emit IWrapSlotEvents.WrapSlotTypeRenamed(t, name);
    }

    function _isWrap(uint64 v, bool[] memory wrap, uint256 n) private pure returns (bool) {
        return v != 0 && v & LibWardrobe.SEASON_FLAG == 0 && v <= n && wrap[v];
    }

    /// @dev Slot 10's copy (its own or a loan's) to slot 9, the loan's record of where it is worn with it.
    function _moveWorn(LibWardrobe.Storage storage w, uint256 sid, uint64 v) private {
        uint64 loanId = w.wornLoan[sid][OLD];
        w.worn[sid][WRAP] = v;
        w.wornLoan[sid][WRAP] = loanId;
        delete w.worn[sid][OLD];
        delete w.wornLoan[sid][OLD];
        if (loanId != 0) {
            WardrobeWornAt[] storage at = w.loanWornAt[loanId];
            for (uint256 i; i < at.length; ++i) {
                if (at[i].sendlingId == sid && at[i].slot == OLD) {
                    at[i].slot = WRAP;
                    break;
                }
            }
        }
        ++s().worn;
        emit IWrapSlotEvents.WrapSlotWornMoved(sid, LibWardrobe.unpack(v), loanId);
    }

    /// @dev Slot 9 is taken: slot 10's copy comes off, its own to the Sendling's holder, a borrowed one to its loan.
    function _handBack(LibWardrobe.Storage storage w, uint256 sid, uint64 v) private {
        address holder = LibWardrobe.holderOf(sid);
        bool own = w.wornLoan[sid][OLD] == 0;
        if (own && LibRhAccounts.accountOf(holder) == 0) revert WrapSlotStuck(sid, holder);
        LibWardrobe.takeOff(sid, OLD, holder);
        ++s().returned;
        emit IWrapSlotEvents.WrapSlotWornReturned(sid, LibWardrobe.unpack(v), own ? holder : address(0));
    }

    /// @dev Each saved look's slot-10 wrap to its slot 9, or dropped where slot 9 holds something.
    function _moveLooks(LibWardrobe.Storage storage w, uint256 sid, bool[] memory wrap, uint256 n) private {
        uint256 ids = LibWardrobe.FREE_LOOKS + w.lookRoom[sid];
        if (ids > LibWardrobe.MAX_LOOKS) ids = LibWardrobe.MAX_LOOKS;
        for (uint256 id = 1; id <= ids; ++id) {
            WardrobeLook storage look = w.looks[sid][id];
            uint64 v = look.items[OLD];
            if (!_isWrap(v, wrap, n)) continue;
            if (look.items[WRAP] == 0) look.items[WRAP] = v;
            look.items[OLD] = 0;
            ++s().looks;
        }
    }
}
