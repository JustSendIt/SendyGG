# The 3D asset factory

Sendy's Universe is built from scripts, never by hand: Blender 4.3 turns the sources in this folder into
GLB models under `public/models/meta/` and sprites under `public/img/meta/`. The contract every asset
keeps is `game/UNIVERSE.md` §3. Two builders share the factory, each with its own section below and its
own half of the manifest; `merge-manifest.mjs` joins the halves. The Sendlings' wardrobe and looks have a
third section and their own manifest (`public/models/wardrobe/manifest.json`), outside the merged one.

```
node game/assets-src/merge-manifest.mjs [--drop-missing]
```

It writes `public/models/meta/manifest.json` (the only file the client reads) from `manifest.chars.json`
and `manifest.world.json`. Every model, card, icon and portrait an entry names must exist, or nothing is
written; `--drop-missing` leaves such entries out instead and says which. A half that is not built yet is
skipped with a note.

Every landmark model gets its version there too (`versions`: the first 10 hex of its sha256), and the client asks
for `<file>?v=<version>` (`public/js/meta/assets.js` `fileUrl`): a visitor's browser keeps a .glb a day, so a
rebuilt building would otherwise show the old one for up to a day after it goes live. The Playground's classic
buildings (`manifest.classic.json`) carry theirs as well; after a model changes without a merge, run
`node game/assets-src/model-versions.mjs` (`--check` says whether both are current; `meta/test/model-versions.test.mjs`).

The Playground's classic buildings stand flush like the rest (`node game/tools/classic-flush.mjs`, `--check`): each
was sunk until its Door node is at the ground (the old Send tile under the ground, its rim at the ground's edge) and
the sill at its door pressed flat; the Bribery Den's crooked slab, the Train station's sand and the NFT Loan temple's
steps too (`SILL_AT`).

---

## World: landmarks, props and cards

Everything here is in `blender/world/`, driven by `landmarks.json`.

```
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --python game/assets-src/blender/world/build_world.py [-- --only id,id | --places-only | --props-only]
$B -b --python game/assets-src/blender/world/render_world.py -- cards [--only id,id]
$B -b --python game/assets-src/blender/world/render_world.py -- sheet <forge|kingdom|valley|frontier|town|props> out.png
$B -b --python game/assets-src/blender/world/render_world.py -- montage <region|all> out.png
node game/assets-src/merge-manifest.mjs
```

The whole set builds in about 15 s and the 78 cards render in about 100 s. The same JSON gives the same
models (the same parts, triangle counts and bounds), but not byte-identical files: two builds in a row
differed in 77 of the 89 GLBs, a few of them in length too (measured 2026-11-03 on the 71-landmark set;
`manifest.world.json` came out identical). So judge a rebuild by `world-stats.json` (triangles and bounds),
not by a file diff, and commit only the models a change meant to touch. Renders keep their scratch files in
`$WORLD_TMP` (default `/tmp`).

| File | What it holds |
|---|---|
| `landmarks.json` | Every place (`landmarks`) and prop (`props`) as a list of parts, plus the region styles and the category → family table |
| `blender/world/toy.py` | Sendy's palette, `mat()`/`hexc()` from `build_sendy.py`, the mesh primitives, the Idle clip and the GLB export |
| `blender/world/parts_arch.py` | The Send tile, the door, halls, towers, roofs, colonnades, glyph shapes, street furniture |
| `blender/world/parts_sig.py` | The Send motifs (coins, the ETH gem, the Send diamond, the rocket, a Sendy statue) and the signature props |
| `blender/world/parts_more.py` | More signature props: crowns, a totem, booths, billboards, an arcade cabinet, the season-pass track...; the doorway, its cut and leaves, the idle parts and the ambient occlusion |
| `blender/world/build_world.py` | Reads the JSON, places the parts, holds the triangle budget, exports, writes the manifest half |
| `blender/world/render_world.py` | Cards, contact sheets and montages on Sendy's video stage |
| `world-stats.json` | The last build's record: triangles, bytes, bounds and detail level for every file |
| `check-world.mjs` | Loads every world GLB in three.js and checks it against the contract and the manifest |

### Outputs

- `public/models/meta/place-<placeId>.glb`: 78 landmarks, one for every place of `LOCATIONS`: the 70 first
  places, `season` (Season Hall, at the heart of Send Town), and since 2026-11-03 six of Sendling Isle's eight
  (region `sendlings`; the `sendling` part is Sendy's hull in a tint pack's colour; built when the isle was a lavender
  playmat, ground `#7d6fae`, and not re-rendered since it took Send Town's ink paving) and `offers` (Bazaar Offers, on
  the Frontier). Sendling Isle's Pocket and Loom have no landmark yet: the world draws their stand-ins
  (`meta/standins.js` `sendlingHold`: the chest, the loom frame).
- `public/models/meta/prop-<propId>.glb`: the 17 props of UNIVERSE §3. (`prop-bush.glb` still builds, for the props
  sheet, but the 3D world draws its own trees and bushes now: `public/js/meta/trees.js`, nine species of bark and leaf
  cards that sway in the wind and shake when brushed. The factory's palms sway in the client: props.js.)
- `public/img/meta/places/<placeId>.png`: a 256 px transparent card of each landmark, three-quarter view.
- `public/models/meta/manifest.world.json`: `landmarks` and `props`.

### Conventions

- **Axes and units.** glTF Y-up, metres, everything faces **+Z**. Coordinates in `landmarks.json` are
  already in glTF axes (x right, y up, z toward the front); the kit converts to Blender's itself.
- **The Send tile.** Every landmark stands on a toy plinth: an ink slab whose top is the district's ground
  (slate, grass, lime grass, rose sand, or Send Town's dark paving with a lime grid), with the family colour
  as a glowing rim round its top edge and its side. The origin is the centre of the tile's underside, at
  ground level; the tile's top is at **y 0.46**, and a part's `at` y counts from there. The tile is the
  manifest's `footprint`; a path runs from the door to the tile's front edge and a 1.4 m ramp continues it
  down to the ground, outside the footprint.
- **The door.** Each landmark has one main door facing +Z: a real doorway in a glowing lime frame (lime is
  "something you can use"), at least 3 m wide and 3.5 m tall (`DOORWAY` in `parts_more.py`; the manifest's
  `doorway: [w, h]`). `cut_doorways` cuts it 0.7 m into every static part in its way (a boolean) and takes away
  the cut's back faces, so it opens into the building. Two dark leaves with a glowing meeting edge close it; the
  `DoorOpen` clip slides them into the wall (on a tower, round its curve). The manifest's `door: [x, z]` is its
  threshold, 0.9 m in front of the door face, on the tile top, and the Emblem floats where it always did. A
  landmark's other doors are painted on. Open-air places (Frens Plaza, the Forum) have a free-standing glowing
  gate instead: open, so no leaves.
- **Facades.** Every window has a sill and a head; halls have a water table, a stepped cornice and (two storeys
  up) a string course; towers a cornice step and a string course. These are the "fine trims": a landmark over its
  budget is rebuilt without them before it loses segments.
- **The rich grain** (`Q["rich"]`, for the Crystal Palace's larger scale, up to ×1.55): roofs laid in courses
  (gables, hips, pyramids, mansards, tower cones) with capped ridges and hips and a gutter along the eaves, ribbed
  domes; windows with an architrave standing proud of the pane, glazing bars in thirds, and each district's own
  finish (`GRAIN` in `parts_arch.py`): quoins, a rusticated ground floor and keystones in Forge Peak and the
  Kingdom, corner boards in the Valley and Send Town, shutters in the Valley and the Frontier, vigas in the
  Frontier, and pilasters either side of every main door. Every piece stands on the outside of the walls and
  nothing crosses their inside, where `tools/room-fit.mjs` fits the walk-in rooms (it reads any face there as
  the building's): the quoins are L-shaped shells and the rusticated bands rings. It is the first thing a
  landmark over its budget loses.
- **Floors at ground level** (the owner, 2026-12-08). The Send tile is flush with the ground (`PH` 0.03 m: a patch of
  the district's ground and the rim light round it; no plinth, no ramp), so a landmark's floor at its door (the Door
  node's height, which world.js's tile collider and rooms-in.js's room floor read) is the ground. The threshold, the
  path and the doormat are flush. Nothing crosses a room's floor: the halls' and towers' base bands and water tables
  are rings, and `bury_rings` takes away the faces of theirs buried in another body. The entrance's planters stand
  clear of the 3 m doorway, a crooked hall's door has no tilted step, and a tower's doorway cuts its base band where
  it bulges past the door. A part may be set into the ground, down to 0.35 m (check-world). The Emblem keeps its
  height over the ground (`TILE_WAS`). `meta/test/floors.test.mjs` checks every door's floor against the
  layout's ground, and the way in and each room for anything raised.
- **No wall to walk through.** A room stops at any wall inside the building (room-fit: solid at body height, 0.6–1.6 m,
  is no room's), so a room that would run into a tower, the next hall or a reservoir keeps to its own body; where it
  must pass one, the door cuts an opening (`depth`: deeper, or right through a gatehouse). floors.test checks every
  room and its way in.
- **No blank walls.** Halls have windows on all four sides. Once a landmark stands (door cut, tile laid),
  `dress_bare` (`parts_more.py`) finds every big flat wall face still bare, as `tools/bare-walls.mjs` judges
  one (nothing within 0.4 m in front, open to the outside, steeper than 60°), and dresses it where it is bare:
  pilasters in bays no wider than 1.7 m (under 3 m at the Palace's ×1.55), a string course every 2.6 m up,
  and a raised panel in each bay. A hall's wall takes that hall's trim; any other face (a chest, a cabinet, a
  gift box, a screen's back) a deeper shade of its own colour. A moving part's pieces hang from its pivot.
  `node game/tools/bare-walls.mjs` should show no ✖.
- **The idle part.** (Lend and earn have none: no windmills on roofs.) `idle_kit` stands one moving thing per category on the highest solid spot with room round
  it (a roof, else the tile's back half): a flag (vote, social, id, battle), a neon crystal
  (craft, mint, vault, lock), an orb in a ring (oracle, time), a bobbing sign (swap, market, launch), a neon star
  (games). Its moving part hangs from a still `Place_<id>_Fx<Kind>` node that the client's shader moves (no clip).
- **Ambient occlusion.** `bake_ao` casts 14 rays from every vertex over the whole model and writes `_AO` (1 open
  sky … 0.6), exported as a vertex attribute (names starting `_` are); the client darkens the colours with it.
- **Nodes.** `Place_<id>` is the root. Under it: `Place_<id>_Body` (every static part joined, one primitive
  per material), one empty per moving part (`Place_<id>_Wheel`, `_Beam`, `_Ghost`...) with its mesh,
  `Door` (the threshold) and **`Emblem`**, an empty about 1.5 m above the door top and 0.5 m out from the
  wall, where the client floats the category token. Props are `Prop_<id>` with the same pattern.
- **Clips.** A landmark or prop with moving parts has a seamless **`Idle`** clip, 8 s long; every
  motion's period divides it (wheels turn, coins spin, gems hover, banners sway, needles hunt). A landmark with
  door leaves has **`DoorOpen`** after it, 1 s, written into the GLB by `toy._fix_glb` (the leaves never move in
  Blender). The manifest lists them, `"clips": ["Idle", "DoorOpen"]` or `["DoorOpen"]`.
- **Materials.** Flat PBR, named, no textures. `Toy_<Colour>` for solid toy plastic; anything that glows
  starts with `Neon_` (the client's bloom picks them out): `Neon_<Colour>` for neon trims, `Neon_Glow<Colour>`
  for screens, `Neon_Window<Colour>` for a window's pane (`window()`: each pane under its own `_FxWin` node, the
  client draws a room behind it), `Neon_Rim_<Family>` (Trade, Grow, Hold, Town, Play) for the tile's rim light,
  so the client can find a building's rim and light it. `Glass_<Colour>` is alpha-blended glass;
  `Gem_<Colour>` a glossy gem with a faint glow. Emission strength uses `KHR_materials_emissive_strength`,
  as Sendy.glb does. The data pillar's faces are **`Neon_Rain`** (dark glass with a lime glow, UV-mapped
  0..1 on each face) for the client's digital rain; no other mesh carries texture coordinates.
- **No text.** Labels are the client's job. Glyphs are shapes: the S, ticks, stars, arrows, a gem, a padlock.
- **Budgets.** A landmark is held to 25,000 triangles and a prop to 3,000: one over its budget is rebuilt
  without its rich grain, then without its fine trims, then with fewer segments, until it fits (`world-stats.json`
  says `"rich": false` and `"fine": false`).
- **No new draw calls.** The client bakes a landmark into one mesh per surface kind (bake.js), so its idle part,
  panes and leaves use only toy colours (satin) and neon: a glossy gem or glass on them would add a bucket.

### `landmarks.json`

A landmark is `{name, region, category, footprint: [w, d], parts: [...]}`. A part is
`{p, at, rot, pitch, roll, s, anim, name, mirror, ...its own params}`:

- `p` names a part in the library (`hall`, `rtower`, `door`, `vault`, `scales`, `waterwheel`, `coin`...) or a
  primitive (`blk`, `box`, `cyl`, `sph`, `dome`, `tor`, `lathe`, `shape`, `tube`, `gemp`).
- `at` is `[x, y, z]`, or a list of them for copies (with `rot` a matching list); `mirror: true` repeats the
  part at -x.
- `anim` moves the part in the Idle clip: `spin`, `bob`, `swing`, `rock`, `pulse` or `hover`, or
  `{k, axis, period, amp, phase}`.
- `group` places child `parts` in its own frame, so a group can move as one.
- Colours are palette keys of `toy.py` (`"gold"`), `"neon:<key>"`, `"glow:<key>"`, `"glass:<key>"`,
  `"gem:<key>"` or a `#hex`.
- A region's `styles` entry gives its default wall, trim and roof; a landmark may override them in `style`.
- The category picks the rim colour through the `categories` table (the five families of `art/style.js`).

**To add a landmark:**

1. Give it an entry with a door facing +Z.
2. Keep the column in front of the door clear (the tile lays the path there).
3. Build it with `--only <id>`, render its card, and check it on its region's sheet next to the others.
4. Run `merge-manifest.mjs`.

### Checks

`node game/assets-src/check-world.mjs` loads every GLB with three.js and checks it against the contract
and the manifest (exit 1 on a failure). Then look at every contact sheet: each region's landmarks at one scale, a 1.8 m Sendy at each door, and
Sendy's turnaround still for the style match. The set (2026-10-29) is 71 landmarks and 17 props:

- **Triangles.** 511k in all; landmarks average 7k, the largest is 19.9k (the Forum). The largest prop is 2.8k.
  (2026-11-03: with six of Sendling Isle's places and Bazaar Offers, 78 landmarks and 574k triangles; the Rally
  Stadium's grandstand of fans makes it the largest, 23.9k.)
- **Size.** 10.9 MB for all the GLBs, and 2.7 MB of cards.
- **Heights.** 8.1–22.0 m.
- **three.js.** Every file parses in three.js r186's own `GLTFLoader`, carries `Door` and `Emblem` where
  the manifest says, has a single 8 s `Idle` clip when listed, and has emissive `Neon_*` materials. A
  sample also renders and animates in headless Chrome without console errors.

---

## Characters: the Sendling, the cast, the Glitchlings and the seasons' items

Everything here is in `blender/chars/`, built in Sendy's own toy language: the same hull, glossy eyes with a
pupil and a shine, brows, blush, grin and mitten hands as `~/Desktop/Sendy3D/model/build_sendy.py`, whose
`mat()`, `hexc()` and `smooth()` the kit copies, and rendered on Sendy's video stage.

```
game/assets-src/blender/chars/build.sh [--sheets]
```

One command rebuilds the whole set from nothing in about 110 s. It runs six Blender processes in parallel,
then `chars-manifest.mjs`, `merge-manifest.mjs` and `check-chars.mjs`. It removes only this builder's files
first. `--sheets` also renders the contact sheets into `$CHARS_SHEETS` (default `.build/chars/sheets`).

This half is deterministic, unlike the world's: two full rebuilds in a row gave byte-identical GLBs, sprites
and manifest (all 240 files, checked again 2026-11-03). Parts go into each mesh in a canonical order, with
positions rounded to 0.01 mm, because some bmesh operations return elements in memory order. Two committed
portraits (`feels-neutral.png`, `sendling-neutral.png`) differ from what a rebuild makes today. Build records, cards and logs go to `$CHARS_WORK` (default `.build/chars/`);
`chars-manifest.mjs` reads the records.

To rebuild one group or one asset:

```
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup --python game/assets-src/blender/chars/build.py -- sendling | sendy | npcs | sea | glitch | items | season2 | sheets | season2sheets [only=id,id]
node game/assets-src/chars-manifest.mjs [--keep] && node game/assets-src/merge-manifest.mjs && node game/assets-src/check-chars.mjs
```

`chars-manifest.mjs` needs every group's build records, unless `--keep` is given: then it starts from the
`manifest.chars.json` there is and replaces only the entries this build has records for. That is how one
group is rebuilt alone (say `season2`, about two minutes) without the whole cast.

| File | What it holds |
|---|---|
| `blender/chars/toykit.py` | The palette and materials (`mat`/`hexc`/`smooth` from `build_sendy.py`, `M`, `neon`) and the mesh parts (lathe, Sendy's `hull()`, spheres, tubes, slabs, gems). Also the face (`face()`: eyes, pupils, shines, brows, mouth, blush, as Sendy's numbers), `arms()` with mitten hands, `feet()`, `flame()`, `attach()`. Then the pose `Rig`, the clip keyframer and clip sets, the GLB export, and Sendy's stage (`portraits()`, `card()`, `sprite()`, `tile()`). |
| `blender/chars/sendling.py` | The avatar, and `FIT`: where its attachment empties are, which every item is made to fit. |
| `blender/chars/sendy_npc.py` | Sendy, appended from `Sendy.blend` (read-only). |
| `blender/chars/npcs.py` | The other 17 of the cast, one function each. |
| `blender/chars/seafolk.py` | The sea's four talkers (Fren, Wen, Anon, Rekt), the `sea` group: NPCs like the rest (the manifest's `npcs`). |
| `blender/chars/glitchlings.py` | The 12 creatures. |
| `blender/chars/items.py` | The Season 1 catalog (`SEASON`, `CROWNS`, `key_of`) and one function per item, plus the trail icon scenes. |
| `blender/chars/season2.py` | Season 2, "Moontide": its catalog and one function per item (made as Season 1's, with its helpers and fit), the trail icon scenes, and its contact sheets (`season2sheets`). |
| `blender/chars/sheets.py` | The contact sheets. The worn sheets load the GLBs back and hang items on the empties. |
| `blender/chars/build.py`, `build.sh` | The driver and the one command. |
| `chars-manifest.mjs` | Writes `manifest.chars.json` from the build records (`--keep`: only what was rebuilt). |
| `check-chars.mjs` | Checks every GLB and sprite in three.js against the contract and the manifest. |

### Outputs

All models are in `public/models/meta/`:
- `sendling.glb`;
- `npc-<id>.glb` for the 22 of UNIVERSE §7 (the sea's four from `seafolk.py`);
- `glitch-<id>.glb` for the 12 species;
- `item-<key>.glb` for each season's 39 head, face and back items and its four crowns (86 for seasons 1 and 2).

Sprites are in `public/img/meta/`:
- `portraits/<id>-{neutral,happy,talk}.png`: 256 px, transparent, for the Sendling, every NPC and every
  creature;
- `items/<key>.png`: 128 px icons for all 56 items of each season, the 13 trails and the 4 crowns included.

The manifest half is `manifest.chars.json`.

### Conventions

- **Axes.** Built in Blender's axes (Z up, the face toward -Y, as `build_sendy.py`). They are exported as
  glTF Y-up facing **+Z**, in metres, with the origin on the ground under the feet and centred.
- **Sides.** `_L`/`_R` follow Sendy: `_R` is on +X, the viewer's right when the character faces the camera.
- **Nodes.** The root is `<Root>` (the id capitalised: `Sendling`, `Ribbit`, `Moonkid`, `Glitchcat`; the
  manifest's `root`). Nothing animates the root, so the client moves it. Under it:
  - `<Root>_Body` carries the hover, lean and squash;
  - the face: `_Eye_L/_R` (a blink scales glTF Y), their `_Pupil_*` and `_Shine_*`, `_Brow_L/_R` and
    `_Mouth`;
  - the arms: `_Shoulder_L/_R`, with `_Arm_*` and `_Hand_*` both under the shoulder (Sendy.blend's own
    layout: rotate the shoulder);
  - `_Flame` (a pivot: scale it for thrust).
  - Species extras sit under the body: `_Leg_L/_R`, `_Tail`, `_Wheel`, `_Laser_L/R`, `_Wing_L/R`, `_Drops`
    and others. The manifest's `parts` lists each model's nodes without the root prefix.
- **Attachments.** `Attach_Head`, `Attach_Face`, `Attach_Back` and `Attach_Hand_R` are on the Sendling and
  every NPC; creatures have none. The Sendling also has the wardrobe's four (2026-11-03): `Attach_Body` on the
  hull's axis at the waist (z 0.936, radius 0.52), `Attach_Hand_L` (`Attach_Hand_R`'s mirror) and, on the root
  where the body's squash and lean do not reach them, `Attach_Pet` (a ground spot at x -0.95, 0.3 behind) and
  `Attach_Backdrop` (a ground spot 1.05 behind). See the wardrobe's section below.
  - Parent an item's root to the empty with an identity transform. NPC empties carry a uniform scale, so a
    Sendling-sized item fits a bigger or smaller head.
  - Items are made for `sendling.FIT`:
    - head: the brim line where the head is 0.30 wide; the tip rises 0.22 above it;
    - face: in front of the eyes, which are at x ±0.245 with radius 0.23;
    - back: the back surface, about 0.51 from the axis.
- **Clips.** Keys are sampled at 30 fps with linear interpolation, one NLA track per clip, so the export
  makes one glTF animation per clip.
  - The Sendling has all ten of UNIVERSE §3. NPCs have `Idle`, `Walk`, `Talk`, `Wave` and `Cheer`.
    Creatures have `Idle`, `Hop`, `Hit`, `Faint` and `Happy`.
  - An item with a moving part (a propeller, flames, wings, a dish, a disk, a halo) has a looping `Idle`.
  - Every clip loops seamlessly except `Jump`, `Land`, `Hit` and `Faint`; the checker tests every track.
  - A clip keys only the nodes it moves, so blending falls back to the rest pose.
- **Materials.** Flat PBR, named, with no textures and no UVs.
  - The Sendling's tintable materials are `Tint_Primary` (hull, arms), `Tint_Secondary` (hands, legs, tail
    fin) and `Tint_Accent` (nose cap, belt, boots). Their default colours are in the manifest's
    `tintDefaults`.
  - Anything that glows starts with `Neon_` (strength through `KHR_materials_emissive_strength`).
  - Eyes are `Eye_White`, `Eye_Pupil` and `Eye_Shine`. Glass is `Glass_*` (alpha-blended); gems are `Gem_*`.
  - Sendy keeps his own `Sendy_*` names, except that his flames are `Neon_Flame` and `Neon_FlameCore`.
- **Metal.** Metal is toy chrome (metallic ≤ 0.45). Full metal on a dark stage, or in three.js without an
  environment map, renders black.
- **Item richness.** Richness rises with the week:
  - weeks 1–3: paper, cardboard and plain plastic;
  - weeks 4–6: neon trims and plated metal;
  - weeks 7–9: metal, hologram and gems;
  - weeks 10–12: emissive, gem-cut and haloed;
  - week 13 and the crowns: all of it.
- **Budgets.** Triangle budgets are checked at build time and again in three.js: Sendling 12k, NPC 15k,
  creature 6k, item 2.5k. Creatures build at `toykit.DETAIL = 0.62` (fewer segments, the same shapes).
- **Sprites.** Sprites are rendered on Sendy's video stage, from `scripts/sendy-3d.py`:
  - an ortho camera, Key/Fill/lime-rim/warm-rim area lights, view transform Standard;
  - each subject scaled to the size Sendy fills on that stage;
  - rendered at 3× (icons at 4×), then brought down by an exact area average in linear light.
  - A portrait's three expressions share one framing, so a swap never jumps.
- **Manifest extras.** Beyond §3's shapes:
  - `root`, `attach` and `parts` on characters;
  - `tintDefaults` on the avatar;
  - `type` and `rare` on creatures;
  - `name`, `season`, `week`, `idx`, `rarity` and `clips` on items, and `ranks` on crowns;
  - trail items (`slot: "trail"`) with an icon and no `file` or `attach`.

**To add a character or item:**

1. Write its function in `npcs.py`, `glitchlings.py`, `items.py` or the season's own file (`season2.py`), using the
   kit's parts and the `face()`/`arms()`/`feet()`/`attach_set()` helpers, and list it in `CAST`, `SPECIES` or
   `SEASON`. A new season copies `season2.py`: its own catalog, `SEASON_NO`, keys unique across seasons (the
   manifest is keyed by them), a build group in `build.py` and `build.sh`, a catalogue in
   `public/meta/seasons/<n>.json` and a particle style per trail in `public/js/meta/social/trails.js`.
2. Build it with `only=<id>` and look at its card, portraits and icon.
3. For an item, check it worn on the sheets (`sheets`, which also fits items on every NPC).
4. Add a new cast member or species to `chars-manifest.mjs`'s order lists.

### Checks

`node game/assets-src/check-chars.mjs [-v]` loads every GLB with three.js r186's `GLTFLoader` and checks it
against the contract and the manifest (exit 1 on a failure):
- the root and rig nodes, uniform attachment scales, facing +Z;
- standing on the ground, within the contract's heights;
- the clips, their loop seams and the blink on Y;
- budgets, no textures, Tint_* and lit Neon_*;
- every portrait and icon's pixel size, and the set under 25 MB.

The set (2026-11-03, with Season 2):
- **Contents.** 121 GLBs (1 avatar, 22 NPCs, 12 creatures, 86 items) and 217 sprites (105 portraits,
  112 icons).
- **Triangles.** 456k in all: Sendling 9.6k, NPCs 7.3k–13.6k (Sendy 13.4k), creatures 2.5k–5.8k,
  items 80–2.4k (Season 2's 196–2.4k).
- **Size.** 10.6 MB of GLBs and 4.9 MB of sprites (Season 2 added 1.8 MB and 0.6 MB).
- **Headless Chrome.** A three.js page also rendered the lineup, the creatures, tinted Sendlings wearing
  each week's items, and their backs mid-walk, with no console errors.

---

## The wardrobe and the Sendling's looks

Everything here is in `blender/wardrobe/`, driven by the catalogue `lib/seeds/wardrobe-catalogue.json` (302
item types, ids 1..302) and built on the characters' `toykit` and `sendling.FIT`.

```
game/assets-src/blender/wardrobe/build.sh [--sheets]
```

One command rebuilds everything in about 95 s: the eye kit and `sendling-looks.json`, then the 302 items in
four parallel Blender runs, then `wardrobe-manifest.mjs` and `check-wardrobe.mjs`. It removes only this
factory's outputs first. `--sheets` also renders the review sheets into `$WARDROBE_SHEETS` (default
`.build/wardrobe/sheets`). Build records, cards and logs go to `$WARDROBE_WORK` (default `.build/wardrobe/`).
The factory is deterministic: the same sources give byte-identical GLBs in any build order.

```
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup --python game/assets-src/blender/wardrobe/build.py -- looks | items [only=1,2] [shard=k/n] | sheets [what=looks|icons|outfits]
node game/assets-src/wardrobe-manifest.mjs && node game/assets-src/check-wardrobe.mjs [-v]
node game/assets-src/blender/wardrobe/contact-sheet.mjs <out.png> [--slot head,eyes] [--cols 16] [--size 128]
```

| File | What it holds |
|---|---|
| `wkit.py` | The Sendling's fit (each empty, `hull_r`, `on_hull`, the necklines that keep the face open), the toy palette, what parts are made of (`mat_`: felt, paper, card, yarn, cloth, plastic, gloss, satin, tin, chrome, gold, glass, jelly, gem, neon, holo), the six tier finishes (`Finish`), stickers wrapped onto the hull (`wrap_slab`), an item's life (`Item`, moving parts, the cosmic sparkle orbit, export, record, icon) |
| `t_head.py`, `t_face.py`, `t_body.py`, `t_hand.py`, `t_pet.py` | The slot templates: hats, hair, helmets, hoods and masks; glasses, goggles and eye caps; beards, moustaches, ears, headsets and mouth bits; garments, pants, robes, armour, aprons, wings, capes; drinks, balls, tools, signs, flags, shields and gadgets; pets and the backdrop |
| `recipes.py` | One recipe per catalogue id: a template, its shape parameters and colours (and, where the name says so, what it is made of). The tier comes from the catalogue |
| `looks.py` | The 13 tint packs, the Eye Shape and Eye Colour bands, the eye kit (`models/meta/sendling-eyes.glb`) and `public/meta/sendling-looks.json` |
| `sheets.py`, `outfits.py`, `contact-sheet.mjs` | Review renders: the looks, Sendlings in full outfits, the labelled contact sheet of every icon |
| `../../wardrobe-manifest.mjs` | Writes `public/models/wardrobe/manifest.json` from the records and the files (bytes, sha256) |
| `../../check-wardrobe.mjs` | Loads everything with three.js r186's `GLTFLoader` and checks it (below) |

### Outputs

- `public/models/wardrobe/<id>.glb`: one model per catalogue item, root `Wardrobe_<id>`.
- `public/img/wardrobe/<id>.png`: a 128 px transparent icon per item, on Sendy's stage.
- `public/models/wardrobe/manifest.json`: per id its name, slot, tier, `attach` (and `attachAlt` for a hand
  item), root, file, bytes, sha256, icon, triangles and clips; the slot → empty table; totals.
- `public/models/meta/sendling-eyes.glb` and `public/meta/sendling-looks.json`: the Sendling's looks
  (`sendlings/TRAITS.md` says how the client applies them).

### Conventions

- **Fit.** An item's root hangs on its slot's empty with an identity transform:
  head → `Attach_Head`; eyes and face → `Attach_Face`; body → `Attach_Body`; hand → `Attach_Hand_R` or
  `Attach_Hand_L` (the same model fits either); handLeft → `Attach_Hand_L`; pet → `Attach_Pet`;
  backdrop → `Attach_Backdrop`. Eyes and face items share the empty, so one of each can be worn together.
- **The face stays open.** The Sendling's front is its face: the grin (z 0.50–0.74), the blush and the eyes (up to
  1.29). Garments wrap the sides and the back and the band below the grin (`NECK`), beards hang below the grin,
  moustaches and fangs sit on its edge; nothing covers the mouth, which another session owns. Third-person
  cameras see the back most, so a garment shows what it is there (emblems, collars, pockets, stripes).
- **Held items.** The grip is at the mitten's centre (radius 0.135); handles run up through it, cups and balls
  sit in it; everything stands up and faces the front.
- **Pets and backdrops.** (Since 2026-12-02 the backdrops are Vehicle wraps, drawn as a skin on the ride by
  `game/public/js/meta/wrapskin.js`: their GLBs aren't shipped, and the recipes below only make art to look at.) A pet stands or hovers on its ground spot, clear of the Sendling, with its own `Idle`
  (a bob, a hop, a flap). The backdrop is a 2.6 × 2.1 cardboard stage set facing the same way as the Sendling;
  it hides the Sendling from a camera behind it, so the client shows it where a camera looks from the front
  (profile cards, the wardrobe preview).
- **Tiers.** common: felt and paper; uncommon: card and matte plastic; rare: glossy plastic, tin trims; epic:
  gloss with `Neon_` trims; legendary: gloss with gold and gems; cosmic: holo (a faint glow of its own colour),
  neon, gems and four sparkles orbiting once per `Idle`. A name that says what a thing is made of wins ("Paper",
  "Tin", "Felt", "Foam").
- **Materials.** As the characters': flat PBR, no textures, no UVs, `Neon_*` lit, `Glass_*` alpha-blended,
  `Gem_*`, `Metal_*` toy chrome (metallic ≤ 0.45). Other prefixes name the stuff: `Felt_`, `Paper_`, `Card_`,
  `Yarn_`, `Cloth_`, `Cotton_`, `Fur_`, `Foam_`, `Rubber_`, `Plastic_`, `Gloss_`, `Satin_`, `Wood_`,
  `Ceramic_`, `Straw_`. Items never use the Sendling's `Tint_*`.
- **Clips.** An item that moves (pets, wings, a comet, an orbit, every cosmic item) has one `Idle`, 4 s,
  every motion a whole number of periods in it.
- **Budgets.** 2,500 triangles an item (pets 3,000, the backdrop 4,500), 96 KB a GLB, 12 MB for the GLBs and
  6 MB for the icons.
- **Icons.** Head, eyes, face and body items are shown on a neutral grey Sendling (made only for the icon) so a
  beard or a hat reads as worn; held items, pets and the backdrop on their own. Cosmic sparkles are framed out.

### Checks

`node game/assets-src/check-wardrobe.mjs [-v]` (exit 1 on a failure): every catalogue id has a manifest entry
with its name, slot and tier, a GLB and a 128 px icon whose bytes and sha256 match; each GLB parses, has its
root alone, no textures, lit neon, its manifest clips looping, and stays in budget; its attach is its slot's
empty, the empty is on the Sendling with a uniform scale, and the item hung there lands where the slot belongs
(on the head, at the eyes, on the face, round the hull, in the mitten (both for a hand item), beside the
Sendling on the ground, behind it). It also checks `sendling-looks.json` against the eye kit and SENDLINGS.md.

The set (2026-11-03): 302 GLBs and 302 icons, see the manifest's `totals` (about 8 MB of GLBs, 3.7 MB of
icons, 343k triangles, 51 items with an `Idle`).

