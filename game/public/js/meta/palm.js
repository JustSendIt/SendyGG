// The palm: one coconut palm, drawn the way one grows, for every palm in the game: the Universe's and the Sendlands' (as
// prop-neonPalm.glb, written from here by tools/palm-glb.mjs), Sendy Beach's and the race tracks' (straight from here).
//
// A trunk that swells at the root, leans and comes back up, ringed with the scars its old fronds left; a crown of feather
// fronds from the young ones standing up in the middle to the old ones hanging, every leaflet its own blade; a couple of
// dry ones under them; and Sendy's neon as it has always been on it: magenta and cyan rings up the trunk, three coconuts
// that glow. Everything is worked out from the numbers below, so a palm is the same for every player.
//
//   palmParts(detail) → { trunk, frond, magenta, cyan }: each { p, n, c, i } (position, normal, linear colour, index)
//   palmGeos(detail, magenta)  → { satin, neon }: two geometries, one draw each (bake.js's kinds: mats.js toy() and
//   neon()); magenta: what its pink lights burn instead (the worlds' are white: mats.js glowColor)
//   detail: "full" (stood beside), "light" (a beach's clumps) or "far" (a race track's, by the hundred)
//
// A blade is seen from both sides: its triangles go in twice, once each way round, with one normal that leans to the sky
// (as a leaf lets the light through), so it needs a one-sided material.
import * as THREE from "three";

/** m: to the top of the fronds' arch (manifest.props.neonPalm.height), the trunk's top, the furthest a frond reaches. */
export const PALM = { height: 5.21, trunk: 4.42, reach: 2.6, lean: 0.3 };
/** The neon, up the trunk (m) and its colour: the same rings the palm has always worn. */
export const PALM_RINGS = [[1, "magenta"], [2, "cyan"], [3, "magenta"], [4, "cyan"]];
export const PALM_NEON = { magenta: "#ff2bd6", cyan: "#00e5ff" };
const DETAIL = {
  full: { sides: 8, scars: 13, fronds: 13, dry: 2, pairs: 12, steps: 5, ring: [14, 4], nut: [7, 5], green: 2 },
  light: { sides: 6, scars: 6, fronds: 11, dry: 1, pairs: 7, steps: 3, ring: [9, 3], nut: [5, 4], green: 0 },
  far: { sides: 5, scars: 4, fronds: 10, dry: 0, pairs: 5, steps: 2, ring: [7, 3], nut: [4, 3], green: 0 },
};
const BARK = ["#b7a081", "#9c8464", "#66503a"], GREENS = ["#8cc63a", "#5fae33", "#3f9030", "#2f7a2c"], DRY = ["#b9975a", "#95743f"], STEM = "#b5c25a";

const lin = (hex) => new THREE.Color(hex).toArray();
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
/** A number in 0…1 for a whole one: the palm's own dice. */
const dice = (k) => {
  const s = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The trunk's middle at height y, and its thickness there. */
export function trunkAt(y) {
  const t = Math.min(1, Math.max(0, y / PALM.trunk));
  return { x: PALM.lean * t * t * (3 - 2 * t), z: 0.1 * Math.sin(t * Math.PI), r: 0.165 + 0.05 * (1 - t) + 0.12 * Math.exp(-y / 0.28) };
}
const spine = (y) => { const a = trunkAt(y); return V(a.x, y, a.z); };
const along = (y) => spine(Math.min(PALM.trunk, y + 0.05)).sub(spine(Math.max(0, y - 0.05))).normalize();

const bag = () => ({ p: [], n: [], c: [], i: [] });
function vert(B, p, n, c) {
  B.p.push(p.x, p.y, p.z), B.n.push(n.x, n.y, n.z), B.c.push(...c);
  return B.p.length / 3 - 1;
}
/** A tube through rings [{ at, t (its direction), r, c }], open at both ends. */
function tube(B, rings, sides) {
  let was = null;
  for (const R of rings) {
    const side = V().crossVectors(R.t, Math.abs(R.t.y) > 0.9 ? V(0, 0, 1) : UP).normalize(), over = V().crossVectors(side, R.t).normalize();
    const now = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2, n = V().addScaledVector(side, Math.cos(a)).addScaledVector(over, Math.sin(a));
      now.push(vert(B, V().copy(R.at).addScaledVector(n, R.r), n, R.c));
    }
    if (was) for (let k = 0; k < sides; k++) { const m = (k + 1) % sides; B.i.push(was[k], now[k], was[m], was[m], now[k], now[m]); }
    was = now;
  }
}
/** A ring round the trunk (a torus), flat across it. */
function ring(B, y, R, r, [round, thick], c) {
  const at = spine(y), t = along(y), a = V().crossVectors(t, V(0, 0, 1)).normalize(), b = V().crossVectors(t, a).normalize(), base = B.p.length / 3;
  for (let i = 0; i < round; i++) {
    const u = (i / round) * Math.PI * 2, out = V().addScaledVector(a, Math.cos(u)).addScaledVector(b, Math.sin(u));
    for (let j = 0; j < thick; j++) {
      const v = (j / thick) * Math.PI * 2, n = V().addScaledVector(out, Math.cos(v)).addScaledVector(t, Math.sin(v));
      vert(B, V().copy(at).addScaledVector(out, R).addScaledVector(n, r), n, c);
    }
  }
  for (let i = 0; i < round; i++) for (let j = 0; j < thick; j++) {
    const p = base + i * thick + j, q = base + i * thick + ((j + 1) % thick), s = base + ((i + 1) % round) * thick + j, w = base + ((i + 1) % round) * thick + ((j + 1) % thick);
    B.i.push(p, s, q, q, s, w);
  }
}
/** A coconut: a ball a little longer than it is wide, hung from `at`. */
function nut(B, at, r, [round, rows], c) {
  const base = B.p.length / 3;
  for (let j = 0; j <= rows; j++) for (let i = 0; i < round; i++) {
    const u = (i / round) * Math.PI * 2, v = (j / rows) * Math.PI, n = V(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
    vert(B, V(at.x + n.x * r, at.y + n.y * r * 1.22, at.z + n.z * r), n, c);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < round; i++) {
    const p = base + j * round + i, q = base + j * round + ((i + 1) % round), s = p + round, w = q + round;
    if (j) B.i.push(p, q, s);
    if (j < rows - 1) B.i.push(q, w, s);
  }
}
/**
 * A frond: its stem leaves the crown at `lift` (radians over level) toward `way` and bends down along its length, and a
 * row of blades hangs off each side of it, longest a third of the way out, closing to a point.
 */
function frond(B, from, way, lift, bend, long, D, leaf, stem) {
  const N = 16, pts = [V().copy(from)], dir = [], out = V(Math.cos(way), 0, Math.sin(way)), side = V(-out.z, 0, out.x);
  for (let k = 0; k <= N; k++) {
    const s = k / N, a = lift - bend * s ** 1.25, d = V().addScaledVector(out, Math.cos(a)).addScaledVector(UP, Math.sin(a)).addScaledVector(side, 0.1 * Math.sin(s * 3 + way * 5)).normalize();
    dir.push(d);
    if (k < N) pts.push(V().copy(pts[k]).addScaledVector(d, long / N));
  }
  const at = (s) => { const f = Math.min(N - 1e-6, s * N), k = Math.floor(f); return { p: V().lerpVectors(pts[k], pts[k + 1], f - k), d: V().lerpVectors(dir[k], dir[k + 1], f - k).normalize() }; };
  tube(B, Array.from({ length: D.steps + 1 }, (_, k) => { const s = (k / D.steps) * 0.97, m = at(s); return { at: m.p, t: m.d, r: 0.036 * (1 - s) ** 1.2 + 0.007, c: stem }; }), 3);
  const blade = (s, sd, len, w) => {
    const { p, d } = at(s), across = V().crossVectors(d, UP).normalize().multiplyScalar(sd);
    const over = V().crossVectors(across, d).multiplyScalar(sd).normalize();
    if (over.y < 0) over.negate();
    // out to the side, on toward the tip, and down: more of each the nearer the end
    const go = V().addScaledVector(across, 0.86 - 0.38 * s).addScaledVector(d, 0.42 + 0.6 * s).addScaledVector(UP, -(0.3 + 0.3 * s)).normalize();
    const n = V().addScaledVector(UP, 0.75).addScaledVector(over, 0.45).addScaledVector(across, 0.3).normalize();
    const mid = V().copy(p).addScaledVector(go, len * 0.4).addScaledVector(over, 0.015), tip = V().copy(p).addScaledVector(go, len).addScaledVector(UP, -len * 0.12);
    const dark = mix(leaf, [0, 0, 0], 0.22), light = mix(leaf, lin("#d5ee62"), 0.16 + 0.12 * s);
    const a = vert(B, p, n, dark), b = vert(B, V().copy(mid).addScaledVector(d, w / 2), n, leaf), c = vert(B, V().copy(mid).addScaledVector(d, -w / 2), n, mix(leaf, dark, 0.5)), e = vert(B, tip, n, light);
    B.i.push(a, b, c, c, b, e, a, c, b, c, e, b);
  };
  for (let k = 0; k < D.pairs; k++) {
    const s = 0.13 + (0.85 * k) / (D.pairs - 1), len = long * (0.1 + 0.19 * Math.sin(Math.PI * Math.min(1, 0.22 + 0.74 * s)) ** 0.8);
    const w = (0.62 * long) / D.pairs + 0.012;
    blade(s, 1, len, w), blade(Math.min(0.99, s + 0.3 / D.pairs), -1, len, w);
  }
}

/** The palm's parts. */
export function palmParts(detail = "full") {
  const D = DETAIL[detail], out = { trunk: bag(), frond: bag(), magenta: bag(), cyan: bag() }, bark = BARK.map(lin), greens = GREENS.map(lin);
  // the trunk: a long pale stretch, then the dark lip an old frond left, over and over
  const rings = [{ y: -0.12, r: 0, c: bark[2] }];
  for (let k = 0; k < D.scars; k++) {
    const y0 = (k / D.scars) ** 0.94 * (PALM.trunk - 0.1), y1 = ((k + 1) / D.scars) ** 0.94 * (PALM.trunk - 0.1), c = mix(bark[0], bark[1], dice(k));
    rings.push({ y: y0 + 0.02, r: 0.012, c }, { y: y0 + (y1 - y0) * 0.8, r: -0.004, c: mix(c, bark[1], 0.5) }, { y: y1 - 0.03, r: 0.026, c: bark[2] });
  }
  rings.push({ y: PALM.trunk, r: 0.075, c: lin("#7d7a3c") }, { y: PALM.trunk + 0.14, r: -0.05, c: lin("#8f9a45") });
  tube(out.trunk, rings.map((R) => { const a = trunkAt(Math.max(0, R.y)); return { at: V(a.x, R.y, a.z), t: along(Math.min(PALM.trunk, Math.max(0, R.y))), r: a.r + R.r, c: R.c }; }), D.sides);
  // the crown: the newest fronds stand, the oldest hang
  const top = spine(PALM.trunk).add(V(0, 0.08, 0)), gold = Math.PI * (3 - Math.sqrt(5));
  for (let k = 0; k < D.fronds; k++) {
    const age = k / (D.fronds - 1), way = k * gold + dice(k + 40) * 0.25, long = 1.6 + 0.85 * Math.sin(Math.PI * (0.06 + 0.66 * age)) + dice(k + 70) * 0.12;
    const lift = 1.02 - 1.0 * age, bend = 1.95 - 0.5 * age;
    const from = V(Math.cos(way) * 0.1, (1 - age) * 0.1, Math.sin(way) * 0.1).add(top);
    frond(out.frond, from, way, lift, bend, long, D, mix(greens[Math.min(3, Math.floor(age * 3.99))], greens[Math.min(3, Math.floor(age * 3.99) + 1)], dice(k + 9) * 0.6), lin(STEM));
  }
  for (let k = 0; k < D.dry; k++) frond(out.frond, V(Math.cos(k * 3.4 + 0.9) * 0.1, -0.08, Math.sin(k * 3.4 + 0.9) * 0.1).add(top), k * 3.4 + 0.9, -0.55, 0.75, 1.05, D, lin(DRY[0]), lin(DRY[1]));
  // the coconuts: three that glow, and (close to) a couple that don't yet
  const hang = (a, r) => V(Math.cos(a) * r, -0.13, Math.sin(a) * r).add(top);
  for (let k = 0; k < 3; k++) nut(out.magenta, hang(0.5 + (k * Math.PI * 2) / 3, 0.25), 0.135, D.nut, lin(PALM_NEON.magenta));
  for (let k = 0; k < D.green; k++) nut(out.frond, hang(1.6 + k * 2.3, 0.23).add(V(0, -0.04, 0)), 0.105, [6, 4], lin(k ? "#7a9a35" : "#8a6a3c"));
  for (const [y, c] of PALM_RINGS) ring(out[c], y, trunkAt(y).r + 0.045, 0.055, D.ring, lin(PALM_NEON[c]));
  return out;
}

/** One of palmParts' as a geometry; `gain` brightens it (the neon). */
export function partGeometry(B, gain = 1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(B.p, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(B.n, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(gain === 1 ? B.c : B.c.map((v) => v * gain), 3));
  g.setIndex(B.i);
  return g;
}
const join = (...bags) => {
  const o = bag();
  for (const B of bags) {
    const base = o.p.length / 3;
    for (const k of ["p", "n", "c"]) for (const v of B[k]) o[k].push(v);
    for (const v of B.i) o.i.push(v + base);
  }
  return o;
};
const made = new Map();
/** The palm as two geometries (shared): { satin, neon }, as bake.js bakes a factory prop. */
export function palmGeos(detail = "full", magenta = PALM_NEON.magenta) {
  const key = detail + magenta;
  if (!made.has(key)) {
    const P = palmParts(detail), c = lin(magenta);
    for (let i = 0; i < P.magenta.c.length; i++) P.magenta.c[i] = c[i % 3];
    made.set(key, { satin: partGeometry(join(P.trunk, P.frond)), neon: partGeometry(join(P.magenta, P.cyan), 2.16) }); // (the factory neon's strength × bake.js's gain)
  }
  return made.get(key);
}
