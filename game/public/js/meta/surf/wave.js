// Breaking surf on the ring of mountains' shores (UNIVERSE.md §4 "Surfing"): pure maths (no three.js, no DOM), shared by
// the surf's water patch (the GLSL below is the same sum), the board's physics (surf/board.js) and the tests.
//
// A break sits on a stretch of shore. Its frame is polar round the world's middle: s = metres out to sea from its
// shoreline (radius R), u = metres along the shore. Under it the bottom shelves out steeply, 1 in 14 (a reef-like
// bottom: big waves plunge there, throwing a hollow barrel), so the depth at s is s/14 and a wave breaks where it's
// about 0.78 × as high as the water is deep. Swells come in sets from the server's
// clock (every screen sees the same wave): `n` waves `tw` s apart every `period` s, each set a little bigger or smaller.
// A wave travels in at the shallow-water speed √(g·d) (so it slows as it shoals), grows by Green's law (H ∝ d^-¼), its
// face steepening as it nears the break line; then it pitches (the lip throws out over a hollow barrel for `pitch` m of
// travel) and runs on to the shore as a whitewater bore. Its crest comes in a little oblique (`alpha` m out per m along),
// so the breaking point peels along the shore at c/alpha: both ways from the peak of an A-frame, or one way on a left or
// a right.
//
// Each break round Sendy Beach is one of the TYPES (a beach break's shifting peaks, a point's long peelers, a reef's
// barrels, a slab's heavy ledge, a big-wave peak's giants, longboard rollers): its own bottom (the steeper, the hollower
// and further out it breaks), its own set rhythm and sizes. A typed break's waves come as a real ocean's do: sets of a
// random few (biggest in the middle), now and then a clean-up set or a lull, smaller waves in between, each with its own
// peak along the shore and its own peel; all from the server's clock, so every screen sees the very same waves
// (`wavesOf`). A break with no type keeps the steady sets above.
//
//   const B = makeBreak({ id, theta, R, kind: "aframe" | "left" | "right", size, type?: "beach" | "point" | ... });
//   wavesOf(B, t)                     the waves on the go: [{ tau (s since it set off from S0), H, peak (m along), alpha }]
//   const w = surfAt(B, s, u, t);   { h, foam, phase (0 flat, 1 a face, 2 pitching, 3 whitewater), x, H, p, c }
//   surfHeight(breaks, x, z, t)       the surf's height over the sea's rest level at (x, z) (0 away from every break)
import { pin as clampV, smooth, mulberry as rngOf } from "../../helpers.js";

export const SURF = {
  slope: 1 / 14, // the floor under the surf: depth = s × slope (steep: plunging waves, barrels)
  ratio: 0.78, // a wave breaks where H = 0.78 × the depth
  g: 9.81,
  S0: 150, // m out: where a swell's crest starts its run in (a break's own S0 can be less: the Sky Circuit's piers)
  n: 4, // waves in a set
  tw: 11, // s between them
  period: 75, // s from one set to the next (the lull is what's left)
  pitch: 14, // m of travel the lip throws for (then it's whitewater): the barrel's length along the shore is pitch/alpha
  uHalf: 95, // m along the shore either side of the peak that the wave stands up
  edge: 28, // m over which it lies down at the section's ends
  beachIn: 26, // m inland the sand reaches
  out: 172, // m out the patch (and the surf) reach
};
const g2 = (v) => Math.exp(-v * v);
/** The set's index and how far into it (s), from seconds since the epoch: a big number in, small ones out (shader-safe). */
export function setClock(tSec, period = SURF.period) {
  const k = Math.floor(tSec / period);
  return { k, tau: tSec - k * period };
}
/** A set's size: 0.82–1.18 × the break's own, the same on every screen. */
export function setFactor(k, id = 0) {
  let h = (k * 374761393 + id * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return 0.82 + ((h >>> 0) / 4294967296) * 0.36;
}
/** The waves of a set, biggest in the middle: their heights as a share of the set's. */
export const SET_SHAPE = [0.78, 1.0, 0.92, 0.72];
/** The most waves a break has on the go at once (the shader's array). */
export const MAX_WAVES = 8;

/**
 * The kinds of break. slope: the bottom (1 in …: steeper breaks hollower, further out, and throws a longer lip, `pitch` m
 * of travel); size: the sets' heights (m, smallest to biggest; a clean-up set goes past it); n: waves in a set; tw: s
 * between them; cycle: s from one set's start to the next's (the lull is what's left); between: the chance of a smaller
 * wave (`small` × its smallest sets') in the lull, every `tw` or so; alpha: m further out per m along (the peel: smaller is faster,
 * and each wave has its own); shift: m along the shore a wave's peak may move from the last; uHalf: m either side of
 * the section's middle that stand up, and `edge` m (SURF.edge unless it says) past that over which they lie down; S0: m
 * out the swell starts its run in.
 */
export const TYPES = {
  beach: { name: "Beach break", blurb: "shifting A-frame peaks over sandbars, lefts and rights", slope: 1 / 24, size: [1.4, 3], n: [3, 6], tw: [8, 12], cycle: 95, between: 0.6, small: [0.35, 0.6], pitch: 9, alpha: [0.7, 1.3], shift: 38, uHalf: 90, S0: 140 },
  point: { name: "Point break", blurb: "long, even walls peeling down the point for a long ride", slope: 1 / 18, size: [2, 4.4], n: [4, 7], tw: [12, 16], cycle: 150, between: 0.45, small: [0.4, 0.6], pitch: 12, alpha: [1.05, 1.3], shift: 8, uHalf: 128, S0: 170 },
  reef: { name: "Reef pass", blurb: "hollow barrels over a coral reef", slope: 1 / 11, size: [2.8, 5.6], n: [3, 6], tw: [12, 15], cycle: 140, between: 0.4, small: [0.35, 0.55], pitch: 20, alpha: [0.72, 0.9], shift: 12, uHalf: 100, S0: 150 },
  slab: { name: "Slab", blurb: "thick, heaving lips over a shallow ledge: the heaviest barrels", slope: 1 / 6, size: [3.4, 7], n: [2, 4], tw: [14, 18], cycle: 170, between: 0.3, small: [0.3, 0.5], pitch: 26, alpha: [0.45, 0.6], shift: 6, uHalf: 70, S0: 150 },
  giant: { name: "Big-wave peak", blurb: "the giants: mountains of water out on the outer reef", slope: 1 / 7, size: [9, 15], n: [3, 5], tw: [16, 20], cycle: 220, between: 0.35, small: [0.3, 0.45], pitch: 30, alpha: [0.85, 1.1], shift: 22, uHalf: 100, edge: 56, S0: 205 },
  rollers: { name: "Longboard rollers", blurb: "gentle crumbling rollers for long, easy glides", slope: 1 / 30, size: [0.8, 1.5], n: [4, 7], tw: [9, 12], cycle: 85, between: 0.65, small: [0.45, 0.7], pitch: 4, alpha: [1.6, 2.2], shift: 30, uHalf: 110, S0: 100 },
};
/** The widest section any break has (m either side of its middle, its edge included): the surf patch covers this. */
export const SECTION = Math.max(SURF.uHalf + SURF.edge, ...Object.values(TYPES).map((T) => T.uHalf + (T.edge ?? SURF.edge)));
/** The furthest out any break's surf reaches (m): the surf patch covers this. */
export const REACH = Math.max(SURF.out, ...Object.values(TYPES).map((T) => T.S0 + 18));

/** A break: theta (rad round the world's middle), R (m from the middle to its shoreline), kind, size (m: the biggest wave). */
export function makeBreak({ id = 0, theta, R, kind = "aframe", size = 2.2, cx = 0, cz = 0, name = "", S0 = null, type = null }) {
  const peel = kind === "left" ? -1 : kind === "right" ? 1 : 0;
  const T = type ? TYPES[type] : null;
  if (T) {
    // a typed break: its own bottom, sets and section (size: [smallest, biggest] of its sets, or its type's)
    const sz = Array.isArray(size) ? size : T.size, s0 = Math.max(60, Math.min(T.S0, S0 ?? T.S0));
    return { id, name, theta, R, kind, type, T, size: sz[1], sizes: sz, cx, cz, alpha: (T.alpha[0] + T.alpha[1]) / 2, peel, S0: s0, out: s0 + 18, slope: T.slope, pitch: T.pitch, uHalf: T.uHalf, edge: T.edge ?? SURF.edge, tw: (T.tw[0] + T.tw[1]) / 2 };
  }
  const alpha = 0.9; // m further out per m along: the break peels along the shore at c/alpha, 7–8 m/s (a surfer's pace)
  S0 = Math.max(60, Math.min(SURF.S0, S0 ?? SURF.S0));
  return { id, name, theta, R, kind, size, cx, cz, alpha, peel, S0, out: S0 + 18, slope: SURF.slope, pitch: SURF.pitch, uHalf: SURF.uHalf, edge: SURF.edge, tw: SURF.tw };
}
/** (x, z) → the break's (s, u). */
export function toBreak(B, x, z) {
  const dx = x - B.cx, dz = z - B.cz, r = Math.hypot(dx, dz);
  let a = Math.atan2(dz, dx) - B.theta;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  return { s: B.R - r, u: a * B.R };
}
/** (s, u) → world (x, z). */
export function fromBreak(B, s, u) {
  const a = B.theta + u / B.R, r = B.R - s;
  return { x: B.cx + Math.cos(a) * r, z: B.cz + Math.sin(a) * r };
}
/** The seaward normal at (x, z) (toward the world's middle). */
export function seaward(B, x, z) {
  const dx = B.cx - x, dz = B.cz - z, l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}
// the shallow-water run in: ds/dt = −√(g·slope·s), so √s falls at a steady K/2 a second
const K = Math.sqrt(SURF.g * SURF.slope) / 2;
const kOf = (slope) => Math.sqrt(SURF.g * slope) / 2;
/** Where a crest released τ s ago from S0 m out is (m out), before its obliqueness (over a bottom of `slope`). */
export const crestAt = (tau, S0 = SURF.S0, slope = SURF.slope) => {
  const q = Math.sqrt(S0) - (slope === SURF.slope ? K : kOf(slope)) * tau;
  return q > 0 ? q * q : -q * q; // (past the shoreline it runs up the sand a little, as the swash)
};
/** Where wave j of a set of size f breaks (m out), and how high. */
export function breakLine(B, f, j) {
  const H = B.size * f * SET_SHAPE[j];
  return { H, sb: H / (SURF.ratio * (B.slope ?? SURF.slope)) };
}

// --- a typed break's waves: random like a real ocean's, the same on every screen ---------------------------------------
/**
 * The waves that set off from S0 in cycle c of a typed break: [{ at (s since the epoch), H, peak, alpha }]. A set of a
 * random few, biggest in the middle, each a little off the last's peak; one cycle in twelve or so a clean-up set past
 * the break's biggest, one in eight a lull; smaller waves either side of it.
 */
export function cycleWaves(B, c) {
  const cache = (B.cyc ??= new Map());
  if (cache.has(c)) return cache.get(c);
  const T = B.T, r = rngOf(Math.imul(c | 0, 374761393) ^ Math.imul(B.id + 1, 668265263) ^ 0x5eadbeef);
  const n = T.n[0] + Math.floor(r() * (T.n[1] - T.n[0] + 1)), tw = T.tw[0] + r() * (T.tw[1] - T.tw[0]);
  const roll = r(), f = roll < 0.08 ? 1.08 + r() * 0.12 : roll < 0.2 ? 0.1 + r() * 0.25 : 0.25 + r() * 0.75;
  const [lo, hi] = B.sizes, setH = lo + (hi - lo) * f;
  const start = c * T.cycle + r() * Math.max(0, T.cycle - n * tw - tw);
  const out = [];
  let at = start, peak = (r() - 0.5) * 2 * T.shift, last = start;
  for (let j = 0; j < n; j++) {
    peak = clampV(peak + (r() - 0.5) * T.shift, -T.shift, T.shift);
    out.push({ at, H: setH * (0.72 + 0.28 * Math.sin((Math.PI * (j + 0.5)) / n)) * (0.92 + 0.16 * r()), peak, alpha: T.alpha[0] + r() * (T.alpha[1] - T.alpha[0]) });
    last = at;
    at += tw * (0.85 + 0.3 * r());
  }
  for (let b = c * T.cycle + tw * 0.5; b < (c + 1) * T.cycle; b += tw * (0.85 + 0.3 * r())) {
    const keep = r() < T.between, H = lo * (T.small[0] + r() * (T.small[1] - T.small[0])), pk = (r() - 0.5) * 2 * T.shift, al = T.alpha[0] + r() * (T.alpha[1] - T.alpha[0]);
    if (keep && (b < start - tw * 0.8 || b > last + tw * 0.8)) out.push({ at: b, H, peak: pk, alpha: al });
  }
  if (cache.size > 6) cache.delete(cache.keys().next().value);
  cache.set(c, out);
  return out;
}
/** How long a break's wave is on the go (s): from S0 until its crest's furthest end has run up the sand. */
export function waveLife(B) {
  const K2 = kOf(B.slope ?? SURF.slope), span = B.peel === 0 ? (B.uHalf ?? SURF.uHalf) : 2 * (B.uHalf ?? SURF.uHalf);
  return (Math.sqrt(B.S0) + Math.sqrt(span * (B.T ? B.T.alpha[1] : B.alpha) + SURF.beachIn)) / K2;
}
/**
 * The waves on the go at a break at t (s since the epoch; or, at a break with no type, a set's { k, tau }): newest first,
 * MAX_WAVES at most: [{ tau (s since it set off from S0), H, peak (m along the shore its peak is), alpha (its peel) }].
 */
export function wavesOf(B, t) {
  if (!B.T) {
    const ck = typeof t === "number" ? setClock(t) : t, f = setFactor(ck.k, B.id), out = [];
    for (let j = 0; j < SURF.n; j++) if (ck.tau - j * SURF.tw >= 0) out.push({ tau: ck.tau - j * SURF.tw, H: B.size * f * SET_SHAPE[j], peak: 0, alpha: B.alpha });
    return out;
  }
  if (B.wl && B.wl.t === t) return B.wl.list;
  const life = (B.life ??= waveLife(B)), P = B.T.cycle, c = Math.floor(t / P), list = [];
  for (let k = c - Math.ceil(life / P); k <= c; k++) for (const w of cycleWaves(B, k)) if (t >= w.at && t - w.at <= life) list.push({ tau: t - w.at, H: w.H, peak: w.peak, alpha: w.alpha });
  list.sort((a, b) => a.tau - b.tau);
  if (list.length > MAX_WAVES) list.length = MAX_WAVES;
  B.wl = { t, list };
  return list;
}

/**
 * The surf at (s, u) at t (s since the epoch, or a set's { k, tau }): the biggest of the set's waves there.
 * h: m over the sea's rest level; foam 0–1; phase 0 flat, 1 an unbroken face, 2 pitching (the barrel), 3 whitewater;
 * x: m from its crest (+ behind it, out to sea; − in front); H its height; p how far it has pitched (0–1, then 1);
 * c: its speed in (m/s).
 */
export function surfAt(B, s, u, t, out = {}) {
  out.h = 0;
  out.foam = 0;
  out.phase = 0;
  out.x = 99;
  out.H = 0;
  out.p = 0;
  out.c = 0;
  if (s < -SURF.beachIn || s > B.out) return out;
  const au = Math.abs(u), uH = B.uHalf ?? SURF.uHalf, edge = B.edge ?? SURF.edge, slope = B.slope ?? SURF.slope, pitch = B.pitch ?? SURF.pitch;
  if (au > uH + edge) return out;
  const env = 1 - smooth(uH - edge * 0.2, uH + edge, au);
  const far = 1 - smooth(B.S0 + 2, B.out, s); // (it fades into the open sea's swell out there)
  const waves = wavesOf(B, t);
  let best = -1, bestNear = Infinity;
  for (let j = 0; j < waves.length; j++) {
    const w = waves[j], du = u - w.peak;
    // (an A-frame peaks at its peak and peels both ways; a left or a right peaks at one end of the section and peels to
    // the other)
    const off = w.alpha * (B.peel === 0 ? Math.abs(du) : Math.max(0, B.peel * du + uH));
    const sc = crestAt(w.tau, B.S0, slope) + off;
    const x = s - sc;
    const L = B.T && w.H > 3 ? Math.pow(w.H / 3, 0.7) : 1; // (a big wave is longer, front and back)
    if (x < -40 * L || x > 60 * L) continue;
    const Hj = w.H, sb = Hj / (SURF.ratio * slope);
    let h, foam = 0, phase, H, p = 0;
    const dC = Math.max(0.05, sc * slope);
    const c = Math.sqrt(SURF.g * dC);
    if (sc > sb) {
      // shoaling: grows by Green's law, the face steepening as it nears the break line
      H = Hj * Math.min(1, Math.pow(sb / sc, 0.25));
      const steep = smooth(sb + 38 * L, sb, sc);
      const Lf = (9 - 6.8 * steep) * L, Lb = (12 + 5 * steep) * L;
      h = x >= 0 ? g2(x / Lb) : g2(x / Lf) - 0.1 * g2((x + Lf * 1.7 + 4 * L) / (5 * L));
      h *= H;
      foam = smooth(0.82, 1, h / Math.max(H, 0.01)) * steep * 0.5 * g2(x / (1.5 * L));
      phase = 1;
    } else if (sb - sc < pitch) {
      // pitching: the face stands up, the lip throws out ahead of it (sea/scene draws the lip; here, the face)
      p = (sb - sc) / pitch;
      H = Hj;
      const Lf = 1.6 * L, Lb = 17 * L;
      h = H * (x >= 0 ? g2(x / Lb) : g2(x / Lf) - 0.12 * g2((x + 6.5 * L) / (4.5 * L)));
      foam = p * g2(x / (2.2 * L)) + smooth(0.55, 1, p) * smooth(-H * 1.3, -H * 0.6, x) * (1 - smooth(-H * 0.6, 0, x)) * 0.8;
      phase = 2;
    } else {
      // whitewater: a bore running in, its steep front tumbling, foam trailing behind it
      p = 1;
      H = Hj * 0.55 * Math.sqrt(Math.max(0, sc) / sb) + 0.12;
      h = H * (x >= 0 ? g2(x / (10 * L)) : g2(x / (0.9 * L)));
      foam = smooth(-1.4 * L, 0.4, x) * Math.exp(-Math.max(0, x) / (16 * L));
      phase = 3;
    }
    h *= env * far;
    // the sea's height is the highest wave's (as in the shader; its troughs never dip it), but what you're on is the wave
    // whose crest is nearest (in the barrel the pitching wave's own surface is low: you're under its lip)
    out.h = Math.max(out.h, h);
    const near = x < 0 ? -x : x * 0.5;
    if (best < 0 || near < bestNear) {
      best = j;
      bestNear = near;
      out.phase = phase;
      out.x = x;
      out.H = H * env * far;
      out.p = p;
      out.c = c;
    }
    out.foam = Math.max(out.foam, foam * env * far);
  }
  // the swash: foam lapping up the sand at the water's edge
  if (s < 6) out.foam = Math.max(out.foam, smooth(6, 0, s) * 0.55 * env);
  return out;
}

/** The surf's height over the sea's rest level at (x, z) at t (0 away from every break). */
export function surfHeight(breaks, x, z, t, out = {}) {
  for (const B of breaks) {
    const { s, u } = toBreak(B, x, z);
    if (s < -SURF.beachIn || s > B.out || Math.abs(u) > (B.uHalf ?? SURF.uHalf) + (B.edge ?? SURF.edge)) continue;
    return surfAt(B, s, u, t, out).h;
  }
  return 0;
}

/**
 * The sea for a board (surf/board.js): at(x, z, t, out) → { y (the water's height: rest + swell(x, z, t) + surf), y0 (the
 * surf's part), phase, x, H, p, c, nx, nz (the seaward normal), brk (the break, or null) }. t: s since the epoch.
 */
export function seaOf(breaks, { water = -2.2, swell = null } = {}) {
  const w = {};
  return {
    at(x, z, t, out = {}) {
      let B = null, s = 0, u = 0;
      for (const b of breaks) {
        const q = toBreak(b, x, z);
        if (q.s >= -SURF.beachIn && q.s <= b.out && Math.abs(q.u) <= (b.uHalf ?? SURF.uHalf) + (b.edge ?? SURF.edge)) (B = b), (s = q.s), (u = q.u);
        if (B) break;
      }
      if (B) surfAt(B, s, u, t, w);
      else (w.h = 0), (w.foam = 0), (w.phase = 0), (w.x = 99), (w.H = 0), (w.p = 0), (w.c = 0);
      const n = B ? seaward(B, x, z) : { x: 0, z: 1 };
      out.y0 = w.h;
      out.y = water + w.h + (swell ? swell(x, z, t) : 0);
      out.phase = w.phase;
      out.x = w.x;
      out.H = w.H;
      out.p = w.p;
      out.c = w.c;
      out.foam = w.foam;
      out.nx = n.x;
      out.nz = n.z;
      out.brk = B;
      out.s = s;
      out.u = u;
      return out;
    },
  };
}

/**
 * The beach under a break: m over the world's zero at (s, u), or null off it. On land it rises gently (1 in 16) from the
 * waterline; under the water it shelves at SURF.slope out to 110 m (a typed break: at its own, past its S0), then drops away to the shelf's sand; at the ends of
 * the section it sinks under whatever's there.
 */
export function beachAt(s, u, water = -2.2, B = null) {
  if (s < -SURF.beachIn || s > (B?.out ?? SURF.out)) return null;
  const au = Math.abs(u), W = (B?.uHalf ?? SURF.uHalf) + (B?.edge ?? SURF.edge) + 18, slope = B?.slope ?? SURF.slope, shelf = B?.T ? B.S0 + 8 : 110;
  if (au > W + 20) return null;
  // (a typed break's bottom shelves at its own slope out past where its swell starts)
  let y = s < 0 ? water - s / 16 : s <= shelf ? water - s * slope : water - shelf * slope - (s - shelf) * 0.36;
  y -= Math.max(0, au - W) * 0.8 + smooth(-SURF.beachIn + 8, -SURF.beachIn, s) * 3;
  return y;
}

// --- the same sum in GLSL (the surf patch's vertex shader): uniforms uSurfA (theta, R, peel, slope), uSurfB (S0, pitch,
// uHalf, edge: + a typed break's, − one with no type), uSurfW[MAX_WAVES] (each wave's tau, H (0: none), peak, alpha: wavesOf) ---
export const SURF_GLSL = /* glsl */ `
  uniform vec4 uSurfA;
  uniform vec4 uSurfB;
  uniform vec4 uSurfW[${MAX_WAVES}];
  float sSm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  float g2s(float v) { return exp(-v * v); }
  // (s, u) → height over the rest level; foam out
  float surfAt(float s, float u, out float foam) {
    foam = 0.0;
    float au = abs(u), uH = uSurfB.z, slope = uSurfA.w, edge = abs(uSurfB.w);
    float env = 1.0 - sSm(uH - edge * 0.2, uH + edge, au);
    float far = 1.0 - sSm(uSurfB.x + 2.0, uSurfB.x + 18.0, s);
    float Kc = sqrt(${SURF.g.toFixed(3)} * slope) * 0.5;
    float hBest = 0.0;
    for (int j = 0; j < ${MAX_WAVES}; j++) {
      vec4 W = uSurfW[j];
      if (W.y <= 0.0) continue;
      float du = u - W.z;
      float off = W.w * (uSurfA.z == 0.0 ? abs(du) : max(0.0, uSurfA.z * du + uH));
      float q = sqrt(uSurfB.x) - Kc * W.x;
      float sc = (q > 0.0 ? q * q : -q * q) + off;
      float x = s - sc;
      float L = uSurfB.w > 0.0 && W.y > 3.0 ? pow(W.y / 3.0, 0.7) : 1.0; // (a typed break's: uSurfB.w > 0)
      if (x < -40.0 * L || x > 60.0 * L) continue;
      float Hj = W.y, sb = Hj / (${SURF.ratio.toFixed(3)} * slope);
      float h, fo, H;
      if (sc > sb) {
        H = Hj * min(1.0, pow(sb / sc, 0.25));
        float steep = sSm(sb + 38.0 * L, sb, sc);
        float Lf = (9.0 - 6.8 * steep) * L, Lb = (12.0 + 5.0 * steep) * L;
        h = x >= 0.0 ? g2s(x / Lb) : g2s(x / Lf) - 0.1 * g2s((x + Lf * 1.7 + 4.0 * L) / (5.0 * L));
        h *= H;
        fo = sSm(0.82, 1.0, h / max(H, 0.01)) * steep * 0.5 * g2s(x / (1.5 * L));
      } else if (sb - sc < uSurfB.y) {
        float p = (sb - sc) / uSurfB.y;
        H = Hj;
        h = H * (x >= 0.0 ? g2s(x / (17.0 * L)) : g2s(x / (1.6 * L)) - 0.12 * g2s((x + 6.5 * L) / (4.5 * L)));
        fo = p * g2s(x / (2.2 * L)) + sSm(0.55, 1.0, p) * sSm(-H * 1.3, -H * 0.6, x) * (1.0 - sSm(-H * 0.6, 0.0, x)) * 0.8;
      } else {
        H = Hj * 0.55 * sqrt(max(0.0, sc) / sb) + 0.12;
        h = H * (x >= 0.0 ? g2s(x / (10.0 * L)) : g2s(x / (0.9 * L)));
        fo = sSm(-1.4 * L, 0.4, x) * exp(-max(0.0, x) / (16.0 * L));
      }
      h *= env * far;
      hBest = max(hBest, h);
      foam = max(foam, fo * env * far);
    }
    if (s < 6.0) foam = max(foam, sSm(6.0, 0.0, s) * 0.55 * env);
    return hBest;
  }`;
/** The uniforms' values for break B at t (into uSurfA, uSurfB and uSurfW: Vector4s, set in place). */
export function surfUniforms(B, t, A, Bv, Wv) {
  A.set(B.theta, B.R, B.peel, B.slope ?? SURF.slope);
  Bv.set(B.S0, B.pitch ?? SURF.pitch, B.uHalf ?? SURF.uHalf, (B.T ? 1 : -1) * (B.edge ?? SURF.edge));
  const ws = wavesOf(B, t);
  for (let j = 0; j < MAX_WAVES; j++) {
    const w = ws[j];
    if (w) Wv[j].set(w.tau, w.H, w.peak, w.alpha);
    else Wv[j].set(0, 0, 0, 0);
  }
}
