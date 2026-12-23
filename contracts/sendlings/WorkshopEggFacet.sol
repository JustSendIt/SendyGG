// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRandom} from "../libraries/LibRandom.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibWorkshop.sol";

/**
 * @title WorkshopEggFacet
 * @notice Cracking Capsule Eggs (contracts/sendlings/WORKSHOP.md "Capsule Eggs"): commit, then settle.
 *
 *         `workshopCrack(eggTier)` takes one egg from the calling wallet into the escrow and records the block,
 *         with the egg tier's tier table as it stands (an owner's later edit never reaches a crack already
 *         made), the length of every tier's pool (types added later never reach it) and the restock counter (a type
 *         restocked later is skipped by its tier's first pick, and counted only by that tier's stale re-pick, below).
 *         From the block after the next one, anyone (the game server, at once) settles it from the hash of the
 *         block after the commit, which nobody knew when the egg was cracked:
 *         - the tier: one roll of 10,000 against the row; a sold-out tier rolls down to the next tier below;
 *         - the item: uniform among that tier's types still in stock, in the pool as it was at the crack (random
 *           draws, then, if they only met sold-out types, one draw among every type not yet marked sold out, a type
 *           found sold out being marked and dropped); a type restocked after the crack counts only for later cracks,
 *           unless its tier has nothing else in stock for this crack (the stale re-pick below);
 *         - the wardrobe mints the copy (within its cap) to the cracking wallet, and the egg is burned.
 *         At each tier the walk visits whose pick finds nothing in stock, the settle first asks the wardrobe about every
 *         prize of that tier the pick skipped (marked sold out, or restocked after the crack): a stale sell-out (the
 *         owner raised a cap) is restocked and the SAME roll picks again in that tier with those prizes in stock, as an
 *         up-to-date pool would have had them, before it rolls down (never a new seed, never the egg back: fixverify
 *         U7). Only when nothing at or below the rolled tier can be minted is the egg spent for the Toy Pellets a
 *         recycle of the rolled tier would pay (CRACK_PAID): never the egg back, so a sold-out pool can't be used to
 *         re-roll eggs into higher tiers (fixverify R3). So an on-time crack never pays more than its rolled tier is
 *         worth. When the wardrobe can't
 *         mint (missing, paused, refusing), the egg goes back. Past 256 blocks the hash is gone: the crack is then
 *         LAPSED and never gives its egg back. It hatches only its row's LOWEST tier (its first non-zero weight), in
 *         the pools as they were at the crack, the item picked by a seed of its own: no roll at all, so a lapse never
 *         pays more than the least any roll of its row could, and the better of a lapse and the on-time roll is never
 *         worth more than the roll (fixverify U24: no climb to a dearer tier when the lowest is sold out). When that
 *         tier has no stock it waits, still cracked (`WorkshopCrackWaiting`); once stock is back, the game's operator
 *         (its keeper) or the owner re-arms it from a fresh block (`WorkshopCrackRearmed`; anyone else's settle leaves
 *         it waiting): from two blocks on, the next block's hash picks the item, so nobody who gains from the pick
 *         chooses the block or the stock it is re-armed with (R17, T12). A re-armed crack whose fresh block lapses too
 *         is re-armed again, never picked by a seed its re-armer could choose (T13).
 *
 *         Cracking takes the wallet's own egg, so it is the wallet's own call (`walletActor`). Settling is
 *         anyone's and stays open while the module is paused.
 */
contract WorkshopEggFacet is Guarded, IWorkshopEvents {
    bytes32 private constant MODULE = LibWorkshop.MODULE;

    /// @dev What a pick in one tier found.
    uint8 private constant FOUND = 0;
    uint8 private constant NONE = 1;
    uint8 private constant NO_ANSWER = 2;

    /// @notice Cracks one Capsule Egg of `eggTier` (0..5) from the calling wallet: settles from the block after
    ///         next (`workshopCrackSettle`).
    function workshopCrack(uint256 eggTier) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 crackId) {
        uint256 account = LibRhAccounts.walletActor();
        LibRhAccounts.requireActive(account);
        if (eggTier >= LibWorkshop.TIERS) revert WorkshopBadTier(eggTier);
        LibWorkshop.Storage storage st = LibWorkshop.s();
        LibWorkshop.hold(msg.sender, LibSendlingIds.eggId(eggTier), 1);
        crackId = ++st.crackCount;
        LibWorkshop.Crack storage c = st.cracks[crackId];
        c.account = uint64(account);
        c.wallet = msg.sender;
        c.eggTier = uint8(eggTier);
        c.state = LibWorkshop.CRACK_PENDING;
        c.commitBlock = uint64(block.number);
        c.row = st.eggTable[eggTier];
        uint16[6] memory lens;
        for (uint256 t; t < LibWorkshop.TIERS; ++t) lens[t] = uint16(st.pool[t].length);
        c.poolLen = lens;
        c.seqAt = st.restockSeq;
        emit WorkshopCrackCommitted(crackId, account, msg.sender, uint8(eggTier), uint64(block.number));
        LibSendPower.earn(msg.sender, LibSendPower.WORKSHOP_CRACK, LibSendPower.ref1(crackId));
    }

    /// @notice Settles crack `crackId` (anyone, from its commit block + 2): hatches an item, pays Pellets for a roll
    ///         with nothing at or below it the wardrobe can mint (a tier's stale sell-out is restocked and the same roll
    ///         picks in it again before rolling down), or gives the egg back when the wardrobe can't mint. A lapsed crack hatches its row's lowest
    ///         tier; while that tier has no stock it reverts `WorkshopCrackWaiting`, and once stock is back the game's
    ///         operator's (or the owner's) settle re-arms it (returns CRACK_PENDING) and it settles again from two
    ///         blocks on.
    /// @return state CRACK_WON, CRACK_RETURNED, CRACK_PAID, or CRACK_PENDING (re-armed)
    function workshopCrackSettle(uint256 crackId) external nonReentrant(MODULE) returns (uint8 state) {
        LibWorkshop.Crack storage c = LibWorkshop.s().cracks[crackId];
        if (c.account == 0) revert WorkshopNoSuchCrack(crackId);
        if (c.state != LibWorkshop.CRACK_PENDING) revert WorkshopCrackNotPending(crackId);
        uint256 from = uint256(c.commitBlock) + 2;
        if (block.number < from) revert WorkshopTooEarly(crackId, from);
        bytes32 hash = blockhash(uint256(c.commitBlock) + 1);
        address to = LibWorkshop.deliveryWallet(c.account, c.wallet);
        if (hash == bytes32(0) || c.lapsed) return _settleLapsed(crackId, c, hash, to);
        uint8 rolled = _rollTier(c.row, LibRandom.fromSeed(hash, keccak256(abi.encode("workshop.crack.tier", crackId)), 10_000));
        (uint8 reason, uint8 prizeTier, uint256 typeId) = _pickDown(hash, crackId, c, rolled);
        if (reason == FOUND) {
            if (LibWorkshop.mintCopy(to, typeId)) return _won(crackId, c, to, prizeTier, typeId);
            reason = LibWorkshop.RETURN_MINT_FAILED;
        }
        // nothing at or below the rolled tier the wardrobe can mint: spent for the rolled tier's recycle Pellets (R3)
        if (reason == LibWorkshop.RETURN_SOLD_OUT) return _paid(crackId, c, to, rolled);
        // the wardrobe can't mint (missing, paused, refusing) or answer: the egg goes back
        c.state = state = LibWorkshop.CRACK_RETURNED;
        c.returnReason = reason;
        LibWorkshop.release(to, LibSendlingIds.eggId(c.eggTier), 1);
        emit WorkshopCrackReturned(crackId, c.account, to, c.eggTier, reason);
    }

    /// @notice Lets a sold-out egg prize hatch again once the wardrobe can mint it (the owner raised its supply): for
    ///         cracks cracked or re-armed from now on (`restockSeq` against a crack's `seqAt`). A crack armed before
    ///         skips it in its tier's first pick, and its stale re-pick in a tier that has nothing else in stock for it
    ///         counts it whether or not anyone restocked it, so a pick can't be changed by restocking after its seed is
    ///         known. A waiting lapsed crack gets it when the game's operator re-arms it. Anyone may call it; it acts only on a sold-out egg prize mintable now.
    ///         Open while paused (it moves nothing).
    function workshopRestock(uint256 typeId) external nonReentrant(MODULE) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        LibWorkshop.TypeInfo storage t = st.types[typeId];
        if (!t.set || !t.eggPrize || !t.soldOut) revert WorkshopNotRestockable(typeId);
        (bool ok, uint256 left) = LibWorkshop.mintable(typeId);
        if (!ok || left == 0) revert WorkshopNotRestockable(typeId);
        _restock(st, t, typeId);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev The prize tier a roll in [0, 10,000) lands in (the row sums to 10,000).
    function _rollTier(uint16[6] memory row, uint256 roll) private pure returns (uint8) {
        uint256 acc;
        for (uint8 t; t < LibWorkshop.TIERS; ++t) {
            acc += row[t];
            if (roll < acc) return t;
        }
        return uint8(LibWorkshop.TIERS - 1); // unreachable while the row sums to 10,000
    }

    /// @dev An on-time crack: from the rolled tier down, in each tier's pool as it was at the crack (its `poolLen`). A
    ///      tier first picks among its prizes in stock for this crack (a prize restocked after it, `restockSeq` above
    ///      its `seqAt`, doesn't count: T14). When that finds nothing, the wardrobe is asked about the prizes the pick
    ///      skipped (`_refreshStale`): the owner raised a cap on one, so the tier's sell-out is stale, and the same seed
    ///      picks in that tier again with every prize the wardrobe can mint (seqAt type(uint64).max), as an up-to-date
    ///      pool would have had them. Only then does it roll down. Never a new seed and never the egg back, so a
    ///      cap-raise window re-rolls nothing (U7); prizes restocked after the crack count there exactly as the
    ///      still-marked ones do, so nobody changes this pick by restocking.
    /// @return reason FOUND, or RETURN_SOLD_OUT / RETURN_MINT_FAILED
    function _pickDown(bytes32 seed, uint256 crackId, LibWorkshop.Crack storage c, uint8 tier)
        private
        returns (uint8 reason, uint8 prizeTier, uint256 typeId)
    {
        uint16[6] memory lens = c.poolLen;
        for (uint256 k = uint256(tier) + 1; k != 0; --k) {
            uint256 t = k - 1;
            uint8 got;
            (got, typeId) = _pickIn(seed, crackId, t, lens[t], c.seqAt);
            if (got == NONE && _refreshStale(c, t)) {
                (got, typeId) = _pickIn(seed, crackId, t, lens[t], type(uint64).max); // the same seed, the tier up to date
            }
            if (got == FOUND) return (FOUND, uint8(t), typeId);
            if (got == NO_ANSWER) return (LibWorkshop.RETURN_MINT_FAILED, 0, 0);
        }
        return (LibWorkshop.RETURN_SOLD_OUT, 0, 0);
    }

    /// @dev A lapsed crack (its seed block missed, now or before a re-arm). Hatches its row's lowest tier, in the pool
    ///      as it was when it was cracked or re-armed, the item from `hash` when a re-arm gave it a fresh block (else a
    ///      seed of its own). That tier has nothing in stock: re-armed by the game's operator (or the owner) if a restock
    ///      of it gives it stock now, else it waits (reverts). A copy the wardrobe can't mint keeps it waiting too: a
    ///      lapsed crack never gives its egg back.
    function _settleLapsed(uint256 crackId, LibWorkshop.Crack storage c, bytes32 hash, address to) private returns (uint8) {
        // a re-armed crack whose fresh block lapsed too: never a seed its re-armer could choose (T13): the game's
        // operator (or the owner) re-arms it again from a block whose hash nobody knows yet
        if (hash == bytes32(0) && c.rearms != 0) return _rearmOrWait(crackId, c);
        if (!c.lapsed) c.lapsed = true; // kept by a re-arm (a waiting revert undoes it, and the next settle sets it again)
        bytes32 seed = hash != bytes32(0) ? hash : keccak256(abi.encode("workshop.crack.lapsed", crackId, c.commitBlock));
        (uint8 reason, uint8 prizeTier, uint256 typeId) = _lapsedPick(seed, crackId, c);
        if (reason == FOUND) {
            if (!LibWorkshop.mintCopy(to, typeId)) revert WorkshopCrackWaiting(crackId);
            emit WorkshopCrackLapsed(crackId, prizeTier);
            return _won(crackId, c, to, prizeTier, typeId);
        }
        if (reason == NONE) return _rearmOrWait(crackId, c);
        revert WorkshopCrackWaiting(crackId);
    }

    /// @dev Re-arms a waiting crack when the game's operator (its keeper) or the owner settles it and its row's lowest
    ///      tier has stock again; anyone else's settle (the holder's included) leaves it waiting, so nobody who gains
    ///      from the pick can choose the block it is re-armed in, nor the stock it is re-armed with (T12, as prize
    ///      draws are).
    function _rearmOrWait(uint256 crackId, LibWorkshop.Crack storage c) private returns (uint8) {
        if ((LibRhAccounts.isOperator(msg.sender) || msg.sender == LibDiamond.contractOwner()) && _rearm(c)) {
            c.rearms += 1;
            emit WorkshopCrackRearmed(crackId, c.commitBlock, c.rearms);
            return LibWorkshop.CRACK_PENDING;
        }
        revert WorkshopCrackWaiting(crackId);
    }

    /// @dev A lapsed crack's pick: its row's lowest tier only (its first non-zero weight), in the pool as it was when
    ///      it was cracked or re-armed, never a dearer tier and never a lower one. That tier is the least any roll of
    ///      the row is worth, and an on-time roll R pays at most tier R's worth, so for every roll the better of the
    ///      lapse and the on-time settle is worth no more than the roll: letting a crack lapse never pays, whatever is
    ///      sold out (U24; before, a cosmic lapse climbed to a legendary while its epics were sold out).
    /// @return reason FOUND, NONE, or NO_ANSWER (the wardrobe can't say)
    function _lapsedPick(bytes32 seed, uint256 crackId, LibWorkshop.Crack storage c)
        private
        returns (uint8 reason, uint8 prizeTier, uint256 typeId)
    {
        uint8 low = LibWorkshop.rowLow(c.row);
        (reason, typeId) = _pickIn(seed, crackId, low, c.poolLen[low], c.seqAt);
        prizeTier = low;
    }

    /// @dev A waiting crack's re-arm: restocks every sold-out prize of its row's lowest tier that the wardrobe can mint
    ///      again, and when that tier then has a type in stock, arms the crack from this block (its pools and
    ///      restock counter as they are now). Restocking them all itself means nobody chooses which restocked prize it
    ///      hatches by restocking some and not others; the next block's hash, unknown now, picks the item.
    function _rearm(LibWorkshop.Crack storage c) private returns (bool any) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        uint256 low = LibWorkshop.rowLow(c.row);
        uint16[6] memory lens;
        for (uint256 t; t < LibWorkshop.TIERS; ++t) {
            uint32[] storage pool = st.pool[t];
            lens[t] = uint16(pool.length);
            if (t != low) continue;
            for (uint256 i; i < pool.length; ++i) {
                LibWorkshop.TypeInfo storage ti = st.types[pool[i]];
                (bool ok, uint256 left) = LibWorkshop.mintable(pool[i]);
                if (!ok) return false; // the wardrobe can't say: it keeps waiting
                if (left == 0) {
                    if (!ti.soldOut) {
                        ti.soldOut = true;
                        emit WorkshopPoolSoldOut(uint8(t), pool[i]);
                    }
                    continue;
                }
                if (ti.soldOut) _restock(st, ti, pool[i]);
                any = true;
            }
        }
        if (!any) return false;
        c.commitBlock = uint64(block.number);
        c.poolLen = lens;
        c.seqAt = st.restockSeq;
    }

    /// @dev An on-time crack's pick found nothing in stock in tier `t`. Is that stale? Asks the wardrobe about every
    ///      type of the tier (in the pool as the crack saw it) that the pick skipped without asking: marked sold out, or
    ///      restocked after the crack. One it can mint now is in stock again (a marked one is restocked here); one
    ///      restocked after the crack that has none left is marked. So the tier's marks are what the wardrobe says, as
    ///      an up-to-date pool's would be, for the re-pick. True when any could be minted.
    function _refreshStale(LibWorkshop.Crack storage c, uint256 t) private returns (bool stale) {
        LibWorkshop.Storage storage st = LibWorkshop.s();
        uint32[] storage pool = st.pool[t];
        uint256 n = c.poolLen[t];
        for (uint256 i; i < n; ++i) {
            LibWorkshop.TypeInfo storage ti = st.types[pool[i]];
            if (!ti.soldOut && ti.restockSeq <= c.seqAt) continue; // the pick asked the wardrobe about it just now
            (bool ok, uint256 left) = LibWorkshop.mintable(pool[i]);
            if (!ok) continue; // the wardrobe can't say: not counted as stock
            if (left == 0) {
                if (!ti.soldOut) {
                    ti.soldOut = true;
                    emit WorkshopPoolSoldOut(uint8(t), pool[i]);
                }
                continue;
            }
            if (ti.soldOut) _restock(st, ti, pool[i]);
            stale = true;
        }
    }

    function _restock(LibWorkshop.Storage storage st, LibWorkshop.TypeInfo storage ti, uint256 typeId) private {
        ti.soldOut = false;
        ti.restockedAt = uint64(st.crackCount);
        ti.restockSeq = ++st.restockSeq;
        emit WorkshopPoolRestocked(ti.tier, typeId, st.crackCount);
    }

    function _won(uint256 crackId, LibWorkshop.Crack storage c, address to, uint8 prizeTier, uint256 typeId)
        private
        returns (uint8)
    {
        c.state = LibWorkshop.CRACK_WON;
        c.prizeTier = prizeTier;
        c.typeId = uint32(typeId);
        LibWorkshop.s().hatched += 1;
        LibWorkshop.consume(LibSendlingIds.eggId(c.eggTier), 1);
        emit WorkshopCrackWon(crackId, c.account, to, c.eggTier, prizeTier, typeId);
        return LibWorkshop.CRACK_WON;
    }

    /// @dev The rolled tier and every tier below it sold out: the egg is spent and pays what recycling a copy of the
    ///      rolled tier pays in Toy Pellets (less than that tier is worth), so an egg is never worth more than its row
    ///      says, whatever is sold out.
    function _paid(uint256 crackId, LibWorkshop.Crack storage c, address to, uint8 rolled) private returns (uint8) {
        uint256 amount = LibWorkshop.pelletYield(rolled);
        c.state = LibWorkshop.CRACK_PAID;
        c.prizeTier = rolled;
        c.returnReason = LibWorkshop.RETURN_SOLD_OUT;
        c.pellets = uint128(amount);
        LibWorkshop.consume(LibSendlingIds.eggId(c.eggTier), 1);
        LibWorkshop.mintMaterial(to, LibWorkshop.pelletsId(), amount, "Toy Pellets", "PELLET");
        emit WorkshopCrackPaid(crackId, c.account, to, c.eggTier, rolled, amount);
        return LibWorkshop.CRACK_PAID;
    }

    /// @dev One tier, among its first `n` types (the pool as the crack saw it), uniform among those in stock: up to
    ///      MAX_PROBES random draws over all `n`; if they only meet types out of stock, one draw among the types not
    ///      marked sold out, a type the wardrobe then says is sold out being marked and dropped and the draw repeated
    ///      among the rest (so the fallback is uniform too, never the first listed). A type restocked after the crack
    ///      (`restockSeq` above `seqAt`) doesn't count. A wardrobe that can't answer stops the pick (NO_ANSWER).
    function _pickIn(bytes32 seed, uint256 crackId, uint256 t, uint256 n, uint64 seqAt) private returns (uint8, uint256) {
        if (n == 0) return (NONE, 0);
        LibWorkshop.Storage storage st = LibWorkshop.s();
        uint32[] storage pool = st.pool[t];
        for (uint256 k; k < LibWorkshop.MAX_PROBES; ++k) {
            uint256 candidate = pool[LibRandom.fromSeed(seed, keccak256(abi.encode("workshop.crack.item", crackId, t, k)), n)];
            LibWorkshop.TypeInfo storage ti = st.types[candidate];
            if (ti.soldOut || ti.restockSeq > seqAt) continue;
            (bool ok, uint256 left) = LibWorkshop.mintable(candidate);
            if (!ok) return (NO_ANSWER, 0);
            if (left != 0) return (FOUND, candidate);
            ti.soldOut = true;
            emit WorkshopPoolSoldOut(uint8(t), candidate);
        }
        uint256[] memory open = new uint256[](n);
        uint256 m;
        for (uint256 i; i < n; ++i) {
            LibWorkshop.TypeInfo storage ti = st.types[pool[i]];
            if (!ti.soldOut && ti.restockSeq <= seqAt) open[m++] = pool[i];
        }
        while (m != 0) {
            uint256 j = LibRandom.fromSeed(seed, keccak256(abi.encode("workshop.crack.rest", crackId, t, m)), m);
            uint256 candidate = open[j];
            (bool ok, uint256 left) = LibWorkshop.mintable(candidate);
            if (!ok) return (NO_ANSWER, 0);
            if (left != 0) return (FOUND, candidate);
            st.types[candidate].soldOut = true;
            emit WorkshopPoolSoldOut(uint8(t), candidate);
            open[j] = open[--m];
        }
        return (NONE, 0);
    }
}
