// Send Royale's rules, shared by the page and the match server (game/meta/royale-match.mjs): the match's clock, the
// rocket's line over the island, the drop, the zone and what being outside it costs. Pure.
//
//   const plan = matchPlan(seed, map)     { rocket, zone: [{ x, z, r, t0, t1 }…], end }
//   zoneAt(plan, t)                       { x, z, r, next: { x, z, r } | null, phase, shrinking, until }
//   outsideDps(secondsOut)                1 a second at first, faster the longer you stay out (20 at most, by ~40 s)
//   rocketAt(plan, t)                     { x, y, z, ry, over } where the rocket is (over: over the island, you may jump)
import { mulberry } from "../../helpers.js";

export const ROYALE = {
  players: 100,
  matchMs: 30 * 60_000, // the clock: the most health and shield left wins when it runs out
  tickHz: 30,
  sendHz: 15,
  health: 100,
  shield: 100,
  lobbyMs: 60_000, // how long a forming match waits for people before computer players fill it
  minLobbyMs: 15_000, // and at least this (so a party can come in together)
  teams: { solo: 1, duo: 2, squad: 4 },
};
export const MODES = Object.keys(ROYALE.teams);

/**
 * A vehicle in a match (owner, 2026-12-27): riding it is worth a shield of `shield` damage, taken before yours; at nothing it
 * breaks down for good and catches fire, and `fuse` s later it goes up: everyone within `blast` m loses `hurt` health.
 */
export const VEHICLE = { shield: 100, fuse: 30, blast: 10, hurt: 50 };
/** Each kind's body, half its width and length, and its height: solid to you on foot (you walk round it, not through), and a
 *  shot's mark while it's ridden; and a chest's (loot3d.js). */
export const HULL = { bike: [0.22, 0.85, 1], moto: [0.3, 0.95, 1.1], atv: [0.55, 0.95, 1.1], sled: [0.5, 1.35, 1.1], jetski: [0.5, 1.4, 1], car: [0.92, 2.15, 1.35], chest: [0.56, 0.38, 0.95] };
/** The drop: from the rocket, free fall (the reentry's fireball the first part of it), then a glider to the ground. */
export const DROP = {
  rocketY: 1500, // m over the sea
  deckY: -10.4, // m from the rocket's middle down to the glass floor under its belly, where everyone rides (and every fall starts)
  rocketSpeed: 70, // m/s
  rocketLead: 9, // s from the start before the rocket is over the island's edge
  fall: { terminal: 62, dive: 92, steer: 26, gravity: 25 }, // m/s, m/s (looking straight down), m/s across, m/s² (free fall)
  fireballFrom: 1400, fireballTo: 650, // m: the fireball burns between these heights (on the way down through them)
  glideAt: 110, // m over the ground the glider opens by itself (or earlier, on a key)
  glide: { sink: 9, speed: 19 }, // m/s down, m/s across
  stowAt: 10, // m over the ground: higher than this, an open glider can be put away (you fall on), and opened again
  stows: 12, // times in one drop
  doors: 1.4, // s the last of those aboard take to go once the ship is off the island: one after another, not a heap
};

/** May a glider be put away at `up` m over the ground, after `n` times already? (The page and the server both ask.) */
export const canStow = (up, n = 0) => up > DROP.stowAt && n < DROP.stows;

/**
 * How far off (m across) you can still come down from `up` m over the ground, falling at `vy` m/s:
 * fall: steering all the way, the glider opening by itself; glide: the glider open from now on.
 */
export function reachFrom(up, vy = 8) {
  const F = DROP.fall, G = DROP.glide, h = Math.max(0, up), glide = (h / G.sink) * G.speed;
  const drop = Math.max(0, h - DROP.glideAt), tc = Math.max(0, (F.terminal - vy) / F.gravity), dc = vy * tc + (F.gravity / 2) * tc * tc;
  const t = drop > dc ? tc + (drop - dc) / F.terminal : (Math.sqrt(vy * vy + 2 * F.gravity * drop) - vy) / F.gravity;
  return { fall: F.steer * Math.max(0, t - 0.4) + (Math.min(h, DROP.glideAt) / G.sink) * G.speed, glide }; // (0.4 s: the steer coming on)
}

/** The zone: its circles' radii (m) and each phase's wait and shrink (s), from when the rocket sets off. */
export const ZONE = {
  first: 90, // s: the first circle shows
  radii: [1650, 1150, 800, 540, 350, 210, 120, 55, 0],
  waits: [210, 150, 120, 100, 80, 70, 60, 50],
  shrinks: [150, 120, 100, 80, 70, 60, 50, 80],
  maxDps: 20,
};

/** Health a second outside the zone after `s` seconds out (it eases back once you're in: royale-match.mjs). */
export const outsideDps = (s) => Math.min(ZONE.maxDps, 1 + 0.08 * Math.max(0, s) ** 1.5); // (10 s out costs about 20, 20 s about 75)

/** The match's plan from its seed and island: the rocket's line, and each circle down to the end point. */
export function matchPlan(seed, map) {
  const rand = mulberry((seed ^ 0x2f6b1a37) >>> 0);
  const [cx, cz] = map.center;
  // the rocket: across the island on a random line, a little off its middle
  const a = rand() * Math.PI * 2, off = (rand() * 2 - 1) * 500, ux = Math.cos(a), uz = Math.sin(a), px = -uz, pz = ux;
  const half = 2300, ox = cx + px * off, oz = cz + pz * off;
  const from = [ox - ux * half, oz - uz * half], to = [ox + ux * half, oz + uz * half];
  const ms = ((2 * half) / DROP.rocketSpeed) * 1000;
  // where the island is under the line: from its first land to its last (you may jump between; at the last, everyone goes)
  let jumpFrom = null, jumpTo = null;
  for (let k = 0; k <= 200; k++) {
    const t = k / 200, x = from[0] + (to[0] - from[0]) * t, z = from[1] + (to[1] - from[1]) * t;
    if (map.heightAt(x, z) > 0) { jumpFrom ??= t; jumpTo = t; }
  }
  jumpFrom = Math.max(0, (jumpFrom ?? 0.3) - 0.03);
  jumpTo = Math.min(1, (jumpTo ?? 0.7) + 0.01);
  // the end: anywhere on land, a little inland
  let end = null;
  for (let k = 0; k < 400 && !end; k++) {
    const r = Math.sqrt(rand()) * map.minCoast * 0.85, t = rand() * Math.PI * 2, x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
    if (map.heightAt(x, z) > 3 && map.heightAt(x, z) < 120) end = [x, z];
  }
  end ??= [cx, cz];
  // each circle inside the last, moving toward the end
  const zone = [];
  let x = cx + (rand() * 2 - 1) * 150, z = cz + (rand() * 2 - 1) * 150, t = ZONE.first;
  zone.push({ x, z, r: ZONE.radii[0], t0: 0, t1: t });
  for (let k = 1; k < ZONE.radii.length; k++) {
    const room = ZONE.radii[k - 1] - ZONE.radii[k], dx = end[0] - x, dz = end[1] - z, d = Math.hypot(dx, dz);
    const step = k === ZONE.radii.length - 1 ? d : Math.min(d, room * (0.55 + rand() * 0.45));
    if (d > 0) (x += (dx / d) * step), (z += (dz / d) * step);
    const t0 = t + ZONE.waits[k - 1], t1 = t0 + ZONE.shrinks[k - 1];
    zone.push({ x, z, r: ZONE.radii[k], t0, t1 });
    t = t1;
  }
  return { seed, rocket: { from, to, y: DROP.rocketY, ms, jumpFrom, jumpTo }, zone, end };
}

/** The zone at t (s since the rocket set off): the circle now, the next, the phase and when it next changes. */
export function zoneAt(plan, t) {
  const Z = plan.zone;
  if (t < ZONE.first) return { x: Z[0].x, z: Z[0].z, r: Z[0].r, next: null, phase: 0, shrinking: false, until: ZONE.first };
  for (let k = 1; k < Z.length; k++) {
    const A = Z[k - 1], B = Z[k], wait0 = A.t1;
    if (t < B.t0) return { x: A.x, z: A.z, r: A.r, next: { x: B.x, z: B.z, r: B.r }, phase: k, shrinking: false, until: B.t0 };
    if (t < B.t1) {
      const f = (t - B.t0) / (B.t1 - B.t0);
      return { x: A.x + (B.x - A.x) * f, z: A.z + (B.z - A.z) * f, r: A.r + (B.r - A.r) * f, next: { x: B.x, z: B.z, r: B.r }, phase: k, shrinking: true, until: B.t1 };
    }
    void wait0;
  }
  const L = Z[Z.length - 1];
  return { x: L.x, z: L.z, r: L.r, next: null, phase: Z.length, shrinking: false, until: Infinity };
}

/** The rocket at t (s since it set off): where it is, which way it faces, and whether you may jump (over the island). */
export function rocketAt(plan, t) {
  const R = plan.rocket, f = Math.max(0, Math.min(1, (t * 1000) / R.ms));
  const x = R.from[0] + (R.to[0] - R.from[0]) * f, z = R.from[1] + (R.to[1] - R.from[1]) * f;
  return { x, y: R.y, z, ry: Math.atan2(R.to[0] - R.from[0], R.to[1] - R.from[1]), f, over: f >= R.jumpFrom && f <= R.jumpTo, gone: f > R.jumpTo };
}

/** Is (x, z) inside the zone now? */
export const insideZone = (z, x, zz) => Math.hypot(x - z.x, zz - z.z) <= z.r;
