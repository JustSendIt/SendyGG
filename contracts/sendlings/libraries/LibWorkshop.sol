// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibSeasons} from "../../seasons/libraries/LibSeasons.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {ISendlingView, ISendlingHooks, IWardrobeHooks} from "../interfaces/ISendlings.sol";

/// @notice A wardrobe type as the workshop knows it (its slot and tier, from the wardrobe catalogue).
struct WorkshopTypeView {
    uint256 typeId;
    uint8 slot; // 0 head, 1 eyes, 2 face, 3 body, 4 hand, 5 handLeft, 6 pet, 7 backdrop
    uint8 tier; // 0 common .. 5 cosmic
    bool set;
    bool eggPrize; // a Capsule Egg may hatch it
    uint256 stock; // recycled copies in the workshop's escrow, waiting for a build
    uint256 pellets; // Toy Pellets a build of it takes
    bool spark; // a build of it also takes a Sendy Spark (pets and the top two tiers)
    uint256 coreId; // the Spring Core a build of it takes (and a recycle of it yields)
    uint256 blueprintId;
    bool soldOut; // an egg prize a settle found sold out: skipped by every pick until it is restocked (`workshopRestock`, a re-arm, or a settle whose tier has nothing else in stock for its crack and finds the wardrobe can mint it again)
    uint64 restockedAt; // the crack count at its last restock, for reference only: what a crack may hatch goes by restockSeq
    uint64 restockSeq; // the workshop's restock counter at its last restock: a crack armed before it (its seqAt below) skips it in its tier's first pick, and counts it, like a still-marked prize, only in that tier's stale re-pick when the tier has nothing else in stock for the crack (U7)
}

/// @notice One build in the queue.
struct WorkshopBuildView {
    uint256 id;
    uint256 account; // the builder's Send ID
    address wallet; // the wallet that paid the materials: the copy (or the refund) goes here while it is linked
    uint256 typeId;
    uint8 tier;
    uint8 state; // BUILD_OPEN, BUILD_DELIVERED or BUILD_REFUNDED
    bool spark;
    uint256 pellets;
    uint64 startedAt;
    uint64 readyAt;
    bool ready; // open and its time is up: claimable now
    uint256 rushedSeconds;
    uint256 rushPaid; // SEND paid to the treasury to skip them
    bool fromStock; // delivered from the workshop's stock (else minted within the type's cap)
}

/// @notice One Capsule Egg being cracked.
struct WorkshopCrackView {
    uint256 id;
    uint256 account;
    address wallet; // the wallet the egg came from: the prize (or the egg) goes back here
    uint8 eggTier;
    uint8 state; // CRACK_PENDING, CRACK_WON, CRACK_RETURNED or CRACK_PAID
    uint64 commitBlock;
    uint16 rearms; // times a lapsed crack waiting for stock was re-armed from a fresh block once stock came back
    uint16[6] row; // the tier table it rolls, fixed when it was cracked
    uint8 prizeTier; // the tier it hatched (won only)
    uint256 typeId; // the item it hatched (won only)
    uint8 returnReason; // RETURN_* (returned only)
    bool settleable; // pending and a block past its commit's next block: settle now
    bool rearmDue; // pending and its block hash is gone: a settle hatches its row's lowest tier, or it waits while that tier has no stock (only the game's operator or the owner re-arms a waiting crack)
    bool lapsed; // its seed block was missed once: it hatches its row's lowest tier, never a roll (it waits while that tier has no stock)
    uint256 pellets; // Toy Pellets it paid (paid only: its rolled tier and every tier below were sold out)
    uint64 seqAt; // the workshop's restock counter when it was cracked or last re-armed: a prize restocked later (its restockSeq above this) is skipped by its tier's first pick, and counted, like a still-marked prize, only by that tier's stale re-pick when the tier has nothing else in stock for the crack (U7)
}

/// @notice A Send ID's Tinkering skill and its Capsule Egg progress.
struct WorkshopTinkerView {
    uint256 account;
    uint256 xp;
    uint256 level; // 1..30
    uint256 nextLevelXp; // XP the next level needs (0 at level 30)
    uint256 timeMul1000; // a build takes base × this / 1000
    uint256[6] eggProgress; // basis points toward the next Capsule Egg of each tier (10,000 hatches one)
    uint256 openBuilds;
}

struct WorkshopConfigView {
    uint256 cutBps; // the share of a recycle's Toy Pellets never minted
    uint256[6] eggBps; // Capsule Egg progress per copy recycled, by tier (10,000 = one egg)
    uint256[6] buildTime; // seconds, by tier, before the Tinkering discount
    uint256[6] pelletCost; // Toy Pellets a build takes, by tier
    uint256[6] pelletYield; // Toy Pellets a recycle gives, by tier (cost minus the cut)
    uint256 rushRate; // SEND wei per second skipped
    uint16[6][6] eggTable; // [egg tier][prize tier] in basis points, each row 10,000
    uint256[6] poolSize; // item types a Capsule Egg of each prize tier can hatch
    uint256 typeCount;
    address escrow;
    address treasury;
    uint256 maxOpenBuilds;
    uint256 maxRecycle;
    uint256[6] eggBpsLimit; // the most egg progress a copy of each tier may earn at this cut and egg table (the loop rule)
    uint256[6] eggWorthMax; // the most a tier's egg row may be worth (Σ row × pelletCost): at its yield now and at every yield and cut its egg progress was ever earned at
}

error WorkshopAlreadyInitialized();
error WorkshopUnknownType(uint256 typeId);
/// @notice Recycle between 1 and `max` copies a call.
error WorkshopBadAmount(uint256 amount, uint256 max);
/// @notice A Send ID has at most `max` builds in the queue at once.
error WorkshopTooManyBuilds(uint256 account, uint256 max);
error WorkshopNoSuchBuild(uint256 id);
error WorkshopNotYourBuild(uint256 id, uint256 account);
error WorkshopBuildNotOpen(uint256 id);
/// @notice The build is still in the workshop: claim it from `readyAt` (or rush it).
error WorkshopNotReady(uint256 id, uint64 readyAt);
error WorkshopNothingToRush(uint256 id);
/// @notice `maxSend` buys less than one second at the rush rate.
error WorkshopRushTooSmall(uint256 maxSend, uint256 rate);
error WorkshopNoSuchCrack(uint256 id);
error WorkshopCrackNotPending(uint256 id);
/// @notice A crack settles from the block after its commit's next block.
error WorkshopTooEarly(uint256 id, uint256 settleFrom);
error WorkshopBadTier(uint256 tier);
/// @notice Only the workshop's own items (Toy Pellets, Blueprints, Spring Cores, Capsule Eggs, Sendy Sparks) move here.
error WorkshopNotWorkshopItem(uint256 id);
error WorkshopNotYourWallet(address wallet);
/// @notice Only a sold-out egg prize the wardrobe can mint again is restocked.
error WorkshopNotRestockable(uint256 typeId);
/// @notice A crack whose seed block was missed never gives its egg back: it hatches its row's lowest tier, and while
///         that tier has no stock (or the wardrobe can't mint), it waits, still cracked, until a raised cap or a new egg
///         prize gives it stock and the game's operator (its keeper) or the owner re-arms it. Also a re-armed crack
///         whose fresh block lapsed too, until the operator re-arms it again.
error WorkshopCrackWaiting(uint256 id);
/// @notice An owner setting would make recycle → build → recycle pay: a recycle of a copy of `tier` would earn Capsule
///         Egg progress worth more than the Toy Pellets the cut keeps. `eggBps` is what was asked, `limit` the most
///         that tier's progress may be at this cut and egg table (`workshopConfig().eggBpsLimit`).
error WorkshopEggLoopPays(uint256 tier, uint256 eggBps, uint256 limit);
/// @notice An egg row would make eggs already earned (or progress toward them) worth more than the loop rule allowed
///         when they were earned: `worth` is the row's Σ row × pelletCost, `maxWorth` the most it may be at every egg
///         yield and cut that tier's eggs were ever earned under (`workshopConfig().eggWorthMax`).
error WorkshopEggTableTooRich(uint256 eggTier, uint256 worth, uint256 maxWorth);
error WorkshopBadConfig();
/// @notice A type's slot and tier are set once and never changed.
error WorkshopTypeAlreadySet(uint256 typeId);
error WorkshopBadType(uint256 typeId, uint256 slot, uint256 tier);
error WorkshopLengthMismatch();
error WorkshopBatchTooLarge(uint256 size, uint256 max);
/// @notice A tier's Capsule Egg pool holds at most POOL_MAX types.
error WorkshopPoolFull(uint256 tier);
error WorkshopNothingToSweep(uint256 id);
/// @notice Too little gas was left for a soft call's allowance: send the action with a higher gas limit.
error WorkshopNeedsGas(uint256 gasLeft, uint256 needed);

/// @notice Events of the Toy Workshop.
interface IWorkshopEvents {
    event WorkshopTypeSet(uint256 indexed typeId, uint8 slot, uint8 tier, bool eggPrize);
    event WorkshopRecycled(
        uint256 indexed account, address indexed wallet, uint256 indexed typeId, uint256 amount, uint256 pellets, uint256 eggs
    );
    event WorkshopBuildQueued(
        uint256 indexed buildId, uint256 indexed account, uint256 indexed typeId, address wallet, uint64 readyAt, bool spark
    );
    event WorkshopBuildRushed(uint256 indexed buildId, uint256 indexed account, uint256 seconds_, uint256 cost, uint64 readyAt);
    event WorkshopBuildDelivered(uint256 indexed buildId, uint256 indexed account, address indexed to, uint256 typeId, bool fromStock);
    /// @notice Neither a copy in stock nor a mint within the cap: every material went back.
    event WorkshopBuildRefunded(uint256 indexed buildId, uint256 indexed account, address indexed to, uint256 typeId);
    event WorkshopTinkerXp(uint256 indexed account, uint256 gained, uint256 total, uint256 level);
    /// @notice The builder's active Sendling's XP grant failed or there was none: the build stands.
    event WorkshopSendlingXpSkipped(uint256 indexed account, uint256 indexed sendlingId, uint256 xp);
    event WorkshopCrackCommitted(uint256 indexed crackId, uint256 indexed account, address wallet, uint8 eggTier, uint64 commitBlock);
    event WorkshopCrackRearmed(uint256 indexed crackId, uint64 commitBlock, uint16 rearms);
    event WorkshopCrackWon(
        uint256 indexed crackId, uint256 indexed account, address indexed to, uint8 eggTier, uint8 prizeTier, uint256 typeId
    );
    event WorkshopCrackReturned(uint256 indexed crackId, uint256 indexed account, address indexed to, uint8 eggTier, uint8 reason);
    /// @notice An on-time crack whose rolled tier and every tier below it had nothing the wardrobe can mint (a tier's
    ///         stale sell-out is restocked and picked from first): the egg is spent and pays the Toy Pellets recycling a copy
    ///         of the rolled tier would (never the egg back, so it can't be re-rolled).
    event WorkshopCrackPaid(
        uint256 indexed crackId, uint256 indexed account, address indexed to, uint8 eggTier, uint8 rolledTier, uint256 pellets
    );
    /// @notice A recycle earned no Capsule Egg progress: its tier's egg row's lowest prize tier is sold out, until a
    ///         restock. An egg earned then could only roll down below its row (or pay Pellets) on a roll of that tier, and
    ///         a lapse of it would wait: a lapse takes only its row's lowest tier and waits while it has no stock (U24).
    event WorkshopEggsHeld(uint256 indexed account, uint8 indexed tier, uint8 prizeTier);
    /// @notice A type's copies are all minted: every pick skips it until it is restocked (it stays in its pool's list):
    ///         by `workshopRestock`, by the operator's re-arm of a waiting crack, or by a settle whose tier has nothing
    ///         else in stock for its crack, once the owner raised its cap (`WorkshopPoolRestocked`).
    event WorkshopPoolSoldOut(uint8 indexed tier, uint256 indexed typeId);
    /// @notice A sold-out egg prize the wardrobe can mint again was restocked (its `restockSeq` is the workshop's restock
    ///         counter now): a crack cracked or re-armed after this (its `seqAt` at or above that counter) may hatch it in
    ///         any pick. A crack armed before skips it in its tier's first pick, and counts it only in that tier's stale
    ///         re-pick (the tier has nothing else in stock for the crack), exactly as it counts a prize still marked sold
    ///         out that the wardrobe can mint (U7): so nobody can change a pending pick by restocking. `afterCrack` is the
    ///         crack count at the restock, for reference.
    event WorkshopPoolRestocked(uint8 indexed tier, uint256 indexed typeId, uint256 afterCrack);
    /// @notice A crack whose seed block was missed hatched its row's lowest tier (`tier`).
    event WorkshopCrackLapsed(uint256 indexed crackId, uint8 tier);
    /// @notice Copies of the Send ID's vault went to one of its own wallets.
    event WorkshopWithdrawn(uint256 indexed account, uint256 indexed id, address wallet, uint256 amount);
    event WorkshopCutSet(uint256 bps);
    event WorkshopEggYieldSet(uint8 indexed tier, uint256 bps);
    event WorkshopEggTableSet(uint8 indexed eggTier, uint16[6] row);
    event WorkshopBuildTimesSet(uint32[6] seconds_);
    event WorkshopRushRateSet(uint256 sendPerSecond);
    event WorkshopStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibWorkshop
 * @notice State of the Toy Workshop (`workshop`, contracts/sendlings/WORKSHOP.md): recycling wardrobe copies into
 *         materials, building copies from materials over time, Tinkering, rushing, and cracking Capsule Eggs.
 * @dev    The escrow (`escrow()`) holds exactly `booked[id]` of every id the books keep: the recycled copies
 *         waiting as stock, the materials of open builds and the eggs being cracked. Anything above that reached
 *         it by a plain transfer and is the owner's to sweep to the treasury. The workshop mints only its own
 *         materials (Toy Pellets, Spring Cores, Capsule Eggs, Blueprints) and never SEND; wardrobe copies come
 *         from stock or from the wardrobe module's diamond-only `wardrobeMintFor`, within the type's cap.
 */
library LibWorkshop {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.workshop")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xe596f77a40b352bbe779d85913aae1ee529ed16b1ca7d63d331b8891c0d3fb00;

    /// @dev Pause key, reentrancy lock and escrow of the module.
    bytes32 internal constant MODULE = "sendlings.workshop";

    uint256 internal constant TIERS = 6;
    uint256 internal constant SLOTS = 8;
    uint8 internal constant SLOT_HAND = 4;
    uint8 internal constant SLOT_HAND_LEFT = 5; // shares the hand's Spring Core
    uint8 internal constant SLOT_PET = 6;
    uint8 internal constant SPARK_TIER = 4; // legendary and cosmic builds take a Sendy Spark (pets always do)
    uint256 internal constant MAX_TYPE_ID = 0xFFFF; // Blueprint ids are BLUEPRINT_BASE | typeId

    uint256 internal constant MAX_RECYCLE = 25;
    uint256 internal constant MAX_OPEN_BUILDS = 8;
    uint256 internal constant MAX_TYPES_BATCH = 100;
    uint256 internal constant POOL_MAX = 128;
    /// @dev Random draws a settlement makes in a tier before it walks the tier's list in order (so a tier with any
    ///      type left is always found, and the draws stay uniform among what is left).
    uint256 internal constant MAX_PROBES = 16;

    uint256 internal constant MIN_CUT = 500;
    uint256 internal constant MAX_CUT = 5_000;
    uint256 internal constant DEFAULT_CUT = 1_000;
    uint256 internal constant MAX_EGG_BPS = 5_000;
    uint256 internal constant MIN_BUILD_TIME = 10 minutes;
    uint256 internal constant MAX_BUILD_TIME = 400 days;
    uint256 internal constant MIN_RUSH_RATE = 1e15; // 0.001 SEND a second
    uint256 internal constant MAX_RUSH_RATE = 1_000e18;
    uint256 internal constant DEFAULT_RUSH_RATE = 1e17; // 0.1 SEND a second

    /// @dev Gas each soft self-call gets, exactly, and what must be left for it (63/64 rule plus margin).
    uint256 internal constant MINT_GAS = 500_000;
    uint256 internal constant GRANT_GAS = 300_000;
    uint256 internal constant VIEW_GAS = 60_000;

    uint8 internal constant BUILD_OPEN = 1;
    uint8 internal constant BUILD_DELIVERED = 2;
    uint8 internal constant BUILD_REFUNDED = 3;

    uint8 internal constant CRACK_PENDING = 1;
    uint8 internal constant CRACK_WON = 2;
    uint8 internal constant CRACK_RETURNED = 3;
    uint8 internal constant CRACK_PAID = 4; // its rolled tier and every tier below were sold out: paid in Toy Pellets

    uint8 internal constant RETURN_SOLD_OUT = 1; // the rolled tier and every tier below it are sold out (now paid, CRACK_PAID)
    uint8 internal constant RETURN_MINT_FAILED = 2; // the wardrobe module is missing, paused, refused the mint or can't answer
    // 3 was RETURN_STALE (round 4's egg back for a stale sell-out), retired by U7: nothing emits it now, a stale
    // sell-out is restocked and the same roll picks again

    bytes32 internal constant XP_REASON = "workshop.build";

    struct TypeInfo {
        uint8 slot;
        uint8 tier;
        bool set;
        bool eggPrize;
        bool soldOut; // an egg prize a settle found sold out: every pick skips it until it is restocked (WorkshopTypeView.soldOut)
        uint64 restockedAt; // st.crackCount when it was last restocked, for reference only (restockSeq is the rule)
        uint64 restockSeq; // st.restockSeq at its last restock: a crack armed before it (seqAt below) skips it in its tier's first pick; that tier's stale re-pick counts it like a still-marked prize (U7)
    }

    struct Build {
        uint64 account;
        uint64 startedAt;
        uint64 readyAt;
        uint32 typeId;
        uint8 tier;
        uint8 state;
        bool spark;
        bool fromStock;
        address wallet;
        uint128 pellets;
        uint64 rushedSeconds;
        uint256 rushPaid;
    }

    struct Crack {
        uint64 account;
        uint64 commitBlock;
        uint8 eggTier;
        uint8 state;
        uint8 prizeTier;
        uint8 returnReason;
        uint16 rearms;
        uint32 typeId;
        address wallet;
        uint16[6] row;
        uint16[6] poolLen; // each tier's pool length when it was cracked (or re-armed): types added later never reach it
        uint64 seqAt; // st.restockSeq when it was cracked (or re-armed): a type restocked later is skipped by its tier's first pick, counted only by that tier's stale re-pick (U7)
        bool lapsed; // its seed block was missed: it hatches its row's lowest tier, never a roll (waits while it has no stock)
        uint128 pellets; // Toy Pellets paid (CRACK_PAID)
    }

    /// @custom:storage-location erc7201:send.sendlings.workshop
    struct Storage {
        bool initialized;
        uint16 cutBps;
        uint16[6] eggBps;
        uint32[6] buildTime;
        uint16[6][6] eggTable;
        uint256 rushRate;
        uint256 typeCount;
        mapping(uint256 => TypeInfo) types;
        mapping(uint256 => uint32[]) pool; // prize tier → wardrobe types a Capsule Egg may hatch (only ever appended)
        mapping(uint256 => uint256) stock; // wardrobe type → recycled copies in the escrow
        mapping(uint256 => uint256) booked; // ledger id → what the books hold of it in the escrow
        mapping(uint256 => uint256) tinkerXp; // Send ID → Tinkering XP
        mapping(uint256 => uint256[6]) eggProgress; // Send ID → basis points toward the next egg, by tier
        uint256 buildCount;
        mapping(uint256 => Build) builds;
        mapping(uint256 => uint256[]) openBuilds; // Send ID → its open build ids
        uint256 crackCount;
        mapping(uint256 => Crack) cracks;
        uint256 recycled; // copies recycled, all time
        uint256 delivered; // builds delivered, all time
        uint256 hatched; // Capsule Eggs that hatched an item, all time
        uint256 rushPaid; // SEND paid to rush, all time
        uint64 restockSeq; // restocks, all time (a crack records it, so a later restock never changes its pick)
        uint256[6] eggRatioHw; // the most eggBps × 1e18 / cut any of each tier's egg progress was earned at (bounds its egg rows)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    // ------------------------------------------------------------------
    // the tables
    // ------------------------------------------------------------------

    /// @notice Toy Pellets a build of tier `tier` takes.
    function pelletCost(uint256 tier) internal pure returns (uint256) {
        if (tier == 0) return 100;
        if (tier == 1) return 300;
        if (tier == 2) return 1_300;
        if (tier == 3) return 5_300;
        if (tier == 4) return 25_000;
        return 130_000;
    }

    /// @notice Toy Pellets one recycled copy of tier `tier` gives: the build cost minus the owner's cut.
    function pelletYield(uint256 tier) internal view returns (uint256) {
        return (pelletCost(tier) * (10_000 - cutOf())) / 10_000;
    }

    /// @notice Tinkering XP for recycling one copy of tier `tier` (half a build's).
    function recycleXp(uint256 tier) internal pure returns (uint256) {
        return buildXp(tier) / 2;
    }

    /// @notice Tinkering XP for a delivered build of tier `tier`.
    function buildXp(uint256 tier) internal pure returns (uint256) {
        if (tier == 0) return 4;
        if (tier == 1) return 12;
        if (tier == 2) return 52;
        if (tier == 3) return 212;
        if (tier == 4) return 1_000;
        return 5_200;
    }

    /// @notice XP a delivered build of tier `tier` grants the builder's active Sendling.
    function sendlingXp(uint256 tier) internal pure returns (uint256) {
        if (tier == 0) return 10;
        if (tier == 1) return 25;
        if (tier == 2) return 50;
        if (tier == 3) return 100;
        if (tier == 4) return 200;
        return 400;
    }

    /// @notice The Tinkering level (1..30) of `xp`: how many of the thresholds it has reached.
    function levelOf(uint256 xp) internal pure returns (uint256 level) {
        uint32[30] memory t = thresholds();
        for (level = 1; level < 30 && xp >= t[level]; ++level) {}
    }

    /// @notice XP each Tinkering level starts at (level 1 at 0, level 30 at 677,616: about 8 × 1.4^L).
    function thresholds() internal pure returns (uint32[30] memory) {
        return [
            uint32(0), 16, 38, 69, 113, 174, 259, 378, 544, 776,
            1_100, 1_554, 2_189, 3_078, 4_323, 6_066, 8_506, 11_922, 16_704, 23_398,
            32_769, 45_889, 64_256, 89_970, 125_970, 176_369, 246_928, 345_710, 484_004, 677_616
        ];
    }

    /// @notice A build at Tinkering level `level` takes base × this / 1000 (about 0.97^(L−1); level 30: 41.3 %).
    function timeMul(uint256 level) internal pure returns (uint256) {
        uint16[30] memory m = [
            uint16(1000), 970, 941, 913, 885, 859, 833, 808, 784, 760,
            737, 715, 694, 673, 653, 633, 614, 596, 578, 561,
            544, 527, 512, 496, 481, 467, 453, 439, 426, 413
        ];
        return m[level == 0 ? 0 : level > 30 ? 29 : level - 1];
    }

    function cutOf() internal view returns (uint256) {
        uint256 c = s().cutBps;
        return c == 0 ? DEFAULT_CUT : c;
    }

    function rushRateOf() internal view returns (uint256) {
        uint256 r = s().rushRate;
        return r == 0 ? DEFAULT_RUSH_RATE : r;
    }

    /// @notice The default base build times: the original's block counts at two seconds a block.
    function defaultBuildTimes() internal pure returns (uint32[6] memory) {
        return [uint32(65_844), 197_530, 592_592, 1_777_778, 5_333_334, 16_000_000];
    }

    /// @notice The default Capsule Egg progress per copy recycled, by tier: about 85 % of what the loop rule allows at
    ///         the default 10 % cut and the default egg table (`eggBpsLimit`: 699, 1,033, 1,427, 1,754, 2,179, 2,495),
    ///         so recycle → build → recycle always costs more than its eggs are worth (WORKSHOP.md "Capsule Eggs").
    function defaultEggBps() internal pure returns (uint16[6] memory) {
        return [uint16(600), 875, 1_200, 1_500, 1_850, 2_100];
    }

    /// @notice What a Capsule Egg hatching by `row` is worth, in Toy Pellets × 10,000: the Pellets building what it
    ///         hatches would take, weighted by the row's chances (Σ row[p] × pelletCost(p)).
    function eggWorth(uint16[6] memory row) internal pure returns (uint256 w) {
        for (uint256 p; p < TIERS; ++p) w += uint256(row[p]) * pelletCost(p);
    }

    /// @notice The most Capsule Egg progress (basis points of an egg) one recycled copy of `tier` may earn at cut
    ///         `cut` with that tier's egg row: progress × the egg's worth must stay below the Pellets the cut keeps
    ///         (cut × pelletCost(tier)), so a recycle's Pellets plus its egg progress are always worth less than
    ///         the build that returns the copy, and recycle → build → recycle never pays, whoever recycles next.
    function eggBpsLimit(uint256 tier, uint256 cut, uint16[6] memory row) internal pure returns (uint256) {
        uint256 w = eggWorth(row);
        if (w == 0) return MAX_EGG_BPS;
        uint256 limit = (cut * pelletCost(tier) * 10_000 - 1) / w;
        return limit > MAX_EGG_BPS ? MAX_EGG_BPS : limit;
    }

    /// @notice Refuses settings under which the recycle → build loop would pay in Capsule Eggs (every tier, at the
    ///         cut and egg tables now in storage): the owner's levers (cut, egg yield, egg table) all check it.
    function requireLoopCostsMore() internal view {
        Storage storage st = s();
        uint256 cut = cutOf();
        for (uint256 t; t < TIERS; ++t) {
            uint256 limit = eggBpsLimit(t, cut, st.eggTable[t]);
            if (st.eggBps[t] > limit) revert WorkshopEggLoopPays(t, st.eggBps[t], limit);
        }
    }

    /// @notice `tier`'s egg yield over the cut now, × 1e18 and rounded up: what one Pellet the cut keeps buys in egg
    ///         progress. An egg earned at a higher ratio cost fewer Pellets, so the richest egg row it may crack with is
    ///         bounded by the highest ratio ever set (`eggRatioHw`).
    function eggRatioNow(uint256 tier) internal view returns (uint256) {
        uint256 cut = cutOf();
        return (uint256(s().eggBps[tier]) * 1e18 + cut - 1) / cut;
    }

    /// @notice Records `tier`'s yield-to-cut ratio as a high-water mark: called whenever egg progress of that tier is
    ///         earned, so every later egg row is bounded by the cheapest eggs anyone ever earned.
    function noteEggRatio(uint256 tier) internal {
        uint256 r = eggRatioNow(tier);
        if (r > s().eggRatioHw[tier]) s().eggRatioHw[tier] = r;
    }

    /// @notice The most a `tier` egg row may be worth (Σ row × pelletCost, as `eggWorth`) so that no Capsule Egg of
    ///         that tier ever earned, nor any progress toward one, pays more than the loop rule allowed when it was
    ///         earned: at the highest yield-to-cut ratio ever set, an egg must still cost more Pellets than it's worth.
    function eggWorthMax(uint256 tier) internal view returns (uint256) {
        uint256 hw = s().eggRatioHw[tier];
        uint256 now_ = eggRatioNow(tier);
        if (now_ > hw) hw = now_;
        if (hw == 0) return type(uint256).max;
        return (pelletCost(tier) * 1e22 - 1) / hw;
    }

    /// @notice Refuses an egg row for `eggTier` that would revalue eggs already earned: eggs are one ledger id and
    ///         crack with the row in force at the crack, so a row richer than every past yield allowed would make
    ///         past loops pay after the fact (fixverify R41).
    function requireRowKeepsPastEggs(uint256 eggTier, uint16[6] memory row) internal view {
        uint256 w = eggWorth(row);
        uint256 max = eggWorthMax(eggTier);
        if (w > max) revert WorkshopEggTableTooRich(eggTier, w, max);
    }

    /// @notice The lowest prize tier a row can land in (its first non-zero weight).
    function rowLow(uint16[6] memory row) internal pure returns (uint8) {
        for (uint8 t; t < TIERS; ++t) if (row[t] != 0) return t;
        return 0;
    }

    /// @notice The default tier table of each Capsule Egg: the original's egg chances, scaled so every egg
    ///         hatches something (each row sums to 10,000; no prize more than one tier above the egg).
    function defaultEggTable() internal pure returns (uint16[6][6] memory t) {
        t[0] = [uint16(7_857), 2_143, 0, 0, 0, 0];
        t[1] = [uint16(5_366), 3_658, 976, 0, 0, 0];
        t[2] = [uint16(1_930), 4_386, 2_982, 702, 0, 0];
        t[3] = [uint16(704), 2_113, 4_225, 2_535, 423, 0];
        t[4] = [uint16(0), 930, 2_093, 4_419, 2_326, 232];
        t[5] = [uint16(0), 0, 0, 1_700, 5_400, 2_900];
    }

    /// @notice A tier table row is valid: sums to 10,000 and puts nothing above `eggTier + 1`.
    function validRow(uint256 eggTier, uint16[6] memory row) internal pure returns (bool) {
        uint256 sum;
        for (uint256 t; t < TIERS; ++t) {
            if (row[t] != 0 && t > eggTier + 1) return false;
            sum += row[t];
        }
        return sum == 10_000;
    }

    // ------------------------------------------------------------------
    // types and materials
    // ------------------------------------------------------------------

    function typeOf(uint256 typeId) internal view returns (TypeInfo storage t) {
        t = s().types[typeId];
        if (!t.set) revert WorkshopUnknownType(typeId);
    }

    /// @notice The slot whose Spring Core a type uses: both hands share the hand's.
    function coreSlot(uint8 slot) internal pure returns (uint8) {
        return slot == SLOT_HAND_LEFT ? SLOT_HAND : slot;
    }

    function needsSpark(TypeInfo memory t) internal pure returns (bool) {
        return t.slot == SLOT_PET || t.tier >= SPARK_TIER;
    }

    function pelletsId() internal pure returns (uint256) {
        return LibSendlingIds.workshopId(LibSendlingIds.PELLETS);
    }

    function sparkId() internal pure returns (uint256) {
        return LibSendlingIds.workshopId(LibSendlingIds.SPARK);
    }

    /// @notice Mints workshop material `id` to `to`, naming it in the ledger the first time.
    function mintMaterial(address to, uint256 id, uint256 amount, string memory name, string memory symbol) internal {
        if (amount == 0) return;
        if (!LibLedger.s().meta[id].set) LibLedger.setMeta(id, name, symbol, 0);
        LibLedger.mint(to, id, amount);
    }

    function slotName(uint256 slot) internal pure returns (string memory) {
        if (slot == 0) return "head";
        if (slot == 1) return "eyes";
        if (slot == 2) return "face";
        if (slot == 3) return "body";
        if (slot == 4) return "hand";
        if (slot == 5) return "left hand";
        if (slot == 6) return "pet";
        return "backdrop";
    }

    function tierName(uint256 tier) internal pure returns (string memory) {
        if (tier == 0) return "common";
        if (tier == 1) return "uncommon";
        if (tier == 2) return "rare";
        if (tier == 3) return "epic";
        if (tier == 4) return "legendary";
        return "cosmic";
    }

    /// @notice "Blueprint: <the wardrobe item's ledger name>", or "Blueprint #<type>" while the copy is unnamed.
    function blueprintName(uint256 typeId) internal view returns (string memory) {
        LibLedger.Meta storage m = LibLedger.s().meta[LibSendlingIds.wardrobeId(typeId)];
        if (m.set && bytes(m.name).length != 0) return string.concat("Blueprint: ", m.name);
        return string.concat("Blueprint #", toString(typeId));
    }

    function toString(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 len;
        for (uint256 x = v; x != 0; x /= 10) ++len;
        bytes memory b = new bytes(len);
        for (; v != 0; v /= 10) b[--len] = bytes1(uint8(48 + (v % 10)));
        return string(b);
    }

    /// @notice Moves `amount` of `id` from `from` into the escrow and books it.
    function hold(address from, uint256 id, uint256 amount) internal {
        if (amount == 0) return;
        LibLedger.move(from, escrow(), id, amount);
        s().booked[id] += amount;
    }

    /// @notice Pays `amount` of booked `id` out of the escrow to `to`.
    function release(address to, uint256 id, uint256 amount) internal {
        if (amount == 0) return;
        s().booked[id] -= amount;
        LibLedger.move(escrow(), to, id, amount);
    }

    /// @notice Burns `amount` of booked `id` in the escrow.
    function consume(uint256 id, uint256 amount) internal {
        if (amount == 0) return;
        s().booked[id] -= amount;
        LibLedger.burn(escrow(), id, amount);
    }

    // ------------------------------------------------------------------
    // Tinkering
    // ------------------------------------------------------------------

    function addTinkerXp(uint256 account, uint256 xp) internal {
        if (xp == 0) return;
        Storage storage st = s();
        uint256 total = st.tinkerXp[account] + xp;
        st.tinkerXp[account] = total;
        emit IWorkshopEvents.WorkshopTinkerXp(account, xp, total, levelOf(total));
    }

    /// @notice Seconds a build of tier `tier` takes for `account` now.
    function buildSeconds(uint256 account, uint256 tier) internal view returns (uint256) {
        Storage storage st = s();
        uint256 base = st.buildTime[tier];
        return (base * timeMul(levelOf(st.tinkerXp[account]))) / 1000;
    }

    /// @notice Where a delivery for `account` goes: the wallet that paid while it is still linked to the account,
    ///         else its first linked wallet, else its vault (Season Hall's `vaultOf`, as every Sendlings module does:
    ///         never a wallet the account no longer has). `workshopWithdraw` moves what lands there to a wallet.
    function deliveryWallet(uint256 account, address wallet) internal view returns (address) {
        if (LibRhAccounts.accountOf(wallet) == account) return wallet;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : LibSeasons.vaultOf(account);
    }

    function removeOpenBuild(uint256 account, uint256 id) internal {
        uint256[] storage list = s().openBuilds[account];
        uint256 n = list.length;
        for (uint256 i; i < n; ++i) {
            if (list[i] == id) {
                list[i] = list[n - 1];
                list.pop();
                return;
            }
        }
    }

    // ------------------------------------------------------------------
    // soft self-calls into the optional sendling and wardrobe modules
    // ------------------------------------------------------------------

    /// @dev A self-call with exactly `gasCap` gas whose failure the caller handles. It first requires the gas for
    ///      the whole allowance, so a caller can't starve it into failing on purpose (a starved call would let a
    ///      settler turn someone's prize into a returned egg): with less, the action reverts and asks for more.
    function softCall(bytes memory data, uint256 gasCap) internal returns (bool ok) {
        uint256 needed = gasCap + gasCap / 63 + 10_000;
        uint256 left = gasleft();
        if (left < needed) revert WorkshopNeedsGas(left, needed);
        assembly ("memory-safe") {
            ok := call(gasCap, address(), 0, add(data, 32), mload(data), 0, 0)
        }
    }

    /// @dev A bounded self-staticcall answering one word; (false, 0) when it fails or answers less.
    function softWord(bytes memory data) internal view returns (bool ok, uint256 word) {
        uint256 gasCap = VIEW_GAS;
        uint256 needed = gasCap + gasCap / 63 + 10_000;
        uint256 left = gasleft();
        if (left < needed) revert WorkshopNeedsGas(left, needed);
        assembly ("memory-safe") {
            let p := mload(0x40)
            ok := staticcall(gasCap, address(), add(data, 32), mload(data), p, 32)
            if and(ok, lt(returndatasize(), 32)) { ok := 0 }
            if ok { word := mload(p) }
        }
    }

    /// @notice How many more copies of `typeId` the wardrobe may mint; `ok` false when it can't answer.
    function mintable(uint256 typeId) internal view returns (bool ok, uint256 left) {
        return softWord(abi.encodeCall(IWardrobeHooks.wardrobeMintableOf, (typeId)));
    }

    /// @notice Has the wardrobe mint one copy of `typeId` to `to`; true only when the copy arrived.
    function mintCopy(address to, uint256 typeId) internal returns (bool) {
        uint256 id = LibSendlingIds.wardrobeId(typeId);
        uint256 before = LibLedger.balanceOf(to, id);
        if (!softCall(abi.encodeCall(IWardrobeHooks.wardrobeMintFor, (to, typeId, 1)), MINT_GAS)) return false;
        return LibLedger.balanceOf(to, id) == before + 1;
    }

    /// @notice XP for the builder's active Sendling, if it has one and the sendling module takes it.
    function grantSendlingXp(uint256 account, uint256 xp) internal {
        (bool ok, uint256 sendlingId) = softWord(abi.encodeCall(ISendlingView.sendlingActiveOf, (account)));
        if (ok && sendlingId != 0) {
            if (softCall(abi.encodeCall(ISendlingHooks.sendlingGrantXp, (sendlingId, xp, XP_REASON)), GRANT_GAS)) return;
        }
        emit IWorkshopEvents.WorkshopSendlingXpSkipped(account, ok ? sendlingId : 0, xp);
    }
}
