# Season Hall: seasons on the diamond

The `season` module (group "Send Seasons", place **Season Hall** in the heart of Send Town) is Sendy's Universe's 90-day seasons, as `game/UNIVERSE.md` §5 fixes them. Every Send Power award also counts as season XP, challenges read any module's views, thirteen weeks of items rise in level, a top-25 board ends each season with crowns, and the owner may fund a SEND pot for the top 25. Each claim mints an ERC-6909 ledger item (kind 9) that trades like any other, at the Bazaar for SEND or ETH. The module is SEND-only: nothing in it takes or pays ETH.

Files:
- `SeasonsFacet.sol`: the player's moves, and the diamond-only `seasonCredit`.
- `SeasonsViewFacet.sol`: the reads.
- `SeasonsAdminFacet.sol`: the owner's levers.
- `SeasonsInit.sol`: genesis and the default curve.
- `libraries/LibSeasons.sol`: storage `send.seasons` (ERC-7201), the calendar, the curve, the board, the challenge reader, the items' ledger ids, the vaults and the holding checks.
- The hook lives in `contracts/sendrh/libraries/LibRhPoints.sol` (`_season`).
- Seed: `lib/seeds/seasons.ts` (the standing set, and Season 2's own list: see "Season 2"). The owner's tool for a world built before a season's list was written: `game/tools/season-challenges.mjs`. Tests: `test/seasons/*.t.sol` (`SeasonsTrade.t.sol` for the ledger items, the vault, wearing by holdings and the loadouts' gas), `test/frontier/BazaarLots.t.sol`, and the Season Hall checks in `test/forge-world.ts` (claim, sell at the Bazaar for SEND, the buyer wears it).

## Functions

The game server can relay the functions marked **relayable**. None of them moves SEND or ETH.

| Function | Who | What |
|---|---|---|
| `seasonClaimItem(itemId)` | a Send ID, **relayable** | claims an item: its week open, the season's XP at least its `xpNeeded`, at most 14 days after the season ended; mints one ledger item (see Items for where it lands) |
| `seasonClaimChallenge(season, challengeId)` | a Send ID (**relayable**) or a wallet | reads the challenge's view and pays its XP once per account per season |
| `seasonEquip(slot, itemId)` | a Send ID, **relayable** | wears an item it holds (in a linked wallet or its vault) in its slot (0 head, 1 face, 2 back, 3 trail); `itemId` 0 takes it off |
| `seasonClaimCrown(season)` | a Send ID, **relayable** | after the season, the one crown its final rank earns, minted like an item |
| `seasonWithdrawItem(itemId, amount, wallet)` | a Send ID, **relayable** | moves items from its own vault to one of its own linked wallets |
| `seasonClaimPot(season)` | the wallet itself | after the season, its rank's share of the pot, into the sending wallet's ledger SEND, within 60 days |
| `seasonCredit(account, amount)` | the diamond only | the points hook (below); never relayable |
| `seasonServerCredit(season, rows)` | the operator only (module `seasonServerCredit`) | the game server's season XP (below, §3): up to 100 rows of (account, amount, ref), each ref once; never relayable |
| `seasonSetServerCreditCap(cap)` | owner | the most a Send ID gets from the game server in a UTC day (default 6,000, at most 73,762) |
| `seasonSetGenesis(uint64)` | owner | moves season 1's start, only while it has not started |
| `seasonSetRules(fromSeason, rules)` | owner | the curve and items per week (1–10), from the season running now or a later one |
| `seasonSetPieces(season, firstWeek, byWeek)` | owner | a season's weekly wardrobe pieces (item idx 4–9), for a season whose claims haven't closed |
| `seasonSetChallenges(season, list)` | owner | a season's own challenges (an empty list brings back the standing set); not for a season that has ended |
| `seasonSetStandingChallenges(list)` | owner | the challenges of every season without its own |
| `seasonFundPot(season, amount)` | owner | moves the owner's ledger SEND into a season's pot, before that season ends |
| `seasonSweepPot(season)` | owner | 60 days after the season, sends what is unclaimed to the treasury |

Views: `seasonNow`, `seasonInfo`, `seasonXp`, `seasonItem`, `seasonItemsOf`, `seasonOwns`, `seasonClaimed`, `seasonLedgerId`, `seasonVaultOf`, `seasonHoldingsOf`, `seasonItemsHeldBy`, `seasonLoadout`, `seasonLoadouts`, `seasonBoard`, `seasonChallenges`, `seasonChallengeDone`, `seasonChallengeCheck`, `seasonPot`, `seasonStandingOf`, `seasonRules`.
- `seasonChallengeCheck` (a player's progress on one challenge, without claiming) and `seasonStandingOf` (one account's XP, rank, crown and pot share) are additions to UNIVERSE.md's first list.
- The ledger items brought five more (all in UNIVERSE.md §5 now):
  - `seasonClaimed(account, itemId)`: the claim record, once per account per item;
  - `seasonOwns(account, itemId)`: whether it holds one now, in a linked wallet or its vault;
  - `seasonLedgerId(itemId)`: the ledger id, `9 << 248 | itemId`;
  - `seasonVaultOf(account)`: the vault's address;
  - `seasonHoldingsOf(account, season)`: every item of a season it holds or claimed, and where;
  - `seasonItemsHeldBy(wallet, season)`: what one address holds of a season's items, for wallets and inventories.

Pausing the module (key `season`) stops the five player moves (the four claims and equipping). The points hook keeps crediting, so a pause never costs anyone season XP. `seasonWithdrawItem` stays open while paused, and for a read-only account, as a ledger withdrawal does: it only moves the account's own item to the account's own wallet. The items themselves move with the ledger's transfer, which the module's pause doesn't touch.

## Time

- Season `n` runs from `genesis + (n − 1) · 90 days` for 90 days, and seasons roll forever with no transaction. Before genesis there is no season (`seasonNow` reads `(0, 0, genesis, genesis)`).
- Week `w` (1 to 13) starts at `start + (w − 1) · 7 days`. Week 13 runs from day 85 to the end (six days).
- `SeasonsInit.initSeasons(genesis)` sets genesis. The world passes 0, which means the cut's own block, so season 1 starts at deploy time.
- The owner may move genesis only while season 1 has not started, and never into the past. From season 1's first second the calendar is fixed for good. A rule that let the owner move a running season would let it shorten one that players are part-way through.

## Season XP

Season XP is per account per season. It comes from three places.

### 1. Every Send Power award: the points hook

`LibRhPoints.award` ends every award that paid Send Power (`amount > 0`, not a ledger-only kind) with a self-call of `seasonCredit(account, amount)`. The amount is what was paid, after the boost stack, the event clamp and the social budget. The credit goes to the season running at that moment and moves the account on that season's board.

- **Without Season Hall** the selector is not served, and the hook is one storage read and nothing else.
- **Before genesis** `seasonCredit` returns at once.
- **Ledger-only kinds** (community XP, conviction, activity, squad points, decay) are not Send Power, so they credit nothing. Neither does an award squeezed to 0.
- **Only the diamond.** `seasonCredit` refuses every caller but the diamond itself (`SeasonOnlyDiamond`). The relay makes the diamond the caller, so `LibRhAccounts.diamondOnly` lists `seasonCredit` and `setRelayable` refuses it. A challenge pointing at it can only staticcall it, and a staticcall refuses its write (see Challenges).
- **The follow-up game kinds.** The coming `rhAwardGame` (UNIVERSE.md §10) pays through `award`, so game activity becomes season XP with no change here.

**A failing credit never blocks an award.** The decision, and why:
- Seasons must never make an award revert, and never cost a player Send Power. So the credit runs as a low-level call with a fixed allowance of 400,000 gas (`LibRhPoints.SEASON_GAS`). If it fails for any reason, the award stands and emits `RhSeasonCreditSkipped(account, amount)`, so an indexer can see what was skipped.
- One exception is deliberate. An award with less gas left than the allowance needs reverts with `RhSeasonCreditGas(gasLeft, needed)` instead of skipping the credit.
  - Gas estimation searches for the least gas a call succeeds with. If a starved credit were skipped silently, every estimated transaction would land on a limit that drops its season XP.
  - With the check, the estimate includes the allowance and the credit always gets it.
  - The allowance is headroom, not spend: what the credit doesn't use is returned. A relay's estimate rises by at most about 0.4M, well inside the server's 3M relay cap.
- Measured in `SeasonsHookGasTest` (each figure includes the test's own call into the diamond):
  - a credit that leaves the board as it is: about 22,000 gas;
  - a board member that stays in its place: about 43,000;
  - the worst case, an account from off a full board jumping straight to first (every place below moves down one): about 332,000, inside the allowance.

### 2. Challenges

A challenge is a predicate over any view of the diamond, so every module of the world can count without its code changing:

```
SeasonChallenge { bytes4 selector; uint8 mode; uint8 word; uint8 week; uint32 xp; uint256 arg; uint256 min }
```

- **Argument.** Mode bit 1 passes the claimer's Send ID; otherwise the claiming wallet (`msg.sender`). Bit 2 appends `arg` as a second argument (a ledger id, a multiplier).
- **Reading.** The view is called by `staticcall` on the diamond, with all the gas there is. Then:
  - word `word` of the result is compared with `min`;
  - mode bit 4 first follows the result's first word as an offset. This is for a view that returns a dynamic array (word 0 is then its length, word k its element k − 1) or a struct with a dynamic field (word k is its field k).
  - UNIVERSE.md's "the first word" is the default (`word` 0, no offset). `word`, `arg` and the offset bit are additions, so views like `balanceOf(wallet, id)`, `heroIdsOf(wallet)` and `rhPoints(account).level` can count too.
- **Not met.** Each of these reads as "not met" (`SeasonChallengeNotMet(id, answered = false, …)`): a view that reverts, returns less than the word asked for, returns nothing, or returns an offset past its end. The reader copies only the words it needs, and never trusts an offset that points outside the data.
- **Writes.** A selector of a state-changing function, the diamond's own included, is harmless. A staticcall refuses every write, so it reverts and reads as "not met". `seasonCredit`, `seasonClaimItem`, `ledgerDepositSend` and `seasonClaimChallenge` itself are each tested as challenges.
- **Claiming.**
  - Only in the season running now, from the challenge's week on.
  - Once per account per season, paying `xp` season XP.
  - A Send ID challenge may be relayed. A wallet challenge reads the wallet that sends it, so it is that wallet's own call (`walletActor`).
  - A read-only (sanctioned) account waits until its sanction ends.
- **Lists.**
  - The standing set applies to every season without its own. `seasonSetChallenges(season, [])` clears a season's own list, so the standing set applies again.
  - A list holds at most 32 challenges. Each needs a selector the diamond serves, a mode below 8, a week from 1 to 13, and a non-zero XP.
- **A challenge's identity is all its fields** (their hash), not its index. Re-ordering or replacing a list keeps the claims of every challenge that stays the same, and a changed challenge counts as a new one. The owner can therefore edit a running season's list without double-paying anyone.
- `seasonChallengeCheck(season, id, account, wallet)` answers what a claim would read (open, done, answered, value, minimum, met, when it opens), so the Hall can show progress without a transaction.

**The standing set** (`lib/seeds/seasons.ts`, 15 challenges, 12,150 XP, about 20 days of daily play). Every view is a real view of this world, and `test/forge-world.ts` checks that each answers for a cast player on both chains.

| Key | Region | Challenge | View | Mode | Week | XP |
|---|---|---|---|---|---|---|
| bank | Forge Peak | Keep 1,000 SEND in the Ledger Bank | `LedgerFacet.balanceOf(wallet, SEND)` ≥ 1,000e18 | wallet + arg | 1 | 450 |
| hero | Kingdom | Own a hero | `HeroViewFacet.heroIdsOf(wallet)` length ≥ 1 | wallet, offset | 1 | 750 |
| gem | Kingdom | Bring back a Gem from a gem quest | `LedgerFacet.balanceOf(wallet, Gem's treasure id)` ≥ 1 | wallet + arg | 3 | 1,200 |
| lp | Send Valley | Hold SEND/ETH pool shares | `LedgerFacet.balanceOf(wallet, the pool's LP id)` ≥ 1 | wallet + arg | 2 | 750 |
| vesend | Send Valley | Lock SEND for veSEND voting power | `StakingViewFacet.stakeVotingPower(wallet)` ≥ 1 | wallet | 2 | 1,200 |
| vault | Frontier | Lock something in the Lock Vault | `LockVaultViewFacet.lockVaultLocksOf(wallet)` length ≥ 1 | wallet, offset | 4 | 750 |
| restake | Frontier | Restake for restaking power | `RestakingViewFacet.restakingPowerOf(wallet)` ≥ 1 | wallet | 5 | 1,200 |
| avatar | Send Town | Give your Send ID an avatar | `RhAccountsViewFacet.rhAccountProfile(id)` word 0 ≠ 0 | Send ID | 1 | 450 |
| post | Send Town | Post on a wall | `RhSocialViewFacet.rhSocialProfile(id).posts` ≥ 1 | Send ID | 1 | 450 |
| checkin | Send Town | Check in at the Send Power Tower | `RhPointsViewFacet.rhCheckInState(id).checkinAt` (word 0) ≥ 1 | Send ID | 1 | 450 |
| ghost | Send Town | Find a ghost | `RhPointsViewFacet.rhEggs(id).total` (word 2) ≥ 1 | Send ID, offset | 2 | 450 |
| community | Send Town | Join a community | `RhCommunityViewFacet.rhCommunitiesOf(id)` length ≥ 1 | Send ID, offset | 3 | 750 |
| call | Send Town | Make a Send Call | `RhCallsViewFacet.rhCallsOfCount(id)` ≥ 1 | Send ID | 4 | 750 |
| squad | Send Town | Join a Send Squad | `RhSquadViewFacet.rhSquadMemberOf(id)` length ≥ 1 | Send ID, offset | 5 | 750 |
| level | Send Town | Reach on-chain XP level 20 (Rocket Rider) | `RhPointsViewFacet.rhPoints(id).level` (word 3) ≥ 20 | Send ID, offset | 6 | 1,800 |

Two views cost gas in proportion to their world: `heroIdsOf` scans every hero ever minted, and so would any `…Of(address)` view that scans. Prefer views that read a counter or a balance. The claimer pays for the read, and a read that runs out of gas is only "not met".

### 3. Play on sendy.gg: the game server's posts

From the day module `seasonServerCredit` ships (never before: nothing is backdated), the season XP the game server
counts is posted to the season too, by the operator:

- **What counts:** the scores the server keeps (the sky race's rings, the sky stars, ski runs, golf rounds, laps, Send
  Sports wins, BASE jumps, AirDrop catches, Send Royale), XP treats, XP drops and workshop builds. The amounts are the
  server's own fixed table (`game/meta/xp.mjs` `SEASON_XP`).
- **What doesn't:** the chain's own awards and challenges (already season XP, §1 and §2), a Sendling's ride-along XP
  (it is paid from season XP: posting it would compound) and a Sendling's start XP.
- **The guards:** operator only, and never relayed (inside `rhRelay` the caller is the diamond, never an operator; it is
  in the relay's `NEVER_RELAY` list too). Each `ref` counts once, so a retry is safe. At most `cap` a Send ID a UTC day
  (default 6,000; the server holds the rest for the next day). House accounts (flag 16) get 0. Only the season running
  now; up to 100 rows a call.
- **The server's side:** each post is written down before it is sent; an answer lost on the way is checked with
  `seasonServerCreditRefSeen(ref)` and never sent twice. Every 10 minutes.

This changes how the pot is won from that day on: play on sendy.gg moves the board, and the board's final rank splits
the pot.

## Items

- **Ids** are `season << 16 | week << 8 | idx`. Each week opens `itemsPerWeek` items (4 by default, at most 10), and the idx is the slot: 0 head, 1 face, 2 back, 3 trail.
- **Wardrobe pieces** (idx 4–9, since 2026-11-25: Season Hall for every Sendling slot): 4 body, 5 face (the eyes' until 2026-12-02: Season Hall's own face items are eyewear, worn in a Sendling's eyes slot; the Hall's own face pieces first), 6 left hand, 7 right hand, 8 pet, 9 Vehicle wrap (the backdrop's slot until 2026-12-02: WARDROBE.md). Each week of a season names a wardrobe type for each (`seasonSetPieces`, owner; 0: none that week; each type must go in its slot, an either-hand piece in either hand, never a two-handed toy), and `seasonPieces(season)` shows them. Claiming one follows the same rules as below, but mints one copy of that wardrobe type (`LibWardrobe.mint`, the wardrobe's diamond-only path, within the type's supply cap, refused while the wardrobe is paused) where a Season item would land (`SeasonPieceDelivered`), not a kind-9 token: a Sendling wears it at the Fitting Room. Its claim bit sits at 64 + (week−1)·6 + idx − 4. The account look (`seasonEquip`) stays head, face, back and trail. The seeds and the deploy's upgrade name the pieces of the season running now and the next from the wardrobe catalogue (`lib/seeds/season-pieces.ts`: the week's rarity as the tier, never cosmic, no piece twice a season). **Shoes** (since 2026-12-04): each week also hands out a pair of shoes as item idx 10, through module `shoeSlot` (contracts/sendlings/WARDROBE.md "Shoes"): the owner names them (`seasonSetShoes`), a Send ID claims them (`seasonClaimShoes`) on these same terms with their own claim record, and Season Hall's own storage, items and views are unchanged.
- **Level** is `10 · week + idx`. **Rarity** goes by week: weeks 1–3 common (1), 4–6 uncommon (2), 7–9 rare (3), 10–12 epic (4), 13 legendary (5).
- **Claiming** an item takes all of these:
  - its week has opened;
  - the account's season XP in that season is at least `xpNeeded(week, idx)`;
  - the season ended no more than 14 days ago;
  - the account hasn't claimed it before.
  Claiming spends no XP, so the week's cheaper items stay claimable. The claim record is a bit in the module's own storage, one word per account per season (52 items and four crowns), and it stays set whatever happens to the token: an account that sold its item can't claim it again.
- **Ledger items.** Each claim mints one ERC-6909 token of kind `KIND_SEASON = 9`, id `9 << 248 | itemId` (`seasonLedgerId`). They are semi-fungible: everyone's Paper Party Hat is the same id, and its supply is how many accounts claimed it, since nothing else mints one. They move with the ledger's own `transfer` and `transferFrom`, with no rules of the module's, and sell at the Bazaar (`bazaarListLot`) for SEND or ETH. So earning season XP is how items enter the world, and buying one from someone who earned it is the second way to get one.
- **Where a claim lands** (`SeasonItemDelivered(account, itemId, to)`):
  - a claim sent by a wallet lands in that wallet (it is linked to the account: that is how `actor()` found the account);
  - a relayed claim lands in the account's first linked wallet (`rhAccountWallets(id)[0]`, the oldest still linked);
  - an account with no linked wallet (an email account) gets its own **vault**: a keyless ledger account derived from the account id, `address(keccak256(abi.encode("send.season.vault", account)))` (`seasonVaultOf`), as `LibLedger.escrow` derives a module's. Nobody holds its key.
- **The vault's way out.** `seasonWithdrawItem(itemId, amount, wallet)` moves items from the account's vault to `wallet`, which must be linked to the same account (`SeasonNotYourWallet` otherwise). Only the account's actor may call it: one of its wallets, or the relay for it. It is relayable, so the game server moves an email player's items once they link a wallet. Anything sent to a vault (a gift) comes out the same way. Other ids sent to a vault (SEND, say) stay there: the vault pays out season items only.
- **Names and art** are off-chain, in `game/public/meta/seasons/<n>.json` by id. On-chain, the first claim of an id names it in the ledger the way every module names its ids (`LibLedger.setMeta`): "Season 1 Week 3 Head", "Season 1 Gold Crown", symbol `SEASON`, 0 decimals. The metadata card (`UriCardFacet`) shows its season, week, slot, level, rarity and supply, with its accent by rarity (common grey, uncommon green, rare blue, epic purple, legendary gold).

## Crowns

- Each season has four crowns, one item per tier, at the top of week 13. A higher idx is the better crown:

  | Tier | Final rank | Item idx | Season 1's id | Level |
  |---|---|---|---|---|
  | Gold Crown | #1 | 255 | 69119 | 150 |
  | Silver Crown | #2–3 | 254 | 69118 | 145 |
  | Bronze Crown | #4–10 | 253 | 69117 | 140 |
  | Laurel Crown | #11–25 | 252 | 69116 | 135 |

  Week 13's items are levels 130 to 133.
- Each of the top 25 players on the final board claims once the season has ended (`seasonClaimCrown`), and gets the one crown its rank earns, minted as a ledger item where `seasonClaimItem`'s go. A crown trades like any item, so the head that wears one did not always earn it: `seasonClaimed` and `seasonStandingOf` say who did.
- `seasonItem` answers each crown's tier level; `seasonStandingOf` gives the account's tier.
- A crown has no claim deadline. The board is frozen at the end, so nothing is gained by closing the claim.
- A crown is worn on the head.
- UNIVERSE.md §5 says "idx = 255 of week 13". Four ids (the coordinator's change of 2026-10-29) give the client one id per piece of crown art. That line of §5 should be updated to match.

## The board

- Each season has an on-chain top 25 by season XP, updated on every credit. Season XP only grows, so an account only ever climbs; one that beats the 25th joins and evicts it.
- **Order:** more XP first; then whoever reached that XP first (the board keeps the second each place was reached); then the older Send ID. A rank is a board position, so ranks never tie: the crowns and the pot need one account per rank.
- After the season ends, credits go to the next season, so the board is final.

### Only players win

The owner's decision of 2026-12-13: the game's own Send IDs never win a season. They are the ones the owner marks with `rhSetHouse` (`RH_FLAG_HOUSE`; on the public practice world, the practice chain's published accounts: game/PUBLIC.md "House Send IDs"). Nothing a player can call sets or clears the mark, and every mark is a logged `RhHouseSet`, so a real player can't be shut out unseen.

- A house Send ID earns season XP, weekly items and challenges like anyone, but `credit` takes it off the board instead of moving it on it. It never holds a place and never keeps a player off.
- One marked since its last season XP is passed over at once: `seasonBoard` and `seasonStandingOf` count players only, so `rank` is a place among players.
- **The end.** The season's first crown or pot claim settles its places for good (`boardFinal`): house Send IDs leave and the players below move up. A mark set or cleared after that moves nobody, so no place is ever paid twice. A Send ID that is marked when it claims is refused (`SeasonNotRanked`); its place stays empty.
- **`seasonPlace(season, accounts)`** puts the board right by the XP already earned: house Send IDs leave, then each account named that is off the board and belongs on it joins. Anyone may call it, until the places are settled. It is for a player a house Send ID kept off who isn't earning now, and for a mark set or cleared late. The game server runs it for every Send ID at each update (`lib/seeds/season-board.ts`).
- The Rarity Rally follows the same rule: `rallySubmit` refuses a house Send ID (`RallyHouseAccount`).

## The pot

- **Funding.** The owner funds a season's pot from their own ledger SEND (`seasonFundPot`) while the season hasn't ended. It sits in the module's escrow, `LibLedger.escrow("season")` (also `seasonRules().escrow`).
- **Claims.** After the season ends, each of its top 25 claims a fixed share of the pot as funded, by rank, in basis points:
  - #1–#10: 2,000; 1,300; 1,000; 700; 600; 500; 450; 400; 350; 300;
  - #11–#25: 160 each;
  - 10,000 in all.
- **Moving SEND.**
  - The claim moves SEND, so it is the wallet's own call, never relayed.
  - It pays the sending wallet in ledger SEND.
  - A read-only account waits until its sanction ends.
- **The 60-day window.** Claims stay open for 60 days after the end. After that, the owner's `seasonSweepPot` sends what is left to the treasury (`LibGuard.treasury()`) and closes the pot for good. What is left includes the shares of empty places, when fewer than 25 accounts finished on the board.
- **No retroactive changes.** Funding closes at the season's end, so every share is computed from a total that can no longer change.

## Equip and loadouts

- One item per slot per account, from any season, claimed or bought. A crown goes on the head.
- **Equipping goes by holdings.** `seasonEquip` needs the account to hold at least one of the item in its vault or in one of its linked wallets. The scan is bounded: an account has at most five linked wallets (`RH_MAX_WALLETS`), so a holding check reads at most six ledger balances (`SEASON_HOLDERS_MAX`), the wallets first, then the vault.
- **A look follows the items.** The slot keeps the id it was given, but `seasonLoadout` and `seasonLoadouts` show a slot as 0 while the account no longer holds that item (sold, sent, listed on a Bazaar stall, or held only in a wallet since unlinked). One that comes back (a cancelled listing, a gift) shows again. So a sold item leaves its old owner's look at once, with no hook in the ledger.
- `seasonLoadout(account)` returns `SeasonLoadout { uint256 head; uint256 face; uint256 back; uint256 trail; uint8 crown }`. `crown` is the tier of a crown on the head (0 none, 1 gold, 2 silver, 3 bronze, 4 laurel), which the head's id says too; it reads 0 when the head does.
- `seasonLoadouts(uint256[] accounts)` returns `uint256[4][]`: one row per account, in the order asked, of the **season item ids** (not ledger ids) in head, face, back and trail (0 = empty, or not held). It takes at most 256 accounts. A head id with idx 252 to 255 is a crown.
- **Its gas** (`SeasonsLoadoutsGasTest`, storage cold as an `eth_call` finds it, with the test's own call into the diamond): 64 accounts wearing four items each from their one wallet, **2,129,722 gas** (972,196 before holdings were checked: each account adds its wallet list and one balance per worn item). The worst case, 64 accounts with five wallets each and every item in the vault (six balances per slot), is 6,124,779. All 256 accounts at that worst case is about 24.5M, inside the 50M an Arbitrum node allows an `eth_call` by default.

## Calibration

The curve is counted in **days of daily-active play**:

```
xpNeeded(week, idx) = dayXp × (firstDays100 + weekDays100·(w − 1) + weekSqDays100·(w − 1)² + idxDays100·idx) / 100
```

The defaults are `dayXp` 600, `firstDays100` 50, `weekDays100` 550, `weekSqDays100` 14, `idxDays100` 50, and 4 items a week.

**What a day pays** (contracts/sendrh/POINTS.md, the site's bases). A daily-active player who checks in, posts and reacts a little earns about 340 Send Power a day at base:
- the check-in, 60;
- one post, 75;
- two comments, 48;
- ten reactions given, 60;
- five votes given, 30;
- five reactions received, 45;
- two votes received, 24.

UNIVERSE.md §10 adds Send Power from every module's actions, under a game-wide daily budget the follow-up sets. The default `dayXp` of 600 assumes such a player also earns about 170 a day from game play.

| Week | First item (idx 0) | Last item (idx 3) |
|---|---|---|
| 1 | 300 (0.50 days) | 1,200 (2.00) |
| 2 | 3,684 (6.14) | 4,584 (7.64) |
| 3 | 7,236 (12.06) | 8,136 (13.56) |
| 4 | 10,956 (18.26) | 11,856 (19.76) |
| 5 | 14,844 (24.74) | 15,744 (26.24) |
| 6 | 18,900 (31.50) | 19,800 (33.00) |
| 7 | 23,124 (38.54) | 24,024 (40.04) |
| 8 | 27,516 (45.86) | 28,416 (47.36) |
| 9 | 32,076 (53.46) | 32,976 (54.96) |
| 10 | 36,804 (61.34) | 37,704 (62.84) |
| 11 | 41,700 (69.50) | 42,600 (71.00) |
| 12 | 46,764 (77.94) | 47,664 (79.44) |
| 13 | 51,996 (86.66) | 52,896 (88.16) |

- **The daily-active player** has `7(w − 1)` days of XP when week `w` opens. Every week's last item comes within its own week, and week 13's last needs 88.16 of the season's 90 days: it falls **in the last week**, as asked.
  - The challenges a player like that does anyway (an avatar, a post, a flight, level 20: 3,150 XP, about 5 days) bring week 13's items within reach the moment the week opens.
- **The casual player**, three days a week, earns about 38.6 days' worth by the end. That is week 7's first item (38.54).
  - With the same easy Send Town challenges, about 43.8 days: all of week 7.
  - With a few more challenges: the start of week 8.
  - That is **weeks 6–8**, as asked.
- The quadratic term makes the late weeks steeper than the early ones. A casual player finishes the first half of the pass and a daily player the whole of it, and nobody claims week 13 before it opens, however much XP they have.
- **A member of a live community** earns about 10× (the community boost). They reach every item as soon as its week opens, so items stay week-gated. Where it shows is the board, and so the crowns and the pot.

**Re-tuning** is one call, `seasonSetRules(fromSeason, rules)`, from the season running now or a later one.
- The usual change is `dayXp` alone: the shape stays and every threshold scales.
- When the game-wide budget lands (UNIVERSE.md §10), set `dayXp` to about 430 plus what a daily player actually earns from game kinds each day (at most the budget).
- A change for the running season applies at once. One scheduled for a later season leaves the running one as it is.
- Past seasons keep the rules they were played under, so their 14-day claim windows don't move.

## Tradable items and farming season XP

Items that sell give a reason to farm season XP on several Send IDs and sell what each one claims. What limits that today:
- **Season XP is Send Power, and Send Power is capped.** Every kind has a daily count cap; social kinds share the social budget; game kinds share a game-wide budget of 1,000 base points per account per UTC day (UNIVERSE.md §10). One account's XP grows about as fast as one daily player's, however much it plays.
- **It takes real activity.** Each award pays for a real action (a check-in, a post, a game move with gas), and each challenge pays once per account per season, read from that account's own state.
- **Week gating.** No amount of XP claims an item before its week opens, and each account claims each item once. Ten accounts make at most ten of an item, and only in its week or later.
- **`dayXp` re-tuning.** If items come too easily, the owner's `seasonSetRules` raises the curve from the running season on (usually `dayXp` alone).

What doesn't limit it:
- **Nothing on-chain tells people apart.** One person can run several Send IDs, each with its own wallet. The invite gate, per-IP caps and sybil-ring detection are the game server's and moderators' (rhAccounts, B8/B9), and they act after the fact with strikes.
- **Wallet challenges can be passed along.** The same 1,000 SEND, hero or LP share can meet one account's wallet challenge, move to the next wallet and meet its own.
- **A sanction stops claims, not trades.** A read-only account can't claim, but the items it already holds still move with the ledger's transfer and sell at the Bazaar.
- **The Bazaar gathers them.** Copies from many accounts land in one wallet with a plain transfer and sell as one lot.

## Design choices

- **Per-season rules.** The curve is scheduled by season (`ruleStarts`), not global, so a re-tune never rewrites an ended season's thresholds while its claims are still open.
- **Challenges only count in the running season.** A challenge claimed after a season ended would change a board that is already final.
- **Crowns and pot by board position.** A tie on XP is broken by time, then Send ID. The site's boards break ties by Send ID alone. Here the first to arrive wins: a long season makes "got there first" the fair rule, and older accounts get no edge.
- **Fixed weights, not renormalised.** The rank-weight table is fixed (UNIVERSE.md). A board with fewer than 25 accounts leaves the empty places' shares unclaimed, and those go back to the treasury with the sweep. Renormalising would make a share depend on how many others claim.
- **Read-only accounts** cannot claim or equip while sanctioned, as every SendRH write. Season XP keeps counting, because awards do.
- **Items are ledger ids, not a second token contract.** Kind 9 sits beside heroes, gear and treasures in the one ERC-6909 ledger, so the Bazaar, gifts, the appraiser and the metadata card all work on them with nothing new. The module keeps its claim record apart from the token, so selling an item never frees its claim.
- **Holding is checked when it is read, not tracked.** The ledger's transfer has no hooks, so equipping and the loadouts read the balances of the account's wallets and vault (bounded at six). A look can never show an item its account let go of, whatever moved it.
- **The module reaches others only through self-calls.**
  - The hook, and the challenge reads, are self-calls.
  - The relayable marks are the owner's `rhSetRelayable`, sent by the seed, so `SeasonsInit` writes nothing outside the module's own storage.
  - The module shares `LibRhAccounts`' read helpers (`actor`, `activeActor`, `walletActor`), as the SendRH modules do.
- **The pot moves SEND only through the ledger**: from the owner's balance into the escrow, from the escrow to a winner or to the treasury. Nothing leaves the diamond.

## Season 2, "Moontide"

Season 2 opens 90 days after genesis, at `seasonInfo(2).start`. sendy.gg's genesis is its world build (2026-10-30),
so its Season 2 opens about 2027-01-28. The theme climbs the new world week by week, from a day at the beach to the
Moon: beach toys (weeks 1–3), to sea (4–6), the deep (7–9), the night sea, a launch and space (10–12), the Moon (13).

**Items: nothing to set on-chain.** Every season's ids exist by rule: Season 2's are `2 << 16 | week << 8 | idx`,
from 131328 (week 1's head, the Sand Bucket Hat) to 134655 (the Gold Moon Crown). Their levels, rarities, release
times and XP needs come from the rules scheduled from season 1 (`seasonRules`), unless the owner re-tunes them with
`seasonSetRules(2, rules)` before or during the season. Names, descriptions, keys and art are off-chain: the
catalogue `game/public/meta/seasons/2.json` (listed in `index.json`), the models and icons from
`game/assets-src/blender/chars/season2.py`, a particle style per trail in `game/public/js/meta/social/trails.js`.
The ledger names a Season 2 item at its first claim like any other ("Season 2 Week 3 Head").

**Challenges: Season 2's own list.** `seasonSetChallenges(2, list)` gives Season 2 its own challenges: the standing
set as it is (every season plays it), then six that use what the world gained since Season 1. 21 challenges, 15,300
season XP (the standing set's 12,150 and 3,150 more):

| Key | Challenge | View | Mode | Week | XP |
|---|---|---|---|---|---|
| catch | Catch an AirDrop Party drop | `PartyViewFacet.partyWalletOf(id).amount` (word 1) ≥ 1 SEND | Send ID | 1 | 450 |
| hat | Wear a Moontide hat | `SeasonsViewFacet.seasonLoadout(id).head` (word 0) ≥ 131328 | Send ID | 1 | 300 |
| trail | Leave a Moontide trail | `SeasonsViewFacet.seasonLoadout(id).trail` (word 3) ≥ 131331 | Send ID | 2 | 300 |
| host | Host an AirDrop Party | `PartyViewFacet.partyHostedBy(id)` ≥ 1 | Send ID | 3 | 750 |
| ghosts10 | Find 10 ghosts | `RhPointsViewFacet.rhPoints(id).eggsFound` (word 8) ≥ 10 | Send ID, offset | 4 | 450 |
| sergeant | Reach on-chain XP level 30 (Send Sergeant) | `RhPointsViewFacet.rhPoints(id).level` (word 3) ≥ 30 | Send ID, offset | 8 | 900 |

- **What each reads, and when to claim.** A challenge reads its view when it is claimed, so `catch` reads the AirDrop
  wallet as it is (claim before redeeming it, which empties it), `host` reads the party a Send ID has open, and
  `hat` and `trail` what the account wears and still holds (any Season 2
  head or trail: their ids are the season's from week 1's on). The Hall says so in each title.
- **What can't be a challenge.** The sky race's rings (`game/meta/rings.mjs`, table `ring_wins`), the sky stars
  (`stars`), swimming and the sea (`game/meta/sea.mjs`), the launch pads (`game/meta/pads.mjs`) and the quirks live
  in the game server's own tables, not on the diamond, and a challenge reads only the diamond's views. Since module
  `seasonServerCredit` they count as season XP instead (§3), never as challenges.
- **A world without AirDrop Parties** (an `optional` module) gets the list without its two party challenges:
  `seasonSetChallenges` refuses a selector the diamond does not serve.
- **The Hall's words.** The catalogue's `challenges` words each of them; Season Hall matches a season's own
  challenge to its words by the view, mode, word, week, XP and minimum (not the argument: a pool's and a
  treasure's ids are each world's own), and shows a worn item or an open party as met or not, and a boost as the
  flight's cash-out multiple that earns it.
  A challenge the owner changes reads plainly (its view and minimum).
- **Calibration.** The six add 3,150 XP, 5¼ days of daily play at the default `dayXp` of 600. A daily player is
  unchanged (every item still comes in its own week). A casual player (three days a week, 23,143 XP of Send Power)
  who wins every challenge reaches all of week 10 (38,443 XP) where Season 1's full standing set took them through
  week 9 (35,293); with only the easy Send Town ones, nothing changes. If Season 2 should be steeper, the lever is
  `seasonSetRules(2, …)` (usually `dayXp` alone), or fewer XP on the six.

**The owner's step.** A world forged from now on gets the list from the seed (`seed.season.season2`, when
season 2 has not ended; the seed result's `season2` lists it), and so does the testnet deploy, which runs the seeds.
A world built before it (sendy.gg, built 2026-10-30) needs it set once by the diamond's owner, any time before
Season 2 ends (best before it opens, so everyone starts on the same list). Nothing runs it automatically.

1. On the machine that runs the world, read what to send (read-only; it never signs or sends):
   `node game/tools/season-challenges.mjs --save <the world's save folder> --rpc <its chain's RPC>`
   (sendy.gg: the save of the sendy.gg server and `--rpc http://127.0.0.1:4800/rpc`). It reads the world's pool and
   Gem ids and whether AirDrop Parties are in, compares with Season 2's list on the chain, and prints the list or
   says it is already set.
2. Signed in as the owner (@send on sendy.gg), open Season Hall → 👑 Owner's desk → Challenges, set Season to 2,
   paste the printed list over the text and press "Set this season's" (`seasonSetChallenges(2, list)`). Or send the
   printed calldata from the owner's wallet to the diamond.
3. Run the tool again: it says the list is set. Season Hall shows "This season's own set" once Season 2 opens.

`seasonSetChallenges(2, [])` hands Season 2 back to the standing set. Editing the list later keeps every
challenge that stays the same claimed (a challenge's identity is all its fields).

## For the game server and clients

- **Events.**
  - `SeasonXpCredited(season, account, amount, total)` on every credit, whether from the hook or a challenge.
  - `SeasonItemClaimed(account, itemId, season, level, rarity)`, emitted for a crown too, with the crown's own id and level, then `SeasonItemDelivered(account, itemId, to)` with where the token went (and the ledger's own `Transfer` from address 0).
  - `SeasonItemWithdrawn(account, itemId, wallet, amount)`: items out of the account's vault.
  - A look changes without a module event when an item moves: follow the ledger's `Transfer` events for ids of kind 9 (`id >> 248 == 9`), or re-read `seasonLoadouts`.
  - `SeasonChallengeClaimed(season, challengeId, account, xp, value)`.
  - `SeasonEquipped(account, slot, itemId)`: refresh that account's look.
  - `SeasonCrownClaimed(season, account, rank, tier, level)`.
  - `SeasonPotFunded(season, from, amount, total)`, `SeasonPotClaimed(season, account, wallet, rank, amount)`, `SeasonPotSwept(season, treasury, amount)`.
  - `SeasonGenesisSet`, `SeasonRulesSet(fromSeason, rules)`, `SeasonChallengesSet(season, count)` (season 0: the standing set).
  - From the points module: `RhSeasonCreditSkipped(account, amount)`.
- **The server's ABI.** It reads `artifacts/contracts/sendrh/**`, which doesn't include this module. Relaying a season move works anyway, because the relay is checked by selector. But the relay can't name the function (it falls into the "other" bucket), and it can't decode a season refusal. Add `artifacts/contracts/seasons/**` to its ABI source.
