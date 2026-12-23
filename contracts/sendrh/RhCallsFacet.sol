// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {LibRhPoints, RH_SEND_CALL} from "./libraries/LibRhPoints.sol";
import {
    LibRhCalls,
    IRhV2Pair,
    IRhCallsEvents,
    RhCallsZeroAddress,
    RhCallsBaseAsset,
    RhCallsTokenMismatch,
    RhCallsDuplicate,
    RhCallsDailyLimit,
    RhCallsNoPrice,
    RhCallsOwnToken,
    RhCallsThinPool,
    RhCallsNotSquadMember,
    RhCallsEmptyText,
    RhCallsTextTooLong
} from "./libraries/LibRhCalls.sol";
import {LibRhTokens} from "./libraries/LibRhTokens.sol";

/**
 * @title RhCallsFacet
 * @notice Making a Send Call (server.js:17949-18079): a member goes on the
 *         record that a token will run. It acts for
 *         `LibRhAccounts.activeActor()`, so a linked wallet or the operator's
 *         relay may send it, and it moves no SEND or ETH. "Sent It" is in
 *         RhCallsHopFacet, settlement and observations in RhCallsSettleFacet.
 * @dev    Words are salted hashes (DESIGN.md decision 1). Prices come from the
 *         token's own WETH pair through `rhObserve` observations, never USD
 *         (decision 2). The rules, exact and adapted, are in CALLS.md.
 */
contract RhCallsFacet is Guarded {
    bytes32 private constant MODULE = LibRhCalls.MODULE;

    // ------------------------------------------------------------------
    // Send Calls (C1, C2)
    // ------------------------------------------------------------------

    /// @dev One call being made.
    struct Request {
        uint256 account;
        address token;
        address pair;
        bytes32 noteHash;
        uint256 noteLen;
        uint256 squad;
        bool viewedDetail;
        uint256 limit; // the allowance it was made under
        uint256 id;
    }

    /// @notice Makes a Send Call on `token` through its WETH pair `pair`.
    /// @param noteHash keccak256(salt ‖ note): the default note's when the caller wrote none
    /// @param noteLen  the note's UTF-8 length (at most 840 bytes: the site's 280 characters)
    /// @param squad    a Send Squad to send the call to (0 = the public wall)
    /// @param viewedDetail the caller opened the token's full detail first (client-asserted)
    /// @return id the call
    function rhCall(address token, address pair, bytes32 noteHash, uint256 noteLen, uint256 squad, bool viewedDetail)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        Request memory q = Request({
            account: LibRhAccounts.activeActor(),
            token: token,
            pair: pair,
            noteHash: noteHash,
            noteLen: noteLen,
            squad: squad,
            viewedDetail: viewedDetail,
            limit: 0,
            id: 0
        });
        _admit(q);
        id = _make(q);
    }

    /// @dev Checks the market, records the call, posts it and pays its opening award.
    function _make(Request memory q) private returns (uint256 id) {
        LibRhCalls.Pair storage p = LibRhCalls.pairOf(q.pair);
        if (p.token != q.token) revert RhCallsTokenMismatch(q.token, p.token);
        _checkMarket(q.account, q.token, q.pair, p.tokenIs0);
        LibRhCalls.observe(q.pair, false);
        id = _open(q);
        uint256 postId = _post(q);
        uint256 opened = _openAward(q);
        emit IRhCallsEvents.RhCallMade(id, q.account, q.token, q.pair, q.squad, q.noteHash, postId, !q.viewedDetail, opened);
        if (q.squad == 0) LibRhCalls.communityOnCall(q.token, q.account, id);
        _spamTrap(q.account, q.limit);
    }

    /// @dev The route's checks in its order (server.js:17950-17977): the rate,
    ///      the token (and that it is listed), the squad, one call per token, the
    ///      daily allowance (pending rug penalties are charged first).
    function _admit(Request memory q) private {
        LibRhAccounts.rateLimit(q.account, LibRhCalls.RATE_CALL, LibRhCalls.RATE_CALL_MAX, LibRhCalls.RATE_WINDOW);
        LibRhCalls.Storage storage st = LibRhCalls.s();
        if (q.token == address(0)) revert RhCallsZeroAddress();
        if (q.token == st.weth) revert RhCallsBaseAsset(q.token);
        // the curation that stands in for the site's USD floors (CALLS.md): only a listed token is callable
        LibRhTokens.requireListed(q.token);
        if (q.noteHash == bytes32(0)) revert RhCallsEmptyText();
        if (q.noteLen > LibRhCalls.NOTE_MAX_BYTES) revert RhCallsTextTooLong(q.noteLen, LibRhCalls.NOTE_MAX_BYTES);
        if (q.squad != 0) {
            LibRhCalls.requireSquads();
            if (q.squad > type(uint64).max || !LibRhCalls.squadCanCall(q.squad, q.account)) {
                revert RhCallsNotSquadMember(q.squad, q.account);
            }
        }
        uint256 existing = st.callOf[q.account][q.token][q.squad];
        if (existing != 0) revert RhCallsDuplicate(existing);
        // the earned limit × 2^diamondLevel, and the Diamond level is SendRH.com's (0 here)
        q.limit = LibRhCalls.evaluate(q.account);
        (, uint256 used, uint256 resetAt) = LibRhCalls.window(st.callers[q.account], q.limit);
        if (used >= q.limit) revert RhCallsDailyLimit(q.limit, used, resetAt);
    }

    /// @dev A live price, not your own token, and a pool past the floor (server.js:17979-17986).
    function _checkMarket(uint256 account, address token, address pair, bool tokenIs0) private view {
        (uint112 r0, uint112 r1,) = IRhV2Pair(pair).getReserves();
        if (r0 == 0 || r1 == 0) revert RhCallsNoPrice(pair);
        address tokenOwner = LibRhCalls.tokenOwner(token);
        if (tokenOwner != address(0) && LibRhAccounts.s().accountOf[tokenOwner] == account) {
            revert RhCallsOwnToken(token, tokenOwner);
        }
        uint256 value = 2 * uint256(tokenIs0 ? r1 : r0);
        uint256 floor = LibRhCalls.s().minLiquidity;
        if (value < floor) revert RhCallsThinPool(value, floor);
    }

    function _open(Request memory q) private returns (uint256 id) {
        LibRhCalls.Storage storage st = LibRhCalls.s();
        LibRhCalls.Pair storage p = st.pairs[q.pair];
        id = ++st.callCount;
        q.id = id;
        LibRhCalls.Call storage c = st.calls[id];
        c.account = uint64(q.account);
        c.squad = uint64(q.squad);
        c.createdAt = uint32(block.timestamp);
        if (!q.viewedDetail) c.flags = LibRhCalls.CALL_NO_DYOR;
        c.pair = q.pair;
        c.token = q.token;
        c.anchorSeq = p.count;
        c.anchorCum = LibRhCalls.tokenCumulative(p, LibRhCalls.readPair(q.pair));
        c.noteHash = q.noteHash;
        c.noteLen = uint16(q.noteLen);
        st.callOf[q.account][q.token][q.squad] = id;
        st.callsOf[q.account].push(id);
        st.unscored[q.account].push(id);
        LibRhCalls.noteCall(st.callers[q.account]);
    }

    /// @dev The call's permanent post: on the wall, or private in its squad.
    function _post(Request memory q) private returns (uint256 postId) {
        postId = LibRhCalls.socialPost(q.account, q.id, q.squad, q.noteHash, q.noteLen);
        if (postId != 0) LibRhCalls.s().calls[q.id].postId = uint64(postId);
    }

    /// @dev `send_call` 120 × size (1), at most 10× that after the boost
    ///      stack and a tenth of the call's budget; a squad call pays the
    ///      squad, flat (server.js:18025-18034).
    function _openAward(Request memory q) private returns (uint256 got) {
        uint256 base = LibRhCalls.PTS_SEND_CALL;
        uint256 room = LibRhCalls.headroom(0, LibRhCalls.CALL_POINTS_CAP);
        uint256 token = uint256(uint160(q.token));
        if (q.squad == 0) {
            uint256 cap = base * LibRhCalls.OPEN_STACK_MAX;
            if (cap > room) cap = room;
            bytes32 ref = LibRhCalls.ref(LibRhCalls.TAG_CALLOPEN, q.account, token);
            got = LibRhPoints.award(q.account, RH_SEND_CALL, base, ref, cap, base);
        } else {
            bytes32 ref = LibRhCalls.ref(LibRhCalls.TAG_CALLOPEN_SQUAD, q.account, token, q.squad);
            got = LibRhCalls.squadXp(q.squad, q.account, base < room ? base : room, ref);
        }
        if (got > 0) LibRhCalls.s().calls[q.id].pointsPaid = uint32(got);
    }

    /// @dev The spam trap (server.js:18059-18067): an allowance of three or
    ///      more used up inside an hour flags the account.
    function _spamTrap(uint256 account, uint256 limit) private {
        if (limit < LibRhCalls.SPAM_MIN) return;
        (uint256[5] memory recent, uint256 used,) = LibRhCalls.window(LibRhCalls.s().callers[account], limit);
        if (used >= limit && block.timestamp - recent[used - limit] < LibRhCalls.SPAM_WINDOW) {
            LibRhCalls.flagSpam(account);
        }
    }
}
