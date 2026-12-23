# Porting notes, agent KB: Omni-Kingdoms items and economy

Six modules port the item and economy half of Omni-Kingdoms
(`~/References/omni-kingdoms/contracts`). They use only the
shared Kingdoms state (`LibKdHero` for heroes and their 7 gear slots,
`LibKdTreasure` for the treasure catalogue) plus one namespace each. They
never re-declare hero or treasure state.

The diamond's only currencies are **SEND** (ledger id 2) and **ETH** (id 1).
Omni-Kingdoms' in-game GOLD and GEM do not exist here: everything the source
priced in GOLD or GEM is priced in SEND. The defaults are counted in GOLD
of 1,000 SEND each (`LibKdPot.GOLD`, about $0.30 at Robinhood Chain's
$SEND price of 2026-10-24): a source "50 GOLD" is 50,000 SEND here. (They
were whole SEND, 1 SEND per GOLD, before the 2026-10-24 calibration.) No
module mints or burns SEND.

| module (id, prefix) | facets | init | namespace | pause key |
|---|---|---|---|---|
| `treasure`, `treasure` | TreasureFacet | TreasureInit.initTreasure | `send.kingdoms.treasureSwap` (LibKdTreasureSwap) + shared `send.kingdoms.treasure` | `kingdoms.treasure` |
| `equip`, `equip` | EquipFacet, EquipAdminFacet | EquipInit.initEquip | `send.kingdoms.equip` (LibKdEquip) | `kingdoms.equip` |
| `shop`, `shop` | ShopFacet | ShopInit.initShop | `send.kingdoms.shop` (LibKdShop) | `kingdoms.shop` |
| `craft`, `craft` | CraftFacet, CraftAdminFacet | CraftInit.initCraft | `send.kingdoms.craft` (LibKdCraft) | `kingdoms.craft` |
| `treasureDrop`, `treasureDrop` | TreasureDropFacet | none | `send.kingdoms.treasureDrop` (LibKdTreasureDrop) | `kingdoms.treasureDrop` |
| `exchange`, `exchange` | ExchangeFacet | none | `send.kingdoms.exchange` (LibKdExchange) | `kingdoms.exchange` |

`contracts/kingdoms/libraries/LibKdPot.sol` (`send.kingdoms.pot`: `fund`,
`pay`, `balance`) is KB's minimal copy of agent KA's Kingdom reward pot
library, kept so these modules compile alone. At merge KA's file replaces it.
KB only calls `fund(from, amount)` and `balance()`.

Escrows: worn gear sits in `escrow("kingdoms.equip")`. Listed heroes sit in
`escrow("kingdoms.exchange")`. The pot's SEND sits in `escrow("kingdoms.pot")`
and is counted in `LibKdPot`. No module reads a balance to learn what it
holds.

Common changes:
- Every facet pasted its own storage structs in the source. Here each module
  has one library.
- The hard-coded admin EOA (`0x434d…1244`) became `onlyOwner`, the diamond
  owner.
- The hard-coded fee account (`0x08d8…6B8D`) became the Kingdom reward pot
  for the shop and crafting, and `LibGuard.treasury()` for the marketplace
  fee.
- No module calls out of the diamond, so the source's ReentrancyGuard and ETH
  `call`s are gone.

## Ids the initialisers create (when the catalogues start empty)

- **Treasures** (`LibKdTreasureSwap.ensureDefaults`):
  - 1 Kyber Shard (rank 1), 2 Gravity Orb (rank 2), 3 Dragon Scale (rank 2).
  - Names and ranks come from TreasureDropFacet.sol:153,168 and
    MonsterFacet.sol:336.
  - Each default is looked up by name first, ignoring case, spaces and
    punctuation (Omni's spellings `KyberShard`, `GOrb` and `Dscale` count
    too), and created only if missing. It is never created twice.
  - In the full world the quest and monster seed runs first (Gem 1,
    Dragon Scale 2, Goblin Ear 3, Wisp Essence 4), so Dragon Scale is
    reused and Kyber Shard (5) and Gravity Orb (6) are added. Both
    TreasureInit and CraftInit follow this rule, so neither depends on the
    other's order.
- **Gear schemas** (`LibKdEquip.ensureCatalogue`, seeded by whichever of
  EquipInit, ShopInit or CraftInit runs first):

  | id | name | slot | stat | value |
  |---|---|---|---|---|
  | 1 | Helmet | head | defense | +2 |
  | 2 | Wizard Hat | head | magic | +2 |
  | 3 | Armor | body | max health | +3 |
  | 4 | Sword | left hand | strength | +2 |
  | 5 | Guitar | right hand | luck | +2 |
  | 6 | Leather Pants | pants | agility | +1 |
  | 7 | Sorcerer Shoes | feet | max mana | +3 |
  | 8 | Amulet | neck | defense | +1 |

  Each schema has a supply of 1000.
- **Item types:**
  - 1 Health Potion (heals 5), 2 Mana Potion (restores 5 mana);
  - 3 Greater Health Potion (heals 20), 4 Greater Mana Potion (restores 20).
- **Shop offers:**
  - 1–8: the eight schemas, priced 50, 50, 80, 60, 60, 40, 60, 70 GOLD
    (50,000 to 80,000 SEND);
  - 9 Health Potion and 10 Mana Potion, 10 GOLD (10,000 SEND) each.
- **Recipes 1–11:** see the table in `init/CraftInit.sol`.
- **Treasure swap 1:** 3 Kyber Shards for 1 Gravity Orb.

The names come from Omni's `TokenTypes` (PlayerSlotLib.sol:78-92). Omni
shipped none of this content (it was all created by admin calls), so the
numbers are the port's, sized to Omni's level-1 hero (about 10 in each stat,
PlayerFacet.sol:95-160). The one source number is the 15 of a basic craft
(CraftFacet.sol:255, "deduct 15 gem"), now 15 GOLD = 15,000 SEND.

**Sub-id ownership:** the equip module allocates every `KIND_GEAR` and
`KIND_ITEM` sub-id (`LibKdEquip` counters). Another module that needs items
should create them through `LibKdEquip.createItem`, never mint those kinds on
its own counter.

---

## treasure

**Source:** TreasureFacet.sol, libraries/TreasureLib.sol → TreasureFacet,
LibKdTreasureSwap, TreasureInit. 14 external functions.

**Kept:**
- schemas of rank, name and uri;
- `getTreasureSchemaCounter` and `getTreasureSchema` became
  `treasureCount`, `treasureAt` and `treasureSchema`;
- the name index (`nameToTreasureSchema`) became `treasureFind`;
- swap recipes (`TreasureSwapSchema` of from, to and quantity).

**Changed:**
- Treasures are fungible ledger ids held by the account, as `LibKdTreasure`
  explains, not counters per player id. `getTreasurePlayer` became an
  account balance (`treasureBalancesOf`), and they trade as ledger tokens.
- In the source, swaps were only an internal constructor that nothing called.
  Here the owner creates them, and players run them with `treasureSwap(id,
  times)`, which burns `quantity × times` and mints `times`.

**Fixed (each has a regression test):**
- Open `mintTreasure` (TreasureFacet.sol:104-107). It is now `treasureMint`:
  owner-only, and blocked while paused.
- Open `createTreasureSchema`. It is now owner-only.
- Repeated names silently overwrote the name index. They now revert with
  `TreasureNameTaken`.
- `_createTreasureSwap` used the schema count as the swap id. Swap ids now
  count swaps.

**Limits:**
- Schemas cannot be edited or retired. `LibKdTreasure` has no such field.
- `treasureFind` and the uniqueness check scan every schema. That is fine at
  game scale.

## equip

**Source:** EquipFacet.sol, plus the schema half of CraftFacet.sol
(`createBasicEquipment`, `updateBasicEquipmentScehma`), plus ShopFacet's
`BasicPotionSchema` → EquipFacet, EquipAdminFacet, LibKdEquip and EquipInit.
20 external functions.

**Kept:**
- The 7 slots: head, body, left hand, right hand, pants, feet, neck.
- Hand items (slot 2 or 3) take the left hand when it is free, else the right
  (EquipFacet.sol:194-199).
- The stat codes: 0 strength, 1 health, 2 agility, 3 magic, 4 defense,
  5 maxMana, 6 luck (`LibKdHero.STAT_*`, the one table level-up uses too;
  `LibKdEquip.STAT_*` are the same constants). `_increaseStats`
  and `_decreaseStats` are ported as `addStats` and `removeStats`.
- The hero must be idle and owned to put gear on or take it off.
- Gear is minted at rank 1, with the schema's stats copied in. Schema updates
  only affect new pieces.
- Schemas have a supply cap.

**Changed:**
- A gear piece is a unique `KIND_GEAR` ledger id held by an account. In the
  source it was bound to a player id (`Equipment.owner`).
- `equipPutOn` moves the piece into the equip escrow and records it in
  `hero.gear[slot]` and `Gear.heroId`. Worn gear can therefore be neither
  traded nor crafted, which replaces the source's `isEquiped` flag.
- `equipTakeOff` returns the piece to the hero's **current** holder, so gear
  travels with a sold hero.
- Health and mana gear raise only the **maximum** (`health`, `maxMana`).
  The source also added the value to currentHealth and mana; taking the
  piece off cannot take back health or mana already spent, so every off/on
  cycle minted some (a mage spent 24 mana it never had). Putting gear on now
  leaves current health and mana alone; train or drink to fill the new room.
- Taking gear off floors every stat at 0 and clamps current health and mana
  to the lowered maximum. Taking gear off is an exit and must never revert.
- Prices moved to shop offers.
- Item types (potions and materials) live in the same catalogue, so that the
  shop and crafting share them.

**Fixed (each has a regression test):**
- A hand item worn in the "other" hand could never come off. `_unequip`
  routed by the item's own slot (EquipFacet.sol:211-229); `equipTakeOff` finds
  the slot that holds the piece.
- An unknown slot made `equip` a silent no-op that still emitted
  `ItemEquiped`.
- An unknown stat was treated as luck.
- Slot and stat are now validated when a schema is created.

**Pause:** pause blocks putting gear on, never taking it off.

**Limits:**
- `equipGearOf(account)` scans every piece ever minted. It is a view, and the
  scan keeps it right after plain ledger transfers.

## shop

**Source:** ShopFacet.sol and the purchase half of CraftFacet.sol
(`purchaseBasicEquipment`) → ShopFacet, LibKdShop and ShopInit. 12 external
functions.

**Kept:**
- Gear purchases count against the schema's supply and mint a rank-1 piece.
- Potion purchases mint a stack.
- A potion is drunk by an idle hero its holder owns:
  - a heal sets currentHealth to `min(health, currentHealth + value)`;
  - mana is restored the same way, up to maxMana;
  - a potion drunk at full health is still used up, as in the source
    (ShopFacet.sol:109-129).

**Changed:**
- Prices are SEND.
- What the shop takes is paid into the Kingdom reward pot (`LibKdPot.fund`).
  In Omni the shop's GOLD went to the fee account, whose GOLD balance funded
  gold-quest rewards (QuestFacet.sol:148-149,187-188). That is the same loop,
  now explicit.
- Buying no longer names a hero, because items belong to the account.
- Stock is a list of offers (gear schema or item type, price, active), with
  `shopQuote` and `shopPotionPreview` previews and `shopPotBalance`.
- Gear purchases are capped at 20 per call to bound the mint loop.
- Prices must be non-zero, since a free offer would be an open mint.

**Fixed:**
- `health - currentHealth` reverted when currentHealth exceeded health. That
  case now leaves the value unchanged (tested).

**Dropped:**
- `_stakePotionBasic` (ShopFacet.sol:131-139). It was internal and never
  exposed, and it took 1000 GOLD while recording nothing (`==` used instead of
  `=`).

**Pause:** pause blocks buying and drinking.

## craft

**Source:** CraftFacet.sol (`BasicCraft`, `AdvancedCraft`, `_basicCraft`,
`_advancedCraft`) and the `ManaCraft` struct of EquipFacet.sol and
CraftFacet.sol → CraftFacet, CraftAdminFacet, LibKdCraft and CraftInit.
10 external functions.

**Kept:**
- A recipe names the gear piece it takes, matched by name as in the source.
- Upgrades add 1 to rank.
- **Basic** sets value, name and uri (CraftFacet.sol:255-259).
- **Advanced** burns treasure and sets slot, stat, value, name and uri
  (CraftFacet.sol:276-282).
- The gear must be held and not worn.

**Changed:**
- **Basic** recipes cost SEND, because GEM does not exist. The source's
  "15 gem" is 15 GOLD (15,000 SEND), paid into the pot.
- **Mana** recipes were declared but never implemented in the source. Their
  fields (slot, cost, names, uri) are given meaning here:
  - the cost is the named hero's mana;
  - the piece moves to `slot`, keeping its value and stat.
- A recipe may also cost SEND (paid into the pot), cost an item (burned),
  consume the gear piece, and mint a fresh gear piece or a stack of items.
  This makes potions and new gear craftable.
- Recipe creation is validated against its book. Basic recipes need SEND and
  take no mana or treasure, mana recipes need mana, and advanced recipes need
  treasure.
- The previews are `craftPreview` and `craftCheck`; `craftCheck` lists what is
  missing.

**Fixed (each has a regression test):**
- `createBasicCraft` and `createAdvancedCraft` were open to anyone
  (CraftFacet.sol:412-436), so anyone could write a free strength-1,000,000
  upgrade. They are now owner-only (`craftCreate`).
- `_advancedCraft` never checked that the player owned the piece, so anyone
  could re-forge someone else's gear.

**Pause:** pause blocks crafting.

**Limits:**
- Recipes cannot be edited, only closed with `craftSetActive` and replaced.

## treasureDrop

**Source:** TreasureDropFacet.sol → TreasureDropFacet and LibKdTreasureDrop.
14 external functions. It has no init.

**Kept:**
- Merkle drops are claimed once per address.
- The leaf is `keccak256(abi.encodePacked(account))` with sorted-pair hashing,
  the OpenZeppelin `MerkleProof` the source used. Existing trees still
  verify. A 20-byte leaf can never pass as a 64-byte inner node.
- `claimedStatus` and `verifyTreasureDropWhitelist` became
  `treasureDropHasClaimed` and `treasureDropCanClaim`.

**Changed:**
- Each drop names its treasure and the amount per claim.
- On-chain allow-list drops (`treasureDropCreateList`, `treasureDropAddToList`)
  are an option alongside Merkle drops.
- The owner can close and reopen a drop.
- A claim needs no hero, because treasures are account-held.

**Fixed (each has a regression test):**
- Open `createTreasureDrop`. It is now owner-only.
- The two hard-wired claim functions (KyberShard and GravityOrb) ignored which
  treasure a drop was for, so any proof could claim the rank-2 orb. A drop now
  pays only its own treasure.

**Pause:** pause blocks claims, because a claim mints. The claim stays open
after the module is unpaused.

## exchange

**Source:** ExchangeFacet.sol → ExchangeFacet and LibKdExchange.
12 external functions. It has no init.

**Kept:**
- List an idle hero you own; while listed its status is 99
  (`LibKdHero.LISTED`).
- Buy a listed hero, or delist your own.
- The fee is 5% of the price from the seller's side. The source computed it
  as `(price*105 - price*100)/100`; here it is `price * 500 / 10000`, which
  gives the same result (fuzzed).
- The fee goes to `LibGuard.treasury()`.
- `getAllPlayerListings` and `getPlayerListingsByAddress` became
  `exchangeListings` and `exchangeListingsOf`.

**Changed:**
- Prices are in SEND or ETH (`LibLedger.isCurrency`). An ETH buy wraps
  `msg.value` into ledger ETH first; any excess stays in the buyer's ledger
  balance.
- The hero is escrowed while listed, so it cannot be sold elsewhere or put to
  work. That makes the source's "sold elsewhere" check unnecessary.
- Every listing gets its own id. A relist makes a new id, so a buyer always
  pays the price they saw.
- Equipment and treasure listings were half-built in the source. They are not
  ported, because gear and treasures trade as plain ledger tokens.

**Removed:**
- The GOLD/token desk (`mintGoldERC20` and `claimGoldfromERC20`,
  ExchangeFacet.sol:147-175). GOLD is gone and the diamond never mints SEND.
- This also removes the exploit: `claimGoldfromERC20` trusted any
  caller-chosen token contract, so a fake `balanceOf`/`burn` minted unlimited
  GOLD. A regression test checks that neither selector exists and that a hero
  sale mints no currency.

**Pause:** pause blocks listing and buying, never delisting.

## Tests

The review fixes of 2026-10-24 have their regression tests in
`test/kingdoms/Regression.t.sol` (`test_Regression…`), built on
`KdWorldFixture.sol`, which cuts every Kingdoms module (the real HeroFacet
included) in world.json order.

The tests are in `test/kingdoms/`: Equip, Shop, Craft, Treasure, TreasureDrop
and Exchange `.t.sol`, built on `KbFixture.sol`. They cut each module in with
its init, as `lib/world.ts` does.

Heroes come from the test-only `contracts/mocks/MockKdHeroFacet.sol`
(owner-only `mockKdHeroSet`, `mockKdHeroSetStatus` and `mockKdHeroGet`), with
the hero ledger id minted through `mintTo`. SEND comes from `giveSend`.

`KbForeignTreasureSeed`, in the fixture, plays another module creating the
treasure schemas first under Omni's spellings. It checks the
"reuse by name, never duplicate, skip what is missing" rule.
