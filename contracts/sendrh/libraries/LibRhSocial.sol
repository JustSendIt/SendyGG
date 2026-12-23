// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibDiamond} from "../../libraries/LibDiamond.sol";
import {LibSendMath} from "../../farms/libraries/LibSendMath.sol";
import {LibRhAccounts} from "./LibRhAccounts.sol";
import {
    IRhSpaces,
    IRhSpaceHooks,
    RH_SPACE_KIND_COMMUNITY,
    RH_SPACE_KIND_SQUAD,
    RH_SPACE_KIND_HOLDERS,
    rhSpaceKind
} from "../interfaces/IRhSpaces.sol";

// ----------------------------------------------------------------------
// what a post is
// ----------------------------------------------------------------------

// A post on a wall: the main Send Wall (space 0), or a community's or squad's wall.
uint8 constant RH_POST_WALL = 1;
// A question on the support board (the site's `board = 'support'`): main wall only, earns nothing.
uint8 constant RH_POST_BOARD = 2;
// A Send Call's post, made by the rhCalls module: permanent ("Send Calls are final").
uint8 constant RH_POST_CALL = 3;
// A post a module makes on an account's behalf (the site's community invite post): earns nothing.
uint8 constant RH_POST_ANNOUNCE = 4;

// Post and comment flags.
uint8 constant RH_ITEM_DELETED = 1; // its author deleted it (a tombstone)
uint8 constant RH_ITEM_HIDDEN = 2; // a moderator took it down
uint8 constant RH_ITEM_PRIVATE = 4; // written in a private space (squad, holders-only wall)
uint8 constant RH_ITEM_MEDIA = 8; // it carries a picture, GIF or video (kept off-chain)

// A reaction's bit in an account's reactions on one post.
uint8 constant RH_REACT_FIRE = 1;
uint8 constant RH_REACT_ROCKET = 2;

// Rate-limit keys: the site's `rateLimit` keys (server.js:13818), counted through
// `LibRhAccounts.rateLimit`, so another module spending the same key shares the bucket.
bytes32 constant RH_RATE_POST = "post"; // 12 per 10 min, every wall (17683, 19526, 19999)
bytes32 constant RH_RATE_REACT = "react"; // 60 per 10 min, shared with Sent It reactions (17734, 18117)
bytes32 constant RH_RATE_VOTE = "vote"; // 50 per 10 min (17772)
bytes32 constant RH_RATE_COMMENT = "cmt"; // 25 per 10 min, shared with Sent It comments (17813)
bytes32 constant RH_RATE_FOLLOW = "follow"; // 30 per minute (17862)
bytes32 constant RH_RATE_PIN = "pin"; // 60 per minute (19220)
bytes32 constant RH_RATE_WATCH = "wl"; // 60 per minute (19160)

// The word a Conviction Play's removal must carry (the site's `confirm: 'REMOVE'`, server.js:19275).
bytes32 constant RH_CONFIRM_REMOVE = "REMOVE";

/// @notice One post. Its words are off-chain: `contentHash` is keccak256(salt ‖ text).
struct RhPost {
    uint64 author; // Send ID
    uint64 createdAt;
    uint8 kind; // RH_POST_*
    uint8 flags; // RH_ITEM_*
    uint16 len; // the text's length in UTF-8 bytes, as the author declared it
    uint32 comments; // live comments
    int64 score; // Σ votes (+1 / −1)
    uint32 fire;
    uint32 rocket;
    uint64 link; // the call id of a call post, the module's id of an announcement, else 0
    uint256 space; // 0 = the main wall, else (kind << 248) | id
    bytes32 contentHash;
}

/// @notice What a new post is made of (the input of `LibRhSocial.createPost`).
struct RhPostInput {
    uint256 author;
    uint8 kind;
    uint256 link;
    uint256 space;
    uint8 flags;
    bytes32 contentHash;
    uint256 len;
    bytes32 media;
}

/// @notice One comment under a post.
struct RhComment {
    uint64 author;
    uint64 createdAt;
    uint64 post;
    uint16 len;
    uint8 flags; // RH_ITEM_DELETED is never set: members cannot delete comments (as on the site)
    bytes32 contentHash;
}

/// @notice An account's public wall counters (the site's `/api/users/:name`, server.js:17841-17844).
struct RhSocialProfile {
    uint32 posts; // live posts outside private spaces (board questions and calls included)
    uint32 wallPosts; // live posts the first-post bonus counts: no board, not in a community
    uint32 followers;
    uint32 following;
    uint32 reactionsReceived; // reactions on all its live posts, private ones too
}

/// @notice A Conviction Play: a token pinned to a wall, with its baseline.
struct RhPin {
    uint64 pinnedAt; // the first pin; never moves
    uint32 slot; // index in the account's pin list + 1
    address pair;
    uint64 baselineAt; // when the baseline was read (0 = none yet)
    address quote;
    uint112 reserveToken; // the pair's reserves at the baseline: the price is reserveQuote / reserveToken
    uint112 reserveQuote;
    uint256 priceCumulative; // the token's UQ112x112 cumulative price in the quote at `baselineAt`
}

/// @notice One watchlist entry.
struct RhWatch {
    uint64 addedAt;
    uint32 slot; // index in the account's watchlist + 1
    address token;
}

struct RhPostView {
    uint256 id;
    uint256 author;
    uint64 createdAt;
    uint8 kind;
    uint8 flags;
    uint16 len;
    uint32 comments;
    int64 score;
    uint32 fire;
    uint32 rocket;
    uint256 link;
    uint256 space;
    bytes32 contentHash;
}

struct RhCommentView {
    uint256 id;
    uint256 post;
    uint256 author;
    uint64 createdAt;
    uint8 flags;
    uint16 len;
    bytes32 contentHash;
}

struct RhSocialProfileView {
    uint256 posts;
    uint256 wallPosts;
    uint256 followers;
    uint256 following;
    uint256 reactionsReceived;
    uint256 authored; // every post it ever wrote, deleted ones included (its timeline's length)
    uint256 pins;
    uint256 watching;
}

struct RhPinView {
    address token;
    uint64 pinnedAt;
    uint64 baselineAt;
    address pair;
    address quote;
    uint112 reserveToken;
    uint112 reserveQuote;
    uint256 priceCumulative;
}

struct RhWatchView {
    address pair;
    address token;
    uint64 addedAt;
}

struct RhSocialConfigView {
    uint256 maxPostBytes;
    uint256 maxCommentBytes;
    uint256 maxTokens;
    uint256 maxPins;
    uint256 maxWatch;
    uint256 postsPage;
    uint256 commentsPage;
    uint256 watchPage;
    address pairFactory;
}

error RhSocialAlreadyInitialized();
error RhSocialUnknownBucket(bytes32 bucket);
/// @notice Nothing to post: no text and no media (or an empty comment).
error RhSocialEmpty();
error RhSocialTooLong(uint256 len, uint256 max);
/// @notice A post or comment needs its content hash.
error RhSocialNoHash();
/// @notice At most three token mentions in one text.
error RhSocialTooManyTokens(uint256 count, uint256 max);
/// @notice A token mention (or token) that is zero, repeated, or not a contract.
error RhSocialBadToken(address token);
error RhSocialBadSpace(uint256 space);
/// @notice The space's module says this account may not post (or read) there.
error RhSocialCannotPost(uint256 space, uint256 account);
/// @notice A support question goes on the main board, never in a space.
error RhSocialBoardInSpace(uint256 space);
/// @notice No such post, or it is gone, or the account may not see it (the site's 404).
error RhSocialNoPost(uint256 id);
error RhSocialNoComment(uint256 id);
error RhSocialNotAuthor(uint256 id, uint256 account);
/// @notice Send Calls are final: a call's post is never deleted.
error RhSocialCallsAreFinal(uint256 id);
/// @notice Nobody votes on their own post.
error RhSocialOwnPost(uint256 id);
/// @notice A vote is +1, −1 or 0 (clear).
error RhSocialBadVote(int8 dir);
error RhSocialSelfFollow(uint256 account);
error RhSocialTooManyPins(uint256 max);
/// @notice A Conviction Play is removed only with `confirm = "REMOVE"`.
error RhSocialConfirmRemove();
error RhSocialWatchlistFull(uint256 max);
error RhSocialNotAQuote(address quote);
/// @notice A quote token (WETH, USDG) has no baseline of its own.
error RhSocialQuoteSide(address token);
error RhSocialNoPairSource();
error RhSocialNoPair(address token, address quote);
/// @notice Only another module of the diamond (a self-call) may do this.
error RhSocialOnlyModules(address caller);
error RhSocialBadKind(uint8 kind);
error RhSocialZeroAddress();

/// @notice Events of rhSocial: what the game server indexes into feeds, bells and its content store.
interface IRhSocialEvents {
    /// @notice A post. `flags` carries RH_ITEM_PRIVATE and RH_ITEM_MEDIA; `media` is the
    ///         media file's hash (0 = none); `tokens` the token mentions.
    event RhPostCreated(
        uint256 indexed id,
        uint256 indexed author,
        uint256 indexed space,
        uint8 kind,
        uint8 flags,
        bytes32 contentHash,
        uint16 len,
        bytes32 media,
        uint256 link,
        address[] tokens
    );
    event RhPostDeleted(uint256 indexed id, uint256 indexed author);
    event RhPostHidden(uint256 indexed id, uint256 indexed author, address indexed moderator, uint8 reason);
    event RhCommentCreated(
        uint256 indexed id,
        uint256 indexed post,
        uint256 indexed author,
        uint256 postAuthor,
        bytes32 contentHash,
        uint16 len,
        address[] tokens
    );
    event RhCommentHidden(uint256 indexed id, uint256 indexed post, address indexed moderator, uint256 author, uint8 reason);
    /// @notice A reaction added (`on`) or taken back; `count` is the post's count of that kind now.
    event RhReacted(uint256 indexed post, uint256 indexed account, uint256 indexed postAuthor, bool rocket, bool on, uint32 count);
    /// @notice A vote changed from `previous` to `vote` (0 = none); `score` is the post's score now.
    event RhVoted(uint256 indexed post, uint256 indexed account, uint256 indexed postAuthor, int8 previous, int8 vote, int64 score);
    event RhFollowed(uint256 indexed follower, uint256 indexed followee, bool on, uint32 followers);
    /// @notice A Conviction Play pinned, or its missing baseline filled in (`backfill`).
    event RhPinned(
        uint256 indexed account,
        address indexed token,
        address indexed pair,
        address quote,
        uint112 reserveToken,
        uint112 reserveQuote,
        uint64 pinnedAt,
        bool backfill
    );
    /// @notice A Conviction Play removed; the event keeps its date and baseline (the site's data history).
    event RhUnpinned(
        uint256 indexed account,
        address indexed token,
        address indexed pair,
        address quote,
        uint112 reserveToken,
        uint112 reserveQuote,
        uint64 pinnedAt
    );
    event RhWatched(uint256 indexed account, address indexed pair, address indexed token, bool on);
    event RhSocialPairSourceSet(address indexed factory);
    event RhSocialQuoteSet(address indexed token, bool allowed);
}

/// @notice The Robinhood Chain v2 factory (Uniswap v2 style).
interface IRhSocialV2Factory {
    function getPair(address tokenA, address tokenB) external view returns (address);
}

/// @notice A Robinhood Chain v2 pair (Uniswap v2 style).
interface IRhSocialV2Pair {
    function token0() external view returns (address);
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    function price0CumulativeLast() external view returns (uint256);
    function price1CumulativeLast() external view returns (uint256);
}

/**
 * @title LibRhSocial
 * @notice SendRH's wall, social graph and pins (module `rhSocial`): posts,
 *         comments, votes, reactions, follows, Conviction Plays and the
 *         watchlist, with the site's rules (JustSendIt server.js).
 * @dev    Words are off-chain (owner decision 1): a post or comment is its
 *         salted hash `keccak256(salt ‖ text)`, its UTF-8 byte length as the
 *         author declares it, and its author, time, kind, parent and space.
 *         The game server keeps the words, checks them against the hash and
 *         the site's character limits, and deletes them on a takedown.
 *
 *         Rate limits are the site's `rateLimit(key, max, windowMs)`
 *         (server.js:13818-13823) with its keys and allowances, counted per
 *         account by `LibRhAccounts.rateLimit` in fixed windows (the site
 *         opens a window at the first action; here windows start on
 *         multiples of their length). Only actions that succeed count (a
 *         reverted one undoes its count); the site also counts refused
 *         attempts.
 *
 *         Point refs are the site's ref formats through `LibRhPoints.ref`:
 *         `post:<id>` is ref("post", id, 0), `react:<post>:<uid>:<kind>` is
 *         ref("react:fire" | "react:rocket", post, uid), and so on, with the
 *         Send ID as the uid.
 */
library LibRhSocial {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendrh.social")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = 0xe1d5bab90939dc46c4c6b4c2be230fbaf75382b656dd3a5f0092a3b6968b7e00;

    bytes32 internal constant MODULE = "sendrh.social";

    /// @dev 500 UTF-16 code units (the site's `slice(0, 500)`, server.js:17692) are at most 1,500 UTF-8 bytes.
    uint256 internal constant MAX_POST_BYTES = 1500;
    /// @dev 300 UTF-16 code units (server.js:17815) are at most 900 UTF-8 bytes.
    uint256 internal constant MAX_COMMENT_BYTES = 900;
    /// @dev At most three token mentions per text (`.slice(0, 3)`, server.js:2707).
    uint256 internal constant MAX_TOKENS = 3;
    /// @dev PIN_MAX (server.js:6011).
    uint256 internal constant MAX_PINS = 12;
    /// @dev The watchlist holds 500 (server.js:19164).
    uint256 internal constant MAX_WATCH = 500;
    /// @dev A feed page (`LIMIT 30`, server.js:17544, 17581).
    uint256 internal constant POSTS_PAGE = 30;
    /// @dev A comment thread page (`LIMIT 100`, server.js:17806-17807).
    uint256 internal constant COMMENTS_PAGE = 100;
    uint256 internal constant WATCH_PAGE = 100;

    /// @custom:storage-location erc7201:send.sendrh.social
    struct Storage {
        bool initialized;
        uint256 lastPost;
        uint256 lastComment;
        mapping(uint256 => RhPost) posts;
        mapping(uint256 => RhComment) comments;
        mapping(uint256 => uint256[]) postsBy; // author => post ids, oldest first
        mapping(uint256 => uint256[]) commentsOn; // post => comment ids, oldest first
        mapping(uint256 => mapping(uint256 => int8)) votes; // post => account => +1 / −1 / 0
        mapping(uint256 => mapping(uint256 => uint8)) reactions; // post => account => RH_REACT_* bits
        mapping(uint256 => RhSocialProfile) profiles;
        mapping(uint256 => mapping(uint256 => uint64)) follows; // follower => followee => since (0 = not)
        mapping(uint256 => address[]) pinList;
        mapping(uint256 => mapping(address => RhPin)) pins;
        mapping(uint256 => address[]) watchList; // account => pairs
        mapping(uint256 => mapping(address => RhWatch)) watches;
        address pairFactory;
        mapping(address => bool) quotes;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }

    // ------------------------------------------------------------------
    // rate limits
    // ------------------------------------------------------------------

    /// @notice A bucket's allowance: `max` actions per `window` seconds.
    function limitOf(bytes32 bucket) internal pure returns (uint256 max, uint256 window) {
        if (bucket == RH_RATE_POST) return (12, 10 minutes);
        if (bucket == RH_RATE_REACT) return (60, 10 minutes);
        if (bucket == RH_RATE_VOTE) return (50, 10 minutes);
        if (bucket == RH_RATE_COMMENT) return (25, 10 minutes);
        if (bucket == RH_RATE_FOLLOW) return (30, 1 minutes);
        if (bucket == RH_RATE_PIN) return (60, 1 minutes);
        if (bucket == RH_RATE_WATCH) return (60, 1 minutes);
        revert RhSocialUnknownBucket(bucket);
    }

    /// @notice Counts one action of `account` under `bucket`, refusing past the allowance.
    function spend(uint256 account, bytes32 bucket) internal {
        (uint256 max, uint256 window) = limitOf(bucket);
        LibRhAccounts.rateLimit(account, bucket, max, window);
    }

    // ------------------------------------------------------------------
    // text, tokens and spaces
    // ------------------------------------------------------------------

    /// @notice A text's declared byte length and hash. `allowEmpty` for a post carrying media.
    function checkText(bytes32 contentHash, uint256 len, uint256 max, bool allowEmpty) internal pure {
        if (contentHash == bytes32(0)) revert RhSocialNoHash();
        if (len == 0 && !allowEmpty) revert RhSocialEmpty();
        if (len > max) revert RhSocialTooLong(len, max);
    }

    /// @notice At most three distinct token mentions, each a contract on this chain.
    function checkTokens(address[] calldata tokens) internal view {
        uint256 n = tokens.length;
        if (n > MAX_TOKENS) revert RhSocialTooManyTokens(n, MAX_TOKENS);
        for (uint256 i; i < n; ++i) {
            address t = tokens[i];
            if (t == address(0) || t.code.length == 0) revert RhSocialBadToken(t);
            for (uint256 j; j < i; ++j) {
                if (tokens[j] == t) revert RhSocialBadToken(t);
            }
        }
    }

    function requireKnownSpace(uint256 space) internal pure {
        uint8 kind = rhSpaceKind(space);
        if (kind != RH_SPACE_KIND_COMMUNITY && kind != RH_SPACE_KIND_SQUAD && kind != RH_SPACE_KIND_HOLDERS) {
            revert RhSocialBadSpace(space);
        }
    }

    /// @notice One of a community's walls (public or holders-only): the site's `community_id` is set.
    function isCommunity(uint256 space) internal pure returns (bool) {
        uint8 kind = rhSpaceKind(space);
        return kind == RH_SPACE_KIND_COMMUNITY || kind == RH_SPACE_KIND_HOLDERS;
    }

    /// @notice Asks the space's module whether `account` may post there.
    function canPost(uint256 space, uint256 account) internal view returns (bool) {
        return IRhSpaces(address(this)).rhSpaceCanPost(space, account);
    }

    function isPrivate(uint256 space) internal view returns (bool) {
        return IRhSpaces(address(this)).rhSpaceIsPrivate(space);
    }

    function canRead(uint256 space, uint256 account) internal view returns (bool) {
        return IRhSpaces(address(this)).rhSpaceCanRead(space, account);
    }

    /// @notice Tells the community module about wall activity, when it listens.
    function wallHook(uint256 space, uint8 action, uint256 postId, uint256 item, uint256 actor, uint256 author) internal {
        if (!isCommunity(space)) return;
        bytes4 sel = IRhSpaceHooks.rhSpaceOnWall.selector;
        if (LibDiamond.diamondStorage().selectorToFacetAndPosition[sel].facetAddress == address(0)) return;
        IRhSpaceHooks(address(this)).rhSpaceOnWall(space, action, postId, item, actor, author);
    }

    // ------------------------------------------------------------------
    // posts
    // ------------------------------------------------------------------

    /// @notice Deleted by its author, or taken down (a taken-down call post stays: the site
    ///         keeps its row and its call and only removes the words, server.js:14011-14019).
    function gone(RhPost storage p) internal view returns (bool) {
        uint8 f = p.flags;
        if (f & RH_ITEM_DELETED != 0) return true;
        return f & RH_ITEM_HIDDEN != 0 && p.kind != RH_POST_CALL;
    }

    /// @notice A post `account` may act on: it exists, is not gone, and a private one
    ///         is the account's own or in a space it may read (the site's `postVisible`).
    function readable(uint256 id, uint256 account) internal view returns (RhPost storage p) {
        p = s().posts[id];
        if (p.createdAt == 0 || gone(p)) revert RhSocialNoPost(id);
        if (p.flags & RH_ITEM_PRIVATE != 0 && p.author != account && !canRead(p.space, account)) revert RhSocialNoPost(id);
    }

    /// @notice Writes a post and its counters.
    function createPost(RhPostInput memory input, address[] memory tokens) internal returns (uint256 id) {
        Storage storage st = s();
        id = ++st.lastPost;
        RhPost storage p = st.posts[id];
        p.author = uint64(input.author);
        p.createdAt = uint64(block.timestamp);
        p.kind = input.kind;
        p.flags = input.flags;
        p.len = uint16(input.len);
        p.link = uint64(input.link);
        if (input.space != 0) p.space = input.space;
        p.contentHash = input.contentHash;
        st.postsBy[input.author].push(id);
        RhSocialProfile storage pr = st.profiles[input.author];
        if (input.flags & RH_ITEM_PRIVATE == 0) pr.posts++;
        if (countsAsWallPost(input.kind, input.space)) pr.wallPosts++;
        emit IRhSocialEvents.RhPostCreated(
            id, input.author, input.space, input.kind, input.flags, input.contentHash, uint16(input.len), input.media, input.link, tokens
        );
    }

    /// @notice The first-post bonus counts the posts the site's predicate does
    ///         (`board IS NULL AND community_id IS NULL`, server.js:17706): wall,
    ///         squad and call posts, never board questions or community posts.
    function countsAsWallPost(uint8 kind, uint256 space) internal pure returns (bool) {
        return kind != RH_POST_BOARD && !isCommunity(space);
    }

    /// @notice A post leaves its author's counters (deleted, or taken down when it is not a call).
    function dropCounters(RhPost storage p) internal {
        RhSocialProfile storage pr = s().profiles[p.author];
        if (p.flags & RH_ITEM_PRIVATE == 0) pr.posts--;
        if (countsAsWallPost(p.kind, p.space)) pr.wallPosts--;
        pr.reactionsReceived -= p.fire + p.rocket;
    }

    function postView(uint256 id) internal view returns (RhPostView memory v) {
        RhPost storage p = s().posts[id];
        v.id = id;
        v.author = p.author;
        v.createdAt = p.createdAt;
        v.kind = p.kind;
        v.flags = p.flags;
        v.len = p.len;
        v.comments = p.comments;
        v.score = p.score;
        v.fire = p.fire;
        v.rocket = p.rocket;
        v.link = p.link;
        v.space = p.space;
        v.contentHash = p.contentHash;
    }

    function commentView(uint256 id) internal view returns (RhCommentView memory v) {
        RhComment storage c = s().comments[id];
        v.id = id;
        v.post = c.post;
        v.author = c.author;
        v.createdAt = c.createdAt;
        v.flags = c.flags;
        v.len = c.len;
        v.contentHash = c.contentHash;
    }

    // ------------------------------------------------------------------
    // pairs (Conviction Play baselines)
    // ------------------------------------------------------------------

    /// @notice The token's pair with `quote` from the configured v2 factory, and its
    ///         reserves and cumulative price now.
    function readBaseline(address token, address quote)
        internal
        view
        returns (address pair, uint112 reserveToken, uint112 reserveQuote, uint256 cumulative)
    {
        Storage storage st = s();
        if (!st.quotes[quote]) revert RhSocialNotAQuote(quote);
        if (st.quotes[token]) revert RhSocialQuoteSide(token);
        address factory = st.pairFactory;
        if (factory == address(0)) revert RhSocialNoPairSource();
        pair = IRhSocialV2Factory(factory).getPair(token, quote);
        if (pair == address(0) || pair.code.length == 0) revert RhSocialNoPair(token, quote);
        bool tokenIsZero = IRhSocialV2Pair(pair).token0() == token;
        uint32 at;
        (reserveToken, reserveQuote, at) = reservesOf(pair, tokenIsZero);
        if (reserveToken == 0 || reserveQuote == 0) revert RhSocialNoPair(token, quote);
        cumulative = tokenIsZero ? IRhSocialV2Pair(pair).price0CumulativeLast() : IRhSocialV2Pair(pair).price1CumulativeLast();
        unchecked {
            // the pair's own counterfactual, as Uniswap's `currentCumulativePrices`
            uint32 elapsed = uint32(block.timestamp) - at;
            if (elapsed != 0) cumulative += ((uint256(reserveQuote) << 112) / reserveToken) * elapsed;
        }
    }

    function reservesOf(address pair, bool tokenIsZero) internal view returns (uint112 reserveToken, uint112 reserveQuote, uint32 at) {
        (uint112 r0, uint112 r1, uint32 t) = IRhSocialV2Pair(pair).getReserves();
        (reserveToken, reserveQuote, at) = tokenIsZero ? (r0, r1, t) : (r1, r0, t);
    }

    /// @notice "Xs since you convicted" (the site's `callX(cur, pin_price)`): the price
    ///         now over the baseline, minus one, in 1e18 (+100% = 1e18).
    function pinX(RhPin storage p, address token) internal view returns (bool ok, int256 x) {
        if (p.baselineAt == 0) return (false, 0);
        (uint112 rt, uint112 rq,) = reservesOf(p.pair, IRhSocialV2Pair(p.pair).token0() == token);
        if (rt == 0 || rq == 0) return (false, 0);
        uint256 ratio = LibSendMath.mulDiv(uint256(rq) * p.reserveToken, 1e18, uint256(rt) * p.reserveQuote);
        return (true, int256(ratio) - 1e18);
    }
}
