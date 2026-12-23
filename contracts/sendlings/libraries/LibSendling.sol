// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibRandom} from "../../libraries/LibRandom.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {LibSeasons} from "../../seasons/libraries/LibSeasons.sol";
import {LibKdHero} from "../../kingdoms/libraries/LibKdHero.sol";
import {LibSendlingIds} from "./LibSendlingIds.sol";
import {LibSendlingStats} from "./LibSendlingStats.sol";
import {IWardrobeView} from "../interfaces/ISendlings.sol";

/// @notice A batch of Toy Boxes: its cap, its price, the tint packs and the trait-roll rule its boxes roll by, and
///         its stake unit (the Fuel minimum a Sendling of it keeps is the unit times its Shine band).
struct SendlingBatch {
    uint32 maxSize; // the most boxes it may sell or grant (the starter's free claims are not counted against it)
    uint32 sold; // boxes bought or granted
    uint32 claimed; // free starter boxes claimed from it
    uint16 tints; // bit i: tint pack i may roll (13 packs, never none)
    uint8 rule; // SL_RULE_EVEN or SL_RULE_TILT
    bool open; // on sale now
    uint128 price; // SEND wei a box (0: not for sale)
    uint128 stakeUnit; // SEND wei; the starter batch's is always 0, so the free box stays free
}

/// @notice One Sendling, from sealed Toy Box to adopted character (the same ledger id throughout).
struct SendlingRecord {
    uint32 batch;
    uint8 status; // SL_* status
    uint8 tint; // the tint pack it adopted (its trait effect is fixed in code)
    uint8 choice; // which of the box's ten it is
    uint16 respecs;
    uint16 rearms; // how many times its opening re-armed (a seed block missed by more than 256 blocks)
    uint32 spent; // skill points used
    uint32 friendship; // as it stood at friendAt
    uint64 friendAt; // when Friendship was last banked (a pat or a treat); it decays a point a full day from here
    uint64 lastPat;
    uint64 commitBlock; // the block its opening committed at (re-armed past 256 blocks)
    bytes32 seed; // fixed by settling: the ten choices come from it
    uint64 xp;
    uint64 adoptedAt;
    uint64 renter; // the Send ID renting it (0: none)
    uint64 rentUntil;
    uint8[6] base; // rolled 0–99: energy, grit, moxie, brains, eye shape, eye colour
    int32[4] skill; // skill points spent on energy, grit, moxie, brains (negative spends allowed)
    uint64 grantDay; // the UTC day of the hooks' last XP grant
    uint64 grantToday; // hook XP granted that day
    uint64 treatDay; // the UTC day of its last treat
    uint64 treatsToday; // treats fed that day
    uint128 fuel; // SEND credited to it, held in the module's escrow
    uint128 fuelEarned; // module credits (sendlingFuelCredit) only, all time: never a player's own top-up or stake
    uint128 minFuel; // its stake: the Fuel it keeps (fixed at adoption)
    bytes32 nameKey; // its lower-case name's key (0: unnamed)
    uint64[3] jobs; // Kingdoms hero ids (0: none); a job counts only while its holder also holds the hero
    uint64 rentFrom; // when the running (or last) rental began: a prize earned before it is not rental income
}

/// @notice The ride-along snapshot of a Send ID: Season Hall's XP for it when it last settled.
struct SendlingRide {
    uint64 season;
    uint128 seasonXp;
    uint64 at; // when the snapshot was taken: a hero job counts for the period after it only if it hasn't moved since
    // each job slot's hero level when the period began (0: that job didn't count then; capped at 255): the job pays at
    // most this level for the period, so a later level-up waits a period and a hero gone since lifts nothing (R31)
    uint8[3] levels;
}

/// @notice A Send ID's run of days with a pat.
struct SendlingStreak {
    uint64 day; // the UTC day of its last pat
    uint32 days_; // consecutive days with a pat, up to `day`
    uint32 tickets; // Prize Tickets the streak has earned, all time
}

/// @notice An owner XP drop: a merkle root of (Send ID, Sendling, XP), claimed once per Sendling until the deadline.
struct SendlingXpDrop {
    bytes32 root;
    uint64 deadline;
    uint32 perClaimMax; // the most XP one leaf may carry
    uint32 claims;
    uint64 budget; // the most XP the whole drop pays
    uint64 paid;
    bool closed;
}

// Statuses. A Sendling's ledger id never changes; its record walks these in order.
uint8 constant SL_NONE = 0;
uint8 constant SL_SEALED = 1; // a sealed Toy Box
uint8 constant SL_OPENING = 2; // opened: waiting for its seed (commit, then settle)
uint8 constant SL_OPENED = 3; // its ten choices are fixed and shown
uint8 constant SL_ADOPTED = 4; // a Sendling
uint8 constant SL_SENT_OFF = 5; // burned by a Send-off

// Trait-roll rules of a batch (bytes of the choice's hash, 0–255, to a trait 0–99).
uint8 constant SL_RULE_EVEN = 0; // 0–99 as is, 100–199 less 100, 200–255 re-rolled: every value equally likely
uint8 constant SL_RULE_TILT = 1; // 0–99 as is, 100–199 halved (50–99), 200–255 re-rolled: 50–99 about 2.3× as likely

uint256 constant SL_CHOICES = 10;
uint256 constant SL_TINTS = 13;
uint16 constant SL_ALL_TINTS = uint16((1 << 13) - 1);
uint256 constant SL_MAX_LEVEL = 99;
uint256 constant SL_MAX_JOBS = 3;

// Treat kinds (ledger ids `LibSendlingIds.treatId(kind)`).
uint8 constant SL_TREAT_XP_SMALL = 1; // +100 XP
uint8 constant SL_TREAT_XP_BIG = 2; // +500 XP
uint8 constant SL_TREAT_FRIEND_SMALL = 3; // +2 Friendship
uint8 constant SL_TREAT_FRIEND_BIG = 4; // +5 Friendship
uint8 constant SL_TREAT_KINDS = 4;

error SendlingAlreadyInitialized();
error SendlingNotInitialized();
/// @notice Not a Sendling or Toy Box this module minted (or one already sent off).
error SendlingNoSuch(uint256 id);
/// @notice The id is not in the status this needs (SL_* status).
error SendlingBadStatus(uint256 id, uint8 status, uint8 needed);
error SendlingNoSuchBatch(uint256 batch);
/// @notice The batch is not on sale (closed, or priced 0).
error SendlingNotOnSale(uint256 batch);
/// @notice The batch has `left` boxes left under its cap.
error SendlingSoldOut(uint256 batch, uint256 left);
/// @notice The price went above what the buyer allowed.
error SendlingPriceAbove(uint256 price, uint256 maxPrice);
/// @notice Between 1 and `max` in one call.
error SendlingBadCount(uint256 n, uint256 max);
error SendlingStarterAlreadyClaimed(uint256 account);
/// @notice The account neither holds the Sendling (in a linked wallet or its vault) nor is free to act on it.
error SendlingNotHolder(uint256 id, uint256 account);
/// @notice The account does not play this Sendling now (its holder's Send ID, or its renter while rented).
error SendlingNotPlayer(uint256 id, uint256 account);
/// @notice The Sendling is rented out until `until`: its holder can't do this meanwhile.
error SendlingRented(uint256 id, uint256 renter, uint64 until);
/// @notice Its seed's block is not there yet: settle from block `at` on.
error SendlingNotYet(uint256 id, uint256 at);
error SendlingBadChoice(uint256 choice);
/// @notice One pat every 12 hours: the next from `at`.
error SendlingPatTooSoon(uint256 id, uint256 at);
error SendlingNoPoints();
/// @notice Spending `cost` would use more than the `free` skill points left.
error SendlingNotEnoughPoints(uint256 cost, uint256 free);
/// @notice Skill points keep every trait within 0..99 (its rolled base and tint pack included).
error SendlingTraitOutOfRange(uint256 trait, int256 value);
error SendlingNothingToRespec(uint256 id);
error SendlingNoSuchDrop(uint256 dropId);
/// @notice The drop closed (by the owner, or at its deadline).
error SendlingDropClosed(uint256 dropId);
error SendlingDropClaimed(uint256 dropId, uint256 id);
error SendlingBadProof();
/// @notice One leaf may carry at most `max` XP, and the drop pays at most its budget (`left` remain).
error SendlingDropTooMuch(uint256 xp, uint256 max, uint256 left);
/// @notice Names are 1–25 bytes of printable ASCII, no `"` or `\`, no space at either end, no two spaces in a row, no
///         leading at-sign and no "sendrh" in any case (`validName`).
error SendlingBadName(string name);
error SendlingNameTaken(string name);
/// @notice The owner or a moderator cleared this name from a Sendling: nobody may take it until the block is lifted
///         (`sendlingAdminLiftName`): the owner's block by the owner only, a moderator's by the owner or any moderator
///         (`sendlingNameBlockedBy` says whose it is).
error SendlingNameBlocked(string name);
/// @notice Only the diamond's owner or a moderator (rhAccounts' moderator list) may clear a name or lift its block.
error SendlingNotModerator(address caller);
/// @notice The owner blocked name key `key`: only the owner lifts it (owner decision 8), never a moderator.
error SendlingOwnersBlock(bytes32 key);
/// @notice A moderator wallet of this Send ID cleared this name from a Sendling: the Send ID never takes it, even once
///         the block is lifted (owner decision 8), for any Sendling but the one the name is held for (`heldFor`: a held
///         name goes back to its own Sendling whoever holds it, so it is never a name nobody may take).
error SendlingNameYouCleared(string name);
/// @notice A moderator cleared this name from Sendling `id` and the block was lifted: the name went back to that
///         Sendling, and only it may take the name again, until it does, is sent off or the owner releases the name
///         (`sendlingAdminReleaseName`) (owner decision 7: no Send ID a moderator plays takes a name it cleared,
///         whichever of its wallets cleared it).
error SendlingNameHeld(string name, uint256 id);
/// @notice Name key `key` is held for no Sendling (`sendlingNameHeldFor` is 0): there is no hold to release.
error SendlingNameNotHeld(bytes32 key);
error SendlingZeroAmount();
/// @notice Only Fuel above the Sendling's stake (`free`) can leave it before a Send-off.
error SendlingNotEnoughFuel(uint256 id, uint256 free, uint256 amount);
/// @notice A module credited Fuel its SEND did not back: the escrow holds `balance`, the Fuel would need `needed`.
error SendlingFuelUnbacked(uint256 balance, uint256 needed);
/// @notice A Send-off passes its XP to another live Sendling the same Send ID holds.
error SendlingBadHeir(uint256 id, uint256 toId);
/// @notice Only the diamond itself (another module's self-call, never a relay) may call this hook.
error SendlingOnlyDiamond(address caller);
error SendlingBadUntil(uint64 until);
error SendlingZeroAddress();
/// @notice Items leave a vault only for a wallet linked to the vault's own Send ID.
error SendlingNotYourWallet(address wallet);
/// @notice The Sendling is not in the account's vault.
error SendlingNotInVault(uint256 id, uint256 account);
/// @notice An owner lever went out of its bounds.
error SendlingBadConfig();
/// @notice A batch's tint packs, roll rule and stake unit are fixed once it has made a box.
error SendlingBatchRollFixed(uint256 batch);
/// @notice Too little gas was left for the Prize Ticket's allowance: send it with a higher gas limit.
error SendlingNeedsGas(uint256 gasLeft, uint256 needed);
/// @notice At most three jobs, each a Kingdoms hero the caller's Send ID holds, none twice.
error SendlingBadJobs();
error SendlingNotYourHero(uint256 heroId);
error SendlingBadTreat(uint256 kind);
/// @notice The account holds none of that treat where this call may take it from (the calling wallet, or a relayed
///         call's vault).
error SendlingNoTreat(uint256 kind);
/// @notice A Sendling eats at most `max` treats a UTC day; the owner mints at most `max` a UTC day.
error SendlingTreatCap(uint256 max);
/// @notice A Send-off waits until the Sendling's pocket is empty (its holder withdraws every token first): `tokens`
///         different ERC-20s are still in it.
error SendlingPocketNotEmpty(uint256 id, uint256 tokens);
/// @notice An opening that lapsed (its seed block missed, re-armed) settles to ONE choice: the lowest-Shine of the
///         ten its new seed shows, so letting a roll lapse is never worth it (SENDLING.md "Opening").
error SendlingForcedChoice(uint256 id, uint256 forced);

/// @notice Events of the sendling module.
interface ISendlingEvents {
    event SendlingBatchCreated(uint256 indexed batch, uint32 maxSize, uint128 price, uint16 tints, uint8 rule, bool open, uint128 stakeUnit);
    event SendlingBatchSet(uint256 indexed batch, uint32 maxSize, uint128 price, uint16 tints, uint8 rule, bool open, uint128 stakeUnit);
    event SendlingStarterBatchSet(uint256 indexed batch);
    event SendlingConfigSet(uint128 respecFee, uint32 rideAlongBps);
    /// @notice A Toy Box was made: `how` 1 bought, 2 the free starter, 3 granted by the owner.
    event SendlingBoxMinted(uint256 indexed id, uint256 indexed batch, address indexed to, uint8 how);
    event SendlingBoxesBought(uint256 indexed account, uint256 indexed batch, uint256 n, uint256 price, uint256 cost);
    event SendlingStarterClaimed(uint256 indexed account, uint256 indexed id);
    event SendlingBoxesGranted(uint256 indexed account, uint256 indexed batch, uint256 n);
    event SendlingOpened(uint256 indexed id, uint256 indexed account, uint64 commitBlock);
    /// @notice Its seed's block hash had gone (past 256 blocks): the opening committed again at `commitBlock`.
    event SendlingRearmed(uint256 indexed id, uint64 commitBlock, uint256 rearms);
    event SendlingSettled(uint256 indexed id, bytes32 seed);
    event SendlingAdopted(uint256 indexed id, uint256 indexed account, uint8 choice, uint8 tint, uint8[6] base, uint256 minFuel);
    event SendlingPatted(uint256 indexed id, uint256 indexed account, uint256 friendship);
    event SendlingPatStreak(uint256 indexed account, uint256 days_, bool ticket);
    event SendlingPointsSpent(uint256 indexed id, int16[4] points, uint256 spent);
    event SendlingRespecced(uint256 indexed id, uint256 respecs, uint256 fee);
    event SendlingXp(uint256 indexed id, uint256 amount, uint256 xp, bytes32 indexed reason);
    event SendlingLevelUp(uint256 indexed id, uint256 level);
    /// @notice Ride-along: `account`'s season XP gained since its snapshot paid `xp` (with a job bonus of `bonus` %).
    event SendlingRideSettled(uint256 indexed id, uint256 indexed account, uint256 gained, uint256 bonus, uint256 xp);
    event SendlingRideStarted(uint256 indexed id, uint256 indexed account, uint256 season, uint256 seasonXp);
    /// @notice The rider no longer plays the Sendling (sold, lent, replaced): its link was dropped.
    event SendlingRideEnded(uint256 indexed id, uint256 indexed account);
    event SendlingXpDropCreated(uint256 indexed dropId, bytes32 root, uint32 perClaimMax, uint64 budget, uint64 deadline);
    event SendlingXpDropClosed(uint256 indexed dropId);
    event SendlingXpDropClaimed(uint256 indexed dropId, uint256 indexed id, uint256 indexed account, uint256 xp);
    event SendlingNamed(uint256 indexed id, string name);
    /// @notice A cleared name's key was blocked (`blocked`) or its block lifted, by the owner or a moderator `by`.
    event SendlingNameBlockSet(bytes32 indexed key, bool blocked, address indexed by);
    /// @notice The owner released name key `key` from the hold a moderator's clear put on it for Sendling `id`
    ///         (`sendlingAdminReleaseName`): the name is free for anyone again (once any block on it is lifted), but
    ///         still never for a Send ID whose moderator wallet cleared it.
    event SendlingNameReleased(bytes32 indexed key, uint256 indexed id);
    event SendlingActiveSet(uint256 indexed account, uint256 indexed id);
    event SendlingJobsSet(uint256 indexed id, uint64[3] heroIds);
    event SendlingTreatsMinted(uint8 indexed kind, address indexed to, uint256 amount);
    event SendlingTreatFed(uint256 indexed id, uint256 indexed account, uint8 kind);
    event SendlingFuelled(uint256 indexed id, address indexed from, uint256 amount, uint256 fuel);
    event SendlingUnfuelled(uint256 indexed id, address indexed to, uint256 amount, uint256 fuel);
    event SendlingFuelCredited(uint256 indexed id, uint256 amount, uint256 fuel);
    event SendlingFuelPaid(uint256 indexed id, address indexed to, uint256 amount, uint256 fuel);
    event SendlingRenterSet(uint256 indexed id, uint256 indexed account, uint64 until);
    event SendlingSentOff(uint256 indexed id, uint256 indexed toId, uint256 indexed account, uint256 xp, uint256 fuel, uint256 worn);
    event SendlingWithdrawn(uint256 indexed id, uint256 indexed account, address indexed wallet);
}

/**
 * @title LibSendling
 * @notice State of the sendling module (`sendling`, contracts/sendlings/SENDLING.md): the player's character on the
 *         diamond. Toy Boxes come in batches (bought for SEND, one free starter per Send ID, or granted by the
 *         owner inside a batch's cap); opening one commits to a future block, settling fixes its seed from that
 *         block's hash, and the player adopts one of the ten Sendlings the seed shows, staking the batch's Fuel
 *         minimum. A Sendling has six traits and a tint pack, Friendship from pats and treats, XP and levels (to 99,
 *         riding along on its player's season XP), skill points, Kingdoms heroes as jobs, a unique name, Fuel (SEND
 *         credited to the Sendling itself) and a Shine Score with what it wears. A Send ID plays as one of them.
 * @dev    Every Sendling is one unique ledger id (`LibSendlingIds.sendlingId(serial)`), held like any ledger NFT.
 *         Who may act on it is read from the ledger at the moment: the Send ID whose linked wallet or vault holds
 *         it (the Season Hall holdings rule, `LibSeasons.vaultOf`), or its renter while a rental runs. A Sendling in
 *         another module's escrow (a listing, a loan) has no Send ID, so nobody can fuel it out, send it off or
 *         rename it there. Fuel sits in this module's escrow booked to the Sendling's id, so it changes hands with
 *         the Sendling and nothing (no approval, no account) is left behind with its seller. The escrow holds
 *         exactly `fuelTotal` plus whatever was sent to it by hand. Season Hall's season XP and Kingdoms' hero levels
 *         are read from their own libraries (read only).
 */
library LibSendling {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.sendling")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x6dc56f323d4d715ff9fd8add3268fdc46608c44bd6583c1d4836bf9c18cb4800;

    /// @dev Pause key, reentrancy lock and escrow name.
    bytes32 internal constant MODULE = "sendlings.sendling";

    // the boxes
    uint256 internal constant MAX_BATCHES = 1_000;
    uint256 internal constant MAX_BATCH_SIZE = 1_000_000;
    uint256 internal constant MAX_BOX_PRICE = 100_000_000e18; // 1% of $SEND's supply
    uint256 internal constant MAX_STAKE_UNIT = 100_000e18; // × 1,000 at the top band: at most 100,000,000 SEND
    uint256 internal constant MAX_BUY = 10; // boxes in one purchase
    uint256 internal constant MAX_GRANT = 50; // boxes in one owner grant
    // friendship: the pat points (the owner, 2026-12-05: SENDLINGSTATS.md "Pat points")
    uint256 internal constant FRIENDSHIP_START = 0;
    uint256 internal constant PAT_GAP = 12 hours; // the soonest a Sendling is patted again (by hand or at the Day Care)
    uint256 internal constant PAT_GRACE = 7 days; // a week from the last pat before the points start to fall
    uint256 internal constant STREAK_DAYS = 7; // a Prize Ticket every 7 days in a row with a pat
    bytes32 internal constant STREAK_REASON = "sendling.patStreak";
    // XP
    uint256 internal constant MAX_XP = type(uint64).max;
    uint32 internal constant DEFAULT_RIDE_BPS = 2_000; // a fifth of the player's season XP
    uint32 internal constant MAX_RIDE_BPS = 10_000;
    uint256 internal constant RIDE_SEASONS_MAX = 8; // seasons one settle walks
    uint256 internal constant JOB_BONUS_PER_LEVEL = 2; // % of ride-along per level of the best counting hero
    uint256 internal constant JOB_BONUS_MAX = 50;
    uint256 internal constant GRANT_MAX = 1_000; // XP in one hook grant
    uint256 internal constant GRANT_DAY_CAP = 5_000; // hook XP one Sendling may get in a UTC day
    uint256 internal constant DROP_PER_CLAIM_MAX = 10_000;
    uint256 internal constant DROP_BUDGET_MAX = 10_000_000;
    uint256 internal constant DROP_LIFE_MAX = 365 days;
    bytes32 internal constant XP_RIDE = "rideAlong";
    bytes32 internal constant XP_DROP = "drop";
    bytes32 internal constant XP_SEND_OFF = "sendOff";
    bytes32 internal constant XP_TREAT = "treat";
    bytes32 internal constant XP_START = "start"; // the XP of the level it was adopted at (SENDLINGSTATS.md)
    // treats
    uint256 internal constant TREATS_PER_DAY = 3; // a Sendling eats at most this many a UTC day
    uint256 internal constant TREAT_MINT_DAY_CAP = 1_000; // the owner mints at most this many (all kinds) a UTC day
    // respec
    uint128 internal constant DEFAULT_RESPEC_FEE = 50_000e18;
    uint128 internal constant MAX_RESPEC_FEE = 10_000_000e18;
    // names
    uint256 internal constant NAME_MAX = 25;
    // why a name can't be given now (`nameRefusal`, `sendlingNameAvailableFor`), in `sendlingName`'s order
    uint8 internal constant NAME_FREE = 0;
    uint8 internal constant NAME_BAD = 1; // breaks the rules (SendlingBadName)
    uint8 internal constant NAME_OWNERS_BLOCK = 2; // the owner cleared it: blocked until the owner lifts it
    uint8 internal constant NAME_MODS_BLOCK = 3; // a moderator cleared it: blocked until the owner or a moderator lifts it
    uint8 internal constant NAME_YOU_CLEARED = 4; // a moderator wallet of this Send ID cleared it: never, but for the Sendling it is held for (SendlingNameYouCleared)
    uint8 internal constant NAME_HELD = 5; // held for another Sendling, the one a moderator cleared it from (SendlingNameHeld)
    uint8 internal constant NAME_TAKEN = 6; // another Sendling has it (SendlingNameTaken)
    // reads of other modules, by bounded self-call
    uint256 internal constant WARDROBE_GAS = 1_000_000; // wardrobeBonusOf
    uint256 internal constant PRIZE_GAS = 400_000; // prizeDrawEarn
    uint256 internal constant PRIZE_GAS_NEEDED = PRIZE_GAS + PRIZE_GAS / 63 + 10_000;
    bytes4 internal constant RELEASE_ALL_SELECTOR = bytes4(keccak256("wardrobeReleaseAll(uint256,address)"));
    // the sendlingPocket module (optional): a Send-off needs the Sendling's pocket empty
    bytes4 internal constant POCKET_COUNT_SELECTOR = bytes4(keccak256("sendlingPocketTokenCount(uint256)"));
    uint256 internal constant POCKET_VIEW_GAS = 60_000;
    bytes4 internal constant POCKET_OF_SELECTOR = bytes4(keccak256("sendlingPocketOf(uint256)"));
    uint256 internal constant POCKET_LIST_GAS = 200_000; // sixteen tokens at most
    // views
    uint256 internal constant SCAN_MAX = 1_000;

    /// @custom:storage-location erc7201:send.sendlings.sendling
    struct Storage {
        bool initialized;
        uint32 batchCount;
        uint32 starterBatch;
        uint32 dropCount;
        uint32 rideAlongBps;
        uint64 serials; // the last serial minted (Sendling ids are serials 1, 2, 3, … in the reserved collection)
        uint128 respecFee;
        uint256 fuelTotal; // Σ fuel over every Sendling: what the escrow owes
        mapping(uint256 => SendlingBatch) batches;
        mapping(uint256 => SendlingRecord) sendlings; // ledger id => record
        mapping(uint256 => bool) starterClaimed; // Send ID => claimed its free box
        mapping(uint256 => uint256) active; // Send ID => the Sendling it chose to play as
        mapping(uint256 => uint256) riderOf; // Sendling => the Send ID riding along on it (one at a time)
        mapping(uint256 => SendlingRide) rides; // Send ID => its ride-along snapshot
        mapping(bytes32 => uint256) nameOf; // lower-case name key => Sendling
        mapping(address => uint256) vaultAccount; // a Send ID's vault => that Send ID (noted when this module uses it)
        mapping(uint256 => SendlingStreak) streaks; // Send ID => pat streak
        mapping(uint256 => SendlingXpDrop) drops;
        mapping(uint256 => mapping(uint256 => bool)) dropClaimed; // drop => Sendling => claimed
        uint64 treatMintDay; // the UTC day the owner's treat mints count
        uint64 treatsMinted; // treats the owner minted that day
        mapping(bytes32 => bool) nameBlocked; // a name key the owner or a moderator cleared: nobody takes it until lifted
        // appended (R43, owner decision 8): who set a name's block, and the moderators that cleared a name
        mapping(bytes32 => bool) nameBlockedByOwner; // the standing block was the owner's: only the owner lifts it
        mapping(bytes32 => mapping(uint256 => bool)) nameClearedBy; // key => Send ID of a moderator wallet that cleared it
        mapping(bytes32 => mapping(address => bool)) nameClearedByWallet; // key => moderator wallet that cleared it
        // appended (round 4, owner decision 7): key => the Sendling a moderator's clear took it from (0 for the owner's
        // clears). Once that block is lifted, by the owner or a moderator, only this Sendling takes the name (`heldFor`),
        // until it does (the entry is then deleted), is sent off, or the owner releases it (deleted:
        // `sendlingAdminReleaseName`).
        mapping(bytes32 => uint256) nameHeldFor;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The keyless ledger account Fuel sits in.
    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    function day() internal view returns (uint64) {
        return uint64(block.timestamp / 1 days);
    }

    // ------------------------------------------------------------------
    // records
    // ------------------------------------------------------------------

    /// @notice The record of a Sendling or Toy Box this module minted and has not sent off.
    function record(uint256 id) internal view returns (SendlingRecord storage r) {
        r = s().sendlings[id];
        if (r.status == SL_NONE || r.status == SL_SENT_OFF || !LibSendlingIds.isSendling(id)) revert SendlingNoSuch(id);
    }

    /// @notice `record(id)`, which must be in `status`.
    function recordIn(uint256 id, uint8 status) internal view returns (SendlingRecord storage r) {
        r = record(id);
        if (r.status != status) revert SendlingBadStatus(id, r.status, status);
    }

    function batch(uint256 id) internal view returns (SendlingBatch storage b) {
        if (id == 0 || id > s().batchCount) revert SendlingNoSuchBatch(id);
        b = s().batches[id];
    }

    /// @notice Mints the next Toy Box of `batchId` to `to`, named "Sendling #<serial>" in the ledger.
    function mintBox(uint256 batchId, address to, uint8 how) internal returns (uint256 id) {
        Storage storage st = s();
        uint256 serial = ++st.serials;
        id = LibSendlingIds.sendlingId(serial);
        SendlingRecord storage r = st.sendlings[id];
        r.batch = uint32(batchId);
        r.status = SL_SEALED;
        LibLedger.setMeta(id, string.concat("Sendling #", dec(serial)), "SENDLING", 0);
        LibLedger.mint(to, id, 1);
        emit ISendlingEvents.SendlingBoxMinted(id, batchId, to, how);
    }

    // ------------------------------------------------------------------
    // who holds and who plays
    // ------------------------------------------------------------------

    /// @notice A Send ID's vault: the keyless ledger account its items land in when it has no wallet. It is Season
    ///         Hall's (`LibSeasons.vaultOf`), so every module agrees on where a Send ID's things are.
    function vaultOf(uint256 account) internal pure returns (address) {
        return LibSeasons.vaultOf(account);
    }

    /// @notice `vaultOf(account)`, remembered so `holderAccountOf` can name the Send ID behind it.
    function noteVault(uint256 account) internal returns (address v) {
        v = vaultOf(account);
        if (s().vaultAccount[v] == 0) s().vaultAccount[v] = account;
    }

    /// @notice Where something for `account` lands: the calling wallet (which `actor()` found linked to it), else (a
    ///         relayed or owner's move) the account's first linked wallet, else its vault.
    function deliveryOf(uint256 account, bool callerIsWallet) internal returns (address) {
        if (callerIsWallet && msg.sender != address(this)) return msg.sender;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : noteVault(account);
    }

    /// @notice The Send ID whose linked wallet or vault holds `id` (0 for anyone else: an escrow, a stranger).
    function holderAccountOf(uint256 id) internal view returns (uint256 account) {
        address holder = LibLedger.ownerOf(id);
        if (holder == address(0)) return 0;
        account = LibRhAccounts.accountOf(holder);
        if (account == 0) account = s().vaultAccount[holder];
    }

    /// @notice Does `account` hold ledger id `id` (a Sendling, a hero), in one of its linked wallets or its vault?
    function holds(uint256 account, uint256 id) internal view returns (bool) {
        if (account == 0) return false;
        address holder = LibLedger.ownerOf(id);
        if (holder == address(0)) return false;
        return LibRhAccounts.accountOf(holder) == account || holder == vaultOf(account);
    }

    function rented(SendlingRecord storage r) internal view returns (bool) {
        return r.renter != 0 && r.rentUntil > block.timestamp;
    }

    /// @notice Who plays `id` now: its renter while a rental runs, else its holder's Send ID.
    function playerOf(uint256 id) internal view returns (uint256) {
        SendlingRecord storage r = s().sendlings[id];
        if (r.status == SL_ADOPTED && rented(r)) return r.renter;
        return holderAccountOf(id);
    }

    function isPlayer(uint256 account, uint256 id) internal view returns (bool) {
        if (account == 0) return false;
        SendlingRecord storage r = s().sendlings[id];
        if (rented(r)) return r.renter == account;
        return holds(account, id);
    }

    /// @notice `account` holds `id` and has not rented it out: the holder's own moves.
    function requireHolder(uint256 account, uint256 id, SendlingRecord storage r) internal view {
        if (!holds(account, id)) revert SendlingNotHolder(id, account);
        if (rented(r)) revert SendlingRented(id, r.renter, r.rentUntil);
    }

    function requirePlayer(uint256 account, uint256 id) internal view {
        if (!isPlayer(account, id)) revert SendlingNotPlayer(id, account);
    }

    /// @notice The Sendling `account` plays as: the one it picked, while it still holds or rents it and is still
    ///         its rider (a later pick by its next player replaces it); else 0.
    function activeOf(uint256 account) internal view returns (uint256 id) {
        Storage storage st = s();
        id = st.active[account];
        if (id == 0) return 0;
        if (st.sendlings[id].status != SL_ADOPTED || st.riderOf[id] != account || !isPlayer(account, id)) return 0;
    }

    // ------------------------------------------------------------------
    // ride-along XP
    // ------------------------------------------------------------------

    /// @notice Season Hall's XP for `account` in `season` (read from its storage; 0 where it has none).
    function seasonXpOf(uint256 season, uint256 account) internal view returns (uint256) {
        return LibSeasons.s().xp[season][account];
    }

    /// @notice What settling `id` would pay now: its rider, the season XP gained since the rider's snapshot (at most
    ///         RIDE_SEASONS_MAX seasons walked), the job bonus, the XP, and where the next snapshot would be.
    function ridePending(uint256 id) internal view returns (uint256 rider, uint256 gained, uint256 bonus, uint256 xp, uint256 nextSeason, uint256 nextXp) {
        Storage storage st = s();
        rider = st.riderOf[id];
        if (rider == 0 || st.active[rider] != id || !isPlayer(rider, id)) return (rider, 0, 0, 0, 0, 0);
        SendlingRide storage ride = st.rides[rider];
        uint256 cur = LibSeasons.current();
        uint256 season = ride.season;
        uint256 base = ride.seasonXp;
        for (uint256 n; n < RIDE_SEASONS_MAX && season <= cur; ++n) {
            uint256 x = seasonXpOf(season, rider);
            gained += x > base ? x - base : 0;
            base = 0;
            ++season;
        }
        if (season > cur) (nextSeason, nextXp) = (cur, seasonXpOf(cur, rider));
        else (nextSeason, nextXp) = (season, 0);
        bonus = periodBonus(id, ride);
        xp = (gained * st.rideAlongBps * (100 + bonus)) / 1_000_000;
    }

    /// @notice Settles `id`'s ride-along (anyone may): pays its rider's season XP gained since the snapshot as XP,
    ///         then snapshots again. A rider that no longer plays it, or picked another, is dropped.
    function settleRide(uint256 id) internal returns (uint256 added) {
        Storage storage st = s();
        uint256 rider = st.riderOf[id];
        if (rider == 0) return 0;
        if (st.active[rider] != id || !isPlayer(rider, id) || st.sendlings[id].status != SL_ADOPTED) {
            delete st.riderOf[id];
            emit ISendlingEvents.SendlingRideEnded(id, rider);
            return 0;
        }
        (, uint256 gained, uint256 bonus, uint256 xp, uint256 nextSeason, uint256 nextXp) = ridePending(id);
        SendlingRide storage ride = st.rides[rider];
        ride.season = uint64(nextSeason);
        ride.seasonXp = uint128(nextXp);
        ride.at = uint64(block.timestamp);
        ride.levels = jobLevels(id); // the next period's jobs pay at most the levels they have now
        if (gained == 0) return 0;
        added = addXp(id, st.sendlings[id], xp, XP_RIDE);
        emit ISendlingEvents.SendlingRideSettled(id, rider, gained, bonus, added);
    }

    /// @notice Makes `account` the rider of `id` (its active Sendling): settles what the Sendling and the account's
    ///         previous Sendling owe first, then snapshots the account's season XP. `id` 0 only stops the ride.
    function startRide(uint256 account, uint256 id) internal {
        Storage storage st = s();
        uint256 old = st.active[account];
        if (old != 0 && st.riderOf[old] == account) {
            settleRide(old);
            if (st.riderOf[old] == account) delete st.riderOf[old];
        }
        st.active[account] = id;
        emit ISendlingEvents.SendlingActiveSet(account, id);
        if (id == 0) return;
        if (st.riderOf[id] != 0 && st.riderOf[id] != account) settleRide(id); // drops a rider that no longer plays it
        st.riderOf[id] = account;
        uint256 cur = LibSeasons.current();
        uint256 x = seasonXpOf(cur, account);
        st.rides[account] = SendlingRide(uint64(cur), uint128(x), uint64(block.timestamp), jobLevels(id));
        emit ISendlingEvents.SendlingRideStarted(id, account, cur, x);
    }

    /// @notice The job bonus the ride period running now pays (the pending settle's). Each job's hero counts at the
    ///         lower of its level when the period began and its level now; a hero the holder no longer holds, or holds
    ///         in a wallet linked after the period began, or that moved since, counts nothing for it. So a level-up or
    ///         a newly linked wallet pays from the next period, and a hero held only when the period began lifts
    ///         nothing (R31). With no rider: the bonus a period starting now gets.
    function pendingBonus(uint256 id) internal view returns (uint256) {
        Storage storage st = s();
        uint256 rider = st.riderOf[id];
        if (rider == 0 || st.active[rider] != id) return jobBonus(id);
        return periodBonus(id, st.rides[rider]);
    }

    /// @dev The best, over the jobs that have counted all period (`jobCountsSince` its start), of the lower of the
    ///      job's hero level when the period began (`ride.levels`, slot by slot: jobs change only with a settle, which
    ///      starts a new period) and its level now.
    function periodBonus(uint256 id, SendlingRide storage ride) internal view returns (uint256) {
        uint64[3] storage jobs = s().sendlings[id].jobs;
        uint256 since = ride.at;
        uint256 best;
        for (uint256 i; i < SL_MAX_JOBS; ++i) {
            uint256 h = jobs[i];
            if (!jobCountsSince(id, h, since)) continue;
            uint256 lvl = LibKdHero.s().heroes[h].level;
            uint256 start = ride.levels[i];
            if (start < lvl) lvl = start;
            if (lvl > best) best = lvl;
        }
        return bonusOf(best);
    }

    /// @notice Sendling `id`'s jobs just changed: its rider's running period (just settled) pays its new jobs at most
    ///         the levels they have now.
    function snapJobs(uint256 id) internal {
        Storage storage st = s();
        uint256 rider = st.riderOf[id];
        if (rider != 0 && st.active[rider] == id) st.rides[rider].levels = jobLevels(id);
    }

    // ------------------------------------------------------------------
    // jobs
    // ------------------------------------------------------------------

    /// @notice Does hero job `heroId` of Sendling `id` count now: the Sendling's holder also holds the hero?
    function jobCounts(uint256 id, uint256 heroId) internal view returns (bool) {
        if (heroId == 0 || !LibKdHero.exists(heroId)) return false;
        return holds(holderAccountOf(id), LibKdHero.ledgerId(heroId));
    }

    /// @notice The ride-along bonus a period starting now gets, in percent: +2 per level of the best hero that counts
    ///         now (`jobCounts`), at most +50.
    function jobBonus(uint256 id) internal view returns (uint256) {
        uint8[3] memory levels = jobLevels(id);
        uint256 best;
        for (uint256 i; i < SL_MAX_JOBS; ++i) if (levels[i] > best) best = levels[i];
        return bonusOf(best);
    }

    /// @notice Each job slot's hero level now (capped at 255), 0 for a job that doesn't count now: a ride period's
    ///         snapshot when it begins.
    function jobLevels(uint256 id) internal view returns (uint8[3] memory levels) {
        uint64[3] storage jobs = s().sendlings[id].jobs;
        for (uint256 i; i < SL_MAX_JOBS; ++i) {
            uint256 h = jobs[i];
            if (!jobCounts(id, h)) continue;
            uint256 lvl = LibKdHero.s().heroes[h].level;
            levels[i] = uint8(lvl > type(uint8).max ? type(uint8).max : lvl);
        }
    }

    /// @notice The bonus in percent for a hero of `level`: +2 a level, at most +50.
    function bonusOf(uint256 level) internal pure returns (uint256 bonus) {
        bonus = level * JOB_BONUS_PER_LEVEL;
        if (bonus > JOB_BONUS_MAX) bonus = JOB_BONUS_MAX;
    }

    /// @notice Does hero job `heroId` of Sendling `id` count for a period that began at `since`: the holder holds it
    ///         now, it hasn't moved on the ledger since, and the wallet holding it has belonged to the holder's Send
    ///         ID since then (a wallet relinked from another Send ID counts from its new link), or it is in the
    ///         holder's vault.
    function jobCountsSince(uint256 id, uint256 heroId, uint256 since) internal view returns (bool) {
        if (!jobCounts(id, heroId)) return false;
        uint256 lid = LibKdHero.ledgerId(heroId);
        if (LibLedger.s().movedAt[lid] > since) return false;
        address w = LibLedger.ownerOf(lid);
        if (w == vaultOf(holderAccountOf(id))) return true;
        return LibRhAccounts.s().linkedAt[w] <= since;
    }

    // ------------------------------------------------------------------
    // rolling
    // ------------------------------------------------------------------

    /// @notice The seed of `id` from the hash of the block after its commit (LibRandom.fromSeed, salted by the id).
    function seedOf(uint256 id, bytes32 hash) internal pure returns (bytes32) {
        return bytes32(LibRandom.fromSeed(hash, keccak256(abi.encode(id, "sendling.box")), type(uint256).max));
    }

    /// @notice Choice `choice` of a box with `seed` under `rule` and `tints`: six traits 0–99 and a tint pack.
    function roll(bytes32 seed, uint256 choice, uint8 rule, uint16 tints) internal pure returns (uint8[6] memory base, uint8 tint) {
        bytes32 r = keccak256(abi.encode(seed, choice));
        for (uint256 t; t < 6; ++t) {
            uint256 b = uint8(uint256(r) >> (8 * t));
            if (b <= 99) base[t] = uint8(b);
            else if (b <= 199) base[t] = uint8(rule == SL_RULE_TILT ? b / 2 : b - 100);
            else base[t] = uint8(LibRandom.fromSeed(r, bytes32(t), 100));
        }
        uint256 count;
        for (uint256 i; i < SL_TINTS; ++i) if (tints & (1 << i) != 0) ++count;
        uint256 k = LibRandom.fromSeed(r, "tint", count);
        for (uint256 i; i < SL_TINTS; ++i) {
            if (tints & (1 << i) == 0) continue;
            if (k == 0) return (base, uint8(i));
            --k;
        }
    }

    /// @notice The one choice a re-armed (lapsed) opening allows: the lowest base Shine of the ten its seed shows, so
    ///         the lowest start level (ties to the lower index). A free pick of ten is only for an opening settled in
    ///         time. (The batch is kept for its callers: the start levels don't depend on it.)
    function forcedChoice(bytes32 seed, SendlingBatch storage) internal pure returns (uint256 forced) {
        uint256 low = type(uint256).max;
        for (uint256 i; i < SL_CHOICES; ++i) {
            uint256 level = LibSendlingStats.startLevelOf(seed, i);
            if (level < low) {
                low = level;
                forced = i;
            }
        }
    }

    /// @notice The base Shine (base rarity score) choice `choice` of a box with seed `seed` would have: its start
    ///         level's (LibSendlingStats.baseShineOf).
    function choiceShine(bytes32 seed, uint256 choice) internal pure returns (uint256) {
        return LibSendlingStats.baseShineOf(LibSendlingStats.startLevelOf(seed, choice));
    }

    /// @notice Sendling `id`'s base level: the level it was adopted at (or kept at the stats' move); for a Sendling
    ///         the move hasn't reached (a world without the stats module), the level its XP gives.
    function baseLevelOf(uint256 id, SendlingRecord storage r) internal view returns (uint256) {
        uint256 level = LibSendlingStats.s().stats[id].baseLevel;
        return level != 0 ? level : levelOf(r.xp);
    }

    /// @notice Sendling `id`'s base Shine (base rarity score), set by its base level.
    function baseShineOf(uint256 id, SendlingRecord storage r) internal view returns (uint256) {
        return LibSendlingStats.baseShineOf(baseLevelOf(id, r));
    }

    /// @notice The trait tint pack `tint` moves, and by how much (+1 or −1). The packs are fixed in code, so no
    ///         lever can change a Sendling's traits after the fact.
    function tintMod(uint256 tint) internal pure returns (uint256 trait, int256 delta) {
        // Orange Soda, Grape Fizz, Liquorice, Bubblegum Pop, Blueberry, Mint Leaf, Pool Day, Midnight,
        // Strawberry Milk, Sky High, Tangerine, Lavender, Neon Pink
        bytes13 traits = 0x00010102030102020203010302;
        uint16 plus = 0x0e1f; // bits of the packs that add: 0-4, 9, 10, 11
        trait = uint8(traits[tint]);
        delta = plus & (1 << tint) != 0 ? int256(1) : int256(-1);
    }

    function tintName(uint256 tint) internal pure returns (string memory) {
        string[13] memory names = ["Orange Soda", "Grape Fizz", "Liquorice", "Bubblegum Pop", "Blueberry", "Mint Leaf", "Pool Day", "Midnight", "Strawberry Milk", "Sky High", "Tangerine", "Lavender", "Neon Pink"];
        return names[tint];
    }

    /// @notice Rolled base plus the tint pack.
    function tinted(uint8[6] memory base, uint8 tint) internal pure returns (int256[6] memory t) {
        for (uint256 i; i < 6; ++i) t[i] = int256(uint256(base[i]));
        (uint256 trait, int256 delta) = tintMod(tint);
        t[trait] += delta;
    }

    /// @notice Its traits: rolled base, tint pack and spent skill points (no wardrobe).
    function traitsOf(SendlingRecord storage r) internal view returns (int256[6] memory t) {
        t = tinted(r.base, r.tint);
        for (uint256 i; i < 4; ++i) t[i] += int256(r.skill[i]);
    }

    /// @notice One trait's rarity: n + 1 from 50 up, 100 − n below (so 0 and 99 are rarest; a trait pushed past
    ///         the range by worn items scores above 100).
    function rarity(int256 n) internal pure returns (uint256) {
        return n >= 50 ? uint256(n + 1) : uint256(100 - n);
    }

    function rarityOf(int256[6] memory t) internal pure returns (uint256 sum) {
        for (uint256 i; i < 6; ++i) sum += rarity(t[i]);
    }

    /// @notice The stake band of a base Shine: under 450 → 10 units, 450–525 → 25, 526–580 → 100, 581 up → 1,000.
    function stakeBand(uint256 shine) internal pure returns (uint256) {
        if (shine < 450) return 10;
        if (shine <= 525) return 25;
        if (shine <= 580) return 100;
        return 1_000;
    }

    /// @notice What Sendling `id` wears (the wardrobe module's `wardrobeBonusOf(id)`), read by a bounded self-call.
    ///         A missing, paused or failing wardrobe, or a short answer, reads as nothing worn.
    function wardrobeBonus(uint256 id) internal view returns (int256[4] memory mods, uint256 shine) {
        bytes memory data = abi.encodeCall(IWardrobeView.wardrobeBonusOf, (id));
        uint256 g = WARDROBE_GAS;
        bool ok;
        uint256 size;
        bytes memory out = new bytes(160);
        assembly ("memory-safe") {
            ok := staticcall(g, address(), add(data, 32), mload(data), add(out, 32), 160)
            size := returndatasize()
        }
        if (!ok || size != 160) return (mods, 0);
        (mods, shine) = abi.decode(out, (int256[4], uint256));
    }

    /// @notice Its traits as shown (with what it wears) and the Shine of what it wears.
    function wornTraitsOf(uint256 id, SendlingRecord storage r) internal view returns (int256[6] memory t, uint256 bonus) {
        t = traitsOf(r);
        int256[4] memory mods;
        (mods, bonus) = wardrobeBonus(id);
        for (uint256 i; i < 4; ++i) t[i] += mods[i];
    }

    /// @notice What travels with Sendling `id`'s outfit (the wardrobe's `wardrobeKeptBonusOf`: no borrowed copy), by a
    ///         bounded self-call; a missing or failing wardrobe reads as nothing worn.
    function keptWardrobeBonus(uint256 id) internal view returns (int256[4] memory mods, uint256 shine) {
        (bool ok, bytes memory ret) = address(this).staticcall{gas: WARDROBE_GAS}(abi.encodeCall(IWardrobeView.wardrobeKeptBonusOf, (id)));
        if (!ok || ret.length != 160) return (mods, 0);
        (mods, shine) = abi.decode(ret, (int256[4], uint256));
    }

    /// @notice Its Shine counting only what travels with it (its own worn pieces and Season items, never a borrowed
    ///         copy): what sale conditions and the Rarity Rally's Shine board read. Base Shine plus what it wears.
    function keptShineOf(uint256 id, SendlingRecord storage r) internal view returns (uint256) {
        (, uint256 bonus) = keptWardrobeBonus(id);
        return baseShineOf(id, r) + bonus;
    }

    /// @notice Its Shine: base Shine plus the Shine of what it wears now.
    function shineOf(uint256 id, SendlingRecord storage r) internal view returns (uint256) {
        (, uint256 bonus) = wardrobeBonus(id);
        return baseShineOf(id, r) + bonus;
    }

    /// @notice A hash of what travels with Sendling `id` when it changes hands that only its holder can change, for a
    ///         loan or sale that pins one exact Sendling: its stage, what it wears that travels (`wardrobeKeptOf`, by
    ///         self-call; 16 zeros without a wardrobe) and its pocket (`sendlingPocketOf`, by self-call; empty
    ///         without the module). Its Fuel is NOT in the hash (anyone may add Fuel, so an exact pin would let a
    ///         stranger break a deal with one wei): it comes back beside it, for a pin to hold as a floor.
    ///         `readable` is false when a module that is cut in doesn't answer.
    function travelHashOf(uint256 id) internal view returns (bool readable, bytes32 hash, uint256 fuel) {
        SendlingRecord storage r = s().sendlings[id];
        bytes memory kept = new bytes(512);
        if (hasWardrobe()) {
            (bool ok, bytes memory ret) = address(this).staticcall{gas: WARDROBE_GAS}(abi.encodeCall(IWardrobeView.wardrobeKeptOf, (id)));
            if (!ok || ret.length != 512) return (false, 0, 0);
            kept = ret;
        }
        bytes memory pocket;
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[POCKET_OF_SELECTOR].facetAddress != address(0)) {
            (bool ok, bytes memory ret) = address(this).staticcall{gas: POCKET_LIST_GAS}(abi.encodeWithSelector(POCKET_OF_SELECTOR, id));
            if (!ok) return (false, 0, 0);
            pocket = ret;
        }
        return (true, keccak256(abi.encode(r.status, kept, pocket)), r.fuel);
    }

    /// @notice Is a wardrobe module cut in (does the diamond serve `wardrobeReleaseAll`)?
    function hasWardrobe() internal view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[RELEASE_ALL_SELECTOR].facetAddress != address(0);
    }

    /// @notice Whether the diamond serves `selector` (another Sendlings module is cut in).
    function served(bytes4 selector) internal view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress != address(0);
    }

    /// @notice How many different ERC-20s Sendling `id`'s pocket holds (the sendlingPocket module's
    ///         `sendlingPocketTokenCount`, by self-call; 0 when no pocket module is cut in). A pocket module that is
    ///         in but doesn't answer reads as not empty, so a Send-off never burns a Sendling with tokens in it.
    function pocketTokens(uint256 id) internal view returns (uint256) {
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[POCKET_COUNT_SELECTOR].facetAddress == address(0)) return 0;
        (bool ok, bytes memory ret) = address(this).staticcall{gas: POCKET_VIEW_GAS}(abi.encodeWithSelector(POCKET_COUNT_SELECTOR, id));
        if (!ok || ret.length != 32) return type(uint256).max;
        return abi.decode(ret, (uint256));
    }

    // ------------------------------------------------------------------
    // friendship, XP and levels
    // ------------------------------------------------------------------

    /// @notice Friendship (its pat points) now: as banked at `friendAt`, less the points lost since. Nothing is lost
    ///         for a week after its last pat; from then on one point goes every full 24 hours, never below 0.
    function friendshipOf(SendlingRecord storage r) internal view returns (uint256) {
        if (r.status != SL_ADOPTED) return 0;
        uint256 lost = patDecay(r.lastPat, r.friendAt, block.timestamp);
        return r.friendship > lost ? r.friendship - lost : 0;
    }

    /// @notice The points lost between `from` and `to` (from ≤ to) by a Sendling last patted at `lastPat`: one at
    ///         each full day past the week's grace, lastPat + 8 days, + 9 days, …, that falls in (from, to].
    function patDecay(uint256 lastPat, uint256 from, uint256 to) internal pure returns (uint256) {
        uint256 a = _lostBy(lastPat, from);
        uint256 b = _lostBy(lastPat, to);
        return b > a ? b - a : 0;
    }

    function _lostBy(uint256 lastPat, uint256 t) private pure returns (uint256) {
        uint256 start = lastPat + PAT_GRACE;
        return t > start ? (t - start) / 1 days : 0;
    }

    /// @notice Whether a pat at `t` earns a point: the first pat of a UTC day does (a Sendling last patted on an
    ///         earlier day); every other pat that day earns nothing.
    function patCounts(uint256 lastPat, uint256 t) internal pure returns (bool) {
        return t / 1 days > lastPat / 1 days;
    }

    /// @notice When the next pat of a Sendling last patted at `lastPat` earns a point: the next UTC day's start, or
    ///         the pat gap's end if that is later.
    function nextPointAt(uint256 lastPat) internal pure returns (uint256 at) {
        at = (lastPat / 1 days + 1) * 1 days;
        if (lastPat + PAT_GAP > at) at = lastPat + PAT_GAP;
    }

    /// @notice Banks Friendship now plus `add`.
    function befriend(SendlingRecord storage r, uint256 add) internal returns (uint256 f) {
        f = friendshipOf(r) + add;
        r.friendship = uint32(f);
        r.friendAt = uint64(block.timestamp);
    }

    /// @notice min(99, floor(sqrt(2·xp) / 10) + 1): level L from 50·(L−1)² XP, 99 from 480,200 XP on.
    function levelOf(uint256 xp) internal pure returns (uint256) {
        uint256 l = LibSendMath.sqrt(2 * xp) / 10 + 1;
        return l > SL_MAX_LEVEL ? SL_MAX_LEVEL : l;
    }

    /// @notice The XP level `level` starts at (0 for level 0 or 1; levels above 99 read as 99).
    function xpForLevel(uint256 level) internal pure returns (uint256) {
        if (level > SL_MAX_LEVEL) level = SL_MAX_LEVEL;
        return level <= 1 ? 0 : 50 * (level - 1) * (level - 1);
    }

    /// @notice XP still to go to the next level (0 at level 99: it saturates, never underflows).
    function xpToNext(uint256 xp) internal pure returns (uint256) {
        uint256 l = levelOf(xp);
        if (l >= SL_MAX_LEVEL) return 0;
        return xpForLevel(l + 1) - xp;
    }

    function skillPointsOf(uint256 xp) internal pure returns (uint256) {
        return levelOf(xp) / 3;
    }

    /// @notice Adds `amount` XP to `id` (saturating at MAX_XP); returns what was added.
    function addXp(uint256 id, SendlingRecord storage r, uint256 amount, bytes32 reason) internal returns (uint256 added) {
        uint256 xp = r.xp;
        added = amount > MAX_XP - xp ? MAX_XP - xp : amount;
        if (added == 0) return 0;
        uint256 before = levelOf(xp);
        xp += added;
        r.xp = uint64(xp);
        emit ISendlingEvents.SendlingXp(id, added, xp, reason);
        uint256 level = levelOf(xp);
        if (level > before) emit ISendlingEvents.SendlingLevelUp(id, level);
    }

    // ------------------------------------------------------------------
    // treats
    // ------------------------------------------------------------------

    /// @notice A treat's effect: (XP, Friendship).
    function treatEffect(uint256 kind) internal pure returns (uint256 xp, uint256 friendship) {
        if (kind == SL_TREAT_XP_SMALL) return (100, 0);
        if (kind == SL_TREAT_XP_BIG) return (500, 0);
        if (kind == SL_TREAT_FRIEND_SMALL) return (0, 2);
        if (kind == SL_TREAT_FRIEND_BIG) return (0, 5);
        revert SendlingBadTreat(kind);
    }

    function treatName(uint256 kind) internal pure returns (string memory) {
        if (kind == SL_TREAT_XP_SMALL) return "Small XP Treat";
        if (kind == SL_TREAT_XP_BIG) return "Big XP Treat";
        if (kind == SL_TREAT_FRIEND_SMALL) return "Small Friendship Treat";
        if (kind == SL_TREAT_FRIEND_BIG) return "Big Friendship Treat";
        revert SendlingBadTreat(kind);
    }

    // ------------------------------------------------------------------
    // names
    // ------------------------------------------------------------------

    /// @notice The key a name is unique by: its bytes with A–Z lowered. Reverts for a name that breaks the rules
    ///         (`validName`).
    function nameKey(string memory name) internal pure returns (bytes32) {
        bytes memory b = bytes(name);
        if (!validName(b)) revert SendlingBadName(name);
        bytes memory low = new bytes(b.length);
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            low[i] = c >= "A" && c <= "Z" ? bytes1(uint8(c) + 32) : c;
        }
        return keccak256(low);
    }

    /// @notice A name a player may give, by an allow-list: 1–25 bytes, every one printable ASCII (0x20–0x7E: no
    ///         invisible, direction-changing, look-alike or other non-ASCII character can pass), no `"` or `\`, no
    ///         space at either end, no two spaces in a row (a nameplate shows a run of spaces as one, so "Rocket  Pup"
    ///         would read as "Rocket Pup" under its own key: R28), and nothing that could pass for the game's own
    ///         trusted words beside it on a nameplate: no leading at-sign (a handle) and no "sendrh" in any case.
    function validName(bytes memory b) internal pure returns (bool) {
        if (b.length == 0 || b.length > NAME_MAX) return false;
        if (b[0] == " " || b[b.length - 1] == " " || b[0] == "@") return false;
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c < 0x20 || c > 0x7e || c == '"' || c == "\\") return false;
            if (c == " " && b[i + 1] == " ") return false; // never past the end: the last byte is no space
            if (i + 6 <= b.length && _lower(c) == "s" && _lower(b[i + 1]) == "e" && _lower(b[i + 2]) == "n"
                && _lower(b[i + 3]) == "d" && _lower(b[i + 4]) == "r" && _lower(b[i + 5]) == "h") return false;
        }
        return true;
    }

    /// @notice Did a moderator wallet clear name key `key` that is (or was, when it cleared) Send ID `account`'s? Such
    ///         a Send ID never takes that name, even once the block is lifted (owner decision 8), except for the Sendling
    ///         the name is held for (`nameRefusal`).
    function clearedByModerator(bytes32 key, uint256 account) internal view returns (bool) {
        Storage storage st = s();
        if (st.nameClearedBy[key][account]) return true;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < ws.length; ++i) if (st.nameClearedByWallet[key][ws[i]]) return true;
        return false;
    }

    /// @notice The Sendling name key `key` is held for (0: none): the one a moderator's clear took it from, while that
    ///         Sendling lives (not sent off), hasn't taken it back and the owner hasn't released the name
    ///         (`sendlingAdminReleaseName`). While the block stands it gets the name back once lifted; after the lift
    ///         (the owner's or a moderator's) only it may take the name (owner decision 7), whoever holds it, even a Send
    ///         ID whose moderator wallet cleared it. A moderator wallet need not be linked to the Send ID it plays, so
    ///         the name can't be kept from that Send ID any other way.
    function heldFor(bytes32 key) internal view returns (uint256 id) {
        Storage storage st = s();
        id = st.nameHeldFor[key];
        if (id != 0 && st.sendlings[id].status != SL_ADOPTED) return 0;
    }

    /// @notice Why Send ID `account` may not give Sendling `id` (0: one with no claim on it) the name of valid key
    ///         `key` now: NAME_FREE when it may. The name checks of `sendlingName`, in its order, and
    ///         `sendlingNameAvailableFor`'s answer, so a preflight and the write agree. The hold is read before the
    ///         moderators' bars: a name held for Sendling `id` goes back to it whoever holds it, so a held name is never
    ///         one nobody may take (U29: before, the holder's Send ID was refused NAME_YOU_CLEARED when its own
    ///         moderator wallet had cleared it, and every other Send ID NAME_HELD). For any other Sendling a bar still
    ///         comes first: it outlasts the hold.
    function nameRefusal(bytes32 key, uint256 account, uint256 id) internal view returns (uint8) {
        Storage storage st = s();
        if (st.nameBlocked[key]) return st.nameBlockedByOwner[key] ? NAME_OWNERS_BLOCK : NAME_MODS_BLOCK;
        uint256 held = heldFor(key);
        if (held == 0 || held != id) {
            if (clearedByModerator(key, account)) return NAME_YOU_CLEARED;
            if (held != 0) return NAME_HELD;
        }
        uint256 owner = st.nameOf[key];
        if (owner != 0 && owner != id) return NAME_TAKEN;
        return NAME_FREE;
    }

    /// @notice Reverts with `sendlingName`'s error when `account` may not give Sendling `id` the name `name` (key
    ///         `key`) now (`nameRefusal`).
    function requireNameFree(string calldata name, bytes32 key, uint256 account, uint256 id) internal view {
        uint8 why = nameRefusal(key, account, id);
        if (why == NAME_FREE) return;
        if (why == NAME_OWNERS_BLOCK || why == NAME_MODS_BLOCK) revert SendlingNameBlocked(name);
        if (why == NAME_YOU_CLEARED) revert SendlingNameYouCleared(name);
        if (why == NAME_HELD) revert SendlingNameHeld(name, heldFor(key));
        revert SendlingNameTaken(name);
    }

    function _lower(bytes1 c) private pure returns (bytes1) {
        return c >= "A" && c <= "Z" ? bytes1(uint8(c) + 32) : c;
    }

    // ------------------------------------------------------------------
    // XP drops
    // ------------------------------------------------------------------

    /// @notice The leaf of `account` claiming `xp` for Sendling `id` in a drop of this diamond.
    function dropLeaf(uint256 account, uint256 id, uint256 xp) internal view returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(address(this), account, id, xp))));
    }

    /// @notice Folds `proof` into `node` with sorted-pair keccak256 and compares the result with `root`.
    function verify(bytes32[] calldata proof, bytes32 root, bytes32 node) internal pure returns (bool) {
        for (uint256 i; i < proof.length; ++i) {
            bytes32 p = proof[i];
            node = node < p ? keccak256(abi.encodePacked(node, p)) : keccak256(abi.encodePacked(p, node));
        }
        return node == root;
    }

    // ------------------------------------------------------------------
    // hooks
    // ------------------------------------------------------------------

    /// @notice A diamond-only hook's gate: the diamond's own self-call, and never a selector the owner marked
    ///         relayable (inside `rhRelay` the sender is the diamond too, so a relayable hook would be the operator's).
    function requireDiamond() internal view {
        if (msg.sender != address(this) || LibRhAccounts.s().relayable[msg.sig]) revert SendlingOnlyDiamond(msg.sender);
    }

    /// @notice The Send ID making this call: the relayed one inside a relay, else the sending wallet's (0: none).
    function callerAccount() internal view returns (uint256) {
        if (msg.sender == address(this)) return LibRhAccounts.relayed();
        return LibRhAccounts.accountOf(msg.sender);
    }

    function dec(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 digits;
        for (uint256 x = v; x != 0; x /= 10) ++digits;
        bytes memory b = new bytes(digits);
        for (; v != 0; v /= 10) b[--digits] = bytes1(uint8(48 + (v % 10)));
        return string(b);
    }
}
