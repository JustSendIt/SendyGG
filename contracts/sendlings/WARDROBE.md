# The Wardrobe (module `wardrobe`)

The items a Sendling wears. Group **Sendlings** (`contracts/sendlings/SENDLINGS.md`), optional in `lib/world.json`.
The owner's decision 4: one wardrobe, Season Hall's items fit four of its slots (and since 2026-11-25 Season Hall also hands out wardrobe copies for the other six: SEASONS.md "Wardrobe pieces"), and **worn items go with the
Sendling** when it changes hands. Season Hall's own account look keeps working as it is. Since 2026-11-16 (the owner's
decision folding in the gotchi-style slots another session built): **sixteen slot positions**, the ten named ones
kept exactly as they were (0 body .. 9 backdrop, the Vehicle wrap's slot since 2026-12-02) and six spare (10–15) for kinds to come; each item type carries a
**16-bit slot mask**, so an item may fill several slots at once (a two-handed toy fills both hands). Putting a piece on
fills every slot of its mask, taking it off clears them all, and **a taken slot refuses** (`WardrobeSlotTaken`:
nothing swaps; take it off first). The Fitting Room on Sendling Isle is its home; the Loom is the owner's desk for
its catalogue.

| | |
|---|---|
| Facets | `WardrobeFacet` (buy, dress and undress, the vault, the diamond's hooks), `WardrobeLookFacet` (saved looks), `WardrobeLendFacet` (loans), `WardrobeViewFacet`, `WardrobeAdminFacet` |
| Init | `WardrobeInit.initWardrobe()`: the tier prices and the look fee; runs once |
| Library | `libraries/LibWardrobe.sol`, ERC-7201 `send.sendlings.wardrobe` |
| Pause and lock key | `sendlings.wardrobe` (the module's one pause flag) |
| Escrows | worn pieces: `LibLedger.escrow("sendlings.wardrobe")`; lent copies: `LibLedger.escrow("sendlings.wardrobe.loans")`, kept apart |
| Ledger ids | a copy of type `t` is `LibSendlingIds.wardrobeId(t)` = `makeId(KIND_ITEM, 1 << 200 \| t)`, fungible, named at its first mint (`LibLedger.setMeta(id, name, "WARDROBE", 0)`); a Season Hall item keeps its own ledger id (kind 9) |
| Cross-module surface | `IWardrobeView.wardrobeBonusOf(sendlingId)`, `wardrobeWornOf(sendlingId)`; `IWardrobeHooks.wardrobeMintFor`, `wardrobeMintableOf`, `wardrobeReleaseAll`, exactly as `interfaces/ISendlings.sol` |
| Seed | `lib/seeds/wardrobe.ts`: the 302 types and 166 sets of `lib/seeds/wardrobe-catalogue.json` in batches, the relayable moves |
| Play layer | `game/public/js/game/play/wardrobe.js` (48/48 functions) |
| Tests | `test/sendlings/Wardrobe*.t.sol`, `test/sendlings/wardrobe-seed.ts` |

All SEND paid to the module goes to `LibGuard.treasury()`, except a loan's rent, which goes from the borrower's
wallet straight to the lender's wallet, whole (person to person: no Bazaar fee). The module never mints, takes or
burns SEND, and never burns a copy.

## The catalogue

An **item type** has a name (1 to 32 bytes), its **slots** (a mask: bit i = slot i), an **either-hand** flag, a
**tier**, a supply cap, minted so far, modifiers `[energy, grit, moxie, brains]`, a for-sale flag, an optional own
price and an art hash. An either-hand type is a one-hand item whose mask names the right hand; it may go in either
hand, filling only that one (a pair in both hands takes two copies). Every other type fills every slot of its mask.

| Slot | Name | Catalogue `slot` (and `slots`) | Season Hall items |
|---|---|---|---|
| 0 | body | `body` | |
| 1 | face | `face` | idx 1 |
| 2 | eyes | `eyes` | |
| 3 | head | `head` | idx 0, and every crown |
| 4 | left hand | `handLeft` (left only) | |
| 5 | right hand | `hand` (either hand: mask the right hand, `eitherHand` true) | |
| 6 | back | | idx 2 |
| 7 | trail | | idx 3 |
| 8 | pet | `pet` | |
| 9 | vehicle wrap | `wrap` (worn by whatever the Sendling rides, never on it: WEARABLES.md) | |
| 10 | feet | `feet` (shoes, since 2026-12-04: module `shoeSlot`) | idx 10, a pair a week (`seasonClaimShoes`) |
| 11–15 | spare | (none yet: kinds to come, added at the Loom) | |

**One Vehicle wrap slot** (the owner, 2026-12-02: "combine the background slot and vehicle wraps slot on sendlings and
make the backgrounds vehicle wraps instead"). Slot 9 was the backdrop's: every backdrop is a Vehicle wrap now, where it
is (worn or held, the same type and ledger id), and its pattern skins whatever the Sendling rides
(`game/public/js/meta/wrapskin.js`: Launch Day, Snowy Night, Northern Lights). The first wraps (2026-12-01, the Sendmas
Wrap) filled slot 10, a spare one; module `wrapSlot` (`libraries/LibWrapSlot.sol`, optional, additive) moved them once
as it was cut in: each type that filled slot 10 alone fills slot 9, a copy worn there moved to slot 9 (or, where slot 9
was taken, came off to its holder: a borrowed one back to its loan), a saved look's slot 10 moved too (dropped where its
slot 9 holds something: a look holds no copy), and a type of slot 9 named "… Backdrop" is named "… Wrap", its ledger
name with it. `wardrobeWrapSlot()` reads what it did. Nothing was minted or burnt.

**Eyes and face** (the owner, 2026-12-02: "make the eyes and face slot not conflict ... and don't let eye wearables be
put in the face slot"). Eye pieces (glasses, goggles, visors, eye caps) go only in slot 2, face pieces (masks, beards,
moustaches, paint, cheek stickers, mouth pieces, earrings, headsets) only in slot 1: a wardrobe type's mask says which,
and Season Hall's own face items, all eyewear, go in the eyes slot since this change (`LibWardrobe.maskFor`; the
replaces `eyes-face-2026-12/*` in `lib/replace.json`). Module `eyesSlot` (`libraries/LibEyesSlot.sol`, optional,
additive) moved the Season items worn or saved in face slots to the eyes slot once as it was cut in (one whose eyes
slot was taken came off to its holder); `wardrobeEyesSlot()` reads what it did. Season Hall's weekly wardrobe piece
idx 5 is a face piece now (it was the eyes'), the Hall's own face pieces first (catalogue `hall: "face"`).

**Shoes** (the owner, 2026-12-04: "a shoe slot", shoes "claimable in Send Season Hall"). Slot 10, a spare one, is the
feet's (`LibWardrobe.SLOT_FEET`): a wardrobe type whose mask is that slot alone is a pair of shoes, worn, taken off,
saved in looks, lent and counted like any other wardrobe copy (the wardrobe itself needed no change: a type's mask
already says where it goes). Module `shoeSlot` (`libraries/LibShoeSlot.sol`, optional, additive, no replace) is Season
Hall's side of it: the owner names each week's pair (`seasonSetShoes(season, firstWeek, types)`: each a type of the feet
slot alone, or 0), and a Send ID claims week `w`'s as item `season << 16 | w << 8 | 10` (`seasonClaimShoes`, relayable)
on Season Hall's terms (its week open, the season's XP at `xpNeeded(w, 10)`, claims until 14 days after the season),
once: one copy minted through Season Hall's own path (`LibSeasonWardrobe.deliver`: the wardrobe's diamond-only mint
within the type's cap, refused while the wardrobe is paused; paused with Season Hall) where its items land
(`SeasonPieceDelivered`). The module keeps its own claim record (`seasonShoesClaimed(account, season)`: a bit per
week); Season Hall's items, claim bits and views are unchanged. Like Season Hall's claims, it pays no Send Power. The
catalogue's shoes are `slot: "feet"`, `hall: "feet"` (types 376–388, thirteen: a season's worth, by tier), never sold and
never hatched from Capsule Eggs (the Workshop has no feet slot). In the game each shoe rides its leg
(`assets-src/blender/wardrobe/t_feet.py`: parts `Leg_L` / `Leg_R`, avatar.js `onLimbs`), built round the Sendling's booted
foot.

**Trail pieces.** A type of `slot: "trail"` fills slot 7 alone, as Season Hall's trails do, and is worn like any wardrobe
copy (no contract change: a type's mask may name any slot). It has no model: its catalogue `trail` names the particle
style that draws it behind the Sendling (`game/public/js/meta/social/trails.js`; the wardrobe manifest carries `trail` and
the icon only, as a Vehicle wrap carries `wrap`). The first is type 389, the Falling Leaves, a map find (WEARABLES.md).

**No slot knocks another off** (the owner, 2026-12-02). Putting a piece on clears only the slots it fills itself (a
two-handed toy's both hands); the chain never took another slot's piece off (`test/sendlings/SlotPairs.t.sol` checks
every two slots), and neither does the game now: two pieces that would cross are fitted round each other, one moved
out or scaled a little (`game/public/models/wardrobe/fit.json` `fit`, by
`game/assets-src/blender/wardrobe/audit/fitsearch.py`), and both show.

The catalogue's `slots` (when present) names every slot a type fills at once: the two-handed toys (Toy Rake, Toy
Pickaxe, Toy Guitar) fill `["handLeft", "handRight"]`.

| Tier | Name | Shine worn | Highest supply cap | Σ\|modifiers\| at most | Price (start) |
|---|---|---|---|---|---|
| 0 | common | 1 | 100,000 | 2 | 25,000 SEND |
| 1 | uncommon | 2 | 5,000 | 3 | 50,000 SEND |
| 2 | rare | 5 | 1,000 | 4 | 100,000 SEND |
| 3 | epic | 10 | 500 | 5 | 500,000 SEND |
| 4 | legendary | 20 | 100 | 6 | 2,000,000 SEND |
| 5 | cosmic | 50 | 10 | 7 | 10,000,000 SEND |

The modifier budget is checked on-chain as each type is added, so a catalogue line over it fails the seed and never
lands. An **outfit set** has a name, 1 to 6 pieces (wardrobe type ids; a type may repeat, a pair in both hands), a
Shine (0 to 20) and modifiers (Σ\|m\| at most 8); its pieces must exist and be wearable at once (no two masks share a
slot, at most two hands in all). A type is a piece of at most 16 sets. Ids run on, so the seed resumes from the
chain's count. Once added, a type's slots, tier,
modifiers and name, and a set's whole definition, never change. No function edits a type's minted count: only a mint
raises it.

## Minting: three paths, one cap

Every mint goes through `LibWardrobe.mint`, which holds `minted + amount ≤ maxSupply`:

1. `wardrobeBuy(typeId, amount, maxPrice)`: a wallet buys 1 to 100 copies of a for-sale type at its price, each at
   most `maxPrice`, from its ledger SEND to the treasury (`walletActor`, an active account).
2. `wardrobeAdminMint(to, typeId, amount)`: the owner, 1 to 1,000 copies to any address (prizes, events, another
   module's escrow, a Send ID's vault).
3. `wardrobeMintFor(to, typeId, amount)`: **diamond only, never relayable**; the workshop's builds and Capsule Eggs.
   It also refuses every call while its selector is marked relayable. `wardrobeMintableOf(typeId)` = cap − minted.

## Dressing a Sendling

`wardrobeEquip(sendlingId, slot, ledgerId)` (relayable, an active account): only the **holder's Send ID** may: the
Send ID whose linked wallet or vault (Season Hall's `vaultOf`, the one every Sendlings module uses) holds the
Sendling now. A renter, a listing escrow or anyone else never changes a Sendling's wardrobe.

- The piece is a wardrobe copy whose type's mask names the slot (it then fills every slot of the mask, booked at the
  first; an either-hand item only the hand named), or a Season Hall item (kind 9) in its own Season Hall slot (Season
  Hall's `seasonItem` view, by self-call; a missing Season Hall refuses Season pieces).
- Every slot it fills must be free: putting on never swaps (`WardrobeSlotTaken`). A borrowed copy whose loan has
  expired frees its slots on the way (it goes back to its loan).
- One copy moves from the holder's wallets or vault (the calling wallet first) into the **worn escrow**, booked to
  the Sendling and slot (`wornCount` per ledger id). A Season item moves by a plain ledger transfer: Season Hall's
  contracts are untouched, and its account look then shows that item unworn.
- A wardrobe type the holder doesn't own may come from a live loan to it (below); then nothing moves.
- A pair of either-hand items takes two copies; a left-only item only the left hand.

`wardrobeUnequip(sendlingId, slot)` (relayable; open while paused or read-only): the holder's Send ID takes the piece
in that slot off, clearing every slot it fills. Its own copy goes to **whoever holds the Sendling now**; a borrowed
copy goes back to its loan.

**Sold, the Sendling keeps its outfit**: the pieces stay booked to it, and the new holder controls them (and takes
them off to itself). `wardrobeWornOf(sendlingId)` gives the ledger id worn in each of the sixteen slots that counts
now (a piece that fills several reads in each; a borrowed copy past its loan's expiry reads 0); `wardrobeLoadoutOf` / `wardrobeLoadoutsOf` (up to 50 Sendlings) add the holder,
what is booked and which loan backs each slot.

**What travels with it** (audit S1 of 78d93b3): a borrowed copy shows on the Sendling, but its loan takes it back
(returned, reclaimed, expired) from whoever holds the Sendling then, so nothing that prices, pins or ranks a Sendling
counts it. `wardrobeKeptOf(id)` is the sixteen slots with every borrowed slot 0 (its own pieces and Season items):
Bazaar Offers' outfit pin hashes it. `wardrobeKeptBonusOf(id)` is the bonus of those alone: the sendling module's
`sendlingKeptShineOf`, which an offer's minimum Shine and the Rally's Shine board read. `wardrobeStateOf(id)` answers
when what it wears last changed (`changedAt`, stamped by every put-on and take-off: the Rally's week-long outfit hold)
and how many slots hold a borrowed copy (`borrowedSlots`: Borrow a Buddy refuses to list such a Sendling).

`wardrobeReleaseAll(sendlingId, to)` (`IWardrobeHooks`): **diamond only, never relayable**, open while paused. The
sendling module's Send-off calls it: every own piece comes off and goes to `to`; borrowed copies go back to their
loans and are not counted.

`wardrobeWithdraw(typeId, amount, wallet)` (relayable; open while paused or read-only) moves copies from the Send
ID's vault to one of its own linked wallets, never anyone else's.

## The bonus and outfit sets

`wardrobeBonusOf(sendlingId)` (`IWardrobeView`) is computed on-chain from what the Sendling wears that counts:
every wardrobe copy's modifiers and its tier's Shine, once however many slots it fills (a pair counts twice), every **Season Hall item's Shine** (no
modifiers) by its rarity tier, common 1, uncommon 2, rare 5, epic 10, legendary 20, or its crown, gold 50, silver
20, bronze 10, laurel 5 (read from Season Hall's `seasonItem`), plus every complete set's Shine and modifiers, each
set once. Sets are wardrobe types only. `wardrobeSetsWornOf(sendlingId)` lists the complete ones.

A set's **first completion** on a Sendling pays once per Sendling per set: `game.wardrobe.set` Send Power (ref =
the Sendling and the set) and one **Prize Ticket**, a bounded self-call of `IPrizeDrawHooks.prizeDrawEarn(account,
1, "wardrobe.set")` (300,000 gas, failure ignored: a missing, paused or failing prize draw never stops a dressing;
like a Send Power earn it refuses to start without its allowance, so a gas estimate includes it). Only the
Sendling's own escrowed copies count for it, never borrowed ones, so passing copies around can't farm it: each
reward takes a Sendling of its own. `wardrobeSetsDoneOf(sendlingId)` lists them.

## Saved looks, per Sendling

`wardrobeSaveLook(sendlingId, name, items[16])` (relayable) stores a ledger id per slot under the Sendling's lowest
free look id; a look is a wish list (each piece must go in its slot, and a piece that fills several slots is named in
every one of them). `wardrobeWearLook(sendlingId, lookId)` (relayable) keeps what the Sendling already wears of the
look, takes everything else off (back to the holder; a piece that fills several slots comes off whole), and puts on
what the holder has of the rest, each piece once; it emits `WardrobeLookWorn` with what counts afterwards.
`wardrobeRenameLook`, `wardrobeDeleteLook` (relayable). Looks belong to the Sendling and go with it. Three are free
per Sendling; `wardrobeBuyLookRoom(sendlingId, maxFee)` (the holder's `walletActor`) buys room for one more, up to
30, for the owner's look fee (25,000 SEND to start) to the treasury.

## Lending

`wardrobeLend(typeId, amount, toAccount, expiry, revocable, rent)` (`walletActor`, active account): 1 to 10
copies from the calling wallet into the **loan escrow** (apart from the worn one), to another Send ID, until
`expiry` (an hour to 90 days ahead).

- Every loan is an **offer** until the borrower takes it, so nobody fills another Send ID's sixteen live loans unasked
  (audit S15): **free** (`rent` 0) with `wardrobeTakeFreeLoan(loanId)` (the borrower's Send ID, relayable); **rented**
  (`rent` > 0, at most 1,000,000,000 SEND) with `wardrobeAcceptLoan(loanId, maxRent)` (`walletActor`), paying the
  lender's wallet (it refuses a free one: `WardrobeLoanNotFree`); a rented loan can't be revocable, so the borrower
  gets the term it paid for. The game's bell tells the borrower of an offer and its number.
- While live, the borrower's holder Send ID may wear its copies on **its own Sendlings** (`wardrobeEquip` books
  them; nothing moves, and a borrowed copy taken off goes back to the loan, never to a holder). At the expiry they
  stop counting in the views by themselves.
- `wardrobeReturn(loanId)` (relayable): the borrower ends it at any time, or turns an offer down.
  `wardrobeReclaim(loanId)` (relayable): the lender, an offer at any time, a live loan once expired or at any time
  when revocable. Either way the copies are **pulled off every Sendling wearing them** and go back to the wallet
  they came from. Both stay open while paused.
- A borrower has at most 16 live loans, a lender at most 32 out. `game.wardrobe.lend` Send Power goes to the lender
  when a loan goes live. A borrowed copy never travels with a Sendling (above): a buyer, a bidder, a renter and the
  Rally see only what it owns.

## The owner's levers (all `onlyOwner`, all bounded)

| Lever | Bound |
|---|---|
| `wardrobeAdminAddTypes(list)`, `wardrobeAdminAddSets(list)` | 1 to 50 a call, ids in order, every catalogue bound above |
| `wardrobeAdminSetForSale(ids, bool)` | 1 to 50 types |
| `wardrobeAdminSetMaxSupply(id, cap)` | at least what is minted (and 1), at most the tier's cap |
| `wardrobeAdminSetTierPrice(tier, price)`, `wardrobeAdminSetTypePrice(id, price)` | 1,000 to 100,000,000 SEND a copy (a type's 0 = its tier's) |
| `wardrobeAdminSetArt(ids, hashes)` | a non-zero hash, set once per type and pinned |
| `wardrobeAdminSetLookFee(fee)` | 0 to 10,000,000 SEND |
| `wardrobeAdminMint(to, id, amount)` | within the cap, 1 to 1,000; paused like every mint |
| `wardrobeAdminSweepStranded(ledgerId, to)` | only what either escrow holds beyond its books (a plain transfer to it) |

None moves a player's copy or SEND, and none edits a minted count.

## The pause

One flag, `sendlings.wardrobe`. It stops buying, every mint (the owner's and the workshop's hook too: it exempts
nobody), dressing, every look move, new loans and acceptances. Taking a piece off, a Send-off's release, withdrawing
from the vault, returning and reclaiming loans, the owner's settings and every view stay open: a pause never traps a
copy or SEND.

## The relay

| Relayable (`actor()` / `activeActor()`) | Never relayed |
|---|---|
| `wardrobeEquip`, `wardrobeUnequip`, `wardrobeWithdraw`, `wardrobeSaveLook`, `wardrobeWearLook`, `wardrobeRenameLook`, `wardrobeDeleteLook`, `wardrobeReturn`, `wardrobeReclaim` | `wardrobeBuy`, `wardrobeBuyLookRoom`, `wardrobeAcceptLoan` (SEND), `wardrobeLend` (lends the wallet's copies away), `wardrobeMintFor`, `wardrobeReleaseAll` (diamond only), every admin lever |

A relayed dressing moves the Send ID's own copies onto its own Sendling and back only; the seed marks the left column
(`rhSetRelayable`).

## Send Power (`LibSendPower`, the `// wardrobe` block)

| Kind | Base | Daily cap | Paid when |
|---|---|---|---|
| `game.wardrobe.buy` | 10 | 3 | a purchase |
| `game.wardrobe.equip` | 5 | 3 | putting a piece on or wearing a look; the module stops calling after 3 a day |
| `game.wardrobe.set` | 25 | 5 | a set's first completion on a Sendling (ref = Sendling and set) |
| `game.wardrobe.saveLook` | 5 | 1 | saving a look (ref = Sendling and look) |
| `game.wardrobe.lend` | 15 | 2 | a loan going live, to the lender (ref = the loan) |

## Views

`wardrobeConfig`, `wardrobeType`, `wardrobeTypes(from, count ≤ 100)`, `wardrobeSet`, `wardrobeSets(from, count)`,
`wardrobeLedgerId`, `wardrobeSeasonPiece(ledgerId)`, `wardrobeWornOf`, `wardrobeLoadoutOf`,
`wardrobeLoadoutsOf(sendlingIds ≤ 50)`, `wardrobeBonusOf`, `wardrobeSetsWornOf`, `wardrobeSetsDoneOf`,
`wardrobeLooksOf`, `wardrobeLook`, `wardrobeVaultOf`, `wardrobeHeldOf(account, type) → (owned, borrowed free)`,
`wardrobeHoldingsOf(account, from, count ≤ 500) → (list, next)` (every type a Send ID has, one read a page: the game's
screens read this, never one `wardrobeHeldOf` per type), `wardrobeKeptOf`, `wardrobeKeptBonusOf`, `wardrobeStateOf`,
`wardrobeLoan`, `wardrobeLoanWornAt`, `wardrobeLoansOf(account) → (borrowed, lent)`, `wardrobeLentOf(type)`,
`wardrobeEscrowBooks(ledgerId)`, `wardrobeMintableOf`.

The bonus of a fully dressed Sendling (the ten named slots, two Season items, a borrowed pair, two sets) reads in about
132,000 gas; an equip that completes a set costs about 290,000; a seed batch of 30 types about 2.1M, of 10 sets about
2.6M (`test/sendlings/WardrobeGas.t.sol`).
