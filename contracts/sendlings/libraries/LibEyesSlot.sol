// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSendling} from "./LibSendling.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {LibWardrobe, WardrobeLook} from "./LibWardrobe.sol";

error EyesSlotAlreadyMoved();
/// @dev A Season item worn in the face slot where the eyes slot is taken, on a Sendling whose holder is no Send ID's
///      wallet: there is nowhere safe to hand the copy back, so the move stops (the owner takes it off first).
error EyesSlotStuck(uint256 sendlingId, address holder);

interface IEyesSlotEvents {
    /// @notice The Season item (eyewear) Sendling `sendlingId` wore in the face slot is worn in the eyes slot now.
    event EyesSlotWornMoved(uint256 indexed sendlingId, uint256 indexed ledgerId);
    /// @notice The eyes slot was taken, so the Season item Sendling `sendlingId` wore in the face slot came off to `to`.
    event EyesSlotWornReturned(uint256 indexed sendlingId, uint256 indexed ledgerId, address to);
    /// @notice The one-time move is done: worn Season items moved and handed back, saved looks changed.
    event EyesSlotDone(uint256 moved, uint256 returned, uint256 looks);
}

/**
 * @title  LibEyesSlot
 * @notice Eyes and face apart (the owner, 2026-12-02: "make the eyes and face slot not conflict ... and don't let eye
 *         wearables be put in the face slot"). Season Hall's face items are eyewear (shades, goggles, visors, lenses):
 *         since this change a Sendling wears them in its eyes slot, never its face slot (LibWardrobe.maskFor), and the
 *         face slot is for face pieces (masks, beards, paint, mouth pieces). Once, as this module is cut in, a Season
 *         item worn in a face slot moves to that Sendling's eyes slot (or, where the eyes slot is taken, comes off to
 *         its holder), and a saved look's does the same (dropped where its eyes slot holds something: a look holds no
 *         copy). Wardrobe types already keep to their own slot. Nothing is minted or burnt.
 * @dev    Every Sendling serial is read once (a practice world's few).
 */
library LibEyesSlot {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.eyesslot")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x22c282a210c728a7660635d121c94f73486a792803a54403e39b6101865ffb00;

    /// @custom:storage-location erc7201:send.sendlings.eyesslot
    struct Storage {
        bool moved;
        uint32 worn;
        uint32 returned;
        uint32 looks;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The one-time move (EyesSlotInit): Season items in face slots, worn and in saved looks, to the eyes slot.
    function move() internal {
        Storage storage st = s();
        if (st.moved) revert EyesSlotAlreadyMoved();
        st.moved = true;
        LibWardrobe.Storage storage w = LibWardrobe.s();
        uint8 face = LibWardrobe.SLOT_FACE;
        uint8 eyes = LibWardrobe.SLOT_EYES;
        uint256 serials = LibSendling.s().serials;
        for (uint256 serial = 1; serial <= serials; ++serial) {
            uint256 sid = LibSendlingIds.sendlingId(serial);
            uint64 v = w.worn[sid][face];
            if (v & LibWardrobe.SEASON_FLAG != 0) {
                uint256 piece = LibWardrobe.unpack(v);
                if (w.worn[sid][eyes] == 0) {
                    w.worn[sid][eyes] = v;
                    delete w.worn[sid][face];
                    ++st.worn;
                    emit IEyesSlotEvents.EyesSlotWornMoved(sid, piece);
                } else {
                    address holder = LibWardrobe.holderOf(sid);
                    if (LibRhAccounts.accountOf(holder) == 0) revert EyesSlotStuck(sid, holder);
                    LibWardrobe.takeOff(sid, face, holder);
                    ++st.returned;
                    emit IEyesSlotEvents.EyesSlotWornReturned(sid, piece, holder);
                }
            }
            if (w.lookCount[sid] != 0) _moveLooks(w, sid, face, eyes);
        }
        emit IEyesSlotEvents.EyesSlotDone(st.worn, st.returned, st.looks);
    }

    /// @dev Each saved look's Season item in the face slot to its eyes slot, or dropped where that holds something.
    function _moveLooks(LibWardrobe.Storage storage w, uint256 sid, uint8 face, uint8 eyes) private {
        uint256 ids = LibWardrobe.FREE_LOOKS + w.lookRoom[sid];
        if (ids > LibWardrobe.MAX_LOOKS) ids = LibWardrobe.MAX_LOOKS;
        for (uint256 id = 1; id <= ids; ++id) {
            WardrobeLook storage look = w.looks[sid][id];
            uint64 v = look.items[face];
            if (v & LibWardrobe.SEASON_FLAG == 0) continue;
            if (look.items[eyes] == 0) look.items[eyes] = v;
            look.items[face] = 0;
            ++s().looks;
        }
    }
}
