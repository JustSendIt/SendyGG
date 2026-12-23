// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibSendlingPlay.sol";

/// @notice Frenship and its clock for one Sendling (`sendlingPlayOf`).
struct SendlingPlayView {
    uint256 id;
    uint256 account; // who plays it now (0: nobody)
    bool active; // it is that Send ID's active Sendling, the one Frenship goes to
    uint256 frenship; // its Frenship now (sendlingFriendshipOf)
    uint64 lastPlay; // the last day of play it was credited for (its play clock; a Sendling not yet credited: its last pat)
    uint256 fallsFrom; // when its points start to fall, one every 24 hours, without play: a week after the last
    bool falling; // they are falling now
    bool playedToday; // today's point is in (this Sendling's, or this Send ID's Sendling's)
    uint256 gameXpToday; // the game XP its player earned today (base Send Power from playing)
    bool due; // a credit now would give today's point
    uint8 why; // 0 due; 1 nobody plays it as its active Sendling; 2 no game XP today; 3 today's point is in
    uint256 nextDayAt; // when the next UTC day (the next point) starts
    uint256 streakDays; // its player's run of UTC days with a point
}

/// @title SendlingPlayFacet
/// @notice Frenship from play (contracts/sendlings/SENDLINGSTATS.md "Frenship"): a Sendling gets a point each UTC day its
///         player earns game XP, credited by anyone (the game server's keeper does), and reads of it.
contract SendlingPlayFacet is Guarded {
    bytes32 private constant MODULE = LibSendling.MODULE;

    /// @notice Credits Sendling `id` today's Frenship point: it is the Sendling its player plays as, the player earned
    ///         game XP today, and neither it nor that Send ID's Sendling got today's point yet. Anyone may send it; it
    ///         pays nobody anything. Refused while the Sendlings are paused.
    /// @return frenship its Frenship after the point
    function sendlingPlayCredit(uint256 id) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (uint256 frenship) {
        return LibSendlingPlay.credit(id);
    }

    /// @notice Frenship and its clock for Sendling `id` (an adopted Sendling: `SendlingBadStatus` otherwise).
    function sendlingPlayOf(uint256 id) external view returns (SendlingPlayView memory v) {
        SendlingRecord storage r = LibSendling.recordIn(id, SL_ADOPTED);
        v.id = id;
        (v.why, v.account) = LibSendlingPlay.refusal(id);
        v.active = v.account != 0 && LibSendling.activeOf(v.account) == id;
        v.frenship = LibSendling.friendshipOf(r);
        v.lastPlay = r.lastPat;
        v.fallsFrom = uint256(r.lastPat) + LibSendling.PAT_GRACE;
        v.falling = block.timestamp > v.fallsFrom && v.frenship != 0;
        uint256 today = LibSendling.day();
        v.playedToday = v.why == 3;
        v.gameXpToday = v.account == 0 ? 0 : LibSendlingPlay.gameXpOn(v.account, today);
        v.due = v.why == 0;
        v.nextDayAt = (today + 1) * 1 days;
        SendlingStreak storage k = LibSendling.s().streaks[v.account];
        v.streakDays = k.day + 1 >= today ? k.days_ : 0;
    }

    /// @notice Whether a credit of Sendling `id` would give a point now, and why not (`sendlingPlayOf`'s `why`).
    function sendlingPlayDue(uint256 id) external view returns (bool due, uint8 why) {
        (why,) = LibSendlingPlay.refusal(id);
        due = why == 0;
    }

    /// @notice What the one-time move did (SendlingPlayInit): whether it ran, the adopted Sendlings it moved, how many it
    ///         raised to the start level they rolled, and the Frenship points credited since, all time.
    function sendlingPlayMove() external view returns (bool moved, uint256 sendlings, uint256 raised, uint256 credits) {
        LibSendlingPlay.Storage storage st = LibSendlingPlay.s();
        return (st.moved, st.movedCount, st.raisedCount, st.credits);
    }
}
