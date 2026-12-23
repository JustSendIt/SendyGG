// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

import {Guarded} from "../libraries/Guarded.sol";
import {LibRhAccounts} from "./libraries/LibRhAccounts.sol";
import {
    LibRhPoints,
    RH_POST,
    RH_FIRST_POST,
    RH_COMMENT,
    RH_REACT_GIVE,
    RH_REACT_GET,
    RH_VOTE_GIVE,
    RH_VOTE_GET,
    RH_BASE_POST,
    RH_BASE_FIRST_POST,
    RH_BASE_COMMENT,
    RH_BASE_REACT_GIVE,
    RH_BASE_REACT_GET,
    RH_BASE_VOTE_GIVE,
    RH_BASE_VOTE_GET
} from "./libraries/LibRhPoints.sol";
import {RH_WALL_POSTED, RH_WALL_REACTED, RH_WALL_COMMENTED} from "./interfaces/IRhSpaces.sol";
import "./libraries/LibRhSocial.sol";

/**
 * @title RhWallFacet
 * @notice SendRH's walls (module `rhSocial`): posting on the Send Wall, on a
 *         community's or squad's wall and on the support board, deleting,
 *         reactions 🔥/🚀, up/down votes, comments, and moderators taking
 *         content down. The rules are the site's (JustSendIt server.js).
 * @dev    Words stay off-chain. A post or comment is `keccak256(salt ‖ text)`
 *         plus the text's UTF-8 byte length, which the author declares; the
 *         game server checks the real text against both (and against the
 *         site's 500- and 300-character limits) before it shows the words.
 *         Media (pictures, GIFs, video) is a hash in the event; the file
 *         lives in the game server's store.
 *
 *         Every account action goes through `LibRhAccounts.actor()` or
 *         `activeActor()`, so a wallet of the account or the operator's relay
 *         may send it; the module's init marks them relayable. The site's
 *         per-account rate limits bound what the operator relays.
 *
 *         Pause (key `sendrh.social`) stops new posts, comments, reactions and
 *         votes; deleting your own post and moderation keep working.
 */
contract RhWallFacet is Guarded {
    bytes32 private constant MODULE = LibRhSocial.MODULE;

    // ------------------------------------------------------------------
    // posting (W2, W4, W9)
    // ------------------------------------------------------------------

    /// @notice Posts on the Send Wall (`space` 0), on a community's or squad's wall,
    ///         or (`board`) asks a question on the support board.
    /// @dev    The site's `POST /api/posts` (server.js:17680-17713), community and squad
    ///         posts (20000-20020, 19516-19540). Read-only accounts are refused; 12 posts
    ///         per 10 minutes on one shared bucket, wherever they are written.
    ///         Pays `post` 75 (ref `post:<id>`) except on the board, and `first_post` 150
    ///         once (ref `firstpost:<uid>`) on the Send Wall when it is the account's only
    ///         live post the site's predicate counts. A space is asked through
    ///         `IRhSpaces.rhSpaceCanPost`, and a private space makes a private post.
    /// @param contentHash keccak256(salt ‖ text); the server stores the words
    /// @param len   the text's length in UTF-8 bytes (≤ 1,500); 0 only with media
    /// @param media the media file's hash, 0 for none (the file stays off-chain)
    /// @param tokens at most three distinct token mentions (contracts), the site's $TICKER chips
    function rhSocialPost(bytes32 contentHash, uint256 len, bytes32 media, uint256 space, bool board, address[] calldata tokens)
        external
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        uint256 me = LibRhAccounts.activeActor();
        LibRhSocial.spend(me, RH_RATE_POST);
        LibRhSocial.checkText(contentHash, len, LibRhSocial.MAX_POST_BYTES, media != bytes32(0));
        LibRhSocial.checkTokens(tokens);
        RhPostInput memory input;
        input.author = me;
        input.kind = board ? RH_POST_BOARD : RH_POST_WALL;
        input.space = space;
        input.flags = _flags(me, space, board, media);
        input.contentHash = contentHash;
        input.len = len;
        input.media = media;
        id = LibRhSocial.createPost(input, tokens);
        if (board) return id; // a question earns no Send Power (server.js:17697-17702)
        LibRhPoints.award(me, RH_POST, RH_BASE_POST, LibRhPoints.ref("post", id, 0));
        if (space == 0 && LibRhSocial.s().profiles[me].wallPosts == 1) {
            LibRhPoints.award(me, RH_FIRST_POST, RH_BASE_FIRST_POST, LibRhPoints.ref("firstpost", me, 0));
        }
        LibRhSocial.wallHook(space, RH_WALL_POSTED, id, 0, me, me);
    }

    /// @dev Where a post goes: the main wall, or a space its module lets the account post in.
    function _flags(uint256 me, uint256 space, bool board, bytes32 media) private view returns (uint8 flags) {
        if (media != bytes32(0)) flags = RH_ITEM_MEDIA;
        if (space == 0) return flags;
        if (board) revert RhSocialBoardInSpace(space);
        LibRhSocial.requireKnownSpace(space);
        if (!LibRhSocial.canPost(space, me)) revert RhSocialCannotPost(space, me);
        if (LibRhSocial.isPrivate(space)) flags |= RH_ITEM_PRIVATE;
    }

    /// @notice A post another module makes for `author`: a Send Call's post (`kind`
    ///         RH_POST_CALL, `link` = the call id), which is permanent, or an
    ///         announcement (RH_POST_ANNOUNCE, the site's community invite post).
    ///         Neither earns points nor spends the author's post bucket.
    /// @dev    Self-calls only (`msg.sender` is the diamond), and never relayable:
    ///         the calling module has already checked its own rules. A space's
    ///         privacy is read as for any post; whether the author may post there
    ///         is the calling module's question.
    function rhSocialModulePost(uint256 author, uint8 kind, uint256 link, uint256 space, bytes32 contentHash, uint256 len)
        external
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        if (msg.sender != address(this)) revert RhSocialOnlyModules(msg.sender);
        if (kind != RH_POST_CALL && kind != RH_POST_ANNOUNCE) revert RhSocialBadKind(kind);
        LibRhAccounts.requireExists(author);
        LibRhSocial.checkText(contentHash, len, LibRhSocial.MAX_POST_BYTES, true);
        RhPostInput memory input;
        input.author = author;
        input.kind = kind;
        input.link = link;
        input.space = space;
        if (space != 0) {
            LibRhSocial.requireKnownSpace(space);
            if (LibRhSocial.isPrivate(space)) input.flags = RH_ITEM_PRIVATE;
        }
        input.contentHash = contentHash;
        input.len = len;
        id = LibRhSocial.createPost(input, new address[](0));
    }

    // ------------------------------------------------------------------
    // deleting (W5)
    // ------------------------------------------------------------------

    /// @notice Deletes your own post: a tombstone, so feeds and the server drop it
    ///         and the server deletes its words. A Send Call's post is final.
    /// @dev    The site's `DELETE /api/posts/:id` (server.js:17720-17729) needs only a
    ///         sign-in, so a read-only account may still delete. Its reactions, votes
    ///         and comments stop counting (the site deletes them with the post).
    function rhSocialDeletePost(uint256 id) external {
        uint256 me = LibRhAccounts.actor();
        RhPost storage p = LibRhSocial.s().posts[id];
        if (p.createdAt == 0 || LibRhSocial.gone(p)) revert RhSocialNoPost(id);
        if (p.author != me) revert RhSocialNotAuthor(id, me);
        if (p.kind == RH_POST_CALL) revert RhSocialCallsAreFinal(id);
        p.flags |= RH_ITEM_DELETED;
        LibRhSocial.dropCounters(p);
        emit IRhSocialEvents.RhPostDeleted(id, me);
    }

    // ------------------------------------------------------------------
    // reactions (W7)
    // ------------------------------------------------------------------

    /// @notice Toggles your 🚀 (`rocket`) or 🔥 reaction on a post.
    /// @dev    The site's `POST /api/posts/:id/react` (server.js:17730-17767): read-only
    ///         refused, 60 per 10 minutes. Adding one to someone else's post pays
    ///         `react_give` 6 (ref `react:<post>:<uid>:<kind>`) and the author
    ///         `react_get` 9 (ref `reactget:<post>:<uid>`, once per reactor whatever
    ///         the kind), so toggling never pays twice.
    /// @return on    whether your reaction is now there
    /// @return count the post's count of that reaction now
    function rhSocialReact(uint256 id, bool rocket) external whenNotPaused(MODULE) returns (bool on, uint32 count) {
        uint256 me = LibRhAccounts.activeActor();
        LibRhSocial.spend(me, RH_RATE_REACT);
        RhPost storage p = LibRhSocial.readable(id, me);
        (on, count) = _toggle(p, id, me, rocket);
        if (!on) return (on, count);
        uint256 author = p.author;
        if (author != me) {
            bytes32 tag = rocket ? bytes32("react:rocket") : bytes32("react:fire");
            LibRhPoints.award(me, RH_REACT_GIVE, RH_BASE_REACT_GIVE, LibRhPoints.ref(tag, id, me));
            LibRhPoints.award(author, RH_REACT_GET, RH_BASE_REACT_GET, LibRhPoints.ref("reactget", id, me));
        }
        LibRhSocial.wallHook(p.space, RH_WALL_REACTED, id, rocket ? RH_REACT_ROCKET : RH_REACT_FIRE, me, author);
    }

    function _toggle(RhPost storage p, uint256 id, uint256 me, bool rocket) private returns (bool on, uint32 count) {
        LibRhSocial.Storage storage st = LibRhSocial.s();
        uint8 bit = rocket ? RH_REACT_ROCKET : RH_REACT_FIRE;
        uint8 mine = st.reactions[id][me];
        on = mine & bit == 0;
        st.reactions[id][me] = on ? mine | bit : mine & ~bit;
        RhSocialProfile storage author = st.profiles[p.author];
        if (rocket) count = on ? ++p.rocket : --p.rocket;
        else count = on ? ++p.fire : --p.fire;
        if (on) author.reactionsReceived++;
        else author.reactionsReceived--;
        emit IRhSocialEvents.RhReacted(id, me, p.author, rocket, on, count);
    }

    // ------------------------------------------------------------------
    // votes (W6)
    // ------------------------------------------------------------------

    /// @notice Votes a post up (`dir` 1) or down (−1); the same arrow again, or 0, clears it.
    /// @dev    The site's `POST /api/posts/:id/vote` (server.js:17768-17800): read-only
    ///         refused, 50 per 10 minutes, never on your own post. `vote_give` 6 is
    ///         paid once per post ever (ref `vote:<post>:<uid>`, on any vote call, as
    ///         the site does), and `vote_get` 12 to the author when the vote is up
    ///         (ref `voteget:<post>:<uid>`).
    /// @return vote  your vote now
    /// @return score the post's score now
    function rhSocialVote(uint256 id, int8 dir) external whenNotPaused(MODULE) returns (int8 vote, int64 score) {
        uint256 me = LibRhAccounts.activeActor();
        LibRhSocial.spend(me, RH_RATE_VOTE);
        if (dir < -1 || dir > 1) revert RhSocialBadVote(dir);
        RhPost storage p = LibRhSocial.readable(id, me);
        uint256 author = p.author;
        if (author == me) revert RhSocialOwnPost(id);
        LibRhSocial.Storage storage st = LibRhSocial.s();
        int8 prev = st.votes[id][me];
        vote = dir == 0 || dir == prev ? int8(0) : dir;
        score = p.score;
        if (vote != prev) {
            st.votes[id][me] = vote;
            score += int64(vote) - int64(prev);
            p.score = score;
        }
        emit IRhSocialEvents.RhVoted(id, me, author, prev, vote, score);
        LibRhPoints.award(me, RH_VOTE_GIVE, RH_BASE_VOTE_GIVE, LibRhPoints.ref("vote", id, me));
        if (vote == 1) LibRhPoints.award(author, RH_VOTE_GET, RH_BASE_VOTE_GET, LibRhPoints.ref("voteget", id, me));
    }

    // ------------------------------------------------------------------
    // comments (W8)
    // ------------------------------------------------------------------

    /// @notice Comments on a post.
    /// @dev    The site's `POST /api/posts/:id/comments` (server.js:17811-17833): read-only
    ///         refused, 25 per 10 minutes, 1 to 900 UTF-8 bytes (300 characters, checked
    ///         by the server against the words), at most three token mentions. Pays
    ///         `comment` 24 (ref `comment:<id>`), on your own post too. Comments cannot
    ///         be deleted by their authors, as on the site.
    function rhSocialComment(uint256 postId, bytes32 contentHash, uint256 len, address[] calldata tokens)
        external
        whenNotPaused(MODULE)
        returns (uint256 id)
    {
        uint256 me = LibRhAccounts.activeActor();
        LibRhSocial.spend(me, RH_RATE_COMMENT);
        LibRhSocial.checkText(contentHash, len, LibRhSocial.MAX_COMMENT_BYTES, false);
        LibRhSocial.checkTokens(tokens);
        RhPost storage p = LibRhSocial.readable(postId, me);
        LibRhSocial.Storage storage st = LibRhSocial.s();
        id = ++st.lastComment;
        RhComment storage c = st.comments[id];
        c.author = uint64(me);
        c.createdAt = uint64(block.timestamp);
        c.post = uint64(postId);
        c.len = uint16(len);
        c.contentHash = contentHash;
        st.commentsOn[postId].push(id);
        p.comments++;
        emit IRhSocialEvents.RhCommentCreated(id, postId, me, p.author, contentHash, uint16(len), tokens);
        LibRhPoints.award(me, RH_COMMENT, RH_BASE_COMMENT, LibRhPoints.ref("comment", id, 0));
        LibRhSocial.wallHook(p.space, RH_WALL_COMMENTED, postId, id, me, p.author);
    }

    // ------------------------------------------------------------------
    // moderation (M2, the parts that act on content)
    // ------------------------------------------------------------------

    /// @notice A moderator takes a post down. Its words are deleted in the game
    ///         server's content store; on-chain the post is flagged hidden for good.
    /// @dev    As the site's takedown (server.js:16606-16652, `takeDownPost` 14011-14019):
    ///         a post leaves its author's counters, but a Send Call's post keeps its
    ///         record and its call, and only its words go. `reason` is a code the
    ///         server explains (the site's note is off-chain).
    function rhSocialHidePost(uint256 id, uint8 reason) external {
        LibRhAccounts.requireModerator();
        RhPost storage p = LibRhSocial.s().posts[id];
        if (p.createdAt == 0 || p.flags & (RH_ITEM_DELETED | RH_ITEM_HIDDEN) != 0) revert RhSocialNoPost(id);
        p.flags |= RH_ITEM_HIDDEN;
        if (p.kind != RH_POST_CALL) LibRhSocial.dropCounters(p);
        emit IRhSocialEvents.RhPostHidden(id, p.author, msg.sender, reason);
    }

    /// @notice A moderator takes a comment down (its words are deleted off-chain).
    function rhSocialHideComment(uint256 id, uint8 reason) external {
        LibRhAccounts.requireModerator();
        LibRhSocial.Storage storage st = LibRhSocial.s();
        RhComment storage c = st.comments[id];
        if (c.createdAt == 0 || c.flags & RH_ITEM_HIDDEN != 0) revert RhSocialNoComment(id);
        c.flags |= RH_ITEM_HIDDEN;
        RhPost storage p = st.posts[c.post];
        if (p.comments > 0) p.comments--;
        emit IRhSocialEvents.RhCommentHidden(id, c.post, msg.sender, c.author, reason);
    }
}
