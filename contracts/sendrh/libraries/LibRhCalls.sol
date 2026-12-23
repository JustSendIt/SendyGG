// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibGuard} from "../../libraries/LibGuard.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";
import {LibRhAccounts} from "./LibRhAccounts.sol";
import {LibRhPoints, RH_CALL_X, RH_CALL_HOLD, RH_HOP_HOLD} from "./LibRhPoints.sol";
import {IRhSpaces, rhSpaceId, RH_SPACE_KIND_SQUAD} from "../interfaces/IRhSpaces.sol";

// ---------------------------------------------------------------------------
// What rhCalls reads of a Robinhood Chain Uniswap-v2-style pair and its factory
// ---------------------------------------------------------------------------

interface IRhV2Pair {
    function factory() external view returns (address);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    function price0CumulativeLast() external view returns (uint256);
    function price1CumulativeLast() external view returns (uint256);
}

interface IRhV2Factory {
    function getPair(address tokenA, address tokenB) external view returns (address);
}

// ---------------------------------------------------------------------------
// Hooks into other SendRH modules (self-calls of the diamond). rhCalls calls a
// hook only when the diamond serves its selector; see CALLS.md.
// ---------------------------------------------------------------------------

/// @notice rhCommunity's Send Squads (Q4). Squad calls are refused until the
///         diamond serves these and `IRhSpaces.rhSpaceCanRead`.
interface IRhCallsSquadHooks {
    /// @notice May `account` send a call to squad `sid` now (a verified member, not read-only)?
    function rhSquadCanCall(uint256 sid, uint256 account) external view returns (bool);

    /// @notice Credits squad XP for `account`'s action, once per `ref` (the
    ///         site's `awardSquadXp`). Self-calls only.
    function rhSquadCredit(uint256 sid, uint256 account, uint256 amount, bytes32 ref) external returns (uint256 credited);
}

/// @notice rhCommunity (K5): a public call on a live community's own token by
///         a qualified member scores community XP and conviction. Optional.
interface IRhCallsCommunityHooks {
    function rhCommunityOnCall(address token, uint256 caller, uint256 callId) external;
}

/// @notice rhSocial: the call's post on the wall (the site writes one per
///         call, server.js:18019-18022), permanent. Optional.
interface IRhCallsSocialHooks {
    function rhSocialModulePost(uint256 author, uint8 kind, uint256 link, uint256 space, bytes32 contentHash, uint256 len)
        external
        returns (uint256 id);
}

/// @notice rhAccounts' strike ladder (the site's `flagUser`: read-only 24
///         hours, then a week, then for good) for a module's self-call, served
///         by RhModerationFacet. It never strikes a protected account (the
///         owner's, a moderator's) and never strikes inside a relay: a relayed
///         call that trips the spam trap is only flagged for a moderator's review.
interface IRhCallsAccountHooks {
    function rhFlagAccount(uint256 account, bytes32 reason) external returns (bool struck);
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/// @notice One observation of a pair and what `rhObserve` worked out from it.
///         Prices are the token's, in WETH per token, as UQ112x112.
struct RhObservationView {
    uint256 seq; // 0, 1, 2, … per pair (the ring keeps the last 96)
    uint256 timestamp;
    uint256 interval; // seconds since the previous observation (0 for a pair's first)
    uint8 flags; // LibRhCalls.OBS_*
    bool creditable; // calls are credited over this interval (given the liquidity floor)
    uint256 average; // the average price over the interval
    uint256 credited; // min(interval average, hour average), 0 while no hour average exists
    uint256 poolValue; // wei of WETH, both sides, at the interval average
    uint256 rootK; // √(reserve0 · reserve1) behind that value
    uint256 price0Cumulative;
    uint256 price1Cumulative;
}

struct RhPairView {
    address pair;
    bool registered;
    address token;
    bool tokenIs0; // the token is the pair's token0 (WETH is token1)
    address factory;
    bool dead; // the last attempt to observe found an empty pool
    uint256 lastRugAt; // the last observation that read the pool below the rug floor (0 = never)
    uint256 count; // observations ever recorded
    uint256 oldestSeq; // the oldest one the ring still holds
    uint256 nextObserveAt; // when `rhObserve` may record again
    RhObservationView latest; // zeroed when count == 0
}

struct RhCallView {
    uint256 id;
    uint256 account;
    uint256 squad;
    address token;
    address pair;
    uint256 createdAt;
    bytes32 noteHash;
    uint256 noteLen;
    uint256 postId; // its post in rhSocial (0 when rhSocial is not cut in)
    bool noDyor; // made without opening the token's full detail (client-asserted, as on the site)
    bool entryFixed;
    uint256 entry; // average over the entry window (0 while it is open)
    uint256 entryAt;
    uint256 lastPrice; // the interval average at the last settled observation ("Now")
    uint256 lastAt;
    int256 nowX; // lastPrice / entry − 1, WAD
    uint256 pairPrice; // the pair's latest interval average, settled or not
    int256 pairX;
    uint256 peak;
    uint256 peakAt;
    int256 peakX; // peak / entry − 1, WAD
    bytes1 grade; // S A B C D E by peak X ("-" while the entry is open)
    uint256 awardedX; // the highest X rung paid
    uint256 holdX; // the hold integral, hour·X, WAD
    uint256 holdPaid;
    uint256 pointsPaid;
    uint256 ladderPaid;
    bool dead;
    bool rugged;
    bool scored;
    uint256 pendingSteps; // observations waiting for `rhSettleCall`
    uint256 senders;
}

struct RhHopView {
    uint256 callId;
    uint256 account;
    bool exists;
    uint256 createdAt;
    bool paying; // the account's one paying Sent It on this token
    bool funded; // its holding was worth the funded minimum when it was last read (the Sent It, or a settle)
    bool entryFixed;
    uint256 entry;
    uint256 entryAt;
    int256 nowX; // the pair's latest average against this entry, WAD
    uint256 holdX;
    uint256 holdPaid;
    uint256 pointsPaid;
    uint256 pendingSteps;
    uint256 fire;
    uint256 rocket;
    uint256 comments;
    bool crew; // holds one of the call's 32 crew seats (worth the crew minimum when last read)
}

struct RhHopCommentView {
    uint256 id;
    uint256 callId;
    uint256 hopper;
    uint256 author;
    uint256 createdAt;
    bytes32 textHash;
    uint256 len;
}

struct RhCallAllowanceView {
    uint256 base; // CALL_LIMIT_BASE
    uint256 earned; // as last judged (a judgement may be due: see `evalDue`)
    uint256 diamondLevel; // always 0: Diamond Hands is a SendRH.com feature (DESIGN.md decision 2)
    uint256 limit;
    uint256 used; // calls this UTC day
    uint256 remaining;
    uint256 resetAt; // the next 00:00 UTC, 0 while a call is free
    bool evalDue; // the next call judges the matured calls first
    uint256 unscored; // calls not yet judged
}

struct RhCallsConfigView {
    address weth;
    uint256 minLiquidity;
    uint256 rugLiquidity;
    uint256 depthPerX;
    uint256 observationGap;
    uint256 observationRing;
    uint256 entryWindow;
    uint256 hourWindow;
    uint256 maxInterval;
    uint256 settleMaxSteps;
    uint256 callPointsCap;
    uint256 hopPointsCap;
    uint256 callCount;
    uint256 commentCount;
    uint256 fundMin; // wei of WETH a Sender's holding must be worth to count as funded
    uint256 crewMin; // and to sit in the crew (the site's $20, CREW_MIN_SPEND_USD)
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

error RhCallsAlreadyInitialized();
error RhCallsZeroAddress();
error RhCallsNotAPair(address pair);
/// @notice The owner has not named the factory that made this pair.
error RhCallsUnknownFactory(address factory);
/// @notice The factory does not know this pair (a look-alike contract).
error RhCallsNotFactoryPair(address pair, address factory);
/// @notice A callable pair has WETH on one side and the token on the other.
error RhCallsNotWethPair(address pair);
error RhCallsTokenMismatch(address token, address pairToken);
/// @notice WETH is the base asset, not a callable token.
error RhCallsBaseAsset(address token);
/// @notice One call per token per account per squad (0 = public).
error RhCallsDuplicate(uint256 existingId);
/// @notice Every call of the day's allowance is used; it is whole again at `resetAt` (00:00 UTC).
error RhCallsDailyLimit(uint256 limit, uint256 used, uint256 resetAt);
/// @notice The pool holds nothing, so it has no live price.
error RhCallsNoPrice(address pair);
/// @notice A linked wallet is the token's `owner()`.
error RhCallsOwnToken(address token, address owner);
/// @notice The pool is worth less than the floor (wei of WETH, both sides).
error RhCallsThinPool(uint256 value, uint256 floor);
error RhCallsNotSquadMember(uint256 squad, uint256 account);
/// @notice The diamond does not serve the squad hooks yet.
error RhCallsSquadsUnavailable();
error RhCallsUnknownCall(uint256 id);
error RhCallsOwnCall(uint256 id);
error RhCallsNotSender(uint256 callId, uint256 account);
/// @notice A reaction is 1 (fire) or 2 (rocket).
error RhCallsBadReaction(uint8 kind);
error RhCallsEmptyText();
/// @notice A note is at most 840 UTF-8 bytes (280 characters), a comment 1,200 (300 code points).
error RhCallsTextTooLong(uint256 len, uint256 max);
/// @notice Observations of a pair are at least 15 minutes apart.
error RhCallsTooSoon(address pair, uint256 readyAt);
error RhCallsBadFloors();
error RhCallsTooMany(uint256 count, uint256 max);
error RhCallsSameValue();
/// @notice The funded minimum is above 0 and at most the crew minimum.
error RhCallsBadHoldFloors();

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

interface IRhCallsEvents {
    event RhCallPairRegistered(address indexed pair, address indexed token, bool tokenIs0, address indexed factory);
    event RhCallObserved(
        address indexed pair,
        uint256 indexed seq,
        uint256 price0Cumulative,
        uint256 price1Cumulative,
        uint256 average,
        uint256 credited,
        uint256 poolValue,
        uint8 flags
    );
    event RhCallPairDead(address indexed pair, bool dead);
    event RhCallPairRugReading(address indexed pair, uint256 indexed seq, uint256 poolValue);
    event RhCallMade(
        uint256 indexed id,
        uint256 indexed account,
        address indexed token,
        address pair,
        uint256 squad,
        bytes32 noteHash,
        uint256 postId,
        bool noDyor,
        uint256 opened
    );
    event RhCallEntry(uint256 indexed id, uint256 indexed hopper, uint256 entry, uint256 entryAt, bool late);
    event RhCallSettled(uint256 indexed id, uint256 fromSeq, uint256 toSeq, uint256 peak, uint256 lastPrice, uint256 holdX, uint256 pointsPaid);
    event RhCallRung(uint256 indexed id, uint256 indexed x, uint256 paid);
    event RhCallHold(uint256 indexed id, uint256 indexed hopper, uint256 base, uint256 paid);
    event RhCallRugged(uint256 indexed id, uint256 indexed account, uint256 earnedLimit);
    event RhCallLimitJudged(uint256 indexed account, uint256 earnedLimit, bool good);
    event RhCallSpam(uint256 indexed account, bool flagged);
    event RhHopped(uint256 indexed callId, uint256 indexed account, uint256 indexed caller, bool paying, bool funded, uint256 paid);
    event RhHopSettled(uint256 indexed callId, uint256 indexed account, uint256 fromSeq, uint256 toSeq, uint256 holdX, uint256 pointsPaid);
    event RhHopReacted(uint256 indexed callId, uint256 indexed hopper, uint256 indexed reactor, uint8 kind, bool on);
    event RhHopCommented(uint256 indexed id, uint256 indexed callId, uint256 indexed hopper, uint256 author, bytes32 textHash);
    event RhCallFactorySet(address indexed factory, bool allowed);
    event RhCallFloorsSet(uint256 minLiquidity, uint256 rugLiquidity, uint256 depthPerX);
    /// @notice A settle (or the Sent It) read the Sender's holding: `funded` is whether it is worth the funded minimum.
    event RhHopFunded(uint256 indexed callId, uint256 indexed account, bool funded, uint256 value);
    /// @notice A Sender took (`seated`) or left one of the call's 32 crew seats.
    event RhCrewSeat(uint256 indexed callId, uint256 indexed account, bool seated, uint256 value);
    event RhCallHoldFloorsSet(uint256 fundMin, uint256 crewMin);
}

/**
 * @title LibRhCalls
 * @notice SendRH's Send Calls and "Sent It" (JustSendIt server.js:15351-15721,
 *         17949-18223, 2875-2929): a member goes on the record that a token
 *         will run, and others join the call. Prices come from the token's own
 *         Robinhood Chain Uniswap-v2-style pair with WETH, never from USD.
 * @dev    How prices are read:
 *         - `observe` stores the pair's cumulative prices (extrapolated to the
 *           second, as Uniswap's oracle library does) in a ring of 96 per
 *           pair, at least 15 minutes apart, and works out the interval's
 *           average, the trailing average over at least an hour, and the
 *           pool's value 2·√(k·price) in WETH. Trades in the observing second
 *           add no time to a cumulative, and reserves that changed in that
 *           second are not trusted (the previous k is carried), so a flash
 *           trade or flash liquidity around an observation moves nothing.
 *         - A call's entry is the average from the moment it is made to the
 *           first observation at least 15 minutes later.
 *         - Settlement is lazy: `settleCall` walks the observations since the
 *           last settlement and pays the X ladder and the hold bonus interval
 *           by interval, each interval one payout as one site refresh was.
 *         CALLS.md lists every rule, what is exact, and what was adapted.
 */
library LibRhCalls {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.calls")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x82c980963b93a6b59f3d064b22c91f7441d355399a78d972916c0c7be7de1a00;

    bytes32 internal constant MODULE = "sendrh.calls";

    // ---- observations -------------------------------------------------
    uint256 internal constant OBS_RING = 96; // 24 hours at the 15-minute cadence
    uint256 internal constant OBS_GAP = 15 minutes; // the diamond's own TWAP spacing
    uint256 internal constant ENTRY_WINDOW = 15 minutes;
    uint256 internal constant HOUR = 1 hours; // CALL_MEDIAN_MS: credit off at least an hour of prices
    uint256 internal constant MAX_HOUR_SPAN = 3 hours; // an hour window may stretch to 1 h + MAX_INTERVAL
    uint256 internal constant MAX_INTERVAL = 2 hours; // a longer gap is never credited (never back-paid)
    uint256 internal constant SPIKE = 3; // PRICE_MAX_SPIKE
    uint256 internal constant SETTLE_MAX_STEPS = 96; // one settlement walks at most the whole ring
    uint256 internal constant OBSERVE_BATCH_MAX = 32;
    uint256 internal constant EXT_GAS = 30_000; // gas for one read of an untrusted token

    uint8 internal constant OBS_FIRST = 1; // a pair's first observation: no interval
    uint8 internal constant OBS_CREDITABLE = 2;
    uint8 internal constant OBS_GAP_TOO_LONG = 4;
    uint8 internal constant OBS_NO_HOUR = 8; // no observation an hour back yet
    uint8 internal constant OBS_SPIKE = 16; // the interval ran above 3× the hour average
    uint8 internal constant OBS_CARRIED_K = 32; // the pool changed in the observing second: k carried

    // ---- the allowance (server.js:2878-2885, 15361-15362), counted per UTC day: every daily thing resets at
    //      00:00 UTC (the owner, 2026-12-13)
    uint256 internal constant LIMIT_BASE = 5;
    uint256 internal constant LIMIT_MIN = 1;
    uint256 internal constant MATURE = 1 days;
    uint256 internal constant DAY = 1 days;
    uint256 internal constant SPAM_WINDOW = 1 hours;
    uint256 internal constant SPAM_MIN = 3;
    uint256 internal constant RUG_PENALTY = 2;
    uint256 internal constant EVAL_SCAN = 32;
    bytes32 internal constant SPAM_REASON = "rhcalls.spam";
    bytes32 internal constant SQUADS_MODULE = "sendrh.community"; // LibRhCommunity.MODULE: squad credits pause with it
    uint256 internal constant NOTE_MAX_BYTES = 840; // 280 UTF-16 code units (server.js:17997) as UTF-8
    uint256 internal constant COMMENT_MAX_BYTES = 1200; // 300 code points (server.js:18165) as UTF-8
    uint8 internal constant SOCIAL_POST_CALL = 3; // LibRhSocial RH_POST_CALL

    // ---- the site's rate limits (server.js:17953, 18179, 18117), as LibRhAccounts fixed windows
    bytes32 internal constant RATE_CALL = "call"; // 10 per 10 min
    bytes32 internal constant RATE_HOP = "hop"; // 40 per 10 min
    bytes32 internal constant RATE_REACT = "react"; // 60 per 10 min, shared with post reactions (rhSocial)
    bytes32 internal constant RATE_COMMENT = "cmt"; // 25 per 10 min, shared with post comments (rhSocial)
    uint256 internal constant RATE_WINDOW = 10 minutes;
    uint256 internal constant RATE_CALL_MAX = 10;
    uint256 internal constant RATE_HOP_MAX = 40;
    uint256 internal constant RATE_REACT_MAX = 60;
    uint256 internal constant RATE_COMMENT_MAX = 25;

    // ---- what a call pays (server.js:2306, 15363-15422) ----------------
    uint256 internal constant PTS_SEND_CALL = 120; // × size, and size is 1 here (no USD)
    uint256 internal constant PTS_HOP_ON = 30;
    uint256 internal constant PTS_REACT_GIVE = 6;
    uint256 internal constant PTS_REACT_GET = 9;
    uint256 internal constant PTS_COMMENT = 24;
    uint256 internal constant X_RUNG = 170; // rung m pays 170 + 17 × (m − 1)
    uint256 internal constant X_STEP = 17;
    uint256 internal constant X_CAP = 50;
    uint256 internal constant CALL_POINTS_CAP = 737_627; // xpForLevel(70)
    uint256 internal constant HOP_POINTS_CAP = 184_407; // round(CALL_POINTS_CAP / 4)
    uint256 internal constant X_BUDGET = 221_288; // floor(CALL_POINTS_CAP × 0.3)
    uint256 internal constant OPEN_STACK_MAX = 10;
    uint256 internal constant HOLD_K = 2;
    uint256 internal constant HOLD_X_CAP = 50;
    uint256 internal constant HOLD_DT_CAP = 30 minutes;
    uint256 internal constant HOLD_MAX = 750_000;
    uint256 internal constant MIN_HOLD_AWARD = 20;
    uint256 internal constant HOLD_X_STORE_MAX = 1e24; // 1,000,000 hour·X: far past where HOLD_MAX binds
    uint256 internal constant CREW_SCAN = 32; // the crew is counted among 32 seats of Senders who hold enough
    uint256 internal constant CREW_FULL = 20; // 1 + 0.1 × 20 = the 3× cap
    uint256 internal constant WAD = 1e18;

    // ---- the site's dollar floors, restated in WETH (both sides of the pool) at $2,700/ETH
    uint256 internal constant DEFAULT_MIN_LIQUIDITY = 0.74 ether; // MIN_CALL_LIQ $2,000
    uint256 internal constant DEFAULT_RUG_LIQUIDITY = 0.037 ether; // RUG_LIQ_FLOOR $100
    uint256 internal constant DEFAULT_DEPTH_PER_X = 0.185 ether; // CALL_DEPTH_USD_PER_X $500
    // ---- what a Sender's holding must be worth, in wei of WETH at the pair's observed average
    uint256 internal constant DEFAULT_FUND_MIN = 0.00037 ether; // $1: dust is not a position (the site's spend > 0)
    uint256 internal constant DEFAULT_CREW_MIN = 0.0074 ether; // CREW_MIN_SPEND_USD $20

    // ---- flags --------------------------------------------------------
    uint8 internal constant CALL_ENTRY = 1;
    uint8 internal constant CALL_RUGGED = 2;
    uint8 internal constant CALL_SCORED = 4;
    uint8 internal constant CALL_NO_DYOR = 8;
    uint8 internal constant HOP_EXISTS = 1;
    uint8 internal constant HOP_PAYING = 2;
    uint8 internal constant HOP_FUNDED = 4;
    uint8 internal constant HOP_ENTRY = 8;
    uint8 internal constant HOP_CREW = 16; // in `crew[callId]`
    uint8 internal constant REACT_FIRE = 1;
    uint8 internal constant REACT_ROCKET = 2;

    // ---- refs (the site's ref strings, as hashes) -----------------------
    bytes32 internal constant TAG_CALLOPEN = "callopen";
    bytes32 internal constant TAG_CALLOPEN_SQUAD = "callopen:sq";
    bytes32 internal constant TAG_HOP = "hop";
    bytes32 internal constant TAG_CALLX = "callx";
    bytes32 internal constant TAG_HOPREACT = "hopreact";
    bytes32 internal constant TAG_HOPREACTGET = "hopreactget";
    bytes32 internal constant TAG_HOPCOMMENT = "hopcomment";

    bytes4 private constant OWNER_SELECTOR = 0x8da5cb5b; // owner()
    bytes4 private constant BALANCE_SELECTOR = 0x70a08231; // balanceOf(address)

    struct Obs {
        // slot 0
        uint8 flags;
        uint112 rootK;
        uint96 poolValue;
        uint32 t;
        // slot 1
        uint224 avg;
        uint32 dt;
        // slot 2
        uint224 credit;
        // slots 3-4
        uint256 cum0;
        uint256 cum1;
    }

    struct Pair {
        address token;
        bool tokenIs0;
        bool registered;
        bool dead;
        uint32 lastRugAt;
        uint32 count;
        address factory;
        Obs[96] ring; // OBS_RING
    }

    struct Call {
        // slot 0
        uint64 account;
        uint64 squad;
        uint32 createdAt;
        uint32 entryAt;
        uint8 flags;
        uint8 awardedX;
        uint32 pointsPaid;
        // slot 1
        address pair;
        uint32 anchorSeq; // the pair's observation count when the call was made
        uint32 next; // the next observation to settle
        uint32 xSpent;
        // slot 2
        address token;
        uint32 holdPaid;
        uint32 peakAt;
        uint32 lastAt;
        // slot 3
        uint256 anchorCum; // the token's cumulative price when the call was made
        // slot 4
        uint224 entry;
        // slot 5
        uint224 peak;
        // slot 6
        uint224 lastAvg;
        // slot 7
        uint96 holdX;
        uint64 postId; // its post in rhSocial (0 when rhSocial is not cut in)
        uint16 noteLen;
        // slot 8
        bytes32 noteHash;
    }

    struct Hop {
        // slot 0
        uint32 createdAt;
        uint32 entryAt;
        uint8 flags;
        uint32 anchorSeq;
        uint32 next;
        uint32 holdPaid;
        uint32 pointsPaid;
        // slot 1
        uint256 anchorCum;
        // slot 2
        uint224 entry;
        // slot 3
        uint96 holdX;
    }

    struct Caller {
        uint8 earned; // 0 = never judged (CALL_LIMIT_BASE)
        uint32 evalAt;
        uint8 head; // the oldest of `times`
        uint32[5] times; // the last five call times (LIMIT_BASE: no Diamond boost on chain)
    }

    struct Comment {
        uint64 callId;
        uint64 hopper;
        uint64 author;
        uint32 createdAt;
        uint16 len; // UTF-8 bytes, as the author declares them
        bytes32 textHash;
    }

    /// @custom:storage-location erc7201:send.sendrh.calls
    struct Storage {
        bool initialized;
        address weth;
        uint96 minLiquidity;
        uint96 rugLiquidity;
        uint96 depthPerX;
        uint256 callCount;
        uint256 commentCount;
        mapping(address => bool) factories;
        mapping(address => Pair) pairs;
        mapping(uint256 => Call) calls;
        mapping(uint256 => mapping(address => mapping(uint256 => uint256))) callOf; // account => token => squad => id
        mapping(uint256 => uint256[]) callsOf; // account => its calls
        mapping(uint256 => Caller) callers;
        mapping(uint256 => uint256[]) unscored; // account => calls not yet judged
        mapping(uint256 => mapping(uint256 => Hop)) hops; // call => account
        mapping(uint256 => uint256[]) senders; // call => accounts, in order
        mapping(uint256 => uint256[]) crew; // call => its first CREW_SCAN funded paying Senders
        mapping(uint256 => mapping(address => uint256)) payingHop; // account => token => call
        mapping(uint256 => mapping(uint256 => mapping(uint256 => uint8))) reacted; // call => hopper => reactor => REACT_* bits
        mapping(uint256 => mapping(uint256 => uint32[3])) reactions; // call => hopper => [_, fire, rocket]
        mapping(uint256 => Comment) comments;
        mapping(uint256 => mapping(uint256 => uint256[])) commentsOn; // call => hopper => comment ids
        // ---- appended: what a Sender's holding must be worth (0 = the defaults) ----
        uint96 fundMin;
        uint96 crewMin;
    }

    /// @dev The read of a pair at this second.
    struct Reading {
        uint256 reserve0;
        uint256 reserve1;
        uint256 cum0;
        uint256 cum1;
        bool touched; // the pool changed in this very second
    }

    /// @dev One observation interval, as settlement reads it.
    struct Step {
        uint256 t;
        uint256 dt;
        uint256 avg;
        uint256 credit;
        uint256 depthX;
        bool liquid;
        bool creditable;
    }

    struct Entry {
        bool found;
        bool late;
        uint256 seq;
        uint256 at;
        uint256 price;
    }

    struct Floors {
        uint256 minLiquidity;
        uint256 depthPerX;
    }

    /// @dev A settlement's working copy of a call or a Sent It.
    struct Run {
        uint256 id;
        uint256 hopper; // 0 for the call itself
        uint256 account; // who is paid (the caller, or the Sender)
        uint256 squad; // a squad call pays its squad
        uint256 entry;
        uint256 bonus100; // the crew factor (100 = 1×)
        uint256 cap; // the lifetime budget
        bytes32 holdKind;
        uint256 lastAvg;
        uint256 lastAt;
        uint256 peak;
        uint256 peakAt;
        uint256 holdX;
        uint256 holdPaid;
        uint256 pointsPaid;
        uint256 xSpent;
        uint256 awardedX;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // configuration
    // ------------------------------------------------------------------

    function setFactory(address factory, bool allowed) internal {
        if (factory == address(0)) revert RhCallsZeroAddress();
        Storage storage st = s();
        if (st.factories[factory] == allowed) revert RhCallsSameValue();
        st.factories[factory] = allowed;
        emit IRhCallsEvents.RhCallFactorySet(factory, allowed);
    }

    /// @notice Pool values in wei of WETH, both sides of the pool.
    function setFloors(uint256 minLiquidity, uint256 rugLiquidity, uint256 depthPerX) internal {
        if (
            minLiquidity == 0 || depthPerX == 0 || rugLiquidity > minLiquidity || minLiquidity > type(uint96).max
                || depthPerX > type(uint96).max
        ) revert RhCallsBadFloors();
        Storage storage st = s();
        st.minLiquidity = uint96(minLiquidity);
        st.rugLiquidity = uint96(rugLiquidity);
        st.depthPerX = uint96(depthPerX);
        emit IRhCallsEvents.RhCallFloorsSet(minLiquidity, rugLiquidity, depthPerX);
    }

    /// @notice What a Sender's holding must be worth, in wei of WETH: to count as funded, and to sit in the crew.
    function setHoldFloors(uint256 fundMin_, uint256 crewMin_) internal {
        if (fundMin_ == 0 || fundMin_ > crewMin_ || crewMin_ > type(uint96).max) revert RhCallsBadHoldFloors();
        Storage storage st = s();
        st.fundMin = uint96(fundMin_);
        st.crewMin = uint96(crewMin_);
        emit IRhCallsEvents.RhCallHoldFloorsSet(fundMin_, crewMin_);
    }

    function fundMin() internal view returns (uint256 v) {
        v = s().fundMin;
        if (v == 0) v = DEFAULT_FUND_MIN;
    }

    function crewMin() internal view returns (uint256 v) {
        v = s().crewMin;
        if (v == 0) v = DEFAULT_CREW_MIN;
    }

    function floors() internal view returns (Floors memory f) {
        Storage storage st = s();
        f.minLiquidity = st.minLiquidity;
        f.depthPerX = st.depthPerX;
    }

    // ------------------------------------------------------------------
    // pairs and observations
    // ------------------------------------------------------------------

    /// @notice The pair's record, registered (and checked) the first time it is seen.
    function pairOf(address pair) internal returns (Pair storage p) {
        p = s().pairs[pair];
        if (!p.registered) register(p, pair);
    }

    /// @dev A pair counts only if a factory the owner named made it, and it
    ///      holds WETH on one side and something else on the other.
    function register(Pair storage p, address pair) private {
        if (pair.code.length == 0) revert RhCallsNotAPair(pair);
        address factory = IRhV2Pair(pair).factory();
        if (!s().factories[factory]) revert RhCallsUnknownFactory(factory);
        address t0 = IRhV2Pair(pair).token0();
        address t1 = IRhV2Pair(pair).token1();
        if (IRhV2Factory(factory).getPair(t0, t1) != pair) revert RhCallsNotFactoryPair(pair, factory);
        address weth = s().weth;
        bool tokenIs0;
        if (t1 == weth && t0 != weth) tokenIs0 = true;
        else if (t0 != weth || t1 == weth) revert RhCallsNotWethPair(pair);
        p.token = tokenIs0 ? t0 : t1;
        p.tokenIs0 = tokenIs0;
        p.factory = factory;
        p.registered = true;
        emit IRhCallsEvents.RhCallPairRegistered(pair, p.token, tokenIs0, factory);
    }

    /// @notice The pair's reserves and cumulative prices extrapolated to this
    ///         second (Uniswap's UniswapV2OracleLibrary).
    function readPair(address pair) internal view returns (Reading memory r) {
        (uint112 r0, uint112 r1, uint32 last) = IRhV2Pair(pair).getReserves();
        r.reserve0 = r0;
        r.reserve1 = r1;
        r.cum0 = IRhV2Pair(pair).price0CumulativeLast();
        r.cum1 = IRhV2Pair(pair).price1CumulativeLast();
        uint32 nowT = uint32(block.timestamp);
        r.touched = last == nowT;
        if (!r.touched && r0 != 0 && r1 != 0) {
            unchecked {
                uint32 elapsed = nowT - last;
                r.cum0 += ((uint256(r1) << 112) / r0) * elapsed;
                r.cum1 += ((uint256(r0) << 112) / r1) * elapsed;
            }
        }
    }

    /// @notice The token's cumulative price now (the side the pair keeps for it).
    function tokenCumulative(Pair storage p, Reading memory r) internal view returns (uint256) {
        return p.tokenIs0 ? r.cum0 : r.cum1;
    }

    function nextObserveAt(Pair storage p) internal view returns (uint256) {
        uint256 n = p.count;
        if (n == 0) return 0;
        return uint256(p.ring[(n - 1) % OBS_RING].t) + OBS_GAP;
    }

    /// @notice Records an observation of `pair` (registering it first).
    /// @param strict revert when the last observation is under 15 minutes old (else return false)
    /// @return recorded false when too soon, or when the pool is empty (it is then marked dead)
    function observe(address pair, bool strict) internal returns (bool recorded) {
        Pair storage p = pairOf(pair);
        uint256 n = p.count;
        uint256 readyAt = nextObserveAt(p);
        if (n > 0 && block.timestamp < readyAt) {
            if (strict) revert RhCallsTooSoon(pair, readyAt);
            return false;
        }
        Reading memory r = readPair(pair);
        if (r.reserve0 == 0 || r.reserve1 == 0) {
            if (!p.dead) {
                p.dead = true;
                emit IRhCallsEvents.RhCallPairDead(pair, true);
            }
            return false;
        }
        Obs memory o = build(p, n, r);
        p.ring[n % OBS_RING] = o;
        p.count = uint32(n + 1);
        if (p.dead) {
            p.dead = false;
            emit IRhCallsEvents.RhCallPairDead(pair, false);
        }
        // the rug floor reads the pool as it stands now (its own k, or the last
        // trusted one), never the interval's minimum: added liquidity is no rug
        if (o.flags & OBS_FIRST == 0 && o.rootK != 0) {
            uint256 live = poolValue(o.rootK, o.avg);
            if (live < s().rugLiquidity) {
                p.lastRugAt = uint32(block.timestamp);
                emit IRhCallsEvents.RhCallPairRugReading(pair, n, live);
            }
        }
        emit IRhCallsEvents.RhCallObserved(pair, n, o.cum0, o.cum1, o.avg, o.credit, o.poolValue, o.flags);
        return true;
    }

    /// @dev Works out observation `n` from the reading and the ring.
    function build(Pair storage p, uint256 n, Reading memory r) private view returns (Obs memory o) {
        o.t = uint32(block.timestamp);
        o.cum0 = r.cum0;
        o.cum1 = r.cum1;
        uint256 rootK = r.touched ? 0 : LibSendMath.sqrt(r.reserve0 * r.reserve1);
        if (n == 0) {
            o.flags = r.touched ? OBS_FIRST | OBS_CARRIED_K : OBS_FIRST;
            o.rootK = uint112(rootK);
            return o;
        }
        Obs storage prev = p.ring[(n - 1) % OBS_RING];
        if (r.touched) {
            rootK = prev.rootK;
            o.flags = OBS_CARRIED_K;
        }
        o.rootK = uint112(rootK);
        uint256 dt = block.timestamp - prev.t;
        o.dt = uint32(dt);
        uint256 cumNow = tokenCumulative(p, r);
        uint256 avg;
        unchecked {
            avg = (cumNow - (p.tokenIs0 ? prev.cum0 : prev.cum1)) / dt;
        }
        o.avg = uint224(avg);
        o.poolValue = poolValue(prev.rootK < rootK ? prev.rootK : rootK, avg);
        if (dt > MAX_INTERVAL) o.flags |= OBS_GAP_TOO_LONG;
        (bool found, uint256 hourAvg) = hourAverage(p, n, cumNow);
        if (!found) {
            o.flags |= OBS_NO_HOUR;
        } else {
            o.credit = uint224(avg < hourAvg ? avg : hourAvg);
            if (avg > hourAvg * SPIKE) o.flags |= OBS_SPIKE;
        }
        if (o.flags & (OBS_GAP_TOO_LONG | OBS_NO_HOUR | OBS_SPIKE) == 0 && o.credit > 0) o.flags |= OBS_CREDITABLE;
    }

    /// @dev The average from the newest observation at least an hour old to
    ///      now; none when that observation is over three hours old.
    function hourAverage(Pair storage p, uint256 n, uint256 cumNow) private view returns (bool found, uint256 avg) {
        if (block.timestamp < HOUR) return (false, 0);
        uint256 target = block.timestamp - HOUR;
        uint256 oldest = n > OBS_RING ? n - OBS_RING : 0;
        for (uint256 j = n; j > oldest;) {
            unchecked {
                --j;
            }
            Obs storage o = p.ring[j % OBS_RING];
            if (o.t <= target) {
                uint256 width = block.timestamp - o.t;
                if (width > MAX_HOUR_SPAN) return (false, 0);
                unchecked {
                    avg = (cumNow - (p.tokenIs0 ? o.cum0 : o.cum1)) / width;
                }
                return (true, avg);
            }
        }
    }

    /// @notice The pool's value in wei of WETH (both sides) at `price` (WETH
    ///         per token, UQ112x112): 2·√(k·price). Swaps only grow k, so only
    ///         a withdrawal of liquidity (or the price itself) can lower it.
    function poolValue(uint256 rootK, uint256 price) internal pure returns (uint96) {
        uint256 v = (2 * rootK * LibSendMath.sqrt(price)) >> 56;
        return v > type(uint96).max ? type(uint96).max : uint96(v);
    }

    function stepAt(Pair storage p, uint256 seq, Floors memory f) internal view returns (Step memory st) {
        Obs storage o = p.ring[seq % OBS_RING];
        st.t = o.t;
        st.dt = o.dt;
        st.avg = o.avg;
        st.credit = o.credit;
        uint256 v = o.poolValue;
        st.liquid = o.flags & OBS_FIRST == 0 && v >= f.minLiquidity;
        st.depthX = v / f.depthPerX;
        st.creditable = st.liquid && o.flags & OBS_CREDITABLE != 0;
    }

    function oldestSeq(Pair storage p) internal view returns (uint256) {
        uint256 n = p.count;
        return n > OBS_RING ? n - OBS_RING : 0;
    }

    /// @notice The entry: the average from the anchor (`madeAt`, `anchorCum`)
    ///         to the first observation at least ENTRY_WINDOW later. When that
    ///         observation has left the ring, the oldest later one closes the
    ///         window and the entry is the higher of the long average and that
    ///         interval's own ("late"), so waiting never lowers an entry.
    function findEntry(Pair storage p, uint256 madeAt, uint256 anchorSeq, uint256 anchorCum)
        internal
        view
        returns (Entry memory e)
    {
        uint256 n = p.count;
        uint256 oldest = oldestSeq(p);
        uint256 closesAt = madeAt + ENTRY_WINDOW;
        for (uint256 j = anchorSeq > oldest ? anchorSeq : oldest; j < n; ++j) {
            Obs storage o = p.ring[j % OBS_RING];
            if (o.t < closesAt) continue;
            e.found = true;
            e.seq = j;
            e.at = o.t;
            uint256 avg;
            unchecked {
                avg = ((p.tokenIs0 ? o.cum0 : o.cum1) - anchorCum) / (o.t - madeAt);
            }
            // the observation before `oldest` is gone; its time is still known from `dt`
            e.late = j == oldest && anchorSeq < oldest && uint256(o.t) - o.dt >= closesAt;
            if (e.late && o.avg > avg) avg = o.avg;
            e.price = avg == 0 ? 1 : avg;
            return e;
        }
    }

    // ------------------------------------------------------------------
    // X, the hold curve and budgets
    // ------------------------------------------------------------------

    /// @notice (price / entry − 1) in WAD, capped at `capX` whole Xs; 0 at or below the entry.
    function gainWad(uint256 price, uint256 entry, uint256 capX) internal pure returns (uint256 g) {
        if (price <= entry || capX == 0) return 0;
        if (price / entry > capX) return capX * WAD;
        g = LibSendMath.mulDiv(price, WAD, entry) - WAD;
        if (g > capX * WAD) g = capX * WAD;
    }

    /// @notice floor(price / entry − 1): the whole Xs reached.
    function wholeX(uint256 price, uint256 entry) internal pure returns (uint256) {
        uint256 q = price / entry;
        return q > 0 ? q - 1 : 0;
    }

    /// @notice price / entry − 1 in WAD, signed (for views).
    function xWad(uint256 price, uint256 entry) internal pure returns (int256) {
        if (entry == 0) return 0;
        if (price / entry >= 1e40) return int256(1e58);
        return int256(LibSendMath.mulDiv(price, WAD, entry)) - int256(WAD);
    }

    /// @notice The site's `accrueHold` integral: + min(dt, 0.5 h) × min(X, 50).
    function accrue(uint256 holdX, uint256 gain, uint256 dt) internal pure returns (uint256 x) {
        if (gain == 0 || dt == 0) return holdX;
        if (dt > HOLD_DT_CAP) dt = HOLD_DT_CAP;
        x = holdX + (dt * gain) / 1 hours;
        if (x > HOLD_X_STORE_MAX) x = HOLD_X_STORE_MAX;
    }

    /// @notice owed = min(750,000, 2 × holdX^1.5 × crew), whole points.
    function owed(uint256 holdX, uint256 bonus100) internal pure returns (uint256 o) {
        if (holdX == 0) return 0;
        uint256 pow15 = (holdX * LibSendMath.sqrt(holdX * WAD)) / WAD;
        o = (HOLD_K * pow15 * bonus100) / (100 * WAD);
        if (o > HOLD_MAX) o = HOLD_MAX;
    }

    /// @notice The site's `callHeadroom`: what is left of the budget, and at most a tenth of it per payout.
    function headroom(uint256 paid, uint256 cap) internal pure returns (uint256) {
        uint256 left = paid >= cap ? 0 : cap - paid;
        uint256 perEvent = cap / 10;
        return left < perEvent ? left : perEvent;
    }

    /// @notice Pays `base` of `kind` to the account, or `min(base, cap)` squad XP for a squad call.
    /// @param cap the most it may pay (0 pays nothing, and spends no ref)
    function pay(uint256 account, uint256 squad, bytes32 kind, uint256 base, bytes32 ref_, uint256 cap, uint256 compBase)
        internal
        returns (uint256 got)
    {
        if (base == 0 || cap == 0) return 0;
        if (squad != 0) {
            uint256 amount = base < cap ? base : cap;
            got = squadXp(squad, account, amount, ref_);
            if (got > amount) got = amount;
            return got;
        }
        return LibRhPoints.award(account, kind, base, ref_, cap, compBase);
    }

    function ref(bytes32 tag, uint256 a, uint256 b) internal pure returns (bytes32) {
        return keccak256(abi.encode(tag, a, b));
    }

    function ref(bytes32 tag, uint256 a, uint256 b, uint256 c) internal pure returns (bytes32) {
        return keccak256(abi.encode(tag, a, b, c));
    }

    function ref(bytes32 tag, uint256 a, uint256 b, uint256 c, uint256 d) internal pure returns (bytes32) {
        return keccak256(abi.encode(tag, a, b, c, d));
    }

    // ------------------------------------------------------------------
    // hooks (self-calls, only when the diamond serves them)
    // ------------------------------------------------------------------

    function serves(bytes4 selector) internal view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress != address(0);
    }

    function requireSquads() internal view {
        if (
            !serves(IRhCallsSquadHooks.rhSquadCanCall.selector) || !serves(IRhCallsSquadHooks.rhSquadCredit.selector)
                || !serves(IRhSpaces.rhSpaceCanRead.selector)
        ) revert RhCallsSquadsUnavailable();
    }

    /// @notice May `account` send a call to squad `sid` (rhCommunity's answer)?
    function squadCanCall(uint256 sid, uint256 account) internal view returns (bool) {
        if (!serves(IRhCallsSquadHooks.rhSquadCanCall.selector)) revert RhCallsSquadsUnavailable();
        return IRhCallsSquadHooks(address(this)).rhSquadCanCall(sid, account);
    }

    /// @notice The site's `canReadSquad`: may `account` see squad `sid`'s calls (and act on them)?
    function squadCanRead(uint256 sid, uint256 account) internal view returns (bool) {
        if (!serves(IRhSpaces.rhSpaceCanRead.selector)) revert RhCallsSquadsUnavailable();
        return IRhSpaces(address(this)).rhSpaceCanRead(rhSpaceId(RH_SPACE_KIND_SQUAD, sid), account);
    }

    function squadXp(uint256 squad, uint256 account, uint256 amount, bytes32 ref_) internal returns (uint256) {
        if (amount == 0) return 0;
        if (!serves(IRhCallsSquadHooks.rhSquadCredit.selector)) revert RhCallsSquadsUnavailable();
        return IRhCallsSquadHooks(address(this)).rhSquadCredit(squad, account, amount, ref_);
    }

    /// @return flagged whether rhAccounts' strike ladder struck the account (never inside a relay, never a
    ///         protected account: then rhAccounts only flags it for a moderator's review)
    function flagSpam(uint256 account) internal returns (bool flagged) {
        if (serves(IRhCallsAccountHooks.rhFlagAccount.selector)) {
            flagged = IRhCallsAccountHooks(address(this)).rhFlagAccount(account, SPAM_REASON);
        }
        emit IRhCallsEvents.RhCallSpam(account, flagged);
    }

    function communityOnCall(address token, uint256 caller, uint256 callId) internal {
        if (serves(IRhCallsCommunityHooks.rhCommunityOnCall.selector)) {
            IRhCallsCommunityHooks(address(this)).rhCommunityOnCall(token, caller, callId);
        }
    }

    /// @notice The call's post on the wall (or in its squad), 0 when rhSocial is not cut in.
    function socialPost(uint256 author, uint256 callId, uint256 squad, bytes32 noteHash, uint256 noteLen)
        internal
        returns (uint256)
    {
        if (!serves(IRhCallsSocialHooks.rhSocialModulePost.selector)) return 0;
        uint256 space = squad == 0 ? 0 : rhSpaceId(RH_SPACE_KIND_SQUAD, squad);
        return IRhCallsSocialHooks(address(this)).rhSocialModulePost(author, SOCIAL_POST_CALL, callId, space, noteHash, noteLen);
    }

    // ------------------------------------------------------------------
    // untrusted token reads (gas-capped static calls that never revert)
    // ------------------------------------------------------------------

    function readWord(address target, bytes memory data) private view returns (bool ok, uint256 word) {
        if (target.code.length == 0) return (false, 0);
        uint256 gasLimit = EXT_GAS;
        assembly ("memory-safe") {
            let out := mload(0x40)
            let success := staticcall(gasLimit, target, add(data, 0x20), mload(data), out, 0x20)
            if and(success, gt(returndatasize(), 0x1f)) {
                word := mload(out)
                ok := 1
            }
        }
    }

    /// @notice The token's `owner()`, or 0 when it has none (or answers badly).
    function tokenOwner(address token) internal view returns (address) {
        (bool ok, uint256 w) = readWord(token, abi.encodeWithSelector(OWNER_SELECTOR));
        return ok && w >> 160 == 0 ? address(uint160(w)) : address(0);
    }

    /// @notice What the account's linked wallets hold of the token now (Σ balanceOf, gas-capped).
    ///         `ok` is false when a read failed: an unread balance is never 0, and decides nothing.
    function heldOf(uint256 account, address token) internal view returns (bool ok, uint256 held) {
        address[] storage wallets = LibRhAccounts.walletsOf(account);
        uint256 n = wallets.length;
        if (n > 5) n = 5; // RH_MAX_WALLETS
        for (uint256 i; i < n; ++i) {
            address w = wallets[i];
            if (LibRhAccounts.s().accountOf[w] != account) continue;
            (bool read, uint256 b) = readWord(token, abi.encodeWithSelector(BALANCE_SELECTOR, w));
            if (!read) return (false, 0);
            held += b;
        }
        return (true, held);
    }

    /// @notice A holding's worth in wei of WETH at `price` (WETH per token, UQ112x112: an observed average).
    function holdValue(uint256 held, uint256 price) internal pure returns (uint256) {
        if (held == 0 || price == 0) return 0;
        return LibSendMath.mulDiv(held, price, uint256(1) << 112);
    }

    /// @notice Seats `account` in the call's crew when its holding is worth the crew minimum and a seat is
    ///         free, or takes its seat back when it is not (the 32 seats refill from Senders who qualify).
    function crewSeat(uint256 id, uint256 account, Hop storage h, uint256 value) internal {
        bool seated = h.flags & HOP_CREW != 0;
        bool qualifies = value >= crewMin();
        if (qualifies == seated) return;
        uint256[] storage list = s().crew[id];
        if (qualifies) {
            if (list.length >= CREW_SCAN) return;
            list.push(account);
            h.flags |= HOP_CREW;
        } else {
            uint256 n = list.length;
            for (uint256 i; i < n; ++i) {
                if (list[i] == account) {
                    list[i] = list[n - 1];
                    list.pop();
                    break;
                }
            }
            h.flags &= ~HOP_CREW;
        }
        emit IRhCallsEvents.RhCrewSeat(id, account, qualifies, value);
    }

    /// @dev Empties crew seat `i` of call `id` (the last seat moves into it).
    function dropCrew(uint256 id, uint256 i, uint256 value) private {
        uint256[] storage list = s().crew[id];
        uint256 who = list[i];
        list[i] = list[list.length - 1];
        list.pop();
        s().hops[id][who].flags &= ~HOP_CREW;
        emit IRhCallsEvents.RhCrewSeat(id, who, false, value);
    }

    // ------------------------------------------------------------------
    // the daily allowance (server.js:2896-2929)
    // ------------------------------------------------------------------

    function earnedOf(Caller storage c) internal view returns (uint256) {
        return c.earned == 0 ? LIMIT_BASE : c.earned;
    }

    /// @notice The site's `evalCallLimit`: at most once a UTC day, the matured
    ///         calls (a day old, or dead) not yet judged move the earned limit
    ///         +1 when one of them peaked at 1x or more, else −1, within [1, 5].
    ///         A call is judged on the peak its last settlement recorded.
    function evaluate(uint256 account) internal returns (uint256 earned) {
        applyRugs(account);
        Caller storage c = s().callers[account];
        earned = earnedOf(c);
        if (!evalDue(c)) return earned;
        uint256[] storage list = s().unscored[account];
        bool any;
        bool good;
        uint256 i;
        for (uint256 round; round < EVAL_SCAN && i < list.length; ++round) {
            uint256 id = list[i];
            Call storage call = s().calls[id];
            if (block.timestamp < uint256(call.createdAt) + MATURE && !s().pairs[call.pair].dead) {
                ++i;
                continue;
            }
            any = true;
            if (fixCallEntry(id) && call.peak >= 2 * uint256(call.entry)) good = true; // peak / entry − 1 ≥ CALL_GOOD_X
            call.flags |= CALL_SCORED;
            list[i] = list[list.length - 1];
            list.pop();
        }
        if (any) {
            if (good) earned = earned < LIMIT_BASE ? earned + 1 : LIMIT_BASE;
            else earned = earned > LIMIT_MIN ? earned - 1 : LIMIT_MIN;
            c.earned = uint8(earned);
            emit IRhCallsEvents.RhCallLimitJudged(account, earned, good);
        }
        c.evalAt = uint32(block.timestamp);
    }

    /// @notice Has the earned limit not been judged yet this UTC day?
    function evalDue(Caller storage c) internal view returns (bool) {
        return c.evalAt == 0 || c.evalAt / DAY != block.timestamp / DAY;
    }

    /// @notice Today's calls (the UTC day's, oldest first), how many, and when
    ///         the allowance is whole again under `limit`: the next 00:00 UTC
    ///         (0 while a call is free).
    function window(Caller storage c, uint256 limit)
        internal
        view
        returns (uint256[5] memory recent, uint256 used, uint256 resetAt)
    {
        uint256 today = (block.timestamp / DAY) * DAY;
        for (uint256 i; i < 5; ++i) {
            uint256 t = c.times[(uint256(c.head) + i) % 5];
            if (t != 0 && t >= today) recent[used++] = t;
        }
        if (used >= limit) resetAt = today + DAY;
    }

    function noteCall(Caller storage c) internal {
        c.times[c.head] = uint32(block.timestamp);
        c.head = uint8((uint256(c.head) + 1) % 5);
    }

    /// @notice Charges the rug penalty of every call not yet judged (at most 32) whose pair read below the rug
    ///         floor since the call was made, before the allowance is judged: the site docks the limit on the
    ///         sweep that sees the rug, not when someone settles the call.
    function applyRugs(uint256 account) internal {
        uint256[] storage list = s().unscored[account];
        uint256 n = list.length;
        if (n > EVAL_SCAN) n = EVAL_SCAN;
        for (uint256 i; i < n; ++i) markRug(list[i]);
    }

    /// @notice Marks call `id` rugged, once, if its pair read below the rug floor after the call was made.
    function markRug(uint256 id) internal returns (bool) {
        Call storage c = s().calls[id];
        if (c.flags & CALL_RUGGED != 0 || !ruggedSince(c)) return false;
        c.flags |= CALL_RUGGED;
        emit IRhCallsEvents.RhCallRugged(id, c.account, rugPenalty(c.account));
        return true;
    }

    /// @notice Did the call's pair read below the rug floor after the call was made?
    function ruggedSince(Call storage c) internal view returns (bool) {
        return s().pairs[c.pair].lastRugAt > c.createdAt;
    }

    /// @notice A rug lowers the earned limit by two (floor 1).
    function rugPenalty(uint256 account) internal returns (uint256 earned) {
        Caller storage c = s().callers[account];
        earned = earnedOf(c);
        earned = earned > LIMIT_MIN + RUG_PENALTY ? earned - RUG_PENALTY : LIMIT_MIN;
        c.earned = uint8(earned);
    }

    // ------------------------------------------------------------------
    // entries
    // ------------------------------------------------------------------

    function fixCallEntry(uint256 id) internal returns (bool) {
        Call storage c = s().calls[id];
        if (c.flags & CALL_ENTRY != 0) return true;
        Entry memory e = findEntry(s().pairs[c.pair], c.createdAt, c.anchorSeq, c.anchorCum);
        if (!e.found) return false;
        c.entry = uint224(e.price);
        c.entryAt = uint32(e.at);
        c.next = uint32(e.seq + 1);
        c.peak = uint224(e.price); // as the site sets peak = cur = entry at creation
        c.peakAt = uint32(e.at);
        c.lastAvg = uint224(e.price);
        c.lastAt = uint32(e.at);
        c.flags |= CALL_ENTRY;
        emit IRhCallsEvents.RhCallEntry(id, 0, e.price, e.at, e.late);
        return true;
    }

    function fixHopEntry(uint256 id, uint256 account) internal returns (bool) {
        Hop storage h = s().hops[id][account];
        if (h.flags & HOP_ENTRY != 0) return true;
        if (h.flags & HOP_PAYING == 0) return false;
        Entry memory e = findEntry(s().pairs[s().calls[id].pair], h.createdAt, h.anchorSeq, h.anchorCum);
        if (!e.found) return false;
        h.entry = uint224(e.price);
        h.entryAt = uint32(e.at);
        h.next = uint32(e.seq + 1);
        h.flags |= HOP_ENTRY;
        emit IRhCallsEvents.RhCallEntry(id, account, e.price, e.at, e.late);
        return true;
    }

    // ------------------------------------------------------------------
    // settlement (server.js:15586-15720, one observation interval per refresh)
    // ------------------------------------------------------------------

    /// @notice Settles up to `maxSteps` observation intervals of call `id`.
    /// @return steps intervals settled (0 while the entry window is open or nothing is new)
    function settleCall(uint256 id, uint256 maxSteps) internal returns (uint256 steps) {
        Call storage c = s().calls[id];
        if (c.account == 0) revert RhCallsUnknownCall(id);
        Pair storage p = s().pairs[c.pair];
        markRug(id);
        if (!fixCallEntry(id)) return 0;
        (uint256 from, uint256 to) = span(p, c.next, maxSteps);
        if (from >= to) {
            if (from != c.next) c.next = uint32(from);
            return 0;
        }
        Floors memory f = floors();
        Run memory r = loadCall(id, c);
        r.bonus100 = crewBonus(id, p, f);
        for (uint256 j = from; j < to; ++j) {
            callStep(r, stepAt(p, j, f));
        }
        storeCall(c, r, to);
        steps = to - from;
        emit IRhCallsEvents.RhCallSettled(id, from, to, r.peak, r.lastAvg, r.holdX, r.pointsPaid);
    }

    /// @notice Settles up to `maxSteps` observation intervals of `account`'s Sent It on call `id`. The
    ///         Sender's holding is read first, at the pair's newest observed average: worth less than the
    ///         funded minimum, the intervals pass and pay nothing; worth it, the Sent It is funded (a Sent It
    ///         made before buying earns from here on), and a Sent It that was not funded before is credited
    ///         only the newest interval, as the site's next refresh credits at most half an hour of a gap.
    function settleHop(uint256 id, uint256 account, uint256 maxSteps) internal returns (uint256 steps) {
        Call storage c = s().calls[id];
        if (c.account == 0) revert RhCallsUnknownCall(id);
        Hop storage h = s().hops[id][account];
        if (h.flags & HOP_EXISTS == 0) revert RhCallsNotSender(id, account);
        // a second Sent It on a token has no entry and never earns
        if (h.flags & HOP_PAYING == 0) return 0;
        Pair storage p = s().pairs[c.pair];
        // the Sender hold bonus rewards a real position held in profit, never a tap: read it now
        (bool read, bool was, bool funded) = fundCheck(id, account, c, h, p);
        if (!read || !fixHopEntry(id, account)) return 0; // an unread holding decides nothing
        (uint256 from, uint256 to) = span(p, h.next, maxSteps);
        if (from >= to) {
            if (from != h.next) h.next = uint32(from);
            return 0;
        }
        steps = to - from;
        if (!funded) {
            // a Sender who no longer holds gets nothing for these intervals (never back-paid)
            h.next = uint32(to);
            emit IRhCallsEvents.RhHopSettled(id, account, from, to, h.holdX, h.pointsPaid);
            return steps;
        }
        creditHop(id, account, c.squad, h, p, was ? from : to - 1, to);
    }

    /// @dev Reads a paying Sender's holding at the pair's newest average: whether it was funded before,
    ///      whether it is now, and its crew seat.
    function fundCheck(uint256 id, uint256 account, Call storage c, Hop storage h, Pair storage p)
        private
        returns (bool read, bool was, bool funded)
    {
        uint256 held;
        (read, held) = heldOf(account, c.token);
        if (!read) return (false, false, false);
        uint256 value = holdValue(held, latestAverage(p));
        was = h.flags & HOP_FUNDED != 0;
        funded = value >= fundMin();
        if (funded != was) {
            h.flags = funded ? h.flags | HOP_FUNDED : h.flags & ~HOP_FUNDED;
            emit IRhCallsEvents.RhHopFunded(id, account, funded, value);
        }
        crewSeat(id, account, h, value);
    }

    /// @dev The Sender's hold bonus over observations [from, to).
    function creditHop(uint256 id, uint256 account, uint256 squad, Hop storage h, Pair storage p, uint256 from, uint256 to)
        private
    {
        Floors memory f = floors();
        Run memory r;
        r.id = id;
        r.hopper = account;
        r.account = account;
        r.squad = squad;
        r.entry = h.entry;
        r.bonus100 = 100; // the crew bonus is the caller's alone
        r.cap = HOP_POINTS_CAP;
        r.holdKind = RH_HOP_HOLD;
        r.holdX = h.holdX;
        r.holdPaid = h.holdPaid;
        r.pointsPaid = h.pointsPaid;
        for (uint256 j = from; j < to; ++j) {
            Step memory st = stepAt(p, j, f);
            if (st.creditable) holdStep(r, st);
        }
        h.holdX = uint96(r.holdX);
        h.holdPaid = uint32(r.holdPaid);
        h.pointsPaid = uint32(r.pointsPaid);
        h.next = uint32(to);
        emit IRhCallsEvents.RhHopSettled(id, account, from, to, r.holdX, r.pointsPaid);
    }

    /// @dev The observations still to settle from `next`: those that left the ring are skipped (never back-paid).
    function span(Pair storage p, uint256 next, uint256 maxSteps) private view returns (uint256 from, uint256 to) {
        uint256 oldest = oldestSeq(p);
        from = next < oldest ? oldest : next;
        to = p.count;
        if (to > from + maxSteps) to = from + maxSteps;
    }

    function loadCall(uint256 id, Call storage c) private view returns (Run memory r) {
        r.id = id;
        r.account = c.account;
        r.squad = c.squad;
        r.entry = c.entry;
        r.cap = CALL_POINTS_CAP;
        r.holdKind = RH_CALL_HOLD;
        r.lastAvg = c.lastAvg;
        r.lastAt = c.lastAt;
        r.peak = c.peak;
        r.peakAt = c.peakAt;
        r.holdX = c.holdX;
        r.holdPaid = c.holdPaid;
        r.pointsPaid = c.pointsPaid;
        r.xSpent = c.xSpent;
        r.awardedX = c.awardedX;
    }

    function storeCall(Call storage c, Run memory r, uint256 next) private {
        c.lastAvg = uint224(r.lastAvg);
        c.lastAt = uint32(r.lastAt);
        c.peak = uint224(r.peak);
        c.peakAt = uint32(r.peakAt);
        c.holdX = uint96(r.holdX);
        c.holdPaid = uint32(r.holdPaid);
        c.pointsPaid = uint32(r.pointsPaid);
        c.xSpent = uint32(r.xSpent);
        c.awardedX = uint8(r.awardedX);
        c.next = uint32(next);
    }

    /// @dev The crew factor (server.js:15423-15432): 1 + 0.1 per crew Sender
    ///      in profit from their own entry, at most 3×, counted once per
    ///      settlement at the newest observation's credited price. Each seat's
    ///      holding is read again at that price: one worth less than the crew
    ///      minimum (the site's $20) gives its seat up, for a Sender who
    ///      qualifies to take; an unread one is not counted this time.
    function crewBonus(uint256 id, Pair storage p, Floors memory f) private returns (uint256) {
        uint256 n = p.count;
        if (n == 0) return 100;
        Step memory st = stepAt(p, n - 1, f);
        if (!st.creditable) return 100;
        uint256[] storage list = s().crew[id];
        uint256 inProfit;
        uint256 i;
        for (uint256 scanned; scanned < CREW_SCAN && i < list.length && inProfit < CREW_FULL; ++scanned) {
            uint8 seat = crewCount(id, i, st.credit);
            if (seat == SEAT_DROPPED) continue; // the last seat moved into place `i`
            if (seat == SEAT_IN_PROFIT) ++inProfit;
            ++i;
        }
        return 100 + 10 * inProfit;
    }

    uint8 private constant SEAT_DROPPED = 0;
    uint8 private constant SEAT_KEPT = 1;
    uint8 private constant SEAT_IN_PROFIT = 2;

    /// @dev Crew seat `i` of call `id` at the credited price: given up when the holding is worth less than the
    ///      crew minimum, counted when in profit from its own entry; an unread holding keeps it, uncounted.
    function crewCount(uint256 id, uint256 i, uint256 credit) private returns (uint8) {
        uint256 who = s().crew[id][i];
        (bool ok, uint256 held) = heldOf(who, s().calls[id].token);
        if (!ok) return SEAT_KEPT;
        uint256 value = holdValue(held, credit);
        if (value < crewMin()) {
            dropCrew(id, i, value);
            return SEAT_DROPPED;
        }
        return fixHopEntry(id, who) && credit > s().hops[id][who].entry ? SEAT_IN_PROFIT : SEAT_KEPT;
    }

    /// @dev One observation interval of a call: the peak on the raw interval
    ///      average while the pool is liquid; the hold bonus and the X ladder
    ///      only on a creditable interval.
    function callStep(Run memory r, Step memory st) private {
        if (st.liquid && st.avg > r.peak) {
            r.peak = st.avg;
            r.peakAt = st.t;
        }
        if (st.creditable) {
            holdStep(r, st);
            // sustained across two observations: never above the previous interval's average
            uint256 prev = r.lastAvg > 0 ? r.lastAvg : st.credit;
            uint256 top = wholeX(prev < st.credit ? prev : st.credit, r.entry);
            if (top > X_CAP) top = X_CAP;
            if (top > st.depthX) top = st.depthX;
            if (top > r.awardedX) ladder(r, top);
        }
        r.lastAvg = st.avg;
        r.lastAt = st.t;
    }

    /// @dev The hold bonus for one interval (accrueHold): the integral grows,
    ///      and what it owes beyond what was paid is paid once it reaches 20.
    function holdStep(Run memory r, Step memory st) private {
        uint256 capX = st.depthX < HOLD_X_CAP ? st.depthX : HOLD_X_CAP;
        r.holdX = accrue(r.holdX, gainWad(st.credit, r.entry, capX), st.dt);
        uint256 o = owed(r.holdX, r.bonus100);
        if (o < r.holdPaid + MIN_HOLD_AWARD) return;
        uint256 base = o - r.holdPaid;
        uint256 room = headroom(r.pointsPaid, r.cap);
        uint256 got = pay(r.account, r.squad, r.holdKind, base, bytes32(0), room, 0);
        // advance only when the credit landed, or the budget is spent (never retried forever)
        if (got > 0) {
            r.holdPaid += base;
            r.pointsPaid += got;
        } else if (room == 0) {
            r.holdPaid += base;
        }
        emit IRhCallsEvents.RhCallHold(r.id, r.hopper, base, got);
    }

    /// @dev Pays every new rung up to `top` out of the ladder's 30% slice. A
    ///      squad call's rungs wait while rhCommunity is paused (its credit
    ///      would pay 0), so `awardedX` never passes a rung nobody was paid.
    function ladder(Run memory r, uint256 top) private {
        if (r.squad != 0 && LibGuard.s().paused[SQUADS_MODULE]) return;
        uint256 xRoom = X_BUDGET > r.xSpent ? X_BUDGET - r.xSpent : 0;
        for (uint256 m = r.awardedX + 1; m <= top; ++m) {
            uint256 room = headroom(r.pointsPaid, r.cap);
            if (xRoom < room) room = xRoom;
            uint256 got = pay(r.account, r.squad, RH_CALL_X, X_RUNG + X_STEP * (m - 1), ref(TAG_CALLX, r.id, m), room, 0);
            r.pointsPaid += got;
            r.xSpent += got;
            xRoom -= got;
            emit IRhCallsEvents.RhCallRung(r.id, m, got);
        }
        r.awardedX = top;
    }

    // ------------------------------------------------------------------
    // views
    // ------------------------------------------------------------------

    function observationView(Pair storage p, uint256 seq) internal view returns (RhObservationView memory v) {
        Obs storage o = p.ring[seq % OBS_RING];
        v.seq = seq;
        v.timestamp = o.t;
        v.interval = o.dt;
        v.flags = o.flags;
        v.creditable = o.flags & OBS_CREDITABLE != 0;
        v.average = o.avg;
        v.credited = o.credit;
        v.poolValue = o.poolValue;
        v.rootK = o.rootK;
        v.price0Cumulative = o.cum0;
        v.price1Cumulative = o.cum1;
    }

    /// @notice The pair's latest interval average (0 before it has two observations).
    function latestAverage(Pair storage p) internal view returns (uint256) {
        uint256 n = p.count;
        return n == 0 ? 0 : p.ring[(n - 1) % OBS_RING].avg;
    }

    /// @notice The site's `callGrade` by peak X (F cannot occur: the peak never falls below the entry).
    function grade(int256 peakX) internal pure returns (bytes1) {
        if (peakX >= 20e18) return "S";
        if (peakX >= 10e18) return "A";
        if (peakX >= 5e18) return "B";
        if (peakX >= 2e18) return "C";
        if (peakX >= 0.5e18) return "D";
        if (peakX >= 0) return "E";
        return "F";
    }
}
