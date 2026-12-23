# Elemental Sendlings (module `sendlingElements`)

Every Sendling's element, its element gear and the skill tree it grows by. The owner, 2026-12-05:

> "When a sendling is picked by a user, give each sendling an element that it represents that gives the users a base
> set of wearables that upgrade in look and power towards all of their skill levels starting with them doing nothing at
> level one, have a different look and special power for each level that the wearables upgrade to for the users to
> experience the honing of their elemental skill and add skill trees and options for the users to pick from to upgrade
> their wearables at each level upgrade which is each 10 sendling levels. Make sure that all designs are unique but
> realistic and true to the elements that the wearables represent."

Group **Sendlings**, optional in `lib/world.json`, storage `send.sendlings.elements` (`libraries/LibSendlingElements.sol`).

| | |
|---|---|
| Facet | `SendlingElementsFacet`: `sendlingElementPick` (relayable), `sendlingElementOf`, `sendlingElementChoicesOf`, `sendlingElementRules` |
| Library | `libraries/LibSendlingElements.sol`: storage (the picks only), the element roll, tiers, affinities, boosts |
| Init | none: nothing about a Sendling needs moving (below) |
| Seed | `lib/seeds/sendlingElements.ts`: marks `sendlingElementPick` relayable |
| Sets | module `sendlingElementSets` (below, "The element sets"): `SendlingElementSetsFacet`, `libraries/LibSendlingElementSets.sol` (`send.sendlings.elementsets`), seed `lib/seeds/sendlingElementSets.ts`; 66 wardrobe types (catalogue 390–455, `event: "element"`) |
| Game | `game/public/js/meta/sendlings/elements.js` (names, colours, the powers), `elementgear.js` (the set's pieces, built to fit), `elementview.js` (the 🧸 sheet's 🌀 Element section), `stats.js` (`statsOf`: `element`, `gearTier`, the skills with the gear's boosts); the server's look card (`game/meta/sendlings.mjs` `readLook`: `element`, `gear`, `style`) so every player sees everyone's gear |
| Tests | `test/sendlings/SendlingElements.t.sol`; `game/meta/test/sendling-elements.test.mjs`; the looks test in `game/meta/test/sendlings.test.mjs` |

## The element

One of six, each as likely, rolled from the Sendling's own Toy Box: `elementOf(seed, choice) =
keccak256(abi.encode(seed, choice, "sendling.element")) % 6`, so it is as fixed as its traits, already decided for
every Sendling ever adopted, and shown on each of a box's ten choices before one is picked
(`sendlingElementChoicesOf`).

| # | Element | Branch 0 hones | Branch 1 hones | Gear (bracers · mantle · circlet) |
|---|---|---|---|---|
| 0 | 🔥 Fire | Blaze: Attack | Forge-heart: Forging | Bracers · flame wings · flame crown |
| 1 | 💧 Water | Tide: Fishing | Spring: Vitality | Wristflows · river arch · halo of spray |
| 2 | 🪨 Earth | Bastion: Defence | Grove: Farming | Gauntlets · orbiting rock shards · crystal crown |
| 3 | 🌬️ Air | Gale: Bridging | Zephyr: Trading | Wind cuffs · wind wings · cloud crest |
| 4 | ⚡ Lightning | Surge: Hashing | Beacon: Validating | Coils · capacitor towers · storm crown |
| 5 | ❄️ Ice | Glacier: Warding | Rime: Magic | Frost bands · crystal wings · snow crown |

## Tiers and the skill tree

- A Sendling's gear **tier** is its level's: `tier = level / 10`, at most 9. Tier 0 (levels 1 to 9) is the plain base
  set: bare iron, a dry shell, bare stone, still cloth, bare copper, plain glass. It does nothing.
- At each tier from 1 to 9 its holder picks **one of two branches**, for good (`sendlingElementPick(id, tier, branch)`:
  the tier reached, not picked before; tiers in any order; by the holder's Send ID, relayed; not while rented out; not
  while the sendling module is paused). A pick is the gear's upgrade: its look and its special power.
- A picked tier adds **1 to every skill** and **the tier's number to its branch's skill**: all nine picked on one
  branch adds 9 to every skill and 45 more to that one. `sendlingElementOf(id).boosts` says what it adds now; the
  game's skill totals are `sendlingSkillsOf` (base 10 + what it wears) plus these (`stats.js`).
- Each branch tier has its own named special power and its own look (`elements.js`: `powers`, `tiers`, `lines`); the
  gear draws the highest tier picked in the branch taken there (`gearOf`).

## The element sets

The owner, 2026-12-06: "Show the element wearables in the users inventory so they can put them on if they want, make
sure there is one item for each slot per element."

- **A set an element, a piece a slot.** Each element has eleven wardrobe types, one for every named slot: body, face,
  eyes, head, left hand, right hand (either hand), back, trail, pet, Vehicle wrap, feet (catalogue 390–455: element `e`'s
  piece for slot `k` is type 390 + 11e + k). They are ordinary wardrobe copies, ERC-1155 like every wearable: **common**
  (tier 0: the least a wearable gives, +1 to the one skill it raises, Shine 1, no trait modifiers), never sold, never in
  Season Hall, the Workshop or a Capsule Egg (`event: "element"`), supply 100,000 each. Each raises one of its element's
  two skills (lib/seeds/wardrobe-skills.json).
- **One set a Sendling.** `sendlingElementSetGive(id)` (the operator or the diamond's owner; never relayed) mints one copy
  of each of a Sendling's element's eleven to its holder's Send ID's first linked wallet, else its vault, as gifts go:
  once per Sendling (`sendlingElementSetOf(id).given`), so two Fire Sendlings mean two Fire sets. A Sendling in an
  escrow (listed, lent) waits until a Send ID holds it. The game server gives a new Sendling's as it is adopted (the
  keeper's "set" duty on `SendlingAdopted`); the deploy's upgrade gives every Sendling already adopted its set, and sets
  each element's types once (`sendlingElementSetsAdminSetTypes`, owner, each type its slot's alone, common, not for
  sale). It moves no SEND and pays no Send Power.
- **Wearing is the player's choice.** Nothing is put on: the pieces land in the wardrobe (the 🧸 sheet's 👕 Wardrobe, the
  launch pad's Dress) with everything else, and a Sendling wears only what its holder puts on. Nothing it already wears is
  touched. The element gear is no longer drawn on its own: what shows is what is worn.
- **The tier still counts, worn or not.** A skill-tree pick's boosts come from the pick (above), never from the pieces.
  A worn piece is drawn at its wearer's gear tier and branch (`elementgear.js`): plain at tier 0, its element growing on
  it every tier.

## Nothing a Sendling wears is touched

The skill tree's power is bound to the Sendling: never a ledger item, never in a wardrobe slot, nothing to equip or lose.
The set's pieces are wardrobe copies the holder wears or not; giving a set puts nothing on, and every piece a Sendling
wore before stays exactly as it is.

## The look

Every piece is built to fit the Sendling it is on (`elementgear.js` `fitOf`: the hull's radius by height, cut from its
own surfaces; what of its own stands out of it, the fin, the nozzle and the blush; the grin's bottom; each leg's and arm's
axis and radius; and the face as it is drawn, each eye with its shape's lids and lashes), so it sits flush:
- a band hugs the hull, level across the front under the grin (the front of a Sendling is all face) and rising at the
  back, with a gap round the fin and round the nozzle where it passes them; a body piece closes the hull's underside
  with a seat the legs come out through, as a garment's does (`t_body.py` `seat`);
- goggles are one frame round both eyes as that Sendling's eye shape draws them, built once its eyes are on (and again
  for another shape); marks lie on the cheeks;
- a crown sits on the head, what grows on it standing on its band, never back into the head;
- a cuff sits at the wrist, just clear of the mitten and no wider round the forearm than it, its flames, rocks and
  spikes on its outer side; greaves hug the legs low, just over the feet, and move with them (a stride lifts a leg up
  into the belly: a greave higher up would go in with it);
- a back piece hangs on the back's own attachment, so a coat's back push carries it out over the coat too; what stands
  well off a body piece's back (the fire sash's flames, the air sash's ribbons) steps aside while a back piece is on,
  which sits on the band itself;
- the loose embers, motes, sparks and drops flow round the Sendling, never through it: one that would be in its body
  is carried just outside (`keepOut`), and lightning crawls along its ring rather than across what the ring goes round.

Holding a ride's bars (a bike, a jet ski, a chairlift, a gondola) a Sendling's forearms come by its belly and its
mittens up beside its eyes: an arm wearing a cuff, or both with goggles on, takes the bars a little wider
(`avatar.js`, a hung piece's `userData.grip`). `game/meta/test/element-fit.test.mjs` holds every piece to all of this,
at the base tier and the top tier of both branches, on the game's own Sendling posed as the game poses it (standing,
walking, running, riding, skiing, seated, swimming) and through every eye shape, measuring every vertex where it is
drawn: none sinks into the Sendling or crosses a limb (a greave no deeper than the stride puts its own leg), what lies
on the body lies within 14 mm of it, and the loose embers, motes and drops never pass through it. Beside the other pieces the wearables audit fits them
(`assets-src/blender/wardrobe/audit`: `element-meshes.mjs` writes the pieces out for `clip.py` and `fitsearch.py`; in a
pair with another piece the element piece is the one that moves, so what a Sendling wore before stays where it was).

Real materials, every tier its own: fire is flame over a red-to-yellow gradient with rising embers (white-hot at
Sunfire, flame wings at Phoenix); water is see-through running water with foam streaks; earth is faceted rock with
crystal veins, shards wheeling behind the back at Mountain; air is pale wind ribbons with drifting motes; lightning is copper coils and
towers with jagged bolts; ice is faceted ice, frost spikes and crystal wings. The second branch of each element has its
own colour and shape (forged glowing metal for Forge-heart, teal spring water, moss stone, gold zephyrs, white beacon
arcs, violet rime). Pink is never an element colour.

## On a live world

The sets: a new module (`sendlingElementSets`: its facet and storage root, no replace, no init) and the catalogue's 66
types, added by the upgrade's Present Hunt step as every piece added since is; then each element's types, then every
adopted Sendling's set. The elements themselves: purely additive: a new facet and a new storage root, no replace, no init. Every Sendling already adopted has its
element at once and starts with no picks (tier reached, nothing picked: the base set's look until its holder picks).
No level, XP, Frenship, Shine or worn piece changes.
