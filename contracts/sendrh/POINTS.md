# rhPoints: Send Power on the diamond

The `rhPoints` module (group "SendRH") is SendRH.com's Send Power, and the one score every module of the world feeds. It covers the points ledger, levels and titles, the boost stack, the daily check-in, decay, the Biggest Sender weekly race, the all-time board, the 100-egg hunt, Send Power from the game (below) and the diamond's side of the bridge with SendRH.com (`SENDPOWER-BRIDGE.md`). The site's rules are the spec (JustSendIt `server.js`, cited as `S:line`, and `public/eggs.js`). This file records where the chain keeps a rule exactly, where it adapts one and why, and what stays SendRH.com's.

Files:
- `RhPointsFacet.sol`: the writes.
- `RhPointsViewFacet.sol`: the reads.
- `RhPointsGameFacet.sol`: the game's door (`rhAwardGame`) and its dials.
- `RhPointsSiteFacet.sol`: the site bridge (`rhSiteAward`) and the one-time import; `LibRhSite` sets up the site's kinds.
- `init/RhPointsInit.sol`; `init/RhPointsGameInit.sol` adds the game's kinds and the site's to a diamond whose Send Power predates them (the testnet's).
- `../libraries/LibSendPower.sol`: what every module calls to earn, and the table of game kinds.
- `libraries/LibRhPoints.sol`: storage `send.sendrh.points`, plus `award`, which every SendRH module pays through.
- `scripts/rh-xp-table.mjs`: the level table.
- Tests: `test/sendrh/RhPoints*.t.sol`, `test/sendrh/SendPowerGuard.t.sol`, `test/send-power.ts`, and the Send Power checks of `test/world-play.ts`.

## Functions

The game server can relay the functions marked **relayable**. None of them moves SEND or ETH.

| Function | Who | What |
|---|---|---|
| `rhCheckIn()` | account, **relayable** | the daily check-in |
| `rhEggCommit(commitment)` | account, **relayable** | step 1 of claiming an egg |
| `rhEggReveal(id, secret, salt)` | account, **relayable** | step 2: records the find and pays 20 |
| `rhEggPayUnpaid(ids)` | account, **relayable** | pays finds that a full day held back |
| `rhSettleDecay(account)` | anyone | applies the days of decay not yet applied, then moves the account on both boards (`award` self-calls it too) |
| `rhSettleWeek(week)` | anyone | pays a finished week's prizes, only during the week after it |
| `rhEggSetHashes(ids, hashes)` | owner | hides eggs (ids and hashes only) |
| `rhSetPointKind(kind, social, race, cap, ledgerOnly)` | owner | re-tunes a kind |
| `rhSetHouse(accounts, house)` | owner | marks Send IDs as the house's (the game's own accounts, which nobody plays) or not: off both boards, passed over by a week's settle (below); at most 64 at once |
| `rhAwardGame(wallet, kind, base, ref)` | the diamond only, never relayable | pays a `game.*` kind for a module's action (below) |
| `rhSetGameKind(kind, base, cap)`, `rhSetGameBudget(budget)` | owner | tunes a game kind, and the game's daily budget |
| `rhSiteAward(account, kind, base, siteRef)`, `rhSiteAwardBatch(awards)` | operator | posts SendRH.com's awards (`SENDPOWER-BRIDGE.md`) |
| `rhSetSiteKind(kind, maxBase)`, `rhSetSiteBudget(budget)` | owner | opens a kind to the site with its largest base, and the site's daily budget |
| `rhSiteImportOpen(snapshot, perAccountCap, totalCap)`, `rhSiteImport(accounts, amounts)`, `rhSiteImportClose()` | owner | the one-time import of the site's balances |

Views:
- An account: `rhPointsOf`, `rhPoints`, `rhBoostStack`, `rhTodayCounts`, `rhSocialToday`, `rhCheckInState`, `rhDecayForecast`.
- Levels: `rhLevelForXp`, `rhXpForLevel`, `rhTitleForLevel`.
- Boards: `rhRaceWeek`, `rhWeekScoreOf`, `rhBiggestSender(week)`, `rhLastBiggestSender`, `rhAllTimeTop`, `rhAllTimePlace`.
- The hunt: `rhEggs`, `rhEggHidden`, `rhEggCommitment`, `rhEggHashOf`, `rhEggCommitmentOf`.
- Rules: `rhPointKinds`, `rhRefSpent`, `rhPointRef`, `rhPointsConfig`.
- The game: `rhGameKinds(account)`, `rhGameToday(account)`, `rhGameRef(kind, account, object)`.
- The bridge: `rhSiteKinds`, `rhSiteToday(account)`, `rhSiteRefSeen(siteRef)`, `rhSiteImportState`, `rhSiteImported(account)`.

Pausing the module (key `sendrh.points`) stops check-ins and egg claims only. Awards from other modules and both settles keep running. Two keys of their own: `sendrh.game` stops every game award (the actions themselves never notice), and `sendrh.site` stops the site's posts.

## Rules kept exactly

- **Bases, caps and social kinds** (C1, `PTS` S:2306, `DAILY_CAP` S:2309, `SOCIAL_KINDS` S:2326). The init configures every kind with the site's daily cap, its social flag and its race flag:
  - social: every capped kind, plus `daily`;
  - in the race: every kind except `commxp`, `convxp`, `commact`, `squadxp` and `decay`.
  - The base constants are in `LibRhPoints` (`RH_BASE_*`).
- **`award`** (`awardPoints`, S:4597-4658), step by step:
  1. A zero base pays nothing.
  2. A spent ref pays nothing.
  3. At the count cap the award pays nothing and leaves the ref unspent.
  4. The amount is `max(1, round(base × stack))`, clamped to 73,762 and then to the caller's `maxAmount`.
  5. Social kinds share 73,762 a day. A payout squeezed to 0 still records: it spends the ref, counts against the cap, and counts at its base in the race. An egg is the exception: it records nothing, so the find pays later.
  6. The race counts `min(base, compBase)`.
- **The boost stack** (C3, `effectiveMult` S:2363-2399) adds its boosts: `1 + Σ(boost − 1)`. It takes three inputs:
  - community: 10× while the account is verified in at least one live community;
  - the Rocket Run boost, while one won before Rocket Run retired (2026-12-13, ARCADE.md) still runs;
  - the Biggest Sender prize, while it runs.
- **Levels and titles** (C2, S:2259-2297). `xpForLevel` is precomputed by `scripts/rh-xp-table.mjs` with the site's own JavaScript arithmetic, so every threshold is the number the site computes. The table holds levels 2 to 381, 8 bytes each, and is looked up by binary search; no float runs on-chain. The script checks every threshold the site documents.
  - Level 381 is the last threshold under 2^64 (1.7e19). Level 382 needs at least 2.6e14 awards at the event cap, so a balance past the table reads as level 381.
  - Titles match the site's, emoji included.
- **Check-in** (C8, S:18267-18286, S:5826-5844):
  - It pays once per UTC day: the next one opens at 00:00 UTC (the owner, 2026-12-13: every daily thing resets then). The site's opens 24 hours after the last *paid* check-in.
  - A refused tap stamps only the visit and returns `nextAt`.
  - A paid tap stamps both, then pays `daily` 60 with ref `daily:<account>:<UTC day>`. The social budget may squeeze that to 0, but the visit still counts for decay.
  - It is open to read-only accounts, and limited to 20 taps per 10 minutes.
- **Decay** (C9, S:21287-21443):
  - The first 2 days away are free.
  - After that, a day costs 0.4 %, plus 0.2 % for each further day away.
  - Read-only adds 1 %, even on days the account shows up.
  - One day takes at most 4 %.
  - Balances of 5,000 or less are never touched, and the streak clears every day an account is at or under that floor.
  - Less than 1 point is never taken.
  - Showing up means a tap, paid or refused, within 24 h 15 min of the sweep.
  - Each charged day is an `RhPointsDecayed` event (a negative `decay` row) with ref `decay:<account>:<day>`.
  - Points can never go negative.
- **Biggest Sender** (C13, S:12853-12954):
  - Weeks are ISO weeks (Monday 00:00 UTC).
  - The score is the sum of base points in race kinds (`comp_base`), including zero rows.
  - The order is score first, then the older account (lower Send ID). Ties share a rank.
  - The top ten by position win, so a tie at the edge goes to the older account.
  - The prize ladder by rank is 5, 4.5, 4, 3.5, 3, 2.5, 2, 1.75, 1.5, 1.25. Tied ranks share a rung.
  - A prize lasts until `max(week end + 7 days, end of the current week)`.
  - A week settles only during the week after it (`RhWeekSettleClosed` from its end + 7 days on), as the site settles only the week just ended: no prize is ever paid retroactively, so a race won long ago can't be cashed in as a boost whenever it suits. The settle being open to anyone, the game server should send it each Monday; `rhBiggestSender(week).settleClosesAt` says until when.
  - Only weeks from the module's first week settle; nothing is paid for weeks before it.
  - The prize joins the stack but never the race, because the race counts base points.
- **All-time board** (C14, S:13804-13814): the top twenty by points, ties to the older account, tied ranks shared.
- **House Send IDs** (the game's own; not on the site): the owner marks the Send IDs of accounts nobody plays
  (`rhSetHouse`; on the public practice world, the practice chain's published accounts: game/PUBLIC.md "House Send
  IDs") with `RH_FLAG_HOUSE` (16) in the account's flags (LibRhAccounts' `RhAccount.flags`; only `rhSetHouse` sets or
  clears it, so nothing an account holder calls can). A house Send ID earns what others' moves pay it like anyone, but:
  - `rhSettleDecay`, which every award runs to move the account on the boards, takes it off the all-time board and the
    week's board instead, so it never holds a place and never pushes a player off the ten (marking it does the same, and
    takes it off last week's board too while that waits to be settled);
  - `rhSettleWeek` passes over one still on a board (a path that moved it without `rhSettleDecay`, such as the site
    import's own sync): no rank, no rung, no prize, no `RhWeekPrize`; the players below it keep their order and take the
    ranks as if it were not there (ties still share a rank and a rung), and `winners` counts players only;
  - unmarked, its next `rhSettleDecay` (the unmark runs one) puts it back by its points;
  - a mark frees places but fills none: a player a house Send ID pushed off or kept off before it was marked (the public
    game's published accounts each join with 150 for the race; the cast held places) comes back at its own next
    `rhSettleDecay` or award. The game server sends that `rhSettleDecay` right after its marks for every non-house Send ID
    with points that is off a board its points give it a claim on (game/PUBLIC.md "House Send IDs", round 6 V14).
- **Eggs** (C16, S:18239-18266):
  - Ids run 1 to 100.
  - Each egg pays `egg` 20 once per account, with ref `egg:<account>:<id>`, under the daily cap of 25 and the social budget.
  - A find made while the day is full is recorded but unpaid, and pays later through `rhEggPayUnpaid`. Nothing found is ever lost.
  - Claims are behind read-only and limited to 30 per 10 minutes.
  - The hundredth find emits `RhEggHuntComplete` once.

## Rules adapted, and why

- **Rolling 24 hours become UTC days.** Daily caps and the social budget count per UTC day (DESIGN.md). A rolling window over arbitrary history costs too much gas.
- **Refs are hashes.** `LibRhPoints.ref(tag, a, b)` is `keccak256(abi.encode(tag, a, b))`. Days are UTC day numbers in place of the site's `Y-M-D` strings, which is one-to-one.
- **Decay runs lazily, not from a 5-minute sweep.** Every UTC day since the account was last touched is replayed exactly as the sweep at 00:00 UTC of that day would have charged it.
  - `award` self-calls `rhSettleDecay` before it credits the first award of a day, so the missed days are charged on the balance as it stood. Balances change only through `award` and decay, so the result is the site's day-by-day result.
  - A check-in settles before it stamps, so the stamps a missed day reads are the ones that stood then.
  - Any view's points are net of decay not yet applied.
  - Days are applied in batches of at most 366 per call. Accounts that reach the floor jump straight to today, so 366 is reached only by balances so large they cannot reach the floor within 366 days; the next touch carries on from there.
  - The sweep is taken at exactly 00:00 UTC. The site's sweep runs in the first 5 minutes, and its 15-minute slack exists to cover that.
- **Read-only's start and end are known only at a settle.** A sanction counts for decay from the first time the account is touched after it is imposed (any award, check-in or `rhSettleDecay`). Days before that touch get the benefit of the doubt, and so do days before an early lift that nobody settled.
  - To be exact, the moderation module or the game server calls `rhSettleDecay(account)` just before and just after changing a sanction.
- **Decimal arithmetic is exact; the site's is floating point.** The chain computes in hundredths (the stack) and tenths of a percent (decay). The site uses JavaScript floats, which can come out one point lower when the exact result lands on an integer or a half. For example:
  - 11,000 points at 1.4 % decay: the site takes 153, the chain takes the exact 154.
  - 50 base at a 1.13× stack is 56.5, which the chain rounds to 57; the site's float makes it 56.4999… and pays 56.
  - Only results that land exactly on a whole point (decay) or a half (the stack) can differ, and then by one point. The chain keeps the rule as written.
- **Settling weeks in turn.** The site settles weeks in order, each prize overwriting the last. The chain settles each finished week during the week after it, so weeks settle in order too; a newer week's prize overwrites an older one's, and an older week never overwrites a newer week's prize (a guard kept from when weeks could settle in any order). A week nobody settles in its window pays nothing, as a missed sweep on the site would.
- **Ledger-only kinds** (`commxp`, `convxp`, `commact`, `squadxp`, `decay`). The site keeps these in `points_events` for dedupe but never adds them to Send Power. Here `award` spends their ref, counts them against their cap, and returns the base (clamped to `maxAmount`) for the caller's own ledger. It adds no Send Power, nothing to the race, nothing to the social budget and nothing to the boards, and emits `RhXpRecorded` rather than `RhPointsAwarded`.
- **The all-time board after decay.** The board is exact for gains. A member whose points decay sinks within the board but stays on it until someone passes it. An account outside the board that now outranks a decayed member joins on its next award, or on an `rhSettleDecay(account)` from anyone.
  - `rhAllTimeTop` re-sorts the twenty by their points net of decay not yet applied.
  - A rank beyond twenty (the site's `userRank`) is an indexer's job, because counting every account is O(n) on-chain.
- **Eggs are claimed by commit-reveal.** The owner commits `keccak256(abi.encode(id, secret))` for each egg. A finder commits `keccak256(abi.encode(account, id, secret, salt))`, then reveals in a later block, so a reveal seen in the mempool is useless to anyone else.
  - What it cannot do: once revealed on-chain, a secret is public, and anyone can claim that egg afterwards. The site's catalogue is public in `eggs.js` too. The hunt's trust stays the site's: a find is self-attested, and the payout is small and capped.
  - Use 32 random bytes per secret, because a guessable secret can be found from its hash.
  - Names, hints and detectors stay in the game.
- **Rate limits** use `LibRhAccounts.rateLimit`'s fixed 10-minute windows, not the site's rolling windows.

## Website-only: not paid on-chain

Each of these needs a USD price, a snapshot, log history or another chain (decision 2). No oracle is added.

| Site feature | Why it stays on SendRH.com | On-chain effect |
|---|---|---|
| Holder boost (C4, `holderMultiplier`) | $100 floor at a guarded USD price; $GWC holdings | not in the stack |
| OG tiers (C6, Diamond 20× / Gold 10× / Silver 5× / Bronze 3×) | earliest-buy history from logs before the diamond; USD floor | not in the stack |
| Diamond Hands (C5) and its perks (C7) | classifies outside transfers as sales | not in the stack |
| Beta badge (C12, 2× forever, then every balance reset to 0) | a one-time snapshot of the site's balances at 2026-11-17T16:46:03Z; the chain's Send Power starts fresh and was never part of that beta | no badge and no reset |
| Swap reward (C10, `swap` 450, 3 a day) | a swap is worth at least $10 at a guarded price | kind not configured: nothing can pay it |
| Wallet tracker (`track_wallet` 45, 3 a day) | the tracker is SendRH.com's | kind not configured |
| Decay's underwater-calls term (+0.3 % per call below entry, at most 1.5 %, only on days away) | needs each call's current price; rhCalls exposes no per-account underwater count, and counting every call an account made would be unbounded | left out: an account with underwater calls decays less than on the site |
| Size-scaled call payouts in USD (C11) | `send_call` × size needs a USD spend | rhCalls pays its own adaptation through `award` with `compBase` |

## For the other SendRH modules

- **Paying.** Use `LibRhPoints.award(account, kind, base, ref[, maxAmount, compBase])` as before. `maxAmount` 0 means *no* budget, so a caller whose budget is used up must skip the award rather than pass 0. A zero account now pays nothing.
- **The self-call.** Around each recorded Send Power award, `award` self-calls `rhSettleDecay(account)`:
  - before crediting, on the account's first award of the UTC day;
  - after crediting, to move the account on the boards.
  - It is skipped when this module is not cut in, so a module's own tests work without it.
  - Measured in the tests, it adds about 8,300 gas to an award, and about 17,000 to an account's first award of a UTC day. That first award also carries the decay settle: one event and some arithmetic per day missed.
- **Season XP.** Every award that pays Send Power then self-calls Season Hall's diamond-only `seasonCredit(account, amount)` with the amount paid (contracts/seasons/SEASONS.md); ledger-only kinds and zero awards credit nothing.
  - It is skipped when Season Hall is not cut in.
  - Seasons never block an award: the credit gets a fixed 400,000-gas allowance (`SEASON_GAS`), and a credit that fails is skipped with `RhSeasonCreditSkipped`.
  - An award with less gas left than that allowance reverts with `RhSeasonCreditGas` instead of skipping, so gas estimation never lands on a limit that drops the credit. The allowance is headroom: the credit usually uses 20,000 to 45,000 of it.
- **Kinds.**
  - A kind not configured reverts with `RhUnknownPointKind`.
  - The 4-argument `setKind` still configures a Send Power kind.
  - A 5-argument overload adds `ledgerOnly`.
  - `RhPointKindSet` now carries `ledgerOnly`.
- **`RhBoosts`** gained `weeklyWeek`, the week a prize was won in.
- **Levels.** `LibRhPoints.levelOf`, `xpForLevel` and `titleOf` are internal library functions, and the view facet exposes them (`rhLevelForXp`, …) for self-calls. Calling the library functions copies the 3 KB table into the caller's bytecode.
- **Sanctions.** A sanction's start and end reach decay only at a settle, so the moderation module should self-call `rhSettleDecay(account)` before and after changing `readOnlyUntil`.

## Send Power from the game

The user asked that SendRH.com form the core of the game and that every feature tie back to one Send Power, shared with SendRH.com (game/UNIVERSE.md §10–11). So every module of the world earns Send Power for the Send ID of the player who acts.

### The path

- **The door.** `rhAwardGame(wallet, kind, base, ref)` in `RhPointsGameFacet`. Only the diamond itself may call it (`RhOnlyDiamond`), and `LibRhAccounts.diamondOnly` lists it, so it can never be marked relayable: inside a relay the sender is the diamond, and a relayable door would let the operator credit any account.
  - The wallet is mapped to its Send ID through `rhAccounts`' wallet links, so every linked wallet earns for its account.
  - When the wallet is the diamond itself, the account a relay is acting for is used (`LibRhAccounts.relayed()`); outside a relay that is nobody. A module reached by another module's self-call therefore earns nothing: the aggregator's AMM leg, the harvest's planting, a curve's graduation. The module the player called pays its own kind.
  - A wallet without a Send ID, or an account under a read-only sanction, earns nothing, silently. The game invites it to the ID Office.
  - Only `game.*` kinds pass (`RhNotGameKind`). The site's kinds never pay through this door, and game kinds never through the site's.
  - Pause key `sendrh.game`.
- **The call.** Each module's facet calls `LibSendPower.earn(player, kind, ref)` after its action (`contracts/libraries/LibSendPower.sol`):
  - a self-call, as modules reach each other only through self-calls;
  - exactly `EARN_GAS` (3,000,000) forwarded, and no return data copied, so a bomb of a reply costs the host nothing;
  - before the call, at least `EARN_GAS_NEEDED` (`EARN_GAS` + 1/63 of it + 10,000, as a call passes on at most 63/64 of what is left) must be left, or the host action reverts `SendPowerNeedsGas(gasLeft, needed)`. A node's gas estimate is the least gas the action does not revert with, so every estimate includes the whole allowance, and the award and the season credit inside it (which itself needs 400,000 left, or reverts `RhSeasonCreditGas`) always run. Without it, the least gas would be one where the award silently fails, and no wallet would ever pay it. `test/send-power.ts` sends a swap with exactly that least gas and finds both the award and its season XP;
  - the result ignored, so with that gas earning never makes the host action revert: the points module missing, paused, refusing or failing inside all leave the action standing (`SendPowerGuard.t.sol`);
  - the allowance is a limit, never a charge: on Robinhood Chain (an L2) only the gas used is paid. A swap's estimate is about 3.24M; it uses about 228,000.
  - `player` is the wallet the action is for: `msg.sender`, or the winner, buyer, borrower or lender it pays (a bounty's winner, an arena winner's holder, a BNPL buyer, an NFT loan's lender). Never an escrow.
- **The award.** `LibRhPoints.awardGame` pays through `award`, so every rule of `award` holds: the boost stack, the event clamp, decay first, the boards, the season's XP once Season Hall is cut in. Before `award`:
  - the base is at most the kind's registered base (`LibSendPower.earn` asks for exactly that; a kind at base 0 is switched off);
  - the game's day budget is spent in base points, and the last award of a day is trimmed to what is left;
  - the module's `ref` is scoped to the kind and the account (`gameRef(kind, account, object)`), so each object pays each account once per kind, and a ref of 0 leaves only the daily cap. Modules pass `LibSendPower.ref1(id)` (or `ref2(a, b)`), the id's hash, never the bare id: many ids start at 0, which would read as no ref. An award the budget or the cap holds back spends no ref, so its object can pay on another day.

### The kinds

Bases are the points one action pays before boosts; caps are awards per account per UTC day. A ref is the object that pays once. "Once a day" means the cap is 1 and the ref is none.

| Module | Action (function) | Kind | Base | Cap/day | Ref |
|---|---|---|---|---|---|
| ledger | `ledgerDepositSend` ≥ 1,000 SEND, `ledgerDepositEth` ≥ 0.0001 ETH | `game.ledger.deposit` | 10 | 1 | — |
| hero | `heroMint` (the payer) | `game.hero.mint` | 40 | 3 | hero |
| hero | `heroLevelUp` | `game.hero.levelUp` | 25 | 10 | hero + level |
| heroDrop | `heroDropClaim`, `heroDropClaimPaladin` | `game.heroDrop.claim` | 30 | 2 | drop |
| train | `trainEndHealth`, `trainEndMana` | `game.train.session` | 5 | 4 | — |
| quest | `questEndGold` | `game.quest.gold` | 20 | 8 | hero + run |
| quest | `questEndGem` | `game.quest.gem` | 10 | 6 | hero + run |
| monster | `monsterFightBasic`, `…Magic`, `…Treasure` | `game.monster.fight` | 10 | 10 | — |
| monster | `monsterStake` (locked 7 days) | `game.monster.stake` | 20 | 2 | hero + stake count |
| arena | `arenaSettleBasic`, `arenaSettleHill`: the winner's holder, not when one wallet held both heroes | `game.arena.win` | 20 | 5 | — |
| treasure | `treasureSwap` | `game.treasure.swap` | 15 | 3 | — |
| equip | `equipPutOn` | `game.equip.putOn` | 5 | 3 | gear piece |
| shop | `shopBuy` | `game.shop.buy` | 10 | 3 | — |
| craft | `craftMake` | `game.craft.make` | 20 | 5 | — |
| treasureDrop | `treasureDropClaim` | `game.treasureDrop.claim` | 20 | 2 | drop |
| exchange | `exchangeBuyHero` (not your own listing) | `game.exchange.buy` | 25 | 3 | listing |
| amm | the four `ammSwap…` | `game.amm.swap` | 10 | 5 | — |
| amm | `ammAddLiquidity`, `ammAddLiquidityEth` | `game.amm.liquidity` | 20 | 1 | — |
| twap | `twapUpdate` (pays the fee; one per 15 minutes) | `game.twap.update` | 5 | 4 | — |
| referral | `referralSet` | `game.referral.set` | 15 | 1 | once per account |
| referral | `referralClaim` | `game.referral.claim` | 10 | 1 | — |
| revenue | `revenueClaim`, `revenueClaimUpTo` with a share paid | `game.revenue.claim` | 15 | 1 | — |
| pol | `polDeposit` ≥ 0.0001 ETH | `game.pol.deposit` | 20 | 1 | — |
| feeRouter | `feeRouterSwap` | `game.feeRouter.swap` | 10 | 3 | — |
| staking | `stakeLock`, `stakeLockWithHero` (≥ 1,000 SEND, ≥ 7 days) | `game.staking.lock` | 50 | 2 | position |
| staking | `stakeExtendLock` | `game.staking.extend` | 15 | 1 | — |
| farm | `farmStake` | `game.farm.stake` | 20 | 1 | — |
| farm | `farmClaim` with SEND paid | `game.farm.claim` | 10 | 1 | — |
| gauge | `gaugeVote`, `gaugeReveal` | `game.gauge.vote` | 25 | 2 | epoch |
| bribe | `bribeDeposit` (at least the token's minimum) | `game.bribe.deposit` | 20 | 1 | — |
| bribe | `bribeClaim` (ref epoch + gauge), `bribeClaimBatch` | `game.bribe.claim` | 10 | 2 | epoch + gauge |
| grant | `grantVote` | `game.grant.vote` | 15 | 5 | grant |
| grant | `grantFund` ≥ 0.0001 ETH or ≥ 1,000 SEND | `game.grant.fund` | 20 | 1 | — |
| bounty | `bountySubmit` | `game.bounty.enter` | 15 | 3 | bounty |
| bounty | `bountyVote` | `game.bounty.vote` | 5 | 5 | bounty |
| bounty | `bountyComplete` (the winner) | `game.bounty.win` | 60 | 1 | bounty |
| drop | `dropMint`, paid, from someone else's collection | `game.drop.mint` | 15 | 3 | collection |
| premium | `premiumSubscribe` | `game.premium.subscribe` | 30 | 1 | — |
| curve | `curveBuy` | `game.curve.buy` | 15 | 3 | — |
| ladder | `ladderStake` | `game.ladder.stake` | 25 | 2 | position |
| nftPool | `nftPoolBuy`, `nftPoolSell`, with someone else's pool | `game.nftPool.trade` | 10 | 3 | — |
| nftLoan | `nftLoanRepay` after a day (or the deadline, if sooner): the borrower | `game.nftLoan.repay` | 30 | 2 | loan |
| nftLoan | … and its lender | `game.nftLoan.lend` | 15 | 2 | loan |
| lendVault | `lendVaultDeposit` ≥ 0.0001 ETH | `game.lendVault.deposit` | 15 | 1 | — |
| lendVault | `lendVaultRepay` closing a loan that ran a day (or to its deadline): the borrower | `game.lendVault.repay` | 30 | 2 | loan |
| bnpl | a plan completed (`bnplPay`'s last installment, `bnplPayOff`): the buyer | `game.bnpl.payOff` | 40 | 2 | plan |
| auction | `auctionBuy` | `game.auction.buy` | 20 | 3 | auction + item |
| feeLocker | `feeLockerLock` (≥ 1 LP, ≥ a day or for ever) | `game.feeLocker.lock` | 40 | 1 | lock |
| positionMarket | `positionMarketBuy` | `game.positionMarket.buy` | 25 | 2 | order |
| bazaar | `bazaarBuy` | `game.bazaar.buy` | 15 | 3 | listing |
| aggregator | `aggregatorBuySend`, `aggregatorSellSend` | `game.aggregator.swap` | 10 | 3 | — |
| vesting | `vestingCreate` vesting at least a day from now | `game.vesting.create` | 25 | 1 | schedule |
| airdrop | `airdropClaim` ≥ 1,000 SEND from someone else's drop | `game.airdrop.claim` | 15 | 3 | drop |
| lockVault | `lockVaultLock` of ≥ 1,000 SEND or ≥ 0.0001 ETH | `game.lockVault.lock` | 40 | 1 | lock |
| restaking | `restakingDeposit` | `game.restaking.deposit` | 30 | 1 | position |
| harvest | `harvestDeposit` | `game.harvest.deposit` | 20 | 1 | — |
| stream | `streamClaim` | `game.stream.claim` | 10 | 1 | — |
| sequencer | `sequencerPost` (attesters only) | `game.sequencer.post` | 10 | 1 | — |
| rugEscrow | `rugEscrowOpen` (≥ 7 days) | `game.rugEscrow.open` | 40 | 1 | escrow |
| lending | `lendingSupply` (at least the pool's minimum) | `game.lending.supply` | 15 | 1 | — |
| lending | `lendingRepay` clearing a debt: the borrower | `game.lending.repay` | 20 | 1 | — |

61 kinds over 47 modules. `uri` has only views, so it has nothing to earn. The SendRH modules pay their own kinds through `award`, as before. The Workshop's pocket diamonds are each player's own contracts, not modules of this diamond: they cannot self-call it, so the lab earns nothing on-chain.

### Calibration, and why

- **The scale.** The site pays 6 for a reaction, 24 for a comment, 60 for the check-in, 75 for a post and 150 for linking a wallet. A frequent, cheap game action sits with the reactions (5–10: a fight, a swap, a training session); a finished task or a trade with the comments (15–25: a quest, a vote, a purchase); a commitment of money or time with the check-in and posts (30–60: SEND locked for a week or more, a loan repaid, a plan paid off, a bounty won).
- **The game's day budget: 1,000 base points per account**, shared by every game kind (`rhSetGameBudget`). An active site day pays a few hundred to a thousand points, and the site's count caps allow about 6,000 a day before boosts; a day of everything in the game (2,790 base by the caps) stops at 1,000. So a player who plays all day adds about one active site day: meaningful, never a flood. At 1,000 a day a new player reaches level 20 (4,470) in under a week and level 40 (37,224) in about five, less decay.
- **Counted in base points, not paid points**, unlike the social budget: boosts multiply game awards as they do the site's (a live community's 10× included), so the game's share of a day is the same for boosted and unboosted players.
- **Not in the weekly race.** Game kinds are outside the Biggest Sender race (and outside the social budget). The race is SendRH.com's weekly social contest, and its prize is a boost on everything earned the week after: if the game counted, a player could grind the game into a prize that then multiplies the game, and the site's members who don't play could not keep up. Game Send Power counts for levels, titles, the all-time board and season XP. The owner can change it with `rhSetPointKind`.
- **Anti-loop rules.** Nothing pays for an action a player can repeat for free.
  - Once per object: positions, listings, quest runs, gear pieces, bounties, grants, drops, loans, plans, escrows, locks.
  - Once a day where the object would come straight back: adding liquidity (adding and removing again pays once a day), planting in the Fields, a silo deposit, a vault or lending deposit, the ledger deposit.
  - Only when it sticks: an NFT loan or a vault loan earns only after it ran a day (or reached its deadline), a vesting only if it vests at least a day ahead (a 30-day backdate would make it releasable at once), a monster stake is locked a week.
  - Not when one wallet is on both sides: an arena duel between two heroes of one holder, buying your own listing, a mint from your own drop, a trade with your own NFT pool, an airdrop you funded.
  - Dust floors where the size is free: 1,000 SEND or 0.0001 ETH (0.1 game ETH on the testnet).
  - Several wallets of one player can still trade between themselves, as on the site; the per-account caps and the day budget bound what that earns, and the counterparty pays real fees.

### Gas

Measured on an AMM swap with Season Hall cut in (`test/send-power.ts`, default build; the numbers print with the test). Gas used, which is what is paid; the gas limit is about 3.1M more.

| Case | Gas of the swap | Added |
|---|---|---|
| no points module (the door removed) | 123,673 | — |
| the game paused | 129,695 | 6,022 |
| a wallet with no Send ID | 132,121 | 8,448 |
| an award held back by its cap | 148,039 | 24,366 |
| a later award of the day, with its season credit | 224,911 | 101,238 |
| the account's first award of the UTC day, with its season credit | 270,144 | 146,471 |

The first award of a day also settles the days of decay missed since the account was last touched, one event each, up to 366. The dearest earn, 366 days of decay on a large balance, the boards and the season credit, uses about 2.19M (`RhPointsGame.t.sol`), inside `EARN_GAS`.

### Upgrading a diamond that already has Send Power

Cut `RhPointsGameFacet` and `RhPointsSiteFacet` in with `RhPointsGameInit.initRhPointsGame()`, then upgrade every module facet that earns (they all call `LibSendPower.earn`). A module upgraded before the door exists simply earns nothing until it is cut in.
