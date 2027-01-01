// Send Sports (UNIVERSE.md §4 "Send Sports"): the maths every sport shares, pure (no DOM, no three.js), so the server
// (game/meta/sports.mjs runs every match) and the browser (a guest's practice match, the view's predictions) step the
// same rules.
//
// A sport module (rules/<id>.js) exports SPORT (its table row) and create(o) → S, step(S, inputs, dt) → events,
// snap(S) → what the clients draw, result(S) → { over, winner, score, line }, liveP(S, pre) → [P(side 0 wins), P(draw)].
//
// Field frame: metres from the field's centre, x across, z along its length, y up. A stadium (stadiums.js) puts it in
// the world. Inputs come in that frame (the client turns its stick by the camera): { x, z, k } with k's bits
// A = 1 (shoot, swing, bowl: hold for power), B = 2 (pass, set, lob), C = 4 (tackle, switch, block), RUN = 8 (sprint),
// THRU = 16 (soccer: a ball into space), SWITCH = 32 (soccer: the next defender).
import { rng } from "../layout.js";
import { pin as clamp, wrapAngle as wrapPi } from "../../helpers.js";
export { round2 as r2 } from "../../helpers.js";
export { wrapPi };
export { clamp };

export { rng };
export const A = 1, B = 2, C = 4, RUN = 8, THRU = 16, SWITCH = 32; // (the last two: soccer's own buttons for what a held or a tapped B does too)
export const G = 9.81;
export const TICK = 1 / 30; // the server steps every match at 30 Hz

/** The NPCs' three levels: how slowly they think (s), how far off they aim (rad), how much power they miss by, their pace, how often they pick the better play, and their fixed rating (odds). */
export const LEVELS = {
  rookie: { id: "rookie", name: "Rookie", react: 0.55, aim: 0.3, power: 0.2, speed: 0.84, smart: 0.45, rating: 850 },
  pro: { id: "pro", name: "Pro", react: 0.3, aim: 0.13, power: 0.1, speed: 0.94, smart: 0.72, rating: 1050 },
  legend: { id: "legend", name: "Legend", react: 0.14, aim: 0.05, power: 0.05, speed: 1, smart: 0.93, rating: 1250 },
};
export const LEVEL_IDS = Object.keys(LEVELS);
/** A human's own touch: aimed by the stick, so only a little noise. */
export const HUMAN = { id: "human", name: "Player", react: 0, aim: 0.035, power: 0.04, speed: 1, smart: 1, rating: 1000 };
export const levelOf = (id) => LEVELS[id] ?? LEVELS.pro;

export const len = (x, z) => Math.hypot(x, z);
/** A normal-ish random number (mean 0, sd 1) from a 0..1 generator. */
export const gauss = (rnd) => (rnd() + rnd() + rnd() + rnd() - 2) * 1.732;

// --- people ----------------------------------------------------------------------------------------------------------
/**
 * The roster: each side's places in order, humans first. `sides` is [[{ key, name }], [...]] (a human's key: the
 * server's player id, or "you" in a practice match); the rest are NPCs at `level`.
 */
export function roster(sides, size, level) {
  return [0, 1].map((s) => {
    const hs = (sides?.[s] ?? []).slice(0, size);
    const out = hs.map((h) => ({ key: String(h.key), name: String(h.name ?? "Player").slice(0, 32), human: true }));
    for (let i = out.length; i < size; i++) out.push({ key: null, name: `${levelOf(level).name} ${NPC_NAMES[(s * 11 + i) % NPC_NAMES.length]}`, human: false });
    return out;
  });
}
export const NPC_NAMES = ["Bolt", "Zap", "Rocket", "Pip", "Nova", "Comet", "Fizz", "Dash", "Glint", "Turbo", "Sprout", "Ziggy", "Blip", "Jet", "Spark", "Mochi", "Echo", "Pixel", "Quark", "Rune", "Vex", "Wisp"];

/** A body on the field: where, how fast, which way, its side and level. */
export function athlete(i, side, place, lvl, x, z) {
  return { i, side, human: place.human, key: place.key, name: place.name, lvl: place.human ? HUMAN : lvl, x, z, y: 0, vx: 0, vz: 0, vy: 0, ry: side ? Math.PI : 0, stam: 1, anim: 0, act: 0, cool: 0, think: 0, plan: null };
}
/** Steps an athlete toward the wish (x, z), |wish| ≤ 1; spec { walk, run, accel, turn }; returns its speed. */
export function moveAthlete(a, wx, wz, sprint, dt, spec) {
  const m = Math.min(1, len(wx, wz));
  const fast = sprint && a.stam > 0.05;
  const top = m * (fast ? spec.run : spec.walk) * a.lvl.speed * (a.slow ?? 1);
  let tx = 0, tz = 0;
  if (m > 0.02) (tx = (wx / Math.max(m, 1e-6)) * top), (tz = (wz / Math.max(m, 1e-6)) * top);
  if (spec.thrust) {
    // legs with weight in them: so many m/s² to set off, to stop and to turn, fewer the faster you already go
    const dx = tx - a.vx, dz = tz - a.vz, d = len(dx, dz), was = len(a.vx, a.vz);
    const most = (m > 0.02 ? spec.thrust[0] + (spec.thrust[1] - spec.thrust[0]) * Math.min(1, was / spec.run) : spec.thrust[2]) * dt, j = d > most ? most / d : 1;
    a.vx += dx * j;
    a.vz += dz * j;
  } else {
    const k = Math.min(1, (m > 0.02 ? spec.accel : spec.decel ?? spec.accel) * dt);
    a.vx += (tx - a.vx) * k;
    a.vz += (tz - a.vz) * k;
  }
  a.x += a.vx * dt;
  a.z += a.vz * dt;
  const sp = len(a.vx, a.vz);
  if (sp > 0.4) a.ry += wrapPi(Math.atan2(a.vx, a.vz) - a.ry) * Math.min(1, (spec.turn ?? 10) * dt);
  a.stam = clamp(a.stam + (fast && m > 0.3 ? -0.11 : 0.07) * dt, 0, 1);
  return sp;
}
/** Turns an athlete to face (x, z). */
export const face = (a, x, z, dt = 1, k = 12) => (a.ry += wrapPi(Math.atan2(x - a.x, z - a.z) - a.ry) * Math.min(1, k * dt));
/** What a body weighs in a collision: 1, a keeper or someone sliding in more, someone off balance less. */
const weightOf = (a) => (a.role === "gk" ? 1.35 : 1) * (a.anim === 3 && a.act > 0 ? 1.3 : 1) * (a.anim === 6 && a.act > 0 ? 0.7 : 1);
/**
 * Bodies that meet (round, `gap` m across): they stand `gap` apart, the lighter giving more ground, and what speed they
 * brought into each other passes between them, so a sprinter who runs into someone is stopped and they are knocked on,
 * two shoulders meet and slide off, and nobody is ever inside anybody. `bounce`: how much of it comes back; `weigh`: who
 * gives way to whom, where it isn't by their build.
 */
export function separate(list, gap, bounce = 0.12, weigh = weightOf) {
  for (let round = 0; round < 2; round++) // (twice: a crowd round the ball settles)
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const p = list[i], q = list[j], dx = q.x - p.x, dz = q.z - p.z, d = len(dx, dz);
        if (d >= gap || d < 1e-6) continue;
        const mp = weigh(p), mq = weigh(q), over = (gap - d) / (mp + mq), ux = dx / d, uz = dz / d;
        p.x -= ux * over * mq;
        p.z -= uz * over * mq;
        q.x += ux * over * mp;
        q.z += uz * over * mp;
        const into = (p.vx - q.vx) * ux + (p.vz - q.vz) * uz;
        if (round || !(into > 0)) continue;
        const k = ((1 + bounce) * into) / (mp + mq);
        p.vx -= ux * k * mq;
        p.vz -= uz * k * mq;
        q.vx += ux * k * mp;
        q.vz += uz * k * mp;
      }
}
/** The wish toward (x, z): full tilt far off, easing in over `ease` m. */
export function seek(a, x, z, ease = 2.5) {
  const dx = x - a.x, dz = z - a.z, d = len(dx, dz);
  if (d < 0.25) return [0, 0];
  const k = Math.min(1, d / ease);
  return [(dx / d) * k, (dz / d) * k];
}
export function nearest(list, x, z, pred = () => true) {
  let best = null, bd = Infinity;
  for (const a of list) {
    if (!pred(a)) continue;
    const d = (a.x - x) ** 2 + (a.z - z) ** 2;
    if (d < bd) (bd = d), (best = a);
  }
  return best;
}

// --- balls -----------------------------------------------------------------------------------------------------------
export const ball = (x = 0, y = 0.11, z = 0) => ({ x, y, z, vx: 0, vy: 0, vz: 0, spin: 0 });
/**
 * One step of a ball: gravity, air drag (`drag` per m/s), a bounce off the ground (`rest` of the speed back up,
 * `grip` of the speed along kept), rolling (`roll` per s), a sideways curve from `spin`. Returns "bounce" or null.
 */
export function ballStep(b, dt, o) {
  const g = o.g ?? G, r = o.r ?? 0.11, vy0 = b.vy;
  b.vy -= g * dt;
  const sp = Math.hypot(b.vx, b.vy, b.vz);
  const dk = Math.max(0, 1 - (o.drag ?? 0.01) * sp * dt);
  b.vx *= dk;
  b.vy *= dk;
  b.vz *= dk;
  if (b.spin && b.y > r + 0.02) {
    // a curve across the flight
    const h = Math.hypot(b.vx, b.vz) || 1;
    b.vx += (b.vz / h) * b.spin * dt;
    b.vz -= (b.vx / h) * b.spin * dt;
    b.spin *= 1 - 0.4 * dt;
  }
  b.x += b.vx * dt;
  b.y += (vy0 * dk + b.vy) * 0.5 * dt; // the step's mean climb: the flight's true parabola (the launch solvers aim by it)
  b.z += b.vz * dt;
  let ev = null;
  const floor = o.floorAt ? o.floorAt(b.x, b.z) : 0;
  if (b.y < floor + r) {
    b.y = floor + r;
    if (b.vy < -(o.stick ?? 0.6)) {
      b.vy = -b.vy * (o.rest ?? 0.6);
      b.vx *= o.grip ?? 0.85;
      b.vz *= o.grip ?? 0.85;
      ev = "bounce";
    } else {
      b.vy = 0;
      const k = Math.max(0, 1 - (o.roll ?? 0.4) * dt);
      b.vx *= k;
      b.vz *= k;
      b.spin = 0;
    }
  }
  return ev;
}
/** Launch speeds that carry a ball from (x0, y0, z0) to land at (x1, y1, z1) after `t` s (no drag): [vx, vy, vz]. */
export function lobTo(x0, y0, z0, x1, y1, z1, t, g = G) {
  return [(x1 - x0) / t, (y1 - y0 + 0.5 * g * t * t) / t, (z1 - z0) / t];
}
/**
 * Launch speeds that carry a ball from where it is to (x1, y1, z1) after `t` s through the air as ballStep flies it
 * (gravity and drag `o.drag`): the no-drag answer, corrected by flying it and taking the miss off, a few times.
 */
export function aimLaunch(b, x1, y1, z1, t, o) {
  let v = lobTo(b.x, b.y, b.z, x1, y1, z1, t, o.g ?? G);
  const dt = 1 / 60;
  for (let k = 0; k < 6; k++) {
    const p = { x: b.x, y: b.y, z: b.z, vx: v[0], vy: v[1], vz: v[2], spin: 0 };
    for (let s = 0; s < Math.round(t / dt); s++) ballStep(p, dt, { ...o, floorAt: () => -1e9 });
    const ex = x1 - p.x, ey = y1 - p.y, ez = z1 - p.z;
    if (Math.abs(ex) + Math.abs(ey) + Math.abs(ez) < 0.02) break;
    v = [v[0] + ex / t, v[1] + ey / t, v[2] + ez / t];
  }
  return v;
}
/** The first time (s) an athlete at speed `sp` can reach a ball rolling straight on (no friction), and where. */
export function intercept(a, b, sp, maxT = 4) {
  for (let t = 0; t <= maxT; t += 0.1) {
    const x = b.x + b.vx * t, z = b.z + b.vz * t;
    if (len(x - a.x, z - a.z) <= sp * t + 0.6) return { x, z, t };
  }
  return { x: b.x + b.vx * maxT, z: b.z + b.vz * maxT, t: maxT };
}

// --- input -----------------------------------------------------------------------------------------------------------
/** A human's input this tick, with its presses and releases since the last: { x, z, k, down, up, held: { A: s } }. */
export function readInput(h, raw, dt) {
  const k = raw?.k | 0, pk = h.pk | 0;
  h.pk = k;
  const down = k & ~pk, up = ~k & pk;
  h.hold = h.hold ?? { [A]: 0, [B]: 0, [C]: 0 };
  const held = { ...h.hold };
  // a release of A says how long the page saw it held (a shot gauge's power): taken, within a quarter second of ours
  if (up & A && Number.isFinite(raw?.ha)) held[A] = clamp(raw.ha, held[A] - 0.25, held[A] + 0.25);
  for (const bit of [A, B, C]) h.hold[bit] = k & bit ? h.hold[bit] + dt : 0;
  let x = Number(raw?.x) || 0, z = Number(raw?.z) || 0;
  const m = len(x, z);
  if (m > 1) (x /= m), (z /= m);
  return { x, z, k, down, up, held, run: Boolean(k & RUN) };
}
/** The power of a press held `s` seconds: up to full over `full` s, then it overcooks a little (a shot past full is wild). */
export const powerOf = (s, full = 1) => (s <= full ? s / full : Math.max(0.75, 1 - (s - full) * 0.5));

// --- odds ------------------------------------------------------------------------------------------------------------
/** Elo's chance that a side rated `ra` beats one rated `rb`. */
export const eloP = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));
/** A side's rating: its places' mean (humans their own rating, NPCs their level's). */
export function sideRating(places, level, ratings = {}) {
  if (!places.length) return levelOf(level).rating;
  return places.reduce((s, p) => s + (p.human ? ratings[p.key] ?? HUMAN.rating : levelOf(level).rating), 0) / places.length;
}
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
const pois = (l, k) => {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
};
/** Goals still to come at rates la, lb (Poisson) on a lead of `diff`: [P(win), P(draw)] for the side with la. */
export function goalOdds(la, lb, diff) {
  let win = 0, draw = 0;
  for (let i = 0; i <= 12; i++)
    for (let j = 0; j <= 12; j++) {
      const p = pois(la, i) * pois(lb, j), d = diff + i - j;
      if (d > 0) win += p;
      else if (d === 0) draw += p;
    }
  return [win, draw];
}
/** The rates of a goal game's rest: `goals` the pair's mean total for a whole match, `left` the share of it to play, pre: side 0's pre-match chance. */
export function goalRates(goals, left, pre) {
  const w = 0.5 + (clamp(pre, 0.02, 0.98) - 0.5) * 0.9, m = goals * Math.max(0, left);
  return [m * w, m * (1 - w)];
}
/** The chance to win from points (a, b) of a game to `to`, won by `by` (rally scoring), winning each point with p. */
export function raceP(a, b, to, by, p, memo = new Map()) {
  if (a >= to && a - b >= by) return 1;
  if (b >= to && b - a >= by) return 0;
  if (a >= to - 1 && b >= to - 1 && a === b) return (p * p) / (p * p + (1 - p) * (1 - p)); // deuce: two in a row
  const key = a * 1000 + b;
  if (memo.has(key)) return memo.get(key);
  const v = p * raceP(a + 1, b, to, by, p, memo) + (1 - p) * raceP(a, b + 1, to, by, p, memo);
  memo.set(key, v);
  return v;
}
/** A point's chance from a match chance (the inverse of raceP for a race to `to`, by bisection). */
export function pointP(match, to = 11) {
  let lo = 0.3, hi = 0.7;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (raceP(0, 0, to, 2, mid) < match) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** A score race (points, pins, strokes): side 0's lead `lead`, a mean edge per unit still to play `edge` and its sd `sd` per √unit. */
export const marginP = (lead, edge, sd, left) => (left <= 0 ? (lead > 0 ? 1 : lead < 0 ? 0 : 0.5) : normCdf((lead + edge * left) / Math.max(1e-6, sd * Math.sqrt(left))));
/** Clamps a live chance into the picks' range (no side is ever a dead certainty until it's over). */
export const shown = (p) => clamp(p, 0.01, 0.99);
