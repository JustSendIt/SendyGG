// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibWardrobe.sol";

/**
 * @title WardrobeAdminFacet
 * @notice The owner's levers for the wardrobe, each bounded (contracts/sendlings/WARDROBE.md "The owner's levers"):
 *         adding types and sets (ids run on; a type's slots, tier, modifiers and name and a set's whole definition
 *         are fixed once added), the for-sale flag, a type's supply cap (never below what is minted, never above
 *         its tier's cap), prices (1,000 to 100,000,000 SEND a copy), pinning a type's art hash once, the look
 *         fee, minting within a type's cap (prizes, events, other modules' escrows, a Send ID's vault), and what
 *         reached the two escrows outside their books. None of them moves a player's copy or SEND, and none edits
 *         a type's minted count.
 */
contract WardrobeAdminFacet is Guarded, IWardrobeEvents {
    bytes32 private constant MODULE = LibWardrobe.MODULE;

    /// @notice Adds up to 50 types, ids in order from the next one (lib/seeds/wardrobe.ts seeds the catalogue so).
    function wardrobeAdminAddTypes(WardrobeTypeInput[] calldata list) external onlyOwner {
        if (list.length == 0 || list.length > LibWardrobe.MAX_BATCH) revert WardrobeBatchTooLarge(list.length, LibWardrobe.MAX_BATCH);
        for (uint256 i; i < list.length; ++i) LibWardrobe.addType(list[i]);
    }

    /// @notice Adds up to 50 outfit sets, ids in order from the next one.
    function wardrobeAdminAddSets(WardrobeSetInput[] calldata list) external onlyOwner {
        if (list.length == 0 || list.length > LibWardrobe.MAX_BATCH) revert WardrobeBatchTooLarge(list.length, LibWardrobe.MAX_BATCH);
        for (uint256 i; i < list.length; ++i) LibWardrobe.addSet(list[i]);
    }

    /// @notice Puts up to 50 types on sale (or takes them off).
    function wardrobeAdminSetForSale(uint256[] calldata typeIds, bool forSale) external onlyOwner {
        if (typeIds.length == 0 || typeIds.length > LibWardrobe.MAX_BATCH) revert WardrobeBatchTooLarge(typeIds.length, LibWardrobe.MAX_BATCH);
        for (uint256 i; i < typeIds.length; ++i) {
            LibWardrobe.typeOf(typeIds[i]).forSale = forSale;
            emit WardrobeForSaleSet(typeIds[i], forSale);
        }
    }

    /// @notice A type's supply cap: at least what is minted, at most its tier's cap.
    function wardrobeAdminSetMaxSupply(uint256 typeId, uint256 maxSupply) external onlyOwner {
        WardrobeType storage t = LibWardrobe.typeOf(typeId);
        uint256 cap = LibWardrobe.tierSupplyCap(t.tier);
        uint256 floor = t.minted == 0 ? 1 : t.minted;
        if (maxSupply < floor || maxSupply > cap) revert WardrobeBadSupply(maxSupply, floor, cap);
        t.maxSupply = uint32(maxSupply);
        emit WardrobeMaxSupplySet(typeId, maxSupply);
    }

    /// @notice A type's own price in SEND wei a copy (1,000 to 100,000,000 SEND), or 0 for its tier's.
    function wardrobeAdminSetTypePrice(uint256 typeId, uint256 price) external onlyOwner {
        WardrobeType storage t = LibWardrobe.typeOf(typeId);
        if (price != 0) LibWardrobe.checkPrice(price);
        t.price = uint96(price);
        emit WardrobeTypePriceSet(typeId, price);
    }

    /// @notice A tier's price in SEND wei a copy (1,000 to 100,000,000 SEND).
    function wardrobeAdminSetTierPrice(uint8 tier, uint256 price) external onlyOwner {
        if (tier >= LibWardrobe.TIERS) revert WardrobeBadTier(tier);
        LibWardrobe.checkPrice(price);
        LibWardrobe.s().tierPrice[tier] = uint96(price);
        emit WardrobeTierPriceSet(tier, price);
    }

    /// @notice Pins the art hash (keccak256 of its model or picture in the game's files) of up to 50 types. Once
    ///         a type's hash is set it never changes, so what a copy looks like is fixed and checkable.
    function wardrobeAdminSetArt(uint256[] calldata typeIds, bytes32[] calldata hashes) external onlyOwner {
        if (typeIds.length != hashes.length) revert WardrobeLengthMismatch(typeIds.length, hashes.length);
        if (typeIds.length == 0 || typeIds.length > LibWardrobe.MAX_BATCH) revert WardrobeBatchTooLarge(typeIds.length, LibWardrobe.MAX_BATCH);
        for (uint256 i; i < typeIds.length; ++i) {
            WardrobeType storage t = LibWardrobe.typeOf(typeIds[i]);
            if (hashes[i] == bytes32(0)) revert WardrobeBadArt();
            if (t.art != bytes32(0)) revert WardrobeArtPinned(typeIds[i], t.art);
            t.art = hashes[i];
            emit WardrobeArtSet(typeIds[i], hashes[i]);
        }
    }

    /// @notice The SEND fee for each look past the free three (0 to 10,000,000 SEND).
    function wardrobeAdminSetLookFee(uint256 fee) external onlyOwner {
        if (fee > LibWardrobe.MAX_LOOK_FEE) revert WardrobeBadFee(fee, LibWardrobe.MAX_LOOK_FEE);
        LibWardrobe.s().lookFee = uint96(fee);
        emit WardrobeLookFeeSet(fee);
    }

    /// @notice Mints up to 1,000 copies of any type to `to` within the type's supply cap: prizes, events, another
    ///         module's escrow, or a Send ID's vault (`wardrobeVaultOf`). Paused like every mint.
    function wardrobeAdminMint(address to, uint256 typeId, uint256 amount) external onlyOwner nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibWardrobe.mint(to, typeId, amount, LibWardrobe.MINT_OWNER);
    }

    /// @notice Sends `to` what the worn escrow and the loan escrow hold of `ledgerId` beyond their books (sent
    ///         there by a plain ledger transfer): pieces booked to Sendlings and copies of loans not ended are never
    ///         touched.
    function wardrobeAdminSweepStranded(uint256 ledgerId, address to) external onlyOwner nonReentrant(MODULE) returns (uint256 amount) {
        if (to == address(0)) revert WardrobeZeroAddress();
        LibWardrobe.Storage storage st = LibWardrobe.s();
        address worn = LibWardrobe.escrow();
        uint256 balance = LibLedger.balanceOf(worn, ledgerId);
        uint256 booked = st.wornCount[ledgerId];
        if (balance > booked) {
            LibLedger.move(worn, to, ledgerId, balance - booked);
            emit WardrobeStrandedSwept(ledgerId, to, balance - booked, false);
            amount += balance - booked;
        }
        address loans = LibWardrobe.loanEscrow();
        balance = LibLedger.balanceOf(loans, ledgerId);
        booked = LibSendlingIds.isWardrobe(ledgerId) ? st.lent[LibSendlingIds.wardrobeTypeOf(ledgerId)] : 0;
        if (balance > booked) {
            LibLedger.move(loans, to, ledgerId, balance - booked);
            emit WardrobeStrandedSwept(ledgerId, to, balance - booked, true);
            amount += balance - booked;
        }
        if (amount == 0) revert WardrobeNothingStranded(ledgerId);
    }
}
