// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibWardrobe} from "./libraries/LibWardrobe.sol";
import "./libraries/LibWearables.sol";

/**
 * @title WearablesGiftFacet
 * @notice Gifts (contracts/sendlings/WEARABLES.md): the operator (the game server, the first time it sees a Send ID
 *         back in the world while a gift is open) gives it one copy of the gift's wardrobe type. Never relayable: only
 *         the operator's own wallet may call it, and it moves no SEND.
 *
 *         Pause (key `sendlings.wearables`) stops giving; a paused wardrobe stops it too.
 */
contract WearablesGiftFacet is Guarded, IWearablesEvents {
    bytes32 private constant MODULE = LibWearables.MODULE;

    /// @notice Gives gift `giftId` to Send ID `account`: one copy of its wardrobe type to the Send ID's first linked
    ///         wallet, else its vault. Each Send ID gets each gift once, while the gift is open.
    function wearablesGive(uint256 account, uint256 giftId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibRhAccounts.requireOperator();
        LibGuard.enforceNotPaused(LibWardrobe.MODULE);
        LibWearables.Storage storage st = LibWearables.s();
        if (giftId == 0 || giftId > st.gifts) revert WearablesBadGift(giftId);
        WearablesGift storage g = st.gift[giftId];
        if (block.timestamp < g.start || (g.end != 0 && block.timestamp >= g.end)) revert WearablesGiftClosed(giftId, g.start, g.end);
        if (!LibRhAccounts.exists(account)) revert WearablesNoAccount(account);
        if (st.got[giftId][account]) revert WearablesAlreadyGiven(giftId, account);
        st.got[giftId][account] = true;
        ++g.given;
        address to = LibWearables.deliveryOf(account);
        LibWardrobe.mint(to, g.typeId, 1, LibWardrobe.MINT_HOOK);
        emit TransferSingle(msg.sender, address(0), to, LibWardrobe.ledgerId(g.typeId), 1);
        emit WearablesGiftGiven(giftId, account, g.typeId, to);
        LibSendPower.earn(to, LibSendPower.WEARABLES_GIFT, LibSendPower.ref1(giftId)); // a vault has no Send ID of its own: it earns nothing
    }
}
