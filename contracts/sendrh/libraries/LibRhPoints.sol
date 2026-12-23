// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibRhAccounts} from "./LibRhAccounts.sol";
import {LibSendPower, SendPowerKind} from "../../libraries/LibSendPower.sol";

/// @notice How one kind of action pays (the site's PTS / DAILY_CAP / SOCIAL_KINDS).
struct RhPointKind {
    bool known;
    bool social; // shares the social day budget (every capped kind, plus `daily`)
    bool race; // counts for the weekly race (not commxp, convxp, commact, decay, squadxp)
    uint16 dailyCap; // awards of this kind per account per UTC day (0 = no count cap)
    // Not Send Power (commxp, convxp, commact, squadxp, decay): `award` spends the ref, counts the
    // award against the cap and hands the base back for the caller's own ledger, and never touches
    // the balance, the race or the boards (the site never adds these to users.points).
    bool ledgerOnly;
}

/// @notice The boost stack's on-chain inputs, in hundredths (100 = 1×).
struct RhBoosts {
    uint32 liveCommunities; // verified in at least one live community: +9× (COMMUNITY_MULT 10)
    uint32 arcade100; // the Rocket Run boost, while `arcadeUntil` is ahead
    uint64 arcadeUntil;
    uint32 weekly100; // the Biggest Sender prize, while `weeklyUntil` is ahead
    uint64 weeklyUntil;
    uint32 weeklyWeek; // the race week that prize was won in (a later settle of an older week never overwrites it)
}

/// @notice One account's check-in stamps and its decay marker.
struct RhPresence {
    uint64 checkinAt; // the last paid check-in (the site's checkin_at)
    uint64 visitAt; // the last check-in tap, paid or refused (visit_at)
    uint32 decayDay; // the last UTC day decay was applied for (decay_at; 0 = never)
    uint16 streak; // the absence streak as of `decayDay` (decay_streak)
    uint64 roSeen; // the read-only end the account had when decay last ran
}

/// @notice The egg hunt of one account: bit `id` set = egg `id` (1..100).
struct RhEggs {
    uint128 found;
    uint128 paid;
}

/// @notice A settled Biggest Sender week.
struct RhWeekResult {
    bool settled;
    uint64 settledAt;
    uint64 until; // when its prizes run out
}

/// @notice The one-time import of SendRH.com's balances (SENDPOWER-BRIDGE.md): opened once, closed for good.
struct RhSiteImport {
    uint8 state; // RH_IMPORT_NEVER, RH_IMPORT_OPEN or RH_IMPORT_CLOSED
    uint64 openedAt;
    uint64 closedAt;
    uint64 accounts; // accounts imported
    bytes32 snapshot; // the hash of the site's published balance file the import follows
    uint256 perAccountCap;
    uint256 totalCap;
    uint256 total; // Send Power imported so far
}

/// @notice A leaderboard, best first, at most `cap` places, kept sorted on every change.
/// @dev    A place holds `score << 64 | (2^64 − 1 − account)`, so the larger key is the higher
///         place: more points first, then the older account (the lower Send ID).
struct RhBoard {
    uint256 len;
    mapping(uint256 => uint256) at; // place (0-based) => key
    mapping(uint256 => uint256) pos; // account => place + 1 (0 = not on the board)
}

// The per-event clamp, floor(xpForLevel(70) × 0.1) (PTS_EVENT_CAP).
uint256 constant RH_EVENT_CAP = 73_762;
// The shared daily budget of every social kind plus `daily` (SOCIAL_DAY_CAP).
uint256 constant RH_SOCIAL_DAY_CAP = 73_762;
// A live community adds 10× − 1 to the stack (COMMUNITY_MULT).
uint256 constant RH_COMMUNITY_BOOST100 = 900;

// The site's base values (PTS, server.js:2306), for the kinds with a fixed base.
uint256 constant RH_BASE_POST = 75;
uint256 constant RH_BASE_EGG = 20;
uint256 constant RH_BASE_FIRST_POST = 150;
uint256 constant RH_BASE_COMMENT = 24;
uint256 constant RH_BASE_REACT_GIVE = 6;
uint256 constant RH_BASE_REACT_GET = 9;
uint256 constant RH_BASE_VOTE_GIVE = 6;
uint256 constant RH_BASE_VOTE_GET = 12;
uint256 constant RH_BASE_FOLLOW = 18;
uint256 constant RH_BASE_BE_FOLLOWED = 15;
uint256 constant RH_BASE_WATCH_TOKEN = 15;
uint256 constant RH_BASE_CONNECT_WALLET = 150;
uint256 constant RH_BASE_CUSTOMIZE = 30;
uint256 constant RH_BASE_DAILY = 60;
uint256 constant RH_BASE_SEND_CALL = 120; // × the call's size
uint256 constant RH_BASE_HOP_ON = 30; // × the hop's size
uint256 constant RH_BASE_CALL_X = 170; // the ladder's first rung
uint256 constant RH_BASE_COMMUNITY_FOUNDER = 15_000; // FOUNDER_BONUS

// The game's kinds start "game." (game.<module>.<action>, LibSendPower).
bytes5 constant RH_GAME_PREFIX = "game.";
// The base the whole game may pay one account in a UTC day (POINTS.md "Send Power from the game").
uint256 constant RH_GAME_DAY_BUDGET = 1_000;
// The most Send Power SendRH.com's operator may post one account in a UTC day (SENDPOWER-BRIDGE.md): the social
// budget, and as much again for the site's uncapped call kinds.
uint256 constant RH_SITE_DAY_BUDGET = 2 * RH_SOCIAL_DAY_CAP;
// The import's hard ceilings: no account above level 100's threshold, and 10 billion in all.
uint256 constant RH_IMPORT_ACCOUNT_CEILING = 14_391_160;
uint256 constant RH_IMPORT_TOTAL_CEILING = 10_000_000_000;
// The import's states: never opened, open, closed for good.
uint8 constant RH_IMPORT_NEVER = 0;
uint8 constant RH_IMPORT_OPEN = 1;
uint8 constant RH_IMPORT_CLOSED = 2;

// Check-in: once per UTC day (the owner, 2026-12-13: every daily thing resets at 00:00 UTC). The gap is how long one
// tap counts as showing up for decay, with the slack (CHECKIN_GAP_MS, SHOWED_UP_SLACK_MS).
uint256 constant RH_CHECKIN_GAP = 24 hours;
uint256 constant RH_SHOWED_UP_SLACK = 15 minutes;

// Decay (DECAY, server.js:21289-21299), percentages in tenths of a percent.
uint256 constant RH_DECAY_GRACE_DAYS = 2; // days away that cost nothing
uint256 constant RH_DECAY_BASE10 = 4; // 0.4 % on the first day past the grace
uint256 constant RH_DECAY_ACCEL10 = 2; // + 0.2 % for each further day away
uint256 constant RH_DECAY_MAX10 = 40; // at most 4 % in one day
uint256 constant RH_DECAY_READONLY10 = 10; // + 1 % while read-only
uint256 constant RH_DECAY_FLOOR = 5_000; // balances at or under this are never touched
// At most this many missed days are settled per call; more wait for the next touch.
uint256 constant RH_DECAY_MAX_DAYS = 366;

// The hunt (EGG_TOTAL).
uint256 constant RH_EGG_TOTAL = 100;
// The Biggest Sender race pays the first ten (WEEK_WINNERS); the all-time board shows twenty.
uint256 constant RH_WEEK_WINNERS = 10;
uint256 constant RH_TOP_ALL_TIME = 20;
// The last level the threshold table holds (scripts/rh-xp-table.mjs): its threshold is the last one under 2^64.
uint256 constant RH_MAX_LEVEL = 381;

// Kind ids (bytes32 of the site's kind names).
bytes32 constant RH_POST = "post";
bytes32 constant RH_FIRST_POST = "first_post";
bytes32 constant RH_COMMENT = "comment";
bytes32 constant RH_REACT_GIVE = "react_give";
bytes32 constant RH_REACT_GET = "react_get";
bytes32 constant RH_VOTE_GIVE = "vote_give";
bytes32 constant RH_VOTE_GET = "vote_get";
bytes32 constant RH_FOLLOW = "follow";
bytes32 constant RH_BE_FOLLOWED = "be_followed";
bytes32 constant RH_WATCH_TOKEN = "watch_token";
bytes32 constant RH_CONNECT_WALLET = "connect_wallet";
bytes32 constant RH_CUSTOMIZE = "customize";
bytes32 constant RH_DAILY = "daily";
bytes32 constant RH_EGG = "egg";
bytes32 constant RH_SEND_CALL = "send_call";
bytes32 constant RH_HOP_ON = "hop_on";
bytes32 constant RH_CALL_X = "call_x";
bytes32 constant RH_CALL_HOLD = "call_hold";
bytes32 constant RH_HOP_HOLD = "hop_hold";
bytes32 constant RH_COMMUNITY_FOUNDER = "community_founder";
bytes32 constant RH_DECAY = "decay";
bytes32 constant RH_COMMXP = "commxp";
bytes32 constant RH_CONVXP = "convxp";
bytes32 constant RH_COMMACT = "commact";
bytes32 constant RH_SQUADXP = "squadxp";

/// @notice No kind with that id is configured.
error RhUnknownPointKind(bytes32 kind);
/// @notice The level table ends at RH_MAX_LEVEL.
error RhLevelOutOfTable(uint256 level);
error RhPointsAlreadyInitialized();
/// @notice Only weeks from the one the module opened in can be settled.
error RhWeekNotOpen(uint256 week, uint256 firstWeek);
/// @notice The week has not ended yet.
error RhWeekNotOver(uint256 week, uint256 endsAt);
error RhWeekAlreadySettled(uint256 week);
/// @notice A week settles only during the week after it; that one closed at `closedAt` (no retroactive prizes).
error RhWeekSettleClosed(uint256 week, uint256 closedAt);
/// @notice Egg ids run 1..100.
error RhNoSuchEgg(uint256 id);
/// @notice The owner has not hidden that egg yet (no secret hash).
error RhEggNotHidden(uint256 id);
/// @notice The account has found and been paid for that egg already.
error RhEggAlreadyFound(uint256 id);
/// @notice The egg is not among the account's unpaid finds.
error RhEggNotUnpaid(uint256 id);
error RhEggBadCommitment();
error RhEggCommitmentTaken(bytes32 commitment);
/// @notice No commitment of this account matches the reveal.
error RhEggNoCommitment(bytes32 commitment);
/// @notice A reveal must come in a later block than its commitment.
error RhEggRevealTooSoon(uint256 fromBlock);
error RhEggWrongSecret(uint256 id);
error RhEggBatchTooLong(uint256 length);
error RhLengthMismatch();
/// @notice An award was sent with too little gas left for its season credit (send it with more gas).
error RhSeasonCreditGas(uint256 gasLeft, uint256 needed);
/// @notice Only `game.*` kinds pay through the game's path, and only through it.
error RhNotGameKind(bytes32 kind);

interface IRhPointEvents {
    /// @notice One award, including the zero ones that only spend their ref.
    event RhPointsAwarded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed ref, uint256 base, uint256 amount, uint256 mult100);
    /// @notice A ledger-only award (community or squad XP): nothing was added to Send Power.
    event RhXpRecorded(uint256 indexed account, bytes32 indexed kind, bytes32 indexed ref, uint256 base, uint256 amount);
    /// @notice One day's decay, the site's negative `decay` row (ref `decay:<account>:<day>`).
    event RhPointsDecayed(uint256 indexed account, uint256 indexed day, bytes32 indexed ref, uint256 amount, uint256 pct10, uint256 streak);
    event RhPointKindSet(bytes32 indexed kind, bool social, bool race, uint16 dailyCap, bool ledgerOnly);
    event RhCheckedIn(uint256 indexed account, uint256 awarded, uint256 nextAt);
    /// @notice A second tap in the same UTC day: only the visit was stamped.
    event RhCheckInRefused(uint256 indexed account, uint256 nextAt);
    event RhWeekSettled(uint256 indexed week, uint256 winners, uint256 until);
    /// @notice A Biggest Sender prize. `applied` is false when the account already holds a later week's prize.
    event RhWeekPrize(uint256 indexed week, uint256 indexed account, uint256 rank, uint256 score, uint256 boost100, uint256 until, bool applied);
    event RhEggHashSet(uint256 indexed id, bytes32 hash);
    event RhEggCommitted(uint256 indexed account, bytes32 indexed commitment);
    event RhEggFound(uint256 indexed account, uint256 indexed id);
    event RhEggPaid(uint256 indexed account, uint256 indexed id, uint256 amount);
    /// @notice The account's hundredth find.
    event RhEggHuntComplete(uint256 indexed account);
    /// @notice Season Hall's credit of an award failed and was skipped; the award itself stands.
    event RhSeasonCreditSkipped(uint256 indexed account, uint256 amount);
    /// @notice A game kind's base and cap (base 0: it pays nothing).
    event RhGameKindSet(bytes32 indexed kind, uint256 base, uint16 dailyCap);
    /// @notice The base the whole game may pay one account a day.
    event RhGameBudgetSet(uint256 budget);
}

/**
 * @title LibRhPoints
 * @notice Send Power: SendRH's soulbound points, kept in this module's own
 *         storage (never an ERC-6909 item, so never transferable). Other
 *         SendRH modules pay through `award`, which is the site's
 *         `awardPoints` (JustSendIt server.js:4597-4658) with fixed UTC days in
 *         place of rolling 24-hour windows.
 * @dev    The steps, as on the site:
 *         1. nothing for a zero base, or for a ref already spent;
 *         2. at the kind's daily count cap: nothing, and the ref stays unspent;
 *         3. amount = max(1, round(base × stack)), clamped to 73,762 and to `maxAmount`;
 *         4. social kinds share 73,762 a day: a payout squeezed to zero still
 *            records (spending its ref and counting at its base in the weekly
 *            race), except an egg, which records nothing so the find pays later.
 *         The stack adds its boosts (1 + Σ(boost − 1)); only the inputs that
 *         live on the chain take part (community, arcade, weekly prize): the
 *         holder, OG and beta boosts depend on prices and snapshots the chain
 *         can't read, and stay SendRH.com's.
 *
 *         Around each recorded award, `award` self-calls the points module's
 *         `rhSettleDecay(account)` (skipped while that module is not cut in):
 *         before crediting, on the account's first award of the UTC day, so
 *         the days since it was last touched are charged on the balance as it
 *         stood then (exactly the site's daily sweep); and after, to move the
 *         account on the all-time board and this week's board. The self-call
 *         keeps this heavy part out of every facet that pays.
 *
 *         Every Send Power award that pays something also self-calls the
 *         seasons module's diamond-only `seasonCredit(account, amount)` (skipped
 *         while Season Hall is not cut in), so the amount counts as season XP
 *         (contracts/seasons/SEASONS.md). Seasons never block an award: the
 *         credit runs with a fixed gas allowance and a credit that fails is
 *         skipped. An award sent with less gas left than that allowance reverts
 *         (RhSeasonCreditGas) instead, so gas estimation never settles on a
 *         limit that would silently drop the credit.
 */
library LibRhPoints {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.points")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xcbcc03a7ae33e100a9e30150150716fdb04b1008c1219ca3447a2504f18c4500;

    bytes32 internal constant MODULE = "sendrh.points";

    /// @dev `rhSettleDecay(uint256)`, the self-call `award` makes around paying.
    bytes4 internal constant SYNC_SELECTOR = bytes4(keccak256("rhSettleDecay(uint256)"));

    /// @dev `seasonCredit(uint256,uint256)`, the seasons module's hook `award` self-calls with what it paid.
    bytes4 internal constant SEASON_SELECTOR = bytes4(keccak256("seasonCredit(uint256,uint256)"));
    /// @dev The gas the season credit may use: its worst case, a jump from off a full season board to
    ///      first, measured at about 0.33M in test/seasons/SeasonsHook.t.sol.
    uint256 internal constant SEASON_GAS = 400_000;

    uint256 private constant MAX_SCORE = (1 << 192) - 1;
    uint256 private constant ACCOUNT_MASK = (1 << 64) - 1;

    /// @custom:storage-location erc7201:send.sendrh.points
    struct Storage {
        mapping(bytes32 => RhPointKind) kinds;
        mapping(bytes32 => bool) refSpent;
        mapping(uint256 => uint256) points; // account => Send Power
        mapping(uint256 => mapping(bytes32 => mapping(uint256 => uint256))) dayCount; // account => kind => UTC day => awards
        mapping(uint256 => mapping(uint256 => uint256)) socialPaid; // account => UTC day => paid in social kinds
        mapping(uint256 => RhBoosts) boosts;
        mapping(uint256 => mapping(uint256 => uint256)) weekScore; // ISO week => account => Σ base
        bool initialized;
        bytes32[] kindList; // every kind ever configured, in order
        mapping(uint256 => RhPresence) presence; // account => check-in stamps and decay marker
        mapping(uint256 => RhBoard) weekBoards; // ISO week => its top ten
        RhBoard allTime; // the all-time top twenty
        mapping(uint256 => RhWeekResult) weekResults; // ISO week => settlement
        uint256 firstWeek; // the week the module opened in: the first race
        uint256 lastSettledWeek; // the latest week settled (0 = none yet)
        mapping(uint256 => bytes32) eggHash; // egg id => keccak256(abi.encode(id, secret))
        mapping(bytes32 => uint256) eggCommits; // commitment => account << 64 | block number
        mapping(uint256 => RhEggs) eggs; // account => its finds
        // ---- appended: Send Power from the game (POINTS.md) and from SendRH.com (SENDPOWER-BRIDGE.md) ----
        mapping(bytes32 => uint256) gameBase; // game.* kind => the base it pays (0 = it pays nothing)
        mapping(uint256 => mapping(uint256 => uint256)) gameBaseToday; // account => UTC day => game base paid
        uint256 gameDayBudget; // the base the whole game may pay one account in a UTC day
        mapping(bytes32 => uint256) siteBaseMax; // site kind => the largest base the operator may post (0 = closed)
        mapping(bytes32 => bool) siteRefSeen; // the site's event refs already posted
        mapping(uint256 => mapping(uint256 => uint256)) sitePaid; // account => UTC day => Send Power the site posted
        uint256 siteDayBudget; // the most Send Power the site may post one account in a UTC day
        RhSiteImport siteImport; // the one-time import of the site's balances
        mapping(uint256 => uint256) imported; // account => Send Power imported (0 = not yet)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // clocks
    // ------------------------------------------------------------------

    /// @notice The UTC day number.
    function day(uint256 t) internal pure returns (uint256) {
        return t / 1 days;
    }

    /// @notice When the UTC day `t` falls in ends: the next 00:00 UTC, when every daily thing opens again.
    function nextDay(uint256 t) internal pure returns (uint256) {
        return (t / 1 days + 1) * 1 days;
    }

    /// @notice The ISO week number: weeks start Monday 00:00 UTC (1970-01-01 was a Thursday).
    function week(uint256 t) internal pure returns (uint256) {
        return (t / 1 days + 3) / 7;
    }

    /// @notice When ISO week `w` starts (Monday 00:00 UTC).
    function weekStart(uint256 w) internal pure returns (uint256) {
        return w == 0 ? 0 : (w * 7 - 3) * 1 days;
    }

    /// @notice When ISO week `w` ends: the next Monday 00:00 UTC.
    function weekEnd(uint256 w) internal pure returns (uint256) {
        return (w * 7 + 4) * 1 days;
    }

    /// @notice A ref for dedupe, the site's `tag:a:b` (ymd days are UTC day numbers here).
    function ref(bytes32 tag, uint256 a, uint256 b) internal pure returns (bytes32) {
        return keccak256(abi.encode(tag, a, b));
    }

    // ------------------------------------------------------------------
    // kinds
    // ------------------------------------------------------------------

    function setKind(bytes32 kind, bool social, bool race, uint16 dailyCap) internal {
        setKind(kind, social, race, dailyCap, false);
    }

    function setKind(bytes32 kind, bool social, bool race, uint16 dailyCap, bool ledgerOnly) internal {
        Storage storage st = s();
        if (!st.kinds[kind].known) st.kindList.push(kind);
        st.kinds[kind] = RhPointKind({known: true, social: social, race: race, dailyCap: dailyCap, ledgerOnly: ledgerOnly});
        emit IRhPointEvents.RhPointKindSet(kind, social, race, dailyCap, ledgerOnly);
    }

    // ------------------------------------------------------------------
    // paying
    // ------------------------------------------------------------------

    /// @notice The boost stack in hundredths for `account` now (100 = 1×).
    function stack100(uint256 account) internal view returns (uint256 total) {
        RhBoosts storage b = s().boosts[account];
        total = 100;
        if (b.liveCommunities > 0) total += RH_COMMUNITY_BOOST100;
        if (b.arcadeUntil > block.timestamp && b.arcade100 > 100) total += b.arcade100 - 100;
        if (b.weeklyUntil > block.timestamp && b.weekly100 > 100) total += b.weekly100 - 100;
    }

    /// @notice Pays `base` points of `kind` to `account` once per `ref` (0 = no ref).
    /// @param maxAmount a per-call budget (0 = none): a caller whose budget is used up skips the award
    /// @param compBase what the weekly race counts (0 = `base`); the race takes min(base, compBase)
    /// @return amount what was paid (0 when capped, deduped or squeezed); for a ledger-only kind, the
    ///         base (clamped to `maxAmount`) for the caller's own ledger, with no Send Power paid
    function award(uint256 account, bytes32 kind, uint256 base, bytes32 ref_, uint256 maxAmount, uint256 compBase) internal returns (uint256 amount) {
        if (account == 0 || base == 0) return 0;
        Storage storage st = s();
        if (ref_ != bytes32(0) && st.refSpent[ref_]) return 0;
        RhPointKind memory k = st.kinds[kind];
        if (!k.known) revert RhUnknownPointKind(kind);
        uint256 today = day(block.timestamp);
        if (k.dailyCap != 0 && st.dayCount[account][kind][today] >= k.dailyCap) return 0;

        if (k.ledgerOnly) {
            amount = maxAmount != 0 && base > maxAmount ? maxAmount : base;
            if (ref_ != bytes32(0)) st.refSpent[ref_] = true;
            st.dayCount[account][kind][today]++;
            emit IRhPointEvents.RhXpRecorded(account, kind, ref_, base, amount);
            return amount;
        }

        uint256 mult100 = stack100(account);
        amount = (base * mult100 + 50) / 100;
        if (amount == 0) amount = 1;
        if (amount > RH_EVENT_CAP) amount = RH_EVENT_CAP;
        if (maxAmount != 0 && amount > maxAmount) amount = maxAmount;
        if (k.social) {
            uint256 paid = st.socialPaid[account][today];
            uint256 room = paid >= RH_SOCIAL_DAY_CAP ? 0 : RH_SOCIAL_DAY_CAP - paid;
            if (amount > room) amount = room;
            if (amount == 0 && kind == RH_EGG) return 0; // the find pays on a later day
            st.socialPaid[account][today] = paid + amount;
        }

        if (ref_ != bytes32(0)) st.refSpent[ref_] = true;
        st.dayCount[account][kind][today]++;
        bool hooked = _hooked();
        // decay first, charged on the balance as it stood before this award (once a day per account)
        if (hooked && st.presence[account].decayDay < today) _sync(account);
        st.points[account] += amount;
        if (k.race) {
            uint256 counted = compBase == 0 || compBase > base ? base : compBase;
            st.weekScore[week(block.timestamp)][account] += counted;
        }
        emit IRhPointEvents.RhPointsAwarded(account, kind, ref_, base, amount, mult100);
        if (hooked) _sync(account); // the boards
        if (amount != 0) _season(account, amount);
    }

    /// @notice `award` with no budget and the race counting the full base.
    function award(uint256 account, bytes32 kind, uint256 base, bytes32 ref_) internal returns (uint256) {
        return award(account, kind, base, ref_, 0, 0);
    }

    /// @dev Is the points module cut in? (Other modules' own tests may run without it.)
    function _hooked() private view returns (bool) {
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[SYNC_SELECTOR].facetAddress != address(0);
    }

    /// @dev `seasonCredit(account, amount)` through the diamond, when Season Hall is cut in. The credit gets
    ///      SEASON_GAS and its failure is ignored: seasons can never make an award revert or cost a player
    ///      Send Power. Too little gas left for that allowance reverts the award instead of skipping it.
    function _season(uint256 account, uint256 amount) private {
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[SEASON_SELECTOR].facetAddress == address(0)) return;
        uint256 needed = SEASON_GAS + SEASON_GAS / 63 + 5_000;
        uint256 left = gasleft();
        if (left < needed) revert RhSeasonCreditGas(left, needed);
        (bool ok,) = address(this).call{gas: SEASON_GAS}(abi.encodeWithSelector(SEASON_SELECTOR, account, amount));
        if (!ok) emit IRhPointEvents.RhSeasonCreditSkipped(account, amount);
    }

    /// @dev `rhSettleDecay(account)` through the diamond: settles decay and moves the account on the boards.
    function _sync(uint256 account) private {
        (bool ok, bytes memory ret) = address(this).call(abi.encodeWithSelector(SYNC_SELECTOR, account));
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    // ------------------------------------------------------------------
    // the stack's inputs, set by the modules that own them
    // ------------------------------------------------------------------

    /// @notice A community going live (+1) or dark (−1) for one of its verified members.
    function addLiveCommunity(uint256 account, bool live) internal {
        RhBoosts storage b = s().boosts[account];
        if (live) b.liveCommunities++;
        else if (b.liveCommunities > 0) b.liveCommunities--;
    }

    function setArcadeBoost(uint256 account, uint32 mult100, uint64 until) internal {
        RhBoosts storage b = s().boosts[account];
        b.arcade100 = mult100;
        b.arcadeUntil = until;
    }

    function setWeeklyBoost(uint256 account, uint32 mult100, uint64 until) internal {
        RhBoosts storage b = s().boosts[account];
        b.weekly100 = mult100;
        b.weeklyUntil = until;
    }

    // ------------------------------------------------------------------
    // decay (the site's daily sweep, applied lazily)
    // ------------------------------------------------------------------

    /// @notice One day's decay as the site's sweep computes it at 00:00 UTC of that day (`at`).
    /// @param p the balance (decay is never asked of one at or under the floor)
    /// @param streak the absence streak before this day
    /// @param last the latest check-in tap, paid or refused (0 = never)
    /// @param ro the read-only end that applies (0 = none)
    /// @return drain what the day takes
    /// @return next the absence streak after this day
    /// @return pct10 the day's charge in tenths of a percent
    function decayStep(uint256 p, uint256 streak, uint256 at, uint256 last, uint256 ro)
        internal
        pure
        returns (uint256 drain, uint256 next, uint256 pct10)
    {
        bool showedUp = last != 0 && last + RH_CHECKIN_GAP + RH_SHOWED_UP_SLACK > at;
        next = showedUp ? 0 : streak + 1;
        if (next > RH_DECAY_GRACE_DAYS) pct10 = RH_DECAY_BASE10 + RH_DECAY_ACCEL10 * (next - RH_DECAY_GRACE_DAYS - 1);
        if (ro > at) pct10 += RH_DECAY_READONLY10;
        if (pct10 > RH_DECAY_MAX10) pct10 = RH_DECAY_MAX10;
        if (pct10 == 0 || p <= RH_DECAY_FLOOR) return (0, next, pct10);
        drain = (p * pct10) / 1000;
        if (drain > p - RH_DECAY_FLOOR) drain = p - RH_DECAY_FLOOR;
    }

    /// @dev The state a run of missed days carries from one day to the next.
    struct DecayRun {
        uint256 points; // the balance being charged
        uint256 streak; // the absence streak
        uint256 drained; // taken so far
        uint256 through; // the last day the run settles
        uint256 last; // the latest check-in tap, paid or refused
        uint256 ro; // the read-only end that applies to the missed days
    }

    /// @dev Starts a run over the days after `pr.decayDay`, or returns false when there is nothing to
    ///      charge (no days missed, never settled before, or at or under the floor).
    function _decayRun(RhPresence storage pr, uint256 points, uint256 roNow) private view returns (bool charge, DecayRun memory r) {
        uint256 today = day(block.timestamp);
        uint256 from = pr.decayDay;
        r.points = points;
        r.through = today;
        if (from == 0 || points <= RH_DECAY_FLOOR) return (false, r);
        charge = true;
        r.streak = pr.streak;
        r.last = pr.checkinAt > pr.visitAt ? pr.checkinAt : pr.visitAt;
        // a sanction that began or ended since the last settle has no known start: the account gets the benefit
        r.ro = pr.roSeen < roNow ? pr.roSeen : roNow;
        if (today - from > RH_DECAY_MAX_DAYS) r.through = from + RH_DECAY_MAX_DAYS;
    }

    /// @notice Applies `account`'s decay for every UTC day since it was last applied, up to today
    ///         (at most RH_DECAY_MAX_DAYS of them).
    /// @return drained what was taken
    function settleDecay(uint256 account) internal returns (uint256 drained) {
        Storage storage st = s();
        RhPresence storage pr = st.presence[account];
        uint256 from = pr.decayDay;
        uint64 roNow = LibRhAccounts.s().accounts[account].readOnlyUntil;
        if (from >= day(block.timestamp)) {
            // settled through today already; a sanction changed since counts from tomorrow's sweep
            if (pr.roSeen != roNow) pr.roSeen = roNow;
            return 0;
        }
        (bool charge, DecayRun memory r) = _decayRun(pr, st.points[account], roNow);
        if (charge) {
            uint256 end = r.through;
            for (uint256 d = from + 1; d <= end; ++d) {
                if (r.points <= RH_DECAY_FLOOR) {
                    // at the floor every later day only clears the streak (decayUser's first branch)
                    r.streak = 0;
                    r.through = day(block.timestamp);
                    break;
                }
                _chargeDay(account, d, r);
            }
        }
        pr.decayDay = uint32(r.through);
        pr.streak = r.streak > type(uint16).max ? type(uint16).max : uint16(r.streak);
        pr.roSeen = roNow;
        drained = r.drained;
        if (drained != 0) st.points[account] = r.points;
    }

    /// @dev One missed day of a run: the site's negative `decay` row, as an event.
    function _chargeDay(uint256 account, uint256 d, DecayRun memory r) private {
        (uint256 drain, uint256 next, uint256 pct10) = decayStep(r.points, r.streak, d * 1 days, r.last, r.ro);
        r.streak = next;
        if (drain == 0) return;
        r.points -= drain;
        r.drained += drain;
        emit IRhPointEvents.RhPointsDecayed(account, d, ref(RH_DECAY, account, d), drain, pct10, next);
    }

    /// @notice What `settleDecay` would do now, without doing it.
    /// @return points the balance after it
    /// @return streak the absence streak as of the last day it settles
    /// @return drained what it would take
    /// @return through the last day it would settle
    function previewDecay(uint256 account)
        internal
        view
        returns (uint256 points, uint256 streak, uint256 drained, uint256 through)
    {
        Storage storage st = s();
        RhPresence storage pr = st.presence[account];
        uint256 from = pr.decayDay;
        points = st.points[account];
        if (from >= day(block.timestamp)) return (points, pr.streak, 0, from);
        (bool charge, DecayRun memory r) = _decayRun(pr, points, LibRhAccounts.s().accounts[account].readOnlyUntil);
        if (charge) {
            uint256 end = r.through;
            for (uint256 d = from + 1; d <= end; ++d) {
                if (r.points <= RH_DECAY_FLOOR) {
                    r.streak = 0;
                    r.through = day(block.timestamp);
                    break;
                }
                (uint256 drain, uint256 next,) = decayStep(r.points, r.streak, d * 1 days, r.last, r.ro);
                r.streak = next;
                r.points -= drain;
                r.drained += drain;
            }
        }
        return (r.points, r.streak, r.drained, r.through);
    }

    /// @notice Settles `account`'s decay and moves it on the all-time board and this week's board.
    ///         What `rhSettleDecay` runs.
    function sync(uint256 account) internal returns (uint256 drained) {
        drained = settleDecay(account);
        Storage storage st = s();
        place(st.allTime, RH_TOP_ALL_TIME, account, st.points[account]);
        uint256 w = week(block.timestamp);
        place(st.weekBoards[w], RH_WEEK_WINNERS, account, st.weekScore[w][account]);
    }

    // ------------------------------------------------------------------
    // boards
    // ------------------------------------------------------------------

    function boardKey(uint256 account, uint256 score) internal pure returns (uint256) {
        if (score > MAX_SCORE) score = MAX_SCORE;
        return (score << 64) | (ACCOUNT_MASK - account);
    }

    function boardAccount(uint256 key) internal pure returns (uint256) {
        return ACCOUNT_MASK - (key & ACCOUNT_MASK);
    }

    function boardScore(uint256 key) internal pure returns (uint256) {
        return key >> 64;
    }

    /// @notice Puts `account` at its place for `score` on a board of at most `cap` places: it climbs or
    ///         sinks past its neighbours, joins if it beats the last place (evicting that one), or stays off.
    function place(RhBoard storage b, uint256 cap, uint256 account, uint256 score) internal {
        if (account == 0 || account > ACCOUNT_MASK) return;
        uint256 key = boardKey(account, score);
        uint256 p = b.pos[account];
        uint256 len = b.len;
        if (p == 0) {
            if (score == 0) return;
            if (len < cap) {
                p = ++len;
                b.len = len;
            } else {
                uint256 lastKey = b.at[cap - 1];
                if (key <= lastKey) return;
                b.pos[boardAccount(lastKey)] = 0;
                p = cap;
            }
        } else if (b.at[p - 1] == key) {
            return;
        }
        while (p > 1) {
            uint256 above = b.at[p - 2];
            if (above >= key) break;
            b.at[p - 1] = above;
            b.pos[boardAccount(above)] = p;
            --p;
        }
        while (p < len) {
            uint256 below = b.at[p];
            if (below <= key) break;
            b.at[p - 1] = below;
            b.pos[boardAccount(below)] = p;
            ++p;
        }
        b.at[p - 1] = key;
        b.pos[account] = p;
    }

    /// @notice The Biggest Sender prize for a finishing rank, in hundredths (WEEK_PRIZES).
    function weekPrize100(uint256 rank) internal pure returns (uint256) {
        if (rank == 0 || rank > RH_WEEK_WINNERS) return 0;
        // 5, 4.5, 4, 3.5, 3, 2.5, 2, then 1.75, 1.5, 1.25
        return rank <= 7 ? 550 - 50 * rank : 375 - 25 * rank;
    }

    // ------------------------------------------------------------------
    // levels and titles
    // ------------------------------------------------------------------

    /// @dev xpForLevel(L) for L = 2..381, 8 bytes each, from scripts/rh-xp-table.mjs (the site's own
    ///      JavaScript arithmetic; no float ever runs on-chain).
    bytes internal constant XP_TABLE = hex"000000000000005300000000000000ae000000000000011400000000000001840000000000000200000000000000028a000000000000032100000000000003c90000000000000482000000000000054e00000000000006300000000000000729000000000000083b000000000000096b0000000000000aba0000000000000c2b0000000000000dc30000000000000f850000000000001176000000000000139a00000000000015f800000000000018930000000000001b740000000000001ea2000000000000222400000000000026020000000000002a480000000000002eff000000000000343300000000000039f1000000000000404800000000000047470000000000004f00000000000000578600000000000060ef0000000000006b5100000000000076c800000000000083700000000000009168000000000000a0d3000000000000b1d9000000000000c4a3000000000000d961000000000000f048000000000001098f0000000000012577000000000001444600000000000166490000000000018bd5000000000001b549000000000001e30c00000000000215920000000000024d580000000000028aec000000000002cee800000000000319f60000000000036cd2000000000003c84e0000000000042d4e0000000000049cd000000000000517ec0000000000059fd700000000000635e7000000000006db94000000000007927e0000000000085c710000000000093b6800000000000a319300000000000b415b00000000000c6d6d00000000000db8b900000000000f267f000000000010ba560000000000127835000000000014647b00000000001683fd000000000018dc1000000000001b729800000000001e4e1400000000002175b2000000000024f15f000000000028c9da00000000002d08cd000000000031b8e2000000000036e5e000000000003c9cc6000000000042ebf0000000000049e337000000000051941c00000000005a11ef000000000063720500000000006dcbed00000000007939a6000000000085d7e6000000000093c6610000000000a328150000000000b423a60000000000c6e3bf0000000000db97780000000000f272d500000000010baf400000000001278c200000000001464f71000000000168467e00000000018dc6980000000001b72df50000000001e4e4970000000002175d5600000000024f16fd00000000028c9d890000000002d08b8900000000031b8ba500000000036e5a460000000003c9c77300000000042eb8d800000000049e2c0c000000000519390a0000000005a114f1000000000637150f0000000006dcb2360000000007938c7400000000085d6f2400000000093c5571000000000a326f51000000000b422704000000000c6e2724000000000db96156000000000f2715b60000000010badaf9000000001278a776000000001464db190000000016844a610000000018dc4a83000000001b72beca000000001e4e276b000000002175b1d20000000024f14aad0000000028c9b1d5000000002d0890470000000031b8906a0000000036e578da000000003c9c49fc0000000042eb5ea90000000049e2903f0000000051935e6e000000005a111b310000000063711b56000000006dcaec140000000079388e360000000085d6b7700000000093c51a7900000000a326b6b500000000b422301800000000c6e2303f00000000db95d19700000000f27115b9000000010bad680800000001278a2df800000001464d664b00000001684458ed000000018dc4591500000001b72b9ba100000001e4e223bf00000002175ac838000000024f1453f2000000028c9ac47300000002d088a991000000031b88a9bb000000036e572eac00000003c9c43ec0000000042eb5878b000000049e289ed70000000519357fb200000005a11149c600000006371149f200000006dcae53ac00000007938873ab000000085d6b0519000000093c5133880000000a326af5130000000b422289120000000c6e22893f0000000db95c9c890000000f2710dc5e00000010bad5ff0e0000001278a25bc20000001464d5deac000000168445067e00000018dc4506ae0000001b72b92d160000001e4e21ac930000002175abf1c700000024f144ab0100000028c9abb0aa0000002d088a002000000031b88a005100000036e5724cf40000003c9c434bc100000042eb57d5fa00000049e289484000000051935753630000005a1113f221000000637113f2540000006dcae48b6900000079388688d500000085d6af9d1700000093c5128173000000a326ae9788000000b42227d4d4000000c6e227d509000000db95c90702000000f2710d01a70000010bad5f29fa000001278a24f281000001464d5d1e7800000168444f98de0000018dc44f9915000001b72b91fcd4000001e4e219f1ec000002175abe425f0000024f1449d3390000028c9aba2af3000002d0889f1f8b0000031b889f1fc30000036e5723e70d000003c9c433d1090000042eb57c71b90000049e289393370000051935744277000005a1113e2b7100000637113e2bab000006dcae47ba070000079388678dc90000085d6af8cef30000093c512711b900000a326ae8700100000b42227c41bc00000c6e227c41f800000db95c8f5e7900000f2710cf05c5000010bad5f187e000001278a24e0d3200001464d5d0c98a0000168444f86cc7000018dc44f86d0400001b72b91ea5cd00001e4e219df42a00002175abe2f825000024f1449c028f000028c9aba17b0400002d0889f0c142000031b889f0c181000036e5723d32d700003c9c433bcf55000042eb57c5d710000049e28937eba7000051935742dc5400005a1113e168950000637113e168d600006dcae47a4b440000793886778403000085d6af8b933b000093c5126fbc2b0000a326ae859d460000b42227c2b5890000c6e227c2b5cb0000db95c8f47a690000f2710ceeeba700010bad5f1709d70001278a24df5b770001464d5d0b1d6e000168444f854db200018dc44f854df70001b72b91e8d6f10001e4e219ddb92c0002175abe2df54b00024f1449be984900028c9aba161bf50002d0889f0a7c3c00031b889f0a7c8200036e5723d18e330003c9c433bb526600042eb57c5bca6200049e28937d101b00051935742c172e0005a1113e14d779000637113e14d7c10006dcae47a2fadf000793886776830100085d6af8b772b300093c5126f9fde0000a326ae8580bc2000b42227c298c12000c6e227c298c5b000db95c8f45d251000f2710ceece24f0010bad5f16ec16c001278a24df3d780001464d5d0aff2fc00168444f852f3540018dc44f852f39f001b72b91e8b7f43001e4e219dd99ef6002175abe2dd5ce80024f1449be788c60028c9aba15fbf76002d0889f0a5bfde0031b889f0a5c02c0036e5723d16d72c003c9c433bb316480042eb57c5ba91e00049e28937cee9540051935742bf5668005a1113e14b56ec00637113e14b573c006dcae47a2d84f000793886776602dc0085d6af8b74f9c00093c5126f9da85800a326ae857e823800b42227c29682f000c6e227c296834000db95c8f45ade5800f2710ceecbd9e0010bad5f16e9c76001278a24df3b244001464d5d0afcd7b00168444f852cd8e0018dc44f852cd93001b72b91e8b58f1001e4e219dd9785d002175abe2dd36080024f1449be761a00028c9aba15f9808002d0889f0a598280031b889f0a5982e0036e5723d16aee4003c9c433bb2edb80042eb57c5ba69080049e28937cec0300051935742bf2cfc005a1113e14b2d3800637113e14b2d3c006dcae47a2d5aa4007938867765d8440085d6af8b74cee00093c5126f9d7d3000a326ae857e56c800b42227c296573800c6e227c296574000db95c8f45ab21000f2710ceecbad50010bad5f16e99a8001278a24df3af72001464d5d0afcaa400168444f852cab20018dc44f852cab2001b72b91e8b560b001e4e219dd97572002175abe2dd33180024f1449be75eaa0028c9aba15f950e002d0889f0a5952a0031b889f0a5952a0036e5723d16abdc003c9c433bb2eaaa0042eb57c5ba65f40049e28937cebd180051935742bf29e0005a1113e14b2a1800637113e14b2a18006dcae47a2d577c007938867765d5180085d6af8b74cbb00093c5126f9d79f800a326ae857e538800b42227c29653f000c6e227c29653f000db95c8f45aaeb800f2710ceecba9f000";

    /// @notice Send Power needed to reach `level` (the site's xpForLevel).
    function xpForLevel(uint256 level) internal pure returns (uint256 xp) {
        if (level <= 1) return 0;
        if (level > RH_MAX_LEVEL) revert RhLevelOutOfTable(level);
        bytes memory t = XP_TABLE;
        assembly ("memory-safe") {
            xp := shr(192, mload(add(add(t, 32), mul(sub(level, 2), 8))))
        }
    }

    /// @notice The highest level whose threshold `points` reaches (the site's levelForXp).
    function levelOf(uint256 points) internal pure returns (uint256 lo) {
        bytes memory t = XP_TABLE;
        lo = 1;
        uint256 hi = RH_MAX_LEVEL;
        while (lo < hi) {
            uint256 mid = (lo + hi + 1) >> 1;
            uint256 xp;
            assembly ("memory-safe") {
                xp := shr(192, mload(add(add(t, 32), mul(sub(mid, 2), 8))))
            }
            if (xp <= points) lo = mid;
            else hi = mid - 1;
        }
    }

    /// @notice The site's title for a level (titleFor).
    function titleOf(uint256 level) internal pure returns (string memory) {
        if (level >= 150) return unicode"Sender Singularity 🌌";
        if (level >= 125) return unicode"Eternal Sender ♾️";
        if (level >= 110) return unicode"Send Deity ✨";
        if (level >= 100) return unicode"Biggest Sender 👑";
        if (level >= 90) return "Send God";
        if (level >= 80) return "Send Lord";
        if (level >= 70) return "Wealth Wizard";
        if (level >= 60) return "Send Sensei";
        if (level >= 50) return "Rocket Commander";
        if (level >= 40) return unicode"Diamond Hands 💎";
        if (level >= 30) return "Send Sergeant";
        if (level >= 20) return unicode"Rocket Rider 🚀";
        if (level >= 10) return "Send Apprentice";
        if (level >= 5) return "Coin Curious";
        return "Fresh Sender";
    }

    // ------------------------------------------------------------------
    // eggs
    // ------------------------------------------------------------------

    /// @notice The hash the owner commits for egg `id`.
    function eggHashOf(uint256 id, bytes32 secret) internal pure returns (bytes32) {
        return keccak256(abi.encode(id, secret));
    }

    /// @notice The commitment a finder makes before revealing: binds the account, so a reveal seen in
    ///         the mempool is no use to anyone else.
    function eggCommitmentOf(uint256 account, uint256 id, bytes32 secret, bytes32 salt) internal pure returns (bytes32) {
        return keccak256(abi.encode(account, id, secret, salt));
    }

    function popcount(uint256 x) internal pure returns (uint256 n) {
        unchecked {
            while (x != 0) {
                x &= x - 1;
                ++n;
            }
        }
    }

    // ------------------------------------------------------------------
    // the game's path (POINTS.md "Send Power from the game")
    // ------------------------------------------------------------------

    /// @notice Is `kind` one of the game's (`game.<module>.<action>`)?
    function isGameKind(bytes32 kind) internal pure returns (bool) {
        return bytes5(kind) == RH_GAME_PREFIX;
    }

    /// @notice Registers or re-tunes a game kind: Send Power, outside the social budget and the weekly race,
    ///         paying `base` at most `dailyCap` times a day per account. A base of 0 switches it off.
    function setGameKind(bytes32 kind, uint256 base, uint16 dailyCap) internal {
        if (!isGameKind(kind)) revert RhNotGameKind(kind);
        setKind(kind, false, false, dailyCap, false);
        s().gameBase[kind] = base;
        emit IRhPointEvents.RhGameKindSet(kind, base, dailyCap);
    }

    function setGameBudget(uint256 budget) internal {
        s().gameDayBudget = budget;
        emit IRhPointEvents.RhGameBudgetSet(budget);
    }

    /// @notice Registers every kind of the game's table (LibSendPower) and the game's day budget.
    function setUpGame() internal {
        SendPowerKind[] memory k = LibSendPower.kinds();
        for (uint256 i; i < k.length; ++i) setGameKind(k[i].kind, k[i].base, k[i].dailyCap);
        setGameBudget(RH_GAME_DAY_BUDGET);
    }

    /// @notice Pays a game kind to `account` through `award`: at most the kind's registered base, and only
    ///         while the game's day budget (in base points, shared by every game kind) has room; the last
    ///         award of a day is trimmed to what is left. `ref_` is the module's object, scoped here to the
    ///         kind and the account, so each object pays an account once (0 = no ref).
    /// @return amount the Send Power paid (0 when switched off, out of budget, capped or deduped)
    function awardGame(uint256 account, bytes32 kind, uint256 base, bytes32 ref_) internal returns (uint256 amount) {
        if (!isGameKind(kind)) revert RhNotGameKind(kind);
        Storage storage st = s();
        uint256 registered = st.gameBase[kind];
        if (base > registered) base = registered;
        if (account == 0 || base == 0) return 0;
        uint256 today = day(block.timestamp);
        uint256 used = st.gameBaseToday[account][today];
        uint256 budget = st.gameDayBudget;
        if (used >= budget) return 0;
        if (base > budget - used) base = budget - used;
        amount = award(account, kind, base, ref_ == bytes32(0) ? bytes32(0) : gameRef(kind, account, ref_));
        if (amount != 0) st.gameBaseToday[account][today] = used + base;
    }

    /// @notice The ref a game award spends: the module's object, scoped to the kind and the account.
    function gameRef(bytes32 kind, uint256 account, bytes32 object) internal pure returns (bytes32) {
        return keccak256(abi.encode(RH_GAME_PREFIX, kind, account, object));
    }
}
