# A Sendling's traits, made visible

Every Sendling plays as the same model, `public/models/meta/sendling.glb`. What makes one look like itself is
data the client applies to that model: its **tint pack** (SENDLINGS.md, 13 packs), its **Eye Shape** (trait 4)
and its **Eye Colour** (trait 5). No Sendling needs a model of its own. The data is
`public/meta/sendling-looks.json`; the shapes it names are in one shared eye kit,
`public/models/meta/sendling-eyes.glb`. Both are written by `game/assets-src/blender/wardrobe/looks.py` from the
tables below (change them there, then run `build.sh`), and `check-wardrobe.mjs` checks them.

The model's own look (no data applied) is Sendy's lime with the **Classic** eye shape and **Ink** eye colour.
The carved mouth is not touched by any of this.

## Tint packs

Ids follow SENDLINGS.md's order. `Tint_Primary` colours the hull and arms, `Tint_Secondary` the hands, legs
and tail fin, `Tint_Accent` the nose cap, the belly band and the boots. The eye kit's lids are `Tint_Primary`
too, so they take the pack's primary. (The packs' ±1 trait nudge is the `sendling` module's; colours only here.
If the module stores colours on chain for its card, it should use these.)

| Id | Pack | Primary | Secondary | Accent |
|---|---|---|---|---|
| 0 | Orange Soda | `#ffa22b` | `#ffe0a8` | `#2f6bff` |
| 1 | Grape Fizz | `#8e4dff` | `#cbb0ff` | `#9eff3d` |
| 2 | Liquorice | `#3b3344` | `#5f566e` | `#ff2e63` |
| 3 | Bubblegum Pop | `#ff7ac0` | `#ffc8e6` | `#2fd8ff` |
| 4 | Blueberry | `#3d5cff` | `#93a6ff` | `#ff9a3d` |
| 5 | Mint Leaf | `#3ddc97` | `#bff5dc` | `#13855a` |
| 6 | Pool Day | `#2ed3e6` | `#c9f7ff` | `#ffd23f` |
| 7 | Midnight | `#262c5e` | `#414a96` | `#00e5ff` |
| 8 | Strawberry Milk | `#ffa3b8` | `#fff0f3` | `#e8344f` |
| 9 | Sky High | `#7cc4ff` | `#e8f5ff` | `#ffb340` |
| 10 | Tangerine | `#ff6a1a` | `#ffb56e` | `#35c95a` |
| 11 | Lavender | `#b49cff` | `#e8deff` | `#6f48c4` |
| 12 | Neon Pink | `#ff2bd6` | `#ff9ce9` | `#9ee81f` |

## The bands

Traits are 0..99 (a value outside clamps to the nearest end). Both traits use the Shine Score's idea of rarity:
the middle of the range is common and both ends are rare, so the rarest looks sit at 0–1 and 98–99. The share is
of a uniform roll (a skewed wave leans toward the upper bands).

### Eye Shape (trait 4): 11 bands

| Id | Band | Values | Share | Pupil | Lids / lashes | Reads as |
|---|---|---|---|---|---|---|
| 0 | Starry | 0–1 | 2 % | `Pupil_Star` (a puffy five-point star) | | star-struck |
| 1 | Sparkle | 2–5 | 4 % | `Pupil_Sparkle` (a four-point twinkle) | `Lash_Flutter` | dazzled |
| 2 | Sleepy | 6–12 | 7 % | `Pupil_Classic` | `Lid_Sleepy` (level, half shut) | drowsy |
| 3 | Puppy | 13–24 | 12 % | `Pupil_Big` | `Lid_Puppy` (down at the outside) | pleading |
| 4 | Button | 25–37 | 13 % | `Pupil_Button` (small) | | bright-eyed |
| 5 | Classic | 38–61 | 24 % | `Pupil_Classic` (the model's own) | | Sendy's own |
| 6 | Bean | 62–74 | 13 % | `Pupil_Bean` (tall oval) | | curious |
| 7 | Smiley | 75–86 | 12 % | `Pupil_Classic` | `Lid_Smiley` (cheeks push up an arch) | grinning |
| 8 | Fierce | 87–93 | 7 % | `Pupil_Button` | `Lid_Fierce` (down toward the middle) | determined |
| 9 | Diamond | 94–97 | 4 % | `Pupil_Diamond` (a cut gem) | `Lash_Flutter` | dazzling |
| 10 | Heart | 98–99 | 2 % | `Pupil_Heart` (a puffy heart) | | smitten |

### Eye Colour (trait 5): 9 bands

The colour is an iris: a coloured ring round the dark pupil (`#101a06`). Ink keeps Sendy's all-dark pupil.

| Id | Band | Values | Share | Iris | Finish |
|---|---|---|---|---|---|
| 0 | Galaxy | 0–1 | 2 % | `#7a4dff` | glows (1.4) |
| 1 | Ruby | 2–9 | 8 % | `#e8264f` | |
| 2 | Amber | 10–24 | 15 % | `#f2a516` | |
| 3 | Ocean | 25–41 | 17 % | `#2f7df6` | |
| 4 | Ink | 42–57 | 16 % | none | Sendy's own |
| 5 | Leaf | 58–74 | 17 % | `#2fb65a` | |
| 6 | Bubblegum | 75–89 | 15 % | `#ff5fae` | |
| 7 | Gold | 90–97 | 8 % | `#ffbf3a` | metallic 0.4 |
| 8 | Neon Lime | 98–99 | 2 % | `#b8ff2e` | glows (1.8) |

## Applying a look (the client)

Load `sendling-looks.json` and the eye kit once; for each Sendling (on its own material copies, as `avatar.js`
already makes for tints):

1. **Tints.** Set the colour of every material named `Tint_Primary`, `Tint_Secondary`, `Tint_Accent` to the
   pack's (the lids added in step 3 included).
2. **Pupil.** Find the band for trait 4. Set `Sendling_Pupil_L` and `Sendling_Pupil_R`'s geometry to the kit's
   `pupil` node's geometry (keep their `Eye_Pupil` material). The pupils' own transforms and the clips' look
   (their position) stay as they are.
3. **Lids and lashes.** For a band with `lids` / `lashes`, add a clone of `<lids>_L` under `Sendling_Eye_L` and
   `<lids>_R` under `Sendling_Eye_R` (likewise `<lashes>_L/_R`), each with an identity transform. They blink
   with the eye.
4. **Iris.** For the trait 5 band, if `iris` is not null, add a clone of the kit's `Iris` under each
   `Sendling_Pupil_*` (identity transform) with its own `Eye_Iris` material coloured `iris` (emissive the same
   colour at `glow` when `glow` > 0; metalness `metal`). It moves with the pupil's look.

Every kit node is authored in the space of the node it goes under (a pupil's or an eye's), so an identity
transform is the whole fit; nothing needs a per-Sendling model or offset.

## The rig's new empties (for the wardrobe)

The wardrobe's slots needed four more empties on the Sendling (sendling.py, 2026-11-03). Nothing else in the
model changed (no node, mesh, material or clip; the face and the carved mouth are as they were):

| Empty | Parent | Where (glTF, metres) | For |
|---|---|---|---|
| `Attach_Body` | `Sendling_Body` | (0, 0.936, 0): the hull's axis at the waist | body items (they squash and lean with the body) |
| `Attach_Hand_L` | `Sendling_Hand_L` | the left mitten's centre, turned upright at rest | left-hand and either-hand items |
| `Attach_Pet` | `Sendling` (the root) | (-0.95, 0, -0.3): the ground at its left, a little behind | pets |
| `Attach_Backdrop` | `Sendling` (the root) | (0, 0, -1.05): the ground behind it | backdrops |

The existing `Attach_Head`, `Attach_Face` (eyes and face items), `Attach_Back` and `Attach_Hand_R` are unchanged.
`public/models/wardrobe/manifest.json` gives every item's empty; `sendling-looks.json`'s `attach` lists the
slot → empty table too.
