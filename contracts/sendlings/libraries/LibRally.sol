// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibLedger} from "../../ledger/LibLedger.sol";
import {LibRhAccounts} from "../../sendrh/libraries/LibRhAccounts.sol";
import {SeasonInfoView} from "../../seasons/SeasonsViewFacet.sol";

/// @notice Season Hall's calendar, read by self-call (Season Hall is part of every world).
interface IRallySeasonCalendar {
    function seasonNow() external view returns (uint256 season, uint256 week, uint256 start, uint256 end);
    function seasonInfo(uint256 season) external view returns (SeasonInfoView memory);
}

/// @notice One place on a Rarity Rally board.
struct RallyPlace {
    uint256 rank; // 1-based
    uint256 sendlingId;
    uint256 score;
    uint256 at; // when it reached that score (ties go to whoever got there first, then the lower Sendling id)
}

/// @notice A season's Rarity Rally at a glance.
struct RallySeasonView {
    uint256 season;
    uint256 start;
    uint256 end;
    bool started;
    bool ended;
    uint256 funded; // SEND in its pot
    uint256 claimed; // SEND paid out as Fuel
    bool swept;
    uint256 claimClosesAt; // 60 days after the end: what is left goes to the treasury from then
    uint256[3] boardSize; // places taken on the Shine, Friendship and XP boards
    uint256 unclaimed;
}

/// @notice One Sendling in one season: its best on each board, its rank, its share as funded now, and whether paid.
struct RallyStandingView {
    uint256 season;
    uint256 sendlingId;
    uint256[3] best;
    uint256[3] rank; // 0 = not on the board
    uint256[3] share;
    bool[3] claimed;
}

struct RallyConfigView {
    uint256[3] boardBps; // the pot's split: Shine, Friendship, XP
    uint256[25] rankBps; // each board's share by rank
    uint256 boardSize;
    uint256 claimWindow;
    uint256 holdTime; // a Sendling that changed hands this recently can't submit
    address escrow;
    address sendlingEscrow; // where the Fuel's SEND goes (the sendling module's escrow)
    address treasury;
    uint256 held; // SEND the pots hold
    uint256 outfitHold; // a Sendling whose outfit changed this recently submits without its Shine (last: positions stay)
}

error RallyAlreadyInitialized();
/// @notice Season Hall's calendar has no season running (before its genesis).
error RallyNoSeason();
error RallyNotSendling(uint256 id);
/// @notice Only the Send ID that plays the Sendling now (its holder's, or its renter's) submits it.
error RallyNotPlayer(uint256 id, uint256 account, uint256 player);
/// @notice It changed hands less than a day ago: it can submit from `readyAt`.
error RallyMovedRecently(uint256 id, uint256 readyAt);
/// @notice Only real players win: one of the game's own Send IDs (the owner's house mark) can't submit a Sendling.
error RallyHouseAccount(uint256 account);
/// @notice Only a place whose Sendling was sent off is dropped, and only while its season runs.
error RallyNotGone(uint256 id);
error RallyNothingToRecord(uint256 id);
/// @notice Only the diamond itself (another module's self-call, never a relay) may call this hook.
error RallyOnlyDiamond(address caller);
/// @notice The sendling module isn't on the diamond: submits and claims wait for it.
error RallySendlingMissing(bytes4 selector);
error RallyBadSeason(uint256 season);
error RallySeasonEnded(uint256 season, uint256 end);
error RallySeasonNotOver(uint256 season, uint256 end);
error RallyClaimClosed(uint256 season, uint256 closedAt);
error RallyBadBoard(uint256 board);
error RallyNoPlace(uint256 season, uint256 board, uint256 rank);
error RallyAlreadyClaimed(uint256 season, uint256 board, uint256 rank);
error RallyZeroAmount();
error RallyNotSweepable(uint256 season, uint256 from);
error RallyNothingToSweep();

/// @notice Events of the Rarity Rally.
interface IRallyEvents {
    event RallySubmitted(
        uint256 indexed season, uint256 indexed sendlingId, uint256 indexed account, uint256 shine, uint256 friendship, uint256 xp
    );
    /// @notice Its place on `board` after the submit (rank 0: not on the board).
    event RallyPlaced(uint256 indexed season, uint8 indexed board, uint256 indexed sendlingId, uint256 rank, uint256 score);
    /// @notice Sendling `sendlingId`'s place `rank` left `board` (it was sent off, or what it keeps changed: Shine);
    ///         every place below moved up one.
    event RallyDropped(uint256 indexed season, uint8 indexed board, uint256 indexed sendlingId, uint256 rank);
    event RallyFunded(uint256 indexed season, uint256 amount, uint256 total);
    event RallyClaimed(uint256 indexed season, uint8 indexed board, uint256 rank, uint256 indexed sendlingId, uint256 amount);
    event RallySwept(uint256 indexed season, address indexed to, uint256 amount);
    event RallyStrandedSwept(uint256 indexed id, address indexed to, uint256 amount);
}

/**
 * @title LibRally
 * @notice State of the Rarity Rally (`rally`, contracts/sendlings/RALLY.md). In each season of Season Hall's
 *         calendar, a Sendling's player submits its Shine, Friendship and XP to three top-25 boards (each keeps the
 *         Sendling's best). The owner funds a season's pot in SEND before it ends; after it ends each board's top
 *         places claim their share (Shine half, Friendship and XP a quarter each; within a board, Season Hall's rank
 *         table) as Fuel into the Sendling. What is left 60 days after the end goes to the treasury.
 * @dev    The escrow (`escrow()`) holds `held` SEND: every pot's funded − claimed, until it is swept.
 */
library LibRally {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.rally")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xbc8dc9c841790e5566ce6a2dc224e0bb66f0f7a51b431a2c27e6ba2a49c32a00;

    /// @dev Pause key, reentrancy lock and escrow of the module.
    bytes32 internal constant MODULE = "sendlings.rally";
    /// @dev The sendling module's key: Fuel's SEND sits in its escrow (contracts/sendlings/SENDLINGS.md).
    bytes32 internal constant SENDLING_MODULE = "sendlings.sendling";

    uint8 internal constant BOARD_SHINE = 0;
    uint8 internal constant BOARD_FRIENDSHIP = 1;
    uint8 internal constant BOARD_XP = 2;
    uint256 internal constant BOARDS = 3;
    uint256 internal constant BOARD_SIZE = 25;
    uint256 internal constant CLAIM_WINDOW = 60 days;
    uint256 internal constant HOLD_TIME = 1 days;
    /// @dev A Sendling's Shine counts on the board only once what it keeps has stayed unchanged this long, and its
    ///      Shine place goes the moment what it keeps changes (`rallyOutfitChanged`): one outfit counts toward one
    ///      Sendling's place at a time (RALLY.md).
    uint256 internal constant OUTFIT_HOLD = 7 days;
    /// @dev The wardrobe's `wardrobeStateOf` (when an outfit last changed), read by a bounded self-call.
    bytes4 internal constant WARDROBE_STATE_SELECTOR = bytes4(keccak256("wardrobeStateOf(uint256)"));
    uint256 internal constant WARDROBE_GAS = 100_000;
    uint8 internal constant SENT_OFF = 5; // ISendlingView.sendlingStageOf
    /// @dev RhPointsFacet's house mark in RhAccount.flags (RH_FLAG_HOUSE there; a test holds the two equal).
    uint32 internal constant FLAG_HOUSE = 16;

    struct Place {
        uint256 id;
        uint192 score;
        uint64 at;
    }

    struct Season {
        uint256 funded;
        uint256 claimed;
        bool swept;
        uint8[3] len;
        Place[25][3] boards;
        mapping(uint256 => uint256[3]) best; // Sendling → its best on each board this season
        mapping(uint256 => bool) paid; // board * 32 + rank → claimed
    }

    /// @custom:storage-location erc7201:send.sendlings.rally
    struct Storage {
        bool initialized;
        uint256 held; // SEND in the pots: Σ funded − claimed over seasons not swept
        mapping(uint256 => Season) seasons;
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

    function sendlingEscrow() internal pure returns (address) {
        return LibLedger.escrow(SENDLING_MODULE);
    }

    // ------------------------------------------------------------------
    // the calendar (Season Hall's, by self-call)
    // ------------------------------------------------------------------

    /// @notice The season running now and when it ends (season 0 before genesis).
    function current() internal view returns (uint256 season, uint256 end) {
        (season,,, end) = IRallySeasonCalendar(address(this)).seasonNow();
    }

    /// @notice When `season` starts and ends, by Season Hall's calendar.
    function bounds(uint256 season) internal view returns (uint256 start, uint256 end) {
        if (season == 0) revert RallyBadSeason(season);
        SeasonInfoView memory v = IRallySeasonCalendar(address(this)).seasonInfo(season);
        return (v.start, v.end);
    }

    // ------------------------------------------------------------------
    // the tables
    // ------------------------------------------------------------------

    /// @notice The pot's split between the boards, in basis points: Shine 5,000, Friendship 2,500, XP 2,500.
    function boardBps(uint256 board) internal pure returns (uint256) {
        return board == BOARD_SHINE ? 5_000 : 2_500;
    }

    /// @notice A board's share by rank, in basis points (Season Hall's pot table): #1–10 get 2,000; 1,300; 1,000;
    ///         700; 600; 500; 450; 400; 350; 300 and #11–25 get 160 each, 10,000 in all.
    function rankBps(uint256 rank) internal pure returns (uint256) {
        if (rank == 0 || rank > BOARD_SIZE) return 0;
        if (rank > 10) return 160;
        if (rank <= 3) return rank == 1 ? 2000 : rank == 2 ? 1300 : 1000;
        if (rank <= 6) return 1100 - 100 * rank;
        return 800 - 50 * rank;
    }

    function shareOf(uint256 funded, uint256 board, uint256 rank) internal pure returns (uint256) {
        return (funded * boardBps(board) * rankBps(rank)) / 100_000_000;
    }

    // ------------------------------------------------------------------
    // the boards
    // ------------------------------------------------------------------

    /// @dev Does `a` rank above `b`: a higher score, then the earlier time, then the lower Sendling id.
    function better(Place memory a, Place memory b) internal pure returns (bool) {
        if (a.score != b.score) return a.score > b.score;
        if (a.at != b.at) return a.at < b.at;
        return a.id < b.id;
    }

    /// @notice Records `score` for Sendling `id` on `board` of season `se` when it beats its own best there (and,
    ///         when it isn't on the board, the 25th place).
    /// @return rank its place now (0 = not on the board)
    function record(Season storage se, uint256 board, uint256 id, uint256 score) internal returns (uint256 rank) {
        Place[25] storage bd = se.boards[board];
        uint256 n = se.len[board];
        uint256 i = n;
        for (uint256 k; k < n; ++k) {
            if (bd[k].id == id) {
                i = k;
                break;
            }
        }
        if (i < n) {
            if (score <= bd[i].score) return i + 1;
            bd[i].score = uint192(score);
            bd[i].at = uint64(block.timestamp);
        } else {
            Place memory cand = Place(id, uint192(score), uint64(block.timestamp));
            if (n < BOARD_SIZE) {
                se.len[board] = uint8(n + 1);
            } else {
                i = BOARD_SIZE - 1;
                if (!better(cand, bd[i])) return 0;
            }
            bd[i] = cand;
        }
        while (i > 0 && better(bd[i], bd[i - 1])) {
            Place memory up = bd[i - 1];
            bd[i - 1] = bd[i];
            bd[i] = up;
            --i;
        }
        return i + 1;
    }

    /// @notice When what Sendling `id` wears last changed (the wardrobe's own stamp; 0 without a wardrobe).
    function outfitChangedAt(uint256 id) internal view returns (uint256) {
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[WARDROBE_STATE_SELECTOR].facetAddress == address(0)) return 0;
        (bool ok, bytes memory ret) = address(this).staticcall{gas: WARDROBE_GAS}(abi.encodeWithSelector(WARDROBE_STATE_SELECTOR, id));
        if (!ok || ret.length != 64) return block.timestamp; // a wardrobe that doesn't answer: as if it just changed
        (uint64 at,) = abi.decode(ret, (uint64, uint256));
        return at;
    }

    /// @notice Takes place `rank` (1-based) off `board`, every place below it moving up one.
    function drop(Season storage se, uint256 board, uint256 rank) internal {
        Place[25] storage bd = se.boards[board];
        uint256 n = se.len[board];
        for (uint256 k = rank - 1; k + 1 < n; ++k) bd[k] = bd[k + 1];
        delete bd[n - 1];
        se.len[board] = uint8(n - 1);
    }

    /// @notice Sendling `id` leaves `board` of `season` (`se`): its place goes, if it has one (every place below
    ///         moves up one), and its best there is forgotten.
    function forget(uint256 season, Season storage se, uint8 board, uint256 id) internal {
        uint256[3] storage best = se.best[id];
        if (best[board] == 0) return; // never on this board this season (a place always has a best)
        delete best[board];
        uint256 rank = rankOf(se, board, id);
        if (rank == 0) return;
        drop(se, board, rank);
        emit IRallyEvents.RallyDropped(season, board, id, rank);
    }

    /// @notice Is `account` one of the game's own Send IDs (the owner's `rhSetHouse`)? Nobody plays those.
    function isHouse(uint256 account) internal view returns (bool) {
        return LibRhAccounts.s().accounts[account].flags & FLAG_HOUSE != 0;
    }

    /// @notice A hook only the diamond itself reaches (another module's self-call), never through the relay.
    function requireDiamond() internal view {
        if (msg.sender != address(this) || LibRhAccounts.s().relayable[msg.sig]) revert RallyOnlyDiamond(msg.sender);
    }

    /// @notice The rank of Sendling `id` on `board` of season `se` (0 = not on it).
    function rankOf(Season storage se, uint256 board, uint256 id) internal view returns (uint256) {
        uint256 n = se.len[board];
        for (uint256 k; k < n; ++k) if (se.boards[board][k].id == id) return k + 1;
        return 0;
    }

    /// @notice Reverts clearly when the diamond doesn't serve `selector` (the sendling module isn't cut in).
    function requireServed(bytes4 selector) internal view {
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[selector].facetAddress == address(0)) {
            revert RallySendlingMissing(selector);
        }
    }
}
