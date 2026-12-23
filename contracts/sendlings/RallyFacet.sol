// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibGuard} from "../libraries/LibGuard.sol";
import {LibSendPower} from "../libraries/LibSendPower.sol";
import {LibLedger} from "../ledger/LibLedger.sol";
import {LibRhAccounts} from "../sendrh/libraries/LibRhAccounts.sol";
import {ISendlingView, ISendlingHooks, IRallyHooks} from "./interfaces/ISendlings.sol";
import {LibSendlingIds} from "./libraries/LibSendlingIds.sol";
import "./libraries/LibRally.sol";

/**
 * @title RallyFacet
 * @notice The Rarity Rally for players (contracts/sendlings/RALLY.md): submitting a Sendling's Shine, Friendship
 *         and XP to the running season's three boards, claiming a place's share of the pot as Fuel into the
 *         Sendling, and sending what is left to the treasury once the claims close.
 *
 *         Submitting moves nothing, so it is relayable. Its Send ID must be the one that plays the Sendling now
 *         (the sendling module says whose: its holder's, or its renter's), and a Sendling that changed hands less
 *         than a day ago waits (no passing one round to stack the boards). The Shine board counts only what travels
 *         with the Sendling (never a borrowed copy) and only once its outfit has stayed unchanged a week, and a
 *         Sendling's Shine place goes the moment what it keeps changes (`rallyOutfitChanged`, the wardrobe's hook),
 *         so one outfit counts toward one Sendling's place at a time. A Send-off takes the Sendling's places off
 *         every board at once (`rallySentOff`). Claims pay the SEND into the sendling
 *         module's escrow and credit it to the Sendling as Fuel through `sendlingFuelCredit`: that call is
 *         required, so without the sendling module a claim waits rather than paying anyone else.
 *
 *         The pause (key `sendlings.rally`) stops submitting for everyone; claims and the sweep stay open, so a
 *         pause never traps a pot.
 */
contract RallyFacet is Guarded, IRallyEvents, IRallyHooks {
    bytes32 private constant MODULE = LibRally.MODULE;

    /// @notice Records Sendling `sendlingId`'s Shine, Friendship and XP now on the running season's boards (each
    ///         keeps its best). Its player's Send ID only, and never one of the game's own (a house Send ID): only
    ///         real players win. Relayable.
    /// @return ranks its place on the Shine, Friendship and XP boards after this (0 = not on the board)
    function rallySubmit(uint256 sendlingId) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256[3] memory ranks) {
        uint256 account = LibRhAccounts.activeActor();
        if (LibRally.isHouse(account)) revert RallyHouseAccount(account);
        (uint256 season,) = LibRally.current();
        if (season == 0) revert RallyNoSeason();
        if (!LibSendlingIds.isSendling(sendlingId)) revert RallyNotSendling(sendlingId);
        LibRally.requireServed(ISendlingView.sendlingPlayerOf.selector);
        ISendlingView sl = ISendlingView(address(this));
        uint256 player = sl.sendlingPlayerOf(sendlingId);
        if (player != account) revert RallyNotPlayer(sendlingId, account, player);
        uint256 moved = LibLedger.s().movedAt[sendlingId];
        if (moved != 0 && block.timestamp < moved + LibRally.HOLD_TIME) revert RallyMovedRecently(sendlingId, moved + LibRally.HOLD_TIME);

        uint256[3] memory scores = _scores(sl, sendlingId);
        // the Shine board counts an outfit only once it has stayed on this Sendling a week (OUTFIT_HOLD)
        uint256 changed = LibRally.outfitChangedAt(sendlingId);
        if (changed != 0 && block.timestamp < changed + LibRally.OUTFIT_HOLD) scores[LibRally.BOARD_SHINE] = 0;
        if (scores[0] == 0 && scores[1] == 0 && scores[2] == 0) revert RallyNothingToRecord(sendlingId);
        ranks = _record(season, sendlingId, scores);
        emit RallySubmitted(season, sendlingId, account, scores[0], scores[1], scores[2]);
        LibSendPower.earn(msg.sender, LibSendPower.RALLY_SUBMIT, LibSendPower.ref2(sendlingId, block.timestamp / 1 days));
    }

    /// @notice Pays place `rank` (1..25) of `board` (0 Shine, 1 Friendship, 2 XP) of `season` its share of the pot
    ///         as Fuel into the Sendling there: anyone may, after the season ends and within 60 days. Waits (reverts)
    ///         while the sendling module can't take the Fuel.
    function rallyClaim(uint256 season, uint8 board, uint256 rank) external nonReentrant(MODULE) returns (uint256 amount) {
        if (board >= LibRally.BOARDS) revert RallyBadBoard(board);
        (, uint256 end) = LibRally.bounds(season);
        if (block.timestamp < end) revert RallySeasonNotOver(season, end);
        LibRally.Season storage se = LibRally.s().seasons[season];
        if (se.swept || block.timestamp >= end + LibRally.CLAIM_WINDOW) revert RallyClaimClosed(season, end + LibRally.CLAIM_WINDOW);
        if (rank == 0 || rank > se.len[board]) revert RallyNoPlace(season, board, rank);
        uint256 key = uint256(board) * 32 + rank;
        if (se.paid[key]) revert RallyAlreadyClaimed(season, board, rank);
        se.paid[key] = true;
        uint256 sendlingId = se.boards[board][rank - 1].id;
        amount = LibRally.shareOf(se.funded, board, rank);
        if (amount != 0) {
            LibRally.requireServed(ISendlingHooks.sendlingFuelCreditEarned.selector);
            se.claimed += amount;
            LibRally.s().held -= amount;
            LibLedger.move(LibRally.escrow(), LibRally.sendlingEscrow(), LibLedger.SEND, amount);
            // earned at the last second its board could change (a submit at `end` already counts for the next
            // season): a rental whose window starts at `end` or later doesn't share it out (RENTAL.md)
            ISendlingHooks(address(this)).sendlingFuelCreditEarned(sendlingId, amount, end - 1);
        }
        emit RallyClaimed(season, board, rank, sendlingId, amount);
    }

    /// @notice Takes place `rank` of `board` off the running season's board when its Sendling was sent off (a place
    ///         that could never be paid): every place below moves up one. Anyone may, while the season runs;
    ///         relayable (it moves nothing). A Send-off already does this itself (`rallySentOff`); this stays for a
    ///         Sendling sent off while the rally module couldn't be told.
    function rallyDropSentOff(uint8 board, uint256 rank) external nonReentrant(MODULE) {
        if (board >= LibRally.BOARDS) revert RallyBadBoard(board);
        (uint256 season,) = LibRally.current();
        if (season == 0) revert RallyNoSeason();
        LibRally.Season storage se = LibRally.s().seasons[season];
        if (rank == 0 || rank > se.len[board]) revert RallyNoPlace(season, board, rank);
        uint256 id = se.boards[board][rank - 1].id;
        LibRally.requireServed(ISendlingView.sendlingStageOf.selector);
        if (ISendlingView(address(this)).sendlingStageOf(id) != LibRally.SENT_OFF) revert RallyNotGone(id);
        LibRally.forget(season, se, board, id);
    }

    /// @notice Diamond only, never relayable (the wardrobe's hook): what Sendling `sendlingId` keeps just changed, so
    ///         its Shine place in the running season goes (every place below moves up one) and its Shine best there
    ///         is forgotten. One outfit counts toward one Sendling's place at a time; the new outfit counts once it
    ///         has stayed a week (OUTFIT_HOLD) and the Sendling is submitted again. Never paused: it only removes.
    function rallyOutfitChanged(uint256 sendlingId) external {
        LibRally.requireDiamond();
        (uint256 season,) = LibRally.current();
        if (season != 0) LibRally.forget(season, LibRally.s().seasons[season], LibRally.BOARD_SHINE, sendlingId);
    }

    /// @notice Diamond only, never relayable (the sendling module's hook at a Send-off): Sendling `sendlingId`'s
    ///         places on every board of the running season go at once (a place it could never be paid) and its bests
    ///         there are forgotten, so its heir takes no second place beside it. Never paused: it only removes.
    function rallySentOff(uint256 sendlingId) external {
        LibRally.requireDiamond();
        (uint256 season,) = LibRally.current();
        if (season == 0) return;
        LibRally.Season storage se = LibRally.s().seasons[season];
        for (uint8 b; b < LibRally.BOARDS; ++b) LibRally.forget(season, se, b, sendlingId);
    }

    /// @notice Sends what `season`'s pot still holds to the treasury once its claims have closed (60 days after its
    ///         end). Anyone may; the pot closes for good.
    function rallySweep(uint256 season) external nonReentrant(MODULE) returns (uint256 amount) {
        (, uint256 end) = LibRally.bounds(season);
        uint256 from = end + LibRally.CLAIM_WINDOW;
        if (block.timestamp < from) revert RallyNotSweepable(season, from);
        LibRally.Season storage se = LibRally.s().seasons[season];
        if (se.swept) revert RallyNothingToSweep();
        se.swept = true;
        amount = se.funded - se.claimed;
        if (amount != 0) {
            LibRally.s().held -= amount;
            LibLedger.move(LibRally.escrow(), LibGuard.treasury(), LibLedger.SEND, amount);
        }
        emit RallySwept(season, LibGuard.treasury(), amount);
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev [Shine, Friendship, XP] as the sendling module reads them now.
    function _scores(ISendlingView sl, uint256 sendlingId) private view returns (uint256[3] memory scores) {
        // the Shine of what travels with it: a borrowed copy never lifts a place
        scores[LibRally.BOARD_SHINE] = sl.sendlingKeptShineOf(sendlingId);
        scores[LibRally.BOARD_FRIENDSHIP] = sl.sendlingFriendshipOf(sendlingId);
        (scores[LibRally.BOARD_XP],) = sl.sendlingLevelOf(sendlingId);
    }

    /// @dev Each non-zero score onto its board (the Sendling's best kept), with its place after.
    function _record(uint256 season, uint256 sendlingId, uint256[3] memory scores) private returns (uint256[3] memory ranks) {
        LibRally.Season storage se = LibRally.s().seasons[season];
        uint256[3] storage best = se.best[sendlingId];
        for (uint8 b; b < LibRally.BOARDS; ++b) {
            uint256 score = scores[b] > type(uint192).max ? type(uint192).max : scores[b];
            if (score == 0) continue;
            if (score > best[b]) best[b] = score;
            ranks[b] = LibRally.record(se, b, sendlingId, score);
            emit RallyPlaced(season, b, sendlingId, ranks[b], score);
        }
    }
}
