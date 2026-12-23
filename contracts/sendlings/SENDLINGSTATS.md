# Sendling stats (module `sendlingStats`)

Every Sendling's stats. The owner, 2026-12-05:

> "add the meta data stats to all sendlings from the sendland skills, make them all the same and all wearables
> increase one of those skills based on the rarity of the wearable it effects a skill increasingly more. Make all
> Sendling meta data levels start at a random level between 1 and 10 that determines the sendlings base rarity score
> and make the pat points also start at 0 requiring one pat per day to increase and points decreasing after a week of
> inactivity 1 point per 24 hours, and just reset all sendlings to these stats that are already being played with by
> users, but keep the same lvl and game meta data stats so players don't lose their progress."

Group **Sendlings**, optional in `lib/world.json`, storage `send.sendlings.stats` (`libraries/LibSendlingStats.sol`).

| | |
|---|---|
| Facets | `SendlingStatsViewFacet` (every read below), `SendlingStatsAdminFacet` (the owner sets each wardrobe type's skill) |
| Init | `SendlingStatsInit.initSendlingStats(raise)`: the one-time move of the Sendlings already adopted; runs once |
| Library | `libraries/LibSendlingStats.sol`: storage, the start-level roll, base Shine, the skill and boost tables (pure, so the sendling module's own code reads them) |
| Changed in the sendling module | `LibSendling` (pat points, Shine), `SendlingFacet` (adoption's start level), `SendlingCareFacet` (the pat), `SendlingFuelFacet` (the Send-off passes only earned XP), `SendlingViewFacet` (Shine, choices), `LibSendlingDayCare` (a day-care pat is a pat): `lib/replace.json` replaces them on a live world |
| Seed | `lib/seeds/sendlingStats.ts`: every catalogue type's skill from `lib/seeds/wardrobe-skills.json`; the live upgrade (`game/upgrade.mjs` presentsStep) sets the types added since |
| Frenship | module `sendlingPlay`: `SendlingPlayFacet`, `SendlingPlayInit`, `libraries/LibSendlingPlay.sol` (`send.sendlings.play`); the keeper's "play" duty |
| Game | `game/public/js/meta/sendlings/stats.js` (the 🧸 sheet, the Sendling bar, the launch pad, the wardrobe list), the Hatchery's 📊 Stats station (`game/play/sendling.js`), the wearables' metadata (`game/meta/wearables.mjs`: Skill, Skill boost) |
| Tests | `test/sendlings/SendlingStats.t.sol`; the sendling, Day Care and Rally tests follow the new rules |

## Skills

The Sendlands' thirteen skills (`game/public/meta/citadel-catalogue.json` `skills`, in that order, 0 to 12): Attack,
Defence, Magic, Vitality, Hashing, Farming, Fishing, Forging, Trading, Warding, Validating, Bridging, Spirit. Every
Sendling has all thirteen, each from the same base, 10 (`BASE_SKILL`). Nothing but what it wears (and its element gear's skill-tree picks: ELEMENTS.md) moves them.

## Wearables

Each wearable raises exactly one skill, by its rarity:

| Tier | common | uncommon | rare | epic | legendary | cosmic |
|---|---|---|---|---|---|---|
| Boost | +1 | +2 | +3 | +5 | +8 | +13 |

- A **wardrobe type** raises the skill the owner set for it (`sendlingStatsSetTypeSkills`, owner only, 1 to 200 types a
  call): set once and fixed for good, as its slots, tier and modifiers are, so a copy someone holds never changes what it
  raises. The seed sets every type from `lib/seeds/wardrobe-skills.json`, picked by what the piece is (a sword Attack, a
  pirate coat Fishing, a laptop Hashing, a juice Vitality, a wizard hat Magic, a coin Trading …). A type not set yet
  raises its first slot's default: body Defence, face and eyes Warding, head Magic, right hand Attack, left hand
  Trading, back Bridging, trail and pet Spirit, vehicle wrap Bridging, feet Vitality, spare slots Spirit.
- A **Season Hall item** raises its slot's skill (head and every crown Magic, eyewear Warding, back Bridging, trail
  Spirit) by its Shine as a tier's: common 1, uncommon 2, rare 5, epic 10, legendary 20 (and the crowns laurel 5,
  bronze 10, silver 20, gold 50) add 1, 2, 3, 5, 8 (3, 5, 8, 13).
- What counts is what the wardrobe counts (`LibWardrobe.wornOf`): a piece once however many slots it fills, a pair in
  both hands twice, a borrowed copy until its loan ends. Sets add nothing to skills.

## Level, rarity and base Shine

- **Born at zero** (module `sendlingZeroStart`; the owner, 2026-12-14: "only what they earn and Sendlings should start
  at zero XP when they are born"): a Sendling adopted from now on **starts at level 1 with 0 XP**, and its level is
  only ever what it earns. Its box **rolls its rarity from 1 to 10**, each as likely: `1 + keccak256(seed, choice,
  "sendling.level") % 10`, so each of a box's ten choices has its own (`sendlingStatsChoicesOf`, whose `levels` are
  these rolls). The roll gives no XP: it is the Sendling's base level, kept in the stats (`SendlingStartLevel` carries
  it, with XP 0). Before this, adopting gave the XP the roll's level starts at (`xpForLevel`, 4,050 at 10) as **start
  XP**, which a Send-off never passes on; a Sendling adopted now has none.
- Its **base level** (its rarity roll, or the level it kept at the move) sets its **base Shine**, its base rarity score:
  300 + 30 × base level, 330 at level 1 to 600 at level 10. The six traits no longer score: **Shine = base Shine + the
  Shine of what it wears** (`sendlingShineOf`, `sendlingKeptShineOf`, the Rarity Rally's Shine board, Bazaar Offers'
  Shine floors). The traits stay what they were (its look, skill points, the wardrobe's modifiers).
- A box's stake is its stake unit times the band of the choice's base Shine: levels 1–4 × 10, 5–7 × 25, 8–9 × 100, 10 ×
  1,000. A lapsed opening's one forced choice is the lowest roll of the ten. Born at zero changed none of this.

## Frenship (module `sendlingPlay`)

The owner, 2026-12-05, after pat points first shipped: "Change the term pat play, and make it instead of a button people
click, if users play and earn XP within that 24 hours period they get a point towards their frenship score instead of
friendship also." Frenship is the score the record keeps as `friendship` (`sendlingFriendshipOf`):

- It starts at 0. A Sendling gets a point on a UTC day its player earns game XP (game Send Power, booked by
  `LibRhPoints.gameBaseToday`, paid only for playing and capped by the game's day budget), credited by
  `sendlingPlayCredit(id)` (`SendlingPlayFacet`, `LibSendlingPlay`) to the Sendling the player plays as, once a day for
  that Sendling and once a day for that Send ID (switching Sendlings the same day credits nothing more). Anyone may send
  it; the game server's keeper does as each game award lands (`game/meta/sendlings.mjs`, duty "play"). It pays nobody
  anything and earns no Send Power. Yesterday's XP never counts today.
- Nothing is lost for a week after the last day of play (the record's `lastPat` is the play clock); from then on one point
  goes every full 24 hours, never below 0 (`LibSendling.patDecay`). A day of play banks what is left and adds its point.
- 7 UTC days of play in a row earn a Prize Ticket (the old pat streak's storage and event).
- There is no pat: `sendlingPat` reverts `SendlingPatRetired` (kept so old pages get a reason). The Day Care's visits add
  no Frenship but hold the play clock, so a Sendling's Frenship doesn't fall while it stays. A Frenship treat still adds
  its 2 or 5 without moving the clock.
- `sendlingPlayOf(id)` reads it all (Frenship, today's point, the player's game XP today, when it falls, the streak);
  `sendlingPlayDue(id)` is the keeper's preflight.

## The moves

**`SendlingZeroStartInit` (module `sendlingZeroStart`), born at zero, 2026-12-14.** Once, in the cut that adds the
module: every adopted Sendling never played with goes back to level 1 and 0 XP, and its start XP to 0. Never played
with (`LibSendlingZeroStart.neverPlayed`): it holds no XP but its start XP, has no Frenship point now or ever
(`sendlingDay`), was never patted or credited a day of play (either moves `lastPat` past its adoption), never fed a
treat, no skill point spent or respec, and no ride-along XP waiting. Its base level (rarity), base Shine, stake, Fuel,
traits, name and what it wears stay; every other Sendling is left exactly as it is (the owner's rule of that morning:
never lower a Sendling's XP or level, set aside for these alone). Each one emits `SendlingBornAtZero(id, xp, level)`;
`sendlingZeroStart()` says how many and how much XP. The game server's overall level never counted start XP, so no
player's level changes. sendy.gg at block 4,439: 13 of 33 Sendlings, 18,700 XP.

**`SendlingPlayInit` (module `sendlingPlay`), the owner's choice of 2026-12-05 ("Roll, keep the higher").** sendy.gg ran
the stats module's strict move first (below); this one then gives every adopted Sendling a start level rolled 1–10 from
its own box, as a new Sendling gets, and stands it at the higher of that and its level: XP only goes up, what is added is
start XP (never passed on by a Send-off), and its base level becomes the higher of the roll and the base level it had. Its
Frenship starts again at 0. A Sendling adopted under these rules already stands at its roll: only its Frenship changes.
`sendlingPlayMove()` says what it did.

**`SendlingStatsInit` (module `sendlingStats`).**

Once, in the cut that adds the module, every adopted Sendling moves to these stats: its pat points go to 0 (its pat
clock stays, so a Sendling patted today earns its next point tomorrow) and it gets a base level. The world.json init
runs it strict (`raise` false, the owner's "keep the same lvl"): it keeps its level and XP exactly, and that level is
its base level (most Sendlings of the time were level 1: base Shine 330). With `raise` true it would instead roll a
start level from its own box, as a new Sendling does, and stand at the higher of that and the level it has (XP only
up, what was added being its start XP): rehearsed on a copy of sendy.gg's save on 2026-12-05, not shipped, because a
raise can't be taken back and a strict move can still be raised later. Its XP, skill points, traits, name, what it wears, Fuel, jobs and everything else stay. Boxes not adopted
yet roll at adoption; a Sendling adopted under these rules already is left alone. `sendlingStatsMigration()` says what
it did; the game's own progress (Send Power levels, the Sendlands' skills, saves) is not on the diamond and is untouched.

## Reads

| View | |
|---|---|
| `sendlingStatsOf(id)` | level, XP, base level, start XP, base Shine, Shine, pat points, last pat, when it may be patted again, when a pat next earns a point, when points start to fall and whether they are falling, the thirteen skills, what its wearables add, and each slot's skill and boost |
| `sendlingSkillsOf(id)` | the thirteen and their boosts (any id: one wearing nothing reads the base) |
| `sendlingStatsChoicesOf(boxId)` | an opened box's ten rarity rolls (1–10) and base Shine |
| `sendlingStatsRules()` | the names, the base, the tier boosts, the base Shine formula, the rarity rolls' top, the pat gap and grace |
| `wardrobeTypeSkillOf(type)`, `wardrobeTypeSkillsOf(from, count)` | a type's skill, boost and whether the owner set it |
| `sendlingStatsMigration()` | whether the move ran, how many it moved and raised, how many types have a skill set |
| `sendlingZeroStart()` | born at zero's move: whether it ran, how many Sendlings it put back to 0 XP, and that XP in all |
