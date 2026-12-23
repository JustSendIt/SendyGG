// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import "./libraries/LibRhCommunity.sol";
import {LibRhTokens} from "./libraries/LibRhTokens.sol";

/**
 * @title RhCommunityAdminFacet
 * @notice The owner's community levers (K11): communities run by the site
 *         itself (official ones and the open sandbox), the official flag, the
 *         gate reset for a squatted or misconfigured community, and the
 *         listed tokens (owner or moderator) that calls, Sent Its and new
 *         communities need.
 */
contract RhCommunityAdminFacet is Guarded {
    /// @notice Opens a community run by the site itself, live from the start (K11): an official one for a
    ///         real token (with its floor), or the open sandbox (`sandbox`, no gate, a synthetic address). An
    ///         official community's token is listed with it.
    function rhCommunityOwnerOpen(address token, uint8 gateKind, uint256 gateValue, bool sandbox)
        external
        onlyOwner
        returns (uint256 cid)
    {
        uint8 dec;
        uint32 flags = RH_COMM_LIVE | RH_COMM_FOUNDER_PAID;
        if (sandbox) {
            if (gateKind != RH_GATE_NONE || gateValue != 0) revert RhBadGate(gateKind, gateValue);
            flags |= RH_COMM_SANDBOX;
        } else {
            dec = LibRhCommunity.validateGate(token, gateKind, gateValue);
            flags |= RH_COMM_OFFICIAL;
        }
        cid = LibRhCommunity.open(token, 0, gateKind, gateValue, dec, flags);
        if (!sandbox) LibRhTokens.list(token);
    }

    /// @notice Flags a community official (pinned first; live at once, no founder bonus), or clears the flag.
    ///         The sandbox is never official.
    function rhCommunitySetOfficial(uint256 cid, bool official) external onlyOwner {
        RhCommunity storage c = LibRhCommunity.community(cid);
        if (LibRhCommunity.isSandbox(c)) revert RhBadGate(RH_GATE_NONE, 0);
        if (official) {
            c.flags |= RH_COMM_OFFICIAL | RH_COMM_FOUNDER_PAID;
            if (!LibRhCommunity.isLive(c)) LibRhCommunity.goLive(cid);
        } else {
            c.flags &= ~RH_COMM_OFFICIAL;
        }
        emit IRhCommunityEvents.RhCommunityOfficialSet(cid, official);
    }

    /// @notice The owner's override for a squatted or misconfigured community: a new holding floor, checked
    ///         against the same bounds as a start. Nothing else moves. Each slot is judged against the new
    ///         floor the next time it is re-read (`rhRecheck`, by anyone, or any action that leans on it), so
    ///         a 1-wei floor's dust holders lose their slots, and their 10×, one re-check each. The sandbox
    ///         keeps no gate. To take a squatter's founder bonus away as well, flag it official first
    ///         (`rhCommunitySetOfficial`), which marks the bonus paid.
    function rhCommunityOwnerReset(uint256 cid, uint8 gateKind, uint256 gateValue) external onlyOwner {
        RhCommunity storage c = LibRhCommunity.community(cid);
        if (LibRhCommunity.isSandbox(c)) revert RhBadGate(gateKind, gateValue);
        uint8 dec = LibRhCommunity.validateGate(c.token, gateKind, gateValue);
        emit IRhCommunityEvents.RhCommunityGateReset(cid, c.gateKind, c.gateValue, gateKind, gateValue);
        c.gateKind = gateKind;
        c.gateValue = gateValue;
        c.decimals = dec;
    }

    /// @notice The owner or a moderator lists a token (or takes it off): a Send Call, a Sent It and a new
    ///         community need a listed token. This curation stands in for the site's USD floors, its $100
    ///         holder proof and its IP limits, which the chain cannot hold (COMMUNITY.md, CALLS.md). A quote
    ///         asset (WETH, or a quote rhSocial prices pins in) and an address with no code are refused.
    function rhTokenSetListed(address token, bool listed) external {
        LibRhTokens.setListed(token, listed);
    }
}
