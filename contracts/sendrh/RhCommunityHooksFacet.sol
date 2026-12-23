// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibGuard} from "../libraries/LibGuard.sol";
import "./libraries/LibRhCommunity.sol";
import {RH_WALL_POSTED, RH_WALL_REACTED, RH_WALL_COMMENTED} from "./interfaces/IRhSpaces.sol";

/**
 * @title RhCommunityHooksFacet
 * @notice The hooks the other SendRH modules (and this module's proposals)
 *         call by self-call: rhSocial's wall activity on a community wall,
 *         rhCalls' public calls on a community's token, and the proposals'
 *         own credits. Each pays the community XP, member conviction and
 *         activity the site pays. Only the diamond may call them (never the
 *         relay: `setRelayable` refuses them), and while the module is paused
 *         they credit nothing and never revert, so a pause never blocks a
 *         wall post or a call.
 */
contract RhCommunityHooksFacet {
    bytes32 private constant MODULE = LibRhCommunity.MODULE;

    /// @notice rhSocial's wall hook (IRhSpaceHooks): a post, an added reaction or a comment on a post in a
    ///         community space pays the community XP, member conviction and activity the site pays
    ///         (server.js:17752-17762, 17826-17830, 20016-20020). Only the diamond may call it; while the module
    ///         is paused it credits nothing and never reverts.
    /// @param action RH_WALL_POSTED (item 0), RH_WALL_REACTED (item 1 fire, 2 rocket) or RH_WALL_COMMENTED
    ///               (item = the comment id)
    /// @param actor  who did it; `author` wrote the post (a reaction's community XP is the author's)
    function rhSpaceOnWall(uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author)
        external
    {
        LibRhCommunity.requireSelfCall();
        if (LibGuard.s().paused[MODULE]) return;
        if (action == RH_WALL_POSTED) {
            LibRhCommunity.credit(space, RH_ACT_POST, actor, author, keccak256(abi.encode("post", postId)));
        } else if (action == RH_WALL_REACTED) {
            LibRhCommunity.credit(space, RH_ACT_REACT, actor, author, keccak256(abi.encode("react", postId, actor, item)));
        } else if (action == RH_WALL_COMMENTED) {
            LibRhCommunity.credit(space, RH_ACT_COMMENT, actor, author, keccak256(abi.encode("comment", item)));
        }
    }

    /// @notice rhCalls' hook: a public Send Call on a token with a community scores for that community when the
    ///         caller holds a verified slot in a live one (server.js:18036-18043): community XP 40, conviction
    ///         30, once per call. Only the diamond may call it; paused, it credits nothing.
    function rhCommunityOnCall(address token, uint256 caller, uint256 callId) external {
        LibRhCommunity.requireSelfCall();
        if (LibGuard.s().paused[MODULE]) return;
        uint256 cid = LibRhCommunity.s().communityOfToken[token];
        if (cid == 0) return;
        LibRhCommunity.credit(
            LibRhCommunity.spaceId(RH_SPACE_COMMUNITY, cid), RH_ACT_CALL, caller, caller, keccak256(abi.encode("call", callId))
        );
    }

    /// @notice This module's own credits (proposal ballots and openings, from RhProposalFacet). Only the
    ///         diamond may call it.
    function rhSpaceCredit(uint256 space, uint8 action, uint256 actor, uint256 author, bytes32 ref) external {
        LibRhCommunity.requireSelfCall();
        if (LibGuard.s().paused[MODULE]) return;
        LibRhCommunity.credit(space, action, actor, author, ref);
    }
}
