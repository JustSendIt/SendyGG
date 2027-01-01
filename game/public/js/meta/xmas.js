// Christmas in the 3D world (UNIVERSE.md §4 "Christmas"): decorations up from 1 December until 31 December is over (Eastern,
// the server's dates: ?xmas=1 puts them up any day, ?xmas=0 never; xmasdeco.js decorUp) and Sendy's Present Hunt (game/meta/presents.mjs,
// contracts/sendlings/PRESENTS.md): a present a day, 1 to 25 December, somewhere in the world, each there until the year ends. Walk up to one and E opens
// it for your Send ID: a Christmas wearable for your Sendling, into its wardrobe. A day's present stays until the hunt
// ends; the Menu's "Sendy's Present Hunt" has each day's hint (never a day still to come: the server keeps those).
//
//   The decorations: a big tree in Send Town (18 m: as tall as goes under the Sky Port's gondola ropes) and one on every
//   island (13 m) and every ski area's plaza (12 m):
//   real firs (xmastree.js: drooping boughs of needle sprays, snow on them, glossy baubles, warm string lights that
//   twinkle softly, a gold star, presents on a skirt round the foot), each on level ground clear of every wall, road,
//   door, portal, pad and rope; candy canes round the Launchpad, lights strung along every bridge's rails, and snow
//   falling round you on the islands. And on everything else (xmasdeco.js): the Crystal Palace's garlands, festoons,
//   wreaths, baubles and crown of lights, string lights on every tree and palm, and on every building lights along its
//   eaves, a wreath over its door and garlands round the doorway and up its lamp posts; all on the same switch.
//
//   const xmas = await installXmas({ meta });   (world.js, once the mountains are up)
//   xmas.update(dt, t, reduced);                 every frame
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RH, onRh, rhApi, rhSignedIn } from "../sendrh/rh.js";
import { h, toast } from "../ui.js";
import { bigIcon } from "../crisp.js";
import { Menu, panel } from "./menu.js";
import { Chip } from "./sounds.js";
import { celebrate } from "../engine/celebrate.js";
import { PAL, toy } from "./mats.js";
import { takeHuntWish } from "../engine/sendmas.js";
import { endsWords, forgetSendmas, huntAnswer } from "./sendmas.js";
import { createFirs, firModel, firTexture, PART, reach } from "./xmastree.js";
import { DECO, createDeco, decorUp } from "./xmasdeco.js";
import { spotIn } from "./worlds.js";
import { dressWith, pieceArrived } from "./sendlings/arrived.js";
/** Says something once the world is in view with nothing over it (a page, a sheet, the Menu, Sendy talking), and drops it after ten minutes. */
function whenClear(say, tries = 200) {
  const clear = document.body.dataset.view === "world" && !document.querySelector(".meta-menu.open, .meta-sheet.open, .sheet.open, .dlg.open, .inv-pick, .sl-load:not(.gone)");
  setTimeout(() => (clear ? say() : tries && whenClear(say, tries - 1)), clear ? 1500 : 3000);
}
import { loadTwins, skyFor } from "./twins.js";
import { hzOf as N } from "../helpers.js";
import { win } from "../onpage.js";
import { breath } from "../engine/breath.js";
import { linesWithin } from "./road-surface.js";

Chip.define("presentOpen", (c, o) => {
  [72, 76, 79, 84, 88, 91].forEach((n, i) => Chip.voice(c, o, { type: "triangle", f0: N(n), at: i * 0.07, d: 0.22, g: 0.04 }));
  Chip.noise(c, o, { at: 0.05, d: 0.4, g: 0.015, hp: 5000 }); // the paper
});

export const XMAS = {
  decor: DECO.season, // (the server's dates win once it answers: presents.json)
  reach: 2.8, // m: close enough to open one
  refreshMs: 5 * 60_000,
  snow: { n: 1400, box: 46, fall: 1.3 },
  // the trees: how tall (m) and how much snow lies on them (0..1)
  trees: { town: { H: 18, snow: 0.5, at: [20, -14.5] }, isle: { H: 13, snow: 0.5 }, ski: { H: 12, snow: 0.95 } },
};
const BULBS = ["#ff4a3d", "#ffc94a", "#5fd17a", "#5aa8ff", "#ffe6b8"]; // (the bridges' strings: the old coloured bulbs)
const WRAP = [["#d81e3a", "#ffd23f"], ["#1f8a4c", "#ffffff"], ["#2b59ff", "#ffd23f"], ["#ff2bd6", "#ffffff"], ["#ffb340", "#d81e3a"]];
const KEY = "meta3d.xmasDay";
const DECO_ENDS = Date.parse("2027-01-01T05:00:00Z"); // the 2026 hunt's end (presents.json open.to): midnight Eastern

/** The present boxes and the tree's gifts: a box, a ribbon round it each way and a bow (shared geometry). */
function giftModel(i, size = 0.8) {
  const [paper, ribbon] = WRAP[i % WRAP.length];
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.82, size), toy(paper, { rough: 0.45, rimStrength: 0.2 }));
  box.position.y = size * 0.41;
  box.castShadow = true;
  g.add(box);
  const rib = toy(ribbon, { rough: 0.3, rimStrength: 0.25 });
  for (const [w, d] of [[size * 1.02, size * 0.16], [size * 0.16, size * 1.02]]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w, size * 0.84, d), rib);
    r.position.y = size * 0.41;
    g.add(r);
  }
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(size * 0.16, size * 0.05, 8, 16), rib);
    loop.position.set(s * size * 0.13, size * 0.9, 0);
    loop.rotation.set(0, Math.PI / 2, s * 0.6);
    g.add(loop);
  }
  return g;
}

/** A candy cane `H` m tall (red and white stripes), its hook to +x. */
function caneModel(H) {
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push(new THREE.Vector3(0, (i / 10) * H * 0.8, 0));
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    pts.push(new THREE.Vector3(H * 0.13 - Math.cos(a) * H * 0.13, H * 0.8 + Math.sin(a) * H * 0.13, 0));
  }
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, H * 0.045, 10);
  // the stripes: a colour per vertex, by how far along the tube it is (turned, so they spiral)
  const col = [], P = geo.attributes.position, uv = geo.attributes.uv, red = new THREE.Color("#e0203a"), white = new THREE.Color("#fbf6ff");
  for (let i = 0; i < P.count; i++) {
    const s = uv.getX(i) * 14 + uv.getY(i);
    const c = Math.floor(s) % 2 ? red : white;
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(geo, toy("#ffffff", { rough: 0.25, rimStrength: 0.2, vertexColors: true }));
  m.castShadow = true;
  return m;
}

/** Snow falling in a box round the camera: the flakes' positions wrap in the shader (no work a frame). */
function snowfall() {
  const { n, box } = XMAS.snow, pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = Math.random() * box;
    pos[i * 3 + 1] = Math.random() * box;
    pos[i * 3 + 2] = Math.random() * box;
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: box }, uFall: { value: XMAS.snow.fall }, uScale: { value: 300 } },
    vertexShader: `
      attribute float seed; uniform float uTime, uBox, uFall, uScale; uniform vec3 uCam; varying float vA;
      void main() {
        vec3 p = position;
        p.y -= uTime * uFall * (0.7 + seed * 0.6);
        p.x += sin(uTime * 0.7 + seed * 40.0) * 0.6;
        p.z += cos(uTime * 0.5 + seed * 30.0) * 0.6;
        vec3 o = uCam - vec3(uBox * 0.5, uBox * 0.35, uBox * 0.5);
        p = o + mod(p - o, uBox);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.06 + seed * 0.06) * uScale / max(0.5, -mv.z), 1.0, 7.0);
        vA = smoothstep(uBox * 0.55, uBox * 0.2, length(p - uCam)) * smoothstep(0.6, 2.5, -mv.z); // (none in your face)
      }`,
    fragmentShader: `
      varying float vA;
      void main() { vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, vA * (1.0 - d * 1.6)); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.name = "xmas-snow";
  return pts;
}

export async function installXmas({ meta }) {
  if (!document.querySelector('link[href="/css/meta-xmas.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-xmas.css" }));
  const { scene, colliders, layout, interact, player, bus } = meta;
  const tw = layout.kind === "spiral" ? await loadTwins() : null; // (the Crystal Palace's world: its twin spots and words)
  const bigTree = tw?.trees?.xmas ?? null; // (Send Town's tree's twin, by the find's)
  const params = new URLSearchParams(location.search);
  const force = params.get("xmas");
  const now = () => window.metaSocial?.link?.serverNow?.() ?? Date.now();
  const root = new THREE.Group();
  root.name = "xmas";
  scene.add(root);
  let decor = { ...XMAS.decor };
  let state = { module: false, hunt: null, spots: [], mine: null, pieces: {} };
  const decorOn = () => decorUp(now(), decor, force);

  // --- where things can stand -----------------------------------------------------------------------------------------
  // A tree's whole spread (r m round it, H m tall): level ground, no wall in it, no roof or deck over it, no gondola or
  // chairlift rope through it; off the roads (4.6 m ribbons) and clear of every landmark and its door, the portals, the
  // launch pads, the Launchpad, the bridges' ends and the islands' own trees and bushes.
  const probe = { x: 0, y: 0, z: 0 };
  const keep = [];
  for (const pl of layout.places?.values?.() ?? []) {
    keep.push({ x: pl.x, z: pl.z, r: (pl.fit ?? 6) + 1 });
    if (pl.door) keep.push({ x: pl.door.x, z: pl.door.z, r: 4 });
  }
  for (const p of layout.portals ?? []) keep.push({ x: p.x, z: p.z, r: 5 });
  for (const a of layout.arenas ?? []) keep.push({ x: a.x, z: a.z, r: a.r + 3 }); // (the sports' stadiums: sports/arenas-draw.js)
  // the islands' own trees and bushes (trees.js: no wall round a crown, nor round a bush you can hide in)
  for (const t of window.metaTrees?.list ?? []) keep.push({ x: t.x, z: t.z, r: (t.kind === "bush" ? 1.2 : 2.6) * Math.max(1, t.sx ?? 1) });
  if (layout.launchpad) keep.push({ x: layout.launchpad.x, z: layout.launchpad.z, r: layout.launchpad.r + 3 });
  for (const b of layout.bridges ?? []) keep.push({ x: b.ax, z: b.az, r: 5 }, { x: b.bx, z: b.bz, r: 5 });
  const sky = await fetch("/meta/sky.json").then((r) => r.json()).then((d) => skyFor(layout, d)).catch(() => null);
  for (const q of sky?.pads?.list ?? []) keep.push({ x: q.p[0], z: q.p[2], r: (sky.pads.r ?? 3.2) + 2 });
  const onRoad = linesWithin(Object.values(layout.roads ?? {}).flat());
  /** Does a gondola's or a chairlift's rope pass through the spread (r round (x, z)) below `top`? */
  const rope = { x: 0, y: 0, z: 0 };
  function wires(x, z, r, top) {
    for (const gd of window.metaSki?.R?.gondolas ?? []) {
      const dx = x - gd.bay.x, dz = z - gd.bay.z, h = dx * gd.ux + dz * gd.uz;
      if (h < -r || h > gd.L + r || Math.abs(dx * gd.wx + dz * gd.wz) > r + 9) continue;
      if (gd.ropeAt(Math.max(0, Math.min(gd.L, h))) - 4 < top) return true; // (a cabin's floor hangs 3.4 m under its rope)
    }
    for (const L of window.metaSki?.M?.lifts ?? []) {
      if (!L.centre || !L.len) continue;
      for (let d = 0; d <= L.len; d += 5) {
        L.centre(d, rope);
        if (Math.hypot(rope.x - x, rope.z - z) < r + 6 && rope.y - 4 < top) return true;
      }
    }
    return false;
  }
  /** The ground height a tree r m round and H m tall can stand on at (x, z) (null: it can't). */
  function clearFor(x, z, r, H, y = 0) {
    for (const k of keep) if (Math.hypot(k.x - x, k.z - z) < k.r + r) return null;
    if (onRoad(x, z, r + 3)) return null;
    const g = colliders.ground(x, z, y + 1.5, 3);
    if (!(g > -3) || wires(x, z, r, g + H + 1.5)) return null; // (its star, and a metre spare)
    const pr = Math.max(0.6, (Math.PI * r) / 16 + 0.3); // (the probes overlap round each ring)
    for (const [f, n, up] of [[0, 1, 1], [0.5, 12, 0.75], [1, 16, 0.45]]) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + f, px = x + Math.cos(a) * r * f, pz = z + Math.sin(a) * r * f;
        if (Math.abs(colliders.ground(px, pz, g + 1, 1.2) - g) > 0.6) return null;
        Object.assign(probe, { x: px, y: g, z: pz });
        if (colliders.push(probe, f ? pr : 0.9, g, g + H * up)) return null; // (the crown narrows as it goes up)
        if (colliders.ground(px, pz, g + H * up + 2, 0, true) > g + 1) return null; // (a roof or a deck over it)
      }
    }
    return g;
  }
  /** The nearest spot to (x, z), out to `far` m, where a tree r round and H tall can stand. */
  async function siteFor(x, z, r, H, far = 40, y = 0) {
    for (let d = 0; d <= far; d += 1.5, await breath())
      for (let k = 0, n = d ? Math.max(12, Math.round(d * 1.2)) : 1; k < n; k++) {
        const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        const g = clearFor(px, pz, r, H, y);
        if (g != null) return { x: px, y: g, z: pz };
      }
    return null;
  }

  // --- the decorations ---------------------------------------------------------------------------------------------
  const decorG = new THREE.Group();
  decorG.name = "xmas-decor";
  root.add(decorG);
  let firs = null, up = null; // (the trees; the ones still going up)
  const trees = []; // where the trees stand (for tests and the console)
  /**
   * A tree `H` m tall at its site (its spread: the lowest boughs' reach). Only its trunk is solid, as every tree's is
   * (trees.js): you run into its boughs and through them (xmastree.js parts them); its presents you walk round or onto.
   */
  function addTree(at, { H, snow }, yaw) {
    trees.push({ x: +at.x.toFixed(1), y: +at.y.toFixed(2), z: +at.z.toFixed(1), H });
    keep.push({ x: at.x, z: at.z, r: spread(H) }); // (the next tree stands clear of this one's boughs)
    const tr = up.add({ x: at.x, y: at.y, z: at.z, H, yaw, snow });
    colliders.circle?.({ x: at.x, z: at.z, r: H * PART.trunk, y0: at.y, y1: at.y + H * 0.97, walk: false, wall: true, tag: "xmas-tree" });
    for (const g of tr?.gifts ?? []) colliders.circle?.({ x: g.x, z: g.z, r: g.r, y0: at.y, y1: at.y + g.top, walk: true, wall: true, tag: "xmas-gift" });
  }
  const spread = (H) => (reach(0) * H) / 13 + 0.6; // (xmastree.js's model is 13 m: its lowest boughs' reach, scaled)
  let buildMs = 0;
  /** All of it, in short steps with pictures in between (engine/breath.js): it shows once every tree stands. */
  async function buildDecor() {
    const t0 = performance.now(), models = [];
    for (const detail of [2, 1]) await breath(), models.push(firModel(detail, 1225));
    await breath(), firTexture(), await breath();
    up = createFirs({ meta, gift: giftModel, models });
    const T = XMAS.trees;
    // Send Town's big tree, in the square east of Frens Plaza (in sight of the Launchpad); one by the middle of every
    // other island
    const town = await siteFor(bigTree?.x ?? T.town.at[0], bigTree?.z ?? T.town.at[1], spread(T.town.H), T.town.H, 40);
    if (town) addTree(town, T.town, 0.3);
    let k = 1;
    for (const g of Object.values(layout.islands ?? {})) {
      if (g.region === (bigTree?.region ?? "town")) continue;
      const at = await siteFor(g.x0 + g.w / 2, g.z0 + g.h / 2, spread(T.isle.H), T.isle.H, 50);
      if (at) addTree(at, T.isle, k++ * 1.1);
    }
    // every ski area's plaza (the mountains are up first: ski/index.js)
    for (const A of window.metaSki?.M?.areas ?? []) {
      const p = A.spots?.arrive;
      const at = p && (await siteFor(p.x - 10, p.z - 6, spread(T.ski.H), T.ski.H, 40, colliders.ground(p.x, p.z, 3000, 6000)));
      if (at) addTree(at, T.ski, k++ * 0.9);
    }
    // candy canes round the Launchpad (where there is one: not at the Crystal Palace's foot, layout-spiral.js)
    await breath();
    const lp = layout.launchpad;
    if (lp && lp.pad !== false) {
      const canes = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, x = lp.x + Math.cos(a) * (lp.r + 3.5), z = lp.z + Math.sin(a) * (lp.r + 3.5);
        const g = colliders.ground(x, z, 2, 3);
        if (!(g > -1)) continue;
        Object.assign(probe, { x, y: g, z });
        if (colliders.push(probe, 0.3, g, g + 2)) continue;
        const cane = caneModel(1.6);
        cane.position.set(x, g, z);
        cane.rotation.y = -a;
        cane.updateMatrix();
        canes.push(cane);
      }
      // (all twelve one draw: one material, their stripes per vertex)
      if (canes.length) {
        const merged = new THREE.Mesh(mergeGeometries(canes.map((c) => c.geometry.clone().applyMatrix4(c.matrix))), canes[0].material);
        merged.castShadow = true;
        merged.name = "xmas-canes";
        decorG.add(merged);
        for (const c of canes) c.geometry.dispose();
      }
    }
    // lights strung along both rails of every bridge, sagging between posts every 4 m (the trees' glow sprites: one draw)
    const strings = [];
    for (const b of layout.bridges ?? []) {
      await breath();
      const dx = b.bx - b.ax, dz = b.bz - b.az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, w = (b.width ?? 5.2) / 2;
      for (const side of [-1, 1]) {
        for (let s = 0.5; s < len; s += 0.55) {
          const x = b.ax + ux * s - uz * side * w, z = b.az + uz * s + ux * side * w;
          const g = colliders.ground(b.ax + ux * s, b.az + uz * s, 5, 6);
          const sag = Math.sin(((s % 4) / 4) * Math.PI) * 0.22;
          strings.push([x, (g > -1 ? g : 0.9) + 1.15 - sag, z, 0.06, BULBS[Math.floor(s / 0.55) % BULBS.length]]);
        }
      }
    }
    up.addBulbs(strings);
    up.finish();
    if (disposed) return;
    decorG.add(up.group);
    firs = up;
    buildMs = Math.round(performance.now() - t0);
    // everything else (xmasdeco.js), once each building's dressing is in (tools/xmas-dress.mjs)
    fetch("/meta/xmas-dress.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(async (dress) => {
        if (disposed) return;
        const up = await createDeco({ meta, parent: decorG, dress });
        disposed ? up.dispose() : (deco = up);
      })
      .catch((e) => console.error("Christmas on everything could not go up", e));
  }
  let putUp = null, deco = null, disposed = false;
  const snow = snowfall();
  root.add(snow);

  // --- the presents --------------------------------------------------------------------------------------------------
  const presents = new Map(); // day -> { g, off, beam, spot }
  const beamMat = new THREE.MeshBasicMaterial({ color: "#ffe36b", transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beamGeo = new THREE.CylinderGeometry(0.35, 0.9, 40, 12, 1, true);
  beamGeo.translate(0, 20, 0);
  const opened = (day) => Boolean((state.mine?.mask ?? 0) & (1 << (day - 1)));
  function placePresents() {
    const want = new Set(state.spots.filter((s) => !opened(s.day)).map((s) => s.day));
    for (const [day, p] of presents) if (!want.has(day)) (p.off(), root.remove(p.g), presents.delete(day));
    for (const s of state.spots) {
      if (!want.has(s.day) || presents.has(s.day)) continue;
      const y = colliders.ground(s.x, s.z, s.y + 1.5, 3);
      const g = new THREE.Group();
      g.position.set(s.x, y > -50 ? y : s.y, s.z);
      const gift = giftModel(s.day, 0.85);
      gift.name = "gift";
      g.add(gift);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      g.add(beam);
      root.add(g);
      const off = interact.add({ id: `present:${s.day}`, at: g.position, radius: XMAS.reach, priority: 3, verb: "Open", label: `Day ${s.day}'s present 🎁`, onInteract: () => openIt(s.day) });
      presents.set(s.day, { g, off, beam, spot: s });
    }
  }
  let busy = false;
  async function openIt(day) {
    if (busy) return;
    if (!rhSignedIn()) return toast("🎁 Presents open for a Send ID: sign up (free) and each one is a Christmas wearable for your Sendling", { ms: 5200 });
    busy = true;
    try {
      const r = await rhApi("meta/presents/open", { day });
      pieceArrived(RH.account, r.typeId);
      const p = presents.get(day);
      if (p) meta.fx?.sparks?.(p.g.position.x, p.g.position.y + 0.8, p.g.position.z, "#ffe36b", 30), meta.fx?.sparks?.(p.g.position.x, p.g.position.y + 0.8, p.g.position.z, "#ff3b3b", 20);
      Chip.play("presentOpen");
      state.mine = { mask: (state.mine?.mask ?? 0) | (1 << (day - 1)), got: Object.assign([...(state.mine?.got ?? [])], { [day - 1]: r.typeId }) };
      state.pieces[r.typeId] = { name: r.name, tier: r.tier };
      placePresents();
      celebrate({ kind: "find", tier: "small", title: "A Sendmas present!", sub: r.name }); // (Sendy cheers; the card below shows the piece)
      forgetSendmas();
      reveal(day, r);
      bus.emit("presentOpened", { day, typeId: r.typeId });
    } catch (e) {
      toast(`🎁 ${e.message}`, { kind: "bad", ms: 4200 });
      if (e.body?.already) refresh();
    } finally {
      busy = false;
    }
  }
  /** When hunt `H` ends (ms), and whether its last day is over while its presents are still there. */
  const huntEnds = (H) => (H.ends ?? H.start + H.days * 86_400) * 1000;
  const allOut = (H) => now() >= (H.start + H.days * 86_400) * 1000 && now() < huntEnds(H);
  /** How far you are to the Sendmas Wrap (wearables.mjs SENDMAS: all the presents, on any days). */
  const wrapWords = () => {
    const n = countBits(state.mine?.mask ?? 0), of = state.hunt?.days ?? 25;
    return n >= of ? "🎄 That's all of them: the Sendmas Wrap is yours!" : `🎄 ${n} of ${of} opened. Open them all, on any days until the hunt ends, and the Sendmas Wrap is yours.`;
  };
  const TIER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Cosmic"];
  function reveal(day, r) {
    panel({
      id: "present-reveal",
      title: `🎁 Day ${day}'s present`,
      body: [
        h("div.xmas-reveal", h("img", bigIcon(r.typeId)), h("p.lead", `You got: ${r.name}!`), h("p.muted", `${TIER[r.tier] ?? ""} · a Christmas piece for your Sendling. It's in your wardrobe now: dress your Sendling from My Sendling or at the Fitting Room in Sendling Gardens.`), h("p.muted", wrapWords())),
        h("div.row", h("button.btn.btn-primary", { type: "button", "data-tip": "Open your wardrobe and dress your Sendling", onclick: () => (document.querySelector('[data-panel="present-reveal"] .meta-x')?.click(), dressWith(r.typeId)) }, "👗 Dress my Sendling"), h("button.btn.btn-ghost", { type: "button", "data-tip": "Open the Sendmas present hunt", onclick: () => openSheet() }, "🎄 The hunt")),
      ],
    });
  }

  // --- the Menu's sheet: every day, its hint once it has come, what you found ---------------------------------------
  function openSheet() {
    const H = state.hunt;
    const rows = [];
    if (!state.module || !H) rows.push(h("p.muted", "Sendy's Present Hunt runs every December: a present a day from the 1st to the 25th, hidden somewhere in the world, each one a Christmas wearable for your Sendling."));
    else {
      const found = state.mine ? countBits(state.mine.mask) : 0;
      const at = new Date(H.start * 1000).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
      rows.push(h("p.lead", H.day < 1 ? `The hunt starts ${at} your time: a present a day for ${H.days} days, each a new Christmas wearable.` : H.day > H.days ? "This year's hunt is over: thank you for playing! See you next December." : allOut(H) ? `All ${H.days} presents are out, each a new Christmas wearable. Missed some? Every one waits until ${endsWords(huntEnds(H))}.` : `Day ${H.day} of ${H.days}: a new present appears every day at 00:00 UTC, each a new Christmas wearable. Missed some? Every one waits until ${endsWords(huntEnds(H))}.`));
      if (state.mine) rows.push(h("p", H.day > H.days ? `🎁 You opened ${found} of ${H.days}.` : wrapWords()));
      else rows.push(h("p.muted", "Sign up (free) to open them: each one is a Christmas wearable for your Sendling, and all 25 earn the Sendmas Wrap."));
      const list = h("ol.xmas-days");
      for (let d = 1; d <= H.days; d++) {
        const s = state.spots.find((x) => x.day === d), got = state.mine?.got?.[d - 1];
        const piece = got ? state.pieces[got]?.name ?? "a Christmas piece" : null;
        const holds = state.pieces[H.pool?.[d - 1]]?.name; // (each day's own wearable, the pool in day order)
        list.append(h(`li${got ? ".done" : s ? ".open" : ".locked"}`, h("b", `Dec ${d}`), " ", got ? `✅ ${piece}` : s ? `🔎 ${s.hint}` : "🔒 Not yet", !got && holds ? h("small.xmas-holds", `🎁 ${holds}`) : null));
      }
      rows.push(list);
    }
    panel({ id: "presents", title: "🎄 Sendy's Present Hunt", body: rows });
  }
  const countBits = (m) => {
    let n = 0;
    for (let v = m >>> 0; v; v &= v - 1) n++;
    return n;
  };
  // (the Menu's hunt is Christmas's while its presents are out; the New Year Hunt has it from then: newyear.js)
  if (now() < DECO_ENDS) Menu.register("presents", { open: () => (refresh().catch(() => {}), openSheet()), label: "Sendy's Present Hunt", sub: "25 presents to find until the year ends: Christmas wearables" });

  // --- the server's answer: the hunt, the days that have come, yours ---------------------------------------------------
  let lastFetch = 0, lastDay = -1;
  async function refresh() {
    lastFetch = now();
    const r = { ...(await huntAnswer(rhApi)) };
    if (r.hunt?.id && !r.hunt.id.startsWith("sendmas")) (r.hunt = null), (r.spots = []), (r.mine = null); // (another hunt's: newyear.js)
    if (r.decor) decor = { from: Date.parse(r.decor.from), to: Date.parse(r.decor.to) };
    state = { module: r.module, hunt: r.hunt, spots: (r.spots ?? []).map((s) => ({ ...spotIn(window.meta?.layout, s), ...(tw?.words?.[`present:${s.day}`] ?? {}) })), mine: r.mine, pieces: { ...state.pieces, ...(r.pieces ?? {}) } }; // (each at this world's spot: worlds.js)
    placePresents();
    // once a day: tell them today's present is out
    const d = r.hunt?.day ?? 0;
    if (d >= 1 && d <= r.hunt.days && d !== lastDay) {
      lastDay = d;
      let seen = null;
      try {
        seen = localStorage.getItem(KEY);
      } catch {}
      const tag = `${r.hunt.start}:${d}`;
      if (seen !== tag && !opened(d)) {
        try {
          localStorage.setItem(KEY, tag);
        } catch {}
        whenClear(() => toast(allOut(r.hunt) ? `🎄 All ${r.hunt.days} Sendmas presents are out until ${endsWords(huntEnds(r.hunt))}! Menu → Sendy's Present Hunt for the hints` : `🎄 Day ${d}'s present has appeared somewhere in the world! Menu → Sendy's Present Hunt for the hint`, { ms: 6500 }));
      }
    }
  }
  // sent in by the title's "Hunt today's present" (engine/sendmas.js): the hunt's sheet, today's hint on top
  const wished = takeHuntWish();
  refresh()
    .catch(() => {})
    .then(() => {
      if (!wished) return;
      openSheet();
      const d = state.hunt?.day ?? 0;
      if (d >= 1 && d <= (state.hunt?.days ?? 25)) toast(allOut(state.hunt) ? "🎁 They're all out there: follow the golden beams of light!" : `🎁 Day ${d}'s present is out there: follow the golden beam of light!`, { ms: 6000 });
    });
  const offRh = onRh(() => refresh().catch(() => {}));

  const v = new THREE.Vector3();
  return {
    update(dt, t, reduced) {
      const on = decorOn();
      if (on && !putUp) putUp = buildDecor().catch((e) => console.error("the Christmas trees could not go up", e));
      decorG.visible = on;
      // the snow: on the islands (the mountains have their own weather), not under the sea, never with reduced motion
      const p = player.pos;
      snow.visible = on && !reduced && p.y > -1 && !(window.metaSki && Math.hypot(p.x, p.z) > 560);
      if (snow.visible) {
        snow.material.uniforms.uTime.value = t;
        snow.material.uniforms.uCam.value.copy(meta.camera.position);
        snow.material.uniforms.uScale.value = win().h * 0.5;
      }
      // the trees: which are near, far or off (stream.js), the lights' twinkle, the stars' turn
      if (on && firs) firs.update(dt, t, reduced);
      if (on && deco) deco.update(dt, t, reduced);
      // the presents bob and turn, their beams pulse
      for (const [, pr] of presents) {
        const g = pr.g.getObjectByName("gift");
        if (!reduced) (g.position.y = 0.15 + Math.sin(t * 2 + pr.spot.day) * 0.12), (g.rotation.y = t * 0.6 + pr.spot.day);
        pr.beam.visible = pr.g.position.distanceTo(v.copy(p)) > 6;
      }
      beamMat.opacity = 0.16 + 0.08 * Math.sin(t * 2.4);
      if (now() - lastFetch > XMAS.refreshMs) refresh().catch(() => {});
      // (over: its last presents go, at once)
      if (state.hunt && now() >= huntEnds(state.hunt)) (state = { ...state, hunt: null, spots: [] }), placePresents();
    },
    /** For tests and the console. */
    get state() {
      return state;
    },
    get presents() {
      return [...presents.keys()];
    },
    get trees() {
      return trees;
    },
    /** The firs' draws and states (tests and the console). */
    firs: () => (firs ? { ...firs.stats(), buildMs } : null),
    /** The firs themselves (xmastree.js: each tree's spring, inside(), parting(); tests and the console). */
    firsApi: () => firs,
    /** Christmas on everything else (xmasdeco.js: stats(); tests and the console). */
    deco: () => deco,
    /** Where a tree H m tall could stand at (x, z): its ground height, or null (tests and the console). */
    clearFor: (x, z, H, y = 0) => clearFor(x, z, spread(H), H, y),
    decorOn,
    refresh,
    open: openIt,
    sheet: openSheet,
    dispose() {
      disposed = true;
      deco?.dispose();
      offRh?.();
      for (const [, p] of presents) p.off();
      presents.clear();
      scene.remove(root);
    },
  };
}
