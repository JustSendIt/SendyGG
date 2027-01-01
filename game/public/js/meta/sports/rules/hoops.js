// Send Hoops (pure): basketball on a real court (28 × 15 m, rims at 3.05 m, the three-point arc at 6.75 m, 6.6 m in
// the corners), 5 a side as the professionals play it, four 3-minute quarters (ends changed at the half), a 24-second shot clock, a throw-in to
// start every quarter, two and three pointers, rebounds off the rim and the board, inbounds after a basket, out of bounds and shot-clock
// turnovers, one-minute overtimes until someone wins. No fouls or free throws (an arcade call).
//
// The ball in (owner, 2026-12-11: "make sure users always start with the ball to throw it in so users never get stuck not
// being able to grab the ball"): a person's side starts the game and every quarter with it (two sides of people: in
// turn), and a person takes it at the line: stood with it overhead, the stick along the line and picking the mate, any
// press throws it, and it's thrown for you after THROW_S. Your side's only person goes with the ball to whoever catches
// it. One a side just steps on with it. A loose ball is never lost: A reaches for it (GRAB), and one nobody gets to for
// LOOSE_S is the nearest player's.
// Humans (owner, 2026-12-01: "easily pick up the basketball and start dribbling with it and space to pass and long
// press space to shoot with a shot power gauge"): run over a loose ball (within PICKUP) and it's yours, dribbled at
// your pace (a crossover when you cut hard). With it, A tapped (under TAP) passes to the marked mate (the one you face,
// else the most open: snap's `tg`), A held fills the shot gauge and letting go shoots with that power: the distance sets
// the gauge's sweet spot (sweetSpot), short of it the ball falls short, past it it comes off the backboard; sprinting
// close in it's a dunk. B passes too, C spins past your man; without it, A goes for a steal, C jumps to block, B
// switches to the mate nearest the ball. NPCs play man-to-man (or the sets on the call card).
import { A, B, C, G, aimLaunch, wrapPi, athlete, ball, ballStep, clamp, face, len, levelOf, lobTo, marginP, moveAthlete, nearest, r2, readInput, roster, seek, separate, shown } from "../core.js";
import { mulberry } from "./goalgame.js";
import { size as speedOf, toward } from "./hand.js";

export const SPORT = {
  id: "hoops", name: "Send Hoops", emoji: "🏀", sizes: [5, 5], real: 5, minutes: 14, draws: false,
  blurb: "Five a side, four 3-minute quarters, a 24-second shot clock, overtime till someone wins",
  help: { A: "Shoot (let go at the top) · Steal", B: "Pass · Switch player", C: "Spin move · Block", RUN: "Sprint (dunk close in)" },
};
export const COURT = { L: 28, W: 15, hoopZ: 12.425, rimY: 3.05, rimR: 0.225, boardZ: 12.8, three: 6.75, corner: 6.6, cornerZ: 2.99 };
const SPEC = { walk: 4.2, run: 7.4, accel: 9, decel: 10, turn: 13 };
const QUARTER = 180, OT = 60, SHOT_CLOCK = 24, BONUS = 5, FT_LINE = 4.225, BALL = { r: 0.12, g: G, drag: 0.02, rest: 0.84, grip: 0.9, roll: 0.6, stick: 0.5 }; // drag: 0.5 ρ Cd A / m for a 0.62 kg ball
// A team's sets (the call card at the tip and at each break, changeable any time; game/meta/sports.mjs sends each side
// its own): how the offense runs and how the defense guards.
const OFFS = {
  motion: { name: "Motion", tip: "Spread to the spots, move the ball, drive the gaps" },
  pnr: { name: "Pick and roll", tip: "A mate sets a screen on the ball's defender: the driver gets a step" },
  iso: { name: "Isolation", tip: "Clear out to the far side: one on one for the ball" },
  three: { name: "Three-point", tip: "Spot up on the arc and let it fly from deep" },
  fast: { name: "Fast break", tip: "Push the pace: run, and shoot early in the clock" },
};
const DEFENSES = {
  man: { name: "Man-to-man", tip: "Everyone guards one: a step off, between him and the hoop" },
  zone: { name: "2-3 zone", tip: "Guard areas near the hoop, close out on the ball: no easy layups, open threes" },
  press: { name: "Full-court press", tip: "Tight on everyone, reaching for steals: turnovers, and open runs past you" },
};
const ZONE = [[-2.6, 5.6], [2.6, 5.6], [-4.6, 1.6], [0, 1.4], [4.6, 1.6]]; // the 2-3's spots (x, out from the baseline)
const PLAN_S = 9; // s: the tip (and each break) wait while a team with a human in it picks its sets
export const TAP = 0.2; // s: a press of A shorter than this is a tap (a pass); held longer it fills the shot gauge
export const GAUGE_S = 1; // s: the gauge from empty to full once the tap window has passed
export const PICKUP = 1.3; // m: a human this close to a loose ball (and under it) has it
export const GRAB = 2.1; // m: …and this close, reaching for it (A held or tapped)
export const THROW_S = 5; // s: the ball at the line in a person's hands, then it's thrown in for them
const LOOSE_S = 5; // s: a loose ball nobody has got to is the nearest player's
/** The shot gauge (0..1) after A has been held `held` seconds. */
export const gaugeOf = (held) => clamp((held - TAP) / GAUGE_S, 0, 1);
/** The gauge's sweet spot for a shot from `d` metres: its middle and half its width (wider close in). */
export const sweetSpot = (d) => [clamp(0.22 + d * 0.072, 0.22, 0.95), clamp(0.14 - d * 0.009, 0.06, 0.14)];
const SPOTS = [[0, 7.2], [-6.2, 5.2], [6.2, 5.2], [-6.9, 1.2], [6.9, 1.2]]; // the attack's spots: top, wings, corners (x, meters out from the baseline… as distance from the hoop's z)

export function create({ size = 5, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 1, 5);
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "hoops", size, level, seed, rnd: mulberry(seed), t: 0, period: 1, clock: QUARTER, shotClock: SHOT_CLOCK, ph: "tip", timer: 1.5, score: [0, 0], fouls: [0, 0], ft: null, ath: [], humans: [], ball: ball(0, 2, 0), own: -1, last: -1, poss: -1, shot: null, inbound: null, events: [], over: false, winner: -1 };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      S.ath.push(a);
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0 });
    }
  S.sets = [0, 1].map(() => ({ off: "motion", def: "man" }));
  S.ready = [false, false];
  S.plan = S.humans.length > 0;
  if (S.plan) S.timer = PLAN_S;
  S.first = S.humans.some((h) => h.side === 0) ? 0 : S.humans.length ? 1 : seed & 1; // (who throws in first: a person's side)
  tipLineUp(S);
  return S;
}
/** The side that starts this period with the ball: the people's, when only one side has any; else in turn. */
export function starts(S) {
  const p = [0, 1].map((s) => S.humans.some((h) => h.side === s));
  return p[0] !== p[1] ? (p[0] ? 0 : 1) : (S.first + S.period - 1) % 2;
}
const dirOf = (S, side) => (side === 0 ? 1 : -1) * (S.period <= 2 ? 1 : -1); // side 0 shoots at +z in the first half
const hoopOf = (S, side) => ({ x: 0, z: dirOf(S, side) * COURT.hoopZ });
/** Everyone in place for a period's first throw-in, at halfway: the thrower at the side line with the ball, their mates
 *  spread round them, each with a defender goal-side. */
function tipLineUp(S) {
  const side = starts(S), d = dirOf(S, side), X = COURT.W / 2;
  setInbound(S, side, X, 0);
  const t = S.inbound.taker, mates = S.ath.filter((a) => a.side === side && a.i !== t);
  mates.forEach((a, k) => Object.assign(a, { x: OPEN[k % 4][0] + X, z: OPEN[k % 4][1] * d }));
  const th = S.ath[t];
  Object.assign(th, size1(S) ? { x: X - 1.2, z: -d * 1.5 } : { x: X + 0.45, z: 0 });
  for (const o of S.ath) {
    if (o.side !== side) {
      const man = S.ath.find((a) => a.side === side && a.slot === o.slot) ?? th, gap = man === th ? 3.2 : 2;
      Object.assign(o, { x: clamp(man.x - (man === th ? 2.4 : 0), -X + 0.5, X - 0.5), z: man.z + d * gap });
    }
    Object.assign(o, { vx: 0, vz: 0, y: 0, vy: 0, anim: 0, act: 0, cool: 0, plan: null });
  }
  for (const o of S.ath) o.ry = Math.atan2((o.side === side ? (o === th ? 0 : th.x) : th.x) - o.x, (o.side === side && o === th ? d * 4 : th.z) - o.z);
  S.inbound.held = true;
  inHands(S);
  S.own = -1;
}
const size1 = (S) => S.size === 1;
const OPEN = [[-4.2, -2.6], [-6.4, 2.4], [-9.8, -1.2], [-10.5, 5.2]]; // where mates show for a throw-in, from the line (in from it, along it)
/** The throw-in ball in its taker's hands, up over their head. */
function inHands(S) {
  const a = S.ath[S.inbound.taker];
  if (a) Object.assign(S.ball, { x: a.x + Math.sin(a.ry) * 0.25, y: 2.0, z: a.z + Math.cos(a.ry) * 0.25, vx: 0, vy: 0, vz: 0 });
}
function take(S, a) {
  if (S.own === a.i) return;
  if (S.poss !== a.side) {
    S.shotClock = SHOT_CLOCK;
    S.events.push({ e: "won", side: a.side, by: a.i });
  }
  follow(S, a);
  a.held = 0;
  S.own = a.i;
  S.last = a.i;
  S.poss = a.side;
  S.shot = null;
}
/** The side's only person goes with the ball: whoever has it is who they play (not one who plays by hand: they stay who they are). */
function follow(S, a) {
  const hs = S.humans.filter((h) => h.side === a.side);
  if (hs.length === 1 && !hs[0].hv && hs[0].ath !== a.i) (hs[0].ath = a.i), (hs[0].catch = 0);
}
function loose(S, a, vx, vy, vz) {
  S.own = -1;
  Object.assign(S.ball, { vx, vy, vz });
  if (a) (a.cool = 0.35), (S.last = a.i);
  S.looseT = 0;
}

// --- shooting ----------------------------------------------------------------------------------------------------
function shotValue(S, a) {
  const h = hoopOf(S, a.side), d = len(a.x - h.x, a.z - h.z), fromBase = COURT.L / 2 - Math.abs(a.z);
  return Math.abs(a.x) > COURT.corner && fromBase < COURT.cornerZ ? 3 : d > COURT.three ? 3 : 2;
}
/** A shot: its chance from the distance, the touch (0..1), the nearest defender and a block. */
function shoot(S, a, touch, dunk = false, power = null) {
  const h = hoopOf(S, a.side), d = len(a.x - h.x, a.z - h.z), lv = a.lvl;
  // a human's gauge: the touch is how near the sweet spot it was let go; outside it, short or long whatever the luck
  let off = null;
  if (power != null && !dunk) {
    const [mid, half] = sweetSpot(d), err = power - mid;
    touch = clamp(1 - Math.abs(err) / half, 0, 1);
    if (Math.abs(err) > half) off = { err, long: err > 0 };
  }
  let p = d < 2.3 ? (dunk ? 0.93 : 0.82) : d < COURT.three ? 0.6 - 0.03 * (d - 2.3) : 0.41 - 0.035 * (d - COURT.three);
  p *= 0.55 + 0.45 * clamp(touch, 0, 1);
  if (!a.human) p *= 0.75 + 0.3 * lv.smart;
  const def = nearest(S.ath, a.x, a.z, (o) => o.side !== a.side);
  const dd = def ? len(def.x - a.x, def.z - a.z) : 9;
  if (dd < 1.6) p *= 0.55 + 0.45 * (dd / 1.6);
  const value = shotValue(S, a);
  // a shooting foul: the contact costs the shot some, and free throws come after it (two, three, or one with a make)
  const fouled = def && dd < 1.0 && S.rnd() < (def.human ? 0.12 : 0.15 - 0.12 * def.lvl.smart);
  if (fouled) (p *= 0.55), (S.fouls[def.side] += 1), S.events.push({ e: "foul", by: def.i, on: a.i, shooting: true });
  a.act = dunk ? 0.7 : 0.6;
  a.anim = dunk ? 7 : 10; // (10: a jump shot, both hands up)
  a.vy = dunk ? 4.6 : 3.4;
  // blocked: a defender up in the air close by
  if (def && dd < 1.4 && def.y > 0.3 && S.rnd() < (def.human ? 0.3 : 0.12 + 0.25 * def.lvl.smart)) {
    S.ball.y = 2.6;
    loose(S, a, (S.rnd() - 0.5) * 6, 2, -dirOf(S, a.side) * 4);
    S.events.push({ e: "block", by: def.i, on: a.i });
    return;
  }
  const make = !off && S.rnd() < clamp(p, 0.02, 0.97);
  // the arc: to the rim's middle (a make) or off it (a miss), over the rim by an arch; a gauge let go too soon falls
  // short of the rim (in front of it: off the front rim), too late flies at the backboard above it
  let T = dunk ? 0.35 : 0.75 + d * 0.06, miss = "rim", tx, ty = COURT.rimY + 0.05, tz;
  const ux = (h.x - a.x) / (d || 1), uz = (h.z - a.z) / (d || 1);
  if (make) (tx = h.x), (tz = h.z);
  else if (off && !off.long) {
    const short = Math.min(d - 0.4, -off.err * d * 1.6);
    miss = short < 0.35 ? "front" : "short";
    (tx = h.x - ux * Math.max(short, 0.26)), (tz = h.z - uz * Math.max(short, 0.26)), (ty = short < 0.35 ? COURT.rimY : 0.5);
    if (miss === "short") T *= 1 + Math.min(0.3, -off.err);
  } else if (off) {
    miss = "board";
    (tx = h.x + (a.x - h.x) * 0.04), (tz = Math.sign(h.z) * (COURT.boardZ + 0.05)), (ty = COURT.rimY + 0.35 + Math.min(0.5, off.err * 1.2));
  } else {
    const ang = S.rnd() * 6.283, r = 0.24 + S.rnd() * 0.25;
    (tx = h.x + Math.cos(ang) * r), (tz = h.z + Math.sin(ang) * r);
  }
  const from = { x: a.x + Math.sin(a.ry) * 0.3, y: dunk ? 3.1 : 2.4, z: a.z + Math.cos(a.ry) * 0.3 };
  Object.assign(S.ball, from);
  const [vx, vy, vz] = aimLaunch(S.ball, tx, ty, tz, T, BALL);
  loose(S, a, vx, vy, vz);
  S.shot = { side: a.side, by: a.i, make, value, at: S.t, T, h, fouled: fouled && !off, miss: make ? null : miss };
  S.events.push({ e: "shot", by: a.i, value, dunk, ...(power != null ? { power: Math.round(power * 100) / 100 } : {}) });
}
function pass(S, a, to, hand = null) {
  const lead = 0.35, tx = to.x + to.vx * lead, tz = to.z + to.vz * lead, d = len(tx - a.x, tz - a.z);
  if (hand) Object.assign(S.ball, { x: hand.b[0], y: hand.b[1], z: hand.b[2] });
  const t = hand?.t ?? clamp(d / 11, 0.25, 1.1), [vx, vy, vz] = hand ? hand.v : lobTo(S.ball.x, 1.3, S.ball.z, tx + (S.rnd() - 0.5) * a.lvl.aim * d, 1.3, tz + (S.rnd() - 0.5) * a.lvl.aim * d, t);
  if (!hand) S.ball.y = 1.3;
  loose(S, a, vx, vy, vz);
  a.act = 0.25;
  a.anim = 2;
  // a defender in the lane may pick it off
  for (const o of S.ath)
    if (o.side !== a.side) {
      const ox = to.x - a.x, oz = to.z - a.z, dist = len(ox, oz) || 1, k = clamp(((o.x - a.x) * ox + (o.z - a.z) * oz) / (dist * dist), 0, 1);
      if (k > 0.15 && k < 0.85 && len(a.x + ox * k - o.x, a.z + oz * k - o.z) < 0.7 && S.rnd() < (o.human ? 0.25 : 0.1 + 0.3 * o.lvl.smart)) {
        S.events.push({ e: "steal", by: o.i, on: a.i });
        S.ball.y = 1.2;
        return take(S, o);
      }
    }
  S.events.push({ e: "pass", by: a.i, to: to.i, ...(hand ? { hand: true } : {}) });
  // you go with the ball: the mate it's thrown to is yours now, and steps to it by themself till it's caught (catch)
  const hs = S.humans.filter((h) => h.side === a.side);
  if (hs.find((x) => x.ath === a.i)?.hv || (hs.length === 1 && hs[0].hv)) return; // (by hand you stay who you are)
  if (hs.length === 1 || (hs.some((h) => h.ath === a.i) && !hs.some((h) => h.ath === to.i))) {
    const h = hs.find((x) => x.ath === a.i) ?? hs[0];
    (h.ath = to.i), (h.catch = t + 0.5);
  }
}
function mateFor(S, a, dx, dz, keep = -1) {
  let best = null, bs = -Infinity;
  for (const b of S.ath) {
    if (b.side !== a.side || b === a) continue;
    const ox = b.x - a.x, oz = b.z - a.z, d = len(ox, oz) || 1, open = Math.min(...S.ath.filter((o) => o.side !== a.side).map((o) => len(o.x - b.x, o.z - b.z)), 9);
    const s = len(dx, dz) > 0.3 ? ((ox * dx + oz * dz) / (d * len(dx, dz))) * 10 + open : open * 2 - d * 0.2 + (S.rnd() - 0.5) * (1 - a.lvl.smart) * 6;
    if (s + (b.i === keep ? 0.8 : 0) > bs) (bs = s + (b.i === keep ? 0.8 : 0)), (best = b); // (the mate already marked keeps it when it's close)
  }
  return best;
}
/** A, with the ball loose: a reach for it (GRAB m, a moment), never a swipe that keeps you from picking it up. */
function grab(a) {
  a.reach = 0.35;
  (a.act = 0.3), (a.anim = 3);
}
function steal(S, a) {
  a.act = 0.35;
  a.anim = 3;
  a.cool = 0.6;
  const o = S.own >= 0 ? S.ath[S.own] : null;
  if (!o || o.side === a.side || len(o.x - a.x, o.z - a.z) > 1.4 || (o.spin ?? 0) > 0) return;
  if (S.rnd() < (a.human ? 0.33 : 0.1 + 0.28 * a.lvl.smart) - (o.human ? 0.05 : 0.08 * o.lvl.smart)) {
    S.events.push({ e: "steal", by: a.i, on: o.i });
    take(S, a);
  } else if (S.rnd() < (a.human ? 0.12 : 0.1 - 0.08 * a.lvl.smart)) {
    // a reach-in: the ball out of bounds to them, or two free throws once the side is in the bonus
    S.fouls[a.side] += 1;
    S.events.push({ e: "foul", by: a.i, on: o.i });
    if (S.fouls[a.side] >= BONUS) freeThrows(S, o, 2);
    else turnover(S, o.side, null, Math.sign(o.x || 1) * COURT.W / 2, o.z);
  }
}
/** Free throws for `a`: n shots from the line 4.6 m off the board, the clock stopped, everyone else on the lane or back. */
export function freeThrows(S, a, n) {
  S.ph = "ft";
  S.own = -1;
  S.shot = null;
  const h = hoopOf(S, a.side), d = dirOf(S, a.side);
  S.ft = { by: a.i, side: a.side, left: n, timer: 1.4, wait: 0 };
  let k = 0;
  for (const o of S.ath) {
    if (o === a) (o.x = 0), (o.z = h.z - d * FT_LINE);
    else if (k < 4) (o.x = (k % 2 ? 1 : -1) * 2.6), (o.z = h.z - d * (1.2 + Math.floor(k / 2) * 1.1)), k++;
    else (o.x = (o.slot % 2 ? 1 : -1) * 4), (o.z = h.z - d * 7.8);
    (o.vx = o.vz = 0), (o.y = o.vy = 0);
    o.ry = d > 0 ? 0 : Math.PI;
  }
  Object.assign(S.ball, { x: 0.25, y: 1.1, z: h.z - d * (FT_LINE - 0.4), vx: 0, vy: 0, vz: 0 });
  S.events.push({ e: "ft", by: a.i, n });
}
function shootFt(S, touch, hand = null) {
  const a = S.ath[S.ft.by], h = hoopOf(S, a.side), p = a.human ? 0.5 + 0.42 * clamp(touch, 0, 1) : 0.6 + 0.3 * a.lvl.smart;
  const make = S.rnd() < p, miss = make ? [0, 0] : [Math.cos(S.rnd() * 6.283) * 0.3, Math.sin(S.rnd() * 6.283) * 0.3];
  Object.assign(S.ball, { x: a.x, y: 2.3, z: a.z + Math.sign(h.z - a.z) * 0.3 });
  const [vx, vy, vz] = aimLaunch(S.ball, h.x + miss[0], COURT.rimY + 0.05, h.z + miss[1], 1.0, BALL);
  Object.assign(S.ball, { vx, vy, vz });
  S.ft.left--;
  S.shot = { side: a.side, by: a.i, make, value: 1, at: S.t, T: 1.0, h, ft: true };
  if (hand) inAir(S.ball, hand.m.b, hand.s.v), Object.assign(S.shot, { make: hand.s.make, T: hand.s.T });
  a.anim = 10;
  a.act = 0.6;
}
function turnover(S, side, why, x, z) {
  const scored = S.shot?.done && S.shot.make;
  setInbound(S, side, x, z);
  S.ph = "inbound";
  // (a basket: the ball falls through the net and bounces while its taker comes for it)
  if (scored) S.inbound.drop = 0.9;
  else Object.assign(S.ball, { x: S.inbound.x, y: BALL.r, z: S.inbound.z, vx: 0, vy: 0, vz: 0 });
  if (why) S.events.push({ e: why, side: 1 - side });
}
/** `side` throws in at (x, z), moved to the nearest line and clear of the backboard: who, where, and which way is in. */
function setInbound(S, side, x, z) {
  const X = COURT.W / 2, Z = COURT.L / 2, end = Z - Math.abs(z) < X - Math.abs(x);
  (x = clamp(x, -X, X)), (z = clamp(z, -Z, Z));
  if (end) (z = Math.sign(z || 1) * Z), Math.abs(x) < 2.2 && (x = 2.2 * Math.sign(x || S.ball.x || 1));
  else (x = Math.sign(x || 1) * X), (z = clamp(z, -Z + 1, Z - 1));
  // a person's side: one of them takes it (the only one is moved to the nearest mate, who does)
  const hs = S.humans.filter((h) => h.side === side);
  const taker = hs.length === 1 && hs[0].hv ? S.ath[hs[0].ath] : hs.length > 1 ? hs.map((h) => S.ath[h.ath]).sort((p, q) => len(p.x - x, p.z - z) - len(q.x - x, q.z - z))[0] : nearest(S.ath, x, z, (a) => a.side === side);
  if (hs.length === 1 && taker) hs[0].ath = taker.i;
  Object.assign(S, { own: -1, shot: null, poss: -1, looseT: 0, inbound: { side, x, z, end, nx: end ? 0 : -Math.sign(x), nz: end ? -Math.sign(z) : 0, taker: taker?.i ?? -1, t: 0, held: false, drop: 0 } });
}
/** The throw: to `to` (or the most open mate), and play is on. Alone, they step on with it. */
function throwIn(S, a, to = mateFor(S, a, 0, 0), hand = null) {
  const ib = S.inbound;
  S.ph = "play";
  S.inbound = null;
  S.poss = a.side;
  S.shotClock = SHOT_CLOCK;
  if (!to) {
    (a.x = ib.x + ib.nx * 0.9), (a.z = ib.z + ib.nz * 0.9);
    return take(S, a);
  }
  a.ry = Math.atan2(to.x - a.x, to.z - a.z);
  S.last = a.i;
  pass(S, a, to, hand);
  S.ball.y = Math.max(S.ball.y, 1.9);
}
/** The throw-in, every step: its taker comes to the line, the ball is in their hands, and it's thrown (a person's press, or
 *  for them after THROW_S; an NPC's when they've seen a mate). */
function inboundStep(S, dt) {
  const ib = S.inbound, a = S.ath[ib.taker];
  if (!a) return throwIn(S, S.ath.find((o) => o.side === ib.side));
  ib.t += dt;
  ib.drop = Math.max(0, ib.drop - dt);
  if (!ib.held) {
    const gone = len(a.x - (ib.x - ib.nx * 0.45), a.z - (ib.z - ib.nz * 0.45));
    if ((gone > 0.6 && ib.t < 2.6) || ib.drop > 0) return;
    (a.x = ib.x - ib.nx * 0.45), (a.z = ib.z - ib.nz * 0.45), (a.vx = a.vz = 0);
    (ib.held = true), (ib.t = 0);
    a.ry = Math.atan2(ib.nx, ib.nz);
  }
  inHands(S);
  const person = S.humans.find((h) => h.ath === a.i);
  if (size1(S) ? ib.t > 0.5 : ib.t > (person ? THROW_S + (person.hv ? 4 : 0) : 0.7 + a.lvl.react)) throwIn(S, a);
}

// --- by hand (VR: sports/hands.js) ------------------------------------------------------------------------------------
export { BALL };
const inAir = (ball, b, v) => Object.assign(ball, { x: b[0], y: b[1], z: b[2], vx: v[0], vy: v[1], vz: v[2] });
export const ARM = 1.6; // how far past its own speed an arm's throw goes (a headset's ball weighs nothing)
const HARD = 0.22, WAY = 0.4; // how much of what's off in a shot counts: in how hard it went, and which way
/**
 * A throw out of your hands at `b`, at `v`, with the hoop at `h`: a shot when it goes up and at the rim, else null. How hard
 * and which way it went decide where it comes down at the rim's height: through it, off its front or its back, off the
 * glass (a little long and straight, the glass sends it in), or nowhere near. { v (the ball's), T (s to the rim), make, miss }.
 */
export function offShot(b, v, h) {
  const dx = h.x - b[0], dz = h.z - b[2], d = Math.max(0.3, Math.hypot(dx, dz)), flat = Math.hypot(v[0], v[2]), close = d < 1.3;
  const off = wrapPi(Math.atan2(v[0], v[2]) - Math.atan2(dx, dz));
  if (d > 13 || v[1] < 0.7 || v[1] < flat * 0.3 || (!close && Math.abs(off) > 0.5)) return null;
  const T = 0.75 + d * 0.06, from = { x: b[0], y: b[1], z: b[2] }, need = speedOf(aimLaunch(from, h.x, COURT.rimY + 0.05, h.z, T, BALL)) / ARM;
  const q = clamp(speedOf(v) / need - 1, -0.9, 1.6) * HARD, along = d * 1.25 * q, lat = d * Math.tan(close ? 0 : off * WAY), r = Math.hypot(along, lat);
  const ux = dx / d, uz = dz / d, to = (k, s, y) => aimLaunch(from, h.x + ux * k + uz * s, y, h.z + uz * k - ux * s, T, BALL);
  if (r < 0.24 || (along > 0 && along < 0.62 && Math.abs(lat) < 0.2)) return { v: to(0, 0, COURT.rimY + 0.05), T, make: true, miss: null, clean: r < 0.1 };
  if (along < -0.5 || Math.abs(lat) > 0.6) return { v: to(Math.max(along, 0.3 - d), clamp(lat, -3, 3), 0.5), T, make: false, miss: "short" };
  if (along > 0.62) return { v: aimLaunch(from, h.x + uz * lat, COURT.rimY + 0.35 + Math.min(0.5, q), Math.sign(h.z) * (COURT.boardZ + 0.05), T, BALL), T, make: false, miss: "board" };
  return { v: to(along, lat, COURT.rimY + 0.05), T, make: false, miss: along < -0.24 ? "front" : "rim" };
}
/** …or a pass: to whichever mate ({ x, z, vx, vz }) it's thrown at, as fast as it was thrown. { to, t, v }, or null (at nobody). */
export function offPass(b, v, mates) {
  const at = toward(b, v, mates, 0.65);
  if (!at) return null;
  const { to, d } = at, t = clamp(d / (5 + speedOf(v) * 1.5), 0.22, 1.1);
  return { to, t, v: lobTo(b[0], b[1], b[2], to.x + (to.vx ?? 0) * t, 1.3, to.z + (to.vz ?? 0) * t, t) };
}
/** A move of your own hands: the ball thrown out of them, or a hand on somebody else's. */
function byHand(S, a, m) {
  if (Math.hypot(m.b[0] - a.x, m.b[2] - a.z) > 2.6 || m.b[1] > 3.9) return;
  const mates = S.ath.filter((o) => o.side === a.side && o !== a), pass_ = () => offPass(m.b, m.v, mates);
  if (m.s === "throw") {
    const s = offShot(m.b, m.v, hoopOf(S, a.side));
    if (S.ph === "ft") return s && S.ft.by === a.i && !S.shot && S.ft.timer <= 0 ? shootFt(S, 1, { m, s }) : undefined;
    if (S.ph === "inbound") {
      if (S.inbound.taker !== a.i || !S.inbound.held) return;
      const p = pass_();
      return throwIn(S, a, p?.to, p && { b: m.b, t: p.t, v: p.v });
    }
    if (S.ph !== "play" || S.own !== a.i) return;
    if (s) return letFly(S, a, m, s);
    const p = pass_();
    if (p) return pass(S, a, p.to, { b: m.b, t: p.t, v: p.v });
    inAir(S.ball, m.b, m.v);
    return loose(S, a, m.v[0] * ARM, m.v[1] * ARM, m.v[2] * ARM); // (at nobody: it goes where it's thrown)
  }
  if ((m.s !== "grab" && m.s !== "tip") || S.ph !== "play" || a.cool > 0 || S.own === a.i || Math.hypot(S.ball.x - m.b[0], S.ball.z - m.b[2]) > 1.4) return;
  const o = S.own >= 0 ? S.ath[S.own] : null, k = m.s === "grab", knock = () => (inAir(S.ball, m.b, [0, 0, 0]), loose(S, null, clamp(m.v[0], -6, 6), clamp(m.v[1], -2, 5), clamp(m.v[2], -6, 6)));
  if (o) {
    if (o.side === a.side || (o.spin ?? 0) > 0) return;
    S.events.push({ e: "steal", by: a.i, on: o.i, hand: true });
    (a.cool = 0.5), (a.act = 0.35), (a.anim = 3), (o.cool = 0.6);
    return k ? take(S, a) : (knock(), void (S.last = a.i));
  }
  if (S.shot && !S.shot.done) {
    if (S.shot.side === a.side || S.t - S.shot.at > S.shot.T * 0.65) return; // (on its way down it's the rim's)
    S.events.push({ e: "block", by: a.i, on: S.shot.by, hand: true });
    (S.shot = null), (S.poss = -1), (a.cool = 0.3);
    return void (knock(), (S.last = a.i));
  }
  if (k) return take(S, a);
  knock(), (S.last = a.i), (a.cool = 0.25);
}
function letFly(S, a, m, s) {
  const def = nearest(S.ath, a.x, a.z, (o) => o.side !== a.side), dd = def ? len(def.x - a.x, def.z - a.z) : 9;
  (a.act = 0.6), (a.anim = 10);
  S.events.push({ e: "shot", by: a.i, value: shotValue(S, a), dunk: false, hand: true });
  if (def && dd < 1.4 && def.y > 0.3 && S.rnd() < (def.human ? 0.3 : 0.12 + 0.25 * def.lvl.smart)) {
    inAir(S.ball, m.b, [0, 0, 0]);
    loose(S, a, (S.rnd() - 0.5) * 6, 2, -dirOf(S, a.side) * 4);
    return S.events.push({ e: "block", by: def.i, on: a.i });
  }
  inAir(S.ball, m.b, s.v);
  loose(S, a, ...s.v);
  S.shot = { side: a.side, by: a.i, make: s.make, value: shotValue(S, a), at: S.t, T: s.T, h: hoopOf(S, a.side), fouled: false, miss: s.miss };
}
/** Your mate has it and you play by hand: thrown to you when you hold a hand up for it, and often when you're open. */
function toYou(S, a, thinks) {
  const h = S.humans.find((x) => x.side === a.side && x.hv && x.ath !== a.i), you = h && S.ath[h.ath];
  if (!you || S.shotClock < 1.5 || a.held < 0.5 || len(you.x - a.x, you.z - a.z) < 1.5) return false;
  const def = nearest(S.ath, you.x, you.z, (o) => o.side !== a.side), open = def ? len(def.x - you.x, def.z - you.z) : 9;
  if (!h.call && !(thinks && open > 1.4 && S.rnd() < 0.55)) return false;
  pass(S, a, you);
  return true;
}

// --- people ---------------------------------------------------------------------------------------------------------
function humanStep(S, h, raw, dt) {
  const a = S.ath[h.ath], inp = readInput(h, raw, dt);
  a.wish = [inp.x, inp.z];
  a.run = inp.run;
  (h.hv = raw?.hv ?? 0), (h.call = Boolean(raw?.c));
  if (raw?.m) byHand(S, a, raw.m);
  if (S.ph === "ft") {
    a.wish = [0, 0];
    h.gauge = inp.k & A ? gaugeOf(inp.held[A] + dt) : 0;
    if (S.ft.by === a.i && !S.shot && S.ft.timer <= 0 && inp.up & A) {
      const [mid, half] = sweetSpot(FT_LINE);
      shootFt(S, 1 - Math.abs(gaugeOf(inp.held[A]) - mid) / (half * 2));
    }
    return;
  }
  if (S.ph === "inbound") {
    const ib = S.inbound;
    h.target = -1;
    h.gauge = 0;
    if (ib.taker !== a.i) return;
    if (!ib.held) return void ((a.wish = seek(a, ib.x - ib.nx * 0.45, ib.z - ib.nz * 0.45, 0.5)), (a.run = true)); // (there by yourself)
    // the stick: a step or two along the line, and the mate it points at; any press throws it to them
    const along = ib.end ? inp.x : inp.z, at = ib.end ? a.x : a.z, mid = ib.end ? ib.x : ib.z;
    a.wish = ib.end ? [Math.abs(at + Math.sign(along) * 0.3 - mid) < 1.6 ? along * 0.5 : 0, 0] : [0, Math.abs(at + Math.sign(along) * 0.3 - mid) < 1.6 ? along * 0.5 : 0];
    a.run = false;
    const to = size1(S) ? null : mateFor(S, a, inp.x, inp.z, h.mark);
    h.target = h.mark = to?.i ?? -1;
    if (to) a.ry = Math.atan2(to.x - a.x, to.z - a.z);
    if (inp.down & (A | B | C) || (inp.up & A && ib.t > 0.15)) throwIn(S, a, to);
    return;
  }
  if (S.ph !== "play") return;
  // a pass on its way to you: you step to it by yourself, unless you push the stick another way
  if (h.catch > 0) {
    h.catch = S.own < 0 ? h.catch - dt : 0;
    if (h.catch > 0 && len(inp.x, inp.z) < 0.3) (a.wish = seek(a, S.ball.x + S.ball.vx * 0.25, S.ball.z + S.ball.vz * 0.25, 0.8)), (a.run = true);
  }
  if (S.own === a.i) {
    h.catch = 0;
    const hp = hoopOf(S, a.side), d = len(a.x - hp.x, a.z - hp.z);
    // who a pass goes to: the mate you face (the stick's way while it's pushed), else the most open
    const face = len(inp.x, inp.z) > 0.3 ? [inp.x, inp.z] : [Math.sin(a.ry), Math.cos(a.ry)];
    h.target = mateFor(S, a, face[0], face[1], h.target)?.i ?? -1;
    h.gauge = inp.k & A ? gaugeOf(inp.held[A] + dt) : 0;
    if (inp.up & A) {
      if (inp.held[A] < TAP) {
        if (h.target >= 0) pass(S, a, S.ath[h.target]);
      } else if (d < 2.3 && inp.run) shoot(S, a, 1, true);
      else shoot(S, a, 0, false, gaugeOf(inp.held[A]));
    } else if (inp.down & B && h.target >= 0) pass(S, a, S.ath[h.target]);
    else if (inp.down & C && a.cool <= 0) (a.spin = 0.7), (a.cool = 1.2), (a.anim = 6), (a.act = 0.5);
    return;
  }
  h.target = -1;
  h.gauge = 0;
  if (S.own < 0 && inp.k & A && (!S.shot || S.shot.done)) return grab(a); // (the ball's loose: reach for it)
  if (S.poss === a.side && S.own >= 0) return;
  if (inp.down & A && a.cool <= 0 && S.own >= 0) steal(S, a);
  else if (inp.down & C && a.y <= 0.01) (a.vy = 4.2), (a.anim = 5), (a.act = 0.6);
  else if (inp.down & B) {
    const taken = new Set(S.humans.map((x) => x.ath));
    const b = nearest(S.ath, S.ball.x, S.ball.z, (b) => b.side === a.side && !taken.has(b.i));
    if (b) h.ath = b.i;
  }
}
function npcStep(S, a, dt) {
  const lv = a.lvl, b = S.ball;
  a.think -= dt;
  a.run = false;
  if (S.ph === "ft") return void (a.wish = [0, 0]);
  if (S.ph === "inbound") {
    const ib = S.inbound;
    if (ib.taker === a.i) {
      a.wish = ib.held ? [0, 0] : seek(a, ib.x - ib.nx * 0.45, ib.z - ib.nz * 0.45, 0.6);
      a.run = !ib.held;
    } else if (ib.side === a.side) {
      // a mate shows for it: in from the line and along it, each their own way, never all at the far end
      const k = S.ath.filter((o) => o.side === a.side && o.i !== ib.taker && o.i < a.i).length % 4, d = dirOf(S, a.side), [u, v] = OPEN[k];
      const x = ib.end ? ib.x + (k % 2 ? 1 : -1) * (2 + k) : ib.x + u * Math.sign(ib.x || 1), z = ib.end ? ib.z + ib.nz * (3 + k * 2.2) : ib.z + v * d;
      a.wish = seek(a, clamp(x, -COURT.W / 2 + 0.8, COURT.W / 2 - 0.8), clamp(z, -COURT.L / 2 + 0.8, COURT.L / 2 - 0.8), 0.8);
      a.run = len(a.x - x, a.z - z) > 3;
    } else {
      // the others: each on their man, goal-side; the thrower's stands off
      const man = S.ath.find((o) => o.side !== a.side && o.slot === a.slot) ?? S.ath[ib.taker], hp = hoopOf(S, ib.side);
      const dx = hp.x - man.x, dz = hp.z - man.z, d = len(dx, dz) || 1, gap = man.i === ib.taker ? 3 : S.sets[a.side].def === "press" ? 1.2 : 1.9;
      a.wish = seek(a, man.x + (dx / d) * gap, man.z + (dz / d) * gap, 0.8);
      a.run = len(a.x - man.x, a.z - man.z) > 4;
      face(a, S.ath[ib.taker]?.x ?? 0, S.ath[ib.taker]?.z ?? 0, dt, 8);
    }
    return;
  }
  if (S.own === a.i) {
    a.held = (a.held ?? 0) + dt;
    if (toYou(S, a, a.think <= 0)) return;
    const hp = hoopOf(S, a.side), d = len(a.x - hp.x, a.z - hp.z);
    const def = nearest(S.ath, a.x, a.z, (o) => o.side !== a.side), dd = def ? len(def.x - a.x, def.z - a.z) : 9;
    if (a.think <= 0) {
      const set = S.sets[a.side].off;
      a.think = lv.react * (0.6 + S.rnd() * 0.8) * (set === "fast" ? 0.6 : 1);
      if (d < 2.1) return shoot(S, a, 0.85 + 0.15 * lv.smart, a.stam > 0.3 && S.rnd() < 0.5);
      const range = set === "three" ? COURT.three + 0.9 : lv.smart > 0.8 ? COURT.three + 0.8 : lv.smart > 0.6 ? COURT.three + 0.2 : 5.5;
      const early = set === "fast" ? 0.15 : set === "three" && d > COURT.three - 0.3 ? 0.2 : 0;
      if ((d < range && dd > 1.7 && S.rnd() < 0.35 + lv.smart * 0.4 + early) || S.shotClock < 3) return shoot(S, a, 0.55 + 0.45 * lv.smart * (0.7 + S.rnd() * 0.3));
      if (dd < 1.3 && S.rnd() < 0.45) {
        const to = mateFor(S, a, 0, 0);
        if (to) return pass(S, a, to);
      }
      // drive at the hoop, round the man in the way
      a.plan = [clamp(hp.x + (def && dd < 3 ? (def.x > a.x ? -2.2 : 2.2) : 0), -6.5, 6.5), hp.z - dirOf(S, a.side) * 1.2];
    }
    a.wish = seek(a, ...(a.plan ?? [hp.x, hp.z]), 0.8);
    a.run = d > 4;
    return;
  }
  if (S.own < 0) {
    // a loose ball (a rebound, a deflection): the nearest three go for it
    const near = S.ath.filter((o) => o.side === a.side).sort((p, q) => len(p.x - b.x, p.z - b.z) - len(q.x - b.x, q.z - b.z));
    if (near.indexOf(a) < 2) {
      const land = b.vy !== 0 ? landAt(b) : { x: b.x, z: b.z };
      a.wish = seek(a, land.x, land.z, 0.4);
      a.run = true;
      if (b.y > 2.2 && b.y < 3.6 && len(b.x - a.x, b.z - a.z) < 1.2 && a.y <= 0.01 && S.rnd() < lv.smart) (a.vy = 4), (a.anim = 5), (a.act = 0.6);
    } else a.wish = seek(a, ...spotFor(S, a, S.poss === a.side));
    return;
  }
  if (S.poss === a.side) {
    const set = S.sets[a.side].off, car = S.ath[S.own];
    if (set === "pnr" && car && S.own >= 0 && screener(S, a.side) === a) {
      // the screen: set it on the ball's defender, on his far side from the hoop; then roll to the rim
      const man = S.ath.find((o) => o.side !== a.side && o.slot === car.slot), hp = hoopOf(S, a.side);
      if (man && (a.act ?? 0) <= 0) a.wish = seek(a, man.x + (man.x - hp.x) * 0.12, man.z + (man.z - hp.z) * 0.12, 0.3);
      else a.wish = seek(a, hp.x, hp.z - dirOf(S, a.side) * 1.5, 0.6);
      a.run = true;
      return;
    }
    if (a.think <= 0 || !a.plan) (a.think = lv.react * 2), (a.plan = spotFor(S, a, true));
    a.wish = seek(a, ...a.plan);
    a.run = set === "fast";
    return;
  }
  const dset = S.sets[a.side].def;
  if (dset === "zone") {
    // the zone: your area, shaded toward the ball; close out on whoever has it in your area
    const hp = hoopOf(S, 1 - a.side), d = dirOf(S, 1 - a.side), z = ZONE[a.slot % ZONE.length], car = S.ath[S.own];
    const zx = z[0] + clamp(b.x, -6, 6) * 0.3, zz = hp.z - d * z[1];
    if (car && len(car.x - zx, car.z - zz) < 2.6) {
      const dx = hp.x - car.x, dz = hp.z - car.z, l = len(dx, dz) || 1;
      a.wish = seek(a, car.x + (dx / l) * 0.9, car.z + (dz / l) * 0.9, 0.4);
      if (a.think <= 0) (a.think = lv.react * 3), len(car.x - a.x, car.z - a.z) < 1.2 && S.rnd() < 0.1 + lv.smart * 0.12 && steal(S, a);
    } else a.wish = seek(a, zx, zz, 0.5);
    a.run = len(a.x - zx, a.z - zz) > 3;
    face(a, b.x, b.z, dt, 8);
    if (S.shot && S.shot.by === S.own && S.t - S.shot.at < 0.2 && a.y <= 0.01 && car && len(car.x - a.x, car.z - a.z) < 1.6 && S.rnd() < lv.smart * 0.6) (a.vy = 4.2), (a.anim = 5), (a.act = 0.6);
    return;
  }
  // man-to-man: between your man and the hoop, a step off him; the carrier's man reaches and jumps at shots
  const man = S.ath.find((o) => o.side !== a.side && o.slot === a.slot) ?? S.ath[S.own];
  const hp = hoopOf(S, 1 - a.side), dx = hp.x - man.x, dz = hp.z - man.z, d = len(dx, dz) || 1;
  const press = dset === "press", gap = man.i === S.own ? (press ? 0.6 : 0.9) : press ? 1 : 1.6;
  // caught on a screen: a mate of his set it right on you
  const picked = man.i === S.own && S.ath.some((o) => o.side !== a.side && o !== man && S.sets[o.side].off === "pnr" && len(o.x - a.x, o.z - a.z) < 0.9);
  a.wish = seek(a, man.x + (dx / d) * gap, man.z + (dz / d) * gap, 0.5);
  if (picked) a.wish = [a.wish[0] * 0.25, a.wish[1] * 0.25];
  a.run = press || len(a.x - man.x, a.z - man.z) > 3;
  face(a, man.x, man.z, dt, 8);
  if (man.i === S.own && a.think <= 0) {
    a.think = lv.react * 3;
    if (len(man.x - a.x, man.z - a.z) < 1.2 && S.rnd() < (0.12 + lv.smart * 0.15) * (press ? 1.8 : 1)) steal(S, a);
  }
  // a shot just went up from your man: jump
  if (S.shot && S.shot.by === man.i && S.t - S.shot.at < 0.2 && a.y <= 0.01 && S.rnd() < lv.smart * 0.6) (a.vy = 4.2), (a.anim = 5), (a.act = 0.6);
}
function spotFor(S, a, attack) {
  const side = attack ? a.side : 1 - a.side, hp = hoopOf(S, side), d = dirOf(S, side), sp = SPOTS[a.slot % SPOTS.length];
  if (!attack) return [hp.x * 0.5, hp.z - d * 4.5];
  const set = S.sets?.[a.side]?.off, car = S.own >= 0 ? S.ath[S.own] : null;
  // isolation: everyone off the ball clears to the far side's wing and corner
  if (set === "iso" && car && car !== a) return [(car.x > 0 ? -1 : 1) * (a.slot % 2 ? 6.6 : 5.4), hp.z - d * (a.slot % 2 ? 1.2 : 4.6)];
  // three-point: the spots pushed out onto the arc
  if (set === "three") return [sp[0] * 1.06, hp.z - d * Math.max(sp[1], 2) * 1.05];
  return [sp[0], hp.z - d * sp[1]];
}
/** The pick-and-roll's screener: the mate nearest the ball (not the ball). */
function screener(S, side) {
  const car = S.ath[S.own];
  return S.ath.filter((o) => o.side === side && o !== car).sort((p, q) => len(p.x - car.x, p.z - car.z) - len(q.x - car.x, q.z - car.z))[0] ?? null;
}
/** The sets card for one side: open at the tip and at each break (changeable any time). */
export function calls(S, side) {
  if (S.over) return null;
  return {
    open: S.plan, any: true, clock: S.plan ? Math.max(0, Math.ceil(S.timer)) : null, go: S.period > 1 ? "Ready" : "Start", ready: Boolean(S.ready[side]), msg: S.period > 1 ? "The break: your sets" : "Your sets",
    kinds: [
      { kind: "off", label: "Offense", pick: S.sets[side].off, options: Object.entries(OFFS).map(([id, o]) => ({ id, name: o.name, tip: o.tip })) },
      { kind: "def", label: "Defense", pick: S.sets[side].def, options: Object.entries(DEFENSES).map(([id, o]) => ({ id, name: o.name, tip: o.tip })) },
    ],
  };
}
export function call(S, side, kind, id) {
  if (S.over) return false;
  if (kind === "off" && Object.hasOwn(OFFS, id)) return (S.sets[side].off = id), true;
  if (kind === "def" && Object.hasOwn(DEFENSES, id)) return (S.sets[side].def = id), true;
  if (kind !== "go" || !S.plan) return false;
  S.ready[side] = true;
  if ([0, 1].every((s) => S.ready[s] || !S.humans.some((h) => h.side === s))) S.timer = Math.min(S.timer, 1);
  return true;
}
function landAt(b) {
  // where a falling ball comes down to reach height (2.4 m)
  const a = -0.5 * G, c = b.y - 2.4, disc = b.vy * b.vy - 4 * a * c;
  const t = disc > 0 ? (-b.vy - Math.sqrt(disc)) / (2 * a) : 0;
  return { x: b.x + b.vx * Math.max(0, t), z: b.z + b.vz * Math.max(0, t) };
}

// --- a step ---------------------------------------------------------------------------------------------------------
export function step(S, inputs = {}, dt) {
  S.events = [];
  if (S.over) return S.events;
  S.t += dt;
  const b = S.ball;
  if (S.ph === "tip" || S.ph === "break") {
    S.timer -= dt;
    if (S.timer <= 0) {
      if (S.ph === "break") (S.ph = "tip"), (S.timer = 1.2), tipLineUp(S);
      else {
        // the whistle: the ball is the thrower's (the line-up put it in their hands)
        S.ph = "inbound";
        S.plan = false;
        S.events.push({ e: "whistle" });
      }
    }
  }
  for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
  const taken = new Set(S.humans.map((h) => h.ath));
  for (const a of S.ath) {
    a.cool = Math.max(0, a.cool - dt);
    a.spin = Math.max(0, (a.spin ?? 0) - dt);
    a.reach = Math.max(0, (a.reach ?? 0) - dt);
    if (a.act > 0) a.act -= dt;
    if (!taken.has(a.i)) npcStep(S, a, dt);
    if (S.ph === "tip" || S.ph === "break") a.wish = [0, 0];
    moveAthlete(a, a.wish?.[0] ?? 0, a.wish?.[1] ?? 0, a.run || (a.spin ?? 0) > 0, dt, a.spin > 0 ? { ...SPEC, run: 9, accel: 16 } : SPEC);
    // a jump
    if (a.y > 0 || a.vy > 0) {
      a.vy -= G * dt;
      a.y = Math.max(0, a.y + a.vy * dt);
      if (a.y === 0) a.vy = 0;
    }
    if (a.act <= 0) a.anim = a.y > 0.05 ? 5 : len(a.vx, a.vz) > 0.6 ? 1 : 0;
    // a human carrying it over the line turns it over
    const out = Math.abs(a.x) > COURT.W / 2 + 0.05 || Math.abs(a.z) > COURT.L / 2 + 0.05;
    if (out && S.own === a.i && S.ph === "play" && taken.has(a.i) && !(a.lineT > 0.25)) {
      // a person's foot on the line: a moment to come back in (held there) before it's the others' ball
      a.lineT = (a.lineT ?? 0) + dt;
      (a.x = clamp(a.x, -COURT.W / 2 - 0.1, COURT.W / 2 + 0.1)), (a.z = clamp(a.z, -COURT.L / 2 - 0.1, COURT.L / 2 + 0.1));
    } else if (!out) a.lineT = 0;
    else if (S.own === a.i && S.ph === "play") turnover(S, 1 - a.side, "outOfBounds", a.x, a.z);
    a.x = clamp(a.x, -COURT.W / 2 - 1.2, COURT.W / 2 + 1.2);
    a.z = clamp(a.z, -COURT.L / 2 - 1.2, COURT.L / 2 + 1.2);
  }
  separate(S.ath, 0.95);
  if (S.ph === "inbound") inboundStep(S, dt);
  if (S.own >= 0) dribble(S, S.ath[S.own], dt); else if (S.ph === "play" || (S.ph === "ft" && S.shot)) flight(S, dt);
  else if (S.ph === "inbound" && S.inbound.drop > 0) ballStep(b, dt, BALL); // (through the net and down)
  // nobody gets to a loose ball: the nearest player has it (never a game nobody can go on with)
  if (S.ph === "play" && S.own < 0 && (!S.shot || S.shot.done)) {
    S.looseT = (S.looseT ?? 0) + dt;
    if (S.looseT > LOOSE_S) take(S, nearest(S.ath, b.x, b.z));
  } else S.looseT = 0;
  if (S.ph === "ft" && !S.shot) {
    const sh = S.ath[S.ft.by];
    S.ft.timer -= dt;
    Object.assign(b, { x: sh.x + 0.25, y: 1.1 + Math.abs(Math.sin(S.t * 6)) * 0.4, z: sh.z + Math.sign(hoopOf(S, sh.side).z - sh.z) * 0.4, vx: 0, vy: 0, vz: 0 });
    if (S.ft.timer <= (sh.human ? -8 : -sh.lvl.react)) shootFt(S, 0.5); // (an NPC in its own time; a human who never shoots, after 8 s)
  }
  if (S.ph === "play") {
    S.shotClock -= dt;
    if (S.shotClock <= 0 && S.poss >= 0 && !S.shot) turnover(S, 1 - S.poss, "shotClock", 0, dirOf(S, 1 - S.poss) * -COURT.L / 2);
  }
  if (S.ph === "play" || (S.ph === "inbound" && !S.inbound.held)) clockStep(S, dt); // (the ball at the line: the clock waits)
  return S.events;
}
/**
 * The dribble: the ball goes hand to floor and back at the carrier's pace (its phase `dp`, quicker running; the
 * clients draw the bounce from it, so it's smooth and everyone sees the same), in the hand away from the nearest
 * defender... and a hard cut swaps hands, the ball crossing over low in front.
 */
function dribble(S, o, dt) {
  const b = S.ball, sp = len(o.vx, o.vz);
  o.dp = (o.dp ?? 0) + dt * (6.5 + sp * 0.85);
  o.hand ??= 1;
  o.hs ??= o.hand;
  if (sp > 1.6) {
    const hd = Math.atan2(o.vx, o.vz);
    if (o.hd != null && Math.abs(Math.atan2(Math.sin(hd - o.hd), Math.cos(hd - o.hd))) > 0.9 && (o.xo ?? 0) <= 0) (o.hand = -o.hand), (o.xo = 0.45), S.events.push({ e: "crossover", by: o.i });
    o.hd = o.hd == null ? hd : o.hd + Math.atan2(Math.sin(hd - o.hd), Math.cos(hd - o.hd)) * Math.min(1, dt * 4);
  }
  o.xo = Math.max(0, (o.xo ?? 0) - dt);
  o.hs += (o.hand - o.hs) * Math.min(1, dt * 9);
  const rx = Math.cos(o.ry), rz = -Math.sin(o.ry), fx = Math.sin(o.ry), fz = Math.cos(o.ry);
  Object.assign(b, { x: o.x + rx * o.hs * 0.42 + fx * 0.32, y: o.y + 0.12 + 0.85 * Math.abs(Math.sin(o.dp)), z: o.z + rz * o.hs * 0.42 + fz * 0.32, vx: o.vx, vy: 0, vz: o.vz });
}
function flight(S, dt) {
  const b = S.ball, sh = S.shot;
  if (sh && S.t - sh.at >= sh.T - 1e-6 && !sh.done) {
    sh.done = true;
    if (sh.ft) {
      if (sh.make) S.score[sh.side] += 1;
      S.events.push({ e: sh.make ? "score" : "ftMiss", side: sh.side, by: sh.by, value: 1, ft: true });
      if (S.ft.left > 0) return void ((S.shot = null), (S.ft.timer = 1.0));
      S.ft = null;
      if (sh.make) return turnover(S, 1 - sh.side, null, 0, sh.h.z + Math.sign(sh.h.z) * 1.0);
      S.ph = "play"; // the last one missed: a live ball off the rim
    } else if (sh.make) {
      S.score[sh.side] += sh.value;
      S.events.push({ e: "score", side: sh.side, by: sh.by, value: sh.value });
      Object.assign(b, { x: sh.h.x, y: COURT.rimY - 0.4, z: sh.h.z, vx: 0, vy: -1, vz: 0 });
      if (sh.fouled) return freeThrows(S, S.ath[sh.by], 1); // and one
      return turnover(S, 1 - sh.side, null, 0, sh.h.z + Math.sign(sh.h.z) * 1.0);
    } else if (sh.fouled) return freeThrows(S, S.ath[sh.by], sh.value); // two (three on a three) for the foul
    S.shotClock = SHOT_CLOCK;
    S.poss = -1;
    if (sh.miss === "short") return void S.events.push({ e: "airball", by: sh.by }); // it falls on, short of the rim
    const ox = b.x - sh.h.x, oz = b.z - sh.h.z, o = len(ox, oz) || 1;
    if (sh.miss === "board") {
      // off the glass, hard: back out over the rim
      Object.assign(b, { vx: (S.rnd() - 0.5) * 2.5, vy: 1 + S.rnd() * 1.5, vz: -Math.sign(sh.h.z) * (3 + S.rnd() * 2) });
      return void S.events.push({ e: "board", by: sh.by });
    }
    // off the rim: up and away (off the front rim, back toward the shooter)
    Object.assign(b, { vx: (ox / o) * (1.5 + S.rnd() * 2), vy: 2 + S.rnd() * 2.5, vz: (oz / o) * (1.5 + S.rnd() * 2) });
    S.events.push({ e: "rim" });
  }
  ballStep(b, dt, BALL);
  // the boards behind the rims
  for (const z of [COURT.boardZ, -COURT.boardZ])
    if (Math.abs(b.z) > Math.abs(z) && Math.abs(b.z) < Math.abs(z) + 0.4 && b.y > 2.9 && b.y < 3.95 && Math.abs(b.x) < 0.9 && b.vz * Math.sign(z) > 0) (b.z = z), (b.vz *= -0.6);
  if ((!sh || sh.done) && S.ph === "play") {
    // (a human's reach goes with whoever they play now: after a switch it's that player's)
    let best = null, bd = Infinity;
    const ctl = new Set(S.humans.map((h) => h.ath));
    for (const a of S.ath) {
      const mine = ctl.has(a.i);
      if (a.cool > 0 && (S.last === a.i || !mine)) continue; // (whoever just let it go; a person's swipe never keeps them off it)
      const d = len(b.x - a.x, b.z - a.z);
      if (d < (mine ? (a.reach > 0 ? GRAB : PICKUP) : 0.8) && b.y < a.y + (mine ? 2.7 : 2.5) && d < bd) (bd = d), (best = a);
    }
    if (best) {
      if (S.shot && best.side !== S.shot.side) S.events.push({ e: "rebound", by: best.i });
      return take(S, best);
    }
    if ((Math.abs(b.x) > COURT.W / 2 + 0.1 || Math.abs(b.z) > COURT.L / 2 + 0.1) && b.y < 1) {
      const lastSide = S.last >= 0 ? S.ath[S.last].side : 0;
      turnover(S, 1 - lastSide, "outOfBounds", b.x, b.z);
    }
  }
}
function clockStep(S, dt) {
  S.clock -= dt;
  if (S.clock > 0) return;
  if (S.shot && !S.shot.done) return; // a shot in the air at the buzzer counts
  if (S.period < 4) {
    S.period++;
    S.fouls = [0, 0]; // team fouls start again each quarter
    S.clock = QUARTER;
    S.ph = "break";
    S.timer = S.humans.length ? PLAN_S : 3;
    if (S.humans.length) (S.plan = true), (S.ready = [false, false]);
    S.events.push({ e: "period", n: S.period });
    return;
  }
  if (S.score[0] === S.score[1]) {
    S.period++;
    S.fouls = [0, 0]; // team fouls start again each quarter
    S.clock = OT;
    S.ph = "break";
    S.timer = 3;
    S.events.push({ e: "overtime" });
    return;
  }
  S.over = true;
  S.ph = "over";
  S.winner = S.score[0] > S.score[1] ? 0 : 1;
  S.events.push({ e: "over", winner: S.winner });
}

export function snap(S) {
  const a = [], o = S.own >= 0 ? S.ath[S.own] : null;
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, r2(p.y));
  return {
    ph: S.ph, c: Math.max(0, Math.ceil(S.clock)), p: S.period, sc: S.score, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], o: S.own, h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])), d: dirOf(S, 0), sh: Math.max(0, Math.ceil(S.shotClock)), ...(S.own < 0 && S.ph === "play" && S.poss >= 0 ? { fly: 1 } : {}), // (a pass or a shot in the air, not a loose ball)
    // the dribble's phase (the clients draw the bounce from it), the pass each carrying human would make, their gauge
    ...(o ? { dp: Math.round((o.dp ?? 0) * 1000) / 1000, hs: r2(o.hs ?? 1) } : {}),
    ...(S.inbound && S.ph !== "play" ? { ib: [S.inbound.taker, S.inbound.held ? 1 : 0, S.ph === "inbound" && S.inbound.held ? Math.max(0, Math.ceil(THROW_S - S.inbound.t)) : 0] } : {}),
    ...(S.ph === "ft" ? { ft: S.ft.by } : {}),
    tg: Object.fromEntries(S.humans.filter((h) => (S.own === h.ath || S.inbound?.taker === h.ath) && h.target >= 0).map((h) => [h.key, h.target])),
    gg: Object.fromEntries(S.humans.filter((h) => h.gauge > 0).map((h) => [h.key, r2(h.gauge)])),
  };
}
export function result(S) {
  return { over: S.over, winner: S.winner, score: [...S.score], line: `${S.score[0]}–${S.score[1]}${S.period > 4 ? " (OT)" : ""}` };
}
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, 0];
  // the rest of the game: about one possession each per 13 s, a point a possession, a lead's worth by the time left
  const left = Math.max(0, (4 - Math.min(4, S.period)) * QUARTER + Math.max(0, S.clock)) / 13;
  const edge = (pre - 0.5) * 0.5;
  return [shown(marginP(S.score[0] - S.score[1] + 0.001, edge, 1.6, left + 0.4)), 0];
}
