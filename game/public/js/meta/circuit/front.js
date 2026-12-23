// The Send Sky Circuit's cars' faces (model.js builds each car's front here): the front is where a car's character
// is, so each of the seventeen has its own, built in three dimensions on the body's own surface — a fascia that curves
// back to its corners and rakes back to the bonnet; headlight clusters (a gloss-black housing, chrome-cupped projector
// lenses, an LED signature of the car's own, a clear lens over it all); a mouth and corner intakes with raised
// surrounds, mesh, slats or an intercooler behind them; a splitter shaped to the nose with its fences and keel; the
// bonnet's creases, vents and louvres. Original designs: no maker's grille, light shape or badge.
//
//   FRONTS[id]        each car's face: sweep/rake/bulge (model.js shapes the nose's sections with them), head, mouth,
//                     sides, split, bonnet …
//   buildFront(K)     adds them to K.body (K: model.js's build context; see there)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { toy, neon } from "../mats.js";
import { clamp01, lerp } from "../../helpers.js";

// --- shapes: a feature's edges across it (v: 0 its foot, 1 its top), in face units either side of its middle -------------
const box = (w) => () => [-w, w];
const trap = (wb, wt) => (v) => [-lerp(wb, wt, v), lerp(wb, wt, v)];
const hex = (wm, we) => (v) => {
  const w = we + (wm - we) * (1 - Math.abs(2 * v - 1));
  return [-w, w];
};
const oval = (w, min = 0.3) => (v) => {
  const k = w * Math.max(min, Math.sqrt(Math.max(0, 1 - (2 * v - 1) ** 2)));
  return [-k, k];
};
const lean = (wb, wt, s) => (v) => [-lerp(wb, wt, v) + s * v, lerp(wb, wt, v) + s * v]; // (its top leant outward by s)
// a headlight's housing: [q0, q1] (its foot to its back) at p (0 its outer end, 1 its inner)
const RECT = () => [0, 1];
const TAPER = (k) => (p) => [0, 1 - k * p];
const ALMOND = (p) => {
  const s = Math.pow(Math.sin(Math.PI * clamp01(p)), 0.6) * 0.5;
  return [0.5 - s, 0.5 + s];
};
const HEXA = (p) => {
  const s = Math.min(0.5, 2.2 * p, 2.2 * (1 - p));
  return [0.5 - s, 0.5 + s];
};
const PILL = (p) => {
  const s = 0.5 * Math.sqrt(Math.max(0.12, 1 - (2 * p - 1) ** 8));
  return [0.5 - s, 0.5 + s];
};
const row = (q, ps, r, sides = 24) => ps.map((p) => ({ p, q, r, sides }));

/**
 * Each car's face. `body` its nose's lines for model.js: `p` the bonnet's curve off the windscreen (1 a wedge, over 1
 * domed; never under 1: no front is concave), `wingRun` how late the front wings fall to the nose's corners, `tip` the
 * nose's round-over. `sweep` (m) how far its corners are drawn back, `rake` (m a metre up) how far its face leans back,
 * `bulge` (m) its face's roundness; `head` the headlights (t/u their place on the body, `shape` the housing, `drl` the
 * LED lines [p, q] across it, `proj` the lenses); `mouth` and `sides` the intakes (X their middle, Y foot and top across
 * the face, `fill` mesh, slats, bars, core or blank, `lip` their surround); `strip` a light across the face; `split` the
 * splitter (ext: out past the face); `bonnet` its creases [[f, u] …] (f 0 the windscreen's foot … 1 the nose),
 * vents and a duct over the nose.
 */
export const FRONTS = {
  driftline: {
    body: { p: 1.15 },
    sweep: 0.14, rake: 0.12, bulge: 0.03, popup: true,
    ind: { Y: 0.9, X: [0.5, 0.86] },
    mouth: { Y: [0.08, 0.6], shape: trap(0.46, 0.52), fill: "core", lip: "black" },
    sides: { X: 0.76, Y: [0.14, 0.64], shape: trap(0.1, 0.12), fill: "mesh", lip: "black", fog: true },
    split: { ext: 0.11, fences: true },
    bonnet: { creases: [[[0.12, 0.8], [0.95, 0.74]]], vents: [{ f: [0.62, 0.84], u: [0.84, 0.95], n: 6, mat: "carbon" }] },
  },
  nightfall: {
    body: { p: 1.0 },
    sweep: 0.3, rake: 0.34, bulge: 0.02,
    head: { t: [0.873, 0.976], u: [0.6, 0.82], shape: TAPER(0.3), drl: [{ pts: [[0.04, 0.72], [0.5, 0.68], [0.92, 0.56]] }, { pts: [[0.06, 0.5], [0.5, 0.46], [0.9, 0.36]] }, { pts: [[0.03, 0.72], [0.02, 0.18]] }], proj: row(0.2, [0.34, 0.54, 0.72], 0.02, 4) },
    mouth: { Y: [0.12, 0.56], shape: trap(0.3, 0.36), fill: "mesh", lip: "paint" },
    sides: { X: 0.68, Y: [0.06, 0.6], shape: lean(0.15, 0.12, 0.03), fill: "mesh", lip: "paint", blades: 1 },
    split: { ext: 0.1, keel: true, fences: true },
    bonnet: { creases: [[[0.08, 0.87], [0.6, 0.85], [0.97, 0.77]]], duct: { f: [0.72, 0.86], u0: 0.9, n: 4 } },
  },
  razor: {
    body: { p: 1.0 },
    sweep: 0.34, rake: 0.36, bulge: 0.0,
    head: { t: [0.878, 0.979], u: [0.67, 0.84], shape: HEXA, drl: [{ pts: [[0.08, 0.7], [0.56, 0.7], [0.42, 0.32], [0.92, 0.3]], r: 0.0085 }], proj: [{ p: 0.26, q: 0.36, r: 0.026, sides: 6 }, { p: 0.74, q: 0.64, r: 0.026, sides: 6 }] },
    mouth: { Y: [0.14, 0.52], shape: hex(0.24, 0.17), fill: "slats", n: 2, lip: "carbon" },
    sides: { X: 0.66, Y: [0.04, 0.62], shape: lean(0.16, 0.1, 0.05), fill: "mesh", lip: "carbon", blades: 2 },
    split: { ext: 0.13, fences: true, strakes: 2 },
    bonnet: { creases: [[[0.05, 0.84], [0.96, 0.72]], [[0.3, 0.97], [0.96, 0.92]]], vents: [{ f: [0.42, 0.68], u: [0.8, 0.9], n: 5, mat: "carbon" }] },
  },
  quadrocket: {
    body: { p: 1.1 },
    sweep: 0.24, rake: 0.28, bulge: 0.03,
    head: { t: [0.878, 0.98], u: [0.6, 0.83], shape: PILL, drl: [{ pts: [[0.07, 0.24], [0.3, 0.1], [0.66, 0.1], [0.93, 0.26]] }], proj: [{ p: 0.28, q: 0.56, r: 0.03 }, { p: 0.52, q: 0.64, r: 0.03 }, { p: 0.76, q: 0.56, r: 0.03 }] },
    mouth: { Y: [0.05, 0.62], shape: oval(0.42, 0.86), fill: "slats", n: 2, slat: "paint", lip: "black" },
    sides: { X: 0.76, Y: [0.06, 0.6], shape: lean(0.1, 0.07, 0.04), fill: "mesh", lip: "paint", blades: 1 },
    split: { ext: 0.07, fences: true },
    bonnet: { creases: [[[0.05, 0.9], [0.95, 0.85]], [[0.05, 0.76], [0.9, 0.72]]], vents: [{ f: [0.6, 0.8], u: [0.86, 0.93], n: 4, mat: "chrome" }] },
  },
  voltage: {
    body: { p: 1.0 },
    sweep: 0.28, rake: 0.3, bulge: 0.035,
    head: { t: [0.898, 0.981], u: [0.62, 0.81], shape: PILL, drl: [], proj: [...row(0.34, [0.2, 0.4, 0.6, 0.8], 0.012, 4), ...row(0.66, [0.2, 0.4, 0.6, 0.8], 0.012, 4)] },
    strip: { Y: 0.86, X: 0.93 },
    mouth: { Y: [0.06, 0.32], shape: box(0.42), fill: "slats", n: 3, lip: "black" },
    sides: { X: 0.85, Y: [0.14, 0.66], shape: box(0.035), fill: "blank", lip: "black" },
    split: { ext: 0.05, glow: true },
    bonnet: { creases: [[[0.1, 0.88], [0.95, 0.83]]], duct: { f: [0.76, 0.9], u0: 0.88, n: 4 } },
  },
  longsend: {
    body: { p: 1.0 },
    sweep: 0.3, rake: 0.34, bulge: 0.02,
    head: { t: [0.856, 0.979], u: [0.58, 0.79], shape: TAPER(0.4), drl: [{ pts: [[0.03, 0.18], [0.5, 0.12], [0.95, 0.28]] }, { pts: [[0.03, 0.18], [0.04, 0.7]] }], proj: [{ p: 0.34, q: 0.56, r: 0.024 }, { p: 0.62, q: 0.5, r: 0.024 }] },
    mouth: { Y: [0.1, 0.5], shape: trap(0.26, 0.3), fill: "mesh", lip: "paint" },
    sides: { X: 0.68, Y: [0.06, 0.6], shape: lean(0.15, 0.1, 0.04), fill: "mesh", lip: "paint", blades: 1 },
    split: { ext: 0.1, fences: true },
    bonnet: { creases: [[[0.05, 0.84], [0.96, 0.78]]], vents: [{ f: [0.55, 0.78], u: [0.82, 0.92], n: 5, mat: "carbon" }] },
  },
  sendster: {
    body: { p: 1.7 },
    sweep: 0.16, rake: 0.16, bulge: 0.03,
    head: { t: [0.873, 0.982], u: [0.6, 0.84], shape: PILL, drl: [], proj: [{ p: 0.3, q: 0.5, r: 0.042, halo: true }, { p: 0.7, q: 0.52, r: 0.042, halo: true }] },
    mouth: { Y: [0.1, 0.66], shape: oval(0.34, 0.6), fill: "slats", n: 4, lip: "chrome", slat: "chrome" },
    sides: { X: 0.76, Y: [0.12, 0.46], shape: oval(0.09, 0.6), fill: "mesh", lip: "chrome" },
    split: { ext: 0.04, mat: "black" },
    bonnet: { creases: [[[0.05, 0.95], [0.9, 0.9]]], vents: [{ f: [0.45, 0.7], u: [0.74, 0.82], n: 6, mat: "chrome" }] },
  },
  sector: {
    body: { p: 1.0 },
    sweep: 0.32, rake: 0.36, bulge: 0.01, canards: true,
    head: { t: [0.89, 0.978], u: [0.6, 0.8], shape: RECT, drl: [{ pts: [[0.05, 0.8], [0.95, 0.72]] }], proj: row(0.36, [0.2, 0.4, 0.6, 0.8], 0.017) },
    mouth: { Y: [0.08, 0.7], shape: trap(0.32, 0.38), fill: "mesh", lip: "carbon" },
    sides: { X: 0.7, Y: [0.06, 0.62], shape: box(0.15), fill: "mesh", lip: "carbon", blades: 2 },
    split: { ext: 0.16, fences: true, keel: true, strakes: 3 },
    bonnet: { creases: [[[0.05, 0.8], [0.6, 0.78]]], duct: { f: [0.66, 0.84], u0: 0.88, n: 5 } },
  },
  pulse: {
    body: { p: 1.0 },
    sweep: 0.3, rake: 0.32, bulge: 0.02,
    head: { t: [0.881, 0.979], u: [0.6, 0.82], shape: TAPER(0.2), drl: [{ pts: [[0.12, 0.85], [0.6, 0.5], [0.12, 0.15]] }], proj: [{ p: 0.32, q: 0.5, r: 0.022 }, { p: 0.84, q: 0.48, r: 0.026 }] },
    mouth: { Y: [0.1, 0.58], shape: trap(0.26, 0.34), fill: "bars", n: 3, lip: "paint" },
    sides: { X: 0.68, Y: [0.1, 0.62], shape: lean(0.14, 0.12, 0.03), fill: "mesh", lip: "paint", fin: true },
    split: { ext: 0.09, glow: true },
    bonnet: { creases: [[[0.1, 0.84], [0.96, 0.76]]], duct: { f: [0.74, 0.88], u0: 0.88, n: 3 } },
  },
  ember: {
    body: { p: 1.25 },
    sweep: 0.15, rake: 0.14, bulge: 0.025, hook: true,
    head: { t: [0.881, 0.982], u: [0.6, 0.83], shape: RECT, drl: [{ pts: [[0.05, 0.8], [0.5, 0.92], [0.95, 0.82]] }], proj: [{ p: 0.28, q: 0.42, r: 0.036 }, { p: 0.68, q: 0.42, r: 0.036 }] },
    mouth: { Y: [0.08, 0.62], shape: box(0.5), fill: "core", lip: "black" },
    sides: { X: 0.82, Y: [0.12, 0.5], shape: box(0.07), fill: "mesh", lip: "black", fog: true },
    split: { ext: 0.1, fences: true },
    bonnet: { creases: [[[0.05, 0.75], [0.95, 0.72]]], vents: [{ f: [0.5, 0.72], u: [0.8, 0.92], n: 6, mat: "carbon" }] },
  },
  orbit: {
    body: { p: 1.55 },
    sweep: 0.2, rake: 0.2, bulge: 0.03,
    head: { t: [0.856, 0.98], u: [0.58, 0.81], shape: ALMOND, drl: [{ pts: [[0.06, 0.55], [0.35, 0.84], [0.7, 0.84], [0.95, 0.6]] }], proj: row(0.42, [0.25, 0.42, 0.59, 0.76], 0.018) },
    mouth: { Y: [0.08, 0.6], shape: oval(0.46, 0.82), fill: "slats", n: 2, slat: "chrome", lip: "chrome" },
    sides: { X: 0.82, Y: [0.12, 0.44], shape: box(0.055), fill: "mesh", lip: "chrome" },
    split: { ext: 0.05, mat: "black" },
    bonnet: { creases: [[[0.05, 0.96], [0.95, 0.9]], [[0.1, 0.8], [0.95, 0.76]]], vents: [{ f: [0.35, 0.55], u: [0.74, 0.82], n: 5, mat: "chrome" }] },
  },
  comet: {
    body: { p: 1.0 },
    sweep: 0.34, rake: 0.36, bulge: 0.03,
    head: { t: [0.88, 0.98], u: [0.6, 0.8], shape: ALMOND, drl: [{ pts: [[0.05, 0.5], [0.5, 0.3], [0.95, 0.55]] }], proj: row(0.5, [0.3, 0.5, 0.7], 0.016) },
    mouth: { Y: [0.08, 0.4], shape: trap(0.3, 0.34), fill: "blank", lip: "black" },
    sides: { X: 0.74, Y: [0.1, 0.52], shape: lean(0.1, 0.08, 0.03), fill: "mesh", lip: "black" },
    split: { ext: 0.06, glow: true },
    bonnet: { creases: [[[0.1, 0.86], [0.95, 0.8]]], duct: { f: [0.74, 0.9], u0: 0.9, n: 3 } },
  },
  meridian: {
    body: { p: 1.45 },
    sweep: 0.2, rake: 0.16, bulge: 0.035,
    head: { t: [0.88, 0.982], u: [0.6, 0.82], shape: TAPER(0.45), drl: [{ pts: [[0.05, 0.3], [0.5, 0.22], [0.95, 0.4]] }], proj: [{ p: 0.36, q: 0.56, r: 0.026 }, { p: 0.64, q: 0.52, r: 0.026 }] },
    mouth: { Y: [0.1, 0.66], shape: trap(0.4, 0.46), fill: "slats", n: 5, slat: "chrome", lip: "chrome" },
    sides: { X: 0.8, Y: [0.1, 0.4], shape: box(0.08), fill: "mesh", lip: "black" },
    split: { ext: 0.04, mat: "black" },
    bonnet: { creases: [[[0.05, 0.94], [0.95, 0.88]], [[0.1, 0.78], [0.95, 0.74]]], vents: [{ f: [0.4, 0.6], u: [0.76, 0.84], n: 4, mat: "black" }] },
  },
  solstice: {
    body: { p: 1.0 },
    sweep: 0.28, rake: 0.3, bulge: 0.02,
    head: { t: [0.88, 0.978], u: [0.6, 0.82], shape: TAPER(0.3), drl: [{ pts: [[0.06, 0.65], [0.5, 0.62], [0.94, 0.48]] }], proj: row(0.35, [0.3, 0.5, 0.7], 0.02, 4) },
    mouth: { Y: [0.1, 0.5], shape: trap(0.28, 0.32), fill: "mesh", lip: "black" },
    sides: { X: 0.7, Y: [0.06, 0.6], shape: lean(0.14, 0.1, 0.03), fill: "mesh", lip: "black", blades: 1 },
    split: { ext: 0.09, fences: true },
    bonnet: { creases: [[[0.08, 0.86], [0.96, 0.8]]], duct: { f: [0.72, 0.88], u0: 0.9, n: 3 } },
  },
  aurora: {
    body: { p: 1.05 },
    sweep: 0.26, rake: 0.26, bulge: 0.03,
    head: { t: [0.9, 0.982], u: [0.62, 0.8], shape: PILL, drl: [], proj: row(0.5, [0.2, 0.35, 0.5, 0.65, 0.8], 0.011, 4) },
    strip: { Y: 0.9, X: 0.95 },
    mouth: { Y: [0.06, 0.26], shape: box(0.4), fill: "slats", n: 2, lip: "black" },
    sides: { X: 0.84, Y: [0.12, 0.6], shape: box(0.03), fill: "blank", lip: "black" },
    split: { ext: 0.04, glow: true },
    bonnet: { creases: [[[0.1, 0.9], [0.95, 0.86]]] },
  },
  apex: {
    body: { p: 1.0 },
    sweep: 0.3, rake: 0.34, bulge: 0.01, canards: true,
    head: { t: [0.88, 0.978], u: [0.6, 0.8], shape: RECT, drl: [{ pts: [[0.05, 0.75], [0.95, 0.6]] }], proj: row(0.35, [0.25, 0.5, 0.75], 0.018) },
    mouth: { Y: [0.08, 0.66], shape: trap(0.34, 0.4), fill: "mesh", lip: "carbon" },
    sides: { X: 0.72, Y: [0.06, 0.6], shape: box(0.14), fill: "mesh", lip: "carbon", blades: 2 },
    split: { ext: 0.18, fences: true, keel: true, strakes: 3 },
    bonnet: { creases: [[[0.05, 0.82], [0.6, 0.8]]], vents: [{ f: [0.55, 0.8], u: [0.8, 0.92], n: 7, mat: "carbon" }] },
  },
  dune: {
    body: { p: 1.0 },
    sweep: 0.18, rake: 0.2, bulge: 0.03,
    head: { t: [0.89, 0.98], u: [0.6, 0.8], shape: TAPER(0.25), drl: [{ pts: [[0.05, 0.6], [0.5, 0.56], [0.95, 0.46]] }], proj: [{ p: 0.32, q: 0.5, r: 0.024 }, { p: 0.62, q: 0.48, r: 0.024 }] },
    mouth: { Y: [0.18, 0.62], shape: trap(0.3, 0.36), fill: "mesh", lip: "black" },
    sides: { X: 0.76, Y: [0.18, 0.56], shape: box(0.1), fill: "mesh", lip: "black", fog: true },
    split: { ext: 0.06, mat: "chrome" },
    bonnet: { creases: [[[0.08, 0.86], [0.95, 0.8]]], vents: [{ f: [0.5, 0.75], u: [0.8, 0.9], n: 4, mat: "black" }] },
  },
};
const PLAIN = { sweep: 0.24, rake: 0.26, bulge: 0.02, head: { t: [0.881, 0.98], u: [0.6, 0.82], shape: RECT, drl: [], proj: row(0.4, [0.35, 0.65], 0.025) }, split: { ext: 0.08 }, bonnet: {} };
/** A car's face (FRONTS), or a plain one. */
export const frontOf = (id) => FRONTS[id] ?? PLAIN;

// --- materials --------------------------------------------------------------------------------------------------------
let FM = null;
const fmats = () =>
  (FM ??= {
    house: toy("#23262d", { rough: 0.22, metal: 0.85, rimStrength: 0.02 }),
    recess: toy("#020203", { rough: 0.95, rimStrength: 0 }),
    core: toy("#585d66", { rough: 0.4, metal: 0.8, rimStrength: 0 }),
    gloss: toy("#0b0b0e", { rough: 0.12, metal: 0.4, rimStrength: 0.03 }),
    lens: Object.assign(new THREE.MeshPhysicalMaterial({ color: new THREE.Color("#eef6ff"), transparent: true, opacity: 0.16, roughness: 0.02, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.01, depthWrite: false }), { name: "CarLens" }),
    amber: neon("#ffad33", 2.8, { name: "CarAmber" }),
    hook: toy("#e3122f", { rough: 0.3, rimStrength: 0 }),
    mesh: meshMat(),
  });
// the grilles' mesh: a diamond weave, its holes see-through (the black recess, or an intercooler, shows behind it)
function meshMat() {
  if (typeof document === "undefined") return toy("#2a2d33", { rough: 0.45, metal: 0.6, rimStrength: 0 }); // (no canvas: tests)
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  g.strokeStyle = "#ffffff";
  g.lineWidth = 12;
  for (const o of [-64, 0, 64]) {
    g.beginPath();
    g.moveTo(o, 0);
    g.lineTo(o + 64, 64);
    g.moveTo(o + 64, 0);
    g.lineTo(o, 64);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return Object.assign(new THREE.MeshStandardMaterial({ color: new THREE.Color("#7a808c"), alphaMap: tex, alphaTest: 0.5, metalness: 0.65, roughness: 0.38, map: null }), { name: "CarMesh" });
}
const UP = new THREE.Vector3(0, 1, 0);

/**
 * K (model.js): { body, paint, m (its materials), S, L, md, fe, half, c1, accent, surf(t, u, sx), zAt(t, x, y),
 * half2(t), wid(t), botH(t) }.
 */
export function buildFront(K) {
  const F = frontOf(K.S.id), fm = fmats(), m = K.m, body = K.body;
  const MAT = { paint: K.paint, carbon: m.carbon, chrome: m.rimSilver, black: fm.gloss, trim: m.trim };
  const add = (g, mat) => {
    const o = new THREE.Mesh(g, mat);
    body.add(o);
    return o;
  };
  const meshGeos = [], lensGeos = [];

  // --- the body's surface: a point and its outward normal (t along, u round, sx the side) -------------------------------
  const surfN = (t, u, sx) => {
    const p = K.surf(t, u, sx), du = u < 0.99 ? 0.01 : -0.01, a = K.surf(t, u + du, sx), b = K.surf(Math.min(1, t + 0.004), u, sx);
    const ux = (a[0] - p[0]) * Math.sign(du), uy = (a[1] - p[1]) * Math.sign(du), uz = (a[2] - p[2]) * Math.sign(du), vx = b[0] - p[0], vy = b[1] - p[1], vz = b[2] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    (nx /= nl), (ny /= nl), (nz /= nl);
    if (nx * sx + ny * (u > 0.75 ? 1 : 0) < 0) (nx = -nx), (ny = -ny), (nz = -nz);
    return { p, n: [nx, ny, nz] };
  };
  const lifted = ({ p, n }, h) => [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h];
  /** A patch on the body: fn(a, b) → [t, u] over a, b in 0–1, lifted off it; both sides (its mirror wound the other way). */
  function patch(fn, mat, lift, na = 10, nb = 4, out = null) {
    for (const sx of [1, -1]) {
      const pos = [], idx = [];
      for (let i = 0; i <= na; i++)
        for (let j = 0; j <= nb; j++) {
          const [t, u] = fn(i / na, j / nb);
          pos.push(...lifted(surfN(t, u, sx), lift));
        }
      for (let i = 0; i < na; i++)
        for (let j = 0; j < nb; j++) {
          const a = i * (nb + 1) + j, b = a + 1, c = a + nb + 1, d = c + 1;
          sx > 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      out ? out.push(g) : add(g, mat);
    }
  }
  const tubeOf = (pts, r, closed = false) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, "centripetal");
    return new THREE.TubeGeometry(curve, Math.max(6, Math.round(pts.length * 1.6)), r, 5, closed);
  };
  const tube = (pts, r, mat, closed = false) => add(tubeOf(pts, r, closed), mat);
  /** A line on the body through [t, u] points (both sides), lifted: an LED, a crease, a louvre. */
  const line = (tus, r, mat, lift, k = 6) => {
    for (const sx of [1, -1]) {
      const pts = [];
      for (let i = 0; i < tus.length - 1; i++)
        for (let s = 0; s < (i === tus.length - 2 ? k + 1 : k); s++) {
          const f = s / k, t = lerp(tus[i][0], tus[i + 1][0], f), u = lerp(tus[i][1], tus[i + 1][1], f);
          pts.push(lifted(surfN(t, Math.min(1, u), sx), lift));
        }
      tube(pts, r, mat);
    }
  };
  /** A lens: a chrome cup and its lit (or dark) face, along the normal n at P. */
  const lamp = (P, n, r, sides = 24, lit = m.head, halo = false) => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...n));
    const put = (g, mat, h) => {
      const o = new THREE.Mesh(g, mat);
      o.quaternion.copy(q);
      o.position.set(P[0] + n[0] * h, P[1] + n[1] * h, P[2] + n[2] * h);
      body.add(o);
    };
    put(new THREE.CylinderGeometry(r * 1.32, r * 1.18, 0.022, sides), m.rimSilver, 0.006);
    put(new THREE.CylinderGeometry(r, r, 0.014, sides), lit, 0.016);
    if (halo) put(new THREE.TorusGeometry(r * 1.42, 0.0055, 6, 28).rotateX(Math.PI / 2), m.drl, 0.02);
  };

  // --- the face: the nose's front, curving back to its corners, raking back to the bonnet, a little round --------------------
  const hp = K.half2(1);
  let iW = 0;
  hp.forEach((p, i) => p[0] > hp[iW][0] && (iW = i));
  const lower = hp.slice(0, iW + 1), upper = hp.slice(iW).reverse(), xmax = hp[iW][0];
  const yOn = (br, x) => {
    for (let i = 1; i < br.length; i++)
      if (x <= br[i][0] || i === br.length - 1) {
        const a = br[i - 1], b = br[i], k = b[0] > a[0] ? clamp01((x - a[0]) / (b[0] - a[0])) : 1;
        return lerp(a[1], b[1], k);
      }
    return br[br.length - 1][1];
  };
  const ybot = (x) => yOn(lower, Math.abs(x)), ytop = (x) => Math.max(ybot(x), yOn(upper, Math.abs(x))); // (never under its bottom: inside out)
  const fz = (x, y, v) => K.zAt(1, x, y) + F.bulge * 4 * v * (1 - v) * (1 - (Math.abs(x) / xmax) ** 4);
  const facePt = (X, Y) => {
    const x = X * xmax, v = clamp01(Y), y = lerp(ybot(x), ytop(x), v);
    return [x, y, fz(x, y, v)];
  };
  const faceN = (X, Y) => {
    const e = 0.01, a = facePt(X - e, Y), b = facePt(X + e, Y), c = facePt(X, Y - e), d = facePt(X, Y + e);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n) || 1;
    return n.map((v) => v / l);
  };
  const faceAt = (X, Y, lift) => {
    const p = facePt(X, Y), n = faceN(X, Y);
    return [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
  };
  {
    // the face itself (model.js's loft leaves its front open): columns at every one of the section's points, so it meets it
    const xs = [...new Set([...lower, ...upper].map((p) => Math.round(Math.min(p[0], xmax) * 1e5) / 1e5))].sort((a, b) => a - b);
    const cols = [...xs.slice(1).reverse().map((x) => -x), ...xs], R = 10, pos = [], idx = [];
    for (const x of cols)
      for (let j = 0; j <= R; j++) {
        const v = j / R, y = lerp(ybot(x), ytop(x), v);
        pos.push(x, y, fz(x, y, v));
      }
    for (let i = 0; i < cols.length - 1; i++)
      for (let j = 0; j < R; j++) {
        const a = i * (R + 1) + j, b = a + R + 1, c = b + 1, d = a + 1;
        idx.push(a, b, c, a, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, K.paint).name = "face";
  }
  /** A feature on the face: rows from Y0 to Y1, each from its shape's left to right edge round X; mirrored (the left one). */
  function faceGrid({ X = 0, Y, shape }, lift, mat, mirror = false, uv = false, out = null) {
    const nx = 14, ny = 8, pos = [], uvs = [], idx = [];
    for (let j = 0; j <= ny; j++) {
      const v = j / ny, [l, r] = shape(v), Yv = lerp(Y[0], Y[1], v);
      for (let i = 0; i <= nx; i++) {
        let Xi = X + lerp(l, r, i / nx);
        if (mirror) Xi = -Xi;
        const p = faceAt(Xi, Yv, lift);
        pos.push(...p);
        uvs.push(p[0] / 0.075, p[1] / 0.075);
      }
    }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
        mirror ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    out ? out.push(g) : add(g, mat);
  }
  const outline = ({ X = 0, Y, shape }, lift, mirror) => {
    const P = [], k = 12;
    const at = (v, s) => {
      const [l, r] = shape(v), Xi = X + lerp(l, r, s);
      return faceAt(mirror ? -Xi : Xi, lerp(Y[0], Y[1], v), lift);
    };
    for (let i = 0; i < k; i++) P.push(at(0, i / k));
    for (let i = 0; i < k; i++) P.push(at(i / k, 1));
    for (let i = 0; i < k; i++) P.push(at(1, 1 - i / k));
    for (let i = 0; i < k; i++) P.push(at(1 - i / k, 0));
    return P;
  };
  /** An intake: its dark recess, what fills it, its raised surround. */
  function intake(f, mirror = false) {
    faceGrid(f, 0.003, fm.recess, mirror);
    const [Y0, Y1] = f.Y, X = (Xi) => (mirror ? -Xi : Xi);
    if (f.fill === "core") {
      // an intercooler behind the mesh: its core, its fins
      faceGrid({ ...f, shape: (v) => f.shape(v).map((e) => e * 0.94), Y: [lerp(Y0, Y1, 0.12), lerp(Y0, Y1, 0.9)] }, 0.006, fm.core, mirror);
      for (let k = 1; k < 9; k++) {
        const v = lerp(0.14, 0.88, k / 9), [l, r] = f.shape(v), pts = [];
        for (let s = 0; s <= 6; s++) pts.push(faceAt(X((f.X ?? 0) + lerp(l, r, s / 6) * 0.9), lerp(Y0, Y1, v), 0.009));
        tube(pts, 0.0025, m.trim);
      }
    }
    if (f.fill === "mesh" || f.fill === "core") faceGrid(f, f.fill === "core" ? 0.014 : 0.008, fm.mesh, mirror, true, fm.mesh.alphaMap ? meshGeos : null);
    if (f.fill === "slats" || f.fill === "bars") {
      const n = f.n ?? 3, mat = MAT[f.slat ?? (f.fill === "bars" ? "paint" : "black")];
      for (let k = 1; k <= n; k++) {
        if (f.fill === "slats") {
          const v = k / (n + 1), [l, r] = f.shape(v), Yv = lerp(Y0, Y1, v), pts = [];
          for (let s = 0; s <= 8; s++) pts.push(faceAt(X((f.X ?? 0) + lerp(l, r, s / 8)), Yv, 0.012));
          tube(pts, 0.008, mat);
        } else {
          const s = k / (n + 1), pts = [];
          for (let j = 0; j <= 4; j++) {
            const v = j / 4, [l, r] = f.shape(v);
            pts.push(faceAt(X((f.X ?? 0) + lerp(l, r, s)), lerp(Y0, Y1, v), 0.012));
          }
          tube(pts, 0.009, mat);
        }
      }
      if (f.fill === "slats") faceGrid(f, 0.008, fm.mesh, mirror, true, fm.mesh.alphaMap ? meshGeos : null);
    }
    // vertical blades across a corner intake, in the paint; a fin across it
    for (let k = 1; k <= (f.blades ?? 0); k++) {
      const s = k / ((f.blades ?? 0) + 1), pts = [];
      for (let j = 0; j <= 4; j++) {
        const v = j / 4, [l, r] = f.shape(v);
        pts.push(faceAt(X((f.X ?? 0) + lerp(l, r, s)), lerp(Y0, Y1, v), 0.014));
      }
      tube(pts, 0.011, K.paint);
    }
    if (f.fin) {
      const [l, r] = f.shape(0.5), pts = [];
      for (let s = 0; s <= 6; s++) pts.push(faceAt(X((f.X ?? 0) + lerp(l, r, s / 6)), lerp(Y0, Y1, 0.5), 0.016));
      tube(pts, 0.012, K.paint);
    }
    tube(outline(f, 0.011, mirror), f.lip === "paint" ? 0.016 : 0.012, MAT[f.lip] ?? fm.gloss, true);
    if (f.fog) {
      const P = facePt(X(f.X ?? 0), lerp(Y0, Y1, 0.5)), n = faceN(X(f.X ?? 0), lerp(Y0, Y1, 0.5));
      lamp(P.map((v, i) => v + n[i] * 0.012), n, 0.034, 24, m.lamp, true);
    }
  }
  if (F.mouth) intake(F.mouth);
  if (F.sides) for (const mir of [false, true]) intake(F.sides, mir);
  if (F.strip) {
    // a light right across the face
    const pts = [];
    for (let i = 0; i <= 24; i++) pts.push(faceAt(lerp(-F.strip.X, F.strip.X, i / 24), F.strip.Y, 0.012));
    tube(pts, 0.009, m.drl);
  }
  if (F.ind)
    // the indicators: an amber line along the face's top each side
    for (const sx of [1, -1]) {
      const pts = [];
      for (let i = 0; i <= 8; i++) pts.push(faceAt(sx * lerp(F.ind.X[0], F.ind.X[1], i / 8), F.ind.Y, 0.01));
      tube(pts, 0.008, fm.amber);
    }
  if (F.hook) {
    // a tow hook off-centre, in red
    const P = faceAt(-0.62, 0.22, 0.02), n = faceN(-0.62, 0.22), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n));
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.011, 6, 14), fm.hook);
    h.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    h.position.set(P[0] + n[0] * 0.03, P[1], P[2] + n[2] * 0.03);
    body.add(h);
  }

  // --- the headlights: a gloss housing, chrome-cupped lenses, the car's LED signature, a clear lens over it ------------------
  const H = F.head && { ...F.head, t: [F.head.t[0] - 0.008, F.head.t[1]], u: [F.head.u[0] - 0.018, Math.min(0.83, F.head.u[1] + 0.02)] }; // (a little larger than drawn)
  if (H) {
    const tu = (p, q) => [lerp(H.t[1], H.t[0], q), lerp(H.u[0], H.u[1], p)];
    const shape = H.shape ?? RECT;
    const inHouse = (a, b) => {
      const [q0, q1] = shape(a);
      return tu(a, lerp(q0, q1, b));
    };
    patch(inHouse, fm.house, 0.004, 14, 6);
    patch(inHouse, null, 0.034, 14, 6, lensGeos);
    // its chrome bezel, round the housing's edge
    const rim = [];
    for (let i = 0; i <= 10; i++) rim.push([i / 10, 0]);
    for (let i = 1; i <= 10; i++) rim.push([1, i / 10]);
    for (let i = 9; i >= 0; i--) rim.push([i / 10, 1]);
    for (let i = 9; i > 0; i--) rim.push([0, i / 10]);
    for (const sx of [1, -1]) tube(rim.map(([a, b]) => lifted(surfN(...inHouse(a, b), sx), 0.008)), 0.0065, m.rimSilver, true);
    for (const d of H.drl ?? [])
      line(d.pts.map(([p, q]) => tu(p, q)), d.r ?? 0.0105, d.c === "a" ? fm.amber : m.drl, 0.018, 5);
    for (const L of H.proj ?? [])
      for (const sx of [1, -1]) {
        const s = surfN(...tu(L.p, L.q), sx);
        lamp(lifted(s, 0.002), s.n, L.r * 1.15, L.sides ?? 20, m.head, L.halo);
      }
    // the indicator: a short amber line along the housing's foot
    line([tu(0.08, 0.06), tu(0.32, 0.05)], 0.006, fm.amber, 0.014, 3);
  }
  if (F.popup)
    // pop-up lamps, up: a pod each side of the bonnet's front, its face with two lenses in a black bezel
    for (const sx of [-1, 1]) {
      const [xp, yp, zp] = K.surf(0.925, 0.84, sx), w = 0.42, h = 0.14;
      // (a lid that lifts at its front: high at the lenses, running back down into the bonnet, its edges rounded)
      const lid = new THREE.Shape([[-0.3, -0.075], [0.115, -0.075], [0.122, 0.05], [0.1, 0.064], [0.02, 0.06], [-0.3, -0.045]].map(([a, b]) => new THREE.Vector2(a, b)));
      const pod = new THREE.Mesh(new THREE.ExtrudeGeometry(lid, { depth: w - 0.036, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.012, bevelSegments: 4 }).translate(0, 0, -(w - 0.036) / 2).rotateY(-Math.PI / 2), K.paint);
      pod.position.set(xp, yp + 0.06, zp - 0.02);
      pod.rotation.x = -0.1;
      const bez = new THREE.Mesh(new THREE.BoxGeometry(w - 0.045, h - 0.045, 0.01), fm.house);
      bez.position.set(xp, yp + 0.058, zp + 0.112);
      bez.rotation.x = -0.1;
      body.add(pod, bez);
      for (const dx of [-0.095, 0.095]) lamp([xp + dx, yp + 0.065, zp + 0.112], [0, Math.sin(0.1), Math.cos(0.1)], 0.046, 24, m.head, dx * sx > 0);
      tube([[xp - w / 2 + 0.045, yp + 0.012, zp + 0.121], [xp + w / 2 - 0.045, yp + 0.012, zp + 0.121]], 0.005, m.drl);
    }

  // --- the splitter: a blade shaped to the nose, out past its face; fences, a keel, strakes, a lit edge ---------------------
  if (F.split) {
    const P = F.split, y0 = ybot(0) - 0.035, front = [], side = [];
    for (let i = 0; i <= 20; i++) {
      const X = lerp(-1, 1, i / 20), x = X * xmax * 1.03;
      front.push([x, K.zAt(1, x, ybot(0)) + P.ext * (1 - 0.35 * X * X)]);
    }
    for (let i = 0; i <= 6; i++) {
      const t = lerp(1, 0.9, i / 6), x = K.wid(t) * 0.9 + 0.02;
      side.push([x, K.zAt(t, x, K.botH(t))]);
    }
    // (its front edge left to right, back down the right side, across, up the left side)
    const shp = new THREE.Shape();
    [...front, ...side, ...side.slice().reverse().map(([x, z]) => [-x, z])].forEach(([x, z], i) => (i ? shp.lineTo(x, -z) : shp.moveTo(x, -z)));
    const g = new THREE.ExtrudeGeometry(shp, { depth: 0.024, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y0, 0);
    add(g, MAT[P.mat ?? "carbon"]);
    if (P.glow) tube(front.map(([x, z]) => [x * 0.99, y0 + 0.012, z + 0.004]), 0.007, neon(K.accent, 3.2, { name: "CarSplitGlow" }));
    const zC = front[20][1];
    if (P.fences)
      for (const sx of [-1, 1]) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.1, 0.26), m.carbon);
        f.position.set(sx * xmax * 1.0, y0 + 0.06, zC - 0.1);
        f.rotation.y = -sx * 0.32;
        body.add(f);
      }
    if (P.keel) {
      const k = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.08, 0.34), m.carbon);
      k.position.set(0, y0 + 0.05, front[10][1] - 0.2);
      body.add(k);
    }
    for (let k = 0; k < (P.strakes ?? 0); k++)
      for (const sx of [-1, 1]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.045, 0.16), m.carbon), X = 0.42 + k * 0.12, i = Math.round(((sx * X + 1) / 2) * 20);
        s.position.set(sx * X * xmax, y0 + 0.045, front[i][1] - 0.1);
        body.add(s);
      }
  }
  if (F.canards || K.md.canards)
    // dive planes off the face's corners, two a side: their span out along the face, their chord with the air, the outer
    // end raised a little
    for (const sx of [-1, 1])
      for (const Y of [0.3, 0.62]) {
        const X = sx * 0.95, P = facePt(X, Y), a = facePt(X - sx * 0.02, Y), out = new THREE.Vector3(P[0] - a[0], 0, P[2] - a[2]).normalize();
        const fwd = new THREE.Vector3(-out.z * sx, 0, out.x * sx); // (the horizontal normal, forward)
        if (fwd.z < 0) fwd.negate();
        const y = new THREE.Vector3().crossVectors(fwd, out), span = Y < 0.5 ? 0.17 : 0.13; // (x out, z forward: right-handed)
        const cn = new THREE.Mesh(new THREE.BoxGeometry(span, 0.012, 0.13), m.carbon);
        cn.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(out, y, fwd));
        cn.rotateZ(sx * 0.16); // (y is down on the left: either way the outer end rises)
        cn.position.set(P[0] + out.x * span * 0.45, P[1], P[2] + out.z * span * 0.45 - 0.02);
        body.add(cn);
      }

  // --- the bonnet: its creases, its vents and their louvres, a duct out over the nose -----------------------------------
  const B = F.bonnet ?? {}, tb = (f) => lerp(K.c1 + 0.01, 0.985, f);
  for (const c of B.creases ?? []) line(c.map(([f, u]) => [tb(f), u]), 0.0055, K.paint, 0.0015, 6);
  for (const v of B.vents ?? []) {
    const t0 = tb(v.f[0]), t1 = tb(v.f[1]);
    patch((a, b) => [lerp(t0, t1, a), lerp(v.u[0], v.u[1], b)], fm.recess, 0.003, 6, 3);
    for (let k = 0; k < v.n; k++) {
      const t = lerp(t0, t1, (k + 0.5) / v.n);
      line([[t, v.u[0] + 0.006], [t, v.u[1] - 0.006]], 0.0068, MAT[v.mat] ?? K.paint, 0.008, 3);
    }
    line([[t0, v.u[0]], [t1, v.u[0]], [t1, v.u[1]], [t0, v.u[1]], [t0, v.u[0]]], 0.006, fm.gloss, 0.006, 4);
  }
  if (B.duct) {
    // a vent across the nose's middle (the air through the nose comes out over it)
    const t0 = tb(B.duct.f[0]), t1 = tb(B.duct.f[1]);
    patch((a, b) => [lerp(t0, t1, a), lerp(B.duct.u0, 1, b)], fm.recess, 0.003, 6, 3);
    for (let k = 0; k < B.duct.n; k++) {
      const t = lerp(t0, t1, (k + 0.5) / B.duct.n);
      line([[t, B.duct.u0 + 0.006], [t, 1]], 0.0068, MAT[B.duct.mat] ?? K.paint, 0.008, 3);
    }
    line([[t0, 1], [t0, B.duct.u0], [t1, B.duct.u0], [t1, 1]], 0.006, fm.gloss, 0.006, 4);
  }

  // the see-through ones, one mesh each (bake leaves mapped and transparent materials be)
  if (meshGeos.length) body.add(Object.assign(new THREE.Mesh(mergeGeometries(meshGeos, false), fm.mesh), { name: "grilleMesh" }));
  if (lensGeos.length) body.add(Object.assign(new THREE.Mesh(mergeGeometries(lensGeos, false), fm.lens), { name: "headLens", renderOrder: 1 }));
}
