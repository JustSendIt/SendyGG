// Lily pads and the frogs that live on them (the owner, 2026-12-05): giant stepping pads across the water between
// islands where no bridge is, clusters of small pads in the sheltered water near the shores (some with a water lily's
// flower), and frogs that sit on them, croak, hop from pad to pad, slip into the water and swim to the next. What goes
// where is sea/lilyplan.js (pure); this draws it and brings it to life.
//
// - Every pad rides the waves (ocean.surfaceAt), tilted with the water under it, and dips and wobbles when someone lands.
// - Every pad is a trampoline (player.js hooks.pad, padBelow): fall onto one and it throws you back up, higher with jump
//   held as you land (a "padBounce": a soft boing and a slap of water, the pad dips, frogs near it hop away croaking).
//   Hopping out of the water beside a pad lifts you onto it. Others' bounces dip the pads too.
// - Frogs: ambient, like the sea life. Each keeps to its own group of pads (a path, a cluster); they hop away from
//   anyone landing or coming close, croak now and then (more after dark), heard from where they are (3D sound).
// Three draw calls: the pads, the flowers and the frogs, each one InstancedMesh holding only what's near the camera.
//
//   const lilies = createLilies({ scene, eng, ocean, layout, player, avatar, bus, camera, entities });
//   lilies.update(dt, t, reduced)   every frame (ocean.js)
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { P, save } from "../../state.js";
import { toast } from "../../ui.js";
import * as Sky from "../sky.js";
import { Chip } from "../sounds.js";
import { PAL, withRim } from "../mats.js";
import { WATER_Y } from "../waves.js";
import { stadiumsOf } from "../sports/stadiums.js";
import { COURSE } from "../jetski/course.js";
import { BEACH } from "../terrain.js";
import { LILY, keepOutsOf, padBounce, padHits, padTop, planLilies } from "./lilyplan.js";
import { mix3 as mixC } from "../../helpers.js";

const TAU = Math.PI * 2;
const FROG = {
  hop: 0.5, // s a hop takes (a little longer the further it goes)
  swim: 0.9, // m/s
  sit: [2.5, 9], // s between moves
  croak: [6, 18], // s between croaks (a third of that after dark)
  startle: 3.6, // m: someone landing this near sends a frog off
  close: 1.6, // m: someone this near (walking, swimming) sends it off too
  hear: 42, // m: croaks are heard this far
  sim: 110, // m: frogs further from the camera than this wait where they are
};

// --- sounds -----------------------------------------------------------------------------------------------------------
// a pad's boing: rubbery and low, with a slap of water under it
Chip.define("lilyBoing", (c, o, { k = 0.5 } = {}) => {
  Chip.voice(c, o, { type: "sine", f0: 95 + k * 40, f1: 260 + k * 240, d: 0.24, g: 0.07 });
  Chip.voice(c, o, { type: "triangle", f0: 190 + k * 70, f1: 520 + k * 380, at: 0.02, d: 0.16, g: 0.018 });
  Chip.noise(c, o, { d: 0.12, g: 0.03, hp: 700 });
  Chip.noise(c, o, { at: 0.05, d: 0.2, g: 0.012, hp: 2200 });
});
// a frog's croak: two buzzy pulses, lower for a bigger frog
Chip.define("frogCroak", (c, o, { k = 1 } = {}) => {
  const f = 260 / k;
  Chip.voice(c, o, { type: "sawtooth", f0: f, f1: f * 0.8, d: 0.08, g: 0.03 });
  Chip.noise(c, o, { d: 0.07, g: 0.01, hp: 900 });
  Chip.voice(c, o, { type: "sawtooth", f0: f * 1.12, f1: f * 0.86, at: 0.12, d: 0.1, g: 0.032 });
  Chip.noise(c, o, { at: 0.12, d: 0.08, g: 0.011, hp: 900 });
});
// startled: a quick squeak
Chip.define("frogEep", (c, o) => Chip.voice(c, o, { type: "triangle", f0: 900, f1: 1500, d: 0.07, g: 0.025 }));
// into the water: a plop
Chip.define("frogPlop", (c, o) => {
  Chip.voice(c, o, { type: "sine", f0: 900, f1: 260, d: 0.09, g: 0.04 });
  Chip.noise(c, o, { d: 0.06, g: 0.012, hp: 1400 });
});

// --- the shapes ---------------------------------------------------------------------------------------------------------
/** Writes per-vertex colours from col(x, y, z, extra) → [r, g, b] (linear-ish 0..1), and extra attributes. */
function colour(g, col) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), p = g.attributes.position;
  for (let i = 0; i < n; i++) {
    const v = col(p.getX(i), p.getY(i), p.getZ(i), i);
    c[i * 3] = v[0];
    c[i * 3 + 1] = v[1];
    c[i * 3 + 2] = v[2];
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  return g;
}
const hex = (h) => new THREE.Color(h).toArray();
/** Merges non-indexed geometries' position, normal, color and any extra float attributes (the same set in each). */
function merge(parts) {
  const ps = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = Object.keys(ps[0].attributes).filter((k) => k !== "uv");
  const out = new THREE.BufferGeometry();
  for (const k of names) {
    const size = ps[0].attributes[k].itemSize;
    const arr = new Float32Array(ps.reduce((s, g) => s + g.attributes[k].count * size, 0));
    let o = 0;
    for (const g of ps) {
      arr.set(g.attributes[k].array, o);
      o += g.attributes[k].count * size;
    }
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

/**
 * A lily pad, radius 1: a flat disc with its V-shaped slit, a slight dome, an upturned rim (the giant pads' look) and
 * a thin edge, veined from the middle out; its underside the reddish brown of a real one.
 */
export function padGeo() {
  const cut = 0.17, SEG = 34, RINGS = [0, 0.2, 0.42, 0.62, 0.8, 0.9, 0.96, 1];
  const lip = (r) => (r > 0.86 ? ((r - 0.86) / 0.14) ** 1.6 * 0.055 : 0);
  const yOf = (r) => 0.018 * (1 - r * r) + lip(r);
  const pos = [], col = [];
  const top = hex("#3f8f35"), vein = hex("#2e6d27"), mid = hex("#7cbf45"), rim = hex("#9fd255"), under = hex("#6b3a2a");
  const cAt = (r, a) => {
    const v = Math.max(0, Math.cos((a - cut) * 11)) ** 18 * Math.min(1, r * 3) * (1 - r * 0.4);
    let c = mixC(top, vein, v * 0.8);
    if (r < 0.12) c = mixC(mid, c, r / 0.12);
    if (r > 0.9) c = mixC(c, rim, (r - 0.9) / 0.1);
    return c;
  };
  const P = (r, a, dy = 0) => [Math.cos(a) * r, yOf(r) + dy, Math.sin(a) * r];
  const tri = (a, b, c, ca, cb, cc) => (pos.push(...a, ...b, ...c), col.push(...ca, ...cb, ...cc));
  for (let s = 0; s < SEG; s++) {
    const a0 = cut + ((TAU - 2 * cut) * s) / SEG, a1 = cut + ((TAU - 2 * cut) * (s + 1)) / SEG;
    for (let k = 0; k < RINGS.length - 1; k++) {
      const r0 = RINGS[k], r1 = RINGS[k + 1];
      // (counter-clockwise from above: the top faces up)
      tri(P(r0, a0), P(r1, a1), P(r1, a0), cAt(r0, a0), cAt(r1, a1), cAt(r1, a0));
      if (r0 > 0) tri(P(r0, a0), P(r0, a1), P(r1, a1), cAt(r0, a0), cAt(r0, a1), cAt(r1, a1));
    }
    // the edge: a thin band down from the rim
    const e0 = P(1, a0), e1 = P(1, a1), d0 = P(1, a0, -0.035), d1 = P(1, a1, -0.035);
    tri(e0, d1, d0, rim, under, under);
    tri(e0, e1, d1, rim, rim, under);
  }
  // the slit's two edges
  for (const a of [cut, TAU - cut]) {
    for (let k = 0; k < RINGS.length - 1; k++) {
      const r0 = RINGS[k], r1 = RINGS[k + 1];
      const p0 = P(r0, a), p1 = P(r1, a), q0 = P(r0, a, -0.035), q1 = P(r1, a, -0.035);
      if (a === cut) (tri(p0, p1, q1, top, top, under), tri(p0, q1, q0, top, under, under));
      else (tri(p0, q1, p1, top, under, top), tri(p0, q0, q1, top, under, under));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const m = mergeVertices(g, 1e-4); // (welded: smooth across the leaf, its rim rounded over)
  m.computeVertexNormals();
  return m;
}

/** A water lily's flower, about 0.34 m across: two rings of petals round a golden heart. */
export function flowerGeo() {
  const parts = [];
  const petal = (n, ring, len, wide, tilt, off) => {
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * TAU;
      const g = new THREE.SphereGeometry(1, 8, 5);
      g.scale(wide, 0.018, len);
      g.translate(0, 0, len * 0.92);
      g.rotateX(-tilt);
      g.rotateY(a);
      g.translate(Math.sin(a) * ring, 0.02, Math.cos(a) * ring);
      parts.push(colour(g, (x, y, z) => mixC(hex("#fff0c2"), hex("#fbfaf4"), Math.min(1, Math.hypot(x, z) / (ring + len * 1.6)))));
    }
  };
  petal(9, 0.03, 0.075, 0.042, 0.35, 0);
  petal(8, 0.02, 0.06, 0.034, 0.85, 0.39);
  const heart = new THREE.CylinderGeometry(0.035, 0.03, 0.05, 10);
  heart.translate(0, 0.045, 0);
  parts.push(colour(heart, () => hex("#ffc928")));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU, s = new THREE.CylinderGeometry(0.004, 0.004, 0.05, 3);
    s.rotateX(0.5);
    s.rotateY(a);
    s.translate(Math.sin(a) * 0.035, 0.08, Math.cos(a) * 0.035);
    parts.push(colour(s, () => hex("#ffb340")));
  }
  return merge(parts.map((p) => (p.deleteAttribute("uv"), p)));
}

/**
 * A frog, about 0.42 m nose to tail at scale 1, facing +z, sitting on y = 0: a squat body (green with darker spots, a
 * pale belly), bulging eyes, folded back legs with webbed feet, little front legs, a throat sac. Extra attributes for the
 * vertex shader: `leg` (0 at the hip to 1 at the toes: the back legs stretch out on a hop and kick when it swims) and
 * `sac` (1 on the throat: it puffs as it croaks).
 */
export function frogGeo() {
  const parts = [];
  const add = (g, col, leg = () => 0, sac = 0) => {
    g.deleteAttribute("uv");
    colour(g, col);
    const p = g.attributes.position, n = p.count, L = new Float32Array(n), S = new Float32Array(n).fill(sac);
    for (let i = 0; i < n; i++) L[i] = leg(p.getX(i), p.getY(i), p.getZ(i));
    g.setAttribute("leg", new THREE.BufferAttribute(L, 1));
    g.setAttribute("sac", new THREE.BufferAttribute(S, 1));
    parts.push(g);
  };
  const green = hex("#5cae3a"), dark = hex("#356d22"), belly = hex("#e8f2c2");
  const skin = (x, y, z) => {
    const spot = Math.sin(x * 41 + z * 13) * Math.sin(z * 37 - x * 9) > 0.55 ? 0.7 : 0;
    const top = mixC(green, dark, spot);
    return mixC(belly, top, Math.max(0, Math.min(1, (y - 0.06) / 0.07)));
  };
  // the body and head (one squashed egg, wider at the back)
  const body = new THREE.SphereGeometry(1, 18, 12);
  body.scale(0.15, 0.1, 0.21);
  {
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      p.setX(i, p.getX(i) * (1.12 - z * 0.9));
      if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.6);
    }
  }
  body.computeVertexNormals();
  body.rotateX(-0.18);
  body.translate(0, 0.11, 0);
  add(body, skin);
  // the eyes: a green bulge, a white ball, a black pupil
  for (const sx of [-1, 1]) {
    const bulge = new THREE.SphereGeometry(0.055, 10, 8);
    bulge.translate(sx * 0.075, 0.19, 0.11);
    add(bulge, () => green);
    const ball = new THREE.SphereGeometry(0.043, 10, 8);
    ball.translate(sx * 0.085, 0.205, 0.13);
    add(ball, () => hex("#fbfbf2"));
    const pupil = new THREE.SphereGeometry(0.022, 8, 6);
    pupil.translate(sx * 0.098, 0.215, 0.163);
    add(pupil, () => hex("#14140f"));
  }
  // the throat sac (it puffs as it croaks)
  const sac = new THREE.SphereGeometry(0.05, 10, 8);
  sac.scale(1, 0.7, 1);
  sac.translate(0, 0.07, 0.15);
  add(sac, () => belly, () => 0, 1);
  // the back legs: thigh out and forward, shin back, a webbed foot; `leg` from the hip out
  for (const sx of [-1, 1]) {
    const hip = new THREE.Vector3(sx * 0.1, 0.08, -0.1), knee = new THREE.Vector3(sx * 0.2, 0.06, 0.03), ankle = new THREE.Vector3(sx * 0.15, 0.025, -0.14);
    const legW = (x, y, z) => Math.min(1, Math.hypot(x - hip.x, y - hip.y, z - hip.z) / 0.32);
    for (const [a, b, r0, r1] of [[hip, knee, 0.045, 0.032], [knee, ankle, 0.03, 0.022]]) {
      const d = new THREE.Vector3().subVectors(b, a), L = d.length();
      const g = new THREE.CylinderGeometry(r1, r0, L, 8, 1);
      g.applyMatrix4(new THREE.Matrix4().compose(a.clone().addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)));
      add(g, skin, legW);
      const j = new THREE.SphereGeometry(r1, 8, 6);
      j.translate(b.x, b.y, b.z);
      add(j, skin, legW);
    }
    const foot = new THREE.SphereGeometry(1, 10, 6);
    foot.scale(0.06, 0.012, 0.08);
    foot.translate(ankle.x - sx * 0.01, 0.012, ankle.z - 0.06);
    add(foot, () => hex("#7cc24a"), legW);
  }
  // the front legs
  for (const sx of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.018, 0.024, 0.09, 6);
    g.rotateZ(sx * 0.35);
    g.translate(sx * 0.1, 0.045, 0.11);
    add(g, skin);
    const hand = new THREE.SphereGeometry(1, 8, 5);
    hand.scale(0.03, 0.01, 0.035);
    hand.translate(sx * 0.115, 0.008, 0.13);
    add(hand, () => hex("#7cc24a"));
  }
  return merge(parts);
}

// --- the frog's material: its legs stretch and kick, its throat puffs (per instance: aKick, aPuff) -------------------------
function frogMaterial() {
  const m = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0 }), PAL.lime, 0.22);
  m.name = "Toy_frog";
  m.onBeforeCompile = ((rim) => (sh, r) => {
    rim(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float leg;\nattribute float sac;\nattribute float aKick;\nattribute float aPuff;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float lk = leg * aKick;
        transformed.z -= lk * 0.3;
        transformed.y -= lk * 0.035;
        transformed.x *= 1.0 - lk * 0.4;
        vec3 sc = vec3(0.0, 0.07, 0.15);
        transformed = mix(transformed, sc + (transformed - sc) * (1.0 + aPuff * 1.4), sac);`,
      );
  })(m.onBeforeCompile);
  m.customProgramCacheKey = () => "lily-frog";
  return m;
}

const PAD_TINTS = ["#ffffff", "#dcefc6", "#c9e3ad", "#e8f2b4", "#bcd9a9"].map((h) => new THREE.Color(h));
const FLOWER_TINTS = ["#ffffff", "#fff4d2", "#ffe47c"].map((h) => new THREE.Color(h));
const FROG_TINTS = ["#ffffff", "#e2ffd2", "#fff1b8", "#d2f2e6"].map((h) => new THREE.Color(h));

/**
 * @param o.ocean   ocean.js's api: surfaceAt, fieldMin, ripple, splash
 * @param o.layout  the world's layout (both worlds: layout.js, layout-spiral.js)
 * @param o.player  player.js (pos, vel, state, hooks)
 * @param o.avatar  the player's avatar (squash on a bounce), o.bus, o.camera, o.eng (tier), o.entities (others)
 */
export function createLilies({ scene, eng, ocean, layout, player, avatar = null, bus, camera, entities = null }) {
  const t0 = performance.now();
  const plan = planLilies(layout, { keepOut: keepOutsOf({ stadiums: stadiumsOf(layout), course: COURSE, beach: BEACH }) });
  const planMs = Math.round(performance.now() - t0);
  const { pads, frogs: frogPlan, groups } = plan;
  const hits = padHits(pads, ocean.surfaceAt);
  const group = new THREE.Group();
  group.name = "lilies";
  scene.add(group);
  const tier = () => eng?.tier ?? 3;
  const reach = () => (tier() >= 3 ? 170 : tier() === 2 ? 130 : 90);

  // --- the pads: as trampolines -------------------------------------------------------------------------------------------
  const hitRet = { id: -1, top: 0, bounce: (fallH, held, pound) => padBounce(fallH, held, pound, pads[hitRet.id].rim) };
  player.hooks.pad = (x, z, y0, y1) => {
    const i = hits.hit(x, z, y0, y1);
    if (i < 0) return null;
    hitRet.id = i;
    hitRet.top = hits.out.top;
    return hitRet;
  };
  player.hooks.padBelow = (x, z, y) => hits.below(x, z, y);

  // each pad's look: its bob, its tilt, its dip when landed on
  const st = pads.map((p) => ({ y: WATER_Y + LILY.top, rx: 0, rz: 0, dip: 0, dipT: 9, sink: 0, tint: p.kind === "path" ? PAD_TINTS[0] : PAD_TINTS[1 + Math.floor((p.ry * 7.13) % 4)] }));
  function dip(i, k) {
    const s = st[i];
    s.dip = Math.max(s.dip * Math.exp(-6 * s.dipT), k);
    s.dipT = 0;
  }

  // --- meshes ---------------------------------------------------------------------------------------------------------
  const padMat = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0, side: THREE.DoubleSide }), PAL.white, 0.12);
  padMat.name = "Toy_lilyPad";
  const padMesh = new THREE.InstancedMesh(padGeo(), padMat, Math.max(1, pads.length));
  padMesh.name = "lily-pads";
  const flowered = pads.filter((p) => p.flower);
  const flowerMat = withRim(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, emissive: new THREE.Color("#fff6dc"), emissiveIntensity: 0.12 }), PAL.white, 0.3);
  flowerMat.name = "Toy_waterLily";
  const flowerMesh = new THREE.InstancedMesh(flowerGeo(), flowerMat, Math.max(1, flowered.length));
  flowerMesh.name = "lily-flowers";
  const fg = frogGeo();
  const kickA = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, frogPlan.length)), 1);
  const puffA = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, frogPlan.length)), 1);
  kickA.setUsage(THREE.DynamicDrawUsage);
  puffA.setUsage(THREE.DynamicDrawUsage);
  fg.setAttribute("aKick", kickA);
  fg.setAttribute("aPuff", puffA);
  const frogMesh = new THREE.InstancedMesh(fg, frogMaterial(), Math.max(1, frogPlan.length));
  frogMesh.name = "lily-frogs";
  for (const m of [padMesh, flowerMesh, frogMesh]) {
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    group.add(m);
  }

  // --- the frogs -----------------------------------------------------------------------------------------------------------
  const rnd = Math.random;
  const spotOn = (p, k = 0.5) => {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * p.r * k;
    return { lx: Math.cos(a) * d, lz: Math.sin(a) * d };
  };
  const frogs = frogPlan.map((f, i) => {
    const p = pads[f.pad], o = spotOn(p);
    return { i, g: groups[f.group], size: f.size, tint: FROG_TINTS[f.tint], pad: f.pad, lx: o.lx, lz: o.lz, mode: "sit", x: p.x + o.lx, y: WATER_Y, z: p.z + o.lz, yaw: rnd() * TAU, t: 0, wait: 1 + rnd() * FROG.sit[1], croakT: 2 + rnd() * FROG.croak[1], puff: 0, kick: 0, hop: null, swimTo: -1, wake: 0 };
  });
  const topAt = (i) => padTop(pads[i], ocean.surfaceAt(pads[i].x, pads[i].z));
  /** Is (x, z) open water a frog may swim in (not under a pad, not on land)? */
  const waterAt = (x, z) => ocean.fieldMin(x, z) > 0.8 && !(layout.groundAt && layout.groundAt(x, z) > WATER_Y - 0.15) && !pads.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + 0.3) ** 2);
  function hopTo(f, to, h = 0.45) {
    const d = Math.hypot(to.x - f.x, to.z - f.z);
    f.hop = { x0: f.x, y0: f.y, z0: f.z, ...to, h: h + d * 0.08, dur: FROG.hop + d * 0.05, t: 0 };
    f.mode = "hop";
    if (d > 0.05) f.yaw = Math.atan2(to.x - f.x, to.z - f.z);
  }
  /** Off to another pad of its group (away from `from` when it's fleeing), or into the water. */
  function move(f, from = null) {
    const nb = f.g?.nb[f.pad] ?? [];
    const here = pads[f.pad];
    if (from) {
      // fleeing: the neighbour furthest from what scared it (and further than here), else the water on the far side
      let best = -1, bd = Math.hypot(here.x - from.x, here.z - from.z) + 1.5;
      for (const j of nb) {
        const d = Math.hypot(pads[j].x - from.x, pads[j].z - from.z);
        if (d > bd && !frogs.some((o) => o !== f && o.pad === j && o.mode === "sit")) (best = j), (bd = d);
      }
      if (best >= 0) return hopToPad(f, best);
      return dive(f, Math.atan2(here.x - from.x, here.z - from.z));
    }
    const r = rnd();
    if (r < 0.62 && nb.length) return hopToPad(f, nb[Math.floor(rnd() * nb.length)]);
    if (r < 0.88) return dive(f, rnd() * TAU);
    // a little shuffle round its own pad
    const o = spotOn(here);
    f.lx = o.lx;
    f.lz = o.lz;
    hopTo(f, { x: here.x + o.lx, z: here.z + o.lz, pad: f.pad }, 0.2);
  }
  function hopToPad(f, j) {
    const o = spotOn(pads[j]);
    f.lx = o.lx;
    f.lz = o.lz;
    hopTo(f, { x: pads[j].x + o.lx, z: pads[j].z + o.lz, pad: j });
  }
  function dive(f, a) {
    const p = pads[f.pad];
    for (let k = 0; k < 8; k++) {
      const aa = a + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.6, d = p.r + 1.2 + rnd() * 1.2;
      const x = p.x + Math.sin(aa) * d, z = p.z + Math.cos(aa) * d;
      if (waterAt(x, z)) return hopTo(f, { x, z, pad: -1 }, 0.35);
    }
    const nb = f.g?.nb[f.pad] ?? [];
    if (nb.length) hopToPad(f, nb[Math.floor(rnd() * nb.length)]);
  }
  function startle(f, from) {
    if (f.mode !== "sit" || f.wake > 0) return;
    f.wake = 0.05 + rnd() * 0.25; // (not all at once)
    f.scare = { x: from.x, z: from.z };
  }
  /** Frogs near (x, z) take fright. */
  function scare(x, z, r = FROG.startle) {
    for (const f of frogs) if ((f.x - x) ** 2 + (f.z - z) ** 2 < r * r) startle(f, { x, z });
  }
  const at = new THREE.Vector3();
  function croak(f, startled = false) {
    at.set(f.x, f.y + 0.15, f.z);
    if (startled) Chip.play("frogEep", { at, ref: 2.5, range: 30, id: `frog${f.i}`, tap: false });
    else {
      f.puff = 1;
      Chip.play("frogCroak", { at, ref: 3, range: FROG.hear, id: `frog${f.i}`, k: f.size, tap: false });
    }
  }
  function stepFrog(f, dt, night) {
    f.puff = Math.max(0, f.puff - dt * 1.6);
    if (f.mode === "sit") {
      const p = pads[f.pad];
      f.x = p.x + f.lx;
      f.z = p.z + f.lz;
      f.y = st[f.pad].y - 0.01 - st[f.pad].sink;
      f.kick = Math.max(0, f.kick - dt * 5);
      if (f.wake > 0) {
        f.wake -= dt;
        if (f.wake <= 0) {
          if (rnd() < 0.6) croak(f, true);
          move(f, f.scare);
        }
        return;
      }
      f.wait -= dt;
      f.croakT -= dt * (night ? 3 : 1);
      if (f.croakT <= 0) {
        f.croakT = FROG.croak[0] + rnd() * (FROG.croak[1] - FROG.croak[0]);
        croak(f);
      }
      if (f.wait <= 0) {
        f.wait = FROG.sit[0] + rnd() * (FROG.sit[1] - FROG.sit[0]);
        move(f);
      }
      return;
    }
    if (f.mode === "hop") {
      const h = f.hop;
      h.t += dt;
      const k = Math.min(1, h.t / h.dur);
      const y1 = h.pad >= 0 ? st[h.pad].y - 0.01 : ocean.surfaceAt(h.x, h.z) - 0.08;
      f.x = h.x0 + (h.x - h.x0) * k;
      f.z = h.z0 + (h.z - h.z0) * k;
      f.y = h.y0 + (y1 - h.y0) * k + 4 * h.h * k * (1 - k);
      f.kick = k < 0.65 ? Math.min(1, k * 6) : (1 - k) / 0.35;
      if (k < 1) return;
      f.hop = null;
      if (h.pad >= 0) {
        f.mode = "sit";
        f.pad = h.pad;
        f.wait = FROG.sit[0] + rnd() * (FROG.sit[1] - FROG.sit[0]);
        dip(h.pad, 0.12);
      } else {
        f.mode = "swim";
        const nb = (f.g?.nb[f.pad] ?? []).concat(f.pad);
        f.swimTo = nb[Math.floor(rnd() * nb.length)];
        if (near(f.x, f.z, 50)) {
          ocean.ripple(f.x, f.z, 0.25);
          at.set(f.x, f.y, f.z);
          Chip.play("frogPlop", { at, ref: 2.5, range: 30, id: `frog${f.i}`, tap: false });
        }
      }
      return;
    }
    // swimming: on the surface to its next pad, legs kicking, then a hop up onto it
    const p = pads[f.swimTo];
    const dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz);
    f.t += dt;
    f.kick = 0.5 + 0.5 * Math.sin(f.t * 9);
    const want = Math.atan2(dx, dz);
    f.yaw += Math.atan2(Math.sin(want - f.yaw), Math.cos(want - f.yaw)) * Math.min(1, dt * 4);
    const sp = FROG.swim * (0.75 + 0.5 * Math.max(0, Math.sin(f.t * 9)));
    const nx = f.x + Math.sin(f.yaw) * sp * dt, nz = f.z + Math.cos(f.yaw) * sp * dt;
    if (d < p.r + 0.35 || !waterAt(nx, nz)) {
      // there, or something in the way: up onto the pad in its way (its own group's first), else on to the one it's making for
      let to = f.swimTo;
      if (d >= p.r + 0.35) {
        let bd = 2.2;
        for (const q of pads) {
          const e = Math.hypot(q.x - f.x, q.z - f.z) - q.r - (f.g?.nb[q.i] ? 0.5 : 0);
          if (e < bd) (bd = e), (to = q.i);
        }
      }
      f.pad = to;
      hopToPad(f, to);
      f.hop.h = 0.3;
      return;
    }
    f.x = nx;
    f.z = nz;
    f.y = ocean.surfaceAt(f.x, f.z) - 0.08;
  }

  // --- landing on one: the boing, the dip, a ring on the water, frogs away -------------------------------------------------
  let bounces = 0;
  const near = (x, z, r) => (camera.position.x - x) ** 2 + (camera.position.z - z) ** 2 < r * r;
  const offBounce = bus.on("padBounce", ({ pad, v, held, pound, p }) => {
    bounces++;
    const k = Math.min(1, v / LILY.bounce.max);
    dip(pad, 0.5 + k * 0.6 + (pound ? 0.3 : 0));
    ocean.ripple(pads[pad].x, pads[pad].z, 0.35 + k * 0.4);
    at.set(p.x, p.y, p.z);
    Chip.play("lilyBoing", { at, ref: 6, k: Math.min(1, k + (held ? 0.15 : 0)) });
    avatar?.squash?.(0.4 + k * 0.4);
    scare(p.x, p.z);
    if (!P.meta3d?.lilySeen) {
      P.meta3d = { ...(P.meta3d ?? {}), lilySeen: 1 };
      save();
      const s = window.meta?.controls?.state;
      toast(`🐸 Lily pads are bouncy! Hold ${s?.touch ? "⤒" : s?.pad ? "A" : "Space"} as you land to go higher, and hop across to the next island`, { ms: 5600 });
    }
  });
  // hopping out of the water beside a pad: up onto it (swim.js's hop alone wouldn't clear its top)
  let fromWater = false;
  const offSwim = bus.on("swimStop", ({ why }) => (fromWater = why === "hop"));
  const offJump = bus.on("jump", ({ p }) => {
    if (!fromWater) return;
    fromWater = false;
    for (const q of pads)
      if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (q.r + 1.3) ** 2) {
        player.vel.y = Math.max(player.vel.y, 8.6);
        break;
      }
  });
  // others: a fall that turns into a climb right over a pad dips it (and the frogs mind them too)
  const seen = new Map();
  function watchOthers(dt) {
    if (!entities?.each || dt <= 0) return;
    entities.each((e) => {
      const q = e.root.position;
      if (!near(q.x, q.z, 80)) return;
      let o = seen.get(e);
      if (!o) seen.set(e, (o = { y: q.y, vy: 0 }));
      const vy = (q.y - o.y) / dt;
      if (o.vy < -2 && vy > 3 && q.y < WATER_Y + 3) {
        const below = hits.below(q.x, q.z, q.y + 1);
        if (below > -Infinity && q.y - below < 1.2)
          for (const p of pads)
            if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < (p.r + LILY.grace) ** 2) {
              dip(p.i, 0.7);
              at.set(q.x, q.y, q.z);
              Chip.play("lilyBoing", { at, ref: 6, k: 0.4, id: `pad${p.i}`, tap: false });
              scare(q.x, q.z);
              break;
            }
      }
      if (Math.abs(q.y - WATER_Y) < 2) for (const f of frogs) if ((f.x - q.x) ** 2 + (f.z - q.z) ** 2 < FROG.close * FROG.close) startle(f, q);
      o.y = q.y;
      o.vy = vy;
    });
  }

  // --- each frame ------------------------------------------------------------------------------------------------------
  const mtx = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, "YXZ"), vp = new THREE.Vector3(), vs = new THREE.Vector3(), off = new THREE.Vector3();
  const stats = { planMs, pads: pads.length, paths: plan.paths.length, frogs: frogs.length, flowers: flowered.length, shownPads: 0, shownFrogs: 0, shownFlowers: 0, bounces: 0 };
  let shown = true;
  function update(dt, t, reduced) {
    const c = camera.position;
    const far = c.y > 400;
    group.visible = shown && !far;
    if (far) return;
    const R = reach(), R2 = R * R, tilt = tier() >= 2;
    // the pads
    let n = 0, nf = 0;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i], s = st[i];
      s.dipT += dt;
      const d2 = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
      if (d2 > (R + p.r) ** 2) continue;
      const w = ocean.surfaceAt(p.x, p.z);
      s.y = padTop(p, w);
      if (tilt && d2 < 70 * 70) {
        const e = p.r * 0.7;
        s.rx = Math.max(-0.14, Math.min(0.14, (ocean.surfaceAt(p.x, p.z + e) - ocean.surfaceAt(p.x, p.z - e)) / (2 * e)));
        s.rz = Math.max(-0.14, Math.min(0.14, -(ocean.surfaceAt(p.x + e, p.z) - ocean.surfaceAt(p.x - e, p.z)) / (2 * e)));
      }
      // landed on: a dip and a wobble
      const wob = reduced ? 0 : s.dip * Math.exp(-6 * s.dipT) * Math.cos(s.dipT * 17);
      const sink = (s.sink = s.dip * Math.exp(-5 * s.dipT) * 0.14);
      eu.set(-s.rx, p.ry, s.rz);
      qt.setFromEuler(eu);
      vp.set(p.x, s.y - 0.03 - sink, p.z);
      padMesh.setMatrixAt(n, mtx.compose(vp, qt, vs.set(p.r * (1 + wob * 0.05), p.r * (1 - wob * 0.25), p.r * (1 + wob * 0.05))));
      padMesh.setColorAt(n, s.tint);
      n++;
      if (p.flower && (tier() >= 2 || d2 < 50 * 50)) {
        off.set(p.flower.dx, 0, p.flower.dz).applyQuaternion(qt);
        vp.set(p.x + off.x, s.y - sink + off.y - 0.02, p.z + off.z);
        flowerMesh.setMatrixAt(nf, mtx.compose(vp, qt, vs.setScalar(p.flower.s)));
        flowerMesh.setColorAt(nf, FLOWER_TINTS[p.flower.tint]);
        nf++;
      }
    }
    padMesh.count = n;
    padMesh.visible = n > 0;
    flowerMesh.count = nf;
    flowerMesh.visible = nf > 0;
    if (n) (padMesh.instanceMatrix.needsUpdate = true), (padMesh.instanceColor.needsUpdate = true);
    if (nf) (flowerMesh.instanceMatrix.needsUpdate = true), (flowerMesh.instanceColor.needsUpdate = true);
    // the frogs: near ones move; anything close to one sends it off
    const night = (Sky.SUN_DIR?.y ?? 1) < 0;
    const me = player.pos;
    let nk = 0;
    const SIM2 = FROG.sim * FROG.sim, DRAW2 = Math.min(SIM2, R2 * 0.56);
    for (const f of frogs) {
      const d2 = (f.x - c.x) ** 2 + (f.z - c.z) ** 2;
      if (d2 > SIM2) continue;
      if (f.mode === "sit" && (f.x - me.x) ** 2 + (f.z - me.z) ** 2 < FROG.close * FROG.close && Math.abs(me.y - f.y) < 2) startle(f, me);
      stepFrog(f, Math.min(dt, 0.1), night);
      if (d2 > DRAW2) continue;
      const k = f.mode === "hop" ? Math.min(1, f.hop.t / f.hop.dur) : 0;
      eu.set(f.mode === "hop" ? -0.5 + k * 0.7 : f.mode === "swim" ? -0.15 : 0, f.yaw, 0);
      vp.set(f.x, f.y, f.z);
      frogMesh.setMatrixAt(nk, mtx.compose(vp, qt.setFromEuler(eu), vs.setScalar(f.size)));
      frogMesh.setColorAt(nk, f.tint);
      kickA.array[nk] = f.kick;
      puffA.array[nk] = Math.sin(f.puff * Math.PI * 2) ** 2;
      nk++;
    }
    frogMesh.count = nk;
    frogMesh.visible = nk > 0;
    if (nk) {
      frogMesh.instanceMatrix.needsUpdate = true;
      frogMesh.instanceColor.needsUpdate = true;
      kickA.needsUpdate = true;
      puffA.needsUpdate = true;
    }
    watchOthers(dt);
    stats.shownPads = n;
    stats.shownFlowers = nf;
    stats.shownFrogs = nk;
    stats.bounces = bounces;
  }

  const api = {
    group,
    plan,
    update,
    stats: () => ({ ...stats }),
    /** Drawn or not (playtests measure the draw calls both ways); the pads still bounce. */
    get shown() {
      return shown;
    },
    set shown(v) {
      shown = Boolean(v);
    },
    /** Where a path starts (playtests): { a, b, pads: [{ x, z, r, top }] } for path `id` (or the first). */
    path(id) {
      const q = plan.paths.find((p) => p.id === id) ?? plan.paths[0];
      return q && { ...q, pads: q.pads.map((i) => ({ x: pads[i].x, z: pads[i].z, r: pads[i].r, top: topAt(i) })) };
    },
    /** The frogs' state (playtests). */
    frogs: () => frogs.map((f) => ({ mode: f.mode, pad: f.pad, x: f.x, y: f.y, z: f.z })),
    dispose() {
      offBounce();
      offSwim();
      offJump();
      player.hooks.pad = player.hooks.padBelow = null;
      scene.remove(group);
      for (const m of [padMesh, flowerMesh, frogMesh]) m.geometry.dispose();
      padMat.dispose();
      flowerMat.dispose();
      frogMesh.material.dispose();
    },
  };
  if (typeof window !== "undefined") window.metaLilies = api;
  return api;
}
