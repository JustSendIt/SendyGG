# rhCommunity: communities, Send Squads and proposals on the diamond

The `rhCommunity` module (group "SendRH") is SendRH.com's communities (K1-K12), Send Squads (Q1-Q7) and community proposals (P1). The site's rules are the spec (JustSendIt `server.js`, cited as `S:line`). This file records where the chain keeps a rule exactly, where it adapts one and why, and what stays off-chain or SendRH.com's.

Files:
- `RhCommunityFacet.sol`: start, join, leave, `rhRecheck`.
- `RhCommunityHooksFacet.sol`: the hooks other modules (and this module's proposals) call by self-call.
- `RhCommunityAdminFacet.sol`: the owner's communities, the official flag, the gate reset, and the listed tokens.
- `RhSquadFacet.sol`: squads, membership, squad points, the owner's squads.
- `RhProposalFacet.sol`: drafts, opening, ballots, settlement.
- `RhCommunityViewFacet.sol`: community and proposal reads, and `IRhSpaces`.
- `RhSquadViewFacet.sol`: squad reads, and what rhCalls asks.
- `init/RhCommunityInit.sol`.
- `libraries/LibRhCommunity.sol`: storage `send.sendrh.community`, guard key `sendrh.community`.
- `libraries/LibRhTokens.sol`: the listed tokens, storage `send.sendrh.tokens`, shared with rhCalls (this module serves its setter and view).
- Tests: `test/sendrh/RhCommunity*.t.sol`.

## Functions

The game server may relay the functions marked **relayable**. None of them moves SEND or ETH, and nothing in this module does.

| Function | Who | What |
|---|---|---|
| `rhCommunityStart(token, gateKind, gateValue)` | account, **relayable** | starts the community for a **listed** token that is not a quote asset, with its holding floor |
| `rhCommunityJoin(id)` | account, **relayable** | joins with a verified slot, or re-verifies one |
| `rhCommunityLeave(id)` | account (no standing needed), **relayable** | leaves |
| `rhRecheck(account, space)` | anyone | re-reads one community slot or squad membership |
| `rhSquadCreate(name, bio, avatar, banner, gateToken, gateKind, gateValue)` | account, **relayable** | starts a squad |
| `rhSquadSetProfile(id, name, bio, avatar, banner)` | squad owner, **relayable** | the owner's settings (never the gate) |
| `rhSquadJoin(id)` | account, **relayable** | joins, or re-verifies a paused membership |
| `rhSquadLeave(id)` | account (no standing needed), **relayable** | leaves (not the owner) |
| `rhProposalCreate(community, textHash)` | verified member, **relayable** | drafts |
| `rhProposalWithdraw(id)` | author (no standing needed), **relayable** | withdraws an unopened draft |
| `rhProposalOpen(id)` | author, **relayable** | opens the vote |
| `rhProposalVote(id, choice)` | verified member, **relayable** | casts a final ballot: 1 yes, 2 no, 3 abstain |
| `rhProposalResolve(id)`, `rhProposalResolveDue(community)` | anyone | settles due drafts and rounds |
| `rhSpaceOnWall(...)`, `rhCommunityOnCall(...)`, `rhSpaceCredit(...)` (RhCommunityHooksFacet), `rhSquadCredit(...)` | the diamond only, never relayable | hooks for rhSocial, rhCalls and this module |
| `rhCommunityOwnerOpen(token, gateKind, gateValue, sandbox)`, `rhCommunitySetOfficial(id, on)` | owner | communities run by the site (an official one lists its token) |
| `rhCommunityOwnerReset(id, gateKind, gateValue)` | owner | a new holding floor for a squatted or misconfigured community |
| `rhTokenSetListed(token, listed)` | owner or moderator | lists a token (or takes it off): calls, Sent Its and new communities need one |
| `rhSquadOwnerOpen(...)`, `rhSquadSetOfficial(id, on)` | owner | squads run by the site |

Views:
- Spaces: `rhSpaceCanPost`, `rhSpaceIsPrivate` (IRhSpaces), and `rhSpaceCanRead`.
- Communities: `rhCommunityCount`, `rhCommunity`, `rhCommunityOfToken`, `rhCommunityMember`, `rhCommunityMembers` (pages of 200), `rhCommunitiesOf`, `rhCommunityHolds`, `rhCommunityWeekly(week)`, `rhConvictionTitle`.
- Listed tokens: `rhTokenIsListed(token)`.
- Proposals: `rhProposalCount`, `rhProposal`, `rhProposalsOf`, `rhProposalsRunning`, `rhProposalBallot`, `rhProposalCanVote`.
- Squads: `rhSquadCount`, `rhSquad`, `rhSquadOfName`, `rhSquadMember`, `rhSquadMembers`, `rhSquadMemberOf`, `rhSquadCanCall`, `rhSquadHolds`, `rhSquadWeekly`.

Pausing the module (key `sendrh.community`) stops starts, joins, squad creation and settings, drafts, openings, ballots and `rhRecheck`. Leaving, withdrawing a draft and settling keep working, and the hooks credit nothing without reverting, so a paused module never blocks a wall post or a call.

Space ids are `(kind << 248) | id`: kind 1 is a community's public wall, kind 2 a squad's wall, kind 3 a community's holders-only wall.

## Holdings

"Holds X" is read on-chain. It is the sum of `balanceOf` over the account's linked wallets (at most five). For $SEND, it also adds each wallet's SEND in the diamond's ledger.
- Each read is a STATICCALL with at most 60,000 gas and 32 bytes of return data: a token is untrusted code.
- A read that fails makes the whole holding **unreadable**, never zero, as on the site (`walletsBalanceWei` S:5162; "a failed read is 503, never you do not hold it").
- An unreadable holding refuses a start or a join. It never ends a slot.

A gate (a community's floor, a squad's gate) is `RH_GATE_TOKENS` or `RH_GATE_PCT`:
- `RH_GATE_TOKENS` is an amount in base units: more than 0 and at most 1e18 whole tokens (S:19390).
- `RH_GATE_PCT` is a share of the live `totalSupply()`, in millionths: 100 is 0.01 %, 1,000,000 is 100 % (SQUAD_GATE_PCT_MIN/MAX, S:5128). The need is `supply × value / 1e6` (`squadNeedWei`, S:5152).
- Either way, the token must answer `decimals()` (36 at most) and have a supply.
- A need of zero never passes (`needWei > 0n`).

## Rules kept exactly

### Communities

- **One per token** (K1, `token_addr UNIQUE`), and only for a listed token that is not a quote asset (see "Listed tokens" below).
  - Three starts per account per UTC day (S:19547).
  - The founder holds the floor and gets a verified slot. Or the founder is the token's `owner()` through a linked wallet: then the community is the founder's, the slot is not (S:19562-19573).
  - The founder is auto-joined, then the site's invite post goes up (`communityInvitePost`, S:4882-4904, 19584).
- **Invite posts** are real wall posts, as on the site: at the start and at going live, each once, written through rhSocial's `rhSocialModulePost(founder, RH_POST_ANNOUNCE, community, community's public wall, hash, 0)`.
  - The words are the site's fixed sentence, so the post declares no length and its hash is the template's, `keccak256(abi.encode("cinvite", community, kind))` (the site's ref `cinvite:<id>:<kind>`; kind 1 started, 2 live). The game server renders the sentence from the community's token, as the site does.
  - They earn nothing and pay no community XP: the site inserts them directly, past `awardCommunityXp`.
  - `RhCommunityInvite(community, founder, kind)` is emitted as well, for the bell.
  - As the site's `try { } catch { }`, a post never blocks the start or the join: with rhSocial not cut in or paused, only the event is left. A community the site runs itself (no founder) posts nothing.
- **Joining** (K2, `joinCommunity` S:5430-5505).
  - The floor is read fresh.
  - An account that already holds a verified slot changes nothing.
  - A de-verified member re-joining while holding re-verifies the same row: same join time, same record date for votes.
  - Joins and leaves share 30 per 10 minutes (S:19938, 19956).
- **Going live** (K4).
  - Ten verified slots take a community live.
  - The join that would make ten re-reads every other slot first. A member who no longer holds loses the slot. An unreadable one keeps it and is not counted this time (S:5446-5464).
  - Going live grants the 10× (`addLiveCommunity`) to every verified member, and posts the live invite.
  - The founder bonus is paid the first time a join finds the community live, through `award(founder, community_founder, 15000, commfound:u<founder>)`. The ref keeps it to once per account, ever (S:5492-5502).
- **Leaving** (S:19954-19967).
  - The membership row goes, with its conviction. A verified slot takes its 10× and its running ballots with it.
  - Leaving never un-goes-live and never claws back the bonus. It needs no standing.
- **The 10× and the sandbox** (K11).
  - The 10× is granted and taken back only for live, non-sandbox communities. A pending community never granted it, so dropping a slot there takes nothing (S:5664-5667).
- **Community XP** (K5, `awardCommunityXp` S:4812-4831). Only while live, once per ref. The bases: join 200, wall_post 30, wall_react_get 4, wall_comment 10, send_call 40.
  - Each kind has a daily cap of scoring events per community: 400, 300, 200 and 200.
  - One member pushes at most 250 XP into one community per day.
  - All-time XP, plus this ISO week's, which resets lazily.
- **Conviction** (`awardConviction` S:4832-4846). Verified members only, once per ref, at most 150 a day per community. The bases: join 40, wall_post 20, wall_comment 6, wall_react_give 2, send_call 30.
  - Conviction never asks for live, so a pending community's members earn it.
- **Activity** (`bumpActivity`). Live only, a 12-hour half-life. The weights: join 5 (first-ever join only), post 3, comment 1, reaction 1 (once per post, reactor and kind), opening a proposal 4. The tiers: Dormant, Warm 5, Active 25, Hot 75, Blazing 200.
- **Proposal ballots** pay community XP 4 and conviction 2 under the reaction kinds (S:19905-19906).
  - They are capped by the reaction kind's daily count.
  - They never add to that count. This is the site's quirk (inventory §17.13), kept.
- **Levels** are the site's `levelForXp`, through the shared table in `LibRhPoints.levelOf`. The conviction titles are `convictionTitleFor`.
- **The weekly board** (S:19789-19797): the week's top 20 by XP, then members, then id.

### Proposals (P1, S:2543-2674, 19847-19909, 20022-20050)

- **Drafts.**
  - Only a verified member of a live community may draft, five drafts per account per UTC day.
  - One unresolved proposal per member per community, drafts included. None while five votes run.
  - An unopened draft expires after 24 hours (`draft_never_opened`). Only its author withdraws it, and only while it is a draft.
- **Opening** (author, still verified):
  - freezes the electorate (the verified slots now) and both quorums;
  - round 1 runs 72 hours.
- **Quorum**: `quorumFor(n, q) = max(1, min(n || 1, min(q.max, max(q.min, ceil(n × q.frac)))))`, with round 1 {0.20, 5, 50} and round 2 {0.30, 6, 60}.
- **Ballots.**
  - The voter holds a verified slot and joined before the second the vote opened (the record date, strict).
  - One final ballot per round. Round 2 is a fresh ballot.
- **The tally** counts only ballots of members who still hold a slot and joined before the opening second. It is kept as a running count:
  - a lost slot takes the ballot out;
  - re-verifying the same membership puts it back;
  - a new membership never counts.
- **Settlement.**
  - Too few ballots: `expired`. No decisive ballot: `rejected`.
  - Round 1 promotes at `yes × 2 ≥ decisive`; round 2 passes at `yes × 4 ≥ decisive × 3`. Otherwise `rejected`, with the site's reason codes.
  - Tallies freeze at close. Rounds always run their full clock.
- A passed proposal executes nothing.

### Squads (Q1, Q2, Q4, Q6, S:5125-5429, 19331-19540)

- **Starting.**
  - The name matches `^[\w .\-'$&!?]{3,40}$` after trimming and collapsing. One name per owner, case-insensitive.
  - Ten squads per person in all, three per UTC day.
  - The picture and the banner are never the same upload. The creator must pass their own gate.
- **The gate is fixed forever.** The settings change the name, bio and pictures only, owner-only, 20 an hour.
- **Joining.**
  - The gate is read fresh. An already verified member changes nothing.
  - A new member is refused at 500 verified. A paused member may come back even at 500, as on the site.
- **Leaving.**
  - The owner cannot leave. Anyone else can, with no standing needed.
  - Joins and leaves share 30 per 10 minutes.
- **Pauses.** A re-check below the gate pauses the membership: the row stays and the verified count drops. Re-joining re-verifies it.
- **Squad points** (`awardSquadXp`).
  - Once per ref. Never Send Power.
  - The week rolls over lazily on the first credit of a new ISO week, keeping the old week as last week's.
  - The level follows the site's curve.
  - The weekly board shows this week's top 20 and last week's top 3.
- **The house squad.** The owner opens squads with no owner account (the site's system account).

## Adapted, and why

- **USD floors become token floors** (decision 2). The site's $100 community floor and its USD gates become the creator's choice of an amount or a % of supply, within the squad bounds above.
  - The official $SEND community's floor is 489,000 SEND: the site's $100 at 13.2M SEND per ETH and $2,700 per ETH, the inventory's conversion.
- **Listed tokens replace the site's start checks** (the lead's decision, after the 2026-10-28 reviews).
  - On the site, a 1-wei floor on a token anyone deployed cannot take a community live: starting one needs a live Dexscreener price, $500 pooled, "not quote-side" and $100 of the token held; every slot needs $100 held at a guarded price; and the per-IP limits stop one person filling ten slots. None of that can live on-chain without an oracle (decision 2). Without it, ten dust holders of a fresh token took a community live and every one of them got the 10× (the fidelity review's F1).
  - So a community can only be started for a token the owner or a moderator listed (`rhTokenSetListed`, LibRhTokens): a token people really hold and trade, the curation standing in for the price, liquidity and holder checks. A quote asset is refused outright (`RhTokenIsQuote`): rhCalls' WETH, or a quote token rhSocial prices pins in. The same list gates Send Calls and Sent Its (CALLS.md).
  - The init lists the official $SEND. `rhCommunityOwnerOpen` lists the token of the official community it opens.
  - Taking a token off the list stops new communities (and calls) on it; what exists stays.
- **The owner's override: a gate reset.** A listed token still takes the founder's floor, and a squatter may start a community with a dust floor or take one before the token's team. `rhCommunityOwnerReset(id, gateKind, gateValue)` gives the community a new floor within the same bounds. It is the minimal safe override: nothing else moves, and each slot is judged against the new floor the next time it is re-read (`rhRecheck` by anyone, or any action that leans on it), so a dust holder loses the slot and its 10× at one re-check. Closing a community instead would mean walking every member's 10× and ballots back, an unbounded loop. To take a squatter's founder bonus away too, flag the community official first (`rhCommunitySetOfficial`), which marks the bonus paid.
- **The deployer check** reads only `owner()`. A contract cannot read who deployed a token.
- **Lazy re-verification** (decision 2, K3, Q2). The site sweeps 40 slots every 10 minutes. Here:
  - every view that decides something reads the holding live: `rhSpaceCanPost`, `rhSpaceCanRead`, `rhSquadCanCall`;
  - every action that leans on a slot re-reads it: drafting, opening, voting;
  - anyone may call `rhRecheck`.
  - A draft, opening or ballot whose re-read fails **does not revert**. It ends the slot, persists that, emits `RhCommunitySlotLost`, and returns 0 or false. Otherwise the revert would undo the re-check.
  - The stored slot, the counts, the 10× and the ballots catch up at that moment. Until then, a seller's 10× and ballot stand. The game server should call `rhRecheck` when it sees a `RhWalletUnlinked` event or a sale.
- **Unlinking a wallet** pauses nothing at once (the site's `pauseSquadGatesFor` and the "last wallet" rule, S:16831-16840, 17039-17053). No stored gate read of the old wallets exists to distrust: every check reads the wallets linked now.
- **Fixed UTC days and ISO weeks** replace rolling 24-hour windows, for the daily caps, the rate limits and the starts per day, as everywhere in SendRH. A reverted transaction spends no budget: on the site, a start's attempts count, here only the started ones do.
- **The tipping join's re-read is bounded.** A pending community holds at most 30 verified slots, which only unreadable members can push it to. A join beyond that is refused (`RhPendingFull`).
- **Five running votes.** The site checks its cap when a draft is made. Here it is also checked when one opens, so a member's slot change touches at most five tallies.
- **Ties at the 20th place** of a weekly board stay with the one that reached it first. The site re-sorts every row on each read.
- **The sealed split** is presentation only. `rhProposal` shows a running round's turnout and hides its split, as the site does. Every ballot is still public in its transaction and in `RhProposalVoted`. A true seal would need commit-reveal: two transactions per ballot.
- **Round 2's clock** starts when round 1 is settled, as on the site, which settles on reads. On-chain, settlement is lazy: the next ballot or action of the community, or `rhProposalResolve` (anyone). The game server should settle at each deadline.
- **Proposal text** is one salted hash (decision 1), `textHash`. The game server checks:
  - the title (4-120 characters) and body (≤ 2,000) limits;
  - the token mentions;
  - a draft's privacy: the chain shows the draft exists, the words show only to its author.
- **Squad words.** The bio is a salted hash, and the picture and banner are content hashes in the game server's store. The squad **name** is on-chain in clear text, like a username: the directory and the one-name-per-owner rule need it. The site has no takedown for squad names either.
- **Squad members and squad privacy** (Q3, Q7). The chain lists members openly and flags squad walls private (`rhSpaceIsPrivate`). The words on a squad wall are the game server's, shown only to accounts `rhSpaceCanRead` approves. On a public chain, membership itself is public.
- **The holders-only wall** is space kind 3: private, readable and writable by verified holders who hold the floor now, never in the sandbox. Its words are the game server's, like a squad's.
- **Notifications** are events: go-live, founder bonus, slot lost, squad joined, squad paused, squad points, proposal opened. The off-chain bell builds itself from them, and computes squad level-ups from `RhSquadXp`.
- **Community XP, conviction, activity markers and squad points** go through `LibRhPoints.award` as ledger-only kinds (`commxp`, `convxp`, `commact`, `squadxp`). Refs dedupe in one place, as in the site's single `points_events` table, and none of it is Send Power.

## Off-chain, or SendRH.com's

- **The game server.** Everything here is the game server's:
  - **Words**: proposal titles and bodies, squad bios, the posts on squad and holders-only walls.
  - **Pictures.**
  - **Notifications** and their fan-out caps (200 recipients).
  - **Mutes.**
  - **Search**: the community grid's sorts, the squad directory's search and filters, and sorting the roster by conviction.
- **SendRH.com only** (decision 2):
  - **Holder snapshots** (K10): an explorer or ledger walk.
  - **Members' share of the supply** (K9): the holder ledger, and the ≥ 3-member privacy rule.
  - **The sandbox's HOOD stock quote.**
  - **Market data on cards.**
  - **USD floors and liquidity checks.**
  - **Squad conviction credit** (Q5): pins held at ≥ $20 from a pool with ≥ $2,000 liquidity.
  - **The squad lifetime tracker's USD figures.**
- **`rhProposalCanVote`** judges a round past its clock as the ballot will: the ballot settles the due round first, so a round 1 that promotes takes it in round 2 (`may`), and one that fails is closed. It uses `rhProposal`'s `dueStatus` logic.
- **Moderation** (M1-M3, M7).
  - A read-only sanction refuses every action here except leaving and withdrawing a draft, as on the site (`activeActor`).
  - Founders and squad owners have no powers over members, as on the site.
  - A takedown deletes words in the game server's store. The on-chain records stay: memberships, squads, proposals and ballots.
  - Account deletion does not exist on-chain. The game server deletes the words.
- **Impossible on-chain** (M5): the per-IP rules, which the chain cannot see:
  - two verified slots per connection;
  - the founder's connection;
  - five starts per IP;
  - the squad creation IP limit.

## What other modules need to know

- **rhSocial.**
  - `IRhSpaces` is served by `RhCommunityViewFacet`.
  - `rhSpaceOnWall` is served by `RhCommunityHooksFacet`, with rhSocial's action codes. Its refs: a post id; (post, reactor, item); a comment id.
  - The invite posts come in through `rhSocialModulePost` (RH_POST_ANNOUNCE), a self-call.
  - The holders-only wall is kind 3. To carry it, `requireKnownSpace` and `wallHook` should accept kind 3 as well as 1.
  - `rhSpaceCanPost` reads the holding now and refuses read-only accounts. `rhSpaceCanRead` answers the reading question on its own, for private spaces.
- **rhCalls.**
  - Reads the listed tokens from LibRhTokens: a call and a Sent It need one.
  - `rhSquadMemberOf(account)` lists an account's squads, paused ones included.
  - `rhSquadCanCall(squad, account)` answers whether it may call there now: verified, gate held now, not read-only.
  - `rhSquadCredit(squad, account, amount, ref)` credits squad points by self-call. The ref goes to `award` as is: use the site's refs, such as `callopen:<account>:<token>:sq<id>` and `callx:<call>:<m>`. They share one dedupe space with Send Power refs.
  - `rhCommunityOnCall(token, caller, callId)` (RhCommunityHooksFacet) scores a public call for the token's community.
  - Every hook trusts `msg.sender == address(this)`, so `setRelayable` refuses them all (ACCOUNTS.md).
- **The game server.**
  - Relays the actions marked relayable.
  - Renders the invite posts (RH_POST_ANNOUNCE with `link` = the community) from the template hash, not the content store.
  - Calls `rhRecheck` on wallet unlinks and sales.
  - Calls `rhProposalResolve` at deadlines.
  - Shows private words only after `rhSpaceCanRead`.
  - Builds bells from the events.
