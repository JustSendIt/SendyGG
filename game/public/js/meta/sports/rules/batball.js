// A baseball in flight, and a bat that meets it (pure): the server (slugger.js) and the player's own page (sports/baseball.js)
// work it out with the very same sums, so a swing is answered on the screen in the very frame it meets the ball, and the
// server's match says the same a moment later. Real sizes and speeds: a bat going 70 miles an hour, a ball that comes off it at up to 110
// with the air's drag on it and its spin holding it up, 400 feet to center field. Meters and seconds, the field's frame.
//
// A pitch P: { k (its kind), f: [x, y, z] out of the hand, p: [x, y] over the plate, T (s to the plate), t0, b: [x, y] (how
// far it breaks off the straight way), mph, l: [three rolls of the dice, so both sides know how this one will come off the bat] }
import { clamp } from "../core.js";
import { BOX, HOME, PLATE } from "./diamond.js";

export const MPH = 2.23694, FEET = 3.28084, BALL_R = 0.0369;
/** The strike zone: the plate's width and the ball's own, from the knees to the middle of the chest. */
export const ZONE = { x: PLATE.w / 2 + BALL_R, y0: 0.5, y1: 1.1, mid: 0.8 };

// --- through the air, and along the ground ------------------------------------------------------------------------------
const AIR = { g: 9.81, drag: 0.0062, lift: 0.0039, hook: 0.0016 }, GROUND = { rest: 0.46, grip: 0.8, roll: 0.22, stop: 1.15 }, STEP = 1 / 120;
/** One step of a batted ball b: { x, y, z, vx, vy, vz, up (its backspin: 1 a true fly ball's, < 0 over the top), side (its hook: + to +x) }. Answers true as it lands. */
function fly(b, h) {
  const sp = Math.hypot(b.vx, b.vy, b.vz), flat = Math.hypot(b.vx, b.vz);
  let hit = false;
  if (b.y > BALL_R + 0.004 || Math.abs(b.vy) > 0.05) {
    const d = AIR.drag * sp, L = AIR.lift * sp * (b.up ?? 0), H = AIR.hook * sp * (b.side ?? 0), ux = flat > 1e-4 ? b.vx / flat : 0, uz = flat > 1e-4 ? b.vz / flat : 0;
    // (lift stands square on the way it goes, up and over; the hook square on it, to the side)
    const ax = -d * b.vx - L * b.vy * ux + H * flat * uz, ay = -AIR.g - d * b.vy + L * flat, az = -d * b.vz - L * b.vy * uz - H * flat * ux;
    b.x += (b.vx + ax * h * 0.5) * h, b.y += (b.vy + ay * h * 0.5) * h, b.z += (b.vz + az * h * 0.5) * h;
    b.vx += ax * h, b.vy += ay * h, b.vz += az * h;
  } else {
    // rolling: the grass takes some of it all the time
    const k = Math.max(0, 1 - GROUND.roll * h - (GROUND.stop * h) / Math.max(flat, 0.05));
    (b.vx *= k), (b.vz *= k), (b.x += b.vx * h), (b.z += b.vz * h), (b.y = BALL_R), (b.vy = 0);
  }
  if (b.y < BALL_R) {
    b.y = BALL_R;
    if (b.vy < -0.9) {
      const hard = clamp(-b.vy / 12, 0, 1);
      (b.vy *= -GROUND.rest * (1 - 0.35 * hard)), (b.vx *= GROUND.grip + 0.12 * (1 - hard)), (b.vz *= GROUND.grip + 0.12 * (1 - hard));
      (b.up = 0), (b.side = 0), (hit = true);
    } else b.vy = 0;
  }
  return hit;
}
/** A batted ball moved on by dt (in even steps, the same wherever it's run). Answers true if it touched the ground on the way. */
export function flyOn(b, dt) {
  let hit = false;
  for (let left = dt; left > 1e-6; left -= STEP) hit = fly(b, Math.min(STEP, left)) || hit;
  return hit;
}
/** Where a batted ball comes down for the first time: { x, z, t (s), high (m), ft (how far from the plate) }. */
export function landing(b) {
  const q = { ...b };
  let t = 0, high = q.y;
  while (t < 9 && !fly(q, STEP)) (t += STEP), (high = Math.max(high, q.y));
  return { x: q.x, z: q.z, t, high, ft: Math.hypot(q.x - HOME[0], q.z - HOME[1]) * FEET };
}

// --- the pitch --------------------------------------------------------------------------------------------------------------
/**
 * What a pitcher throws: how hard it reads on the gun [soft, full], how much longer than a fastball it takes, and how far
 * it breaks off the straight way, m: to the arm's side (+) or the glove's (-), and down.
 */
export const PITCHES = {
  fast: { name: "Fastball", mph: [88, 98], slow: 1, side: 0.16, drop: 0.36 },
  curve: { name: "Curveball", mph: [74, 80], slow: 1.24, side: -0.26, drop: 1.36 },
  change: { name: "Changeup", mph: [80, 85], slow: 1.18, side: 0.34, drop: 0.9 },
  slide: { name: "Slider", mph: [82, 89], slow: 1.11, side: -0.46, drop: 0.78 },
};
export const PITCH_IDS = Object.keys(PITCHES);
/** The pitch P at time t: [x, y, z]. Its break grows with the square of the way, so it comes late. */
export function pitchAt(P, t) {
  const k = clamp((t - P.t0) / P.T, 0, 1.12), [x0, y0, z0] = P.f, [x1, y1] = P.p, [bx, by] = P.b, q = k * k;
  return [x0 + (x1 - bx - x0) * k + bx * q, Math.max(0.12, y0 + (y1 + by - y0) * k - by * q), z0 + (PLATE.mid - z0) * k];
}
/** Called a strike if it isn't swung at. */
export const inZone = ([x, y]) => Math.abs(x) <= ZONE.x && y >= ZONE.y0 - BALL_R && y <= ZONE.y1 + BALL_R;

// --- the power meter ----------------------------------------------------------------------------------------------------------
/** It fills while the button's held: let go in the band for a pitch at full speed that goes where it's aimed; past full it goes by itself. */
export const METER = { fill: 1.05, band: [0.74, 0.88], over: 0.3, min: 0.1 };
/** What a hold of `s` seconds is on it: { v (0 … 1, how full), zone: "soft" | "band" | "hard", power (0 … 1), wild (m: how far off it may go) }. */
export function meterOf(s) {
  const v = clamp(s / METER.fill, 0, 1), [lo, hi] = METER.band, past = clamp((s / METER.fill - hi) / (1 + METER.over / METER.fill - hi), 0, 1);
  if (v < lo) return { v, zone: "soft", power: clamp(v / lo, 0, 1) * 0.72, wild: 0.05 + 0.05 * (1 - v / lo) };
  return v <= hi ? { v, zone: "band", power: 1, wild: 0.035 } : { v, zone: "hard", power: 1, wild: 0.07 + 0.2 * past };
}

// --- the bat ------------------------------------------------------------------------------------------------------------------
/** From the press to the ball: s; how early and how late a swing still meets it. */
export const SWING = { lead: 0.085, early: 0.105, late: 0.078, least: 0.035, front: 0.016 };
/** How much of an aim that's off is made good (by the NPCs' level: the batter's eye). */
export const HELP = { rookie: 0.78, pro: 0.66, legend: 0.5 };
/** The swings: a plain one, a power swing (faster, harder to time), a bunt. */
export const SWINGS = {
  swing: { name: "Swing", bat: 32.2, win: 1, loft: 0 },
  power: { name: "Power swing", bat: 35, win: 0.72, loft: 4 },
  bunt: { name: "Bunt", bat: 0, win: 1.7, loft: 0 },
};
/** When the swing of a press at `at` comes to the plate, and how far off that is from when the ball does (s, < 0 early). */
export const timing = (P, at) => at + SWING.lead - (P.t0 + P.T - SWING.front);
/**
 * A swing at the pitch P: w { at (the match's time in the batter's own picture as they pressed), x, y (where the bat goes, over
 * the plate), s ("swing", "power", "bunt") }, by a batter on `side` (+1 the third-base side of the plate: right-handed), o: {
 * win, pop (their stance), help }. Answers { hit, tau (s early or late), at (the moment they meet), why }, and for a hit also
 * { b (the ball as it leaves, flyOn's), q (how well, 0 … 1), mph, lift, way (degrees, + pulled) }.
 */
export function meet(P, w, side, { win = 1, pop = 0, help = HELP.pro } = {}) {
  const S = SWINGS[w.s] ?? SWINGS.swing, tau = timing(P, w.at), bunt = w.s === "bunt", [px, py] = P.p, out = Math.max(0, Math.abs(px) - ZONE.x, ZONE.y0 - py, py - ZONE.y1);
  // (a pitch well off the plate is harder to catch up with, and past the end of the bat can't be met at all)
  const k = S.win * win * (1 - 0.9 * Math.min(0.45, out)), early = SWING.early * k, late = SWING.late * k;
  if (out > 0.34 || Math.abs(px) > 0.58) return { hit: false, tau, why: "reach" };
  if (tau < -early || tau > late) return { hit: false, tau, why: tau < 0 ? "early" : "late" };
  // the moment they meet: a swing that's early waits on the ball (the hands are out in front), a late one meets it deep
  const due = P.t0 + P.T - SWING.front, at = Math.max(w.at + SWING.least, clamp(w.at + SWING.lead, due - 0.012, due + 0.02)), [x, y, z] = pitchAt(P, at);
  // how far the ball is from the middle of the barrel: along it, and above or below it
  const off = (d) => Math.sign(d) * Math.max(0, Math.abs(d) * (1 - help)), along = off(px - w.x) * side, under = (off(w.y - py) / 0.078) * -1, t = tau < 0 ? tau / early : tau / late;
  const [l1, l2, l3] = P.l;
  if (bunt) {
    if (Math.abs(under) > 1.25) return { hit: false, tau, why: "over" };
    const way = clamp(l1 * 22 - t * 26 - along * 60, -70, 70), s = 5.2 + 1.6 * l2 * 0.5 + 2.2 * Math.abs(t), a = (way * Math.PI) / 180 * side;
    return { hit: true, tau, at, q: 0.3, mph: s * MPH, lift: -12, way, b: { x, y, z, vx: Math.sin(a) * s, vy: under > 0.7 ? 3.4 : -0.9, vz: Math.cos(a) * s, up: 0, side: 0 } };
  }
  const rise = under + 0.16 * l1 + 0.2 * t; // (early rolls over it, late gets under it)
  if (Math.abs(rise) > 1.2) return { hit: false, tau, why: rise > 0 ? "under" : "over" };
  // how well it's met: in time, on the middle of the barrel, square
  const q = clamp(1 - 0.5 * t * t, 0, 1) * clamp(1 - (along / 0.17) ** 2, 0.15, 1) * clamp(1 - 0.36 * rise * rise, 0.12, 1) * (1 - 0.3 * Math.min(1, out / 0.3));
  const e = -0.1 + 0.32 * q, bat = S.bat + pop, v = e * (P.mph / MPH) + (1 + e) * bat;
  // (barely touched, it's fouled off: back over the catcher from under it, down beside the plate from on top)
  const tip = Math.abs(rise) > 0.74 + 0.07 * l1, lift = tip ? (rise > 0 ? 52 + 22 * (rise - 0.74) : -24) : clamp(12 + S.loft + 31 * rise + 5 * l2, -38, 78);
  const way = tip ? (l3 > 0 ? 1 : -1) * (rise > 0 ? 150 - 34 * Math.abs(l3) : 62 + 9 * Math.abs(l3)) : clamp(-t * 58 + along * 50 + 13 * l3, -88, 88);
  const s = tip ? v * 0.5 : v, A = (way * Math.PI) / 180 * side, E = (lift * Math.PI) / 180, h = Math.cos(E) * s;
  // its spin: under it, back; over it, over the top; pulled or pushed, it bends off to that line
  return { hit: true, tau, at, q, mph: s * MPH, lift, way, b: { x, y, z, vx: Math.sin(A) * h, vy: Math.sin(E) * s, vz: Math.cos(A) * h, up: clamp(0.35 + 0.75 * rise, -0.6, 1.05), side: clamp(way / 45, -1.2, 1.2) * side } };
}
/** Where a batter stands: in the box on `side`, and how they face (the plate). */
export const stance = (side) => ({ x: side * (BOX.x - 0.03), z: BOX.z - 0.1, ry: (-side * Math.PI) / 2 });
