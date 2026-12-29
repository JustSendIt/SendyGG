// One climber in a race of Send Climbing: engine/climbflow.js's climber on one of walls.js's walls, with the race around it.
// Pure, and the same everywhere: your page climbs you with it, the server its computer climbers, the tests both.
//
// - The clock is the race's own (T, s from the go). What a wall throws (rocks, icicles, steam, the wind) comes from the
//   race's seed and that clock (`createHazards`), so everybody on the wall meets the same rock at the same moment and
//   nothing about it is ever sent.
// - Pressing up just as the horn goes is a flying start (`START`): a leap for nothing, and flow with it.
// - A chalk bag is fresh arms, once each. A hit knocks you off: the rope takes you, or rock under your hands does.
// - Down on the mats you start up again where you are. Over the top: the bell.
//
//   const c = createClimber(wall, hazards, { slot });   for (const e of c.step(dt, T, { x, y, leap })) …
//   c.f (climbflow's state), c.done (s) | null
import { FLOW, createFlow, knock, mantle, regrab, stepFlow } from "../engine/climbflow.js";
import { lehmer as rngOf, pin } from "../helpers.js";
import { RULES, startAt } from "./walls.js";

export const START = { early: 0.35, late: 0.22, flow: 0.55, pull: 0.9 }; // s either side of the horn that count; the flow it gives you; m/s a pull by hand is one
export const CHALK = { r: 0.95, grip: 0.55, flow: 0.12 }; // m you take it from; what it gives back
const FOOT = FLOW.feet + 0.06; // the hips' height with your feet on the mats
const WARN = 1.15; // s before something comes that you're told

// --- what a wall throws -----------------------------------------------------------------------------------------------------
/**
 * createHazards(wall, seed) → { kind, falls(T) [{ id, a, y, v, warn (0 … 1), what }], jets(T) [{ id, a, y, on, warn }],
 * wind(T) { k (−1 … 1), warn }, hits(a, y, T, dt) → { va, vy, what } | null }. The same list for everybody.
 */
export function createHazards(wall, seed) {
  const Z = wall.hazard, H = wall.H, half = wall.half, none = [], g = wall.g ?? 1;
  const base = { kind: Z?.kind ?? null, what: Z?.what ?? null, falls: () => none, jets: () => none, wind: () => CALM, hits: () => null };
  if (!Z) return base;
  if (Z.kind === "fall") {
    // one every so often, down a column from somewhere over the climbers; the k-th is always the same rock
    const made = [], rnd = rngOf((seed % 2147483646) + 1), out = [];
    const nth = (k) => {
      while (made.length <= k) {
        const n = made.length, at = 5 + n * Z.every + (rnd() - 0.5) * Z.every * 0.7, l = wall.lines[Math.floor(rnd() * wall.lines.length)];
        // half of them come down the ways people climb, the rest anywhere
        const y0 = Math.min(H - 1, 24 + (at / 60) * H * (0.5 + 0.9 * rnd()) + 10), on = l.find((p) => p[1] >= y0 - 14) ?? l[l.length - 1], a = pin(rnd() < 0.55 ? on[0] + (rnd() - 0.5) * 2 : (rnd() - 0.5) * 2 * (half - 1), -half + 0.8, half - 0.8);
        made.push({ id: n, at, a, y0, spin: rnd() * 6, size: 0.75 + 0.5 * rnd() });
      }
      return made[k];
    };
    const yOf = (r, t) => { const G = 9.81 * g, tv = Z.v / G; return r.y0 - (t < tv ? 0.5 * G * t * t : 0.5 * Z.v * tv + Z.v * (t - tv)); };
    base.falls = (T) => {
      out.length = 0;
      for (let k = Math.max(0, Math.floor((T - 5 - H / Z.v - 6) / Z.every) - 1); ; k++) {
        const r = nth(k), t = T - r.at;
        if (r.at - WARN > T + Z.every) break;
        if (t < -WARN) continue;
        const y = t < 0 ? r.y0 : yOf(r, t);
        if (y > -1) out.push({ id: r.id, a: r.a, y, y0: r.y0, v: t < 0 ? 0 : Math.min(Z.v, 9.81 * g * t), warn: t < 0 ? 1 + t / WARN : 1, out: t >= 0, size: r.size, spin: r.spin, what: Z.what });
      }
      return out;
    };
    base.hits = (a, y, T, dt) => {
      for (const r of base.falls(T)) if (r.out && Math.abs(r.a - a) < Z.r * r.size + 0.28 && r.y < y + 0.95 && r.y + r.v * dt > y - 0.7) return { id: `f${r.id}`, va: (a >= r.a ? 1 : -1) * 1.6, vy: -1.5, what: Z.what };
      return null;
    };
  } else if (Z.kind === "jet") {
    const out = wall.vents.map((v) => ({ ...v, on: 0, warn: 0, what: Z.what }));
    base.jets = (T) => {
      for (const v of out) {
        const p = (((T + v.off + (seed % 97) * 0.1) % Z.every) + Z.every) % Z.every, rest = Z.every - Z.on;
        (v.on = p > rest ? Math.min(1, (p - rest) / 0.12) * Math.min(1, (Z.every - p) / 0.25) : 0), (v.warn = p > rest ? 1 : Math.max(0, 1 - (rest - p) / WARN)), (v.left = p > rest ? 0 : rest - p); // (left: s till it blows)
      }
      return out;
    };
    base.hits = (a, y, T) => {
      for (const v of base.jets(T)) if (v.on > 0.5 && Math.hypot(v.a - a, v.y - y - 0.1) < Z.r) return { id: `j${v.id}`, va: (a >= v.a ? 1 : -1) * 2.4, vy: 0.6, what: Z.what };
      return null;
    };
  } else if (Z.kind === "gust") {
    const W = { k: 0, warn: 0 };
    base.wind = (T) => {
      const n = Math.floor((T - 4) / Z.every), p = T - 4 - n * Z.every, side = Math.sin((n + 1) * 12.9898 + (seed % 1000)) * 43758.5453, s = side - Math.floor(side) < 0.5 ? -1 : 1, rest = Z.every - Z.on;
      if (T < 4) return CALM;
      (W.k = p > rest ? s * Z.k * Math.min(1, (p - rest) / 0.3) * Math.min(1, (Z.every - p) / 0.4) : 0), (W.warn = p > rest ? s : s * Math.max(0, 1 - (rest - p) / WARN)), (W.left = p > rest ? 0 : rest - p);
      return W;
    };
  }
  return base;
}
const CALM = { k: 0, warn: 0, left: 9 };

// --- the climber --------------------------------------------------------------------------------------------------------------
export function createClimber(wall, hazards, { slot = 0, a = startAt(slot) } = {}) {
  const f = createFlow(wall, { a, y: FOOT });
  const c = { f, wall, slot, T: -9, done: null, got: new Set(), hits: 0, start: null, chalked: 0, best: 0, groundT: 0, wind: 0, ago: 9, immune: 0 };
  /**
   * One step to race time T. input: { x, y, leap, hands (engine/handholds.js: your own, in VR; while they have you the rest
   * is done, and the stick or a leap takes you out of them) }. → climbflow's events, and: "start" (a flying one), "go", "chalk", "hit", "bell".
   */
  c.step = (dt, T, input) => {
    const ev = [], was = c.T;
    c.T = T;
    if (c.done != null) return ev;
    if (input.hands) ev.push(...input.hands.take());
    if (T < 0) {
      // on the mats, hands on: a press now is remembered (the horn may be a moment off)
      if (input.leap || input.hands?.pull > START.pull) c.start = T;
      f.gait.beat += dt * 0.2;
      return ev;
    }
    let { x = 0, y = 0, leap = false, hands = null } = input;
    if (hands?.own && (leap || Math.hypot(x, y) > 0.5)) hands.give(f, wall);
    if (!hands?.own) hands = null;
    if (was < 0) {
      ev.push("go");
      if (c.start != null && c.start > -START.early) (leap = true), (y = 1), (x = 0), fly(ev);
    } else if ((leap || hands?.pull > START.pull) && c.start == null && T < START.late && f.y < FOOT + 0.6) fly(ev);
    c.immune = Math.max(0, c.immune - dt);
    // the wind: it leans on you as you climb, wears your arms out, and takes a leap with it. Hold still and it goes by.
    const W = hazards.wind(T).k, moving = f.phase === "on" && Math.hypot(x, y) > 0.15;
    c.wind = W;
    if (hands) {
      // (by hand it's one hand alone that it tears at)
      if (W && hands.held === 1) f.grip = Math.max(0, f.grip - 0.3 * Math.abs(W) * dt);
      const lip = f.phase === "on" || f.phase === "leap" ? wall.lip(f.a, f.y + FLOW.hands - 0.5, f.y + FLOW.hands + 0.02) : null;
      if (lip) hands.done(), mantle(f, lip, ev);
    } else {
      if (W && moving) (f.grip = Math.max(0, f.grip - 0.3 * Math.abs(W) * dt)), (x = pin(x + 0.5 * W, -1, 1));
      if (W && leap && f.phase === "on") x = pin(x + 0.7 * W, -1, 1);
      for (const e of stepFlow(f, dt, { x, y, leap }, wall)) ev.push(e);
      if (W && f.phase === "leap" && f.leap && !f.leap.short && !f.leap.blown) (f.leap.blown = true), (f.grip = Math.max(0, f.grip - 0.1 * Math.abs(W)));
    }
    // something coming down, or out
    if (!c.immune && (f.phase === "on" || f.phase === "leap")) {
      const h = hazards.hits(f.a, f.y, T, dt);
      if (h && knock(f, h.va, h.vy)) hands?.drop(h.va, h.vy), (c.hits++), (c.immune = 1.6), (c.hitBy = h.what), ev.push("hit");
    }
    for (const b of wall.chalk) if (!c.got.has(b.id) && Math.abs(b.y - f.y) < CHALK.r && Math.hypot(b.a - f.a, b.y - f.y - 0.2) < CHALK.r) c.got.add(b.id), c.chalked++, (f.grip = Math.min(1, f.grip + CHALK.grip)), (f.tired = false), (f.flow = Math.min(1, f.flow + CHALK.flow)), ev.push("chalk");
    if (f.phase === "off") {
      // on the mats (a slip near the foot, or you climbed down): straight back on
      c.groundT += dt;
      if (c.groundT > 0.25) (c.groundT = 0), regrab(f, wall, { a: pin(f.a, -wall.half + 0.6, wall.half - 0.6), y: FOOT });
    }
    c.best = Math.max(c.best, f.y);
    if (f.phase === "top") (c.done = Math.round(T * 1000) / 1000), ev.push("bell");
    return ev;
  };
  const fly = (ev) => { c.start = 99; f.flow = Math.max(f.flow, START.flow); f.grip = 1; ev.push("start"); };
  /** Back where a reload (or the server) says you were. */
  c.put = ({ a: a1, y, grip = 0.6, got = [] }) => { regrab(f, wall, { a: pin(a1, -wall.half + 0.4, wall.half - 0.4), y: pin(y, FOOT, wall.H - 1) }); f.grip = pin(grip, 0.1, 1); for (const g of got) c.got.add(g); c.best = Math.max(c.best, f.y); c.start = 99; return c; };
  /** How far up: 0 … 1. */
  c.up = () => (c.done != null ? 1 : pin((f.y - FOOT) / (wall.H + FLOW.feet - FOOT), 0, 1));
  return c;
}
/** Two climbers never in the same place: whoever's on the rock is moved aside, softly. others: [{ a, y }] (`me` among them, or not). */
export const BODY = { w: 0.98, h: 1.25 }; // m between two of them, side by side and one over the other
export function jostle(f, wall, others, me, dt) {
  if (f.phase !== "on") return;
  for (const o of others) {
    if (o === me) continue;
    const da = f.a - o.a, dy = Math.abs(f.y - o.y), room = BODY.w * Math.sqrt(Math.max(0, 1 - (dy / BODY.h) ** 2));
    if (Math.abs(da) >= room) continue;
    const to = f.a + (da || (me?.slot & 1 ? 1 : -1) * 0.01 > 0 ? 1 : -1) * (room - Math.abs(da)) * Math.min(1, 6 * dt);
    if (wall.grab(to, f.y + 0.5)) f.a = to;
  }
}
/** The order they stand in: who's up, by time; then by how high they ever got (whoever got there first, by T). */
export function byPlace(p, q) {
  if (p.done != null || q.done != null) return (p.done ?? Infinity) - (q.done ?? Infinity);
  return (p.out ? 1 : 0) - (q.out ? 1 : 0) || q.best - p.best;
}
/** The fastest anyone could be up a wall (s): under it a page's time isn't one. */
export const soonest = (wall) => (wall.H / (4.1 * Math.max(1, (wall.spring ?? 1) * 0.92)));
export const FOOTING = FOOT;
export { RULES };
