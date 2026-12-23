# The Kingdom Realm (module `realm`)

The Kingdom's 3D action realm: a hero you make and dress, fields and woods full of monsters, a three-floor Monster
Lair with two giants at the bottom, the Colosseum's pit and stands, a crafting table and a fossil dig at the
Blacksmith, shops in Kingdom City, six farm plots in the Avenues and a sea to sail. Group **Kingdoms**, optional in
`lib/world.json`, so `PRACTICE_UPGRADE=all` cuts it into a live world in place (no facet of another module changes).

| | |
|---|---|
| Facets | `RealmFacet` (join, dress, buy, craft, the operator's grant and the vault's withdraw, the plot leases), `RealmViewFacet`, `RealmAdminFacet` |
| Init | `RealmInit.initRealm()`: six plots on seven-day leases; runs once |
| Library | `libraries/LibRealm.sol`, ERC-7201 `send.kingdoms.realm` |
| Pause and lock key | `kingdoms.realm` |
| Ledger ids | `KIND_ITEM` with `REALM_BASE` (3 << 200) in the sub-id: a gear copy `REALM_BASE \| itemId`, a material `REALM_BASE \| 1 << 16 \| materialId`; named at the catalogue's add (`symbol` "REALM"). The Sendlings group holds 1 << 200 and 2 << 200, Kingdoms' own items small sub-ids |
| Seed | `lib/seeds/realm.ts`: the catalogue of `game/public/meta/realm-catalogue.json` (65 gear types, 14 materials, 3 recipes) and the six relayable moves |
| Send Power | `game.realm.join` (once), `.equip`, `.buy`, `.craft`, `.loot` (the operator's grant, to the player), `.plot` |
| Play layer | `game/public/js/game/play/realm.js` (the Realm Gate, 32/32 functions); the 3D realm is `game/public/realm/` |
| Server | `game/meta/realm.mjs`: the saves, the loot, the grant and the realm's rooms (`/api/rh/meta/realm…`, `/api/rh/realm`) |
| Tests | `test/realm/Realm.t.sol`, `game/meta/test/realm.test.mjs` |

## On-chain and off-chain

The realm is a real-time game: a fight is decided in the player's browser 60 times a second, which no chain can
check. So the line runs where value does.

| On the diamond | Off-chain (the game server, per Send ID) |
|---|---|
| the hero: class, look, name (`realmJoin`) | where you stand, HP and mana, XP and level |
| what it wears, slot by slot (`realmEquip`), and its stats (`realmStatsOf`) | coins (the realm's play coin, never SEND) and the bag: potions, seeds, crops, blocks |
| gear copies above common (ledger items, tradeable at the Bazaar) | crops' timers, plot buildings and blocks, the arena's hazards and knockouts, chat |
| SEND paid for gear and recipes (all to the treasury) | monster kills and fossil digs, as **loot** waiting to be granted |
| materials on the ledger, and each Send ID's grants per day | |
| the six plots' leases | the farm drawn on a leased plot |

**Commons are free.** Every hero may wear any common piece without holding it; commons are never minted. Anything
uncommon, rare or legendary must be held by one of the Send ID's linked wallets, as many copies as it is worn (a
dagger in each hand takes two). Nothing is escrowed: `realmLoadoutOf` and `realmStatsOf` count only what is still
held, so a piece sold after dressing simply stops counting.

**Gear is bought or forged, never earned by a client.** `realmBuy` sells copies of for-sale gear for SEND
(`walletActor`, never relayed), within each type's supply. `realmCraft` burns the recipe's materials from the
calling wallet and takes its SEND fee. Both pay the treasury.

**Materials are the one bridge, and the chain bounds it.** A kill in the realm asks the server for its drop
(`POST /api/rh/meta/realm/kill`): the server drops the monster's part at most once per its respawn time per Send
ID, and at most the material's daily cap a UTC day; unclaimed loot waits for at most five days of the cap. The
player's "Bank loot on-chain" asks the operator to call `realmGrant(account, materials, amounts, batch)`, which the
diamond refuses beyond each material's daily cap **per Send ID**, refuses a batch it has seen, and refuses a Send ID
that doesn't exist. The materials land in the Send ID's first linked wallet, or, for a Send ID with no wallet (an
email sign-up), in its keyless realm vault (`realmVaultOf`): its crafting takes the vault's first, and
`realmWithdraw` (relayable) moves them to a wallet of its own once it links one. So a cheating page can earn at most its own capped share of monster
parts (40 Slime Gel, 2 Golem Cores… a day); it can never mint gear, coins of value or SEND.

**Plots are leased.** `realmClaimPlot(plot)` gives a hero one of the plots for the lease length (seven days); the
holder renews in the lease's last two days (`realmRenewPlot`), or leaves (`realmLeavePlot`, open while paused). An
ended lease is anyone's. The server keeps a farm only for the Send ID that leases its plot on-chain.

## Owner powers

The owner adds gear (`realmAddItem`), materials (`realmAddMaterial`) and recipes (`realmAddRecipe`), and may change a
gear type's price and for-sale flag, a material's daily cap, a recipe's on/off switch, and the plot count and lease
length. An added type's slot, rarity, stats, supply and name never change, nor a recipe's inputs and output. Nothing
here moves a player's copies, materials or lease. The operator (SendRH's operators, the game server) may only grant
materials within the caps. Pausing stops joining, dressing, buying, crafting, granting and new leases.

## Calibration

Shop prices are the realm's coin prices × 1,000 SEND (the Kingdom's GOLD, `contracts/kingdoms/PORTING.md`): a
Cutlass 110,000 SEND, a Thunder Staff 260,000. Pieces no shop sold cost 100,000 (uncommon), 250,000 (rare) or
1,000,000 SEND (legendary). Supplies: 5,000 uncommon, 1,000 rare, 100 legendary. The Inferno Staff and the Dragon
Staff are forged only (10,000 and 300,000 SEND with their materials).

## Sendy's art

The realm is drawn with Sendy's Universe's own kit (`game/public/realm/lib/sendy3d.js`), so it looks like the rest
of the world: every hero (yours, other players', the Colosseum's gladiator) is a Sendling, the monsters are Glitches
(a Slime is a Slumpslug, a Bat a Sparkfly, the Hollow's giants a Pebblet and a Gripcrab), the townsfolk are Sendy's
NPCs, the town's named buildings are the Kingdom's own (the Armoury, Hero Hall, the Blacksmith…), its trees are
Sendy's crystal trees, neon palms and puff bushes, and the sky follows Sendy's day and night. Everything takes the
toy finish (`js/meta/mats.js`).

Gear is drawn as pieces of the Sendling wardrobe (`PIECE`: an Iron Sword is the Foam Spirit Sword, Steel Armor the
Tin Plate Armour, a Baby Slime the Common Bloop), with their icons; boots leave a Sendy trail (`TRAIL`). Only the
look changes: what a piece does is the catalogue's and the diamond's. The hero maker's three looks are the diamond's
`skin`, `hairStyle` and `hairColor`, drawn as a Sendling's colour (five tint packs), eyes (Classic, Puppy, Button)
and eye colour (six).

## The Kingdom's buildings

The Kingdom's own modules stay as they are; the buildings whose feature the realm plays in 3D open with a door
into its area (`game/public/js/engine/realm-doors.js`): Hero Hall (the hero maker), the Training Grounds (Kingdom
Fields), the Adventurers' Gate (Kingdom Woods), the Monster Lair (its three floors), the Colosseum (the pit and the
stands), the Armoury and the General Store (Kingdom City), the Blacksmith (Tilda's table and the Fossil Dig) and the
Sky Dock (Kingdom Docks). The Realm Gate is the realm's own building, beside the Adventurers' Gate.
