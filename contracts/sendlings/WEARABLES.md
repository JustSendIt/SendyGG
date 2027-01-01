# Wearables (module `wearables`)

Every wearable as an ERC-1155 token of the diamond, and the gifts every Send ID gets once. Group **Sendlings**
(`contracts/sendlings/SENDLINGS.md`), optional in `lib/world.json`, cut into a live world by `PRACTICE_UPGRADE` (the
seed `lib/seeds/wearables.ts`). Additive: no live facet's code changes, so there is no `lib/replace.json` entry.

| | |
|---|---|
| Facets | `WearablesFacet` (ERC-1155), `WearablesGiftFacet` (the operator's gifts), `WearablesViewFacet`, `WearablesAdminFacet` |
| Init | `WearablesInit.initWearables()`: ERC-165 for ERC-1155 (`0xd9b67a26`) and its metadata URI (`0x0e89341c`); runs once |
| Library | `libraries/LibWearables.sol`, ERC-7201 `send.sendlings.wearables` |
| Pause and lock key | `sendlings.wearables` |
| Send Power | `game.wearables.gift` (10, once a day), paid to the gift's wallet (a vault earns nothing) |
| Server | `game/meta/wearables.mjs`: the gifts as a player comes back, the Sendmas Wrap for all 25 presents, the 2027 Firework Wings for all 14 of the New Year's; `GET /api/rh/meta/wearables[/<id>.json]` |
| Tests | `test/sendlings/Wearables.t.sol`, `game/meta/test/wearables.test.mjs` |

## A wearable

A **wardrobe copy** (`LibSendlingIds.isWardrobe`: ledger kind 4 with `WARDROBE_BASE`, of a type that exists) or a
**Season Hall item** (ledger kind 9). Both were already tokens of the one ERC-6909 ledger (`contracts/ledger/`): the same
balances now answer ERC-1155 as well, so making them ERC-1155 moved nothing and no player's item changed hands.

## ERC-1155

| Function | |
|---|---|
| `balanceOf(address,uint256)` | the ledger's own (ERC-6909 has the same selector and meaning), so it is not cut again |
| `balanceOfBatch(address[],uint256[])` | ledger balances, any ids |
| `setApprovalForAll(operator, approved)`, `isApprovedForAll` | this module's own approvals (`ApprovalForAll`); never the ledger's ERC-6909 operators, so approving a marketplace for your wearables never lets it move your SEND or anything else; approving yourself is refused |
| `safeTransferFrom`, `safeBatchTransferFrom` | wearables only (`WearablesNotWearable` for any other id), from the caller or an owner that approved the caller here; to a contract only if it answers the receiver hook (`WearablesRefused`), called after the balances moved and under the module's lock; at most 100 ids a batch; refused while this module or the ledger is paused |
| `uri(uint256)` | the owner's metadata URI for every wearable, `{id}` the id in 64 hex digits (the seed sets `https://sendy.gg/api/rh/meta/wearables/{id}.json`, which the game server answers from the catalogue and the manifest) |

A transfer logs `TransferSingle` / `TransferBatch`; the ledger logs its ERC-6909 `Transfer` too. A gift's mint logs
`TransferSingle` from address 0.

## Gifts

`wearablesAdminSetGift(giftId, typeId, start, end)` (owner): gift ids run from 1; a gift gives one copy of wardrobe type
`typeId` from `start` until `end` (0: no end; the owner closes it by setting one). A gift someone got keeps its piece.
`wearablesGive(account, giftId)` (the operator alone, never relayable): while the gift is open, to a Send ID that
exists and hasn't got it, one copy (`LibWardrobe.mint`, within the type's supply cap, refused while the wardrobe is
paused) to the Send ID's first linked wallet, else its vault. The game server gives every open gift but an earned one
the first time it sees a signed-in player in the world, and tells them on the world socket (`{ t: "gift" }`); a missed
one is tried again the next time they come back.

**Gift 1, the Sendmas Wrap** (wardrobe type 355, catalogue `event: "gift"`, slot `wrap`, common, supply 100,000) is
earned (the owner, 2026-12-12: "they should have to collect all 25, but can collect them whenever leading up to Dec
25th"). The gift is open on the chain from 2026-12-01Z with no end, but the game server gives it only to a Send ID that
has opened all 25 presents of the 2026 hunt (`PRESENTS.md`), as the 25th opens. A present that has appeared can be opened
on any later day until the hunt ends (2026-12-26 00:00 UTC, 7 PM Eastern on Dec 25), so a player who joins late catches
up. The chain is the record (`presentsOf`); the server keeps nothing (`game/meta/wearables.mjs` `SENDMAS`). A player sees
"🎄 Sendmas Wrap: 7/25 presents" in the wardrobe and on the wrap's card in the Fitting Room. It goes straight into the
player's wearables like any other piece (their wallet or vault), and they put it on in the wardrobe. Until 2026-12-12 the
rule was a day of play on each of the 25 days. Send IDs that got it as a welcome-back gift on Dec 1, before any rule, keep
it.

**Gift 15, the 2027 Firework Wings** (wardrobe type 470, catalogue `event: "newyear-all"`, slot `back`, legendary, 100
copies) is the New Year Hunt's prize (the owner, 2026-12-31: "Anyone who finds all of them gets a special wearable that is
super rare"): the game server gives it to a Send ID that has opened all 14 presents of hunt 2, as the 14th opens
(`game/meta/wearables.mjs` `PRIZES`). While that hunt runs, the wardrobe's count is its own ("🎆 2027 Firework Wings: 3/14").

## Map finds

Thirteen wearables (catalogue `event: "find"`, each with its `find` spot; gifts 2–14), each found only at its own place,
once per Send ID: a hat on the galleon wreck, a flag on the Send Spire's summit, a jersey at the Shredlands' bike rack,
a chequered wrap at the Sky Circuit's garage, a wrap in the Holo Moon club, earrings at the town's Christmas tree, a
zinc nose at the surf break, a mud wrap at the Quadlands, a cap at the Send Golf Clubhouse, a shield at the Realm Gate,
a match ball at the Sendium, a puffer at the ski lodge and the Falling Leaves, a trail (slot 7), under a maple picked at
random from Send Valley's trees (the owner, 2026-12-04: "make a leaf trail available for user to find at a random tree
on the map"; its spot is marked `tree`, and the game keeps that tree shedding leaves while the find waits there). The
game server keeps the spots (`game/meta/finds.json`) and
gives a find (`wearablesGive`) only to a player standing at its spot (the world socket's position, within the doc's
reach; the Holo Moon's anywhere in its club). Each spot shows a beam of light and the piece's picture in the world;
Menu → 🗺️ Map finds lists every hint and which you found. A world built before them gets the gifts from the deploy's
upgrade (`lib/seeds/wearables.ts` `wearablesCalls`, after the catalogue's types).

## The Vehicle wrap slot

Slot 9 (the backdrop's until 2026-12-02: every backdrop is a wrap now; the first wraps filled spare slot 10 for a day
and module `wrapSlot` moved them: WARDROBE.md "One Vehicle wrap slot"), named **Vehicle wrap** (catalogue slot `wrap`). A wrap
is a wardrobe type whose mask is that slot: it is put on and taken off with `wardrobeEquip` / `wardrobeUnequip` like
any piece (the holder's copy goes into the worn escrow, so equipping checks ownership), counts its tier's Shine, and
goes with the Sendling. It is never drawn on the Sendling: whenever the Sendling rides a vehicle, the vehicle wears
the wrap's skin (`game/public/js/meta/wrap.js`), and the slot rides in the look every player's world card carries, so
everyone sees it.

## The audit (2026-12-01)

- **Every wearable is a token of the diamond.** The 355 wardrobe types (`lib/seeds/wardrobe-catalogue.json`, every one
  minted through `LibWardrobe.mint`: the shop, the owner, the workshop and Capsule Eggs, presents, the Sunken
  Treasure, gifts, the Sendmas Wrap) and every Season Hall item are ERC-6909 ledger ids, now ERC-1155 too: balances, transfers,
  approvals and the URI above. Equipping takes the holder's copy into the worn escrow (`LibWardrobe.putOn`), or a live
  loan's; a Season item by a ledger transfer.
- **Nothing a player owns is kept off-chain.** What the game keeps off-chain is free customising that nobody owns or
  trades: your colours, ski gear (styles, sizes, colours: `game/meta/ski.mjs`), the car you drive and its Pit Stop
  paint and mods (`circuit/cars.js`). Each is open to every player at once, so none is an item to mint.
- **One standard.** There is no ERC-721 or separate ERC-1155 contract for wearables: Sendlings themselves are unique
  ledger ids (ERC-6909), and the shared Season Hall look (`seasonEquip`) is a pointer to items the Send ID holds, not
  items of its own.
- **Known limit.** ERC-1155's events are logged by this module's own transfers and gifts. A wearable that moves
  another way (an ERC-6909 `transfer`, the shop, the Bazaar, putting it on) logs the ledger's ERC-6909 `Transfer`, as
  before: logging `TransferSingle` there too means changing `LibLedger`, whose code every item-moving facet carries,
  so every such facet would be replaced on the live world. An indexer reads both events.
