// The waves of Send Surfing (UNIVERSE.md §4 "Send Surfing"): pure maths (no three.js, no DOM), shared by the page (the
// water's vertex shader reads the same table), the server's NPC surfers (game/meta/surfing.mjs) and the tests.
//
// A wave here is a real shape, not a height over the sea: its cross-section is a curve that stands up, throws its lip
// out over a hollow tube, lands and rolls on as whitewater, so there's an inside to ride. A cross-section is a row of 14
// points (KEYS) in wave heights: from the flat behind it, over the crest, round the lip and its underside, down the wall
// to the trough and the flat in front. `v` walks along it (0 far behind … 4 the crest … 6 the lip's tip … 9 the middle
// of the wall … 11 the trough … 13 far in front). The rows go from a low swell (stage 0) through a steep green face (1–2),
// the lip throwing (3) and the open tube (4), to the tube shutting (5) and whitewater (6).
//
// Along the shore the wave breaks at one point that runs along it (the peel): `q` = metres BEHIND that point. Ahead of it
// (q < 0) the wall is green and leans back the further off it is; at it the lip throws; just behind it is the tube; behind
// that, whitewater. Everything is a function of the heat's seed and the clock, so every page and the server see one wave.
//
// The frame: X along the shore the way it breaks, z toward the beach, y up; a break that runs the other way is the same
// wave mirrored when it's drawn (spots.js `dir`). z is measured from the wave's own crest, which comes in at `c` m/s.
import { pin as clamp, smooth, mulberry } from "../helpers.js";

export const NP = 14; // points across a section
export const V = { back: 0, crest: 4, lip: 5, tip: 6, roof: 7, high: 8, wall: 9, low: 10, trough: 11, front: 12, end: 13 };
/** The sections, stage 0 to 6: [z, y] in wave heights. */
export const KEYS = [
  // 0: a swell
  [[-9, 0], [-5.4, 0.1], [-2.9, 0.46], [-1.2, 0.86], [0, 1], [0.35, 0.985], [0.7, 0.93], [1.1, 0.83], [1.55, 0.69], [2.15, 0.48], [2.95, 0.25], [3.95, 0.08], [5.6, 0], [9, 0]],
  // 1: standing up: a clean green face
  [[-9, 0], [-5, 0.13], [-2.5, 0.5], [-0.95, 0.88], [0, 1], [0.17, 0.985], [0.33, 0.94], [0.5, 0.86], [0.7, 0.73], [0.99, 0.5], [1.42, 0.24], [2.05, 0.05], [3.4, -0.03], [9, 0]],
  // 2: near vertical at the top, the lip feathering
  [[-9, 0], [-4.8, 0.14], [-2.3, 0.52], [-0.82, 0.9], [0, 1.02], [0.16, 1.02], [0.26, 0.98], [0.3, 0.9], [0.36, 0.76], [0.52, 0.5], [0.88, 0.21], [1.55, 0.0], [3.1, -0.06], [9, 0]],
  // 3: the lip throws
  [[-9, 0], [-4.7, 0.14], [-2.2, 0.52], [-0.72, 0.9], [0.08, 1.03], [0.52, 1.05], [0.88, 0.9], [0.5, 0.93], [0.13, 0.79], [0.11, 0.48], [0.46, 0.14], [1.25, -0.04], [2.9, -0.07], [9, 0]],
  // 4: the open tube, the curtain falling in front of it
  [[-9, 0], [-4.6, 0.14], [-2.1, 0.52], [-0.62, 0.9], [0.24, 1.04], [1.02, 0.96], [1.58, 0.3], [0.98, 0.85], [0.24, 0.82], [0.0, 0.47], [0.34, 0.1], [1.05, -0.05], [2.8, -0.06], [9, 0]],
  // 5: it shuts: the lip lands, the tube squeezes
  [[-9, 0], [-4.6, 0.12], [-2.1, 0.44], [-0.6, 0.76], [0.3, 0.88], [1.05, 0.8], [1.72, 0.02], [1.16, 0.56], [0.62, 0.56], [0.46, 0.34], [0.66, 0.1], [1.2, -0.02], [2.8, -0.04], [9, 0]],
  // 6: whitewater: a rolling pile
  [[-9, 0], [-4.8, 0.08], [-2.2, 0.27], [-0.6, 0.45], [0.2, 0.55], [0.72, 0.58], [1.12, 0.54], [1.4, 0.45], [1.6, 0.34], [1.76, 0.2], [1.9, 0.08], [2.2, 0], [3.3, 0], [9, 0]],
];
export const STAGES = KEYS.length - 1;

// --- the table: the sections, smoothed, at SV points across and SS stages (the vertex shader reads this very table) -----
export const SV = 131; // points across: 10 to each of the 13 spans, and the end
export const SS = 97; // stages: 16 to each of the 6, and the end
const PER_V = (SV - 1) / (NP - 1), PER_S = (SS - 1) / STAGES;
const spline = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
let table = null;
/** The table: Float32Array [z, y, arc (m along the section from its far front, in heights), shade (0 open … 1 deep in the tube)] × SV × SS. */
export function waveTable() {
  if (table) return table;
  const T = new Float32Array(SV * SS * 4), row = [], zs = new Float32Array(SV), ys = new Float32Array(SV);
  for (let s = 0; s < SS; s++) {
    const st = s / PER_S, i = Math.min(STAGES - 1, Math.floor(st)), f = st - i;
    // (between two keyed sections: eased, so a wall doesn't jerk as it passes one)
    const A = KEYS[i], B = KEYS[i + 1];
    for (let p = 0; p < NP; p++) row[p] = [A[p][0] + (B[p][0] - A[p][0]) * f, A[p][1] + (B[p][1] - A[p][1]) * f];
    for (let v = 0; v < SV; v++) {
      const x = v / PER_V, k = Math.min(NP - 2, Math.floor(x)), t = x - k;
      const a = row[Math.max(0, k - 1)], b = row[k], c = row[k + 1], d = row[Math.min(NP - 1, k + 2)];
      zs[v] = spline(a[0], b[0], c[0], d[0], t);
      ys[v] = spline(a[1], b[1], c[1], d[1], t);
    }
    let arc = 0;
    for (let v = SV - 1; v >= 0; v--) {
      if (v < SV - 1) arc += Math.hypot(zs[v] - zs[v + 1], ys[v] - ys[v + 1]);
      const o = (s * SV + v) * 4, x = v / PER_V;
      const hollow = smooth(2.5, 3.8, st) * (1 - smooth(5.2, 6, st));
      T.set([zs[v], ys[v], arc, hollow * smooth(6.1, 7, x) * (1 - smooth(10.2, 11.6, x))], o);
    }
  }
  return (table = T);
}
/** The section at stage st, place v: out { z, y, arc, shade } in wave heights. */
export function section(st, v, out = {}) {
  const T = waveTable();
  const a = clamp(st, 0, STAGES) * PER_S, b = clamp(v, 0, NP - 1) * PER_V;
  const i = Math.min(SS - 2, Math.floor(a)), j = Math.min(SV - 2, Math.floor(b)), f = a - i, g = b - j;
  const o = (i * SV + j) * 4, p = o + SV * 4, w00 = (1 - f) * (1 - g), w01 = (1 - f) * g, w10 = f * (1 - g), w11 = f * g;
  out.z = T[o] * w00 + T[o + 4] * w01 + T[p] * w10 + T[p + 4] * w11;
  out.y = T[o + 1] * w00 + T[o + 5] * w01 + T[p + 1] * w10 + T[p + 5] * w11;
  out.arc = T[o + 2] * w00 + T[o + 6] * w01 + T[p + 2] * w10 + T[p + 6] * w11;
  out.shade = T[o + 3] * w00 + T[o + 7] * w01 + T[p + 3] * w10 + T[p + 7] * w11;
  return out;
}

// --- a break's waves -----------------------------------------------------------------------------------------------------
/** How far apart in time the waves of a heat are (s), and how long each runs. */
export const TRAIN = { gap: 12, stand: 3, fade: 5 };
/**
 * The waves of a heat at `spot` (spots.js: its `wave` numbers), from its seed. wave(j) → { j, at (s into the heat its peak
 * stands up), H (m), life (s it breaks for), peel (its speed along the shore, by age), … }: the same on every page.
 */
export function createTrain(spot, seed = 1) {
  const W = spot.wave, cache = new Map();
  const wave = (j) => {
    if (cache.has(j)) return cache.get(j);
    const r = mulberry((Math.imul(j + 1, 374761393) ^ Math.imul(seed | 0, 668265263) ^ 0x5eadbeef) >>> 0);
    // sets of three, the middle one the biggest; now and then a bomb
    const k = ((j % 3) + 3) % 3, bomb = r() < 0.14;
    const H = W.H * (bomb ? 1.22 : [0.86, 1.06, 0.95][k]) * (0.95 + 0.1 * r());
    const w = { j, at: j * TRAIN.gap, H, bomb, life: W.life * (0.92 + 0.16 * r()), c: W.c, peel: W.peel * (0.95 + 0.1 * r()), tube: W.tube * (0.8 + 0.45 * r()), a: [], len: Math.pow(H / 2.4, 0.55) };
    // sections: the peel runs faster and slower along the reef
    for (const [amp, per] of [[W.sections, 9], [W.sections * 0.55, 4.7]]) w.a.push([amp * (0.6 + 0.7 * r()), (2 * Math.PI) / (per * (0.85 + 0.4 * r())), r() * 6.283]);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    cache.set(j, w);
    return w;
  };
  return { spot, seed, wave, /** The waves on at t: from the oldest. */ on(t) {
    const out = [];
    for (let j = Math.max(0, Math.floor((t - W.life * 1.2 - TRAIN.fade - 6) / TRAIN.gap)); j * TRAIN.gap <= t + 14; j++) {
      const w = wave(j), a = t - w.at;
      if (a > -14 && a < w.life + TRAIN.fade + 6) out.push(w);
    }
    return out;
  } };
}
/** Where the wave breaks (X, m along the shore) at age a (s since it stood up): never backwards. */
export function breakAt(w, a) {
  let x = w.peel * a;
  for (const [amp, om, ph] of w.a) x += (amp / om) * (Math.sin(om * a + ph) - Math.sin(ph));
  return x;
}
/** How fast that point runs then (m/s). */
export function peelAt(w, a) {
  let v = w.peel;
  for (const [amp, om, ph] of w.a) v += amp * Math.cos(om * a + ph);
  return v;
}
/** The stage of the wave q metres behind its breaking point, at age a. */
export function stageAt(w, q, a) {
  const L = w.len, W = w.tube * L; // (the tube's length along the shore)
  let st;
  if (q < 0) st = 0.25 + 1.75 * Math.pow(1 - clamp(-q / (62 * L), 0, 1), 1.7);
  else if (q < 5 * L) st = 2 + 1.7 * smooth(0, 5 * L, q);
  else if (q < 5 * L + W) st = 3.7 + 0.5 * ((q - 5 * L) / Math.max(0.1, W));
  else st = 4.2 + 1.8 * clamp((q - 5 * L - W) / (6 * L), 0, 1);
  // standing up as it comes in, and lying down again when it has run its course
  const up = smooth(-9, 0, a);
  return st < 2 ? st * up : 2 * up + (st - 2) * smooth(-0.5, TRAIN.stand, a);
}
/** The metres behind the breaking point where the tube shuts. */
export const tubeEnd = (w) => (5 + w.tube) * w.len;
/** The wave's height (m) q metres behind its breaking point, at age a. */
export function heightAt(w, q, a) {
  const L = w.len, end = tubeEnd(w) + 6 * L;
  const shoulder = 0.34 + 0.66 * smooth(-78 * L, -12 * L, q);
  const foam = q > end ? 0.35 + 0.65 * Math.exp(-(q - end) / (48 * L)) : 1;
  const ends = smooth(-190 * L, -120 * L, q) * (1 - smooth(end + 90 * L, end + 170 * L, q));
  const inn = 0.25 + 0.75 * smooth(-14, -1, a), out = 1 - smooth(w.life, w.life + TRAIN.fade + 5, a);
  return w.H * shoulder * foam * ends * inn * out;
}
/** The crest's own line: the whitewater runs a little ahead of the wall, the shoulder hangs back (m toward the beach). */
export const bendAt = (w, q) => {
  const L = w.len;
  return q > 0 ? 1.6 * L * smooth(0, 60 * L, q) : -5 * L * smooth(0, 120 * L, -q);
};
/** Where wave w's crest is (m toward the beach from where it stood up) at age a. */
export const crestZ = (w, a) => w.c * a;

const S1 = {};
/**
 * The water's surface on wave w at age a, X along the shore, place v across it: out { z (m from the crest line), y, q, H,
 * st, arc, shade }.
 */
export function surfaceAt(w, a, X, v, out = {}) {
  const q = breakAt(w, a) - X, H = heightAt(w, q, a), st = stageAt(w, q, a);
  section(st, v, S1);
  out.z = S1.z * H + bendAt(w, q);
  out.y = S1.y * H;
  out.arc = S1.arc * H;
  out.shade = S1.shade;
  out.q = q;
  out.H = H;
  out.st = st;
  return out;
}
/** The v on the face (crest to front) that lies z metres in front of the crest line, the highest there is there. */
export function faceV(w, a, X, z) {
  const q = breakAt(w, a) - X, H = Math.max(0.05, heightAt(w, q, a)), st = stageAt(w, q, a), zz = (z - bendAt(w, q)) / H;
  let best = V.end, by = -9;
  let was = section(st, V.crest, S1).z, wy = S1.y;
  if (zz <= was) return zz > was - 0.6 ? V.crest : -1;
  for (let v = V.crest + 0.1; v <= V.end + 1e-6; v += 0.1) {
    section(st, v, S1);
    if ((was - zz) * (S1.z - zz) <= 0 && Math.abs(S1.z - was) > 1e-6) {
      const f = (zz - was) / (S1.z - was), y = wy + (S1.y - wy) * f;
      if (y > by) (by = y), (best = v - 0.1 + 0.1 * f);
    }
    was = S1.z;
    wy = S1.y;
  }
  return best;
}

// --- the same sums for the water's vertex shader ----------------------------------------------------------------------------
// uniforms: uTab (the table, SV × SS, RGBA32F, nearest), uW0 (xb, H, tube length m, len), uW1 (age, life, dirSign, _)
export const WAVE_GLSL = /* glsl */ `
  uniform highp sampler2D uTab;
  uniform vec4 uW0;
  uniform vec4 uW1;
  vec4 tabAt(float st, float v) {
    float a = clamp(st, 0.0, ${STAGES.toFixed(1)}) * ${PER_S.toFixed(1)}, b = clamp(v, 0.0, ${(NP - 1).toFixed(1)}) * ${PER_V.toFixed(1)};
    float i = min(${(SS - 2).toFixed(1)}, floor(a)), j = min(${(SV - 2).toFixed(1)}, floor(b)), f = a - i, g = b - j;
    ivec2 p = ivec2(int(j), int(i));
    return mix(mix(texelFetch(uTab, p, 0), texelFetch(uTab, p + ivec2(1, 0), 0), g), mix(texelFetch(uTab, p + ivec2(0, 1), 0), texelFetch(uTab, p + ivec2(1, 1), 0), g), f);
  }
  float sm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float wStage(float q) {
    float L = uW0.w, W = uW0.z * L, st;
    if (q < 0.0) st = 0.25 + 1.75 * pow(1.0 - clamp(-q / (62.0 * L), 0.0, 1.0), 1.7);
    else if (q < 5.0 * L) st = 2.0 + 1.7 * sm(0.0, 5.0 * L, q);
    else if (q < 5.0 * L + W) st = 3.7 + 0.5 * ((q - 5.0 * L) / max(0.1, W));
    else st = 4.2 + 1.8 * clamp((q - 5.0 * L - W) / (6.0 * L), 0.0, 1.0);
    float up = sm(-9.0, 0.0, uW1.x);
    return st < 2.0 ? st * up : 2.0 * up + (st - 2.0) * sm(-0.5, ${TRAIN.stand.toFixed(1)}, uW1.x);
  }
  float wHeight(float q) {
    float L = uW0.w, end = (5.0 + uW0.z) * L + 6.0 * L;
    float shoulder = 0.34 + 0.66 * sm(-78.0 * L, -12.0 * L, q);
    float foam = q > end ? 0.35 + 0.65 * exp(-(q - end) / (48.0 * L)) : 1.0;
    float ends = sm(-190.0 * L, -120.0 * L, q) * (1.0 - sm(end + 90.0 * L, end + 170.0 * L, q));
    float inn = 0.25 + 0.75 * sm(-14.0, -1.0, uW1.x), outt = 1.0 - sm(uW1.y, uW1.y + ${(TRAIN.fade + 5).toFixed(1)}, uW1.x);
    return uW0.y * shoulder * foam * ends * inn * outt;
  }
  float wBend(float q) { float L = uW0.w; return q > 0.0 ? 1.6 * L * sm(0.0, 60.0 * L, q) : -5.0 * L * sm(0.0, 120.0 * L, -q); }
  // (q, v) → z in front of the crest line, y, arc, shade
  vec4 waveAt(float q, float v) {
    float H = wHeight(q);
    vec4 s = tabAt(wStage(q), v);
    return vec4(s.x * H + wBend(q), s.y * H, s.z * H, s.w);
  }`;
