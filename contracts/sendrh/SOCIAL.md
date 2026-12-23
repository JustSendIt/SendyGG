# rhSocial: the wall, the social graph and Conviction Plays

SendRH.com's wall, follows, pins and watchlist, rebuilt as facets of the Send diamond. Module id `rhSocial` (group "SendRH", cut after `rhAccounts` and `rhPoints`), facets `RhWallFacet`, `RhGraphFacet` and `RhSocialViewFacet`, initialiser `RhSocialInit.initRhSocial`, storage `LibRhSocial` (ERC-7201 `send.sendrh.social`, pause key `sendrh.social`). The spec is the live site's code (`~/Desktop/JustSendIt`, `S` = `server.js`) and the owner's decision 1 in `DESIGN.md`: **words off-chain, proof on-chain**.

A post or comment is stored as `keccak256(salt ‖ text)`, the text's UTF-8 byte length as the author declares it, and its author, time, kind, parent and space. The game server keeps the words, checks them against the hash and the site's character limits, and deletes them on a takedown. Nothing here moves SEND or ETH.

## Functions

| Function | Who | What |
|---|---|---|
| `rhSocialPost(hash, len, media, space, board, tokens)` | account, **relayable** | A post on the Send Wall (`space` 0), a community's, holders-only or squad wall, or (`board`) a support question. Read-only refused. |
| `rhSocialDeletePost(id)` | author, **relayable** | A tombstone. Allowed while read-only (S 17720). A Send Call's post is final. |
| `rhSocialReact(id, rocket)` | account, **relayable** | Toggles 🚀 or 🔥. |
| `rhSocialVote(id, dir)` | account, **relayable** | +1, −1, or 0/the same arrow again to clear. Never on your own post. |
| `rhSocialComment(postId, hash, len, tokens)` | account, **relayable** | A comment, 1 to 900 bytes. |
| `rhSocialFollow(account)` | account, **relayable** | Follows, or unfollows. |
| `rhSocialPin(token, quote)` | account, **relayable** | A Conviction Play. With a quote token, the pair's price now is the baseline; with 0, none yet. |
| `rhSocialUnpin(token, "REMOVE")` | account, **relayable** | Takes one off. Allowed while read-only. |
| `rhSocialWatch(pair, token)` / `rhSocialUnwatch(pair)` | account, **relayable** | The watchlist. No read-only gate, as on the site. |
| `rhSocialModulePost(author, kind, link, space, hash, len)` | other modules (self-call, never relayable) | A Send Call's post (`RH_POST_CALL`, permanent) or an announcement (`RH_POST_ANNOUNCE`, the community invite post). No points, no post bucket. |
| `rhSocialHidePost(id, reason)` / `rhSocialHideComment(id, reason)` | moderator | A takedown. Final. |
| `rhSocialSetPairSource(factory)` / `rhSocialSetQuote(token, allowed)` | owner | The Robinhood Chain v2 factory and the quote tokens (WETH, USDG) baselines are priced in. |
| `rhSocialPostView`, `rhSocialPostsBefore`, `rhSocialPostsByAuthor`, `rhSocialCounts`, `rhSocialCommentView`, `rhSocialCommentsOf`, `rhSocialMineOn`, `rhSocialProfile`, `rhSocialFollowSince`, `rhSocialPins`, `rhSocialPinOf`, `rhSocialPinX`, `rhSocialWatchlist`, `rhSocialWatchingSince`, `rhSocialRateOf`, `rhSocialIsQuote`, `rhSocialConfig` | view | Records by id, pages of 30 posts (by id, by author) and 100 comments, an account's vote and reactions on a post, wall counters, pins with "Xs since you convicted", the watchlist, rate-limit use. |

## The rules kept exactly

- **Gates.** Post, react, vote, comment, follow and pin use `activeActor()` (the site's `blockReadOnly`, or the inline sanction check for pins). Delete, unpin and the watchlist use `actor()`: the site lets a read-only account do them (S 17720, 19272, 19157-19184).
- **Rate limits**, per account, with the site's keys and allowances (S 13818): `post` 12 / 10 min, shared by every wall (17683, 19526, 19999); `react` 60 / 10 min; `vote` 50 / 10 min; `cmt` 25 / 10 min; `follow` 30 / min; `pin` 60 / min; `wl` 60 / min. Delete, unpin and unwatch have none, as on the site.
- **Points** (`LibRhPoints.award`, the site's PTS and refs):
  - `post` 75 (ref `post:<id>`), except on the support board.
  - `first_post` 150, once (ref `firstpost:<uid>`), on a Send Wall post when the account's live posts outside the board and outside communities number exactly one (S 17706).
  - `react_give` 6 per (post, kind) and `react_get` 9 per (post, reactor), only on someone else's post.
  - `vote_give` 6 once per post ever, `vote_get` 12 per (post, voter) on an upvote.
  - `comment` 24, also on your own post.
  - `follow` 18 and `be_followed` 15 once per pair ever.
  - `watch_token` 15 once per pair ever.
  - Pins pay nothing.
  - Daily count caps, the boost stack and the 73,762 social day budget are `LibRhPoints`'.
- **Posts.** Text and/or media (empty with no media is refused). At most three distinct token mentions. A support question never earns and never sits in a space. A space's privacy is taken when the post is written (the site's `posts.private`).
- **Votes and reactions.** Toggles exactly as the site's. The score is Σ votes, kept by delta.
- **Private posts.** Only their author and accounts the space module lets read (`rhSpaceCanRead`, the site's `postVisible`) may react, vote or comment. Others get the same `RhSocialNoPost` as for a missing post.
- **Deleting.** Its reactions, votes and comments stop counting, as the cascade does on the site. Members cannot delete comments (no route on the site).
- **Takedowns.** A taken-down post leaves its author's counters. A taken-down Send Call post keeps its record, its call and its reactions; only its words go (S 14011-14019).
- **Wall counters** (S 17841-17844): `posts` counts live posts outside private spaces (questions and calls included), and `reactionsReceived` counts reactions on all live posts, private ones too.
- **Conviction Plays** (S 19218-19279):
  - at most 12;
  - the first pin fixes the date and a re-pin never moves it;
  - a baseline is never overwritten, only filled in when missing;
  - removal needs `confirm = "REMOVE"`.
- **The watchlist** (S 19159-19184): at most 500, and the "full" check comes before the "already there" check.
- **Site quirks kept on purpose** (the brief: exact wherever the chain can hold it):
  - `first_post`'s count includes squad posts and call posts. A member whose first post was in a squad, or a Send Call, never gets the bonus.
  - A vote call that clears nothing still pays `vote_give` once (the site awards it on every vote call).

## What differs from the site, and why

- **Byte limits.** A post is at most 1,500 UTF-8 bytes and a comment 900: the most that 500 and 300 UTF-16 code units can take. The author declares the length; the server checks the real text against the hash and against 500 / 300 characters before it shows it. The chain cannot see the words.
- **Rate-limit windows** are `LibRhAccounts.rateLimit`'s fixed windows on multiples of their length. The site opens a window at the first action. The allowance is the same. Only actions that succeed count: a reverted one undoes its count, while the site also counts refused attempts. The per-IP limits are gone (a contract sees no IP).
- **The participation gate.** It is the read-only sanction only. The $100 holder proof needs a USD price and stays SendRH.com's (decision 2).
- **Daily caps** are UTC days, not rolling 24 hours (`LibRhPoints`).
- **Refs** are `LibRhPoints.ref(tag, a, b)` of the site's formats: `post:<id>` is `ref("post", id, 0)`, `react:<p>:<u>:<kind>` is `ref("react:fire" | "react:rocket", p, u)`, and `watch:<u>:<pair>` is `ref("watch", u, uint160(pair))`.
- **Deleting is a tombstone.** The record, its hash and its events stay on the chain; the server deletes the words. A takedown is a final `hidden` flag with a reason code. The site's 140-character note lives with the server.
- **Private spaces are private in words only.** A squad or holders-only post's metadata is public on-chain: author, time, space, hash, counts and who reacted or voted. The site answers 404 so a stranger can't learn a private post exists; on-chain that masking can't exist. The words are private: the server shows them only to accounts `rhSpaceCanRead` allows.
- **The watchlist is public.** On the site it is private to the account. Its snapshot and display fields (token0/1, quote symbol) are the server's.
- **Conviction Play baselines are in the quote token, not USD.**
  - The site stores the live USD price and market cap at the first pin.
  - On-chain the baseline is the token's pair with an owner-named quote token (WETH, USDG) from the owner-set Robinhood Chain v2 factory: its reserves, and its cumulative price extrapolated to that second (for a later TWAP).
  - "Xs since you convicted" (`rhSocialPinX`) is the site's `callX(now, baseline)` on the pair's reserves now.
  - The market cap is not kept (no USD, decision 2).
  - A pin with `quote` 0 is the site's pin without a resolved price.
  - The site's two-tap ✕ stays in the client.
  - A removed pin cannot be restored by an admin (the site's data-history restore): its event keeps the date and baseline.
- **Token mentions** must be contracts on this chain. Resolving them to `$TICKER` chips, and whether a token has a priced pair, is the client's and the server's work.
- **Media** is a hash in the post's event and a flag. The file, its scrubbing and its caps are the server's (S 11646-12071).
- **Input shapes.** A vote's `dir` must be −1, 0 or +1; the site maps anything else to "clear". A reaction is `rocket` true or false; the site maps anything else to fire.
- **Feeds.**
  - Top (score, then id), New (id) and Following are built by the indexer from the events and the records. Mutes are filtered there too.
  - Views page by id and by author; a page returns tombstones too, so it costs the same every time.
  - The site shows a thread's first 100 comments; here any page can be read.
- **Moderation** is a `moderator` role named by the owner (rhAccounts), not the site's admin ids. Hides are final: the words are gone from the content store anyway.
- **Wall Style** (W12, colours and wall pictures) lives in rhAccounts (D1, D6), not here.

## What stays off-chain

| What | Where | Why |
|---|---|---|
| The words of posts, comments and notes, and private words | the game server's content store, keyed by hash | Decision 1: takedowns and erasure stay possible, and private walls stay private. A public chain cannot unpublish. |
| Media (pictures, GIFs, video, voice memos) | the server's store, by the hash in `RhPostCreated.media` | A 20 MB file is ~650,000 storage slots. Scrubbing, type and dimension checks can only run before upload. |
| Mutes | client or server account settings | Private by design, and they are only filters at read time. |
| Wall alerts (🔔) | the server's notification service | Private ("nobody else's business", S 1282). Delivery is a bell. On-chain they would publish who watches whom, and per-IP caps are impossible. |
| Reports | the server's moderation queue | Publishing who reported whom invites retaliation. A moderator's hide is the on-chain trace. |
| Search (people, tokens) | the indexer | Substring search cannot run on-chain. |
| Presence ("N Sending it") | the web server | Ephemeral and IP-based. |
| The bell (notifications) | the server, from the events | One row per recipient on-chain would cost ~9M gas per alert fan-out. A bell is private per reader. |
| Feed assembly, ordering and mute filtering | the indexer | Joins, sorting and per-viewer flags are query work. |
| The bot scanner (write velocity, copypasta) and IP anti-sybil | the server | They need the words, IPs or memory across addresses. A flag becomes a moderator's read-only sanction (rhAccounts). |
| Holder proof, USD figures, pin market caps, holding bands (X2) | SendRH.com | Decision 2: no USD price on-chain. |
| Data-history restore, account deletion | the server, for the words | Erasure is impossible on-chain. The chain's own history replaces data history. |
| SEO pages, the composer UI, permalink resolution | the web client | Presentation only. |

## For the game server and the indexer

- **Events** (`IRhSocialEvents`):
  - `RhPostCreated(id, author, space, kind, flags, contentHash, len, media, link, tokens)`;
  - `RhPostDeleted(id, author)`;
  - `RhPostHidden(id, author, moderator, reason)`;
  - `RhCommentCreated(id, post, author, postAuthor, contentHash, len, tokens)`;
  - `RhCommentHidden(id, post, moderator, author, reason)`;
  - `RhReacted(post, account, postAuthor, rocket, on, count)`;
  - `RhVoted(post, account, postAuthor, previous, vote, score)`;
  - `RhFollowed(follower, followee, on, followers)`;
  - `RhPinned(account, token, pair, quote, reserveToken, reserveQuote, pinnedAt, backfill)`;
  - `RhUnpinned(account, token, pair, quote, reserveToken, reserveQuote, pinnedAt)`;
  - `RhWatched(account, pair, token, on)`;
  - `RhSocialPairSourceSet`, `RhSocialQuoteSet`.
  - Points come as `RhPointsAwarded` from LibRhPoints.
- **The bell** (S N2):
  - reaction → `RhReacted` with `on` true, to `postAuthor` unless it is the reactor;
  - upvote → `RhVoted` with `vote` 1 and `previous` ≠ 1;
  - comment → `RhCommentCreated` to `postAuthor` (quote the first 60 code points from the content store);
  - follow → `RhFollowed` with `on` true;
  - takedown notices → `RhPostHidden` / `RhCommentHidden`.
- **Before showing words**, check the hash `keccak256(salt ‖ text)`, the declared byte length, the site's character limit (500 / 300, trimmed), and for a private post `rhSpaceCanRead(space, viewer)` (the author always sees their own). A community invite post (RH_POST_ANNOUNCE with a community `link`) has no words in the store: render the site's sentence for its template hash.

## For other modules

- **`IRhSpaces`** (`interfaces/IRhSpaces.sol`), served by rhCommunity:
  - `rhSpaceCanPost(space, account)`: before a post in a space;
  - `rhSpaceCanRead(space, account)`: before acting on a private post;
  - `rhSpaceIsPrivate(space)`: read when a post is written.
  - Space ids are `(kind << 248) | id`: kind 1 a community's public wall, 2 a squad's wall, 3 a community's holders-only wall.
- **`IRhSpaceHooks.rhSpaceOnWall(space, action, postId, item, actor, author)`**: called, when served, for posts, added reactions and comments on kinds 1 and 3. Community XP, conviction and activity are paid there.
- **`rhSocialModulePost`**: rhCalls posts a Send Call's widget post through it (`kind` RH_POST_CALL, `link` the call id, `space` the squad for a squad call). rhCommunity posts its invite announcements through it, as the site's `communityInvitePost` does: `kind` RH_POST_ANNOUNCE, the founder as author, `link` the community, `space` the community's public wall (kind 1), once when the community is started and once when it goes live. Their words are the site's fixed sentence, so `len` is 0 and the hash is the template's, `keccak256(abi.encode("cinvite", community, kind))` with kind 1 started, 2 live; the game server renders the sentence from the community's token. They earn nothing and pay no community XP (no wall hook runs). It is a self-call only and never relayable: `setRelayable` refuses it (ACCOUNTS.md).
- **Shared rate keys**: Sent It reactions and comments share the site's `react` (60 / 10 min) and `cmt` (25 / 10 min) buckets with the wall. Spend them with `LibRhAccounts.rateLimit(account, RH_RATE_REACT | RH_RATE_COMMENT, …)` and the same allowance.
- **Pins for squad conviction** (Q5): `rhSocialPinOf(account, token)` and `rhSocialPinX(account, token)` give the date, the baseline and the Xs.
