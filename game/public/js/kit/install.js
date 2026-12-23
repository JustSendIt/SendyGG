// A kit world comes alive (land mode's install: world.js calls it once the sky is up): its ground, plants and bridges
// (islands.js, props.js in its own looks and biomes), its pieces (the Universe's landmarks and props, the kit's own
// buildings, Glitchlings), its characters, its portals, and its game loop: a quest card, a beacon on the next step, a
// sheet to read, a character to talk to, the step before a link out of the game, and the loop's end. In a castle's
// rooms (castle.js "room*") the roof lifts while you're inside, the minimap's chip names the room, the quest's arrow
// leads to the next room's door, and the card's Rooms list hops you to any room or back to the courtyard.
//
// The editor (editor.js) works through the same hooks the world builds with: hook.kit.upsert(piece), remove(id),
// upsertNpc(n), setDoc(doc) (islands, bridges or the theme: the ground again), so what you edit is what visitors see.
import * as THREE from "three";
import { addPortals, buildIslands } from "../meta/islands.js";
import { buildProps } from "../meta/props.js";
import { fileUrl, getManifest, instantiate, loadGLB } from "../meta/assets.js";
import { bakeForInstancing, bakeInPlace } from "../meta/bake.js";
import { neon, tintNeon, toy } from "../meta/mats.js";
import { BOARD_LOOKS, buildKit } from "./build.js";
import { boardFace, pictureFace } from "./signs.js";
import { createNature, createSea, extraModel, natureModel, seaModel } from "./extras.js";
import { heightAt, hillMesh, hillsOf, patchesOf } from "./hills.js";
import { BIOMES } from "../meta/biomes.js";
import { PALM, palmGeos } from "../meta/palm.js";
import { buildCastle } from "./castle.js";
import { buildFountain, seaMaterial, waterTime } from "./water.js";
import { bed } from "../meta/ambience.js";
import { CASTLE, FOUNTAIN, ROOM_REFS, nameOf, sizeOf } from "./catalogue.js";
import { kitLayout } from "./layout.js";
import { dress } from "./dress.js";
import { createKitUi, el, hushStory } from "./ui.js";
import { PICTURED, hostOf, normalise } from "./format.js";
import { Chip } from "../meta/sounds.js";
import { createPortalGuard } from "../meta/portal-dest.js";
import { Menu } from "../meta/menu.js";
import { createProgress } from "./progress.js";
import { toast } from "../ui.js";
import { bus } from "../meta/bus.js";
import { fade, unfade } from "./fade.js";

const D2R = Math.PI / 180;
const SKY_HOUR = { day: 13, dusk: 18.6, night: 23 };
const FAR = { building: 320, kit: 320, prop: 130, creature: 90, portal: 200, quirk: 220, vehicle: 180, nature: 320 };
const NOWHERE = new THREE.Vector3(1e9, 0, 1e9); // (a cull from here shows no plants)
const NO_REC = { c: { box() {}, circle() {}, disc() {} }, clear() {} };
/** The rides a world can have, the game's own (refreshRides): where each lives, what makes them. */
const RIDES = { bike: ["../meta/bike/index.js", "createBikes"], moto: ["../meta/moto/index.js", "createMotos"], sled: ["../meta/sled/index.js", "createSleds"], atv: ["../meta/atv/index.js", "createAtvs"] };
/** The mountains as the rides ask of them, in a World Kit world: summer everywhere, no plazas, no trails, no snow. */
const NO_MOUNTAINS = { center: [0, 0], areas: [], inPlaza: () => false, summerAt: () => true, bikeHillAt: () => false, trailAt: () => ({ trail: null, groomed: 0 }), onMountains: () => false, sandAt: () => 0, quad: null };

/** Records the colliders a build makes, so they can all go again (the ground's, a piece's). */
function recorder(c) {
  const made = [];
  const wrap = {};
  for (const k of ["box", "circle", "disc", "deck"]) wrap[k] = (o) => (made.push(c[k](o)), made[made.length - 1]);
  return {
    c: new Proxy(c, { get: (t, k) => wrap[k] ?? (typeof t[k] === "function" ? t[k].bind(t) : t[k]) }),
    clear() {
      for (const s of made) c.remove(s);
      made.length = 0;
    },
  };
}
const freeObject = (root) =>
  root.traverse((o) => {
    if (o.isMesh || o.isInstancedMesh) o.geometry?.dispose?.();
    // (a board's drawn face and a maker's picture are this piece's own: their textures and materials go too)
    if (o.name === "kit-board-face" || o.name === "kit-picture") (o.material.map?.dispose(), o.material.dispose());
  });

/**
 * @param o.meta  world.js's api (scene, layout, colliders, labels, interact, entities, player, cam, controls, bus, fx)
 * @param o.spec  the land's spec (land.js): { doc, word, slug, edit, mode }
 */
export async function install({ meta, hud = null, layer, spec }) {
  let doc = spec.doc;
  const { scene, colliders, labels, interact, entities, player, controls } = meta;
  const layout = meta.layout;
  const root = new THREE.Group();
  root.name = "kit-world";
  scene.add(root);
  const ui = createKitUi({ layer, theme: doc.theme, controls });
  ui.say = (m) => toast(m, { ms: 2200 });
  // a kit world is its own: the game's story box (its first-visit intro) stays quiet here
  hushStory();
  setTimeout(hushStory, 4000);
  if (doc.banner) ui.banner(doc.banner);

  // --- the sky's clock, the sea far below ------------------------------------------------------------------------
  const params = new URLSearchParams(location.search);
  const pinSky = () => {
    const h = SKY_HOUR[doc.theme.sky];
    if (!params.has("hour")) meta.daynight?.setClock?.(h == null ? null : { hour: h });
  };
  pinSky();
  let sea = null;
  const drawSea = () => {
    if (sea) (root.remove(sea), sea.geometry.dispose(), sea.userData.own && sea.material.dispose()); // (toy()'s are shared)
    sea = null;
    if (!doc.theme.water) return;
    const contained = doc.theme.land === "contained";
    sea = new THREE.Mesh(new THREE.PlaneGeometry(contained ? 1600 : 5000, contained ? 1600 : 5000).rotateX(-Math.PI / 2), contained ? seaMaterial(doc.theme.water) : toy(doc.theme.water, { rough: 0.35, rimStrength: 0 }));
    sea.position.y = contained ? -2.2 : -34; // (a contained land stands in the water, as the Universe's islands do)
    sea.receiveShadow = false;
    sea.name = "kit-sea";
    sea.userData.own = contained;
    root.add(sea);
  };
  drawSea();

  // --- the ground: islands, bridges, the spawn's pad, plants ----------------------------------------------------
  const propAssets = { palm: { geos: palmGeos("full"), height: PALM.height } };
  const man = getManifest();
  await Promise.all(
    Object.entries({ crystal: "crystalTree", rock: "rock", lamp: "lamp" }).map(async ([kind, id]) => {
      const e = man.props?.[id];
      if (!e?.file) return;
      const g = await loadGLB(fileUrl(e.file)).catch(() => null);
      if (g) propAssets[kind] = { geos: bakeForInstancing(g.scene), height: e.height };
    }),
  );
  let ground = null; // { group, rec, props }
  let hills = []; // (hills.js: built with the ground)
  /** The island's ground colour at (x, z) (a hill's, in its biome's colours or the world's own). */
  const topAt = (x, z) => doc.theme.ground?.top ?? BIOMES[layout.regions[layout.islandAt(x, z)]?.biome]?.ground?.top ?? "#3a4434";
  /** Nothing grows where a piece, a character, the pad or a bridge's end is, nor inside a castle's ranges (the
   *  rectangle its rooms make: its courtyard and the passages round its corners). */
  let built = null, footprints = []; // (worked out once a ground: [x, z, radius] a piece)
  const avoid = (x, z, r) => {
    const lp = layout.launchpad;
    if ((lp.x - x) ** 2 + (lp.z - z) ** 2 < (lp.r + 3 + r) ** 2) return true;
    if (built && x > built.x0 - r && x < built.x1 + r && z > built.z0 - r && z < built.z1 + r) return true;
    for (const [fx, fz, R] of footprints) if ((fx - x) ** 2 + (fz - z) ** 2 < (R + 2 + r) ** 2) return true;
    for (const n of doc.npcs) if ((n.x - x) ** 2 + (n.z - z) ** 2 < (2 + r) ** 2) return true;
    for (const b of layout.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if ((ex - x) ** 2 + (ez - z) ** 2 < (7 + r) ** 2) return true;
    return false;
  };
  function buildGround() {
    if (ground) {
      root.remove(ground.group);
      freeObject(ground.group);
      ground.rec.clear();
      ground.props.flora?.detach?.();
    }
    Object.assign(layout, kitLayout(doc));
    dress(layout, doc);
    // hills: the ground the colliders stand you on follows them (walking, riding, what's set down)
    hills = hillsOf(doc);
    if (hills.length) layout.groundAt = (x, z) => (layout.islandAt(x, z) ? heightAt(hills, x, z) : -Infinity);
    else delete layout.groundAt;
    footprints = doc.objects.map((o) => [o.x, o.z, Math.max(...sizeOf(o.kind, o.ref).slice(0, 2)) * 0.5 * o.s]);
    const rooms = doc.objects.filter((o) => ROOM_REFS.includes(o.ref));
    built = rooms.length ? { x0: Math.min(...rooms.map((o) => o.x)) - 8, x1: Math.max(...rooms.map((o) => o.x)) + 8, z0: Math.min(...rooms.map((o) => o.z)) - 8, z1: Math.max(...rooms.map((o) => o.z)) + 8 } : null;
    const group = new THREE.Group();
    group.name = "kit-ground";
    const rec = recorder(colliders);
    buildIslands(group, { ...layout, portals: [] }, rec.c);
    // the spawn's pad in the world's own colours (islands.js draws Sendy Universe's lime and cyan rings)
    const padGlow = group.getObjectByName("launchpad")?.getObjectByName("Neon_pad");
    if (padGlow) {
      const c = padGlow.geometry.getAttribute("color"), t = new THREE.Color(doc.theme.trim);
      for (let i = 0; i < c.count; i++) if (Math.min(c.getX(i), c.getY(i), c.getZ(i)) < 0.85) t.toArray(c.array, i * 3); // (its white ring stays white)
      c.needsUpdate = true;
    }
    if (hills.length) group.add(hillMesh(hills, topAt));
    // the maker's own flower and grass patches, planted by the game's flora with the rest (its look: the patch's island's grass)
    const first = doc.objects.find((o) => o.ref === "grass");
    const placed = { ...patchesOf(doc, hills), look: (first && BIOMES[layout.regions[layout.islandAt(first.x, first.z)]?.biome]?.grass) ?? BIOMES.commons?.grass ?? null };
    const props = buildProps(group, layout, rec.c, avoid, propAssets, { pillars: false, placed });
    root.add(group);
    ground = { group, rec, props };
    props.flora?.attach?.(meta); // (its grass and flowers drawn and stirred: the world was up before this ground)
  }

  // --- the pieces ------------------------------------------------------------------------------------------------
  const pieces = new Map(); // id → { o, group, rec, label, off, door, reach }
  const toWorld = (o, lx, lz) => {
    const ry = o.ry * D2R, s = o.s;
    return { x: o.x + (lx * Math.cos(ry) + lz * Math.sin(ry)) * s, z: o.z + (-lx * Math.sin(ry) + lz * Math.cos(ry)) * s };
  };
  const palette = (o) => {
    const L = o.ref === "welcomeboard" ? BOARD_LOOKS[(o.look ?? 1) - 1] : null; // (a board's look brings its own colours)
    return {
      style: doc.theme.style,
      wall: o.tint ?? L?.frame ?? doc.theme.building,
      roof: o.tint2 ?? doc.theme.roof,
      trim: doc.theme.trim,
      accent: L ? doc.theme.accent : o.tint2 ?? doc.theme.accent,
      ink: doc.theme.ink,
      paper: L ? o.tint2 ?? L.face : doc.theme.paper,
      look: o.look,
    };
  };
  async function makePiece(o, { show = false } = {}) {
    const group = new THREE.Group();
    group.name = `piece-${o.id}`;
    group.position.set(o.x, o.y, o.z); // (every island's ground is y 0)
    group.rotation.y = o.ry * D2R;
    const rec = show ? NO_REC : recorder(colliders); // (only to look at: nothing to bump into)
    const [w, d, h] = sizeOf(o.kind, o.ref);
    let door = [0, d / 2 + 1.5];
    let height = h;
    let room = null;
    const box = (lx, lz, hw, hd, y0, y1, walk = false, lry = 0) => {
      const c = toWorld(o, lx, lz);
      rec.c.box({ ...c, ry: o.ry * D2R + lry, hw: hw * o.s, hd: hd * o.s, y0: o.y + y0 * o.s, y1: o.y + y1 * o.s, walk, tag: `kit:${o.id}` });
    };
    if (o.kind === "kit") {
      const k = CASTLE.has(o.ref)
        ? buildCastle(o.ref, { style: doc.theme.style, stone: o.tint ?? doc.theme.stone, slate: o.tint2 ?? doc.theme.slate, accent: doc.theme.accent, trim: doc.theme.trim, field: doc.theme.ink, water: doc.theme.water ?? "#2f5f6a" })
        : FOUNTAIN.has(o.ref)
          ? buildFountain(o.ref, { stone: o.tint ?? doc.theme.stone, water: doc.theme.water ?? "#2f5f6a" })
          : buildKit(o.ref, palette(o));
      // what's on its face: the board's words, a maker's picture (signs.js)
      if (k.face) {
        const L = BOARD_LOOKS[(o.look ?? 1) - 1];
        k.group.add(o.ref === "welcomeboard" ? boardFace(k.face, { title: o.act?.title || o.label || "", text: o.act?.text ?? "", pics: o.act?.pics ?? [], face: o.tint2 ?? L.face, ink: o.ink ?? L.ink, accent: doc.theme.accent, look: o.look ?? 1 }) : pictureFace(k.face, o.img));
      }
      if (k.spouts) group.userData.fountain = { spouts: k.spouts.map((sp) => ({ ...toWorld(o, sp.x, sp.z), y: o.y + sp.y * o.s, r: sp.r * o.s })), sound: { ...toWorld(o, k.sound.x, k.sound.z), y: o.y + k.sound.y }, bed: null };
      k.group.scale.setScalar(o.s);
      group.add(k.group);
      for (const s of k.solids) {
        const c = toWorld(o, s.x, s.z);
        if (s.t === "box") rec.c.box({ ...c, ry: o.ry * D2R + (s.ry ?? 0), hw: s.hw * o.s, hd: s.hd * o.s, y0: o.y + s.y0 * o.s, y1: o.y + s.y1 * o.s, walk: s.walk ?? false, tag: `kit:${o.id}` });
        else if (s.t === "circle") rec.c.circle({ ...c, r: s.r * o.s, y0: o.y + s.y0 * o.s, y1: o.y + s.y1 * o.s, tag: `kit:${o.id}` });
        else if (s.t === "disc") rec.c.disc({ ...c, r: s.r * o.s, y: o.y + s.y * o.s, tag: `kit:${o.id}` });
      }
      door = k.door;
      height = k.height;
      if (k.room) room = { roof: k.roof, half: k.room, entry: toWorld(o, k.entry[0], k.entry[1]), sign: { ...toWorld(o, k.sign[0], k.sign[1]), y: o.y + k.sign[2] * o.s } };
    } else if (o.kind === "building") {
      const e = man.landmarks?.[o.ref];
      const g = e?.file ? await loadGLB(fileUrl(e.file)).catch(() => null) : null;
      if (g) {
        const m = instantiate(g, { shadows: true });
        tintNeon(m, o.tint ?? doc.theme.trim);
        bakeInPlace(m, { rim: o.tint ?? doc.theme.accent, clips: g.animations });
        m.scale.setScalar(o.s);
        group.add(m);
      }
      const [fw, fd] = e?.footprint ?? [w, d];
      const dz = e?.door?.[1] ?? fd / 2;
      door = [e?.door?.[0] ?? 0, dz + 1.3];
      box(0, 0, fw / 2, fd / 2, 0, 0.5, true);
      box(0, (-fd / 2 + dz - 0.25) / 2, fw / 2 - 1.1, (dz - 0.25 + fd / 2) / 2, 0, e?.height ?? h);
    } else if (o.kind === "prop") {
      const e = man.props?.[o.ref];
      const g = e?.file ? await loadGLB(fileUrl(e.file)).catch(() => null) : null;
      if (g) {
        const m = instantiate(g, { shadows: true });
        if (o.tint) tintNeon(m, o.tint);
        m.scale.setScalar(o.s);
        group.add(m);
      }
      const r = { sendBlock: 0.7, saveCrystal: 0.8, neonPalm: 0.5, crystalTree: 0.6, dataPillar: 0.9, signpost: 0.25, lamp: 0.2, rock: 0.6 }[o.ref];
      if (r) rec.c.circle({ x: o.x, z: o.z, r: r * o.s, y0: o.y, y1: o.y + (e?.height ?? 2) * o.s, tag: `kit:${o.id}` });
      door = [0, 1.6];
      height = e?.height ?? 2;
    } else if (o.kind === "creature") {
      // (added once the piece it replaces has gone: upsert, so the old one's removal never takes the new one)
      group.userData.creature = () => entities.add(`kitc:${o.id}`, { kind: "creature", model: o.ref, name: o.label || nameOf("creature", o.ref), p: [o.x, o.y, o.z], ry: o.ry * D2R });
      door = [0, 1.2];
      height = 1;
    } else if (o.kind === "quirk" && !show) {
      // the game's own quirk, working (meta/fun/quirks.js with this world's plan: refreshQuirks): it draws itself
      door = [0, d / 2 + 1.2];
    } else if (o.kind === "vehicle" && RIDES[o.ref] && !show) {
      // a ride, the game's own (refreshRides): it draws itself, parked where it was put
      door = [0, d / 2 + 1.2];
    } else if (o.kind === "quirk" || o.kind === "vehicle") {
      // the game's own model, standing still (kit/extras.js); something solid to walk round
      const m = await extraModel(o.kind, o.ref, o.tint ? 1 : 0).catch(() => null);
      if (m) {
        m.scale.multiplyScalar(o.s);
        group.add(m);
      }
      box(0, 0, (w / 2) * 0.9, (d / 2) * 0.9, 0, h);
      door = [0, d / 2 + 1.2];
    } else if (o.kind === "nature") {
      // drawn instanced with the world's other nature (refreshNature): nothing of its own to see
      door = [0, d / 2 + 1];
    } else if (o.kind === "portal") {
      const [ring] = addPortals(group, [{ x: 0, z: 0, ry: 0, href: o.act.url ?? `/${o.act.to}`, label: o.label || o.act.title || (o.act.url ? hostOf(o.act.url) : o.act.to) }]);
      group.userData.ring = ring;
      // its own colour (the ring's glow), on copies: every portal shares the ring's materials
      if (o.tint)
        group.traverse((m) => {
          if (!m.isMesh || !m.material?.color) return;
          m.material = m.material.clone();
          m.material.color.set(o.tint);
          m.material.emissive?.set(o.tint);
        });
      for (const s of [-1, 1]) {
        const c = toWorld(o, s * 2.55, 0);
        rec.c.circle({ ...c, r: 0.45, y0: o.y, y1: o.y + 2.3, tag: `kit:${o.id}` });
      }
      door = [0, 0];
      height = 5;
    }
    const at = toWorld(o, door[0], door[1]);
    return { o, group, rec, door: at, height: height * o.s, reach: Math.max(w, d) * 0.5 * o.s, room };
  }
  function nameplate(text, y, anchor, far = 70) {
    const plate = el("div.meta-nameplate.kit-plate", null, [el("b", text)]);
    plate.style.setProperty("--fam", doc.theme.accent);
    return labels.add({ anchor, el: plate, y, far });
  }
  const made = new Map(); // id → the latest build asked for (an older one that finishes later is thrown away)
  async function upsert(o) {
    const ticket = (made.get(o.id) ?? 0) + 1;
    made.set(o.id, ticket);
    const p = await makePiece(o);
    if (made.get(o.id) !== ticket) {
      // a newer change to this piece (or its removal) came while this one was loading
      if (o.kind !== "building" && o.kind !== "prop") freeObject(p.group);
      p.rec.clear();
      return p;
    }
    // its materials' programs made before it's shown (no hitch, no frame without it)
    await meta.engine?.renderer?.compileAsync?.(p.group, meta.camera, scene).catch(() => {});
    if (made.get(o.id) !== ticket) {
      if (o.kind !== "building" && o.kind !== "prop") freeObject(p.group);
      p.rec.clear();
      return p;
    }
    const old = pieces.get(o.id);
    if (old) dropPiece(old);
    pieces.set(o.id, p);
    if (focusOn?.type === "piece" && focusOn.id === o.id) fade(p.group); // (the one you're working on, see-through)
    root.add(p.group);
    p.group.userData.creature?.();
    // its name over its door, its action at the door
    const title = o.label || o.act?.title || null;
    if (title && o.kind !== "creature")
      p.label = p.room ? nameplate(title, 0, new THREE.Vector3(p.room.sign.x, p.room.sign.y, p.room.sign.z), 60) : nameplate(title, 0, new THREE.Vector3(p.door.x, o.y + Math.min(p.height + 1.2, 12), p.door.z), o.kind === "prop" ? 30 : 80);
    const act = o.act;
    const targeted = doc.loop.steps.some((s) => s.target === o.id);
    if ((act && act.type !== "portal") || targeted || (PICTURED.has(o.ref) && o.img))
      p.off = interact.add({
        id: `kit:${o.id}`,
        at: { x: p.door.x, y: o.y, z: p.door.z },
        radius: Math.max(3, Math.min(6, p.reach * 0.35)),
        verb: act?.type === "link" ? "Visit" : act?.type === "read" || act?.type === "screen" ? "Read" : act?.type === "talk" ? "Listen" : "Look",
        label: title ?? nameOf(o.kind, o.ref),
        onInteract: () => use(o),
      });
    return p;
  }
  function dropPiece(p) {
    unfade(p.group);
    p.group.userData.fountain?.bed?.stop?.();
    root.remove(p.group);
    if (p.o.kind !== "building" && p.o.kind !== "prop") freeObject(p.group); // (a landmark's and a prop's geometry is shared with the cache)
    p.rec.clear();
    p.label?.remove();
    p.off?.();
    if (p.o.kind === "creature") entities.remove(`kitc:${p.o.id}`);
  }
  function remove(id) {
    made.set(id, (made.get(id) ?? 0) + 1); // (a build still loading for it is thrown away)
    const p = pieces.get(id);
    if (!p) return;
    dropPiece(p);
    pieces.delete(id);
  }

  // --- the world's quirks, working: Sendy Universe's own (meta/fun/quirks.js) with this world's plan, again when they change ---
  let quirks = null, quirkKey = "";
  async function refreshQuirks() {
    const list = doc.objects.filter((o) => o.kind === "quirk");
    const key = JSON.stringify(list.map((o) => [o.id, o.ref, o.x, o.z, o.ry]));
    if (key === quirkKey) return;
    quirkKey = key;
    quirks?.dispose();
    quirks = null;
    if (!list.length) return;
    const Q = await import("../meta/fun/quirks.js");
    if (quirkKey !== key) return; // (a newer set came while this one loaded)
    quirks = await Q.attachQuirks(meta, null, { plan: Q.kitPlan(list) });
    const f = focusOn;
    if (f) (focus(null), focus(f)); // (the one you're working on, see-through again in its new build)
  }
  // --- the world's rides: the game's own bikes, motocross bikes and snowmobiles, parked where they were put -------------
  let rides = [], rideKey = "";
  /** The ground a ride rides: the island (a hill's height on it), nothing off it (the water stops a bike). */
  const rideGround = (x, z) => (layout.groundAt ? layout.groundAt(x, z) : layout.islandAt(x, z) ? 0 : -60);
  async function refreshRides() {
    const list = doc.objects.filter((o) => o.kind === "vehicle" && RIDES[o.ref]);
    const key = JSON.stringify(list.map((o) => [o.ref, o.x, o.y, o.z, o.ry]));
    if (key === rideKey) return;
    rideKey = key;
    for (const r of rides) r.dispose?.();
    rides = [];
    for (const ref of [...new Set(list.map((o) => o.ref))]) {
      const [path, make] = RIDES[ref];
      const mod = await import(path);
      if (rideKey !== key) return; // (a newer set came while this one loaded)
      const spots = list.filter((o) => o.ref === ref).map((o) => ({ x: o.x, z: o.z, y: rideGround(o.x, o.z), yaw: o.ry * D2R }));
      rides.push(mod[make]({ meta, M: NO_MOUNTAINS, R: { treeAt: () => false }, groundAt: rideGround, spots }));
    }
  }
  // --- the world's sea life (kit/extras.js createSea): schools swimming loops round where they were put -----------------
  let seaLife = null, seaKey = "";
  async function refreshSea() {
    const list = doc.objects.filter((o) => o.kind === "nature" && String(o.ref).startsWith("sea:"));
    const key = JSON.stringify([list.map((o) => [o.ref, o.x, o.z, o.s]), sea?.position.y ?? null]);
    if (key === seaKey) return;
    seaKey = key;
    seaLife ??= createSea({ root, seaY: sea?.position.y ?? -2.2 });
    await seaLife.set(list);
  }
  // --- the world's placed nature, instanced (kit/extras.js): drawn again when it changes, or the ground does -----------
  let nature = null, natureOn = null, natureKey = "";
  async function refreshNature() {
    const list = doc.objects.filter((o) => o.kind === "nature");
    const key = JSON.stringify(list.map((o) => [o.ref, o.x, o.y, o.z, o.ry, o.s]));
    if (nature && natureOn === ground && key === natureKey) return;
    if (nature && natureOn !== ground) (nature.dispose(), (nature = null));
    nature ??= createNature({ root, trees: ground?.props?.trees, props: propAssets, rec: recorder(colliders) });
    natureOn = ground;
    natureKey = key;
    await nature.set(list);
  }
  /** The piece or character you're working on, see-through (fade.js) until you let it go: { type, id } | null. */
  let focusOn = null;
  const focusObj = (f) => {
    if (!f) return null;
    if (f.type === "npc") return scene.getObjectByName(`entity-kitn:${f.id}`);
    const p = pieces.get(f.id);
    if (p?.o.kind === "quirk") return quirks?.instances.find((i) => i.q.id === `kit.${f.id}`)?.root ?? null; // (the working quirk itself)
    return p?.group ?? null;
  };
  function focus(f) {
    if (f?.type === focusOn?.type && f?.id === focusOn?.id) return;
    const was = focusObj(focusOn);
    if (was) unfade(was);
    focusOn = f ? { type: f.type, id: f.id } : null;
    const now = focusObj(focusOn);
    if (now) fade(now);
  }
  /**
   * A piece as it looks, alone at the middle (no colliders, no name, nothing to press): the editor's ghost and the
   * palette's pictures. { kind, ref } (a character's ref is its look), in this world's colours.
   */
  async function model(o) {
    if (o.kind === "quirk" || o.kind === "vehicle") return extraModel(o.kind, o.ref);
    if (o.kind === "nature" && String(o.ref).startsWith("sea:")) return seaModel(o.ref);
    if (o.kind === "nature") return natureModel(o.ref, { trees: ground?.props?.trees, props: propAssets });
    if (o.kind === "npc" || o.kind === "creature") {
      const e = o.kind === "npc" ? man.npcs?.[o.ref] : man.creatures?.[o.ref];
      const g = e?.file ? await loadGLB(fileUrl(e.file)).catch(() => null) : null;
      const group = new THREE.Group();
      if (g) group.add(instantiate(g, { shadows: false }));
      return group;
    }
    const portal = o.kind === "portal";
    const p = await makePiece({ id: "preview", x: 0, y: 0, z: 0, ry: 0, s: 1, ...o, ref: portal ? "ring" : o.ref, act: portal ? { type: "portal", to: o.ref } : undefined }, { show: true });
    p.group.position.set(0, 0, 0);
    p.group.rotation.set(0, 0, 0);
    return p.group;
  }

  // --- the characters ---------------------------------------------------------------------------------------------
  const npcs = new Map(); // id → { n, off }
  function upsertNpc(n) {
    removeNpc(n.id);
    entities.add(`kitn:${n.id}`, { kind: "npc", model: n.look, name: n.name, sub: "Press E to talk", p: [n.x, 0, n.z], ry: n.ry * D2R });
    const off = interact.add({ id: `kitn:${n.id}`, at: { x: n.x, y: 0, z: n.z }, radius: 3.2, verb: "Talk", label: n.name, onInteract: () => talk(n) });
    npcs.set(n.id, { n, off });
    if (focusOn?.type === "npc" && focusOn.id === n.id) {
      const e = scene.getObjectByName(`entity-kitn:${n.id}`);
      if (e) fade(e); // (still the one you're working on)
    }
  }
  function removeNpc(id) {
    const e = npcs.get(id);
    if (!e) return;
    e.off();
    entities.remove(`kitn:${id}`);
    npcs.delete(id);
  }

  // --- the game loop ----------------------------------------------------------------------------------------------
  const progress = createProgress({
    slug: spec.slug,
    steps: () => doc.loop.steps,
    mode: spec.mode,
    pos: () => ({ x: player.pos.x, z: player.pos.z }),
    // the server's word on a step: its XP (a Send ID's first time in a house world), the loop's bonus at the end
    onJudged: (r) => r.ok && r.xp > 0 && toast(`+${r.xp} XP${r.finished ? ": quest complete!" : ""}`, { ms: 2600 }),
    // a step it didn't take: the quest where the server has it
    onResync: () => showStep(),
  });
  await progress.load();
  /** Whether a spot (x, y, z) is inside a room piece (its walls, floor to roof). */
  const inRoom = (p, x, y, z) => {
    const o = p.o, ry = o.ry * D2R, dx = x - o.x, dz = z - o.z;
    const lx = (dx * Math.cos(ry) - dz * Math.sin(ry)) / o.s, lz = (dx * Math.sin(ry) + dz * Math.cos(ry)) / o.s;
    return Math.abs(lx) < p.room.half[0] && Math.abs(lz) < p.room.half[1] && y > o.y - 1 && y < o.y + 9 * o.s;
  };
  /** Where a step's arrow leads: a room's door until you're in it, then the spot to press E; a piece's door; a character. */
  const targetOf = (id, pos = null) => {
    const p = pieces.get(id);
    if (p?.room && !(pos && inRoom(p, pos.x, pos.y, pos.z))) return { x: p.room.entry.x, z: p.room.entry.z, y: p.o.y, door: true };
    if (p) return { x: p.door.x, z: p.door.z, y: p.o.y };
    const n = doc.npcs.find((x) => x.id === id);
    if (!n) return null;
    // a character in a room: its door first, as for the room's own step
    const home = pos && [...pieces.values()].find((q) => q.room && inRoom(q, n.x, 0.5, n.z)); // (characters stand on the ground)
    if (home && !inRoom(home, pos.x, pos.y, pos.z)) return { x: home.room.entry.x, z: home.room.entry.z, y: home.o.y, door: true };
    return { x: n.x, z: n.z, y: 0 };
  };
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 60, 10, 1, true), neon(doc.theme.accent, 1.6, { transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide, name: "Neon_kitbeacon" }));
  beacon.name = "kit-beacon";
  beacon.visible = false;
  root.add(beacon);
  /** Hops you to a step's place: its room's door (a character's room's), else its door or the character. */
  function goTo(s) {
    const t = targetOf(s.target, { x: Infinity, y: 0, z: Infinity });
    if (!t) return;
    const n = doc.npcs.find((x) => x.id === s.target), at = pieces.get(s.target)?.door ?? (n && { x: n.x, z: n.z }) ?? t;
    player.place(t.x, t.y + 0.6, t.z, Math.atan2(at.x - t.x, at.z - t.z) || 0);
    meta.cam?.snap?.(player);
  }
  /** The world's quest for a shared tracker (the HUD's line in place of the game's chapters): meta.worldQuest, and
   *  "worldQuest" on the bus each time it changes. { world, title, n, of, step, text, done, go() } or null. */
  function tellQuest(q) {
    meta.worldQuest = q;
    bus.emit("worldQuest", q);
  }
  function showStep() {
    const s = progress.current();
    const steps = doc.loop.steps;
    if (!s) {
      ui.card(steps.length ? { title: doc.loop.title, n: steps.length, of: steps.length, step: "All done! ✓", text: doc.loop.done || "You've finished this world's quest." } : null);
      tellQuest(steps.length ? { world: doc.name, title: doc.loop.title, n: steps.length, of: steps.length, step: "All done! ✓", text: doc.loop.done || "", done: true, go: null } : null);
      beacon.visible = false;
      return;
    }
    ui.card({ title: doc.loop.title, n: steps.indexOf(s) + 1, of: steps.length, step: s.title, text: s.text });
    tellQuest({ world: doc.name, title: doc.loop.title, n: steps.indexOf(s) + 1, of: steps.length, step: s.title, text: s.text, done: false, go: () => goTo(s) });
    const t = targetOf(s.target, { x: Infinity, y: 0, z: Infinity });
    beacon.visible = Boolean(t);
    if (t) beacon.position.set(t.x, t.y + 30, t.z);
  }
  /** Something about `id` happened (a visit, a read, a talk, a link): the current step's, if it's its target. */
  function stepAt(id) {
    const s = progress.current();
    if (!s || s.target !== id) return;
    progress.done(s.id);
    meta.fx?.sparks?.(player.pos.x, player.pos.y + 1.5, player.pos.z, doc.theme.accent, 22);
    const next = progress.current();
    if (next) toast(`✓ ${s.title}`, { ms: 2200 });
    showStep();
    if (!next) finale();
  }
  /** The card's Rooms list: the courtyard, then every room in its order (the quest's step, done or next), one hop each. */
  function roomsSheet() {
    const steps = doc.loop.steps, cur = progress.current();
    // a room's step: its own, or a character's standing in it
    const stepOf = (p) =>
      steps.findIndex((s) => {
        if (s.target === p.o.id) return true;
        const n = doc.npcs.find((x) => x.id === s.target);
        return Boolean(n) && inRoom(p, n.x, 0.5, n.z);
      });
    const hop = (x, y, z, yaw) => {
      ui.close();
      player.place(x, y + 0.6, z, yaw);
      meta.cam?.snap?.(player);
    };
    const sh = ui.sheet({ kicker: doc.name, title: "Rooms", text: "Hop back to the courtyard, or straight to any room's door.", buttons: [{ label: "Close", primary: true }] });
    const list = el("div.kit-rooms");
    const row = (label, note, go) => {
      const b = el("button.kit-room", null, [el("span", label), note ? el("small", note) : null]);
      b.type = "button";
      b.onclick = go;
      list.append(b);
    };
    row("🏰 The courtyard", "where you arrived", () => hop(doc.spawn.x, 0, doc.spawn.z, doc.spawn.ry * D2R));
    for (const o of doc.objects) {
      const p = pieces.get(o.id);
      if (!p?.room) continue;
      const i = stepOf(p), s = steps[i];
      const note = i < 0 ? null : progress.isDone(s.id) ? `step ${i + 1} ✓` : s === cur ? `step ${i + 1}: next` : `step ${i + 1}`;
      const e = p.room.entry;
      row(p.o.label || nameOf(p.o.kind, p.o.ref), note, () => hop(e.x, p.o.y, e.z, Math.atan2(p.door.x - e.x, p.door.z - e.z)));
    }
    sh.body.append(list);
  }
  function finale() {
    ui.sheet({
      kicker: doc.loop.title || doc.name,
      title: "You did it! 🎉",
      text: `${doc.loop.done || "You've finished this world's quest."}\n\nWant to make a world of your own? Every player gets one: open the Worlds page.`,
      buttons: [{ label: "Keep exploring", primary: true }, { label: "Play again", run: () => (progress.reset(), showStep()) }, { label: "Worlds", run: () => import("../nav.js").then((m) => m.go("worlds")) }],
    });
  }
  /** E at a piece: read it, follow its link (after the leaving step), or listen to it. */
  function use(o) {
    const a = o.act;
    // a maker's picture: seen big (and reportable, in someone else's published world)
    if (!a && PICTURED.has(o.ref) && o.img) ui.screen({ pics: [o.img] }, { kicker: doc.name, title: o.label || nameOf(o.kind, o.ref), onReport: reportable ? () => report(`the picture ${o.img} on ${o.label || nameOf(o.kind, o.ref)}`) : null });
    if (!a) return stepAt(o.id);
    if (a.type === "portal") return portalGo(o);
    if (a.type === "diamond") {
      import("./diamond.js").then((m) => m.diamondHall(kit, doc, a.title || o.label)).catch((e) => ui.sheet({ title: "The Diamond Hall", text: `It couldn't open: ${e.message}` }));
      stepAt(o.id);
    } else if (a.type === "read" || a.type === "talk") {
      ui.sheet({ kicker: doc.name, title: a.title || o.label || nameOf(o.kind, o.ref), text: a.text || "" });
      stepAt(o.id);
    } else if (a.type === "screen") {
      ui.screen(a, {
        kicker: doc.name,
        title: o.label || nameOf(o.kind, o.ref),
        onStep: () => (stepAt(o.id), toast("✓ Done", { ms: 1600 })),
        onSound: (s) => Chip.play(s),
        onReport: reportable ? () => report(`the screen at ${o.label || nameOf(o.kind, o.ref)}`) : null,
      });
      if (!a.buttons?.some((b) => b.do === "step")) stepAt(o.id); // (with no button for it, opening it is the step)
    } else if (a.type === "link") {
      if (a.url) ui.leave(a.url, { title: a.title || o.label, text: a.text });
      else ui.sheet({ kicker: doc.name, title: a.title || o.label || "A link", text: `${a.text ? `${a.text}\n\n` : ""}This link isn't set yet.` });
      stepAt(o.id);
    }
  }
  // someone else's published world: what's in it can be reported (the reports queue on /admin: kitworlds.mjs)
  const reportable = spec.status === "published" && !spec.mine && !spec.sandbox;
  function report(what) {
    const s = ui.sheet({
      kicker: doc.name,
      title: "Report this",
      text: `Tell the moderators what's wrong with ${what} (spam, a bad link, something hurtful). They read every report.`,
      buttons: [
        {
          label: "Send report",
          primary: true,
          run: () => {
            const why = s.body.querySelector("textarea")?.value.trim().slice(0, 280) || "(no reason given)";
            import("./editor.js").then((m) => m.kitPost({ op: "report", slug: spec.slug, reason: `${what}: ${why}` })).then((r) => toast(r.ok ? "Reported. Thank you." : r.error ?? "Couldn't send that: try again.", { kind: r.ok ? undefined : "bad", ms: 3000 }));
          },
        },
        { label: "Cancel" },
      ],
    });
    const box = el("textarea");
    box.maxLength = 280;
    box.setAttribute("aria-label", "What's wrong");
    s.body.append(box);
  }
  function talk(n) {
    let i = 0;
    const show = () => {
      const last = i >= n.lines.length - 1;
      ui.sheet({
        kicker: "Talking with",
        title: n.name,
        text: n.lines[i],
        buttons: last ? [{ label: "Bye 👋", primary: true }] : [{ label: "Next ›", primary: true, run: () => (i++, show(), true) }, { label: "Bye" }],
      });
    };
    show();
    stepAt(n.id);
  }

  // --- build it all ----------------------------------------------------------------------------------------------
  layout.edgeGround = (x, z, y) => colliders.ground(x, z, y + 2, 400) > -Infinity; // (kitEdge: a contained land's shore)
  buildGround();
  await Promise.all(doc.objects.map((o) => upsert(o)));
  await refreshNature().catch((e) => console.error("the world's trees couldn't be drawn", e));
  refreshQuirks().catch((e) => console.error("the world's quirks couldn't start", e));
  refreshSea().catch((e) => console.error("the world's sea life couldn't start", e));
  refreshRides().catch((e) => console.error("the world's rides couldn't start", e));
  // the world's own weather (theme.weather: meta/weather/index.js, held on its type on this land's sky); "none": the plain sky
  let weather = null, weatherOn = "none", weatherGone = false;
  let weatherQ = Promise.resolve();
  const refreshWeather = () =>
    (weatherQ = weatherQ.then(async () => {
      const want = doc.theme.weather ?? "none";
      if (want === weatherOn || weatherGone) return;
      if (want === "none") return void (weather?.dispose(), (weather = null), (weatherOn = "none"));
      if (!weather) {
        await meta.skyReady;
        if (weatherGone || !meta.daynight) return; // (no sky here: ?sky=0, or a land without one)
        const { installWeather } = await import("../meta/weather/index.js");
        if (weatherGone) return;
        weather = installWeather({ meta, sky: null, dn: meta.daynight, clouds: null });
      }
      weather.force(want);
      weatherOn = want;
    }).catch((e) => console.error("the world's weather couldn't start", e)));
  refreshWeather();
  for (const n of doc.npcs) upsertNpc(n);
  ui.cardButton("Rooms", roomsSheet, () => [...pieces.values()].some((p) => p.room));
  showStep();
  if (doc.loop.intro && !progress.started() && doc.loop.steps.length)
    ui.sheet({ kicker: doc.name, title: doc.loop.title || "Welcome", text: `${doc.loop.intro}${doc.banner ? `\n\n${doc.banner}` : ""}`, buttons: [{ label: "Let's go", primary: true }] });

  // --- the world's own sky colour: the day's sky (daynight.js) leans to it, brighter by day, the haze too ----------
  const skyCol = new THREE.Color(), horCol = new THREE.Color(), WHITE = new THREE.Color("#ffffff");
  function tintSky() {
    const U = meta.daynight?.dome?.material?.uniforms, day = meta.daynight?.state?.day ?? 1;
    if (!U) return;
    skyCol.set(doc.theme.skyColor).multiplyScalar(0.25 + 0.75 * day);
    horCol.copy(skyCol).lerp(WHITE, 0.35 * day);
    U.uZen.value.lerp(skyCol, 0.85);
    U.uHor.value.lerp(horCol, 0.75);
    U.uHorSun.value.lerp(horCol, 0.5);
    if (scene.fog?.color) scene.fog.color.lerp(horCol, 0.6);
  }

  // --- every frame ------------------------------------------------------------------------------------------------
  let tick = 0, hereWas = null, portalsMet = false;
  const portalGuard = createPortalGuard({ reachIn: Math.sqrt(1.2) });
  /**
   * Through a portal, asking first: where it goes and Go or Stay (world.js askPortal, portal-card.js), then there; a
   * portal to a site of the maker's own: the leaving step (ui.leave), never straight there. In the editor: what it does.
   */
  function portalGo(o, { walked = false } = {}) {
    stepAt(o.id);
    if (o.act.url) return ui.leave(o.act.url, { title: o.label || hostOf(o.act.url) });
    if (kit.editor) return toast(`A portal to /${o.act.to} (it takes visitors there)`, { ms: 2200 });
    const go = () => import("../nav.js").then((m) => m.go(o.act.to));
    if (meta.askPortal) meta.askPortal({ word: o.act.to }, o, go, { walked });
    else go();
  }
  const camPos = meta.camera.position;
  let sprayAcc = 0;
  function update(dt, t) {
    ground?.props.update(t);
    waterTime.value = t;
    sprayAcc += dt;
    const spray = sprayAcc > 1 / 30;
    if (spray) sprayAcc = 0;
    for (const p of pieces.values()) {
      const f = p.group.userData.fountain;
      if (!f) continue;
      const d2 = (f.sound.x - camPos.x) ** 2 + (f.sound.z - camPos.z) ** 2;
      // (once made, every frame: out of hearing it lets its sound go)
      if (f.bed || d2 < 60 * 60) (f.bed ??= bed("fountain", { at: f.sound, ref: 5, range: 50 })).update(1);
      if (spray && d2 < 45 * 45 && meta.fx?.emit)
        for (const sp of f.spouts) {
          const a = Math.random() * Math.PI * 2, rr = sp.r * (0.85 + Math.random() * 0.2);
          meta.fx.emit(sp.x + Math.sin(a) * rr, sp.y, sp.z + Math.cos(a) * rr, Math.sin(a) * 0.6, 1.1 + Math.random() * 1.2, Math.cos(a) * 0.6, "#e8f4fa", 0.09, 0.55, { glowing: false, g: -9 });
        }
    }
    beacon.material.opacity = 0.3 + 0.18 * Math.sin(t * 3);
    tick -= dt;
    const pos = player.pos;
    // walk into a portal: it asks first (portalGo); standing in it after, it waits till you've walked off it
    {
      const ports = [...pieces.values()].filter((p) => p.o.kind === "portal").map((p) => p.o);
      if (!portalsMet) (portalsMet = true), portalGuard.arrive(ports, pos); // (one you start by asks nothing yet)
      const o = portalGuard.frame(ports, pos, Boolean(meta.portalCard?.isOpen));
      if (o) portalGo(o, { walked: true });
    }
    // the room you're in: its roof lifted, its name on the minimap's chip
    let here = null;
    for (const p of pieces.values()) {
      if (!p.room) continue;
      const inside = !here && inRoom(p, pos.x, pos.y + 0.5, pos.z);
      if (inside) here = p;
      if (p.room.roof) p.room.roof.visible = !inside && !kit.overview; // (the editor's view from above: every roof off)
    }
    if (here !== hereWas) (hereWas = here), hud?.setPlaceName?.(here ? here.o.label || nameOf(here.o.kind, here.o.ref) : null);
    // the arrow on the quest card (a room's door first), and a visit counts when you're there
    const s = progress.current();
    const tg = s && targetOf(s.target, pos);
    if (tg) {
      const dx = tg.x - pos.x, dz = tg.z - pos.z, dist = Math.hypot(dx, dz);
      const camYaw = Math.atan2(pos.x - camPos.x, pos.z - camPos.z);
      ui.cardGo(Math.atan2(dx, dz) - camYaw, dist, { door: tg.door });
      if (s.do === "visit" && !tg.door && dist < 4) stepAt(s.target);
    } else ui.cardGo(0, null);
    if (tick <= 0) {
      tick = 0.5;
      // (the editor's view from above: no plants, every piece however far)
      ground?.props.cull?.(kit.overview ? NOWHERE : camPos, 180, 70);
      for (const p of pieces.values()) p.group.visible = Boolean(kit.overview) || (p.o.x - camPos.x) ** 2 + (p.o.z - camPos.z) ** 2 < FAR[p.o.kind] ** 2;
    }
    if (doc.theme.skyColor) tintSky();
    seaLife?.update(t);
    for (const r of rides) r.update(dt, t, false);
    if (weather)
      try {
        weather.update(dt, t, document.documentElement.classList.contains("motion-off"));
      } catch (e) {
        console.error("the world's weather stopped", e);
        weather.dispose();
        weather = null;
      }
    kit.overview?.update(dt); // (last: after the follow camera's turn, before the frame is drawn)
  }

  // --- what the editor uses ----------------------------------------------------------------------------------------
  const kit = {
    get doc() {
      return doc;
    },
    layout,
    pieces,
    root,
    overview: null, // the editor's view from above while it's on (overview.js)
    /** The weather falling now (theme.weather, held), or null. */
    get weather() {
      return weather ? weatherOn : null;
    },
    ui,
    upsert: (o) => upsert(o).then(() => showStep()),
    remove: (id) => (remove(id), showStep()),
    upsertNpc: (n) => (upsertNpc(n), showStep()),
    removeNpc: (id) => (removeNpc(id), showStep()),
    /** A whole new document (islands, bridges, the theme, a loop): the ground again, and any piece that changed. */
    async setDoc(next, { ground: again = true } = {}) {
      const prev = doc;
      doc = normalise(next).doc;
      if (again) buildGround();
      if (prev.theme.water !== doc.theme.water || prev.theme.land !== doc.theme.land) drawSea();
      if (prev.theme.sky !== doc.theme.sky) pinSky();
      const want = new Map(doc.objects.map((o) => [o.id, o]));
      const themeChanged = JSON.stringify(prev.theme) !== JSON.stringify(doc.theme);
      for (const id of [...pieces.keys()]) if (!want.has(id)) remove(id);
      await Promise.all(doc.objects.filter((o) => themeChanged || JSON.stringify(pieces.get(o.id)?.o) !== JSON.stringify(o)).map((o) => upsert(o)));
      for (const id of [...npcs.keys()]) if (!doc.npcs.some((n) => n.id === id)) removeNpc(id);
      for (const n of doc.npcs) if (JSON.stringify(npcs.get(n.id)?.n) !== JSON.stringify(n)) upsertNpc(n);
      await refreshNature().catch((e) => console.error("the world's trees couldn't be drawn", e));
      refreshQuirks().catch((e) => console.error("the world's quirks couldn't start", e));
      refreshSea().catch((e) => console.error("the world's sea life couldn't start", e));
      refreshRides().catch((e) => console.error("the world's rides couldn't start", e));
      refreshWeather();
      showStep();
      return doc;
    },
    model,
    focus,
    /** The hills' height at (x, z): where a piece set down there stands. */
    heightAt: (x, z) => heightAt(hills, x, z),
    /** The ground again, after pieces moved (the plants make room). */
    regrow: () => buildGround(),
    progress,
  };
  meta.kit = kit;
  // the maker's own world: the editor (at once when they came to edit it), else a button to start it
  const startEdit = () => {
    editBtn?.remove();
    editBtn = null;
    history.replaceState({ ...(history.state ?? {}), kitEdit: true }, "", location.pathname + location.search);
    return import("./editor.js").then((m) => m.startEditor({ meta, layer, kit, spec })).catch((e) => console.error("the editor could not start", e));
  };
  let editBtn = null;
  const offerEdit = () => {
    if (!spec.mine || editBtn) return;
    editBtn = el("button.kit-edit-btn", spec.community ? "🛠️ Build here with your community" : "✏️ Edit this world");
    editBtn.type = "button";
    editBtn.onclick = startEdit;
    ui.root.append(editBtn);
  };
  kit.onEditorStop = offerEdit;
  if (spec.edit) startEdit();
  else offerEdit();

  // --- the Menu: this world's own (the owner, 2026-12-06: a Menu for each world): its quest, its rooms, its board, and
  // for its builders the editor; Sendy Universe is the Menu's 🌌 tab
  const board = doc.objects.find((o) => o.ref === "welcomeboard");
  Menu.setLand({
    id: `kit:${spec.slug ?? "sandbox"}`,
    name: doc.name,
    icon: spec.community?.house ? "🏰" : spec.community ? "👥" : "🧱", // (a castle land, a community's, a player's)
    accent: doc.theme.accent,
    entries: [
      ...(doc.loop.steps.length
        ? [
            {
              id: "quest",
              icon: "📜",
              label: doc.loop.title || "The quest",
              sub: "Where it's up to, and the way to the next step",
              open: () => {
                const s = progress.current(), steps = doc.loop.steps;
                ui.sheet({
                  kicker: doc.name,
                  title: doc.loop.title || "The quest",
                  text: s ? `Step ${steps.indexOf(s) + 1} of ${steps.length}: ${s.title}\n\n${s.text ?? ""}` : doc.loop.done || "You've finished this world's quest.",
                  buttons: s ? [{ label: "Show me the way", primary: true, run: () => (goTo(s), false) }, { label: "Close" }] : [{ label: "Play again", run: () => (progress.reset(), showStep()) }, { label: "Close", primary: true }],
                });
              },
            },
          ]
        : []),
      ...([...pieces.values()].some((p) => p.room) ? [{ id: "rooms", icon: "🚪", label: "Rooms", sub: "Hop to the courtyard or any room's door", open: roomsSheet }] : []),
      ...(board ? [{ id: "board", icon: "🪧", label: board.act?.title || board.label || "The board", sub: "What its maker wrote", open: () => use(board) }] : []),
      ...(spec.mine ? [{ id: "edit", icon: "✏️", label: spec.community ? "Build here" : "Edit this world", sub: "The World Kit's editor, right here", open: () => startEdit() }] : []),
      ...(reportable ? [{ id: "report", icon: "🚩", label: "Report this world", sub: "Tell the moderators what's wrong", open: () => report(doc.name) }] : []),
      { id: "worlds", icon: "🌍", label: "Every world", sub: "The World Kit's hub: community worlds, your own", open: () => import("../nav.js").then((m) => m.go("worlds")) },
    ],
  });

  return {
    kit,
    update,
    escape: () => ui.close() || Boolean(kit.editor?.escape?.()),
    dispose() {
      for (const p of pieces.values()) dropPiece(p);
      for (const id of [...npcs.keys()]) removeNpc(id);
      nature?.dispose();
      quirks?.dispose();
      quirkKey = "";
      seaLife?.dispose();
      for (const r of rides) r.dispose?.();
      rides = [];
      weatherGone = true;
      weather?.dispose();
      weather = null;
      ground?.rec.clear();
      if (sea) (sea.geometry.dispose(), sea.userData.own && sea.material.dispose());
      if (hereWas) hud?.setPlaceName?.(null);
      tellQuest(null);
      Menu.setLand(null);
      ui.dispose();
      scene.remove(root);
    },
  };
}
