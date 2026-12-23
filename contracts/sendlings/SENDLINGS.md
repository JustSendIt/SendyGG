# Sendlings: the player's character, on the diamond

The **Sendling** is the character every player controls in Sendy's Universe. This group makes it an on-chain
character: rolled traits and a tint pack, Friendship from pats, XP and levels, a Shine Score, Fuel (SEND credited to
the Sendling itself), a wardrobe of items that show on it, a workshop that recycles and builds those items, earned
Prize Draws, a seasonal Rarity Rally, and rentals ("Borrow a Buddy"). Bids on any item come with it as Bazaar Offers.

Every module is **added** to the diamond as it is built: no existing facet changes, so a live practice world takes
them in place (each module is `optional` in `lib/world.json`; `PRACTICE_UPGRADE=all`, game/PUBLIC.md "Updating
sendy.gg"). Accounts are Send IDs (`rhAccounts`, Sign in with Send), the only currency is SEND on the ledger (id 2;
ETH, id 1, only where a module already takes it), and the art is the game's own.

## The owner's decisions (2026-11-03)

1. **A Sendling is the player's avatar on-chain.** Every Send ID claims one free Toy Box (existing players too: no
   reset). More Toy Boxes are bought with SEND. A Send ID picks which Sendling it plays as; Sendlings trade like
   any NFT on the ledger.
2. **All SEND paid to these modules goes to the treasury** (`LibGuard.treasury()`): Toy Boxes, wardrobe sales,
   saved-look fees, workshop rushes, respecs. Nothing is burned and nothing is split into a pot automatically; the
   owner funds the Rarity Rally's prizes by hand.
3. Prize Tickets are only ever **earned**, never sold (no lottery).
4. Folded in from the owner's answers to the first porting session (same day; the pods answer there was replaced
   by "one free, more for SEND"):
   - **Kingdoms heroes as jobs.** A Sendling can take Kingdoms heroes as its jobs; a hero is not bound to it and
     can be sold separately. A job counts only while the Sendling's holder also holds the hero (read live).
   - **A SEND stake in every Sendling**: its Fuel, with a minimum per batch scaled by rarity (the Shine bands
     below 450, 450–525, 526–580, 581 and up → 10, 25, 100, 1000 stake units; the starter batch's unit is 0, so the
     free Toy Box stays free). Top up any time, withdraw down to the minimum, all of it back at a Send-off. The
     tint pack is the cosmetic hull.
   - **One wardrobe, 10 slots** (body, face, eyes, head, left hand, right hand, back, trail, pet, Vehicle wrap, the backdrop's slot until 2026-12-02: WARDROBE.md; kept at
     these indices when decision 5 widened them to sixteen, slots 10–15 spare). Season
     Hall items fit head, face, back and trail and add Shine by their rarity; **worn items go with the Sendling**
     when it changes hands. Season Hall's own account look keeps working as now.
5. **One Sendling system** (2026-11-16, folding in the gotchi-style Sendling another session built for sendy.gg,
   which never went live): Send IDs, the ledger and these modules stay; its features fold in.
   - **"A gotchi's slots"**: the wardrobe has **sixteen slot positions**, the ten above kept at exactly their
     indices and six spare (10–15); each item type carries a 16-bit slot mask, so an item may fill several slots (a
     two-handed toy both hands). Putting on fills every slot of the mask, taking off clears them all, a taken slot
     refuses. `wardrobeWornOf` reads sixteen ids.
   - **The Pocket**: a Sendling carries ERC-20s in a pocket contract (never the diamond), the optional module
     `sendlingPocket`. Its books are per Sendling, so the pocket goes with it; only its holder's Send ID moves it,
     with its own wallet (never relayed); a Send-off waits until it is empty.
   - **The Loom** is the Wardrobe's owner desk (adding item kinds with their masks); our Toy Box is the summon (no
     separate free starter set of wearables).
   - **Places on one island, Sendling Isle** (north of Send Town): the **Hatchery** (the `sendling` module: Toy
     Boxes, adopting, care), the **Fitting Room** (the `wardrobe` module: dressing, buying, saved looks, lending),
     the **Pocket**, the **Loom**, and the Toy Workshop, the Prize Booth, the Rally Stadium and the Buddy Board.
   - **Ride-along XP**: the Sendling a Send ID plays as gains XP from all the Send Power that account earns
     anywhere (read lazily from Season Hall's season XP, which only grows), plus capped XP drops and treats.
   - **All four side systems**: rentals, bids (Bazaar Offers), the workshop (smelting and building), prize draws.

## Modules

| Module | Group | Storage (ERC-7201) | Pause/lock key | What |
|---|---|---|---|---|
| `sendling` | Sendlings | `send.sendlings.sendling` | `sendlings.sendling` | batches and Toy Boxes, the free starter, opening (commit, settle, 10 Sendlings to choose from), adopt, traits and tint packs, Shine, Friendship (pats), XP and levels (incl. XP from Send Power), skill points and respec, names, the active Sendling, Fuel, Send-off, XP drops |
| `wardrobe` | Sendlings | `send.sendlings.wardrobe` | `sendlings.wardrobe` | the catalogue (`lib/seeds/wardrobe-catalogue.json`: 302 items, 166 outfit sets; each type's slot mask over the sixteen slots), buying for SEND, dressing a Sendling (sixteen slots, ten named and six spare; Season Hall items in head, face, back and trail; worn items are escrowed and travel with it), outfit sets, the wardrobe bonus, saved looks per Sendling, lending copies that expire by themselves |
| `workshop` | Sendlings | `send.sendlings.workshop` | `sendlings.workshop` | Recycle a wardrobe copy into Toy Pellets + a Blueprint + a Spring Core + a Capsule Egg; Build a copy from materials over time; Tinkering skill; Rush (SEND); crack Capsule Eggs (commit, settle) |
| `prizeDraw` | Sendlings | `send.sendlings.prizedraw` | `sendlings.prizeDraw` | the owner's draws of escrowed prizes; Prize Tickets earned by playing (`prizeDrawEarn`), entered, drawn by commit-then-settle, claimed |
| `rally` | Sendlings | `send.sendlings.rally` | `sendlings.rally` | the Rarity Rally: per season (Season Hall's calendar), Sendlings submit their Shine, Friendship and XP to three boards; an owner-funded pot pays the top places as Fuel into the Sendlings |
| `rental` | Sendlings | `send.sendlings.rental` | `sendlings.rental` | Borrow a Buddy: list a Sendling for rent (upfront SEND, period, split of the Fuel it earns, who may rent), take it, play it, end it |
| `sendlingPocket` | Sendlings | `send.sendlings.sendlingPocket` | `sendlings.sendlingPocket` | The Pocket: ERC-20s a Sendling carries, held by one SendlingPocket contract (never the diamond), booked per Sendling id; deposit and withdraw by the holding Send ID's own wallet; the owner sweeps only what no Sendling owns (SENDLINGPOCKET.md) |
| `dayCare` | Sendlings | `send.sendlings.daycare` | `sendlings.dayCare` | Sendling Day Care: the holder pays SEND for a stay of 12 hours to 30 days (the owner's rising price list) and the Sendling is patted every 12 hours while it stays, as a pat by hand would; no XP, Send Power or streak from it (the XP rule); an early check-out refunds only the owner's share, none by default (DAYCARE.md) |
| `offers` | Send Frontier | `send.frontier.offers` (+ the Bazaar's own) | `frontier.offers` | Bazaar Offers: bids on one unique item or on a stack, held in escrow, accepted by the holder; part-buys of a lot; buy several; buy for another Send ID |

Directory `contracts/sendlings/` (facets `<Module>Facet`, `<Module>ViewFacet`, `<Module>AdminFacet` as size needs,
`<Module>Init`, `libraries/Lib<Module>.sol`, `<MODULE>.md` each), `offers` in `contracts/frontier/`. Tests in
`test/sendlings/` (and `test/frontier/` for offers). Seeds `lib/seeds/<id>.ts`. Function names start with the module
id. Cross-module calls only through `interfaces/ISendlings.sol` self-calls. Ids only through
`libraries/LibSendlingIds.sol`.

## Ids (`LibSendlingIds`)

- A Sendling: `makeId(KIND_DROP, 7_777_777 << 64 | serial)`, serials from 1, one id from sealed Toy Box to adopted
  Sendling. Named per id with `LibLedger.setMeta` (its name, or "Sendling #serial"; symbol `SENDLING`).
- A wardrobe item copy: `makeId(KIND_ITEM, 1 << 200 | typeId)`, fungible per type, named at its first mint.
- A workshop material: `makeId(KIND_ITEM, 2 << 200 | material)`: Toy Pellets (1), Sendy Spark (2), Spring Core
  (`0x100 | slot << 4 | tier`), Capsule Egg (`0x200 | tier`), Blueprint (`0x10000 | typeId`).

## Names

| Thing | Send name |
|---|---|
| the character | Sendling |
| a generation | Batch |
| what you buy or claim | Toy Box (sealed, opened); the 10 inside are the **choices**; picking one is **adopting** |
| the six traits | Energy, Grit, Moxie, Brains, Eye Shape, Eye Colour |
| colour type (cosmetic, ±1 to one trait) | Tint pack (13: Orange Soda, Grape Fizz, Liquorice, Bubblegum Pop, Blueberry, Mint Leaf, Pool Day, Midnight, Strawberry Milk, Sky High, Tangerine, Lavender, Neon Pink) |
| rarity score | Shine Score |
| care stat, raised by a pat | Friendship |
| SEND credited to a Sendling | Fuel |
| burning one, its XP passed on | Send-off (yields a Sendy Spark) |
| wearables, sets, loadouts | Wardrobe items, Outfit sets, Saved looks; a piece's slots (its mask) |
| ERC-20s a Sendling carries | its Pocket |
| the island and its places | Sendling Isle: the Hatchery, the Fitting Room, the Pocket, the Loom (the owner's catalogue desk), the Toy Workshop, the Prize Booth, the Rally Stadium, the Buddy Board |
| crafting | Toy Workshop: Recycle, Build, Toy Pellets, Spring Core, Blueprint, Capsule Egg, Tinkering skill, Rush |
| raffle | Prize Draw, Prize Tickets |
| seasonal rarity contest | Rarity Rally |
| renting | Borrow a Buddy |
| bids | Bazaar Offers |
| tiers | common, uncommon, rare, epic, legendary, cosmic |

## Randomness

No VRF exists on Robinhood Chain and `prevrandao` is the constant 1 there, so every roll of value is
**commit, then settle**: the action records its block; settling (anyone, the game server usually) after that block
draws `keccak256(blockhash(committed + 1), id, salt)` through `LibRandom.fromSeed`. Past 256 blocks the hash is gone,
and a lapsed roll is never worth waiting for (audit S4 of 78d93b3, the owner's rule): a Toy Box is re-armed but then
gives one forced choice (the lowest-Shine of the ten its new seed shows); a Capsule Egg crack never gives its egg back:
it hatches only its own row's lowest tier, the least any roll of its row is worth, with a seed the crack fixes (never a
dearer tier: waiting, still cracked, while that tier has no stock; once it has, the game's operator re-arms it from a
fresh block, WORKSHOP.md), so even a holder who reads the on-time roll first gains nothing by letting it lapse; a Prize Draw is re-armed only by the game's operator or the owner, which the keeper does automatically, so
after an outage the draw is re-rolled. On the practice world the game server settles every due roll before it mines
any visitor's move, so no flood of moves can make a roll lapse; on Robinhood Chain a lapse takes about 51 minutes
without the keeper, which warns when settles fall behind. Nothing is ever failed or rolled from nothing. `LibRandom.next` (predictable) decides nothing of value. Opening a Toy Box shows 10
choices from one seed, so a lucky hash is shared by all ten. The game server's keeper settles every roll at once, from
a budget of its own (game/UNIVERSE.md).

## Rules every module meets

- Players act as Send IDs: `LibRhAccounts.actor()` for moves that move no SEND or ETH (these may be **relayable**,
  so email accounts play through the game server's `rhRelay`), `walletActor()` for anything that moves SEND or ETH.
  Diamond-only hooks are never relayable: `rhSetRelayable` refuses to mark one (`LibRhAccounts.diamondOnly`), each
  refuses every call while its selector is marked anyway, and tests say so (`test/sendlings/GroupHooks.t.sol`).
- Custody is the ledger: items being used by a module sit in that module's `LibLedger` escrow. A Sendling in another
  module's escrow (a Bazaar listing, a loan, a rental) can't be fuelled out, sent off or named by anyone.
- **What travels with a Sendling** is what anything that prices, pins or ranks it reads (audit S1, S6, S10, S25 of
  78d93b3): its stage, its Fuel, its own pieces and Season items (`wardrobeKeptOf`, never a borrowed copy, which its
  loan takes back), the Shine of those (`sendlingKeptShineOf`) and its pocket. A bid on one Sendling pins them (Bazaar
  Offers: outfit, pocket, stage, a Fuel floor; an NFT loan offer: `nftLoanCreateOfferPinned` with the
  `sendlingTravelHashOf` hash the lender was shown and a Fuel floor). Fuel is only ever a floor, never in an exact pin:
  anyone may add Fuel, so an exact pin would let a stranger break a deal with one wei. A box being opened takes no
  offer (its seed may be known). Terms for a whole collection can't pin a Sendling, so NFT pools, the lend vault and
  collection-wide loan offers refuse Sendlings (on sendy.gg once lib/replace.json's Replace cut has run:
  game/PUBLIC.md).
- **One outfit, one Rally place** (#47 of f4d8199): a Sendling's Shine place goes the moment what it keeps changes,
  and a borrowed copy never counts nor restarts its week (`rallyOutfitChanged`, the wardrobe's hook).
- Every key action earns Send Power: `LibSendPower.earn(wallet, "game.<module>.<action>", ref)`, each kind in
  `LibSendPower`'s table (append a block for the module at the end of the constants and of `kinds()`), checked by
  `test/send-power.ts`.
- The owner's levers are owner-only, bounded, and never take a player's item or SEND.
- **Moderators' name clears stay in the owner's reach** (round 5, U23 and U29): a moderator's clear blocks a Sendling's
  name and holds it for that Sendling; only the owner releases the hold (`sendlingAdminReleaseName`), so no moderator can
  reserve names the owner can't free. The hold is read before the moderators' bar, so the held Sendling takes its own
  name back whoever holds it, and a held name is never one nobody may take (SENDLING.md "The owner's levers").
- Each module has a seed (`lib/seeds/<id>.ts`) for what a non-owner needs before playing, an entry in
  `lib/world.json` (`"group"`, `"optional": true`, its facets and init), a 2D play layer
  (`game/public/js/game/play/<id>.js`, every function a verb: `node game/tools/play-coverage.mjs <id>`), and tests in
  both suites where a cut shape is new.
