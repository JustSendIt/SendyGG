// Send Skiing's NPC racers (UNIVERSE.md §4 "Send Skiing"): what a racer presses on a course, as pure maths. The server
// (game/meta/skiing.mjs) skis its NPCs with it on Sendy Universe's own ski physics (meta/ski/ride.js), a page skis a
// playtest with it, and node tests ski every course at every level.
//
// A racer steers for a point ahead on the course's racing line (courses.js xLine), tucks when the skis point where it
// wants to go and the line ahead allows the speed, stands up or snowploughs when it doesn't, and keeps its skis
// straight in the air. In a park event (parkInput) it rides the line of the features and does tricks sized to its air. The levels differ in how hard they tuck, how fast they dare, how close to the inside pole they
// ski and how steady their line is.
import { SKI } from "../meta/ski/ride.js";
import { SLEDS } from "./sled.js";
import { LEGS, RANGE, createLegs, createShooting, shootNpc } from "./nordic.js";
import { SKATE } from "./skate.js";
import { pin as clamp, wrapAngle as wrapPi } from "../helpers.js";

/** The levels (circuit/npc.js NPC_LEVELS's ids): tuck (how hard, 0–1), dare (a share of the line's pace), look (s ahead), inside, wobble (m), react (s after GO). */
export const SKIER_LEVELS = {
  easy: { name: "Easy", tuck: 0, dare: 0.66, look: 0.62, gain: 1.8, inside: 0, wobble: 1.1, react: [0.5, 0.95] },
  normal: { name: "Normal", tuck: 0.55, dare: 0.84, look: 0.56, gain: 2.2, inside: 0.1, wobble: 0.5, react: [0.25, 0.5] },
  hard: { name: "Hard", tuck: 1, dare: 1, look: 0.5, gain: 2.6, inside: 0.2, wobble: 0.12, react: [0.1, 0.25] },
};
export const SKIER_LEVEL_IDS = Object.keys(SKIER_LEVELS);

/**
 * In a park event (courses.js PARK_EVENTS), by level: the most half turns it spins, the flips it adds on a long air, how
 * often it grabs and presses a rail, how often it gets a trick wrong (a half turn too many: a sketchy landing or a fall),
 * how far across the fall line it rides the superpipe (degrees), its aerials (the flips and the most half twists with
 * them), and its moguls (a turn every so many bumps, how far it swings its skis in rad, and the speed it holds in m/s).
 */
export const PARK_LEVELS = {
  easy: { halves: 2, flips: 0, grab: 0.35, press: 0, slip: 0.14, pipe: 48, aerial: [1, 0], mogul: { every: 3, amp: 0.3, v: 7.5 } },
  normal: { halves: 4, flips: 0, grab: 0.7, press: 0.5, slip: 0.08, pipe: 50, aerial: [1, 2], mogul: { every: 2, amp: 0.32, v: 8.5 } },
  hard: { halves: 6, flips: 1, grab: 1, press: 1, slip: 0.04, pipe: 52, aerial: [2, 2], mogul: { every: 2, amp: 0.34, v: 9.5 } },
};
/**
 * On a Nordic course (courses.js NORDIC), by level: `keep` (the legs it won't sprint below), `flat` (the legs it wants
 * before it sprints a flat, not only the climbs and the finish), `tuck` (whether it tucks down the descents), and at a
 * biathlon range how long it takes over a shot (s) and how often it hits (prone).
 */
export const NORDIC_LEVELS = {
  easy: { keep: 0.6, flat: 2, tuck: false, aim: 2.6, hit: 0.62 },
  normal: { keep: 0.35, flat: 2, tuck: true, aim: 2.1, hit: 0.8 },
  hard: { keep: 0.04, flat: 0.55, tuck: true, aim: 1.6, hit: 0.94 },
};
const SPIN = SKI.spinRate, FLIP = SKI.flipRate, TAU = Math.PI * 2; // (the skis' own spin and flip rates, rad/s)

/** A racer of a level: its own reaction to GO and its own wander (and, in a park, its own luck: `random`). */
export function createSkier(level = "normal", random = Math.random) {
  const L = SKIER_LEVELS[level] ?? SKIER_LEVELS.normal;
  return { L, level, P: PARK_LEVELS[level] ?? PARK_LEVELS.normal, N: NORDIC_LEVELS[level] ?? NORDIC_LEVELS.normal, legs: createLegs(), range: 0, shots: 0, aim: 0, shoot: null, random, react: L.react[0] + random() * (L.react[1] - L.react[0]), phase: random() * 40, bias: (random() - 0.5) * L.wobble, t: 0, side: random() < 0.5 ? 1 : -1, air: null, was: true };
}

/**
 * What racer d presses now: { steer, fwd, jump, grab } for ride.step (s: the ride's state; K: courses.js courseOf).
 * Past the finish it snowploughs to a stop in the corral.
 */
export function skierInput(d, s, K, dt, out = {}) {
  d.t += dt;
  out.jump = out.grab = false;
  if (!s.onSnow || s.crash > 0) return (out.steer = 0), (out.fwd = 0), out;
  const v = Math.hypot(s.vx, s.vz), L = d.L;
  if (s.z >= K.L) {
    // home: skis down the corral's middle, ploughing
    const err = wrapPi(Math.atan2(K.cx(s.z + 20) - s.x, 20) - s.heading);
    return (out.steer = clamp(-err * 2, -1, 1)), (out.fwd = v > 1 ? -1 : 0), out;
  }
  // a kicker or a drop coming: the skis point at the line where it lands (no steering in the air)
  let look = clamp(v * L.look, 7, 30);
  for (let k = 0; k < K.kickers.length; k++) {
    const dz = K.kickers[k].z - s.z;
    if (dz > -1 && dz < Math.max(14, v * 0.7)) look = Math.max(look, dz + v * 1.25);
  }
  const zt = s.z + look;
  // (head to head: the course on its own side of the start)
  const xt = K.xLine(zt, L.inside, K.lanes ? (d.lane ??= s.x > K.cx(s.z) ? 1 : 0) : 0) + d.bias + Math.sin(d.t * 0.8 + d.phase) * L.wobble * 0.5;
  const err = wrapPi(Math.atan2(xt - s.x, look) - s.heading);
  out.steer = clamp(-err * L.gain, -1, 1);
  const cap = K.paceAt(s.z + v * 0.7) * L.dare;
  out.fwd = v < 6.5 ? 1 : v > cap + 3 ? -1 : v > cap ? 0 : Math.abs(err) < 0.2 ? L.tuck : 0;
  return out;
}

/** Room on the hill, m: two skiers' middles shoulder to shoulder, how far ahead one looks, how far aside it goes for another. */
const RA = {};
export const ROOM = { body: 0.95, ahead: 7, side: 1.6, most: 2 };
/**
 * Racer d's line, moved aside for whoever is just ahead of it or beside it (list: where the others are, { x, z }), back
 * to its own as they clear, and never outside the next gate. It moves `d.bias`, so every way of racing reads it.
 */
export function makeRoom(d, s, K, list, dt) {
  d.own ??= d.bias;
  let want = 0;
  if (K.rink) {
    // (an oval: along the track and across it, not down the hill; a machine wants more room than a skater)
    const M = K.motor ? 1.7 : 1, me = K.rink.locate(s.x, s.z, RA), at = me.d, off = me.off;
    for (const o of list) {
      if (o === s) continue;
      const q = K.rink.locate(o.x, o.z, RA), a = Math.abs(off - q.off), dd = ((q.d - at + K.rink.len * 1.5) % K.rink.len) - K.rink.len / 2;
      if (dd < -1.4 * M || dd > ROOM.ahead * M || a > ROOM.side * M) continue;
      want += (a > 0.04 ? Math.sign(off - q.off) : d.phase > Math.PI ? 1 : -1) * (ROOM.side * M - a) * (1 - Math.max(0, dd) / (ROOM.ahead * M)) * 1.4;
    }
    return (d.aside = (d.aside ?? 0) + (clamp(want, -ROOM.most * M, ROOM.most * M) - (d.aside ?? 0)) * Math.min(1, dt * 3.2));
  }
  for (const o of list) {
    if (o === s) continue;
    const dz = o.z - s.z, dx = s.x - o.x, a = Math.abs(dx);
    if (dz < -1.2 || dz > ROOM.ahead || a > ROOM.side) continue;
    want += (a > 0.04 ? Math.sign(dx) : d.phase > Math.PI ? 1 : -1) * (ROOM.side - a) * (1 - Math.max(0, dz) / ROOM.ahead) * 1.4;
  }
  let lo = -ROOM.most, hi = ROOM.most;
  const g = K.gates.find((q) => q.z > s.z - 0.5);
  if (g && g.z - s.z < 22 && g.w) {
    const line = K.xLine(g.z, d.L.inside, d.lane ?? 0) + d.own, half = g.w / 2 - 1.05;
    (lo = Math.max(lo, Math.min(0, g.x - half - line))), (hi = Math.min(hi, Math.max(0, g.x + half - line)));
  }
  d.aside = (d.aside ?? 0) + (clamp(want, lo, hi) - (d.aside ?? 0)) * Math.min(1, dt * 3.2);
  return (d.bias = d.own + d.aside);
}
/** Two skiers (their rides' states) in each other's space: moved apart, a little of their closing speed taken up. True if they touched. */
export function shoulders(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz);
  if (d >= ROOM.body || !a.onSnow || !b.onSnow || a.rail || b.rail || Math.abs(a.y - b.y) > 1.2) return false;
  const nx = d > 0.02 ? dx / d : 1, nz = d > 0.02 ? dz / d : 0, over = (ROOM.body - d) * 0.3, into = -((a.vx - b.vx) * nx + (a.vz - b.vz) * nz);
  (a.x += nx * over), (a.z += nz * over), (b.x -= nx * over), (b.z -= nz * over);
  if (into > 0) { const k = Math.min(1.2, into * 0.4); (a.vx += nx * k), (a.vz += nz * k), (b.vx -= nx * k), (b.vz -= nz * k); }
  return true;
}

/** Snow machines, side to side: how wide and how long one is, m. */
export const MACHINE = { wide: 1.2, long: 2.9 };
/** How far machine a is to be moved off machine b, the short way out (m; null: they do not touch): { x, z, over }, the way (nx, nz), and how fast they close (into). */
export function flank(a, b) {
  const fx = Math.sin(b.heading ?? 0), fz = Math.cos(b.heading ?? 0), dx = a.x - b.x, dz = a.z - b.z, along = dx * fx + dz * fz, side = dx * fz - dz * fx;
  const deep = MACHINE.wide - Math.abs(side), long = MACHINE.long - Math.abs(along);
  if (deep <= 0 || long <= 0 || Math.abs(a.y - b.y) > 1.1) return null;
  // (the short way out: off its side, or back off its tail)
  const tail = long < deep, k = (tail ? along : side) < 0 ? -1 : 1, nx = (tail ? fx : fz) * k, nz = (tail ? fz : -fx) * k, over = tail ? long : deep;
  return { x: nx * over, z: nz * over, nx, nz, over, tail, into: -((a.vx - b.vx) * nx + (a.vz - b.vz) * nz) };
}

/**
 * On the jump hill (courses.js JUMPS, jump.js), by level: how far before the table's end it takes off (m: `early`), how
 * long into the flight it folds into the V (s: `from`), and how often it lands a telemark.
 */
export const JUMP_LEVELS = {
  easy: { early: [2.2, 6], from: [0.5, 0.9], tele: 0.45 },
  normal: { early: [1.2, 3.6], from: [0.25, 0.55], tele: 0.8 },
  hard: { early: [0.9, 1.9], from: [0.1, 0.3], tele: 0.96 },
};
/** What a jumper presses on hill K ({ fwd, jump } for jump.js jumpStep), J its jump so far. */
export function jumpInput(d, s, K, J, out = {}) {
  const H = K.hill, P = JUMP_LEVELS[d.level] ?? JUMP_LEVELS.normal, pick = ([a, b]) => a + (b - a) * d.random();
  d.jp ??= { early: pick(P.early), from: pick(P.from), tele: d.random() < P.tele };
  out.jump = false;
  out.steer = 0;
  if (J.phase === "inrun") (out.fwd = 1), (out.jump = s.onSnow && s.z >= H.lip - d.jp.early);
  else if (J.phase === "flight") {
    // (the time to the snow: the arc from here, as it would fall with no more lift)
    let y = s.y, z = s.z, vy = s.vy, left = 0;
    while (left < 1 && y > K.heightAt(s.x, z)) (left += 0.02), (vy -= SKI.g * 0.02), (y += vy * 0.02), (z += s.vz * 0.02);
    out.fwd = d.jp.tele && left < 0.32 ? -1 : J.air >= d.jp.from ? 1 : 0;
  } else out.fwd = s.z > K.L ? -1 : 0;
  return out;
}

/**
 * On an ice track (courses.js SLIDES, sled.js), by level: how hard it steers for its line (`kp`) and against a swing
 * (`kd`), how far up the wall it lets the ice carry it (`line`: 1 is where the ice would hold it with no steering at
 * all), how much its hands wander (`noise`), how high on a wall it starts to brake (`brakeAt`, of the wall), and the
 * speed it is happy at (`cap`, a share of what its sled runs clean, sled.js SLEDS.top: over it, a touch of brake).
 */
export const SLED_LEVELS = {
  easy: { kp: 0.8, kd: 0.9, line: 0.8, noise: 0.55, brakeAt: 0.6, slack: 0.82, cap: 0.8 },
  normal: { kp: 0.9, kd: 0.6, line: 0.8, noise: 0.3, brakeAt: 0.78, slack: 0.93, cap: 0.92 },
  hard: { kp: 0.7, kd: 0.45, line: 0.7, noise: 0.08, brakeAt: 2, slack: 1, cap: 2 },
};
/** What a slider presses on track K ({ steer, fwd } for sled.js): it runs the sled off the block, then holds the line the ice asks for. */
export function sledInput(d, s, K, dt, out = {}) {
  const C = K.chute, N = SLED_LEVELS[d.level] ?? SLED_LEVELS.normal, v = Math.hypot(s.vx, s.vz);
  out.jump = out.grab = false;
  d.form ??= 0.975 + 0.05 * d.random(); // (today's nerve: the speed it's happy at, a little up or down)
  if (s.crash > 0) return (out.steer = 0), (out.fwd = 0), out;
  if (s.z >= K.L) return (out.steer = 0), (out.fwd = -1), out; // home: on the brake
  // where the ice would hold the sled at this speed in the bend just ahead: that far up its outside wall
  const look = clamp(v * 0.22, 1.5, 9), want = clamp((-v * v * K.bend(s.z + look) * C.w * C.w) / (2 * SKI.g * C.wall), -C.w * 0.72, C.w * 0.72) * N.line;
  const du = d.su == null ? 0 : (s.u - d.su) / Math.max(dt, 1e-3);
  d.su = s.u;
  d.wob = (d.wob ?? 0) + ((d.random() - 0.5) * 2 - (d.wob ?? 0)) * Math.min(1, dt * 1.6); // (hands that wander, slowly)
  out.steer = clamp(-(N.kp * (want - s.u) - N.kd * du) + d.wob * N.noise, -1, 1);
  // (the start: a beginner runs it off a little short; on the ice: the brake only when a wall has it too high)
  out.fwd = !s.on ? (d.random() < N.slack ? 1 : 0) : s.wall > N.brakeAt || v > N.cap * d.form * (SLEDS[K.sled]?.top ?? 33) ? -1 : 0;
  return out;
}

/**
 * A skater's levels: `off` the line it skates (a share of the track's half width outside its middle: the inside is −),
 * `dare` the share of what the blades hold that it takes a turn at, `keep` the legs it keeps back before it sprints
 * (the last lap has them all), `wob` how far its line wanders (m), `slack` the share of strides it makes.
 */
export const SKATE_LEVELS = {
  easy: { off: 0.3, dare: 0.66, keep: 0.8, wob: 0.5, slack: 0.86 },
  normal: { off: -0.1, dare: 0.8, keep: 0.55, wob: 0.28, slack: 0.95 },
  hard: { off: -0.5, dare: 0.93, keep: 0.25, wob: 0.1, slack: 1 },
};
const SK = {}, SQ = {};
/**
 * What a skater presses on course K's rink (skate.js): { steer, fwd, sprint } for createSkate's step(dt, out, d.legs,
 * out.sprint). It holds its line round the oval, comes into a turn no faster than the blades will hold, and sprints the
 * straights while its legs last. `d.left`: the metres it has left (whoever skates it says); `d.home`: over the line.
 */
export function skateInput(d, s, K, dt, out = {}) {
  const rink = K.rink, N = SKATE_LEVELS[d.level] ?? SKATE_LEVELS.normal, v = s.v;
  out.jump = out.grab = out.sprint = false;
  d.form ??= 0.975 + 0.05 * d.random(); // (today's nerve)
  if (s.crash > 0) return (out.steer = 0), (out.fwd = 0), out;
  d.wob = (d.wob ?? 0) + ((d.random() - 0.5) * 2 - (d.wob ?? 0)) * Math.min(1, dt * 0.8); // (a line that wanders, slowly)
  const want = clamp(N.off * rink.w + d.wob * N.wob + (d.aside ?? 0), -rink.w + 0.7, rink.w - 0.9), look = Math.max(2.5, v * 0.35);
  const p = rink.at(s.d + look, want, SK), e = Math.atan2(p.x - s.x, p.z - s.z) - s.heading;
  out.steer = clamp(-Math.atan2(Math.sin(e), Math.cos(e)) * 3.2, -1, 1);
  if (d.home) return (out.fwd = v > 4 ? -1 : 0), out; // over the line: easing off, and a slow lap round the oval
  // the fastest the blades hold round what's ahead (braking for it in time)
  let top = 99;
  for (let dl = 0; dl <= 16; dl += 4) {
    const q = rink.at(s.d + dl, want, SQ);
    if (q.k > 0) top = Math.min(top, Math.sqrt((SKATE.grip * N.dare * d.form) / q.k + 2 * SKATE.stop * 0.8 * dl));
  }
  out.fwd = v > top ? -1 : v > top - 0.25 ? 0 : d.random() < N.slack ? 1 : 0;
  const legs = d.legs;
  out.sprint = out.fwd > 0 && v < top - 0.4 && !legs.blown && ((d.left ?? Infinity) < rink.len * 0.85 ? legs.e > 0.06 : legs.e > N.keep);
  return out;
}

/**
 * What a Nordic racer presses: it skis the track's middle, pushes all the way, sprints the climbs and the finish (and
 * the flats, with legs to spare), tucks down the descents, and at a biathlon range stops on the mat and shoots.
 * `out.shot`: it fired this step (`out.hit`: and knocked a target down: counted in `d.shoot`). `out.sprint`: it wants
 * to sprint; whoever skis it steps it with nordic.js nordicStep(ride, d.legs, dt, out, out.sprint).
 */
export function nordicInput(d, s, K, dt, out = {}) {
  d.t += dt;
  out.jump = out.grab = out.shot = out.hit = out.rocket = out.sprint = false;
  d.shoot ??= createShooting(K);
  if (!s.onSnow || s.crash > 0) return (out.steer = 0), (out.fwd = 0), out;
  const v = Math.hypot(s.vx, s.vz), N = d.N;
  const look = clamp(v * 0.9, 6, 22), err = wrapPi(Math.atan2(K.xLine(s.z + look) + d.bias * 0.6 - s.x, look) - s.heading);
  out.steer = clamp(-err * 2.4, -1, 1);
  if (s.z >= K.L) return (out.fwd = v > 1 ? -1 : 0), out; // home: ploughing to a stop
  // a range: brake for its mat, stand on it and shoot, ski on
  const r = K.ranges[d.range];
  if (r) {
    const dz = r.z - s.z;
    if (dz < -RANGE.mat || d.shots >= RANGE.shots) (d.shoot[r.i].done = true), (d.range += 1), (d.shots = 0), (d.aim = 0);
    else if (Math.abs(dz) < RANGE.mat - 0.5 && v < RANGE.stop) {
      out.fwd = -1;
      out.steer = 0;
      d.aim ||= N.aim * (0.75 + 0.5 * d.random());
      // (standing is the harder of the two)
      if ((d.aim -= dt) <= 0) (out.shot = true), (out.hit = d.random() < N.hit * (r.kind === "standing" ? 0.88 : 1)), shootNpc(d.shoot[r.i], d.t, out.hit), (d.shots += 1), (d.aim = 0);
      return out;
    } else if (dz < 4 + v * v * 0.16) return (out.fwd = v > 2 ? -1 : dz > 0 ? 1 : -1), out;
  }
  // the legs: a sprint up the climbs and to the line, and along a flat with legs to spare; never down a descent
  const e = d.legs.e, climbing = s.vy > 0.2, home = s.z > K.L - 70;
  if (d.sprinting) d.sprinting = e > (home ? 0.02 : climbing ? N.keep : N.flat - 0.2) && v < LEGS.sprintV + 1.5;
  else d.sprinting = v < LEGS.sprintV + 0.5 && (home ? e > 0.05 : climbing ? e > N.keep + 0.15 : e > N.flat);
  out.fwd = !N.tuck && !d.sprinting && v > LEGS.sprintV + 0.5 ? 0 : 1; // (a beginner stands up down the descents)
  out.sprint = d.sprinting;
  return out;
}

/** How long an air that starts now lasts (s): the arc from here down to the snow (K.heightAt), half a second at least. */
function airTime(s, K) {
  let x = s.x, y = s.y, z = s.z, vy = s.vy;
  for (let t = 0.05; t < 6; t += 0.05) {
    x += s.vx * 0.05;
    z += s.vz * 0.05;
    vy -= SKI.g * 0.05;
    y += vy * 0.05;
    if (t > 0.3 && y <= K.heightAt(x, z)) return t;
  }
  return 6;
}
/**
 * What a park rider presses now ({ steer, fwd, jump, grab } for ride.step): down the line of the features, standing (a
 * tuck overshoots a landing); on a rail it keeps its balance and may press; in the air it does the trick it chose as it
 * left the snow, sized to the air it has (spins in half turns, a flip on a long one, a grab), and lets go in time to
 * land; in the superpipe it rides wall to wall and turns back in off each one.
 */
export function parkInput(d, s, K, dt, out = {}) {
  d.t += dt;
  out.jump = out.grab = false;
  out.steer = out.fwd = 0;
  const P = d.P, v = Math.hypot(s.vx, s.vz), flying = !s.onSnow && !s.rail;
  if (s.crash > 0) return (d.air = null), (d.was = true), out;
  if (s.z >= K.L) {
    const err = wrapPi(Math.atan2(K.cx(s.z + 20) - s.x, 20) - s.heading);
    return (out.steer = s.onSnow ? clamp(-err * 2, -1, 1) : 0), (out.fwd = s.onSnow && v > 1 ? -1 : 0), (d.was = s.onSnow), out;
  }
  if (s.rail) {
    // on a rail or a box: balance, and a press held if it has one in it
    out.steer = clamp(-s.bal * 3, -1, 1);
    if (d.press == null) d.press = d.random() < P.press ? (d.random() < 0.5 ? 1 : -1) : 0;
    out.fwd = d.press;
    return (d.was = false), (d.air = null), out;
  }
  d.press = null;
  if (flying) {
    if (d.was || !d.air) {
      // leaving the snow: the trick for this air
      const tau = airTime(s, K), room = Math.max(0, tau - 0.65); // (done with time to spare: the skis settle square)
      const aerial = Boolean(K.def.flips); // (aerials: the flips first, the twists with them)
      let halves = Math.min(aerial ? P.aerial[1] : P.halves, Math.floor((room * SPIN) / Math.PI));
      if (halves > 1 && d.random() < 0.45) halves -= 1 + (d.random() < 0.4 ? 1 : 0); // (not its biggest every time)
      if (s.vert && halves % 2 === 0) halves = Math.max(1, halves - 1); // (off the pipe's wall: turned back in)
      const flips = aerial ? Math.min(P.aerial[0], Math.floor(((room - 0.15) * FLIP) / TAU)) : P.flips && !s.vert && room > TAU / FLIP + 0.5 && d.random() < 0.6 ? 1 : 0;
      if (d.random() < P.slip && tau > 0.8) halves += 1;
      d.air = { t: 0, tau, halves: Math.max(0, halves), flips, flipDir: (d.jumps = (d.jumps ?? 0) + 1) % 2 ? -1 : 1, dir: s.vert ? -Math.sign(s.x - K.cx(s.z)) || 1 : d.random() < 0.5 ? 1 : -1, grab: tau > 1.1 && d.random() < P.grab };
    }
    const A = d.air;
    A.t += dt;
    if (Math.abs(s.spin) < A.halves * Math.PI - 0.3) out.steer = A.dir;
    if (A.flips && Math.abs(s.flip) < A.flips * TAU - 0.35) out.fwd = A.flipDir; // (one way, then the other: two airs are never the same trick)
    out.grab = A.grab && A.t > 0.15 && A.t < A.tau - 0.5;
    return (d.was = false), out;
  }
  // on the snow
  if (!d.was && K.pipe) d.side = s.x - K.cx(s.z) > 0 ? -1 : 1; // (down off a wall: across to the other one)
  d.was = true;
  d.air = null;
  const inPipe = K.pipe && s.z > K.pipe.from + 30 && s.z < K.pipe.to - 40;
  if (inPipe) {
    const l = s.x - K.cx(s.z);
    if (Math.abs(l) > 15.5) d.side = l > 0 ? -1 : 1;
    out.steer = clamp(-wrapPi((d.side * P.pipe * Math.PI) / 180 - s.heading) * 2.4, -1, 1);
    out.fwd = v < 6.5 ? 1 : 0;
    return out;
  }
  if (K.bumps && K.bumpAt(s.z + 2) && K.bumpAt(s.z + 9)) {
    // moguls: a turn every bump or two, the skis swung across the fall line and back, at a speed it can hold
    const M = P.mogul, side = Math.floor(s.z / (K.bumps.every * M.every)) & 1 ? 1 : -1;
    const want = side * M.amp + clamp((K.xLine(s.z + 8) - s.x) * 0.07, -0.25, 0.25);
    out.steer = clamp(-wrapPi(want - s.heading) * 3.2, -1, 1);
    out.fwd = v < 6.5 ? 1 : v > M.v + 1.5 ? -1 : v > M.v ? -0.45 : 0;
    return out;
  }
  const look = clamp(v * 0.6, 8, 26), err = wrapPi(Math.atan2(K.xLine(s.z + look) - s.x, look) - s.heading);
  out.steer = clamp(-err * 2.4, -1, 1);
  out.fwd = v < 6.5 || (K.pipe && s.z < K.pipe.from + 30) ? 1 : K.bumps && v > P.mogul.v + 1.5 ? -1 : 0; // (tucked down the drop-in to a pipe: speed for the first wall; moguls: held back for the airs)
  // a gap rail ahead: the hop onto it
  for (const r of K.rails) if (r.prof === "gap" && r.z - s.z > 0 && r.z - s.z < v * 0.3 && Math.abs(s.x - r.pts[0].x) < 0.8) out.jump = true;
  return out;
}
