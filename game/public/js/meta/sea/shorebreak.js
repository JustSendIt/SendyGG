// The shore break all round Sendy Beach (terrain.js BEACH): the open sea's waves coming in over the sand's shelf as
// waves do at a beach. Each crest feels the bottom `start` m out, slows as the water shallows (√(g·d)) and grows as it
// does (Green's law), its front steepening, until it's 0.78 × as high as the water is deep: then it breaks and runs in
// as a foaming bore, and at the waterline it runs up the sand as swash, stops and slides back. Its crests come a little
// oblique (sweeping along the shore), every 8–12 s (slower in some stretches than others), in sets and lulls, each
// crest higher in some places along the shore than others: random like a real sea, the same sum here (for swimmers and
// anything afloat: ocean.js surfaceAt) and in the sea's shader (SHORE_GLSL). Pure: no three.js, no DOM.
//
//   breaker(th, s, t, out)  → { h (m over the rest level), foam (0–1) }   th: bearing round the islands' centre (rad,
//                              atan2(z, x)); s: m out from the waterline (− up the sand); t: the sea's clock (s)
import { BEACH } from "../terrain.js";
import { smooth } from "../../helpers.js";

/**
 * start: m out where it starts (it fades in over `fade`); slope: the shelf under it; ratio: H over depth where it breaks;
 * period: s between crests (the two ends, along the shore); size: m high out at `start` (a lull's to a set's); set:
 * crests in a set's cycle; cell: m along the shore over which one crest's height changes; oblique: s per m along (the
 * crests sweep along the shore); runup: × its height out at `start`, how high its swash runs up the sand; sand: m up the
 * sand it's ever looked at.
 */
export const BREAKER = { start: 78, fade: 28, slope: 1 / BEACH.shelfRun, ratio: 0.78, period: [8, 12], size: [0.35, 1.45], set: 7, cell: 150, oblique: 0.04, runup: 0.3, sand: 9, g: 9.81 };
const K = Math.sqrt(BREAKER.g * BREAKER.slope) / 2; // (√s falls at a steady K a second as a crest comes in)
const g2 = (v) => Math.exp(-v * v);
// a hash both sides agree on well enough (the shader's floats: k and the cells stay small)
const hash = (a, b) => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
/** Crest k's height out at `start` where it crosses the shore at m `along` (sets and lulls, varying along the shore). */
function heightOf(k, along) {
  const B = BREAKER, c = along / B.cell, c0 = Math.floor(c), f = c - c0, w = f * f * (3 - 2 * f);
  const r = hash(k, c0) * (1 - w) + hash(k, c0 + 1) * w;
  const grp = 0.5 + 0.5 * Math.sin((Math.PI * 2 * k) / B.set + hash(Math.floor(k / B.set), 7.1) * 6.283);
  return B.size[0] + (B.size[1] - B.size[0]) * grp * (0.45 + 0.55 * r);
}

/** The shore break at bearing th, s m out from the waterline, at t (s): { h, foam } in out. */
export function breaker(th, s, t, out = {}) {
  const B = BREAKER;
  out.h = 0;
  out.foam = 0;
  if (s > B.start || s < -B.sand) return out;
  const along = th * BEACH.r;
  const Ts = B.period[0] + (B.period[1] - B.period[0]) * (0.5 + 0.5 * Math.sin(th * 3 + 1.1) * Math.cos(th * 5 - 0.4));
  // when this crest left `start` to be here now (on the sand: when its bore got to the waterline)
  const tau = s > 0 ? (Math.sqrt(B.start) - Math.sqrt(s)) / K : Math.sqrt(B.start) / K;
  const ph = (t - tau - along * B.oblique) / Ts, k = Math.floor(ph), u = ph - k; // (u: how long since a crest passed, × Ts)
  const H0 = heightOf(k, along), H1 = heightOf(k + 1, along);
  if (s <= 0) {
    // the swash: the last bore runs up the sand (the water's edge rising over the first part of the cycle), then slides
    // back; foam along its leading edge
    const z = B.runup * H0 * Math.max(0, Math.sin((Math.PI * u) / 0.62)) * (u < 0.62 ? 1 : 0);
    const over = z + s / 16; // (m the water stands over the sand here: 1 in 16 up the beach)
    out.h = z;
    out.foam = over > 0 ? 0.42 + 0.5 * smooth(0.1, 0, over) + 0.08 * smooth(0.4, 0.05, u) : 0; // (a thin sheet of foam, whitest at its edge)
    return out;
  }
  const d = s * B.slope, lim = B.ratio * d, env = smooth(B.start, B.start - B.fade, s);
  // shoaling: each crest grows as it comes in (Green's law) until it's 0.78 × the depth; past that it's a bore
  const g0 = H0 * Math.min(2.2, Math.pow(B.start / Math.max(s, 1), 0.25)), g1 = H1 * Math.min(2.2, Math.pow(B.start / Math.max(s, 1), 0.25));
  const broke0 = g0 >= lim, broke1 = g1 >= lim;
  // behind a crest (it's passed: u from 0): the back of an unbroken one, or a bore's foam and its sag
  const back = broke0 ? lim * 0.62 * Math.exp(-u / 0.12) : g0 * g2(u / 0.2);
  // in front of the next (it's coming: 1 − u): its face, steeper the nearer it is to breaking; a bore's front a step
  const steep = Math.min(1, g1 / Math.max(lim, 1e-3));
  const front = broke1 ? lim * 0.62 * g2((1 - u) / 0.03) : g1 * g2((1 - u) / (0.17 - 0.12 * steep * steep));
  out.h = Math.max(back, front) * env;
  const foamBack = broke0 ? Math.exp(-u / 0.3) * (0.55 + 0.45 * smooth(0.25, 0, u)) : 0;
  const foamFront = broke1 ? g2((1 - u) / 0.05) : steep > 0.92 ? g2((1 - u) / 0.03) * (steep - 0.92) * 8 : 0;
  out.foam = Math.min(1, Math.max(foamBack, foamFront)) * env;
  return out;
}

/** The same in GLSL (the open sea's vertex shader, ocean.js): float breakerAt(float th, float s, float t, out float foam). */
export const SHORE_GLSL = /* glsl */ `
  float sbHash(float a, float b) { return fract(sin(a * 12.9898 + b * 78.233) * 43758.5453); }
  float sbSm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float sbHeight(float k, float along) {
    float c = along / ${BREAKER.cell.toFixed(1)}, c0 = floor(c), f = c - c0, w = f * f * (3.0 - 2.0 * f);
    float r = sbHash(k, c0) * (1.0 - w) + sbHash(k, c0 + 1.0) * w;
    float grp = 0.5 + 0.5 * sin(6.2831853 * k / ${BREAKER.set.toFixed(1)} + sbHash(floor(k / ${BREAKER.set.toFixed(1)}), 7.1) * 6.283);
    return ${BREAKER.size[0].toFixed(3)} + ${(BREAKER.size[1] - BREAKER.size[0]).toFixed(3)} * grp * (0.45 + 0.55 * r);
  }
  float breakerAt(float th, float s, float t, out float foam) {
    foam = 0.0;
    if (s > ${BREAKER.start.toFixed(1)} || s < ${(-BREAKER.sand).toFixed(1)}) return 0.0;
    float along = th * ${BEACH.r.toFixed(1)};
    float Ts = ${BREAKER.period[0].toFixed(2)} + ${(BREAKER.period[1] - BREAKER.period[0]).toFixed(2)} * (0.5 + 0.5 * sin(th * 3.0 + 1.1) * cos(th * 5.0 - 0.4));
    float tau = s > 0.0 ? (${Math.sqrt(BREAKER.start).toFixed(5)} - sqrt(s)) / ${K.toFixed(6)} : ${(Math.sqrt(BREAKER.start) / K).toFixed(5)};
    float ph = (t - tau - along * ${BREAKER.oblique.toFixed(4)}) / Ts, k = floor(ph), u = ph - k;
    float H0 = sbHeight(k, along), H1 = sbHeight(k + 1.0, along);
    if (s <= 0.0) {
      float z = u < 0.62 ? ${BREAKER.runup.toFixed(3)} * H0 * max(0.0, sin(3.14159265 * u / 0.62)) : 0.0;
      float over = z + s / 16.0;
      foam = over > 0.0 ? 0.42 + 0.5 * sbSm(0.1, 0.0, over) + 0.08 * sbSm(0.4, 0.05, u) : 0.0;
      return z;
    }
    float lim = ${BREAKER.ratio.toFixed(3)} * s * ${BREAKER.slope.toFixed(6)}, env = sbSm(${BREAKER.start.toFixed(1)}, ${(BREAKER.start - BREAKER.fade).toFixed(1)}, s);
    float gs = min(2.2, pow(${BREAKER.start.toFixed(1)} / max(s, 1.0), 0.25));
    float g0 = H0 * gs, g1 = H1 * gs;
    float back = g0 >= lim ? lim * 0.62 * exp(-u / 0.12) : g0 * exp(-(u / 0.2) * (u / 0.2));
    float steep = min(1.0, g1 / max(lim, 1e-3));
    float fw = g1 >= lim ? 0.03 : 0.17 - 0.12 * steep * steep;
    float front = (g1 >= lim ? lim * 0.62 : g1) * exp(-((1.0 - u) / fw) * ((1.0 - u) / fw));
    float fb = g0 >= lim ? exp(-u / 0.3) * (0.55 + 0.45 * sbSm(0.25, 0.0, u)) : 0.0;
    float ff = g1 >= lim ? exp(-((1.0 - u) / 0.05) * ((1.0 - u) / 0.05)) : (steep > 0.92 ? exp(-((1.0 - u) / 0.03) * ((1.0 - u) / 0.03)) * (steep - 0.92) * 8.0 : 0.0);
    foam = min(1.0, max(fb, ff)) * env;
    return max(back, front) * env;
  }`;
