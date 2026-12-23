// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibWardrobe} from "./libraries/LibWardrobe.sol";
import "./libraries/LibPresents.sol";

/**
 * @title PresentsFacet
 * @notice Sendy's Present Hunt (contracts/sendlings/PRESENTS.md): the operator (the game server, which saw the player
 *         walk up to the present) opens a day's present for a Send ID. Never relayable: only the operator's own
 *         wallet may call it, and it moves no SEND.
 *
 *         Pause (key `sendlings.presents`) stops opening; a paused wardrobe stops it too.
 */
contract PresentsFacet is Guarded, IPresentsEvents {
    bytes32 private constant MODULE = LibPresents.MODULE;

    /// @notice Opens day `day`'s present of the hunt running now for Send ID `account`: one copy of wardrobe type
    ///         `typeId` (one of the hunt's pool, the server's pick) to its first linked wallet, else its vault. The
    ///         day must have come and the hunt not ended; each Send ID opens each day's present once.
    function presentsOpen(uint256 account, uint256 day, uint256 typeId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        LibGuard.enforceNotPaused(LibWardrobe.MODULE);
        (LibPresents.Hunt storage h, uint256 hunt) = LibPresents.current();
        if (day == 0 || day > h.dayCount) revert PresentsBadDay(day, h.dayCount);
        uint256 opensAt = uint256(h.start) + (day - 1) * 1 days;
        uint256 endsAt = uint256(h.start) + uint256(h.dayCount) * 1 days;
        if (block.timestamp < opensAt) revert PresentsNotYet(day, opensAt);
        if (block.timestamp >= endsAt) revert PresentsOver(endsAt);
        if (!LibRhAccounts.exists(account)) revert PresentsNoAccount(account);
        uint32 bit = uint32(1 << (day - 1)); // (day ≤ 31)
        uint32 mask = h.openedBy[account];
        if (mask & bit != 0) revert PresentsAlreadyOpened(account, day);
        if (!h.inPool[typeId]) revert PresentsNotInPool(typeId);
        if (mask == 0) ++h.openers;
        h.openedBy[account] = mask | bit;
        h.got[account][day] = typeId;
        ++h.opened;
        address to = LibPresents.deliveryOf(account);
        LibWardrobe.mint(to, typeId, 1, LibWardrobe.MINT_HOOK);
        emit PresentOpened(account, hunt, day, typeId, to);
        LibSendPower.earn(to, LibSendPower.PRESENTS_OPEN, LibSendPower.ref2(hunt, day)); // a vault has no Send ID of its own: it earns nothing
    }
}
