// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import {IWardrobeHooks} from "./interfaces/ISendlings.sol";
import "./libraries/LibWardrobe.sol";

/**
 * @title WardrobeFacet
 * @notice The wardrobe's shop and dressing room (contracts/sendlings/WARDROBE.md).
 *         - `wardrobeBuy` sells copies of a for-sale type for SEND, paid to the treasury: the wallet's own call
 *           (`walletActor`), never relayed.
 *         - `wardrobeEquip` dresses a Sendling: its holder's Send ID puts a piece in one of its sixteen slots, a
 *           wardrobe copy or a Season Hall item (in its own head, face, back or trail slot). The holder's copy
 *           moves into the worn escrow, booked to the Sendling, and goes with the Sendling when it changes hands;
 *           a type the holder doesn't own may be worn from a live loan to it. `wardrobeUnequip` gives a piece back
 *           to whoever holds the Sendling now. Relayable, as is `wardrobeWithdraw` (the Send ID's vault to one of
 *           its own wallets).
 *         - A set's first completion on a Sendling, with its own copies, pays Send Power and a Prize Ticket once.
 *         - `wardrobeMintFor` (the workshop) and `wardrobeReleaseAll` (the sendling module's Send-off) are
 *           diamond-only hooks, never relayable.
 *
 *         Pause (key `sendlings.wardrobe`, the module's one flag) stops buying, every mint (the owner's and the
 *         hook's too: it exempts nobody) and dressing. Taking a piece off, releasing a Sendling's pieces and
 *         withdrawing from the vault stay open: a pause never traps a copy.
 */
contract WardrobeFacet is Guarded, IWardrobeEvents, IWardrobeHooks {
    bytes32 private constant MODULE = LibWardrobe.MODULE;

    /// @notice Buys `amount` copies (1 to 100) of for-sale type `typeId` at its price (the type's own, else its
    ///         tier's), at most `maxPrice` SEND wei each, from the calling wallet's ledger SEND to the treasury.
    ///         The copies are minted to the calling wallet, within the type's supply cap.
    /// @return paid the SEND wei paid
    function wardrobeBuy(uint256 typeId, uint256 amount, uint256 maxPrice) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 paid) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (amount == 0 || amount > LibWardrobe.MAX_BUY) revert WardrobeBadAmount(amount, LibWardrobe.MAX_BUY);
        WardrobeType storage t = LibWardrobe.typeOf(typeId);
        if (!t.forSale) revert WardrobeNotForSale(typeId);
        uint256 price = LibWardrobe.priceOf(t);
        if (price > maxPrice) revert WardrobePriceAbove(typeId, price, maxPrice);
        paid = price * amount;
        LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, paid);
        LibWardrobe.mint(msg.sender, typeId, amount, LibWardrobe.MINT_BUY);
        emit WardrobeBought(account, msg.sender, typeId, amount, paid);
        LibSendPower.earn(msg.sender, LibSendPower.WARDROBE_BUY, 0);
    }

    /// @notice Puts `ledgerId` on Sendling `sendlingId` in `slot` (0 body, 1 face, 2 eyes, 3 head, 4 left hand,
    ///         5 right hand, 6 back, 7 trail, 8 pet, 9 backdrop; 10 to 15 spare). Only the Send ID whose linked
    ///         wallet or vault holds the Sendling may. The piece is a wardrobe copy whose type names the slot (it
    ///         fills every slot its type names: a two-handed toy both hands; an either-hand item one hand, so a pair
    ///         takes two copies), or a Season Hall item (ledger kind 9) in its own Season Hall slot. Every slot it
    ///         fills must be empty: putting on never swaps (`WardrobeSlotTaken`; take it off first). One copy moves
    ///         from the holder's wallets or vault into the worn escrow, booked to the Sendling (or, for a wardrobe
    ///         type it doesn't own, a copy of a live loan to it is booked). Relayable.
    function wardrobeEquip(uint256 sendlingId, uint8 slot, uint256 ledgerId) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        LibWardrobe.requireHolder(sendlingId, account);
        if (slot >= LibWardrobe.SLOTS) revert WardrobeBadSlot(slot);
        if (ledgerId == 0) revert WardrobeNotAPiece(0);
        uint16 mask = LibWardrobe.maskFor(ledgerId, slot);
        LibWardrobe.requireFree(sendlingId, mask);
        if (!LibWardrobe.putOn(sendlingId, mask, ledgerId, account)) revert WardrobeNotHeld(ledgerId);
        uint256[] memory firsts;
        if (!LibWardrobe.isSeason(ledgerId)) firsts = LibWardrobe.claimFirstSets(sendlingId, LibSendlingIds.wardrobeTypeOf(ledgerId), account);
        if (LibWardrobe.equipEarns(account)) LibSendPower.earn(msg.sender, LibSendPower.WARDROBE_EQUIP, 0);
        for (uint256 i; i < firsts.length; ++i) {
            LibSendPower.earn(msg.sender, LibSendPower.WARDROBE_SET, LibSendPower.ref2(sendlingId, firsts[i]));
            LibWardrobe.prizeTicket(account);
        }
    }

    /// @notice Takes the piece in slot `slot` of Sendling `sendlingId` off, clearing every slot it fills: its own
    ///         copy goes to whoever holds the Sendling now, a borrowed one back to its loan. Only the holder's Send ID; open while paused or read-only, since it
    ///         only hands a Sendling's piece to its own holder. Relayable.
    function wardrobeUnequip(uint256 sendlingId, uint8 slot) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        address holder = LibWardrobe.requireHolder(sendlingId, account);
        if (slot >= LibWardrobe.SLOTS) revert WardrobeBadSlot(slot);
        if (LibWardrobe.s().worn[sendlingId][slot] == 0) revert WardrobeSlotEmpty(sendlingId, slot);
        LibWardrobe.takeOff(sendlingId, slot, holder);
    }

    /// @notice Moves `amount` copies of `typeId` from the Send ID's vault (Season Hall's, where a walletless Send
    ///         ID's things land) to `wallet`, one of its own linked wallets. Only the Send ID's actor may, and never
    ///         to anyone else's wallet; open while paused or read-only. Relayable.
    function wardrobeWithdraw(uint256 typeId, uint256 amount, address wallet) external nonReentrant(MODULE) {
        uint256 account = LibRhAccounts.actor();
        LibWardrobe.typeOf(typeId);
        if (amount == 0) revert WardrobeBadAmount(0, type(uint256).max);
        if (wallet == address(0) || LibRhAccounts.accountOf(wallet) != account) revert WardrobeNotYourWallet(wallet);
        LibLedger.move(LibWardrobe.vaultOf(account), wallet, LibWardrobe.ledgerId(typeId), amount);
        emit WardrobeWithdrawn(account, typeId, wallet, amount);
    }

    // ------------------------------------------------------------------
    // the diamond's hooks
    // ------------------------------------------------------------------

    /// @inheritdoc IWardrobeHooks
    /// @dev Diamond only, never relayable: it refuses every call the moment its selector is marked relayable, so
    ///      a mistaken `rhSetRelayable` can't turn the relay into a free mint.
    function wardrobeMintFor(address to, uint256 typeId, uint256 amount) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        _onlyDiamond();
        LibWardrobe.mint(to, typeId, amount, LibWardrobe.MINT_HOOK);
    }

    /// @inheritdoc IWardrobeHooks
    function wardrobeMintableOf(uint256 typeId) external view returns (uint256 left) {
        return LibWardrobe.mintable(typeId);
    }

    /// @inheritdoc IWardrobeHooks
    /// @dev Diamond only, never relayable (as `wardrobeMintFor`). Open while paused: a Send-off gets its pieces
    ///      back. A borrowed copy goes back to its loan, not to `to`, and is not counted.
    function wardrobeReleaseAll(uint256 sendlingId, address to) external nonReentrant(MODULE) returns (uint256 moved) {
        _onlyDiamond();
        if (to == address(0)) revert WardrobeZeroAddress();
        for (uint8 slot; slot < LibWardrobe.SLOTS; ++slot) {
            if (LibWardrobe.takeOff(sendlingId, slot, to)) ++moved;
        }
        emit WardrobeReleased(sendlingId, to, moved);
    }

    function _onlyDiamond() private view {
        if (msg.sender != address(this)) revert WardrobeOnlyDiamond(msg.sender);
        if (LibRhAccounts.s().relayable[msg.sig]) revert WardrobeHookRelayable(msg.sig);
    }
}
