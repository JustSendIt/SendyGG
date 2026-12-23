// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts, RH_MAX_WALLETS} from "../../sendrh/libraries/LibRhAccounts.sol";

/// @notice How a season's item curve and weekly drops are tuned (seasonSetRules). The curve is counted in
///         days of daily-active play: `xpNeeded(week, idx) = dayXp × (firstDays100 + weekDays100·(week−1)
///         + weekSqDays100·(week−1)² + idxDays100·idx) / 100`. Re-tuning to a new XP rate is one number,
///         `dayXp`; the shape stays.
struct SeasonRules {
    uint8 itemsPerWeek; // 1..10 items open each week: idx 0 head, 1 face, 2 back, 3 trail; 4–9 wardrobe pieces (LibSeasonWardrobe)
    uint32 dayXp; // season XP a daily-active player earns in a day: the curve's unit
    uint32 firstDays100; // week 1's first item, in hundredths of a day
    uint32 weekDays100; // + this for each week after the first
    uint32 weekSqDays100; // + this × (week − 1)²: the curve rises faster late in the season
    uint32 idxDays100; // + this for each item after the first within a week
}

/// @notice A challenge: claiming it reads a view of the diamond by staticcall and pays `xp` season XP once
///         per account per season when the word read is at least `min`.
/// @dev    `mode` bits: SEASON_ARG_ACCOUNT passes the claimer's Send ID (else the claiming wallet);
///         SEASON_ARG_EXTRA appends `arg` as a second argument; SEASON_READ_DEREF follows the first word of
///         the result as an offset (a view that returns a dynamic array or a struct with a dynamic field)
///         before counting `word` words in. On a dynamic array, word 0 is its length and word k its element
///         k − 1. Anything that reverts, returns too little or writes state reads as "not met".
struct SeasonChallenge {
    bytes4 selector;
    uint8 mode;
    uint8 word; // which 32-byte word of the result to compare (after the offset, with SEASON_READ_DEREF)
    uint8 week; // the week of the season it opens in (1..13)
    uint32 xp; // season XP it pays
    uint256 arg; // the second argument, with SEASON_ARG_EXTRA
    uint256 min; // the word must be at least this
}

/// @notice A season's pot of SEND (seasonFundPot), split among its top 25 after it ends.
struct SeasonPotState {
    uint256 funded;
    uint256 claimed;
    bool swept;
}

/// @notice An account's season board: its top 25 by season XP, kept sorted on every credit.
/// @dev    A place holds `xp << 128 | (2^64 − 1 − reachedAt) << 64 | (2^64 − 1 − account)`, so the larger
///         key ranks higher: more XP first, then whoever reached that XP first, then the older Send ID.
struct SeasonBoard {
    uint256 len;
    mapping(uint256 => uint256) at; // place (0-based) => key
    mapping(uint256 => uint256) pos; // account => place + 1 (0 = not on the board)
}

/// @notice One account's equipped items, by slot (0 = none), and the tier of the crown on its head.
struct SeasonLoadout {
    uint256 head;
    uint256 face;
    uint256 back;
    uint256 trail;
    uint8 crown; // the tier of the crown in `head` (also its id: idx 256 − tier): 0 none, 1 gold, 2 silver, 3 bronze, 4 laurel
}

// The calendar: a season is 90 days of 13 weeks (week 13 is days 85 to 90).
uint256 constant SEASON_LENGTH = 90 days;
uint256 constant SEASON_WEEKS = 13;
// Items stay claimable this long after their season ends.
uint256 constant SEASON_CLAIM_GRACE = 14 days;
// The pot's claims stay open this long after the season ends; then what is left may be swept to the treasury.
uint256 constant SEASON_POT_WINDOW = 60 days;
// The board and the crowns and the pot go to the top 25 players.
uint256 constant SEASON_BOARD_SIZE = 25;
// A crown is one of week 13's four top indexes, by tier: 255 gold (#1), 254 silver (#2-3), 253 bronze
// (#4-10), 252 laurel (#11-25). A higher idx is the better crown; all four go on the head.
uint256 constant SEASON_CROWN_IDX = 255;
uint256 constant SEASON_CROWN_MIN_IDX = 252;
// A challenge list holds at most this many.
uint256 constant SEASON_MAX_CHALLENGES = 32;
// seasonLoadouts answers at most this many accounts in one call.
uint256 constant SEASON_MAX_LOADOUTS = 256;
// Where an account's items count as held (equip, loadouts, seasonOwns): its linked wallets (at most
// RH_MAX_WALLETS, five) and its vault, so a holding check reads at most six ledger balances.
uint256 constant SEASON_HOLDERS_MAX = RH_MAX_WALLETS + 1;
// The last season number the calendar answers for (some 1.06 billion years of seasons).
uint256 constant SEASON_MAX = 1 << 32;

// Challenge argument modes (bits).
uint8 constant SEASON_ARG_ACCOUNT = 1;
uint8 constant SEASON_ARG_EXTRA = 2;
uint8 constant SEASON_READ_DEREF = 4;

// Rarity by week: 1-3 common, 4-6 uncommon, 7-9 rare, 10-12 epic, 13 legendary.
uint8 constant SEASON_COMMON = 1;
uint8 constant SEASON_LEGENDARY = 5;

// Crown tiers by final rank.
uint8 constant SEASON_CROWN_GOLD = 1; // #1
uint8 constant SEASON_CROWN_SILVER = 2; // #2-3
uint8 constant SEASON_CROWN_BRONZE = 3; // #4-10
uint8 constant SEASON_CROWN_LAUREL = 4; // #11-25

/// @dev RhPointsFacet's house mark in RhAccount.flags (RH_FLAG_HOUSE there; a test holds the two equal).
uint32 constant SEASON_FLAG_HOUSE = 16;

error SeasonsAlreadyInitialized();
/// @notice Only the diamond itself may credit season XP (LibRhPoints.award's self-call).
error SeasonOnlyDiamond(address caller);
/// @notice No item has that id (season ≥ 1, week 1..13, idx below the season's items per week, or a crown).
error SeasonBadItem(uint256 itemId);
/// @notice The item's week opens at `releasedAt`.
error SeasonItemNotReleased(uint256 itemId, uint256 releasedAt);
/// @notice Claims of that season's items closed 14 days after it ended.
error SeasonClaimsClosed(uint256 season, uint256 closedAt);
error SeasonNotEnoughXp(uint256 itemId, uint256 xp, uint256 needed);
error SeasonAlreadyOwned(uint256 itemId);
/// @notice Crowns are claimed with seasonClaimCrown, not seasonClaimItem.
error SeasonCrownItem(uint256 itemId);
/// @notice A challenge counts only in the season running now.
error SeasonNotCurrent(uint256 season, uint256 current);
error SeasonNoSuchChallenge(uint256 season, uint256 challengeId);
/// @notice The challenge opens in a later week of the season, at `opensAt`.
error SeasonChallengeNotOpen(uint256 challengeId, uint256 opensAt);
error SeasonChallengeAlreadyDone(uint256 season, uint256 challengeId);
/// @notice The view did not answer (`answered` false: it reverted, returned too little or tried to write),
///         or answered `value` below `min`.
error SeasonChallengeNotMet(uint256 challengeId, bool answered, uint256 value, uint256 min);
/// @notice Slots run 0 head, 1 face, 2 back, 3 trail.
error SeasonBadSlot(uint8 slot);
/// @notice That item goes in another slot.
error SeasonWrongSlot(uint256 itemId, uint8 slot);
/// @notice The account holds none of that item: not in its vault, not in any wallet linked to it.
error SeasonNotOwned(uint256 itemId);
/// @notice Items leave a vault only for a wallet linked to the vault's account.
error SeasonNotYourWallet(address wallet);
/// @notice The season ends at `endsAt`: crowns and the pot wait for it.
error SeasonNotOver(uint256 season, uint256 endsAt);
/// @notice The account did not finish in the season's top 25.
error SeasonNotRanked(uint256 season, uint256 account);
error SeasonCrownAlreadyClaimed(uint256 season);
error SeasonPotAlreadyClaimed(uint256 season);
/// @notice The pot's claims closed 60 days after the season ended.
error SeasonPotClosed(uint256 season, uint256 closedAt);
/// @notice The pot is swept to the treasury only from `at` on.
error SeasonPotSweepTooSoon(uint256 season, uint256 at);
error SeasonPotAlreadySwept(uint256 season);
error SeasonNothingToSweep(uint256 season);
/// @notice A pot is funded only before its season ends.
error SeasonPotFundClosed(uint256 season, uint256 endedAt);
error SeasonZeroAmount();
/// @notice Season 1 has started: the calendar is fixed for good.
error SeasonGenesisLocked(uint256 genesis);
/// @notice A new genesis cannot be in the past.
error SeasonGenesisInPast(uint256 genesis, uint256 now_);
error SeasonBadRules();
/// @notice Rules apply from a season that has not ended, and never before the latest scheduled change.
error SeasonRulesTooEarly(uint256 fromSeason, uint256 earliest);
error SeasonBadChallenge(uint256 index);
error SeasonTooManyChallenges(uint256 count);
/// @notice That season has ended: its challenges are fixed.
error SeasonEnded(uint256 season);
error SeasonTooMany(uint256 count);
/// @notice Seasons are numbered 1 to 2^32.
error SeasonOutOfRange(uint256 season);

interface ISeasonEvents {
    event SeasonGenesisSet(uint256 oldGenesis, uint256 genesis);
    event SeasonRulesSet(uint256 indexed fromSeason, SeasonRules rules);
    /// @notice A season's own challenges were set (season 0: the standing set).
    event SeasonChallengesSet(uint256 indexed season, uint256 count);
    event SeasonXpCredited(uint256 indexed season, uint256 indexed account, uint256 amount, uint256 total);
    event SeasonItemClaimed(uint256 indexed account, uint256 indexed itemId, uint256 indexed season, uint256 level, uint8 rarity);
    /// @notice The ledger token a claim minted went to `to`: the claiming wallet, the account's first linked
    ///         wallet (a relayed claim) or its vault (an account with no wallet).
    event SeasonItemDelivered(uint256 indexed account, uint256 indexed itemId, address indexed to);
    event SeasonItemWithdrawn(uint256 indexed account, uint256 indexed itemId, address indexed wallet, uint256 amount);
    event SeasonChallengeClaimed(uint256 indexed season, uint256 indexed challengeId, uint256 indexed account, uint256 xp, uint256 value);
    event SeasonEquipped(uint256 indexed account, uint8 indexed slot, uint256 itemId);
    event SeasonCrownClaimed(uint256 indexed season, uint256 indexed account, uint256 rank, uint8 tier, uint256 level);
    event SeasonPotFunded(uint256 indexed season, address indexed from, uint256 amount, uint256 total);
    event SeasonPotClaimed(uint256 indexed season, uint256 indexed account, address indexed wallet, uint256 rank, uint256 amount);
    event SeasonPotSwept(uint256 indexed season, address indexed treasury, uint256 amount);
}

/**
 * @title LibSeasons
 * @notice Sendy's Universe seasons: 90-day seasons that roll forever from a
 *         genesis, season XP per account (every Send Power award, plus
 *         challenges read from any module's views), 13 weeks of items whose
 *         claims rise along a curve, a top-25 board kept on every credit,
 *         crowns by final rank, and a SEND pot the top 25 share. Only players
 *         win: the game's own Send IDs (the owner's house mark) hold no place.
 * @dev    An item id is `season << 16 | week << 8 | idx`; a crown is idx 252 to
 *         255 of week 13, one id per tier (255 gold, 254 silver, 253 bronze, 252
 *         laurel). Each claim mints one ERC-6909 ledger token of kind
 *         KIND_SEASON (`ledgerId(id)`), semi-fungible, which moves with the
 *         ledger's own transfer like any item and sells at the Bazaar. The
 *         module keeps the claim record (`owned`: one claim per account per
 *         item, for good) apart from who holds the token: equipping and the
 *         loadouts go by holdings, in the account's linked wallets or its vault
 *         (`vaultOf`), a keyless ledger account for an account with no wallet.
 */
library LibSeasons {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.seasons")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0x177413dbc4954d3099a847a11cb375578598bec8737836d13fff1663208a6700;

    /// @dev Pause key, reentrancy lock and escrow name.
    bytes32 internal constant MODULE = "season";

    uint256 private constant MASK64 = (1 << 64) - 1;
    uint256 private constant MAX_XP = (1 << 128) - 1;
    // An account's season bitmap keeps its crown at bit idx − 192 (laurel 60 to gold 63).
    uint256 private constant CROWN_SHIFT = 192;
    // ... and its wardrobe pieces (idx 4–9) from bit 64 (week 13's last at 141).
    uint256 private constant PIECE_SHIFT = 64;

    /// @custom:storage-location erc7201:send.seasons
    struct Storage {
        bool initialized;
        uint64 genesis; // season 1 starts here
        uint256[] ruleStarts; // the seasons each rules change applies from, ascending (the first is 1)
        mapping(uint256 => SeasonRules) rulesFrom; // fromSeason => rules
        mapping(uint256 => mapping(uint256 => uint256)) xp; // season => account => season XP
        mapping(uint256 => SeasonBoard) boards; // season => its top 25
        SeasonChallenge[] standing; // the challenges of every season without its own
        mapping(uint256 => SeasonChallenge[]) challenges; // season => its own challenges
        mapping(uint256 => bool) hasOwn; // season => its own list is set (non-empty)
        mapping(uint256 => mapping(bytes32 => mapping(uint256 => bool))) done; // season => challenge key => account => paid
        mapping(uint256 => mapping(uint256 => uint256)) owned; // account => season => claimed: bit (week−1)·4 + idx, a crown at idx − 192
        mapping(uint256 => mapping(uint256 => uint256)) crownRank; // season => account => the rank its crown was claimed at
        mapping(uint256 => SeasonLoadout) loadouts; // account => equipped
        mapping(uint256 => SeasonPotState) pots; // season => its pot
        mapping(uint256 => mapping(uint256 => bool)) potClaimed; // season => account => claimed its share
        mapping(uint256 => bool) boardFinal; // season => its places are settled for good (its first crown or pot claim)
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    /// @notice The keyless ledger account the pots sit in.
    function escrow() internal pure returns (address) {
        return LibLedger.escrow(MODULE);
    }

    // ------------------------------------------------------------------
    // the calendar
    // ------------------------------------------------------------------

    /// @notice The season running at `t` (0 before genesis).
    function seasonAt(uint256 t) internal view returns (uint256) {
        uint256 g = s().genesis;
        if (t < g) return 0;
        return (t - g) / SEASON_LENGTH + 1;
    }

    function current() internal view returns (uint256) {
        return seasonAt(block.timestamp);
    }

    function startOf(uint256 season) internal view returns (uint256) {
        if (season == 0 || season > SEASON_MAX) revert SeasonOutOfRange(season);
        return uint256(s().genesis) + (season - 1) * SEASON_LENGTH;
    }

    function endOf(uint256 season) internal view returns (uint256) {
        return startOf(season) + SEASON_LENGTH;
    }

    /// @notice The week (1..13) of `season` at `t`; 0 before it starts, 13 from its last week on.
    function weekAt(uint256 season, uint256 t) internal view returns (uint256) {
        uint256 start = startOf(season);
        if (t < start) return 0;
        uint256 w = (t - start) / 7 days + 1;
        return w > SEASON_WEEKS ? SEASON_WEEKS : w;
    }

    /// @notice When week `week` of `season` opens.
    function weekStart(uint256 season, uint256 week) internal view returns (uint256) {
        return startOf(season) + (week - 1) * 7 days;
    }

    // ------------------------------------------------------------------
    // rules
    // ------------------------------------------------------------------

    /// @notice The rules `season` plays by: the latest change scheduled from that season or before it.
    function rulesFor(uint256 season) internal view returns (SeasonRules memory r, uint256 from) {
        Storage storage st = s();
        uint256 i = st.ruleStarts.length;
        while (i > 0) {
            from = st.ruleStarts[--i];
            if (from <= season) return (st.rulesFrom[from], from);
        }
        from = st.ruleStarts.length == 0 ? 0 : st.ruleStarts[0];
        return (st.rulesFrom[from], from);
    }

    function validRules(SeasonRules memory r) internal pure returns (bool) {
        return r.itemsPerWeek >= 1 && r.itemsPerWeek <= 10 && r.dayXp != 0;
    }

    /// @notice Season XP an item of week `week`, index `idx` needs under `r`.
    function xpNeeded(SeasonRules memory r, uint256 week, uint256 idx) internal pure returns (uint256) {
        uint256 w = week - 1;
        uint256 days100 = uint256(r.firstDays100) + uint256(r.weekDays100) * w + uint256(r.weekSqDays100) * w * w + uint256(r.idxDays100) * idx;
        return (uint256(r.dayXp) * days100) / 100;
    }

    /// @notice Schedules `r` from season `fromSeason` on (overwriting a change already scheduled for it).
    function setRules(uint256 fromSeason, SeasonRules memory r) internal {
        if (!validRules(r)) revert SeasonBadRules();
        Storage storage st = s();
        uint256 n = st.ruleStarts.length;
        uint256 last = n == 0 ? 0 : st.ruleStarts[n - 1];
        if (fromSeason == 0 || fromSeason < last) revert SeasonRulesTooEarly(fromSeason, last);
        if (fromSeason != last) st.ruleStarts.push(fromSeason);
        st.rulesFrom[fromSeason] = r;
        emit ISeasonEvents.SeasonRulesSet(fromSeason, r);
    }

    // ------------------------------------------------------------------
    // items
    // ------------------------------------------------------------------

    function itemId(uint256 season, uint256 week, uint256 idx) internal pure returns (uint256) {
        return (season << 16) | (week << 8) | idx;
    }

    /// @notice The crown of `season` for `tier` (1 gold .. 4 laurel): idx 256 − tier of week 13.
    function crownId(uint256 season, uint8 tier) internal pure returns (uint256) {
        return itemId(season, SEASON_WEEKS, 256 - uint256(tier));
    }

    /// @notice A crown's tier from its idx (255 gold = 1 .. 252 laurel = 4).
    function crownTierOf(uint256 idx) internal pure returns (uint8) {
        return uint8(256 - idx);
    }

    /// @notice Splits an item id, or reverts SeasonBadItem when it cannot be one (the idx is checked
    ///         against the season's rules by `itemOf`).
    function split(uint256 id) internal pure returns (uint256 season, uint256 week, uint256 idx) {
        season = id >> 16;
        week = (id >> 8) & 0xff;
        idx = id & 0xff;
        if (season == 0 || season > SEASON_MAX || week == 0 || week > SEASON_WEEKS) revert SeasonBadItem(id);
        if (idx >= SEASON_CROWN_MIN_IDX && week != SEASON_WEEKS) revert SeasonBadItem(id);
    }

    /// @notice Can `id` be an item at all (season 1 to 2^32, week 1 to 13, idx 0 to 3 or a crown)? The season's
    ///         own items per week are not checked: an id past them was never minted, so nobody holds one.
    function isItem(uint256 id) internal pure returns (bool) {
        uint256 season = id >> 16;
        uint256 week = (id >> 8) & 0xff;
        uint256 idx = id & 0xff;
        if (season == 0 || season > SEASON_MAX || week == 0 || week > SEASON_WEEKS) return false;
        return idx < 4 || (idx >= SEASON_CROWN_MIN_IDX && week == SEASON_WEEKS);
    }

    function isCrown(uint256 id) internal pure returns (bool) {
        return id >> 16 != 0 && ((id >> 8) & 0xff) == SEASON_WEEKS && (id & 0xff) >= SEASON_CROWN_MIN_IDX;
    }

    function rarityOf(uint256 week) internal pure returns (uint8) {
        uint256 r = (week - 1) / 3 + 1;
        return uint8(r > SEASON_LEGENDARY ? SEASON_LEGENDARY : r);
    }

    /// @notice An account's bit for an item of `week`, `idx` in its season bitmap: Season Hall's own items at
    ///         (week−1)·4 + idx, its wardrobe pieces (idx 4–9) from bit 64 at (week−1)·6 + idx − 4, a crown at
    ///         idx − 192.
    function bitOf(uint256 week, uint256 idx) internal pure returns (uint256) {
        if (idx >= SEASON_CROWN_MIN_IDX) return 1 << (idx - CROWN_SHIFT);
        return idx < 4 ? 1 << ((week - 1) * 4 + idx) : 1 << (PIECE_SHIFT + (week - 1) * 6 + idx - 4);
    }

    /// @notice Did `account` claim item `id` (or its crown)? One claim per account per item, for good, wherever
    ///         the token is now.
    function claimed(uint256 account, uint256 id) internal view returns (bool) {
        uint256 season = id >> 16;
        uint256 week = (id >> 8) & 0xff;
        uint256 idx = id & 0xff;
        if (season == 0 || week == 0 || week > SEASON_WEEKS) return false;
        if (idx >= SEASON_CROWN_MIN_IDX) return week == SEASON_WEEKS && s().owned[account][season] & bitOf(week, idx) != 0;
        if (idx >= 10) return false;
        return s().owned[account][season] & bitOf(week, idx) != 0;
    }

    /// @notice The item ids an account claimed from `season`: Season Hall's own in order, its wardrobe pieces, the
    ///         crown last.
    function itemsOf(uint256 account, uint256 season) internal view returns (uint256[] memory ids) {
        uint256 bits = s().owned[account][season];
        uint256 n;
        for (uint256 b = bits; b != 0; b &= b - 1) ++n;
        ids = new uint256[](n);
        uint256 k;
        for (uint256 i; i < SEASON_WEEKS * 4; ++i) {
            if (bits & (1 << i) != 0) ids[k++] = itemId(season, i / 4 + 1, i % 4);
        }
        for (uint256 i; i < SEASON_WEEKS * 6; ++i) {
            if (bits & (1 << (PIECE_SHIFT + i)) != 0) ids[k++] = itemId(season, i / 6 + 1, 4 + (i % 6));
        }
        for (uint256 idx = SEASON_CROWN_MIN_IDX; idx <= SEASON_CROWN_IDX; ++idx) {
            if (bits & (1 << (idx - CROWN_SHIFT)) != 0) ids[k++] = itemId(season, SEASON_WEEKS, idx);
        }
    }

    function give(uint256 account, uint256 season, uint256 bit) internal {
        s().owned[account][season] |= bit;
    }

    // ------------------------------------------------------------------
    // the ledger tokens and where they are held
    // ------------------------------------------------------------------

    /// @notice The ledger id of item `id`: kind KIND_SEASON, sub-id the item id.
    function ledgerId(uint256 id) internal pure returns (uint256) {
        return LibLedger.makeId(LibLedger.KIND_SEASON, id);
    }

    /// @notice The keyless ledger account that keeps `account`'s items when it has no wallet to take them
    ///         (as LibLedger.escrow, from the account id). Only the account's actor moves them out, to one of its
    ///         own linked wallets (seasonWithdrawItem).
    function vaultOf(uint256 account) internal pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encode("send.season.vault", account)))));
    }

    /// @notice Where a claim by `account` lands: the calling wallet (which `actor()` already found linked to the
    ///         account), else (a relayed claim) the account's first linked wallet, else its vault.
    function deliveryOf(uint256 account) internal view returns (address) {
        if (msg.sender != address(this)) return msg.sender;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        return ws.length != 0 ? ws[0] : vaultOf(account);
    }

    /// @notice Mints one of item `id` for `account` where `deliveryOf` says. The first claim of an id ever names
    ///         it in the ledger (the way every module names its ids): "Season 1 Week 3 Head", "Season 1 Gold Crown".
    function mintItem(uint256 account, uint256 id) internal returns (address to) {
        uint256 lid = ledgerId(id);
        if (!LibLedger.s().meta[lid].set) LibLedger.setMeta(lid, itemName(id), "SEASON", 0);
        to = deliveryOf(account);
        LibLedger.mint(to, lid, 1);
        emit ISeasonEvents.SeasonItemDelivered(account, id, to);
    }

    function itemName(uint256 id) internal pure returns (string memory) {
        uint256 week = (id >> 8) & 0xff;
        uint256 idx = id & 0xff;
        string memory season = string.concat("Season ", _dec(id >> 16));
        if (idx >= SEASON_CROWN_MIN_IDX) {
            uint8 tier = crownTierOf(idx);
            return string.concat(season, tier == SEASON_CROWN_GOLD ? " Gold" : tier == SEASON_CROWN_SILVER ? " Silver" : tier == SEASON_CROWN_BRONZE ? " Bronze" : " Laurel", " Crown");
        }
        return string.concat(season, " Week ", _dec(week), idx == 0 ? " Head" : idx == 1 ? " Face" : idx == 2 ? " Back" : " Trail");
    }

    function _dec(uint256 v) private pure returns (string memory) {
        if (v == 0) return "0";
        uint256 digits;
        for (uint256 x = v; x != 0; x /= 10) ++digits;
        bytes memory b = new bytes(digits);
        for (; v != 0; v /= 10) b[--digits] = bytes1(uint8(48 + (v % 10)));
        return string(b);
    }

    /// @notice Does `account` hold at least one of item `id`, in a wallet linked to it or in its vault? Reads at
    ///         most SEASON_HOLDERS_MAX (6) balances: the linked wallets (at most five), then the vault.
    function holds(uint256 account, uint256 id) internal view returns (bool) {
        if (!isItem(id)) return false;
        uint256 lid = ledgerId(id);
        LibLedger.Storage storage ls = LibLedger.s();
        address[] storage ws = LibRhAccounts.walletsOf(account);
        for (uint256 i; i < ws.length; ++i) {
            if (ls.balanceOf[ws[i]][lid] != 0) return true;
        }
        return ls.balanceOf[vaultOf(account)][lid] != 0;
    }

    /// @notice `ids` (a loadout's head, face, back and trail) with every item `account` no longer holds taken
    ///         off, so a sold item leaves its old owner's look. The account's wallets are read once for all four.
    function shown(uint256 account, uint256[4] memory ids) internal view returns (uint256[4] memory) {
        if (ids[0] | ids[1] | ids[2] | ids[3] == 0) return ids;
        address[] storage ws = LibRhAccounts.walletsOf(account);
        uint256 n = ws.length;
        address vault;
        LibLedger.Storage storage ls = LibLedger.s();
        for (uint256 k; k < 4; ++k) {
            uint256 id = ids[k];
            if (id == 0) continue;
            bool held;
            if (isItem(id)) {
                uint256 lid = ledgerId(id);
                for (uint256 i; i < n && !held; ++i) held = ls.balanceOf[ws[i]][lid] != 0;
                if (!held) {
                    if (vault == address(0)) vault = vaultOf(account);
                    held = ls.balanceOf[vault][lid] != 0;
                }
            }
            if (!held) ids[k] = 0;
        }
        return ids;
    }

    // ------------------------------------------------------------------
    // crowns and the pot
    // ------------------------------------------------------------------

    function crownTier(uint256 rank) internal pure returns (uint8) {
        if (rank == 0 || rank > SEASON_BOARD_SIZE) return 0;
        if (rank == 1) return SEASON_CROWN_GOLD;
        if (rank <= 3) return SEASON_CROWN_SILVER;
        if (rank <= 10) return SEASON_CROWN_BRONZE;
        return SEASON_CROWN_LAUREL;
    }

    /// @notice A crown's level by tier: gold 150, silver 145, bronze 140, laurel 135 (week 13's items are 130-133).
    function crownLevel(uint8 tier) internal pure returns (uint256) {
        return tier == 0 ? 0 : 155 - 5 * uint256(tier);
    }

    /// @notice A rank's share of the pot in basis points: 20%, 13%, 10%, 7%, 6%, 5%, 4.5%, 4%, 3.5%, 3%,
    ///         then 1.6% each for #11 to #25 (10,000 in all).
    function potWeight(uint256 rank) internal pure returns (uint256) {
        if (rank == 0 || rank > SEASON_BOARD_SIZE) return 0;
        if (rank > 10) return 160;
        if (rank <= 3) return rank == 1 ? 2000 : rank == 2 ? 1300 : 1000;
        if (rank <= 6) return 1100 - 100 * rank; // 700, 600, 500
        return 800 - 50 * rank; // 450, 400, 350, 300
    }

    // ------------------------------------------------------------------
    // season XP and the board
    // ------------------------------------------------------------------

    /// @notice Is `account` one of the game's own (a house Send ID: the owner's `rhSetHouse`, RhPointsFacet)? Nobody
    ///         plays those, so only real players win a season: a house Send ID earns season XP but holds no place.
    function isHouse(uint256 account) internal view returns (bool) {
        return LibRhAccounts.s().accounts[account].flags & SEASON_FLAG_HOUSE != 0;
    }

    /// @notice Adds `amount` season XP to `account` in `season` and moves it on that season's board (a house Send ID
    ///         leaves the board instead).
    function credit(uint256 season, uint256 account, uint256 amount) internal returns (uint256 total) {
        Storage storage st = s();
        total = st.xp[season][account] + amount;
        st.xp[season][account] = total;
        if (isHouse(account)) unplace(st.boards[season], account);
        else place(st.boards[season], account, total);
        emit ISeasonEvents.SeasonXpCredited(season, account, amount, total);
    }

    function boardKey(uint256 account, uint256 xp, uint256 at) internal pure returns (uint256) {
        if (xp > MAX_XP) xp = MAX_XP;
        return (xp << 128) | ((MASK64 - (at & MASK64)) << 64) | (MASK64 - (account & MASK64));
    }

    function keyAccount(uint256 key) internal pure returns (uint256) {
        return MASK64 - (key & MASK64);
    }

    function keyXp(uint256 key) internal pure returns (uint256) {
        return key >> 128;
    }

    /// @notice Moves `account` up the board to its place for `xp` (season XP only grows, so it only climbs):
    ///         it joins when it beats the last of 25, evicting that one.
    function place(SeasonBoard storage b, uint256 account, uint256 xp) internal {
        if (account == 0 || account > MASK64 || xp == 0) return;
        uint256 key = boardKey(account, xp, block.timestamp);
        uint256 p = b.pos[account];
        if (p == 0) {
            uint256 len = b.len;
            if (len < SEASON_BOARD_SIZE) {
                p = ++len;
                b.len = len;
            } else {
                uint256 lastKey = b.at[SEASON_BOARD_SIZE - 1];
                if (key <= lastKey) return;
                b.pos[keyAccount(lastKey)] = 0;
                p = SEASON_BOARD_SIZE;
            }
        }
        while (p > 1) {
            uint256 above = b.at[p - 2];
            if (above >= key) break;
            b.at[p - 1] = above;
            b.pos[keyAccount(above)] = p;
            --p;
        }
        b.at[p - 1] = key;
        b.pos[account] = p;
    }

    /// @notice Takes `account` off board `b` (if it is on it): the places below move up one.
    function unplace(SeasonBoard storage b, uint256 account) internal {
        uint256 p = b.pos[account];
        if (p == 0) return;
        uint256 len = b.len;
        for (uint256 i = p; i < len; ++i) {
            uint256 key = b.at[i];
            b.at[i - 1] = key;
            b.pos[keyAccount(key)] = i;
        }
        delete b.at[len - 1];
        b.pos[account] = 0;
        b.len = len - 1;
    }

    /// @notice Takes every house Send ID off board `b` (one marked since its last season XP): the players below move up.
    /// @return gone how many left
    function clearHouse(SeasonBoard storage b) internal returns (uint256 gone) {
        for (uint256 i = b.len; i > 0; --i) {
            uint256 account = keyAccount(b.at[i - 1]);
            if (!isHouse(account)) continue;
            unplace(b, account);
            ++gone;
        }
    }

    /// @notice Puts `account` on `season`'s board by the season XP it has, when it is off it and belongs there (a
    ///         place a house Send ID held is free). One already on it keeps its place and when it reached it.
    /// @return placed whether it joined
    function rejoin(uint256 season, uint256 account) internal returns (bool placed) {
        Storage storage st = s();
        SeasonBoard storage b = st.boards[season];
        if (b.pos[account] != 0 || isHouse(account)) return false;
        place(b, account, st.xp[season][account]);
        return b.pos[account] != 0;
    }

    /// @notice Settles an ended season's places for good, once, at its first crown or pot claim: house Send IDs leave
    ///         and the players below move up. A mark set or cleared later moves nobody, so no place is paid twice.
    function finish(uint256 season) internal {
        Storage storage st = s();
        if (st.boardFinal[season]) return;
        st.boardFinal[season] = true;
        clearHouse(st.boards[season]);
    }

    /// @notice The account's place among the players on `season`'s board (1-based; 0 = not on it, or a house Send ID).
    function rankOf(uint256 season, uint256 account) internal view returns (uint256 rank) {
        Storage storage st = s();
        SeasonBoard storage b = st.boards[season];
        rank = b.pos[account];
        if (rank == 0 || isHouse(account)) return 0;
        if (st.boardFinal[season]) return rank;
        for (uint256 i = rank - 1; i > 0; --i) {
            if (isHouse(keyAccount(b.at[i - 1]))) --rank;
        }
    }

    // ------------------------------------------------------------------
    // challenges
    // ------------------------------------------------------------------

    /// @notice The challenges `season` plays: its own when set, else the standing set.
    function challengesOf(uint256 season) internal view returns (SeasonChallenge[] storage list, bool own) {
        Storage storage st = s();
        own = st.hasOwn[season];
        list = own ? st.challenges[season] : st.standing;
    }

    /// @notice A challenge's identity for its done flags: the hash of all its fields, so replacing a list keeps
    ///         the claims of challenges that stay the same and a changed challenge counts as a new one.
    function challengeKey(SeasonChallenge memory c) internal pure returns (bytes32) {
        return keccak256(abi.encode(c));
    }

    function validChallenge(SeasonChallenge memory c) internal view returns (bool) {
        if (c.selector == bytes4(0) || c.mode > 7 || c.week == 0 || c.week > SEASON_WEEKS || c.xp == 0) return false;
        return LibDiamond.diamondStorage().selectorToFacetAndPosition[c.selector].facetAddress != address(0);
    }

    function setList(SeasonChallenge[] storage list, SeasonChallenge[] calldata next) internal {
        if (next.length > SEASON_MAX_CHALLENGES) revert SeasonTooManyChallenges(next.length);
        while (list.length > 0) list.pop();
        for (uint256 i; i < next.length; ++i) {
            if (!validChallenge(next[i])) revert SeasonBadChallenge(i);
            list.push(next[i]);
        }
    }

    /// @notice Reads a challenge's view for `account` / `wallet` by staticcall on the diamond, with all the gas
    ///         there is. A revert, too little data, an offset past the end, or a write (which a staticcall
    ///         refuses) all read as unanswered.
    function read(SeasonChallenge memory c, uint256 account, address wallet) internal view returns (bool answered, uint256 value) {
        uint256 who = c.mode & SEASON_ARG_ACCOUNT != 0 ? account : uint256(uint160(wallet));
        bytes memory data = c.mode & SEASON_ARG_EXTRA != 0 ? abi.encodeWithSelector(c.selector, who, c.arg) : abi.encodeWithSelector(c.selector, who);
        bool deref = c.mode & SEASON_READ_DEREF != 0;
        uint256 word = c.word;
        assembly ("memory-safe") {
            if staticcall(gas(), address(), add(data, 32), mload(data), 0, 0) {
                let size := returndatasize()
                let base := 0
                let fine := 1
                let m := mload(0x40)
                if deref {
                    switch lt(size, 32)
                    case 1 { fine := 0 }
                    default {
                        returndatacopy(m, 0, 32)
                        base := mload(m)
                        // an offset past the end never wraps around: it is unanswered
                        if gt(base, size) { fine := 0 }
                    }
                }
                if fine {
                    let at := add(base, mul(word, 32))
                    if iszero(gt(add(at, 32), size)) {
                        returndatacopy(m, at, 32)
                        value := mload(m)
                        answered := 1
                    }
                }
            }
        }
    }
}
