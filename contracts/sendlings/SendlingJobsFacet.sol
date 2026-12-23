// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {LibKdHero} from "../kingdoms/libraries/LibKdHero.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibSendling.sol";

/**
 * @title SendlingJobsFacet
 * @notice A Sendling's Kingdoms heroes as its jobs, and treats (contracts/sendlings/SENDLING.md). Neither moves SEND,
 *         so both resolve the Send ID with `actor()` and the game server may relay them.
 * @dev    A job is not a binding: the hero is not locked or moved, it can be sold on its own, and the job counts only
 *         while the Sendling's holder also holds the hero (read from the ledger and Kingdoms' hero records). The best
 *         counting hero adds +2 % ride-along XP per level, at most +50 %, settled by ride period: each job's hero
 *         counts at the lower of its level when the ride period began and its level now; a hero the holder no longer
 *         holds, or held in a wallet linked after the period began, counts nothing for that period; a level-up or a
 *         newly linked wallet pays from the next period; anyone's `sendlingSettleXp` settles a period and starts the
 *         next. A treat is a ledger item
 *         (`LibSendlingIds.treatId(kind)`) the owner mints (a daily cap) or the prize draw hands out; feeding one
 *         burns it, so the supply really falls.
 */
contract SendlingJobsFacet is Guarded {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Gives Sendling `id` up to three Kingdoms heroes as its jobs (an empty list clears them). The caller's
    ///         Send ID holds the Sendling (not rented out) and each hero, in a linked wallet or its vault; no hero
    ///         twice. Nothing is locked: sell either and the job simply stops counting. Settles the ride period under
    ///         the old jobs and starts the next: each new job's hero counts at the lower of its level now and its level
    ///         at the next settle; a hero the holder no longer holds then, or holds in a wallet linked after now, counts
    ///         nothing for the period. Relayable.
    function sendlingSetJobs(uint256 id, uint256[] calldata heroIds) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requireHolder(account, id, r);
        if (heroIds.length > SL_MAX_JOBS) revert SendlingBadJobs();
        uint64[3] memory jobs;
        for (uint256 i; i < heroIds.length; ++i) {
            uint256 h = heroIds[i];
            if (h == 0 || h > type(uint64).max) revert SendlingBadJobs();
            for (uint256 k; k < i; ++k) if (heroIds[k] == h) revert SendlingBadJobs();
            if (!LibKdHero.exists(h) || !LibSendling.holds(account, LibKdHero.ledgerId(h))) revert SendlingNotYourHero(h);
            jobs[i] = uint64(h);
        }
        LibSendling.settleRide(id); // what it earned under the old jobs
        r.jobs = jobs;
        LibSendling.snapJobs(id); // the new period pays the new jobs at most the levels they have now
        emit ISendlingEvents.SendlingJobsSet(id, jobs);
    }

    /// @notice Feeds Sendling `id` one treat of `kind` (1 small XP +100, 2 big XP +500, 3 small Friendship +2, 4 big
    ///         Friendship +5), burning it: from the calling wallet, or (relayed) from the Send ID's vault. By its
    ///         player; at most 3 treats a Sendling a UTC day. Settles its ride-along XP first. Relayable.
    function sendlingFeedTreat(uint256 id, uint8 kind) external nonReentrant(MODULE) whenNotPaused(MODULE) {
        uint256 account = LibRhAccounts.activeActor();
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        LibSendling.requirePlayer(account, id);
        (uint256 xp, uint256 friendship) = LibSendling.treatEffect(kind);
        uint64 today = LibSendling.day();
        if (r.treatDay != today) {
            r.treatDay = today;
            r.treatsToday = 0;
        }
        if (r.treatsToday >= LibSendling.TREATS_PER_DAY) revert SendlingTreatCap(LibSendling.TREATS_PER_DAY);
        r.treatsToday += 1;
        address from = msg.sender == address(this) ? LibSendling.vaultOf(account) : msg.sender;
        uint256 treat = LibSendlingIds.treatId(kind);
        if (LibLedger.balanceOf(from, treat) == 0) revert SendlingNoTreat(kind);
        LibLedger.burn(from, treat, 1);
        LibSendling.settleRide(id);
        if (xp != 0) LibSendling.addXp(id, r, xp, LibSendling.XP_TREAT);
        if (friendship != 0) LibSendling.befriend(r, friendship);
        emit ISendlingEvents.SendlingTreatFed(id, account, kind);
    }
}
