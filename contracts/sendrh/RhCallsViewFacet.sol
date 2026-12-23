// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {
    LibRhCalls,
    RhObservationView,
    RhPairView,
    RhCallView,
    RhHopView,
    RhHopCommentView,
    RhCallAllowanceView,
    RhCallsConfigView
} from "./libraries/LibRhCalls.sol";

/**
 * @title RhCallsViewFacet
 * @notice Read side of Send Calls: calls with their Xs and grade, Sent Its,
 *         reactions, comment hashes, the daily allowance, pairs and their
 *         observations. Leaderboards, the ranked senders list and chart
 *         markers are indexer queries over the events (CALLS.md).
 */
contract RhCallsViewFacet {
    uint256 private constant PAGE_MAX = 100;

    function rhCallsConfig() external view returns (RhCallsConfigView memory c) {
        LibRhCalls.Storage storage st = LibRhCalls.s();
        c.weth = st.weth;
        c.minLiquidity = st.minLiquidity;
        c.rugLiquidity = st.rugLiquidity;
        c.depthPerX = st.depthPerX;
        c.observationGap = LibRhCalls.OBS_GAP;
        c.observationRing = LibRhCalls.OBS_RING;
        c.entryWindow = LibRhCalls.ENTRY_WINDOW;
        c.hourWindow = LibRhCalls.HOUR;
        c.maxInterval = LibRhCalls.MAX_INTERVAL;
        c.settleMaxSteps = LibRhCalls.SETTLE_MAX_STEPS;
        c.callPointsCap = LibRhCalls.CALL_POINTS_CAP;
        c.hopPointsCap = LibRhCalls.HOP_POINTS_CAP;
        c.callCount = st.callCount;
        c.commentCount = st.commentCount;
        c.fundMin = LibRhCalls.fundMin();
        c.crewMin = LibRhCalls.crewMin();
    }

    function rhCallsFactoryAllowed(address factory) external view returns (bool) {
        return LibRhCalls.s().factories[factory];
    }

    // ------------------------------------------------------------------
    // calls
    // ------------------------------------------------------------------

    function rhCallInfo(uint256 id) external view returns (RhCallView memory v) {
        LibRhCalls.Storage storage st = LibRhCalls.s();
        LibRhCalls.Call storage c = st.calls[id];
        if (c.account == 0) return v;
        LibRhCalls.Pair storage p = st.pairs[c.pair];
        v.id = id;
        v.account = c.account;
        v.squad = c.squad;
        v.token = c.token;
        v.pair = c.pair;
        v.createdAt = c.createdAt;
        v.noteHash = c.noteHash;
        v.noteLen = c.noteLen;
        v.postId = c.postId;
        v.noDyor = c.flags & LibRhCalls.CALL_NO_DYOR != 0;
        v.entryFixed = c.flags & LibRhCalls.CALL_ENTRY != 0;
        v.dead = p.dead;
        // rugged once the pair read below the rug floor after the call, even before a settle charges it
        v.rugged = c.flags & LibRhCalls.CALL_RUGGED != 0 || LibRhCalls.ruggedSince(c);
        v.scored = c.flags & LibRhCalls.CALL_SCORED != 0;
        v.awardedX = c.awardedX;
        v.holdX = c.holdX;
        v.holdPaid = c.holdPaid;
        v.pointsPaid = c.pointsPaid;
        v.ladderPaid = c.xSpent;
        v.senders = st.senders[id].length;
        v.pairPrice = LibRhCalls.latestAverage(p);
        if (!v.entryFixed) {
            v.grade = "-";
            return v;
        }
        v.entry = c.entry;
        v.entryAt = c.entryAt;
        v.lastPrice = c.lastAvg;
        v.lastAt = c.lastAt;
        v.nowX = LibRhCalls.xWad(c.lastAvg, c.entry);
        v.pairX = LibRhCalls.xWad(v.pairPrice, c.entry);
        v.peak = c.peak;
        v.peakAt = c.peakAt;
        v.peakX = LibRhCalls.xWad(c.peak, c.entry);
        v.grade = LibRhCalls.grade(v.peakX);
        v.pendingSteps = _pending(p, c.next);
    }

    function rhCallCount() external view returns (uint256) {
        return LibRhCalls.s().callCount;
    }

    /// @notice The account's call on `token` (squad 0 = public), 0 if none.
    function rhCallOf(uint256 account, address token, uint256 squad) external view returns (uint256) {
        return LibRhCalls.s().callOf[account][token][squad];
    }

    /// @notice How many calls the account has made.
    function rhCallsOfCount(uint256 account) external view returns (uint256) {
        return LibRhCalls.s().callsOf[account].length;
    }

    /// @notice The account's calls, oldest first, `limit` (≤ 100) from `offset`.
    function rhCallsOf(uint256 account, uint256 offset, uint256 limit) external view returns (uint256[] memory ids) {
        return _page(LibRhCalls.s().callsOf[account], offset, limit);
    }

    /// @notice The daily call allowance (C2): the earned limit as last judged,
    ///         the calls this UTC day, and when the allowance is whole again (00:00 UTC).
    function rhCallAllowance(uint256 account) external view returns (RhCallAllowanceView memory v) {
        LibRhCalls.Storage storage st = LibRhCalls.s();
        LibRhCalls.Caller storage c = st.callers[account];
        v.base = LibRhCalls.LIMIT_BASE;
        v.earned = LibRhCalls.earnedOf(c);
        v.limit = v.earned;
        (, v.used, v.resetAt) = LibRhCalls.window(c, v.limit);
        v.remaining = v.used >= v.limit ? 0 : v.limit - v.used;
        v.evalDue = LibRhCalls.evalDue(c);
        v.unscored = st.unscored[account].length;
    }

    // ------------------------------------------------------------------
    // Sent It
    // ------------------------------------------------------------------

    function rhHopInfo(uint256 callId, uint256 account) external view returns (RhHopView memory v) {
        LibRhCalls.Storage storage st = LibRhCalls.s();
        LibRhCalls.Hop storage h = st.hops[callId][account];
        v.callId = callId;
        v.account = account;
        v.exists = h.flags & LibRhCalls.HOP_EXISTS != 0;
        if (!v.exists) return v;
        v.createdAt = h.createdAt;
        v.paying = h.flags & LibRhCalls.HOP_PAYING != 0;
        v.funded = h.flags & LibRhCalls.HOP_FUNDED != 0;
        v.entryFixed = h.flags & LibRhCalls.HOP_ENTRY != 0;
        v.holdX = h.holdX;
        v.holdPaid = h.holdPaid;
        v.pointsPaid = h.pointsPaid;
        uint32[3] storage r = st.reactions[callId][account];
        v.fire = r[LibRhCalls.REACT_FIRE];
        v.rocket = r[LibRhCalls.REACT_ROCKET];
        v.comments = st.commentsOn[callId][account].length;
        v.crew = h.flags & LibRhCalls.HOP_CREW != 0;
        if (v.entryFixed) {
            LibRhCalls.Pair storage p = st.pairs[st.calls[callId].pair];
            v.entry = h.entry;
            v.entryAt = h.entryAt;
            v.nowX = LibRhCalls.xWad(LibRhCalls.latestAverage(p), h.entry);
            if (v.funded) v.pendingSteps = _pending(p, h.next);
        }
    }

    /// @notice How many accounts Sent It on the call.
    function rhHopCount(uint256 callId) external view returns (uint256) {
        return LibRhCalls.s().senders[callId].length;
    }

    /// @notice The call's Senders in the order they Sent It, `limit` (≤ 100) from `offset`.
    function rhHoppers(uint256 callId, uint256 offset, uint256 limit) external view returns (uint256[] memory accounts) {
        return _page(LibRhCalls.s().senders[callId], offset, limit);
    }

    /// @notice The call holding the account's paying Sent It on `token` (0 = none yet).
    function rhHopPayingCall(uint256 account, address token) external view returns (uint256) {
        return LibRhCalls.s().payingHop[account][token];
    }

    /// @notice Reactions on a Sent It, and which of them `reactor` gave (bits: 1 fire, 2 rocket).
    function rhHopReactions(uint256 callId, uint256 hopper, uint256 reactor)
        external
        view
        returns (uint256 fire, uint256 rocket, uint8 mine)
    {
        LibRhCalls.Storage storage st = LibRhCalls.s();
        uint32[3] storage r = st.reactions[callId][hopper];
        return (r[LibRhCalls.REACT_FIRE], r[LibRhCalls.REACT_ROCKET], st.reacted[callId][hopper][reactor]);
    }

    function rhHopCommentInfo(uint256 id) external view returns (RhHopCommentView memory v) {
        LibRhCalls.Comment storage c = LibRhCalls.s().comments[id];
        if (c.author == 0) return v;
        v = RhHopCommentView({
            id: id,
            callId: c.callId,
            hopper: c.hopper,
            author: c.author,
            createdAt: c.createdAt,
            textHash: c.textHash,
            len: c.len
        });
    }

    function rhHopCommentCount(uint256 callId, uint256 hopper) external view returns (uint256) {
        return LibRhCalls.s().commentsOn[callId][hopper].length;
    }

    /// @notice Comment ids under a Sent It, oldest first, `limit` (≤ 100) from `offset`.
    function rhHopComments(uint256 callId, uint256 hopper, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory ids)
    {
        return _page(LibRhCalls.s().commentsOn[callId][hopper], offset, limit);
    }

    // ------------------------------------------------------------------
    // pairs and observations
    // ------------------------------------------------------------------

    function rhPairInfo(address pair) external view returns (RhPairView memory v) {
        LibRhCalls.Pair storage p = LibRhCalls.s().pairs[pair];
        v.pair = pair;
        v.registered = p.registered;
        if (!v.registered) return v;
        v.token = p.token;
        v.tokenIs0 = p.tokenIs0;
        v.factory = p.factory;
        v.dead = p.dead;
        v.lastRugAt = p.lastRugAt;
        v.count = p.count;
        v.oldestSeq = LibRhCalls.oldestSeq(p);
        v.nextObserveAt = LibRhCalls.nextObserveAt(p);
        if (v.count > 0) v.latest = LibRhCalls.observationView(p, v.count - 1);
    }

    /// @notice Observation `seq` of the pair; the ring keeps the last 96.
    function rhObservation(address pair, uint256 seq) external view returns (RhObservationView memory v) {
        LibRhCalls.Pair storage p = LibRhCalls.s().pairs[pair];
        if (seq >= p.count || seq < LibRhCalls.oldestSeq(p)) return v;
        return LibRhCalls.observationView(p, seq);
    }

    /// @notice The site's grade for a peak X (WAD): S ≥ 20, A ≥ 10, B ≥ 5, C ≥ 2, D ≥ 0.5, E ≥ 0.
    function rhCallGrade(int256 peakX) external pure returns (bytes1) {
        return LibRhCalls.grade(peakX);
    }

    // ------------------------------------------------------------------

    function _pending(LibRhCalls.Pair storage p, uint256 next) private view returns (uint256) {
        uint256 n = p.count;
        uint256 oldest = LibRhCalls.oldestSeq(p);
        uint256 from = next < oldest ? oldest : next;
        return n > from ? n - from : 0;
    }

    function _page(uint256[] storage list, uint256 offset, uint256 limit) private view returns (uint256[] memory out) {
        uint256 len = list.length;
        if (offset >= len) return out;
        if (limit > PAGE_MAX) limit = PAGE_MAX;
        uint256 end = offset + limit > len ? len : offset + limit;
        out = new uint256[](end - offset);
        for (uint256 i; i < out.length; ++i) {
            out[i] = list[offset + i];
        }
    }
}
