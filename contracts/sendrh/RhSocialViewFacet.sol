// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import "./libraries/LibRhSocial.sol";

/**
 * @title RhSocialViewFacet
 * @notice Read side of rhSocial: posts and comments by id, bounded pages by id
 *         and by author, an account's votes and reactions, wall counters,
 *         follows, Conviction Plays with "Xs since you convicted", the
 *         watchlist, rate-limit state and the module's limits.
 * @dev    Feeds (Top = score then id, New = id, Following) are an indexer's
 *         job: it reads RhPostCreated / RhVoted / RhReacted / RhFollowed and the
 *         records here. Pages return records as they are, tombstones and
 *         taken-down posts included (see `flags`), so a page always costs the
 *         same; the client drops what it should not show. On-chain every
 *         record is public, the metadata of private-space posts too; only
 *         their words are private (the game server's store).
 */
contract RhSocialViewFacet {
    /// @notice One post. Reverts for an id never written.
    function rhSocialPostView(uint256 id) external view returns (RhPostView memory) {
        if (id == 0 || id > LibRhSocial.s().lastPost) revert RhSocialNoPost(id);
        return LibRhSocial.postView(id);
    }

    /// @notice Posts with ids below `before` (0 = from the newest), newest first,
    ///         at most 30 (the site's page).
    function rhSocialPostsBefore(uint256 before, uint256 limit) external view returns (RhPostView[] memory page) {
        uint256 last = LibRhSocial.s().lastPost;
        if (before == 0 || before > last + 1) before = last + 1;
        if (limit > LibRhSocial.POSTS_PAGE) limit = LibRhSocial.POSTS_PAGE;
        if (limit > before - 1) limit = before - 1;
        page = new RhPostView[](limit);
        for (uint256 i; i < limit; ++i) {
            page[i] = LibRhSocial.postView(before - 1 - i);
        }
    }

    /// @notice An account's posts, newest first: those at positions below `before` in
    ///         its timeline (0 = from the newest), at most 30.
    /// @return page  the posts
    /// @return next  the cursor for the following page (0 = no more)
    /// @return total how many posts it ever wrote
    function rhSocialPostsByAuthor(uint256 account, uint256 before, uint256 limit)
        external
        view
        returns (RhPostView[] memory page, uint256 next, uint256 total)
    {
        uint256[] storage ids = LibRhSocial.s().postsBy[account];
        total = ids.length;
        if (before == 0 || before > total) before = total;
        if (limit > LibRhSocial.POSTS_PAGE) limit = LibRhSocial.POSTS_PAGE;
        if (limit > before) limit = before;
        page = new RhPostView[](limit);
        for (uint256 i; i < limit; ++i) {
            page[i] = LibRhSocial.postView(ids[before - 1 - i]);
        }
        next = before - limit;
    }

    /// @notice How many posts and comments were ever written.
    function rhSocialCounts() external view returns (uint256 posts, uint256 comments) {
        LibRhSocial.Storage storage st = LibRhSocial.s();
        return (st.lastPost, st.lastComment);
    }

    /// @notice One comment. Reverts for an id never written.
    function rhSocialCommentView(uint256 id) external view returns (RhCommentView memory) {
        if (id == 0 || id > LibRhSocial.s().lastComment) revert RhSocialNoComment(id);
        return LibRhSocial.commentView(id);
    }

    /// @notice A post's comments, oldest first, from position `start`, at most 100
    ///         (the site's thread shows the first 100).
    /// @return page  the comments
    /// @return total how many were ever written under the post
    function rhSocialCommentsOf(uint256 postId, uint256 start, uint256 limit)
        external
        view
        returns (RhCommentView[] memory page, uint256 total)
    {
        uint256[] storage ids = LibRhSocial.s().commentsOn[postId];
        total = ids.length;
        if (start > total) start = total;
        if (limit > LibRhSocial.COMMENTS_PAGE) limit = LibRhSocial.COMMENTS_PAGE;
        if (limit > total - start) limit = total - start;
        page = new RhCommentView[](limit);
        for (uint256 i; i < limit; ++i) {
            page[i] = LibRhSocial.commentView(ids[start + i]);
        }
    }

    /// @notice `account`'s vote on a post (+1, −1, 0) and its reactions there.
    function rhSocialMineOn(uint256 postId, uint256 account) external view returns (int8 vote, bool fire, bool rocket) {
        LibRhSocial.Storage storage st = LibRhSocial.s();
        uint8 r = st.reactions[postId][account];
        return (st.votes[postId][account], r & RH_REACT_FIRE != 0, r & RH_REACT_ROCKET != 0);
    }

    /// @notice An account's public wall counters.
    function rhSocialProfile(uint256 account) external view returns (RhSocialProfileView memory v) {
        LibRhSocial.Storage storage st = LibRhSocial.s();
        RhSocialProfile storage p = st.profiles[account];
        v.posts = p.posts;
        v.wallPosts = p.wallPosts;
        v.followers = p.followers;
        v.following = p.following;
        v.reactionsReceived = p.reactionsReceived;
        v.authored = st.postsBy[account].length;
        v.pins = st.pinList[account].length;
        v.watching = st.watchList[account].length;
    }

    /// @notice When `follower` started following `followee` (0 = it does not).
    function rhSocialFollowSince(uint256 follower, uint256 followee) external view returns (uint64) {
        return LibRhSocial.s().follows[follower][followee];
    }

    /// @notice An account's Conviction Plays (at most 12, in no particular order).
    function rhSocialPins(uint256 account) external view returns (RhPinView[] memory list) {
        LibRhSocial.Storage storage st = LibRhSocial.s();
        address[] storage tokens = st.pinList[account];
        list = new RhPinView[](tokens.length);
        for (uint256 i; i < tokens.length; ++i) {
            list[i] = _pin(st, account, tokens[i]);
        }
    }

    /// @notice One Conviction Play (`pinnedAt` 0 = not pinned).
    function rhSocialPinOf(uint256 account, address token) external view returns (RhPinView memory) {
        return _pin(LibRhSocial.s(), account, token);
    }

    /// @notice "Xs since you convicted": the pair's price now over the baseline, minus
    ///         one, in 1e18 (+100% = 1e18). `ok` false without a baseline or liquidity.
    function rhSocialPinX(uint256 account, address token) external view returns (bool ok, int256 x) {
        return LibRhSocial.pinX(LibRhSocial.s().pins[account][token], token);
    }

    /// @notice An account's watchlist from position `start`, at most 100.
    function rhSocialWatchlist(uint256 account, uint256 start, uint256 limit)
        external
        view
        returns (RhWatchView[] memory page, uint256 total)
    {
        LibRhSocial.Storage storage st = LibRhSocial.s();
        address[] storage pairs = st.watchList[account];
        total = pairs.length;
        if (start > total) start = total;
        if (limit > LibRhSocial.WATCH_PAGE) limit = LibRhSocial.WATCH_PAGE;
        if (limit > total - start) limit = total - start;
        page = new RhWatchView[](limit);
        for (uint256 i; i < limit; ++i) {
            address pair = pairs[start + i];
            RhWatch storage w = st.watches[account][pair];
            page[i] = RhWatchView({pair: pair, token: w.token, addedAt: w.addedAt});
        }
    }

    /// @notice When `account` saved `pair` (0 = not on its watchlist).
    function rhSocialWatchingSince(uint256 account, address pair) external view returns (uint64) {
        return LibRhSocial.s().watches[account][pair].addedAt;
    }

    /// @notice An account's use of a rate-limit key now (`RH_RATE_*`).
    /// @return used    actions counted in the current window
    /// @return max     the allowance per window
    /// @return window  the window's length in seconds
    /// @return resetAt when the current window ends
    function rhSocialRateOf(uint256 account, bytes32 bucket)
        external
        view
        returns (uint256 used, uint256 max, uint256 window, uint256 resetAt)
    {
        (max, window) = LibRhSocial.limitOf(bucket);
        uint256 current = block.timestamp / window;
        used = LibRhAccounts.s().rate[account][bucket][current];
        resetAt = (current + 1) * window;
    }

    /// @notice Whether `token` is a quote token baselines may be priced in.
    function rhSocialIsQuote(address token) external view returns (bool) {
        return LibRhSocial.s().quotes[token];
    }

    function rhSocialConfig() external view returns (RhSocialConfigView memory c) {
        c.maxPostBytes = LibRhSocial.MAX_POST_BYTES;
        c.maxCommentBytes = LibRhSocial.MAX_COMMENT_BYTES;
        c.maxTokens = LibRhSocial.MAX_TOKENS;
        c.maxPins = LibRhSocial.MAX_PINS;
        c.maxWatch = LibRhSocial.MAX_WATCH;
        c.postsPage = LibRhSocial.POSTS_PAGE;
        c.commentsPage = LibRhSocial.COMMENTS_PAGE;
        c.watchPage = LibRhSocial.WATCH_PAGE;
        c.pairFactory = LibRhSocial.s().pairFactory;
    }

    function _pin(LibRhSocial.Storage storage st, uint256 account, address token) private view returns (RhPinView memory v) {
        RhPin storage p = st.pins[account][token];
        v.token = token;
        v.pinnedAt = p.pinnedAt;
        v.baselineAt = p.baselineAt;
        v.pair = p.pair;
        v.quote = p.quote;
        v.reserveToken = p.reserveToken;
        v.reserveQuote = p.reserveQuote;
        v.priceCumulative = p.priceCumulative;
    }
}
