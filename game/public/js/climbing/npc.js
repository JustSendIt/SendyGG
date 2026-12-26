// The computer climbers of Send Climbing: what each one does with the same three controls you have (climber.js's input).
// Pure: the server climbs them (game/meta/climbing.mjs), the tests do, and the page's lobby shows one on the wall behind it.
//
// Each wall is worked out once: how long the way up still is from anywhere on it (`wayUp`, seconds, back from the top),
// with a leap costing what a leap costs. A climber goes the way that's shortest from where it is, as well as its level
// lets it: an easy one goes round what it could leap, stops to shake out sooner and is late to see a rock coming.
//
//   const n = createBrain("normal", random);   climberInput(n, climber, hazards, dt, out)
import { FLOW } from "../engine/climbflow.js";
import { pin } from "../helpers.js";

/** pace: how hard they climb; line: how far off the best way they stray (s); rest: the grip they stop at, and climb on at; see: how often they see it coming; perfect: how often they catch a leap just right; think: s before a leap; go: s late off the mats. */
export const CLIMBER_LEVELS = {
  easy: { name: "Easy", pace: 0.66, line: 2.4, rest: [0.4, 0.92], see: 0.4, perfect: 0, think: 0.75, go: 0.9 },
  normal: { name: "Normal", pace: 0.82, line: 1, rest: [0.25, 0.75], see: 0.72, perfect: 0.25, think: 0.36, go: 0.45 },
  hard: { name: "Hard", pace: 0.97, line: 0.35, rest: [0.12, 0.55], see: 0.92, perfect: 0.6, think: 0.12, go: 0.12 },
};
export const CLIMBER_LEVEL_IDS = Object.keys(CLIMBER_LEVELS);

const M = 0.45, ways = new WeakMap();
/** The seconds left to the top from every spot of a wall's net (M m), and what to do there: { t, to, leap }. */
export function wayUp(wall) {
  if (ways.has(wall)) return ways.get(wall);
  const J = wall.spring ?? 1, nx = Math.floor((wall.W - 0.8) / M), ny = Math.ceil((wall.H - 0.3) / M), n = nx * ny, t = new Float32Array(n).fill(Infinity), to = new Int32Array(n).fill(-1), leap = new Uint8Array(n), ok = new Uint8Array(n), q = new Float32Array(n);
  const A = (i) => -wall.half + 0.4 + (i + 0.5) * M, Y = (j) => 0.8 + j * M;
  const rock = (a, y) => { const h = wall.grab(a, y + FLOW.hands * 0.8), b = wall.grab(a, y); return h && (b || wall.grab(a, y + FLOW.hands)) ? Math.min(h, Math.max(0.35, b)) : y + FLOW.hands * 0.8 > wall.H ? 0.8 : 0; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = j * nx + i, r = rock(A(i), Y(j)); (ok[p] = r ? 1 : 0), (q[p] = r); }
  // back from the top, the nearest first (a bucket for every tenth of a second)
  const buckets = [], put = (p, d, from, how) => { if (d < t[p] - 1e-4) (t[p] = d), (to[p] = from), (leap[p] = how), (buckets[Math.floor(d * 10)] ??= []).push(p); };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (Y(j) > wall.H - 1.1 && ok[j * nx + i]) put(j * nx + i, (wall.H - Y(j)) / 2, -1, 0);
  const V = 2.3, far = Math.floor((FLOW.leap.max * J * 0.94) / M), side = Math.floor((FLOW.leap.side * J * 0.5) / M);
  for (let b = 0; b < buckets.length; b++)
    for (let k = 0; k < (buckets[b]?.length ?? 0); k++) {
      const p = buckets[b][k], i = p % nx, j = (p / nx) | 0, d = t[p];
      if (Math.floor(d * 10) < b) continue;
      // who could climb here from beside, from under it, or down from over it
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const x = i + di, y = j + dj, o = y * nx + x;
        if ((!di && !dj) || x < 0 || x >= nx || y < 0 || y >= ny || !ok[o]) continue;
        if (di && dj && !(ok[j * nx + x] && ok[y * nx + i])) continue; // (never across a corner of nothing)
        put(o, d + (Math.hypot(di, dj * (dj > 0 ? 1.4 : 1)) * M) / (V * (0.62 + 0.38 * q[o])), p, 0);
      }
      // and who could leap to it, over a smooth part under it
      if (j > 1 && !ok[(j - 1) * nx + i]) for (let dj = 3; dj <= far; dj++) for (let di = -side; di <= side; di++) {
        const x = i + di, y = j - dj, o = y * nx + x;
        if (x < 0 || x >= nx || y < 0 || !ok[o] || ok[(y + 1) * nx + x]) continue; // (from right under the smooth part)
        if (Math.hypot(di / (side + 0.5), dj / (far + 0.5)) > 1) continue;
        put(o, d + 0.55 + dj * 0.05 + 0.45, p, 1);
      }
    }
  const W = { nx, ny, M, t, to, leap, A, Y, at: (a, y) => { const i = pin(Math.round((a + wall.half - 0.4) / M - 0.5), 0, nx - 1), j = pin(Math.round((y - 0.8) / M), 0, ny - 1); return j * nx + i; } };
  ways.set(wall, W);
  return W;
}

/** Which side the way up goes from here, −1 left, +1 right, 0 straight on (or no telling): for the page's hint when there's nothing to hold overhead. */
export function sideWay(wall, a, y) {
  const W = wayUp(wall);
  let p = W.at(a, y);
  if (W.to[p] < 0) {
    // (between two spots of the net: the best one near)
    let best = -1;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const i = (p % W.nx) + di, j = ((p / W.nx) | 0) + dj, o = j * W.nx + i; if (i >= 0 && i < W.nx && j >= 0 && j < W.ny && W.to[o] >= 0 && (best < 0 || W.t[o] < W.t[best])) best = o; }
    if (best < 0) return 0;
    p = best;
  }
  for (let k = 0; k < 24 && W.to[p] >= 0; k++) {
    p = W.to[p];
    const x = W.A(p % W.nx) - a;
    if (Math.abs(x) > 0.8) return Math.sign(x);
    if (W.Y((p / W.nx) | 0) > y + 3) return 0;
  }
  return 0;
}

export function createBrain(level = "normal", random = Math.random) {
  const L = CLIMBER_LEVELS[level] ?? CLIMBER_LEVELS.normal;
  return { L, level, random, go: L.go * (0.4 + random()), resting: false, think: 0, to: null, off: 0, offT: 0, dodge: 0, seen: new Map(), press: false, perfect: false, stuckT: 0, lastY: 0, pace: L.pace * (0.95 + 0.1 * random()) };
}
/** What n does this step. */
export function climberInput(n, c, hazards, dt, out = {}) {
  const f = c.f, w = c.wall, L = n.L, rnd = n.random, W = wayUp(w);
  (out.x = 0), (out.y = 0), (out.leap = false);
  if (c.T < n.go) return out;
  if (f.phase === "leap") {
    // caught just right, now and then
    if (n.perfect && f.leap.T - f.t < 0.1) (out.leap = true), (n.perfect = false);
    return out;
  }
  if (f.phase !== "on") return out;
  // arms: stop before they're gone, on till they're good
  if (f.tired) n.resting = true;
  if (n.resting && !f.tired && f.grip > L.rest[1]) n.resting = false;
  else if (!n.resting && f.grip < L.rest[0]) n.resting = true;
  // something coming: seen, or not
  const sees = (id) => { if (!n.seen.has(id)) n.seen.set(id, rnd() < L.see); return n.seen.get(id); };
  let hold = false, aside = 0;
  for (const r of hazards.falls(c.T)) if (r.y > f.y - 0.5 && r.y - f.y < 16 && Math.abs(r.a - f.a) < 1.15 && sees(r.id)) aside = f.a >= r.a ? 1 : -1;
  for (const v of hazards.jets(c.T)) {
    const up = v.y - f.y;
    if (Math.abs(v.a - f.a) > 1.5 || up < -0.6 || up > 2.4 || !sees(`${v.id}/${Math.floor((c.T + v.left) / 4)}`)) continue;
    if (v.on || v.left < 0.15 + Math.max(0, up + 1.2) / (2.3 * n.pace)) up < 1.25 ? (aside = f.a >= v.a ? 1 : -1) : (hold = true);
  }
  const wind = hazards.wind(c.T);
  if ((wind.k || (wind.warn && wind.left < 0.3)) && sees(`w${Math.floor(c.T / 4)}`) && L.see > 0.6) hold = true;
  if (aside && w.grab(f.a + aside * 0.9, f.y + 0.5)) return (out.x = aside * L.pace), out;
  if (hold || n.resting) return out;
  // the way on: the shortest from here, a little off it by its own lights
  n.offT -= dt;
  if (n.offT <= 0) (n.offT = 1.2 + 2 * rnd()), (n.off = (rnd() - 0.5) * L.line);
  let p = W.at(f.a, f.y);
  if (W.to[p] < 0 || !(W.t[p] < Infinity)) {
    // (between two spots of the net: the best one near)
    let best = -1, bt = Infinity;
    for (let dj = -1; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const x = (p % W.nx) + di, y = ((p / W.nx) | 0) + dj, o = y * W.nx + x; if (x < 0 || x >= W.nx || y < 0 || y >= W.ny || !(W.t[o] < Infinity)) continue; const d = W.t[o] + Math.hypot(W.A(x) - f.a, W.Y(y) - f.y) * 0.8; if (d < bt) (bt = d), (best = o); }
    if (best >= 0 && best !== p) { const x = W.A(best % W.nx) - f.a, y = W.Y((best / W.nx) | 0) - f.y, l = Math.hypot(x, y) || 1; if (l > 0.12) return (out.x = (x / l) * n.pace), (out.y = (y / l) * n.pace), stuck(n, f, out, dt), out; }
    out.y = n.pace;
    return stuck(n, f, out, dt), out;
  }
  if (W.leap[p]) {
    const o = W.to[p], x = W.A(o % W.nx) - f.a, y = W.Y((o / W.nx) | 0) - f.y;
    // right up under the smooth part, then a breath, then off
    if (w.grab(f.a, f.y + FLOW.hands * 0.8 + 0.3) && n.think <= 0) return (out.y = n.pace * 0.8), stuck(n, f, out, dt), out;
    n.think += dt;
    if (n.think < L.think) return out;
    n.think = 0;
    const l = Math.hypot(x, y) || 1;
    (out.x = x / l), (out.y = y / l), (out.leap = true), (n.perfect = rnd() < L.perfect);
    if (f.target == null && f.grip < 0.3) (out.leap = false), (n.resting = true), (out.x = out.y = 0);
    return stuck(n, f, out, dt), out;
  }
  n.think = 0;
  // a few steps on, so it goes smoothly and not from spot to spot
  let o = p;
  for (let k = 0; k < 3 && W.to[o] >= 0 && !W.leap[o]; k++) o = W.to[o];
  const x = W.A(o % W.nx) - f.a + n.off * 0.35, y = W.Y((o / W.nx) | 0) - f.y, l = Math.hypot(x, y) || 1;
  (out.x = (x / l) * n.pace), (out.y = (Math.max(y, o === p ? 1 : -9) / l) * n.pace);
  return stuck(n, f, out, dt), out;
}
/** Going nowhere for a while (a corner the net doesn't see): a leap, or a step to the side, gets it out. */
function stuck(n, f, out, dt) {
  if (Math.abs(f.y - n.lastY) > 0.35 || Math.abs(f.a - (n.lastA ?? f.a)) > 0.6) (n.lastY = f.y), (n.lastA = f.a), (n.stuckT = 0);
  n.stuckT += dt;
  if (n.stuckT < 1.6 + n.L.think) return;
  const k = Math.floor(n.stuckT * 1.4);
  (out.x = k % 2 ? 1 : -1), (out.y = 0.7), (out.leap = n.stuckT % 0.8 < dt * 1.5);
}
