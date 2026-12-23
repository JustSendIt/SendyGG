# The Sendlands (module `citadel`)

The open world beside Sendy's Universe: the Citadel at its centre, the only safe place, and thirteen regions of
monsters, nodes, shrines and beacons around it (`game/public/realm/citadel/SPEC.md`). Thirteen skills level to 99,
and every item is a ledger item earned only through **Proof of Play**. Group **Sendy's Universe**, optional in
`lib/world.json`, so `PRACTICE_UPGRADE=all` cuts it into a live world in place (no facet of another module changes).

| | |
|---|---|
| Facets | `CitadelFacet` (the operator's bank, XP and quests; the Send ID's deposit, withdraw and barter), `CitadelViewFacet`, `CitadelAdminFacet` |
| Init | `CitadelInit.initCitadel()`: the daily XP cap per skill (2,000,000); runs once |
| Library | `libraries/LibCitadel.sol`, ERC-7201 `send.universe.citadel` |
| Pause and lock key | `universe.citadel` |
| Ledger ids | `KIND_ITEM` with `CITADEL_BASE` (4 << 200) in the sub-id: type `id` is `CITADEL_BASE \| id`, named at its add (`symbol` "CITADEL"). The Sendlings group holds 1 << 200 and 2 << 200, the Kingdom Realm 3 << 200 |
| Seed | `lib/seeds/citadel.ts`: the catalogue of `game/public/meta/citadel-catalogue.json` (262 types in batches of 30, 9 shops, 64 quests, 5 of them daily), the XP table check and the three relayable moves |
| Send Power | `game.citadel.bank` (the operator's bank, to the player), `.barter`, `.level` (each level crossed once, at most four a record), `.quest` (a daily once a day) |
| Play layer | `game/public/realm/citadel/` (the land, combat, systems and UI) |
| Server | `game/meta/citadel.mjs`: the pack, positions, acts, graves and the world state (`/api/rh/meta/citadel…`) |
| Tests | `test/citadel/Citadel.t.sol`, `game/meta/test/citadel.test.mjs` |

## On-chain and off-chain

The land is a real-time game: a fight, a cast line or a hash strike is decided in the player's browser, which no
chain can check. So the line runs where value does.

| On the diamond | Off-chain (the game server, per Send ID) |
|---|---|
| the item types: skill, tier, level, kind, slot, stats, bonus, value in Sparks, daily cap, bound | the **pack**: what a hero carries outside the Vault, at risk outside the walls |
| the **Vault**: copies held by the Send ID's wallets and its keyless citadel vault | positions, HP and mana, talents, quest steps and counts |
| each Send ID's banks per type per UTC day, and its re-bank allowance | every act: gathers, kills, crafts, builds, beacons, graves, plots |
| XP in each of the 13 skills (levels from the catalogue's table), quests done and quest points | the world state: nodes, beacons, Noise, structures, bosses |
| the NPC shops' stock, and barter at equal value | |

**Banking is the one bridge in, and the chain bounds it.** The server checks every act (`POST /act`), keeps the
result in the pack, and at the Vault anchor asks the operator to call `citadelBank(account, ids, amounts, batch)`.
Per type, the diamond spends the Send ID's **re-bank allowance** first, then the type's `dailyCap` per Send ID per UTC
day; anything past both is refused, never trimmed, and the whole bank reverts (`citadelBankRoomOf` tells the server
what fits first). It refuses a batch it has seen (banks and XP records share the ids) and a Send ID that doesn't
exist. Copies land in the Send ID's first linked wallet, or, for a Send ID with no wallet (an email sign-up), in its
keyless citadel vault (`citadelVaultOf`). So a cheating page can earn at most its own capped share of each type a
day (400 Spark Hash Crystals, 8 Spark Blades, 1 Citadel Writ…); it can never mint SEND.

**Withdrawing to the pack is a deposit, and it earns its way back.** `citadelDeposit(ids, amounts)` burns Vault
items (relayed: from the vault; signed by a wallet: from the vault first, then that wallet) and adds them to the
Send ID's re-bank allowance, so the same items can be banked again later outside the caps. The server credits the
pack from the `CitadelDeposited` event, once per transaction. `citadelWithdraw(id, amount, wallet)` (relayable, open
while paused) moves vault copies to one of the Send ID's own wallets.

**Bound items never trade.** A bound type (the Citadel Writ, the Ascendant Halo) is always banked into the vault,
never withdrawn to a wallet, never given or taken at a shop; it can still be deposited into the pack. Gear, tools and
relics count as worn only while held (`citadelHeldOf` sums the vault and every linked wallet), which the server checks.

**Barter is at equal world value, with no change.** `citadelBarter(shop, giveIds, giveAmounts, wantId, wantAmount)`
needs the shop open and stocking `wantId`, nothing bound on either side, and the Send ID's level in the wanted type's
skill **or in Trading** at least the type's level (on-chain XP). It burns everything given (as a deposit does) and
mints the wanted amount to the same holder when Σ value × amount given reaches value × amount taken; a surplus is
kept. Each line is at most 2^64 − 1, so value (a uint64) × amount stays below 2^128 and the sum of 32 lines can't
overflow.

**XP and quests are recorded, never claimed.** `citadelRecordXp(account, skills, xp, batch)` adds XP within the daily
cap per skill per UTC day (refused past it) and earns `game.citadel.level` once for each level crossed (at most four a
record). The XP table is on-chain (`citadelXpTable`, 0 to 99, 13,034,431 at 99) and must equal the catalogue's `xp`:
the seed refuses a world whose table differs, and the tests compare the two. `citadelQuest(account, questId)` sets
the quest's bit, adds its points and earns `game.citadel.quest`; a repeat is refused, except a daily quest, once each
UTC day.

## Owner powers

The owner adds types (`citadelAddType`, `citadelAddTypes`), sets the shops (`citadelSetShop`: open or closed and the
whole stock, the next id adds one), the quests (`citadelSetQuests`: points and daily, `citadelSetDaily`) and the XP
cap (`citadelSetXpCap`, 1 to 100,000,000). A type's value, daily cap and bound flag may change (`citadelSetType`);
its skill, tier, level, kind, slot, stats and name never do. Nothing here moves a player's items, XP or quests. The
operator (SendRH's operators, the game server) may only bank within the caps and record XP and quests. Pausing stops
banking, depositing, bartering, XP and quests; withdrawing to one's own wallet stays open.

## Calibration

Sparks are the catalogue's production cost (`game/tools/citadel-catalogue.mjs`): a Spark Hash Crystal is 5, a Spark
Blade 45, the dearest type 396,929. Daily caps fall with tier (400 a day for a tier-1 resource, 8 for tier-1 gear,
2 for a relic, 1 for a key). Send Power: bank 10 (3 a day), barter 10 (3), level 10 (10), quest 20 (5).
