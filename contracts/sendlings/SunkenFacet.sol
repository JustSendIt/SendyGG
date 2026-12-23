// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibWardrobe} from "./libraries/LibWardrobe.sol";
import "./libraries/LibSunken.sol";

/**
 * @title SunkenFacet
 * @notice Sunken Treasure (contracts/sendlings/SUNKEN.md): the operator (the game server, which saw the player swim
 *         down to the chest) opens a chest for a Send ID. Never relayable: only the operator's own wallet may call it,
 *         and it moves no SEND.
 *
 *         Pause (key `sendlings.sunken`) stops opening; a paused wardrobe stops it too.
 */
contract SunkenFacet is Guarded, ISunkenEvents {
    bytes32 private constant MODULE = LibSunken.MODULE;

    /// @notice Opens chest `chest` for Send ID `account`: one copy of wardrobe type `typeId` (one of the treasure's
    ///         pool, the server's pick) to its first linked wallet, else its vault. Each Send ID opens each chest once.
    function sunkenOpen(uint256 account, uint256 chest, uint256 typeId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        LibGuard.enforceNotPaused(LibWardrobe.MODULE);
        LibSunken.Storage storage st = LibSunken.s();
        if (chest >= st.chests) revert SunkenBadChest(chest, st.chests);
        if (!LibRhAccounts.exists(account)) revert SunkenNoAccount(account);
        uint64 bit = uint64(1 << chest); // (chest < chests ≤ 64)
        uint64 mask = st.foundBy[account];
        if (mask & bit != 0) revert SunkenAlreadyFound(account, chest);
        if (!st.inPool[typeId]) revert SunkenNotInPool(typeId);
        if (mask == 0) ++st.finders;
        st.foundBy[account] = mask | bit;
        st.got[account][chest] = typeId;
        ++st.opened;
        address to = LibSunken.deliveryOf(account);
        LibWardrobe.mint(to, typeId, 1, LibWardrobe.MINT_HOOK);
        emit SunkenFound(account, chest, typeId, to);
        LibSendPower.earn(to, LibSendPower.SUNKEN_FIND, bytes32(chest + 1)); // a vault has no Send ID of its own: it earns nothing
    }
}
