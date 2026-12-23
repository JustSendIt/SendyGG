# The Toy Workshop (module `workshop`)

Old toys go in the bin, new ones come off the bench. A Send ID **recycles** wardrobe copies into materials, **builds**
copies from those materials over time, grows its **Tinkering** skill, **rushes** a build with SEND, and **cracks
Capsule Eggs** for wardrobe items. Part of the Sendlings group (SENDLINGS.md).

Module id `workshop`, group "Sendlings", `optional` in `lib/world.json`. Facets `WorkshopFacet` (recycle, build,
claim, rush, withdraw), `WorkshopEggFacet` (crack, settle, restock), `WorkshopViewFacet`, `WorkshopAdminFacet` (owner), initialiser
`WorkshopInit.initWorkshop()`, storage `LibWorkshop` (ERC-7201 `send.sendlings.workshop`, pause and lock key
`sendlings.workshop`). Tests: `test/sendlings/Workshop.t.sol` (with `ToyFixture.sol`'s mock sendling and wardrobe
modules), `test/sendlings/toybox-world.ts`. Seed: `lib/seeds/workshop.ts`. Play layer:
`game/public/js/game/play/workshop.js`.

## Materials (ledger ids, `LibSendlingIds`)

All are stackable ledger items (`KIND_ITEM` with `WORKSHOP_BASE`), named in the ledger at their first mint:

| Material | Id (sub-id below `WORKSHOP_BASE`) | Comes from | Goes into |
|---|---|---|---|
| Toy Pellets (`PELLET`) | 1 | recycling | every build |
| Sendy Spark | 2 | the sendling module's Send-off | builds of pets and of legendary and cosmic items |
| Spring Core (`CORE`), "Spring Core (head, rare)" | `0x100 \| slot << 4 \| tier` (both hands share the hand's core) | recycling | builds of that slot and tier |
| Capsule Egg (`EGG`), "Capsule Egg (rare)" | `0x200 \| tier` | recycling (by progress) | cracking |
| Blueprint (`BLUEPRINT`), "Blueprint: <item name>" | `0x10000 \| typeId` | recycling that type | builds of that type |

A wardrobe copy is `LibSendlingIds.wardrobeId(typeId)`. The workshop knows each type's slot and tier from its own
table, seeded from `lib/seeds/wardrobe-catalogue.json` (the wardrobe's catalogue) and set once per type.

## Functions

| Function | Who | What |
|---|---|---|
| `workshopRecycle(typeId, amount)` | a wallet of an active Send ID (`walletActor`, never relayed) | 1 to 25 copies from the wallet into the workshop's escrow, as **stock**. Mints the wallet `pelletYield(tier) × amount` Toy Pellets, `amount` Blueprints and `amount` Spring Cores, and adds `eggBps[tier] × amount` to the Send ID's Capsule Egg progress for the tier: every 10,000 hatches one egg of the tier, minted at once. Tinkering XP: half a build's, per copy. Send Power `game.workshop.recycle`. |
| `workshopBuild(typeId)` | a wallet of an active Send ID (never relayed) | Moves the tier's Toy Pellets, the type's Spring Core and Blueprint (and a Sendy Spark for a pet or a tier 4–5 item) from the wallet into the escrow and queues a build, ready after `buildTime[tier] × timeMul(level) / 1000` seconds. At most 8 open builds per Send ID. Build ids start at 1. |
| `workshopClaim(buildId)` | the builder's Send ID (`actor`, **relayable**) | From the ready time: a copy from stock if there is one, else minted by the wardrobe (`IWardrobeHooks.wardrobeMintFor`) within the type's cap, and the materials are burned; Tinkering XP, a little XP for the builder's active Sendling (`ISendlingHooks.sendlingGrantXp`, soft), Send Power `game.workshop.build`. If neither stock nor a mint can be had, every material goes back instead. Goes to the wallet that built it while it is linked to the Send ID, else the Send ID's first linked wallet. Open while paused. |
| `workshopRush(buildId, maxSend)` | the builder's wallet (never relayed) | Skips `min(left, maxSend / rate)` seconds for `seconds × rate` SEND, paid from the wallet's ledger SEND to the treasury. `maxSend` caps what it pays whatever the rate is when it lands. |
| `workshopCrack(eggTier)` | a wallet of an active Send ID (never relayed) | One egg of the tier from the wallet into the escrow; records the block and the egg tier's tier-table row as it stands. Send Power `game.workshop.crack`. |
| `workshopCrackSettle(crackId)` | anyone, from the commit block + 2 | See "Capsule Eggs". Open while paused. |
| `workshopRestock(typeId)` | anyone | Puts a sold-out egg prize back in its tier's pool once the wardrobe can mint it again (the owner raised its supply): only an egg prize a settle took out (`soldOut`), never twice, within the pool's 128; it reaches cracks cracked or re-armed after it (`restockSeq` against `seqAt`), and an earlier crack only in a tier that has nothing else in stock for it (then its settle would restock it anyway: step 4). Open while paused (it moves nothing). |
| `workshopWithdraw(id, amount, wallet)` | the Send ID (`actor`, **relayable**) | Moves the workshop's own items (Pellets, Blueprints, Cores, Eggs, Sparks) out of the Send ID's vault to one of its own linked wallets: what a delivery or refund left there when it had no wallet. Open while paused. |
| `workshopSetTypes(ids, slots, tiers, eggPrize)` | owner | Up to 100 types a call: slot 0..7 (head, eyes, face, body, hand, left hand, pet, backdrop: the Vehicle wrap's slot since 2026-12-02, WARDROBE.md; a Spring Core minted before keeps "backdrop" in its ledger name), tier 0..5, and whether an egg may hatch it. Each type is set **once**. A tier's egg pool holds at most 128 types. |
| `workshopSetCut(bps)` | owner | The share of a recycle's Pellets never minted: 500 to 5,000 (5 % to 50 %; default 10 %). Refused when the egg yields set would then break the loop rule (`WorkshopEggLoopPays`). |
| `workshopSetEggYield(tier, bps)` | owner | Egg progress per copy recycled: at most 5,000 and below the loop rule's limit at this cut and egg table (`workshopConfig().eggBpsLimit`; `WorkshopEggLoopPays` otherwise). |
| `workshopSetEggTable(eggTier, row)` | owner | Six basis-point weights summing to 10,000, none above `eggTier + 1`, no richer than the loop rule allows at that tier's egg yield, and no richer than `eggWorthMax[tier]` (eggs already earned are never revalued: `WorkshopEggTableTooRich`). Cracks already made keep their row. |
| `workshopSetBuildTimes(secs[6])` | owner | Each 10 minutes to 400 days. Queued builds keep their ready time. |
| `workshopSetRushRate(sendPerSecond)` | owner | 0.001 to 1,000 SEND a second (default 0.1). |
| `workshopSweepStranded(id)` | owner | What of a ledger id reached the escrow outside the books (a plain transfer) goes to the treasury. |
| `workshopRestock(typeId)` | anyone | A sold-out egg prize the wardrobe can mint again (its cap raised) may hatch again, for cracks cracked or re-armed from now on: its `restockSeq` (in `workshopType`) above a crack's `seqAt` (in `workshopCrackOf`) keeps it from that crack's first pick in its tier (the stale re-pick of a tier with nothing else in stock for the crack counts it, as it counts a prize nobody restocked: step 4). Open while paused. |
| `workshopType`, `workshopTypes`, `workshopPool`, `workshopBuildOf`, `workshopBuildsOf`, `workshopRushQuote`, `workshopCrackOf`, `workshopTinkerOf`, `workshopBuildTimeOf`, `workshopConfig`, `workshopTotals`, `workshopBooked`, `workshopIdsOf` | view | A type with its recipe and stock, an egg pool, builds, the rush quote, cracks (with `settleable` and `rearmDue`), a Send ID's Tinkering and egg progress, the tables, the totals, the books, a type's material ids. |

## Numbers (`LibWorkshop`)

| Tier | Pellets a build | Pellets a recycle (10 % cut) | Base build time | Tinkering XP build / recycle | Sendling XP a build | Egg progress a copy (default) | Most the loop rule allows (10 % cut) |
|---|---|---|---|---|---|---|---|
| 0 common | 100 | 90 | 65,844 s (18.3 h) | 4 / 2 | 10 | 6 % | 6.99 % |
| 1 uncommon | 300 | 270 | 197,530 s (2.3 d) | 12 / 6 | 25 | 8.75 % | 10.33 % |
| 2 rare | 1,300 | 1,170 | 592,592 s (6.9 d) | 52 / 26 | 50 | 12 % | 14.27 % |
| 3 epic | 5,300 | 4,770 | 1,777,778 s (20.6 d) | 212 / 106 | 100 | 15 % | 17.54 % |
| 4 legendary | 25,000 | 22,500 | 5,333,334 s (61.7 d) | 1,000 / 500 | 200 | 18.5 % | 21.79 % |
| 5 cosmic | 130,000 | 117,000 | 16,000,000 s (185 d) | 5,200 / 2,600 | 400 | 21 % | 24.95 % |

- **Tinkering** levels 1–30 start at 0, 16, 38, 69, 113, 174, 259, 378, 544, 776, 1,100, 1,554, 2,189, 3,078, 4,323,
  6,066, 8,506, 11,922, 16,704, 23,398, 32,769, 45,889, 64,256, 89,970, 125,970, 176,369, 246,928, 345,710, 484,004 and
  677,616 XP; a build takes 1000, 970, 941, … 426, 413 thousandths of the base time (level 30: 41.3 %).
- **Why the bounds.** The cut is at least 5 %, so recycling a copy never pays back a whole build of it: a
  recycle-and-rebuild loop always costs Pellets. Egg progress is at most half an egg a copy, so a copy recycled, its
  egg's item recycled and so on yields at most one extra item on average, never an endless one.
- **The loop rule: recycle → build → recycle costs more than it pays** (audit S3 of 78d93b3, #2 and #49 of f4d8199).
  Every copy recycled earns its tier's egg progress, whoever recycles it and wherever it came from: copies are all
  alike, so the workshop can't tell a copy that went round the loop from a fresh one, and round 1's per-type count of
  copies built from stock charged the NEXT recycler of the type (anyone) for someone else's build, while a debt on
  the builder could be left on a throwaway second Send ID. Instead the owner's levers are bounded together so the
  loop never pays: one loop takes the build's Pellets and gives back the recycle's Pellets (the build cost minus the
  cut), a Blueprint and a Spring Core (which the build takes again: they cancel) and the egg progress. An egg is
  valued at the Pellets building what it hatches would take, weighted by its tier's egg table
  (`LibWorkshop.eggWorth`). So the egg progress a copy of tier `t` may earn is below
  `cut × pelletCost(t) ÷ eggWorth(row t)` (`eggBpsLimit`, in `workshopConfig()`), and every setter (the cut, a tier's
  egg yield, a tier's egg table) refuses a setting that breaks it (`WorkshopEggLoopPays(tier, asked, limit)`). The
  defaults sit at about 85 % of the limit; a higher cut leaves room for more egg progress (at a 30 % cut the common
  limit is 20.99 %). The materials, Tinkering XP and Send Power of a recycle are unchanged.
- **Capsule Egg tables** (defaults, rows of 10,000 by prize tier): common egg 7,857 / 2,143; uncommon 5,366 / 3,658
  / 976; rare 1,930 / 4,386 / 2,982 / 702; epic 704 / 2,113 / 4,225 / 2,535 / 423; legendary 0 / 930 / 2,093 / 4,419 /
  2,326 / 232; cosmic 0 / 0 / 0 / 1,700 / 5,400 / 2,900. Every egg hatches something unless the wardrobe is sold out.

## Capsule Eggs: commit, then settle

There is no VRF on Robinhood Chain and `prevrandao` is the constant 1 (SENDLINGS.md "Randomness"):
1. `workshopCrack` records `commitBlock` and the row it will roll.
2. From `commitBlock + 2`, anyone settles from `seed = blockhash(commitBlock + 1)`, a hash nobody knew when the egg
   was cracked (the game's keeper does it at once; on the practice world the server settles every due roll before it
   mines any visitor move). Past 256 blocks the hash is gone and the crack is **lapsed** (`lapsed`): it **never gives
   its egg back**. It hatches **only its row's lowest tier** (its first non-zero weight: a common egg's common tier, a
   legendary egg's uncommon, a cosmic egg's epic), in the pool as it was at the crack, never a dearer tier and never
   one below its row. The item is picked with a seed the crack itself fixes,
   `keccak256("workshop.crack.lapsed", crackId, commitBlock)` (`WorkshopCrackLapsed`). That tier is the least any roll
   of the row is worth, and an on-time roll pays at most its rolled tier's worth (step 6), so for every roll the better
   of settling on time and letting the crack lapse is worth no more than the roll: **letting a crack lapse never pays,
   whatever is sold out**, an operator outage never turns a cosmic egg into a common, and a holder who reads the
   on-time result first can't do better by waiting out the keeper (owner decisions: audit S4; #12 of f4d8199; R16 of
   c0b2dc9; T24 of a00ccec; U24 of e099c46, which **reverses R16's choice that a cosmic lapse takes a legendary while
   its epics are sold out**: it now waits for an epic, as every lapse waits for its row's lowest tier).
   While that tier has no stock (or the wardrobe can't mint or answer), the settle reverts `WorkshopCrackWaiting` and
   the egg stays cracked in the escrow. Once stock is back (the owner raised a cap, or a new egg prize joined that
   tier), **the game's operator (its keeper, which retries a waiting crack every 10 minutes) or the owner re-arms it**
   instead of hatching; anyone else's settle (the holder's included) leaves it waiting (T12, as prize draws are
   re-armed). The re-arm restocks every sold-out prize of that tier the wardrobe can mint again, records the pools and
   the restock counter as they are, sets `commitBlock` to that block and emits `WorkshopCrackRearmed` (`rearms` + 1).
   From two blocks on, the next block's hash picks the item in that tier: nobody who gains from the pick chooses the
   block it is re-armed in or the stock it is re-armed with, and restocking some prizes first changes nothing (R17). A
   re-armed crack whose fresh block lapses too is re-armed again by the operator, never picked by a seed of the block
   its re-armer chose (T13). Residual: when the owner raises several caps one press at a time, a re-arm between two
   presses sees only the stock of the presses so far.
3. **The tier:** `LibRandom.fromSeed(seed, keccak("workshop.crack.tier", crackId), 10_000)` against the row.
4. **The item:** uniform among the tier's types in stock, in the pool as it was **when the egg was cracked** (`n` =
   `Crack.poolLen`: pools are only ever appended to, so a type added later never reaches an earlier crack). Up to 16
   draws of `fromSeed(seed, keccak("workshop.crack.item", crackId, tier, k), n)`; a type the wardrobe says has no
   copies left (`wardrobeMintableOf == 0`) is marked `soldOut` (it stays listed). If the draws only met types out of
   stock, one draw among every type not marked sold out (`keccak("workshop.crack.rest", crackId, tier, m)`), a type
   then found sold out being marked and dropped and the draw repeated among the rest: so a tier with any type left is
   always found, and the pick stays uniform among what is left, never the first listed (R36). Once the owner raises a
   type's supply, `workshopRestock` lets it hatch again, but only for cracks made (or re-armed) after the restock
   (`restockSeq`, the workshop's restock counter, in `workshopType`, against the crack's `seqAt`, in `workshopCrackOf`;
   `restockedAt` is the crack count then, kept for reference only: a re-armed crack numbered below it may hatch the
   type, since the re-arm moves its `seqAt`): nobody can change a pending crack's pick by restocking after its seed is
   known (#27 of f4d8199; audit S17). **A stale tier is checked before rolling down** (U7 of e099c46): when a tier's
   pick finds nothing in stock for the crack, the settle asks the wardrobe about every type of that tier the pick
   skipped without asking (marked sold out, or restocked after the crack). If it can mint one again, the tier's
   sell-out is **stale** (the owner raised a cap, and nobody, or only someone, restocked): marked ones are restocked,
   ones restocked after the crack that have none left are marked, and **the same seed picks in that tier again** with
   every prize the wardrobe can mint, as an up-to-date pool would have had them. A prize restocked after the crack
   counts there exactly as one still marked, so a restock changes nothing there either; a tier that has a prize in
   stock for the crack still picks only among those (T14 unchanged). Only a tier the wardrobe confirms has nothing
   left **rolls down** to the tier below. So a cap-raise window neither re-rolls a crack nor drops it below its roll.
5. **The mint:** `wardrobeMintFor(wallet, type, 1)`; the copy must arrive (the ledger balance is checked), then the
   egg is burned.
6. **A roll with nothing at or below it** (the rolled tier and every tier below sold out, each checked with the
   wardrobe as in step 4): the egg is spent for the Toy Pellets a recycle of a copy of the rolled tier pays (state
   `CRACK_PAID`, `WorkshopCrackPaid`; `pellets` in the crack's view). Never the egg back: round 4's T25 gave it back for
   a stale sell-out, a free re-roll of the sold-out band during a cap-raise window, worth more than the egg's row (U7
   of e099c46); now a stale tier is restocked and picked in by the same roll (step 4). Before round 3 the egg came
   back too, so with the low tiers sold out every egg could be cracked again until it rolled high: worth more than its
   row says, and the recycle → build loop paid again (R3 of c0b2dc9).
7. **The egg comes back** to an on-time crack (state `CRACK_RETURNED`) only when the wardrobe is missing, paused,
   refuses or can't answer (`RETURN_MINT_FAILED`; a wardrobe that can't answer marks nothing): never for a sold-out or
   stale roll (steps 4 and 6; `RETURN_STALE`, 3, is retired). An on-time settlement never reverts for a missing prize; a
   lapsed one waits instead (step 2).

The settler can't change the outcome: it is fixed by the hash, the crack's own row, its tiers' pools as they were
when it was cracked or re-armed (a type added after that never reaches it) and what the wardrobe can mint. A restock
after that changes nothing either: a tier's first pick skips a prize restocked after the crack, and that tier's stale
re-pick counts it exactly as it counts a prize still marked sold out (step 4). Each soft call
into the wardrobe or the sendling module gets a fixed gas allowance and **requires that much gas left first**
(`WorkshopNeedsGas`), so nobody can starve a settle into giving the egg back instead of the prize.

### What an egg can pay (the loop rule, whatever is sold out)
- An **on-time** crack pays its rolled tier's prize, a lower tier's (a sold-out tier rolls down) or, with nothing at or
  below it the wardrobe can mint, the rolled tier's recycle Pellets: never more than the rolled tier is worth, and never
  the egg back to roll again (a stale tier is restocked and the same roll picks in it: step 4), so an egg's value is at
  most its row's worth (`eggWorth`), whatever the pools hold, cap-raise windows included (U7).
- A **lapsed** crack hatches only its row's lowest tier (step 2), the least any roll of its row is worth, and waits
  while that tier has no stock. So for every roll, the better of the on-time settle and the lapse is worth no more than
  the roll, and a holder who reads the on-time result and lets the bad rolls lapse (an outage of the keeper) still
  gets at most the row's worth (U24), eggs earned before a sell-out included. And a recycle earns **no egg progress
  while the lowest prize tier of its tier's egg row has nothing in stock** (`WorkshopEggsHeld`; it resumes once a prize
  of that tier is restocked).
- **An egg row never revalues eggs already earned** (R41): eggs are one ledger id and crack with the row in force at
  the crack, so `workshopSetEggTable` also refuses a row worth more than `workshopConfig().eggWorthMax[tier]`: the most
  that keeps every egg (and every basis point of progress) ever earned of that tier costing more Pellets than it is
  worth, at the highest yield-to-cut ratio any of it was earned at (`eggRatioHw`, kept as progress is earned)
  (`WorkshopEggTableTooRich`). Lowering a yield never makes room for a richer row for eggs already earned.

## The books and custody

The escrow (`LibLedger.escrow("sendlings.workshop")`) holds exactly `booked[id]` of every id: the stock, the
materials of open builds, the eggs being cracked. Every escrowed thing has a way out: stock leaves through builds,
build materials are burned on delivery or returned on a refund, a cracking egg is burned on a hatch or returned.
Strays (above `booked`) are the owner's to sweep to the treasury. The workshop mints only its own materials, never
SEND and never a wardrobe copy (the wardrobe mints those, within its caps).

Deliveries (a build's copy, a refund's materials, an egg's prize) go to the wallet that paid while it is still linked to
the Send ID, else its first linked wallet, else **its vault** (`LibSeasons.vaultOf`, as every Sendlings module does),
never a wallet the Send ID no longer has (audit S18). `workshopWithdraw` takes the workshop's items out of the vault;
wardrobe copies come out through the wardrobe's own `wardrobeWithdraw`.

## Pause

Key `sendlings.workshop`: recycling, building, rushing and cracking stop for everyone, the owner included.
Claiming, settling, restocking and withdrawing from the vault stay open, so a pause never traps a build's materials or
an egg.

## Owner's levers

Owner-only and bounded (above). None takes a player's item or SEND: queued builds keep their time and materials,
cracks keep their row, types are set once.

## Status

Built and tested on the default profile with mock sendling and wardrobe modules (they are built in parallel and
reached only through `interfaces/ISendlings.sol`). In a world without the wardrobe module, claims refund and eggs come
back; without the sendling module, builds deliver and the Sendling XP is skipped (`WorkshopSendlingXpSkipped`).
