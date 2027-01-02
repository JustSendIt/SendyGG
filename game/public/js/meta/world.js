// Sendy's Universe: the 3D world as the game's front door. This file puts the
// parts together and runs the frame: the islands, landmarks, props and sky, you
// and the camera, the doors and warp rings, the HUD layer, the music by region,
// the beacon of Go ▶, and the place overlay (a place's page opens over the
// paused, dimmed world; closing it puts you back outside its door).
//
// One world per page, mounted on first use and kept (hidden and paused) while
// the classic map or a page is up, so coming back is instant.
import { SEE } from "../vr/see.js";
import * as THREE from "three";
import { NET } from "../chain.js";
import { P, save } from "../state.js";
import { toast } from "../ui.js";
import { CAT_OF, emblemSVG } from "../engine/art/style.js";
import { LOCATIONS, REGIONS, stateOf } from "../engine/locations.js";
import { badgeOf } from "../engine/meta.js";
import { reducedMotion } from "../engine/loop.js";
import { buildAmbient } from "./ambient.js";
import { fileUrl, getManifest, instantiate, loadClassicLandmarks, loadGLB, loadManifest } from "./assets.js";
import { bakeForInstancing, bakeInPlace } from "./bake.js";
import { createAvatar } from "./avatar.js";
import { setPetWorld } from "./pets/companion.js";
import { createAuras } from "./aura.js";
import { energyLook, onRoad } from "./roadcharge.js";
import { createCharge } from "./roadglow.js";
import { WATER_Y } from "./waves.js";
import { bus } from "./bus.js";
import { VIEW_LABEL, createCamera, nextView } from "./camera.js";
import { createColliders } from "./collide.js";
import { createControls } from "./controls.js";
import { padOwner } from "./door.js";
import { createEngine } from "./engine.js";
import { onPage } from "../onpage.js";
import { exitReach, pickExit } from "./exitspot.js";
import { newestSpot, relaidSpot, settleSpot } from "./lastspot.js";
import { createEntities } from "./entities.js";
import { createHearing } from "./hear.js";
import { bed } from "./ambience.js";
import { createBumps } from "./bump.js";
import { setNight } from "./neon.js";
import { createFx } from "./fx.js";
import { createHud3d } from "./hud3d.js";
import { CLUB_REGION, MOON_REGION, hudRegion } from "./region.js";
import { createInteract } from "./interact.js";
import { createItemUse } from "./itemuse.js";
import { createStance } from "./stance.js";
import { islandsInSteps, LOOKS, patternOf } from "./islands.js";
import { starGates } from "./stargate.js";
import { surfaceOf } from "./surface.js";
import { buildPalace } from "./palace.js";
import { arenasInSteps } from "./sports/arenas-draw.js";
import { createRooms } from "./rooms-in.js";
import { loadTwins, skyFor } from "./twins.js";
import { createLabels } from "./labels.js";
import { layoutSteps } from "./world-layout.js";
import { BASE_WORLD, WORLDS, worldOfRegion } from "./worlds.js";
import { PAL, glowColor, neon, setWhiteNeon, tintNeon, toy, whitenNeon } from "./mats.js";
import { buildingNeon, glowRGB } from "./building-neon.js";
import { Menu, closePanel, panelIsOpen } from "./menu.js";
import { orbitOf } from "./moonorbit.js";
import { createFireLight } from "./peak/reentry.js";
import { createPlayer, TUNE } from "./player.js";
import { createPortalCard } from "./portal-card.js";
import { createStopCard } from "./stop-card.js";
import { takes } from "./bindings.js";
import { backKey, createPortalGuard, destOf, ringTarget } from "./portal-dest.js";
import { propsInSteps, glyphAtlas } from "./props.js";
import { buildSky } from "./sky.js";
import { Chip } from "./sounds.js";
import { Space } from "../sfx.js";
import { STANDIN_FLOOR, buildStandin, tokenMaterials } from "./standins.js";
import { VIEW, applyGraphics, setAutoLook } from "./view.js";
import { createStream } from "./stream.js";
import { LOD } from "./lod.js";
import { go } from "../nav.js";
import { OWNER_LANDS } from "../routes.js";
import { rememberPlay } from "../lastplay.js";
import { EMOTE } from "./social/emote-list.js";
import { liveEmotes } from "./social/emote-picks.js";
import { round2 as round, escHtml as esc } from "../helpers.js";
import { newyearReady } from "../engine/newyear.js";
import { breath, curtain, inSteps } from "../engine/breath.js";
import { linesWithin } from "./road-surface.js";

let Music = null;
import("../engine/music.js").then((m) => (Music = m.Music)).catch(() => {});
// the loading screen (loading.js, opened by main.js): each stage of the build moves its rocket on (and lets it paint)
const loadStep = (label, pct) => {
  const seen = window.SendyLoading?.step(label, pct);
  return SEE.on ? breath() : seen; // (a headset shows none of the page's own pictures: nothing waits for one there)
};

const FOG = "#3a0f4f";
const HOLD_MS = 450; // ms: E held this long on something with a hold (a beach ball's pick up) is a hold, not a tap

let world = null;
let landSpec = null;
let worldId = BASE_WORLD;
/** Which islands this page's world is (worlds.js: Sendy Universe, or the Playground). Set before the first getWorld(). */
export function setWorld(id) {
  if (world) throw new Error("the world is already mounted");
  if (Object.hasOwn(WORLDS, id)) worldId = id;
}
/**
 * Land mode: this page's world is a land of its own (js/meta/land/: the Sendlands), not the islands. Set before the
 * first getWorld(); one world per page, so going between the islands and a land is a page load (main.js).
 */
export function setLand(spec) {
  if (world) throw new Error("the world is already mounted");
  landSpec = spec;
}
/** The world (mounted on the first call). */
export function getWorld() {
  return (world ??= mount(landSpec, landSpec ? null : WORLDS[worldId]));
}
export const worldIfMounted = () => world;

async function mount(LAND = null, WORLD = null) {
  setWhiteNeon(!LAND); // (Sendy Universe's and the Crystal Palace's lights are white, not pink: mats.js; a land keeps its own)
  const params = new URLSearchParams(location.search);
  const host = document.createElement("div");
  host.className = "meta-host";
  host.tabIndex = -1;
  host.setAttribute("role", "application");
  host.setAttribute("aria-label", `${LAND ? LAND.name : "Sendy Universe"}: the 3D world. Move with WASD or the arrow keys, Space to jump, E to go in, M or Tab for the Menu.`);
  document.body.append(host);
  const eng = createEngine(host, { debug: params.get("debug") === "1", quality: params.get("quality"), tonemap: params.get("tm") ?? "neutral" });
  // Settings → Graphics: the quality level (a ?quality= in the address wins) and the render distance (view.js), now
  // and whenever they change
  const graphics = () => applyGraphics(eng, params.get("quality") ? { ...P.settings, gfx: params.get("quality") } : P.settings, LOD);
  graphics();
  addEventListener("meta:graphics", graphics);
  // the auto lag handler's grass and draw distance (engine.js, perf.js): into view.js's VIEW.grass and VIEW.k
  eng.onLook((look) => setAutoLook(look));
  const { scene, camera, renderer } = eng;
  await loadStep("Starting the engine", 8);
  const layer = document.createElement("div");
  layer.className = "meta-layer";
  host.append(layer);
  const labelLayer = document.createElement("div");
  labelLayer.className = "meta-labels";
  layer.append(labelLayer);

  // --- the layout and the assets --------------------------------------------------------------
  // (a land brings its own layout: its regions, its ground, its spawn and portals, no places; land/layout.js)
  // (the islands: Sendy Universe's or the Playground's, worlds.js; a world's layout says which world it is)
  const [json, , art, , classic, roomFits] = await Promise.all([
    LAND ? null : fetch(WORLD.json, { cache: "no-store" }).then((r) => r.json()),
    loadManifest(),
    LAND ? null : import("../engine/art/layout.js").catch(() => null),
    tokenMaterials(),
    LAND || WORLD.layout === "spiral" ? null : loadClassicLandmarks(),
    LAND || WORLD.layout !== "spiral" ? null : fetch("/models/meta/rooms.json").then((r) => r.json()).catch(() => null), // (the rooms that fit inside its buildings: tools/room-fit.mjs)
  ]);
  // the buildings: the Crystal Palace's world has the new ones (walk-in doorways, window rooms, roof parts); the
  // islands (the Playground, and Sendy Universe until worlds.js's switch) keep theirs as they were
  const LANDMARKS = classic ?? getManifest().landmarks ?? {};
  // (a picture between one heavy part and the next, in a headset and on a page: nothing stands still for all of them.
  // engine/breath.js)
  const rested = async (m) => (await breath(), m);
  const layout = LAND ? LAND.layout : await inSteps(layoutSteps(WORLD.layout, json, LOCATIONS, art?.MAP ?? null, REGIONS)); // (world-layout.js: as the server builds it)
  if (!LAND) layout.world = WORLD.id;
  await loadStep("Reading the map", 18);
  const colliders = createColliders(layout);
  LAND?.colliders?.(colliders); // its walls, water and drops

  // --- the night ------------------------------------------------------------------------------
  scene.background = new THREE.Color(PAL.void);
  scene.fog = new THREE.FogExp2(FOG, 0.0031);
  const sky = buildSky(scene, { fogColor: FOG });
  const hemi = new THREE.HemisphereLight("#dfe8d4", "#2a3426", 0.9); // (daynight.js sets both every frame)
  scene.add(hemi);
  const key = new THREE.DirectionalLight("#ffe6cc", 2.4);
  key.castShadow = true;
  key.shadow.camera.left = key.shadow.camera.bottom = -34;
  key.shadow.camera.right = key.shadow.camera.top = 34;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 170;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.045;
  scene.add(key, key.target);
  const KEY_OFF = new THREE.Vector3(38, 64, 30);
  // the light's own frame, for snapping its shadow box to texels
  const L_DIR = KEY_OFF.clone().normalize();
  const L_RIGHT = new THREE.Vector3(0, 1, 0).cross(L_DIR).normalize();
  const L_UP = L_DIR.clone().cross(L_RIGHT).normalize();
  const snapPos = new THREE.Vector3();
  eng.onShadowSize((n) => {
    key.castShadow = n > 0;
    if (n > 0 && key.shadow.mapSize.x !== n) {
      key.shadow.mapSize.set(n, n);
      key.shadow.map?.dispose();
      key.shadow.map = null;
    }
  });
  const fill = new THREE.DirectionalLight("#6fc8ff", 0.5);
  fill.position.set(-60, 30, -10);
  const sunBack = new THREE.DirectionalLight("#ff5ab8", 0.55);
  sunBack.position.set(0, 40, -80);
  scene.add(fill, sunBack);

  await loadStep(LAND ? `Raising ${LAND.name}` : "Raising the land", 28);
  // --- the land, the landmarks, the scenery -------------------------------------------------------
  const land = new THREE.Group();
  land.name = "land";
  scene.add(land);
  // a land has no islands: only its portals (home to the Universe), as the islands draw theirs
  const isl = LAND ? (() => { const time = { value: 0 }, rings = starGates(land, (layout.portals ?? []).map((p) => ({ ...p, to: p.id })), { time }); return { rings, regions: {}, pad: null, update(t) { time.value = t; } }; })() : await inSteps(islandsInSteps(land, layout, colliders));
  // the sports' stadiums on the Flower of Life (sports/arenas-draw.js): a portal on each field to its sport's page
  await rested();
  if (!LAND && layout.arenas?.length) isl.rings.push(...(await inSteps(arenasInSteps(land, layout, colliders))).rings);
  await rested();
  const places = new Map();
  // every building's neon in one colour of its own, no two neighbours alike, all at one glow (building-neon.js)
  const NEON = buildingNeon(layout.places.values());
  const glowOf = (id) => NEON.has(id) && glowRGB(NEON.get(id));
  for (const p of layout.places.values()) {
    await breath();
    const sb = buildStandin(p);
    tintNeon(sb.group, glowOf(p.id));
    const grp = new THREE.Group();
    grp.name = `place-${p.id}`;
    grp.position.set(p.x, 0, p.z);
    grp.rotation.y = p.ry;
    grp.add(sb.group);
    land.add(grp);
    const [fw, fd] = sb.footprint;
    const tile = colliders.box({ x: p.x, z: p.z, ry: p.ry, hw: fw / 2, hd: fd / 2, y0: 0, y1: STANDIN_FLOOR, tag: `tile:${p.id}` }); // (flush: standins.js SINK)
    const bodyH = sb.height - 5;
    const body = colliders.box({ x: p.x, z: p.z, ry: p.ry, hw: fw / 2 - 1.1, hd: fd / 2 - 1.1, y0: 0, y1: bodyH, tag: `place:${p.id}` });
    const place = { p, grp, sb, cat: CAT_OF[p.id] ?? LANDMARKS[p.id]?.category ?? "social", fam: sb.fam, neon: NEON.get(p.id) ?? null, glow: glowOf(p.id) || null, tile, body, glb: null, glbLoading: false, near: false, state: stateOf(p.id), doorZ: sb.doorLocal[2], tokenY: sb.token.position.y, at: { x: 0, y: STANDIN_FLOOR, z: 0 } };
    setFront(place, sb.doorLocal[2]);
    places.set(p.id, place);
  }
  /** How large a building of footprint fw × fd is drawn (grow: a world's larger-than-life scale). */
  function drawnScale(p, fw, fd) {
    return Math.min(p.grow ?? 1, (p.fit * 2 + 2.4) / Math.max(fw, fd, 1));
  }
  /** The Send tile round building p, half its width and depth in metres: its model's, or its stand-in's when it has none (flora.js). */
  function tileOf(p) {
    const own = LANDMARKS[p.id]?.footprint, [fw, fd] = own ?? places.get(p.id)?.sb.footprint ?? [0, 0];
    const k = own ? drawnScale(p, fw, fd) : 1;
    return fw ? { hw: (fw / 2) * k, hd: (fd / 2) * k } : null;
  }
  /** The door (world) and the spot `out` m in front of it where you stand to go in. */
  function setFront(pl, doorZ, doorX = 0, out = 2.3) {
    const { p } = pl;
    const c = Math.cos(p.ry), sn = Math.sin(p.ry);
    p.door = { x: p.x + doorX * c + sn * doorZ, z: p.z - doorX * sn + c * doorZ };
    p.front = { x: p.x + doorX * c + sn * (doorZ + out), z: p.z - doorX * sn + c * (doorZ + out), ry: p.ry };
    if (pl.at) (pl.at.x = p.front.x), (pl.at.z = p.front.z);
  }
  // the sky's launch pads (public/meta/sky.json `pads`, pads.js): nothing stands on them either
  let skyDoc = null;
  let padSpots = [];
  try {
    skyDoc = await skyFor(LAND ? null : layout, await fetch("/meta/sky.json", { cache: "no-store" }).then((r) => r.json())); // (Sendy Universe: its pads at their twins, twins.js)
    if (!LAND) padSpots = (skyDoc?.pads?.list ?? []).map((q) => ({ x: q.p[0], z: q.p[2], r: (skyDoc.pads.r ?? 3.2) + 1.5 }));
  } catch {}
  // the Moon's top is a region of its own (region.js): the banner, the minimap, the music
  if (skyDoc?.moon && !LAND) layout.regions.moon = { ...MOON_REGION };
  if (skyDoc?.moon?.hollow && !LAND) layout.regions.holomoon = { ...CLUB_REGION };
  const moonPath = skyDoc?.moon && !LAND ? orbitOf(skyDoc.moon) : null; // where the moon goes in its day (a saved spot there is stale)
  // Sendy Universe's presents, map finds and Quirk Hunt (universe-twins.json): no tree or rock grows on one, nor under
  // the hunt's zipline
  if (!LAND && layout.kind === "spiral") {
    const tw = await loadTwins();
    for (const [x, , z] of [...Object.values(tw?.presents ?? {}), ...Object.values(tw?.finds ?? {})]) padSpots.push({ x, z, r: 1.5 });
    for (const h of [...Object.values(tw?.hunt ?? {}), ...(tw?.duck ?? [])])
      for (let k = 0, n = h.b ? 12 : 0; k <= n; k++) padSpots.push({ x: h.x + (n ? ((h.b.x - h.x) * k) / n : 0), z: h.z + (n ? ((h.b.z - h.z) * k) / n : 0), r: 3.8 });
  }
  const onRoad = linesWithin(Object.values(layout.roads).flat());
  const avoid = (x, z, r) => {
    for (const s of padSpots) if ((s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + r) ** 2) return true;
    for (const pl of places.values()) {
      const { p } = pl;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.fit + 3.5 + r) ** 2) return true;
      if ((p.front.x - x) ** 2 + (p.front.z - z) ** 2 < (3.2 + r) ** 2) return true;
    }
    if (onRoad(x, z, 2.9 + r)) return true;
    const lp = layout.launchpad;
    if ((lp.x - x) ** 2 + (lp.z - z) ** 2 < (lp.r + 4 + r) ** 2) return true;
    if (layout.palace?.stair?.low(x, z, r)) return true; // (the Crystal Palace's Grand Stair, where it's low over the ground)
    for (const ring of isl.rings) if ((ring.x - x) ** 2 + (ring.z - z) ** 2 < (3 + r) ** 2) return true;
    for (const a of layout.arenas ?? []) if ((a.x - x) ** 2 + (a.z - z) ** 2 < (a.r + 3.5 + r) ** 2) return true;
    for (const a of Object.values(layout.arrivals)) if ((a.x - x) ** 2 + (a.z - z) ** 2 < (3 + r) ** 2) return true;
    for (const b of layout.bridges)
      for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if ((ex - x) ** 2 + (ez - z) ** 2 < (7 + r) ** 2) return true;
    return false;
  };
  await loadStep(LAND ? "Building the Citadel" : "Building the landmarks", 42);
  // the asset factory's props, baked for instancing (crystal trees, lamps; the trees and bushes are trees.js's, the
  // rocks and cactuses nature.js's, the palms palm.js's)
  const propAssets = {};
  const man = getManifest();
  if (!LAND) await Promise.all(
    Object.entries({ crystal: "crystalTree", lamp: "lamp" }).map(async ([kind, id]) => {
      const e = man.props?.[id];
      if (!e?.file) return;
      const g = await loadGLB(fileUrl(e.file));
      if (g) propAssets[kind] = { geos: bakeForInstancing(g.scene), height: e.height };
    }),
  );
  const props = LAND ? { cull() {}, update() {} } : await inSteps(propsInSteps(land, layout, colliders, avoid, propAssets, { plots: tileOf })); // (a land draws its own: its install)
  // the Crystal Palace's world: its rings of portals (the Deck's, the gates') cast no shadow (glowing rings on plinths,
  // a dozen of them inside the shadow's box on the Deck: draw calls for nothing you'd miss)
  if (layout.kind === "spiral") land.traverse((o) => o.parent?.name === "warpRing" && (o.castShadow = false));
  await loadStep("Growing the trees and flowers", 56);
  const ambient = buildAmbient(scene, glyphAtlas());
  const fx = createFx(scene);

  // --- the hologram look of a place not built yet ---------------------------------------------------
  const holo = new THREE.MeshBasicMaterial({ color: new THREE.Color("#4fe8ff").multiplyScalar(0.9), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
  holo.name = "Neon_holo";
  function applyState(pl) {
    const st = stateOf(pl.p.id);
    pl.state = st;
    if (pl.plate) pl.plate.dataset.state = st;
    // not built yet (no world on this chain, or a module still to come): the landmark shows as a hologram
    const root = pl.glb ?? pl.sb.group.getObjectByName(`body-${pl.p.id}`);
    root?.traverse((o) => {
      if (!o.isMesh || o === pl.sb.token || /neon|Neon_/.test(o.material?.name ?? "")) return;
      o.userData.solid ??= o.material;
      o.material = st === "built" ? o.userData.solid : holo;
      o.castShadow = st === "built";
    });
    pl.relite?.(); // (its stand-in far off is made again from the new look)
  }

  // --- labels: nameplates and ring signs -------------------------------------------------------------
  const labels = createLabels(labelLayer, { max: 14 });
  labels.beside = () => [...layer.querySelectorAll(":scope > .meta-minimap-wrap, :scope > .fun-hud")]; // (what's said to you is never under the map or its chips)
  labels.above = () => document.querySelectorAll(".sg-dock, .sg-hello"); // (nor behind Ask Sendy)
  for (const pl of places.values()) {
    const L = LOCATIONS[pl.p.id];
    const el = document.createElement("div");
    el.className = "meta-nameplate";
    el.style.setProperty("--fam", pl.fam);
    el.innerHTML = `<span class="meta-np-token">${emblemSVG(pl.cat, 22)}</span><b>${esc(L.name)}</b><i class="meta-np-badge" hidden></i><small class="meta-np-state"></small>`;
    pl.plate = el;
    pl.label = labels.add({ anchor: new THREE.Vector3(pl.p.door.x, Math.min(pl.sb.height - 5, 7.2) + 2.4, pl.p.door.z), el, far: 62 });
    applyState(pl);
  }
  for (const ring of isl.rings) {
    const el = document.createElement("div");
    el.className = "meta-ringsign";
    el.style.setProperty("--fam", ring.color);
    el.innerHTML = `<small>${ring.sub ? esc(ring.sub) : ring.href ? "Portal to" : "Warp to"}</small><b>${esc(ring.label)}</b>`; // (a stadium's portal: its name over its sport's)
    labels.add({ anchor: ring.mesh, el, y: 4.6, far: 28, priority: 1 }); // hides with its ring
  }

  // --- you ------------------------------------------------------------------------------------
  await loadStep("Waking your Sendling", 66);
  const avatar = createAvatar({ colors: P.meta3d?.colors ?? null });
  scene.add(avatar.root);
  // pets get about here (pets/companion.js: yours and everyone's): its ground and walls, the camera they keep clear of
  setPetWorld({ scene, ground: (x, z, y) => colliders.ground(x, z, y, 0.25), push: (v, r, lo, hi) => colliders.push(v, r, lo, hi), camera, tier: () => eng.tier });
  const player = createPlayer({ colliders, layout, bus, edge: LAND?.edge ?? null });
  const cam = createCamera(camera, colliders);
  const earAt = new THREE.Vector3();
  const interact = createInteract(bus);
  // Sendy Universe's middle: the Crystal Palace, its Ascension Deck where you arrive, the lift up and down (palace.js)
  const palace = !LAND && layout.kind === "spiral" ? buildPalace(land, layout, colliders, { interact, warp }) : null;
  // the worlds' lights are white, not pink (mats.js): the islands' trims and rails, the Launchpad, the stand-ins, the lamps
  whitenNeon(land);
  // walking into the buildings (both worlds): a landmark with a real doorway gets walls round a room (rooms-in.js)
  const rooms = LAND ? null : createRooms({ root: land, colliders, interact, player, open: (id) => (bus.emit("roomOpen", { id }), enterPlace(id)), fits: roomFits ?? {}, camera });
  const entities = createEntities({ scene, labels, bus });
  // the auras (aura.js): a soft glow round every Sendling in its own colours, and round yours a light on what's near
  // you; yours goes off and on with L, the gamepad's Back or Settings → Graphics (P.settings.aura, saved; the others
  // in your instance see it off too: social/link.js, land/presence.js)
  const auras = createAuras({ scene, groundAt: (x, y, z) => colliders.ground(x, z, y + 0.1, 0.2) });
  const charge = createCharge({ scene }); // the roads' charge round everyone on one (roadglow.js)
  auras.on = P.settings.aura !== false;
  auras.self(avatar.root); // (your light only softly fills your own Sendling: no glare off it)
  eng.onShadowSize((n) => auras.shadows(n)); // (the light goes with the shadow map: one shader rebuild for both)
  addEventListener("meta:aura", () => (auras.on = P.settings.aura !== false));
  /** Your aura on or off: saved, said in a toast (under the water, the dive light's words), and sent to the others. */
  function setAura(on, note = on ? "✨ Aura on" : "Aura off") {
    if ((P.settings.aura !== false) !== Boolean(on)) {
      P.settings.aura = Boolean(on);
      save();
      dispatchEvent(new Event("meta:aura"));
    }
    if (note) toast(note, { ms: 1600 });
  }
  // under the water the dive light and your aura go off and on together (L or the 🔦: sea/torch.js)
  bus.on("diveLight", ({ on, user }) => user && setAura(on, on ? "🔦 Dive light and aura on" : "Dive light and aura off"));
  // how dark it is where you are, 0 … 1 (the auras show only in the dark): the night on the sky's clock (a land's sky
  // is the same clock), a scene its own lights leave dim (a land under the ground or indoors, with no sky: its install
  // lights it; a storm), and the deep sea's dark past the sunlit top
  const lightDark = (v) => 1 - Math.max(0, Math.min(1, (v - 1.4) / 1.6)); // key + hemi: a night's ~1.35, a day's ~4.8
  const darkness = () => {
    let d = Math.max(api.daynight ? api.daynight.state.night : 0, lightDark(key.intensity + hemi.intensity));
    if (player.state.swim === 3) d = Math.max(d, Math.max(0, Math.min(1, (WATER_Y - player.pos.y - 8) / 30)));
    return d;
  };
  // a room with its lamps lit isn't dark, whatever the hour (a clubhouse, the Sendlands' rooms): no aura there, fading
  // as you go in or out (its light on a pale wall an arm away burnt it lime)
  const lamplit = () => Boolean(api.lamplit || api.landRooms?.inside?.());
  let auraDark = 0;
  const LIGHTS = { hemi, key, fill, sunBack };
  const auraOf = (e) => e.kind === "player" && e.avatar && e.root.visible && !e.hid && !e.inCar && !e.auraOff && auras.add(e.root.position, e.avatar.tints ?? e.colors, e.root.id * 0.37); // (hidden in a bush: no glow to give them away)
  const hear = createHearing({ entities, bus }); // other players heard from where they are (hear.js)
  // a big bush to hide in (trees.js): the others' names go when they're hidden; you hear when you are
  entities.setHide((x, y, z, slack) => api.trees?.hideAt?.(x, y, z, slack) ?? null);
  bus.on("hidden", ({ on }) => toast(on ? "🌿 Hidden in the bush: no one can see you" : "👀 Out of the bush: you can be seen", { ms: 2200 }));
  const coarse = matchMedia("(pointer: coarse)").matches;
  const SEA_ON = !LAND && params.get("sea") !== "0"; // the sea between the islands (?sea=0 leaves it out; a land has none)
  let ocean = null; // the sea (ocean.js), once it has loaded
  let jetskis = null; // the Send Jet Skis off every shore (jetski.js), once the sea is up

  // --- state -----------------------------------------------------------------------------------
  // the controls' hint line stays up `s` seconds (a phone: 6 at most, the screen is small)
  const hintFor = (s) => (matchMedia("(max-width: 760px), (pointer: coarse)").matches ? Math.min(s, 6) : s);
  const S = {
    running: false,
    visible: false,
    under: null, // the place whose page is open over the world
    region: null,
    near: null,
    t: 0,
    last: 0,
    raf: 0,
    beacon: null,
    beaconPt: null, // (a spot's beacon, not a place's: goToPoint)
    goStep: null,
    warping: false,
    ringCool: 3, // just arrived: no ring takes you anywhere for a moment (a saved spot by a portal must not bounce you out)
    doorCool: 0, // seconds after leaving a building when its door ignores a tap (the one that closed the page)
    photo: false,
    hintT: 0,
    savedAt: 0,
    savedPos: new THREE.Vector3(1e9, 0, 0),
    settling: false, // a reload's spot waits for the mountains, the sea and the world server (begin): nothing saved meanwhile
    idleSince: performance.now(),
    started: false,
  };

  let skyHook = null; // the sky (skyworld.js), once it has loaded
  let skiHook = null; // the mountains and the ski resort (ski/index.js), once they have loaded
  let xmasHook = null; // Christmas: the decorations and Sendy's Present Hunt (xmas.js), once the mountains are up
  let newyearHook = null; // January 2027: the New Year Hunt (newyear.js), once the mountains are up
  let showHook = null; // January 2027: the New Year fireworks (fireworks/index.js)
  let findsHook = null; // the map finds (finds.js): a marker at each spot, once the mountains are up
  let surfHook = null; // surfing on the mountains' shores (surf/index.js), once the sea and the mountains are up
  let sportsHook = null; // Send Sports: the stadium islands and their matches (sports/index.js), once the sea and the mountains are up
  let skateHook = null; // Skate Island: a skate park on its own island in the sea (skate/island.js), once the sea and the mountains are up
  let circuitHook = null; // the Send Sky Circuit: its track, garage, cars and races (circuit/index.js), once the mountains are up
  let landHook = null; // a land's own install (land/: the Sendlands' art, foes and systems), in land mode
  let itemUse = null, stance = null; // (made once api is: itemuse.js, stance.js)
  const controls = createControls({
    canvas: eng.canvas,
    layer,
    active: () => S.visible && S.running && !S.warping,
    onAction,
  });
  // the player's crosshair (Settings → Crosshair: P.settings.xhair, with the account), again whenever the sheet changes it
  const crosshair = () => controls.setCrosshair(P.settings.xhair);
  crosshair();
  addEventListener("meta:crosshair", crosshair);
  padOwner.owner = () => S.visible && S.running && !Menu.isOpen() && !panelIsOpen() && !onPage(".sheet.open, .dlg.open:not(.dlg-min), .modal");

  const hud = createHud3d(layer, {
    layout,
    moon: LAND ? null : skyDoc?.moon ?? null, // (a land has no Send Moon: its minimap frames the land)
    moonNow: () => window.meta?.space?.center ?? null, // it goes round the world (moonorbit.js)
    coarse,
    onMinimap: () => landHook?.map?.() || Menu.open("places"), // (as M does: a land's own map first, Send Royale's island)
    onWarpTo: (id) => {
      hud.setGo(null);
      warp({ place: id }, { open: true });
    },
    onWalkTo: (id) => {
      hud.setGo(null);
      showBeacon(id);
      host.focus({ preventScroll: true });
    },
  });
  Menu.setWarp((to) => warp(to));
  // others on the minimap: your instance's players where they're drawn (not one hidden in a bush), the rest of the world
  // from the server's map (`map`, once a second: world.mjs mapTick), and the NPCs you're racing (circuit/index.js rivals)
  let worldMap = null; // { at, s: [[id, x, y, z, v]] } (v 1: signed in with SendRH.com, a green dot; guests and the rest white)
  bus.on("worldMsg", (m) => {
    if (m.t === "map" && Array.isArray(m.s)) worldMap = { at: performance.now(), s: m.s };
  });
  hud.setPeople(() => {
    const out = [], rivals = api.circuit?.rivals?.() ?? null;
    const fresh = worldMap && performance.now() - worldMap.at < 3000 ? worldMap.s : null;
    const verified = new Set((fresh ?? []).filter((r) => Array.isArray(r) && r[4] === 1).map((r) => r[0]));
    entities.each((e, id) => {
      if (e.kind !== "player" || e.hid) return;
      const n = Number(id.slice(2));
      if (!Number.isInteger(n) || (n < 0 && !rivals?.has(n))) return;
      out.push({ x: e.root.position.x, z: e.root.position.z, npc: n < 0, verified: n >= 0 && verified.has(n) });
    });
    if (fresh) {
      const you = window.metaSocial?.link?.you?.id;
      for (const r of fresh) {
        if (!Array.isArray(r) || r[0] === you || entities.get(`p:${r[0]}`) || api.trees?.hideAt?.(r[1], r[2], r[3], 0.5)) continue; // (0.5: its metres are whole)
        out.push({ x: r[1], z: r[3], npc: false, verified: r[4] === 1 });
      }
    }
    return out;
  });

  // --- doors and rings -----------------------------------------------------------------------------
  for (const pl of places.values()) {
    interact.add({
      id: `door:${pl.p.id}`,
      place: pl.p.id,
      at: pl.at,
      radius: 3.4,
      get verb() {
        return pl.state === "built" ? "Enter" : "Look at";
      },
      label: LOCATIONS[pl.p.id].name,
      onInteract: () => enterPlace(pl.p.id),
    });
  }
  for (const ring of isl.rings) {
    interact.add({ id: `ring:${ring.to}:${ring.x.toFixed(0)}`, at: { x: ring.x, y: ring.y, z: ring.z }, radius: 2.6, verb: ring.href ? "Enter" : "Warp to", label: ring.label, priority: 0.3, onInteract: () => askRing(ring) });
  }

  // --- every portal asks first (the owner, 2026-12-06: "show a preview and description of where someone is going to end
  // up before the go through a portal and have them confirm that they want to go through the portal then take them to
  // that location"): walking into one (or E at it) stops you at its edge and shows where it goes (portal-dest.js,
  // portal-card.js); Go takes you there as it always did (ringGo), Stay leaves it asleep until you've walked away
  const portalCard = createPortalCard({ parent: layer });
  const portalGuard = createPortalGuard();
  const kitDocs = new Map(); // a World Kit world's own document (its maker's words), as a card for it opens
  const readBack = (key) => {
    try {
      return JSON.parse(localStorage.getItem(backKey(key)) || "null");
    } catch {
      return null;
    }
  };
  const portalDest = (target) => destOf(target, { world: LAND ? null : WORLD.id, layout, back: readBack, places: LOCATIONS, kit: (slug) => kitDocs.get(slug) ?? null, closed: (word) => !NET.ownerLands && OWNER_LANDS.includes(word) });
  const destFor = (ring) => portalDest(ringTarget(ring));
  controls.claim("portal", takes("portal"), () => portalCard.isOpen); // (E and Enter are its Go: bindings.js "portal")
  // a ride with more than one stop asks where to first (stop-card.js: the Sky Gondolas, ski/index.js): its own E, Enter
  // and 1–6 while it's up; Esc, Tab and walking off are this file's, as for a portal's card
  const stopCard = createStopCard({ parent: layer });
  controls.claim("stops", takes("stops"), () => stopCard.isOpen);
  /**
   * A portal asks first: its card (where `target` takes you), Go runs `onGo`. `at`: the portal ({ x, y, z }): walked
   * into, you're stopped at its edge the way you came; walking `reachOut` m off it is Stay. E again (its prompt, the
   * touch E) is Go.
   */
  function askPortal(target, at, onGo, { walked = false } = {}) {
    if (S.warping) return;
    if (portalCard.isOpen && S.cardRing === at) return portalCard.close("go");
    const dest = portalDest(target);
    if (!dest) return onGo(); // (nowhere it can tell: as it always went)
    if (walked) {
      const back = portalGuard.reachIn + 0.5, yaw = player.yaw;
      player.place(at.x - Math.sin(yaw) * back, player.pos.y, at.z - Math.cos(yaw) * back, yaw, true);
    }
    portalGuard.stay(at);
    S.cardRing = at;
    Chip.play?.("door");
    portalCard.open(dest, { onGo: () => ((S.cardRing = null), onGo()), onStay: () => (S.cardRing = null) });
    // a World Kit world's maker's own words, when they come
    const slug = target.word?.match(/^([a-z]{3,20})world$/)?.[1];
    if (slug && !kitDocs.has(slug))
      import("../kit/land.js")
        .then((m) => m.fetchWorld(slug))
        .then((doc) => {
          if (!doc) return;
          kitDocs.set(slug, doc);
          if (S.cardRing === at) portalCard.refresh(portalDest(target));
        })
        .catch(() => {});
  }
  const askRing = (ring, opts) => askPortal(ringTarget(ring), ring, () => ringGo(ring), opts);

  // --- the door's token watches you: Sendy's eyes on the coin of the door you're nearest ---------------------
  const tokenEyes = new THREE.Group();
  tokenEyes.name = "tokenEyes";
  const eyeParts = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.27, 0.93, 0.05);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), toy("#ffffff", { rough: 0.15, rim: PAL.acid, rimStrength: 0.2 }));
    white.scale.set(1, 1.15, 0.62);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), toy("#120a20", { rough: 0.08 }));
    pupil.scale.set(1, 1.1, 0.5);
    pupil.position.z = 0.11;
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), neon("#ffffff", 2));
    shine.position.set(0.05, 0.07, 0.17);
    eye.add(white, pupil, shine);
    tokenEyes.add(eye);
    eyeParts.push({ eye, white, pupil, shine });
  }
  tokenEyes.visible = false;
  let eyesOn = null, blinkIn = 2, bounceT = 0, lastPrompt = null;
  const eyeTmp = new THREE.Vector3();
  function updateEyes(dt, t, promptPlace, reduced) {
    const pl = S.near ? places.get(S.near) : null;
    const want = pl && Math.hypot(player.pos.x - pl.p.front.x, player.pos.z - pl.p.front.z) < 14 && pl.grp.visible ? pl : null;
    if (want !== eyesOn) {
      eyesOn = want;
      if (want) want.sb.token.add(tokenEyes);
      tokenEyes.visible = Boolean(want);
    }
    if (!eyesOn) return;
    // the pupils follow your head
    eyeTmp.set(player.pos.x, player.pos.y + 1.5, player.pos.z);
    eyesOn.sb.token.worldToLocal(eyeTmp);
    for (const e of eyeParts) {
      const dx = eyeTmp.x - e.eye.position.x, dy = eyeTmp.y - e.eye.position.y, dz = Math.max(0.5, eyeTmp.z);
      const l = Math.hypot(dx, dy, dz);
      e.pupil.position.x = (dx / l) * 0.09;
      e.pupil.position.y = (dy / l) * 0.09;
    }
    // a blink every few seconds
    blinkIn -= dt;
    const lid = blinkIn < 0.12 && blinkIn > 0 ? 0.1 : 1;
    if (blinkIn <= 0) blinkIn = 2.2 + Math.random() * 3;
    for (const e of eyeParts) e.eye.scale.y = lid;
    // a happy hop when you're close enough to go in
    if (promptPlace === eyesOn.p.id && lastPrompt !== promptPlace) bounceT = reduced ? 0 : 0.6;
    lastPrompt = promptPlace;
    if (bounceT > 0) {
      bounceT = Math.max(0, bounceT - dt);
      const k = Math.sin((1 - bounceT / 0.6) * Math.PI);
      eyesOn.sb.token.position.y = (eyesOn.tokenY ?? eyesOn.sb.token.position.y) + k * 0.55;
      eyesOn.sb.token.scale.setScalar(1 + k * 0.18);
    } else eyesOn.sb.token.scale.setScalar(1);
  }

  // --- the beacon for Go ▶ ---------------------------------------------------------------------
  const beacon = new THREE.Group();
  beacon.visible = false;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 90, 20, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.gold).multiplyScalar(1.6), transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  beam.material.name = "Neon_beacon";
  beam.position.y = 45;
  const bring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.1, 40).rotateX(-Math.PI / 2), neon(PAL.gold, 3, { side: THREE.DoubleSide }));
  bring.position.y = 0.62;
  beacon.add(beam, bring);
  scene.add(beacon);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 4).rotateX(Math.PI / 2), neon(PAL.gold, 2.6));
  arrow.visible = false;
  scene.add(arrow);
  const beaconTag = document.createElement("div");
  beaconTag.className = "meta-beacon";
  const beaconLabel = labels.add({ anchor: new THREE.Vector3(), el: beaconTag, far: 1e4, priority: 5 });
  beaconLabel.force = false;

  function showBeacon(id) {
    const pl = places.get(id);
    if (!pl) return;
    S.beacon = id;
    S.beaconPt = null;
    beacon.position.set(pl.p.front.x, 0, pl.p.front.z);
    beacon.visible = arrow.visible = true;
    beaconLabel.item.anchor.set(pl.p.front.x, 5.5, pl.p.front.z);
    beaconTag.innerHTML = `📍 <b>${esc(LOCATIONS[id].name)}</b> <span></span>`;
    beaconLabel.force = true;
  }
  /** A beacon on a spot that isn't a place (a world's own quest loop: the Grand Stair's foot, a district's gate). */
  function showPoint(pt) {
    S.beacon = "pt";
    S.beaconPt = pt;
    beacon.position.set(pt.x, pt.y ?? 0, pt.z);
    beacon.visible = arrow.visible = true;
    beaconLabel.item.anchor.set(pt.x, (pt.y ?? 0) + 5.5, pt.z);
    beaconTag.innerHTML = `📍 <b>${esc(pt.name)}</b> <span></span>`;
    beaconLabel.force = true;
  }
  /** Go to a spot: its beacon and the Go card (Warp: pt.warp, if it has a way there; Walk: the beacon). */
  function goToPoint(pt) {
    S.goStep = null;
    showPoint(pt);
    const b = hud.setGo({ id: "pt", name: pt.name, warp: pt.warp ? () => (clearBeacon(), pt.warp()) : null, walk: () => (hud.setGo(null), showPoint(pt), host.focus({ preventScroll: true })) }, Math.hypot(pt.x - player.pos.x, pt.z - player.pos.z));
    setTimeout(() => b?.focus({ preventScroll: true }), 50);
    Chip.play("blip");
  }
  const beaconAt = () => (S.beaconPt ?? places.get(S.beacon)?.p.front ?? null);
  function clearBeacon() {
    S.beacon = null;
    S.beaconPt = null;
    beacon.visible = arrow.visible = false;
    beaconLabel.force = false;
    beaconTag.innerHTML = "";
    hud.setGo(null);
  }

  /** Through a ring: a warp to its region (or home), or out to its own page (a portal: the Sendlands). */
  function ringGo(ring) {
    if (!ring.href) return warp(ring.to === "launchpad" ? { launchpad: true } : { region: ring.to });
    if (S.warping) return;
    S.warping = true;
    // home is a few steps out in front of the portal, toward the way you came (ry faces it): remembered standing in
    // the ring, a hero coming back would wake inside it and be sent straight through again, for ever
    rememberPos(true, { x: ring.x + Math.sin(ring.ry ?? 0) * 4.5, y: ring.y, z: ring.z + Math.cos(ring.ry ?? 0) * 4.5 }, { leaving: ring });
    setTimeout(() => (S.warping = false), 4000); // back here by the browser's back button: walk again
    location.assign(ring.href);
  }

  // --- places: going in and coming out ------------------------------------------------------------
  function enterPlace(id, { tab = null } = {}) {
    if (S.warping) return;
    const pl = places.get(id);
    Chip.play("door");
    if (pl && !reducedMotion()) {
      hud.flash(pl.fam);
      fx.sparks(pl.p.door.x, 2, pl.p.door.z, pl.fam, 16);
    }
    rememberPos(true);
    setTimeout(() => (go(`loc/${id}${tab ? `/${tab}` : ""}`)), reducedMotion() ? 0 : 180);
  }

  /** Puts you outside a place's door. facingDoor: looking at it (arriving) or away from it (leaving). */
  function standAt(id, { facingDoor = false } = {}) {
    const pl = places.get(id);
    if (!pl) return false;
    const f = pl.p.front;
    player.place(f.x, 0.6, f.z, facingDoor ? f.ry + Math.PI : f.ry);
    cam.snap(player);
    if (facingDoor) cam.face(f.ry);
    if (S.started) teleported("door");
    return true;
  }

  // --- warping -----------------------------------------------------------------------------------
  /** Warps you: { place } to its door, { region } to its ring, { moon } into the Holo Moon (true, or a saved moon-local spot), { launchpad: true } home. open: go in after. */
  async function warp(to, { open = false, instant = reducedMotion() } = {}) {
    if (S.warping) return;
    let x, y = 0.6, z, ry, color = PAL.acid, placeId = null, club = null;
    if (to.moon) {
      await api.skyReady;
      const sp = skyHook?.space;
      club = () => (to.moon !== true && sp?.clubSpot?.(to.moon)) || sp?.clubSpot?.() || null; // a saved spot, else the back of the floor
      const c = club();
      if (!c) return void toast("🌙 The Holo Moon isn't up yet: try again in a moment.", { kind: "gold" });
      ({ x, y, z, ry } = c);
      color = CLUB_REGION.color;
    } else if (to.place && places.has(to.place)) {
      const pl = places.get(to.place);
      ({ x, z } = pl.p.front);
      ry = pl.p.front.ry + Math.PI;
      color = pl.fam;
      placeId = to.place;
    } else if (to.at) {
      ({ x, z } = to.at); // (a spot on the ground: the AirDrop plaza at the palace's foot, party/panel.js)
      ry = to.at.ry ?? 0;
    } else if (to.region && layout.arrivals[to.region]) {
      ({ x, z, ry } = layout.arrivals[to.region]);
      color = glowColor(LOOKS[to.region]?.trim ?? color);
    } else {
      ({ x, z, ry } = layout.launchpad.spawn);
      y = layout.launchpad.spawn.y ?? y; // (Sendy Universe's home is the palace's Ascension Deck, high up)
    }
    if (placeId) {
      await landmarkReady(placeId);
      ({ x, z } = places.get(placeId).p.front);
    }
    const from = player.pos.clone();
    bus.emit("warp", { from, to, p: { x, z } });
    if (!instant && S.running) {
      S.warping = true;
      Chip.play("warp");
      fx.warp(from.x, from.y, from.z, color);
      hud.flash(color);
      avatar.squash(1.2);
      await new Promise((r) => setTimeout(r, 300));
    }
    if (club) ({ x, y, z, ry } = club()); // where it is now (it went on round while the warp's flash played)
    player.place(x, y, z, ry);
    cam.snap(player);
    if (to.region || to.place || to.moon) cam.unsettle(); // (off the Deck: the usual view)
    if (placeId) cam.face(places.get(placeId).p.front.ry);
    else if (!to.region && !to.moon && layout.launchpad.spawn.view) cam.face(layout.launchpad.spawn.view.yaw, layout.launchpad.spawn.view.pitch, layout.launchpad.spawn.view.dist);
    skyHook?.space?.warped?.();
    teleported("warp", club ? { region: "space", to: "holomoon" } : null);
    if (!instant) {
      fx.warp(player.pos.x, player.pos.y, player.pos.z, color);
      avatar.squash(-0.8);
    }
    S.warping = false;
    S.ringCool = 1.2;
    portalGuard.arrive(isl.rings, player.pos); // (a ring you land by asks nothing till you've walked off it: b50aa21's rule)
    rememberPos(true);
    if (placeId && S.beacon === placeId) clearBeacon();
    if (open && placeId) enterPlace(placeId);
  }

  // --- the Go ▶ hook: a beacon, a path arrow, and an offer to warp ------------------------------------------
  function goTo(id, { open = false, step = null } = {}) {
    if (!LOCATIONS[id]) return;
    if (open) return warp({ place: id }, { open: true });
    S.goStep = step ? { id, step, at: performance.now() } : null;
    showBeacon(id);
    const pl = places.get(id);
    const b = hud.setGo({ id, name: LOCATIONS[id].name }, pl ? Math.hypot(pl.p.front.x - player.pos.x, pl.p.front.z - player.pos.z) : null);
    setTimeout(() => b?.focus({ preventScroll: true }), 50);
    Chip.play("blip");
  }

  // --- input actions (keys that aren't movement) --------------------------------------------------------
  function onAction(what) {
    const sheet = document.querySelector(".sheet.open");
    switch (what) {
      case "escape":
        if (portalCard.isOpen) return portalCard.close(), true; // (a portal's card: Stay)
        if (stopCard.isOpen) return stopCard.close(), true; // (a ride's "Where to?": Cancel)
        if (skateHook?.escape?.()) return true; // Skate Island's board shop, spots or session
        if (landHook?.escape?.()) return true; // a land's own sheet, dialogue or mini-game closes first (land/host.js)
        if (Menu.isOpen()) return Menu.close(), true;
        if (panelIsOpen()) return closePanel(), true;
        if (S.photo) return setPhoto(false), true;
        if (sheet || document.querySelector(".dlg.open:not(.dlg-min), .fx-reveal, .modal, .meta-talk.open")) return false; // theirs to close (.meta-talk: social/talk.js, the NPC dialogue)
        if (hud.goPlace) return clearBeacon(), true;
        Menu.open();
        return true;
      case "menu":
        if (portalCard.isOpen) return portalCard.focus(), true; // (Tab: to a portal card's buttons, and round them)
        if (stopCard.isOpen) return stopCard.focus(), true; // (Tab: round a ride's stops)
        if (document.querySelector(".dlg.open:not(.dlg-min), .fx-reveal, .modal")) return false;
        Menu.toggle();
        return true;
      case "map":
        if (document.querySelector(".dlg.open:not(.dlg-min), .fx-reveal, .modal")) return false;
        if (landHook?.map?.()) return true; // (a land's own map: Send Royale's island)
        Menu.toggle("places");
        return true;
      case "photo":
        setPhoto(!S.photo);
        return true;
      case "record": // a clip of the world, up to capture.js CLIP_MAX_S: R starts it, R (or its Stop) ends it
        recordClip();
        return true;
      case "view": // V: the free camera → third person over the shoulder → first person (the last two aim at a crosshair)
        if (layout.views) {
          // a land with views of its own (Send Royale: third person, V for first): yours there, the Universe's kept as it was
          S.landView = layout.views[(layout.views.indexOf(S.landView) + 1) % layout.views.length];
          toast(VIEW_LABEL[S.landView]);
          return true;
        }
        P.settings.view = nextView(P.settings.view);
        save();
        toast(VIEW_LABEL[P.settings.view]);
        return true;
      case "objective":
        import("../engine/hud.js").then((m) => m.goObjective());
        return true;
      case "chat":
        if (api.chat) api.chat();
        else Menu.run?.("social") || (Menu.open(), setTimeout(() => document.querySelector('.meta-feature[data-feature="social"]')?.click(), 40));
        return true;
      case "help":
        (S.hintT = hintFor(12)), hud.hint((S.hintOn = true), true);
        return true;
      case "aura": // L (the gamepad's Back): your aura off or on; with the dive light to hand, the two together
        if (ocean?.torch?.can) ocean.torch.toggle();
        else setAura(P.settings.aura === false);
        return true;

      default:
        if (what.startsWith("emote")) {
          const e = liveEmotes()[Number(what.slice(5)) - 1]; // (the ones you picked live: social/emote-picks.js)
          if (!e) return true;
          avatar.gesture(EMOTE[e]?.clip ?? "Wave");
          bus.emit("emote", { e });
          return true;
        }
    }
    return false;
  }

  function setPhoto(on) {
    S.photo = on;
    document.documentElement.classList.toggle("meta-photo-on", on);
    cam.setPhoto(on);
    hud.photo(on, {
      // a picture or a clip of the world alone (no HUD), then capture.js's preview: Download, or Post to SendRH.com
      onSave: () => {
        Chip.play("blip");
        import("../capture.js").then((m) => m.photoOf(eng.canvas, () => eng.render(0, true)));
      },
      onRecord: SEE.on ? null : recordClip,
      onLeave: () => setPhoto(false),
    });
  }
  function recordClip() {
    if (SEE.on) return toast("Clips are for the flat screen. In VR, take a picture instead 📸"); // (nothing is drawn on the canvas a clip records)
    import("../capture.js").then((m) => m.recordCanvas(eng.canvas));
  }

  // --- tap (or click) the ground to walk there ---------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function tapAt(tap) {
    ndc.set(tap.x, tap.y);
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    // a landmark under the tap: walk to its door
    let best = null;
    const th = colliders.ray(o, d, 140);
    if (th < 140) {
      const hx = o.x + d.x * th, hz = o.z + d.z * th;
      for (const q of places.values()) if (Math.hypot(q.p.x - hx, q.p.z - hz) < q.p.fit + 1.5) best = q;
    }
    if (best) {
      player.walkTo(best.p.front.x, best.p.front.z, null, true);
      fx.sparks(best.p.front.x, 0.7, best.p.front.z, best.fam, 8);
      return;
    }
    let x, y, z;
    if (layout.terrain) {
      // a land's hills: where the tap meets the ground itself, if a hero may stand there
      if (th >= 140) return;
      (x = o.x + d.x * th), (y = o.y + d.y * th), (z = o.z + d.z * th);
      if (layout.safeAt && !layout.safeAt(x, z)) return;
    } else {
      if (d.y >= -0.01) return;
      const t = (0.3 - o.y) / d.y;
      (x = o.x + d.x * t), (y = 0.3), (z = o.z + d.z * t);
      if (colliders.ground(x, z, 2, 2) === -Infinity) return;
    }
    player.walkTo(x, z, null, Math.hypot(x - player.pos.x, z - player.pos.z) > 12);
    fx.sparks(x, y, z, PAL.acid, 6);
  }

  // --- the bus: sounds and effects for what the player does ------------------------------------------
  bus.on("jump", ({ double, p }) => {
    Chip.play(double ? "doubleJump" : "jump");
    fx.thrust(p.x, p.y, p.z, double);
    avatar.squash(double ? 0.35 : 0.5);
    if (double) avatar.flip();
  });
  bus.on("land", ({ impact, pound, p }) => {
    const r = layout.islandAt(p.x, p.z);
    fx.land(p.x, p.y, p.z, impact, r ? LOOKS[r]?.top ?? layout.regions[r]?.top ?? null : null);
    avatar.squash(-Math.min(0.9, 0.25 + impact * 0.8));
    if (impact > 0.3 && !avatar.procedural) avatar.gesture("Land", 0.28);
    if (!pound) Chip.play("land", { impact });
  });
  bus.on("pound", ({ p }) => {
    fx.pound(p.x, p.y, p.z);
    Chip.play("pound");
    cam.shake(0.9, reducedMotion());
  });
  bus.on("step", ({ p, speed }) => {
    const r = layout.islandAt(p.x, p.z);
    const top = r ? LOOKS[r]?.top ?? layout.regions[r]?.top : null;
    if (!reducedMotion()) fx.dust(p.x, p.y, p.z, speed > 6 ? 2 : 1, LOOKS[r]?.top);
    Chip.play("step", { surface: surfaceOf({ island: r ? { top, pattern: patternOf(r) } : null, y: p.y }) }); // (meta/surface.js)
  });
  bus.on("headBump", () => Chip.play("bump"));
  // a dodge (A A, D D): a swish, the barrel roll, a puff of dust off the ground
  bus.on("dodge", ({ side, p, grounded }) => {
    Chip.play("dodge");
    avatar.dodge(side);
    avatar.squash(0.25);
    if (grounded && !reducedMotion()) fx.dust(p.x, p.y, p.z, 2, LOOKS[layout.islandAt(p.x, p.z)]?.top);
  });
  const jetAt = new THREE.Vector3(); // where the flame is (the jet leaves from it)
  const R = { jet: 0, puff: 0, thrum: 0, lines: 0 }; // the jet's and puffs' spawn clocks, the thrum's, the speed lines' flash
  // rocket flight: the lift-off (a burst, a stretch, a whoosh), the cut-out, and the first time a word on the controls
  bus.on("flyStart", ({ p }) => {
    Chip.play("flyOn");
    fx.thrust(p.x, p.y, p.z, true);
    if (!reducedMotion()) fx.liftoff(p.x, p.y, p.z);
    avatar.squash(0.7);
    if (!P.meta3d?.flySeen && !layout.ownFly) {
      P.meta3d = { ...(P.meta3d ?? {}), flySeen: 1 };
      save();
      const how = controls.state.touch ? "⤒ up · ⤓ down · double-tap ⤒ to land" : controls.state.pad ? "A up · B down · double-tap A to land" : "Space up · S or ↓ dives · double-tap Space to land";
      toast(`🚀 Rocket mode: ${how}`, { ms: 5200 });
    }
  });
  bus.on("flyStop", ({ landed }) => {
    if (!landed) Chip.play("flyOff");
  });
  // Shift in flight: the blast-off (a burst thrown back from the flame, a stretch, the camera's kick, a flash of speed lines)
  bus.on("blastOff", () => {
    const red = reducedMotion();
    Chip.play("blast");
    avatar.flameAt(jetAt);
    fx.burst(jetAt.x, jetAt.y, jetAt.z, -Math.sin(player.yaw), -Math.cos(player.yaw));
    avatar.squash(0.45);
    cam.kick(6, 0.12, red);
    R.lines = Math.max(R.lines, red ? 0 : 0.55);
  });
  // nitro: a bigger burst, a hotter flame, a harder kick and the speed lines held while it burns
  bus.on("nitroStart", () => {
    const red = reducedMotion();
    Chip.play("nitro");
    avatar.flameAt(jetAt);
    fx.burst(jetAt.x, jetAt.y, jetAt.z, -Math.sin(player.yaw), -Math.cos(player.yaw), true);
    if (!red) fx.sparks(jetAt.x, jetAt.y + 0.4, jetAt.z, "#9fe0ff", 18);
    avatar.squash(0.6);
    cam.kick(11, 0.2, red);
    R.lines = Math.max(R.lines, red ? 0 : 1);
  });
  bus.on("nitroNotReady", () => {
    Chip.play("notReady");
    hud.nitroNo();
  });
  bus.on("nitroReady", () => Chip.play("nitroReady"));
  bus.on("respawn", ({ p }) => {
    Chip.play("respawn");
    fx.respawn(p.x, p.y, p.z);
    cam.snap(player);
    teleported("respawn");
  });
  // every frame: rocket flight's jet from the flame (more with thrust; nitro's hot, on foot too), a float's puffs, the
  // engine's thrum, the nitro gauge and the speed lines, and the first time you float off an island's edge, how to fly
  // back up
  function rocket(dt, reduced) {
    const fl = player.flying, nitro = player.state.nitroT > 0;
    if (fl || player.floating || nitro) {
      avatar.flameAt(jetAt);
      const k = Math.max(0, Math.min(1, (avatar.thrust - 1.5) / 2.1));
      if (fl || nitro) {
        // out of the flame's nozzle, down and back from the way he leans (on foot, nitro streams it out behind)
        const back = -Math.min(0.8, player.state.speed / 18), sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
        R.jet += dt * (reduced ? 10 : (fl ? 26 + k * 46 : 30) + (nitro ? 40 : 0));
        const n = Math.floor(R.jet);
        R.jet -= n;
        if (n) fx.jet(jetAt.x, jetAt.y, jetAt.z, sy * back + player.vel.x * 0.04, fl ? -1 : -0.35, cy * back + player.vel.z * 0.04, nitro ? 1 : k, n, nitro);
        R.thrum -= dt;
        if ((player.state.climb > 0 || player.state.boost || nitro) && R.thrum <= 0) {
          R.thrum = nitro ? 0.16 : 0.24;
          Chip.play("thrum");
        }
      } else if (!player.grounded && player.vel.y < -1) {
        R.puff -= dt;
        if (R.puff <= 0) {
          R.puff = reduced ? 0.6 : 0.28;
          fx.puff(jetAt.x, jetAt.y - 0.1, jetAt.z);
        }
      }
    }
    // the nitro gauge (and the ⚡ button's ring), the speed lines, the held wide view
    const ns = player.nitro;
    if (ns.active > 0) hud.setNitro("active", ns.active / TUNE.nitro, player.flying ? Infinity : ns.active), controls.setNitro("active", ns.active / TUNE.nitro);
    else if (ns.cool > 0) hud.setNitro("cool", 1 - ns.cool / TUNE.nitroCool, ns.cool), controls.setNitro("cool", 1 - ns.cool / TUNE.nitroCool);
    else hud.setNitro("ready", 1, 0), controls.setNitro("ready", 1);
    cam.setNitro(nitro);
    R.lines = Math.max(0, R.lines - dt * 1.6);
    const lines = reduced ? 0 : nitro ? Math.max(R.lines, 0.6 + Math.min(0.3, player.state.speed / 100)) : R.lines * Math.min(1, player.state.speed / 12);
    hud.setSpeed(lines, nitro);
    // off the edge: you float down over the sea (and come back at your last safe spot below the kill plane)
    if (!ocean && !player.grounded && !fl && player.pos.y < -1.5 && !P.meta3d?.flyHint && colliders.ground(player.pos.x, player.pos.z, player.pos.y, 0) === -Infinity) {
      P.meta3d = { ...(P.meta3d ?? {}), flyHint: 1 };
      save();
      toast(`🚀 Double-tap ${controls.state.touch ? "⤒" : controls.state.pad ? "A" : "Space"} to fly back up`, { kind: "gold", ms: 4800 });
    }
  }

  /** Any jump in position that isn't walking (a warp, a respawn, a door): the server hears {t:"region"} before the next mv. */
  /** Tells the world socket (social/index.js); net: { region, to } for a warp into the Holo Moon. */
  function teleported(reason, net = null) {
    bus.emit("teleport", { reason, p: player.pos, region: net?.region ?? layout.regionAt(player.pos.x, player.pos.z), to: net?.to ?? null });
  }

  // --- the frame ---------------------------------------------------------------------------------
  const tmp = new THREE.Vector3();
  let regionCheck = 0, stateCheck = 0, assetCheck = 0;
  function frame(now) {
    S.raf = 0;
    if (!S.running) return;
    // the Menu, a panel or the first-Sendling present (opaque: sendlings/present.js) covers the world: hold the last
    // frame (nothing moves, nothing redraws)
    if (Menu.isOpen() || panelIsOpen() || document.documentElement.classList.contains("on-present")) {
      S.last = now;
      controls.consume();
      S.raf = requestAnimationFrame(frame);
      return;
    }
    // the frame-rate cap (Settings → Graphics, perf.js) leaves this one out: the next is drawn with both frames' time
    if (!eng.pace(now)) {
      S.raf = requestAnimationFrame(frame);
      return;
    }
    const dt = S.last ? Math.min(0.05, (now - S.last) / 1000) : 1 / 60;
    S.last = now;
    S.t += dt;
    const t = S.t;
    const reduced = reducedMotion();
    eng.resize();

    controls.poll();
    const input = controls.state;
    if (input.tap) tapAt(input.tap);
    player.update(dt, input, cam.yaw);
    // a land's fight, right after you move (land/combat.js); an error drops it, never the frame
    if (landHook?.afterPlayer) {
      try {
        landHook.afterPlayer(dt, t, reduced);
      } catch (e) {
        console.error(`${LAND.name} stopped`, e);
        landHook.dispose?.();
        landHook = null;
      }
    }
    // Skate Island's board, right after you move (skate/island.js); an error drops it, never the frame
    if (skateHook) {
      try {
        skateHook.afterPlayer(dt, t, reduced);
      } catch (e) {
        console.error("Skate Island stopped", e);
        skateHook.dispose?.();
        skateHook = null;
      }
    }
    const g = colliders.ground(player.pos.x, player.pos.z, player.pos.y + 0.1, 0.2);
    avatar.root.userData.heightAboveGround = g > -Infinity ? player.pos.y - g : 0;
    avatar.root.position.copy(player.pos);
    const mo = avatar.motion;
    mo.speed = player.state.speed;
    mo.run = input.runNow;
    mo.grounded = player.grounded;
    mo.vy = player.vel.y;
    mo.turn = player.state.turnRate;
    mo.pound = player.state.pound > 0;
    mo.fly = player.flying;
    mo.float = player.floating;
    mo.climb = player.state.climb;
    mo.boost = player.state.boost;
    mo.sink = player.state.sinking;
    mo.nitro = player.state.nitroT > 0;
    avatar.update(dt, t, reduced);
    // what you hold, used (Q: itemuse.js), and the fight stance (G: stance.js), on foot on the islands
    const onFoot = !LAND && !player.hooks.sport && !player.state.ride && !player.state.inCar && !player.state.ski && !player.state.swim && !player.state.frozen;
    controls.setItems(onFoot, avatar.holdsAny, stance.on); // (three values, not an object: every frame)
    if (input.stance) (input.stance = false), onFoot && stance.toggle();
    stance.update(onFoot);
    if (stance.on && avatar.handsN !== S.handsN) stance.rearm();
    S.handsN = avatar.handsN;
    itemUse.update(dt, input, { onFoot: onFoot && !stance.on });
    avatar.setBlob(eng.shadowSize === 0);
    controls.setAirborne(!player.grounded && !player.flying && !player.state.swim && !player.state.ski);
    controls.setFlying(player.flying, player.state.swim > 0, player.state.ski > 0, player.gravityScale === 0 && !player.grounded);
    rocket(dt, reduced);
    const idle = (performance.now() - input.lastInput) / 1000;
    controls.setAim(cam.setView(layout.views ? (S.landView = layout.views.includes(S.landView) ? S.landView : layout.views[0]) : P.settings.view)); // (the crosshair, the pointer lock and mouse look in the aiming views; a land's own views: layout.views)
    cam.setRideCentre(P.settings.rideCentre, P.settings.rideReturn); // (Settings → Controls: riding, the view eases back to straight ahead)
    const walkIn = rooms ?? api.landWalkIn; // (a land's own walk-in rooms: Send Royale's, royale/install.js)
    cam.room(onFoot && walkIn?.holding(player.pos.x, player.pos.y + 1, player.pos.z), walkIn?.doorRay); // (indoors: lower, flatter, nearer, inside)
    cam.update(dt, t, player, input, reduced, idle);
    if (cam.view === "first" && !player.state.mount) {
      const y = cam.yaw + Math.PI;
      player.state.yaw = Math.atan2(Math.sin(y), Math.cos(y));
    }
    if (mo.frame) avatar.root.quaternion.copy(mo.frame); // (a skater's turn is their board's, up a wall and over the lip: skate/rider.js)
    else avatar.root.rotation.y = player.yaw;
    // 3D sound: the ears ride the camera (Free, Third or First), never more than a few metres from your head;
    // equal-power panning at the low quality level (engine/audio/space.js)
    camera.updateMatrixWorld();
    Space.lite(eng.tier <= 1);
    Space.listen(camera, earAt.set(player.pos.x, player.pos.y + 1.4, player.pos.z));
    avatar.root.visible = cam.view === "third" && !(player.hooks.sport && !player.hooks.sport.showsYou) && !player.state.inCar; // (in a Send Sports match the match draws you: sports/view.js, unless the hook says showsYou: Send Royale's drop; sat in a car on the Send Sky Circuit: out of sight)
    ocean?.update(dt, t, reduced); // the sea: waves, swimming's camera, under the water, sea life (ocean.js)
    jetskis?.update(dt, t, reduced); // the Send Jet Skis and their course: the one you ride, the others afloat (jetski.js)

    // what's in reach
    const it = S.warping ? null : interact.update(player.pos, player.yaw);
    const alt = it ? interact.alt : null; // on a ride: what's here from it (F; E stays its way off)
    const carded = portalCard.isOpen || stopCard.isOpen;
    hud.setPrompt(carded ? null : it, carded ? null : alt); // (a portal's card, a ride's stops: they say it all, the prompt waits)
    if (it !== S.lastIt) {
      S.lastIt = it;
      controls.setAct(it ? `${it.verb} ${it.label}` : null);
    }
    if (alt !== S.lastAlt) {
      S.lastAlt = alt;
      controls.setAlt(alt ? `${alt.verb} ${alt.label}` : null);
    }
    if (input.interactAlt && alt) interact.triggerAlt();
    S.doorCool = Math.max(0, S.doorCool - dt);
    if (input.interact && it && !(S.doorCool > 0 && String(it.id).startsWith("door:"))) {
      // something with a hold too (a beach ball: tap to kick, hold to pick up) waits to see which; the rest go now
      if (it.onHold) S.press = { it, t: performance.now() };
      else interact.trigger();
    }
    if (S.press) {
      const k = (performance.now() - S.press.t) / HOLD_MS;
      if (S.press.it !== it) S.press = null; // it went out of reach (or another took its place): nothing
      else if (!input.interactHeld) (S.press = null), interact.trigger(); // let go in time: a tap
      else if (k >= 1) (S.press = null), bus.emit("interact", { id: it.id, hold: true }), it.onHold();
    }
    hud.setHold(S.press ? Math.min(1, (performance.now() - S.press.t) / HOLD_MS) : 0);

    // a ring the camera is about to pass through steps aside (no wall of neon filling the view)
    {
      const cx = camera.position.x, cz = camera.position.z, vx = player.pos.x - cx, vz = player.pos.z - cz, vl = vx * vx + vz * vz || 1;
      for (const ring of isl.rings) {
        (ring.hum ??= bed(ring.bed ?? "portal", { at: { x: ring.x, y: ring.y + 2, z: ring.z }, ref: ring.bed ? 6 : 2.5, range: ring.bed ? 36 : 16 })).update(ring.bed ? 0.25 : 0.5); // its shimmer, or a stadium's crowd round its field (3D sound: ambience.js)
        const rx = ring.x - cx, rz = ring.z - cz;
        const k = (rx * vx + rz * vz) / vl; // where along camera → you the ring sits
        const off = Math.abs(rx * vz - rz * vx) / Math.sqrt(vl);
        const between = k > 0 && k < 0.85 && off < 2.6;
        ring.mesh.visible = !(between || rx * rx + rz * rz < 9) || camera.position.y > ring.y + 6;
      }
    }
    // warp rings: walk into one and it asks first (askRing); walk off and its card goes (Stay)
    S.ringCool = Math.max(0, S.ringCool - dt);
    if (S.cardRing && Math.hypot(player.pos.x - S.cardRing.x, player.pos.z - S.cardRing.z) > portalGuard.reachOut) portalCard.close();
    if (stopCard.at && Math.hypot(player.pos.x - stopCard.at.x, player.pos.z - stopCard.at.z) > (stopCard.at.reach ?? 4)) stopCard.close(); // (walked off a ride's stops: Cancel)
    {
      const ring = portalGuard.frame(isl.rings, player.pos, portalCard.isOpen || S.ringCool > 0 || S.warping);
      if (ring) askRing(ring, { walked: true });
      // its picture warmed as you walk up to one
      for (const r of isl.rings) if (!r.warm && (player.pos.x - r.x) ** 2 + (player.pos.z - r.z) ** 2 < 400) (r.warm = true), portalCard.warm(destFor(r));
    }

    // the region you're in: banner, music. The Moon's top is its own (region.js); over the sea the last one stays.
    regionCheck -= dt;
    if (regionCheck <= 0) {
      regionCheck = 0.25;
      const r = hudRegion(skyHook?.onMoon?.() ?? false, layout.islandAt(player.pos.x, player.pos.z), skyHook?.inClub?.() ?? false);
      if (r && r !== S.region) {
        const from = S.region;
        S.region = r;
        if (from) {
          hud.showBanner(r);
          Chip.play("region");
        } else hud.setRegionName(r);
        Music?.play?.(layout.regions[r]?.music ?? REGIONS[r]?.music ?? "title", { intensity: 0.2, place: r });
        bus.emit("enterRegion", { region: r, from });
      }
    }

    // the landmarks: animate the near ones, hide the far ones, load their models as you come near
    let nearest = null, nd = 18;
    for (const pl of places.values()) {
      const dx = pl.p.x - camera.position.x, dz = pl.p.z - camera.position.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      pl.grp.visible = !pl.inRoom && d < (eng.tier >= 3 ? 230 : eng.tier === 2 ? 165 : 125) * VIEW.k; // (not round you in its room: rooms-in.js)
      if (d < 80 && !reduced) {
        if (pl.glb) {
          pl.mixer?.update(dt);
          pl.sb.token.position.y = pl.tokenY + Math.sin(t * 1.8) * 0.18;
          pl.sb.token.rotation.y = Math.sin(t * 0.9) * 0.45;
        } else {
          tmp.set(player.pos.x - pl.p.x, 0, player.pos.z - pl.p.z).applyAxisAngle(UPV, -pl.p.ry);
          LOOK.x = tmp.x;
          LOOK.z = tmp.z;
          LOOK.pitch = -0.2;
          for (const fn of pl.sb.anim) fn(t, LOOK);
        }
      }
      const pd = Math.hypot(player.pos.x - pl.p.front.x, player.pos.z - pl.p.front.z);
      if (pd < nd) (nd = pd), (nearest = pl.p.id);
    }
    if (nearest !== S.near) {
      S.near = nearest;
      if (nearest) bus.emit("approachPlace", { id: nearest });
    }
    updateEyes(dt, t, it?.place ?? null, reduced);
    assetCheck -= dt;
    if (assetCheck <= 0) {
      assetCheck = 0.25;
      lazyAssets();
      const tierFar = eng.tier >= 3 ? 1 : eng.tier === 2 ? 0.7 : 0.5;
      props.cull(camera.position, 160 * tierFar * VIEW.k, 75 * tierFar * VIEW.k * VIEW.grass); // (grass: its share, view.js)
    }
    stateCheck -= dt;
    if (stateCheck <= 0) {
      stateCheck = 3;
      for (const pl of places.values()) {
        if (stateOf(pl.p.id) !== pl.state) applyState(pl);
        const b = badgeOf(pl.p.id);
        const bel = pl.plate.querySelector(".meta-np-badge");
        const txt = b?.count ? String(b.count) : "";
        if (bel.textContent !== txt) (bel.textContent = txt), (bel.hidden = !txt);
      }
    }

    // the beacon and its arrow
    if (S.beacon && beaconAt()) {
      const bp = beaconAt();
      const d = Math.hypot(bp.x - player.pos.x, bp.z - player.pos.z) + (S.beaconPt ? Math.max(0, Math.abs((bp.y ?? 0) - player.pos.y) - 3) : 0);
      arrow.position.set(player.pos.x, player.pos.y + 2.75 + (reduced ? 0 : Math.sin(t * 4) * 0.08), player.pos.z);
      arrow.rotation.y = Math.atan2(bp.x - player.pos.x, bp.z - player.pos.z);
      if (S.beaconPt && d < 3.5) clearBeacon(); // (a spot's beacon: there)
      arrow.visible = d > 5;
      beam.material.opacity = 0.22 + (reduced ? 0 : Math.sin(t * 3) * 0.08);
      const dm = Math.round(d);
      if (dm !== S.beaconD) {
        S.beaconD = dm;
        const span = beaconTag.querySelector("span");
        if (span) span.textContent = `${dm} m`;
        hud.updateGo(d);
      }
    }

    // the sky: the sun on your own clock, the ranges, space and the moon, the race ring, the launch pads (skyworld.js)
    if (skyHook) {
      try {
        skyHook.update(dt, t, reduced);
      } catch (e) {
        console.error("the sky stopped", e);
        skyHook = null;
        sky.sky.visible = sky.mountains.visible = true; // the old night again
      }
    }
    // the mountains as ground, the ski resort, skiing (ski/index.js)
    if (skiHook) {
      try {
        skiHook.update(dt, t, reduced);
      } catch (e) {
        console.error("the ski resort stopped", e);
        skiHook.dispose?.();
        skiHook = null;
      }
    }
    // the Send Sky Circuit (circuit/index.js): the track's neon, your car, laps, races
    if (circuitHook) {
      try {
        circuitHook.update(dt, t, reduced);
      } catch (e) {
        console.error("the Send Sky Circuit stopped", e);
        circuitHook.dispose?.();
        circuitHook = null;
      }
    }
    // a land's own (land/: its art, weather, foes, systems)
    if (landHook) {
      try {
        landHook.update(dt, t, reduced);
      } catch (e) {
        console.error(`${LAND.name} stopped`, e);
        landHook.dispose?.();
        landHook = null;
      }
    }
    // every vehicle's neon (neon.js): brighter as the sky darkens
    setNight(api.daynight ? api.daynight.state.night : 0.6);
    // Christmas (xmas.js): the decorations in season, the presents
    if (xmasHook) {
      try {
        xmasHook.update(dt, t, reduced);
      } catch (e) {
        console.error("Christmas stopped", e);
        xmasHook.dispose?.();
        xmasHook = null;
      }
    }
    // the New Year (newyear.js, fireworks/): the hunt's presents, the show while one is on
    if (newyearHook) {
      try {
        newyearHook.update(dt, t, reduced);
      } catch (e) {
        console.error("the New Year Hunt stopped", e);
        newyearHook.dispose?.();
        newyearHook = null;
      }
    }
    if (showHook) {
      try {
        showHook.update(dt, t, reduced);
      } catch (e) {
        console.error("the fireworks stopped", e);
        showHook.dispose?.();
        showHook = null;
      }
    }
    // the map finds (finds.js): their markers turn
    if (findsHook) {
      try {
        findsHook.update(dt, t, reduced);
      } catch (e) {
        console.error("map finds stopped", e);
        findsHook.dispose?.();
        findsHook = null;
      }
    }
    // Skate Island (skate/island.js): its card, the HUD and the session while you're near it
    if (skateHook) {
      try {
        skateHook.update(dt, t, reduced);
      } catch (e) {
        console.error("Skate Island stopped", e);
        skateHook.dispose?.();
        skateHook = null;
      }
    }
    // surfing (surf/index.js): the break near you, its patch of breaking sea and the lip, your board, others' boards
    if (surfHook) {
      try {
        surfHook.update(dt, t, reduced);
      } catch (e) {
        console.error("surfing stopped", e);
        surfHook.dispose?.();
        surfHook = null;
      }
    }
    // Send Sports (sports/index.js): the matches near you, your stick to the server, the stadiums' crowds and screens
    if (sportsHook) {
      try {
        sportsHook.update(dt, t, reduced);
      } catch (e) {
        console.error("Send Sports stopped", e);
        sportsHook.dispose?.();
        sportsHook = null;
      }
    }
    // the key light and its shadows follow you, in whole shadow-map texels (no shimmering edges as you walk)
    const texel = 68 / Math.max(512, eng.shadowSize || 1024);
    const lr = player.pos.dot(L_RIGHT), lu = player.pos.dot(L_UP), lf = player.pos.dot(L_DIR);
    snapPos.copy(L_RIGHT).multiplyScalar(Math.round(lr / texel) * texel).addScaledVector(L_UP, Math.round(lu / texel) * texel).addScaledVector(L_DIR, lf);
    key.target.position.copy(snapPos);
    key.position.copy(snapPos).add(KEY_OFF);
    key.target.updateMatrixWorld();

    sky.update(t, camera);
    isl.update(t);
    palace?.update(reduced ? 0 : t);
    (rooms ?? api.landWalkIn)?.update(dt, reduced ? 0 : t);
    props.update(reduced ? 0 : t);
    ambient.update(t, camera, eng.h, reduced);
    fx.update(dt, eng.h / (2 * Math.tan((camera.fov * Math.PI) / 360)));
    entities.update(dt, t, reduced, camera); // the camera: far players drawn as one shared stand-in (lod.js)
    auraDark += ((lamplit() ? 0 : darkness()) - auraDark) * Math.min(1, dt * 5);
    auras.begin(camera, auraDark, t, reduced);
    auras.mine(player.pos, avatar.tints, avatar.root.visible, g);
    entities.each(auraOf);
    auras.end();
    // the roads' energy (roadglow.js): their lanes, and the charge round everyone on one (yours stronger on nitro)
    const look = energyLook(reduced), dk = darkness(), onIt = (p) => p.y < 1.2 && onRoad(p.x, p.z);
    isl.energy?.update(t, look, dk);
    charge.begin(t, look, dk);
    charge.add("me", player.pos, onIt(player.pos), player.state.nitroT > 0, dt);
    entities.each((e) => e.kind === "player" && e.root.visible && !e.hid && charge.add(e.root.id, e.root.position, onIt(e.root.position), null, dt));
    charge.end();
    if (player.state.road && !S.roadTip) {
      S.roadTip = true; // (once a visit; once ever, in this browser)
      try {
        if (!localStorage.getItem("meta.tip.roads")) localStorage.setItem("meta.tip.roads", "1"), toast("⚡ Roads charge your nitro: boost for as long as you stay on them", { ms: 4500 });
      } catch {}
    }
    hear.update(dt);
    labels.update(camera, eng.w, eng.h);
    hud.drawMap(player, cam.yaw, S.beacon ? beaconAt() : null, t);
    S.hintT = Math.max(0, S.hintT - dt);
    if (S.hintT > 0 !== S.hintOn) hud.hint((S.hintOn = S.hintT > 0));

    stream.update(); // (after every module moved its pieces: each one's detail for where the camera is now)
    if (eng.debug) {
      const st = stream.stats();
      eng.debugText.text = `pos ${player.pos.x.toFixed(1)} ${player.pos.y.toFixed(2)} ${player.pos.z.toFixed(1)}  ${S.region ?? "sea"}  near ${S.near ?? "-"}  entities ${entities.size}\nstream: ${st.full} full  ${st.lite} lite  ${st.off} off  ${st.waiting} waiting  k ${st.k}`;
    }
    api.landRooms?.light?.(LIGHTS); // (the last word on the lights: a room's lamps, not the sky)
    eng.render(dt);
    controls.consume();
    if (performance.now() - S.savedAt > 20000) rememberPos(false);
    S.raf = requestAnimationFrame(frame);
  }
  const UPV = new THREE.Vector3(0, 1, 0);
  const LOOK = { x: 0, z: 0, pitch: 0 };

  /** Loads a place's landmark now if it has one (a warp lands at its real door), waiting at most 2.5 s. */
  function landmarkReady(id) {
    const pl = places.get(id);
    const entry = LANDMARKS[id];
    if (!pl || !entry?.file || pl.glb) return Promise.resolve();
    if (!pl.glbLoading) {
      pl.glbLoading = true;
      loading++;
      pl.glbP = loadGLB(fileUrl(entry.file)).then((g) => {
        loading--;
        if (g) swapIn(pl, g, entry);
      });
    }
    return Promise.race([pl.glbP ?? Promise.resolve(), new Promise((r) => setTimeout(r, 2500))]);
  }
  // landmarks load nearest first, two at a time, out to 230 m (the rest keep their stand-ins until you come near)
  let loading = 0;
  function lazyAssets() {
    if (loading >= 2) return;
    const want = [...places.values()]
      .filter((pl) => LANDMARKS[pl.p.id]?.file && !pl.glb && !pl.glbLoading)
      .map((pl) => [Math.hypot(pl.p.x - player.pos.x, pl.p.z - player.pos.z), pl])
      .filter(([d]) => d < 230)
      .sort((a, b) => a[0] - b[0]);
    for (const [, pl] of want.slice(0, 2 - loading)) {
      pl.glbLoading = true;
      loading++;
      pl.glbP = loadGLB(fileUrl(LANDMARKS[pl.p.id].file)).then((g) => {
        loading--;
        if (g) swapIn(pl, g, LANDMARKS[pl.p.id]);
      });
    }
  }
  /**
   * The landmark's model has arrived: baked to a few draw calls, it replaces the stand-in. Its door, emblem and
   * footprint come with it: the Send tile underfoot is walkable, the body (at walking height, up to the door) is solid.
   */
  function swapIn(pl, gltf, entry) {
    const m = instantiate(gltf, { shadows: true });
    whitenNeon(m); // (the worlds' lights are white, not pink: its own copies of the pink neon; mats.js)
    tintNeon(m, pl.glow); // (all its neon in its own colour, none like its neighbours', at the one glow: building-neon.js)
    m.name = `landmark-${pl.p.id}`;
    const baked = bakeInPlace(m, { rim: pl.neon ?? pl.fam, clips: gltf.animations, neonGain: pl.glow ? 1 : undefined });
    const door = m.getObjectByName("Door")?.position ?? new THREE.Vector3(entry.door?.[0] ?? 0, 0.46, entry.door?.[1] ?? 4);
    const emblem = m.getObjectByName("Emblem")?.position ?? (entry.emblem ? new THREE.Vector3(...entry.emblem) : null);
    const low = bandBox(m, -1, 0.85), mid = bandBox(m, 0.85, 6);
    const [fw, fd] = entry.footprint ?? [low.max.x - low.min.x, low.max.z - low.min.z];
    const k = drawnScale(pl.p, fw, fd);
    m.scale.setScalar(k);
    pl.grp.add(m);
    // the stand-in goes (its geometry freed); its token stays, at the Emblem
    for (const c of [...pl.sb.group.children]) {
      if (c === pl.sb.token) continue;
      pl.sb.group.remove(c);
      c.traverse((o) => o.isMesh && o.geometry !== pl.sb.token.geometry && o.geometry.dispose());
    }
    pl.sb.anim.length = 0;
    // the token floats at the Emblem (1.5 m over the door top); the Door empty is the threshold, 0.9 m out
    if (emblem) pl.sb.token.position.set(emblem.x * k, emblem.y * k, emblem.z * k);
    pl.tokenY = pl.sb.token.position.y;
    setFront(pl, door.z * k, door.x * k, 1.3);
    // the colliders: the tile you walk on, the body up to the door
    colliders.remove(pl.tile);
    colliders.remove(pl.body);
    for (const w of pl.walls ?? []) colliders.remove(w); // (a room's walls, if it had come before: rooms-in.js)
    pl.walls = null;
    const at = (lx, lz) => ({ x: pl.p.x + lx * Math.cos(pl.p.ry) + lz * Math.sin(pl.p.ry), z: pl.p.z - lx * Math.sin(pl.p.ry) + lz * Math.cos(pl.p.ry) });
    if (!low.isEmpty()) {
      const c = at(((low.min.x + low.max.x) / 2) * k, ((low.min.z + low.max.z) / 2) * k);
      pl.tile = colliders.box({ ...c, ry: pl.p.ry, hw: ((low.max.x - low.min.x) / 2) * k, hd: ((low.max.z - low.min.z) / 2) * k, y0: 0, y1: Math.min(STEP_UP, door.y * k), tag: `tile:${pl.p.id}` });
    }
    if (!mid.isEmpty()) {
      const z1 = Math.min(mid.max.z, door.z - 0.25);
      const c = at(((mid.min.x + mid.max.x) / 2) * k, ((mid.min.z + z1) / 2) * k);
      pl.body = colliders.box({ ...c, ry: pl.p.ry, hw: ((mid.max.x - mid.min.x) / 2) * k, hd: ((z1 - mid.min.z) / 2) * k, y0: 0, y1: (entry.height ?? 12) * k, walk: false, tag: `place:${pl.p.id}` });
    }
    rooms?.attach(pl, { k, door, mid, entry, baked }); // (a real doorway: walls round a room you can walk into)
    pl.door = baked.door; // (its leaves, folded into the bake: rooms-in.js slides them; null at an open-air gate)
    const idle = gltf.animations?.find((c) => c.name === "Idle"); // (every landmark has DoorOpen too: a mixer only for an Idle)
    if (idle) {
      pl.mixer = new THREE.AnimationMixer(m);
      pl.mixer.clipAction(idle).play();
    }
    pl.glb = m;
    pl.label.item.anchor.set(pl.p.door.x, Math.min(pl.tokenY + 2.2, 10), pl.p.door.z);
    applyState(pl);
    // the Trading Desk's roof board, live (trading-board.js): SendRH.com's Fear & Greed dial and the ETH chart
    if (pl.p.id === "trading") import("./trading-board.js").then((b) => b.mountBoard(m, { near: () => S.visible && Math.hypot(pl.p.x - player.pos.x, pl.p.z - player.pos.z) < b.BOARD.reach })).catch(() => {});
    bus.emit("assetLoaded", { kind: "landmark", id: pl.p.id, calls: baked.calls, triangles: baked.triangles });
  }

  // --- saving where you are --------------------------------------------------------------------------
  // (each world its own saved spot: the islands' is P.meta3d's own, a world with a `pos` key keeps one under it)
  const LS = () => (LAND ? `land.${LAND.id}.pos.${NET.id}` : WORLD.pos ? `meta.pos.${WORLD.pos}.${NET.id}` : `meta.pos.${NET.id}`);
  // where you were: the Universe's in P.meta3d, a land's in P.lands[id] (so neither moves you in the other)
  const posRec = () => (LAND ? P.lands?.[LAND.id] ?? null : WORLD.pos ? P.meta3d?.[WORLD.pos] ?? null : P.meta3d ?? null);
  const setPosRec = (rec) => (LAND ? (P.lands = { ...(P.lands ?? {}), [LAND.id]: { ...(P.lands?.[LAND.id] ?? {}), ...rec } }) : WORLD.pos ? (P.meta3d = { ...(P.meta3d ?? {}), [WORLD.pos]: { ...(P.meta3d?.[WORLD.pos] ?? {}), ...rec } }) : (P.meta3d = { ...(P.meta3d ?? {}), ...rec }));
  function rememberPos(force, at = null, { leaving = null } = {}) {
    if (!S.started || S.settling) return;
    if (leaving) writeBack(at ?? player.pos, leaving === true ? null : leaving);
    S.savedAt = performance.now();
    const where = at ?? layout.saveAt?.() ?? player.pos; // `at`: somewhere else to come back to (out in front of a portal); a land's room: outside its door
    const p = [round(where.x), round(Math.max(0, where.y)), round(where.z)];
    if (!force && S.savedPos.distanceTo(player.pos) < 5) return;
    S.savedPos.copy(player.pos);
    const rec = { p, ry: round(player.yaw), at: Date.now(), moon: at ? null : skyHook?.space?.clubLocal?.() ?? null, ...(layout.version ? { lv: layout.version } : {}) }; // (in the club: where in it, as it goes round)
    try {
      localStorage.setItem(LS(), JSON.stringify(rec));
    } catch {}
    setPosRec(rec);
    save();
  }
  addEventListener("pagehide", () => S.started && rememberPos(true, null, { leaving: true }), { capture: true });
  /**
   * Where you'll come back to here, for a portal's card elsewhere (portal-dest.js backKey: this world's word, a land's
   * id): in words ("by the portal to Robinhood World, on the Ascension Deck") and the view you had as you left.
   */
  function writeBack(p, ring) {
    const near = ring ?? isl.rings.find((r) => (p.x - r.x) ** 2 + (p.z - r.z) ** 2 < 36 && Math.abs((p.y ?? 0) - r.y) < 3);
    const D = layout.palace?.deck;
    const onDeck = D && (p.y ?? 0) > D.y - 3 && Math.hypot(p.x - D.x, p.z - D.z) < D.r + 1;
    const r = layout.regionAt?.(p.x, p.z) ?? layout.islandAt?.(p.x, p.z) ?? null;
    const region = onDeck ? "on the Ascension Deck" : r ? `in ${layout.regions?.[r]?.name ?? REGIONS[r]?.name ?? r}` : "";
    let by = near ? `by the ${near.href ? "portal" : "warp ring"} to ${near.label}` : "";
    if (!by) {
      let best = null, bd = 15 * 15;
      for (const pl of places.values()) {
        const d = (pl.p.front.x - p.x) ** 2 + (pl.p.front.z - p.z) ** 2;
        if (d < bd) (bd = d), (best = pl);
      }
      if (best) by = `outside ${LOCATIONS[best.p.id]?.name ?? best.p.id}`;
    }
    const where = [by, region].filter(Boolean).join(", ") || (LAND?.name ?? WORLD.name);
    let snap = null;
    try {
      eng.render(0, true); // (this frame drawn now, so the canvas still holds it)
      const c = document.createElement("canvas"), src = eng.canvas, w = 320, hgt = 180, k = Math.max(w / src.width, hgt / src.height);
      c.width = w;
      c.height = hgt;
      c.getContext("2d").drawImage(src, (w - src.width * k) / 2, (hgt - src.height * k) / 2, src.width * k, src.height * k);
      snap = c.toDataURL("image/webp", 0.62);
      if (!snap.startsWith("data:image/webp")) snap = c.toDataURL("image/jpeg", 0.7);
    } catch {}
    try {
      localStorage.setItem(backKey(LAND ? LAND.id : WORLD.word), JSON.stringify({ where, snap, at: Date.now() }));
    } catch {}
  }
  const savedRecs = () => {
    let b = null;
    try {
      b = JSON.parse(localStorage.getItem(LS()) || "null");
    } catch {}
    return [posRec(), b];
  };
  /** Where a saved record puts you back: { moon }, { x, y, z, ry } or null (the pad). In the Universe the ground is settled
   *  in begin (lastspot.js: the mountains' and the sea's come in after); a land's rules are its own. */
  function spotOf(rec) {
    if (!rec?.p) return null;
    if (Array.isArray(rec.moon) && rec.moon.length === 4 && rec.moon.every(Number.isFinite)) return { moon: rec.moon };
    // on (or by) the moon's path, where it was is not where it is now (moonorbit.js): from the pad instead
    if (moonPath?.near(rec.p, 30)) return null;
    let [x, y, z] = rec.p;
    // a spot saved inside a portal (before portals saved the way home in front of them) would send you straight back
    // through it: step out in front of it instead
    const ring = (isl?.rings ?? []).find((r) => r.href && (x - r.x) ** 2 + (z - r.z) ** 2 < 9);
    if (ring) [x, z] = [ring.x + Math.sin(ring.ry ?? 0) * 4.5, ring.z + Math.cos(ring.ry ?? 0) * 4.5];
    if (!LAND) return relaidSpot(rec, layout, x, z) ?? { x, y, z, ry: rec.ry ?? 0 }; // (saved before the island was laid out anew: its district's gateway)
    if (layout.version && rec.lv !== layout.version) return null; // (a land laid out anew since: Send Royale's every new island)
    if (colliders.ground(x, z, y + 1, 2) === -Infinity) return null;
    // in a land, a spot saved over a rift, a lake or the sea (mid-flight, or falling) is the nearest safe ground, else the start
    if (layout.safeAt && !layout.safeAt(x, z)) {
      const n = layout.nearestSafe?.(x, z);
      if (!n) return null;
      [x, z] = n;
    }
    return { x, y, z, ry: rec.ry ?? 0 };
  }
  const groundFor = (x, z, footY) => colliders.ground(x, z, footY, 2); // (read when asked: the mountains wrap it once they're in)
  // nothing solid where you'd stand (a spot saved before a building grew or moved there: never back inside a wall)
  const probe = { x: 0, z: 0 };
  const freeAt = (x, y, z) => ((probe.x = x), (probe.z = z), !colliders.push(probe, 0.45, y, y + 1.8));

  /**
   * A reload in the Universe, part two: once the mountains and the sea are in (and, for a Send ID, the world server has said
   * where it last saw you: on another device, say), you go where you were, on dry ground. Anything that moved you meanwhile
   * (a warp link, the launch pad's warp, a door) wins.
   */
  async function settleSaved(rec) {
    S.settling = true;
    const from = player.pos.clone();
    let moved = false;
    const offs = ["warp", "teleport"].map((e) => bus.on(e, () => ((moved = true), (S.settling = false)))); // (and where that took you is saved)
    try {
      const fromServer = async () => {
        const rh = await import("../sendrh/rh.js");
        return rh.rhSignedIn() ? ((await rh.rhApi("meta/last"))?.last ?? null) : null;
      };
      const [, server] = await Promise.all([
        Promise.all([api.seaReady, api.skiReady]),
        Promise.race([fromServer().catch(() => null), new Promise((r) => setTimeout(r, 6000, null))]),
      ]);
      if (moved || S.warping || player.pos.distanceTo(from) > 3) return;
      // the world server's spot when it's the newer by more than the moment between its save and this browser's
      // (and in this world: the server keeps one spot for both, and its region says whose it is: worlds.js)
      const ours = Boolean(LAND) || (worldOfRegion(server?.region) ?? WORLD.id) === WORLD.id;
      const sp = spotOf(server?.p && ours && server.at > (rec?.at ?? 0) + 5000 ? server : rec);
      if (!sp || sp.moon) return;
      const s = settleSpot(sp.x, sp.y, sp.z, groundFor, { free: freeAt });
      if (!s || (Math.hypot(s.x - player.pos.x, s.z - player.pos.z) < 1 && Math.abs(s.y - player.pos.y) < 2)) return;
      player.place(s.x, s.y, s.z, sp.ry);
      cam.snap(player);
      teleported("warp");
    } finally {
      offs.forEach((off) => off());
      S.settling = false;
    }
  }

  // --- show, hide, pause -----------------------------------------------------------------------------
  function start() {
    if (S.running) return;
    S.running = true;
    S.last = 0;
    S.raf = requestAnimationFrame(frame);
    bus.emit("resume");
  }
  function stop() {
    if (!S.running) return;
    S.running = false;
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    bus.emit("pause");
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (S.visible && !S.under) start();
  });

  // where you begin
  function begin(at) {
    if (S.started) return;
    S.started = true;
    rememberPlay(LAND ? location.pathname : "/world", LAND ? location.search : ""); // (the About page's way back: here)
    const rec = newestSpot(...savedRecs());
    const spot = spotOf(rec);
    if (at && places.has(at)) standAt(at, { facingDoor: true });
    else if (spot?.moon) {
      // you were in the Holo Moon: back in where you stood once the sky is up (it has gone on round since), from the pad meanwhile
      const s = layout.launchpad.spawn;
      player.place(s.x, s.y ?? 0.6, s.z, s.ry);
      cam.snap(player);
      const from = player.pos.clone();
      api.skyReady.then(() => S.started && !S.warping && player.pos.distanceTo(from) < 3 && warp({ moon: spot.moon }, { instant: true }));
    } else if (spot) {
      // (the Universe: on the islands' ground now; on the mountains, in the sea or over it, from the pad until they're in)
      const s = LAND ? spot : settleSpot(spot.x, spot.y, spot.z, groundFor, { reach: 0, free: freeAt }) ?? layout.launchpad.spawn;
      S.far = s === layout.launchpad.spawn;
      player.place(s.x, s.y ?? 0.6, s.z, s === layout.launchpad.spawn ? s.ry : spot.ry);
      cam.snap(player);
    } else {
      const s = layout.launchpad.spawn;
      player.place(s.x, s.y ?? 0.6, s.z, s.ry);
      cam.snap(player);
      if (s.view) cam.face(s.view.yaw, s.view.pitch, s.view.dist); // (the Ascension Deck: looking down over the whole world)
      S.hintT = hintFor(14); // a first visit: the controls, for a while
    }
    portalGuard.arrive(isl.rings, player.pos); // (a ring you wake by asks nothing till you've walked off it)
    if (!LAND && !spot?.moon && !(at && places.has(at))) S.settled = settleSaved(rec);
    if (!P.meta3d?.seen) {
      S.hintT = hintFor(14);
      P.meta3d = { ...(P.meta3d ?? {}), seen: 1 };
    }
  }

  await avatar.ready;
  await loadStep("Polishing the neon", 80);
  // a first frame for the shaders to compile before anyone sees it
  // (for the target the world is drawn to, and with the diving light there already, dark: three.js counts the lights in every
  // lit shader, so these would all be made a second time once the sea is in: sea/torch.js takes this one over)
  if (SEA_ON) {
    const l = new THREE.SpotLight("#fff1d6", 0, 38, 0.42, 0.55, 1.4);
    (l.name = "dive-torch"), scene.add(l, l.target);
  }
  if (!LAND && params.get("sky") !== "0") scene.add(createFireLight()); // (the same for the fire you fall in from space with: peak/reentry.js)
  // (a headset has its own made, a few at a time, vr/draw.js: all of these at once and its waiting room would stand still)
  if (!SEE.on) renderer.setRenderTarget(eng.composer.renderTarget1), renderer.compile(scene, camera), renderer.setRenderTarget(null);
  await loadStep("Lighting the sky", 88);

  // every vehicle in the world is solid to every other (bump.js): other riders' first, the jet skis and sleds add theirs
  const bumps = createBumps();
  bumps.add(() => entities.vehicles());
  // the distance streamer (stream.js): the heavy pieces at full detail only near you, a stand-in past that
  const stream = createStream({ camera, engine: eng });
  entities.stream = stream; // (the NPCs and creatures: their models in full near you only)
  // a landmark in full within 70 m (its model's animation, the floating token), one merged stand-in further out to where
  // it hides (below); a hologram (not built on this chain) stays as it is
  if (!LAND)
    for (const pl of places.values()) {
      const show = stream.swap(pl.grp);
      pl.relite = () => {
        if (pl.lite) {
          pl.lite.removeFromParent();
          pl.lite.traverse((o) => o.geometry?.dispose());
          pl.lite = show.lite = null;
        }
        if (pl.stream) pl.stream.liteBuilt = false;
      };
      pl.stream = stream.add({
        id: `place:${pl.p.id}`,
        at: [pl.p.x, pl.p.z],
        r: pl.p.fit ?? 6,
        y: 30,
        near: 70,
        far: 2400, // (past its own distance it hides anyway, below: from high over the town it's still there, merged)
        pin: () => pl.state !== "built",
        lite: () => {
          const l = stream.liteOf(pl.grp, { rim: pl.neon ?? pl.fam });
          if (l) pl.grp.add(l);
          pl.lite = show.lite = l;
        },
        show,
      });
    }
  const api = {
    host,
    action: (what) => onAction(what), // a key's action from a button (the HUD's 🌐 is M: a land's own map, else the places)
    world: LAND ? null : WORLD.id, // which islands (worlds.js), null in a land
    goToPoint, // a beacon on a spot (a world's own quest loop: loops.js)
    rooms, // the walk-in rooms (rooms-in.js), null in a land
    bumps,
    stream,
    minimap: hud, // (hud3d.js: its layers, for a part's own marks on the minimap; the Quirk Hunt's finds)
    layout,
    scene,
    camera,
    engine: eng,
    player,
    avatar,
    auras,
    entities,
    hear,
    interact,
    labels,
    cam,
    colliders,
    controls,
    fx,
    flora: props.flora ?? null, // the grass, flowers and their wind (flora.js): the weather turns the wind up or down
    bus,
    places,
    landmarks: LANDMARKS, // (each place's model: its file, footprint, door; xmasdeco.js dresses each from it)
    palaceDeco: palace?.deco ?? null, // (where the Crystal Palace's Christmas goes: palace.js)
    chat: null,
    /** Shows the world as the screen (route /world): you're outside the door of the place you came out of. */
    show({ from = null } = {}) {
      host.hidden = false;
      host.classList.remove("is-under");
      document.documentElement.classList.add("meta-on");
      S.visible = true;
      begin(null);
      const was = S.under;
      S.under = null;
      if (was || from) {
        // clear of the door on this screen: far enough that the follow camera is not in the wall,
        // and off the mat so the tap that closed the page does not open it again
        const id = was ?? from;
        const f = places.get(id)?.p.front;
        const spot = f && pickExit(f, (x, z) => colliders.ground(x, z, 1, 1.5) > -Infinity, { far: exitReach(cam.state.dist, camera.aspect) });
        if (spot) {
          player.place(spot.x, 0.6, spot.z, spot.yaw);
          cam.snap(player);
          if (S.started) teleported("door");
        } else standAt(id, { facingDoor: false });
        S.doorCool = 0.9;
        controls.state.interact = false;
        bus.emit("leavePlace", { id });
      }
      start();
      host.focus({ preventScroll: true });
      if (S.region) Music?.play?.(layout.regions[S.region]?.music ?? REGIONS[S.region]?.music ?? "title", { intensity: 0.2, place: S.region });
      // a story step waiting for this place's page: point at its control now that you're in
    },
    /** A place's page opens over the world: you stand at its door, the world pauses under it. */
    under(id) {
      host.hidden = false;
      host.classList.add("is-under");
      document.documentElement.classList.add("meta-on");
      S.visible = true;
      begin(id);
      if (S.under !== id) {
        const pl = places.get(id);
        if (pl && Math.hypot(player.pos.x - pl.p.front.x, player.pos.z - pl.p.front.z) > 6) standAt(id, { facingDoor: true });
        S.under = id;
        bus.emit("enterPlace", { id });
        if (S.beacon === id) clearBeacon();
      }
      // one more frame with you at the door, then rest
      if (!S.running) {
        S.running = true;
        S.last = 0;
        frame(performance.now());
      }
      stop();
      controls.hold("page");
      setTimeout(() => controls.release("page"), 0);
      // the step that sent you here: its spotlight, now that the page is up
      if (S.goStep?.id === id) {
        const st = S.goStep.step;
        S.goStep = null;
        import("../engine/story.js").then((m) => m.Story.go(st));
      }
    },
    /** Hides the world (the classic map is up). */
    hide() {
      import("../capture.js").then((m) => m.recording() && m.stopRecording()); // a clip of the world ends with it
      stop();
      S.visible = false;
      host.hidden = true;
      document.documentElement.classList.remove("meta-on");
    },
    get paused() {
      return !S.running;
    },
    get region() {
      return S.region;
    },
    get photo() {
      return S.photo;
    },
    /** What the world is doing (tests and tools). */
    get flags() {
      return { visible: S.visible, running: S.running, warping: S.warping, under: S.under, photo: S.photo, held: controls.held };
    },
    get under_() {
      return S.under;
    },
    warp,
    /** A portal asks first (portal-card.js): askPortal({ word } | { region } | { home }, { x, y, z }, onGo, { walked }). */
    askPortal,
    portalCard,
    portalGuard,
    /** A ride's "Where to?" (stop-card.js): stopCard.open({ kicker, title, stops, pick, at }, { onPick, onCancel }). */
    stopCard,
    goTo,
    clearBeacon,
    enterPlace,
    standAt,
    /** A place's landmark centre, door and front (world metres), for phase 2's items and NPC posts. */
    placePos(id) {
      const pl = places.get(id);
      return pl ? { x: pl.p.x, z: pl.p.z, ry: pl.p.ry, door: { ...pl.p.door }, front: { ...pl.p.front }, region: pl.p.region } : null;
    },
    /** world-items.json offsets → world: (dx, dz) turn with the landmark (+z is the side its door faces). */
    placeToWorld(id, dx = 0, dy = 0, dz = 0) {
      const pl = places.get(id === "launchpad" ? null : id);
      if (id === "launchpad" || !pl) {
        const lp = layout.launchpad;
        return { x: lp.x + dx, y: dy + (id === "launchpad" && lp.pad !== false ? 0.42 : 0), z: lp.z + dz }; // (on the pad, if it has one)
      }
      const c = Math.cos(pl.p.ry), s = Math.sin(pl.p.ry);
      return { x: pl.p.x + dx * c + dz * s, y: dy, z: pl.p.z - dx * s + dz * c };
    },
    setPhoto,
    /** The server's "clamped" before it snaps you: (p) => true when something took care of it (a car: circuit/index.js). */
    clampHook: null,
    /** Puts you exactly at [x, y, z] (the server's "clamped" correction), keeping your facing (and your flight, in the air). */
    snapTo(p, ry = player.yaw) {
      player.place(p[0], p[1], p[2], ry, true);
      avatar.root.position.copy(player.pos);
    },
    stats: () => ({ ...eng.stats(), places: places.size, colliders: colliders.count, region: S.region, pos: player.pos.toArray().map(round) }),
    dispose() {
      stop();
      xmasHook?.dispose?.();
      newyearHook?.dispose?.();
      showHook?.dispose?.();
      findsHook?.dispose?.();
      sportsHook?.dispose?.();
      circuitHook?.dispose?.();
      landHook?.dispose?.();
      removeEventListener("meta:graphics", graphics);
      removeEventListener("meta:crosshair", crosshair);
      setPetWorld(null);
      controls.dispose();
      eng.dispose();
      host.remove();
      world = null;
    },
  };
  window.meta = api; // for the console and tests (its getters stay live)
  // --- the sea between the islands (ocean.js: waves, swimming, sea life, the sea NPCs' spots); ?sea=0 leaves it out ---
  const seaUp = SEA_ON
    ? import("./ocean.js")
        .then(rested)
        .then((m) => inSteps(m.oceanInSteps({ scene, eng, layout, colliders, player, avatar, bus, controls, camera, cam, layer, labels, interact, entities, bumps })))
        .then((o) => (ocean = api.ocean = o))
        .catch((e) => console.error("the sea could not start", e))
    : Promise.resolve(null);
  api.seaReady = seaUp.then(async (o) => {
    if (!o) return o;
    await api.rest();
    await import("./jetski.js")
      .then((j) => (jetskis = api.jetskis = j.createJetskis({ scene, layout, player, avatar, bus, interact, ocean: o, layer, bumps, stream, landAt: (x, z) => api.landAt?.(x, z) ?? false })))
      .catch((e) => console.error("the jet skis could not start", e));
    return o;
  });
  // --- the sky (skyworld.js: the sun on your own clock, the ranges, space and the Send Moon, the stars of space, the sky race,
  // the launch pads); ?sky=0 leaves it out (the old fixed night) ---
  const airFog = scene.fog; // the air's own fog, taken now: under the water the sea swaps in its own
  api.skyReady =
    params.get("sky") !== "0" && LAND?.sky !== false // (a land under the ground or indoors has no sky: its install lights it)
      ? import("./skyworld.js")
          .then(rested)
          .then((m) => m.installSky({ meta: api, sky, lights: { hemi, key, fill, sunBack, keyOff: KEY_OFF, frame: { dir: L_DIR, right: L_RIGHT, up: L_UP }, fog: airFog }, marks: hud.marks, only: LAND ? "daynight" : null }))
          .then((h) => (skyHook = h))
          .catch((e) => console.error("the sky could not start", e))
      : Promise.resolve(null);
  // --- the mountains round the world as ground and the Sendy Ski Resort on them (ski/index.js); ?ski=0 leaves it out ---
  let mountainsUp;
  const mountains = new Promise((ok) => (mountainsUp = ok));
  api.skiReady =
    !LAND && params.get("ski") !== "0"
      ? api.skyReady
          .then(() => import("./ski/index.js"))
          .then(rested)
          .then((m) => m.installSki({ meta: api, hud, layer, skyApi: skyHook, up: mountainsUp }))
          .then((h) => (skiHook = h))
          .catch((e) => console.error("the ski resort could not start", e))
      : Promise.resolve(null);
  // the Send Sky Circuit (circuit/index.js): after the mountains (it wraps their colliders and region); ?circuit=0 leaves it out
  api.circuitReady =
    !LAND && params.get("circuit") !== "0"
      ? api.skiReady
          .then(() => import("./circuit/index.js"))
          .then(rested)
          .then(async (m) => (await m.warmCars(), (circuitHook = api.circuit = m.installCircuit({ meta: api, hud, layer }))))
          .catch((e) => console.error("the Send Sky Circuit could not start", e))
      : Promise.resolve(null);
  // Christmas (xmas.js): after the mountains (a tree on every ski area's plaza); ?xmas=0 leaves it out
  api.xmasReady =
    !LAND && params.get("xmas") !== "0"
      ? api.skiReady
          .then(() => import("./xmas.js"))
          .then(rested)
          .then((m) => m.installXmas({ meta: api }))
          .then((h) => (xmasHook = api.xmas = h))
          .catch((e) => console.error("Christmas could not start", e))
      : Promise.resolve(null);
  // the New Year Hunt (newyear.js) and the New Year fireworks (fireworks/index.js), in Sendy Universe until January is
  // over: after the mountains (the ground its presents stand on, the peaks the rockets rise over); set up from a day
  // before, out of sight, they come out the second Sendmas ends (engine/holidays.js). ?newyear=0 leaves both out
  const newYear = !LAND && layout.kind === "spiral" && newyearReady();
  api.newyearReady = newYear
    ? api.skiReady
        .then(() => import("./newyear.js"))
        .then(rested)
        .then((m) => m.installNewYear({ meta: api }))
        .then((h) => (newyearHook = api.newyear = h))
        .catch((e) => console.error("the New Year Hunt could not start", e))
    : Promise.resolve(null);
  api.fireworksReady = newYear
    ? api.newyearReady
        .then(() => import("./fireworks/index.js"))
        .then(rested)
        .then((m) => m.installFireworks({ meta: api, hud, lights: api.daynight }))
        .then((h) => (showHook = api.fireworks = h))
        .catch((e) => console.error("the fireworks could not start", e))
    : Promise.resolve(null);
  // Sendy Beach (beach/index.js): the umbrellas, huts, palms, courts and games on the sand round the mountains' foot (the
  // sand itself is the mountains' ground: terrain.js BEACH); after the mountains; ?beach=0 leaves the things out
  api.beachReady =
    !LAND && params.get("beach") !== "0"
      ? api.skiReady
          .then((h) => h && import("./beach/index.js").then(rested).then((m) => (api.beach = m.installBeach({ meta: api, M: h.M }))))
          .catch((e) => console.error("Sendy Beach could not start", e))
      : Promise.resolve(null);
  // surfing (surf/index.js): the breaks on the mountains' shores, after the sea and the mountains; ?surf=0 leaves it out
  api.surfReady =
    !LAND && params.get("surf") !== "0"
      ? Promise.all([api.seaReady, api.skiReady])
          .then(() => import("./surf/index.js"))
          .then(rested)
          .then((m) => m.installSurf({ meta: api, hud, layer }))
          .then((h) => (surfHook = api.surf = h))
          .catch((e) => console.error("surfing could not start", e))
      : Promise.resolve(null);
  // the map finds (finds.js): twelve wearables, each at its own spot; after the sea and the mountains (a spot's ground)
  api.findsReady =
    !LAND && params.get("finds") !== "0"
      ? Promise.all([api.seaReady, api.skiReady])
          .then(() => import("./finds.js"))
          .then(rested)
          .then((m) => (findsHook = api.finds = m.installFinds({ meta: api })))
          .catch((e) => console.error("map finds could not start", e))
      : Promise.resolve(null);
  // Send Sports (sports/index.js): the stadium islands between the islands and the mountains; ?sports=0 leaves it out
  api.sportsReady =
    !LAND && params.get("sports") !== "0"
      ? Promise.all([api.seaReady, api.skiReady])
          .then(() => import("./sports/index.js"))
          .then(rested)
          .then((m) => m.installSports({ meta: api, hud, layer }))
          .then((h) => (sportsHook = api.sports = h))
          .catch((e) => console.error("Send Sports could not start", e))
      : Promise.resolve(null);
  // Skate Island (skate/island.js): a skate park on its own island south of the islands, after the sea and the
  // mountains; ?skate=0 leaves it out
  api.skateReady =
    !LAND && params.get("skate") !== "0"
      ? Promise.all([api.seaReady, api.skiReady])
          .then(() => import("./skate/island.js"))
          .then(rested)
          .then((m) => m.installSkateIsland({ meta: api, hud }))
          .then((h) => (skateHook = api.skateIsland = h))
          .catch((e) => console.error("Skate Island could not start", e))
      : Promise.resolve(null);
  // --- a land's own (land/: its art, weather, foes, systems, its players): after the sky, which sets its light ---
  // what your Sendling holds, used (itemuse.js), and the islands' fight stance (stance.js)
  itemUse = createItemUse({ meta: api, avatar, player, fx, scene, colliders, shake: (v) => cam.shake(v, reducedMotion()) });
  stance = createStance({ meta: api, hud, layer });
  api.stance = stance;
  api.land = LAND?.id ?? null;
  // what you see from where you start: the sea, the sky, the mountains and what stands on them. The loading screen waits for it
  // (main.js). Where you were last time out there, or in the sea: all of both, and you in your spot
  api.firstView = () => (S.far ? S.settled : Promise.all([seaUp, api.skyReady, Promise.race([mountains, api.skiReady])]));
  /** Awaited before what nobody can see from there: till you've been let in. */
  api.rest = async () => {
    if (S.far) return;
    await api.firstView();
    if (!S.far) await curtain();
  };
  api.parts = [api.seaReady, api.skyReady, api.skiReady, api.circuitReady, api.xmasReady, api.newyearReady, api.fireworksReady, api.beachReady, api.surfReady, api.findsReady, api.sportsReady, api.skateReady]; // (nobody's let into it in a headset before these: vr/draw.js)
  SEE.world = { api, cam, player, controls, avatar }; // (in VR your head and hands stand in it: vr/view.js)
  api.landReady = LAND
    ? api.skyReady
        .then(() => LAND.install({ meta: api, hud, layer, lights: { hemi, key, fill, sunBack }, sky }))
        .then((h) => (landHook = api.landHook = h))
        .catch((e) => console.error(`${LAND.name} could not start`, e))
    : Promise.resolve(null);
  bus.emit("ready", { world: api });
  // Sendy Universe's own main quest loop, judged here (loops.js; the chapters are the Playground's)
  if (!LAND && layout.kind === "spiral") import("./loops.js").then((m) => m.attachUniverse(api)).catch((e) => console.error("Sendy Universe's quest loop could not start", e));
  // --- phase 2a: the social layer (social/index.js: the world socket, players, chat, NPCs); a land brings its own ---
  if (!LAND) import("./social/index.js").then((m) => m.startSocial(api)).catch((e) => console.error("the social layer could not start", e));
  else import("./social/npcs.js").then((m) => m.startLandNpcs(api)).catch((e) => console.error("the land's NPCs could not start", e)); // (its NPCs and the dialogue box: social/npcs.js)
  // the Sendling bar (sendlings/hud.js): your Sendling's slots and its Pocket, without taking the controls
  import("./sendlings/hud.js").then((m) => m.installSendlingHud(layer)).catch((e) => console.error("the Sendling bar could not start", e));
  // --- end phase 2a ---
  return api;
}

/** The bounding box (in root's frame) of root's vertices between heights y0 and y1. */
/** How high a building's floor may stand over the ground and still be a step up onto it (player.js steps 0.55 m). */
const STEP_UP = 0.52;
function bandBox(root, y0, y1) {
  const box = new THREE.Box3(), v = new THREE.Vector3(), m = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!o.isMesh) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      if (v.y >= y0 && v.y <= y1) box.expandByPoint(v);
    }
  });
  return box;
}
