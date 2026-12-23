// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibWardrobe.sol";

/**
 * @title WardrobeLookFacet
 * @notice Saved looks (contracts/sendlings/WARDROBE.md "Saved looks"), kept per Sendling: a name and a piece per
 *         slot (a wardrobe copy or a Season Hall item, by ledger id). A look is a wish list: saving checks only
 *         that each piece goes in its slot; wearing one keeps what the Sendling already wears of it, puts on what
 *         the holder has, and takes everything else off. Only the Sendling's holder's Send ID uses its looks; they
 *         stay with the Sendling when it changes hands. The first three looks of a Sendling are free; each more is
 *         bought once for the owner's SEND fee, paid to the treasury by the holder's wallet itself
 *         (`wardrobeBuyLookRoom`, never relayed). Saving, wearing, renaming and deleting are relayable. Pause
 *         stops them all.
 */
contract WardrobeLookFacet is Guarded, IWardrobeEvents {
    bytes32 private constant MODULE = LibWardrobe.MODULE;

    /// @notice Saves `items` (a ledger id per slot, 0 = empty; a piece that fills several slots in every one of
    ///         them) as look `name` (1 to 32 bytes) of Sendling `sendlingId`, under its lowest free look id. Refused
    ///         once every look id it has room for is used. Relayable.
    function wardrobeSaveLook(uint256 sendlingId, string calldata name, uint256[16] calldata items)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 lookId)
    {
        LibWardrobe.requireHolder(sendlingId, LibRhAccounts.activeActor());
        LibWardrobe.checkName(name);
        LibWardrobe.Storage storage st = LibWardrobe.s();
        uint256 room = LibWardrobe.FREE_LOOKS + st.lookRoom[sendlingId];
        if (st.lookCount[sendlingId] >= room) revert WardrobeNoLookRoom(sendlingId, room);
        uint64[16] memory packed;
        for (uint256 slot; slot < LibWardrobe.SLOTS; ++slot) {
            uint256 piece = items[slot];
            if (piece == 0) continue;
            uint16 mask = LibWardrobe.maskFor(piece, slot);
            for (uint256 b; b < LibWardrobe.SLOTS; ++b) if (mask & LibWardrobe.bit(b) != 0 && items[b] != piece) revert WardrobeWrongSlot(piece, b);
            packed[slot] = LibWardrobe.pack(piece);
        }
        mapping(uint256 => WardrobeLook) storage mine = st.looks[sendlingId];
        for (lookId = 1; bytes(mine[lookId].name).length != 0; ++lookId) {}
        mine[lookId].items = packed;
        mine[lookId].name = name;
        st.lookCount[sendlingId] += 1;
        emit WardrobeLookSaved(sendlingId, lookId, name, items);
        LibSendPower.earn(msg.sender, LibSendPower.WARDROBE_SAVE_LOOK, LibSendPower.ref2(sendlingId, lookId));
    }

    /// @notice Wears look `lookId` on Sendling `sendlingId`: a slot already wearing the look's piece keeps it,
    ///         every other slot is taken off (back to the holder), then each of the look's pieces goes on when the
    ///         holder has one (its wallets or vault, or a live loan to it; two copies for a pair) and is skipped
    ///         otherwise. Relayable.
    /// @return worn what counts on the Sendling afterwards (wardrobeWornOf)
    function wardrobeWearLook(uint256 sendlingId, uint256 lookId) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256[16] memory worn) {
        uint256 account = LibRhAccounts.activeActor();
        _dress(sendlingId, lookId, account, LibWardrobe.requireHolder(sendlingId, account));
        (worn,) = LibWardrobe.wornOf(sendlingId);
        emit WardrobeLookWorn(sendlingId, lookId, worn);
        uint256[] memory firsts = LibWardrobe.claimFirstSets(sendlingId, 0, account);
        if (LibWardrobe.equipEarns(account)) LibSendPower.earn(msg.sender, LibSendPower.WARDROBE_EQUIP, 0);
        for (uint256 i; i < firsts.length; ++i) {
            LibSendPower.earn(msg.sender, LibSendPower.WARDROBE_SET, LibSendPower.ref2(sendlingId, firsts[i]));
            LibWardrobe.prizeTicket(account);
        }
    }

    /// @dev Off what differs from the look (a piece that fills several slots comes off whole), then on what the
    ///      holder has of the rest (each piece once, at the first slot it fills).
    function _dress(uint256 sendlingId, uint256 lookId, uint256 account, address holder) private {
        LibWardrobe.Storage storage st = LibWardrobe.s();
        uint64[16] memory want = _look(st, sendlingId, lookId).items;
        uint64[16] storage on = st.worn[sendlingId];
        for (uint8 slot; slot < LibWardrobe.SLOTS; ++slot) {
            if (on[slot] != want[slot]) LibWardrobe.takeOff(sendlingId, slot, holder);
        }
        for (uint8 slot; slot < LibWardrobe.SLOTS; ++slot) {
            if (want[slot] == 0 || on[slot] != 0) continue;
            uint16 mask = LibWardrobe.wornMask(want[slot], slot);
            if (LibWardrobe.firstOf(mask) == slot) LibWardrobe.putOn(sendlingId, mask, LibWardrobe.unpack(want[slot]), account);
        }
    }

    /// @notice Renames look `lookId` of Sendling `sendlingId` (1 to 32 bytes). Relayable.
    function wardrobeRenameLook(uint256 sendlingId, uint256 lookId, string calldata name) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibWardrobe.requireHolder(sendlingId, LibRhAccounts.activeActor());
        LibWardrobe.checkName(name);
        _look(LibWardrobe.s(), sendlingId, lookId).name = name;
        emit WardrobeLookRenamed(sendlingId, lookId, name);
    }

    /// @notice Deletes look `lookId` of Sendling `sendlingId`, freeing its id for the next save. Relayable.
    function wardrobeDeleteLook(uint256 sendlingId, uint256 lookId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibWardrobe.requireHolder(sendlingId, LibRhAccounts.activeActor());
        LibWardrobe.Storage storage st = LibWardrobe.s();
        _look(st, sendlingId, lookId);
        delete st.looks[sendlingId][lookId];
        st.lookCount[sendlingId] -= 1;
        emit WardrobeLookDeleted(sendlingId, lookId);
    }

    /// @notice Buys room for one more look of Sendling `sendlingId` (up to 30 in all) for the owner's look fee, at
    ///         most `maxFee` SEND wei, from the calling wallet's ledger SEND to the treasury. The holder's own
    ///         wallet signs it, never the relay.
    /// @return room the looks the Sendling now has room for
    function wardrobeBuyLookRoom(uint256 sendlingId, uint256 maxFee) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 room) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        LibWardrobe.requireHolder(sendlingId, account);
        LibWardrobe.Storage storage st = LibWardrobe.s();
        room = LibWardrobe.FREE_LOOKS + st.lookRoom[sendlingId];
        if (room >= LibWardrobe.MAX_LOOKS) revert WardrobeLookRoomFull(sendlingId, LibWardrobe.MAX_LOOKS);
        uint256 fee = st.lookFee;
        if (fee > maxFee) revert WardrobeFeeAbove(fee, maxFee);
        if (fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, fee);
        st.lookRoom[sendlingId] += 1;
        room += 1;
        emit WardrobeLookRoomBought(sendlingId, room, fee);
    }

    function _look(LibWardrobe.Storage storage st, uint256 sendlingId, uint256 lookId) private view returns (WardrobeLook storage look) {
        look = st.looks[sendlingId][lookId];
        if (bytes(look.name).length == 0) revert WardrobeNoLook(sendlingId, lookId);
    }
}
