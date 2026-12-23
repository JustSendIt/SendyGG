# SendRH on the diamond

SendRH.com's features, rebuilt as modules of the Send diamond (group **"SendRH"**), and played in Sendy Universe as a new region, Send Town. The website's rules are the spec. The four inventories in the session scratchpad (`sendrh/inventory-{identity,social,arcade,market}.md`) hold every rule with its file:line in `~/Desktop/JustSendIt`. A rule the chain can hold works exactly as it does there.

## The owner's decisions (2026-10-28)

1. **Words off-chain, proof on-chain.** A post, comment, call note, bio or proposal is stored on-chain as a salted hash (`keccak256(salt ‖ text)`) with its author, time, kind and parent. The words live in the game server's content store, which checks the hash. Moderators can truly delete words, and private squad walls stay private: the server shows them only to members the chain lists.
2. **Facts the chain can't read stay on the website.** Anything that needs USD prices, outside APIs, other chains, log history or snapshots of real-$SEND holders stays a SendRH.com feature, and the game links to it. That covers the scanner, tracker, charts, market data, Send API and data keys, bundlers, block 0, holder ledger, holder boost, OG tiers, Diamond Hands, the $100 holder proof, swap rewards, and USD figures on calls. No oracle is added. (Since 2026-12-10 the game's Trading Desk shows a few of SendRH.com's public market figures, read by the game server, `game/sendrh/market.mjs`: to look at only. No contract reads them.)
3. **Rocket Run: live cash-out, sealed seed.** The game server's operator commits a seed hash before a flight. The player launches and cashes out on-chain, and the operator reveals the seed. If no reveal comes within the timeout, the flight counts in the player's favour. (Retired by the owner on 2026-12-13: ARCADE.md, "Retired".)
4. **Wallets plus server-vouched email.** A wallet account is self-sovereign. An email account is created by the operator (the server checked the password and 2FA) and can link wallets with each wallet's EIP-712 consent.

## How it is put together

- **Accounts (`LibRhAccounts`).** Every SendRH action is done by an account (its Send ID, numbered in joining order), never by a bare address. `LibRhAccounts.actor()` resolves who is acting:
  - `msg.sender` is a wallet linked to an account: that account; or
  - the call came through `rhRelay(accountId, call)` from an operator: that account (noted for the one self-call, cleared after).
- **Relaying.** The operator (the game server) relays an account's social actions: posts, reactions, votes, follows, check-ins, joins. Taps cost the player no pop-up, the way social apps work. Only selectors the owner marked relayable can be relayed. Money never moves through the relay: anything that takes SEND or ETH is signed by the player's own wallet.
- **Roles** are set by the owner:
  - `operator`: relays, vouches for email accounts (and, until Rocket Run retired, committed and revealed its seeds);
  - `moderator`: hides content, restricts accounts, issues strikes.
- **Points (`LibRhPoints.award`).** "Send Power" is soulbound: separate storage, never ERC-6909, never transferable. It follows the site's `awardPoints`:
  - per-kind base and daily count cap, as fixed UTC-day buckets in place of rolling 24 hours;
  - a ref for dedupe, so a capped-to-zero award still spends its ref;
  - the additive boost stack (community, arcade, weekly prize; the website-only inputs are left out);
  - the per-event clamp of 73,762 and the social day budget of 73,762.
- **Levels and titles** come from the site's `xpForLevel` table, precomputed.
- **Read-only restrictions** (strikes, moderator restrict, buy-out) are a mapping every write checks through `LibRhAccounts.requireActive(account)`.
- **Listed tokens (`LibRhTokens`).** A Send Call, a Sent It and a new community take only a token the owner or a moderator listed. The site keeps a self-owned pool or a 1-wei community floor from paying out with USD floors, the $100 holder proof and per-IP limits, none of which can be on-chain (decision 2); curation replaces them (CALLS.md, COMMUNITY.md).
- **Gas.** Wallet users pay their own. Relayed actions are paid by the operator, bounded by per-account daily caps from the site's rate limits.
- **Storage.** ERC-7201 namespaces `send.sendrh.<id>`, guard keys `sendrh.<id>`, facets `contracts/sendrh/`, tests `test/sendrh/`.

## Modules

| Module id | Facets | Website features |
|---|---|---|
| `rhAccounts` | RhAccountsFacet, RhAccountsViewFacet, RhModerationFacet | A1 accounts + usernames, A5 wallet sign-up, A6 linking (5 wallets), A4/A9 email accounts (vouched), B1 age gate, B2 invites, B3 admin codes, B4 Send IDs, B9/B10 strikes, read-only, buy-out, D1 profile (hashes), D6 Wall Style, roles, relay |
| `rhPoints` | RhPointsFacet, RhPointsViewFacet, RhPointsGameFacet, RhPointsSiteFacet | C1 Send Power, C2 levels and titles, C3 the boost stack (on-chain inputs), C8 daily check-in, C9 decay (lazy), C13 Biggest Sender weekly race (bucketed, bounded top 10), C14 all-time board, C16 the 100 eggs (commit-reveal); Send Power from every module of the world (POINTS.md) and the diamond's side of the bridge with SendRH.com (SENDPOWER-BRIDGE.md) |
| `rhSocial` | RhWallFacet, RhGraphFacet, RhSocialViewFacet | W1–W10 the wall (posts, comments, votes, reactions, support board, profile timeline), W12 Wall Style, G1 follows, X1 Conviction Plays (pins), X3 watchlist |
| `rhCommunity` | RhCommunityFacet, RhSquadFacet, RhProposalFacet, RhCommunityViewFacet | K1–K12 communities (the parts without USD or holder snapshots), Q1–Q6 Send Squads (gates as SEND amounts or % of supply, read on-chain), P1 two-round proposals |
| `rhCalls` | RhCallsFacet, RhCallsViewFacet | C1–C10 Send Calls and Sent It: entry and exit from the token's Robinhood v2 pair through cumulative-price observations (no USD); the X ladder settles lazily |
| `rhArcade` | RhArcadeFacet, RhArcadeViewFacet | Just Spin It as a free pure view; Rocket Run (sealed seed), its Rocket Riders board, totals and boost, retired 2026-12-13 (ARCADE.md) |

## Off-chain, in the game server

- Words (the content store, keyed by hash, moderation delete, private visibility checked against on-chain membership).
- Email and password with 2FA.
- The operator key (testnet-only, like the cast's).
- Rocket Run seeds (retired: none are made any more).
- Notifications (indexed from events).
- Search, media, and mutes.

## Website-only

Listed in decision 2, plus SEO pages, Google Analytics, Sendy's AI chat, and the cosmetic extras (sounds, cursor, matrix rain).
