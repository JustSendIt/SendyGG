// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibSendling.sol";

/**
 * @title SendlingAdminFacet
 * @notice The owner's levers of the sendling module (contracts/sendlings/SENDLING.md "The owner's levers"): batches
 *         of Toy Boxes (and their stake units), which batch the free starter comes from, boxes granted inside a batch's
 *         cap, the respec fee and the ride-along rate, XP drops, and treats. Every lever is bounded, and none takes a player's
 *         Sendling, Fuel or SEND, or rewrites one: a batch's roll rule and tint packs are fixed once it has made a
 *         box, and the tint packs' trait effects are fixed in code.
 */
contract SendlingAdminFacet is Guarded {
    /// @notice A new batch: at most `maxSize` boxes sold or granted (the starter's free claims are not counted),
    ///         `price` SEND wei a box (0: not for sale), the tint packs it may roll (`tints`, bit i for pack i), its
    ///         trait-roll rule (0 even, 1 tilted toward 50–99), whether it is on sale, and its stake unit (SEND wei,
    ///         at most 100,000 SEND: a Sendling of it keeps unit × 10, 25, 100 or 1,000 by its Shine as Fuel).
    function sendlingBatchCreate(uint32 maxSize, uint128 price, uint16 tints, uint8 rule, bool open, uint128 stakeUnit) external onlyOwner returns (uint256 batch) {
        LibSendling.Storage storage st = LibSendling.s();
        if (!st.initialized) revert SendlingNotInitialized();
        if (st.batchCount >= LibSendling.MAX_BATCHES) revert SendlingBadConfig();
        _check(maxSize, price, tints, rule, stakeUnit);
        batch = ++st.batchCount;
        SendlingBatch storage b = st.batches[batch];
        b.maxSize = maxSize;
        b.price = price;
        b.tints = tints;
        b.rule = rule;
        b.open = open;
        b.stakeUnit = stakeUnit;
        emit ISendlingEvents.SendlingBatchCreated(batch, maxSize, price, tints, rule, open, stakeUnit);
    }

    /// @notice Changes a batch: its cap (never below what it has sold or granted), price and sale switch at any
    ///         time; its tint packs, rule and stake unit only while it has made no box. The starter batch's stake
    ///         unit stays 0, so the free Toy Box stays free.
    function sendlingBatchSet(uint256 batch, uint32 maxSize, uint128 price, uint16 tints, uint8 rule, bool open, uint128 stakeUnit) external onlyOwner {
        SendlingBatch storage b = LibSendling.batch(batch);
        _check(maxSize, price, tints, rule, stakeUnit);
        if (maxSize < b.sold) revert SendlingBadConfig();
        if ((tints != b.tints || rule != b.rule || stakeUnit != b.stakeUnit) && (b.sold != 0 || b.claimed != 0)) revert SendlingBatchRollFixed(batch);
        if (stakeUnit != 0 && batch == LibSendling.s().starterBatch) revert SendlingBadConfig();
        b.maxSize = maxSize;
        b.price = price;
        b.tints = tints;
        b.rule = rule;
        b.open = open;
        b.stakeUnit = stakeUnit;
        emit ISendlingEvents.SendlingBatchSet(batch, maxSize, price, tints, rule, open, stakeUnit);
    }

    /// @notice The batch new starter boxes come from: one with no stake unit, so the free box stays free. A Send
    ///         ID that claimed keeps its one claim for ever.
    function sendlingSetStarterBatch(uint256 batch) external onlyOwner {
        if (LibSendling.batch(batch).stakeUnit != 0) revert SendlingBadConfig();
        LibSendling.s().starterBatch = uint32(batch);
        emit ISendlingEvents.SendlingStarterBatchSet(batch);
    }

    /// @notice Grants `n` (1–50) Toy Boxes of `batch` to Send ID `account`, inside the batch's cap. They land in
    ///         its first linked wallet, or its vault when it has none.
    /// @return firstId the first box's ledger id
    function sendlingGrantBoxes(uint256 batch, uint256 account, uint256 n) external onlyOwner returns (uint256 firstId) {
        SendlingBatch storage b = LibSendling.batch(batch);
        LibRhAccounts.requireExists(account);
        if (n == 0 || n > LibSendling.MAX_GRANT) revert SendlingBadCount(n, LibSendling.MAX_GRANT);
        uint256 left = b.maxSize - b.sold;
        if (n > left) revert SendlingSoldOut(batch, left);
        b.sold += uint32(n);
        address to = LibSendling.deliveryOf(account, false);
        for (uint256 i; i < n; ++i) {
            uint256 id = LibSendling.mintBox(batch, to, 3);
            if (i == 0) firstId = id;
        }
        emit ISendlingEvents.SendlingBoxesGranted(account, batch, n);
    }

    /// @notice The owner or a moderator (rhAccounts' list, from their own wallet; never relayed) clears Sendling `id`'s
    ///         name (one that imitates a badge, a handle or someone): it reads its default "Sendling #<serial>" again,
    ///         and the name is blocked, so neither its holder nor anyone else can put it back until the block is lifted
    ///         (`sendlingAdminLiftName`). The record says who blocked it (owner decision 8; `sendlingNameBlockedBy`): the
    ///         owner's block only the owner lifts; a moderator's, the owner or any moderator. A moderator's clear also
    ///         keeps the name for this Sendling (owner decision 7; `sendlingNameHeldFor`): once that block is lifted, only
    ///         this Sendling may take the name again (whoever holds it), until it does, is sent off or the owner releases
    ///         the name (`sendlingAdminReleaseName`), so no Send ID a moderator plays takes it, whichever of its wallets
    ///         cleared it. And it is kept for good against the clearing wallet and that wallet's Send ID, which never
    ///         take that name for any other Sendling.
    function sendlingAdminClearName(uint256 id) external {
        bool byOwner = _requireModerator();
        SendlingRecord storage r = LibSendling.record(id);
        LibSendling.Storage storage st = LibSendling.s();
        bytes32 key = r.nameKey;
        if (key != 0) {
            delete st.nameOf[key];
            r.nameKey = 0;
            st.nameBlocked[key] = true;
            st.nameBlockedByOwner[key] = byOwner;
            st.nameHeldFor[key] = byOwner ? 0 : id;
            if (!byOwner) {
                st.nameClearedByWallet[key][msg.sender] = true;
                uint256 account = LibRhAccounts.accountOf(msg.sender);
                if (account != 0) st.nameClearedBy[key][account] = true;
            }
            emit ISendlingEvents.SendlingNameBlockSet(key, true, msg.sender);
        }
        LibLedger.setMeta(id, string.concat("Sendling #", LibSendling.dec(LibSendlingIds.serialOf(id))), "SENDLING", 0);
        emit ISendlingEvents.SendlingNamed(id, "");
    }

    /// @notice Lifts the block on a cleared name's key (`SendlingNameBlockSet` names it; `sendlingNameBlockedBy` reads
    ///         it and whose it is). The owner lifts any block; a moderator (from its own wallet; never relayed) only a
    ///         block a moderator set (`SendlingOwnersBlock` for the owner's: owner decision 8). The owner's own block,
    ///         lifted, frees the name for anyone. A moderator's, lifted by the owner or a moderator, gives the name back
    ///         to the Sendling it was cleared from (`sendlingNameHeldFor`): only it may take the name again, whoever holds
    ///         it (`SendlingNameHeld` for any other), until it does, is sent off or the owner releases the name
    ///         (`sendlingAdminReleaseName`) (owner decision 7). Either way a Send ID whose moderator wallet cleared the
    ///         name never takes it for any other Sendling (`SendlingNameYouCleared`).
    function sendlingAdminLiftName(bytes32 key) external {
        bool byOwner = _requireModerator();
        LibSendling.Storage storage st = LibSendling.s();
        if (!st.nameBlocked[key]) revert SendlingBadConfig();
        if (st.nameBlockedByOwner[key] && !byOwner) revert SendlingOwnersBlock(key);
        st.nameBlocked[key] = false;
        st.nameBlockedByOwner[key] = false;
        emit ISendlingEvents.SendlingNameBlockSet(key, false, msg.sender);
    }

    /// @notice The owner's lever over a moderator's hold: releases name key `key` from the Sendling a moderator's
    ///         clear holds it for (`sendlingNameHeldFor`), so the name is no longer kept for that Sendling alone. Once no
    ///         block stands on it (a block stays until lifted: `sendlingAdminLiftName`), anyone may take it, except a
    ///         Send ID whose moderator wallet cleared it, whose bar is kept for good (owner decision 8: a moderator never
    ///         takes a name it cleared, and no release lifts that). Owner only: a moderator can't release a hold, so a
    ///         moderator's clear never puts a name out of the owner's reach. `SendlingNameNotHeld` when the key is held
    ///         for no Sendling (never held, taken back, released, or its Sendling sent off).
    function sendlingAdminReleaseName(bytes32 key) external onlyOwner {
        uint256 id = LibSendling.heldFor(key);
        if (id == 0) revert SendlingNameNotHeld(key);
        delete LibSendling.s().nameHeldFor[key];
        emit ISendlingEvents.SendlingNameReleased(key, id);
    }

    /// @notice The SEND fee of every respec after a Sendling's first (at most 10,000,000 SEND) and the ride-along
    ///         rate: the share of its rider's season XP a Sendling gains, in basis points (at most 10,000).
    function sendlingSetConfig(uint128 respecFee, uint32 rideAlongBps) external onlyOwner {
        if (respecFee > LibSendling.MAX_RESPEC_FEE || rideAlongBps > LibSendling.MAX_RIDE_BPS) revert SendlingBadConfig();
        LibSendling.Storage storage st = LibSendling.s();
        st.respecFee = respecFee;
        st.rideAlongBps = rideAlongBps;
        emit ISendlingEvents.SendlingConfigSet(respecFee, rideAlongBps);
    }

    /// @notice Mints `amount` treats of `kind` (1–4) to `to`: the owner's wallet for prize draws, or a player's. At
    ///         most 1,000 treats of every kind together a UTC day. Treats are only ever minted here.
    function sendlingMintTreats(uint8 kind, address to, uint256 amount) external onlyOwner {
        LibSendling.treatEffect(kind); // refuses an unknown kind
        if (to == address(0)) revert SendlingZeroAddress();
        if (amount == 0) revert SendlingZeroAmount();
        LibSendling.Storage storage st = LibSendling.s();
        uint64 today = LibSendling.day();
        if (st.treatMintDay != today) {
            st.treatMintDay = today;
            st.treatsMinted = 0;
        }
        if (st.treatsMinted + amount > LibSendling.TREAT_MINT_DAY_CAP) revert SendlingTreatCap(LibSendling.TREAT_MINT_DAY_CAP);
        st.treatsMinted += uint64(amount);
        uint256 treat = LibSendlingIds.treatId(kind);
        if (!LibLedger.s().meta[treat].set) LibLedger.setMeta(treat, LibSendling.treatName(kind), "TREAT", 0);
        LibLedger.mint(to, treat, amount);
        emit ISendlingEvents.SendlingTreatsMinted(kind, to, amount);
    }

    /// @notice A new XP drop: `root` over leaves `sendlingXpDropLeaf(account, sendling, xp)`, each Sendling claimed
    ///         once, at most `perClaimMax` (≤ 10,000) XP a leaf and `budget` (≤ 10,000,000) in all, until
    ///         `deadline` (at most a year ahead). A drop is never overwritten: each one gets a new id.
    function sendlingXpDropCreate(bytes32 root, uint32 perClaimMax, uint64 budget, uint64 deadline) external onlyOwner returns (uint256 dropId) {
        if (root == 0 || perClaimMax == 0 || perClaimMax > LibSendling.DROP_PER_CLAIM_MAX || budget == 0 || budget > LibSendling.DROP_BUDGET_MAX) revert SendlingBadConfig();
        if (deadline <= block.timestamp || deadline > block.timestamp + LibSendling.DROP_LIFE_MAX) revert SendlingBadUntil(deadline);
        LibSendling.Storage storage st = LibSendling.s();
        dropId = ++st.dropCount;
        SendlingXpDrop storage d = st.drops[dropId];
        d.root = root;
        d.perClaimMax = perClaimMax;
        d.budget = budget;
        d.deadline = deadline;
        emit ISendlingEvents.SendlingXpDropCreated(dropId, root, perClaimMax, budget, deadline);
    }

    /// @notice Closes XP drop `dropId` early: no more claims.
    function sendlingXpDropClose(uint256 dropId) external onlyOwner {
        LibSendling.Storage storage st = LibSendling.s();
        if (dropId == 0 || dropId > st.dropCount) revert SendlingNoSuchDrop(dropId);
        st.drops[dropId].closed = true;
        emit ISendlingEvents.SendlingXpDropClosed(dropId);
    }

    /// @dev The owner, or a moderator acting from their own wallet (never relayed: a relay's sender is the diamond,
    ///      which rhSetModerator never lists). True for the owner. game/tools/owner-fns.mjs reads this guard's shape.
    function _requireModerator() private view returns (bool byOwner) {
        if (msg.sender != LibDiamond.contractOwner() && !LibRhAccounts.isModerator(msg.sender)) revert SendlingNotModerator(msg.sender);
        return msg.sender == LibDiamond.contractOwner();
    }

    function _check(uint256 maxSize, uint256 price, uint16 tints, uint8 rule, uint256 stakeUnit) private pure {
        if (maxSize > LibSendling.MAX_BATCH_SIZE || price > LibSendling.MAX_BOX_PRICE || stakeUnit > LibSendling.MAX_STAKE_UNIT) revert SendlingBadConfig();
        if (tints == 0 || tints > SL_ALL_TINTS || rule > SL_RULE_TILT) revert SendlingBadConfig();
    }
}
