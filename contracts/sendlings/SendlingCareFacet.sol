// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import "./libraries/LibSendling.sol";
import {SendlingPatRetired} from "./libraries/LibSendlingPlay.sol";

/**
 * @title SendlingCareFacet
 * @notice Life with a Sendling: pats (Friendship), skill points and respecs, XP from the Send Power its player
 *         earns, the owner's XP drops, its name, and which Sendling a Send ID plays as (contracts/sendlings/
 *         SENDLING.md). None of these moves SEND except a paid respec, so they resolve the Send ID with `actor()`
 *         and the game server may relay them; a paid respec asks for the wallet (`walletActor`), so a relay of
 *         one is refused.
 * @dev    The player of a Sendling is its holder's Send ID (a linked wallet or its vault holds it), or its renter
 *         while a rental runs. Pats, the active Sendling and XP claims are the player's; skill points, respecs
 *         and names are the holder's own, never while rented out. A pat streak's Prize Ticket is a bounded
 *         self-call of the optional prize draw module, whose failure never stops the pat.
 */
contract SendlingCareFacet is Guarded {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Retired (the owner, 2026-12-05): there is no pat. Frenship comes from playing: a point each UTC day the
    ///         Sendling's player earns game XP (`sendlingPlayCredit`, contracts/sendlings/SENDLINGSTATS.md "Frenship"). Kept
    ///         so a call from an old page is refused with a reason instead of finding no function.
    function sendlingPat(uint256) external pure returns (uint256) {
        revert SendlingPatRetired();
    }

    /// @notice Spends skill points on Energy, Grit, Moxie and Brains (`points[i]` added to each; a negative spend
    ///         costs its size too). The cost, Σ|points|, must fit the free points: floor(level / 3) less those
    ///         spent, and every trait it moves (rolled base and tint pack included) ends within 0..99. By its holder's Send
    ///         ID, not while rented out. Relayable.
    function sendlingSpendPoints(uint256 id, int16[4] calldata points) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        uint256 cost;
        for (uint256 i; i < 4; ++i) cost += points[i] < 0 ? uint256(-int256(points[i])) : uint256(int256(points[i]));
        if (cost == 0) revert SendlingNoPoints();
        uint256 total = LibSendling.skillPointsOf(r.xp);
        uint256 spent = r.spent;
        if (spent + cost > total) revert SendlingNotEnoughPoints(cost, total - spent);
        for (uint256 i; i < 4; ++i) r.skill[i] += int32(points[i]);
        int256[6] memory t = LibSendling.traitsOf(r);
        for (uint256 i; i < 4; ++i) if (points[i] != 0 && (t[i] < 0 || t[i] > 99)) revert SendlingTraitOutOfRange(i, t[i]);
        r.spent = uint32(spent + cost);
        emit ISendlingEvents.SendlingPointsSpent(id, points, spent + cost);
    }

    /// @notice Gives back every spent skill point: its traits are the rolled base and the tint pack it adopted with
    ///         again (both stored at adoption; the packs' effects are code, so no lever changes them). The first
    ///         respec of a Sendling is free (relayable); each one after costs the owner's respec fee in SEND, paid by
    ///         the calling wallet to the treasury, so it is the wallet's own call (a relay of it is refused). By its
    ///         holder's Send ID, not while rented out.
    function sendlingRespec(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        bool paid = r.respecs != 0;
        uint256 account = paid ? LibRhAccounts.walletActor() : LibRhAccounts.actor();
        LibRhAccounts.requireActive(account);
        LibSendling.requireHolder(account, id, r);
        if (r.spent == 0) revert SendlingNothingToRespec(id);
        uint256 fee = paid ? LibSendling.s().respecFee : 0;
        if (fee != 0) LibLedger.move(msg.sender, LibGuard.treasury(), LibLedger.SEND, fee);
        delete r.skill;
        r.spent = 0;
        r.respecs += 1;
        emit ISendlingEvents.SendlingRespecced(id, r.respecs, fee);
    }

    /// @notice Settles Sendling `id`'s ride-along XP; anyone may. Its rider (the Send ID that picked it as its
    ///         active Sendling) gained season XP in Season Hall since its snapshot; the Sendling gets that ×
    ///         rideAlongBps / 10,000 × (100 + its job bonus) / 100, whole seasons in between counted, at most 8 seasons
    ///         a settle; then the snapshot moves to now and the next ride period begins (its jobs' hero levels are
    ///         snapshotted too: each job pays that period at most the level its hero has now; `SendlingJobsFacet`). A
    ///         rider that no longer holds or rents it, or picked another,
    ///         is dropped and gets nothing more. It also runs at a pat, a treat, a change of active Sendling and a
    ///         Send-off. Earns Send Power when the rider itself settles and XP was added. Relayable.
    /// @return xp the XP added
    function sendlingSettleXp(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 xp) {
        LibSendling.recordIn(id, SL_ADOPTED);
        uint256 rider = LibSendling.s().riderOf[id];
        xp = LibSendling.settleRide(id);
        if (xp != 0 && rider != 0 && LibSendling.callerAccount() == rider) LibSendPower.earn(msg.sender, LibSendPower.SENDLING_SETTLE_XP, bytes32(0));
    }

    /// @notice Claims `xp` for Sendling `id` from owner XP drop `dropId`, listed for Send ID `account` (the leaf
    ///         `sendlingXpDropLeaf(account, id, xp)`, sorted-pair proof). Once per Sendling per drop, before the
    ///         deadline, within the leaf cap and what is left of the drop's budget. Anyone may send it: the XP
    ///         always goes to the Sendling the leaf names.
    function sendlingClaimXpDrop(uint256 dropId, uint256 account, uint256 id, uint256 xp, bytes32[] calldata proof) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        LibSendling.Storage storage st = LibSendling.s();
        if (dropId == 0 || dropId > st.dropCount) revert SendlingNoSuchDrop(dropId);
        SendlingXpDrop storage d = st.drops[dropId];
        if (d.closed || block.timestamp >= d.deadline) revert SendlingDropClosed(dropId);
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        if (st.dropClaimed[dropId][id]) revert SendlingDropClaimed(dropId, id);
        uint256 left = d.budget - d.paid;
        if (xp == 0 || xp > d.perClaimMax || xp > left) revert SendlingDropTooMuch(xp, d.perClaimMax, left);
        if (!LibSendling.verify(proof, d.root, LibSendling.dropLeaf(account, id, xp))) revert SendlingBadProof();
        st.dropClaimed[dropId][id] = true;
        d.paid += uint64(xp);
        d.claims += 1;
        LibSendling.addXp(id, r, xp, LibSendling.XP_DROP);
        emit ISendlingEvents.SendlingXpDropClaimed(dropId, id, account, xp);
    }

    /// @notice Names Sendling `id`: 1–25 bytes of printable ASCII, no `"` or `\`, no space at either end, no two spaces
    ///         in a row, no leading at-sign, no "sendrh" in any case (`LibSendling.validName`), unique
    ///         case-insensitively (A–Z), not a name the owner or a moderator cleared and blocked, and, once a moderator's
    ///         block is lifted, that name only for the Sendling it was cleared from (`SendlingNameHeld`, owner decision
    ///         7), until it takes it back, is sent off or the owner releases it. That Sendling takes its own held name
    ///         back whoever holds it; for any other, never a name a moderator wallet of the caller's Send ID cleared,
    ///         even once lifted (`SendlingNameYouCleared`). `sendlingNameAvailableFor` answers the same checks.
    ///         Renaming frees its old name; so does a Send-off. Updates the ledger's name for it. By its holder's Send ID,
    ///         not while rented out. Relayable.
    function sendlingName(uint256 id, string calldata name) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        bytes32 key = LibSendling.nameKey(name);
        LibSendling.Storage storage st = LibSendling.s();
        LibSendling.requireNameFree(name, key, account, id);
        if (st.nameHeldFor[key] != 0) delete st.nameHeldFor[key]; // back with its Sendling (or that one was sent off)
        if (r.nameKey != key) {
            if (r.nameKey != 0) delete st.nameOf[r.nameKey];
            st.nameOf[key] = id;
            r.nameKey = key;
        }
        LibLedger.setMeta(id, name, "SENDLING", 0);
        emit ISendlingEvents.SendlingNamed(id, name);
        LibSendPower.earn(msg.sender, LibSendPower.SENDLING_NAME, LibSendPower.ref1(id));
    }

    /// @notice Plays as Sendling `id` (0: none): one the caller's Send ID holds in a linked wallet or its vault and
    ///         has not rented out, or one it rents now. Picking it makes the account its rider: what the account's
    ///         previous Sendling and this one owe in ride-along XP is settled first, then the account's season XP is
    ///         snapshotted. `sendlingActiveOf` reads 0 again once the account no longer holds or rents it, or once its
    ///         next player picks it. Relayable.
    function sendlingSetActive(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        if (id != 0) {
            LibSendling.recordIn(id, SL_ADOPTED);
            LibSendling.requirePlayer(account, id);
        }
        LibSendling.startRide(account, id);
    }

    /// @dev A pat on a new UTC day extends the account's streak (or starts it again after a missed day); every 7th
    ///      day in a row earns a Prize Ticket through a bounded self-call whose result is ignored. Before the call
    ///      at least its allowance must be left, so a gas estimate always includes it (as LibSendPower.earn).
}
