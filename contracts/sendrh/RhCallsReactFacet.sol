// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {LibRhPoints, RH_REACT_GIVE, RH_REACT_GET, RH_COMMENT} from "./libraries/LibRhPoints.sol";
import {
    LibRhCalls,
    IRhCallsEvents,
    RhCallsNotSquadMember,
    RhCallsUnknownCall,
    RhCallsNotSender,
    RhCallsBadReaction,
    RhCallsEmptyText,
    RhCallsTextTooLong
} from "./libraries/LibRhCalls.sol";

/**
 * @title RhCallsReactFacet
 * @notice What others do on a Sent It (server.js:18110-18174): 🔥 or 🚀 on a
 *         Sender's position, and comments under it. Each acts for
 *         `LibRhAccounts.activeActor()` (a linked wallet or the operator's
 *         relay), moves no SEND or ETH, and shares the wall's `react` and
 *         `cmt` rate buckets. Both are relayable (RhCallsInit).
 */
contract RhCallsReactFacet is Guarded {
    bytes32 private constant MODULE = LibRhCalls.MODULE;

    /// @notice Toggles a reaction (1 fire, 2 rocket) on `hopper`'s Sent It on call `callId`.
    /// @return on whether the reaction is now there
    function rhHopReact(uint256 callId, uint256 hopper, uint8 kind)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (bool on)
    {
        uint256 account = LibRhAccounts.activeActor();
        if (kind != LibRhCalls.REACT_FIRE && kind != LibRhCalls.REACT_ROCKET) revert RhCallsBadReaction(kind);
        LibRhAccounts.rateLimit(account, LibRhCalls.RATE_REACT, LibRhCalls.RATE_REACT_MAX, LibRhCalls.RATE_WINDOW);
        LibRhCalls.Storage storage st = LibRhCalls.s();
        LibRhCalls.Call storage c = _callFor(callId, account);
        _requireSender(callId, hopper);
        uint8 had = st.reacted[callId][hopper][account];
        on = had & kind == 0;
        st.reacted[callId][hopper][account] = on ? had | kind : had & ~kind;
        if (on) st.reactions[callId][hopper][kind]++;
        else st.reactions[callId][hopper][kind]--;
        if (on && hopper != account) _reactPoints(callId, hopper, account, kind, c.squad);
        emit IRhCallsEvents.RhHopReacted(callId, hopper, account, kind, on);
    }

    /// @dev The post rules: `react_give` once per (Sender, reactor, kind),
    ///      `react_get` once per (Sender, reactor), and nothing to a Sender who
    ///      has left (or been paused out of) the squad (server.js:18140-18150).
    function _reactPoints(uint256 callId, uint256 hopper, uint256 account, uint8 kind, uint256 squad) private {
        bytes32 give = LibRhCalls.ref(LibRhCalls.TAG_HOPREACT, callId, hopper, account, kind);
        LibRhPoints.award(account, RH_REACT_GIVE, LibRhCalls.PTS_REACT_GIVE, give);
        if (squad != 0 && !LibRhCalls.squadCanRead(squad, hopper)) return;
        bytes32 get = LibRhCalls.ref(LibRhCalls.TAG_HOPREACTGET, callId, hopper, account);
        LibRhPoints.award(hopper, RH_REACT_GET, LibRhCalls.PTS_REACT_GET, get);
    }

    /// @notice Comments on `hopper`'s Sent It on call `callId`.
    /// @param textHash keccak256(salt ‖ text); the words live in the content store
    /// @param textLen  the text's UTF-8 length (1 to 1,200 bytes: the site's 300 code points)
    function rhHopComment(uint256 callId, uint256 hopper, bytes32 textHash, uint256 textLen)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        uint256 account = LibRhAccounts.activeActor();
        if (textHash == bytes32(0) || textLen == 0) revert RhCallsEmptyText();
        if (textLen > LibRhCalls.COMMENT_MAX_BYTES) revert RhCallsTextTooLong(textLen, LibRhCalls.COMMENT_MAX_BYTES);
        LibRhAccounts.rateLimit(account, LibRhCalls.RATE_COMMENT, LibRhCalls.RATE_COMMENT_MAX, LibRhCalls.RATE_WINDOW);
        LibRhCalls.Storage storage st = LibRhCalls.s();
        _callFor(callId, account);
        _requireSender(callId, hopper);
        id = ++st.commentCount;
        st.comments[id] = LibRhCalls.Comment({
            callId: uint64(callId),
            hopper: uint64(hopper),
            author: uint64(account),
            createdAt: uint32(block.timestamp),
            len: uint16(textLen),
            textHash: textHash
        });
        st.commentsOn[callId][hopper].push(id);
        LibRhPoints.award(account, RH_COMMENT, LibRhCalls.PTS_COMMENT, LibRhCalls.ref(LibRhCalls.TAG_HOPCOMMENT, id, 0));
        emit IRhCallsEvents.RhHopCommented(id, callId, hopper, account, textHash);
    }

    /// @dev The call, refused to an account outside its squad (the site's 404).
    function _callFor(uint256 callId, uint256 account) private view returns (LibRhCalls.Call storage c) {
        c = LibRhCalls.s().calls[callId];
        if (c.account == 0) revert RhCallsUnknownCall(callId);
        if (c.squad != 0 && !LibRhCalls.squadCanRead(c.squad, account)) revert RhCallsNotSquadMember(c.squad, account);
    }

    function _requireSender(uint256 callId, uint256 hopper) private view {
        if (LibRhCalls.s().hops[callId][hopper].flags & LibRhCalls.HOP_EXISTS == 0) revert RhCallsNotSender(callId, hopper);
    }
}
