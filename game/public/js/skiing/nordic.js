// Send Skiing's Nordic events (UNIVERSE.md §4 "Send Skiing"), as pure maths (no three.js, no DOM): a cross-country
// skier's legs, and a biathlon range's shooting. The server (game/meta/skiing.mjs), the page (skiing/main.js), the NPCs
// (skiing/npc.js) and node tests all use these.
//
// The skiing is Sendy Universe's own (meta/ski/ride.js): W poles and skates along the flat and up a climb, to the
// skis' own push speed, and tucks down a descent. What a Nordic course adds is the legs: a sprint (Space) skates faster
// than a push goes, and empties them; they fill again when you don't sprint, fastest on a glide. Empty legs are blown:
// no sprint and only a slow stride, until they have come back.
//
// A biathlon range: stop on the mat and five targets come up in the sights. The sights sway, less the longer you wait;
// each shot is judged from where you aimed and when (shotAt), the same sums on the page and the server.
import { SKI } from "../meta/ski/ride.js";
import { clampAbs as clamp } from "../helpers.js";

const TAU = Math.PI * 2;

/**
 * The legs: a sprint skates at `sprintV` m/s (from `from` m/s up) where a push tops out at the skis' own (ride.js
 * SKI.pushMax); `1/burn` s of sprint empties them, `1/rest` s without one fills them. Blown at 0, until back at `back`:
 * no sprint, and a push only `on` s in every `on + off`. (`grace`: what the server lets its own count run under 0.)
 */
export const LEGS = { sprintV: 9.2, from: 3, burn: 1 / 9, rest: 1 / 18, back: 0.25, on: 0.3, off: 0.45, grace: 0.08 };
export const createLegs = () => ({ e: 1, blown: false, sprint: false, t: 0 });
/**
 * Before a step: what the legs make of the input (ride.step's { fwd, … }) when the racer asks to sprint or not. A
 * sprint is the skis' own extra push (input.rocket) up to the sprint's speed; blown legs miss most strides.
 */
export function legsInput(L, s, inp, sprint) {
  const v = Math.hypot(s.vx, s.vy, s.vz), pushing = inp.fwd > 0.2 && s.onSnow && !(s.crash > 0);
  // (a sprint is one only while it would make you faster: gliding quicker than that down a descent costs the legs nothing;
  // its extra push goes the way the skis are going, so only once they are going forward at a skating speed)
  L.sprint = Boolean(sprint) && pushing && !L.blown && v < LEGS.sprintV + 0.3 && s.vx * Math.sin(s.heading) + s.vz * Math.cos(s.heading) > LEGS.from;
  inp.rocket = L.sprint && v < LEGS.sprintV;
  if (L.blown && pushing && v < SKI.pushMax && L.t % (LEGS.on + LEGS.off) >= LEGS.on) inp.fwd = 0;
  return inp;
}
/** After a step of dt: a sprint empties the legs, anything else fills them. Back: what is left, 0 to 1. */
export function legsStep(L, dt) {
  L.t += dt;
  L.e = L.sprint ? Math.max(0, L.e - LEGS.burn * dt) : Math.min(1, L.e + LEGS.rest * dt);
  if (L.e <= 0) (L.blown = true), (L.sprint = false);
  else if (L.blown && L.e >= LEGS.back) L.blown = false;
  return L.e;
}
/**
 * The server's count of a racer's legs ({ e, blown }), from the sprint its moves say: the same sums, `grace` under 0
 * allowed for the page's clock. Back: whether the sprint was one (the legs had it).
 */
export function legsKept(L, dt, sprint) {
  const on = Boolean(sprint) && !L.blown;
  L.e = on ? L.e - LEGS.burn * dt : Math.min(1, L.e + LEGS.rest * dt);
  if (L.e <= -LEGS.grace) L.blown = true;
  else if (L.blown && L.e >= LEGS.back - LEGS.grace) L.blown = false;
  return on;
}
/**
 * The server's bound on a Nordic racer's speed: after `dt` s in which the snow dropped `drop` m (a climb is under 0),
 * from `v` m/s, nobody is going faster than gravity allows less `slack` of a tucked glide's friction and drag, or than
 * `room` m/s over what a push (a sprint, if it was one) reaches. `tol` m/s and `lead` m: what a racer may be ahead of
 * it before a move is put back.
 */
export const PACE = { slack: 0.85, tol: 0.2, lead: 6, room: 0.25, own: 0.1 };
export function paceBound(v, dt, drop, sprint, room = PACE.room) {
  const n = Math.sqrt(Math.max(0, v * v + 2 * SKI.g * drop));
  return Math.max(n - PACE.slack * (SKI.glide * SKI.g + SKI.dragTuck * n * n) * dt, (sprint ? LEGS.sprintV : SKI.pushMax) + room);
}
/**
 * One step of a Nordic racer's skis: the legs' say on the input, the skis' own step (ride.step), then the same bound
 * on its own speed (`own` over a push's or a sprint's), then the legs. On a downhill a carved turn makes speed (the
 * skis' own way); on a Nordic track that would be skating for nothing, so here nothing but gravity, a push and a sprint
 * does. Back: the step's events.
 */
export function nordicStep(ride, L, dt, inp, sprint) {
  const s = ride.s, v0 = Math.hypot(s.vx, s.vy, s.vz), y0 = s.y;
  legsInput(L, s, inp, sprint);
  const evs = ride.step(dt, inp);
  const v = Math.hypot(s.vx, s.vy, s.vz), top = paceBound(v0, dt, y0 - s.y, L.sprint, PACE.own);
  if (v > top) (s.vx *= top / v), (s.vy *= top / v), (s.vz *= top / v);
  legsStep(L, dt);
  return evs;
}

/**
 * A range: its mat reaches `mat` m up and down the track from its line; you are on it at under `stop` m/s. Five shots,
 * `gapS` apart at least; each miss (and each shot not taken) costs `missMs`. In the sights the targets stand a unit
 * apart, the middle one at (0, 0), each `r` across its radius; the sights sway `sway` units at first and settle to
 * `still` of it, in `settle` s; the aim moves `aim` units a second, to `reach` from the middle. (`clockS`: how far the
 * page's clock on the mat may be from the server's.)
 */
export const RANGE = {
  mat: 4.5, stop: 3.5, shots: 5, gapS: 0.5, missMs: 10_000, aim: 1.5, reach: [2.6, 0.8], settle: 4.5, still: 0.22, clockS: 1,
  kinds: { prone: { name: "Prone", r: 0.15, sway: 0.5 }, standing: { name: "Standing", r: 0.24, sway: 0.95 } },
};
export const RANGE_KINDS = Object.keys(RANGE.kinds);
/** A range's own sway: four phases from a seed (the race, the racer, the range: seedOf). */
export const seedOf = (race, racer, range) => (Math.imul(race | 0, 73856093) ^ Math.imul(racer | 0, 19349663) ^ Math.imul((range | 0) + 1, 83492791)) >>> 0;
/** Where the sights have drifted, t s after stopping on the mat: [x, y] in target units. */
export function swayAt(seed, kind, t, out = [0, 0]) {
  const K = RANGE.kinds[kind] ?? RANGE.kinds.prone, a = K.sway * (RANGE.still + (1 - RANGE.still) * Math.exp(-Math.max(0, t) / RANGE.settle));
  const p = (k) => (((seed >>> (k * 8)) & 255) / 255) * TAU;
  out[0] = (a * (Math.sin(1.31 * t + p(0)) + 0.55 * Math.sin(2.93 * t + p(1)))) / 1.55;
  out[1] = (a * (Math.sin(1.73 * t + p(2)) + 0.55 * Math.sin(3.71 * t + p(3)))) / 1.55;
  return out;
}
/** A shot aimed at (ax, ay), t s after stopping: the target it knocks down (0 to 4), or −1. `down`: the targets already down (a bit each). */
export function shotAt(seed, kind, t, ax, ay, down = 0) {
  const K = RANGE.kinds[kind] ?? RANGE.kinds.prone, [sx, sy] = swayAt(seed, kind, t), x = ax + sx, y = ay + sy;
  for (let i = 0; i < RANGE.shots; i++) if (!(down & (1 << i)) && Math.hypot(x - (i - 2), y) <= K.r) return i;
  return -1;
}

const bits = (n) => {
  let c = 0;
  for (; n; n &= n - 1) c++;
  return c;
};
/** A racer's shooting, a row per range of course K: `at` (when they stopped on its mat, s), the shots fired, the targets down (a bit each), `done`. */
export const createShooting = (K) => K.ranges.map((r) => ({ i: r.i, kind: r.kind, at: null, shots: 0, down: 0, last: -9, done: false }));
/**
 * A racer at z going v m/s, at t s: stopped on a mat, its clock starts; a range left behind is done with (its shots
 * not taken are misses). Back: the range they are at (stopped on its mat, not done), or null.
 */
export function rangeStep(K, list, z, v, t) {
  let on = null;
  for (const r of K.ranges) {
    const b = list[r.i];
    if (b.done) continue;
    if (z > r.z + RANGE.mat) b.done = true;
    else if (Math.abs(z - r.z) <= RANGE.mat) {
      if (b.at == null && v < RANGE.stop) b.at = t;
      if (b.at != null) on = b;
    }
  }
  return on;
}
/**
 * A shot at range b, t s after stopping on its mat, aimed at (ax, ay): judged (shotAt) and counted. Back: the target
 * it knocked down (0 to 4), −1 for a miss, or null if it was no shot (none left, or too soon after the last).
 */
export function shoot(b, seed, t, ax, ay) {
  if (b.at == null || b.done || b.shots >= RANGE.shots || t - b.last < RANGE.gapS) return null;
  const hit = shotAt(seed, b.kind, t, clamp(ax, RANGE.reach[0]), clamp(ay, RANGE.reach[1]), b.down);
  b.last = t;
  b.shots += 1;
  if (hit >= 0) b.down |= 1 << hit;
  if (b.shots >= RANGE.shots) b.done = true;
  return hit;
}
/** An NPC's shot at range b: a hit knocks the next target down. */
export function shootNpc(b, t, hit) {
  b.at ??= t;
  b.shots += 1;
  if (hit) b.down |= 1 << bits(b.down);
  if (b.shots >= RANGE.shots) b.done = true;
}
/** The targets down so far, over every range. */
export const hitsOf = (list) => list.reduce((n, b) => n + bits(b.down), 0);
/** What the shooting has cost so far (ms): every miss, and every shot not taken at a range that's done (at the `end`, every range is). */
export const penaltyOf = (list, end = false) => list.reduce((ms, b) => ms + ((b.done || end ? RANGE.shots : b.shots) - bits(b.down)) * RANGE.missMs, 0);
