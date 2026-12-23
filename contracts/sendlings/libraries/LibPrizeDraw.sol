// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRandom} from "../../libraries/LibRandom.sol";

/// @notice One line of a draw's prizes as the owner gives it: `units` winners each get `amountEach` of ledger id `id`.
struct PrizeDrawPrize {
    uint256 id;
    uint256 amountEach;
    uint32 units;
}

struct PrizeDrawPrizeView {
    uint256 index;
    uint256 id;
    uint256 amountEach;
    uint256 units;
    uint256 claimed; // units claimed so far
    bool currency; // SEND or ETH: claimed by the winner's own wallet, never relayed
}

/// @notice A Prize Draw at a glance.
struct PrizeDrawView {
    uint256 id;
    uint8 state; // DRAW_OPEN, DRAW_COMMITTED, DRAW_SETTLED or DRAW_CLOSED (0: no such draw)
    uint64 startsAt; // entries from here
    uint64 endsAt; // to here
    uint64 claimDeadline; // the owner's deadline for claims
    uint64 claimsCloseAt; // when claims really close: the deadline, or a week after the settle if that is later
    uint256 totalEntered; // tickets entered
    uint256 entrants; // Send IDs that entered
    uint256 prizeLines;
    uint256 totalUnits; // prize units (one winner each)
    uint64 commitBlock;
    uint16 rearms;
    uint64 settledAt;
    bytes32 seed;
    bool entering; // the entry window is running
    bool committable; // over, with entries, not yet committed
    bool settleable; // committed, and a block past the commit's next block
    bool reclaimable; // the owner may take back what nobody won or claimed
}

/// @notice One prize unit a Send ID won.
struct PrizeDrawWin {
    uint256 prize;
    uint256 unit;
    uint256 id;
    uint256 amount;
    bool claimed;
    bool currency;
}

struct PrizeDrawTicketsView {
    uint256 account;
    uint256 balance; // Prize Tickets it holds (not tradable)
    uint256 earnedToday; // earned by playing today (UTC), against the daily cap
    uint256 dailyCap;
    uint256 earned; // all time, by playing
    uint256 granted; // all time, from the owner
    uint256 entered; // all time, spent entering draws
}

struct PrizeDrawConfigView {
    uint256 dailyEarnCap;
    uint256 maxEarnPerCall;
    uint256 maxGrantEach;
    uint256 maxGrantBatch;
    uint256 grantDayBudget;
    uint256 grantedToday;
    uint256 maxPrizeLines;
    uint256 maxUnitsPerLine;
    uint256 maxUnits;
    uint256 minWindow;
    uint256 maxWindow;
    uint256 maxLead;
    uint256 minClaimWindow;
    uint256 maxClaimWindow;
    uint256 maxClaimBatch;
    uint256 count;
    address escrow;
}

error PrizeDrawAlreadyInitialized();
error PrizeDrawNoSuchDraw(uint256 id);
/// @notice Only the diamond itself (another module's self-call) may pay tickets for play.
error PrizeDrawOnlyDiamond(address caller);
/// @notice The earn hook refuses every call while its selector is marked relayable (by mistake: inside `rhRelay` the
///         sender is the diamond too, so a relayable hook would pay tickets on the operator's word).
error PrizeDrawHookRelayable(bytes4 selector);
error PrizeDrawZeroTickets();
error PrizeDrawNotEnoughTickets(uint256 account, uint256 balance, uint256 needed);
/// @notice Entries are taken from `startsAt` until `endsAt`.
error PrizeDrawNotEntering(uint256 id, uint64 startsAt, uint64 endsAt);
error PrizeDrawNotOver(uint256 id, uint64 endsAt);
error PrizeDrawBadState(uint256 id, uint8 state);
error PrizeDrawNothingEntered(uint256 id);
/// @notice A draw settles from the block after its commit's next block.
error PrizeDrawTooEarly(uint256 id, uint256 settleFrom);
/// @notice The draw's seed block was missed: only the game's operator (its keeper) or the owner re-arms it.
error PrizeDrawLapsed(uint256 drawId);
/// @notice Only the game's operator or the owner commits a draw's secret.
error PrizeDrawNotKeeper(address caller);
/// @notice The draw already has a committed secret, or the commitment is empty.
error PrizeDrawSecretFixed(uint256 drawId);
/// @notice No secret was committed for this draw, or this is not it.
error PrizeDrawBadSecret(uint256 drawId);
/// @notice A secret was committed for this draw: it rolls at `prizeDrawReveal`, or without the secret from `revealBy`.
error PrizeDrawNeedsSecret(uint256 drawId, uint64 revealBy);
error PrizeDrawBadPrizes();
error PrizeDrawBadWindow();
error PrizeDrawBadPrize(uint256 prize, uint256 unit);
error PrizeDrawNotWinner(uint256 prize, uint256 unit, uint256 winner);
error PrizeDrawAlreadyClaimed(uint256 prize, uint256 unit);
error PrizeDrawClaimsClosed(uint256 id, uint64 closedAt);
/// @notice A SEND or ETH prize is claimed by the winner's own wallet, never through a relay.
error PrizeDrawWalletOnly(uint256 prize);
/// @notice Prizes go to a wallet linked to the winning Send ID.
error PrizeDrawNotYourWallet(address wallet);
error PrizeDrawLengthMismatch();
error PrizeDrawBatchTooLarge(uint256 size, uint256 max);
error PrizeDrawGrantTooLarge(uint256 tickets, uint256 max);
/// @notice The owner's grants share a daily budget.
error PrizeDrawGrantBudget(uint256 asked, uint256 left);
error PrizeDrawBadConfig();
error PrizeDrawNotReclaimable(uint256 id);
error PrizeDrawNothingToSweep(uint256 id);

/// @notice Events of the Prize Draw.
interface IPrizeDrawEvents {
    event PrizeDrawCreated(uint256 indexed drawId, uint64 startsAt, uint64 endsAt, uint64 claimDeadline, uint256 lines, uint256 units);
    event PrizeDrawPrizeAdded(uint256 indexed drawId, uint256 indexed prize, uint256 indexed id, uint256 amountEach, uint256 units);
    /// @notice Tickets a module paid for play (`asked` before the per-call and daily caps).
    event PrizeDrawEarned(uint256 indexed account, uint256 tickets, uint256 asked, bytes32 indexed reason);
    event PrizeDrawGranted(uint256 indexed account, uint256 tickets, bytes32 indexed reason);
    event PrizeDrawEntered(uint256 indexed drawId, uint256 indexed account, uint256 tickets, uint256 firstTicket);
    event PrizeDrawCommitted(uint256 indexed drawId, uint64 commitBlock);
    event PrizeDrawRearmed(uint256 indexed drawId, uint64 commitBlock, uint16 rearms);
    event PrizeDrawSettled(uint256 indexed drawId, bytes32 seed, uint64 claimsCloseAt);
    /// @notice The keeper fixed draw `drawId`'s secret before its entries closed: `commitment` is its hash.
    event PrizeDrawSecretCommitted(uint256 indexed drawId, bytes32 commitment);
    /// @notice The hash of the block after the commit was kept for a draw with a secret, so its roll no longer
    ///         depends on when the secret comes.
    event PrizeDrawAnchored(uint256 indexed drawId, bytes32 anchor);
    /// @notice The secret came: the seed is keccak(secret, anchor, drawId) (`anchor` 0: the block hash lapsed unkept).
    event PrizeDrawRevealed(uint256 indexed drawId, bytes32 secret, bytes32 anchor);
    event PrizeDrawClaimed(
        uint256 indexed drawId, uint256 indexed account, address indexed to, uint256 prize, uint256 unit, uint256 id, uint256 amount
    );
    event PrizeDrawReclaimed(uint256 indexed drawId, address indexed to, uint256 units);
    event PrizeDrawEarnCapSet(uint256 perDay);
    event PrizeDrawStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibPrizeDraw
 * @notice State of the Prize Draw (`prizeDraw`, contracts/sendlings/PRIZEDRAW.md). The owner puts prizes (any ledger
 *         items) into the module's escrow as a draw with an entry window and a claim deadline. Prize Tickets are only
 *         ever earned (other modules' diamond-only `prizeDrawEarn`, capped per call and per Send ID per day, and the
 *         owner's bounded grants), counted per Send ID here and never transferable. Send IDs enter tickets in the
 *         window; after it, a commit and a settle fix the seed from a block hash nobody knew; prize unit `n` of
 *         line `p` goes to ticket `keccak(seed, draw, p, n) % totalEntered`, and its holder's Send ID claims it.
 * @dev    The escrow (`escrow()`) holds exactly `booked[id]` of every prize id the open draws still owe.
 */
library LibPrizeDraw {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.prizedraw")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xec6ec2723c703e8f6eb08d5ca781e995ef9cfaaff6de0a682d63362e7d287500;

    /// @dev Pause key, reentrancy lock and escrow of the module.
    bytes32 internal constant MODULE = "sendlings.prizeDraw";

    uint8 internal constant DRAW_OPEN = 1;
    uint8 internal constant DRAW_COMMITTED = 2;
    uint8 internal constant DRAW_SETTLED = 3;
    uint8 internal constant DRAW_CLOSED = 4;

    uint256 internal constant MAX_PRIZE_LINES = 20;
    uint256 internal constant MAX_UNITS_PER_LINE = 100;
    uint256 internal constant MAX_UNITS = 500;
    uint256 internal constant MAX_EARN_PER_CALL = 5;
    uint256 internal constant DEFAULT_DAILY_EARN = 10;
    uint256 internal constant MAX_DAILY_EARN = 50;
    uint256 internal constant MAX_GRANT_EACH = 100;
    uint256 internal constant MAX_GRANT_BATCH = 50;
    uint256 internal constant GRANT_DAY_BUDGET = 5_000;
    uint256 internal constant MIN_WINDOW = 1 hours;
    uint256 internal constant MAX_WINDOW = 90 days;
    uint256 internal constant MAX_LEAD = 90 days;
    uint256 internal constant MIN_CLAIM_WINDOW = 7 days;
    uint256 internal constant MAX_CLAIM_WINDOW = 365 days;
    uint256 internal constant MAX_CLAIM_BATCH = 50;
    /// @dev A draw with a committed secret waits this long after its entries close for the secret; after that it
    ///      settles without it (the kept block hash, or the plain roll), so a secret that never comes traps nothing.
    uint256 internal constant REVEAL_GRACE = 3 days;

    struct Prize {
        uint256 id;
        uint128 amountEach;
        uint32 units;
        uint32 claimed;
    }

    struct Entry {
        uint64 account;
        uint64 start; // first ticket number; the entry runs to the next entry's start (or the total)
    }

    struct Draw {
        uint64 startsAt;
        uint64 endsAt;
        uint64 claimDeadline;
        uint64 commitBlock;
        uint64 settledAt;
        uint64 totalEntered;
        uint32 totalUnits;
        uint32 entrants;
        uint16 rearms;
        uint8 state;
        bytes32 seed;
        Prize[] prizes;
        Entry[] entries;
        mapping(uint256 => uint256) claimedBits; // (line << 128 | unit >> 8) → bitmap of claimed units
        mapping(uint256 => uint256) entered; // Send ID → tickets entered
    }

    /// @custom:storage-location erc7201:send.sendlings.prizedraw
    struct Storage {
        bool initialized;
        uint16 dailyEarnCap;
        uint256 count;
        mapping(uint256 => Draw) draws;
        mapping(uint256 => uint256) tickets; // Send ID → Prize Tickets held
        mapping(uint256 => mapping(uint256 => uint256)) earnedOn; // Send ID → UTC day → tickets earned by play
        mapping(uint256 => uint256) grantedOn; // UTC day → tickets the owner granted
        mapping(uint256 => uint256) booked; // ledger id → what the open draws owe of it from the escrow
        mapping(uint256 => uint256) earned; // Send ID → all time, by play
        mapping(uint256 => uint256) granted; // Send ID → all time, from the owner
        mapping(uint256 => uint256) enteredAll; // Send ID → all time, entered
        // appended 2026-12 (the audit of 2026-12-08): the committed-secret roll; nothing above moved
        mapping(uint256 => bytes32) secretHash; // draw → keccak256(abi.encode(draw, secret)), fixed before entries closed (0: none)
        mapping(uint256 => bytes32) anchor; // draw → the hash of the block after its commit, kept while readable (0: not kept)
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

    function draw(uint256 id) internal view returns (Draw storage d) {
        d = s().draws[id];
        if (d.state == 0) revert PrizeDrawNoSuchDraw(id);
    }

    /// @notice What the keeper commits for draw `drawId` before its entries close: the hash of its secret, bound to the draw.
    function commitmentOf(uint256 drawId, bytes32 secret) internal pure returns (bytes32) {
        return keccak256(abi.encode(drawId, secret));
    }

    /// @notice When a draw with a committed secret may settle without it.
    function revealBy(Draw storage d) internal view returns (uint64) {
        return d.endsAt + uint64(REVEAL_GRACE);
    }

    function day(uint256 t) internal pure returns (uint256) {
        return t / 1 days;
    }

    function dailyCap() internal view returns (uint256) {
        uint256 c = s().dailyEarnCap;
        return c == 0 ? DEFAULT_DAILY_EARN : c;
    }

    /// @notice When claims close: the owner's deadline, or a week after the settle when that comes later, so a
    ///         late settle never leaves a winner without time to claim.
    function claimsCloseAt(Draw storage d) internal view returns (uint64) {
        if (d.settledAt == 0) return d.claimDeadline;
        uint64 late = d.settledAt + uint64(MIN_CLAIM_WINDOW);
        return late > d.claimDeadline ? late : d.claimDeadline;
    }

    /// @notice The ticket number that wins unit `unit` of line `prize` of draw `drawId`.
    function winningTicket(Draw storage d, uint256 drawId, uint256 prize, uint256 unit) internal view returns (uint256) {
        return LibRandom.fromSeed(d.seed, keccak256(abi.encode(drawId, prize, unit)), d.totalEntered);
    }

    /// @notice The Send ID whose entry holds ticket `ticket` (the entries are in ticket order: a binary search).
    function holderOf(Draw storage d, uint256 ticket) internal view returns (uint256) {
        Entry[] storage es = d.entries;
        uint256 lo;
        uint256 hi = es.length;
        while (hi - lo > 1) {
            uint256 mid = (lo + hi) / 2;
            if (es[mid].start <= ticket) lo = mid;
            else hi = mid;
        }
        return es[lo].account;
    }

    /// @notice The winner of unit `unit` of line `prize` (0 before the settle).
    function winnerOf(Draw storage d, uint256 drawId, uint256 prize, uint256 unit) internal view returns (uint256) {
        if (d.state != DRAW_SETTLED && d.state != DRAW_CLOSED) return 0;
        if (d.totalEntered == 0) return 0;
        return holderOf(d, winningTicket(d, drawId, prize, unit));
    }

    function isClaimed(Draw storage d, uint256 prize, uint256 unit) internal view returns (bool) {
        return d.claimedBits[(prize << 128) | (unit >> 8)] & (1 << (unit & 0xff)) != 0;
    }

    function markClaimed(Draw storage d, uint256 prize, uint256 unit) internal {
        d.claimedBits[(prize << 128) | (unit >> 8)] |= 1 << (unit & 0xff);
    }

    /// @notice Adds `n` tickets to a Send ID's count.
    function credit(uint256 account, uint256 n) internal {
        s().tickets[account] += n;
    }
}
