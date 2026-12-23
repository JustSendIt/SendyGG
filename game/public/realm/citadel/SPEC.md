# The Sendlands: the build spec

The owner's ask (2026-11-29): a high-stakes open world beside sendy.gg's base world. Its centre is **the Citadel**, the only safe place. Around it are monsters, quests and a growing danger.

The parts:
- **Skills:** RuneScape-style levels and WoW-style talent trees. Each skill teaches one crypto function of the Sendy world by doing it.
- **Items:** every item is a diamond asset, earned only through **Proof of Play**. Items are traded on the open exchange or bartered at NPC shops for equal world value.
- **Economy:** real economies of scale, and progression that needs real skill.
- **A changeable world:** player actions shape the world until another player changes it. No blocks.
- **Tone:** spiritual undertones.
- **Combat:** the best combat yet, with physics and skill.

The approved plan is `~/.claude/plans/velvet-doodling-mango.md`. This file is the contract between the builders. When the code and this file disagree, fix one of them; never leave them disagreeing.

**Owner decisions:**
- **Dying outside the walls** drops your **pack** (unbanked loot and carried supplies). It is the owner's for 10 minutes, then anyone's, then gone after an hour. Banked items and worn gear are always safe.
- **PvP** is allowed only in the **outer rim** (ring 3) and in the Colosseum (already there, untouched). On the rim, a killer may loot the pack at once. Colosseum fights drop nothing.
- **Your hero is the Kingdom Realm hero:** same Sendling, class and realm gear. The Kingdom Realm stays as it is.
- **All IP is original.** The reference picture was another game's map. Use no names, layout or art from it.

## Shared sources (never fork them)

| What | File | Who reads it |
|---|---|---|
| The land's shape: regions, rings, water, chasms, roads, every site with a stable id, the Citadel's anchors | `game/public/realm/citadel/geo.js` (pure JS: Node and browser) | everyone |
| The catalogue: XP table, tiers, 13 skills (with talents and lessons), 262 items, 170 recipes, 9 shops, 48 monsters, 13 regions, 64 quests, rules | `game/public/meta/citadel-catalogue.json`, written by `game/tools/citadel-catalogue.mjs` from `game/tools/citadel-lore.mjs` | everyone |

- **The catalogue is generated.** To change it, edit the generator or the lore, then run `node game/tools/citadel-catalogue.mjs`. A test runs `--check`.
- **Item ids** are positions + 1 and **only grow**: append, never reorder. An item's on-chain id is `KIND_ITEM | 4 << 200 | id`.
- **The skill index** is `skills[].index`: attack 0, defence 1, magic 2, vitality 3, hashing 4, farming 5, fishing 6, forging 7, trading 8, warding 9, validating 10, bridging 11, spirit 12.
- **XP:** `xp[L]` is the total XP to reach level L. `xp[99]` is 13,034,431. `levelOf(xp)` is the highest L with `xp[L] <= xp`.
- **Tiers:** tier t needs level `t === 1 ? 1 : (t-1)*10`.
- **Coordinates are metres** (layout 2, 2026-12-02; the first land's were tiles): x east, y south. The 3D world uses x and z = y, at the Universe's own scale. The land is 8800 × 8800 with its centre at (4400, 4400); `geo.fromLayout1` moves a first-land position. Older rows here that say "tiles" mean metres now.

## Words

- **Pack:** what a hero carries, kept off-chain by the server. At risk outside the walls; 28 slots, stacks to 9,999.
- **Vault:** the hero's on-chain holdings of citadel items, in all linked wallets plus its keyless citadel vault.
  - **Banking** (at the Vault anchor) mints the pack's bankable items on-chain through the operator.
  - **Withdrawing** burns Vault items into the pack.
- **Worn equals banked.** Gear, tools and relics count only while held on-chain. The server checks holdings, so a page can't wear what it doesn't hold.
- **Sparks ✦:** the world value unit (`items[].value`), computed from production cost. NPC barter needs the Sparks given to be at least the Sparks taken. There is no change.
- **Noise:** each region's corruption, 0 to 100. It rises 4 an hour, falls 0.15 per kill and 3 per purify. At 100 the region's boss walks the land as a world boss.
- **Proof of Play:** every XP point and every item comes from a server-checked act (below). On-chain daily caps bound it again.

## Level gates

- **Wearing gear, tools or relics** needs your level in the item's `skill` to be at least the item's `level`. Gear uses attack, magic or defence, as `items[].skill` says.
- **NPC barter** needs `max(level(item.skill), level(trading))` to be at least `item.level`. Trading is the skill that unlocks other skills' goods.
- **Gathering a node** of tier t needs that skill at level `tierLevel(t)`.
- **Crafting** needs the recipe's skill at its `level`, at its `station`:
  - `forge`: the Forge anchor;
  - `campfire`: any lit campfire, or the Tavern;
  - `shrine`: any shrine site, or the Sage's Garden.

## Combat numbers (builder D owns them; builder B mirrors them for PvP)

- **A hero's stats** = the class base (realm) + realm gear (realm rules) + worn citadel gear + skill levels × `rules.combat.perLevel` (atk 1.2 per Attack level, def 1.0 per Defense, mag 1.2 per Magic, hp 10 per Vitality) + talents.
- **Damage** = power × 100 / (100 + target def) × (0.9 to 1.1). A crit is 1.8×. A perfect-parry riposte crits.
- **Monsters** take `hp`, `dmg`, `def`, `speed`, `aggro`, `xp`, `tellMs`, `ai`, `element`, `weak` and `drop` from the catalogue. Their level is the catalogue's; a spawn at a deeper spot (`geo.levelAt`) may scale them up by up to 20%.
- **Combat XP** (RuneScape style) goes to Attack for melee damage dealt, Magic for spell damage dealt, Defense for damage blocked or parried, and Vitality for a third of all three. A kill's total XP is the monster's `xp`, split by the damage mix. The server caps that split at `xp`.

---

## A. Chain: module `citadel` (builder A)

**Files:**
- `contracts/citadel/{CitadelFacet,CitadelViewFacet,CitadelAdminFacet,CitadelInit}.sol` and `contracts/citadel/libraries/LibCitadel.sol`. Storage is ERC-7201 `send.universe.citadel`, with the `@custom:storage-location` annotation; the MODULE key is `"universe.citadel"`.
- `contracts/citadel/CITADEL.md`, `test/citadel/Citadel.t.sol`, `lib/seeds/citadel.ts`.
- `lib/world.json`: an entry with `optional: true` and group `"Sendy's Universe"`.
- `contracts/libraries/LibSendPower.sol`: the kinds `game.citadel.bank`, `game.citadel.barter`, `game.citadel.level` and `game.citadel.quest`; the array count goes 93 → 97.

**Plumbing:**
- `game/gate/cast.mjs` `OFF_CAST`;
- `game/sendrh/abi.mjs` `ABI_SOURCES` row `["citadel", null, true]`, plus its pinned list in `game/sendrh/test/sendlings-relay.test.mjs`;
- `game/sendrh/glue.mjs`: `RELAY_BUCKETS` and `RELAY_GAS_CAPS` for `/^citadel[A-Z]/`;
- regenerate `game/public/js/owner-fns.json` (`node game/tools/owner-fns.mjs`);
- README sync;
- `test/send-power.ts` if it pins the table.

Copy `contracts/realm/` patterns exactly: `LibRhAccounts.requireOperator()`, `activeActor()`/`walletActor()`, `deliveryOf` to the first wallet, else the vault (`keccak256("send.universe.citadel.vault", account)`), `LibLedger` mint and burn, `Guarded` pause and reentrancy, and `LibSendPower.earn`.

**Types** (seeded from the catalogue; owner-added after):
- `struct CitadelType { uint8 skill; uint8 tier; uint8 level; uint8 kind; uint8 slot; bool bound; int16 atk; int16 def; int16 mag; int16 hp; uint16 bonusBps; uint64 value; uint32 dailyCap; string name; }`
- kind: 0 material, 1 tool, 2 gear, 3 supply, 4 relic, 5 key.
- slot: 0 none, 1 rhand, 2 lhand, 3 head, 4 body, 5 feet, 6 relic, 7 tool.

**Moves:**
- **`citadelBank(uint256 account, uint16[] ids, uint256[] amounts, bytes32 batch)`**: operator only, the Proof of Play bridge.
  - Refuses: a used batch, an unknown Send ID, an unknown type, mismatched lengths.
  - Per type, it first spends the account's **re-bank allowance** (from deposits), then the type's `dailyCap` per Send ID per UTC day. Anything past both is refused, and the whole call reverts.
  - Mints to `deliveryOf(account)`.
  - Earns `game.citadel.bank` once per call.
- **`citadelDeposit(uint16[] ids, uint256[] amounts)`** (`activeActor`, relayable) takes items from the Vault into the pack.
  - It burns from the caller's wallet when the wallet signs, and from the account's vault when relayed.
  - It adds the amounts to the account's re-bank allowance.
  - It emits `CitadelDeposited(account, ids, amounts, holder)`, which the server credits to the pack.
  - Bound items can be deposited.
- **`citadelWithdraw(uint16 id, uint256 amount, address wallet)`** (relayable) moves an item from the vault to one of the account's own linked wallets.
- **`citadelBarter(uint16 shop, uint16[] giveIds, uint256[] giveAmounts, uint16 wantId, uint256 wantAmount)`** (`activeActor`, relayable; source as for deposit):
  - The shop must exist, be open and stock `wantId`.
  - Nothing bound may be given or taken.
  - The level gate is `max(level(skill), level(trading)) >= type.level`, using on-chain XP.
  - Burns everything given and mints the wanted amount if `Σ value(give) * amount >= value(want) * wantAmount`. There is no change.
  - Emits `CitadelBartered`, and earns `game.citadel.barter`.
- **`citadelRecordXp(uint256 account, uint8[] skills, uint256[] xp, bytes32 batch)`** (operator):
  - Adds XP within `rules.xpPerDayCap` per skill per UTC day.
  - Refuses a used batch and any skill index above 12.
  - Earns `game.citadel.level` once for each level crossed (cap that loop).
- **`citadelQuest(uint256 account, uint16 questId)`** (operator): sets the quest bit (a bitmap), adds quest points, and earns `game.citadel.quest`. Repeats are refused, except quests flagged daily (owner-set), which may be recorded once per day.

**Views:**
- `citadelType(id)`, `citadelTypes()`, `citadelTypeCount()`;
- `citadelItemId(id)` returns the ledger id;
- `citadelHeldOf(account, ids[])` sums the vault and every linked wallet;
- `citadelVaultOf(account)` returns (vault, delivery);
- `citadelXpOf(account)` returns uint256[13]; `citadelLevelsOf(account)` returns uint8[13] (XP table on-chain: the 99 values as a constant array or a pure function; a test compares it with the catalogue);
- `citadelQuestsOf(account)` returns the bitmap and points;
- `citadelShop(shop)` and `citadelShops()`;
- `citadelBankedToday(account, id)`, `citadelAllowance(account, id)`, `citadelBatchUsed(batch)`.

**Owner powers:**
- `citadelAddType(...)` and `citadelAddTypes(...)` (batch, for the seed);
- `citadelSetType(id, value, dailyCap, bound)`, which changes only those three; skill, tier, level, kind, slot and stats never change;
- `citadelSetShop(shop, open, stock[])`, `citadelSetDaily(questId, bool)`, `citadelSetXpCap(uint256)`;
- pause is the shared `Guarded` key.

**The seed** `lib/seeds/citadel.ts`:
- adds every catalogue item in id order, in batches (watch the gas);
- adds the 9 shops (shop id = position + 1) with their stocks, and marks the quests whose kind is `daily`;
- marks the relayable moves (`citadelDeposit`, `citadelWithdraw`, `citadelBarter`) with `rhSetRelayable`, as realm does;
- uses step keys `seed.citadel.<step>`.

**Tests** (Solidity):
- bank caps per type per day;
- allowance first, then cap;
- a reused batch; an unknown Send ID; vault delivery when there's no wallet;
- deposit burns from the right holder and grows the allowance; withdraw only to own wallets;
- barter value rule, level gate, bound refusal, shop stock, and no change;
- XP cap per day; the level view against the catalogue table at 1, 2, 50, 92 and 99;
- quest bitmap, repeat refusal and daily;
- pause; owner limits (stats immutable);
- XP kinds (the chain's points) paid.

Also `test/world.ts` (selectors and size), `test/storage-namespaces.ts`, and the practice-upgrade tests. Both profiles must pass: `npx hardhat test solidity` and the production profile the repo uses.

## B. Server: `game/meta/citadel.mjs` (builder B)

**Wiring:**
- Mount it like `realm.mjs`: `createCitadel({ chain, db, realm })` in `game/meta/index.mjs`, and the route in `game/meta/routes.mjs`.
- Room `citadel` is added to `ROOM` in `game/meta/realm.mjs`, which owns the socket. Add a small hook so citadel.mjs can (a) see `move` and `hit` frames in room `citadel` and (b) broadcast server frames (`world`) into it.
- Tables `citadel_*` in meta.db, documented in `game/PRIVACY.md`.
- Guests (account 0) get read-only answers and earn nothing.

**HTTP** (`/api/rh/meta/citadel…`; JSON; the session cookie identifies the Send ID, as for realm):

| Call | Does |
|---|---|
| `GET /` | `{ me, save, xp: {skill: n}, levels, talents, pack: {key: n}, quests: {key: {step, counts, done, at}}, held: {key: n} (on-chain, cached 15 s), graves: [mine], rules: {...}, world }` |
| `POST /save {save}` | position, hp, mana, prefs, waypoints (≤ 8 KB). Talents are not saved here (see `/talent`) |
| `POST /act {act, …}` | the one Proof of Play door, below. Returns `{ ok, xp: {skill: +n}, levels, items: {key: +n}, pack, quest: {...}, world: {changed}, error? }` |
| `POST /bank` | at the Vault anchor (from the server-tracked position): moves every item in the pack to on-chain through `citadelBank` (operator, `chain.send`), batched per call. Pending until mined, then cleared. Returns per-type amounts refused by caps (those stay in the pack) |
| `POST /withdrawn {tx}` | after a client `citadelDeposit`, the server reads the receipt's `CitadelDeposited` and credits the pack, once per tx |
| `POST /talent {skill, talent}` / `POST /respec {skill}` | spends points (`floor(level/10)` per skill, each talent costs its rank, the rank below needed); a respec costs `rules.respecCost` from the pack at a Guild anchor |
| `GET /legends` | top 50 by total level, by quest points, by vault worth in Sparks (on-chain holdings × value), cached 60 s |
| `GET /world` | the whole world state (below) |

**Acts** (`POST /act`). The server keeps each signed-in hero's last position from their own `move` frames in room `citadel`. Every act needs that position within its reach; a stale position (over 5 s old) is refused.

| act | fields | checks → result |
|---|---|---|
| `gather` | `node, quality (0..1)` | node exists in `SITES.nodes`; within 3 tiles; not depleted; level ≥ tier; at least `actionSecs[tier] × (1 - talent haste)` since your last gather of that skill; XP per hour cap. XP = `actionXp × (0.5 + 0.5·quality)`; yield 1 (double or tier-up by talents and tool bonus, rolled by the server). Depletes the node for `30 + 15·tier` s. Trading's "nodes" are `SITES.posts`; Spirit's are spirit nodes and shrines |
| `kill` | `monster, x, y, dmg: {melee, magic, blocked}` | monster in the region at (x, y) per catalogue; within 30 tiles of you; one kill per type per `respawnSecs/3` (bosses: `respawnSecs`); XP split by `dmg`, total ≤ `xp`; drop: `core_<tier>` × coreN, extras rolled; Noise −0.15 (more with talent) |
| `craft` | `recipe, n` | station in reach; level; inputs in pack → outputs; Forging (or the recipe's skill) XP |
| `use` | `item` | a supply in the pack is consumed; returns heal amounts (client applies) |
| `learn` | `lesson, answers[]` | quiz answers all right → the quest step |
| `talk` | `npc` | the anchor (or camp or merchant) in reach → a quest step |
| `meditate` | `site, quality` | a shrine, spirit node or the garden in reach; once per 20 s; Spirit XP; a quest step; the shrine's builder gets XP |
| `build` | `kind (campfire, shrine, bridge, waystone, sign, water), site?, phrase?` | costs per `rules` from the pack; site rules (bridges at bridge sites, shrines at shrine sites; a campfire anywhere outside the walls; a sign phrase from the list; water on a crop at a plot) → world state, Spirit or Bridging XP |
| `light` | `beacon` | in reach; the beacon then needs a 45 s hold (a second `light` with `done: true` after the wave, with a kill count ≥ 3 in its region since the first) → the beacon is yours for 24 h |
| `purify` | `region` | at a shrine in that region, costs `spirit_<tier>` ×1 → Noise −3 |
| `die` | `x, y, by?` | the pack becomes a grave at (x, y) (only outside the walls). `by` = an attacker id: valid only on the rim, with a hit from that account logged in the last 10 s → that account may loot at once |
| `loot` | `grave` | within 3 tiles; allowed by its age or owner (or the rim killer) → contents into your pack (overflow stays) |
| `plant` / `harvest` | `plot, item?` | Genesis Meadows plots: one crop per plot per hero. Growth `30·tier` min (watering by others −10% each, up to 3). Harvest → `farming_<tier>` × 3 to 5 and XP |
| `travel` | `waystone` | both waystones lit by you; costs `rules.waystone.cost` → returns the destination |
| `quest` | `quest, start: true` | starts a quest (level and `after` met). Steps advance from the other acts automatically, server-side. `chain` steps: on any `GET /` or act, check the account's Send Power earned of that kind since the quest started (read LibSendPower's events or views; pick the cheapest way) |

**Quest completion** pays: XP; items into the pack, then banked as usual; points. It then queues `citadelQuest(account, id)` and the XP to `citadelRecordXp` in the background, at most one tx per account per 30 s. Dailies reset at 00:00 UTC.

**World state** (in memory and meta.db; broadcast as `{type:'world', payload:{...diff}}` in room `citadel`, at most twice a second):
- `nodes: {id: depletedUntil}`;
- `beacons: {id: {account, name, until}}`;
- `noise: {region: 0..100}`, ticked each minute;
- `structures: [{id, kind, x, y, by, name, until, phrase?}]`;
- `plots: {id: {account, crop, plantedAt, waters}}`;
- `graves: [{id, x, y, owner, ownerName, until, publicAt, killer?, n}]`, with contents only to whoever may loot;
- `bosses: {region: {alive, until}}`.

**PvP check:** a `hit` frame in room `citadel` is relayed only if both heroes' last positions are on the rim (`geo.isPvp`), within 4 tiles, and the frame's damage ≤ the attacker's server-computed max hit: on-chain realm stats, citadel gear held, levels and a crit. Log it for `die {by}`.

**Limits:** every act rate-limited per account (a token bucket: 6 a second, burst 12); a pack over 28 slots refuses new stacks; JSON bodies ≤ 16 KB.

**Tests** (`game/meta/test/citadel.test.mjs`, node:test, a stub chain like `realm.test.mjs` does):
- too-fast gather, depleted node, far node, wrong level;
- a kill outside its region, kill rate, the XP split cap;
- craft without inputs or away from the station;
- grave timing (owner, then public, then gone), rim killer loot, no grave inside the walls;
- bank batches and cap refusals left in the pack, withdraw credit once per tx;
- talents points and respec cost; quest steps and rewards;
- daily reset; chain-step check against a stub;
- world broadcast diff;
- PvP hit refused off the rim or over the cap.

## C. The land and art (builder C)

**Files (layout 2, the Universe's land mode):** `realm/citadel/land.js` (pure: `landArea()` the land as one object, no whole-land grid; `chunkFacts(i, j)` / `chunkJob` a 128 m chunk's walk grid (1 m cells) and props on demand; the crossings with their deck heights; the Citadel's plan and the villages' at true size), `realm/citadel/ground.js` (the ground's colours), `realm/citadel/terrain.js` (the ground's heights: the server's builder's), `realm/citadel/art.js` (the Citadel, the sites by 512 m tile, the crossings, the world state, the maps), `kit.js` (the builders), `weather.js`, `ambience.js`; and `js/meta/land/`: `stream-land.js` (the ground streamed at 2, 8 and 32 m, stitched, and the water), `scenery.js` (the Universe's trees and props pooled per kind, the far forest, grass, villages, folk), `ground-core.js` (pure: the ground for the physics and the colliders' hook). The old realm page (`world3d/main.js`) no longer draws the land: `/citadel` is the Universe's. The hooks are `import { art } from './art.js'` (also `ctx.art`); they keep state set before the land is drawn.

- **Everything comes from geo.js:** regions, ring borders, water (lakes, rivers, sea, bogs, lava), chasms and rifts (blocked), roads, the Citadel octagon, walls (blocked except the 4 gates), every site and anchor. Never invent a position the server can't know.
- **The Citadel:**
  - walls with walkways and towers, 4 gatehouses with banners and wardens;
  - the Send Flame spire in the central plaza, alive and glowing;
  - buildings at each anchor (Vault, Exchange, Council Hall, Tavern, Hall of Legends, Sage's Garden, Shrine of Return, the Forge, 4 Barter Row stalls, 12 guild booths), each with its name on a sign;
  - streets and lamps.

  Use the Kingdom's landmark GLBs (`landmark()` in `realm/lib/sendy3d.js`) where one fits, and the `put()`/`buildGroup()` toy-finish geometry elsewhere. Lilac and plum stone, neon trim.
- **The regions:**
  - new ground styles: sand, ash, snow on the peaks' tops, swamp, crystal, canyon, ruin, void;
  - per-region props: crystal outcrops and veins, farm fences and windmills, piers and reeds, a dense wood with clearings, gorge cliffs with broken and mended bridges, validator spires, dunes and oasis palms, ruined towers and columns, bog trees and boardwalks, lava pools and obsidian, reef rocks, coral and the sea, floating void rocks and rifts, and the Ascendant Gate;
  - every site drawn: nodes by skill and tier, beacons (unlit or lit, with the holder's colour), shrines, waystones, camps with tents, plots, trading posts, merchant carts.

  World-state changes (lit beacons, structures, depleted nodes) are drawn by builder E through hooks you export: `art.setBeacon(id, state)`, `art.setNode(id, depleted)`, `art.addStructure(s)` / `removeStructure(id)`, `art.setPlot(id, state)`, `art.setNoise(region, v)` (the sky and fog tint).
- **Performance:** the ground streams round you (a few ms of building a frame, nearest first; one ring of slack before a piece goes), every repeated prop is one instanced draw for all that's near (a pool per kind), and phones and low quality tiers keep smaller rings. Feet stand on the very triangles drawn.
  - Targets: desktop draw calls under 400 and 60 fps on the reference Mac at the Citadel and out in every region; phone emulation playable; ground memory bounded (well under 150 MB).
  - Report `meta.landHook.stats()` (the land, the scenery, the art) and `meta.stats()`.
- **Weather and sky per region:** rain, mist, dust, ash, embers, fog, aurora, void shimmer. Noise above 60 darkens it.
- **Ambience:** region music moods (reuse `realm/world3d/sfx.js` and the game's music engine if it's reachable), birds, critters, caravans on the roads.
- **The way in:**
  - a portal in the base world (Sendy's Universe, `game/public/js/meta/`: a door like the realm's) labelled "The Sendlands", on the islands near the Kingdom side;
  - a door in the Kingdom Realm hub (`realm/hub.js`);
  - the minimap (`drawMinimap` in main.js) shows the land's regions coloured, the walls, the roads, the water and you. A full map (M) shows region names and levels.

  The route `/citadel` exists already: `routes.js`, `realm.js` and the `AREAS.citadel` entry.
- **Tests:** `citadel-land.test.mjs`: a chunk's facts put no blocked metre or prop on a road, an anchor or a site, a hero can stand within reach of every site, the crossings span the water (or the chasm) at the right heights, every site's ground joins a Citadel gate (ring 1 without the bridges), a chunk's facts are the same every time and stay small. `land-ground.test.mjs`: feet on the drawn triangles, no cracks between levels, the colliders' hook. Plus `routes.test.mjs`.

## D. Combat and monsters (builder D)

**Files:** `world3d/main.js` (combat: swing, `hitMonster`, foes' AI, the hero's physics, parry, dodge, guard, projectiles; shared with the Kingdom Realm and the Colosseum); `realm/citadel/monsters.js` (catalogue monsters into the engine's `MONSTERS`, the spawn manager, AI archetypes); `realm/citadel/death.js` (dying in the land, graves, the rim's PvP); `ctx` members in the "combat (builder D)" block.

- **Swept weapon arcs:** sample the weapon tip along the swing over frames and hit what the arc passes through. Weapon weight (from the realm item, or the citadel slot and tier) sets swing time, reach, stagger and knockback.
- **Combos:** light, light, heavy, with charge attacks (hold). Aerial attacks.
- **Momentum knockback by mass:** each monster's `mass` comes from size and tier. A foe knocked into a wall, tree or another foe takes splat damage and staggers.
- **Posture:** player and foes each have a posture bar. Blocks and heavy hits fill it; when it breaks, the target is staggered and open to a critical.
- **Perfect parry:** guard within `rules.combat.parryMs` of impact → the attacker staggers, and the next hit is a riposte crit.
- **Perfect dodge:** i-frames for `perfectDodgeMs`, plus `slowmoMs` of slow time.
- **Projectiles** (foes' spit, your staffs and wands) have real ballistics: arc, gravity, travel time, lead targeting by tier.
- **Elements:** fire, frost, storm and void, with `weak`. Light is the Spirit aura and relic damage: void foes take 1.5× from it.
- **AI archetypes** (catalogue `ai`), each with a visible tell of `tellMs`:
  - melee, lunge, slam, spit, charge;
  - blink: teleport behind you;
  - summon: calls 2 adds;
  - mimic: sleeps as a chest or prop until you're within 2 tiles;
  - lure: drifts toward you looking friendly (no aggro colour), then strikes;
  - mirror: the Shadow Self. It copies your weapon, stats and last moves, and reads your dodges.

  Group foes flank. Bosses have two or three phases with an enrage. Harder tiers use shorter tells, feints and combos, not just more HP.
- **Spawn manager:** keep monsters only within about 40 tiles of the player (despawn far, respawn by `respawnSecs`). Spawns go in their region away from roads and the walls, more of them at higher Noise. No monster ever enters the Citadel: the walls block and AI turns back. Boss lairs sit at fixed spots in their region (pick them from geo: the region's farthest camp).
- **Death in the land:** at 0 HP outside the walls, the hero falls, posts `die`, sees "Your pack lies where you fell (10:00)", and wakes at the Shrine of Return with full HP. A grave marker is drawn, with a beam you can see from afar. Inside the walls nothing can hurt you: no monsters, and PvP is off.
- **PvP on the rim:** "Entering the rim: heroes can fight you here, and a hero who downs you may take your pack at once." Hits on other heroes go as `hit` frames (the server checks). Show a red rim border on the HUD while there.
- **The Colosseum** gets the same combat. It changes nothing else there.
- **Tests:** a node test of the pure combat maths (`realm/citadel/combat-math.js`: damage, posture, parry window, knockback by mass, XP split). Headless playtest numbers through `__world3d`: a parry staggers, a dodge gives i-frames, wall splat, mimic wake.

## E. Systems and UI (builder E)

**Files:** `realm/citadel/index.js` (replaces the stub; `start(ctx)` returns `{ update(dt, now), onKill(m) }` plus anything D needs), `net.js` (the server calls above), `skills.js`, `talents.js`, `gather.js` (the mini-games), `quests.js`, `ui.js` and `ui.css` (panels), `world.js` (the world-state client: socket `world` frames, which drive C's `art.*` hooks), `vault.js` (bank, withdraw via the relay or wallet as realm does, barter, Exchange), `legends.js`, `spirit.js` (aura, meditation, the Sage); `ctx` members in the "systems (builder E)" block.

- **Skills panel (K):**
  - 13 skills in a grid with icon, level, XP bar and next unlock; total level; quest points.
  - Each skill opens its talent tree: two branches, three ranks, points spent and left, and respec at its guild.
  - A level-up shows a big moment: sound, burst, "Hashing 30! Plasma tier unlocked".
- **Mini-games** (each about 2 to 4 s, keyboard, mouse, touch and gamepad; quality 0..1 goes to `gather`):
  - **Hashing:** a hash readout spins; strike (Space or tap) while it shows leading zeros. The window shrinks with tier and grows with tool and talent.
  - **Fishing:** cast, wait for the bite, then reel while keeping the tension needle in the band. Deeper pools pull harder.
  - **Farming:** plots at Genesis Meadows: plant, water (others too) and harvest when ripe. Wild Yield Blooms: a short tend rhythm.
  - **Validating:** attest on the beat: blocks arrive on a lane and you tap on the line. A forked (red) block must not be attested.
  - **Bridging:** balance a span: keep the load marker centred while weight shifts.
  - **Warding:** a contract scroll or a phisher's pitch shows 4 to 6 lines; tap the red flags (catalogue lessons give the ideas; write 40 or more short scroll lines covering approvals, mint authority, blacklists, fake support, urgency, seed requests and lookalike links).
  - **Trading:** a price line moves; buy low and sell high within a few seconds at a trading post (marks, not SEND).
  - **Spirit:** breathe in 4, hold 4, out 6, by holding and releasing.
- **Quests:**
  - a quest log (J): tracked quest, steps with counts, rewards;
  - givers marked with ! (available) and ? (done);
  - dialogue boxes in Sendy style;
  - lesson cards and the quiz from the catalogue (`learn`);
  - main-quest "chapter" title cards with the region's virtue line.
- **Pack and Vault:**
  - the bag shows the pack (at risk) apart from the Vault (safe);
  - at the Vault: "Bank everything", per-item withdraw (`citadelDeposit` through `REALM.relay` for vault accounts, or the wallet);
  - worn gear, tools and relics chosen from held items (the paperdoll uses the realm hero's look; citadel gear maps to wardrobe pieces as `PIECE` does, by slot and tier tint).
- **Barter Row and merchants:** each stock item shows its Sparks, your level gate, and a "give" picker from your pack, Vault-held items first. The total must reach the value, and the panel says the surplus is kept. Barter happens on-chain (`citadelBarter`). Outside the walls, merchants' trades are the same.
- **The Exchange:** list, buy and cancel citadel items for SEND through the Bazaar functions (`bazaarListLot` and so on; see `game/public/js/game/play/bazaar.js`), and teach `waresOf` there to show citadel items too.
- **World:**
  - beacons: light, the hold wave, the holder's name over the beacon;
  - Noise per region on the HUD as a bar by the area title;
  - structures to build from a radial menu (campfire, shrine, bridge, sign, water) with costs;
  - waystone travel; graves (yours with a timer, others' "lootable in 3:12");
  - world bosses announced in chat.
- **The Hall of Legends:** a board at its anchor (and a Menu entry) from `GET /legends`.
- **Spirit:** an aura ring on your hero that grows with level, a resting heal at fires; the Sage's lines by region (catalogue `regions[].line`); daily practices.
- **HUD:** region name and level band; "Safe" or "Danger" or "PvP" state; the Noise bar; the tracked quest. The text floor and phone rules of the existing realm HUD hold. Everything works at 390 wide.
- **Tests:** node tests for the pure parts (talent points, the XP and level maths, quest step matching), and a headless playtest walking the first main quest end to end on a stub or throwaway server.

**What E's client sends and reads** (B, match these; `game/tools/citadel-quest-init.js` is a stand-in that speaks them):
- `talk {npc}`: `npc` is the anchor id (`garden`, `tutor_farming`, `vault`…), a camp id or a merchant id; the step's `npc` is matched by the anchor's `npc` or `name`.
- `quest {quest, start: true}`: `quest` is the quest key. `learn {lesson, answers}`: `lesson` is `"spirit.1"`. `gather {node}`: Trading posts' ids are `post-<tier>`.
- `reach {site}`: posted when the hero stands within the spot's reach of a running quest's `reach` site (a site id, `oasis`, `ascendant`). Check the position and move the step.
- `light {beacon}`, then `light {beacon, done: true}` after the wave. `travel {waystone, from}` answers `{ ok, to: {x, y} }` (else the client uses the site). `use {item}` answers `{ ok, heal }`.
- Barter steps come from on-chain `CitadelBartered` events (the client barters by the relay or the wallet, then re-reads `GET /`).
- Answers: `quest` (or `quests`) is `{ key: {step, counts, done, at} }` for the quests that moved; `world` is a diff (below); `levels`, `pack`, `held`, `talents` replace. `POST /bank` answers `{ banked: {key: n}, refused: {key: n}, pack, held, pending? }`.
- `GET /`: `me` is `{ account, name, wallets: [addr] }`; `guest: true` for account 0; `save.prefs` keeps `{ worn: {slot: key}, tracked }`. Quest `level` is held against the hero's best skill level.
- World: times are ms since the epoch. A diff's map parts (nodes, beacons, noise, plots, bosses) merge, `null` deletes; its list parts (structures, graves) come whole. A lit waystone is a structure `{ kind: 'waystone', site, by }`; `citadel-waystone` is everyone's.
- `GET /legends`: `{ level: [...], quests: [...], worth: [...] }`, rows `{ account, name, value }`.

**Keys on the land:** K skills, J quests, G build (J and K are the realm's swing and cast keys elsewhere: on the land a click swings and a right-click casts). main.js asks `LANDSYS.action()` first in `currentAction()`, and the socket room is `citadel`.

**What E reads of the others:** C's `art.js` exports (named, or a default object) `setBeacon`, `setNode`, `addStructure`, `removeStructure`, `setPlot`, `setNoise` and, if it likes, `setRegion(id)`; `?noart` skips the import. D: `m.citadel` (or `m.key`/`m.type`) is the catalogue key and `m.dmg = {melee, magic, blocked}` on each land monster; `ctx.spawnAt(key, x, z)` if D has one (the beacon wave uses it, else `spawnMonster`); death.js posts `die`/`loot` through `LANDSYS.act`, and reads `LANDSYS.levels()`, `fx()`, `worn()`, `gearStats()`.

---

## Rooms: every building's inside, and its daily loop (Ship 2, 2026-12-03)

`rooms.js` (pure, shared by server and client) lays out each room. A **pocket** lies under its own building: its way in
is exactly under the door (same x and y, only lower), so the server's two-dimensional position sees no jump going in or
out, and standing inside the Vault is being at the Vault (`atAnchor`: the bank, the Forge's crafting, a guild's respec,
a keeper's ear). Its floor is `BELOW` (22 m) under the lowest ground over it. Pockets: the Vault, the Exchange, the
Council Hall, the Lantern Tavern, the Forge, the Hall of Legends (under the north avenue), eleven guilds' workshops
(under their booths; the Forge is the forgers', the Sage teaches Spirit in the garden) and the four trading posts'
cellars. **Open** rooms have no pocket: the Sage's Garden, Barter Row and the Shrine of Return, as the town draws them.

A room's **stations** are where its loop is worked. The server's `work {station}` act checks the hero stands within
the station's reach (+`WORK_PAD`), no sooner than its `secs` since the last work there, and in order (`after`: the kind
worked last, in the same room, within `WORK_AFTER_MS`; `minSecs`/`within` for the trial's bell). A quest's `work` step
names a station kind or id; `distinct` asks for that many different stations (three guilds, three stalls). Eleven
daily loops (catalogue ids 65–75) are worked this way; the live upgrade adds them on chain (`citadelQuestCalls`).

The client (`js/meta/land/rooms-3d.js`) builds a room as you near its door, hidden until you go in; going in and out
is a 0.2 s fade. Inside, the land's ground and camera hooks give way to the room's own colliders (`ground-core.js`
`room`), there's no flight, and a reload puts you back at the door (`layout.saveAt`). Each station is played with the
one Use button (`rooms/plays.js`: pump, beat, dial, breathe, tap, or a room's own `make`); each room's art is
`rooms/<kind>.js`. Keepers serve from inside (`SERVED`); outdoors their quest marks hang over their doors.

## Working rules (all builders)

- **Worktree.** Each builder has its own git worktree (`~/sendlings-port/cit-<a|b|c|d|e>`, branch `cit/<a..e>`) from `port/integrate` at the spec commit. Commit there often. Don't push, merge or rebase onto main: I integrate.
- **Files.** Touch only your files. If you must change a shared one (geo.js, the catalogue generator, the lore, main.js outside your areas), keep the change small and list it in your report.
- **Node** is `~/.nvm/versions/node/v24.21.0/bin/node`; `/usr/local/bin/node` is v22 and fails on `.ts`.
- **Throwaway server:** `PUBLIC_ONLY=1 PUBLIC_ORIGIN=http://127.0.0.1:<port> SEND_GAME_SAVE=<scratch> PORT=<port> node game/server.mjs`. Ports: A none (contracts), B 4872, C 4873, D 4874, E 4875.
  - Kill only your own PID, never `pkill`.
  - Headless: `node game/tools/playtest.mjs --url http://127.0.0.1:<port>/citadel --init <file setting localStorage realm_character> --script steps.js --shots dir`.
- **Style:** match the surrounding code: comment density, naming, the realm's idioms, the text floor, phone layouts.
- **Copy:** never write "Metaverse" in new copy. Use no real-world brands or other games' names.
- **Commits** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Credits:** the owner wants low credit use. Work directly, don't spawn sub-agents, and keep your final report short: what you built, its tests, any shared-file changes, and what's left.
