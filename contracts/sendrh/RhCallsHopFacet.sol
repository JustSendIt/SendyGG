// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {LibRhPoints, RH_HOP_ON} from "./libraries/LibRhPoints.sol";
import {
    LibRhCalls,
    IRhCallsEvents,
    RhCallsNotSquadMember,
    RhCallsUnknownCall,
    RhCallsOwnCall
} from "./libraries/LibRhCalls.sol";
import {LibRhTokens} from "./libraries/LibRhTokens.sol";

/**
 * @title RhCallsHopFacet
 * @notice "Sent It" (server.js:18175-18223): an account joins someone's Send
 *         Call ("Send It!", a hop), and anyone settles a Sent It's hold bonus
 *         (`rhSettleHop`). `rhHop` acts for `LibRhAccounts.activeActor()` (a
 *         linked wallet or the operator's relay) and moves no SEND or ETH.
 *         Reactions and comments on a Sent It are in RhCallsReactFacet.
 * @dev    Only an account's first Sent It on a token is a paying position
 *         (server.js:18185-18209); it earns only while funded: the Sender's
 *         holding, read when it Sends It and again at every settle, is worth
 *         the funded minimum in WETH at the pair's observed average (the
 *         chain's stand-in for the site's USD position, CALLS.md). A Sent It
 *         needs a listed token, as a call does.
 */
contract RhCallsHopFacet is Guarded {
    bytes32 private constant MODULE = LibRhCalls.MODULE;

    // ------------------------------------------------------------------
    // Sent It (C7, C9, C10)
    // ------------------------------------------------------------------

    /// @notice "Send It!" on call `callId`. A repeat is a no-op. Only the
    ///         account's first Sent It on a token is a paying position; it
    ///         earns `hop_on` when it is funded as it is made (the holding is
    ///         worth the funded minimum at the pair's observed average), and the
    ///         hold bonus while each settle finds it funded. A Sender worth the
    ///         crew minimum takes a free crew seat. The token must be listed.
    /// @return paying whether this Sent It is the account's paying position on the token
    function rhHop(uint256 callId) external nonReentrant(MODULE) whenNotPaused(MODULE) returns (bool paying) {
        uint256 account = LibRhAccounts.activeActor();
        LibRhAccounts.rateLimit(account, LibRhCalls.RATE_HOP, LibRhCalls.RATE_HOP_MAX, LibRhCalls.RATE_WINDOW);
        LibRhCalls.Storage storage st = LibRhCalls.s();
        LibRhCalls.Call storage c = _callFor(callId, account);
        if (c.account == account) revert RhCallsOwnCall(callId);
        LibRhCalls.Hop storage h = st.hops[callId][account];
        if (h.flags & LibRhCalls.HOP_EXISTS != 0) return h.flags & LibRhCalls.HOP_PAYING != 0;
        address token = c.token;
        LibRhTokens.requireListed(token);
        paying = st.payingHop[account][token] == 0;
        h.createdAt = uint32(block.timestamp);
        h.flags = LibRhCalls.HOP_EXISTS | (paying ? LibRhCalls.HOP_PAYING : 0);
        st.senders[callId].push(account);
        uint256 got;
        bool funded;
        if (paying) {
            st.payingHop[account][token] = callId;
            _anchor(h, c.pair);
            (bool ok, uint256 held) = LibRhCalls.heldOf(account, token);
            uint256 value = ok ? LibRhCalls.holdValue(held, LibRhCalls.latestAverage(st.pairs[c.pair])) : 0;
            funded = value >= LibRhCalls.fundMin();
            if (funded) {
                h.flags |= LibRhCalls.HOP_FUNDED;
                LibRhCalls.crewSeat(callId, account, h, value);
                got = _hopAward(callId, account, c.squad);
                h.pointsPaid = uint32(got);
            }
        }
        emit IRhCallsEvents.RhHopped(callId, account, c.account, paying, funded, got);
    }

    /// @notice Settles `account`'s Sent It on call `callId` (at most 96 intervals), anyone may: reads the
    ///         Sender's holding first (funded or not, the crew seat), then pays the hold bonus of a funded,
    ///         paying Sent It for the intervals since its last settle.
    function rhSettleHop(uint256 callId, uint256 account)
        external
        nonReentrant(MODULE)
        whenNotPaused(MODULE)
        returns (uint256 steps)
    {
        return LibRhCalls.settleHop(callId, account, LibRhCalls.SETTLE_MAX_STEPS);
    }

    /// @dev The Sender's entry window opens now (observing the pair first when it may).
    function _anchor(LibRhCalls.Hop storage h, address pair) private {
        LibRhCalls.observe(pair, false);
        LibRhCalls.Pair storage p = LibRhCalls.s().pairs[pair];
        h.anchorSeq = p.count;
        h.anchorCum = LibRhCalls.tokenCumulative(p, LibRhCalls.readPair(pair));
    }

    /// @dev `hop_on` 30 × size (1), at most 10× that and a tenth of the Sender's budget (server.js:18209-18215).
    function _hopAward(uint256 callId, uint256 account, uint256 squad) private returns (uint256) {
        uint256 base = LibRhCalls.PTS_HOP_ON;
        uint256 room = LibRhCalls.headroom(0, LibRhCalls.HOP_POINTS_CAP);
        bytes32 ref = LibRhCalls.ref(LibRhCalls.TAG_HOP, account, callId);
        if (squad != 0) return LibRhCalls.squadXp(squad, account, base < room ? base : room, ref);
        uint256 cap = base * LibRhCalls.OPEN_STACK_MAX;
        if (cap > room) cap = room;
        return LibRhPoints.award(account, RH_HOP_ON, base, ref, cap, base);
    }

    /// @dev The call, refused to an account outside its squad (the site's 404).
    function _callFor(uint256 callId, uint256 account) private view returns (LibRhCalls.Call storage c) {
        c = LibRhCalls.s().calls[callId];
        if (c.account == 0) revert RhCallsUnknownCall(callId);
        if (c.squad != 0 && !LibRhCalls.squadCanRead(c.squad, account)) revert RhCallsNotSquadMember(c.squad, account);
    }

}
