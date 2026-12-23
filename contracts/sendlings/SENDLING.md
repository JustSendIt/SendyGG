# The sendling module: the player's character on the diamond

Module `sendling` (group "Sendlings", optional), storage `send.sendlings.sendling`, pause and lock key `sendlings.sendling`,
escrow `LibLedger.escrow("sendlings.sendling")`. The group's design and the owner's decisions are in `SENDLINGS.md`; the
cross-module surface is `interfaces/ISendlings.sol`; ids come from `libraries/LibSendlingIds.sol`.

Files:
- `SendlingFacet.sol`: Toy Boxes (buy, the free starter, open, settle, adopt with its stake) and the vault's withdrawal.
- `SendlingCareFacet.sol`: pats, skill points and respecs, the ride-along settle, XP drops, names, the active Sendling.
- `SendlingFuelFacet.sol`: Fuel, the Send-off, and the four diamond-only hooks.
- `SendlingJobsFacet.sol`: Kingdoms heroes as jobs, and feeding treats.
- `SendlingViewFacet.sol`: `ISendlingView` and the reads of Sendlings and Send IDs.
- `SendlingRulesViewFacet.sol`: batches, tint packs, treats, names, XP drops, the configuration and the tables.
- `SendlingAdminFacet.sol`: the owner's levers.
- `SendlingInit.sol`: run once in the cut (defaults and batch 1, the starter batch).
- `libraries/LibSendling.sol`: storage, the rules and the maths.
- Tests: `test/sendlings/Sendling{Boxes,Care,Fuel,Jobs}.t.sol` (fixture `SendlingFixture.sol`: the real rhAccounts,
  Send Power and Season Hall's credit, test heroes, mock wardrobe, prize draw and "other module"), and
  `test/sendlings/sendling-world.ts` (the whole world). The regressions are named after the bug each prevents
  (`test_Fix_*`, `test_MissedRevealReArmsAndCounts`, `test_XpDropOncePerSendlingInsideTheBudget`).
- Seed `lib/seeds/sendling.ts`; play layer `game/public/js/game/play/sendling.js`.

## A Sendling's life

One ledger id from sealed box to Sendling: `LibSendlingIds.sendlingId(serial)`, a unique `KIND_DROP` id in the reserved
collection 7,777,777, serials from 1. Every market that takes drop ids takes Sendlings and boxes. The ledger names each
"Sendling #<serial>" (symbol `SENDLING`) until it is named.

| Status | Name | Enters by | Leaves by |
|---|---|---|---|
| 1 | Sealed Toy Box | `sendlingBuyBox`, `sendlingClaimStarter`, `sendlingGrantBoxes` | `sendlingOpen` |
| 2 | Opening | `sendlingOpen` (commits to its block) | `sendlingSettle` (or re-armed, staying 2) |
| 3 | Opened: ten choices shown | `sendlingSettle` | `sendlingAdopt` |
| 4 | Sendling | `sendlingAdopt` | `sendlingSendOff` |
| 5 | Sent off | `sendlingSendOff` (burned) | never |

### Who acts

- The **holder** is the Send ID whose linked wallet or vault holds the id (the Season Hall holdings rule; the vault is
  `LibSeasons.vaultOf(account)`). A Sendling in another module's escrow (a listing, a loan) has no holder.
- The **player** is the renter while a rental runs (`sendlingSetRenter`, until its `until`), else the holder.
- Holder's moves (never while rented out): open, adopt, spend points, respec, name, set jobs, unfuel, Send-off, vault
  withdrawal.
- Player's moves: pat, feed a treat, set active (which makes the player the Sendling's ride-along rider).
- Anyone: settle a box's seed, settle a Sendling's ride-along XP, fuel (a gift), submit an XP-drop claim (the XP goes to
  the leaf's Sendling).

## Functions

The game server may relay the functions marked **relayable** (the seed marks them). None moves SEND; a paid respec
asks for the wallet itself (`walletActor`), so its relay is refused.

| Function | Who | What |
|---|---|---|
| `sendlingBuyBox(batch, n, maxPrice)` | a wallet (`walletActor`) | 1–10 boxes of an open batch with a price, at most `maxPrice` each, inside its cap; the SEND to `LibGuard.treasury()`; boxes to the calling wallet |
| `sendlingClaimStarter()` | Send ID, **relayable** | one free box per Send ID, ever, from the starter batch (never refused by a cap); to the calling wallet, else (relayed) the first linked wallet, else the vault |
| `sendlingOpen(id)` | holder, **relayable** | commits to this block |
| `sendlingSettle(id)` | anyone, **relayable** | from block commit + 2: seed = `LibRandom.fromSeed(blockhash(commit + 1), keccak(id, "sendling.box"), 2^256−1)`; past 256 blocks the commit re-arms at this block and it returns false (a re-armed box then gives one forced choice: see Randomness) |
| `sendlingAdopt(id, choice)` | holder, **relayable** when the batch has no stake | stores choice 0–9's traits and tint pack (a box whose opening re-armed takes only its forced choice, `SendlingForcedChoice` otherwise); it starts at level 1 with 0 XP, the 1–10 the choice rolled being its rarity (its base level and base Shine, SENDLINGSTATS.md); Frenship 0; fixes its stake (the batch's stake unit × the band of the choice's base Shine) and takes it from the calling wallet as Fuel (so a staked adoption is the wallet's own: a relay of it is refused); becomes the account's active Sendling if it has none |
| `sendlingWithdraw(id, wallet)` | Send ID, **relayable** | moves a box or Sendling from the account's vault to one of its own linked wallets (open while paused or read-only) |
| `sendlingPat(id)` | — | retired (2026-12-05): reverts `SendlingPatRetired`. Frenship comes from play: `sendlingPlayCredit` (module `sendlingPlay`, SENDLINGSTATS.md "Frenship") |
| `sendlingSpendPoints(id, int16[4])` | holder, **relayable** | adds to Energy, Grit, Moxie, Brains; costs Σ\|points\| of the free floor(level/3); every trait it moves ends within 0..99 |
| `sendlingRespec(id)` | holder, **relayable** (the free one) | every spent point back, to the base and tint pack stored at adoption; the first free, later ones the owner's fee in SEND to the treasury |
| `sendlingSettleXp(id)` | anyone, **relayable** | pays its rider's season XP gained since the snapshot × rideAlongBps / 10,000 × (100 + job bonus) / 100, at most 8 seasons walked, then snapshots; drops a rider that no longer plays it; no Send Power (`game.sendling.settleXp` is switched off: settling is bookkeeping, not play, and its Send Power would ride along as XP; DAYCARE.md "The XP rule") |
| `sendlingSetJobs(id, heroIds)` | holder, **relayable** | up to 3 Kingdoms heroes the Send ID holds, none twice (empty clears); settles the ride-along under the old jobs first |
| `sendlingFeedTreat(id, kind)` | player, **relayable** | burns one treat (from the calling wallet, or relayed from the vault): +100 / +500 XP or +2 / +5 Friendship; 3 a Sendling a UTC day; settles the ride-along first |
| `sendlingClaimXpDrop(drop, account, id, xp, proof)` | anyone | an owner XP drop's leaf, once per Sendling per drop |
| `sendlingName(id, name)` | holder, **relayable** | 1–25 bytes of printable ASCII (an allow-list: no control, invisible, direction-changing or look-alike character), no `"` or `\`, no space at either end, no two spaces in a row (a nameplate shows a run of spaces as one), no leading at-sign, no "sendrh" in any case, so a name can't pass for the nameplate's badge, a handle or another Sendling's name, or reorder its line; unique case-insensitively (A–Z); not a blocked name; a name a moderator cleared, once its block is lifted, only for the Sendling it was cleared from (`SendlingNameHeld`), until that Sendling takes it back, is sent off or the owner releases it (`sendlingAdminReleaseName`), and that Sendling takes its own held name back whoever holds it; for any other Sendling, never a name a moderator wallet of the caller's Send ID cleared, even once the block is lifted (`SendlingNameYouCleared`); the hold is read before that bar, so a held name is never one nobody may take; `sendlingNameAvailableFor(name, account, id)` answers these same checks for a preflight; updates the ledger's name; renaming frees the old one |
| `sendlingSetActive(id)` | Send ID, **relayable** | plays as it (held and not rented out, or rented by this account) and becomes its rider: settles the old and the new Sendling's ride first, then snapshots the account's season XP; 0 clears |
| `sendlingFuel(id, amount)` | a wallet | ledger SEND into the escrow, booked to the Sendling |
| `sendlingUnfuel(id, amount)` | the holder's wallet | Fuel above the stake back to the calling wallet; never in an escrow or while rented out; open while paused |
| `sendlingSendOff(id, toId)` | the holder's wallet | refused while its pocket (the `sendlingPocket` module, when cut in) holds anything: `SendlingPocketNotEmpty(id, tokens)`, so a Sendling is never burned with ERC-20s in it (the holder withdraws them first; a pocket module that doesn't answer reads as not empty); settles its ride; `IWardrobeHooks.wardrobeReleaseAll(id, wallet)` when the diamond has a wardrobe (a failing release stops the Send-off, so nothing worn is burned); the XP it earned (above its start XP, SENDLINGSTATS.md) to `toId` (another live Sendling the same Send ID holds); all its Fuel, stake included, to the calling wallet; name, jobs, rider and active pointer cleared; burned; one Sendy Spark (`LibSendlingIds.workshopId(SPARK)`) |
| `sendlingGrantXp(id, xp, reason)` | diamond only | ≤ 1,000 XP a call, ≤ 5,000 a Sendling a UTC day (clamped); refused while paused |
| `sendlingSetRenter(id, account, until)` | diamond only | the renter until `until`; account 0 ends it |
| `sendlingFuelCredit(id, amount)` | diamond only | the caller already moved `amount` SEND into the escrow; refused unless the escrow holds it; earned now |
| `sendlingFuelCreditEarned(id, amount, earnedAt)` | diamond only | the same, for something earned at `earnedAt` (a Rally place: the last second its board could change, its season's end minus one second). While a rental is in place (from its take until the rental module ends it, whatever the clock says), only what was earned inside its window, [the take, the period's end), is rental income; earned before the take or after the period (even when credited before anyone ends the rental), it is Fuel for the holder but not Fuel earned (`sendlingFuelEarnedOf`, what a rental splits), so a renter never takes part of a prize decided outside its rental |
| `sendlingFuelPay(id, to, amount)` | diamond only | pays out of the Sendling's Fuel above its stake; reverts above that |

Views (`SendlingViewFacet`): the eight of `ISendlingView`, `sendlingInfo(id)` (everything: stake, free Fuel, jobs and
bonus, rider and the ride XP owed, re-arms, xp-to-next), `sendlingChoices(id)` (the ten, each with the stake it takes),
`sendlingFuelOf`, `sendlingSkillPointsOf`, `sendlingIdsOf(account, fromSerial, limit)` (paged scan of what a Send ID
holds), `sendlingAccount(account)` (active, starter claimed, ride snapshot, streak, tickets, vault),
`sendlingRideAlongOf(id)`, `sendlingJobsOf(id)`, `sendlingAdoptedOf(id)` (true for a live adopted Sendling; false for a
sealed, opening or opened box, an unknown id and a sent-off one). What goes with a Sendling to a new holder, which every
condition, pin and price elsewhere reads (never a borrowed wardrobe copy, which its loan takes back):
`sendlingKeptShineOf(id)` (the Shine with only its own pieces and Season items), `sendlingStageOf(id)` (0 none, 1 sealed,
2 opening, 3 opened, 4 adopted, 5 sent off; never reverts) and `sendlingTravelHashOf(id)` (one hash of its stage, kept
outfit and pocket, with its Fuel returned beside it, not in the hash: an NFT loan offer on one Sendling pins the hash and
holds the Fuel only as a floor, since anyone may add Fuel; a box being opened takes no loan offer, `NftLoanBoxOpening`).
`sendlingInfo(id).forced` is the one choice a
re-armed box allows (255: a free pick). (`SendlingRulesViewFacet`): `sendlingBatch`, `sendlingBatches`,
`sendlingTintPacks`, `sendlingTreats`, `sendlingNameAvailable` (true when valid and free for anyone: not taken, blocked
or held), `sendlingNameAvailableFor(name, account, id)` (whether Send ID `account` may give Sendling `id` that name now,
with `why` in `sendlingName`'s order: 0 yes, 1 breaks the rules, 2 the owner's block, 3 a moderator's block, 4 its
moderator wallet cleared it (never for the Sendling the name is held for), 5 held for another Sendling, 6 taken),
`sendlingNameBlocked(key)`, `sendlingNameBlockedBy(key)` (blocked, and whether the owner set it),
`sendlingNameHeldFor(key)` (the Sendling a moderator's clear took the name from, which alone gets it back, until the
owner releases it), `sendlingIdOfName`,
`sendlingXpDrop`, `sendlingXpDropClaimed`, `sendlingXpDropLeaf`, `sendlingConfig`, `sendlingLevelForXp`,
`sendlingXpForLevel`, `sendlingRarityOf`. For the other modules: `sendlingTraitsOf`,
`sendlingShineOf` and `sendlingFriendshipOf` revert for anything but an adopted Sendling (`SendlingBadStatus` /
`SendlingNoSuch`), `sendlingLevelOf` for an id that is no box or Sendling; `sendlingActiveOf`, `sendlingPlayerOf` and
`sendlingFuelEarnedOf` and `sendlingAdoptedOf` never revert (0 or false for nothing).

## The rules

- **Traits**: Energy, Grit, Moxie, Brains, Eye Shape, Eye Colour, each from one byte of `keccak256(seed, choice)`: 0–99 as is;
  100–199 less 100 (rule 0, even) or halved (rule 1, tilted: 50–99 about 2.3× as likely); 200–255 re-rolled with
  `LibRandom.fromSeed(hash, t, 100)`. The tint pack is drawn among the batch's packs with `fromSeed(hash, "tint", count)`.
- **Tint packs** (fixed in code, so no lever changes a Sendling after the fact): Orange Soda +1 Energy, Grape Fizz +1 Grit,
  Liquorice +1 Grit, Bubblegum Pop +1 Moxie, Blueberry +1 Brains, Mint Leaf −1 Grit, Pool Day −1 Moxie, Midnight −1 Moxie,
  Strawberry Milk −1 Moxie, Sky High +1 Brains, Tangerine +1 Grit, Lavender +1 Brains, Neon Pink −1 Moxie.
- **Traits shown** = base + tint pack + spent skill points, plus what the Sendling itself wears
  (`IWardrobeView.wardrobeBonusOf(id)`, first four traits), whoever holds it and whether or not it is anyone's active one.
- **Shine** = its base Shine + the Shine of what it wears (since 2026-12-05, SENDLINGSTATS.md): base Shine = 300 + 30 ×
  its base level (the level it started at, rolled 1–10 at adoption, or the level it kept at the stats' move). The six
  traits' rarity (n ≥ 50 → n + 1, else 100 − n; `sendlingRarityOf`) no longer scores. The wardrobe is read by a bounded
  staticcall (1,000,000 gas); missing, reverting or answering short reads as nothing.
- **The stake** (owner decision 4): a batch's stake unit (≤ 100,000 SEND; the starter batch's is always 0, so the free box
  stays free; the seed's Toy Shop uses 5,000) × the band of the adopted choice's base Shine (its rarity roll's): under
  450 → 10 (rolls 1–4), 450–525 → 25 (5–7), 526–580 → 100 (8–9), 581 up → 1,000 (10). Adoption takes it from the calling
  wallet as Fuel (`minFuel`, fixed for good); unfuel and module payouts never go below it; a Send-off returns all of it.
  The stake unit, like the roll, is fixed once the batch made a box.
- **Friendship** is Frenship (SENDLINGSTATS.md "Frenship") = as banked at its last day of play or treat, less a point
  every full 24 hours once a week has passed since its last day of play (never below 0). A day its player earns game XP
  adds a point (`sendlingPlayCredit`); a treat adds its points but doesn't move the week's clock.
- **Element** (since 2026-12-05, module `sendlingElements`, ELEMENTS.md): one of six, rolled from its box like its
  traits; its element gear grows a tier every 10 levels by the skill-tree branch its holder picks at each, raising every
  skill and most its element's. Bound to the Sendling, never a wardrobe piece.
- **Levels** = min(99, floor(sqrt(2·XP)/10) + 1) (`LibSendMath.sqrt`): level L starts at exactly 50·(L−1)² XP, 99 from
  480,200; XP-to-next saturates at 0; XP keeps counting (saturating at 2⁶⁴−1) and every view answers there.
- **Skill points** = floor(level / 3) (33 at most); every trait a spend moves ends within 0..99.
- **Ride-along XP** (owner decision 4): picking the active Sendling makes the Send ID its rider (one rider a Sendling: its
  next player's pick replaces it) and snapshots (season, Season Hall's `xp[season][account]`, read from its storage;
  season XP only grows, unlike Send Power, which decays). A settle pays (gained since the snapshot) × rideAlongBps /
  10,000 × (100 + job bonus) / 100, whole seasons in between counted, up to 8 seasons a settle (the rest on the next),
  then snapshots again. Default 2,000 bps, owner-set ≤ 10,000. No daily cap: the 8-season walk bounds the gas, and season
  XP itself is bounded by Send Power's caps. It stops the moment the rider no longer holds or rents the Sendling (the
  next settle drops the link and pays nothing for the time since the last settle). A renter rides on its own season XP.
- **Jobs**: up to 3 Kingdoms heroes; a job counts while the Sendling's holder Send ID also holds the hero (linked wallets or
  vault), read from the ledger and `LibKdHero`; nothing is locked. Bonus = 2 × the best counting hero's level, at most
  50 (%), paid by ride period: each job's hero counts at the lower of its level when the ride period began (the ride
  snapshots each job slot's level, `SendlingRide.levels`) and its level now; a hero the holder no longer holds, or held
  in a wallet linked after the period began (`LibRhAccounts` `linkedAt`), or that changed hands since
  (`LibLedger.movedAt`), counts nothing for that period. So a level-up or a newly linked wallet pays from the next
  period, one hero passed from Send ID to Send ID just before each settle boosts nobody's whole period, and a hero held
  only when the period began lifts nothing. Anyone's `sendlingSettleXp` settles a period and starts the next (so do a
  pat, a treat, a change of jobs or of active Sendling, and a Send-off).
- **Treats** (`LibSendlingIds.treatId(kind)`, kind 1–4): Small/Big XP Treat (+100/+500 XP), Small/Big Friendship Treat
  (+2/+5). Minted only by the owner (`sendlingMintTreats`, ≤ 1,000 a UTC day of all kinds), for players or prize draws;
  feeding burns one (the supply really falls); ≤ 3 a Sendling a UTC day.
- **The pat streak** is per Send ID: each UTC day with a pat of any Sendling it plays extends it (a missed day starts it
  again); every 7th day calls `prizeDrawEarn(account, 1, "sendling.patStreak")` by self-call (400,000 gas, its result
  ignored, at least that much gas required first, like `LibSendPower.earn`). Only delivered tickets are counted.
- **Fuel** is booked to the Sendling id in the escrow. `sendlingFuelEarnedOf` counts only what modules credited through
  `sendlingFuelCredit` or `sendlingFuelCreditEarned` (prizes and the like), never a player's own top-up or the adoption
  stake, so a rental that splits earnings never shares out a top-up; it never falls. While a rental is in place, a
  credit earned outside its window, [the take (`rentFrom`), the period's end (`rentUntil`)), is Fuel, not earned: it is
  the holder's, even when it is credited after the period but before anyone ends the rental (a Rally place is earned at
  its season's end minus one second, so a rental taken in the very second a season ends doesn't share that season). An
  extension moves only the window's end. A prize won during a rental but claimed after it ended goes to the holder too
  (the rental has settled by then). The escrow always holds at least `fuelTotal`.
- **Randomness**: no value comes from `LibRandom.next`. A box's ten choices share one seed. Anyone may settle, and the game
  server settles each opened box at once. A seed left unsettled for 256 blocks is re-armed (the spec's "never failed";
  each re-arm is counted on the record, `rearms`), and a re-armed box then gives **one forced choice**: the lowest-Shine
  of the ten its new seed shows (`LibSendling.forcedChoice`, the base Shine with its tint pack; `sendlingInfo.forced`).
  The holder still gets a Sendling, but letting a roll lapse never buys a better one (owner decision, audit S4 of
  78d93b3).

## The owner's levers (`SendlingAdminFacet`, owner only)

| Lever | Bounds |
|---|---|
| `sendlingBatchCreate(maxSize, price, tints, rule, open, stakeUnit)` | ≤ 1,000 batches; cap ≤ 1,000,000; price ≤ 100,000,000 SEND; tint mask 1..8191; rule 0 or 1; stake unit ≤ 100,000 SEND |
| `sendlingBatchSet(batch, …)` | cap never below what it sold or granted; tint packs, rule and stake unit only while it made no box; the starter batch's stake unit stays 0 |
| `sendlingSetStarterBatch(batch)` | an existing batch with no stake unit; a Send ID's one claim stays used |
| `sendlingGrantBoxes(batch, account, n)` | 1–50 a call, inside the batch's cap, to an existing Send ID |
| `sendlingSetConfig(respecFee, rideAlongBps)` | fee ≤ 10,000,000 SEND; rate ≤ 10,000 bps |
| `sendlingMintTreats(kind, to, amount)` | kinds 1–4; ≤ 1,000 treats a UTC day (all kinds) |
| `sendlingXpDropCreate(root, perClaimMax, budget, deadline)` | ≤ 10,000 XP a leaf, ≤ 10,000,000 a drop, deadline within a year; a new id each time, never overwritten |
| `sendlingXpDropClose(drop)` | stops claims |
| `sendlingAdminClearName(id)` | the owner or a moderator (from its own wallet, never relayed): a name that imitates a badge, a handle or someone reads "Sendling #<serial>" again and its key is blocked, so nobody takes it; the record keeps who blocked it (`sendlingNameBlockedBy`); a moderator's clear also holds the name for the Sendling it was cleared from (`sendlingNameHeldFor`, owner decision 7), and is kept for good against the clearing wallet and that wallet's Send ID, which never take that name for any other Sendling (owner decision 8) |
| `sendlingAdminLiftName(key)` | the owner lifts any block; a moderator (from its own wallet, never relayed) only a block a moderator set (`SendlingOwnersBlock`). The owner's own block, lifted, frees the name for anyone. A moderator's block, lifted by the owner or a moderator, gives the name back to the Sendling it was cleared from: only that Sendling may take it again, whoever holds it (`SendlingNameHeld` for any other), until it does, is sent off or the owner releases it. A moderator wallet need not be linked to the Send ID the moderator plays, so this is what keeps a cleared name from that Send ID, whichever of its wallets cleared it (owner decision 7). Either way a Send ID whose moderator wallet cleared the name never takes it for any other Sendling (`SendlingNameYouCleared`) |
| `sendlingAdminReleaseName(key)` | the owner only (a moderator can't): ends the hold a moderator's clear put on a name for the Sendling it was cleared from (`SendlingNameReleased`; `SendlingNameNotHeld` when nothing is held), so no moderator's clear puts a name out of the owner's reach (round 5, U23: before, a moderator and a Send ID it plays could reserve any number of free names for one Sendling, and only that Sendling's Send-off freed them). Once no block stands, anyone may take the name, except a Send ID whose moderator wallet cleared it: no release lifts that bar (owner decision 8). A standing block stays until lifted |

None takes a player's box, Sendling, Fuel or SEND, mints anything outside a batch's cap or a once-per-Send-ID claim, or
rewrites a record. Defaults (`SendlingInit`): respec fee 50,000 SEND, ride-along 2,000 bps, batch 1 = the starter (all
packs, even roll, not for sale, cap 0, stake unit 0).

## The pause (key `sendlings.sendling`)

Stops buying, claiming, opening, adopting, pats, points, respecs, ride-along settles and drops, names, the active
switch, jobs, treats, fuelling, Send-offs and hook XP grants, for everyone (the owner included; the owner's own levers
stay usable). Stays open, deliberately: settling (it only fixes what a
box committed to), unfuelling and the vault withdrawal (a pause never traps a player's SEND or items), and the Fuel credit,
Fuel payout and renter hooks (another module's settlement must not be stranded by this one's pause).

## Send Power (`LibSendPower`, block `// sendling`)

| Action | Kind | Base | Cap/day | Ref |
|---|---|---|---|---|
| `sendlingBuyBox` | `game.sendling.buy` | 15 | 3 | — |
| `sendlingClaimStarter` | `game.sendling.claim` | 30 | 1 | — (once per Send ID anyway) |
| `sendlingOpen` | `game.sendling.open` | 5 | 3 | box |
| `sendlingAdopt` | `game.sendling.adopt` | 25 | 3 | Sendling |
| `sendlingPat` | `game.sendling.pat` | 5 | 2 | — |
| `sendlingName` | `game.sendling.name` | 10 | 1 | Sendling (renames pay nothing more) |
| `sendlingSettleXp` by the rider, with XP added | `game.sendling.settleXp` | 0 (switched off: the XP rule, DAYCARE.md) | 1 | — |
| `sendlingFuel` ≥ 1,000 SEND | `game.sendling.fuel` | 15 | 1 | — (fuel, unfuel, fuel pays once a day) |
| `sendlingSendOff` | `game.sendling.sendOff` | 20 | 1 | Sendling |

## Upstream findings closed (inventory-core.md §10; the owner-answers bug list)

- Approvals left on a sold character's escrow (#1): no token-bound account; Fuel is a ledger balance booked to the id.
- Worn items destroyed by a sacrifice: a Send-off releases them to the holder first (`test_Fix_SendOffReturnsWornItemsAndEverythingElse`).
- Skill points pushing traits out of range: `test_Fix_SkillPointsKeepTraitsInRange`. Respec reading editable modifiers:
  `test_Fix_RespecUsesTheTintAdoptedWith`. A consumable that never lowered supply: `test_Fix_UsingATreatReallyLowersSupply`.
- Owner god mode and re-runnable init (#3, #4): no mint-any or overwrite path; `SendlingInit` refuses a second run and a
  direct call; ids come from one counter and `LibLedger.mint` refuses an existing unique id.
- Unbounded XP (#5): every XP source is bounded (ride-along by its rate and the season XP it reads, hooks per call and
  per day, drops per leaf and per budget, treats per day and the owner's daily mint); drops never overwrite.
- The pause that exempts nobody correctly (#7): plain `whenNotPaused`, with the deliberate exemptions above.
- VRF trust and re-rolls (#8): commit, then settle from a block hash nobody knew at the commit.
- Send-off debris (#10): the heir must be an adopted Sendling of the same Send ID; Fuel returns; the name and the active
  pointer are cleared; a listed or rented Sendling can't be sent off.
- Changing history (#11): tint packs are code; a batch's roll is fixed by its first box; adopted traits are stored.
- Anyone can pet (#13): only the player pats.
- The inverted name check (#14, `test_Fix_NamesUniqueAndAvailabilityTellsTheTruth`), the level underflow and the
  490,050 edge (#16, `test_Fix_LevelCapsAt99WithoutOverflow`), names with `"` (#24): fixed and tested. Grants:
  `test_Fix_GrantsAreCappedPerGrantAndPerDay`; pats: `test_Fix_OnlyHolderRenterOrTheirAccountMayPat`; missed reveals:
  `test_MissedRevealReArmsAndCounts`.
