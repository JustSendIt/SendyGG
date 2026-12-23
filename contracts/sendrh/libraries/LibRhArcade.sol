// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhPoints, RhBoosts} from "./LibRhPoints.sol";

// A flight's stored status.
uint8 constant RH_FLIGHT_FLYING = 1; // launched, no cash-out yet
uint8 constant RH_FLIGHT_CASHED = 2; // cashed out, waiting for the operator's reveal
uint8 constant RH_FLIGHT_WON = 3; // cashed out before the crash (or claimed after a missing reveal)
uint8 constant RH_FLIGHT_BUSTED = 4; // no cash-out, or one at or after the crash

/// @notice One flight, as a reader sees it. The crash point is 0 until the
///         operator reveals the seed, so nothing here tells it early.
struct RhFlightView {
    uint256 id;
    uint256 account;
    uint256 day; // the UTC day of the launch: the flight belongs to that day's board and totals
    uint256 launchedAt;
    uint256 deadline; // the reveal must land by then; after it the flight can be claimed
    uint8 status; // RH_FLIGHT_*
    bool cashed;
    uint256 cashSecond; // whole seconds from the launch block's time to the cash-out block's time
    uint256 cashedAt;
    uint256 cashedX; // e^(0.06 · cashSecond), 1e18 = 1×
    uint256 crashX; // 1e18 = 1×; 0 until revealed
    uint256 boost100; // what a win earned, in hundredths (100 = 1×)
    uint256 settledAt;
    bool byClaim; // settled by the timeout in the player's favour, not by a reveal
    bool over; // the result is known: settled, or never cashed out by second 65 (a certain bust)
    bool claimable; // waiting for a reveal that is now too late: `rhRocketClaim` settles it
    bytes32 commitment;
    bytes32 playerSalt; // the player's own random salt, mixed into the crash with the operator's seed
}

/// @notice What the arcade page shows one pilot (the site's arcadeState plus the board state).
struct RhPilotView {
    uint256 boost100; // the live Rocket Run boost (100 = none)
    uint256 boostUntil; // 0 = none
    bool playedToday;
    uint256 lastFlight;
    bool cashedToday; // today's flight was cashed out before the crash
    bool onBoard; // on today's Rocket Riders board
    bool boardOff; // a moderator took the line down today
    uint256 resetsAt; // next 00:00 UTC
}

/// @notice One line of a Rocket Riders board.
struct RhBoardLine {
    uint256 rank; // 1 = best; 0 when the view did not count from the top
    uint256 account;
    uint256 flightId;
    uint256 x; // the cash-out multiplier, 1e18 = 1×
    uint256 at; // the cash-out time
}

/// @notice One day of Rocket Run in aggregate (the site's competitionsPublic().rocketRun).
struct RhArcadeTotals {
    uint256 day;
    uint256 resetsAt;
    uint256 flights; // launches that day
    uint256 cashed; // flights cashed out before the crash
    uint256 bestX; // 0 = none yet
    uint256 bestBoost100; // 0 = none yet
    uint256 entrants; // lines on that day's board
    RhBoardLine[] riders; // the board's top three
}

struct RhRocketConfig {
    uint256 growthE18; // 0.06 per second
    uint256 maxX; // 50×
    uint256 maxBoost100; // 5×
    uint256 boostLife; // 24 h
    uint256 lastSecond; // the last whole second a cash-out can beat a 50× crash
    uint256 rollScale; // the crash roll's grid, as the site's randomInt(0, 1e9)
    uint256 revealWindow;
    uint256 minRevealWindow;
    uint256 maxRevealWindow;
    uint256 boardMax;
    uint256 boardWalk;
    uint256 commitBatchMax;
    uint256 revealGrace; // a flight unrevealed this long past second 66 pauses launches (the operator is behind)
}

/// @notice One spin of Just Spin It.
struct RhSpinView {
    uint8[3] stops; // each reel's stop, 0..19
    uint8[3] symbols; // the payline: 0 rocket, 1 diamond, 2 bell, 3 grapes, 4 orange, 5 lemon, 6 cherry
    uint8 pay; // 0 nothing; 1 jackpot, 2 diamonds, 3 bells, 4 grapes, 5 oranges, 6 lemons, 7 cherries, 8 two rockets, 9 two cherries, 10 one cherry
    uint256 points;
    uint8 lit; // the reels that light up: bit 0 = reel 1, bit 1 = reel 2, bit 2 = reel 3
    bool tense; // rockets on reels 1 and 2: the page holds reel 3 a little longer
}

error RhArcadeAlreadyInitialized();
/// @notice No sealed seed is waiting: the operator has to commit more first.
error RhRocketNoSeed();
/// @notice One flight per account per UTC day; the next one opens at `resetsAt`.
error RhRocketFlownToday(uint256 account, uint256 resetsAt);
/// @notice The account has never flown.
error RhRocketNoFlight(uint256 account);
/// @notice The flight is not in the air any more (cashed out, settled, or past second 65).
error RhRocketOver(uint256 flightId);
/// @notice The flight is not waiting for a result (unknown, or already settled).
error RhRocketNotOpen(uint256 flightId);
/// @notice That seed does not hash to the flight's commitment.
error RhRocketWrongSeed(uint256 flightId);
/// @notice The rocket has not reached its crash point yet and has not cashed out: the reveal comes at the crash.
error RhRocketStillFlying(uint256 flightId);
/// @notice The reveal came after the flight's deadline; the flight can only be claimed now.
error RhRocketRevealClosed(uint256 flightId, uint256 deadline);
/// @notice The operator still has until `deadline` to reveal.
error RhRocketRevealPending(uint256 flightId, uint256 deadline);
/// @notice A commit sends 1 to `max` seed hashes.
error RhRocketCommitBatch(uint256 count, uint256 max);
error RhRocketZeroCommitment(uint256 index);
/// @notice Only `pending` commitments are waiting.
error RhRocketDiscardTooMany(uint256 count, uint256 pending);
error RhRocketRevealWindowOutOfRange(uint256 window, uint256 min, uint256 max);
error RhRocketNoSuchFlight(uint256 flightId);
/// @notice Only a flight cashed out today (before the crash) goes on today's board.
error RhRocketNotCashedToday(uint256 account);
/// @notice A moderator took the account off that day's board; it can go back up tomorrow.
error RhRocketBoardTakenDown(uint256 account, uint256 day);
/// @notice The hint is not on the board, ranks below the line, or is too far above it (stale): read a fresh one.
error RhRocketBoardHint(uint256 hint);
error RhRocketNotOnBoard(uint256 day, uint256 account);
/// @notice The operator has not revealed flight `flightId`, overdue since `overdueAt`: Rocket Run is paused
///         until the operator catches up (or the flight's deadline passes and anyone claims it).
error RhRocketOperatorBehind(uint256 flightId, uint256 overdueAt);
/// @notice The account's last flight is still climbing (under 66 seconds, not cashed out): a new one would
///         strand it, so the launch waits until it is over.
error RhRocketStillInAir(uint256 flightId);
/// @notice A reel has 20 stops, 0 to 19.
error RhSpinNoSuchStop(uint256 stop);

interface IRhArcadeEvents {
    event RhRocketCommitted(uint256 indexed firstIndex, uint256 count, address indexed by);
    event RhRocketDiscarded(uint256 indexed firstIndex, uint256 count, address indexed by);
    event RhRocketLaunched(
        uint256 indexed flightId,
        uint256 indexed account,
        uint256 day,
        uint256 launchedAt,
        uint256 deadline,
        uint256 commitIndex,
        bytes32 commitment,
        bytes32 playerSalt
    );
    event RhRocketCashedOut(uint256 indexed flightId, uint256 indexed account, uint256 second, uint256 cashedX);
    /// @notice The flight's result. A bust with no cash-out is the "auto-end": the operator sends it at the crash moment.
    event RhRocketSettled(
        uint256 indexed flightId,
        uint256 indexed account,
        bool won,
        bool byClaim,
        uint256 cashedX,
        uint256 crashX,
        uint256 boost100
    );
    /// @notice A win's boost went into the points stack (`applied`), or a higher live one was kept.
    event RhRocketBoost(uint256 indexed account, uint256 boost100, uint256 until, bool applied);
    event RhRocketBoardSet(uint256 indexed day, uint256 indexed account, bool on);
    event RhRocketBoardHidden(uint256 indexed day, uint256 indexed account, address indexed by);
    event RhRocketRevealWindowSet(uint256 oldWindow, uint256 newWindow);
}

/**
 * @title LibRhArcade
 * @notice SendRH's arcade: Rocket Run with a sealed seed, the daily Rocket
 *         Riders board and the day totals. Results live here, in this
 *         module's own storage; nothing is ever an ERC-6909 item, and no SEND
 *         or ETH ever enters the arcade ("nothing at stake, ever").
 * @dev    The site's rules (JustSendIt server.js:2330-2513, 19585-19678):
 *         x(t) = e^(0.06·t), the crash point 1/(1−r) on the site's 1e9 grid
 *         capped at 50×, a cash-out at or after the crash is a bust, the boost
 *         1 + (x−1)/4 rounded to 0.01 and capped at 5×, for 24 h. On-chain t is
 *         whole seconds between block timestamps, so x moves in steps of
 *         e^0.06 = +6.2%; the 67 steps 0…66 s are a precomputed 1e18 table
 *         (e^(0.06·66) = 52.5× is past any crash, so second 65 is the last that
 *         can win).
 */
library LibRhArcade {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.arcade")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x7923be1c566cbe573f4c4b297505936c015b8bb9b2bce737b308f4c0b20be400;

    bytes32 internal constant MODULE = "sendrh.arcade";

    uint256 internal constant GROWTH_E18 = 6e16; // ARCADE_GROWTH 0.06
    uint256 internal constant MAX_X = 50e18; // ARCADE_MAX_X
    uint256 internal constant MAX_BOOST100 = 500; // ARCADE_BOOST_MAX 5
    uint256 internal constant BOOST_LIFE = 1 days; // the boost lasts 24 h
    uint256 internal constant LAST_SECOND = 65; // e^(0.06·65) = 49.4× < 50×; e^(0.06·66) = 52.5×
    uint256 internal constant TABLE_LAST = 66;
    uint256 internal constant ROLL_SCALE = 1e9; // crypto.randomInt(0, 1e9) / 1e9

    uint256 internal constant MIN_REVEAL_WINDOW = 2 minutes; // past the longest flight (65.2 s) with room
    /// @dev The operator's reveal is overdue this long after second 66 (every crash has come by then): from
    ///      launchedAt + 66 + 120 s, an unrevealed flight pauses every launch until the operator catches up.
    uint256 internal constant REVEAL_GRACE = 120;
    /// @dev How far one launch or settle walks the pointer to the oldest unrevealed flight.
    uint256 internal constant BACKLOG_WALK = 64;
    uint256 internal constant MAX_REVEAL_WINDOW = 1 days;
    uint256 internal constant DEFAULT_REVEAL_WINDOW = 1 hours;
    uint256 internal constant COMMIT_BATCH_MAX = 256;

    uint256 internal constant BOARD_MAX = 20; // BOARD_MAX: the lines shown
    uint256 internal constant BOARD_WALK = 32; // how far an insert may walk from its start point
    uint256 internal constant BOARD_SCAN = 1000; // how far the hint view looks per call
    uint256 internal constant BOARD_PAGE_MAX = 100;
    uint256 internal constant HUB_RIDERS = 3; // the hub shows the board's top three

    /// @dev e^(0.06·k) × 1e18, rounded, for k = 0…66: 67 entries of 9 bytes, big-endian.
    bytes internal constant X_TABLE =
        hex"000de0b6b3a7640000000ebc66b6965d1b06000fa5ac69abc2903700109d5ed93fce2af50011a4625de9ecab140012bba96f028002200013e4358228fcd92200151f17f89c73184400166d731b414f25c60017d07b263ca9435c00194977651bd651af001ad9c3608e2e8fa2001c82d01ec731b67f001e462577b0630c1d002025637e247b839600222243ff80f4a2a000243e9c1aef867d9600267c5df1df10b2bd0028dd9a733a9e0668002b64834305d984ec002e136cc0207996a20030ecd02a0df160150033f34de8bc3cbc69003729aff863f24fd7003a92ec7bbd0e807a003e322876e74041b700420abab58a061e6e0046202eded8c16647004a7648ba51338df2004f1107a837c5b0e40053f4aa5104ad1ea4005925b28f27a5eedb005ea8e996bdc46f8b006483645f0df973f1006aba8851dd88be140071541044ee13d71900785611c23b3a06a4007fc702a3d666becf0087adbf088c7dad7c0090118fa6d2edc4bc0098fa3083d09e687400a26fd814b373a65500ac7b3ed0e525031000b725a73c1a30530700c278e66fa42f326800ce7f6d2ae627dc4000db4451734605811700e8d358cc7aabac7400f7390312a28db68c010682960023d829410116be2969f597e31d0127fab43d99739f04013a481a4cc01b6176014db73af3502ac04b01625a00a5508dd17b01784371730d3e60c3018f87c092b02cedf801a83c60ff793027fe01c278193fbfc44deb01de531863f92608c701fbe70c521de473a9021b4f3971fc6e2ad2023ca893d04b77d4d1026011d9cfa8939a520285abb0801e26e5e302ad98c1b75170b9b802d7fddc0516ee0548";

    struct Flight {
        uint64 account;
        uint40 launchedAt;
        uint40 deadline;
        uint40 settledAt;
        uint8 status;
        uint8 cashSecond;
        bool cashed;
        bool byClaim;
        uint40 commitIndex; // its seed hash is commits[commitIndex]
        // set at settlement
        uint96 crashX;
        uint16 boost100;
        // the player's own salt, chosen at launch: the crash is keccak256(seed, salt, account, flightId)
        bytes32 salt;
    }

    struct Pilot {
        uint32 lastDay1; // the UTC day of the last launch, + 1 (0 = never)
        uint32 boardOffDay1; // the UTC day a moderator took the line down, + 1
        uint64 lastFlight;
    }

    struct DayStats {
        uint32 flights;
        uint32 cashed;
        uint72 bestX;
        uint16 bestBoost100;
        uint32 entrants;
        uint64 head; // the account on top of the board
    }

    /// @dev One account's line on one day's board: a doubly linked list, best first.
    struct Line {
        uint64 prev;
        uint64 next;
        uint64 flightId;
        bool on;
    }

    /// @custom:storage-location erc7201:send.sendrh.arcade
    struct Storage {
        bool initialized;
        uint64 lastFlight;
        uint64 commitHead; // the commitment the next launch takes
        uint64 commitTail; // commitments made so far
        uint32 revealWindow;
        mapping(uint256 => bytes32) commits;
        mapping(uint256 => Flight) flights;
        mapping(uint256 => Pilot) pilots;
        mapping(uint256 => DayStats) dayStats;
        mapping(uint256 => mapping(uint256 => Line)) lines; // day => account => line
        // ---- appended ----
        uint64 oldestOpen; // no flight before this one waits for a reveal (0 = start at flight 1)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    function today() internal view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function resetsAt(uint256 day) internal pure returns (uint256) {
        return (day + 1) * 1 days;
    }

    // ------------------------------------------------------------------
    // the rules, as pure arithmetic
    // ------------------------------------------------------------------

    /// @notice e^(0.06 · sec) in 1e18 (sec past 66 reads as 66: every crash is behind it).
    function xAt(uint256 sec) internal pure returns (uint256 x) {
        return xFrom(X_TABLE, sec);
    }

    function xFrom(bytes memory table, uint256 sec) private pure returns (uint256 x) {
        if (sec > TABLE_LAST) sec = TABLE_LAST;
        assembly ("memory-safe") {
            x := shr(184, mload(add(add(table, 32), mul(sec, 9))))
        }
    }

    /// @notice The boost a cash-out at `x` is worth, in hundredths:
    ///         round(100 · (1 + (x − 1)/4)), at least 1× and at most 5×.
    function boostFor(uint256 x) internal pure returns (uint256 b) {
        if (x <= 1e18) return 100;
        b = (25 * x + 75e18 + 5e17) / 1e18;
        if (b > MAX_BOOST100) b = MAX_BOOST100;
    }

    /// @notice The crash point for a roll on the site's grid: 1/(1 − u/1e9), capped at 50×.
    function crashFromRoll(uint256 u) internal pure returns (uint256 crashX) {
        crashX = (ROLL_SCALE * 1e18) / (ROLL_SCALE - u); // u < 1e9, so at least 1×
        if (crashX > MAX_X) crashX = MAX_X;
    }

    /// @notice The crash point of `flightId`: r from keccak256(seed, playerSalt, account, flightId). The
    ///         operator's seed was sealed before the launch and the player's salt was chosen at it, so neither
    ///         side alone picks the crash.
    function crashFor(bytes32 seed, bytes32 playerSalt, uint256 account, uint256 flightId) internal pure returns (uint256) {
        return crashFromRoll(uint256(keccak256(abi.encode(seed, playerSalt, account, flightId))) % ROLL_SCALE);
    }

    /// @notice Is the flight waiting for its result (launched, revealed or claimed by nobody yet)?
    function isOpen(Flight storage f) internal view returns (bool) {
        return f.status == RH_FLIGHT_FLYING || f.status == RH_FLIGHT_CASHED;
    }

    /// @notice When an open flight's reveal is overdue: second 66 plus the grace.
    function overdueAt(Flight storage f) internal view returns (uint256) {
        return uint256(f.launchedAt) + TABLE_LAST + REVEAL_GRACE;
    }

    /// @notice Walks the pointer past settled flights (at most BACKLOG_WALK), and returns the oldest flight
    ///         still waiting for a result (0 when none is, or the walk ran out first). Flights are numbered in
    ///         launch order, so when that one is not overdue no later one is.
    function oldestOpen(Storage storage st) internal returns (uint256 id) {
        id = st.oldestOpen;
        if (id == 0) id = 1;
        uint256 last = st.lastFlight;
        for (uint256 i; id <= last && i < BACKLOG_WALK; ++i) {
            if (isOpen(st.flights[id])) break;
            ++id;
        }
        st.oldestOpen = uint64(id);
        if (id > last || !isOpen(st.flights[id])) id = 0;
    }

    /// @notice The whole second at which the rocket blows: the first k with x(k) ≥ crash.
    ///         A cash-out at second k wins exactly when k is below it.
    function crashSecond(uint256 crashX) internal pure returns (uint256 lo) {
        bytes memory table = X_TABLE;
        uint256 hi = TABLE_LAST;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            if (xFrom(table, mid) >= crashX) hi = mid;
            else lo = mid + 1;
        }
    }

    function commitmentOf(bytes32 seed) internal pure returns (bytes32) {
        return keccak256(abi.encode(seed));
    }

    // ------------------------------------------------------------------
    // the boost into the points stack
    // ------------------------------------------------------------------

    /// @notice Puts a win's boost into the stack unless a higher one is still running.
    /// @dev    The site overwrites (server.js:19654), so a small cash-out today
    ///         could cancel a bigger boost from yesterday. That makes a flight
    ///         cost something, against "nothing at stake": here a flight can
    ///         only add. The live boost is kept when it is higher; an equal one
    ///         takes the later end; a lower or expired one is replaced.
    function applyBoost(uint256 account, uint256 boost100, uint256 until) internal returns (bool applied) {
        if (boost100 <= 100 || until <= block.timestamp) return false;
        RhBoosts storage b = LibRhPoints.s().boosts[account];
        if (b.arcadeUntil > block.timestamp && b.arcade100 > 100) {
            if (boost100 < b.arcade100) return false;
            if (boost100 == b.arcade100 && until <= b.arcadeUntil) return false;
        }
        LibRhPoints.setArcadeBoost(account, uint32(boost100), uint64(until));
        return true;
    }

    // ------------------------------------------------------------------
    // the board
    // ------------------------------------------------------------------

    /// @notice Does flight `a` rank above flight `b`? Higher x first, then the
    ///         earlier cash-out (the site's ties), then the earlier launch.
    function ranksAbove(Storage storage st, uint256 a, uint256 b) internal view returns (bool) {
        Flight storage fa = st.flights[a];
        Flight storage fb = st.flights[b];
        if (fa.cashSecond != fb.cashSecond) return fa.cashSecond > fb.cashSecond;
        uint256 ta = uint256(fa.launchedAt) + fa.cashSecond;
        uint256 tb = uint256(fb.launchedAt) + fb.cashSecond;
        if (ta != tb) return ta < tb;
        return a < b;
    }

    /// @dev Links `account`'s line in order. `hint` is an account already on
    ///      the board that ranks above the line (0 = start from the top); the
    ///      walk from there is at most BOARD_WALK steps.
    function boardInsert(uint256 day, uint256 account, uint256 flightId, uint256 hint) internal {
        Storage storage st = s();
        mapping(uint256 => Line) storage lines = st.lines[day];
        DayStats storage d = st.dayStats[day];
        uint256 prev;
        uint256 next;
        if (hint == 0) {
            next = d.head;
        } else {
            Line storage h = lines[hint];
            if (!h.on || !ranksAbove(st, h.flightId, flightId)) revert RhRocketBoardHint(hint);
            prev = hint;
            next = h.next;
        }
        for (uint256 i; next != 0 && !ranksAbove(st, flightId, lines[next].flightId); ++i) {
            if (i == BOARD_WALK) revert RhRocketBoardHint(hint);
            prev = next;
            next = lines[next].next;
        }
        lines[account] = Line({prev: uint64(prev), next: uint64(next), flightId: uint64(flightId), on: true});
        if (prev == 0) d.head = uint64(account);
        else lines[prev].next = uint64(account);
        if (next != 0) lines[next].prev = uint64(account);
        d.entrants++;
    }

    function boardRemove(uint256 day, uint256 account) internal {
        Storage storage st = s();
        mapping(uint256 => Line) storage lines = st.lines[day];
        DayStats storage d = st.dayStats[day];
        Line memory l = lines[account];
        if (l.prev == 0) d.head = l.next;
        else lines[l.prev].next = l.next;
        if (l.next != 0) lines[l.next].prev = l.prev;
        delete lines[account];
        d.entrants--;
    }

    /// @notice Up to `count` lines from the top of `day`'s board.
    function boardTop(uint256 day, uint256 count) internal view returns (RhBoardLine[] memory top) {
        Storage storage st = s();
        DayStats storage d = st.dayStats[day];
        if (count > d.entrants) count = d.entrants;
        top = new RhBoardLine[](count);
        uint256 at = d.head;
        for (uint256 i; i < count; ++i) {
            top[i] = lineView(st, day, at, i + 1);
            at = st.lines[day][at].next;
        }
    }

    function lineView(Storage storage st, uint256 day, uint256 account, uint256 rank) internal view returns (RhBoardLine memory v) {
        uint256 flightId = st.lines[day][account].flightId;
        Flight storage f = st.flights[flightId];
        v = RhBoardLine({
            rank: rank,
            account: account,
            flightId: flightId,
            x: xAt(f.cashSecond),
            at: uint256(f.launchedAt) + f.cashSecond
        });
    }
}

/**
 * @title LibRhSpin
 * @notice Just Spin It, the site's slot machine (JustSendIt public/slots.js),
 *         as pure arithmetic: the same 20-stop strip on three reels turned by
 *         0, 7 and 13 stops, one uniform stop per reel, the middle payline only,
 *         and the first line of the paytable that matches is the one that pays.
 *         Free, unlimited and prizeless: nothing is stored and nothing is paid.
 */
library LibRhSpin {
    uint256 internal constant STOPS = 20;
    uint256 internal constant OUTCOMES = 8000;
    uint256 internal constant WINS = 1924; // outcomes that score anything: 1 in 4.16
    uint256 internal constant TOTAL_POINTS = 23_778; // Σ points over all 8,000 outcomes: 2.97 a spin

    uint8 internal constant ROCKET = 0;
    uint8 internal constant CHERRY = 6;

    /// @dev STRIP (slots.js:62-63) as symbol ids: cherry lemon bell orange rocket grapes cherry diamond lemon
    ///      orange bell grapes cherry lemon rocket orange grapes bell cherry diamond.
    bytes internal constant STRIP = hex"0605020400030601050402030605000403020601";
    /// @dev PAYS (slots.js:69-80) points, by pay id 1…10.
    bytes internal constant POINTS = hex"03e800fa0064003c0028001e0019000a00050002";

    /// @notice The symbol at stop `k` of reel `reel` (REELS = the strip turned by 0, 7, 13).
    function symbolAt(uint256 reel, uint256 k) internal pure returns (uint8) {
        uint256 offset = reel == 0 ? 0 : reel == 1 ? 7 : 13;
        return uint8(STRIP[(k + offset) % STOPS]);
    }

    function pointsOf(uint8 pay) internal pure returns (uint256) {
        if (pay == 0) return 0;
        bytes memory p = POINTS;
        uint256 i = uint256(pay - 1) * 2;
        return (uint256(uint8(p[i])) << 8) | uint8(p[i + 1]);
    }

    /// @notice The spin a seed gives: each reel's stop is keccak256(seed, reel) mod 20.
    function spin(bytes32 seed) internal pure returns (RhSpinView memory v) {
        uint8[3] memory stops;
        for (uint256 i; i < 3; ++i) stops[i] = uint8(uint256(keccak256(abi.encode(seed, i))) % STOPS);
        return settle(stops);
    }

    /// @notice What three stops pay.
    function settle(uint8[3] memory stops) internal pure returns (RhSpinView memory v) {
        v.stops = stops;
        for (uint256 i; i < 3; ++i) {
            if (stops[i] >= STOPS) revert RhSpinNoSuchStop(stops[i]);
            v.symbols[i] = symbolAt(i, stops[i]);
        }
        uint8 a = v.symbols[0];
        uint8 b = v.symbols[1];
        uint8 c = v.symbols[2];
        v.tense = a == ROCKET && b == ROCKET;
        if (a == b && b == c) {
            v.pay = a + 1; // three of a kind: rocket 1 (the jackpot) … cherry 7
            v.lit = 7;
        } else {
            uint8 rockets = (a == ROCKET ? uint8(1) : 0) + (b == ROCKET ? uint8(1) : 0) + (c == ROCKET ? uint8(1) : 0);
            if (rockets == 2) {
                v.pay = 8; // any two rockets, on any reels
                v.lit = (a == ROCKET ? uint8(1) : 0) | (b == ROCKET ? uint8(2) : 0) | (c == ROCKET ? uint8(4) : 0);
            } else if (a == CHERRY && b == CHERRY) {
                v.pay = 9; // cherries on the first two reels
                v.lit = 3;
            } else if (a == CHERRY) {
                v.pay = 10; // a cherry on the first reel
                v.lit = 1;
            }
        }
        v.points = pointsOf(v.pay);
    }
}
