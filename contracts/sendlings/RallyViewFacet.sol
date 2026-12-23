// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {ISendlingView} from "./interfaces/ISendlings.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibRally.sol";

/**
 * @title RallyViewFacet
 * @notice The Rarity Rally's reads: a season's pot and boards, a Sendling's standing, whether it may submit now.
 */
contract RallyViewFacet {
    // why a submit would be refused now (rallyCanSubmit)
    uint8 private constant OK = 0;
    uint8 private constant NO_SEASON = 1;
    uint8 private constant NOT_SENDLING = 2;
    uint8 private constant NO_SENDLING_MODULE = 3;
    uint8 private constant NOT_PLAYER = 4;
    uint8 private constant MOVED_RECENTLY = 5;
    uint8 private constant PAUSED = 6;
    uint8 private constant READ_ONLY = 7;
    uint8 private constant HOUSE = 8;

    /// @notice The season running now (Season Hall's) and its Rarity Rally.
    function rallyNow() external view returns (RallySeasonView memory v) {
        (uint256 season,) = LibRally.current();
        if (season == 0) return v;
        return rallySeason(season);
    }

    function rallySeason(uint256 season) public view returns (RallySeasonView memory v) {
        (v.start, v.end) = LibRally.bounds(season);
        LibRally.Season storage se = LibRally.s().seasons[season];
        v.season = season;
        v.started = block.timestamp >= v.start;
        v.ended = block.timestamp >= v.end;
        v.funded = se.funded;
        v.claimed = se.claimed;
        v.swept = se.swept;
        v.claimClosesAt = v.end + LibRally.CLAIM_WINDOW;
        for (uint256 b; b < LibRally.BOARDS; ++b) v.boardSize[b] = se.len[b];
        v.unclaimed = se.swept ? 0 : se.funded - se.claimed;
    }

    /// @notice `board` (0 Shine, 1 Friendship, 2 XP) of `season`, best first.
    function rallyBoard(uint256 season, uint8 board) external view returns (RallyPlace[] memory out) {
        if (board >= LibRally.BOARDS) revert RallyBadBoard(board);
        LibRally.Season storage se = LibRally.s().seasons[season];
        uint256 n = se.len[board];
        out = new RallyPlace[](n);
        for (uint256 k; k < n; ++k) {
            LibRally.Place storage p = se.boards[board][k];
            out[k] = RallyPlace({rank: k + 1, sendlingId: p.id, score: p.score, at: p.at});
        }
    }

    /// @notice Sendling `sendlingId` in `season`: its best on each board, its rank, its share of the pot as funded
    ///         now and whether that share is paid.
    function rallyStandingOf(uint256 season, uint256 sendlingId) external view returns (RallyStandingView memory v) {
        LibRally.Season storage se = LibRally.s().seasons[season];
        v.season = season;
        v.sendlingId = sendlingId;
        v.best = se.best[sendlingId];
        for (uint256 b; b < LibRally.BOARDS; ++b) {
            uint256 r = LibRally.rankOf(se, b, sendlingId);
            v.rank[b] = r;
            if (r == 0) continue;
            v.share[b] = LibRally.shareOf(se.funded, b, r);
            v.claimed[b] = se.paid[b * 32 + r];
        }
    }

    /// @notice Whether Send ID `account` may submit Sendling `sendlingId` now, why not (0 ok, 1 no season, 2 not a
    ///         Sendling, 3 no sendling module, 4 not its player, 5 changed hands within a day, 6 paused,
    ///         7 read-only, 8 one of the game's own Send IDs), and when a recent move stops counting.
    function rallyCanSubmit(uint256 account, uint256 sendlingId) external view returns (bool ok, uint8 reason, uint256 readyAt) {
        reason = _why(account, sendlingId);
        uint256 moved = LibLedger.s().movedAt[sendlingId];
        if (moved != 0) readyAt = moved + LibRally.HOLD_TIME;
        ok = reason == OK;
    }

    /// @notice When Sendling `sendlingId`'s Shine counts on the board again: a week after what it wears last changed
    ///         (0: it counts now). Until then a submit records its Friendship and XP only.
    function rallyShineCountsFrom(uint256 sendlingId) external view returns (uint256) {
        uint256 changed = LibRally.outfitChangedAt(sendlingId);
        if (changed == 0 || block.timestamp >= changed + LibRally.OUTFIT_HOLD) return 0;
        return changed + LibRally.OUTFIT_HOLD;
    }

    /// @notice What place `rank` of `board` of `season` is paid from the pot as funded now.
    function rallyShare(uint256 season, uint8 board, uint256 rank) external view returns (uint256) {
        if (board >= LibRally.BOARDS) return 0;
        return LibRally.shareOf(LibRally.s().seasons[season].funded, board, rank);
    }

    function rallyConfig() external view returns (RallyConfigView memory v) {
        for (uint256 b; b < LibRally.BOARDS; ++b) v.boardBps[b] = LibRally.boardBps(b);
        for (uint256 r; r < LibRally.BOARD_SIZE; ++r) v.rankBps[r] = LibRally.rankBps(r + 1);
        v.boardSize = LibRally.BOARD_SIZE;
        v.claimWindow = LibRally.CLAIM_WINDOW;
        v.holdTime = LibRally.HOLD_TIME;
        v.outfitHold = LibRally.OUTFIT_HOLD;
        v.escrow = LibRally.escrow();
        v.sendlingEscrow = LibRally.sendlingEscrow();
        v.treasury = LibGuard.treasury();
        v.held = LibRally.s().held;
    }

    function _why(uint256 account, uint256 sendlingId) private view returns (uint8) {
        if (LibGuard.s().paused[LibRally.MODULE]) return PAUSED;
        if (LibRhAccounts.isReadOnly(account)) return READ_ONLY;
        if (LibRally.isHouse(account)) return HOUSE;
        (uint256 season,) = LibRally.current();
        if (season == 0) return NO_SEASON;
        if (!LibSendlingIds.isSendling(sendlingId)) return NOT_SENDLING;
        bytes4 sel = ISendlingView.sendlingPlayerOf.selector;
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[sel].facetAddress == address(0)) return NO_SENDLING_MODULE;
        if (account == 0 || ISendlingView(address(this)).sendlingPlayerOf(sendlingId) != account) return NOT_PLAYER;
        uint256 moved = LibLedger.s().movedAt[sendlingId];
        if (moved != 0 && block.timestamp < moved + LibRally.HOLD_TIME) return MOVED_RECENTLY;
        return OK;
    }
}
