// The Send Sky Circuit (UNIVERSE.md §4 "The Send Sky Circuit"): a neon race track on pylons that runs all the way round
// the world, out over the sea between Send Sports' stadium islands and the shore of the ring of mountains, under the low
// clouds and the Sky Gondolas' ropes. Pure maths, shared by the 3D client (circuit/scene.js draws it, circuit/
// index.js drives on it) and the server (game/meta/circuit.mjs times laps by its gates); the tests hold it clear of
// everything it passes (ski.test.mjs the gondolas: their cabins 8 m and more over the deck, ski/resort.js TRACK_CLEAR).
//
// The line: a closed centripetal Catmull–Rom spline through control points given by bearing (degrees clockwise from
// north, -z) and radius from the islands' centre, and a height; sampled every `step` m. Driven clockwise. The deck is
// `width` m between its barriers, banked into the corners (the outside raised), flat on the main straight, where the
// garage's apron opens off its outside. 16 gates cut it into sectors; gate 0 is the start and finish line, and the
// grid's eight boxes stand behind it.
//
//   const T = TRACK;  T.length; T.at(s, out) → { x, y, z, fx, fz, rx, rz, bank, k };  T.nearest(x, z, hint, out)
//   T.deckAt(x, z, hint, out) → { on: "deck" | "apron" | null, y, s, off, i, … };  T.gates; T.grid; T.apron
import { pin as clamp, wrapAngle as wrapPi } from "../../helpers.js";

export const CIRCUIT_REGION = "circuit";
export const CIRCUIT = {
  id: "send-sky-circuit",
  name: "Send Sky Circuit",
  center: [12, -4], // the islands' center (sky.json bounds' middle), as the ski resort's and Send Sports'
  width: 34, // m between the barriers' faces (room for eight cars side by side, a mistake, and the crates and pads)
  wall: 1.1, // m: the barriers' height over the deck
  slab: 1.6, // m: the deck's depth
  step: 2, // m between samples
  bankK: 9, // rad of bank per unit curvature (1/m), eased; up to bankMax
  bankMax: 0.17,
  gates: 16,
  laps: 3,
  start: 148, // the start line's bearing (degrees)
  // where the garage's apron opens off the main straight's outside: from/to bearings, its depth past the barrier
  apron: { from: 122, to: 141, depth: 46, gap: [126, 137] },
};

// The control points: [bearing°, radius m, height m]. The main straight is a chord (115°–160°: radius 540/cos(θ−137.5°)
// along it); the rest is corners and sweepers, all inside 470–600 m (the stadiums reach 450 m, the shore 618 m).
const chord = (b) => (540 * Math.cos((22.5 * Math.PI) / 180)) / Math.cos(((b - 137.5) * Math.PI) / 180);
const STRAIGHT = [115, 122.5, 130, 137.5, 145, 152.5, 160].map((b) => [b, chord(b), 33.4]);
export const POINTS = [
  ...STRAIGHT,
  // T1–T3: the Send Esses, a quick right into a left-right flick
  [166, 550, 33], [172, 533, 34], [178, 516, 35.4], [184, 512, 36.6], [190, 528, 37.4], [196, 550, 37.6],
  // the Gondola Sweep: long and fast round the outside, rising and dipping
  [202, 565, 36.5], [212, 572, 34.7], [222, 576, 32.1], [232, 574, 28.6], [242, 568, 26.4],
  // the Moon Chicane: hard left, hard right
  [247, 562, 26], [253, 546, 26.4], [258, 540, 27.3], [263, 550, 28.6], [268, 564, 29.5],
  // the Stadium Run: down inside, a fast left kink
  [274, 566, 30.8], [283, 552, 32.1], [292, 528, 33.8], [300, 512, 35.6], [308, 506, 37.3], [316, 508, 38.6],
  // the Summit Hairpin: out to the wall and back hard
  [323, 518, 39.1], [328, 540, 39.1], [332, 568, 38.6], [335, 584, 38.2], [339, 588, 37.8], [343, 576, 36.9], [347, 552, 36], [352, 534, 35.1],
  // the Crescent: a long constant curve
  [0, 526, 33.8], [9, 524, 32.1], [18, 528, 29.9], [27, 536, 27.7],
  // the Comet Kink and the Bowl: a left, then a long right round the outside
  [34, 548, 26.9], [40, 565, 26.4], [46, 572, 26.9], [53, 566, 27.7], [60, 548, 29], [67, 534, 30.4],
  // the Neon Sprint: flat out, a last flick before the straight
  [75, 530, 31.2], [84, 536, 32.1], [92, 548, 32.5], [99, 560, 33], [105, 562, 33], [110, 556, 33],
];

const D2R = Math.PI / 180;
/** World (x, z) of a bearing (degrees clockwise from north, -z) and a radius round the centre. */
export function polar(b, r, [cx, cz] = CIRCUIT.center) {
  return [cx + Math.sin(b * D2R) * r, cz - Math.cos(b * D2R) * r];
}
/** The bearing (degrees, 0–360) and radius of world (x, z). */
export function bearingOf(x, z, [cx, cz] = CIRCUIT.center) {
  const b = Math.atan2(x - cx, -(z - cz)) / D2R;
  return [(b + 360) % 360, Math.hypot(x - cx, z - cz)];
}

/** Builds the track from its control points (pure; cached as TRACK). */
export function buildTrack(points = POINTS, C = CIRCUIT) {
  const { X, Y, Z, N, step } = sampleLoop(
    points.map(([b, r, y]) => {
      const [x, z] = polar(b, r, C.center);
      return [x, y, z];
    }),
    C.step,
  );
  const straightAt = (i) => {
    const [b] = bearingOf(X[i], Z[i], C.center);
    return b > 117 && b < 158;
  };
  const { yaw, K, bank, grade } = framesOf(X, Y, Z, N, step, C, straightAt);
  // start where the start line's bearing is: s = 0 there
  let i0 = 0, best = 1e9;
  for (let i = 0; i < N; i++) {
    const [b, r] = bearingOf(X[i], Z[i], C.center);
    const d = Math.abs(wrapPi((b - C.start) * D2R));
    if (d < best) (best = d), (i0 = i);
  }
  const roll = (A) => Float64Array.from({ length: N }, (_, i) => A[(i + i0) % N]);
  return makeTrack({ X: roll(X), Y: roll(Y), Z: roll(Z), yaw: roll(yaw), K: roll(K), bank: roll(bank), grade: roll(grade), N, step, C });
}

/**
 * Any closed track from plan control points [x, z, height] (Send Racing's courses: racing/courses.js), driven in their
 * order, s = 0 at the first; no garage or apron (C.apron unset). C: { width, step, bankK, bankMax, gates }; `flat(i, X, Z)`
 * says where the deck lies level (no bank).
 */
export function buildLoop(points, C, flat = () => false) {
  const { X, Y, Z, N, step } = sampleLoop(points.map(([x, z, y]) => [x, y, z]), C.step);
  const { yaw, K, bank, grade } = framesOf(X, Y, Z, N, step, C, (i) => flat(i, X, Z));
  return makeTrack({ X, Y, Z, yaw, K, bank, grade, N, step, C });
}

/** A closed centripetal Catmull–Rom spline through P ([x, y, z]), densely sampled, then resampled every ~`step0` m from P[0]. */
function sampleLoop(P, step0) {
  const n = P.length;
  const dense = [];
  const sub = 48;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    const d = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 0.5) || 1e-4;
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    for (let k = 0; k < sub; k++) {
      const t = t1 + ((t2 - t1) * k) / sub;
      const pt = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const A1 = ((t1 - t) / (t1 - t0)) * p0[c] + ((t - t0) / (t1 - t0)) * p1[c];
        const A2 = ((t2 - t) / (t2 - t1)) * p1[c] + ((t - t1) / (t2 - t1)) * p2[c];
        const A3 = ((t3 - t) / (t3 - t2)) * p2[c] + ((t - t2) / (t3 - t2)) * p3[c];
        const B1 = ((t2 - t) / (t2 - t0)) * A1 + ((t - t0) / (t2 - t0)) * A2;
        const B2 = ((t3 - t) / (t3 - t1)) * A2 + ((t - t1) / (t3 - t1)) * A3;
        pt[c] = ((t2 - t) / (t2 - t1)) * B1 + ((t - t1) / (t2 - t1)) * B2;
      }
      dense.push(pt);
    }
  }
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[2] - a[2]));
  }
  const total = cum[dense.length];
  const N = Math.round(total / step0), step = total / N;
  const X = new Float64Array(N), Y = new Float64Array(N), Z = new Float64Array(N);
  let j = 0;
  for (let i = 0; i < N; i++) {
    const s = i * step;
    while (cum[j + 1] < s) j++;
    const a = dense[j], b = dense[(j + 1) % dense.length], f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    X[i] = a[0] + (b[0] - a[0]) * f;
    Y[i] = a[1] + (b[1] - a[1]) * f;
    Z[i] = a[2] + (b[2] - a[2]) * f;
  }
  return { X, Y, Z, N, step };
}

/** Headings, curvature (smoothed), the bank that follows it (none where `straightAt`), the grade. */
function framesOf(X, Y, Z, N, step, C, straightAt) {
  const yaw = new Float64Array(N), K = new Float64Array(N), bank = new Float64Array(N), grade = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N;
    yaw[i] = Math.atan2(X[b] - X[a], Z[b] - Z[a]);
    grade[i] = (Y[b] - Y[a]) / (2 * step);
  }
  const raw = new Float64Array(N);
  for (let i = 0; i < N; i++) raw[i] = wrapPi(yaw[(i + 1) % N] - yaw[(i - 1 + N) % N]) / (2 * step);
  const W = 7; // ± samples
  for (let i = 0; i < N; i++) {
    let sum = 0;
    for (let k = -W; k <= W; k++) sum += raw[(i + k + N) % N];
    K[i] = sum / (2 * W + 1);
  }
  for (let i = 0; i < N; i++) bank[i] = straightAt(i) ? 0 : clamp(K[i] * C.bankK, -C.bankMax, C.bankMax);
  for (let pass = 0; pass < 3; pass++) {
    const prev = Float64Array.from(bank);
    for (let i = 0; i < N; i++) bank[i] = (prev[(i - 6 + N) % N] + prev[(i - 3 + N) % N] + prev[i] * 2 + prev[(i + 3) % N] + prev[(i + 6) % N]) / 6;
  }
  return { yaw, K, bank, grade };
}

function makeTrack({ X, Y, Z, yaw, K, bank, grade, N, step, C }) {
  const L = N * step, half = C.width / 2;
  // a grid of buckets (cells of 24 m) of the samples, for the nearest sample to any point
  const CELL = 24, buckets = new Map();
  const key = (cx, cz) => cx * 100003 + cz;
  for (let i = 0; i < N; i++) {
    const cx = Math.floor(X[i] / CELL), cz = Math.floor(Z[i] / CELL);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const k = key(cx + dx, cz + dz);
        let a = buckets.get(k);
        if (!a) buckets.set(k, (a = []));
        a.push(i);
      }
  }
  const idx = (i) => ((i % N) + N) % N;
  const sOf = (i) => idx(i) * step;
  /** The frame at arc length s (wrapped): position, forward (fx, fz), right (rx, rz), bank, curvature. */
  function at(s, out = {}) {
    s = ((s % L) + L) % L;
    const f = s / step, i = Math.floor(f), j = idx(i + 1), u = f - i, a = idx(i);
    out.x = X[a] + (X[j] - X[a]) * u;
    out.y = Y[a] + (Y[j] - Y[a]) * u;
    out.z = Z[a] + (Z[j] - Z[a]) * u;
    const yw = yaw[a] + wrapPi(yaw[j] - yaw[a]) * u;
    out.yaw = yw;
    out.fx = Math.sin(yw);
    out.fz = Math.cos(yw);
    out.rx = -out.fz;
    out.rz = out.fx;
    out.bank = bank[a] + (bank[j] - bank[a]) * u;
    out.k = K[a] + (K[j] - K[a]) * u;
    out.grade = grade[a] + (grade[j] - grade[a]) * u;
    out.s = s;
    return out;
  }
  /** The nearest point of the line to (x, z): s, the signed offset across (+ right), the line's height there, the sample. */
  function nearest(x, z, hint = -1, out = {}) {
    let bi = -1, bd = Infinity;
    const scan = (i) => {
      const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
      if (d < bd) (bd = d), (bi = i);
    };
    if (hint >= 0) for (let k = -30; k <= 30; k++) scan(idx(hint + k));
    if (bi < 0 || bd > 30 * 30) {
      const list = buckets.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (list) for (const i of list) scan(i);
    }
    if (bi < 0) {
      out.i = -1;
      out.d = Infinity;
      return out;
    }
    // onto the segment either side of the nearest sample
    let s = 0, off = 0, d = Infinity;
    for (const [a, b] of [[idx(bi - 1), bi], [bi, idx(bi + 1)]]) {
      const ex = X[b] - X[a], ez = Z[b] - Z[a], len2 = ex * ex + ez * ez || 1;
      const t = clamp(((x - X[a]) * ex + (z - Z[a]) * ez) / len2, 0, 1);
      const px = X[a] + ex * t, pz = Z[a] + ez * t, dd = (x - px) ** 2 + (z - pz) ** 2;
      if (dd < d) {
        d = dd;
        s = sOf(a) + t * step;
        if (a === N - 1 && b === 0) s = (N - 1 + t) * step;
        const len = Math.sqrt(len2);
        off = (x - X[a]) * (-ez / len) + (z - Z[a]) * (ex / len); // (+ to the right of the way round)
      }
    }
    at(s, out);
    out.i = bi;
    out.off = off;
    out.d = Math.sqrt(d);
    return out;
  }

  // --- the apron and the garage: off the main straight's outside, level with it --------------------------------------
  const A = C.apron;
  const sAt = (b) => {
    let bi = 0, bd = 1e9;
    for (let i = 0; i < N; i++) {
      const d = Math.abs(wrapPi((bearingOf(X[i], Z[i], C.center)[0] - b) * D2R));
      if (d < bd) (bd = d), (bi = i);
    }
    return bi * step;
  };
  // (a loop of Send Racing's has none: an apron nowhere, so the barriers run all the way round)
  const apron = A ? (() => {
    const a0 = sAt(A.from), a1 = sAt(A.to);
    // which side is the outside of the straight (away from the centre)
    const mid = at((a0 + a1) / 2);
    const side = (mid.x - C.center[0]) * mid.rx + (mid.z - C.center[1]) * mid.rz > 0 ? 1 : -1;
    const ap = { s0: a0, s1: a1, side, depth: A.depth, gap: [sAt(A.gap[0]), sAt(A.gap[1])], y: mid.y };
    // the garage on the apron's far half: its frame (centre, facing the track), size
    const g = at((a0 + a1) / 2);
    const gOff = side * (half + A.depth - 15);
    ap.garage = { x: g.x + g.rx * gOff, z: g.z + g.rz * gOff, y: ap.y, ry: Math.atan2(-g.rx * side, -g.rz * side), w: a1 - a0 - 16, d: 26, h: 11 };
    return ap;
  })() : { s0: -1, s1: -1, side: 1, depth: 0, gap: [-1, -1], y: 0, garage: null };
  const side = apron.side;
  const inApron = (s, off) => s >= apron.s0 && s <= apron.s1 && off * side >= half - 0.01 && off * side <= half + apron.depth;

  /**
   * What's under (x, z) near height y: the deck (banked), the apron, or nothing. `hint` is the last sample (fast).
   * on: "deck" | "apron" | null; y the surface there; s, off (signed, + right), the frame's bank and forward.
   */
  function deckAt(x, z, hint = -1, out = {}) {
    nearest(x, z, hint, out);
    out.on = null;
    if (out.i < 0) return out;
    out.y = out.y + out.off * Math.tan(out.bank);
    if (Math.abs(out.off) <= half) out.on = "deck";
    else if (inApron(out.s, out.off)) (out.on = "apron"), (out.y = apron.y);
    return out;
  }
  /** Where the barrier stands across from (s, off): its offset on that side, or null (the apron's gap is open). */
  function wallAt(s, off) {
    const sd = off >= 0 ? 1 : -1;
    if (sd === side && s >= apron.gap[0] && s <= apron.gap[1]) return null;
    return sd * half;
  }

  // --- the gates: lines across the deck, a little past the barriers; gate 0 the start and finish line ---------------
  const gates = [];
  for (let k = 0; k < C.gates; k++) {
    const f = at((k * L) / C.gates), w = half + 3;
    gates.push({ k, s: f.s, a: [f.x - f.rx * w, f.z - f.rz * w], b: [f.x + f.rx * w, f.z + f.rz * w], y: f.y, fx: f.fx, fz: f.fz });
  }
  // the grid: eight boxes behind the line, two by two, staggered
  const grid = [], gridOff = Math.min(6.2, half * 0.62);
  for (let n = 0; n < 8; n++) {
    const f = at(L - 14 - n * 9), o = (n % 2 ? 1 : -1) * gridOff;
    grid.push({ n, s: f.s, x: f.x + f.rx * o, z: f.z + f.rz * o, y: f.y + o * Math.tan(f.bank), yaw: f.yaw, off: o });
  }
  // where a car leaves the garage (on the apron, facing the gap)
  const exitF = at((apron.gap[0] + apron.gap[1]) / 2);
  const exit = !A ? null : { x: exitF.x + exitF.rx * side * (half + 12), z: exitF.z + exitF.rz * side * (half + 12), y: apron.y, yaw: exitF.yaw };

  return { C, N, step, length: L, half, X, Y, Z, yaw, K, bank, at, nearest, deckAt, wallAt, inApron, apron, gates, grid, exit };
}

/** The track (built once). */
export const TRACK = buildTrack();

/**
 * The items a Send crate gives (circuit.mjs deals them; kit.js draws them and does what they do). Originals: a rocket
 * that finds the car ahead and spins it, a slick that slides whoever drives through it, a pulse that shakes every car
 * near you, a can of nitro, a shield that takes the next hit.
 */
export const ITEMS = {
  rocket: { name: "Send Rocket", icon: "🚀", tip: "finds the car ahead and spins it out" },
  slick: { name: "Neon Slick", icon: "🫧", tip: "dropped behind you: it slides whoever drives through it" },
  pulse: { name: "Shock Pulse", icon: "⚡", tip: `every car within 30 m shudders and slows` },
  nitro: { name: "Nitro Can", icon: "🧪", tip: "a burst of speed, now" },
  shield: { name: "Bubble Shield", icon: "🛡️", tip: "takes the next hit for you (8 s)" },
};
export const ITEM_IDS = Object.keys(ITEMS);
/** What a hit does to a car (each screen to its own, the server to its NPC racers): the speed it keeps, the seconds it has
 *  no drive, the yaw rate it's thrown into (rad/s, either way), the seconds its tyres slide. */
export const HITS = {
  rocket: { keep: 0.4, stun: 1.2, spin: 4.5, slip: 0 },
  slick: { keep: 0.85, stun: 0, spin: 2.2, slip: 1.1 },
  pulse: { keep: 0.65, stun: 0.5, spin: 1.2, slip: 0 },
};

/**
 * The track's kit: boost pads on its straightest stretches (14 m long, a fifth of the deck wide, left and right in
 * turn) and five rows of Send crates across it (five a row), clear of the pads, the line and the grid. The times and
 * reaches the server and the screen share.
 */
export const KIT = (() => {
  const T = TRACK, L = T.length, sm = (s) => ((s % L) + L) % L;
  const bend = (s) => {
    let k = 0;
    for (let d = -50; d <= 90; d += T.step) k = Math.max(k, Math.abs(T.K[Math.round(sm(s + d) / T.step) % T.N]));
    return k;
  };
  const clear = (s, list, gap) => list.every((p) => Math.abs(sm(s - p.s + L / 2) - L / 2) > gap);
  const away = (s) => s > 80 && s < L - 160; // (past the line, short of the grid)
  const cands = [];
  for (let s = 0; s < L; s += 20) if (away(s)) cands.push({ s, k: bend(s) });
  cands.sort((a, b) => a.k - b.k || a.s - b.s);
  const pads = [];
  for (const c of cands) if (pads.length < 7 && clear(c.s, pads, 340)) pads.push({ s: c.s });
  pads.sort((a, b) => a.s - b.s);
  pads.forEach((p, i) => Object.assign(p, { off: (i % 2 ? 1 : -1) * T.half * 0.42, len: 14, w: T.half * 0.4 }));
  const crates = [];
  for (let r = 0; r < 5; r++) {
    let s = sm(L * (0.1 + r * 0.19));
    while (!clear(s, pads, 60) || !away(s)) s = sm(s + 20);
    for (const f of [-0.62, -0.31, 0, 0.31, 0.62]) crates.push({ i: crates.length, row: r, s, off: f * T.half });
  }
  return { pads, crates, crateR: 2.4, crateMs: 4000, padS: 1.1, nitroS: 1.8, slickR: 3.4, slickMs: 25_000, slicksMax: 12, pulseR: 30, shieldMs: 8000, rocketReach: 320, vCap: 122 };
})();

/** Where segment a→b (plan [x, z]) crosses segment p→q: its fraction along a→b, or -1. */
export function crossAt(a, b, p, q) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = q[0] - p[0], sz = q[1] - p[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((p[0] - a[0]) * sz - (p[1] - a[1]) * sx) / den, u = ((p[0] - a[0]) * rz - (p[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}
