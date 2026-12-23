// The Send Sky Circuit's NPC racers (UNIVERSE.md §4 "The Send Sky Circuit", §6 "Racing"): when nobody else is about to
// race, 1–7 of them fill the grid. The server drives them (circuit.mjs) with the same car physics as yours
// (physics.js), so they brake for the corners, slide, bounce off the barriers and off other cars (bump.js) as a car
// does. Pure maths, no three.js (the tests race them in Node).
//
// A driver: the racing line at its level's pace (with the car you race in, `ref`: so its lap is the level's share
// off what your car laps on the line, whatever car it's in; else a share of its own car's grip: physics.js
// speedPlan), a lane across
// the deck that it moves into to pass a car ahead (the side with room), to take a boost pad or a crate's row; its
// item spent when it helps (a rocket with a car ahead, a slick with one behind…). On easy it makes mistakes (in
// late, a wobble); it eases off a touch well ahead of the people it races and pushes a touch well behind (`band`),
// never past its car's grip.
//
//   const d = createDriver(spec, level, random, ref);   npcInput(d, car, T, ctx, dt) → { thr, brake, steer, handbrake, boost }
//   lapAt(spec, T, pace) → s: one lap of the line from a standing start (each car's measure, kept); paceFor(spec, T, s)
//   ctx: { t, cars: [{ id, s, off, u }] (every other car), lead: m ahead (+) or behind (−) of the people, pads, crates }
import { CARS, PAINTS, cleanMods } from "./cars.js";
import { KIT } from "./track.js";
import { createCar, lockOf, speedPlan, speeds, stepCar } from "./physics.js";
import { pin as clamp, wrapAngle as wrapPi, lerp } from "../../helpers.js";

/**
 * The levels: their lap against what your car laps on the line (`rel`: 1.15 is 15% slower), or with no car to
 * race their pace of the plan's speed; their launch, how often they slip up, pads and items.
 */
export const NPC_LEVELS = {
  easy: { name: "Easy", rel: 1.15, pace: 0.75, react: [0.45, 0.8], oops: 1 / 16, pads: 0.4, item: [3, 7] },
  normal: { name: "Normal", rel: 1.05, pace: 0.87, react: [0.25, 0.45], oops: 1 / 70, pads: 0.75, item: [1.5, 4] },
  hard: { name: "Hard", rel: 0.98, pace: 0.975, react: [0.12, 0.25], oops: 0, pads: 1, item: [0.5, 2] },
};
export const NPC_LEVEL_IDS = Object.keys(NPC_LEVELS);
export const NPC_MAX = 7;
/** Their names (originals). */
export const NPC_NAMES = ["Nova", "Juno", "Blaze", "Rio", "Volt", "Comet", "Lumi", "Dash", "Zara", "Kip", "Echo", "Pixel"];

/**
 * n racers for a grid: each a car of its own (not `avoid`, the person's, while there are others; first those
 * `prefer` says can run the level's pace), a paint, the car's factory kit with a race number, a name.
 */
export function npcLineup(n, random = Math.random, avoid = null, prefer = null) {
  const pick = (list) => list.splice(Math.floor(random() * list.length), 1)[0];
  const cars = CARS.filter((c) => c.id !== avoid), good = prefer ? cars.filter(prefer) : [], rest = cars.filter((c) => !good.includes(c));
  const names = [...NPC_NAMES], nums = new Set(), out = [];
  for (let k = 0; k < n; k++) {
    const S = good.length ? pick(good) : rest.length ? pick(rest) : CARS[Math.floor(random() * CARS.length)];
    let number = 1 + Math.floor(random() * 98);
    while (nums.has(number)) number = (number % 98) + 1;
    nums.add(number);
    const paint = random() < 0.5 ? S.paint : Math.floor(random() * PAINTS.length);
    out.push({ name: pick(names), car: { id: S.id, paint, mods: cleanMods({ ...S.mods, number }, S) } });
  }
  return out;
}

const LAPS = new Map(); // "track|car|pace" → s (Send Racing drives the same NPCs on its own courses)
/** One lap of the line from a standing start at a pace of the plan, nobody about (a car's measure of the track). */
export function lapAt(S, T, pace = 1) {
  const key = `${T.C?.id ?? ""}|${S.id}|${pace}`;
  if (LAPS.has(key)) return LAPS.get(key);
  const f = T.at(5, {}), c = createCar(S, { x: f.x, y: f.y, z: f.z, yaw: f.yaw }), dt = 1 / 30, L = T.length;
  const d = { spec: S, L: { ...NPC_LEVELS.hard, oops: 0, pads: 0 }, random: () => 0.5, pace, home: 0, lane: 0, laneT: 0, oopsT: 0, padRoll: new Map(), sides: new Map(), item: 1, out: {} };
  let t = 0, ran = 0, last = (c.s = 5);
  while (ran < L && t < 600) {
    stepCar(c, dt, npcInput(d, c, T, { t, cars: [], lead: 0 }, dt), T);
    t += dt;
    ran += ((c.s - last + L * 1.5) % L) - L / 2;
    last = c.s;
  }
  LAPS.set(key, t);
  return t;
}
export const refLap = (S, T) => lapAt(S, T, 1);
/** The pace that laps car S in `target` s: its lap is a + b / pace (the corners slow with it, the launch doesn't). */
export function paceFor(S, T, target) {
  const t1 = lapAt(S, T, 1), t7 = lapAt(S, T, 0.7), b = Math.max(1, (t7 - t1) / (1 / 0.7 - 1)), a = t1 - b;
  return target <= a + b / 1.015 ? 1.015 : clamp(b / (target - a), 0.45, 1.015);
}

/**
 * A driver of `spec` at `level`: with `ref` (the car you race in) a pace that puts its lap the level's share off
 * yours, else the level's share of its own car's; a shade either side, a lane of its own on the straights.
 */
export function createDriver(spec, level = "normal", random = Math.random, ref = null, T = null) {
  const L = NPC_LEVELS[level] ?? NPC_LEVELS.normal;
  const pace = ref && T ? paceFor(spec, T, refLap(ref, T) * L.rel) : L.pace;
  return {
    spec, level: NPC_LEVELS[level] ? level : "normal", L, random,
    pace: pace * (1 + (random() - 0.5) * 0.03),
    home: (random() - 0.5) * 6, // m off the middle it likes on a straight
    lane: 0, laneT: 0, react: lerp(L.react[0], L.react[1], random()),
    oopsT: 0, oopsK: 0, padRoll: new Map(), sides: new Map(), item: null, itemAt: 0, out: {},
  };
}

const ahead = (from, to, len) => ((((to - from) % len) + len) % len); // m round the track from `from` on to `to`

/** One frame's input for driver d's car c. */
export function npcInput(d, c, T, ctx, dt) {
  const S = d.spec, L = T.length, { u } = speeds(c), o = d.out;
  const s = c.s ?? 0, off = c.off ?? 0, edge = T.half - 2.6;
  const V = speedPlan(S, T);
  const i = Math.round(s / T.step) % T.N;
  // the pace: the level's, a touch either way to keep the race close (never past the grip: the plan's 0.9 of it)
  const band = 1 - clamp(ctx.lead ?? 0, -300, 300) / 300 * 0.035;
  let vT = Math.min(V[(i + 3) % T.N], V[(i + 8) % T.N] + 3) * Math.min(1.015, d.pace * band);

  // a slip-up now and then (easy): in too hot, a wobble
  if (d.oopsT > 0) d.oopsT -= dt;
  else if (d.L.oops && u > 20 && d.random() < d.L.oops * dt) (d.oopsT = 1.2 + d.random()), (d.oopsK = d.random() < 0.5 ? -1 : 1);
  const oops = d.oopsT > 0;
  if (oops) vT += 7;

  // the lane: its own on a straight; into a pad's or a crate row's; round a car ahead
  let want = d.home, why = "home";
  for (const P of KIT.pads) {
    const ds = ahead(s, P.s, L);
    if (ds > 150 || ds < 2) continue;
    if (!d.padRoll.has(P.s)) d.padRoll.set(P.s, d.random() < d.L.pads);
    if (d.padRoll.get(P.s)) (want = P.off), (why = "pad");
  }
  if (!d.item && why === "home" && ctx.crates)
    for (const row of ctx.crates) {
      const ds = ahead(s, row.s, L);
      if (ds > 110 || ds < 3) continue;
      let best = null;
      for (const cr of row.list) if (!cr.gone && (best == null || Math.abs(cr.off - d.lane) < Math.abs(best - d.lane))) best = cr.off;
      if (best != null) (want = best), (why = "crate");
    }
  // a car in the way: round it on the side with more room (and stay that side till it's behind); boxed in, sit behind it
  let gapU = Infinity;
  const look = 20 + Math.max(0, u) * 1.3; // (time to move across before it's there)
  for (const q of ctx.cars) {
    let ds = ahead(s, q.s, L);
    if (ds > L / 2) ds -= L; // (− behind)
    const wide = ds < 8 ? 4.8 : 3.4; // (alongside: a wide berth till it's clear)
    if (ds > look || ds < -7 || (Math.abs(q.off - d.lane) > wide && Math.abs(q.off - off) > wide)) {
      if (ds < -7 || ds > look) d.sides.delete(q.id);
      continue;
    }
    if (ds > 0 && u <= q.u + 0.5 && ds >= 12 && !d.sides.has(q.id)) continue; // (not catching it)
    let side = d.sides.get(q.id);
    if (!side) {
      // the side it's on already (never across its nose), unless there's no room there; level with it, the roomier
      side = Math.abs(off - q.off) > 0.6 ? Math.sign(off - q.off) : q.off > 0 ? -1 : 1;
      if (Math.abs(q.off + side * 4.6) > edge) side = -side;
      d.sides.set(q.id, side);
    }
    want = q.off + side * 4.6;
    why = "pass";
    if (ds > 0 && ds < 9) gapU = Math.min(gapU, q.u + (ds - 5) * 0.6);
  }
  d.laneT = clamp(want, -edge, edge);
  d.lane += clamp(d.laneT - d.lane, -6 * dt, 6 * dt);
  if (gapU < vT && Math.abs(off - d.laneT) > 1.5) vT = Math.max(8, gapU); // (not round it yet: don't run into it)

  // steer for a point ahead in the lane (as the autopilot does, its line moved across)
  const ld = 9 + Math.abs(u) * 0.42, p = T.at(s + ld, {});
  const tx = p.x + p.rx * d.lane, tz = p.z + p.rz * d.lane;
  const ang = wrapPi(Math.atan2(tx - c.x, tz - c.z) - c.yaw);
  const W = S.a + S.b, dl = Math.atan((2 * W * Math.sin(-ang)) / ld);
  o.steer = clamp(dl / lockOf(S, Math.abs(u)) + (oops ? Math.sin(ctx.t * 5) * 0.25 * d.oopsK : 0), -1, 1);
  // (feeding the power in out of a tight one, as a driver does: full throttle on full lock slides a drift car wide)
  o.thr = (u < vT - 0.5 ? 1 : u < vT ? 0.4 : 0) * (1 - 0.6 * clamp(Math.abs(o.steer) - 0.25, 0, 0.75) / 0.75);
  o.brake = u > vT + 1.5 ? clamp((u - vT) / 6, 0.2, 1) : 0;
  // facing the wrong way (spun): round, on the throttle, no brakes
  if (Math.abs(ang) > 2.2 && u < 6) (o.steer = ang > 0 ? -1 : 1), (o.thr = 0.7), (o.brake = 0);
  o.handbrake = false;
  o.boost = false;
  return o;
}

/**
 * Whether driver d spends its item now: after its level's beat, when it helps (a rocket with a car within reach
 * ahead, a slick or a pulse with one close, nitro on a straight, a shield at once), else 12 s on anyway.
 */
export function npcUseItem(d, c, T, ctx) {
  if (!d.item || ctx.t < d.itemAt) return false;
  const L = T.length, s = c.s ?? 0, late = ctx.t > d.itemAt + 12;
  const gap = (q) => {
    const ds = ahead(s, q.s, L);
    return ds > L / 2 ? ds - L : ds; // (+ ahead, − behind)
  };
  switch (d.item) {
    case "rocket":
      return late || ctx.cars.some((q) => gap(q) > 3 && gap(q) < KIT.rocketReach * 0.8);
    case "slick":
      return late || ctx.cars.some((q) => gap(q) < -8 && gap(q) > -45);
    case "pulse":
      return late || ctx.cars.some((q) => Math.abs(gap(q)) < KIT.pulseR * 0.8);
    case "nitro": {
      const i = Math.round(s / T.step) % T.N, V = speedPlan(c.spec, T);
      return late || V[(i + 30) % T.N] > V[i] - 2;
    }
    default:
      return true;
  }
}
