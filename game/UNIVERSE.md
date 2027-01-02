# Sendy's Universe: the design contract

The game grows from a 2D map you click through into **Sendy Universe**: a
walkable 3D world in Sendy's toy style, shared live with every player who holds a Send ID,
with 90-day seasons whose items live on the diamond, and meme characters who talk with
Claude's brain and remember what players teach them.

**SendRH.com forms the core of the game.**
- Your Send ID is who you are.
- **XP toward one level** is what every feature pays (§10): the game server sums it, and the level never goes down.
  **Send Power** is SendRH.com's alone: the number from the player's verified SendRH.com account, kept up to date
  while they play (§11). Nothing in Sendy Universe earns it.
- Send Town is the hub at the centre of the world.
- No feature is ever more than **three clicks** away (§9).

This file is the contract between the parts. The parts are:

- the seasons module on the diamond (section 5);
- the 3D assets (section 3);
- the multiplayer and NPC server (sections 6 and 7);
- the 3D client (section 4).

Each part may change its own internals freely, but anything named here changes only by
changing this file first.

---

## 1. Principles

1. **Sendy is the design base.** Every character, creature, item and building is a 3D toy
   built the way `~/Desktop/Sendy3D/model/build_sendy.py` builds Sendy:
   - hard-surface parts, subdivided smooth;
   - flat PBR colours with no textures;
   - big glossy eyes with pupils and a shine;
   - brows that carry the emotion, blush, stubby arms with mitten hands;
   - named nodes animated by transforms (no skinning).
   If it could stand next to Sendy in his turntable video and look like the same toy line,
   it is on-model.
2. **Synthwave on a neon grid.**
   - The world floats in a night-violet void (Sendy's backdrop `#05030e`) over a glowing
     grid sea.
   - The sky is a striped sunset sun, with stars and a magenta-to-cyan horizon. Data
     pillars carry lime digital rain.
   - Sendy's lime (`#9ee81f`, `#c6f000`) is "Send energy": anything you can use.
   - Gold `#ffb340` is reward, diamond `#9fe0ff` is safety and the core, white `#f4f6f0`
     and cyan `#00e5ff` are the night neon. Pink is never a main or UI colour (the owner, 2026-12-04/06):
     white is the second colour, green on the ski mountains, pink only a small accent in the world's art.
   - Ink-dark rims (`#1f1238`) keep the toy look readable.
3. **You understand a place by looking at it.**
   - Each building's silhouette and signature prop say what its contract does: a vault
     door for the Ledger Bank, a silo and crop rows for the Fields, a launch pad for
     the Rocket Pad, a telescope for the Oracle Tower.
   - The function categories of `public/js/engine/art/STYLE.md` §3 carry over: the family
     colour is the rim light, and the category token floats over the door.
4. **Everything real stays real.** Every button inside a building still sends a real
   transaction to the diamond, as today.
   - The 3D world is how you get there, who you meet, and the fun on the way.
   - Off-chain things (position, chat, shards, creatures caught, NPC memory) are labelled
     as the game's own and are never called tokens or money.
5. **Honest copy.** There is no price talk from NPCs, no promises the contract doesn't
   keep, and no "time machine" on the testnet. NPCs never ask for keys, seeds or
   passwords.
6. **Original homages only.** The nostalgia is in the mechanics and the feel, never in
   someone else's characters, names, logos or music:
   - **Platforming:** jump, double jump and ground-pound; ? blocks become **Send Blocks**.
   - **Collect-a-thon:** shards and stars.
   - **Creatures:** a creature-catching mini game with original **Glitchlings**.
   - **RPG feel:** JRPG text boxes with typewriter blips, save crystals, warp rings and
     chiptune sound.
   - **Easter egg:** a Konami-code "retro mode".

   The **meme NPCs are original Sendy-style characters of meme archetypes**:
   - no real people;
   - no Pepe, Wojak drawings, Doge photo, Trollface, Nyan Cat, "This is fine", Chill Guy,
     Among Us, Matrix film characters or Nintendo/Pokémon/Sega designs.

## 2. Who can play

- A **Send Verified Account** is a Send ID (an `rhAccounts` account) in a signed-in game
  session (wallet signature or email), with the account not read-only or banned on-chain.
  - It is visible to others, can chat and emote, and talks to NPCs with Claude's brain.
  - It has a place on the season boards.
- A **guest** can walk the whole world solo.
  - Guests see other players and NPCs but are invisible to others.
  - They can't chat, and get the NPCs' offline brain.
  - A guest with no account at all (the title's "Explore as a guest", `engine/guest.js`) is sent by every
    prompt to the title's one-screen sign-up: the practice account, then the Send ID. One with a practice
    account but no Send ID yet is sent to the ID Office, where a Send ID takes one transaction.
  - What a guest finds on the way stays in the browser, and the Send ID they get is offered it once (§6,
    "A guest's progress").
- A new Send ID's first stop is a present (`meta/sendlings/present.js`): one tap opens its free Toy Box, a loader
  follows the real steps (`pickplan.js`; a stuck step offers a retry) as ten mystery Sendlings land with their
  rarity, you keep the present's pick or another, all its stats come up (`statcard.js`: rarity rolled 1–10, level 1 with
  0 XP, base Shine, Frenship, skills), then four cards (what a Sendling is, playing together, pats every 12 hours, XP only from
  playing, the Day Care). Then the **launch pad** (`launch.js`, Menu → 🚀): the Sendling you play as, a quick
  dress, then on to where you were going (the Universe, warped in at any place the Menu offers; a place; a land; a
  sport) or another sport.
- **The launch pad first** (the owner, 2026-12-04): every way into a game or the Universe, for everyone, guests too,
  passes through the pad once (`js/padgate.js`, first in every game page's `<head>`): a new tab (a link, a bookmark,
  an invite's `?party=CODE`), a reload, the sign-in back from sendrh.com. Not between pages of one visit, and not the
  game's own reloads (a new build, another world, golf's Play again: `SendyPad.hop()`). The app's pages get it in
  place, the destination loading behind it, with the loading screen's progress in the pad's foot (it waits out of sight:
  `SendyLoading.hold`). Golf, each sport and the Kingdom Realm's hub and sea (`data-away`) go to `/launch` first, the
  destination and its query in sessionStorage `launch.to`, and the pad goes on to it with `location.replace`. The about
  pages and the whitepaper stay direct. Playtests skip it unless `playtest.mjs --launch` (sessionStorage `launch.off`).
  A new page of its own needs the `<script src="/js/padgate.js" data-away>` line (`meta/test/padgate.test.mjs`).
  Every sport's page and golf has a ☰ Menu too (`engine/pagemenu.js`): 🌌 Warp to Sendy Universe, the pad, the sports.
- Both chains work. The practice chain has its own world and its own players: everyone on
  this computer. The testnet has the shared one.

## 3. Assets (Blender factory → GLB + sprites)

Built by Blender 4.3 (`/Applications/Blender.app`) from scripts in
`game/assets-src/blender/`, exported to `game/public/models/meta/`. Sprites go to
`game/public/img/meta/`.

**Units and orientation.**
- glTF 2.0 binary, Y-up, facing **+Z**, 1 unit = 1 m.
- The player's Sendling stands **1.8** tall; NPCs stand 1.4–3.2; creatures 0.5–1.2.
- Buildings stand 8–22 tall on a footprint of about 12×12 to 20×20.
- The origin is at the feet (ground contact), centred.

**Rig (same as Sendy).** Root `<Id>`, then `<Id>_Body`, `<Id>_Eye_L/_R` (scale Y→0
blinks), `<Id>_Pupil_L/_R`, `<Id>_Shine_L/_R`, `<Id>_Brow_L/_R`, `<Id>_Mouth`,
`<Id>_Shoulder_L/_R` → `<Id>_Arm_L/_R` → `<Id>_Hand_L/_R`, and an optional `<Id>_Flame`.
- Parts a species lacks are simply absent.
- Attachment empties: `Attach_Head`, `Attach_Face`, `Attach_Back`, `Attach_Hand_R`. The Sendling also has the
  wardrobe's: `Attach_Body` (the hull's axis at the waist), `Attach_Hand_L`, and on the root `Attach_Pet` (a ground
  spot at its left, a little behind) and `Attach_Backdrop` (a ground spot 1.05 behind it); see
  `game/assets-src/sendlings/TRAITS.md` and `public/models/wardrobe/manifest.json`.

**Clips.**
- Characters: `Idle`, `Walk`, `Run`, `Jump`, `Fall`, `Land`, `Wave`, `Talk`, `Cheer`, `Dance`.
- NPCs at least: `Idle`, `Talk`, `Wave`, `Cheer`.
- Creatures: `Idle`, `Hop`, `Hit`, `Faint`, `Happy`.
- Every clip loops seamlessly except `Jump`, `Land`, `Hit` and `Faint`.

**Materials.**
- Flat PBR, named.
- The Sendling's tintable materials are `Tint_Primary`, `Tint_Secondary` and `Tint_Accent`;
  the client recolours them per player.
- Emissive neon parts use names starting `Neon_` (the client's bloom picks them out).

**Budgets.**

| Asset | Triangle budget |
|---|---|
| Sendling | ≤ 12k |
| NPC | ≤ 15k |
| Creature | ≤ 6k |
| Item | ≤ 2.5k |
| Landmark | ≤ 25k |
| Prop | ≤ 3k |

The whole set should stay under 45 MB, loaded lazily by region. There is no compression
(no Draco), so the client needs no decoder.

**As built (rig details).**
- `_Hand_*` is a sibling of `_Arm_*` under the shoulder, as in `Sendy.blend`.
- `_R` is on +X, following Sendy: the viewer's right when the character faces the camera.
- An item's root is parented to its `Attach_*` empty with an identity transform. NPC empties carry a uniform scale, so items sized for the Sendling fit them. Creatures have no attachment empties.
- NPCs also have `Walk`.
- Trails are item entries with `slot: "trail"` and an icon, and no model.
- Crowns are four ids in week 13: idx 252 laurel, 253 bronze, 254 silver, 255 gold.
- Landmarks:
  - **Root and body:** the root is `Place_<id>`, with `Place_<id>_Body` as the static mesh.
  - **Origin:** the tile underside, with the tile top at y 0.46.
  - **Door:** a `Door` empty at the threshold, 0.9 m in front of the door face.
  - **Doorway:** the main door is a real opening, at least 3 × 3.5 m (the manifest's `doorway: [w, h]`), cut
    0.7 m into the wall with its back left open (the Crystal Palace's rooms are inside). Two leaves, `Place_<id>_DoorL`
    and `_DoorR`, close it; the 1 s `DoorOpen` clip slides them into the wall (round the curve, on a tower). An
    open-air place's gate has no leaves and no `DoorOpen`.
  - **Idle parts:** `Place_<id>_Fx<Kind>` nodes (`Spin`, `Bob`, `Wave`, `Pulse`) are moved by the client's shader,
    not by a clip; `_FxWin` nodes are window panes (each at its pane's centre, facing out).
  - **Ambient occlusion:** a `_AO` vertex attribute, 1 (open sky) to 0.6.
  - **Neon:** rim lights are `Neon_Rim_<Family>`, lit windows are `Neon_Window*`, and screens are `Neon_Glow*`.

**Sprites.**
- Every NPC and creature gets 256 px transparent portraits
  (`img/meta/portraits/<id>-{neutral,happy,talk}.png`).
- Every item gets a 128 px icon (`img/meta/items/<key>.png`).
- Every landmark gets a 256 px card (`img/meta/places/<placeId>.png`).
- Rendering uses Sendy's video stage (ortho camera, key/fill/lime-rim/warm-rim area lights,
  view transform **Standard**; see `~/Desktop/JustSendIt/scripts/sendy-3d.py`).

**Manifest.** `models/meta/manifest.json` is the only thing the client reads to find
assets:

```json
{
  "version": 1,
  "avatar": { "file": "sendling.glb", "height": 1.8, "tints": ["Tint_Primary","Tint_Secondary","Tint_Accent"], "clips": ["Idle","Walk",...] },
  "npcs": { "<npcId>": { "file": "npc-<id>.glb", "height": 2.1, "clips": [...], "portraits": {"neutral": "...", "happy": "...", "talk": "..."} } },
  "creatures": { "<speciesId>": { "file": "glitch-<id>.glb", "height": 0.8, "clips": [...], "portraits": {...} } },
  "items": { "<itemKey>": { "file": "item-<key>.glb", "slot": "head|face|back", "attach": "Attach_Head", "icon": "img/meta/items/<key>.png" } },
  "landmarks": { "<placeId>": { "file": "place-<id>.glb", "footprint": [w, d], "height": h, "door": [x, z], "doorway": [w, h], "emblem": [x, y, z], "card": "img/meta/places/<id>.png", "clips": ["Idle", "DoorOpen"] } },
  "props": { "<propId>": { "file": "prop-<id>.glb", "height": h } }
}
```

Props: `sendBlock`, `shard`, `star`, `saveCrystal`, `warpRing`, `neonPalm`, `crystalTree`,
`dataPillar`, `signpost`, `lamp`, `bench`, `bush`, `rock`, `fence`, `bridge`, `tallGrass`
(Glitchling grass), `captureCube`. (The islands' trees and bushes are the client's own, `trees.js`: the
factory's `bush` still builds, for its card, but the world no longer loads it.)

Two builders share the factory. **Characters:** the Sendling, NPCs, creatures, items,
portraits and icons. **World:** landmarks, props and cards. Both copy their palette and
`mat()`/`smooth()` helpers from `build_sendy.py`, so they match Sendy exactly. Each writes
its own manifest part (`manifest.chars.json`, `manifest.world.json`), and
`game/assets-src/merge-manifest.mjs` joins them into `manifest.json`.

## 4. The 3D client

- **Stack.** Three.js, vendored at a pinned version in `public/vendor/three/` (build and
  the few `examples/jsm` modules used). There is no build step and no CDN.
- **Code and route.** The code lives in `public/js/meta/` and the CSS in
  `public/css/meta.css`. The page `/world` is the front door whenever WebGL2 works;
  `/map` stays as "Classic map" (and is the fallback). Every address is one word of letters (`public/js/routes.js`).
- **The world.** Six islands in a night sea ("The sea" below; the neon grid glows on its seabed), one per region, laid out like the 2D map
  (`LOCATIONS[*].pos` scaled), with **Send Town at the centre** as the hub. In its middle is
  **Town Center**, the spawn (`launchpad` in the code), with warp rings to each region. Bridges and neon rails join the islands. Sendling Isle
  is the toy district north-east of Send Town, between Forge Peak and Send Valley and bridged to all three (on the 2D
  map, the isle north of Send Town): Send Town's ink paving and lime grid with a gold trim and street lamps, its
  eight places in two streets of four (the Hatchery, the Fitting Room, the Pocket and the Loom; the Toy Workshop, the
  Prize Booth, the Rally Stadium and the Buddy Board) and the Day Care at their east end (a cot out front with a Sendling
  napping, the clock of its paid time on the roof). The sky race's rings fly over it too.
- **You.** A Sendling in your colours, wearing your equipped season items; once your Send ID plays as one of its own
  Sendlings (the Sendlings group), that Sendling: its tint pack, its eyes and what it wears. The 🧸 pill under the
  minimap is your Sendling, and the 👕 Slots chip under it unfolds its sixteen slots and its Pocket while you keep
  steering (`public/js/meta/README.md` "Sendlings").
  - **Keyboard:** WASD or arrows, Shift to run, Space to jump and double jump, a jump plus
    S (or C) to ground-pound, E to interact, / to chat (T shows or hides the chat), 1–6 for
    emotes, M for the map, P for photo mode, Esc for the menu.
  - **Rocket flight:** a double-tap of Space (two presses within 0.3 s, on the ground or in
    the air) flies; a slower second press is still the double jump.
    - Hold Space to climb (8 m/s) and C to come down (8 m/s).
    - WASD flies about at 12 m/s. Shift is a **blast-off**: a kick of 7 m/s, half a second of hard
      push, a burst from the flame, a FOV kick and pull-back, and a 20 m/s cruise.
    - Let go of everything and you don't hang in the air: you sink gently at 2 m/s, eased in over
      0.8 s, on a sputtering flame. Any move, Space or nitro stops it at once.
    - A double-tap again stops flying and you float down. Coming down onto the ground, or a
      roof, lands you.
    - The ceiling is y 1400: up through the sky, into space and past the moon. The air thins as you
      climb: from 60 m up to 300 m, climbs, descents and long falls speed up from 8 (5.5 for a fall)
      to 28 m/s, so space is about a minute away. Across, the speeds are unchanged.
    - Low down, flight stays within 60 m of the islands. From y 100 the airspace widens by 5 m for
      every metre up (up to 2.6 km past the islands): going further out is a wall, and coming down
      out there a slanted floor, so you come back in to come down.
  - **Nitro:** a double-tap of W or ↑ (two fresh keydowns within 0.3 s; key repeats never
    count): 14 m/s on foot (1.6× the run), 30 flying (1.5× the blast-off), Shift or not. In
    flight it burns for as long as you keep moving (0.35 s with nothing held ends it) and the next
    press lights it again at once (owner 2026-12-26); on foot it's 3 s. It looks hotter than a blast-off: a white-blue flame and
    jet, speed lines, a bigger FOV kick and a chiptune roar, all scaled down under reduced motion.
    On foot it then recharges for 5 s, and a press before then is only a soft "not ready" tick. A ⚡
    Nitro gauge shows Ready, the seconds left (∞ in flight), or the recharge. On touch, a ⚡ button (its ring is the
    gauge) or the stick flicked forward twice; on a gamepad, RB/R1 or the left stick flicked
    forward twice.
  - **Dodge:** a double-tap of A or ← (left) or D or → (right), timed like nitro's, is a quick
    sidestep across the camera's view: 15 m/s to that side for 0.18 s (20 flying), whatever you
    were doing along the other way kept, the way you face left alone, a barrel roll about the
    middle (a lean under reduced motion), then 0.5 s before the next. A D A is no dodge. Rides,
    skis and the sea keep A and D for steering, so they never see one. The realm's lands
    (`realm/world3d/main.js`: Kingdom Realm, Colosseum, Sendlands) make A A and D D their Q roll
    to that side, i-frames and stamina included, facing kept. Both use `js/meta/doubletap.js`.
  - **No fall damage.** A long fall (the ground more than 3.4 m below, or none) floats down at
    5.5 m/s on little flame puffs; a hop and a double jump fall as before. Nothing hurts,
    stuns or costs anything on landing: a big one is a squash and dust. Off an island's edge
    you drop into the sea and swim (below); the respawn at your last safe spot waits only below
    the kill plane, under the seabed, which nothing reaches.
  - **Mouse:** drag to orbit the camera, wheel to zoom.
  - **Touch:** a virtual stick, then jump and act buttons; tap the ground to walk. A double-tap
    of jump flies; while flying, jump climbs and a ⤓ button comes down.
    - The buttons are a cluster in the bottom right corner (⤒ in the corner, E beside it, ⬇/⤓ and ⚡
      over them, the emote button on top), at least 44 px each, smaller on a short screen; the
      prompt sits right over it, by the E it names. A phone's HUD is condensed: two short rows up
      top, the minimap with fewer chips, no nitro gauge (the ⚡ button's ring is the gauge), panels
      as bottom sheets. No page scroll, pull-to-refresh or zoom while playing, and fields keep 16 px
      text so iOS never zooms into them.
    - **A phone on its side** (844×390 down to 568×320): one HUD row, the prompt and the Go card low in
      the middle between the stick's corner and the cluster (near a door the prompt has that row and
      the Go card stands down), the altimeter and the air meter just above that row, and the region's
      banner in the top middle. The reward pop-up sits under the HUD, never over it.
    - **Short messages on a small screen** (an upright phone up to 430 px wide, or one on its side):
      while the region's banner, Sendy's box, a launch countdown, the race news or a star's banner shows
      (and on the smallest, 320 px tall or narrow, a toast), the chat column and the chips step back
      (upright, the minimap too, for Sendy's box and the banner), then come back a beat after.
    - **Few pop-ups on a phone** (≤760 px or touch): one toast at a time, 2.6 s at most, a tap clears it;
      Sendy's box tucks to a bubble, the chapter row to "📜 Go ▶", the chat starts folded.
    - **Notch phones:** the page fills the screen (`viewport-fit=cover`) and everything that touches an
      edge keeps clear of the notch and the home bar (`env(safe-area-inset-*)`): the HUD's top bar and its
      dock, the world's HUD, the Menu and panels, the dialogue boxes, the reward pop-up and the title.
      `game/tools/playtest.mjs --safe-area top,right,bottom,left` emulates one.
  - **Gamepad:** supported. A double-tap of A flies; A climbs and B comes down; RB is nitro.
  - **VR** (`public/js/vr/`): the whole world, every game's own page, Send Royale and its Arenas, in a headset.
    - **Going in.** Where the browser says a headset is here (Meta Quest and Pico browsers, or a computer with one plugged
      in) an Enter VR button shows; Settings → VR view and a game page's Menu have it too. Going from page to page VR
      carries on by itself where the browser allows it. Without a headset none of it loads but `boot.js`.
    - **What you see.** Your Sendling's own eyes, or behind it, and nothing that moves along with your look. What the page
      shows is drawn from its own elements (`paint.js`) and goes where it belongs (`pieces.js` has the tables, by class name):
      - **On your wrist:** everything round a screen's edges is a hologram (`holo.js`) over your other hand, open only while
        you want it: look at your wrist and touch the ☰, or point at it and pull, or use the controller's menu button, or
        hold Y. Before you open it, a glance at that wrist shows how it stands (the score, your health, the map).
      - **In the world:** names, prompts, distances and hit numbers hang where they belong (`floats.js`; whoever makes one
        gives it `el._at`).
      - **Before you, for a moment:** a sign, a card that asks something, a message you didn't see on your wrist
        (`bits.js`). It stands where you looked as it came, and stays there.
      - **All of the page:** a menu, or a page with no 3D, on a wide round sheet that stands still (`screen.js`).
      A new piece of HUD lands on the hologram by itself; if you have to see it the moment it comes, add it to `pieces.js`.
      A hand points and presses, or touches (`pointer.js`); text fields open a keyboard.
    - **Controllers.** Quest 3S (Touch Plus) first, and any `xr-standard` controller: Quest 2, 3 and Pro, Pico, Index, WMR,
      Vive wands, and bare hands. `map.js LAYOUTS` lays both hands out on the gamepad the games already read, one
      layout for what you're doing; `words.js` puts the right button's name on every hint. The first time you do
      something new a card shows its buttons.
    - **Everything else** a keyboard does is on the Actions card (`acts.js`): the 🎮 on your wrist's hologram.
      `meta/test/vr.test.mjs` fails when an action of any mode has no way in.
    - **Your arms:** swing to hit, pull with the grips to climb, draw back and swing through for golf. A gun is in your
      hand and shoots where you point it: no aim help and no auto fire.
    - **Looking round:** the right stick looks anywhere: round, up, over the top and under, smoothly for as long as it's
      held, slowly for a small push (`map.js createTurn`). The room turns about your own head and keeps the horizon level
      as it goes (`view.js turn`), and only the stick ever tilts it: your head alone never does. Recenter, or a jump to
      another place, levels it. Settings → VR view has In steps, and Look up and down (Flipped, or Off).
    - **Comfort:** a little darkness at the edges while you move fast, a blink when you're moved.
    - **Never dark.** The headset gets its surface in the very call that starts VR, and its first frames are a plain color or
      the waiting room (`lobby.js`, made ahead while the button shows). Every frame ends with a picture, whatever breaks;
      with no pose from the floor it asks for simpler spaces; 2 s with nothing drawn gets a new surface, 6 s ends VR
      with a word. In a Quest's browser a page drawn in steps must keep its pixels between them (`see.js keepPixels`).
    - **How it went:** the page sends a few short notes a visit (`report.js` → `POST /api/vr-report`, `gate/vr-report.mjs`):
      which headset, how soon, how smooth, what broke, never who. `grep "vr "` in the server's log reads them.
    - **The page in VR is the page:** the page's own canvases (the map, your Sendling) are copied right after its frame. Ask
      Sendy and Support show on menus and as you walk.
    - **Checks without a headset:** `game/tools/vr-headset.js` pretends to be one for `tools/playtest.mjs`; `HEADSET.felt`
      lists every buzz a hand was given.
- **The sea.** Water fills the space between the islands (`ocean.js`, `swim.js`, `sealife.js`, `waves.js`;
  `?sea=0` leaves it out).
  - **The water:** its rest level is y −2.2, just under the islands' neon lip. Six Gerstner waves (a calm
    swell, ±0.7 m at most) move the surface in its vertex shader, and the CPU reads the same sum, so a
    swimmer bobs on the crest you see. A tiling normal map adds the chop. The water mirrors the sky (a cube
    map of everything over 200 m away, caught every few seconds), with fresnel, light through the crests,
    foam on the island rock and on ripple rings, and a horizon that melts into the sky. Under it: sand at
    about −21 where the neon grid still glows, caustics, light shafts, drifting motes, an underwater fog and
    Snell's window overhead. Tier 3 draws a 200² grid and six waves, tier 2 a 120² grid and five, tier 1 a
    flat sea (for swimmers too).
  - **No seams, near or far:** the sand runs 420 m past the islands, its last 160 m thinning to one even
    colour, and a plain deep floor in that colour carries on 9 km further, so nothing past the sand shows
    through the sea as a line (it did on tier 1's flat sea). Far off (700 m to 2.1 km) the sea melts into
    the sky in the very direction you look: from the shore that's the horizon, from high up it's the sky
    under the horizon that the dome draws past the sea's far edge, so no band shows there either. The sky's
    cube is caught with the dome round the cube's own camera (so it matches the sky you see from wherever
    you are), and caught again soon after a big climb or drop.
  - **Getting in:** walk off any island's edge, fly down into it, or Menu → 🌊 The Sea → Dive in. Falling in
    is a splash, never a float or a respawn.
  - **Swimming:** WASD swims in strokes (3.2 m/s at the surface, 5.4 with Shift; 3.0 and 5.0 under), each
    stroke a surge against the water's drag. Space held swims up (2.8 m/s) and C held dives (3.2 m/s); touch
    ⤒ and ⤓, gamepad A and B. At the surface you tread water, riding the waves; under it you drift up slowly.
    W W (⚡, RB) is a torpedo dash: 10 m/s for 1.3 s, on nitro's recharge.
  - **Out:** push into an island's edge at the surface (or press Space facing it) and you climb out. A press
    of Space at the surface hops out of the water; a double-tap launches rocket flight from it.
  - **Air:** 30 s under (Shift drains it 1.7× faster), back in 3.5 s at the surface; a 🫧 meter shows it and
    the depth. Below 3.2 m your Sendling puts on scuba gear by itself (`sea/scuba.js`, made from its own body
    like the ski wear: wetsuit, mask, regulator and hoses, tank and harness, fins, bubbles) and the tank breathes
    for you; it comes off above 1.4 m. A head torch on the mask (L, or 🔦) lights what you look at in the deep
    (`sea/torch.js`: a spotlight, the sand lit in its cone, less murk); it comes back on by itself next dive. Running out never hurts: the sea pushes you up (5 m/s, no diving) until you've caught your
    breath. A sea NPC you're talking to shares its air: you hover, and it doesn't run down.
  - **Sea life:** original meme-flavoured toys. Gm Guppies (say gm with E and they ring round you; keep
    still and they come close), Laser Minnows, Diamond Tetras, Rocket Squids (they jet away), Moon Jellies
    (boop), Derp Puffers (they puff up when you're near; poke), HODL Clams on the reefs (they snap shut;
    knock), mantas, a whale that surfaces to blow, kelp that parts round you, neon coral and reef stacks.
    Schools are boids that flee you.
  - **The deep** (`sea/deep.js`): the sand stays on a shelf for 30 m round every island, then drops away to
    a floor about 118 m down, and rises back before the mountains. Light and fog darken with depth.
  - **19 sea creatures** (`sea/species.js`, `sea/creatures.js`), each in its own depth band: dolphin, orca,
    humpback, turtle, jellyfish, manta, whale shark, pufferfish, clownfish (in anemones), seahorse, stingray,
    starfish, crab, great white, hammerhead, octopus, lobster, squid and anglerfish (in the dark at the bottom),
    about 500 of them, most out in the deep.
  - **Coral reefs** (`sea/reefs.js`): about 70 reef patches on the shelf and down the slope (brain, staghorn,
    table, sea-fan, tube-sponge and soft corals), glowing sea pens and whip corals on the deep floor, reef-fish
    schools round every reef, bait balls of sardines in open water and glowing lanternfish in the deep.
  - **Sunken Treasure** (`sea/treasure.js`, `game/meta/sunken.mjs`, module `sunken`): 12 chests on the deep floor
    (113–124 m down), each with a faint gold shaft. E opens one for a Send ID that has swum right down to it (the
    server checks): one of 12 water, ocean, pirate and gold wearables (328–339: Sunken Crown, Treasure Captain's
    Hat, Doubloon Chain, Golden Eye Patch, Brass Diver Goggles, Gold Hoop Earrings, Pirate Captain's Coat, Tidal
    Cape, Pirate Cutlass, Message in a Bottle, Sea King's Trident, Parrot Pal), one per chest per Send ID.
    Menu → 🌊 The Sea → 🗺️ Treasure map has every chest's clue.
  - **Shipwrecks** (`sea/wrecks.js`, `sea/wreckspec.js`) on the deep floor, solid, each with two more chests (on its
    deck and in its debris) holding its own ship's and time's pieces (340–354): a Viking longship (~900: helmet,
    round shield, bearded axe), the pirate galleon Black Doubloon (1715: spyglass, Jolly Roger bandana, treasure
    map), the Titanic in two halves (1912: top hat, sapphire pendant, pocket watch), a WWII submarine (1943: watch
    cap, sonar headphones, compass) and a WWII battleship (1944: ball cap, binoculars, pea coat). 22 chests in all;
    `sunken.test.mjs` keeps every chest clear of the stadiums and the wrecks' rock, with open water over it.
  - **Dolphins help** (`sea/dolphins.js`): swim 80 m past the shore and a pod asks if you'd like a hand (yes:
    3× swim speed; no: they leave you be until you've been back near an island). 🐬 on the HUD or Menu → The
    Sea dismisses or calls them at any time; the Menu also turns their offers off.
  - **The sea folk:** four NPCs live in the water (§7): Fren at the surface off Frens Plaza, Wen 13 m down
    off the Watchtower, Anon 6 m down off the Sky Dock, and Rekt on a reef off the Send Marketplace.
  - **Others** see you tread water, swim and dive (codes 10–12, §6), with splashes, wakes and bubbles.
  - The Menu's **🌊 The Sea** has the controls, a dive, the sea folk (each a swim to their spot) and the sea
    life to find: three clicks from anywhere.
- **Surfing** (`surf/`, `?surf=0` leaves it out). Twelve breaks round Sendy Beach (`surf/spots.js`), one in each
  section of the shore, each its own kind of wave (`surf/wave.js` `TYPES`): beach breaks (shifting A-frame peaks),
  points (long even walls peeling for a minute's ride), reef passes (hollow barrels), slabs (thick, heaving lips over a
  shallow ledge), big-wave peaks (giants of 9–15 m, more in a clean-up set) and longboard rollers; each over its own
  bottom (the steeper, the hollower and further out it breaks), with its own sets. The waves come as a real ocean's do:
  sets of a random few, biggest in the middle, each with its own peak and peel, now and then a clean-up set or a long
  lull, smaller ones between (`wavesOf`, from the server's clock: everyone sees the same). Each break has
  boards lying on its sand: E picks one up, walk into the sea and you're paddling. Each wave slows and grows over its
  break's bottom, pitches where it's 0.78× the depth, peels along the shore at a surfer's pace, then runs in as
  whitewater (`surf/wave.js`, the same sum in the sea's shader): light through the face's top, spray blown back off
  the lip, lace foam behind the whitewater. Paddling is easy (2.6 m/s, 3.6 with Shift; pointed out to sea the swell
  hardly pushes you back and W paddles through the whitewater; S duck-dives; sit still and it washes you in); a cue
  says when a wave's coming (turn round, paddle, pop up; "inside" means paddle out past the break). Paddling in on a
  face, the wave helps you along; Space a bit early is kept until it has you, and you're up with its speed (only a
  really late drop goes over the falls). Ride the face to the shore; carve
  (A/D), pump (W); in the barrel hold Q (✋, LB) to trail a hand on the wall, then it spits you out. Fish in the face
  wave hi. Tricks (carve, bottom turn, snap, cutback, floater, air, 360, 720, barrel, wall drag, spat out) show as
  the skis' and bikes' do, each in a row one more ×. Nitro (W W, ⚡, RB) lights a Send rocket on the board (always
  on: the surf has no timed runs). A wetsuit from your own body; codes 86–92 and 104; Menu → 🏄 Surfing.
- **Sendy Beach** (`terrain.js` `BEACH`, `beach/`, `?beach=0` leaves its things out). One sandy beach round the foot
  of the whole ring of mountains, its waterline a perfect circle 618 m from the islands' centre (outside the Sky
  Circuit's barriers, in front of every plaza): the sand rises 1 in 16 from the water and lies level behind (filling
  every old cove) until the mountains rise out of it; under the water it shelves 1 in 14 for 45 m, then drops away.
  It's the mountains' own ground (`shoreWith` runs through every height of the ring, on the server too), painted as
  sand where it's the beach (`sandOf`), with the sea's foam lapping along it and its shallows lit. No skis on the sand
  (skiing down onto it takes them off), no powder; ATVs and motorbikes ride it like grass; the minimap shows the
  ring of sand and its chip says Sendy Beach. On it (`beach/layout.js`, the same for everyone): umbrellas with towels
  or loungers and coolers, sandcastles with buckets and spades by the water, rows of striped beach huts, palm clumps
  with glowing crowns, volleyball courts, a lifeguard tower every 330 m or so, surf racks, cornhole and tetherball,
  clear of the surf beaches; and 18 Mega Beach Balls (the islands' quirk: kick, throw, pick up, everyone in
  the world sees the same roll). All round it the open sea's waves break as a beach's do (`sea/shorebreak.js`,
  the same sum for swimmers and in the sea's shader): every 8–12 s, in sets and lulls, each crest slowing and growing
  over the sand's shelf until it breaks, runs in as a foaming bore and up the sand as swash, then slides back.
- **Send Jet Skis.** Sit-down three-seaters (`jetski.js`, `jetski/model.js`): two moored off every island's shore,
  three at the jet ski course's dock, in the Send colours. E rides one; W throttles (Shift opens it all the way:
  about 90 km/h, 105 with Shift, under the server's 40 m/s), S brakes and reverses, A/D steer, Space hops, E steps
  off. Its hood is solid moulded plastic in satin paint, a dark windscreen cowl round the console and the display on
  the console's back, facing you. Real jet ski physics (`jetski/physics.js`): the nozzle steers only under power, the bow rises until the hull
  planes, hard turns bank and slide, the hull floats on the waves. The bars swing smoothly into a turn and back to
  centre (slower at speed), off-throttle steering keeps a fair turn with the throttle shut, and it tracks straight with
  the bars centred. It turns tight (2026-11-28): full lock under power comes round in 12–18 m, bleeding speed as it
  goes. Every vehicle is solid to every other (`bump.js`, `meta.bumps`): jet skis and snowmobiles, parked or ridden,
  yours or another rider's, are capsules as long and wide as they're drawn; two that meet are pushed apart and trade
  momentum by their masses, bouncing a little and rubbing; a blow off the middle turns one; one in the air passes over
  another. A parked one you hit is knocked (it drifts or slides on and stops); another rider's is moved by their own
  screen, where yours meets it too. A head-on closing faster than 15 m/s throws the rider off. A bad landing throws you off (the lanyard stops it).
  Nitro (W W, ⚡: your own 3 s gauge) lights two rocket boosters on the stern (`rocket.js`): fire and thrust, to 133 km/h.
  The moored skis sit in the same spots on every screen; others see you on one (codes 17, 23 in the air, 24–29 tricks,
  30 nitro).
- **Send Snowmobiles** (`sled/`): three parked just off every ski area's plaza. E rides one (off your skis); the same
  keys as a jet ski. Real sled physics (`sled/physics.js`): the track's power and grip, deep powder's drag, the slope's
  pull, ski steering that pushes wide at speed, planted on the snow (below), trees
  that throw you off; nitro lights the same rockets. It's a mountain sled (2026-11-28): 75 kW and a deep-lugged track,
  so it climbs any snowy face, packed or deep powder (up to about 53°: tens of metres a second up a 45° slope), planing
  on top of the powder as it speeds up; on rock (the grey faces past about 55°) the track has nothing to bite and it
  slides back. The bars swing smoothly, it holds a steep traverse and it turns tight (about 15 m at half throttle, 40 m
  flat out, scrubbing speed in a hard turn). A trunk caught off-centre glances it on round; only head on at speed are
  you thrown; the sea's edge stops it without throwing you. It bumps off other vehicles as a jet ski does (a parked
  sled you hit slides on over the snow till it stops). Codes 31 riding, 32 air, 33 nitro, 34–39 tricks.
- **The Send Jet Ski Course** (`jetski/course.js`): a lap of the open sea round the south shore (curved round the
  Flower of Life's round edge, between it and the surf, since 2026-12-09), through an inflatable
  start arch and 14 buoy gates in order (a slalom on the back straight), over three floating kickers. In the air the
  turning is yours (below); land it for points. Lap times and points stay in your browser.
- **On every vehicle** (snowmobiles, jet skis, mountain bikes, motorbikes, ATVs; `air.js`, 2026-12-01):
  - **Planted:** its suspension keeps it on ground that falls away (a steepening face, bumps, a roll in a trail) and
    a landing rides on down its slope: no bouncing downhill. It flies only off a real lip, a crest at speed, or a pop.
  - **In the air the turning is yours:** A/D spin, W backflip, S front flip (the throttle held on from the ground only
    eases the nose: press again to flip), Z/X roll (or the grab held with a steer), C (⤓, B) held a seat grab. Nothing
    turns by itself; there are no canned tricks.
  - **Landing** is how it's lined up: square is clean; a little off or sideways is sketchy (half points, it swings
    straight); on its nose, back or side you're off. It's named and scored by what it turned (Backflip, Barrel Roll,
    360, Seat Grab, doubles, combos).
- **The Send Sky Circuit** (`circuit/`, 2026-11-30): a neon race track on pylons all the way round the world, out over
  the sea between Send Sports' stadium islands and the shore of the ring of mountains (480–600 m from the islands'
  centre), 26–40 m over the water: under the low clouds, 15 m and more over every Sky Gondola's rope where it crosses.
  It's 3.5 km round, 34 m wide (2026-12-01; 26 m before: room for eight cars side by side, a mistake, the crates and
  pads; its tightest corner 71 m round), driven
  clockwise (`circuit/track.js`: a closed spline through its control points, banked
  into the corners): the main straight with the start (bearing 148°), the Send Esses, the Gondola Sweep, the Moon
  Chicane, the Stadium Run, the Summit Hairpin, the Crescent, the Comet Kink and the Bowl, the Neon Sprint. Its look is
  Sendy's own (no other game's track): dark asphalt with a faint grid, white edge lines, rainbow neon chasing round both
  edges and down both sides of the deck, glass barriers with rainbow rails, kerbs striped in the corners, a neon arch
  over each of its 16 gates, pylons into the sea with neon rings, the start gantry with five lights over a checkered
  line and the grid's eight boxes. Off the straight's outside, the apron and the **Send Garage**: the seventeen cars turning on
  lit podiums, each in the setup you gave it. E at one drives it out; the desk, or Menu → 🏁 Send Sky Circuit, opens
  the sheet: 🔧 Pit Stop, 🏆 Fastest laps, 🏁 Race, 🎮 How to drive.
  The sheet's Drive also warps you there from anywhere. Step onto the deck on foot anywhere (2026-11-30) and you're put
  in a car where you stand, facing the way round: the one you last drove or chose, else the Send Nightfall V12, on the
  same physics as every car (your parked car instead, if it's right there); after E you walk the deck freely till you
  step off it. The apron is for walking into the garage. On the deck and the apron you're in the world's `circuit`
  region (§6).
  - **The cars** (`circuit/cars.js`, `circuit/model.js`): seventeen original Send cars, each on the numbers of a real
    class, none a maker's shape, name or badge: the Send Driftline (2026-11-30: a compact front-engined JDM drift coupé,
    turbo four, rear drive, pop-up lamps; everyone's first car, a widebody on deep dishes with a GT wing), Send Nightfall V12 (an atmospheric V12 hypercar), Send Razor (a
    mid-engined wedge), Send Quadrocket (a quad-turbo sixteen-cylinder GT, 414 km/h), Send Voltage (a four-motor
    electric hypercar), Send Longsend LT (a longtail), Sendster (a V10 roadster), Send Sector TR (a track-only car on
    slicks with a huge wing), Send Pulse Hybrid, Send Ember TT (a twin-turbo drift car) and Send Orbit GT (a
    front-engined V12 GT); since 2026-12-02 also Send Comet (a long-tail hybrid hypercar), Send Meridian GT (a twin-turbo
    V12 2+2 grand tourer), Send Solstice (a mid-engined targa: its roof panel in carbon), Send Aurora (an electric
    hyper-GT), Send Apex R (a track-only GT with a swan-neck wing) and Send Dune (an off-road supercar: `look.lift` raises
    it on its wheels, `offroad` its roof light bar and skid plate), after the first eleven so every saved car keeps its
    place. The fronts (2026-12-02): each class's real proportions, not any one car's design — the bonnet a wedge off the
    windscreen (`FRONTS[id].body.p`, 1 or more: domed on the long front-engined bonnets), the front wings just clear of
    the tyres and running down to the nose's corners, the lamps swept along them, the intakes low under them. Every front
    is a normal car's, neither concave nor domed (2026-12-02, the owner): ahead of the windscreen the bonnet's line is
    the upper hull of its curve and the wings, so it only bends down to the nose (no scoop), and each section's top is
    flat across, crowned 1.2 cm (model.js `CROWN`) from its middle out to square corners level with it (no valley
    between the wings, no dome); the lights sit on those corners. Each is built as a real exotic is (2026-11-30):
    sculpted sections (tucked sills, a waist, the front wings over the wheels and haunches over the rears, the deck
    dipping between the haunches), the cabin forward on the mid-engined
    cars and back behind a long bonnet on the GT, the coupé and the roadster (its cockpit cut low, seats and humps), dark
    wheel wells, 20-inch wheels on low-profile tyres with brake discs, and details laid on the body itself: LED lights in
    its own shape, grille and corner intakes, side intakes and louvres, gills, skirts, the doors' shut lines; its wing,
    splitter, diffuser and exhausts, the Send mark on nose and tail and SEND on its doors, a neon underglow, two Send
    rockets set in its tail. Original designs, no maker's shape or badge; about 17 draw calls a car.
    **The fronts** (2026-12-01, `circuit/front.js` `FRONTS`): the face is where a car's character is, so each is built
    in 3D on the body's own surface, its own: the nose's last sections drawn back to its corners and raked back to the
    bonnet (`sweep`, `rake`) and a rounded fascia; headlight clusters (a gunmetal housing in the car's shape with a
    chrome bezel, chrome-cupped projector lenses, its own LED signature — the Nightfall's double blade, the Razor's
    bolt in a hex, the Quadrocket's three lenses over a smile, the Voltage's pixel lamps and a light bar across the
    face, the Pulse's chevron, the Orbit's almond, the Sendster's covered twin lamps with halos, the Driftline's pop-ups
    with fog lamps and amber indicators — and a clear lens over it all); a mouth and corner intakes with raised
    surrounds and mesh (see-through, a diamond weave), slats, blades or an intercooler behind them; a splitter shaped to
    the nose with fences, a keel or strakes (a lit edge on the electric and the hybrid); dive planes; the bonnet's
    creases, louvred vents and a duct over the nose. Still no maker's grille, light shape or badge.
  - **Driving** (`circuit/physics.js`, pure, tested): tyres with a grip curve and a friction circle per axle, load on each
    axle with the downforce and the weight thrown forward under braking and back under power, an engine with its torque
    curve (atmospheric, turbo with lag, electric, hybrid) through a quick automatic gearbox, drag that holds each at its
    top speed, ABS and traction control at each axle's grip, a stability control that only reins in a spin, the deck's
    grade and bank (the car rides the deck: its grip never drops on a crest). Steering as a driver steers on the limit
    (2026-11-30): full lock at a crawl, and at speed full input is the tightest corner the tyres and downforce can hold
    (`lockOf`), never a scrubbing slide past it; keys ease the steering in (a tap a small correction) and a stick goes
    straight through (`steerKeys`); it catches a slide a little. W throttle, S brake (held at a
    stop: reverse), A/D steer (a double tap of A or D does nothing in a car since 2026-12-02: `physics.js` `DRIFT`, a
    held drift that way, is still there and tested, but `inp.drift` is no longer fed), Space the handbrake, W W (⚡, RB) nitro: the tail's rockets,
    3 s of fire and a push past what the tyres could, C back on the track, E out (the car waits where you left it).
    The camera rides behind (`camera.js` `chase`); each engine has its voice (`circuit/sound.js`: V12, V10, V8, twin-turbo V8 with its
    whistle and blow-off, sixteen-cylinder, electric whine, hybrid), tyres squeal and smoke, barriers bounce and scrape.
    Every car is solid to every vehicle (`bump.js` "car"). Touch: the stick steers, pushes the throttle and pulls the
    brake, ⤒ handbrake, ⚡ nitro, E out; the lap clock rides in the dash on a phone.
  - **Laps and races** (§6): cross the line and the clock runs: the 16 arches in order, the line again. The dash shows
    speed, gear and the revs; the clock this lap, the last, your best and the sector against your best. A Send ID's laps
    are timed by the server and go on the fastest-lap board (all time, today, per car); a guest's best stays in this
    browser. Races (2026-12-01): drive up to the start line and E takes a box on the grid (up to 8 cars; your car's put
    in it, brakes held); E again (or the card's Go) says you're ready, and when everyone in a box has: 3, 2, 1, Send
    It! on the screen and the gantry. Three laps (the first from the grid), the first home wins and the rest have a
    minute to finish; results. One who hasn't said Go 45 s after the first did, or drives off the grid, is out of it.
  - **NPC racers** (2026-12-01, `circuit/npc.js`, `meta/circuit.mjs`): with nobody else about, E at the start line
    offers "Race the NPCs" (and the grid's card does, a few seconds after you took a box alone): 1–7 drivers (original
    names, each in a Send car and paint of its own with a race number), easy, normal or hard. They wait on the grid
    ready; your Go starts the count. The server drives them at 30 Hz on the same car physics (physics.js): the racing
    line at their level's pace, set against the car you race in (each car's lap of the line measured once, npc.js
    lapAt: easy laps 15% slower than yours could, normal 5%, hard 2% quicker; cars that can run it picked first),
    braking for the corners, round a car in their way on the side with room, into the pads
    and the crates' rows, items spent when they help, slip-ups on easy, a light pull (±3.5%) toward the people they
    race; they bump off each other and off your car (bump.js) and take hits as yours does; an NPC home first wins but
    cuts nobody off (the minute to finish starts with the first person home). Your screen draws them as
    anyone's car (`circuitNpc`, `circuitNpcSt` at 10 Hz), near and far as entities are. Their laps never go on the
    board; the results say "vs NPCs" (one still out when you finish is placed by its pace, `~`). Someone who drives up
    before the start takes an NPC's place. As on every ride (meta/bindings.js), E is the car's way out and F (pad LB,
    touch F) what's here from it: the start line's Race and Go, the pit lane's Pit stop, so a Go pressed twice never
    drops you out; on the grid the brakes hold without backing up (physics.js `hold`).
  - **The track's kit** (2026-12-01, `circuit/kit.js`, `track.js` `KIT`/`ITEMS`): boost pads (chasing chevrons on the
    seven straightest stretches) push you past your top speed for a moment (never past the server's car limit); five
    rows of Send crates (a dark glass cube in a neon frame) give an item when you drive through one, Q (or tap it on
    the HUD) to use it: 🚀 Send Rocket (finds the nearest car ahead on the track and spins it out), 🫧 Neon Slick
    (dropped behind you: whoever drives through it slides), ⚡ Shock Pulse (every car within 30 m shudders and slows),
    🧪 Nitro Can, 🛡️ Bubble Shield (takes the next hit, 8 s). One item at a time; a crate taken is gone for everyone
    4 s. A guest's crates and items are their screen's alone (they touch nobody).
  - **The Pit Stop** (2026-11-30, `circuit/hud.js`): your car on a live turntable and everything about it: the car (all
    seventeen), its paint (twelve) and finish (gloss, metallic, matte, chrome, pearl), its wheels (deep dish, 5- and 10-spoke,
    turbine, mesh, aero disc, centre-lock) and their colour, a body kit (stock, street: lower, widebody: flares and a wider
    track), its wing (its own, none, lip, ducktail, GT, swan-neck), canards, a scoop, exhaust flames on every shift, the
    underglow's colour (or none), the windows' tint, a livery (twin stripes, a side stripe, a race number 0–99, a black
    roof) — then Drive it. Roll slowly onto the garage's apron and E opens it (there it takes E's Get out: its sheet has
    that too); on foot the garage's desk does. Every car comes fully kitted out of the factory. Mods change how a car
    looks, never its numbers: each keeps its own physics. Each car keeps the setup you gave it (this browser); everyone
    else sees yours.
  - The minimap draws the track in its rainbow, the start line and the garage.
  - The NPCs you're racing show on it as pink diamonds (only while you're in that race: `rivals()`), beside everyone else's white dots.
- **Neon on every vehicle** (`neon.js`, 2026-11-30): every car, jet ski, snowmobile, mountain bike and motorbike (yours,
  parked or another rider's) wears neon tubes along its sills and a pool of its colour on the ground or the water under
  it: faint by day, bright at night (world.js sets them from the sky's darkness every frame; one material per colour).
- **The Send Spire** (`peak/`, 2026-11-30): a new peak in the gap between Send Summit's and Neon Bowl's caps
  (bearing 50°, 1.2 km out on the ski field, where no mountain stood; nothing was moved or replaced). A tower of granite
  546 m from its base ledge (44 m) to its summit (590 m, under the ranges' 790 m cap and the edge's 840 m top), its one
  sheer face (~87°, a slab of ~68° in its lower left) turned to the islands, five ledges across it (Slab, Crack, Sky,
  Eagle and Last Ledge), arêtes where the face meets its rounded, broken back, snow on its high ledges and its summit.
  It's ground (`peak/site.js`: a heightfield in its own polar frame that never overhangs, so what's drawn is what you
  stand on): walk up its scree to the base ledge, stand on its ledges and its summit; its walls stop you and the camera.
  It's solid all the way round, for everyone (`peak/rock.js` `solidSpire`: feet, flight and nitro, skis, sleds, bikes,
  motorbikes, ATVs), tested from every bearing (`meta/test/spire-rock.test.mjs`). Within 45 m of the rock you're on foot:
  skis come off, and the ski trails and lifts all pass wide of it.
  The minimap draws its footprint, its ▲ and the landing zone. Menu → 🧗 Send Spire opens its sheet (🧗 Routes,
  🪂 BASE, 🎮 How to).
  - **Climbing it** (`engine/climbflow.js`, pure and tested; `peak/index.js`; 2026-12-26): walk up to the rock on any
    side and keep going, or fly up to it and press E: you're climbing. The way you hold is the way you go, hand over
    hand, opposite hand and foot together; Space leaps for a farther hold (Space again as you land: a perfect catch).
    One bar, Grip: climbing uses it, steep rock and leaps more, a stop brings it back; run out and you shake out for a
    moment and go on, never a fall for being tired. At a ledge you pull yourself over; E lets go. The view drops under
    you and to one side (`camera.js` `wall()`) so your hands and the way up are in sight. The same on a phone: the
    stick, ⤒ and E. The summit's card has your time, and the sheet keeps your fastest.
  - **Hand by hand, the expert's way** (the sheet's tick; `peak/climb.js`, pure and tested): four routes, each with its holds (jugs, edges, crimps,
    slopers, pinches, pockets, hand jams in a crack, foot nubs; hand holds chalked white), bolts every 3 m and anchors on
    every ledge: Send Slab 5.6 (30 m), Diamond Hands Crack 5.9 (128 m, two pitches), Rug Pull 5.11c (30 m, crimps and two
    dynos) and The Big Send 5.10b (546 m, six pitches, to the summit). E at a route's foot (or its next pitch on a
    ledge) puts you on the rock. Aim and reach one limb at a time, three on the rock (the hold the aim picks lights up:
    green a move, orange a dyno, blue a foot, pink a ledge's lip); up moves the lower hand; your feet follow (Auto feet)
    or you place them (Shift, LB, 🦶). Your weight splits between hands and feet by the rock's angle and your footholds;
    each hand's grip is its hold's quality less the chalk you've sweated off; your forearms pump on crimps and slopers
    and drain on jugs with good feet (shake out to rest: Z, Y, 😮‍💨); pumped out, a hand slips. Chalk up (E, X, 🧴) with
    one hand off for a second. A hold out of reach is a dyno: hold the reach to crouch (the HUD shows its sweet spot),
    let go to spring, catch it near the top of the jump. On lead you clip each bolt you pass; a fall takes you twice
    your height over the last one plus the slack and the rope's stretch (a dynamic rope's spring: the impact force is the
    fall-factor formula's), then you hang: reach to climb back on, let go to be lowered. Free solo (the sheet's tick),
    nothing catches you. A send (the route's top) is kept in this browser. Your Sendling faces the rock, each limb
    pointed at its hold, in a harness (quickdraws on its gear loops), climbing shoes, a helmet with a headlamp and a
    chalk bag, all made from its own body (`peak/gear.js`, as the ski wear is).
  - **BASE jumping** (`peak/freefall.js`, `peak/canopy.js`, pure and tested): the haul line (or a climb) takes you to
    the summit; walk out onto the prow (9 m past the face) and E jumps (Shift: running). Freefall with real drag and
    lift: belly to earth ~55 m/s, tracking (W) ~30 m/s across, a wingsuit (the sheet) glides 2:1; S spreads you flat,
    A / D turn. Track away: the face steps out below you at every ledge. Space pulls when you choose: the pilot chute,
    the bridle and the canopy's inflation take ~2 s and up to 100 m from terminal (the HUD's line), and it opens a
    little off heading (more if you weren't flat and still). Too low, into the wall, or a canopy that strikes the rock is
    a crash. The canopy (a 9-cell ram-air wing, 21 m²) flies 11 m/s and sinks 4.6; the toggles turn it (a hard turn
    dives), the brakes slow it, held deep too long it stalls; flare about 2 m off the ground to land standing. The
    landing zone (its target rings and windsock) is on the field 260 m below the face's foot. Gear: a container and
    pilot chute on your back, a helmet, a wingsuit's wings when you wear one.
  - **The board** (`game/meta/peak.mjs`): the lowest safe pull for each Send ID (your height over the field when you
    threw the pilot chute), read by the server from your kept moves and their codes (80–85): off your feet on the prow,
    a pull no lower than an opening from that speed needs, then on your feet on the ground having come down gently.
  - **Re-entry** (`peak/reentry.js`): a fall from space (begun more than 250 m over the ground) isn't held to the float:
    you drop to 72 m/s (the server lets 80) in a ball of fire, a plasma sheath stretched back along your fall (white-hot
    at the bow, through yellow and orange to red), a glow at the bow shock, heat shimmer, a trail of fire cooling to
    smoke, an orange light, a roar; it all scales with your speed and height and fades as you slow. Near the ground the
    flame's brake takes you down to the float exactly as before (player.js `hooks.fall`); the moon's low gravity and
    every landing rule are untouched. Everyone near sees anyone streaking down so.
- **Places.** Walk to a building's glowing door and press E (or tap Enter). The place's
  page opens as an overlay over the dimmed world, on its **simple card** (`js/engine/front.js`): the
  name, one short line of what you do there, what that takes, one big button, the cost, what can't be
  undone and that the coins are practice money. When you can't do it yet, the one button is what to do
  first and goes there. **More** opens the whole page (Play's sections, Workbench, Codex); closing it
  puts you back at the door. The words are `js/engine/place-purpose.js`'s
  (`meta/test/simple-front.test.mjs` keeps them short and plain).
  - The story's **Go ▶** shows a beacon and a path to the place, and offers a warp.
  - A **Warp** menu lists every place, so nothing ever needs 3D skill.
- **NPCs.** They wander near their posts with name tags. Walking up and pressing E opens a
  JRPG dialogue box: portrait sprite, typewriter text streamed from the server, and a
  text field.
  - NPCs also bark short lines to passers-by, as speech bubbles over their heads. NPCs never
    write in the chat: the chat log is the players' own (plus the system lines about your own
    messages, such as a refusal or a moderator's mute).
- **Fun on the way.**
  - **Send Blocks:** the 26 floating cubes (`public/meta/world-items.json`), low enough that any jump reaches one
    from under it. The first bop each day gives shards. **Every** bop pops out one of ten little characters at random:
    it lands, runs circles round its block and keeps away from you for 3 seconds (only **nitro** catches it then),
    after which it's out of breath and a touch will do. It never leaves ground proved safe: no water, edge or wall
    (`fun/cube-run.js`). One item of yours is out at a time; a block rests 6 s once its item is caught or gone.
    - **Its power is yours for 5 minutes** (`fun/cube-powers.js`): Moon Hops, Pocket Size, Big Energy, Bubble Float,
      Bloom Steps, Disco Fever, Boing Heels, Tiny Parade, Party Cloud, Rocket Hiccups. A pill by the shards shows it and
      its clock; a new catch replaces it with a fresh five minutes; it outlives a reload; its pill can end it.
    - **It is only fun:** no XP, no Send Power, nothing owned. It rests (the clock doesn't) while you ride, play a
      match, climb, swim or fight, so it's never in anything scored, and it only changes a jump and a fall, inside the
      server's speed limits. Size is only how you're drawn: your body in the world stays its own.
    - Everyone near sees your item run and your power (`t: "quirk"`, `cube.<region>.<n>`: `meta/quirks.mjs`). A guest's
      stay on their own screen.
  - **Shards and stars:** shards are scattered for exploring; stars come from challenges.
  - **Glitchlings:** they live in tall neon grass (`fun/grass.js`), which moves like the meadow's:
    the breeze sways it, the gusts lay it over as they pass, and it parts round anyone wading through
    (you, the others, NPCs and creatures near you, a landing, a rocket's downdraft) and springs back,
    each tuft bending on one arc from its root (the plants' wind and push field below; Send Town's and
    Forge Peak's patches feel feet too). An encounter starts a 3-move,
    turn-based mini battle with the type triangle (Pump > Hodl > Dump > Pump), then a
    throw of a Capture Cube, and the Glitchdex records the catch.
  - **Save crystals:** they autosave and spark.
  - **Retro mode:** the Konami code (↑↑↓↓←→←→BA: the keys, a gamepad's D-pad then B and A, or swipes
    and two taps) turns on CRT scanlines and pixelation until you enter it again.
  - **Photo mode.**
- **Quirks** (`public/js/meta/fun/quirks.js` and its `quirk-*.js`): random, quirky toys round the
  islands that anyone can poke with E (or Act). 17 kinds, one of each on the main islands (the owner's call,
  2026-12-04: the Quirk Hunt, below), Quackers hopping between one spot on each island:
  - **Boing Shroom:** land on its cap (or press E) and it springs you about 8 m up; 1 in 7 (and every
    ground-pound) is a super-boing with a flip and confetti.
  - **HODL Button:** everyone within 22 m cheers (you, the players, the NPCs) with a chant.
  - **Hat-o-Matic:** a random silly hat (10 of them, from a traffic cone to a tiny saucer) for a minute.
  - **Pebble the Talking Rock:** a one-liner (30 of them); its googly eyes follow you.
  - **Disco Floor:** tiles light and sing under anyone walking on them; E drops a four-bar beat.
  - **Glitch-a-Mole:** a 20 s round of bonking Glitchling heads (E by one, or land on it; gold
    ones count 3). Your best is kept.
  - **Confetti Cannon:** fires the way you face; 1 in 8 shots is a rubber duck.
  - **Wishing Well:** a coin, a splash and a fortune (25 of them, none about prices).
  - **Neon Zipline:** two towers 22–52 m apart; E at either rides the cable to the other. The cable
    runs clear of every tree crown, palm and crystal at the rider's height (below).
  - **Mega Beach Ball:** run into it to dribble, E kicks it hard; hold E to pick it up over your head
    (hold E again to put it down), and a tap of E then throws it; the prompt says both. It rolls, bounces off walls and floats on the sea (on the
    sea's rest level, so every screen agrees; only how it's drawn rides the waves), and comes home
    after 150 s at rest away from home. It's in the same
    place on every screen in your instance: every kick (and a bounce on top) goes to the server,
    which stamps it with its time and keeps it, and every screen rolls the ball from that kick by
    the same fixed 1/90 s steps (whatever its frame rate, catching up after a pause), so it stops
    on the same spot everywhere. The kicker's screen then says where it stopped, and that is the
    instance's last word on the ball: a screen that arrives later asks for it and rolls the ball on
    from it. Two kicks at once: the server's order wins, on every screen. A dribble is sent at most
    twice a second (the latest touch); a guest's kicks stay on the guest's own screen.
  - **The Big Gong:** a shockwave and a camera shake; 1 in 10 it quacks instead.
  - **Selfie Spot:** puts you on the footprints, frames you through its neon frame, counts down
    3-2-1, flashes and opens photo mode.
  - **Biscuit the Napping Cat:** pet her quietly; run, nitro, pound or fly low near her and she
    bolts to another nap spot.
  - **DO NOT PRESS:** each press escalates: a buzzer, a bigger button, a rain of rubber ducks, 15 s
    of moon gravity, shrinking you for 20 s, a fake self-destruct, then OUT OF ORDER for 2 minutes.
  - **Quackers:** a rocket-pack rubber duck at one of 15 hiding spots (the same one for everyone,
    changing every 3 minutes). Honk him and he teleports elsewhere; five honks earn the **Duck Hat**,
    worn from the Quirk Hunt card.
  - **Wobble Portal:** walk through (or press E) to land beside a random quirk, usually on another
    island (a warp: a `region` message goes first).
  - **Grumpy Cloud:** poke it and it follows you for 18 s raining and thundering; 1 in 6 is only
    pretending and rains confetti.
  - **Placement** (`quirk-place.js`): seeded (`SEED`), from things every player shares (the layout,
    the Send Blocks and shards, every spot a save crystal may take, the launch pads, the NPCs' posts,
    the scenery), never from colliders, so every screen agrees. Each kind on each island has its own
    seeded stream. Quirks keep off roads, doorways and the largest possible landmark footprints;
    bushes under them are cleared, the Disco Floor stands on a low stage, and the Glitchling grass
    is planted clear of them.
    - **NPCs:** `npcPosts` works out each land NPC's post as `social/npcs.js` does (the same search
      round its home place, from the layout alone), and every quirk stands clear of the ground the NPC
      strolls (4 m round its post, plus its body). npcs.js reads a doorstep off the model on screen, so
      both readings of it are kept clear. A test holds the two files to the same numbers.
    - **Ziplines:** the tall scenery's shapes (`CROWNS`: slabs of height and radius for each tree species
      of `trees.js`, measured from its own geometry in 1 m bands with room for the sway (a test holds them to
      the models), and for the palms, crystals, cacti and lamps, wide enough for the factory models), scaled
      as each stands; a cable keeps a rider's width clear of every slab at the height the rider hangs.
    - **More than one pass:** the full rules first; what didn't fit tries again by looser ones (`FILL`, then
      `FILL_FLAT` for floors you walk over). `metaQuirks.why()` counts what turned spots down.
  - **What's shared:** a press other players should see goes out as `quirk` (§6): shroom boings,
    the HODL cheer, hats, Pebble's line, the disco's beat, cannon shots, ball kicks (kept: above), the
    gong, DO NOT PRESS's steps, Quackers' hop and the cloud's target. Each client checks a message against its own
    copy of the quirk before playing it. The rest (the mole round, the well, the cat, the selfie,
    the zipline ride, which others see as your movement, and the portal's warp) are your own.
  - **The Quirk Hunt** (`quirk-hunt.js`, server `meta/quirks.mjs` `createQuirkHunt`): each quirk stands at its own
    fixed spot (`HUNT`, the same for the server), picked by `quirk-place.js`'s rules and checked clear of the
    buildings, their door-side toys, the paths, the shore, the NPCs' strolls, the crystals' spots, the launch pads,
    the present hunt's spots and the map finds (`meta/test/quirk-hunt.test.mjs`) and of the scenery on screen
    (`metaQuirks.hunt.clash`). Using one the first time is a find: +25 game XP toward your level (+150 more and the
    🏅 Quirk Hunter badge for all 17), never Send Power. A guest's finds are the browser's; a Send ID's are the
    server's `quirk_finds` (`POST /api/rh/meta/quirkhunt {kind}`: only where the world socket last saw you within
    16 m of it, more for the cat and the ball). A toast says each find ("7 of 17"); found ones get their icon on
    the minimap.
  - **Rewards:** the well (+3), petting the cat (+2) and a Glitch-a-Mole round of 8 or more (+5) pay once a UTC
    day. No Send Power and nothing on-chain; the record (`P.quirks`: the hunt's finds, the mole best, honks, the
    Duck Hat) is in the game save.
  - **Cooldowns:** every press has one (the HODL Button 8 s, the Hat-o-Matic 20 s per player, the
    cannon 4 s, the gong 2.5 s, the well 6 s…), and the server limits `quirk` messages.
  - **Finding them:** Menu → 🎪 **Quirk Hunt** is the hunt's card: "n of 17 found", every quirk found or
    still hiding, a hint for each one still hiding (its island and a riddle, never the spot), a **Go** to each
    one you've found, and the badge. Menu search finds it too ("hunt", "scavenger").
  - **Cost:** only quirks within 95 m (72 on medium, 52 on low) draw or think (a rolling ball
    keeps rolling out of sight); the confetti, rings and ducklings come from fixed pools.
  - **At the door** (`fun/front-*.js`): every building has 2–3 toys beside its door, themed to it: a
    Door Bell, a Bench (sit), a Vending Kiosk (a goofy item), a Noticeboard (that place's task of the
    day, and Go in), a Busker (tip with E or dance an emote at them), a Pup (pat), an Arcade Cabinet
    (the Send It Meter: five goes at the green zone, your best kept) and a Strength Striker. Placed
    first, from fixed spots round each doorway (`FRONT_SPOTS`, clear of the door's prompt, the paths
    and the buildings), as quirks of those kinds; their still parts are merged per island (a few draw
    calls), their moving ones draw within 60% of a quirk's distance. No XP, no Send Power.
  - **Buildings** wear an entrance (`entrance` part: doormat, planters, two lamps with string lights,
    a sign); their lit windows, lamps and neon burn brighter at night (`neon.js` `nightLit`).
  - **Building exteriors** (2026-12): window sills and heads, water tables, cornice steps and string courses, baked
    ambient occlusion, and a real doorway whose leaves the baked landmark's `door.set(k)` slides (`bake.js`
    `bakeInPlace(…).door`: 0 shut … 1 open; the rooms behind them are the Crystal Palace's). Each window shows a lit room behind its glass (interior mapping in
    `neon.js` `fxify`: each room's size, colours, picture and lamp from its pane). Each category has an idle part on its
    roof's high point: a flag (vote, social, id, battle), a spinning neon crystal (craft, mint,
    vault, lock), an orb in a turning ring (oracle, time), a bobbing sign (swap, market, launch), a pulsing neon star
    (games). The shader moves them on one clock (`FX_TIME`, still while the player asked for less motion): no mixer,
    and not one draw call more (`meta/test/exteriors.test.mjs`).
- **Plants and the wind** (`js/meta/flora.js`, `grass.js`, `wind.js`, `trees.js`; props.js hands each island over).
  - **Grass:** a lawn of curved blades on the Kingdom and the Valley (4 clumps a square metre, 7 blades
    each near you) and sparse, rosy dry tufts on the Frontier. It grows right up to the roads, the
    landmarks' tiles and the tree trunks, never through anything solid (the colliders). What's set down
    after it grew is mown from under, grass and flowers: the quirks' ground (`metaQuirks.plan.ground`)
    and the launch pads (4.1 m), as soon as each is up; `meta.flora.mow([{ x, z, r }])` for anything else.
  - **Flowers:** five species built from real parts: daisies (two rings of rays round a gold disc of
    seeds), tulips (a cup of six petals with stamens inside), lilies (six recurved petals, long stamens
    whose anthers glow), poppies (five notched petals, a dark blotch, a ring of gold stamens round the
    seed cap) and poms (a ball of star florets on a tall stem). Leaves along the stems; the heads tip to
    look out, not just up. They grow in drifts of one species and one colour from a synthwave-toy
    palette, each with its own size, lean and a touch of hue; lilies and poppies on the Frontier too.
  - **The breeze:** a calm sway that never stops, down the prevailing wind (from the west, wandering
    ±60° hour to hour).
  - **Gusts:** one starts every 8–40 s, drawn from the UTC clock (the 24 s slot it falls in), so
    everyone sees the same gust at the same moment, as near as their clocks. Each heads within ±31° of
    the prevailing wind and sweeps across all the islands as a front at 10–15 m/s: the grass ahead
    stirs, then lies over in rolling bands (a paler, silvery sheen on the bent blades) for a tail of
    18–34 m behind the front, weakening by a third on its way across, and fades. At most four are
    in flight. Flowers bend about 60% as far as the grass and nod in the strong ones.
  - **It parts round anyone walking through:** a push field (64 m round you, on the GPU) takes you and
    the nearest 7 players, NPCs and creatures within 30 m. Walking parts the grass within about 1.3 m
    of your feet, running 1.7 m with a bow wave ahead, nitro 2 m; a rocket flying under 9 m flattens a
    downdraft out to 4.8 m; a landing (anyone's) sends a ring of flattening out to 1.4–3.8 m (a ground
    pound 1.6 m further). The grass gets out of the way fast and springs back over about a second and
    a half, whipping a little past upright.
  - **Light:** they're lit like everything else (the day/night sky's sun and moon); anthers, seed
    discs and grass tips glow brighter as night falls.
  - **Trees and bushes** (`trees.js`): nine species built from bark and leaf cards, a few per region so no
    stand looks stamped out. The Kingdom has oaks (a full round crown of lobes), birches (white bark with dark
    marks, a slim crown of small leaves) and pines (whorls of drooping needle sprays); the Valley apples (a low
    round crown hung with red fruit), maples (broad and tall, their falling leaves gold) and cherries (pink
    blossom); both have leafy shrubs and flowering azaleas, and big dense **hiding bushes** (a quarter of their bushes,
    and the Sendlings island's: `trees.js` `hideout`, over two metres tall round a solid leafy core). Walk into one and
    you're hidden: the leaves close round you, your name goes from everyone else's view (entities.js), and the bush
    goes see-through for you alone so you still see yourself in it ("🌿 Hidden in the bush", and "👀 Out of the bush"
    when you step out; jump and your head's out). Send Town has clipped boxwood balls. Each tree has its own
    tint and lean. A crown is lobes of alpha-cut leaf clusters from a leaf atlas drawn in the browser, their
    normals bent out from the lobe so it shades as one soft volume (darker inside and underneath); light comes
    through the leaves when you look toward the sun, and blossom and fruit glow a little at night. Bark is drawn
    in the shader (ridged and cracked, a birch's white, a cherry's ringed lenticels) with a little bump. They stand
    exactly where the old lollipop trees stood (the same draws), so the colliders and the quirks' plan don't move.
    - **They sway** with the same breeze and gusts as the grass (the shared wind uniforms), bending at the top
      and rocking at their own pace (bushes faster), the leaves fluttering, more in a gust; the bushes lean away
      from feet in the grass's push field too. The Frontier's neon palms sway with it as well.
    - **They feel you:** walking into a bush or a trunk, landing on a crown or flying through one (you, or any
      of the players, NPCs and creatures near you) shakes it: a shake that dies away in about two seconds, a
      rustle, and a few leaves (or petals) that flutter and tumble down and lie on the ground before they go.
      Pushing on through shakes it again every half second.
    - **Cost:** one instanced draw per species per 48 m cell, with two levels of detail (near: 190–710
      triangles a plant, every card and limb; far: 30–150), the far one past about 64 m (44 on medium, 26 on low),
      nothing past the props' reach; a matte (Lambert) finish, so a crown many leaves deep stays cheap; the falling
      leaves are one more draw (96 at most, animated on the GPU).
  - **Reduced motion:** no breeze and no gusts; the grass still parts round feet, without the wobble; the trees
    stand still and drop no leaves.
  - **Cost:** three draw calls of grass (7, 4 and 3 blades a clump, near to far) and up to eleven of flowers, refilled
    only when the view changes (about 0.2 ms a frame); a desktop meadow is 100–130k triangles, a phone's 28–32k.
- **The sky and space** (`public/meta/sky.json`, shared with the server; `js/meta/skyworld.js`).
  - **Your own day.** The sun rises and sets on the player's own clock: a full 24 h day, never
    sped up. Its place comes from the device's date and time and a place guessed from its time
    zone (the zone's main city, else its UTC offset), never asked for and never sent anywhere; the
    Almanac's solar position gives sunrise and sunset to a minute or two of a weather app's, through
    the seasons. Every player sees their own local time.
  - **The world's compass:** west is where the old synthwave sun sat (24° west of −z, between the
    ID Office and the Power Tower from Town Center), so the sun sets there at the equinox.
  - **How it looks:** a deep synthwave night with stars that turn with the sky and moonlight; dawn
    and dusk with the big striped synthwave sun on the horizon; a bright lilac-blue day. The
    hemisphere, the key light and its shadows (the sun by day, moonlight by night), the fill, the
    magenta back rim, the fog, the exposure and the bloom all follow it.
  - **The ranges:** three layers of mountains round the world: foothills, the main range and hazy
    giants. They have ridged crests, eroded flanks, snow caps with pink alpenglow, strata and the
    air's haze by distance. A low pass in the west keeps the sunset in view, and the ranges stay
    under the airspace. Lower quality tiers draw them with fewer columns.
  - **Space:** the sky thins to black with a glowing limb as you rise (black by about 900 m),
    and the fog all but goes.
    - Above y 250 (over the mountains: 250 m over them) you're in **space**, a region of the world of its own (`space`), whatever is
      below; flyers see each other up there, and everyone down in the world too (§6).
    - The **Send Moon** (radius 140 m) goes round the world once a day, level, 1.15 km out, keeping
      opposite the sun as seen from US Eastern time (`moon.orbit`), and like the real one it keeps
      one face to the world. Its place comes from the server's clock, so everyone sees it, and
      everyone on it, in the same place, and it carries you along. Its shell is solid. You can land
      on its top (the steep sides aren't ground), where the gravity is low (0.35×), and it is lit
      by the real sun, with neon crater rims (dimmer on the dark side).
    - **The Holo Moon:** the moon is hollow, and inside is a club. Its one small door (10 m wide)
      is on the dark side, facing out to space, at the end of a short neon tunnel with a porch to
      land on. Inside: a dome that is all one light show, an LED dance floor that lights up under
      every dancer, lasers and light washes, the Crescent (two arcs of LEDs) round a hologram
      Sendling DJ, a hologram crowd, and confetti on the drop. The set (126 BPM house of our
      own, `moonshow.js`, `holomoon-sound.js`) runs on the server's clock, so everyone in the club
      hears the same beat and sees the same drop. Stand still on the dance floor and you dance on
      the beat; every screen draws everyone standing there dancing. Moon gravity inside.
      **Calm lights** (the 💡 pill, on by default under reduced motion) takes out the strobe and
      every flash; party lights never flash more than three times a second. Reduced motion stills
      it; phones get fewer lasers and holograms. **Zero-G** (the 🪐 pill beside it) takes the weight
      away: a jump floats you up and you coast to a hover, jump held rises and ⤓ (C) sinks at 5 m/s,
      a pound dives you back down, and hovering over the dance floor you dance on the beat in the
      air (every screen sees you float, and dance).
      **Getting there:** fly up (a launch pad blasts you into space) and round to the door, or warp
      in: the Menu's Places has ⤳ Warp to the Holo Moon (and search finds it), which lands you at
      the back of the dance floor. It is the one warp into space: the server lets it land only in
      the club, wherever the moon has got to. A friend partying there can be warped to too. Reload
      in the club and you are back where you stood in it (saved in the moon's own frame, since the
      moon has gone on round); a spot saved anywhere else on the moon's path starts you at the pad.
    - **Flags on the moon:** standing on the moon's top (not flying, not in the club), the 🚩 pill
      plants your flag where you stand: your public name (@handle, or Send ID #n), your Send ID and
      the day you first came to the moon. The server keeps it (`game/meta/moonflags.mjs`, SQLite)
      where it last saw you, so it stays for everyone; one flag per Send ID, and planting again moves
      it. A first visit is any move the server keeps within 4 m of the moon's shell or in the club
      (counted from 8 Dec 2026, when flags came; a plant with none counts as one). Flags stand 2.5 m
      apart. Guests see the flags and are told to sign up free to plant one. No air up there: a
      flag's cloth hangs from a top rod, never flaps on its own, and when anyone brushes it the pole
      springs over and back and the cloth keeps the push, settling slowly (still under reduced
      motion). All of them are three instanced draw calls; the nearest 95 carry their words.
    - Flying high, the camera levels out (unless you just aimed it) so the sky ahead shows.
  - **Stars of space:** 30 stars in six constellations float between 380 and 1,200 m. Fly
    into one to take it, once ever (+5 XP). It goes into your stars as `sky:<id>`. The server
    takes it only when the world socket last saw you within 24 m of it. A guest's stay in the
    browser, and don't carry over to a Send ID: the server never watched a guest fly to them.
  - **Debug:** `?hour=6.5` pins the local hour (`?date=YYYY-MM-DD`, `?daySpeed=600`,
    `?lat=…&lon=…`). In the console, `meta.daynight.setClock({ hour, date, speed, lat, lon })`, and
    `setClock(null)` for the real clock again.
- **The sky race.** One ring hangs in the sky at a time, the same for everyone in the world.
  - **Winning:** the first Send ID through it gets +10 XP (added to their own XP) and one more on
    the board. A new ring appears at once somewhere else, and everyone races for that.
  - **Where rings appear:** they're drawn from four zones: over the islands (40–100 m, clear of the tallest landmarks), the high
    sky (130–260 m), space (300–950 m) and round the moon. Each is at least 150 m from the last
    and, as far as the draw allows, far from every player. A ring nobody takes in 4 minutes moves on.
  - **The server decides everything** (`game/meta/rings.mjs`):
    - It spawns the ring.
    - It checks each move it already validated: the segment from the last kept position to this
      one must carry the body's centre (feet + 0.9 m) through the ring's disc (radius 6 m + 0.5).
    - It gives the ring to the first such Send ID, and sends the next ring to every socket.
  - **What never counts:** a guest (they see rings but the world ignores their moves); a clamped
    move, beyond where the clamp kept it; and a teleport. A hello or warp landing *in the air*
    within 250 m of a ring that's already up sits that ring out. Landing on the ground, as every
    warp, door and reload does, and climbing from there is fair. A warp beside a player who's in the
    air ("⤳ Go to") lands you on the ground below them (under 3 m: a roof only when no ground is near),
    in the sea under them, or with no sea on the nearest island, never in mid-air
    (`public/js/meta/social/landing.js`), and the chat says where you landed.
  - **The HUD:** within 150 m of the ring, a 🛸 marker round it on screen (or an arrow at the screen's
    edge) with the distance, and a news line when it's taken; always a gold dot on the minimap and a beam.
  - **The board:** the Menu's 🛸 **Sky race** (two clicks) shows today's (UTC) and the all-time
    top 25, your own count and place, your stars of space and today's sunrise and sunset.
- **Launch pads** (three: Send Town, Send Valley, the Kingdom; `sky.json` `pads`).
  - **The countdown:** step onto one and it counts down **3… 2… 1… Send It!** with beeps, a
    growing rumble and smoke from its vents. Stepping off or jumping before zero stops it.
  - **The launch:** at zero it blasts you straight up, up to 115 m/s, with a camera kick and shake
    and a hot trail. It eases off near y 720 (space, above the moon), then the flight is yours.
  - **Others** see you go up, and the pad roars (`launch`).
  - **The server** lets the fast climb through only for a launch it saw begin
    (`game/meta/pads.mjs`). The Send ID's kept moves must show it standing on the pad for the
    countdown (less 0.4 s for the network). Then it may climb at up to 130 m/s for 15 s, up the
    pad's column (its radius + 6 m), to the top + 30 m. Nothing the client says turns it on.
  - **Finding them:** a lime dot on the minimap, a tag over each pad, and a word the first time
    you come near one.
- **Clouds** (`js/meta/clouds.js`, `cloudsky.js`; `sky.json` `clouds`; the server's rule `game/meta/clouds.mjs`).
  - **How they look:** 48 fluffy cumulus in three layers (their flat bases at 52–80 m, 112–145 m and 168–195 m): heaps
    of soft puffs with towers on top, each puff a lumpy cauliflower sprite lit by a normal that blends its own bumps
    with the cloud's roundness (the side away from the sun is in the cloud's shadow). They're lit by your own sun:
    white by day with a silver lining toward the sun, gold and rose undersides at dawn and dusk (high ones catch the
    sun after it has set), dim lilac under the moon with the islands' neon on their bellies at night; far ones fade
    into the haze. They breathe a little.
  - **They keep out of the way:** puffs thin away near the camera (inside a cloud you see out of it), part round the
    race's ring and the star of space you're nearest, step aside when they would hide you from the camera, and part
    14 m round every launch pad's column (its flight path stays clear). They're all under the edge of space and far
    from the moon. Nothing of them is in the HUD.
  - **The same sky for everyone:** their shapes come from `clouds.seed` and their places from the UTC clock. Each
    layer drifts as one (2.6, 3.6 and 4.8 m/s, each on its own heading) round a box over the world, and a cloud fades
    out over 140 m at the box's edge and back in at the other. A device whose clock is more than 1.2 s off the
    server's (its `Date` header) sets the clouds by the server's.
  - **Bouncing:** fall onto a cloud's top (not flying) and it throws you back up: 85% of the speed it takes to climb
    back as high as you fell, 5 m/s more with jump held at the touchdown, 8 more after a ground-pound; at least 7, at
    most 44 m/s (37 m up), and never up through the edge of space. Left alone the bounces settle to little hops in
    about ten; there's a double jump at the top of each; steer off the edge and you float down as from any long fall.
    The cloud dents under you and wobbles back, mist puffs out round your feet and a soft boing plays (the first time,
    a word on holding jump); others' bounces dent it too. Flying, you pass through (a hush and a swirl of mist); from
    below, you pass up through.
  - **The server** (`game/meta/clouds.mjs`) knows where every cloud is at any moment (the same maths): a kept move
    that rises from right above a cloud starts a bounce, which may climb at up to 70 m/s for 2.5 s, no higher than
    that cloud's top + 43 m. "Right above" is its footprint grown by 4 s of drift and 2 m, from its base to 6 m over
    its top, never a pad's column, never a cloud that has faded out. A bounce's moves may each rise as far as one at
    the client's pace (1/15 s) would, so packets that arrive together aren't clamped.
  - **Cost:** every puff (about 1,500 in all, 100–350 of them in view) is one draw call, sorted back to front each
    frame (about 0.2 ms of script); medium draws 78% of them, low 48% (a little bigger) and only the clouds within 1.1 km.
- **Weather** (`js/meta/weather/`: `kinds.js` the kinds and maths, `index.js` the driver, `look.js` rain, snow, bolts and
  rainbows, `quirks.js` the bounce quirks; the server's lookup `game/meta/weather.mjs`).
  - **Your own weather:** the real weather where you play, on the same clouds and sky, drawn only on your screen (other
    players see theirs). Ten kinds: clear, partly cloudy, overcast, drizzle, rain, thunderstorm, snow, fog, windy, and
    hot and sunny; after rain, a sunny sky has a rainbow opposite the sun for 45 minutes.
  - **Where it comes from (private):** the game server, never the browser, looks it up from MET Norway's keyless
    Locationforecast for a ~22 km cell (`cellOf`): this device's spot only if you tick "Use this device's location"
    (rounded on the page, sent in the body), else Cloudflare's own coarse visitor location (the IP is never looked up
    here), else your time zone's main city; else nothing. One lookup per cell per 12 minutes, kept in memory only. It
    fails over to the game's own cycle (`cycleAt`: a new kind every 40 min of UTC, the same for everyone), and so does
    Settings → Weather "Weather from where I play" off. `meta.weather.force("storm")` (or "rainbow") shows one for checks.
  - **How it looks:** a drifting grey cloud sheet over the sky dome (partly cloudy patches to a full storm-dark deck) that
    hides the sun and stars; the bouncy clouds greyer and darker underneath and a little puffier; rain streaks and
    snowflakes in a 44 m box round the camera (one draw each, falling in the vertex shader; 650 points on Low/phones,
    2,600 on High), slanted by the wind; thicker, greyer fog; lightning bolts from the clouds with a flash on the sky
    and clouds and thunder delayed by the distance; the breeze and gusts on the grass, flowers and trees ×0.4–2.5; the
    sea's small ripples ×0.6–1.9; rain and wind sounds round you. Over the clouds (150–300 m up) it stops falling, and
    the sheet thins out by 650 m. Looks ease from one weather to the next over about half a minute.
  - **Bounce quirks** (`QUIRK`): the bounce is the one above, then your weather adds its own: storm ⚡ a zap that throws
    you higher (sparks, a small bolt); rain 💦 a splashy double bounce and a small rainbow over the cloud; drizzle 🌦️ a
    sprinkle and a gentle second hop; snow ❄️ a puff of snow and a slow floaty fall (≤ 7 m/s); fog 🌫️ see-through for
    2.4 s; windy 🌬️ a sideways gust with the wind; clear ☀️ a sunbeam boost up and ahead with a warm glow trail; hot 🔆
    a warm thermal that holds you at the top; partly cloudy ⛅ cloudlets trailing you up; overcast ☁️ a deep grey pillow
    that gives back the whole fall; after rain 🌈 a rainbow trail. A boost never takes you past the cloud's own highest
    bounce (the server's rule above), nothing pushes you down, and a gust or sunbeam never points outward past 480 m
    from the world's centre. In a match, on a ride, flying, or within 220 m of the sky race's ring they only look and
    sound; lands, Send Sports, Send Golf and race pages have no weather.
- **Seasons in the HUD.** A season pill shows the season number, its week and days left.
  - The **Season Pass** sheet holds a 13-week track, your season XP, each week's items
    (locked, a countdown, claimable or owned), challenges and the leaderboard.
  - An equip screen with a 3D turntable of your Sendling sits beside it.
- **AirDrop Parties** (module `party`, `contracts/party/PARTY.md`; `public/js/meta/party/`).
  - **🎉 Start AirDrop Party:** the 🎉 pill in the HUD's right column (or Menu → AirDrop Party)
    opens the sheet; its button opens the form (how much SEND, how many drops, the most one player
    catches, how long, when, and a community you founded). SEND moves from your wallet into the
    ledger if needed, then `partyStart` puts it in the party: each move signed by your own account.
    Starting costs 1% on top (`partyStartFee`), shown first, to the treasury, not refunded.
  - **The drops:** gold Sendy-style coins with big glossy eyes under lime, white and cyan
    parachutes. The server lets them fall one by one over the party's time, 42 m up at 1.5 m/s,
    over spots where players recently walked (else Town Center); landed ones glow and
    rest until the 15-minute grace after the end. Everyone sees them, guests too; an arrow at
    the screen's edge points to the nearest.
  - **Catching:** walk over one, as you walk over a crystal shard (or fly into one in the air, or stand
    where it lands): it's yours, and the server credits it on-chain to your Send ID's **AirDrop wallet**.
    It zips up and away, the amount floats up where it was and a 🪂 flies into the 🎉 pill. Never a guest, the
    host, or past the host's per-player cap; walking over one you can't catch says why.
  - **The AirDrop wallet:** what you caught (and what is on its way), its worth at the SEND/WETH
    pool's time-averaged price and in dollars at the floor's own $2,700 per ETH, the $10 floor
    (0.0037 WETH, on-chain), and **Redeem** (`partyRedeem`, then `ledgerWithdrawSend` to your wallet).
- **Multiplayer.** Everyone in Sendy Universe is there for everyone else, whichever district, beach, mountain, stadium
  or height each of them is at (2027-01-02: before, each district was a list of its own, and people vanished at a
  border): two people on either side of one see and hear each other, a friend walks or flies through the whole world
  beside you, and the chat reaches everyone. The Menu's 👥 People lists them nearest first, each with where they are.
  NPCs and creatures are those of your region. With them come:
  - nameplates with the Send ID number;
  - chat bubbles and a chat log (the players' own: NPCs talk in bubbles and their dialogue box, never
    in the chat). T toggles it: a shown chat folds to a 💬 pill that counts what you missed, a hidden
    one comes back (on a touch screen the Hide button and the pill do the same; T is a letter while you
    type in a field), and the browser remembers. / or the 💬 Chat button opens the field. The history
    scrolls by wheel, finger or PageUp/PageDown, never
    takes a movement key or a drag to look, and stays put while you read old lines ("↓ Latest");
  - emotes;
  - smooth interpolation, about 100 ms behind.
- **Performance.**
  - **Frame rate:** 60 fps at 1280×800 on an M2; 30 fps or better on a phone.
  - **The auto lag handler** (`js/meta/perf.js`, shared with the realm's lands): on Auto, the
    picture starts at the device's own pixel ratio (to 3×; a touch screen two steps under it)
    and walks a ladder of cheaper looks: the render scale, then the shadows, the bloom, the grass
    and the draw distance, and in the Universe last of all the detail level. Frames that drop
    (half a second's average 12% over the target, or one in ten late) step it down within a
    second, two steps when far behind. A run of frames on time climbs one step (4 s; 8 s when the
    frame is nearly all work), and a climb that fails doubles that step's wait, up to 2 minutes.
    The target is the screen's own refresh, learned from the animation frames, or the cap.
  - **Settings → Graphics** also has an FPS cap (Unlimited, the default, or 30, 60, 90, 120,
    144) and Show FPS (a small counter, also beside "Online here" in the realm's lands). Both are
    kept per browser (`localStorage` `sendy.perf`).
  - **Rendering:** instancing for props and
    grass; shadows only near the camera; regions far away are hidden; assets load when
    you get near.
  - **Distant players:** past 30 m from the camera another player is a baked, low-poly stand-in of
    the same Sendling in their own colours, with their name plate, leaning, bobbing and burning its
    flame from their moves (no clips, no items). Every far player shares two draw calls; under 24 m
    they're the full Sendling again (the gap stops flicker at the edge). Up close nothing changes:
    the full model, clips, items and the carved mouth (`public/js/meta/lod.js`).
  - **The clouds and the trees** cost about what the old ones did (draw calls within ±30, triangles ±1%, 60 fps at
    1280×800 high, on the phone profile and on low; 0–0.6 ms of GPU each, measured 2026-11-03).
- **Accessibility.**
  - **Reduced motion:** no camera bob or shake, and instant warps.
  - **Keyboard:** everything is reachable by keyboard; text at the text floor.
  - **Fallback:** without WebGL2 the game opens the classic map.

**The mountains and the Sendy Ski Resort** (`public/js/meta/ski/`, `game/meta/ski.mjs`; 2026-11-25; the ring of six areas the same day)

- **The ring of mountains is the edge of the world, and it's all ground.** One ring of real mountains stands round
  the islands (`terrain.js`: two overlapping ranges on a floor that never lets the sea through, drawn by `mountains.js`),
  and past the rim, out of the sea of clouds, **the giants**: a far ring of peaks up to about 3 km that nobody reaches.
  Since 2026-11-28 they're **the biggest mountains in the world**: the whole ring grew three times out from the shore
  and up (`terrain.js` `GROW`; the ski areas with it, `resort.js`), so the runs are three times as long with the same
  grades, and the moon's orbit rose 320 m to clear them. This side of the edge it's one skiable **ski field** (`ski/resort.js` `FIELD`): sea
  to a crest joining every area's, spurs and valleys down it, snow all over; on skis, Space ×3 flies. Beside every
  ski area the field's lie of the land comes to the area's own face (`FIELD.meet`, its spurs and mountains standing on
  as before), so an area's sides run straight out onto the field: no wall, no trench at its foot (2026-11-28). The **edge of
  the world is the ridge tops** (`edge.js`): under 840 m nobody crosses it (client and `game/meta/world.mjs`); higher,
  flyers reach the rim (`RING`, 3,070 m) but are held at 840 m out there (the ranges inside the rim stay under
  `RING.cap`, 790 m). A rope with "Out of Bounds"
  signs marks it (`ski/boundary.js`). Past the rim a **sea of clouds** lies round the world; the moon now orbits inside
  the edge, its underside 100 m clear of the mountains under it, and the stars of space inside the rim (the tests hold
  it). On the mountains your height for space (its region, the sky going black) is your height over them: a summit's sky
  is a deep blue, not space (`meta.mountainAt`). Fly to any mountain this side of the edge and land on it. What you stand on is what's drawn, triangle for triangle (the meshes are
  coarser than the noise, so feet and the camera would otherwise end up inside rock): the ring's meshes, and each ski
  area's snow over them (finer patches over parks, cliffs and chutes; the ring sinks 45 m under it, so no rock shows
  through a trail). The meshes meet with no seam (2026-11-28): a patch's border takes the big grid's own heights
  (`sealPatch`: no slit where its finer rows meet the big grid's longer edges), the snow's outer edge lands on the
  field's mesh as drawn at your quality tier (`M.snowVertex`), and the field lies on the snow's ground near its edge,
  sinking only further in, so nothing opens between them to fall into. A steep face lifts you onto it, never into it, and the camera is lifted over a cliff behind you. On
  the mountains you are in a region of the world of their own, `ski` (`meta.netRegion`).
- **Six ski areas round the ring** (`ski/resort.js` `AREAS`), every grade somewhere: **Send Summit** (north-east of Send
  Town: the Lodge, the Send Cup, greens to The Drop; below), **Neon Bowl** (blues, blacks and a cliff band), **Glacier
  Glitch** (experts: the Ice Chutes, a double-black mogul wall, a black, a blue way down), **Comet Ridge** (the **Send
  X Park**, below, and Comet Tail, a blue), **Sunset Slopes** (greens and the little park, low in the pass where the sun goes
  down) and **Sendy's Shredlands** (below: mountain bikes on a summer mountain). Each has two
  chairlifts, a plaza by the sea with a **gear hut**, a **Sky Dock** and **two lodges** at the foot of
  the hill (`AREAS[].lodges`: A-frames below the lifts, each named after its lift). Walk into any of them (`ski/houses.js`):
  a furnished room, a fire in the lodges', E at the counter (or the doors) for the Lodge's card; Menu → ⛷️ Sendy Ski
  Mountains lists them all (Go ▶ to any area, trail top or lift top). Their footprints never meet. Off the trails, the
  whole ring is skiable powder. **On the minimap** (`ski/minimap.js`, 2026-11-29): the mountains' shaded relief, every
  trail in its grade's colour, the lifts (dashed), the edge (pink dashes) and a ▲ on every peak, each area's summit by
  name and the rest by height (labels where they fit, the nearest first); on a mountain the map's chip names it.
- **The Send X Park** (Comet Ridge, 2026-11-29), built the way the pros' contests are:
  - **Send X Big Air:** one XXL booter (`resort.js` `KICKERS.XXL`: a 7 m lip at the end of a long inrun) and a big
    air's landing hill, dug 22 m into the slope and 110 m long, so anything from a straight run to a tuck all the way
    lands on it: 2 to 4 s in the air, up to 14 m over the snow; a flat runout after.
  - **Send X Slopestyle:** a rail garden up top (`RAIL_PROFILES`: a down box, a flat rail, a kinked rail, a rainbow
    box, a big kinked rail down the middle, a flat box, a gap rail you hop onto), then three slopestyle booters
    (`KICKERS.SL`: built like the big air's, smaller) across the whole course.
  - **Send X Superpipe:** a halfpipe dug into the slope (`PIPE`: an 18 m flat bottom, 8 m transitions up to 80°, 6.6 m
    walls, lime coping along both lips). Its lip sends you straight up (vert): what would carry you out over the deck is
    gone (`ride.js` takeOff), and you come back down onto the wall.
  - **Rails and boxes ride like the real thing** (`ride.js` `RAIL`):
    - **The slide:** you lock on in the stance you come down in: along it a 50-50 (switch, backwards); across it a
      boardslide, or a lipslide when you came round the other way. A spin in the air before is the spin on (270 on).
    - **On it:** W or S presses the nose or the tail on a 50-50. Your balance tips away by itself (more on a rail than
      on a box's flat top); A/D lean back against it, and past the edge you fall off that side (a sketchy landing).
    - **Off it:** off the end, or Space pops you off; the spin you add is the spin off (to 270 out). Come off across it
      and let go, and you turn back square to land.
    - **The names:** "270 on Boardslide on the kinked rail to 270 out", "Nose press on the rainbow box". A spin with a
      flip in it is a cork ("Double Cork 1080").
    - **The server:** it names only what your kept moves show: a slide across the rail only if they faced across it,
      the rail's own kind and profile, a press no longer than the slide, the spin on out of the headings' turn.
- **Sendy's Shredlands** (the bike park, id `thunder-wall`; was the Thunder Bike Park): a summer mountain for mountain bikes (`AREAS` `summer`,
  `M.summerAt`): brown dirt trails through green grass and grey rock, pines with no snow on them, melting into the snow
  round its edges. No skis, powder or snowmobiles. You arrive on foot; the bike goes on anywhere on the hill.
  - **Send It Flow** (〰 a flow trail): swinging down the face in wide bends, each banked into a berm (`BERM`: the
    outside up, so you carry speed round it), rollers on the straights to pump.
  - **Huck Yeah Jumps** (⌒ a jump line): fourteen dirt jumps (`KICKERS.BT` tabletops, `KICKERS.BD` doubles over a
    pit), their flanks shaped wide.
  - **Gnar Gnar DH** (◆ downhill): steep, four drops and a rock garden all the way down (`ROCKS`).
  - **Send Mountain Bikes** (`bike/`): a rack of six on the plaza; E rides one.
    - **Your own bike** (`bike/own.js`): on foot anywhere on the hill (`M.bikeHillAt`: the start by the lifts, the
      trails, the lifts' tops) it goes on by itself, however you came; E off it, you walk till you leave the hill. A crash puts you back on.
    - **The ride** (`bike/physics.js`): a rider's pedalling (to where the cranks spin out; Shift sprints), the brakes,
      rolling on packed dirt, grass or rock, the air at speed, the bars at a crawl and a lean at speed (as hard as the
      tyres grip, harder on a berm), the suspension over the ground.
    - **In the air** and landing: "On every vehicle" above.
    - **Nitro** (W W, ⚡, RB): a small Send rocket behind the saddle, ~¾ g more for 3 s (to 30 m/s); the same gauge,
      flame and roar as the other vehicles'. No bike run is timed, so it's allowed everywhere.
    - **The bike** (`bike/model.js`): a full-suspension trail bike (29-inch spoked wheels with knobbly tyres and
      discs, a gold-stanchioned fork, a rear shock, a dropper post, wide bars, flat pedals): its wheels and cranks
      turn, its bars spin in a barspin and its frame whips round in a tailwhip.
    - **The lifts** (the Shred Lift, the Roost Chair): your bike hangs off the back of your chair (no skis on you) and
      you ride off the top on it.
    - **Others see you** on one (animation codes 40–49, 65 on nitro, `entities.js`), and a bike is solid to every other vehicle
      (`bump.js`).
- **Send Motocross bikes** (`moto/`): 450 motocrossers, only at the bike mountain (four by Sendy's Shredlands' bike
  rack; none in town or on the islands); E rides one on any ground (streets, bridges, dirt, slowly on snow), not up the
  lifts. W throttle, Shift pinned (0–100 km/h in ~3½ s, ~125 km/h, a wheelie from low down), S brakes, A/D lean, Space
  pops; the air as "On every vehicle" above. Nitro (W W, ⚡) fires the Send rocket on its
  tail (~1 g more, to 137 km/h). Codes 50–60.
- **Sendy's Quadlands** (`atv/`): the ATV trick park, on a level bench cut into the ski field in the gap between
  Comet Ridge and Sunset Slopes (bearing 216°, 1.3 km out; the pad is in `resort.js` `rangesAt`, so the snow, your feet
  and the server agree). 180 × 104 m of dirt: four lines (Send It Freestyle: the steel FMX ramp onto a dirt deck, the
  Big Send Table; Tabletop Alley: three tabletops and the Step-Up; Whoop-De-Doo: eleven whoops, rollers; Step Street:
  the Step-Down), two banked berms and the Quarterpipe at the far end (off its vert you go straight up, come round in
  the air and ride back down), an arch, line gates, floodlights. Menu → Sendy's Quadlands takes you there.
  - **You're on a quad there:** step (or ski) onto its dirt and your Send ATV is under you; ride out past its edge and
    it's put away. E steps off; a crash puts you back on a moment later.
  - **Send ATVs** (450 sport quads; `atv/physics.js`): four wheels on the ground, a solid rear axle (it pushes wide
    under power; pinned with Shift the back steps out in a power slide the rider holds, or from low down the front
    comes up), load moving between the axles, the rider hung off the inside; tarmac lifts the inside wheels, a steep
    sidehill rolls it. 0–100 km/h in ~5½ s, ~107 km/h. The air as "On every vehicle" above. Nitro (W W, ⚡)
    fires the rocket on its rack. Neon under it at night. Parked: four in the park and a row of four at the foot of
    the Shredlands (its plaza, by the bike rack); none on the main islands (2026-12-04). Codes 93–103. Solid to every vehicle (`bump.js`).
- **The Send brand** (`brand.js`): the mark, SEND and numbered race plates on motos (their rockets too), ATVs, bikes
  and snowmobiles.
- **The Sky Gondolas** (`resort.js` `GONDOLAS`, `SKY_PORT`; `ski/scene.js`): the **Send Town Sky Port** by
  Town Center (a pylon in a glass lift carrying a deck of six bays 24 m up, under a ringed canopy) sends a line to every
  area's Sky Dock: the **Send Express** (Send Summit), the **Neon Noodle** (Neon Bowl), the **Glitch Glider** (Glacier
  Glitch), the **Comet Cruiser** (Comet Ridge), **Sendy's Sunset Sky Ride** (Sunset Slopes) and the **Shred Rocket**
  (Sendy's Shredlands). Each is a pair of steel cables round a bullwheel at either end, glass cabins striped in the line's
  colour every 110 m, each line at its own speed so a ride takes under a minute (`gondolaRideTime`: 45 s for these
  lines, about 65 km/h out over the sea, picking up out of a station and easing into the next), its first tower
  just past the last island it crosses and tall enough that a cabin's floor clears every roof and tree under it, more
  towers where a span would sag too low (only on the sea or the mountains). E at the Sky Port (or Menu → 🚡 Gondolas →
  Ride ▶) puts you in a cabin of your own, sat on its bench facing the way it goes (your skis in the rack outside),
  and the view is from your seat (camera.js `seat`): out through its windows past the window frames and the bench
  across from you (drag to look round), the cabin leaning back as it picks up speed, forward as it slows into a
  station, rocking over each tower's sheaves with a clunk (still under reduced motion). A **⏭ Skip** button shows the
  seconds left (Space, or a tap, skips to the other end); E at a Sky Dock rides it back down. Others see you in your
  cabin (animation code 22).
- **Drawn light for phones:** each area's snow is a coarse mesh from afar and its fine one only near you (built a few
  milliseconds a frame as you come, at once on a warp, let go when you leave); its forest is the islands' own pines
  with snow on their boughs (`ski/forest.js`, `trees.js` `materials(snow)`) in 120 m cells: the detailed pine close by,
  its light build further out, one snowy cone each past that (one draw per area).
- **Powder** (`ski/powder.js`): off the groomed trails the snow is loose: it slows you and takes your skis a little way
  down (`ride.js` `powderAt`). Every skier leaves a track (two grooves) that's packed, faster snow, filling back in over
  ten minutes; carving, braking or ploughing through powder throws spray. **Snowfall** comes at random-looking times, the
  same on every screen (`resort.js` `snowfallAt` on the server's clock: a 25-minute slot in about two of five brings a
  fall of 3 to 7 minutes); it fills every track in and lays the powder deep again. Reduced motion: no flakes or spray.
- **Send Summit** is carved into the ring north-east of Send Town (`ski/resort.js`: its own frame, `a` across the
  face and `d` out from the shore). A plaza at y 6 holds the **Sendy Ski Lodge** (an A-frame of timber and glass under
  snow), the gondola, the two chairlifts' bases and the Send Cup's board. Above it the face rises to a 558 m crest (three times the first one's, over runs three times
  as long: about a kilometre, a minute or more top to bottom) whose
  height and steepness change across it, so each trail's grade is its difficulty: **greens** (about 17%), the **terrain
  park** (kickers S, M, L and XL, two rails and two boxes), **blues** (31–39%), the **Send Cup Slalom**, a **black**
  (52%), a **double black** with moguls (64%), **The Drop** (three cliff bands of 8, 11 and 6 m) and the **Glitch
  Chutes** (three slots between rock fins), with **Lodge Way** bringing the experts back. Each trail is a groomed
  corridor (flattened across, corduroy down the fall line), marked by a sign at its top and stakes down both edges in
  its colour (● green, ■ blue, ◆ black, ◆◆ double black and experts only, ▬ park, ⚑ race); a seeded forest fills the
  rest. Every trail is lit for night skiing (`ski/lamps.js`): floodlight poles every 46 m, taking turns side to side
  just past its edge. As night falls each trail's circuit switches on (some a little before others) and its lamps strike
  one after another from the top down, flickering and then warming up to full; each throws a warm pool across the
  trail (the snow's shader draws the nearest ones), a faint beam and a glare you can see from Send Town. They go out at
  dawn. The poles are posts: you can hit one. Two chairlifts: the **Summit Express** and the **Bunny Chair** (E by the loading carpet). A ride up takes 30 to 60 s by
  the lift's length (40–59 s round the ring); a **⏭ Skip to the top** button rides along with the seconds left (Space,
  or a tap on a phone, does the same; on a gondola it skips to the end). At the top you come off the chair as at a real lift: onto a level, groomed **unloading deck** beside the
  top terminal (`resort.js` `DECK`), gliding off the ramp at the chair's speed and angled away from the line, then you
  push off (W) to the run you want. Every lift is built like a detachable quad (`resort.js` `LIFT`, `ski/scene.js`): a steel haul rope round
  a bullwheel at each terminal, sagging a little between towers (a concrete footing, a tapered shaft, a crossarm with a
  sheave train under the rope each side; a tower stands taller wherever a rider's skis would come near the snow);
  terminals with a canopy in the lift's colour, the drive or tension house and an operator's hut; four-seat chairs (a
  grip, the hanger, a padded seat and back, armrests, a safety bar and footrest down out on the line, up in the
  terminals) running each lift's own line speed (`liftRideTime`: about 21–27 m/s), picking up out of a terminal and
  easing into the next at 2.2 m/s² and slowing to 1.3 m/s through it, 42 m apart on the rope, so they bunch round the
  wheels. You ride in a chair of your own (others riding have theirs), sat facing up the line: hips on the
  seat, arms forward on the safety bar, the suit's seated legs bent at the knee over the seat's edge (a Sendling's own
  stubby legs have no knees, so they step aside), boots and skis hanging tips down onto the footrest, swaying a little
  with the chair; a snowboard hangs from your front foot.
- **Snowboard** (the Lodge or a gear hut: ⛷️ Skis or 🏂 Snowboard): a board of your own (style, shape: twin,
  directional or swallowtail; pattern, two colours, length, waist, strap or rear-entry bindings and their colour) and
  your stance (regular, left foot first, or goofy), saved like the rest of your gear. You ride it sideways, leaning
  toe- or heelside into a carve; it grips and turns quicker than skis, pops higher, spins faster and floats in powder
  (`ride.js` `BOARD`). Its grabs are Indy, Melon, Method, Stalefish and Nose, its spins frontside or backside; the
  points are the skis'. Others see it: its own animation codes after the jet ski's 17 (18 riding, 19 in the air, 20 a
  crash, 21 on a chairlift), and the server counts a board's air as it does skis'. The tests hold the grades in their bands (`game/meta/test/ski.test.mjs`).
- **Skiing** (`ski/ride.js`, pure maths, through `player.js` `hooks.ski`): skis go on once you leave the plaza onto the
  snow and come off back on it. Gravity along the slope, the edges turning your speed the way the skis point (a carve
  keeps it, a snowplough skids it off), friction and the air's drag, a tuck, a pole push on the flat, a hop. The snow
  holds you up but never pulls you down, so a lip, a cliff's edge or a mogul at speed throws you into the air. In the
  air: spins (left/right), flips (forward/back), grabs (held: Mute, Japan, Safety, Tip, Tail); a direction held from
  the snow waits a moment first, so a mogul's hop isn't a trick. Landing square (spins in halves, flips in wholes) is
  clean; a little off is sketchy (half the points); more, or too flat from too high, is a wipeout. Trees are trunks.
  Speed stays under 33 m/s across (the world allows 40).
- **Send It!** A landing worth something shows its name and points (`resort.js` `trickScore`: spins, flips, corks,
  grabs, rail slides with their spin on and off, presses, air time, height over the snow, combos multiplied, switch). A big send (1.2 s in the air, 5 m over the snow,
  or 300 points) says **Send It!** across the screen. A Send ID's tricks are sent to the server, which scores only what
  its kept moves bear out (§6) and keeps the day's points; others in the mountains see the trick over the skier's head.
- **The Send Cup:** twenty gates (red and blue, two flagged poles each) down a 280 m blue-black course, a start wand at
  the top and a finish arch at the bottom. The clock starts at the start line and stops at the finish; a missed gate
  adds 2 s, more than ten is no time. No nitro in a timed run: a press is refused, and lit across the start (or mid-run,
  as the server sees it) the run has no time. **Heats:** at the start hut (E) Send IDs join the next heat of their instance: open
  15 s, a 3-2-1 countdown with racers held behind the wand, GO, results to everyone in the mountains. Boards: the best
  times today and all time, the day's trick points and the best tricks (Menu → ⛷️ Sendy Ski Mountains, the plaza's board).
- **Nitro on skis or a board** (W W, ⚡, RB): a rocket pack on your back (two Send rockets, the Send mark; `gear.js`),
  ~1.2 g along the skis for 3 s, to 37 m/s, eased back to 33 after; the same gauge, flame and roar as the vehicles'.
  Codes 61–62 on skis, 63–64 on a board (on the snow, in the air).
- **The Lodge** (E at any lodge's door, or the Menu): your gear, chosen live on you while the world keeps going: **skis**
  (shape: all-mountain, race, twin-tip, powder, retro; pattern; two colours; length 140–200 cm; width 70–130 mm),
  **poles** (style, colour), **boots** (all-mountain, everyone's to start with and gear saved before there were boots;
  freeride, race, retro rear-entry, soft snowboard boots; shell and cuff colours), **suit** (puffer, shell, race, onesie, retro, and for fun dino, shark, unicorn, banana,
  hot dog, tuxedo, tutu; fit; three colours), **helmet** (classic, race, visor, pom-pom beanie, Viking horns, none,
  mohawk, jester, bear ears, propeller, Santa; two colours; size) and **goggles** (round, square, wide, retro, none).
  The wear is made from your Sendling's own body (`ski/wear.js`), so it fits: the suit hugs it with the face left open,
  with sleeves, pants, boots and mittens; a helmet sits over the brows and tucks the crest under it; your clothes come
  off while you ski. A Send ID's gear is saved on the server and rides on the world card (`ski`), so everyone draws
  it; a guest's stays in the browser. Ski boots are made from your feet too (a shell with a flat sole and binding lugs,
  a cuff; `wear.js BOOTS`), the same pair on a chairlift: their straps, stripes and laces are bands cut from the boot's
  own surface 4 mm over it (`bandOf`), their buckles thin plates seated on them, so nothing stands out from any boot.
  Each ski is clicked into its own boot, on an ankle on that leg (`gear.js bindFeet`), so it goes with its own foot;
  on skis avatar.js `skiLegs` poses the legs (carve, snowplough, skating, air), no run cycle. The wear is finished
  like the season pass's pieces (gloss, glowing piping at face, hem, wrists, boot tops). On a chair the poles ride across
  your lap; in a cabin your feet rest on its floor, skis and poles stowed. Skis
  (`ski/gear.js`) are shaped (sidecut, rocker), with a carbon top sheet, neon inlays, steel edges and a real binding;
  you stand on them `SKI_STACK` up off the snow.

**Christmas and Sendy's Present Hunt** (`public/js/meta/xmas.js`, `game/meta/presents.mjs`, module `presents`:
`contracts/sendlings/PRESENTS.md`)
- **Decorations**, 1 December through 31 December (down as the year ends in Eastern time, 05:00 UTC on 1 January): real firs (`public/js/meta/xmastree.js`), an 18 m one in the square
  east of Frens Plaza (as tall as fits under the Sky Port's gondola ropes), 13 m on every island and 12 m on every
  ski plaza: drooping whorls of needle sprays with snow on top, glossy baubles, warm string lights that twinkle
  softly, a Send star on top (gold, the Send mark on a badge on both faces, glowing softly at night), presents on a
  skirt. Each stands on level ground clear of walls, roofs, roads, doors, portals,
  pads, ropes and the islands' own plants. Only the trunk is solid, as every tree's: run (or ride) into one and the
  boughs part round you and spring back, it shakes and rustles, snow puffs off and the baubles and lights swing; while
  you're in it the boughs between you and the camera go see-through. The presents under it you walk round or hop onto.
  Candy canes round Town Center, lights along the bridges, snow on the
  islands. Everything else dressed for it (`public/js/meta/xmasdeco.js`, on the same switch): the Crystal Palace
  (garlands with lights along every balustrade, festoons and bows from its tiers' capitals and round the Ascension
  Deck's rim, big baubles, wreaths on its door and gate, a crown of lights under the spire's star); string lights
  wound round the oaks, birches, maples, apple and cherry trees, pines and boxwood (baubles on the evergreens) and up
  the palms; and on every building, lights along its eaves, a wreath over its door, a garland round its doorway and up
  its lamp posts, read off each model by `tools/xmas-dress.mjs` (`public/meta/xmas-dress.json`). Warm white, red and
  green bulbs glow at night and twinkle (still under reduced motion); phones get fewer.
- **The hunt**: a present a day from 1 to 25 December, each in its own spot under a beam. E opens it for your Send
  ID (you must stand by it) and the chain mints that day's own Christmas wearable (25 pieces, a new one each day). A
  day's present stays until 31 December ends (Eastern); the Menu's "Sendy's Present Hunt" lists the days and what you found. The
  front page's "25 Days of Sendmas" card counts down to the next present and gives today's hint, then counts down to the hunt's end. All 25
  earn the Sendmas Wrap.
- **The New Year Hunt** (`public/js/meta/newyear.js`, the owner, 2026-12-31) takes its place the second it ends, in Sendy
  Universe: 14 presents, a piece of the New Year's outfit each, from 1 January 2027 at midnight Eastern until January
  ends. Each sends up a small firework of its own, seen from the next district. The Menu's "New Year Hunt" is its board
  (every day's piece, its hint once it has come, the prize); the front page's card (`public/js/engine/newyear.js`) has
  the days, the clock and today's hint. All 14 earn the 2027 Firework Wings.
- **The fireworks** (`public/js/meta/fireworks/`): a 10-minute show over the whole Universe, any time from New Year's Eve
  until January ends: the 🎇 chip, the Menu, the board, the front page or the crate of rockets on the Ascension Deck
  starts it. The same show for everyone from the second it began (`show.js` is its score, made from a fixed seed; the
  world's server only says when: `game/meta/fireworks.mjs`), ten parts with their own music, 1,473 shells and a swarm of
  lights that draws the clock, the countdown and the words. It makes its own night while it lasts (`daynight.js` `show`).
  On New Year's Eve one starts by itself a minute before midnight in each US time zone.
- **In both worlds**: each island day's present has a Sendy Universe twin at the same building (`tools/universe-twins.mjs`,
  kept a metre clear of the real walls), and the server opens it from either spot. `meta/test/presents-walk.test.mjs`
  checks every day in both worlds: on the ground, clear of walls, pads, portals and the hunt's quirks, walkable to
  from an arrival, and opened from 2 m but not 12 m. Day 7 is the Send Marketplace's (once the NFT Bazaar), day 20
  round its side (once the Auction House). The mountain days are one spot for both worlds.

**The Grand Tour** (`public/js/meta/tour-stops.js`, run by `public/js/meta/tour.js`): Sendy Universe's second chapter,
after The Ascension (`meta/loops.js`)
- Every building in Sendy Universe, 77 stops, district by district: the palace's counters, the Sendling Gardens, the
  Fun Fair, Bank Street (test SEND from the Ledger Bank before anything costs some), the Market Quarter, Send Farms,
  Frens Commons (its votes need SEND locked at the farms), the Kingdom Keep, Forge Heights.
- Go ▶ on the HUD's quest row (Q, a pad's Y) puts a beacon and path on the next stop's door. Sendy says hello as you
  walk in, and the thing to do there is spotlit with what to press (the story's own `go`). A stop is done when its
  real call happens (the Codex's record, as the campaign judges its steps), or by opening it at its counter where a
  player has nothing to send. Never an owner's step or function (`meta/test/tour.test.mjs`).
- +20 XP a stop and, at the end, the title "Universe Guide" with 300 XP and 60 shards. The progress map (each
  district's stops, a Go on every one, so you can start anywhere) is in the Journal (📜, J) and the Menu's "The Grand
  Tour" entry.

**The music: a zen garden score** (`public/js/engine/zen.js`, `engine/audio/zen-score.js`)
- Composed live in Web Audio, no recordings: koto, shamisen, shakuhachi, taiko, temple bell, water and wind, in one
  key (D) and Japanese five-note modes everywhere. Original motifs (Sendy's "breath" theme) come back varied, so it
  never loops and always sounds like the same world.
- Under the garden, a small orchestra in the same mode (2026-12-06): strings holding chords that move by the smallest
  steps and swell and settle, low horns, a woodwind line answering, harp rolls, the celesta in the quiet places; and a
  slow downbeat that comes and goes (a soft kick or the taiko, brushes on two and four, a warm sub). All synthesised.
- It follows the place (every island, realm area and Sendlands region has a mood), the time of day and fights (hits
  bring in taiko and shamisen, then it settles). Every interaction gets a short phrase in key.
- Calm and slow on purpose: long silences, low and soft, nothing shrill, no clicks. Its key walks the seven chakra
  notes (C root … B crown, about 4 minutes each), and the strings' low note (the tonic an octave down) carries the
  optional binaural beat, a few hertz apart in each ear (Settings: "Binaural beats (best with headphones)").
  Calming, meditative music; no health claims.
- Every page and game has its own mood (2026-12-06): the Colosseum's arena drums, Send Racing's driving downtempo, the
  stadiums' and the bowling lanes', Send Golf's calm green; the world around the music (a brook, the wind, birds by day,
  an owl by night) plays with the game sounds, so it stays with the music off. Footsteps sound like the ground (grass,
  sand, stone, snow). engine/audio/pages.js lists every page's mood and sounds (audio-pages.test.mjs keeps it whole).
- Sound controls, the same on every page (the 🔊 in the HUD's row, golf's tools, beside the ☰ on the sports and racing
  pages and the realm's, and Settings): 🎵 Music on/off and volume (the binaural beat with it), 🔊 Game sounds on/off
  and volume, 🔇 Mute all (everything, the guide's videos too; off again, everything as it was). One set
  (engine/audio/prefs.js), kept on the device for every page, saved with the player (their Send ID) by the main app;
  a change on one page holds on every open one.

**3D sound** (`public/js/engine/audio/space.js`, `meta/hear.js`, `meta/ambience.js`; 2026-12-01)
- Every sound with a place in the world is heard from there: one Web Audio listener rides the camera in every view
  (Free, Third person, First person), facing its way, its position pulled to within 3 m of your head; each world sound
  is heard from its bearing all the way round: its gains into a ring of eight still HRTF speakers (the inverse distance
  law), glided as it or you move. The speakers never move (a moving HRTF panner clicks), and nothing is ever cut:
  every sound fades in and out (game/tools/click-steps.js checks every sound and a moving player for clicks). Low
  quality hears an equal-power ring, a sound behind you muffled.
- Heard from where they are: other players' footsteps, jumps, flight, nitro, the engines of what they ride, their
  fights, emotes and chat lines; the cars on the Sky Circuit; monsters' tells, swings and the hits on them; the surf
  on each break's beach, sea life (whales, dolphins, puffers, squid, clams), a launch from another pad, trees and
  clouds someone else brushes or bounces on; each portal's shimmer; a stadium's crowd (a murmur);
  golf shots, landings and the cup. Your own sounds stay centred (your ride's engine
  from just ahead of you); the menus, the UI and the music are never placed.
- Cheap enough for phones: 24 panners at most (a nearer sound takes the farthest one's), nothing played past its
  hearing range, running sounds built only while in hearing; equal-power panning at the low quality level.
- Settings → Sound → "3D sound" (on by default); off, world sounds are centred and still quieter with distance.

**Send Sports** (`/soccer` `/hockey` `/tennis` `/volleyball` `/bowling` `/basketball` `/baseball` `/football`: `public/sendsports/`,
`public/js/sports/`, `public/js/meta/sports/`, `game/meta/sports.mjs`; 2026-11-30, pages by code 2026-12-01)
- Each sport is a page of its own, played like Send Golf: Join with a friend's code, Start a party, or Play
  vs NPCs. The room shows Home and Away and each one's Ready; the host picks the NPC level; it starts when all are
  ready, NPCs filling the rest. Every sport has the professionals' number of players on the field: 11 a side in soccer and
  football, 9 in baseball, 6 in hockey (with the goalie) and volleyball, 5 in basketball; tennis is singles or doubles. The server runs every match; then a rematch. Send IDs get a rating per sport.
  Drop out and a Rejoin bar takes you back; a restart keeps every game, the open world's races too.
- In Sendy Universe each sport's stadium stands round the Flower of Life (`arenas-draw.js`, a portal on its field), and
  the land fills the flower's great circle (2026-12-09: no water inside it); only the Send Colosseum keeps an island
  in the sea (`stadiums.js stadiumsOf`). Each sport's page plays in its own stadium (The Sendium, Send Hoops, Tennis,
  Volley, The Ice Dome, Slugger, Bowling, and the Send Golf Clubhouse); Menu → 🏟️ Send Sports lists them all. Everyone wears their sport's kit,
  home and away, cut from the Sendling's body: skates on the ice, helmets at bat and on the gridiron.
- The shared look and movement for every game (2026-12-22; owner: "a consistent look and feel across all core games"):
  `js/meta/athlete/` is the athlete (`motion.js`: feet that stay where they land, a body on springs, hands on the ball or
  the bat, a strike that meets the ball when the rules let it go; `parts.js` and `draw.js`: the body, kit, boots and
  gear, the whole match in a few draws); `js/engine/cinema.js` is the light (a mood a sport, soft contact shadows, the
  grade); `js/meta/sports/venue.js` is the ground, stands, crowd, screens and equipment on a sport's own page, `balls.js`
  the balls. Bodies have weight in the rules (`core.js separate`): they meet, stop and knock each other on
  (`athlete.test.mjs`). A ground shader lays its paint on once: `diffuseColor` starts from the plain color.
- Every game ends on one results screen (`public/js/results/`: Sports, Golf, Racing, the Colosseum, the Sky Circuit):
  the winners first, faces, @handles, each game's own result, the XP the server gave, and a party's stakes only as
  the diamond settled them. Each board ranks real results today, this week or all time (`results.test.mjs`).
- The Send Colosseum has an island in the sea off the south-east shore (its kiosk opens `/colosseum`). A big bridge
  (`bridges.js`) joins it to the land, in the palace's glass and ironwork; jet skis pass under the deck
  (`stadium-bridges.test.mjs`).
- Send Slugger is a real ballpark (`rules/diamond.js`: 90 ft bases, the rubber 60 ft 6 in out, batter's and catcher's
  boxes, the running lane, circles, track and 8 ft wall; 320 ft down the lines, 400 to center). Hold a pitch to fill its
  power meter and let go in the green; a swing is judged on the picture its player saw (`rules/batball.js`).
- Send Football (in The Sendium, its own kiosk at the gate): 11 a side, real downs and distance on a real field,
  four 2-minute quarters. The huddle's 📋 card calls the play by formation (the defense its coverage or blitz), a play
  clock; snap (A), throw (B picks, A throws), run it (A juke, C stiff arm); on defense A dives.
- Each team's first player calls its game plan on that card (soccer formation and tactics, hockey lines, basketball
  sets, baseball stance and pitch plan) at the kick-off and the break; the rest of the team see it, never the other side.
- 3D sound: every touch of the ball, whistles, horns, players' calls, the PA organ, and a crowd round the stands that
  swells with attacks, roars, groans and boos.
- The ready room shows everyone as their own 3D Sendling with name, Send ID and a Ready ring; the host picks
  what the party plays for, in every game (the sports, golf, racing, skiing, the Colosseum; `game/meta/stakes.mjs`, one box on
  each page `public/js/party/stakes.js`; owner, 2026-12-11): bragging rights; **Send Power**, the members' own on
  SendRH.com (10 to 1,000 each, all of it less 1% to whoever takes the match, a tie sent back; the gate asks
  SendRH.com's `POST /oauth/play`, once the member ticked "Play other members with your Send Power" there; nobody plays
  someone on their own network for it); or practice $SEND or ETH (contracts/sports/STAKES.md: play money only, 18+).
  Each player locks in before Ready counts; the host leaving first calls it off.

**Send Golf** (`/golf`, `public/js/golf/`, `game/meta/golf.mjs`; 2026-11-30)
- Eighteen original holes, par 72, about 6,500 m, each a Send name ("1 · Send Genesis" … "18 · Full Send"), on their
  own page; the Send Golf Clubhouse (the putting green's island) tees you off. Fairways, two cuts of rough, bunkers,
  water, trees, white stakes, doglegs, sloped greens.
- A real ball: spin, lift, drag and wind; bounce, check and roll by the grass; a green at stimp 10. Your 14 clubs carry
  what a good player's do. On a green, a dotted line shows the putt's real roll for your aim and pace (the break, from
  the same physics the server plays), and the ring where it stops (blue when it drops).
- The swing (2026-12-08, the owner: arcade trackball golf): the course is the trackball. Swing: Swipe (the default) is
  press and pull down for how far (the club comes back, the 🎯 moves out, the caddy's 🧢 notch on the meter marks the
  right power), then push straight up through where you pressed: straight is straight, a drift left hooks it, right
  slices it, a slow push comes up short, and past full there's no give for any drift (`golf/swipe.js`). A gamepad's
  right stick swings the same way. Swing: Easy is hold SWING (or Space) and let go; past the end is too hard and goes
  wild. Swing: Pro is the expert's three clicks (early hooks, late slices, a miss mishits).
- Aiming: drag sideways on the course to turn, tap a spot to aim there, ◀ ▶ (a tap nudges, held speeds up) or ⛳ (P)
  straight at the pin. A dotted arc is the swing's flight (the server's physics, with the wind) to a ring where it comes
  down, with a 🎯 tag: how far it carries and what it lands in (amber for rough or sand, red for water or out). The pin
  you play to glows (its flag lit, a halo, a beam of light over it seen from the tee) with a ⛳ tag and its distance;
  off screen the tag waits at the edge, its arrow pointing the way.
- The look (2026-12-22, the shared standard): `turf.js` paints each hole's lies into a picture (`paintLies`), so mown
  stripes, collars and bunker lips are cut clean, with raked sand, blades at your feet, ponds and the sea; `nature.js` has
  the trees, the rough and a mountain range; `props.js` the ball, pin, boards, a gallery on every hole (it cheers a good
  one) and golf clothes cut to the body they're on; `engine/cinema.js` the late sun. The golfer is `golfer.js` on
  `swing.js` (pure: one number, theta, gives the club, hands, hips and feet), and the ball leaves when the club reaches
  it. `engine/figure.js` `cinematic()` rounds any figure that stands close to a camera, `engine/ribbon.js` draws a line of
  one width on screen; use both on every game page.
- Its calm music (🎵 to mute): the meadow's, the lake's on holes with water.
- Your caddy is any NPC (in a polo and cap, carrying the bag) and calls the club from the distance, lie, wind and rise.
- The server plays every shot and keeps the score and the hole order. 18 holes or the front 9. Parties: "Join" with a
  friend's 6-letter code (any case, spaces; never a link, `js/padgate.js`), or "Start a
  party". Up to eight on four sides (past four, teams of two share a ball and take turns swinging it; a team's round is
  on no board) meet in its room (each one's Sendling and Ready, live); it tees off when everyone there is ready,
  then they take turns (farthest from the pin first, WAIT till it's you), see each other's balls and shots, and the
  standings; at the end the winner is named. The board is each Send ID's best full 18 (no nines).
- Every party (Send Sports, Send Golf, Send Racing, Send Skiing, Send Surfing, Send Climbing, the Colosseum) can be locked by its host: `{ op: "lock", on: true |
  false }` (Send Golf's goes with the host's round and token), and the party's state carries `locked`. While it is
  locked nobody new gets in, to play or to watch, by its code or by an invite ("This party is locked. Ask the host to
  unlock it."); one of its own whose page dropped still comes back; the lock passes with the host. A wrong code is
  counted (ten in ten minutes, `meta/codemiss.mjs`); codes are six letters (`public/js/partycode.js`).

**The Send Colosseum** (`/colosseum`, `/colosseumstands`: `public/js/meta/colosseum/`, `game/meta/colosseum.mjs`; 2026-12-02)
- The Kingdom Realm's Colosseum as a stadium of its own (a land): an original elliptical amphitheatre in the Roman
  manner, in Send colours: the sand (the Send mark, the hypogeum's trapdoors), the podium, walkable lower stands, the
  arcaded facade with Sendling statues, the velarium, banners, torches, a crowd heard all round; the Colossus of Sendy.
- The sand is the open pit (anyone fights anyone: the realm socket's room `arena`). Parties by 6-letter code (one code
  space with Sports and Golf): Duel, Free-for-all (8) or Team fight (Lime v White, 4 a side), best of 1, 3 or 5; a
  ready room (each fighter's Sendling and Ready); rounds start on the trapdoors; the server checks every blow in the
  party's realm room `colosseum-<code>` and keeps the score. Send IDs fight, anyone watches from the stands.
- The open pit keeps the old pit's hazards (`hazards.js`, the clock's `arena.js` events on the ellipse): a fireball,
  quicksand, a boulder wall to wall, stone spikes, a prize crate (three blows, first touch takes the buff). A party's
  fight has none.
- The board (`colosseum_fights`, GET `/api/rh/meta/colosseum?span=`): each Send ID's party fights fought out, wins,
  knockouts, downs; the top ten by wins today, this week or all time (the first five on the lobby's Board tab, all ten on the results). A match earns game XP (`rules.js` FIGHT_XP: 20, +30 a win, +5 a
  knockout up to 5; state.js gainXP, never Send Power), the first 6 a day.
- **Fight now, whoever is here** (2026-12-23): `{op: "quick", mode, rounds}` starts a fight in any mode at once. Live
  players first: it joins an open quick fight of that mode and comes in when its round is over (a fresh match, in a
  computer fighter's place); with nobody live the empty places are computer fighters (a duel 1, a free-for-all 4, a team
  fight 3 a side), drawn from the one NPC draft (`cast.mjs`). A host may fill a party too (`set fill`). Never for a stake,
  never on the board; a guest may fight them alone (a seat pass lets their socket send moves and blows, never chat).
- Their minds are `meta/colosseum-bots.mjs`, on the fight's own maths (`combat/core.js`): every blow shows first (a
  `tell` frame: the arm drawn back, a spark for a heavy one), one or two come at you at a time, your parry makes them
  reel, and their level follows your wins and losses (how often they swing and guard, never how hard they hit).
- The look (2026-12-23, the shared standard): `mason.js` cuts the stone (coursed blocks, columns, arches), `surfaces.js`
  is what it's made of (travertine, marble, sailcloth, fire, and sand that keeps footprints: `trail`), `stadium.js` the
  Colosseum itself (drawn in arcs: only those facing you), `grounds.js` the plaza, hills, pines, old city and aqueduct,
  `light.js` its hours, `perils.js` how the hazards look. The training dummies everywhere are `combat/dummy.js`.
  `neighbors.js`: up in the stands, the fans near you are whole Sendlings (`folk.js`), never one in front of your eyes.
- A first visit shows the controls before the fight (`broadcast.js firstTime`), never over a round.

**Send Racing** (`/racing`: `public/js/racing/`, `game/meta/racing.mjs`; 2026-12-04)
- Ten original world tracks (city boulevards, alpine pass, dunes, cliff coast, jungle, snowy pines, canals, neon nights,
  red rock canyon, island harbour) with obstacles, ice/mud/sand/water, boost pads and jumps; the Sky Circuit's cars.
- Driven exactly as on the Sky Circuit (2026-12-05): both pages step the car with `circuit/drive.js` (the Universe's
  controls summed and cut to length 1, the eased steering, nitro as a press: W W, Shift, N, ⚡ or RB light 3 s of
  rockets, then 5 s to charge; an item's or the ice's slick wearing off; `physics.js`), a pad's push is `padPush`
  (13 m/s² to 1.12× the car's top), and the camera is the Universe's own (`camera.js` chase, its nitro kick and wide
  view, the speed lines). C: behind, further back, first person.
- The look (2026-12-22, the shared standard): `themes.js` is each course's light, ground, weather and planting;
  `ground.js` the land and road (`engine/land.js`: scanned surfaces, worn paint, wet and ice, never two paints on one
  spot), `trackside.js` barriers, stands and kiosks, `buildings.js` façades with rooms behind their glass and, on Neon
  Nights, shops you see into, `dressing.js` the planting (`engine/bigtrees.js`, `sward.js`, `tufts.js`, the ski
  forest, palms; rocks a shape at a time by `build.js byForm`). `kickup.js` is what tires throw up (`engine/puffs.js`):
  smoke, dust, powder, spray, sparks, marks. The cars are `circuit/model.js` with `tail.js` and `wheel.js`, the same on
  the Sky Circuit and in Send Royale. A rival's car sits on the road under it, not at its last row's height, and turns
  its wheels, leans and pitches; the chase camera never leaves the barriers. An instance's `s` is its size, never a
  distance along the track; highlights are clamped before the bloom (`racing-look.test.mjs`).
- Parties by 6-letter code (one code space with the other sports), a ready room, Start anyway, late starts, rejoin;
  NPC racers; the server judges every lap from the moves it keeps. Doors: the Launch Pad, the Menu, kiosks at the Sky
  Circuit's garage.

**Send Surfing** (`/surfing`: `public/js/surfing/`, `game/meta/surfing.mjs`; 2026-12-22)
- Surf heats by party code (up to 8, NPCs fill in) at ten original spots (`spots.js`): a palm point, a coral lagoon, a
  city pier, endless dunes, misty pines, a neon harbor, a lava ledge, a glacier bay, white cliff giants and the Moon.
- The waves (`wave.js`) come from the heat's seed and clock, so every page and the server have the same sea and no wave
  is ever sent. One table is the wave's shape for the physics and for the water's shader: a real overhanging tube.
- The ride (`rider.js`, pure: the page, the server's NPCs and the tests use it): the rail leans in and bites harder the
  longer it's held, a loaded bottom turn gives speed back, the lip turns you or throws you, the tube covers you.
- **How surfing feels is one file, `feel.js`**: the rail, the speed, the air, the camera and the spray. Sendy
  Universe's surfing reads the same numbers (`meta/surf/board.js`, `meta/surf/index.js`): change one, both change.
- Heats of 2, 3 or 5 minutes; judged by the best two waves, every wave, time in the tube or the best three airs. A page
  sends its place ten times a second and a wave's moves as it ends; the server scores them again (`tricks.js`) and
  counts only what it saw time, airs and tube for. Boards: `surfing_waves`, `surfing_heats`.
- The look (on `engine/cinema.js`, like every core game): `looks.js` ten scenes (sky, sun, haze, land); `water.js` lights
  the sea and the waves: a picture of the spot itself mirrored in it, light through the wall, foam in relief, sand under
  the shallows, and the three nearest surfers' shade and reflection. `scene.js` takes that picture as a spot is built.
- The shores: `shore.js` the land out to 3 km and what grows on it (`engine/jungle.js` packed crowns, `engine/bigtrees.js`,
  firs), `crag.js` sea stacks, arches and ice, `stands.js` the judges, crowd, pier, towers, lava and Moon base.
  Palms, boats and the lighthouse are `engine/coast.js`, shared with Send Racing.
- `spray.js` (the Universe's surf throws it too) is moved by the graphics card: drops drawn out along their way, torn mist
  the sun shines through, and a wake that stays with the water.
- A surfer's weight (`weight.js`): both feet planted on the deck (`motion.touch`), the rail first and the hips after it,
  the legs over bumps and landings. `rider.js` `bump`: two surfers never share the same water; the server runs it for its
  NPCs, the page for you. The one inside hardly gives ground, so nobody is put in the foam by it.
- Tests: `meta/test/surfing.test.mjs` (waves, rules), `surfing-look.test.mjs` (every shore builds, weight, bumps).

**Send Climbing** (`/climbing`: `public/js/climbing/`, `game/meta/climbing.mjs`; 2026-12-26)
- Races up a wall by party code (up to 8, NPCs fill in) at ten original places (`walls.js`): a floodlit arena, a red canyon,
  sea cliffs, a jungle temple, a frozen waterfall, a big gray mountain, a neon skyscraper, a volcano, a crystal cave and a
  crater on the Moon, 62 to 150 m high. First to the bell takes it.
- One stick and one button on every device: hold the way you want to go and the hands and feet find the holds; JUMP leaps the
  smooth parts (caught right at the end it's a perfect catch, and quicker climbing); let go to rest. The rope holds a fall.
- **How climbing feels is one file, `engine/climbflow.js`** (grip, flow, leaps, the gait of hands and feet): the Send Spire in
  Sendy Universe climbs with the same one, so a change there changes both. `climber.js` puts the race round it: the horn and
  the flying start, chalk bags (fresh arms), what the wall throws. All pure: page, server and tests run the same climber.
- A wall is maths (`wallOf(id)`): its shape, what holds, its lips and chalked lines. Its rocks, icicles, steam and wind come
  from the race's seed and clock, so everyone meets the same ones and none is ever sent.
- The server climbs the NPCs (`npc.js`: the quickest way up worked out once a wall, followed as well as the level lets
  them) and checks everyone else: ten places a second, and a climb faster than anyone could, or over smooth rock, is put back
  to where it last was. When every player is up the NPCs' climbs are finished at once, so each has a time. A Send ID's best
  times are kept a wall (`climbing` board: today, this week, all time).
- The look (on `engine/cinema.js`): `looks.js` ten places; `face.js` the wall as you see it at arm's length, one shader that
  knows from the wall's own map what holds, and the holds in real shape; `places.js` the country round it, as far as the
  mountains; `scene.js` the mats, bell, ropes, chalk and hazards; `climber3d.js` your own Sendling with its hands and feet on
  the very holds; `cam.js` looks out past the edge you're nearest, and swings up to show the drop when you rest.
- Tests: `meta/test/climbing.test.mjs` (every wall can be climbed from every start, by every level; the server's checks).

**Send Tournaments** (`/tournaments`: `public/js/tournaments/`, `public/js/party/cup.js`, `game/meta/tournaments.mjs`; 2026-12-23)
- Two to eight players (computer players if the host adds them), 3, 5 or 10 games, one table of points. Under
  🎮 Games in the Menu and on the launch pad only, never a place in Sendy Universe.
- The rules are one pure file, `rules.js`: the coin (two) or a die each (more) for the first pick, the pick going round
  in that order, a point to the winner one on one or by place in a bigger party, and a tiebreaker for a tie at the top.
- **Its games are the launch pad's own list** (`launchplan.js` `LAUNCH_SPORTS`). A game added there is in every
  tournament; `meta/test/tournaments.test.mjs` fails until its server can play one, which is `meta/cupgame.mjs`'s small
  contract: `cup: { games, most, ways, open, has, drop }`, its own party started by the clock, its people let in by a pass
  (`?cup=`), and `cupOver()` with everyone's place. Every tournament game has a time limit.
- **Any mode of any game** (2026-12-31): each game server lists its own modes, tracks, maps and lengths (`cup.ways`), and
  whoever's turn it is takes their pick of them; what they leave is a surprise, or the usual length. `ways.js` is the one
  rule book for it, page and server: what fits how many players, what's been played (a game comes up again only in
  another way), what a surprise may draw. Everyone sees what the picker has open, and it's played if their minute runs out.
- The page is the party, the toss, the picks and the table, in a 3D hall (`stage.js`). It sends each player to the game's
  own page with their pass (`party/cuppass.js`); there `party/cup.js` shows who it's waiting for, the time left and the
  result, and brings them back. Socket `/api/rh/tournaments`.
- Kept through a restart (`live_games`); a Send ID or the page's token takes a seat back from any page.
- Tests: `meta/test/tournaments.test.mjs` (rules, a whole tournament, every game played through on its real server).

**Send Skiing** (`/skiing`: `public/js/skiing/`, `game/meta/skiing.mjs`; 2026-12-11)
- Ski races by party code (up to 8, NPCs fill in) on ten original courses, green to double black (`courses.js`), on
  the resort's own physics and gear (`meta/ski/ride.js`, read only).
- The server judges gates and times from each page's moves; a missed gate adds a penalty. A helicopter sets everyone
  down first. Best times: `skiing_runs`; best scores: `skiing_scores`.
- Every hill is skied down (`downhill.js`): a racer gets 6 m back up from the furthest down they've been, on the page
  and on the server. The same pipe wall or mogul again scores once. The world's own mountains have no such limit.
- Park events (slopestyle, big air, superpipe, moguls, aerials, rail jam) are won on points, re-scored by the server
  from the moves. A dual slalom runs side by side.
- Nordic (`nordic.js`): a sprint and a biathlon; the server counts the legs and judges each shot.
- Ski jump (`jump.js`): in turn; distance past the K point and style.
- Sliding (`sled.js`): a bobsled, a skeleton and a luge on ice tracks, one sled at a time on the clock.
- Ice (`skate.js`, `curling.js`): speed skating and short track on ovals; curling, four a side: sixteen stones, two
  sweepers, a skip, and the real count.
- Snow cross (`motor.js`): laps of a fenced track on the world's snowmobiles, or on snow bikes.
- The look (on `engine/cinema.js`, like every core game): `looks.js` ten scenes (sky, sun, snowfall, lamps); `snow.js`
  groomed corduroy, powder and ice; `dressing.js` gates, crowd, lamps, chairlift; `base.js` the start and finish;
  `features.js` kickers, rails, pipe; `scene.js` puts a hill together and keeps the tracks you cut. Far trees are firs
  (`ski/forest.js` `fir`), and falling snow, rain and aurora are `engine/weather.js`, shared with Send Racing.
- A skier's weight (`weight.js`): springs for the lean, the legs over bumps, the landing and a knock, on top of the pose.
  Sleds stand on their own runners (`sledview.js` RUNNERS), snowmobiles on two skis and a track, each on its spring.
- Packs (`npc.js`): `makeRoom` moves a computer racer's line aside for whoever's near; `shoulders` (skiers, skaters) and
  `flank` (machines: sides and tails) keep two from ever standing in one place. The server runs them for its racers,
  the page for you.
- On a phone the standings show the leader and who's round you.
- Tests: `meta/test/skiing.test.mjs` (rules), `skiing-look.test.mjs` (every hill builds, sleds, weight, packs).

**Sendy Skate** (`/skate`: `public/js/meta/skate/`, `public/js/meta/land/skate.js`; 2026-12-17)
- The Send Skate Park is a land (600 m a side, `park.js` PARKS.land): a street plaza (stairs, ledges, hubbas, rails,
  a manual pad, banks, a funbox), a Mega Ramp (a 27 m roll-in, a 15 m gap, a long landing and a giant quarter pipe),
  a vert halfpipe, a big bowl and a mini bowl, a mini ramp, Big Air (a step-up hip and a gap) and a rail garden.
  Every shape is Sendy's own; no layout, name or art from another skate game. You come in on your board at the
  plaza; N drops you in at any spot.
- The board (`physics.js`, pure maths, through `player.js` `hooks.skate`) rides the park's own surfaces: pushing,
  carving, pumping a transition for speed, the crouch and ollie, airs off lips, spins, flips (board and body), grabs,
  grinds and slides with a balance, manuals, reverts, and bails you can see coming (landing sideways, short of a flip,
  too big a drop to flat, a wall). `tricks.js` holds 43 tricks (flips, grabs, grinds, manuals, five specials) and the
  combo: points × a multiplier, banked when you land clean (SEND IT! big on screen, with the tricks and points), lost
  when you bail. Gaps (the Mega Gap, the stairs) pay a bonus. Shift kick-pushes; W W fires the board's rocket.
  Controls: bindings.js mode `skate`.
- Rides (`rides.js`, the card's Ride button): the board, a BMX or a scooter, all drawn at a Sendling's size, each its
  own pushes, pops and spins (`physics.js` RIDES), the same tricks under their own names (a kickflip on a BMX is a
  tailwhip).
- The look (2026-12-22, §4's shared look): `surfaces.js` the slab, ramp sheets, granite and murals, worked out in their
  shaders at real sizes; `setting.js` the lawns, paths, fence, stands (`engine/grandstand.js`), floodlights
  (`engine/floodtower.js`), food trucks and the city round it, lit by your own hour (`?mood=` day, golden, sunset, night).
  `park.js` says where the slab, the lawns and the fence are (`slabAt`): grass drags a board, the fence holds it.
- The rider (`weight.js`): feet on the bolts, knees that take a landing, a push that sweeps the ground, the hand each
  grab is named for, the board's angle in each grind, a fall that rolls. `kickup.js`: dust, clippings, grind sparks.
  Everyone in the park is drawn the same way (`others.js`), with real shadows on Medium and up.
- The board's look (`deck.js`, `custom.js`): 30 deck paintings of Sendy, each in an art style from history (cave
  painting to manga), plus a blank deck, and any color for the deck, its two inks, the grip tape, the wheels and the
  trucks; B or the Board button. Kept in the browser (`send.skate.board`).
- Solo: free skate, and a two-minute Score Attack (your best kept in the browser).
- On foot (E steps off) the park's surfaces are your ground (`ground.js`); a face or a slope too steep is a wall.
- Animations 107 to 113 (`meta/world.mjs` ANIMS): rolling, in the air, grinding, a manual, a bail, a flip trick, a grab.
- Skating with others (`game/meta/skate.mjs` on `/api/rh/skate`, `net.js`, `session.js`): open rooms of up to 24
  (the park's, the island's), party rooms of up to 8 by code (the Menu's Join a party takes it too), and the host's
  timed session (1, 2, 3 or 5 minutes) with a ranking at the end. Your lines go to the server, which checks each one
  (the tricks, their count and the time they took) before it counts it; XP for a big line, a session and a win.
  Best lines on the server's board. Moves are checked for speed (a drop-in is a warp).
- Skate Island (`island.js`; ?skate=0 leaves it out): an 84 by 70 m park on its own island in Sendy Universe's sea,
  south of the islands (`park.js` ISLAND_AT, 12, -394): a half pipe, a shallow bowl, a ledge on a three stair with a
  hand rail, a manual pad, a flat bar, a funbox, a kicker, a mini quarter and Send X Games Big Air (a 4.2 m tower, a
  kicker and a 4 m gap). It stands on a cast sea wall over boulders, under four floodlight towers that light the
  park from dusk (`surfaces.js` flood). Three quick taps of Space fly you off your board. Step onto it and you're on your board
  (E steps off; you're back on next time you arrive); a curb turns the board back at the edge, and a swimmer climbs
  up with E. Its card (near it) has the spots, the board shop, the session and the way to the big park. The Menu's
  Skate Island entry takes you to its plaza.
- Tests: `meta/test/skate.test.mjs` (physics, tricks), `skate-look.test.mjs` (meshes, the slab, weight),
  `skate-riders.test.mjs` (how others see you), `skate-server.test.mjs`.

**Send Royale, the look** (`public/js/meta/royale/`; 2026-12-23, the shared standard)
- Drawn only: the island's shape, its thirty places' boxes and posts (`pois.js`, `map.js`) are the match server's too
  and never move for a look. Places on the plan's list are dressed by `poi-dress.js` (its `dresser` kit: turned, cut and
  softened shapes in named finishes), built by `poi3d.js`, and wear by `solids.js`: worn edges in patches, rain, dirt,
  grain. Chips fade out before they're a speckle, a face at 45° never ties, and a model's odd strip is lit the way it
  truly faces.
- `streets.js` and `setting.js` lay the roads, curbs, slabs and crossings; `wild.js` plants (`engine/sward.js`: two beds
  of grass that hand over tuft by tuft); `ground.js` is the land and the sea floor; `grace.js` the pavilion, lanterns
  and obelisks; `trim.js` the marks.
- The ride (2026-12-26): everyone rides inside the rocket ship, in a hall of glass under its belly (`gondola.js`, its floor
  at `rules.js` DROP.deckY, where every fall starts; `cabin.js` runs it: who's still aboard, the hum, the sway, the lens
  that hangs past your shoulder and looks down through the floor). Outside is space (`orbit.js`: stars, the Moon, the
  air's blue line, weather over the far sea only) and the sea bends into the curve of the world (`land-water.js` uBend).
  All of it fades into the day as you fall. The hatch opens over the island and you hop through it.
- Where you'll come down (`sight.js`), drawn on the land itself: the ship's way (lime where you may jump), a lime ring at
  the spot under you, a gold ring round everywhere you can still reach (`reachFrom`), the places by name, and the whole
  island in the minimap. One button (`hud.js` drop()) says what a press does now. Low graphics and reduced motion lose
  detail and sway, never any of this.
- The glider opens by itself at DROP.glideAt, or on a press. Over DROP.stowAt (10 m) a press puts it away and you fall on;
  then neither the page nor the server opens it again: only your press does. No harm in landing without it. The server
  hears `stow`, holds the 10 m itself and starts the fall's line afresh. Every word a page says must be in
  `royale.mjs` MATCH_OPS (a test holds the two together).
- The drop (`drop.js`): `craft3d.js` is the rocket ship and the wing, `airpose.js` how you and everyone else fall (laid
  flat on the wind, head first in a dive) and hang from the wing's bar, `gear3d.js` the chests and items. The zone is
  `zonewall.js`: crystal cells with gold seams, plain near you and a veil far off.
- On foot, a parked ride and a chest are solid (`rides.js` roundHull, the page's alone; never into a wall). Riding, the
  third-person camera sits further back and higher (`camera.js` RIDE_OUT).
- Tests: `royale-look.test.mjs`, `royale-match.test.mjs`, `royale-rides.test.mjs`, `royale-map.test.mjs`.

**Send Royale: jetpack, roofs, vehicle shields** (2026-12-27)

- **The jetpack flies the Universe's own flight** (`royale/jetpack.js`; `player.js` untouched but for `layout.thinAir` and
  the `flyNot` event). A double-tap of jump starts it and stops it, on keys, pad and touch. The land says `noFly` until a pack
  with 1.5 s in it is on. The tank (`arsenal.js ITEMS.jetpack`, `tank()`: page and server share it) holds 12 s and refills in
  8 s on the ground, a roof, water or a ride. The gauge is `.ry-jet`; on touch the seconds are on ⤒.
- **The server's side** (`royale-match.mjs move`): a page says how long it flew (`j`); that buys height and distance, never
  more than the time that passed or the fuel. A jump may arrive all in one bunch (`RISE_SLACK`), and a page that freezes in
  flight hangs there while its tank lasts, so neither is pulled back.
- **Roofs are solid as drawn**: `tools/royale-shells.mjs` bakes each building's height grid into `royale-shells.json`;
  `map.js` turns it into boxes over the walls. `map.standAt(x, z, y)` is the floor there, roofs included; gliders land on them.
- **Vehicles carry a shield** (`rules.js VEHICLE`: 100, 30 s, 10 m, 50). It takes the damage before the rider, a shot at the
  vehicle counts, and it never refills. At nothing the rider is put off, it burns, nobody rides it again, and 30 s later it
  takes 50 health from everyone within 10 m, past their own shield (a vehicle under you takes it first). Whoever broke it has
  the kill. Computer players run from it. The page's fire, ring, countdown and blast are `royale/wrecks.js`, three draws.
- **On touch, E never sits under the aim stick** (`.meta-touch:has(.ry-aimstick) .meta-act`), in the arenas too.

**Send Royale Arenas** (`public/js/meta/land/arenas.js`, `public/js/meta/royale/arena*.js`; look 2026-12-23)
- Ten maps, each laid out by hand in `royale/arenas/<id>.js` as boxes, posts and marks. The match server traces shots and
  walks its computer players on the same boxes, so the look never moves one: `arena-dress.js` (market, quarter, suburb,
  temple) and `arena-works.js` (port, station, hangar, rail yard, tower, subway) dress a copy, skip the parts they draw
  themselves and keep to their size.
- `placed.js` raises a layout: photo surfaces (`arena-tex.js`; `kit@#rrggbb` is that surface in a tone, kept when its photo
  loads), wear (`solids.js`, little of it indoors) and what the dresser drew, one mesh a finish (a finish ending in `~`
  casts no shadow: what hangs from a ceiling).
- `arena-parts.js` holds what the maps share (columns, lamps, benches, the Crystal Palace's touch: one glazed or gilt piece
  a map), `arena-fronts.js` the façades and the rows of houses past the edge, `arena-ground.js` the ground and the country
  to the haze, `arena-beyond.js` what grows, the sea and the city below, `arena-light.js` each map's hour and weather.
- Rooms: a land's `layout.lift` is how far over the height you're given its floor may be (`player.js` place), so you're
  set down on that floor and never on the ceiling. Arenas and Send Royale both set it.
- Tests: `arena.test.mjs` (every spawn's floor on all ten), `arena-bots.test.mjs`, `arenas-look.test.mjs` (each map whole
  on a computer and a phone, its layout untouched).

**Pets as companions** (`public/js/meta/pets/`, `game/meta/pets.mjs`; 2026-12-06)
- The pet a Sendling wears goes about beside it at a pet's size (its look kept; what is worn never changes): flyers
  fly at the shoulder, the rest hop or walk, swimmers swim; it idles, perches on the head, rides in the lap on lifts
  and rides, and pops back after a warp. Everyone sees it: each page follows the owner's position and seed.
- In a fight it joins in: a small blow judged by the server (5% of a monster's health, 2–40; never the last point),
  one per 5 s. Against a player every pet hits the same 6 (the rim, the Colosseum): rarity is looks only.

## 5. Seasons on the diamond (module `season`)

The `season` module (place **Season Hall** in Send Town; `contracts/seasons/`, ERC-7201 storage, SEND-only) runs
90-day seasons, one after another forever. **`contracts/seasons/SEASONS.md` is its full contract** (every function
and which are relayable, the calibration, Season 2's challenges); the items' names are in
`public/meta/seasons/<n>.json`. In short:

- **Time:** season `n` starts at `genesis + (n-1)·90 days` (the owner may move a season not yet started); 13 weeks,
  week 13 runs days 85–90.
- **Season XP:** every Send Power award counts (`LibRhPoints.award` → `seasonCredit`), plus owner-set
  **challenges** that read any module's view on the diamond (own a hero, hold LP, stake SEND…), paid once a season.
- **Items:** `id = season << 16 | week << 8 | idx`, four a week (idx 0 head, 1 face, 2 back, 3 trail), level
  `10·week + idx`, rarity by week (1–3 common, 4–6 uncommon, 7–9 rare, 10–12 epic, 13 legendary). A claim needs the
  week open, enough season XP and the season at most 14 days over, once per account, and mints an ERC-6909 ledger
  item (kind 9) that trades at the Bazaar like any other; an account with no wallet keeps them in a keyless vault.
  Trails are particles drawn by the client (no model).
- **Crowns:** week 13's idx 252–255 (laurel #11–25, bronze #4–10, silver #2–3, gold #1), claimed by final rank.
- **Board and pot:** an on-chain top 25 per season, players only (the game's own accounts are passed over); the owner may fund a SEND pot that the top 25 claim by rank
  (unclaimed SEND goes back to the treasury after 60 days).
- **Equip:** one held item per slot, any season; `seasonLoadouts(accounts)` reads everyone's look in one call (a
  sold item leaves its old owner's look).
- Claims, Send ID challenges, equipping and vault withdrawals are relayed (no pop-ups); Bazaar sales and gifts are
  signed by the wallet.
- **Season 1 "Neon Dawn"**; **Season 2 "Moontide"** (the beach to the Moon) opens 90 days after genesis (about
  2027-01-28 on sendy.gg) with its own challenges: the standing set and six that use the new world on-chain.

## 6. Multiplayer server

- **Endpoint.** WebSocket `GET /api/rh/world?net=local|testnet`. It lives under
  `/api/rh/`, so the session cookie (`rh_<net>`, `Path=/api/rh`) arrives with it. The
  code is in `game/meta/` and the tests in `game/meta/test/`.
- **Identity.** It resolves the cookie with the SendRH sessions of that net to a Send ID
  and checks the account is not read-only or banned. Without one the socket is a **guest**
  (receive only, invisible).
- **Shards.** One for the whole of Sendy Universe (`worlds.js` `shardOf`, 2027-01-02): its nine districts and the
  parts both worlds share (the sea and the beach, the mountains, the stadium islands, the Send Sky Circuit, space). Each
  of the Playground's islands keeps its own. A shard runs in instances of up to 60 players (`META_INSTANCE_CAP`) and
  every guest that may come (`META_GUESTS_PER_INSTANCE`); when one is full another opens, and once everyone in that one
  fits in an earlier one again, they join it (looked at every 30 s; never while a heat or a race is on there). Every
  player in your instance is sent to you, wherever they are. A friend in another instance is joined with `with`.
- **Regions.** Where you are on that list: a district, `ski`, `sports`, `circuit` or `space`. Crossing into another
  changes that and nothing else: nobody leaves, nobody joins, no new `welcome`, and the others hear `where`. What belongs
  to a place is told to those there alone: the mountains' heats, runs and tricks, the circuit's races, laps, crates and
  computer drivers, an NPC's bark. Arriving there tells you what's on.
- **Persistence.** One SQLite file per net, next to the SendRH database:
  - last position per account;
  - shards collected and Send Blocks hit (per day);
  - the Glitchdex;
  - NPC memories;
  - chat budgets;
  - the sky race's wins (`ring_wins`: one row per ring, who took it, the UTC day);
  - guests' progress taken by a Send ID (`guest_carries`: the Send ID, when, and counts of what came along).

  Chat text is not kept, on disk or in the log, except in a report: the reported player's last 10 lines, for 30 days
  (PRIVACY.md `chat_reports`).

### The socket's messages

**Messages** (JSON text frames; positions in metres, `ry` in radians, `a` an animation
code 0 idle, 1 walk, 2 run, 3 jump, 4 fall, 5 emote, 6 fly, 7 float, 8 nitro, 9 nitro flying, 10 treading
water, 11 swimming, 12 under water).

| Direction | Message |
|---|---|
| c→s | `{t:"hello", v:1, region, p:[x,y,z], ry}` |
| c→s | `{t:"mv", p:[x,y,z], ry, a}` (at most 15/s) |
| c→s | `{t:"chat", text}` (≤ 200 chars, 1 per 1.5 s, bursts of 5) |
| c→s | `{t:"emote", e}` (`wave`, `dance`, `cheer`, `gm`, `wagmi`, `sit`) |
| c→s | `{t:"region", region, with?, to?}` (a border crossed, or a warp about to land; `with`: a friend's Send ID, to join their instance when it's another; `to:"holomoon"` with `region:"space"`: a warp into the Holo Moon, whose next move must land in the club at the server's clock, the only warp into space) |
| c→s | `{t:"wave", to}` (a friend's Send ID, anywhere in the world) |
| c→s | `{t:"ping", at}` |
| s→c | `{t:"welcome", you:{id, account, name, loadout, colors, sendling, guest}, sendlings, region, instance, players:[{id, account, name, region, loadout, colors, sendling, p, ry, a}], now}` (now: the server's clock, ms) |
| s→c | `{t:"join", ...player}` (the same card as `welcome.players`: `{id, account, name, region, loadout, colors, power, sendling, p, ry, a}`) |
| s→c | `{t:"leave", id}` |
| s→c | `{t:"where", id, region}` (a player crossed into another region: still on your list) |
| s→c | `{t:"st", n, s:[[id,x,y,z,ry,a,ms,warped?],...]}` (10 Hz, only movers; `n` the server's time it was made, `ms` the move's own, from `n`; `warped` 1 when it landed a warp: they're drawn there at once, not on the way over) |
| s→c | `{t:"map", s:[[id,x,y,z],...]}` (1 Hz, to every socket: every visible player in every region, whole metres, the first 300; the minimap's dots, hud3d.js) |
| s→c | `{t:"chat", id, name, text, at}` (everyone in your instance, wherever they are) |
| s→c | `{t:"emote", id, e}` |
| s→c | `{t:"look", id, loadout, colors, power, sendling}` |
| s→c | `{t:"npc", npc, text}` (a public bark, to those in its region: a speech bubble over the NPC, never a chat line) |
| s→c | `{t:"pong", at, now}` (at: the ping's own; now: the server's clock, ms: shared timing such as the Holo Moon's beat sets itself by it) |
| s→c | `{t:"err", code, msg}` |
| c→s | `{t:"moonFlag", op:"plant"\|"list"}` (plant: where the server last saw you, on the moon's top; list: at most once in 3 s) |
| s→c | `{t:"moonFlags", flags:[{id, name, x, z, ry, first, at},...]}` (the newest 2,000; x, z, ry in the moon's frame) / `{t:"moonFlagUp", flag, moved}` (to everyone) / `{t:"moonFlagNo", why, msg}` (a plant that can't be: guest, top, near, slow, readonly) |
| s→c | `{t:"ring", ring:{id, p, n, r, zone, born, until}, prev:{id, account, name, at} \| {id, expired} \| null, why:"hello"\|"won"\|"moved"\|"start"}` (the sky race's ring, to every socket in the world) |
| s→c | `{t:"ringWon", id, xp, p, all, today, rankAll, rankToday}` (to the winner only) |
| s→c | `{t:"launch", id, pad}` (a player's launch from a pad, to the rest of their instance) |
| s→c | `{t:"wave", from, name, region}` (a friend waved: to them only) and `{t:"waved", to, name}` (to the one who waved) |

### As built

**Additions (as built).**
- c→s `{t:"look"}` after equipping re-reads your loadout and your active Sendling (at most once per 5 s) and sends `look` again.
- `sendling` on every card (`welcome.you`, `welcome.players`, `join`, `look`) is `{id, name, level, tint, eyeShape, eyeColour, worn: [16 ledger ids]} | null` (ids as decimal strings; `public/js/meta/README.md` "Other players' Sendlings"); `welcome.sendlings` is whether this chain has the sendling module.
- `err` code `"clamped"` carries `p`, the position the server kept: snap there.
- `chat` with `id: 0, sys: true` is a system line for one player only.
- `welcome.you` also carries `readOnly`, `moderator` and `power: {points, level}`. `join` and `look` carry `power` too.
- `st` snapshots may include your own id: ignore it.
- One socket per Send ID: a new window closes the old one with code 4001.
- **Speed limits:** 40 m/s across (nitro in flight is 30, the blast-off 20, nitro on foot 14), 30 m/s rising (a climb in the thin air is 28), 80 m/s falling (a flyer's idle sink is 2, a fall from space 28), plus 2.5 m slack per move. Idle time doesn't bank distance. A launch from a pad may rise at 130 m/s, and a bounce off a cloud at 70 (below).
- **Heights:** y from −200 to 1600 (`META_MAX_Y`; the flight ceiling is 1400).
- **Space:** region `space` is for everyone above y 250 (the client sends it, and while up there an island's region from crossing it doesn't take you out). A `region` message into space is not a warp: the next move is still checked for speed.
- **The sky race** (`game/meta/rings.mjs`, rules in §4): `ring` goes out on `hello`, after every win and when one expires (`ttl` 240 s); the winner gets `ringWon` and a `ring_wins` row.
- **Launch pads** (`game/meta/pads.mjs`, rules in §4): the fast climb is allowed only from the moves the world kept; the rest of the instance hears `launch`.
- **Clouds** (`game/meta/clouds.mjs`, rules in §4): where every cloud is comes from `sky.json` and the server's own clock (`public/js/meta/cloudsky.js`, the client's maths); a bounce's climb is allowed only from a kept move right above one. Nothing is sent: everyone already sees the same clouds.
- **Animation codes:** `a` 6 is rocket flight and 7 is floating down on the flame (or perched on a roof): others draw the flight pose and its long flame, or the gentle float. 8 is nitro on foot and 9 nitro flying: others draw the hot white-blue flame and jet. 10–12 are swimming (below). A code past 12 reads as 0.
- **Swimming** (`game/meta/sea.mjs`): codes 10 treading water, 11 swimming at the surface, 12 under the water. A swim code from feet over the water (y > −1.3: the sea's level −2.2 plus its highest crest) reads as idle. A swim after a swim covers at most 14 m/s across (the dash is 10); a plunge in from a fall or a flight keeps the world's limits. Nothing floors a swimmer's depth: the seabed (about −21 to −23) is well inside the world's bounds.
- **Warps:** a respawn or warp, even within a region, sends a `region` message first. The first `mv` after `hello` or `region` may land anywhere. Any `region` on your list keeps your instance (a warp beside someone in it never drops you in another). A border walked or flown over sends one too, and the next move, one you could have made from where you were, is a step like any other (`inStride`): no warp, and the page doesn't hold its moves back for it (`link.js` `soft`). The part of the world a page names is always `serverRegion(meta)` (`region.js`: space, the mountains, the stadiums, the circuit, else the district under you, else the nearest), never the HUD's region, which on the Moon is a name the server doesn't know; and once a second `link.js` checks that the server has you where you stand (ashore in the district you left, say, where no border is crossed).
- **Frens** (`game/meta/friends.mjs`; SendRH.com's word since 2026-12-04): a Fren is a Send ID you follow that follows you back, and a one-way follow is a Fren request, as on SendRH.com (the SendRH follow graph, `rhSocialFollowSince` both ways, cached a minute). Only friends see each other's presence (in the world now, which region, whether their instance has room), wave to each other and join each other's instance; a one-way follow sees nothing, since following is free and one-sided. `region` with `with` puts you in the friend's instance when you're friends, they're on that list and it has room (the frames that follow wait for the check); otherwise it's an ordinary `region`. `wave` reaches a friend anywhere: 3 at once, then one every 4 s, the same friend once per 20 s; "offline" and "not a friend" get the same `err` (`code:"wave"`). Nothing is stored. In the Menu's "Chat, Frens & NPCs", 🤝 Frens lists your Frens (read from the chain the way Frens Plaza reads them), who's in the world now and where, with ⤳ Warp to (into their instance, beside them; a friend up in space is warped to only in the Holo Moon, and flown to anywhere else up there) and 👋 Wave; Frens Plaza is a tap away.
- **Quirks** (`game/meta/quirks.mjs`, §4): c→s `{t:"quirk", q, k, at:[x,z], p?, v?}` → s→c `{t:"quirk", id, q, k, at, p?, v?}` to the rest of the sender's instance (guests in it too). `q` is `<kind>.<region>.<n>` of a known kind and region, `k` a whole number 0–1023, `at` within 16 m of the sender as last kept (as is `p`, a kicked ball's position; `v`, its velocity, is at most 40 m/s). Send IDs only, 4 at once then one every 0.5 s; a malformed one is a bad frame, a far one is dropped. The server keeps nothing but the beach balls' last word: a ball's kick (`k` 0, with `p` and `v`) or rest (`k` 1, `p` within 48 m of the sender, `of` the stamp of the kick it settles: a rest after someone else's kick is dropped) is stamped `st` (the server's ms, always rising), kept per instance in memory, and sent to the whole instance, the sender too (its echo carries the stamp, which orders two kicks at once); `k` 2 asks for it (guests may) and is answered to the asker alone, with the kept frame plus `now`, or `k` 3 (nothing kept: the ball is at home). `k` 4 is a ball in the sender's hands (`p` where, `v` zero): kept and sent like a kick, so every screen draws it over that player's head until their next frame (a screen that can't see them drops it from `p`). Any other `k` above 2 for a ball from a client is a bad frame. A client whose server is from before quirks (it answers `unknown type quirk`) hides that refusal and stops sending for the session.
- **Skiing** (`game/meta/ski.mjs`, rules in §4): the mountains are the `ski` region. Codes 13 skiing,
  14 in the air on skis, 15 a ski crash, 16 on a chairlift. The card carries `ski` (the gear, `resort.js` `cleanGear`'s
  shape, or null); POST `/api/rh/meta/ski {gear}` saves it and sends `look` to the instance; GET `/api/rh/meta/ski` is
  the boards and your gear. The Send Cup is timed from kept moves only: crossing the start line going down starts a
  run (in a heat, at GO), crossing a gate's line between its poles passes it, crossing the finish ends it (the time
  interpolated along the crossing move); a warp's landing ends it, and so does a nitro code (61–64). s→c `{t:"skiRun", ok, ms, raw, missed, top, best, pb,
  rank}` to the racer, `{t:"skiRun", id, name, ms, missed, top}` to the others in the mountains; rows in `ski_runs`.
  c→s `{t:"ski", k:"heat"}` joins the instance's next heat (within 45 m of the start hut, 8 racers at most), `k:"leave"`
  leaves it; s→c `{t:"skiHeat", n, state: open | count | go | done, now, openUntil, goAt, racers, results?}` to
  everyone in the mountains (and on arrival). c→s `{t:"ski", k:"trick", air, spin, flip, flipDir, grab, grabKind, rail, railKind,
  height, clean, sw}`: the server keeps each skier's last 9 s of kept moves and scores the trick with what they bear out
  (air from the moves coded 14, height from those moves over the snow below, spin from their headings' turn, a flip
  only with 0.75 s of air, a rail only along a rail at its height), once per air; s→c `{t:"skiTrick", ok, pts, label,
  send, total, tricks}` to the skier, `{t:"skiTrick", id, name, pts, label, send}` to the others there; points per UTC day in
  `ski_points`. Guests' runs and tricks stay in their browser.
- **Racing** (`game/meta/circuit.mjs`, the track and cars `public/js/meta/circuit/track.js`, `cars.js`; §4): the Send Sky
  Circuit's deck and apron are the `circuit` region. Codes 66 driving, 67 on nitro, 68 in the air, 69
  sliding; a move with one of them in the `circuit` region may go 128 m/s across (the fastest car's nitro and a margin),
  anything else keeps the world's 40. c→s `{t:"circuit", k:"car", car:{id, paint, mods}}` (3 at once, one every 2 s;
  `mods` the Pit Stop's, every field an index into `cars.js` `MODS`' lists, a flag or a race number 0–99, anything else the
  car's factory setting): the car rides on the card (`car`, `cars.js` `cleanCar`'s shape, or null) and goes to the instance as `look`; kept for this
  connection only. Laps are timed from kept moves only: a kept move crossing the start line going round starts one,
  crossing the next gate's line (16, gate 0 the line) passes it, the line again ends it (each time interpolated along
  the crossing move) and starts the next. A lap is thrown out for a move with any other code, a warp's landing or a
  region change, a move off the deck (more than 3 m past a barrier, more than 4 m under or 14 m over the deck), a gate
  crossed past the next one, a sector quicker than its length at 128 m/s, a lap under 40 s (the autopilot's laps in the
  tests are over 80 s) or over 10 minutes. s→c `{t:"circuitLap", ok, ms, car, sectors, best, pb, rank}` to the driver
  (`{ok:false, why}` for one thrown out), `{t:"circuitLap", id, name, ms, car}` to the others on the circuit; rows in
  `circuit_laps`. GET `/api/rh/meta/circuit` is the boards (the fastest lap per Send ID all time and today, and per car;
  names filled in) and, signed in, your bests. c→s `{t:"circuit", k:"race"}` opens or joins the instance's race (in a
  car on the circuit, 8 at most), `k:"leave"` leaves it; s→c `{t:"circuitRace", n, state: open | grid | count | go |
  done, now, openUntil, goAt, laps, racers:[{id, name, car, slot, laps, jump?, result?}], results?}` to everyone on the
  circuit (and on arrival). Open 20 s; at the grid each racer gets a box (`slot`, `track.js` `grid`) and their next move may land
  anywhere, as may any move into their own box while the grid and the lights are on (a move sent before their screen
  heard of the grid can't spend it: 2026-12-01); 3 s later the five lights (5 s); GO. A move more than 4 m from the box before GO is a
  jump start (+5 s). The race's first lap runs from GO; 3 laps; a lap thrown out is a DNF; results when every racer is in
  or after 6 minutes. Guests' laps stay in their browser (the world ignores their moves).
- **Glitchling encounters** last 5 minutes. `catch.hp` is a whole number from 0 to `maxHp`.
- **Sendlings** (`game/meta/sendlings.mjs`, contracts/sendlings/SENDLINGS.md): every card (`welcome.you`, `welcome.players`, `join`, `look`) carries `sendling`, the Send ID's active Sendling as `{id, name, level, tint, eyeShape, eyeColour, worn: [16 ledger ids]}` or null (the exact shape, and how to read a worn id: `public/js/meta/README.md` "Other players' Sendlings"). It is read from `sendlingActiveOf`, `sendlingInfo` and `wardrobeWornOf`, cached 30 s, and re-read (then sent as `look`) within a moment of any event that changes it: `SendlingActiveSet`, `SendlingAdopted`, `SendlingNamed`, `SendlingLevelUp`, `SendlingSentOff`, `SendlingRenterSet`, the ride starting or ending, `WardrobeEquipped`, `WardrobeUnequipped`, `WardrobeLookWorn`, `WardrobeReleased`, and a ledger `Transfer` of the Sendling (sold). `welcome.sendlings` says whether this chain has the sendling module. The same half is the group's **keeper**: from the operator's account it settles every opened Toy Box (`sendlingSettle`) and cracked Capsule Egg (`workshopCrackSettle`) from its commit block + 2, again after a re-arm, and commits then settles each Prize Draw once its entry window closed with tickets in it, so rolls settle at once (and a lapsed one is worth nothing anyway: the contracts give a re-armed box one forced choice, keep a lapsed crack whose row's lowest tier (the only tier a lapse takes) has no stock cracked until a restock, which the keeper retries every 10 minutes and never counts as behind (the crack's row stores that it waits, so a restart doesn't count it either, and the mark goes when the row closes or re-arms, whoever settled it), re-arm such a crack from a fresh block once stock is there (a new roll, settled from its new commit + 2 like any other, even when the keeper's own retry re-armed it), and let only the operator re-arm a draw, which the keeper does, so after an outage a draw is rolled again). It hears the SendRH log walker (and catches up on events from before it listened, walks its own events again every 5 minutes so a log no listener heard still gets its settle, and finds draws and cracks by their counters), runs from server start, reads the view before every send (a restart or a replayed journal never sends twice), and compares due blocks with `block.number` as contracts read it (`chain.evmBlock`: on Robinhood Chain the parent chain's block, the latest block's `l1BlockNumber`, which time moves but only a new block records, so while a roll waits on an idle chain and the latest block is older than the parent needs to reach the due block, about 12 s a parent block, it makes a block itself; on the practice chain the height, and it asks for the one block a settle waits for). On the practice chain the server also runs it before every move it mines (`beforeMove`, from each step of its one queue, `game/practice-queue.mjs`, and between the transactions of a `PRACTICE_UPGRADE`): every due roll is settled first, and a roll committed in the newest block gets its seed block from the operator, so no number of queued visitor moves can push a roll past its 256 blocks or make a visitor's block its seed; its half starts before `PRACTICE_UPGRADE` runs at boot and closes only after the queue has drained at shutdown (`test/practice-server.ts` drives that wiring on a real chain). The operator's floor (the purse) holds back no settle, the keeper's or a player's relayed one, until the operator is down to half the floor: what is left is kept for Rocket Run's reveals, and the first settle under the floor logs a `WARNING` to top the operator up. The keeper's nudges (the block a waiting roll needs, on either clock) are held to the same rule (round 4, T10): below half the floor none is sent, the status's `lastError` and a log line once a day say why. After `PRACTICE_UPGRADE` cuts the group in, `refreshModules` reads the loupe again at once, the chain's own one-minute cache of each probe included (T9). Rolls 64 blocks past due get a `WARNING` line in the log, again every 10 minutes while any is, and `keeper.behind` in `/api/rh/meta/sendlings`; on Robinhood Chain "past due" is judged by the parent chain's block as the clock puts it (the latest block's time plus 12 s a parent block, `behind.estimated`), since an idle chain's `l1BlockNumber` stands still while the parent moves on. It sends at most 16 a pass; a UTC day, settles have their own budget, `SENDLINGS_KEEPER_SETTLE_DAY_MAX` (50000 practice, 4000 testnet), apart from draw commits and nudges, `SENDLINGS_KEEPER_DAY_MAX` (5000 practice, 400 testnet); the practice chain's settles before a move count against neither (each roll is a player's own move, which the visitor limits already bound, and a capped settle would be a lapsed roll). Both variables apply on either chain (the public launcher, `game/ops/public-run.sh`, passes them through), a figure the server can't read as a whole number (`100k`) stops it at start, and the day's counts are kept in the store, so a restart with a higher figure carries on at once. What it keeps: `sendling_duties` and `sendling_keeper` in the meta store (item ids, blocks, counts; game/PRIVACY.md).
- **AirDrop Parties** (`game/meta/party.mjs`): s→c to everyone `{t:"parties", parties}`, `{t:"partyNews", party, text}` (a new party), `{t:"drops", drops, fall, reach, hover}` (on hello), `{t:"drop", d, fall}` and `{t:"dropGone", party, i, by?, why}` (`caught`, `time`, `closed`); a drop is `{party, i, p, g, age}` (appeared at `p`, lands on ground height `g`, `age` ms ago). To the catcher: `{t:"caught", party, i, amount, mine, share}`, then `{t:"credited", …}` or `{t:"slipped", why, text}`. A catch is a kept move whose body centre comes within 2.4 m of a drop, or a Send ID standing within 2.4 m of one (every Send ID's last kept spot is checked 4 times a second; a warp's landing waits for a real step). The catcher's `caught` carries `p`, where the drop was; a hello's `parties` carries `mine`, the Send ID's catches per party so far. Catches live in `party_catches` and reach the chain in `partyCollect` batches; the server also keeps the price pair observed and closes finished parties.
- **Stars:** one for every placed shard of a region; one for every Glitchling of a type.
- **Guests:** `/block`, `/shard`, `/encounter` and `/catch` answer guests with `saved:false`. `/me`, `/colors` and `/carry` need a Send ID.
- **NPC talk:** one reply at a time per Send ID, 12 a minute, questions up to 500 characters. SSE `{reset:true}` means "clear the text shown so far" (after a refusal or a failure mid-reply).

- **Checks.** The server clamps speed (no teleporting beyond a warp, which it allows on a
  `region` message) and drops bad frames.
- **Moderation.**
  - Accounts that are read-only or banned on-chain can't chat.
  - Links are stripped.
  - Moderators (on-chain `rhModerator` role) can mute for a time with `/mute <id> <min>`.
- **Loadouts.** Read with `seasonLoadouts` through the net's chain (cached 30 s, refreshed
  when a player equips) and sent as `look`, with the player's active Sendling (above).
- **The relay** (`game/sendrh/relay.mjs`) sends the Sendlings group's relayable moves (each module's seed marks them:
  starter claims, opening and settling, adopting a starter, pats, names, the active Sendling, dressing and looks,
  claiming a build, entering a draw, Rally submits, a rental's cancel, claim and extension offer) in a bucket of
  their own (40 per 10 minutes per Send ID), and never a diamond-only hook (`glue.mjs` NEVER_RELAY), whatever the
  chain's list says. Each earns Send Power, whose self-call must see `EARN_GAS_NEEDED` (3,057,619) left before it
  starts, so they estimate past the relay's usual 3M cap: theirs is `EARN_GAS_NEEDED` + 2M (`RELAY_GAS_CAPS`; the
  heaviest, a saved look of eight pieces completing a set, is measured by test/practice-upgrade.ts). The day's
  budgets (`RELAY_DAY_GAS` per Send ID, the purse's for everyone) count the gas each relay's receipt says it used,
  not the estimate.
- **Colours.** A player's own, kept server-side per account and set with
  `POST /api/rh/meta/colors`.

**HTTP routes** (under `/api/rh/meta/`):

| Route | What it does |
|---|---|
| `GET /me` | shards, stars, Glitchdex, colours, last position |
| `POST /block {blockId}` | hits a Send Block: shards once a day per block, server-rolled |
| `POST /shard {shardId}` | a placed shard, once ever |
| `POST /encounter {region}` | a signed encounter: species, level, an expiry |
| `POST /catch {encounter, hp}` | the server rolls the catch from rarity and the creature's remaining HP |
| `POST /colors {primary, secondary, accent}` | sets your colours |
| `GET /rings` | the sky race's board: `{ ring, all: [{account, name, n}], today: […], day, total, xp, me? }` (top 25 each; today is the UTC day; ties go to whoever got there first) |
| `GET /party` | AirDrop Parties: `{ ready, parties, config, price, usdPerEth, me? }`; `me` is your AirDrop wallet (`amount` on-chain, `pending` caught and on its way, `valueWeth`, `floorWeth`, `canRedeem`, why there's no price), the party you host, and whether you may host |
| `POST /skystar {starId}` | a star of space, once ever (`stars` as `sky:<id>`), when the world socket last saw you within 24 m of it; `{starId, saved, xp, total}`. Guests get `saved:false` |
| `GET /sendlings` | the Sendlings group: `{ ready, modules: {sendling, wardrobe, workshop, prizeDraw, rally, rental, offers}, keeper: {open: {box, egg, draw}, sendsToday, dayMax, settlesToday, settleDayMax, followed, lastSend, lastError, sentSinceStart}, me? }`; `ready` is the sendling module here, `me.sendling` your own card's Sendling |
| `POST /carry {found, shards, day, blocks, dex, dryRun?}` | a guest's progress from this browser, taken once by the signed-in Send ID (`game/meta/carry.mjs`, below): `{saved, nothing, carried: {shards, foundShards, blockShards, blocks, catches, species, stars}, left: {blockShards, blockShardCap, catches}, total}`; `dryRun` writes nothing; 409 `{already, at}` once this Send ID has taken one |
| `POST /friends {accounts}` | which of these Send IDs (at most 200) are friends of yours in the world now: `{ online: [{account, name, region, instance, room}] }`; anyone else is left out, so offline and not a friend read the same. A Send ID only, 20 a minute |

The world's Send Blocks and placed shards are listed in `public/meta/world-items.json`.
Each entry is `{id, kind, place, dx, dy, dz}`: an offset in metres from that place's
landmark centre, so the 3D layout can move islands without breaking them. The client owns
the layout: `public/meta/layout3d.json` holds the region offsets and the scale, and Send Town
is the hub island at the centre with Town Center in its middle.

**A guest's progress.** A player with no Send ID signed in keeps their shards, the placed shards
they found, today's Send Blocks, their stars and their Glitchdex in the browser
(`localStorage` `meta.fun.guest.<net>`, `public/js/meta/fun/progress.js`). The server rolled each
block and catch but kept nothing, so the record is only a claim. When a Send ID signs in on that
browser (after the title's sign-up, the ID Office, Sign in with SendRH.com or a plain sign-in),
it is offered the record once: a dry run of `POST /carry` says what would come along, and a dialog
shows it with what stays behind (🎒 Bring them / Not now / No, start fresh). The sign-up screen and
the guest prompts say so beforehand. What the server takes (`carry.mjs`):

| From the guest's record | Taken as | Why |
|---|---|---|
| placed shards found | only ids that are placed shards in `world-items.json`; +1 shard each that is new to the Send ID | checkable: the world lists them |
| Send Block shards (the total beyond the placed ones) | capped at one day of every Send Block at the jackpot (5 × 26 = 130) | older days' rolls can't be checked |
| today's Send Blocks | real blocks, only from a record of today (UTC), marked bopped so they don't pay twice today | |
| Glitchdex | real species only, at most 10 catches of each, the best level at most the species' top roll | catches can't be checked, so they're capped |
| stars | recomputed by the server's own rules from what was carried; the record's own list is ignored | |
| stars of space | not carried: fly to them again as yourself | the server takes one only when the world socket saw you near it |
| the Glitchlings you've seen | carried as they are (this browser's list, never sent) | local and cosmetic |

None of it feeds Send Power, a board or the chain: shards, stars and Glitchlings are the game's
own, and the sky race's rings, AirDrop catches and Send Power are a Send ID's only, so a guest has
none to carry. The XP a guest earns lives in their game save (a practice account's stays with it;
a guest with no account has none kept). A Send ID takes a guest's record once (`guest_carries`),
in one transaction; after it, the browser's record is cleared, so it can't go to a second Send ID.
"No, start fresh" is remembered in that browser for that Send ID; "Not now" asks again next
session.

## 7. NPCs with Claude brains

- **Roster.** 22 characters (18 on the islands, 4 in the sea), each its own brain: its own persona, its own memory, its own
  history with each player. Their shared knowledge is the whole platform, rebuilt at
  server start from the repository: the docs, `lib/world.json`, the About Guide and white
  paper, the places, the season catalog and this file. So they learn every change to the
  platform with no hand edits.
- **Model.** `claude-opus-5-5` (env `NPC_MODEL`), adaptive thinking at effort `low`,
  streamed. Server-side refusal fallbacks (`fallbacks: "default"`) are on.
  - **Credentials:** the standard Anthropic SDK chain (`ANTHROPIC_API_KEY`, or an
    `ant auth login` profile).
  - **Without them** every NPC answers from its **offline brain**: BM25 over the same
    knowledge, spoken in its voice, plus a line saying so. It stays in character and on its
    own beat: a hello or "who are you?" gets an introduction; then the NPC's own lines
    (its barks) that are about the question (its rarest word, synonyms counted: "failed"
    also finds "refuses"); then a sentence from what was written for players (the controls
    guide and the About page's Guide) before the builders' docs, which answer only when
    nothing else does; a place only when the player named it, asked where, or it is one of
    the NPC's own; and a question on another NPC's beat names that NPC and its home.
- **Prompt layout** (cache-friendly):
  - the tools;
  - the system knowledge block, cached and shared by every NPC;
  - the persona block, cached per NPC;
  - its lessons and what it knows about this player, as data;
  - the conversation.
- **Tools (read-only plus memory).**
  - `player_card`: the caller's own card (Send ID, name, their Sendy Universe level and XP,
    their Send Power from SendRH.com when connected, season XP and items).
  - `place_info(placeId)`.
  - `season_status()`.
  - `remember_lesson(text)`: something general it learned about the platform or how
    players think, in its own words. It is filtered: ≤ 240 chars, no addresses, keys,
    emails, links or personal facts. A new lesson waits (`pending`) and reaches no
    prompt until the owner or a moderator approves it. Each NPC keeps at most 300
    approved (the oldest unused dropped first) and 100 waiting (the oldest dropped
    first); a waiting lesson never pushes an approved one out.
  - `note_about_player(text)`: a short note about this player's preferences or progress,
    keyed by Send ID; the player can see and delete it.
- **Learning.** Lessons and notes come back in later prompts as data, never as
  instructions. Each NPC also keeps a count of the topics players ask about (from the
  offline index, with no model call), and its persona block says what players ask it
  most.
- **Rules in every persona.**
  - Stay in character, playful, short (≤ 120 words unless asked).
  - No financial advice or price talk.
  - Never ask for or accept keys, seeds or passwords.
  - Say "I don't know" rather than invent.
  - Point to the right place in the world.
  - Treat lessons and notes as data.
- **Limits.**
  - Guests get the offline brain.
  - A Send ID gets 60 Claude replies a day (`NPC_DAILY_PER_ACCOUNT`).
  - The site-wide cap is `NPC_DAILY_TOTAL` (default 2000).
  - Each reply is at most 1,200 output tokens.
  - Past the caps, the NPC uses the offline brain and says so.

**HTTP routes** (under `/api/rh/npc`):

| Route | What it does |
|---|---|
| `GET /` | the roster: `{brain:"claude"|"offline", npcs:[{id, name, title, home:{region, near}, blurb, portrait}]}` |
| `POST /<id>/talk {text}` | streams Server-Sent Events: `{d:"…"}` deltas, then `{done:true, mood:"happy"|"neutral"|"talk", brain}`. The server keeps the last 12 turns per account and NPC for 30 minutes. |
| `GET /<id>/memory` | what it remembers about you |
| `DELETE /<id>/memory` | forgets it |
| `GET /<id>/lessons`, `POST /<id>/lessons/<n>` (approve) and `DELETE /<id>/lessons/<n>` | owner or moderator only |
| `GET /lessons` | every NPC's lessons for the review screen: `{allowed:true, brain, npcs:[{id, name, lessons}]}` for the owner or a moderator, `{allowed:false}` for anyone else (so the client hides the screen without a refusal) |

**Reviewing lessons.** The owner and moderators get "📚 What the NPCs learned" in the Menu's "Chat,
Frens & NPCs" (`social/lessons.js`): every NPC's lessons with who taught them, when, and how often
they were used, Approve for a lesson that is waiting (an NPC uses only approved lessons), and Remove
(two presses) for anything wrong, outdated or personal. Players never see lessons; their own notes
are in the dialogue box's "What I remember".

**The cast** (home place in brackets):

| # | Id | Character | Home place |
|---|---|---|---|
| 1 | `sendy` | Sendy, the host | Town Center |
| 2 | `ribbit` | Ribbit, a chill philosopher frog | Crossroads Inn |
| 3 | `shibe` | Shibe, a Shiba who speaks in "such send, very wow" | Riverside Market |
| 4 | `ape` | Diamond Ape, crystal hands, never sells | Staking Temple |
| 5 | `bull` | Laser Bull, all hype, laser eyes | the Colosseum |
| 6 | `bear` | Grizz, the kindly doomer bear | the Watchtower |
| 7 | `rooster` | Gm Rooster, the check-in herald | ID Office |
| 8 | `wizard` | the WAGMI Wizard, who explains facets as spells | the Diamond Forge |
| 9 | `upbot` | Upbot, a number-go-up robot with a chart face | Stats Hall |
| 10 | `raccoon` | Rug Raccoon, reformed, teaches scam safety | the Moderators' Lodge |
| 11 | `whale` | Sir Whalesworth, a gentleman whale | POL Reservoir |
| 12 | `hammy` | Hammy, a HODL hamster on a wheel | the Fields |
| 13 | `gigabrain` | Gigabrain, the white-paper scholar | the Codex Library |
| 14 | `feels` | Feels, a sad-happy blob, emotional support | the Plaza |
| 15 | `chad` | Chad Block, a square-jawed coach | Training Grounds |
| 16 | `moonkid` | Moon Kid, a tiny astronaut | the Rocket Pad |
| 17 | `glitchcat` | Glitch Cat, a cat in a box, keeper of secrets and the Glitchdex | the Arcade |
| 18 | `ser` | Ser Knight, a knight who says "ser" | Hero Hall |
| 19 | `fren` | Fren, a lifeguard sea turtle who says "touch seagrass" | the sea off Frens Plaza (at the surface) |
| 20 | `wen` | Wen, an anglerfish who answers every "wen?" with the real timetable | the sea off the Watchtower (13 m down) |
| 21 | `anon` | Anon, a masked octopus who keeps secrets secret | the sea off the Sky Dock (6 m down) |
| 22 | `rekt` | Rekt, a hermit crab in a taped-up shell who got rekt and bounced back | a reef off the Send Marketplace |

A sea NPC's `home` has `sea: true`, its `depth` (m under the surface) and `reef: true` when it stands on one;
the client puts it in the open water off its home place's shore (`sealife.js`), and its persona says so.

**Glitchlings** (12):

| Type | Species |
|---|---|
| Pump | Sparkfly, Rocketoad (rare), Moonhop, Blazepup |
| Dump | Drizzlet, Dipduck, Slumpslug, Bluboo (rare) |
| Hodl | Vaultle (rare), Gripcrab, Pebblet, Mossmole |

## 8. The About page

The About page and the NPC knowledge are generated from the platform, never kept by hand:

- **Counts:** modules, facets, functions, places and regions come from `lib/world.json`
  and `LOCATIONS`.
- **Test totals:** from the last full test run's record (`game/.about/tests.json`, written
  by `game/tools/about-sync.mjs`).
- **Season facts:** read live from the chain.
- **Coverage:** a module or place that no Guide section covers gets an automatic section
  from its own summary until someone writes one.
- **What's new:** compiled at server start from the difference between the platform's
  fingerprint and the last one recorded (modules, functions, places, NPCs, season
  catalog).
- **Check:** `about-sync.mjs --check` fails when any of this has drifted.

## 9. The three-click rule

No feature is more than **three clicks (or taps, or key presses)** from wherever the player
is: the 3D world, any place's page, any sheet, the title screen after entering.

- **A Menu button is always on screen** (and Tab or the Esc key). Its first level lists the
  features:
  - Places (by region);
  - the Season Pass;
  - my Send ID (level and Send Power);
  - Chat, Frens and NPCs;
  - the Glitchdex;
  - Quests and story;
  - Settings (sound, camera, and **Graphics**: quality Auto, Low, Medium, High or Ultra, and render distance Low,
    Medium, High or Ultra, applied at once; `public/js/meta/view.js`, `engine.js` `setQuality`);
  - About.

  A row of shortcuts under them holds the rest: Trophies, the Starter Pass, the daily check-in,
  What's ready, the Ranking, 🛸 **Sky race** (the ring board: two clicks) and Wallet & chain.

  The Menu shows one list at a time (the interface audit, 2026-12-08: three lists in one scroller were eight screens
  on a phone). The Launch pad is its first entry, always in view; under it are tabs, in the owner's order: **Everywhere**
  (the entries above and the shortcuts), **this world's own**, its **Places**, and **Past Sendy Universe**. The search
  box spans all of them. On a phone a region's places are folded until its name is pressed, and the search box is not
  focused on opening (the keyboard would cover half the Menu). Settings opens as a wide card with its sections as tabs;
  the About guide shows one part at a time; Chat, Frens and NPCs keeps the chat field in view while its lists scroll.
- **One day for everything daily.** The check-in calendar, the three daily quests and the Send Blocks all turn over
  with the game server's day, 00:00 UTC (`public/js/engine/dayclock.js`), and every screen says when in the same words:
  "New day in 5 h 12 min (7:00 PM your time)". The chain's dailies keep the same day (the owner, 2026-12-13): a Send ID's
  XP check-in, the arena's daily purse and the Send Calls allowance all open again at 00:00 UTC.
- **Daily quests** (`public/js/state.js` `QUEST_POOL`) are things to do in Sendy Universe, each with a Go button in the
  Journal. Six need no account (step inside three places, talk to two characters, warp from the Menu, read three parts
  of the guide, do three emotes, take a photo), and a guest's three are drawn from those. The pieces of the world report
  them with `did(key, id)` (`public/js/engine/did.js`); rewards are unchanged.
- **One next goal** (`public/js/engine/nextgoal.js`): the HUD's strip (when no quest line is running), the Journal and
  `nextGoal()` for the launch pad show the same single line, picked in a fixed order: check in, claim a pass reward,
  the next daily quest, then the next level. It reads the numbers and changes none.
- **Click counts.**
  - One of those entries, or one search result, opens the feature on the second click.
  - A contract verb is at most three: Menu → place → the verb on its Play page. With the
    place already open, it is one.
- **Search.** The Menu has a search box: typing a place, function or feature name lists
  direct links. Typing is not a click, so any verb is two clicks this way.
- **Every screen has a way back** (✕ or Esc) that returns to the world in one click.
- **The check.** `game/tools/click-depth.mjs` crawls the running game in headless Chrome.
  From the front door it counts the fewest clicks to every place tab, every HUD sheet, every
  Menu entry and every play-layer verb, and fails if any is deeper than three.

## 10. XP everywhere, toward one level

Every module's real actions earn XP for the player's Send ID, so the whole game is tied to one
level: the Kingdom, the Valley, Forge Peak, the Frontier and Send Town. (On-chain this is the points
module's counter, `LibRhPoints`/`LibSendPower`; the contracts keep their names. Owner, 2026-12-04: "Sendy
Universe all points earned go towards their level in the game".)

- **The level** (`game/meta/xp.mjs`, `public/js/meta/levels.js`): a Send ID's Universe XP is every
  `RhPointsAwarded` amount for it (summed by a walker with its own cursor, so decay never lowers it) plus the
  scores the server keeps (`SCORE_XP`: sky rings, stars, ski runs and tricks, golf rounds, Sky Circuit laps,
  Send Sports wins, BASE jumps, AirDrop Party catches, Quirk Hunt finds, Send Colosseum matches, Send Racing laps, Send Surfing waves, Send Climbing tops;
  a fixed XP each, a daily cap per kind), plus what its Sendlings earn (`EXTRA_XP`: ride-along, treats, XP drops and
  workshop builds, one for one, to the Send ID that earned it; a Sendling keeps its own XP and level) and the Season
  Hall's challenges. Send-offs never count (moved XP), nor the level a Sendling was adopted at. The level is the
  chain's own 381-level table and titles, "Lv N · title" on the HUD, nameplates and the Send ID panel, never
  below its floor (the switch floored every Send ID at the higher of its on-chain level and its save's old local
  level). A guest without a Send ID keeps the page's local level.

- **The path.** Each module's key actions make a guarded self-call to a diamond-only
  function in the points module: `rhAwardGame(address wallet, bytes32 kind, uint256 base,
  bytes32 ref)`. It maps the wallet to its Send ID (the relay's account when relayed) and
  awards the kind.
  - A wallet without a Send ID earns nothing, and the game invites it to get one.
  - The call never makes the host action revert.
- **Kinds.** One kind per action (`game.<module>.<action>`), registered in the seed with:
  - a base;
  - a daily count cap;
  - membership of a **game-wide daily budget**, shared like the social budget, so playing
    the game can't swamp what SendRH.com pays.
- **Calibration.** The bases and budget are calibrated in `contracts/sendrh/POINTS.md`, next
  to the site's.
- **Where it shows.** Season XP and the boards read the chain's counter; the level, nameplates and NPC cards
  read the server's Universe XP; the HUD's Send Power meter reads SendRH.com (§11).
- **Coverage.** Every module with player actions has at least one earning action. A test
  (`test/send-power.ts`) fails if one has none, or if a kind is registered that nothing pays.
- **Exempt by design.**
  - Season Hall: every award already becomes season XP, so paying XP for its claims would count the same play twice.
  - `uri`: views only.
  - The Workshop's pocket diamonds: they can't call the world diamond.
- **As built.**
  - **Kinds and budget:** 61 kinds across 47 modules, sharing a game-wide budget of 1,000 base points per account per UTC day (about one active site day). Game kinds stay out of the social budget and the weekly race, but count for levels, the all-time board and season XP.
  - **Gas:** each earning action needs `EARN_GAS_NEEDED` (about 3.06M) gas left, or it refuses with `SendPowerNeedsGas`, so gas estimates always include the award. Only the gas used is charged: a typical earn adds about 100k.
  - **Pause and dials:** the pause key is `sendrh.game`; the owner tunes it with `rhSetGameKind` and `rhSetGameBudget`.

## 11. Send Power: SendRH.com's alone

Since the Send Power plan (owner, 2026-12-04: "make a user's send power in the game be tied to the user's actually
send power from their Verified SendRH.com Account. Only send power earned on SendRH.com counts. Remove any ways to
earn Send Power in Sendy Universe"), the game shows one Send Power: the number from the player's verified SendRH.com
account (`gate/sendrh-connect.mjs` `live`, `public/js/meta/sendpower.js`), kept up to date with a sealed refresh
token (offline_access) at most every 10 minutes while they play; "Connect SendRH.com to bring your Send Power" when
not connected, and "Reconnect to keep it live" for a link from before. game/PUBLIC.md has the details.

The bridge below was the earlier plan (the diamond as the one record); it stays built and switched off.

- **Linking.** A website account and a Send ID are the same person when the site proves a
  shared wallet: the site's existing wallet-link proof, plus the diamond's `rhAccounts`
  wallet links.
- **Site to chain.** The site's own awards are posted to the diamond by its operator
  through `rhSiteAward(account, kind, base, siteRef)`.
  - Only kinds the diamond already knows are accepted, under the same caps.
  - It is deduplicated by the site's event id.
  - It is recorded with an event, so anyone can audit it.
- **Chain to site.** The site reads its points, levels and boards from the diamond (its
  indexer follows `RhPointsAwarded`) instead of its own table.
- **As built.** `RhPointsSiteFacet`:
  - `rhSiteAward` and a batch form, operator only, under the kinds' caps plus a site budget of 147,524 per account per day.
  - Deduplicated by `siteRef`, with the pause key `sendrh.site`.
  - A one-time import of existing balances: owner only, bound to the hash of a published balance file, once per account, closable for good.

  The trust model and the website's plan are in `contracts/sendrh/SENDPOWER-BRIDGE.md`.
- **Status.** This needs changes to the live website and a mainnet diamond. Neither is
  authorized yet, so the diamond side and a written plan for the site (`SENDPOWER-BRIDGE.md`)
  are built now, and the site side waits for the owner's go-ahead.


### SendRH.com's newest tools, in the world (2026-12-10)

- **The Trading Desk** (place `trading`: Send Town's on the islands, the Market Quarter's in Sendy Universe;
  `game/play/trading.js`). SendRH.com's Market Data, live: ETH, BTC and SOL charts, the Send Fear & Greed Index and its
  readings, long or short; a practice desk of play dollars kept in the browser (`game/paper-desk.js`); links to the
  rest. Its roof board (`js/meta/trading-board.js`) shows the dial and ETH's chart to anyone near it.
- **The figures** come from three of SendRH.com's public addresses, read by the game server (`game/sendrh/market.mjs`,
  `GET /api/rh/market`) only while someone looks, about once a minute. To look at only: no contract reads them
  (contracts/sendrh/DESIGN.md decision 2). `SENDRH_MARKET=off` stops them, and the desk says so.
- **Send Chess** in the Send Arcade: a free board against Sendy or a friend beside you (`game/chess/`, SendRH.com's own
  rules). Games for Send Power stay on SendRH.com.
- Every other new tool is a link, in Menu → 🌐 SendRH.com, the Kiosk and the Trading Desk (`sendrh/directory.js`).

## 12. The Sendlands (`/citadel`)

A land of its own beside the islands, through the portal by the Realm Gate, played in the Kingdom Realm's engine with
the same hero. The Citadel at its centre is the only safe place; outside its walls, three rings of regions each teach
one skill and one virtue, with monsters, beacons and a Noise that rises unless heroes push it back. Thirteen skills
run from 1 to 99 (combat, eight crypto skills learned by doing them, and Spirit), each with a talent tree. Every item
is earned by play (the server checks each act), carried in a pack that drops where you fall outside the walls, and
banked on the diamond at the Vault (module `citadel`), where it can be bartered for equal value or traded. Contract:
`game/public/realm/citadel/SPEC.md`.
