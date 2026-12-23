// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

// A space id is `(kind << 248) | id`: the kind in the top byte, the community's or
// squad's own id below it. Space 0 is the main Send Wall.
uint8 constant RH_SPACE_KIND_COMMUNITY = 1; // a community's public wall
uint8 constant RH_SPACE_KIND_SQUAD = 2; // a Send Squad's wall (private)
uint8 constant RH_SPACE_KIND_HOLDERS = 3; // a community's holders-only wall (private)

/// @notice The space id of community or squad `id` (`kind` is one of RH_SPACE_KIND_*).
function rhSpaceId(uint8 kind, uint256 id) pure returns (uint256) {
    return (uint256(kind) << 248) | (id & ((uint256(1) << 248) - 1));
}

/// @notice The kind byte of a space id (0 for the main wall).
function rhSpaceKind(uint256 space) pure returns (uint8) {
    return uint8(space >> 248);
}

/**
 * @title IRhSpaces
 * @notice What rhSocial asks the module that owns community and squad spaces
 *         (rhCommunity), through a self-call of the diamond, before it accepts
 *         a post in a space or lets an account act on a private post.
 * @dev    All are views: rhSocial calls them with STATICCALL.
 */
interface IRhSpaces {
    /// @notice May `account` post in `space` right now?
    function rhSpaceCanPost(uint256 space, uint256 account) external view returns (bool);

    /// @notice May `account` read `space`? The site's `canReadSquad` /
    ///         `canReadPrivateWall` (JustSendIt server.js:5627-5642): on a
    ///         private space it decides who, besides the author, may react to,
    ///         vote on and comment on a post there (the game server asks it
    ///         too, before it shows private words).
    function rhSpaceCanRead(uint256 space, uint256 account) external view returns (bool);

    /// @notice Is `space` private (a squad wall, or a community's holders-only
    ///         wall)? A post takes the answer when it is written, as the site's
    ///         `posts.private` column does, and keeps it.
    function rhSpaceIsPrivate(uint256 space) external view returns (bool);
}

// What happened on a community wall (the `action` of `rhSpaceOnWall`).
uint8 constant RH_WALL_POSTED = 1; // item = 0
uint8 constant RH_WALL_REACTED = 2; // item = 1 fire, 2 rocket (only when a reaction is added)
uint8 constant RH_WALL_COMMENTED = 3; // item = the comment id

/**
 * @title IRhSpaceHooks
 * @notice Optional. When the diamond serves `rhSpaceOnWall`, rhSocial calls it
 *         (a self-call, after its own state is written) for every post,
 *         added reaction and comment on a post on a community's wall (its
 *         public or its holders-only wall: kinds 1 and 3), so the
 *         community module can pay its community XP, member conviction and
 *         activity the way the site does (server.js:17752-17762, 17826-17830,
 *         20016-20018). A diamond without it skips the call.
 * @dev    `actor` did it; `author` wrote the post. A revert in the hook reverts
 *         the wall action.
 */
interface IRhSpaceHooks {
    function rhSpaceOnWall(uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author) external;
}
