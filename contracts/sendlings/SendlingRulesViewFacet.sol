// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./SendlingViewFacet.sol";

/**
 * @title SendlingRulesViewFacet
 * @notice The sendling module's rules and books, read live: batches, tint packs, treats, names, XP drops, the
 *         configuration, the level table and the rarity sum (SendlingViewFacet reads Sendlings and Send IDs).
 */
contract SendlingRulesViewFacet {
    /// @notice The four treats: names, ledger ids, effects and supply.
    function sendlingTreats() external view returns (SendlingTreatView[4] memory list) {
        for (uint8 k = 1; k <= SL_TREAT_KINDS; ++k) {
            (uint256 xp, uint256 friendship) = LibSendling.treatEffect(k);
            uint256 lid = LibSendlingIds.treatId(k);
            list[k - 1] = SendlingTreatView(k, LibSendling.treatName(k), lid, xp, friendship, LibLedger.totalSupply(lid));
        }
    }

    function sendlingBatch(uint256 batch) public view returns (SendlingBatchView memory v) {
        SendlingBatch storage b = LibSendling.batch(batch);
        v = SendlingBatchView({
            id: batch,
            maxSize: b.maxSize,
            sold: b.sold,
            claimed: b.claimed,
            left: b.maxSize - b.sold,
            tints: b.tints,
            rule: b.rule,
            open: b.open,
            price: b.price,
            stakeUnit: b.stakeUnit,
            starter: batch == LibSendling.s().starterBatch
        });
    }

    function sendlingBatches() external view returns (SendlingBatchView[] memory list) {
        uint256 n = LibSendling.s().batchCount;
        list = new SendlingBatchView[](n);
        for (uint256 i; i < n; ++i) list[i] = sendlingBatch(i + 1);
    }

    function sendlingTintPacks() external pure returns (SendlingTintView[13] memory packs) {
        for (uint256 i; i < SL_TINTS; ++i) {
            (uint256 trait, int256 delta) = LibSendling.tintMod(i);
            packs[i] = SendlingTintView({tint: uint8(i), name: LibSendling.tintName(i), trait: uint8(trait), delta: int8(delta)});
        }
    }

    /// @notice True when `name` follows the rules and is free for anyone: no Sendling has it (case-insensitively), it
    ///         isn't blocked, and it isn't held for the Sendling a moderator cleared it from. Whether a given Send ID may
    ///         give it to a given Sendling (its own moderator clears; a name held for that very Sendling):
    ///         `sendlingNameAvailableFor`.
    function sendlingNameAvailable(string calldata name) external view returns (bool) {
        if (!LibSendling.validName(bytes(name))) return false;
        return LibSendling.nameRefusal(LibSendling.nameKey(name), 0, 0) == LibSendling.NAME_FREE;
    }

    /// @notice Whether Send ID `account` may give Sendling `id` the name `name` now: `sendlingName`'s name checks, in
    ///         its order (not the holder or rental check), so a preflight answers what the write will. `why` (0 when
    ///         `ok`): 1 breaks the rules (`SendlingBadName`); 2 the owner cleared it and the block stands, which only the
    ///         owner lifts (`SendlingNameBlocked`); 3 a moderator cleared it and the block stands, which the owner or any
    ///         moderator lifts, and the name then goes back to the Sendling it was cleared from (`SendlingNameBlocked`);
    ///         4 a moderator wallet of `account` cleared it, so `account` never takes it for `id` (`SendlingNameYouCleared`;
    ///         never when the name is held for `id`: a held name goes back to its own Sendling whoever holds it);
    ///         5 it is held for the Sendling a moderator cleared it from, and `id` is another (`SendlingNameHeld`,
    ///         `sendlingNameHeldFor` names it); 6 another Sendling has it (`SendlingNameTaken`). `id` 0 asks for a
    ///         Sendling with no claim on the name.
    function sendlingNameAvailableFor(string calldata name, uint256 account, uint256 id) external view returns (bool ok, uint8 why) {
        why = LibSendling.validName(bytes(name)) ? LibSendling.nameRefusal(LibSendling.nameKey(name), account, id) : LibSendling.NAME_BAD;
        ok = why == LibSendling.NAME_FREE;
    }

    /// @notice Whether a cleared name's key (keccak256 of the name with A–Z lowered) is blocked: the owner's block until
    ///         the owner lifts it, a moderator's until the owner or a moderator does (`sendlingNameBlockedBy`).
    function sendlingNameBlocked(bytes32 key) external view returns (bool) {
        return LibSendling.s().nameBlocked[key];
    }

    /// @notice Whether name key `key` is blocked, and whether the owner set that block (`byOwner`: only the owner lifts
    ///         it; `SendlingOwnersBlock` refuses a moderator) or a moderator did (the owner or any moderator lifts it, and
    ///         the name then goes back to the Sendling it was cleared from: `sendlingNameHeldFor`).
    function sendlingNameBlockedBy(bytes32 key) external view returns (bool blocked, bool byOwner) {
        LibSendling.Storage storage st = LibSendling.s();
        blocked = st.nameBlocked[key];
        byOwner = blocked && st.nameBlockedByOwner[key];
    }

    /// @notice The Sendling name key `key` is held for, 0 for none: the one a moderator's clear took the name from.
    ///         While the block stands it gets the name back once lifted; after the lift only it may take the name
    ///         (owner decision 7), whoever holds it, until it does (then 0), is sent off (then 0) or the owner releases
    ///         the name (`sendlingAdminReleaseName`; then 0).
    function sendlingNameHeldFor(bytes32 key) external view returns (uint256) {
        return LibSendling.heldFor(key);
    }

    /// @notice The Sendling called `name` (case-insensitively), or 0.
    function sendlingIdOfName(string calldata name) external view returns (uint256) {
        if (!LibSendling.validName(bytes(name))) return 0;
        return LibSendling.s().nameOf[LibSendling.nameKey(name)];
    }

    function sendlingXpDrop(uint256 dropId) external view returns (SendlingXpDropView memory v) {
        LibSendling.Storage storage st = LibSendling.s();
        if (dropId == 0 || dropId > st.dropCount) revert SendlingNoSuchDrop(dropId);
        SendlingXpDrop storage d = st.drops[dropId];
        v = SendlingXpDropView(dropId, d.root, d.deadline, d.perClaimMax, d.claims, d.budget, d.paid, d.closed, !d.closed && block.timestamp < d.deadline);
    }

    function sendlingXpDropClaimed(uint256 dropId, uint256 id) external view returns (bool) {
        return LibSendling.s().dropClaimed[dropId][id];
    }

    /// @notice The leaf of `account` claiming `xp` for Sendling `id` in this diamond's XP drops.
    function sendlingXpDropLeaf(uint256 account, uint256 id, uint256 xp) external view returns (bytes32) {
        return LibSendling.dropLeaf(account, id, xp);
    }

    function sendlingConfig() external view returns (SendlingConfigView memory v) {
        LibSendling.Storage storage st = LibSendling.s();
        v.initialized = st.initialized;
        v.batches = st.batchCount;
        v.starterBatch = st.starterBatch;
        v.minted = st.serials;
        v.respecFee = st.respecFee;
        v.rideAlongBps = st.rideAlongBps;
        v.fuelTotal = st.fuelTotal;
        v.escrow = LibSendling.escrow();
        v.escrowSend = LibLedger.balanceOf(v.escrow, LibLedger.SEND);
        v.drops = st.dropCount;
        v.maxBuy = LibSendling.MAX_BUY;
        v.maxGrant = LibSendling.MAX_GRANT;
        v.grantMax = LibSendling.GRANT_MAX;
        v.grantDayCap = LibSendling.GRANT_DAY_CAP;
        v.treatsPerDay = LibSendling.TREATS_PER_DAY;
        v.treatMintDayCap = LibSendling.TREAT_MINT_DAY_CAP;
        v.treatsMintedToday = st.treatMintDay == LibSendling.day() ? st.treatsMinted : 0;
    }

    function sendlingLevelForXp(uint256 xp) external pure returns (uint256) {
        return LibSendling.levelOf(xp);
    }

    function sendlingXpForLevel(uint256 level) external pure returns (uint256) {
        return LibSendling.xpForLevel(level);
    }

    function sendlingRarityOf(int256[6] calldata traits) external pure returns (uint256) {
        return LibSendling.rarityOf(traits);
    }
}
