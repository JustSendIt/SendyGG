# The Send Power bridge: SendRH.com and the diamond

SendRH.com and the Send world are to show **one Send Power per person**, with the diamond as the record once it is on mainnet (game/UNIVERSE.md §11).

**Status.**
- The diamond's side is built and tested: `RhPointsSiteFacet` (`rhSiteAward`, the batch, the one-time import) in the `rhPoints` module.
- The website is unchanged. Its side, described here, needs the owner's go-ahead and a diamond on Robinhood Chain mainnet; neither exists yet.
- This plan was written from the site's code only (`~/Desktop/JustSendIt/server.js`, cited `S:line`). No site data was read.

## The diamond's side

### Posting the site's awards

`rhSiteAward(account, kind, base, siteRef)` and `rhSiteAwardBatch(awards)` (up to 100 per transaction).

- **Who.** An operator the owner named (`rhSetOperator`). Pause key `sendrh.site`.
- **Which kinds.** Only kinds the diamond already knows and the owner opened to the site, each with the largest base the site may post (`rhSetSiteKind`). Game kinds never: only the game pays them. The init opens the site's 20 Send Power kinds:
  - the fixed-base kinds at their `PTS` base (S:2306): `post` 75, `comment` 24, `daily` 60, and so on;
  - `send_call` and `hop_on` at 10× their base (a call's size on the site);
  - `call_x`, `call_hold` and `hop_hold` at the event clamp, 73,762.

  The ledger-only kinds (`commxp`, `convxp`, `commact`, `squadxp`, `decay`) stay closed: they are the communities' and squads' own ledgers, never Send Power. `swap` and `track_wallet` are not configured at all (POINTS.md, "Website-only").
- **Which rules.** Every post pays through `LibRhPoints.award`, so it meets the same rules as an award made on the chain:
  - the kind's daily count cap;
  - the social budget;
  - the event clamp;
  - the on-chain boost stack;
  - decay, the boards and the race;
  - the season's XP once Season Hall is cut in.

  On top of these, a **site day budget** per account (default 147,524, twice the social budget) bounds what the operator can post for one account in a UTC day, whatever the kinds.
- **Once per site event.** `siteRef` is the site's event id. The first post takes it (`rhSiteRefSeen`); a repeat does nothing and returns 0, so a retry after a lost receipt is safe. A post the caps hold back is still taken, and recorded with amount 0.
- **Audit.** Every post emits `RhSiteAwarded(account, kind, siteRef, base, amount)`. A paid post also emits `RhPointsAwarded`, whose ref is `rhPointRef("site", siteRef, 0)`.

### The one-time import

The import carries the site's balances into the diamond once.

- **Opening.** `rhSiteImportOpen(snapshot, perAccountCap, totalCap)` may be called once ever.
  - `snapshot` is the hash of the balance file the site publishes, so anyone can check every row against it.
  - The caps are bounded by hard ceilings: level 100's threshold (14,391,160) per account, and 10 billion in all.
- **Rows.** `rhSiteImport(accounts, amounts)` takes up to 200 rows per call.
  - Each account is imported at most once.
  - Each amount is between 1 and the per-account cap, and the running total stays within the total cap.
  - The Send Power is added outside every award rule (no stack, no clamp, no race), after the account's decay is settled. It moves the account on the all-time board.
  - Each row emits `RhSiteImported`.
- **Closing.** `rhSiteImportClose()` closes it for good. It may also be called before the import ever opens, to renounce it.

### The trust model in five lines

1. The operator's key can post Send Power for any account, but only through kinds the owner opened, at no more than each kind's base, under every count cap and budget, and at most 147,524 an account a day. A leaked key is bounded, visible in `RhSiteAwarded`, stopped by pausing `sendrh.site` and removed by `rhSetOperator(key, false)`.
2. The chain cannot check that a site event happened, or that a site user is the Send ID it is posted for: that is the operator's word, as the site's own database is today. The plan below keeps it to wallets proven on both sides.
3. The import is the owner's word, bounded by its caps, once per account, bound to a published file, and closable for good. Send Power can never be removed by anyone except through decay, so a wrong row cannot be undone. Check the file before importing.
4. Nothing the bridge does moves SEND or ETH, and no bridge function is relayable.
5. Once the site reads from the chain, the chain is the record: what the site shows is what anyone can recompute from events.

## The site's side (the plan)

### 1. Account linking

A website user and a Send ID are the same person when they share a wallet proven on both sides:

- **On the site.** An `identities` row of type `wallet` (S:2046-2053). Its proof is either the wallet's signed challenge (`wallet_challenges`, personal_sign, `proof` NULL) or a burn transaction (`proof = 'burn'`). Both prove control of the key; the burn proof is the weaker for a contract wallet, so the owner decides whether it counts.
- **On the chain.** `rhAccountOf(wallet)` is the Send ID the wallet is linked to in `rhAccounts`, which itself took the wallet's EIP-712 consent.

The rules:

- **Exactly one Send ID found** across a user's proven wallets: linked. The site stores `send_links(user_id, account, wallet_bidx, linked_at)`, keyed by the blind index as it stores identities, never the clear address.
- **Two Send IDs found:** a conflict. The site posts nothing for the user, and says which wallets point where, so the user can unlink one on either side.
- **None found:** the site offers "get your Send ID". This is `rhJoin` from one of the user's wallets, which the game already does. For an email-only user, the operator's `rhVouch` uses the user's consenting wallet, or no wallet: then the link is by the operator's word alone, so prefer a wallet.
- **Re-checking.** The site re-checks on its own wallet unlinks and on the chain's `RhWalletLinked` and `RhWalletUnlinked` events. When the shared wallet goes, the link goes, and posting stops until another shared wallet is proven.
- **A key of its own.** The site's operator should be a key of its own, not the game server's, so the owner can retire either alone.

### 2. What the site posts

`awardPoints(userId, kind, base, ref, maxAmount, compBase)` (S:4597) is the only path that adds to `users.points` (S:4642). The call ladder's `pay` (S:15689) goes through it too.

After the switch, each `points_events` row the site writes for a linked user also goes into an **outbox**, in the same SQLite transaction (a transactional outbox, so a crash can never post an award the site did not record):

- `siteRef = keccak256("sendrh.com:points_events:" + id)`: the row id is unique and never reused;
- `kind` = the row's kind;
- `base` = the row's `base`, the unscaled base, not `amount`: the chain applies its own stack.

What it does **not** post, kind by kind:

| Site kind | Posted? | Why |
|---|---|---|
| `post`, `first_post`, `comment`, reactions and votes, `follow`, `be_followed`, `watch_token`, `customize` | yes | site actions the chain never sees |
| `send_call`, `hop_on`, `call_x`, `call_hold`, `hop_hold`, `community_founder` | yes, for the site's own calls and communities | a call made in the game is paid by `rhCalls` itself; the site posts only what happened on the site |
| `daily` | no: relay `rhCheckIn` | one check-in per person: the site's button relays the chain's check-in through the operator, instead of paying its own |
| `egg` | no, until the hunts are one | the site's 100 eggs and the diamond's would pay twice; move the site's hunt to the chain's commit-reveal, or keep it site-only |
| `connect_wallet` | no | linking happens on the chain (`rhJoin`, `rhLinkWallet`), which pays it once per wallet |
| `swap`, `track_wallet` | no | not configured on the chain: they need a USD price and the tracker (POINTS.md, "Website-only"); opening them would be the owner's call, and the site's word |
| `commxp`, `convxp`, `commact`, `squadxp` | no | the site's own community and squad ledgers, never Send Power |
| `decay` | no | the chain decays itself; the site must stop its own sweep (S:21418-21483) for linked users, or they would decay twice |

When the switch happens, the owner closes `daily`, `egg` and `connect_wallet` to the site with `rhSetSiteKind(kind, 0)`, so a mistake in the poster cannot pay them twice.

### 3. Batching and gas

- **Flushing.** A worker flushes the outbox every 30 seconds, or at 100 rows, with `rhSiteAwardBatch`. It keeps each account's rows in time order, and one batch per transaction.
- **Gas.** An award costs about 75,000 gas (120,000 for an account's first of the day), so a full batch is about 8 to 12 million, inside Robinhood Chain's 32-million limit. On an Arbitrum chain that is a fraction of a cent per award. The operator's ETH is topped up from the treasury with an alarm well before it runs low.
- **Confirming.** A row is marked posted with its transaction hash once the receipt lands. The amount actually paid comes back in `RhSiteAwarded`. A failed or dropped transaction is simply sent again: the `siteRef` makes the repeat harmless.
- **The UTC day.** Caps and budgets count the chain's UTC day of inclusion, not the site's time. A backlog flushed after midnight counts on the new day, and the caps may hold back more of it. Keep the queue short.

### 4. Reading from the chain

- **The indexer.** It follows `RhPointsAwarded`, `RhPointsDecayed`, `RhSiteAwarded`, `RhSiteImported`, `RhWeekSettled` and `RhWeekPrize` from the diamond's deployment block. It keeps a mirror (`chain_points(account, points, updated_at)`) for lists and search.
- **Your own number.** It comes straight from `rhPointsOf(account)` or `rhPoints(account)`, which nets out decay not yet settled, so it is never stale.
- **Levels and titles.** The chain's table is the site's own `xpForLevel`, bit for bit (POINTS.md), so `levelForXp` on the site gives the same answer as `rhLevelForXp`.
- **Boards.**
  - The all-time top twenty is `rhAllTimeTop()`.
  - The week is `rhBiggestSender(week)`, settled by anyone with `rhSettleWeek` during the week after.
  - Ranks past twenty come from the mirror (S:10603, S:13835, S:14614, S:16207 read `users.points` today).
- **`users.points`.** For a linked user it becomes a cache of the chain's value, written only by the indexer. The nav badge, the dashboard and `/api/me` (S:16246) read it as before.

### 5. The migration

The site resets every balance to 0 when its beta ends (`settleBeta`, S:14622; POINTS.md lists the beta badge as website-only). **The cheapest bridge goes live right at that reset**: every balance is 0, nothing needs importing, and the owner renounces the import with `rhSiteImportClose()`.

If the bridge goes live later, the import carries what was earned since:

1. **Freeze.** At time T, the site stops writing `users.points` for linked users. Awards keep landing in the outbox, unposted.
2. **Settle and snapshot.** The site runs its decay sweep to T and writes the snapshot: `send_id,amount` for every linked user with a balance, one row per Send ID. A user with several site accounts on one Send ID is summed, which needs the owner's decision.
3. **Publish.** The site publishes the file and its keccak256.
4. **Open.** The owner calls `rhSiteImportOpen(hash, max row, sum of rows)`, then `rhSiteImport` in batches of 200.
5. **Check.** Anyone can compare `RhSiteImported` with the file. The import's total in `rhSiteImportState()` must equal the file's sum.
6. **Switch.** The site flushes the outbox from T onward and switches its reads to the chain.
7. **Close.** After an announced window for late links (30 days, say), the owner calls `rhSiteImportClose()`. A user who links after that keeps only what they earn from then on.

The **site-only boosts** (holder, OG tiers, the beta badge; S:2365-2389) are not in the chain's stack, so after the switch a boosted user earns at the chain's stack. This needs the owner's decision before the switch. Either:

- the site-only boosts end, and the site says so plainly; or
- the site posts their extra as a kind of its own (`site_boost`, opened with a cap), on its word.

### 6. Failure modes

| What goes wrong | What happens | What to do |
|---|---|---|
| The operator key leaks | Bounded posting: opened kinds, bases, caps, 147,524 per account per day | Pause `sendrh.site`, retire the key, open a new one; watch `RhSiteAwarded` for outliers |
| The site replays its outbox, or restores an old database | Every `siteRef` already taken is a no-op | Nothing |
| A post lands on a later UTC day | Counts against that day's caps; may pay less | Keep the queue short; the chain's number is the one shown |
| The wrong Send ID for a user | Send Power cannot be taken back (only decay lowers it) | Link only on wallets proven on both sides, refuse conflicts, dry-run the mapping first |
| A wrong import row | Same: no clawback, once per account | Publish the file and let it be checked before importing; keep the caps tight |
| The indexer falls behind | Lists lag; a user's own number is always read live | Re-sync from the last block; the events are the truth |
| The chain is unreachable | The outbox grows; the site shows its last known numbers, marked as such | Flush when it returns; the `siteRef`s keep it exact |
| The site and the chain disagree | The site keeps rolling 24-hour windows where the chain counts UTC days (POINTS.md, "Rules adapted") | The chain's number is the record; the site stops computing its own for linked users |
| Decay runs twice | The site's sweep and the chain's both charge a linked user | Turn the site's sweep off for linked users at the switch |

### 7. The rollout order

1. **The mainnet diamond.** Deploy it with `rhPoints` including `RhPointsGameFacet` and `RhPointsSiteFacet`. Its init opens the site's kinds; the owner then closes `daily`, `egg` and `connect_wallet` to the site.
2. **The operator.** The owner names the site's operator key (`rhSetOperator`) and funds it.
3. **Linking.** The site ships the linking screens and `send_links`, reading `rhAccountOf`. Users link, or get a Send ID.
4. **Shadow mode.** The site builds the outbox and the indexer, and runs them for a week against the chain without switching anything: it posts, reads back, and compares the chain's numbers with its own for linked users. Every difference must be explained by the rules above.
5. **The switch.** At the beta reset if possible (no import, renounce it), otherwise the freeze, snapshot and import of step 5 of the migration.
6. **Reads.** The site's displays move to the chain, and its decay sweep stops for linked users.
7. **The end of the import.** After the window, `rhSiteImportClose()`.
8. **Later, by the owner's choice.** Move the site's check-in and egg hunt to the chain's own functions, so every remaining site-only kind is a deliberate one.
