# Sendy's Universe: the 3D client

The game's front door is a walkable 3D world (`/world`) in Sendy's toy style:
six floating islands round Send Town, every place a landmark you walk into.
Its page opens over the paused, dimmed world, on one simple card (engine/front.js)
with Play, Workbench and Codex behind "More"; closing it puts you back outside the door. Without WebGL2 the game opens the classic
map (`/map`) instead, silently. UNIVERSE.md §4 is the contract; this file is
the map of the code and the hooks phase 2 plugs into.

three.js r186 is vendored in `public/vendor/three/` (see its `VERSION`); the
page's import map resolves `three` and `three/addons/`. No build step.

## Files

| file | what it does |
| --- | --- |
| `door.js` | WebGL2 check, the front-door choice (3D world or classic map), who owns the gamepad. No three.js: main.js, scene.js and the HUD import it. |
| `world.js` | Mounts and runs the world: the frame, doors, rings, warps, the beacon, the overlay, saving your spot. `getWorld()` returns the API below. |
| `engine.js` | Renderer, composer (scene → bloom → grade), the quality ladder, `?debug=1`. |
| `layout.js` | Where everything stands (pure maths, importable by tools). Reads `public/meta/layout3d.json`. |
| `islands.js` | Island slabs, rock tiers, neon trims, roads, bridges, the Launchpad and its warp rings. |
| `stargate.js` | Sendy Universe's portals as star gates in the Crystal Palace's crystal and gilt, each in its destination's colour; gates near each other share three instanced draws (`starGates`). |
| `portal-dest.js`, `portal-card.js` | Every portal asks first: where it takes you (`destOf`: name, world, what's there, "You'll arrive at …", the arrival picture in `img/portals/` from `tools/portal-previews.mjs`, or the view you had as you left a world that keeps your spot: world.js's back record), Go or Stay, and `createPortalGuard` (after Stay it waits till you've walked off it); world.js `askPortal`, the World Kit's portals too. CSS `css/meta-portal.css`. |
| `stop-card.js` | A ride with more than one stop asks where to first (the Sky Gondolas: ski/index.js `askStops`): every stop with what's there and the ride's time, one picked; E/Enter or a click rides, 1–6 pick, Esc or walking off cancels; world.js owns its Esc, Tab, walk-off and the hidden prompt (`meta.stopCard`). CSS `css/meta-stops.css`. |
| `standins.js` | Procedural toy landmarks for places whose GLB isn't built; the category tokens. |
| `bake.js` | Merges a GLB's primitives by surface kind (solid, glossy, glass, neon): a landmark becomes 3–8 draw calls. Its `_AO` darkens the colours; its `_Fx*` nodes and window panes merge too, carrying `fx` for neon.js's shader; its door leaves merge and `door.set(k)` slides them from the DoorOpen clip. |
| `props.js` | Instanced scenery (the factory's props when present; the palms sway in the wind), the data pillars, culled in 40 m chunks; hands each island to flora.js and its trees and bushes to trees.js. |
| `trees.js` | The trees and bushes: ten species (oak, birch, pine; apple, maple, cherry; shrub, azalea, the big hideout bush; boxwood) built from bark and leaf cards over a leaf atlas drawn in the browser, two levels of detail, one instanced draw per species per 48 m cell. The wind (flora.js's shared uniforms, the push field under bushes), a shake when anyone brushes, bumps or flies through one (`aShake` per instance), a rustle and falling leaves (one more draw, animated on the GPU). Placed with exactly the old props' draws. `meta.trees`: `stats()`, `near(x, z, species)`, `poke(x, z)`, `hideAt(x, y, z)` and `hidden` (a hideout bush hides a player standing in it: entities.js hides their name, the bush is stippled see-through for you). |
| `flora.js` | The plants: five flower species built from petals, centres and leaves (drifts, three levels of detail), the push field's feet (you, the nearest 7 others, landing rings), `meta.flora` (`stats()`, `mow(spots)`: grass and flowers cleared from under things set down later, done for the quirks' ground and the launch pads; `grassAlso(fn)`: more grass whose feet the push field feels, the Glitchlings'; `clockShift`, `pushAt(x, z)`). |
| `grass.js` | The lawn: clumps of curved blades in 10 m cells drawn as three instanced bands (near/mid/far), bent on the GPU by the wind and the push field (a ping-pong spring texture round you). |
| `wind.js` | Pure maths (node tests import it): the calm breeze and the gusts drawn from the UTC clock (every 8–40 s, a travelling front), their shader chunk and uniforms. |
| `bump.js` | Vehicles bumping into each other: every jet ski and snowmobile (parked, ridden, yours or another rider's) is a capsule as long and wide as drawn (`BUMP.shapes`, a kind each; an unknown kind is solid too); `bump(a, b)` pushes two apart and trades their momentum (bounce, rub, a turn off the middle; a parked one here moves too, another rider's is moved by their own screen); `createBumps()` is `meta.bumps`, the registry the jet skis, sleds and `entities.vehicles()` (other riders) add to. Pure maths. |
| `air.js` | A vehicle in the air, the same on every ride (pure, tested: `meta/test/air.test.mjs`): free rotation only as it's asked (`airTurn`: A/D spin, W/S flip, Z/X roll, C a grab; the throttle held on from the ground only eases the nose), what it turned and how it lands (`airTally`, `airLanding`: clean, sketchy, a crash on its nose or its side), the name and points (`airScore`), the controls' asks (`airKeys`: Z/X, or the grab with a steer) and what others see (`airShow`, `AIR_SHOWN`). Used by `sled/`, `jetski/`, `bike/` (and through it `moto/`, `atv/`) and `entities.js`. |
| `jetski.js` | The Send Jet Skis: sit-down skis moored off every island (Sendy Universe's one land: two along each district's shore, just past the beach, `shoreMoorings`) and at the course's dock (`jetski/model.js`). E rides one (`player.hooks.ride`); W throttle, Shift all of it, S brake and reverse, A/D steer, Space hops (in the air the turning is the rider's: `air.js`), E steps off. Real jet ski physics in `jetski/physics.js` (pure, tested); the Send Jet Ski Course (gates, kickers, lap clock) in `jetski/course.js`. Nitro lights the rocket boosters (`rocket.js`, shared with the snowmobiles, the motorbikes, the mountain bikes and the skiers' rocket pack in `ski/gear.js`). Others see you on one through animation codes 17, 23, 24–29 and 30 (`entities.js`). |
| `xmas.js` | Christmas (UNIVERSE.md §4 "Christmas and Sendy's Present Hunt"): the decorations in season (the Christmas trees: `xmastree.js`, candy canes, bridge lights, snowfall in a shader round the camera) and the Present Hunt's presents (`interact` "Open", a beam over each), its reveal card and the Menu sheet (`/css/meta-xmas.css`). The server half is `game/meta/presents.mjs`; the chain's is module `presents`. `meta.xmas` (state, presents, trees, firs, firsApi, clearFor, open, sheet) for tests and the console. |
| `newyear.js` | The New Year Hunt (UNIVERSE.md §4): the 14 presents (a black box with gold ribbon, a beam and a small firework over each), opening one, its reveal card, and the Menu's board of the days, hints and the prize (`/css/meta-newyear.css`). It takes the Menu's "presents" entry over from `xmas.js` the second Sendmas ends. Server: `game/meta/presents.mjs`, spots `game/meta/newyear.json`. |
| `fireworks/` | The 10-minute New Year fireworks: `show.js` (the score: parts, shells, what the lights draw, the US midnights; pure, the same everywhere), `sky.js` (every star on the graphics chip: one draw each for the stars, points, glows, lights and beams), `sound.js` (booms, whistles and crackle made in code, in 3D, late by their distance; the show's own music), `index.js` (the bar, the 🎇 chip, the invitation, the launcher on the Ascension Deck). Server: `game/meta/fireworks.mjs`. |
| `xmasdeco.js` | The rest of Christmas, on `xmas.js`'s switch (built under its decorations' group): the Crystal Palace's garlands, festoons, bows, baubles, wreaths and spire crown from its `deco` (palace.js; the rails' pedestals from palace-rail.js `lines`), festoons kept off walkways; lights and baubles worn by each tree species (`trees.js` `wear`: one instanced mesh per species on the nearest trees, bending with them) and up the palms (props.js `swaying`); each landmark's eave lights, wreath, doorway garland and lamp-post wraps from `public/meta/xmas-dress.json` (`game/tools/xmas-dress.mjs` reads them off each model's voxels), placed when its model loads. All the bulbs are one cloud of glow sprites, twinkling on the GPU (still under reduced motion), brighter at night; about 15 draws. |
| `xmastree.js` | The Christmas trees: one fir model (drooping, uneven whorls of needle sprays cut from a fir-spray texture drawn here, with coverage-keeping mipmaps; a dark core; a bark trunk), instanced and scaled per tree, shaded by the plants' material (`trees.js` `materials()`: wind, sunlight through the needles, snow only on the faces seen from above), a lighter far model for the stand-ins, glossy baubles (an outdoor sky in their reflections), a Send star on top (gold, the Send mark on a badge on both faces, glowing softly at night; on the near and the far trees), presents on a skirt, and every bulb (the bridges' too) in one cloud of glow sprites that twinkle on the GPU and warm the needles round them at night. `meta.stream` says which trees are near, far or off; about 10 draws in all. Only the trunk is solid (xmas.js; the presents are walk-round-or-onto colliders): a body in the boughs (you, or anyone near you) parts them round it (a spring per tree, `PART`, `partSpring`), shakes the tree (`trees.js`'s shake and rustle) and knocks snow off (`fx.snowPuff`); the baubles and lights ride the same motion, read by tree slot from a 64 × 3 float texture; while you're in one, the boughs between the camera and you go see-through (`SEE_GLSL`). Playtest: `game/tools/xmas-walk-steps.js`. |
| `sled/` | The Send Snowmobiles: `model.js` (the sled, its rockets), `physics.js` (track power and grip, powder, slope, ski steering, crests, landings; pure, tested), `index.js` (three parked off each ski area's plaza, `player.hooks.sled` ahead of the skis, nitro, the ski HUD's readout and pops). Codes 31–39 (`entities.js`). Made by `ski/index.js`. |
| `ocean.js`, `waves.js`, `swim.js`, `sealife.js`, `seapanel.js` | The sea between the islands (UNIVERSE.md §4 "The sea"): the water (Gerstner waves shared by the shader and the CPU, the sky's reflection, foam, the seabed and the plain floor past it, a far sea that melts into the sky in the direction you look, under-water fog, shafts, bubbles), swimming (through `player.hooks`), the sea life and the sea NPCs' spots, the Menu's 🌊 The Sea. `?sea=0` leaves it out. |
| `beach/` | Sendy Beach (UNIVERSE.md §4 "Sendy Beach"; the sand itself is `terrain.js` `BEACH`/`shoreWith`/`sandOf`, laid into the ring by `ski/resort.js` and painted by `mountains.js` and `ski/scene.js`): `layout.js` (pure, tested: where every umbrella, towel, lounger, castle, hut, palm, court, tower, rack, game and Mega Beach Ball stands), `scene.js` (the models, one InstancedMesh a kind a sector, streamed by distance; colliders), `index.js` (`installBeach` from world.js after the mountains). `window.metaBeach` (`stats()`, `goTo(deg)`). `?beach=0` leaves the things out. |
| `surf/` | Surfing (UNIVERSE.md §4 "Surfing"): `spots.js` (the twelve breaks round Sendy Beach, each a kind of wave), `wave.js` (pure, tested: the breaking waves, the kinds of break (`TYPES`: beach, point, reef, slab, giant, rollers), their random sets from the server's clock (`wavesOf`), each break's bottom and beach, `SURF_GLSL` and `surfUniforms` for the shader), `board.js` (pure, tested: paddling, the pop-up, riding, carving, airs, barrels, wipeouts, tricks), `scene.js` (the boards, the beaches, the surf patch's grid, the lip), `index.js` (`installSurf`: the breaks on Sendy Beach's waterline, the beach as ground, `player.hooks.surf`, the patch via `ocean.surfPatch`, the HUD, the Menu, others' boards; `SURF_ANIM` 86–92). CSS `css/meta-surf.css`; `window.metaSurf` for tests (`start(i)`, `toSet(tau)`). `?surf=0` leaves it out. |
| `sea/` | The deep (UNIVERSE.md §4 "The sea"): `deep.js` (pure: the floor past the islands' shelf, a distance map from the islands, `scubaNext`), `species.js` (the 19 creatures' depth bands and homes), `creatures.js` (their shapes, swim shaders and moves, the helper pod; `shapeOf(id)`), `scuba.js` (the gear on any Sendling, from `ski/wear.js`'s `measureBody`/`overSurface`), `dolphins.js` (pure: when the pod comes, asks, helps at 3×, leaves), `hud.js` (the 🐬 button and the pod's question), `reefs.js` (coral reef patches, deep corals, reef-fish schools, bait balls and lanternfish, instanced and filled only near you), `wreckspec.js` (pure: the shipwrecks' sites, hulls, rock and chest spots), `wrecks.js` (their models, solid through `ocean.addRock`), `torch.js` (the dive light: L or 🔦 under the water, a spotlight from the mask's lamp, the seabed's uTorch* uniforms, the murk thinned), `shorebreak.js` (pure, tested: the open sea's waves breaking all round Sendy Beach, `breaker` and `SHORE_GLSL` for the sea's shader; `ocean.breakerOff` where a surf break's own surf is), `treasure.js` (the Sunken Treasure's chests on the deep floor, E to open through `game/meta/sunken.mjs`, the reveal card and the treasure map; `meta.ocean.treasure`). `meta.ocean.deep`, `.creatures`, `.scuba`, `.dolphins` for tests and the console. |
| `clouds.js`, `cloudsky.js` | The clouds (UNIVERSE.md §4 "Clouds"): `cloudsky.js` is the pure maths the server shares (sky.json `clouds`: every cloud's shape from the seed, its place from the UTC clock, its top, the bounce's speed, the server's bounce zone); `clouds.js` draws them (cauliflower puff sprites made here, one instanced draw sorted back to front, lit by the day/night sky), keeps them off the camera, the ring, your star and the pads' columns, sets its clock by the server's `Date` header when the device's is off, and bounces you (player.js `hooks.cloud`): the dent, the mist, the boing. `meta.clouds`: `list()`, `topAt(id, x, z)`, `now()`, `shift` (seconds, for photos), `stats()`. |
| `sky.js`, `ambient.js`, `fx.js` | The grid sea (and the old fixed night, kept as the fallback); fireflies, motes and glyphs; dust, puffs, rings, the warp column. `SUN_DIR` is the live sun once the sky is up. |
| `../testhooks.js` (shared with the games' pages) | The tests' own switches (an autopilot, a page's insides on `window`): `expose` and `hookOf` work on a test server on this computer and do nothing on sendy.gg. Put any new hook up through them; `game/tools/test/testhooks.test.mjs` holds the games to it. |
| `hear.js`, `ambience.js` (3D sound) | Every sound with a place is heard from there (`engine/audio/space.js`: one Web Audio listener riding the camera, never more than 3 m from your head; each sound's bearing sets its gains into a ring of 8 still HRTF speakers (a moving HRTF panner clicks), equal power with a behind-muffle at low quality, 24 sounds at most, every route faded in and out; Settings → Sound "3D sound"). `Chip.play(name, { at, ref, range, id })` puts any chiptune sound in the world; `hear.js` voices the nearest other players from their animation codes (footsteps, jumps, flight, nitro, their rides' engines, fights, emotes, a chat line's ping); `ambience.js` beds (`bed("crowd" \| "surf" \| "portal", { at, ref, range })`) run only while in hearing. Node tests: `game/meta/test/space.test.mjs`; playtest: `game/tools/space-steps.js`. |
| `skyworld.js` | The sky, put together from `public/meta/sky.json` (shared with the server): `installSky()` once mounted, `update()` every frame before the key light; a failure drops it and the old night comes back (a failure in the clouds only drops the clouds). `?sky=0` leaves it out. |
| `sun.js` | Pure maths (node tests import it): the solar position (the Almanac's), sunrise and sunset, the time zone → place guess, the world's compass, how light the sky is. |
| `daynight.js` | The sun on the player's own clock: the sky dome (night, dawn and dusk with the striped synthwave sun, day, black space with a limb, turning stars), and the lights, fog, exposure and bloom that follow it. `meta.daynight`: `state`, `times()`, `setClock({ hour, date, speed, lat, lon })`, `now()`. |
| `mountains.js`, `terrain.js` | The ring of mountains round the world, its edge (two overlapping polar heightfields: ridged crests, eroded flanks, snow, haze; a floor that never lets the sea through; the rim `RING` and `clampToRing`; a sea of clouds past it; with the resort, the ski field's own snow mesh this side of the ranges, `ski/resort.js` `FIELD`); detail by quality tier, `ranges.surfaceAt` the height as drawn. `terrain.js` is their heights as pure maths (the server reads them too); under the ski areas the meshes follow their shape 45 m down (near an area's edge the field lies on its snow's ground, so the two meet with no seam). `polarWith` reads a mesh's triangles from a vertex function (the snow's edge reads the field's mesh as drawn). |
| `bike/` | Sendy's Shredlands' mountain bikes (UNIVERSE.md §4): `physics.js` (pure, tested: pedalling, brakes, surfaces, lean steering and berms, suspension, air, the air and its landings through `air.js`, `bikeScore`; any machine's numbers through `createBike({ spec })`), `model.js` (a procedural full-suspension bike: turning wheels and cranks, a barspin's bars, a tailwhip's frame), `own.js` (pure, tested: your own bike goes on only at the start, the grass at the foot of the hill, `M.bikeStartAt`; come another way and it's set down beside you), `index.js` (`createBikes`: the plaza rack, your own bike (`mount`, `arrived`), `player.hooks.bike`, lifts with your bike hung off the chair (`stash`, `hang`, `unstash`, `unhook`), the HUD, bumps, nitro's rocket behind the saddle (`rocket.js`), codes 40–49 and 65). Installed by `ski/index.js` as `meta.bikes`. |
| `atv/` | The Send ATVs and Sendy's Quadlands, the ATV trick park (UNIVERSE.md §4): `site.js` (pure: where the park is, the level pad `resort.js` puts under it in the ski field, the dirt's heights and every shape on it, the quarterpipe's vert), `physics.js` (pure, tested: four wheels, a solid rear axle, load shift, power slides and the rider's catch, two-wheeling and rolling; the air and landings are `bike/physics.js`'s on the same hull; `ATV`), `model.js` (a procedural 450 sport quad: knuckles, A-arms, a swingarm and axle, plastics, bars, a Send rocket, neon), `scene.js` (the park as drawn: the dirt, arch, gates, pennants, floodlights), `index.js` (`createAtvs`: the park as ground, on the minimap, in the Menu and one piece to the streamer; parked ATVs (`atvSpots`) and yours on the park's dirt (auto, like skis on snow); `player.hooks.atv`; nitro; bumps; codes 93–103). Installed by `ski/index.js` as `meta.atvs`. |
| `moto/` | The Send Motocross bikes (UNIVERSE.md §4): `physics.js` (`MOTO`, a 450's numbers for the bike physics), `model.js` (a procedural motocrosser: forks, frame, engine, exhaust, plastics, plates, a side stand, a Send rocket on the tail), `index.js` (`createMotos`, `motoSpots`: one row, by Sendy's Shredlands' bike rack, the only place they're parked; an env on `colliders.ground` / `colliders.push` so it rides the islands, bridges and mountains; `player.hooks.moto`; nitro lights the rocket (`rocket.js` `nitroStep`, `burn`); the engine note; codes 50–60). Installed by `ski/index.js` as `meta.motos`. |
| `circuit/` | The Send Sky Circuit (UNIVERSE.md §4): `track.js` (pure, shared with `game/meta/circuit.mjs`: the line, the deck and its bank, the apron and garage, the 16 gates, the grid; `TRACK.deckAt`, `nearest`, `wallAt`), `cars.js` (the seventeen cars' numbers and looks, `PAINTS`, `cleanCar`, `CAR_ANIM` 66–69), `physics.js` (pure, tested: `createCar`, `stepCar`, `speeds`, `autopilot`), `model.js` (`carModel(id, paint)`: the procedural cars, baked to ~15 draw calls), `scene.js` (the track, the rainbow neon, the gantry and its lights, the garage), `sound.js` (the engines' voices, live Web Audio), `hud.js` (the dash, the lap clock, a race's card, the lights, the sheet), `index.js` (`installCircuit`: walking on it, the `circuit` shard, the garage, `player.hooks.car`, laps, races, the minimap layer, travel). CSS `css/meta-circuit.css`; `window.metaCircuit` for tests (`drive(id, paint)`, `goGarage()`, `auto = true` lets the autopilot drive). `?circuit=0` leaves it out. |
| `peak/` | The Send Spire (UNIVERSE.md §4): `site.js` (pure, shared with `game/meta/peak.mjs`: the spire's solid as a never-overhanging polar table, `heightAt`, `rhoAt`, the face's frame `facePoint`/`faceNormal`/`toFace`, the ledges, the four routes' holds, bolts and anchors, the BASE exit, the landing zone, `PEAK_ANIM` 80–85), `rock.js` (the rock as something to climb and to stop on: `rockWall` puts a point, a normal and a cell of holds at any bearing and height, `solidSpire` keeps everyone out of it and answers `skis`, `byFoot`), `../../engine/climbflow.js` (pure, tested: the easy climb, its gait, leaps and grip; shared with any page that climbs), `climb.js` (pure, tested: the expert's climb, the climber's limbs, reach, load, grip, pump, chalk, stamina, dynos, a lead fall on a dynamic rope, lowering), `freefall.js` (pure, tested: drag and lift, tracking, a wingsuit, the pull, the opening, `minOpenAlt`, re-entry's `reentrySpeed`/`heatOf`), `canopy.js` (pure, tested: the canopy's flight, toggles, brakes, stall, flare, `touchdown`), `scene.js` (the granite, holds, bolts, cracks, the prow, kiosks, the haul line, the landing zone), `gear.js` (harness, shoes, helmet, chalk bag, container and pilot chute, wingsuit, the canopy; the limbs' poses), `reentry.js` (the ball of fire; `createNoiseLoop`), `hud.js` (the panels, the touch buttons, the sheet), `index.js` (`installPeak`, from `ski/index.js`: the colliders and `meta.mountainAt`, `player.hooks.climb` and `hooks.fall`, the kiosks, the minimap layer, others' gear and fire). CSS `css/meta-peak.css`; `window.metaPeak` for tests (`startFlow(at)`, `reachRock()`, `flow`, `rock`, `startClimb(id, pitch)`, `startBase()`, `toRoute(id)`, `toExit()`). `?spire=0` leaves it out. |
| `neon.js` | Neon on every vehicle: `underglow(root, { w, l, y, color })` (tubes along the sills, a pool of the colour under it), one material per colour, `setNight(k)` (world.js, every frame) brightens them all as the sky darkens. `fxify(mat)`: a baked building's idle parts (spin, bob, wave, pulse on `FX_TIME`) and a lit room behind each window pane (interior mapping), in the vertex and fragment shaders. |
| `brand.js` | The Send brand on the vehicles: `brandMats()` (the mark, SEND, the mark on an ink badge), `sticker(m, w, h)`, `plateMat(n, colour)` (a race plate); null in Node. |
| `edge.js` | The world's edge: the tops of the ski mountains (every ski area's crest from `ski/resort.js` `AREAS`, joined area to area). Under `EDGE.top` (840 m) `holdLine` keeps you this side of it (sliding along); over it, out to `RING`; `holdTop` holds a flyer up at the top out past it; `inBoundsAt` is the server's check of the same (`game/meta/world.mjs`). Pure maths. |
| `space.js` | The Send Moon (going round the world once a day; its shell solid, its top ground, low gravity, its one door on the dark side; it carries you along), the stars of space (`progress.takeSkyStar`; the Moon's Crown rides with the moon), space's own region (`meta.netRegion()`), the camera levelling out up high. `meta.space`. |
| `moonorbit.js` | Pure maths the server shares (game/meta/rings.mjs): where the moon is at any moment (sky.json `moon.orbit`: once a day, opposite the mean sun at `lon`, its far side out), `carry()` for what rides with it, and the hollow's shape in the moon's own frame (`moon.hollow`): the door's tunnel, the porch, the floor, the stage, and the `ground`/`push`/`ray` rules the colliders use. |
| `holomoon.js`, `moonshow.js`, `holomoon-sound.js` | The Holo Moon, the club inside: the dome's light show, the LED dance floor (lit under every dancer), lasers and light washes, the hologram DJ and crowd (the Sendling bake from lod.js), the Crescent, the door's tunnel and sign, confetti on the drop, the 💡 Calm lights and 🪐 Zero-G pills (Zero-G: space.js sets the gravity to 0, player.js floats you), dancing on the beat on the floor or hovering over it (you and everyone else, by the same rule on every screen). `moonshow.js` is the set as pure maths from the server's clock (the beat, the sections, the patterns, the strobe's ≤ 3 flashes a second); `holomoon-sound.js` its music (Web Audio, on the soundtrack's bus, scheduled on the same clock). |
| `rings.js`, `skyboard.js` | The sky race: the ring, its on-screen cue and minimap dot, the news line, the XP (`meta.rings`); the Menu's 🛸 Sky race board (no three.js). |
| `pads.js` | The launch pads: the pad toys, the 3… 2… 1… Send It! countdown, the scripted blast to space (`player.launch(v)`), others' launches. `meta.pads`. |
| `avatar.js` | Your Sendling (`sendling.glb` with clips, else Sendy scaled down and animated by hand); tints; items; `use(hand)` a held piece's move, `holding(hand)`, `holdsAny`. |
| `aura.js` | Sendling auras, only in the dark (fading in at dusk, out at dawn; world.js `darkness()`: the sky clock's night, a dim land with no sky, the deep sea): a soft glow round every Sendling in its own colours (`auraColors`), one instanced shell and one instanced pool of light on the ground for all of them (two draw calls), and your own point light (no shadow) on what's near you; the light goes with the shadow map (Low and Auto's last steps: the pool stands in) and sits at nothing by day. Yours goes off and on with L or a gamepad's Back, at any time (under the water the dive light with it: sea/torch.js `diveLight`), or Settings → Graphics → Your aura (`P.settings.aura`, saved, event `meta:aura`); off, its light sits at nothing (no shader rebuild), and the others in your instance draw it off too (world.mjs `aura`, the card's `aura: false`; a land's look carries it: `e.auraOff`). Your own Sendling takes only a soft share of your light (`AURA.self`, `selfLit`: a patch on its lit materials and what it wears that scales that one light within your body's reach, so nothing glares off it), and a glow fades as the camera comes in close (`AURA.near`). `meta.auras.stats()`. |
| `held.js` | What a Sendling does with each hand piece (pure, tested in `meta/test/held.test.mjs`: every hand piece in the wardrobe needs its kind): `HELD` type id → kind, `KIND` (its move, effect, colour, grip, fight style and charged skill), `MOVES` (each use's arm keys, the wrist's turn, a toss or a throw, the body's lean, hop and squash), `USE_ANIM` the codes others see (105, 106). |
| `itemuse.js` | Using what you hold on the islands (Q, pad R3, touch 🫱): the move, and at its peak its effect (sparks, a ground ring, a star bolt, a thrown copy that bounces, a sound); others see it (`remoteUse` from `entities.js`). |
| `stance.js` | The islands' fight stance (G, pad L3, touch 🥊): `combat/` installed with your own hand pieces as the weapons (`combat/weapons.js` `heldArms`) and three sparring buddies before you; put away by G, a ride, a swim or a match. |
| `stream.js` | The distance streamer (`meta.stream`): every heavy piece registers `{ at \| bounds, near, far, build, lite, show, drop, pin }`; full detail only within `near` (with a band so nothing flickers, one heavy build a frame, the rest in idle time), a merged stand-in (`liteOf`: one lit mesh and one neon mesh with the same silhouette and colours, in the piece's own frame) out to `far`, nothing past it; the quality tier (`STREAM.tierK`) and `VIEW.k` scale the radii, never under `STREAM.minNear` (45 m: no pop-in near you); `swap(root)` hides the full meshes through their layers (a module's own `visible` switches stay its own); `idle(job)` runs a time-sliced job in idle time. `stats()`, `list()`, `off()`/`on()` for tests and the console. See "Rendering and performance". |
| `npc-draft.js` | The Sendy Universe cast as every game's CPU players (owner 2026-12-04: no duplicates at one time, rotated at random): `castOf(npcs.json)` (name, colours as a Sendling, short lines), `createDraft` (the server's one pool is `game/meta/cast.mjs` `DRAFT`, shared by Send Sports, Send Racing and the Sky Circuit's NPC races: none in two matches or races at once, each draw weighted away from who played last), `lineOf`. Pure; Node tests import it. |
| `lod.js` | Distant players at lower detail: the Sendling baked once into a low-poly stand-in (vertex clustering, tint slots), every far player drawn in two instanced draws; the switch distances with their gap; the far pose. Node tests import it. |
| `player.js`, `camera.js`, `collide.js`, `controls.js` | The controller, the follow camera, the colliders, every input device. |
| `ridecam.js` | Pure: riding in Third or First person, the view's centre is the way the ride goes and a look eases back to it on a critically damped spring (`createRideCentre`, `springStep`, `returnRate`; Settings → Controls). |
| `labels.js`, `hud3d.js` | Nameplates and bubbles in page type; minimap, banner, prompt, Go ▶ card, hints, photo bar. |
| `interact.js`, `entities.js`, `bus.js` | The extension points (below). |
| `menu.js` | The always-on Menu (§9), its search, `Menu.panel()`, verb spotlights. No three.js. |
| `action-names.js` | What each action is called in the Menu's search, in plain words (never a facet's or a function's name); which functions are look-ups, found only by their exact name. A new player function needs its name here (`action-names.test.mjs`). Pure. |
| `power.js` | The HUD's Send Power meter: SendRH.com's number (`sendpower.js`). No three.js. |
| `sendpower.js` | Send Power from the player's SendRH.com account (live, reconnect, connect), the only Send Power the game shows. |
| `uxp.js`, `levels.js` | The Sendy Universe level: the game server's count of every XP (`game/meta/xp.mjs`), and the chain's 381-level table and titles. |
| `sounds.js` | Chiptune sounds through sfx.js's mixer. |
| `social/` | Phase 2a, the shared world: the world socket, other players (looks, trails, nameplates, bubbles, emotes), chat, the 18 NPCs and their dialogue box, the Menu's "Chat, Frens & NPCs" (with your friends anywhere in the world, `friends.js`, and for the owner and moderators what the NPCs learned, `lessons.js`) and "My Send ID" (colours, wardrobe). world.js starts it once mounted; `window.metaSocial` for tests. |
| `party/` | AirDrop Parties (UNIVERSE.md §4, contracts/party/PARTY.md): `index.js` (no three.js; `installParty()` from main.js) the 🎉 pill in the HUD's right column, the Menu's "AirDrop Party", the world socket's party messages; `drops.js` the falling coin toys on parachutes (four instanced draw calls, its own frame loop), the arrow to the nearest drop and the catch; `panel.js` the sheet: the parties now, 🎉 Start AirDrop Party, the AirDrop wallet and Redeem, the owner's dials. CSS `css/meta-party.css`; `window.metaParty` for tests. |
| `ski/` | The ring of mountains as ground and its six ski areas (UNIVERSE.md §4 "The mountains and the Sendy Ski Resort"): `resort.js` (pure maths, shared with `game/meta/ski.mjs`: every mountain's height, the areas (`AREAS`: frames, trails, kickers, rails, lifts, plazas, forests, snow plans), the Send Cup's gates, trick scoring, the gear's rules, the snowfall's schedule; `GROW`: every area grown 3× out and up; `DECK`: the level unloading deck at every lift's top; `LIFT`/`liftRideTime`: each lift's own line speed, a 30–60 s ride; `FIELD.meet`: the field meets each area's sides with no wall; the Send X Park: `KICKERS.SL`/`XXL` with dug landings, polyline rails (`RAIL_PROFILES`, `M.railAt`, `M.railPoint`), the superpipe (`PIPE`, `M.pipeAt`); `M.snowVertex` and `sealPatch`: the snow's grids close every seam, with the field and between patches), `ride.js` (skiing's physics and tricks, pure: the tests ski every trail with it; rails as the pros ride them: slides by stance, presses, balance, spin on and off; the superpipe's vert), `scene.js` (each area's snow in two levels of detail read back as the ground, signs and stakes, the lodge and the huts, lifts and chairs, the course, the Sky Port and the six Sky Gondolas: cables over the town and the sea, towers, docks, cabins; the Sky Port stands where `resort.js` `skyPortOf` puts it: by the Launchpad in the Playground, on the palace's Ascension Deck in Sendy Universe's spiral world), `cabin.js` (the Sky Gondolas' cabin: a rounded pod with curved glass, sliding doors, a ski rack, two benches, a palace crown of turned balusters and crystal finials, a scrolled hanger; `CABIN` its measures and the rider's seat, sized round a Sendling sat in the widest piece of every slot, `tools/cabin-fit-steps.js`; three instanced draws for every cabin), `forest.js` (the islands' pines with snow on them, in cells with levels of detail), `powder.js` (powder's depth, tracks, spray, the snowfall), `lamps.js` (the night-ski floodlights down every trail: poles, beams, glare, the pools the snow's shader draws; each trail's circuit switches on as night falls), `boundary.js` (the ski area boundary on the ridge tops, `edge.js`'s line: rope, poles, signs), `gear.js` (skis and poles or a snowboard on any avatar; the seated legs on a chairlift; `pose()` each frame), `wear.js` (the suit, hat or helmet, goggles, sleeves, pants, boots and mittens, made from the Sendling's own body so they fit: `measureBody`, `dressUp`), `hud.js` (the readout, "Send It!", the skip button on a lift or a gondola, the Send Cup's clock, heats, the Lodge card, the Menu's sheet of areas), `index.js` (`installSki`: colliders, the border on skis, `player.hooks.ski`, travel, interactions, the world socket's `skiHeat`/`skiRun`/`skiTrick`, other skiers' gear and tracks). CSS `css/meta-ski.css`; `window.metaSki` for tests (`powder.force(k)` shows a snowfall). `?ski=0` leaves it out. |
| `sports/` | Send Sports (UNIVERSE.md §4): `stadiums.js` (pure: the eight islands' spots and the Send Colosseum's, bowls, gates, fields and frames; the ground the stands make; `stadiumsOf(layout)`: which of them a world has out at sea, the Universe only the Colosseum since 2026-12-09, its sports' stadiums standing round the Flower of Life), `bridges.js` (pure: the big bridges round the ring and to the land, their walk, piers and abutments; `bridgesOf(ground, ids)` only between the stadiums a world has, and a lone one's to the land) and `bridges-draw.js` (drawn in the world's style, solid, on the minimap), `core.js` (pure: levels, ball physics, movement, inputs, odds maths), `rules/` (pure, shared with `game/meta/sports.mjs`: soccer and hockey on `goalgame.js`, hoops, tennis, volley, slugger, bowling, putt; `create`, `step`, `snap`, `result`, `liveP`, and the call card's `calls`/`call`), `scene.js` (the islands, stands, fields' markings, each sport's furniture, domes, floodlights, screens, crowds; the Colosseum's arcaded facade), `alley.js` (Strike Lanes' bowling alley: lanes with their boards, dots and arrows, gutters, ball returns, pin decks and real pins, Send masking units, overhead score screens drawn as real scorecards, settees, lights), `view.js` (matches from snapshots: athletes through lod.js `createCrowd`, gear, balls, pins; the cameras), `kits.js` (home and away wear per sport cut from the baked Sendling: shirts, trim, numbers, shorts, socks, shoes, caps, helmets, skates), `sound.js` (the matches' 3D sound: touches, officials, players, PA, a crowd round the stands; every voice made fresh), `index.js` (`installSports`: colliders, the sea, the `sports` shard, the minimap, a kiosk at each stadium opening its sport's page, the Menu's sheet). The games are on each sport's own page (`public/sendsports/`, `js/sports/main.js`, by party code over `/api/rh/sports`). CSS `css/meta-sports.css`; `window.metaSports`. `?sports=0` leaves it out. |
| `sendlings/` | Your avatar is the Sendling your Send ID plays as (contracts/sendlings/SENDLINGS.md): `index.js` (no three.js; `installSendlings()` from main.js) reads it from the chain and hands it to the social layer, the 🧸 pill in the HUD's right column, the Menu's "My Sendling"; `hud.js` the 👕 Slots bar under the pill (its sixteen slots and its Pocket while you steer); `dress.js` `dressAvatar(avatar, { loadout, colors, sendling }, token)` draws any player's look; `look.js` the tint pack, the eye kit and the wardrobe pieces on the rig (TRAITS.md's recipe); `fit.js` how two pieces that would cross go on together, one moved out or scaled a little (nothing comes off or hides), and how far a back piece stands off a top (`models/wardrobe/fit.json`: `clip.py` and `fitsearch.py` in `assets-src/blender/wardrobe/audit/`); `panel.js` the sheet; `stats.js` every Sendling's stats (the Sendlands' thirteen skills with what it wears raising them, its start level, base Shine and Frenship: contracts/sendlings/SENDLINGSTATS.md; its element, gear tier and skill tree from `elements.js`, its element gear drawn by `elementgear.js`: contracts/sendlings/ELEMENTS.md) for the sheet, the Sendling bar, the launch pad and the wardrobe list; `thumbs.js` the ten choices' pictures; `chain.js` the reads and moves; `data.js` the pure rules: the sixteen slots and their masks (node tests import it). CSS `css/meta-sendlings.css`; `window.metaSendlings` for tests. |
| `land/` | Land mode: other worlds on this engine, one page each (`world.js` `setLand(spec)`, `routes.js` `LANDS`, `main.js` `LAND_SPECS`; between worlds the page reloads; a tile is a metre). `layout.js` (`landLayout`, `landEdge`, `blockedRects`: a land's layout, edge and walls from its tile grid; pure), `map.js` (the minimap's ground and the Menu's map), `presence.js` (a room on the realm socket: players as Sendlings, chat). The Sendlands (`/citadel`): `sendlands.js`, `sendlands-install.js`, `host.js`, `combat.js`. The Kingdom Realm (every area by its word, `/kingdomfields` … `/hollow`; the overworld's five are one stitched land): `realm.js` (the spec from `realm/areas/`: walls as tall as what stands there, no flight under the ground, indoors or in the pit), `realm-install.js` (light, art, doors and ladders, townsfolk, the card and the Menu), `realm-foes.js` (the area's monsters as `monsters.js` archetypes, the server's loot), `realm-features.js` (the economy's seam: an installer list per area), and the features on it: `realm-state.js` (your realm save: XP, coins, the bag, your farm, loot and gear, the server's calls and the relay; the old engine's storage, so the sea's page agrees), `realm-player.js` (coins, level, potions and the bag on the card; B, Z a potion, N a smoke bomb), `realm-shops.js` (the shops by their buildings, buy and sell, gear through the Realm Gate; the Blacksmith's crafting table; the hatch's Fossil Dig), `realm-farm.js` (the Avenues' leased plots: crops, buildings with colliders, blocks in the land's ground and walls, clubhouse doors; a clubhouse's owner and commands); `css/meta-realm.css`. (The Colosseum's two words are the Send Colosseum's land: `colosseum/`.) The sea is still its own page (`realm/sea3d/`, from the docks' Set sail). |
| `../results/` | The results screen every game shows at its end and the boards' spans: `rank.js` (pure, shared with the server: the order a game's results show in, a party's stakes summary from the diamond's settlement, today/this week/all time), `games.js` (pure: each game's end as rows: the Colosseum, Sports, Golf, Racing, the Sky Circuit), `faces.js` (each player's Sendling face, rendered once), `sheet.js` (`showResults`: the sheet, its stakes, Play again, Back to the ready room, Share, Leave); `css/results.css`. |
| `../tournaments/`, `../party/cup.js` | Send Tournaments (`/tournaments`, UNIVERSE.md "Send Tournaments"): `rules.js` (pure, shared with the server: the toss, the pick order, the points, the tiebreak), `main.js` (the page), `stage.js` (its 3D hall: the coin, the dice, the cup), `table.js` (the table, on the game pages too); `party/cuppass.js` keeps the pass to the game you were sent to, `party/cup.js` is the strip over that game |
| `colosseum/` | The Send Colosseum (`/colosseum`, `/colosseumstands`: a land, `land/colosseum.js` its spec and walls): `rules.js` (the sand, the modes, the trapdoors, rounds and winners; pure, shared with `game/meta/colosseum.mjs` and the open pit's checks in `meta/realm.mjs`), `shape.js` (the built shape: the section, the gates, the walkable tiers; pure), `stadium.js` (the stadium drawn: about thirty draw calls), `lobby.js` (parties by code: the panel, the ready room, the live scoreboard, the result, the board), `hazards.js` (the open pit's hazards from the old pit's clock: fireball, quicksand, boulder, spikes, the prize crate), `install.js` (the fight's glue: PvP on the sand, rounds on the trapdoors, knockouts, a match's game XP, the stands' tomatoes); `css/colosseum.css`. |
| `combat/` | The fight, for a world that installs it (the Sendlands, the Kingdom Realm, and the islands' fight stance, `stance.js`): the realm's combat (`world3d/main.js`) on the Universe's own player, avatar, colliders and controls. `index.js` `installCombat({ meta, hud, layer, space, rules, loadout, stats, MONSTERS, hooks, selfDrive })` → `{ update(dt, t, reduced), ctx, combat, startLand(cat), attach({ sys }), fight, state(), crosshair(), wield(loadout), dispose() }` (also `meta.combat`); `ctx` and `ctx.combat` are the realm's contract, so `realm/citadel/monsters.js` and `death.js` run on it unchanged; `islandSpace(meta)` the fight's ground and walls from the colliders. `core.js` (pure, tested: stamina, the roll's i-frames and perfect dodge, the held guard, a blow resolved, combos and swept arcs, lock-on and soft aim, knockback into walls, the animation codes 70–79) over `realm/citadel/combat-math.js`; `foes.js` the foes' bodies (Glitches from `realm/lib/sendy3d.js`, training dummies) and their loop; `shots.js` spells on real arcs; `weapons.js` the hand items (wardrobe pieces on `avatar.hang`, casters, mana, elements; `heldArms` a Sendling's own pieces as weapons; `skillOf` the charged skill: Send Spin, Ground Slam, Lunge, Star Burst, Shield Rush, each on its cooldown); `hud.js` the vitals pill, hit numbers, lock and charge rings (`css/meta-combat.css`); `sounds.js` through the Universe's mixer; `dev.js` the test yard (`?combat=1` only: dummies and a wall by the Launchpad). |
| `pets/` | The worn pet as a companion beside its Sendling, not a piece on the rig (the piece worn is unchanged): `companion.js` `createCompanion({ root, body, spots, motion })` (made by `avatar.js`, which hands it the pet slot's piece) scales the pet to a pet's size, then has it fly, hop, walk, swim or glide after its Sendling on a critically damped spring (catching up, popping back after a warp), idle (look, sit, groom, a trick, a perch on the head), ride in the lap or on the head on lifts, cabins and rides, and lunge at a foe for `combat/`; `setPetWorld()` (from `world.js`) gives it the ground, walls and camera, and caps how many animate by tier (phone 6, low 8, high 16; none past 110 m). `steer.js` (pure, tested) the follow maths and the seeded idle acts every page works out alike; `kinds.js` how each pet piece moves and its size; `rules.js` the fight rules the server judges with (`meta/pets.mjs`): a small blow on a 5 s cooldown, never the last point, every pet the same against a player. |

## The layout

`public/meta/layout3d.json` is the client's. A place's landmark centre in metres:

```
x = (pos.x - origin.x) * scale + offset.x
z = (pos.y - origin.y) * scale + offset.z
```

with `pos` from `art/layout.js` `MAP.locations[id]` (else `LOCATIONS[id].pos`) and the
region's `origin`, `offset` and `scale` (default `scale`). y is up and every island's
ground is y = 0 (a landmark's Send tile top is y ≈ 0.46); −z is north, where the sun
sets. Send Town is at the centre, the Launchpad in its plaza at `launchpad.at`.
Places closer than `minSpacing` in one region are pushed apart a little.
`places: { id: { pos: [x, y], region, face: degrees } }` overrides one place: Season Hall
(`season`) has its spot there, between Frens Plaza and the arcade, facing the Launchpad.

The sixth island, **Sendling Isle** (region `sendlings`, origin `[3580, 240]`, offset `[120, -162]`, scale 0.11),
sits north-east of Send Town between Forge Peak and Send Valley: eight places in two streets of four (the Hatchery,
the Fitting Room, the Pocket and the Loom; the Toy Workshop, the Prize Booth, the Rally Stadium and the Buddy Board),
bridged to Send Town, Forge Peak and Send Valley (`layout.js` `BRIDGES`; the Launchpad has a ring for it too). Its
look is Send Town's: ink paving with the lime grid and a gold trim (`islands.js` `LOOKS` and pattern 2), street lamps
and azalea and boxwood bushes (`props.js`, `trees.js`), and its own quirks and sea life; the server's shards
(`game/meta/world.mjs` `REGIONS`) and quirk ids (`quirks.mjs`) know it, and the sky race's ring zone covers it. A new
region needs an entry in each of those tables (islands, standins, props, flora, grass, trees, sealife,
quirk-place, the Menu's order) and in `public/meta/sky.json` `bounds` (the layout's, measured).

Each landmark faces the heart of its island (its roads decide, snapped to 45°); its
door is on its local +Z side. `world-items.json` offsets (+Z = the side its door
faces) turn into world positions with `meta.placeToWorld(place, dx, dy, dz)`.

## The API (`await getWorld()`, also `window.meta`)

```js
import { getWorld, bus, Menu } from "./meta/index.js";
const meta = await getWorld();
```

**Places and travel**
- `meta.placePos(id)` → `{ x, z, ry, door: {x, z}, front: {x, z, ry}, region }` (world metres).
- `meta.placeToWorld(id, dx, dy, dz)` → `{ x, y, z }` for a `world-items.json` entry (`"launchpad"` too).
- `meta.layout` → the layout (`islandAt(x, z)`, `regionAt(x, z)`, `field(r, x, z)`, `bridges`, `launchpad`, `arrivals`…).
- `meta.warp({ place } | { region } | { moon: true | [x, y, z, ry] } | { launchpad: true }, { open, instant })` (`moon`: into the Holo Moon); `meta.enterPlace(id)`; `meta.standAt(id)`.
- `meta.goTo(placeId, { open, step })`: a beacon, an arrow over you and a card offering a warp (the story's Go ▶ comes here).
- `meta.snapTo([x, y, z])`: puts you exactly there (the server's `"clamped"` correction).
- `meta.region`, `meta.paused`, `meta.flags`, `meta.stats()`: what the world is doing (tests and tools).

**Entities** (remote players, NPCs, creatures; `entities.js`)
```js
const e = meta.entities.add("p:42", { kind: "player" | "npc" | "creature", name, sub, model, colors, loadout, p: [x, y, z], ry, height });
e.push([x, y, z], ry, anim, at = performance.now());   // a snapshot; drawn 100 ms behind (anim: 0 idle 1 walk 2 run 3 jump 4 fall 5 emote 6 fly 7 float 8 nitro 9 nitro flying 10 tread 11 swim 12 dive)
e.say(text, ms); e.emote("wave"); e.setName(name, sub); e.setLoadout({ head, face, back }); e.setColors({ primary, secondary, accent });
meta.entities.remove("p:42"); meta.entities.get(id); meta.entities.each(fn);
```
A player uses the Sendling in its colours; an NPC `manifest.npcs[model]`, a creature
`manifest.creatures[model]`; a toy stand-in until the GLB loads. Nameplates and
bubbles are page text (`meta-plate`, `meta-bubble`). `entities.update(dt, t, reduced, camera)`
runs every frame; with the camera it also picks each player's level of detail (below).
`meta.entities.lodStats()` says how many are near and far, and `meta.entities.lod` holds the
distances (`far`, `near`), which you can change from the console.

**Interactions** ("E to …"; `interact.js`)
```js
const off = meta.interact.add({ id, at: { x, y, z } /* or a live object */, radius: 2.8, verb: "Talk to", label: "Ribbit", priority: 0, enabled: () => true, onInteract: () => … });
```
The nearest one in reach and in front of you is current; E, the touch Act button and
gamepad X run it. Doors and warp rings are registered this way. On a ride, E is always its way off: the ride's own
entry says `leave: true` (or `leave()`), and nothing nearby takes E from it. What you can do from the ride says
`fromRide: true` (or `fromRide()`: a lift's loading spot) and goes in the second slot, `meta.interact.alt`: F, the touch
F button and gamepad LB run it, and the prompt shows both. Anything else waits until you're off.

**Input focus** (`controls.js`)
- `meta.controls.hold("chat")` / `meta.controls.release("chat")`: take the controls from the world (a chat field, a dialogue box). Keys never move you while focus is in an `input`, `textarea` or `[contenteditable]`, or while a `.dlg`, `.modal`, the title, the Menu or a panel is up.
- `meta.chat = () => …`: what T does (social/chat.js: shows or hides the chat; / opens its field).
- `meta.controls.state`: this frame's input (move, run, jump, pound, interact, interactAlt).
- `meta.controls.claim(id, codes, when)`: a mode's own keys (`bindings.js` `takes`): while `when()`, the world's controls
  leave those codes alone (and "Pad:Y" the gamepad's Y), so the mode's own listener has them. Returns the release.

**Labels** (`labels.js`): `meta.labels.max` is how many show at once (forced ones aside); labels that can't show (off screen, out of range, `hidden`) never take a slot.

**Panels and the Menu** (`menu.js`)
- `Menu.panel({ id, title, body, onClose, wide })` → `{ el, body, close }`: a sheet over everything, ✕ or Esc closes it. The Season Pass, the Glitchdex and the dialogue box can live here.
- `Menu.register(id, { open, label, sub })`: gives an entry its real sheet (`social`, `glitchdex`, `season`, `quirks`, `sea`, `party`…). Until then `social` and `glitchdex` open a fallback that says where they live (the 3D world), with a way there.
- `Menu.open("places")`, `Menu.openPlace(id, { tab, fn })`, `Menu.spotlightFn("Facet.fn")`.

**Events** (`bus.on(name, fn)` returns an unsubscribe)

| event | payload |
| --- | --- |
| `ready` | `{ world }` |
| `enterRegion` | `{ region, from }` |
| `approachPlace` | `{ id }` (the nearest door within 18 m changed) |
| `enterPlace` / `leavePlace` | `{ id }` (the page opened over the world / closed) |
| `jump` | `{ double, p }` |
| `land` | `{ impact 0..1, pound, flew, p }` (never a penalty: a squash and dust) |
| `flyStart`, `flyStop` | `{ p }`, `{ landed, p }` (rocket flight) |
| `blastOff` | `{ p }` (Shift pressed in flight) |
| `nitroStart`, `nitroEnd`, `nitroReady`, `nitroNotReady` | `{ p, flying }`, `{ p }`, `{}`, `{ left }` |
| `poundStart`, `pound` | `{ p }` |
| `headBump` | `{ tag, p }` (a box collider's underside: register a Send Block as `colliders.box({ …, tag: "sendBlock:<id>" })`) |
| `step` | `{ p, speed }` |
| `warp` | `{ from, to, p }` (before the move) |
| `teleport` | `{ reason: "warp" | "respawn" | "door", p, region }` (after any jump in position: send `{t:"region"}` before the next `mv`) |
| `respawn` | `{ from, p }` |
| `interact` | `{ id }` |
| `emote` | `{ e }` (1–6: wave, dance, cheer, gm, wagmi, sit) |
| `entityAdd`, `entityRemove`, `entityEmote` | `{ id, … }` |
| `assetLoaded` | `{ kind, id, calls, triangles }` |
| `pause` / `resume` | `{}` |
| `worldMsg` | a world-socket message for the sky (`ring`, `ringWon`, `launch`), from social/index.js |
| `padLaunch` | `{ pad, p }` (your blast-off from a launch pad) |
| `cloudBounce` | `{ cloud, top, v, fallH, held, pound, p }` (thrown back up off a cloud's top: v m/s, after a fall of fallH m) |

**You** (`avatar.js`)
- `meta.avatar.attachItem("head" | "face" | "back" | "hand", itemKey)`: the item's GLB (`manifest.items[key]`) on the `Attach_*` empty (a stand-in shape until it exists); `detach(slot)`.
- `meta.avatar.hang(key, slot, url)` / `unhang(key)`: any GLB on an attachment point (`head`, `face`, `back`, `hand` = right mitten, `handL`, `body`, `pet`, `backdrop`) with an identity transform, under a key of its own (a Sendling's wardrobe pieces are `w0`…`w9`); an item with clips loops its Idle. `meta.avatar.hung` lists them.
- `meta.avatar.setTints({ primary, secondary, accent })`: recolours `Tint_*` (Sendy's own materials on the stand-in).
- `meta.avatar.gesture("Wave" | "Cheer" | "Dance" | …)`, `meta.avatar.play(clip)`.
- `meta.avatar.fight("light" | "light2" | "heavy" | "aerial" | "charge" | "cast" | "roll" | "hurt", { windup, dur, hand })`: a fight's move drawn on the arms (the blade's arc) and body (a charge's spin, a roll, a recoil), a clip instead when the model has one; `guarding(on)`, `charging(lv)`, `downed(on)`. A weapon hung as `fight`/`fightL` on `hand`/`handL` follows the hand while it swings.
- Trails (the fourth slot) are `social/trails.js`: one pool of instanced quads in one draw call (sprites, ground decals, streaks and ribbons, columns), one style per Season Hall trail drawn to look like its name; it follows each avatar's `motion` to tell the air from the ground. `game/tools/trail-photo-steps.js` photographs them all; `meta/test/trails.test.mjs` checks every key has its own look.

**Movement limits** (for the server's checks): walk 4.6 m/s, run 8.8 m/s, jump 9.2 m/s up,
double jump 8.4, falls cap at 36 m/s (a ground-pound falls at 34). Rocket flight: 12 m/s
across, 20 blasting off (Shift), climbs and descends at 8 (28 in the thin air: eased in from
60 m to 300 m up), sinks at 2 with nothing pressed, ceiling y 1400, within 60 m of the islands'
bounds up to y 100 and 5 m further out for every metre above (`TUNE.reach*`, up to 2.6 km); a long
fall floats at 5.5 (28 high up). A launch pad's blast climbs at up to 115 (the server allows 130
only during a launch it saw begin). A bounce off a cloud throws you up at 7–44 m/s (the server allows 70 only right
above a cloud: `game/meta/clouds.mjs`). On the moon's top the gravity is 0.35× (`player.gravityScale`). Nitro: 14 m/s on foot, 30 flying, for 3 s, then 5 s to recharge. Warps and respawns are teleports
(`teleport` event).

**Rocket flight** (`player.js`): `meta.player.flying`, `meta.player.floating` (a long fall held
to the float, or perched on a roof), `meta.player.fly(on)`; the bus says `flyStart` `{ p }` and
`flyStop` `{ landed, p }`, and `land` carries `flew`. Nitro: `meta.player.nitro` → `{ active, cool, ready }`
(seconds), input `controls.state.nitro` (a double-tap of forward, ⚡, RB), events `blastOff`, `nitroStart` `{ flying }`,
`nitroEnd`, `nitroReady`, `nitroNotReady` `{ left }`; codes 8 and 9 go to the server. The colliders' `ground(x, z, y, step,
roofs)` counts walls' tops as perches for the player, and the islands' rock (17 m under the
ground) is solid to anything in the air. The animation codes 6 (fly) and 7 (float) go to the
server; remote players draw them through `avatar.motion.fly` / `.float`.

**The sea** (`ocean.js`, `meta.ocean`): `surfaceAt(x, z)` (the water's height there, waves included), `seabedAt`,
`rockAt(x, y, z, pad)` (the islands' rock under the water), `swimming`, `under` (the camera), `splash(x, z, k)`,
`ripple`, `bubbles`, `diveSpot()`, `stats()` (the glitter path follows sky.js's live `SUN_DIR`). `meta.player.hooks`
is how swim.js takes the frame (`swim`) and makes a fall onto the sea a short one (`surface`); `player.state.swim` is 1
treading, 2 swimming at the surface, 3 under (codes 10–12 to the server). The bus says `swimStart` `{ impact, pound }`,
`swimStop` `{ why: "hop" | "climb" | "placed" }`, `swimStroke`, `swimUnder`, `swimSurface` `{ gasp }`, `swimClimb`,
`swimDash`, `swimBubbles`, `breathLow`, `breathOut`. A sea NPC's `home.sea` puts it in the water
(`ocean.seaPost`, `npcMove`, `spotNear`: npcs.js asks). Swimming's numbers are in swim.js `SWIM`; the tests are
`game/meta/test/sea.test.mjs`.

**The sky** (`skyworld.js`; UNIVERSE.md §4 "The sky and space")
- `meta.daynight`: `state` (`sunDir`, `alt`, `day`, `night`, `twilight`, `space`, `keyDir`, `horizon`…), `times()` (today's
  sunrise, noon and sunset where the player is), `setClock({ hour, date, speed, lat, lon })` / `setClock(null)`, `now()`.
  `?hour=`, `?date=`, `?daySpeed=`, `?lat=`/`?lon=` do the same from the URL. `sky.js`'s `SUN_DIR` is kept live.
- `meta.space`: `moon`, `center` (live), `pose` (`{ x, y, z, yaw }` now), `orbit`, `hollow`, `holo` (`inside`, `calm`, `rig`),
  `stars` (each `{ id, group, x, y, z, got }`), `inSpace`, `onMoon()` (its top, or the club), `inClub()`; for the warp into
  the club (`meta.warp({ moon: true })`, or a saved moon-local spot): `clubSpot(l?)` (world `{ x, y, z, ry }` now),
  `clubLocal()` (where you stand in it, moon-local, or null), `clubAt(p)`, `holo.zeroG`, `warped()` (after any warp: in or out of space's
  region at once, so the warp's own region message is the one sent; into the club it is space's, with `to: "holomoon"`,
  which the server checks lands in the club).
- The moon's place comes from the server's clock: `metaSocial.link.serverNow()` once the socket has heard it (`welcome.now`,
  `pong.now`; the pong with the shortest round trip sets it), else this device's (nudged by clouds.js).
- `meta.rings.ring`: the race's ring now (`{ id, p, n, r, zone, born, until }`); `meta.pads.pads`, `.counting` (s left),
  `.launching`.
- `meta.clouds`: `list()` (each cloud now: `{ id, layer, x, y, z, rx, rz, h, hMax, k }`, y its base), `topAt(id, x, z)`,
  `now()` (the UTC second they stand at), `shift` (seconds added, for photos), `stats()`. `meta.player.hooks.cloud`,
  `.cloudBelow` and `.bounce` are how clouds.js bounces you.
- `meta.netRegion()`: `"space"` above y 250, over the mountains 250 m over them (`meta.mountainAt(x, z)`, set by `ski/index.js`; else null); `"circuit"` on the Send Sky Circuit's deck and apron or driving (circuit/index.js). The world socket's hello and region changes ask it first (`region.js` `serverRegion(meta)`: that, else the district under you, else the nearest).
- The minimap (`hud3d.js`, `mapframe.js`) draws the islands and the Send Moon where it is now. Its square takes in the
  moon's whole round (`orbitDisc`), and the view, still centred on you, widens until the moon's disc sits inside the
  circle, then tightens as you reach it. On the Moon's top the region is the Moon, in the club the Holo Moon (`region.js`:
  the minimap name, the banner, the night music, ducked under the club's beat); the world socket's region stays `space`. Marks: `hud.marks.add({ x, z, color, shape: "pad" | "ring" | "dot" })` → a mark you can move
  (`x`, `z`), hide (`hidden`) or `remove()`. Everyone else is a white dot (`hud.setPeople(fn)`, world.js: your
  instance's players where they're drawn, the rest from the server's 1 Hz `map`; nobody hidden in a bush), and the NPCs
  you're racing pink diamonds (`circuit.rivals()`); only inside the circle.
- `player.launch(v)` holds a flyer straight up at `v` m/s (0 lets go); `player.gravityScale` (1; 0.35 on the moon's top).
- The colliders know the moon: `ground()` has its walkable top and the club's floor, stage and porch, `push()` its shell
  (in only by the door's tunnel; it cancels the velocity into it), `ray()` keeps the camera out of the shell and over the
  floor (space.js wraps the three, with moonorbit.js `hollowOf`).

**The mountains and the ski resort** (`ski/index.js`; UNIVERSE.md §4)
- `colliders.ground` and `colliders.ray` know the whole ring as it's drawn (`R.groundAt` = `M.groundWith`: each area's
  snow triangles, `R.snowAt`, and the ring's, `ranges.surfaceAt`; the noise they sample is metres off in places), a
  heightfield you are lifted onto, never into; the camera is lifted over it after it's placed (a cliff behind you); trees,
  lift towers, the stations' pillars, the gondola kiosks' legs, the lodge and the huts are things to hit (`R.treeAt`);
  `meta.landAt(x, z)` is the ring's shore for the jet skis; `meta.netRegion()` says `"ski"` on the mountains (space's
  comes first). `R.prepare(x, z)` builds that area's fine snow before a warp.
- `player.hooks.ski(dt, input)` has you while you ski or ride a chair; `player.state.ski` is the code sent (13 skiing, 14 in
  the air, 15 a crash, 16 on a chairlift: `link.js` `animOf`), `avatar.motion.ski` (1–4) with `skiTuck`, `skiEdge`,
  `skiFlip`, `skiTumble`, `skiPitch` the pose (avatar.js; `entities.js` sets it for other skiers), `avatar.skiRig` the
  group the skis hang in.
- Bus: `skiTrick` `{ label, pts, send, clean, air, spin, flip, grab, rail, height, p }`, `skiCrash` `{ why, p }`; `land`
  on every landing; `worldMsg` carries `skiHeat`, `skiRun`, `skiTrick` from the socket.
- `window.metaSki`: `M` (the resort's maths), `S` (mode: off, ski, lift), `ride`, `rig`, `goTo(spot)` (`"lodge"`,
  `"start"`, `"town"`, a trail's or a lift's id), `board(liftId)`, `openLodge()`, `openSheet(tab)`, `gear()`.

## Other players' Sendlings (the world socket's card)

The server (`game/meta/sendlings.mjs`) puts each Send ID's **active Sendling** (contracts/sendlings/SENDLING.md) on its
card. Every card the world socket sends carries it: `welcome.you`, each of `welcome.players`, `join`, and `look` (sent
again when it changes: an equip or a look worn, a rename, a level up, another Sendling made active, one sold, rented
or sent off). The exact shape:

```js
sendling: {
  id: "2713877091499598330239944961141122840311015265601094194336568509640703213569", // its ledger id (decimal string)
  name: "Rocket Pup",   // its name, or the ledger's "Sendling #<serial>"
  level: 7,             // 1..99
  tint: 3,              // its tint pack, 0..12 in SENDLINGS.md's order (game/assets-src/sendlings/TRAITS.md's table)
  eyeShape: 42,         // trait 4, 0..99: its band picks the pupil and the lids (TRAITS.md "Eye Shape")
  eyeColour: 91,        // trait 5, 0..99: its band picks the iris (TRAITS.md "Eye Colour")
  worn: ["0", "0", "0", "1809251394333067160431340899751024102169435851563236335319518532916477952001", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0", "0"],
                        // 16 ledger ids (decimal strings, "0" for an empty slot), in this slot order:
                        // body, face, eyes, head, left hand, right hand, back, trail, pet, Vehicle wrap (skins the ride: wrap.js), six spare;
                        // a piece that fills several slots (a two-handed toy) is in each of them
} | null                // null: no active Sendling (a guest, a Send ID that plays none, a world without the module)
```

- The numbers are JSON numbers; the ids are decimal strings because a ledger id is a uint256 (far past 2^53): read
  them with `BigInt(id)`.
- A `worn` id is a wardrobe copy or a Season Hall item. A wardrobe copy has kind 4 (`BigInt(id) >> 248n === 4n`) and
  `((BigInt(id) & ((1n << 248n) - 1n)) >> 200n) === 1n`; its type is `BigInt(id) & ((1n << 200n) - 1n)` (the example
  above is type 1, the Toy Soldier Cap: the `id` in `public/models/wardrobe/manifest.json` and
  `lib/seeds/wardrobe-catalogue.json`). A Season Hall item (kind 9) sits in its own Season Hall slot (head, face,
  back, trail), the same ids `loadout` carries.
- Only what counts now is listed: a borrowed copy past its loan's end reads "0".
- `welcome.sendlings` is `true` when this chain's world has the sendling module (otherwise every `sendling` is null).
  `GET /api/config` lists the group's modules each world has (`sendlings: { local: [...], testnet: [...] }`), and
  `GET /api/rh/meta/sendlings` this chain's (`modules`), the keeper's state (`keeper`) and your own card's
  Sendling (`me.sendling`).
- `loadout`, `colors` and `power` are unchanged: a client that knows `sendling` draws the Sendling with it, and keeps
  `loadout` for the account's own Season Hall look.

## Controls

**Camera views** (V cycles them; Settings → Camera; `P.settings.view` "third" | "shoulder" | "first"): the free camera
(everything below, unchanged), third person over the shoulder and first person. In the last two a crosshair sits in the
middle, a click takes the pointer lock (Esc lets it go) and the mouse looks, a finger drags the look, the right stick
turns it, and the hero faces where the camera looks. Sat in a Sky Gondola's cabin, first person looks from your eyes on
its bench (`meta.cam.mode` "seat"); the other two orbit the cabin from outside, on it with no lag, starting
three-quarters from behind and clear of its cable. `meta.cam.mode` ("free" | "shoulder" | "first" | "seat"), `meta.cam.aiming`,
`meta.cam.aim()` → `{ origin, dir }` (the crosshair's ray) and `meta.cam.aimPoint(range)` are for everything aimed: combat
aims its swings and spells there (the free camera keeps lock-on and soft aim), a beach ball is thrown along it.

**Combat** (only where a world installs it): J or a left click swings (held: a charged spin; a mouse swings on its
release, so a drag still turns the camera), K or a right click casts, Q rolls (A A and D D are rolls too, with their
i-frames), F held guards (a press just before a blow parries), X or a middle click locks on (the free camera; L is your aura). Touch:
⚔ ✨ 🛡 🌀 🎯 over the cluster. Gamepad: RT swings (held: charge), LT casts, LB held guards, B on the ground rolls, R3
locks on (the triggers stop zooming).

Keyboard: WASD or arrows, Shift runs (flying: blasts off), Space jumps (again in the air: double jump; with S
held: ground-pound; C pounds too), a double-tap of Space flies (hold Space to climb, C to
come down, Shift to boost; double-tap again to float down), E or Enter goes in, M the
places, W twice (fast) nitro, Tab or Esc the Menu (Esc also closes whatever is open), P photo mode, / chat (T shows or hides it), 1–6
emotes, H the hints. Mouse: drag to orbit, wheel to zoom, click the ground to walk there (a
landmark: walk to its door). Touch: a stick where your left thumb lands (flicked forward
twice: nitro), ⤒ jump (double-tap: fly; flying, it climbs), E act, ⚡ nitro, ⬇ pound in the
air, ⤓ down while flying, one finger
elsewhere orbits, two pinch, a tap walks. Gamepad: left stick (full tilt runs), right stick
looks, A jump (double-tap: fly; held: climb), B pound (flying: down), RB nitro (or the stick
flicked forward twice), X act, Y the objective, Start the Menu. In the sea: WASD swims, Shift faster, Space (⤒, A) held
swims up and a tap at the surface hops out (twice: flight), S or ↓ dives forward and down, C (⤓, B) held dives straight down, W W (⚡, RB) a torpedo dash; swim
into an island's edge to climb out. On skis: A/D (the stick) carve, W tucks (a push on the flat), S snowploughs, Space (A,
⤒) hops; in the air A/D spin, W/S flip, C (B, ⤓) held grabs; E (X) at a lift rides it, Space on the chair hops to the top.

### Mode by mode

`bindings.js` is every mode's keys, mouse, gamepad and touch buttons; one input does one thing in a mode. A mode is its
base's bindings plus its own: rebinding a base input means naming it in `over` (an explicit priority), and a key the
world's controls would otherwise swallow is in `takes` and claimed (`controls.claim`). `game/meta/test/bindings.test.mjs`
fails on any input bound twice in a mode and keeps this table in step with the file (it's drawn from it);
`game/tools/buttons-steps.js` walks each mode at 1280×800, 390×844 and 844×390 and fails on on-screen buttons that
overlap, cover each other or the HUD's readouts, on E doing anything but a ride's way off, and on a mode's own key
the world's controls swallow. The car's E (out, the start line's Race and Go, the Pit stop) is still one key until
`circuit/` splits them (`leave` / `fromRide`): the test's `KNOWN` lists it.

<!-- bindings:start -->
**Everywhere in the Universe**

| Input | Does |
| --- | --- |
| Esc | close what's open (else the Menu) |
| Tab | the Menu |
| M | the Menu's places (the map) |
| P | photo mode |
| R | record a clip (R again stops it) |
| V | camera: Free → Third person → First person |
| T | chat |
| H | show the controls |
| U | hide the buttons on the screen, or bring them back |
| L, pad Back | your Sendling's aura, off or on (others see it too; Settings → Graphics has the switch) |
| 1, 2, 3, 4, 5, 6 | emotes |
| mouse drag, touch drag, pad RS | look round |
| mouse wheel, touch pinch, pad LT, pad RT | zoom |
| pad Start | the Menu |
| pad Y | your objective |
| touch 😀 | the emote wheel |

**On foot**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| W, A, S, D, ↑, ←, ↓, →, pad LS, touch stick | move (full tilt on a stick runs) |
| Shift | run |
| Space, pad A, touch ⤒ | jump (again in the air: a double jump) |
| Space Space, pad A twice, touch ⤒ twice | fly 🚀 |
| S+Space, C, pad B, touch ⬇ | ground-pound (in the air) |
| W W, ↑ ↑, pad RB, pad LS twice, touch ⚡, touch stick twice | nitro |
| A A, ← ← | dodge left |
| D D, → → | dodge right |
| E, Enter, pad X, touch E | the prompt: go in, talk, use |
| E (hold), pad X (hold), touch E (hold) | the prompt's hold (pick up) |
| mouse click, touch tap | walk there (with a crosshair: take the mouse to look) |
| Q, pad R3, touch 🫱 | use what you hold (a sword slashes, a hammer slams, a wand casts; both hands full: each in turn) |
| G, pad L3, touch 🥊 | the fight stance, on or off (sparring buddies pop up) |

**Flying**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| S, ↓ | dive: forward and down |
| Space, pad A, touch ⤒ | climb (hold) |
| Space Space, pad A twice, touch ⤒ twice | stop flying |
| Shift | blast off |
| pad B, touch ⤓ | come straight down (hold) |
| S+Space, C, touch ⬇ | nothing here |

**Swimming**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| S, ↓ | dive: forward and down |
| Space, pad A, touch ⤒ | swim up (hold); at the surface a tap hops out, at an edge climbs out |
| C, pad B, touch ⤓ | dive straight down (hold) |
| L, touch 🔦 | the dive light and your aura together (a few meters down; nearer the top, your aura) |
| touch 🐬 | call the dolphins, or send them off |
| Y | yes to the dolphins |
| N | no to the dolphins |
| S+Space, touch ⬇, Space Space, pad A twice, touch ⤒ twice, Q, pad R3, touch 🫱, G, pad L3, touch 🥊 | nothing here |

**Zero-G (the Holo Moon)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| Space, pad A, touch ⤒ | float up (hold) |
| C, pad B, touch ⤓ | float down (hold) |
| S+Space, touch ⬇, Space Space, pad A twice, touch ⤒ twice | nothing here |

**On a ride (mountain bike, motocross bike, ATV, snowmobile, jet ski)**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| W, ↑, S, ↓, pad LS, touch stick | throttle and brake (in the air: flip) |
| A, ←, D, → | steer (in the air: spin) |
| Shift | sprint |
| Space, pad A, touch ⤒ | hop |
| Z | roll left (in the air) |
| X | roll right (in the air) |
| C, pad B | grab (held, in the air) |
| W W, ↑ ↑, pad RB, pad LS twice, touch ⚡, touch stick twice | nitro |
| E, Enter, pad X, touch E | step off |
| F, pad LB, touch F | what's here from the ride (a lift's loading spot: up with it) |

**Skis or a snowboard**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| W, ↑, pad LS, touch stick | push off |
| A, ←, D, →, S, ↓ | carve, and slow down |
| Space, pad A, touch ⤒ | hop (off a lip: a bigger send) |
| C, pad B, touch ⤓ | grab (held, in the air) |
| W W, ↑ ↑, pad RB, pad LS twice, touch ⚡, touch stick twice | nitro (not in a timed run) |
| E, Enter, pad X, touch E | the prompt: a lift, a gondola, the Send Cup |

**Surfing**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| A, ←, D, →, pad LS, touch stick | steer; riding, carve (in the air, spin) |
| W, ↑ | paddle; riding, pump |
| S, ↓, C, pad B, touch ⤓ | lying on it, duck under the wave (held); riding, stall |
| Shift | sprint paddle (with W, push through the whitewater) |
| Space, pad A, touch ⤒ | stand up as a wave takes you; at the lip, an air |
| W W, ↑ ↑, pad RB, pad LS twice, touch ⚡, touch stick twice | nitro (the board's rocket) |
| Q, pad LB, touch ✋ | reach out: trail a hand on the wave (held) |
| E, Enter, pad X, touch E | the prompt |

**Skateboarding (/skate, the Universe's skate island)**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| A, ←, D, →, pad LS, touch stick | turn; in the air, spin; on a rail or a manual, balance |
| W, ↑ | push; down a ramp, pump for speed; in the air, a front flip |
| S, ↓ | slow down; in the air, a back flip |
| Shift | kick-push: one foot down and back, a shove at a time |
| W W | the board's rocket (double-tap W): a nitro burst, then it cools down |
| Space, pad A, touch ⤒ | crouch (held), then let go to ollie; off a lip, a bigger air; three quick taps on Skate Island fly you off |
| J, C, pad B, touch Flip | flip trick (with a direction: kickflip, heelflip, tre flip…) |
| K, pad Y, touch Grab | grab (held, in the air; with a direction: indy, melon, method…) |
| I, pad RB, touch Grind | grind or slide a rail, ledge or coping (with a direction: 50-50, boardslide, smith…) |
| O, pad LB, touch Manual | manual (on the ground; with W, a nose manual) |
| E, Enter, pad X, touch E | step off your board, or hop back on |
| N | drop in somewhere: the Mega Ramp, the vert ramp, the bowl… |
| B | your board: its graphic and colours |

**Driving a car on the Send Sky Circuit**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| W, ↑, pad LS, touch stick | go |
| S, ↓ | brake, then reverse |
| A, ←, D, → | steer |
| Space, pad A, touch ⤒ | handbrake |
| W W, ↑ ↑, pad RB, pad LS twice, touch ⚡, touch stick twice | nitro |
| Q | use your item |
| E, Enter, pad X, touch E | get out |
| F, pad LB, touch F | at the start line: Race (a box, or the NPCs), then Go; in the pit lane: Pit stop |

**A portal's card open (where it takes you, before it does)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| E, Enter, pad X, touch E | Go: through the portal |
| Esc | Stay (so does walking off, or a tap outside the card) |

**A ride's "Where to?" open (a Sky Gondola: pick your stop, then ride)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| 1, 2, 3, 4, 5, 6, 7, 8, 9 | pick a stop (a click or tap on one: ride there) |
| E, Enter, pad X, touch E | ride to the stop picked |
| Esc | don't ride (so does walking off, or a tap outside the card) |

**On the wall (the Send Spire)**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| W, A, S, D, ↑, ←, ↓, →, pad LS, touch stick | climb that way (hand by hand: aim a reach) |
| Space, pad A, touch ⤒ | leap (hand by hand: reach; hold for a dyno) |
| E, Enter, pad X, touch 🧴 | let go (hand by hand: chalk up) |
| Shift, pad LB, touch 🦶 | feet (held) |
| Z, pad Y, touch 😮‍💨 | rest (held) |
| X, C, pad B, touch ✋ | let go |

**Send Royale (/royale)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| mouse click, F, pad RT, touch 🔫 | shoot (held: an automatic keeps firing; aiming down the sights or not); in a car you lean out of the window to do it |
| mouse right, pad LT | aim down the sights (held) |
| Q, touch 🎯 | aim down the sights (on or off) |
| touch stick2 | aim (🔫 aims too: drag it as it fires) |
| touch AUTO | auto fire, on or off: shoots by itself while your crosshair is on a foe |
| R, touch 🔄 | reload |
| pad X | the prompt; with nothing here to use, reload |
| 1, 2, 3, 4, 5 | your five weapon slots |
| pad Y, pad LB | the next weapon, the one before |
| Z, touch ❤️ | heal: your best for health, again until it's done (press again, or shoot, to stop) |
| X, touch 🛡 | shield: your best for your shield, the same way |
| pad Dpad | left: heal; right: shield |
| 6, 7, 8, 9, 0 | a Bandage, a Med Kit, a Shield Cell, a Big Shield, a Crystal Brew |
| Space, pad A, touch ⤒ | jump; in the drop (by touch, the gold button): out of the hatch, the glider open, the glider away |
| Space Space, pad A twice, touch ⤒ twice | with a jetpack: fly 🚀, with the Universe's own flying keys (Flying, above), while its fuel lasts |
| V | camera: third person ↔ first person |
| M | the island's map (the zone now and next, the rocket's line) |
| pad R3, touch 🫱, G, pad L3, touch 🥊 | nothing here |

**Send Royale Arenas (/arenas: five a side)**: everything under *Send Royale (/royale)* too, and

| Input | Does |
| --- | --- |
| mouse click, F, pad RT, touch 🔫 | shoot (held: an automatic keeps firing; aiming down the sights or not) |
| mouse right, pad LT | aim down the sights (held) |
| Q, touch 🎯 | aim down the sights (on or off) |
| pad Y, pad LB | the next weapon, the one before |
| Tab | the scoreboard (held) |
| 1, 2, 3, 4, 5 | your weapon slots |
| R | reload |
| K | pick your kit (from your next spawn) |
| M | the map's plan (sites, flags, your team) |
| E (hold), touch E (hold) | plant or defuse the charge (Search and Destroy) |
| Z, X, touch ❤️, touch 🛡, pad Dpad, 6, 7, 8, 9, 0 | nothing here |

**Falling, BASE jumping and under a canopy**: everything under *Everywhere in the Universe* too, and

| Input | Does |
| --- | --- |
| W, A, S, D, ↑, ←, ↓, →, pad LS, touch stick | track and turn; under the canopy, steer (back: both brakes) |
| Space, pad A, touch ⤒ | pull the canopy; under it, flare (held) |

**A land with combat (the Send Colosseum, the Sendlands, the Kingdom Realm)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| mouse click, J, pad RT, touch ⚔ | swing (held: a charged spin) |
| mouse right, K, pad LT, touch ✨ | cast |
| F, pad LB, touch 🛡 | guard (held; just before a blow: a parry) |
| Q, pad B, touch 🌀 | roll (in the air B still pounds) |
| X, mouse middle, pad R3, touch 🎯 | lock on, or let go |
| C | ground-pound (in the air) |
| touch 🫱, touch 🥊, pad L3, G | nothing here |

**The Sendlands**: everything under *A land with combat (the Send Colosseum, the Sendlands, the Kingdom Realm)* too, and

| Input | Does |
| --- | --- |
| J | your quests |
| K | your skills |
| B | your bag |
| G | build (out past the walls) |

**The Kingdom Realm**: everything under *A land with combat (the Send Colosseum, the Sendlands, the Kingdom Realm)* too, and

| Input | Does |
| --- | --- |
| B | your bag |
| Z | drink your best potion |
| N | a smoke bomb |
| G | build (on your own farm) |

**The fight stance out in the world (G; stance.js: what you hold is your weapon)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| mouse click, J, pad RT, touch ⚔ | swing: light, light, heavy (held: your piece's skill, Ground Slam, Lunge, Star Burst, Shield Rush, on its cooldown) |
| mouse right, K, pad LT, touch ✨ | cast (a wand, a staff, a squirter) |
| F, pad LB, touch 🛡 | guard (held; just before a blow: a parry) |
| Q, pad B, touch 🌀 | roll (through a blow: a perfect dodge) |
| X, mouse middle, pad R3, touch 🎯 | lock on, or let go |
| touch 🫱 | nothing here |

**On your own farm plot**: everything under *The Kingdom Realm* too, and

| Input | Does |
| --- | --- |
| 1, 2, 3, 4, 5, 6, 7, 8, 9 | pick a seed |

**Building on your own farm plot**: everything under *On your own farm plot* too, and

| Input | Does |
| --- | --- |
| G | stop building |
| R | turn the piece |
| X | break a block, or pick the piece up |
| 1, 2, 3, 4, 5, 6, 7, 8, 9 | pick a piece |
| mouse click | place a block |
| mouse right | break a block |

**A conversation box (you can still walk)**: everything under *On foot* too, and

| Input | Does |
| --- | --- |
| Space, Enter, E | the next page |
| Space Space, S+Space, E (hold) | nothing here |

**Send Sports (its own page)**

| Input | Does |
| --- | --- |
| W, A, S, D, ↑, ←, ↓, →, pad LS, touch stick | move |
| Space, pad A, touch A | the sport's A (says what it does now) |
| E, J, pad X, touch B | the sport's B |
| Q, K, pad B, touch C | the sport's C |
| Shift, pad RB, pad RT, touch run | run |
| 1, 2, 3, 4, 5, 6, 7, 8, 9, pad Dpad | the call card: pick a play |
| Enter, pad Y | the call card: ready |

**Send Hoops (/basketball)**: everything under *Send Sports (its own page)* too, and

| Input | Does |
| --- | --- |
| Space, pad A, touch A | with the ball, a tap: pass to the marked mate; without it: steal |
| Space (hold), pad A (hold), touch A (hold) | with the ball: fill the shot gauge, let go in its band to shoot (sprinting close in: dunk) |
| E, J, pad X, touch B | pass (with the ball); switch player (without) |
| Q, K, pad B, touch C | spin move (with the ball); jump to block (without) |

**Send Soccer (/soccer)**: everything under *Send Sports (its own page)* too, and

| Input | Does |
| --- | --- |
| Space (hold), K (hold), pad B (hold), touch A (hold) | with the ball: fill the shot meter, let go in its green for a clean strike (the stick picks the corner) |
| Space, K, pad B, touch A | without the ball: tackle |
| E, J, pad A, touch B | pass to the mate with the white ring; without the ball: switch player |
| E (hold), J (hold), pad A (hold), touch B (hold) | a ball into space; without the ball: chase whoever has it |
| R, I, pad Y | a ball into space (in a call: ready) |
| Q, L, pad X, touch C | lob; without the ball: slide tackle |
| F, O, pad LB | the next player |
| V, pad RSpress | the next camera |
| mouse wheel, pad L3, pad RS, touch pinch | zoom |

**Send Bowling (/bowling)**: everything under *Send Sports (its own page)* too, and

| Input | Does |
| --- | --- |
| A, D, ←, →, pad LS, touch stick | line up: left and right across the approach (with A held: the ball's spin) |
| Space (hold), pad A (hold), touch A (hold) | the power meter: let go in its band to bowl (held on past full: over the line, a foul) |
| Q, K, pad B, touch C | aim left (a tap: a fine step; held: keeps turning; the line on the lane shows it) |
| E, J, pad X, touch B | aim right (a tap: a fine step; held: keeps turning; never talks or enters on the lane) |
| W, S, ↑, ↓, Shift, pad RB, pad RT, touch run, 1, 2, 3, 4, 5, 6, 7, 8, 9, pad Dpad, Enter, pad Y | nothing here |

**Send Golf (its own page)**

| Input | Does |
| --- | --- |
| Space, Enter, pad A | swing (the meter) |
| ←, → | aim |
| Shift | aim finely (held) |
| Q, [, pad LB | a longer club |
| E, ], pad RB | a shorter club |
| C, pad X | the caddy |
| S | the shot's shape |
| D | spin |
| M | the hole's map |
| Tab | the scorecard |
| Esc | close |
| touch tap | aim there |
<!-- bindings:end -->

## The HUD's regions (adding a piece without overlapping)

`.meta-layer` (css/meta.css) is a size container; the tokens (one set per layout, on `:root` so the page's
own toasts and story box can use them too) place every HUD piece, so none ever meet:

- the social column, left (`.meta-social`: the guest banner over the chat dock): `--left-w`, `--g-l`;
  on phones and touch it stacks from the top and stops at `--social-max`;
- top right: the minimap (`--map`) and the chips under it (`.fun-hud`). One column with their names where there's
  room; in a laptop's window (`@container hud (max-height: 714px)`) and on phones they're icons, as many to a row as
  fit, so they end above what stands in the bottom right corner (css/meta-fun.css has a rule for each kind of short
  screen; on the smallest phone only the shards are left, the rest is in the Menu);
- bottom right: the emote button and the nitro gauge (`--low-w` × `--low-h`), or on touch the
  cluster (`--t-jump`, `--t-btn`, `--t-sm`, `--t-gap`);
- the middle band between them (`--mid-l`, `--mid-r`, `--mid-r-low`): the Go card and the banners at
  the top, the prompt and Sendy's box at `--band-b` (on phones: right over the cluster).

A new chip goes in `.fun-hud`; a new message that comes and goes sits in the band (or over everything for a
few seconds, in a solid box); a readout of the moment (the altimeter `.sky-alt`, the air meter `.meta-breath`)
sits over the bottom right and steps up over the prompt. A cue that follows something in the world (the race
ring's arrow, a drop's) keeps to `layer.cueFrame` `{ l, t, r, b }`, the free middle that hud3d.js reads from
`.meta-cue-frame`. On phones the Go card is a bar across the top (`--top-off` steps the columns down for it); on a
phone on its side (max-height 460 px) the prompt and the Go card sit low in the middle, left of the cluster, and the
readouts just above them. Gutters include `env(safe-area-inset-*)` (the page is `viewport-fit=cover`), and `--g-b`
the home bar wherever the dock isn't over it. While a dialogue talks (an NPC's box, the story's `.dlg`) the HUD it
covers steps back; on a small screen (an upright phone up to 430 px wide, or one on its side) a message that comes
and goes has the middle to itself: the chat column and the chips step back while it shows.

## Rendering and performance

- Tone mapping: Khronos PBR Neutral (keeps Sendy's acid lime acid; `?tm=agx|aces` to compare).
- Bloom: one scene render; neon materials are drawn brighter than 1 and the threshold (1.5) sits above lit surfaces. Its weights favour the near mips (a wide glow veils a phone screen).
- Quality tiers (auto from frame time, or `?quality=high|medium|low`): pixel ratio ≤ 1.5 → 1.0, bloom, 2048 → 1024 → no shadow map (a blob instead). Phones and tablets start at medium and never climb past it (heat, battery); a small one (under 4 GB or 4 cores, where the browser says) starts at low.
- Landmarks load nearest first, two at a time, out to 230 m, and are baked to a few draw calls; props are instanced and culled in 40 m chunks; grass to 75 m and flowers to 120 m in distance bands (flora.js); trees and bushes one draw per species per 48 m cell, detailed to 64 m (44 medium, 26 low), light past that (trees.js); the clouds one draw of every puff in view, fewer puffs far off and on lower tiers (clouds.js); places past 230 m hide.
- The distance streamer (`stream.js`, `meta.stream`): what's heavy is drawn in full only near you, a cheap stand-in past
  that (merged, one or two draws, the same silhouette and colours), nothing past its far line. Registered (near → far,
  at the high tier; × 0.82 medium, × 0.65 low, × `VIEW.k`):
  - every parked jet ski, snowmobile, mountain bike and motocross bike (70 → 300 m; the one you ride is always full);
  - each landmark (70 m → its own hide distance; a hologram stays as it is), NPCs and creatures (60 → 240 m; their
    animation stops while they're not full);
  - each stadium island (150 → 1500 m from its edge: crowd, furniture, floodlights and screen near only, its trim's
    neon kept on the stand-in);
  - the Sky Circuit's 16 chunks (160 m → the horizon; a chunk's rainbow and glass are one draw each), its gantry and
    garage (110 → 900 m, the seventeen cars included);
  - each ski area's baked props, docks and the Sky Port (250–300 m → the horizon), its signs (220 m, no stand-in);
  - each Christmas tree (120 → 1400 m: the full fir, baubles and presents near, one shared far fir as the stand-in, its
    lights and star always; every tree in a handful of instanced draws; the candy canes are one draw).
  Also: the ski snow's fine meshes build in idle-time slices (a new tier keeps the old meshes until the new ones are
  in), the mountains' small instanced parts (chairs, stakes, tower feet, lamp lenses) draw within 400 m of an area and
  their lifts, props and lamp poles cast shadows only out by the mountains, sea life from over the water is drawn half
  as far, and a model's parts under 12% of its size cast no shadow (`assets.js` `SHADOW_PART`).
- Measured 2026-11-30 (`game/tools/playtest.mjs`, headless Chrome over ANGLE Metal on an M2 Max under heavy load from
  other work; night with the Christmas decorations up; draw calls per frame including the shadow pass, settled 7 s):

  | spot | desktop 1280×800 `?quality=high`: calls, fps, CPU ms | phone 390×844, auto: calls, fps |
  | --- | --- | --- |
  | the Launchpad | 2,170, 56, 17.1 → 500, 60, 7.1 | 1,505, 52 → 322, 60 |
  | a ski plaza | 392, 58, 6.3 → 186, 60, 5.0 | 324, 60 → 175, 60 |
  | by the Sendium | 1,118, 48, 19.4 → 295, 60, 5.7 | 564, 60 → 169, 60 |
  | on the Sky Circuit | 190, 60, 5.9 → 148, 60, 4.8 | 168, 60 → 135, 60 |
  | out at sea | 734, 60, 8.5 → 169, 60, 5.1 | 414, 60 → 143, 60 |
  | 300 m over the Launchpad | → 548, 60, 7.4 | → 319, 60 |

  A 99 s flight round the world at 30 m/s (desktop, high, night): 50.7 → 59.9 fps, frames over 33 ms 163 → 3, the
  worst frame 1,967 → 83 ms, draw calls median 1,391 → 166 (most 3,040 → 576); a stand-in's build is at most 7 ms.
  Geometries on the GPU at the Launchpad 2,308 → 957, textures 151 → 69 (what's never drawn is never uploaded).
- `?debug=1` shows fps, draw calls and triangles (scene and whole frame) and the streamer's counts. `meta.stats()` returns them, `meta.stream.stats()` the pieces in each state.
- Distant players (`lod.js`): see "Distant players at lower detail" below.
- The frame allocates nothing in steady state (events allocate their payloads).

## Sendlings (`sendlings/`)

Your avatar is your active Sendling (SENDLINGS.md, the owner's decision 1). Its look is data on the one Sendling model
(`game/assets-src/sendlings/TRAITS.md`): the tint pack recolours the avatar's own `Tint_*` material copies, the Eye
Shape and Eye Colour bands (`public/meta/sendling-looks.json`) swap the pupils' geometry for the eye kit's
(`models/meta/sendling-eyes.glb`) and add its lids, lashes and iris under the rig's eye and pupil nodes, and every worn
wardrobe piece hangs on its slot's empty (`models/wardrobe/manifest.json`; the hand slots decide the mitten; a piece
that fills several slots, the manifest's `slots`, hangs once, in the right hand for the two-handed toys). The model
itself, its carved mouth included, is never edited.

- **A look** is the world card's `sendling`: `{ id, name, level, tint, eyeShape, eyeColour, worn: [16 ledger ids] } | null`
  (`welcome.you`, `join`, `look`; ids as decimal strings). `null` or a missing field draws today's look (your colours and
  Season Hall items). Season Hall pieces the Sendling wears (head, face, back, trail) are drawn as Season items are today;
  a slot it leaves empty shows the Send ID's own Season Hall look, which keeps working as it is.
- **You**: `index.js` reads `sendlingAccount`, `sendlingInfo` and `wardrobeWornOf` (on load, after a sign-in, after any of
  your moves that touches a Sendling, the wardrobe or a ledger item, and once a minute) and calls
  `players.setMine({ sendling, chain: true })`; a changed look sends `{t:"look"}`, so the server re-reads it and everyone
  around sees it. The server's copy of your own Sendling never overrides the chain read.
- **Others**: `players.js` draws each card's `sendling` with `dressAvatar` and puts `🧸 Name Lv N` on the nameplate beside
  the Send ID (`looks.js` `plateText`).
- **The pill** (`.sl-pill`, first in `.fun-hud`): your free Toy Box while it waits (Sendy says so once, gently), a box to
  open or a Sendling to pick, then your Sendling's name and level; a Frenship point earned shows a cheer, hearts, sparks.
- **The 👕 Slots bar** (`hud.js`, `.sl-hud` right under the pill; `openSendlingHud()`): a card that never pauses the
  world, so you keep steering. The slots as the chain books them (`wardrobeLoadoutOf`: the ten named ones, a spare one
  once filled; a two-handed toy shows in both hands): tap a worn one to take it off, an empty one for what you hold that
  fits it. Putting on never swaps on the chain, so whatever those slots hold comes off first (`chain.js` `putOn`, one
  move more). Under them the Pocket (with the module `sendlingPocket`): its tokens, and put in or take out by your own
  wallet (approve the pocket contract first; never relayed). Hidden without the module or a Send ID.
- **The sheet** (Menu → 🧸 My Sendling, `openSendling(focus)`): 🎁 Toy Box (claim the free one, open, wait for the
  settle: the server's keeper settles opened boxes, and past 15 s a signed-in player's own relayed `sendlingSettle` does,
  with a button after 12 s; the ten choices as 3D pictures from one offscreen renderer, with traits and Shine; adopt),
  🧸 Sendlings (play as one, name it), 👕 Dress (sixteen slots, wardrobe and Season items to put on and take off, saved
  looks), 💛 Care (Frenship, treats; the show plays on the turntable at once and on you when the sheet closes), 🔗 More (the
  Slots bar, and every Sendling Isle place's Play tab: the Hatchery, the Fitting Room, the Pocket, the workshop, prize
  draws, the rally, rentals, offers and the Loom, disabled with the reason when this world has no such place or
  module). Every move is `act()` around `rhAct()` (relayed for a signed-in Send ID) or,
  for a staked adoption and the Pocket, the wallet's `sendAs()`. A move whose relay estimate is over the relay's gas cap (glue
  `RELAY_GAS_CAP`, 3M: the moves that earn XP need about 3.1M gas left for the earn, so they estimate near 3.5M)
  goes to the player's own wallet instead (`chain.js` `move()`; a practice visitor's signs without a pop-up).
- `window.metaSendlings`: `refresh()`, `open(focus)`, `celebrate("pat" | "treat")`, `mine`, `pill`.
- Tests: `game/meta/test/sendlings-client.test.mjs` (ids, bands, packs, the card's shape, the Season merge, and the art's
  parity with the code: the kit's nodes, the rig's empties, every wardrobe item's slot and file) and
  `sendlings-slots.test.mjs` (the sixteen slots, masks both ways, where a piece goes, the seed's slot names).
## Distant players at lower detail (`lod.js`)

- **Up close** (under `LOD.near`, 24 m from the camera), a remote player is the full Sendling, exactly as
  avatar.js makes it: about 25 draw calls, its clips, its items, its blob shadow and the carved mouth.
- **Past `LOD.far`** (30 m), it is one instance of a stand-in, baked once from the same `sendling.glb`
  (`bakeSendling`):
  - the rest pose, fitted like avatar.js (1.8 m, feet at the origin);
  - every part merged and cut down by vertex clustering (a cell about 15% of the part's size,
    3 to 11 cm): 9,328 triangles become about 2,400;
  - the eyes' glints left out;
  - a tint slot per vertex (primary, secondary, accent, the mouth's dent without the toy rim, or the
    part's own colour), so each instance wears its player's three colours: its Sendling's tint pack when it
    plays as one (`players.js` hands them over with `e.setFarColors`, from `sendlings/dress.js` `colorsOf`),
    else the player's own;
  - the flame as its own little mesh, in the flame node's frame, in HDR neon for the bloom.
- **Two draw calls for all of them:** every far player is packed each frame into two InstancedMeshes,
  bodies and flames, with tints as instanced attributes. Each one is culled against the camera on its
  own, so only those in view are packed. The meshes grow past 64.
- **The gap:** a player goes far beyond 30 m and comes back under 24 m (`lodLevel`), so someone
  pacing at the edge never flickers.
- **The far pose** (`farPose`): avatar.js's lean, roll, bob, swim pivot and flame thrust, from the
  same motion the full model reads. No clips and no rig.
- **The hidden full model** stays in the scene and ticks 4 times a second. Its flame point (other
  players' jets in `social/players.js`) and its gestures carry on, and it is current when the player
  comes back.
- **What a far stand-in leaves out:** items (Season items, a Sendling's wardrobe pieces), the Eye Shape
  and Eye Colour, and the blob shadow. The name plate (with its `🧸 Name Lv N`), bubbles, emote pops and
  trails are unchanged.
- **NPCs and creatures** are not part of this; they keep their own models.
- **No Sendling GLB** (Sendy's stand-in body): everyone stays at full detail.

Measured with `game/tools/lod-bench.js` (a playtest step script: 1280×800, `?quality=high`, M2 Max over
ANGLE Metal). The remote players were simulated through the social layer, spread through the view
from 4 to 90 m, a quarter of them flying, all walking. In the same session the stand-in was switched
off (`lod.far = 1e9`) and on.

| remote players | scene draw calls | the players' own draw calls | triangles | CPU per frame | render with `gl.finish` |
| --- | --- | --- | --- | --- | --- |
| none | 444 | – | 810k | 3.5 ms | 2.4 ms |
| 1, 45 m away | 470 → 433 | 26 → 2 | 820k → 809k | 3.2 → 3.4 ms | 2.4 → 2.4 ms |
| 20, 4–90 m (3 near) | 860 → 533 | 422 → 80 | 960k → 872k | 4.9 → 4.0 ms | 4.1 → 2.9 ms |
| 60, 4–90 m (11 near) | 1,661 → 656 | 1,232 → 236 | 1,250k → 977k | 8.6 → 4.9 ms | 6.7 → 3.6 ms |
| 20, all within 20 m (all full detail) | 824 → 814 | 390 → 390 | 947k → 943k | about the same | about the same |

In each row, the first number has the stand-in off and the second has it on. "The players' own draw
calls" is the same view with the players' roots hidden, subtracted.

- **Up close:** a full Sendling in view costs up to 26 draw calls.
- **Far:** all the far ones together cost 2.
- **Unchanged:** name plates and trails.
- **Frame time:** it follows the draw calls. With 60 players, the CPU time per frame and the render
  time both fall by about 45%.
- **Under load:** an earlier run while the machine was heavily loaded compared the code before
  `lod.js` with this code. With 60 players the draw calls went from 1,687 to 697 and the CPU per
  frame from 18.6 to 8.5 ms. The frame rate went from 44.8 fps (95th-percentile frame 49.9 ms) to
  60 fps (16.8 ms).

## Phase 2b: the fun on the way (`fun/`)

`fun/index.js` `installFun()` (call once at boot; no three.js) fills the Menu's Season Pass and
Glitchdex entries, listens for the Konami code (key-ups, a gamepad's presses as controls.js reports
them on the bus as `padPress`, or swipes and two taps), and loads the
3D part when the world mounts. Its CSS is `css/meta-fun.css`. `window.metaFun` is its API in the
console (`stir(i)` starts an encounter in patch `i`; `things`, `grass`, `retro`, `ST`).

| file | what it does |
| --- | --- |
| `progress.js` | `/api/rh/meta/…` calls and the state everything draws from; a guest's progress in this browser; the type triangle and the server's catch odds. |
| `cubes.js` | A Send Block's item and its power: what pops out, the chase, your pill, and other players' (over the quirk relay). `cube-run.js` how it runs and `cube-powers.js` the ten powers are pure; `cube-critters.js` the ten characters; `cube-fx.js` a power on whoever has it. |
| `things.js` | Send Blocks (colliders tagged `sendBlock:<id>`, bounce on `headBump`), placed shards, save crystals: instanced, split by material. |
| `grass.js` | Glitchling grass patches (instanced `tallGrass`, bent on one arc a tuft by the plants' wind and push field: `meta.flora.shared`, `PLANT_GLSL`; its own sway where there are no plants), `stats()`, and the per-second encounter roll. |
| `battle.js` | The battle: its own small renderer in `Menu.panel("battle")`, moves, the Capture Cube, `POST /catch`. |
| `panels.js`, `hud.js`, `clock.js` | The Glitchdex and Shards & secrets sheets; the season pill, counters, Sendy's text box, the star banner; `seasonNow()`. |
| `retro.js`, `sounds.js`, `world.js` | The CRT pass on the composer; the chiptune sounds (`Chip.define`); the wiring and the frame loop. |
| `quirks.js` | The quirks (UNIVERSE.md §4): `planFor(world, things)` (world.js plans them before the grass, which keeps clear) and `attachQuirks(world, funApi)` (index.js, once the fun is up): builds, culls (95/72/52 m by tier) and runs them, their prompts, a pool of confetti, rings and ducklings, the silly hats, the `quirk` message out (`metaSocial.link`) and back (the bus's `worldMsg`), the Menu's Quirks entry. `window.metaQuirks`: `list`, `print` (the plan's fingerprint), `visit(q)`, `poke(id)` (its E, for tests), `setDuckHat(on)`, `why()` (what turned spots down), `avoid`. A beach ball asks the server for its last word (guests too) and takes its own kicks back with their stamps. CSS `css/meta-quirks.css`. |
| `quirk-place.js` | Where they stand: seeded, from the layout and fixed lists only (never colliders), so every screen agrees; later, looser passes (`FILL`, `FILL_FLAT`) fit what the first couldn't, the NPCs' posts (`npcPosts`, npcs.js's own search) and their strolls kept clear, ziplines clear of the tall scenery's crowns (`CROWNS`, per tree species, measured from trees.js's geometry; `crownInWay`). |
| `quirk-kinds.js`, `quirk-models.js` | What each of the 17 kinds does; their procedural toy meshes (merged per material) and the ten silly hats. |
| `quirk-sounds.js`, `quirk-words.js`, `quirk-panel.js` | Their chiptune sounds (`q_*`); names, blurbs, Pebble's lines, fortunes, chants; the Menu's Quirks sheet. |

`sounds.js` (the engine's) gained `Chip.define(name, make)` and exposes `Chip.voice`/`Chip.noise`, so
other parts add chiptune sounds without editing its table.

## The checks

- `node game/tools/verb-index.mjs` writes `public/meta/verbs.json` (the Menu's verb search); `--check` fails when it's stale.
- `node game/tools/click-depth.mjs --url http://127.0.0.1:PORT` counts clicks from the front door to every Menu entry, HUD sheet, place tab and verb, and fails above three.
