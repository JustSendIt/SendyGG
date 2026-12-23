# The Sendy World Kit

Every player can build a world of their own from the pieces of Sendy Universe, with no code. They can keep it private, publish it for anyone to visit, and give it its own diamond on a test chain.

- **Showcases.** Two worlds made with the kit ship with the game: `/robinhoodworld` and `/arbitrumworld`.
- **The hub.** It is at `/worlds`.
- **The reports queue.** It is at `/admin`, for the diamond's owner and the moderators.

## Where it lives

| | |
|---|---|
| `public/js/kit/format.js` | The world document and its one sanitiser, `normalise(doc) → { doc, problems }`. The server, the page and the tests all use it. |
| `public/js/kit/catalogue.js` | Every piece a world can place, by id. `kit-format.test.mjs` keeps it the same as `models/meta/manifest.json`. |
| `public/js/kit/layout.js` | Builds a document's islands, bridges, spawn and portals into the layout world.js reads. It uses the same smooth-field islands as `layout.js`. |
| `public/js/kit/dress.js` | Gives each island its biome's ground and plants, in the world's own colours. |
| `public/js/kit/build.js` | The kit's own procedural buildings: castle, tower, hall and the rest. They come in two styles, "rounded" and "ribbon". |
| `public/js/kit/land.js`, `install.js` | Mount a world as a land (world.js `setLand`) and bring it to life: pieces, characters, portals, the quest loop and the screens. |
| `public/js/kit/editor.js` | The no-code editor, inside the world it edits. |
| `public/js/kit/draft.js`, `start.js` | Describe your world: words → a plan of real pieces → a laid-out world, and the "Describe it" / "Start blank" chooser. |
| `public/js/kit/survey.js`, `undo.js` | The walkthrough's steps, and the editor's undo history. |
| `public/js/kit/helper.js`, `meta/kitbrain.mjs` | Ask Sendy, and the server's brain for drafts and questions. |
| `public/js/kit/overview.js` | The editor's view from above: the whole world framed, pan and zoom, footprints and the snap grid, back down to play. |
| `public/js/kit/thumbs.js` | The palette's pictures: each piece drawn once in the world's colours, cached. |
| `public/js/kit/hub.js` | `/worlds` and `/admin`. |
| `public/js/kit/progress.js` | How far a visitor is through a world's quest. It is kept in the browser, and on the server for a Send ID. |
| `meta/kitworlds.mjs` | The server half, at `/api/rh/meta/kit`: worlds, publishing, reports, takedowns and progress. |
| `public/meta/kit/*.json` | The showcases. Each file's name is its address: `robinhood.json` is served at `/robinhoodworld`. |

## Addresses

A world's address is one word, its slug followed by "world". The slug is the letters a–z of the world's name when it was made, 3–20 of them. Examples are `/robinhoodworld` and `/pixelparkworld`.

- If a name is already taken, letters are added: `pixelparka`, then `pixelparkb`.
- `/sandboxworld` is the guest's draft, kept only in that browser (localStorage). "Keep it" turns the draft into a world of their own, once their SendRH account is verified.
- Some slugs are never given out: `sandbox`, the showcases' slugs, and `format.js RESERVED`.
- No page of the game's own ends in "world" except `/world`. `kit-format.test.mjs` keeps it that way.
- A world opens in its editor through `history.state.kitEdit`. Editing never changes the address.

## The document (version 1)

A world is data, never code. Everything below is checked by `normalise`:

- Unknown keys are dropped.
- Numbers are clamped.
- Colours must be `#rrggbb`.
- Text is plain. Control and direction-override characters are removed, and the page draws text only with `textContent`.
- Links must be `https://` to a real host name. A link is refused if it has user:password@, a port, an IP address, localhost, or a look-alike international name (`xn--`).
- Portals lead only to one of the game's own pages or to another world.

```jsonc
{
  "kit": 1,
  "name": "Pixel Park",                 // ≤ 40 characters
  "slug": "pixelpark",                  // set by the server when the world is made
  "about": "…",                         // ≤ 280
  "theme": {
    "style": "rounded" | "ribbon",      // the kit buildings' shapes
    "sky": "auto" | "day" | "dusk" | "night",
    "music": "title" | "forge" | "valley" | "kingdom" | "arena",
    "weather": "none" | "drizzle" | "rain" | "storm" | "snow" | "fog" | "windy" | "overcast",
    "accent": "#ccff00", "trim": "#ffffff", "trim2": "#…", "ink": "#…", "paper": "#…",
    "building": "#…", "roof": "#…",     // kit buildings' walls and roofs (a piece's tint and tint2 win)
    "water": "#…" | null,               // the sea far below the islands, or none
    "ground": { "top": "#…", "lip": "#…", "rock": "#…", "rock2": "#…", "road": "#…" }   // over the biome's
  },
  "islands": [{ "id": "home", "name": "Home", "x": 0, "z": 0, "r": 42, "biome": "commons", "plants": "lush" | "some" | "none" }],
  "bridges": [["home", "east"]],        // islands that touch (closer than 3 m) are one island
  "spawn": { "x": 0, "z": 16, "ry": 180 },
  "objects": [{
    "id": "hall1",                      // [a-z0-9]{1,12}, unique across objects and npcs
    "kind": "building" | "prop" | "kit" | "creature" | "portal",
    "ref": "castle",                    // catalogue.js
    "x": 0, "z": -20, "y": 0, "ry": 0, "s": 1,   // metres; degrees (front +z); scale 0.25–4
    "label": "Invest Hall", "tint": "#…", "tint2": "#…",
    "act": { "type": "read" | "link" | "talk" | "portal" | "diamond", "title": "…", "text": "…", "url": "https://…", "to": "worlds" }
  }],
  "npcs": [{ "id": "guide", "name": "Robin", "look": "sendy", "x": 4, "z": 8, "ry": 200, "lines": ["gm!", "…"] }],
  "loop": {
    "title": "First steps", "intro": "…", "done": "…",
    "steps": [{ "id": "s1", "title": "Talk to Robin", "text": "…", "target": "guide", "do": "visit" | "read" | "link" | "talk" }]
  },
  "banner": "…",                        // the showcases' "unofficial" line: set by the game, never by a player
  "diamond": { "net": "local" | "testnet", "address": "0x…" }   // the world's own diamond (the Diamond tab)
}
```

### Limits

| Item | Limit |
|---|---|
| Document size | 256 KB |
| Islands | 24, each 10–90 m in radius |
| Bridges | 48 |
| Pieces | 400 |
| Characters | 40, each with up to 12 lines |
| Quest steps | 40 |
| Coordinates | ±420 m |

The quest loop runs its steps in order, and the first step not done is the current one. Each step happens at a piece or a character:

- "visit" counts when you get within 4 m.
- The other kinds count when you press E there.

The quest card points the way, and a beacon stands over the step's target.

## Server rules (`meta/kitworlds.mjs`)

- **Who makes worlds.** Making a world (a remix too) and publishing one are for verified SendRH.com members.
  - Verified means SendRH.com says a wallet of theirs passed its holder check (`send.verified`). The game hears yes or no, never which wallet or how much it holds. The gate asks it on a trip of its own with one box to tick (`?only=verified`), and keeps the answer (`gate/sendrh-connect.mjs verifiedOf`).
  - Everyone else sees one line and one button, the next thing to do (`public/js/kit/verify.js`): sign in, connect, tick the one box, or verify on SendRH.com. Anyone can still use the sandbox, look around and visit.
  - When nobody can say (SendRH.com or the chain doesn't answer), the page says to try again in a moment. Nobody is called unverified for an outage.
  - Worlds already made stay up, and their makers still edit, hide and delete them.
  - Community worlds and the house worlds keep their own rules. @send is never held back, and a game on your own machine asks nobody.
- **Slots and saving.**
  - Each Send ID gets three slots.
  - Every save goes through `normalise`.
  - A player can't set a world's banner or notice.
  - Limits: 30 saves a minute, 10 new worlds a day, 10 publishes a day.
- **Publishing.** A world stays private until published. Publishing is open unless the server is started with `KIT_PUBLISH=0`, which keeps every world private.
- **Reports.**
  - Anyone can report, guests included: one report a visitor a world, five a day.
  - A world with five open reports that count drops off the list until a moderator looks. A report counts when it is from a Send ID the game has known three days, the first for that world from its network that day. Every report, counted or not, is in the moderators' queue.
- **Takedowns.**
  - The owner and moderators (`facts.isOwnerSession` / `isModerator`) can take a world down, put it back, or dismiss its reports.
  - A taken-down world answers 410 to visitors. Its maker keeps it privately and sees why it came down, but can't republish it.

## Castles, fountains and contained lands (`public/js/kit/castle.js`, `water.js`)

**Castle pieces.** These are medieval kit pieces anyone can place (`catalogue.js CASTLE`):
- curtain walls (20 m and 12 m), round and square towers, a gatehouse, a keep, a great hall, a chapel;
- a well, stairs to the walls, a drawbridge, a banner and a notice board.

**Their proportions** are those of real castles:
- walls 2.8 m thick and 11 m to a walkable wall-walk, with battlements, machicolations and arrow slits;
- towers 17–19 m;
- a keep 24 m tall, with corner turrets and a forebuilding;
- a gatehouse with a raised portcullis.

**The materials** are worked out per fragment, so there are no textures:
- ashlar stone in courses with offset joints and mortar, varied block by block, weathered toward the ground;
- slate in rows, planked timber, iron, cloth.

**The world's own colours:**
- `theme.stone` and `theme.slate` (a piece's `tint` and `tint2` override them);
- `theme.style`: "rounded" gives round towers with conical roofs, "ribbon" square towers with battlemented tops;
- banners carry the world's `ink` as their field and its `accent` as the charge.

**Fountains** (`catalogue.js FOUNTAIN`): a tiered fountain, and a long rill with jets, cascades and a pool.
- Water surfaces have animated ripples, glints and a Fresnel sheen; falling sheets and jets stream foam.
- Spray rises where the water lands (`fx.js`), and the "fountain" sound bed plays from the spot (`ambience.js`). Both run only near the camera.

**Rooms** (`catalogue.js ROOM_REFS`, `castle.js ROOM`): a castle's ranges, built against its curtain as real ones were.
- Each is 14 × 12 m outside. Its back wall is the curtain itself: 11 m to the wall-walk, machicolated and battlemented outside. A lean-to slate roof runs down to a 6.2 m front wall with a wide arched door (3.8 m) and a lancet either side.
- A 3.2 m door in each side wall, set toward the front, so rooms placed side by side (14 m apart, turned the same way) open into each other and are walked through along their fronts. Leave open ground at the end of a row (a passage round a corner), so no side door leads into a wall.
- Each kind is furnished for what it teaches: a hall, a gate hall (a passage through the back wall, its portcullis raised), a counting house, a treasury, a strongroom, a guardroom, a map room, a library, a forge, a workshop, a council chamber, a chapel, and a fountain room (a lavabo with the fountains' own water and sound).
- A lectern stands in the middle of each; its step or link is done there (the room's spot, 0.6 m in front of it). The room's name is over its door.
- In a world, a room's roof lifts while you're inside, the minimap's chip names the room, a step's arrow leads to its room's door ("m to its door") and then to its spot, and the quest card's **Rooms** list hops you to the courtyard (the spawn) or any room's door.
- Raise a ward with **terraces** (22 × 20 m, 4.8 m high), reach it by **flights of steps** (5 m wide, twelve 0.4 m steps) and line its edges with **parapets**; place rooms on it with `y: 4.8`.
- Nothing grows inside the rectangle a castle's rooms make (its courtyard and the passages round its corners).

**`theme.land: "contained"`.** The world is one land standing in the water at the Universe's sea level (−2.2 m). Its edge is its own ground (`layout.js kitEdge` asks the colliders), so nobody walks or flies off. A drawbridge's deck counts as ground.

**The showcases** are laid out by `tools/kit-castles.mjs`, which takes each world's words from its file by place id:
- Every place a quest goes is a room, in the quest's order, and every room you're taught in is one. You arrive in the courtyard, 10 m out from the gate hall, the rooms all round you.
- **Robinhood World:** a concentric castle on a lake, in daylight. An outer ring of sixteen round towers with the Neon Gate and the Water Gate; inside it a quadrangle of eighteen rooms round one courtyard with its tiered fountain (Bodiam's plan), round towers at its corners. The quest goes round from the Welcome Room beside the gate to the Water Gate in the middle of the north range; the rooms past it lead back to the gate. Limestone and dark slate.
- **Arbitrum World:** a keep-and-bailey castle on a highland. A lower bailey with a rill running down it and rooms along its south and west sides; stairs up to the upper ward on its rock (terraces), rooms down both its sides and the Council Chamber before the great square keep. One loop: the west rooms, up the west stair, across the ward, down the east stair. Granite and blue slate.
- Portals stand where no way between the spawn, the rooms and the stairs passes (walking through one leaves the world).
- The house worlds take their files again until someone builds on them live (`kit_community.seed`).

## Quests, judged (`kitworlds.mjs step`, `progress.js`)

For a Send ID, every quest step is judged by the server:
- it must be the world's next step for them;
- they must stand at its place in the world's own document (`reachOf`: half its footprint, scaled, plus 12 m, more for a piece made bigger; or 6 m from a character). `kit-reach.test.mjs` builds every castle piece and fountain to check that a press at its door is always within reach;
- it must come at least 3 s after their last step.

**The browser** sends the steps one at a time, in order, with where the player stood when they did each. After "a moment" (429) or a dropped connection it sends the same step again. A step the server refuses takes the quest back to the server's record (`kit-progress.test.mjs`). For a Send ID the server's record is the truth; a guest's quest stays in their browser.

**XP** is paid only in a house world (the game's own: Robinhood World and Arbitrum World), and never to anyone who can build it (its admins, co-admins, the owner, moderators). In a world you can edit you could put every step at your feet, and the position is what the game reports, so a step there proves nothing. In a house world the server also times the way: a step is taken no sooner than the walk from the last step's place (the spawn, for the first) would take at the world's top speed (40 m/s), counted from when your Send ID opened the world, so a page that only posts each step's coordinates waits as long as the walk.
- Each step pays Universe XP the first time (`xp.mjs` `kitStep`, 10 XP), and a world's whole loop pays once (`kitQuest`, 100 XP), both within the daily caps.
- Players' and communities' worlds judge their quests the same way and keep the record, without XP.

**Progress** can be set only through judged steps. A judged record starts with `"#"`, and a record the browser once kept for itself isn't counted. Only the world's current step ids are kept, plus `"*"` once the loop is finished. `kit-quest.test.mjs` walks both castle quests start to finish by these rules.

## Community worlds (`meta/kitcommunity.mjs`, `public/js/kit/collab.js`, `together.js`)

A world that a community builds together.

**Who gets one.** A SendRH community (`contracts/sendrh/COMMUNITY.md`, the Community Halls place) that is live and at **level 10** can open one world. Level 10 is 1,154 community XP, from `rhCommunity(id).level` on the chain the world is on. The community's founder opens it, or a moderator does, from /worlds ("Community worlds"). It is private until its admins publish it.

**Who builds.** Roles are read on-chain and cached for a minute:
- **Admins:** the founder, the diamond's owner, the moderators, and up to 5 co-admins. The founder, the owner or a moderator names co-admins, and a community's co-admins must be its verified members.
- **Editors:** the admins, plus the community's verified members (`rhCommunityMember(id, a).verified`, meaning they hold its floor now).
- **Everyone else** plays the world once it's published, and can report it.

**The house worlds.** The showcases (`/robinhoodworld`, `/arbitrumworld`) are the first two community worlds. They are seeded once from their files into `kit_worlds` with account 0. No token community stands behind them, so the level gate doesn't apply. Their admins are the owner, the moderators and their co-admins. They can't be taken down; their edits are undone instead. Their banner is never edited away.

**Editing together:**
- The editor sends small edits, one thing each (`collab.js diffDocs`): a piece, a character, an island, a quest step, the steps' order, a bridge, the theme, the quest's words, the spawn, or the name. They go out a quarter second at a time.
- The server applies them in order through `normalise()` (`applyEdit`). Different things never overwrite each other; on the same thing, the later edit wins.
- Every page polls `op=changes&since=<version>` every 2 seconds. It never applies an edit over one of its own still on the way, or over one the server already has after it.
- A thing you have selected that someone else changes says who did.
- "Building now" names the editors seen in the last 12 seconds.
- **The History tab (`kit_edits`):** every edit, with who made it, when, and its before and after.
  - A member undoes their own edits (if nobody has changed the thing since).
  - An admin undoes anyone's, all of one member's ("Undo all by"), or rolls the world back to a point.
  - Undo is a new edit too, so the history only ever grows. The last 5,000 edits are kept.
- **Locks:** admins lock islands (`i:<id>`), the theme (which also covers the spawn and the name) and the quest. A locked part's edits are admins' only (`collab.js lockOf`).
- **Limits:** 120 edits a minute per member, 40 per request.
- **The 💎 tab isn't here.** A diamond belongs to one wallet.

**Rehearsed live (local, public mode).** Two Send IDs built Robinhood World at once, one at 390 and one at 1280:
- Each saw the other's piece within a second.
- Both showed as building.
- The History named each edit's builder.
- No console errors.

## A world's own diamond (`public/js/kit/diamond.js`)

The editor's 💎 tab gives a world its own ERC-2535 Send diamond. It starts with the Send diamond's core (Cut, Loupe, Ownership, DiamondInit), and the player adds facets.

**What the starting kit holds:**
- **The Cutting Lab's practice gem** (`ExampleFacetA`). It is already deployed on the practice chain, so adding it is one cut.
- **Four no-code templates** (`templates.js`): Counter, Guestbook, Points (owner-only awards) and Quest stamps. Each keeps its data at its own ERC-7201 slot (`kit.<world>.<facet>`). Every function name starts with the template's own word, so none clashes with the core's functions.
- **The player's own Solidity.** One file, no imports, compiled in this browser by solc 0.8.34, the diamond's version.
  - The compiler is the official WebAssembly build, `public/vendor/solc/soljson-v0.8.34+commit.80d5c536.js`. Its sha256 is `c8649f8d…11d8`, as binaries.soliditylang.org publishes; `kit-diamond.test.mjs` checks it.
  - It runs in `solc-worker.js`, a worker served under its own CSP: `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'`. It can't fetch anything or open a socket, and it has no page, cookies or wallet.

**Testing on the practice chain:**
1. `game.js forgePocket()` creates the player's pocket diamond in one transaction, from the server's practice account for them.
2. Each facet is deployed and cut in, after a check that none of its selectors is already in the diamond.
3. Its first read must answer.
4. Its bytecode hash goes into `diamond.tested`.

Every function can be tried from a form built from its ABI.

**Going live on Robinhood Chain Testnet:**
- It runs from the player's own wallet (EIP-6963, Robinhood Wallet first) on chain 46630 only.
  - The wallet is moved to 46630, or the chain is added to it, first.
  - A wallet on mainnet (4663), or on anything other than 46630, is refused before anything is sent.
  - The chain is checked again before every transaction.
- Every transaction first shows a sheet headed "Robinhood Chain TESTNET (46630)" saying it uses test ETH only. Only then does the wallet ask.
- **Cost in transactions:** the core takes 5 (the four parts, then the diamond, owned by the wallet). Each facet takes 2 (deploy, then cut).
- **What goes:** only code whose hash passed on practice. A template is rebuilt from its words. Your own code is kept in the browser it was tested in.
- **What's never used:** the server's keys and the owner's deployer keys.

**The Diamond Hall.** A piece whose action is `diamond` shows visitors the world's diamond: its addresses, the testnet explorer (after the leaving step), and a form for every function in the facets' stored ABIs.
- Reads go through the game's gated RPC.
- Writes go through the visitor's practice account, or their own wallet on the testnet.
- The document keeps only plain ABI types (no tuples), at most 32 functions per facet and 8 facets.

**Rehearsal.** The testnet path was rehearsed end to end against a local Hardhat node started as chain 46630 (`npx hardhat node --chain-id 46630`). The wallet was an in-page EIP-6963 test stand-in, using `playtest.mjs --bypass-csp --init <wallet>`.
- The run made 9 transactions, each behind its testnet sheet.
- The resulting diamond had the wallet as owner and 5 facets in its loupe, and its facets answered through it.
- A wallet left on mainnet was refused with nothing sent.

## Editing from above (`public/js/kit/overview.js`)

Opening the editor (your own world, or a community world you can edit) eases the camera up over the whole world, and leaving it eases back down behind your Sendling.
- **The framing** comes from the world's real bounds (`worldBounds`: every island, every piece's turned footprint up to its top, the characters and the spawn). `frameView` fits all of it into the part of the canvas the panel leaves free: left of the side panel on a wide screen, above the bottom sheet on a phone (the top bar is above the canvas). The view looks north, about 60° down, with its own 55° field of view. Folding the panel or resizing the window frames it again, unless you've moved the view.
- **Drawn simply:** no fog, no plants, every room's roof off, every piece however far, each piece's footprint outlined over everything, and the names of named pieces. The quest card, the nameplates up close, the prompt, the controls' hint, the crosshair and the touch kit step aside (`html.kit-overview`).
- **Placing, no extra step:** one click on an item in Add arms it, and every click or tap on the world after that places one, until you click the item again, press Esc, right-click, or press Stop. On a phone a tap places and a drag still pans. A see-through ghost of the piece, at its real size and facing, follows the pointer with its footprint and the half-metre grid it snaps to. It turns red where it can't go (`whyNot`): past the world's edge, off the land, or into another piece (one's middle inside the other's footprint with their heights overlapping, so side by side and one on another are fine). A click there places nothing and says why. Dragging a picked piece shows the same red and leaves it where it was.
- **Palette pictures** (`public/js/kit/thumbs.js`): each item shows a real render of the piece in this world's colours, drawn once with the game's renderer into a render target (`kit.model(o)`: install.js builds the piece with no colliders) and kept in memory and in Cache Storage (`kit-thumbs-1`, a week). Landmarks use their own place pictures.
- **From above:** tap a piece or character to pick it, drag the picked one to move it, drag anywhere else to pan, and use the wheel or a pinch to zoom where you point. WASD or the arrows pan too. ⤢ shows the whole world again, 🔍 Zoom to it goes in on the picked piece, and 📍 moves an island or where visitors arrive.
- **Colours:** every colour in the editor is the game's colour wheel (`colorpick.js`): each piece's own colours (a portal's ring too), the world's accent, trim, walls, roofs, stone, slate, ground, sea and sky colour (`theme.skyColor`: the day's sky leans to it, `install.js tintSky`). Turning the wheel shows the change at once without recording it (`show()`, the latest only, one build at a time); finishing the pick is one change that undo takes back.
- **The piece you're working on is see-through (69%)** while it's picked or being placed (`fade.js`: its own materials copied for it alone, so the real piece shows, red where it can't go) and back to 100% when you let it go (`kit.focus`). New pieces' materials are compiled before they're shown (`compileAsync`).
- **No black frames:** the auto lag handler (meta/engine.js) used to resize the canvas right after a frame was drawn, which wiped it, so heavy edits flashed black. A new look now goes in before the next draw (`engine-tier.test.mjs`); `tools/kit-stress.js` places, recolours, re-themes and deletes dozens of pieces in a browser and fails on any black frame.
- **Your Sendling** waits where it stood (frozen, the world's controls held). Done, or Esc with nothing else to let go of, puts it back there. If something was built on that spot, or the ground went, it goes to the nearest free spot instead (`freeSpot`), facing where it stood.
- Every change still goes through `apply()`, so undo, history, locks and the server's checks are unchanged. Visitors and play mode never see the overview.

## Building screens, links out, pictures and the welcome board

- **A building's own screen** (`act.type: "screen"`): a title, up to 1,200 characters of words, up to 4 of the world's pictures, and up to 4 buttons. A button opens a link (https:// only), counts the quest step at that building, or plays one of the game's sounds (`format.js SOUNDS`). It's drawn as text, never markup (`ui.js screen`).
- **Links out:** a building's link, a screen's link button, or a portal to the maker's own site (`act: { type: "portal", url }`). Each one is https:// only (never javascript:, data: or http:). It opens only after the leaving step ("You're leaving sendy.gg for <domain>") in a new tab with `noopener noreferrer`; walking through an outside portal shows that step and never goes straight there.
- **Reports:** in someone else's published world, a screen and a picture each have Report. It goes to the same reports queue on /admin, where a report naming a picture gets "Take that picture down" (`op: imgdown`).
- **Pictures** (`meta/kitimages.mjs`, `public/js/kit/pictures.js`): a maker with a Send ID uploads PNG, JPEG or WebP (never SVG).
  - The page draws it into a canvas of at most 1,024 px a side and sends a PNG.
  - The server reads the PNG through (8-bit RGB or RGBA only, inflate capped at what the header says) and writes a new PNG from its pixels alone, so no metadata chunk survives. At most 1.5 MB is kept.
  - Pictures live in `kit_images`, per world, with a quota of 40 per world and 60 (24 MB) per Send ID, and 30 uploads an hour.
  - They're served at `?op=img&id=` from our own origin with `nosniff`, a `default-src 'none'; sandbox` CSP and same-origin CORP; a removed one answers 410. The maker (or a builder of the world) deletes theirs, and the owner and moderators take any down.
  - Pictures go on the picture pieces (`picture`, `poster`, `picbanner`: `o.img`), on screens (`act.pics`) and on the board.
- **The welcome board** (`welcomeboard`, a new world's welcome) is a real 3D board in 10 looks (`build.js BOARD_LOOKS`: notice board, neon sign, stone tablet, hanging sign, glass panel, chalkboard, scroll, arcade marquee, herald board, billboard; all original). Each look has its own frame, face and writing colours (`tint`, `tint2`, `ink`), all on the colour wheel. Its face shows the title, the start of its words and its first picture (`signs.js boardFace`, a canvas). Walking up opens the whole of it as a screen, which reads at any width.

## Quirks, vehicles and nature (`public/js/kit/extras.js`)

- **Quirks:** all 17 of the game's quirks (`catalogue.js QUIRKS`), working as they do in Sendy Universe. `install.js refreshQuirks` mounts the game's own quirk system (`meta/fun/quirks.js attachQuirks` with the world's own `kitPlan`: no Quirk Hunt, so no hunt XP) and mounts it again when they move. A zipline's far tower stands 24 m in front of it. Picking one fades the working quirk to 69%.
- **Vehicles:** the mountain bike, motocross bike, ATV, jet ski, snowmobile and all of the Send Sky Circuit's cars (`VEHICLES`: `car:<id>` from `circuit/cars.js`).
  - The bike, motocross bike, snowmobile and ATV ride (E on, W, E off). `install.js refreshRides` mounts the game's own ride modules (`createBikes`, `createMotos`, `createSleds`, `createAtvs`) with the world's pieces as their `spots` and a stand-in for the mountains (`NO_MOUNTAINS`: summer everywhere, no plazas, trails or park). They ride the world's ground, hills included, and are mounted again when their pieces change.
  - The snowmobile rides any ground: a kit world has no snow. With no park, `createAtvs` (M.quad null) makes no Quadlands ground, map mark, Menu entry or own ATV.
  - The jet ski and the cars stand parked: riding them needs the Universe's ocean (its surface, swimming after a wipeout) and the Sky Circuit's track. A jet ski may stand on the water.
- **Nature:** the game's trees and bushes (`meta/trees.js` species: oak, birch, pine, apple, maple, cherry, shrub, azalea, hiding bush, boxwood), the islands' neon palms, crystal trees and rocks, and lily pads (`meta/sea/lilies.js`, on the water too).
  - Nature is drawn instanced: `createNature` gives one mesh per kind for the whole world, with the trees on the game's own tree material and wind.
  - A nature piece's group is empty (it's picked by its footprint); `refreshNature()` draws the set again when it changes or the ground is rebuilt.
  - 30 oaks draw in the same number of calls as 3.
- Each has its palette picture (`kit.model(o)` → `thumbs.js`, framed on its solid meshes) and its see-through ghost.
- **Hills** (`hill`, `bighill`: `kit/hills.js`): a smooth bell, built with the ground as one mesh in the island's colours. `layout.groundAt` follows it, so walking, riding and what's set down on it stand on it; a piece put there takes its height (`editor.js restand`).
- **Flower and grass patches** (`flowers:<daisy|tulip|lily|poppy|pom>`, `grass`): points in their circle (the same every time), planted by the game's own flora with the rest: `flora.js createFlora({ placed })`, `grass.js meadow.plantAt`. They're rebuilt with the ground, and never on a hill (the game's flowers stand at the island's height). Kit worlds now attach their flora (`flora.attach`), so their islands' grass and flowers draw too (they never did before).
- **Sea life** (`sea:<dolphin|orca|turtle|jelly|manta|puffer|clownfish|stingray|octopus>`: `extras.js createSea`): a school of the game's own creatures (`meta/sea/creatures.js shapeOf`) swimming a loop just under the world's water (dolphins leap), one instanced mesh per species. Only in the water.
- Hills and patches count as ground (`catalogue.js GROUNDED`): the editor's and a community world's edits rebuild the ground when they change.

## Describe it, the walkthrough and Ask Sendy

- **Starting.** A new world (only its board and guide, not yet started in this browser) offers "Describe it" or "Start blank". The World tab's "✨ Describe it again" offers it later (not in community worlds).
- **Describe it.** Up to 400 characters, then Done.
  - The server (`op: "draft"`) asks Claude for a plan held to a strict JSON schema whose every piece is a real catalogue id (`draft.js planSchema`).
  - `planOf` checks it again and links and keys are stripped. `layoutPlan` places everything: one island, twins, an archipelago or a contained land, and a walled castle when asked. `normalise` checks the whole world. The description itself is never drawn.
  - Guests, a server without credentials, the NPC caps, a refusal or a bad answer get the template builder instead (`keywordPlan`: moods and features from the words). If the server can't be reached, the page runs it.
  - The draft is one change: Undo takes it back. A key or recovery phrase is refused before anything is sent. 8 drafts an hour a Send ID, 20 a guest, one at a time.
- **The walkthrough** (🧭). Ten steps: land and water, sky and weather, buildings and rooms, screens and links, nature, quirks and vehicles, characters, the quest, the board, colours and pictures. Each frames its part from above, picks its first piece (see-through, ringed), and shows the editor's full options for it, plus a palette to add more. Back, Skip, the numbered dots and Esc work. Every change goes through undo, and leaving keeps your step.
- **Ask Sendy** (💬 in the editor's bar).
  - Sendy answers from the kit's guide, the piece catalogue, this file and the rules, with the world being edited as data (`kitbrain.mjs buildKitKnowledge`: its own block, so the NPC corpus doesn't grow).
  - An answer may carry one button: open a tab, the walkthrough, or find a piece in the palette. Sendy never changes a world.
  - Offline (guests, no credentials, the caps) Sendy answers from the same guide by BM25. 12 questions a minute a Send ID, 30 a guest.
- **Weather** (`theme.weather`): the main world's weather (`meta/weather`), held on one kind over the world's own sky.

## Testing

`meta/test/kit-brain.test.mjs` (descriptions → schema → sanitised worlds, hostile input, the offline fallbacks, the walkthrough and undo, Sendy's knowledge and read-only rule), `kit-format.test.mjs`, `kit-worlds.test.mjs`, `kit-community.test.mjs`, `kit-quest.test.mjs`, `kit-reach.test.mjs`, `kit-progress.test.mjs`, `kit-diamond.test.mjs`, `kit-showcase.test.mjs`, `kit-rooms.test.mjs`, `kit-overview.test.mjs`, `kit-images.test.mjs` (the PNG read through and rewritten, refusals, quotas) and `kit-pieces.test.mjs` (screens, outside portals, board looks, picture ids, the sky colour, catalogue ids once each).

`kit-overview.test.mjs` frames a tiny world, one out to the map's edges and both showcases on a 1280 side panel, a 390 bottom sheet (open and folded) and a whole screen. Every corner of each world's bounds, every piece's footprint at its foot and top, and every island's edge must be inside the free part, and the world must fill most of it. It also checks where a Sendling goes back to (where it stood, else the nearest free spot).

`kit-rooms.test.mjs` walks the showcases as the player walks (`tools/kit-walk.mjs`: a 0.42 m body stepping up 0.55 m at most, no jumping, never through a portal), over every piece's own solids: from the spawn through each quest step's room in order (each leg 45 m at most) and back to the courtyard; every room from the spawn; each pair of rooms side by side without leaving them.
