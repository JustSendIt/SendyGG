// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhCommunity.sol";
import {LibRhTokens, RhTokenIsQuote} from "./libraries/LibRhTokens.sol";

/**
 * @title RhCommunityFacet
 * @notice SendRH.com's communities (K1-K12): a public fan group for one
 *         token, started from its address, live at ten verified holders.
 *         Being verified in a live community adds the site's flat 10× to
 *         Send Power (`LibRhPoints.addLiveCommunity`).
 * @dev    Holdings are read on-chain (LibRhCommunity.holding). The site's
 *         $100 floor is the community's own gate, fixed when it is started:
 *         an amount of the token or a share of its supply, within the site's
 *         squad-gate bounds (the owner's decision 2). Re-verification is lazy:
 *         `rhRecheck` (anyone, any time) and every action that leans on a
 *         slot re-read it; a read that fails decides nothing.
 *
 *         Joins, leaves and starts are social actions the game server may
 *         relay (`rhRelay`); none of them moves SEND or ETH. Leaving needs no
 *         standing (the site lets a read-only account leave). The hooks other
 *         SendRH modules call are in RhCommunityHooksFacet.
 */
contract RhCommunityFacet is Guarded {
    bytes32 private constant MODULE = LibRhCommunity.MODULE;

    // ------------------------------------------------------------------
    // members
    // ------------------------------------------------------------------

    /// @notice Starts the community for `token` with its holding floor (K1). The token must be listed
    ///         (`rhTokenSetListed`, the curation that stands in for the site's USD and liquidity checks) and not
    ///         a quote asset. The founder must hold the floor, or be the token's `owner()` through a linked
    ///         wallet (then the community is theirs but the slot is not). One community per token; three starts
    ///         per account per UTC day. The founder is auto-joined, then the site's invite post goes up on the
    ///         community's wall.
    /// @param gateKind RH_GATE_TOKENS (base units, > 0 and ≤ 1e18 whole tokens) or RH_GATE_PCT (100 = 0.01 %
    ///                 up to 1,000,000 = 100 % of totalSupply)
    function rhCommunityStart(address token, uint8 gateKind, uint256 gateValue)
        external
        whenNotPaused(MODULE)
        returns (uint256 cid)
    {
        uint256 account = LibRhAccounts.activeActor();
        LibRhCommunity.Storage storage st = LibRhCommunity.s();
        uint256 existing = st.communityOfToken[token];
        if (existing != 0) revert RhCommunityExists(token, existing);
        if (LibRhTokens.isQuote(token)) revert RhTokenIsQuote(token);
        LibRhTokens.requireListed(token);
        uint8 dec = LibRhCommunity.validateGate(token, gateKind, gateValue);
        (bool readable, bool ok, uint256 held, uint256 needed) = LibRhCommunity.passes(account, gateKind, token, gateValue);
        if (!readable) revert RhUnreadable(token);
        if (!ok && !_ownsToken(account, token)) revert RhHoldingTooLow(token, held, needed);
        LibRhAccounts.rateLimit(account, "commnew", RH_STARTS_PER_DAY, 1 days);
        cid = LibRhCommunity.open(token, account, gateKind, gateValue, dec, 0);
        LibRhCommunity.join(cid, account, ok);
        LibRhCommunity.invite(cid, RH_INVITE_STARTED);
    }

    /// @notice Joins (or re-verifies) with a verified slot (K2): the floor is read fresh (the sandbox reads
    ///         nothing). The join that would make ten re-reads every other slot first (K4).
    /// @return joined false when the account already held a verified slot
    function rhCommunityJoin(uint256 cid) external whenNotPaused(MODULE) returns (bool joined) {
        uint256 account = LibRhAccounts.activeActor();
        RhCommunity storage c = LibRhCommunity.community(cid);
        LibRhAccounts.rateLimit(account, "commjoin", RH_JOINS_PER_WINDOW, RH_JOIN_WINDOW);
        if (!LibRhCommunity.isSandbox(c)) LibRhCommunity.requirePasses(account, c.gateKind, c.token, c.gateValue);
        return LibRhCommunity.join(cid, account, true);
    }

    /// @notice Leaves a community: the membership and its conviction go; the community stays live and the
    ///         founder keeps the bonus.
    /// @return left false when the account was not a member
    function rhCommunityLeave(uint256 cid) external returns (bool left) {
        uint256 account = LibRhAccounts.actor();
        LibRhCommunity.community(cid);
        LibRhAccounts.rateLimit(account, "commjoin", RH_JOINS_PER_WINDOW, RH_JOIN_WINDOW);
        return LibRhCommunity.leave(cid, account);
    }

    /// @notice Re-reads one verified slot or squad membership (K3, Q2), for anyone: below the floor the slot
    ///         ends (a squad membership pauses); a read that fails decides nothing.
    /// @param space a community (kind 1 or 3) or squad (kind 2) space id
    /// @return standing whether the slot or membership still stands
    function rhRecheck(uint256 account, uint256 space) external whenNotPaused(MODULE) returns (bool standing) {
        (uint8 kind, uint256 id) = LibRhCommunity.splitSpace(space);
        if (kind == RH_SPACE_COMMUNITY || kind == RH_SPACE_HOLDERS) return LibRhCommunity.recheckCommunity(id, account);
        if (kind == RH_SPACE_SQUAD) return LibRhCommunity.recheckSquad(id, account);
        return false;
    }

    // ------------------------------------------------------------------
    // internals
    // ------------------------------------------------------------------

    /// @dev The site's isTokenDev without the deployer (a contract cannot read who deployed a token).
    function _ownsToken(uint256 account, address token) private view returns (bool) {
        address o = LibRhCommunity.tokenOwner(token);
        return o != address(0) && LibRhAccounts.s().accountOf[o] == account;
    }
}
