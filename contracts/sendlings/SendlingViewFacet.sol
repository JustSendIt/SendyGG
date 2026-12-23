// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../ledger/LibLedger.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import {ISendlingView} from "./interfaces/ISendlings.sol";
import "./libraries/LibSendling.sol";

/// @notice Everything about one Sendling or Toy Box, as the game shows it.
struct SendlingInfo {
    uint256 id;
    uint256 serial;
    uint256 batch;
    uint8 status; // SL_* status
    address holder; // the ledger's holder (an escrow while listed or lent)
    uint256 holderAccount; // the Send ID whose linked wallet or vault holds it (0: none)
    uint256 player; // who plays it now: the renter while rented, else the holder's Send ID
    uint256 renter;
    uint64 rentUntil;
    bool rented;
    bool active; // it is its player's active Sendling
    uint256 rider; // the Send ID riding along on it (0: none)
    string name; // the ledger's name: its own, or "Sendling #<serial>"
    bool named;
    uint64 commitBlock;
    uint256 settleFrom; // the block settling works from (0 unless opening)
    uint256 rearms; // how many times its opening re-armed
    bytes32 seed;
    uint8 choice;
    uint8 tint;
    string tintName;
    uint8[6] base;
    int256[6] traits; // base + tint pack + skill points
    int256[6] shown; // traits plus what it wears
    uint256 shine; // Shine Score: its base Shine plus the Shine of what it wears
    uint256 wardrobeShine;
    uint256 baseShine; // its base rarity score, set by its base level (SENDLINGSTATS.md)
    uint256 friendship; // its pat points
    uint64 lastPat;
    uint256 nextPatAt;
    uint256 xp;
    uint256 level;
    uint256 levelXp; // where its level starts
    uint256 nextLevelXp; // where the next starts (0 at level 99)
    uint256 xpToNext; // 0 at level 99
    uint256 skillPoints; // floor(level / 3)
    uint256 spent;
    int32[4] skill;
    uint256 respecs;
    uint256 respecCost; // SEND its next respec costs
    uint256 fuel;
    uint256 fuelEarned; // module credits only (never a top-up or the stake)
    uint256 minFuel; // its stake: Fuel it keeps until a Send-off
    uint256 freeFuel; // Fuel above the stake
    uint64[3] jobs;
    uint256 jobBonus; // % of ride-along the pending settle pays (each job counting since the period began, at the lower of its level then and now)
    uint256 rideXp; // what a ride-along settle would add now
    uint256 treatsToday;
    uint64 adoptedAt;
    uint8 forced; // 255: the ten are free to pick; else the one choice a re-armed (lapsed) opening allows (last: positions stay)
}

/// @notice One of the ten Sendlings an opened Toy Box shows.
struct SendlingChoice {
    uint8 choice;
    uint8[6] base;
    uint8 tint;
    int256[6] traits; // base + tint pack
    uint256 shine; // its base Shine: its start level's (sendlingStatsChoicesOf has the level)
    uint256 minFuel; // the stake adopting it takes: the batch's unit × its Shine band
}

struct SendlingBatchView {
    uint256 id;
    uint32 maxSize;
    uint32 sold;
    uint32 claimed;
    uint256 left; // boxes it may still sell or grant
    uint16 tints;
    uint8 rule;
    bool open;
    uint128 price;
    uint128 stakeUnit;
    bool starter;
}

struct SendlingTintView {
    uint8 tint;
    string name;
    uint8 trait;
    int8 delta;
}

struct SendlingConfigView {
    bool initialized;
    uint256 batches;
    uint256 starterBatch;
    uint256 minted; // the last serial
    uint256 respecFee;
    uint256 rideAlongBps;
    uint256 fuelTotal;
    address escrow;
    uint256 escrowSend; // the escrow's ledger SEND (at least fuelTotal)
    uint256 drops;
    uint256 maxBuy;
    uint256 maxGrant;
    uint256 grantMax;
    uint256 grantDayCap;
    uint256 treatsPerDay;
    uint256 treatMintDayCap;
    uint256 treatsMintedToday;
}

struct SendlingTreatView {
    uint8 kind;
    string name;
    uint256 ledgerId;
    uint256 xp;
    uint256 friendship;
    uint256 supply;
}

struct SendlingRideView {
    uint256 rider;
    uint256 season; // the rider's snapshot
    uint256 seasonXp;
    uint256 gained; // season XP gained since (at most 8 seasons walked)
    uint256 bonus; // job bonus, %
    uint256 xp; // what a settle adds now
}

struct SendlingXpDropView {
    uint256 id;
    bytes32 root;
    uint64 deadline;
    uint32 perClaimMax;
    uint32 claims;
    uint64 budget;
    uint64 paid;
    bool closed;
    bool open; // claims are taken now
}

struct SendlingAccountView {
    uint256 account;
    uint256 active;
    bool starterClaimed;
    uint256 rideSeason; // its ride-along snapshot: the season
    uint256 rideSeasonXp; // and its season XP then
    uint256 streakDays; // days in a row with a pat (as of `streakDay`)
    uint64 streakDay;
    uint256 tickets; // Prize Tickets the streak has earned
    address vault;
}

/**
 * @title SendlingViewFacet
 * @notice The read side of the sendling module: the cross-module views (ISendlingView), a Sendling's whole record,
 *         an opened box's ten choices, what a Send ID holds, batches, tint packs, names, XP drops and the rules.
 */
contract SendlingViewFacet is ISendlingView {
    // ------------------------------------------------------------------
    // ISendlingView
    // ------------------------------------------------------------------

    /// @inheritdoc ISendlingView
    function sendlingActiveOf(uint256 account) external view returns (uint256 id) {
        return LibSendling.activeOf(account);
    }

    /// @inheritdoc ISendlingView
    function sendlingPlayerOf(uint256 id) external view returns (uint256 account) {
        if (!_exists(id)) return 0;
        return LibSendling.playerOf(id);
    }

    /// @inheritdoc ISendlingView
    function sendlingTraitsOf(uint256 id) external view returns (int256[6] memory traits) {
        (traits,) = LibSendling.wornTraitsOf(id, LibSendling.recordIn(id, SL_ADOPTED));
    }

    /// @inheritdoc ISendlingView
    function sendlingShineOf(uint256 id) external view returns (uint256 shine) {
        return LibSendling.shineOf(id, LibSendling.recordIn(id, SL_ADOPTED));
    }

    /// @inheritdoc ISendlingView
    function sendlingKeptShineOf(uint256 id) external view returns (uint256 shine) {
        return LibSendling.keptShineOf(id, LibSendling.recordIn(id, SL_ADOPTED));
    }

    /// @inheritdoc ISendlingView
    function sendlingStageOf(uint256 id) external view returns (uint8 stage) {
        if (!LibSendlingIds.isSendling(id)) return SL_NONE;
        return LibSendling.s().sendlings[id].status;
    }

    /// @inheritdoc ISendlingView
    function sendlingTravelHashOf(uint256 id) external view returns (bool readable, bytes32 hash, uint256 fuel) {
        return LibSendling.travelHashOf(id);
    }

    /// @inheritdoc ISendlingView
    function sendlingFriendshipOf(uint256 id) external view returns (uint256 friendship) {
        return LibSendling.friendshipOf(LibSendling.recordIn(id, SL_ADOPTED));
    }

    /// @inheritdoc ISendlingView
    function sendlingLevelOf(uint256 id) external view returns (uint256 xp, uint256 level) {
        xp = LibSendling.record(id).xp;
        level = LibSendling.levelOf(xp);
    }

    /// @inheritdoc ISendlingView
    function sendlingFuelEarnedOf(uint256 id) external view returns (uint256 total) {
        return LibSendling.s().sendlings[id].fuelEarned;
    }

    /// @inheritdoc ISendlingView
    /// @dev False for a sealed, opening or opened (not yet adopted) box, an unknown id, and a sent-off Sendling.
    function sendlingAdoptedOf(uint256 id) external view returns (bool) {
        return LibSendling.s().sendlings[id].status == SL_ADOPTED && LibSendlingIds.isSendling(id);
    }

    // ------------------------------------------------------------------
    // one Sendling
    // ------------------------------------------------------------------

    /// @notice Everything about Sendling or Toy Box `id` (a sent-off one shows status SL_SENT_OFF and little else).
    function sendlingInfo(uint256 id) external view returns (SendlingInfo memory v) {
        SendlingRecord storage r = LibSendling.s().sendlings[id];
        if (r.status == SL_NONE || !LibSendlingIds.isSendling(id)) revert SendlingNoSuch(id);
        v.id = id;
        v.serial = LibSendlingIds.serialOf(id);
        v.batch = r.batch;
        v.status = r.status;
        v.name = LibLedger.s().meta[id].name;
        if (r.status == SL_SENT_OFF) return v;
        v.holder = LibLedger.ownerOf(id);
        v.holderAccount = LibSendling.holderAccountOf(id);
        v.player = LibSendling.playerOf(id);
        v.renter = r.renter;
        v.rentUntil = r.rentUntil;
        v.rented = LibSendling.rented(r);
        v.named = r.nameKey != 0;
        v.commitBlock = r.commitBlock;
        if (r.status == SL_OPENING) v.settleFrom = uint256(r.commitBlock) + 2;
        v.rearms = r.rearms;
        v.forced = 255;
        if (r.rearms != 0 && (r.status == SL_OPENED || r.status == SL_ADOPTED)) {
            v.forced = uint8(LibSendling.forcedChoice(r.seed, LibSendling.s().batches[r.batch]));
        }
        v.seed = r.seed;
        if (r.status == SL_ADOPTED) _adopted(id, r, v);
    }

    /// @notice The ten Sendlings opened box `id` shows (its status is SL_OPENED, or SL_ADOPTED to see what it was
    ///         chosen from). A pure function of its seed and its batch's rule and tint packs.
    function sendlingChoices(uint256 id) external view returns (SendlingChoice[10] memory choices) {
        SendlingRecord storage r = LibSendling.record(id);
        if (r.status != SL_OPENED && r.status != SL_ADOPTED) revert SendlingBadStatus(id, r.status, SL_OPENED);
        SendlingBatch storage b = LibSendling.s().batches[r.batch];
        for (uint256 i; i < SL_CHOICES; ++i) {
            (uint8[6] memory base, uint8 tint) = LibSendling.roll(r.seed, i, b.rule, b.tints);
            int256[6] memory t = LibSendling.tinted(base, tint);
            uint256 shine = LibSendling.choiceShine(r.seed, i);
            choices[i] = SendlingChoice({choice: uint8(i), base: base, tint: tint, traits: t, shine: shine, minFuel: b.stakeUnit * LibSendling.stakeBand(shine)});
        }
    }

    function sendlingFuelOf(uint256 id) external view returns (uint256) {
        return LibSendling.s().sendlings[id].fuel;
    }

    /// @notice The skill points of `id`: (all it has by level, spent, free).
    function sendlingSkillPointsOf(uint256 id) external view returns (uint256 total, uint256 spent, uint256 free) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        total = LibSendling.skillPointsOf(r.xp);
        spent = r.spent;
        free = total > spent ? total - spent : 0;
    }

    // ------------------------------------------------------------------
    // a Send ID
    // ------------------------------------------------------------------

    /// @notice The boxes and Sendlings `account` holds (in a linked wallet or its vault), scanning at most `limit`
    ///         (≤ 1,000) serials from `fromSerial`. `next` is the serial to go on from (0: the scan is done).
    function sendlingIdsOf(uint256 account, uint256 fromSerial, uint256 limit) external view returns (uint256[] memory ids, uint256 next) {
        uint256 last = LibSendling.s().serials;
        if (fromSerial == 0) fromSerial = 1;
        if (limit > LibSendling.SCAN_MAX) limit = LibSendling.SCAN_MAX;
        uint256 end = fromSerial + limit;
        if (end > last + 1) end = last + 1;
        uint256[] memory found = new uint256[](end > fromSerial ? end - fromSerial : 0);
        uint256 n;
        for (uint256 serial = fromSerial; serial < end; ++serial) {
            uint256 id = LibSendlingIds.sendlingId(serial);
            if (LibSendling.holds(account, id)) found[n++] = id;
        }
        assembly ("memory-safe") {
            mstore(found, n)
        }
        ids = found;
        next = end <= last ? end : 0;
    }

    function sendlingAccount(uint256 account) external view returns (SendlingAccountView memory v) {
        LibSendling.Storage storage st = LibSendling.s();
        v.account = account;
        v.active = LibSendling.activeOf(account);
        v.starterClaimed = st.starterClaimed[account];
        SendlingRide storage ride = st.rides[account];
        v.rideSeason = ride.season;
        v.rideSeasonXp = ride.seasonXp;
        SendlingStreak storage k = st.streaks[account];
        v.streakDays = k.day + 1 >= LibSendling.day() ? k.days_ : 0;
        v.streakDay = k.day;
        v.tickets = k.tickets;
        v.vault = LibSendling.vaultOf(account);
    }

    /// @notice Sendling `id`'s ride-along now: its rider and the rider's snapshot, the season XP gained since, the job
    ///         bonus and what `sendlingSettleXp` would add (0 when the rider no longer plays it).
    function sendlingRideAlongOf(uint256 id) external view returns (SendlingRideView memory v) {
        (v.rider, v.gained, v.bonus, v.xp,,) = LibSendling.ridePending(id);
        SendlingRide storage ride = LibSendling.s().rides[v.rider];
        v.season = ride.season;
        v.seasonXp = ride.seasonXp;
    }

    /// @notice Sendling `id`'s hero jobs, which of them count for the ride period running now (its holder holds the
    ///         hero and it has stayed with the holder's Send ID since the period began), and the bonus that period's
    ///         settle pays (`sendlingRideAlongOf(id).bonus`; with no rider, what a period starting now would get).
    function sendlingJobsOf(uint256 id) external view returns (uint64[3] memory heroIds, bool[3] memory counting, uint256 bonus) {
        heroIds = LibSendling.s().sendlings[id].jobs;
        uint256 since = _periodStart(id);
        for (uint256 i; i < SL_MAX_JOBS; ++i) counting[i] = heroIds[i] != 0 && LibSendling.jobCountsSince(id, heroIds[i], since);
        bonus = LibSendling.pendingBonus(id);
    }

    /// @dev When the running ride period on `id` began (now, with no rider).
    function _periodStart(uint256 id) private view returns (uint256) {
        LibSendling.Storage storage st = LibSendling.s();
        uint256 rider = st.riderOf[id];
        if (rider == 0 || st.active[rider] != id) return block.timestamp;
        return st.rides[rider].at;
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    function _exists(uint256 id) private view returns (bool) {
        uint8 st = LibSendling.s().sendlings[id].status;
        return st != SL_NONE && st != SL_SENT_OFF && LibSendlingIds.isSendling(id);
    }

    function _adopted(uint256 id, SendlingRecord storage r, SendlingInfo memory v) private view {
        v.choice = r.choice;
        v.tint = r.tint;
        v.tintName = LibSendling.tintName(r.tint);
        v.base = r.base;
        v.traits = LibSendling.traitsOf(r);
        v.baseShine = LibSendling.baseShineOf(id, r);
        (v.shown, v.wardrobeShine) = LibSendling.wornTraitsOf(id, r);
        v.shine = v.baseShine + v.wardrobeShine;
        v.active = v.player != 0 && LibSendling.activeOf(v.player) == id;
        v.rider = LibSendling.s().riderOf[id];
        v.friendship = LibSendling.friendshipOf(r);
        v.lastPat = r.lastPat;
        v.nextPatAt = uint256(r.lastPat) + LibSendling.PAT_GAP;
        _levels(r, v);
        v.respecs = r.respecs;
        v.respecCost = r.respecs == 0 ? 0 : LibSendling.s().respecFee;
        v.fuel = r.fuel;
        v.fuelEarned = r.fuelEarned;
        v.minFuel = r.minFuel;
        v.freeFuel = r.fuel > r.minFuel ? r.fuel - r.minFuel : 0;
        v.jobs = r.jobs;
        v.jobBonus = LibSendling.pendingBonus(id); // what the pending settle pays (sendlingRideAlongOf's bonus)
        (,,, v.rideXp,,) = LibSendling.ridePending(id);
        v.treatsToday = r.treatDay == LibSendling.day() ? r.treatsToday : 0;
        v.adoptedAt = r.adoptedAt;
    }

    function _levels(SendlingRecord storage r, SendlingInfo memory v) private view {
        v.xp = r.xp;
        v.level = LibSendling.levelOf(v.xp);
        v.levelXp = LibSendling.xpForLevel(v.level);
        v.nextLevelXp = v.level < SL_MAX_LEVEL ? LibSendling.xpForLevel(v.level + 1) : 0;
        v.xpToNext = LibSendling.xpToNext(v.xp);
        v.skillPoints = LibSendling.skillPointsOf(v.xp);
        v.spent = r.spent;
        v.skill = r.skill;
    }
}
