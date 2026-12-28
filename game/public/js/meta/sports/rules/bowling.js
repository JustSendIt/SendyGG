// Send Bowling (pure): ten-pin on a real lane (18.29 m from the foul line to the head pin, 1.05 m wide with its
// gutters, pins 0.3048 m apart in their triangle), two sides of 1 to 4 bowlers taking turns frame by frame, ten
// frames scored the real way (a strike counts the next two balls, a spare the next one, the tenth has up to three).
// The ball hooks once it leaves the oil (the first 12 m) by its spin; pins are knocked by the ball and by each other
// (circles with their masses, the side boards kick them back), and a pin only clipped can wobble and stay up.
//
// Humans stand on the approach (12 ft behind the foul line, where a bowler stands): the stick's left and right line you
// up across it (never up or down the lane: no W or S), C (Q) turns your aim left and B (E) right (a tap a fine step,
// held it keeps turning), then hold A and the power meter fills (full in FILL s; its band is the clean release); push
// the stick while you hold it to spin the ball (it hooks that way). Let go and you take your steps to the line and roll
// it at speedOf(power); hold on past full for OVER s and you slide over the line: a foul (F: the ball counts nothing,
// the pins it took are set back). Only that release bowls: aiming, lining up or a tap of A shorter than METER.min never
// rolls the ball. The shot clock: CLOCK s from when the deck's set; at 0 the ball's bowled for you at a steady pace.
// NPCs aim at the pocket (or the pins left), release in the band and miss, or foul, by their level.
//
// By hand (VR): you stand at the line with the ball in your hand, swing it back and through and let go. Your swing's speed
// is the ball's, its line your aim, the turn of your wrist the spin (offSwing).
//
// The scorecard is the real one (scorecard(rolls, flags)): X a strike, / a spare, - a miss, F a foul, a split's count
// ringed, the strike and spare bonuses counted the standard way, a running total under each frame.
import { A, B, C, athlete, clamp, gauss, len, levelOf, marginP, r2, readInput, roster, shown } from "../core.js";
import { mulberry } from "./goalgame.js";

export const SPORT = {
  id: "bowling", name: "Send Bowling", emoji: "🎳", sizes: [1, 4], real: 4, minutes: 12, draws: true, turns: true,
  blurb: "Ten frames, real scoring, 1 to 4 bowlers a side on a lane of your own",
  help: { A: "Hold: power meter, let go in the band to bowl (stick while holding: spin)", B: "Aim right (hold: keep turning)", C: "Aim left (hold: keep turning)", RUN: "—" },
  move: "Line up", // (left and right only: you can't walk up or down the lane)
};
export const LANE = { foul: -9.15, head: 9.14, half: 0.527, gutter: 0.762, oil: 12, pit: 10.3, ballR: 0.108, pinR: 0.06, pinH: 0.381, spacing: 0.3048, row: 0.264 };
const PIN_M = 1.5, BALL_M = 6.8, FALL = 0.55, SUB = 8;
/** The ten pins' spots (1 the head pin, then each row left to right as the bowler sees it). */
export const PINS = (() => {
  const out = [];
  for (let r = 0; r < 4; r++) for (let k = 0; k <= r; k++) out.push([(k - r / 2) * LANE.spacing, LANE.head + r * LANE.row]);
  return out;
})();
const MEAN = { rookie: 115, pro: 170, legend: 222, human: 140 };
/** Where the bowler stands (the approach's 12-ft dots), and where the slide ends at the release (a foul: past the line). */
export const STANCE = LANE.foul - 3.66, SLIDE = LANE.foul - 0.3, STEP_S = 0.85;

// --- the power meter ------------------------------------------------------------------------------------------------
/** Full in `fill` s; the clean release is the band; held `over` s past full, you slide over the foul line. */
export const METER = { fill: 1.1, band: [0.7, 0.86], over: 0.45, min: 0.15 };
/** The shot clock: s from the deck set to the ball bowled for you (at CLOCK_POWER: a steady roll). */
export const CLOCK = 25, CLOCK_POWER = 0.78;
/** The aim: a tap's fine step (rad), the turn while held (rad/s, after HOLD s), the most it turns either way. */
export const AIM = { step: 0.0025, rate: 0.03, hold: 0.2, max: 0.06 };
/** The meter for A held `held` s: its fill (0..1), and where that is. */
export function meterOf(held) {
  const v = Math.min(1, Math.max(0, held) / METER.fill), [lo, hi] = METER.band;
  const zone = held >= METER.fill + METER.over ? "foul" : v >= lo && v <= hi ? "band" : v < lo ? "soft" : "hard";
  return { v, zone };
}
/** The ball's speed off the hand (m/s) for a power 0..1: 6.2 (14 mph, a gentle roll) to 9.4 (21 mph, a cannon). */
export const speedOf = (power) => 6.2 + 3.2 * clamp(power, 0, 1);
export const MPH = 2.23694;
/** How wild a release is: 1 in the band, more the further out of it. */
export const scatterOf = (power) => 1 + 18 * Math.max(0, METER.band[0] - power, power - METER.band[1]);

// --- splits ---------------------------------------------------------------------------------------------------------
// pin k (0-based, 1 the head pin) is row r, place j: pins touch along the triangle's diagonals only (two in a row are
// together only through the pin ahead of and between them: with it down, 5-6 is a split)
const RC = PINS.map((_, k) => {
  let r = 0;
  while (((r + 1) * (r + 2)) / 2 <= k) r++;
  return [r, k - (r * (r + 1)) / 2];
});
const touch = (a, b) => {
  const [r1, j1] = RC[a], [r2, j2] = RC[b];
  return Math.abs(r1 - r2) === 1 && (r1 < r2 ? j2 - j1 : j1 - j2) >= 0 && (r1 < r2 ? j2 - j1 : j1 - j2) <= 1;
};
/** A split (USBC): the head pin down and the standing pins in two or more groups with a pin down between them. */
export function isSplit(up) {
  const left = PINS.map((_, k) => k).filter((k) => up[k]);
  if (up[0] || left.length < 2) return false;
  const seen = new Set([left[0]]), todo = [left[0]];
  while (todo.length) {
    const a = todo.pop();
    for (const b of left) if (!seen.has(b) && touch(a, b)) seen.add(b), todo.push(b);
  }
  return seen.size < left.length;
}

// --- by hand --------------------------------------------------------------------------------------------------------
/** Where somebody who bowls by hand stands (m along the lane), and the slowest swing that lets a ball go (m/s). */
export const AT_LINE = LANE.foul - 0.5, LET_GO = 1.4;
/** A ball let go of at b, the hand going at `v` (m/s) and its wrist turning at `w` (rad/s): { x, ang, speed, spin }. */
export function offSwing(b, v, w) {
  // (a real lane is out by a degree and a half: a hand in a headset is out by ten. So a fifth of your line's error counts)
  return { x: clamp(b[0], -0.45, 0.45), ang: clamp(Math.atan2(v[0], Math.max(0.3, v[2])) * 0.2, -AIM.max * 1.25, AIM.max * 1.25), speed: speedOf((Math.hypot(v[0], v[1], v[2]) - LET_GO) / 4.6), spin: clamp(w / 11, -1, 1) };
}
function byHand(S, a, m) {
  if (m.s !== "bowl" || !(m.v[2] > LET_GO * 0.7)) return;
  const { x, ang, speed, spin } = offSwing(m.b, m.v, m.w);
  S.aim = { x, ang };
  S.rel = { power: clamp((speed - 6.2) / 3.2, 0, 1), spin, foul: false, by: a.i };
  a.x = x;
  away(S, a, speed, ang, spin, true);
}

export function create({ size = 1, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 1, 4);
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "bowling", size, level, seed, rnd: mulberry(seed), t: 0, ph: "aim", timer: 1.2, ath: [], humans: [], ball: { x: 0, y: LANE.ballR, z: LANE.foul - 0.5, vx: 0, vz: 0, spin: 0, gutter: false }, pins: [], turn: 0, order: [], rolls: [], fl: [], frame: 0, ballN: 0, rel: null, events: [], over: false, winner: -1, score: [0, 0], aim: { x: 0, ang: 0 } };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      S.ath.push(a);
      S.rolls.push([]);
      S.fl.push([]); // each ball's flags: FOUL, SPLIT
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0 });
    }
  // turns: side 0's first bowler, side 1's first, side 0's second…
  for (let i = 0; i < size; i++) for (let s = 0; s < 2; s++) S.order.push(s * size + i);
  rack(S);
  seat(S);
  return S;
}
export const FOUL = 1, SPLIT = 2;
function rack(S) {
  S.pins = PINS.map(([x, z]) => ({ x, z, vx: 0, vz: 0, st: 0, tilt: 0 })); // st: 0 up, 1 knocked (moving), 2 down
}
/** The deck as the next ball finds it (which pins stand): a foul puts it back like this. */
const deckOf = (S) => S.pins.map((p) => p.st === 0);
const bowler = (S) => S.ath[S.order[S.turn]];
function seat(S) {
  // the bowler at the approach, the rest on the bench behind
  const cur = bowler(S);
  S.ath.forEach((a, k) => {
    if (a === cur) (a.x = S.aim.x), (a.z = a.hv ? AT_LINE : STANCE), (a.ry = 0), (a.anim = 0);
    else (a.x = ((k % 8) - 3.5) * 0.5), (a.z = LANE.foul - 7.1), (a.ry = 0), (a.anim = 0); // by the settee, behind the camera
  });
  Object.assign(S.ball, { x: S.aim.x + 0.22, y: 0.62, z: STANCE + 0.15, vx: 0, vz: 0, spin: 0, gutter: false });
  S.before = deckOf(S);
}

// --- the roll -----------------------------------------------------------------------------------------------------
/** Let go: the steps to the line (STEP_S), then the ball off the hand. A foul slides over the line. */
function release(S, a, power, spin, foul = false) {
  S.rel = { power: clamp(power, 0, 1), spin, foul, by: a.i };
  S.ph = "step";
  S.timer = STEP_S;
  a.anim = 0;
}
function bowl(S, a) {
  const { power, spin } = S.rel, lv = a.lvl, k = scatterOf(power);
  const sp = speedOf(clamp(power + gauss(S.rnd) * lv.power * 0.5 * k, 0, 1.05));
  const ang = S.aim.ang + gauss(S.rnd) * lv.aim * 0.06 * k;
  away(S, a, sp, ang, clamp(spin + gauss(S.rnd) * lv.aim * 0.4 * k, -1, 1));
}
/** The ball's off the hand, down the lane. */
function away(S, a, sp, ang, spin, hand) {
  const { power, foul } = S.rel;
  Object.assign(S.ball, { x: S.aim.x, y: LANE.ballR, z: LANE.foul + 0.1, vx: Math.sin(ang) * sp, vz: Math.cos(ang) * sp, spin, gutter: false });
  S.ph = "roll";
  S.timer = 0;
  a.anim = 7;
  a.act = 0.8;
  S.events.push({ e: "bowl", by: a.i, speed: r2(sp), power: r2(power), ...(hand ? { hand } : {}) });
  if (foul) S.events.push({ e: "foul", by: a.i });
}
function physics(S, dt) {
  const b = S.ball, h = dt / SUB;
  for (let k = 0; k < SUB; k++) {
    if (b.z < LANE.pit) {
      // on the oil it skids straight; past it the spin bites and hooks it
      const dry = b.z - LANE.foul > LANE.oil;
      if (!b.gutter && dry) b.vx += b.spin * 1.5 * h;
      const s = len(b.vx, b.vz), dec = (dry ? 0.35 : 0.12) * h;
      if (s > dec) (b.vx -= (b.vx / s) * dec), (b.vz -= (b.vz / s) * dec);
      b.x += b.vx * h;
      b.z += b.vz * h;
      if (!b.gutter && Math.abs(b.x) > LANE.half && b.z < LANE.head - 0.3) (b.gutter = true), (b.vx = 0), (b.x = Math.sign(b.x) * (LANE.half + 0.12)), S.events.push({ e: "gutter" });
      if (b.gutter) b.x = Math.sign(b.x) * (LANE.half + 0.12);
      // the ball into a pin
      if (!b.gutter)
        for (const p of S.pins) {
          if (p.gone || (p.st === 2 && p.lie)) continue;
          const dx = p.x - b.x, dz = p.z - b.z, d = len(dx, dz), min = LANE.ballR + LANE.pinR;
          if (d < min && d > 1e-6) collide(S, b, BALL_M, p, PIN_M, dx / d, dz / d, min - d);
        }
    }
    // pins into pins, pins off the side boards
    for (let i = 0; i < 10; i++) {
      const p = S.pins[i];
      if (p.st !== 1) continue;
      p.x += p.vx * h;
      p.z += p.vz * h;
      const s = len(p.vx, p.vz), dec = 2.6 * h;
      if (s > dec) (p.vx -= (p.vx / s) * dec), (p.vz -= (p.vz / s) * dec);
      else (p.vx = p.vz = 0), (p.st = 2), (p.lie = true);
      if (Math.abs(p.x) > LANE.gutter + 0.25) (p.x = Math.sign(p.x) * (LANE.gutter + 0.25)), (p.vx *= -0.55);
      if (p.z > LANE.pit + 0.6) (p.st = 2), (p.lie = true), (p.vx = p.vz = 0);
      for (let j = 0; j < 10; j++) {
        const q = S.pins[j];
        if (j === i || q.lie || q.gone) continue;
        const dx = q.x - p.x, dz = q.z - p.z, d = len(dx, dz), min = LANE.pinR * 2.6; // a falling pin reaches further than its foot
        if (d < min && d > 1e-6) collide(S, p, PIN_M, q, PIN_M, dx / d, dz / d, min - d);
      }
    }
  }
}
/** An elastic hit along (nx, nz) between a mover (m1) and a pin (m2): the pin is knocked if it's hit hard enough. */
function collide(S, a, m1, p, m2, nx, nz, overlap) {
  const rel = (a.vx - p.vx) * nx + (a.vz - p.vz) * nz;
  p.x += nx * overlap;
  p.z += nz * overlap;
  if (rel <= 0) return;
  const e = 0.75, j = ((1 + e) * rel) / (1 / m1 + 1 / m2);
  a.vx -= (j / m1) * nx;
  a.vz -= (j / m1) * nz;
  p.vx += (j / m2) * nx;
  p.vz += (j / m2) * nz;
  if (p.st === 0) {
    if (len(p.vx, p.vz) > FALL) (p.st = 1), (p.tilt = Math.atan2(p.vx, p.vz)), S.events.push({ e: "pin" });
    else (p.vx = p.vz = 0), (p.wob = 1); // a wobble: it stays up
  }
}
const standing = (S) => S.pins.filter((p) => p.st === 0).length;

// --- scoring ------------------------------------------------------------------------------------------------------
/** The running total after each frame (null where it can't be counted yet). */
export function frameTotals(rolls) {
  const out = [];
  let i = 0, total = 0;
  for (let f = 0; f < 10; f++) {
    if (i >= rolls.length) break;
    if (f === 9) {
      const r = rolls.slice(i);
      const need = r[0] === 10 || r[0] + (r[1] ?? 0) === 10 ? 3 : 2;
      if (r.length < need) return out.concat(null);
      total += r.slice(0, need).reduce((s, v) => s + v, 0);
      out.push(total);
      break;
    }
    if (rolls[i] === 10) {
      if (rolls[i + 2] == null) return out.concat(null);
      total += 10 + rolls[i + 1] + rolls[i + 2];
      i += 1;
    } else {
      if (rolls[i + 1] == null) return out.concat(null);
      if (rolls[i] + rolls[i + 1] === 10) {
        if (rolls[i + 2] == null) return out.concat(null);
        total += 10 + rolls[i + 2];
      } else total += rolls[i] + rolls[i + 1];
      i += 2;
    }
    out.push(total);
  }
  return out;
}
export const gameTotal = (rolls) => frameTotals(rolls).filter((v) => v != null).pop() ?? 0;
/** How many balls make the bowler's frames so far: [frame index, balls in it]. */
function frameOf(rolls) {
  let i = 0, f = 0;
  while (f < 9 && i < rolls.length) i += rolls[i] === 10 ? 1 : 2, f++;
  if (f < 9) return [f, 0];
  return [9, Math.max(0, rolls.length - i)];
}
function tenthDone(r) {
  if (r.length < 2) return false;
  if (r[0] === 10 || r[0] + r[1] === 10) return r.length >= 3;
  return true;
}
function afterRoll(S) {
  const a = bowler(S), rolls = S.rolls[a.i], fl = S.fl[a.i], [f, inTenth] = frameOf(rolls);
  const was = S.before.filter(Boolean).length, foul = Boolean(S.rel?.foul);
  // a foul: the ball counts nothing and the pins it took are set back as they stood
  if (foul) S.pins.forEach((p, k) => (S.before[k] ? Object.assign(p, PINS_AT(k), { st: 0, lie: false, gone: false, tilt: 0, vx: 0, vz: 0 }) : ((p.st = 2), (p.lie = true), (p.gone = true))));
  const down = was - standing(S);
  rolls.push(down);
  fl.push((foul ? FOUL : 0) | (!foul && was === 10 && isSplit(S.pins.map((p) => p.st === 0)) ? SPLIT : 0));
  const mark = marksOf(rolls, fl).at(-1);
  S.events.push({ e: mark === "X" ? "strike" : mark === "/" ? "spare" : foul ? "fouled" : down === 0 ? "miss" : "count", by: a.i, n: down });
  if (fl.at(-1) & SPLIT) S.events.push({ e: "split", by: a.i, left: S.pins.flatMap((p, k) => (p.st === 0 ? [k + 1] : [])).join("-") });
  let frameDone, reset;
  if (f < 9) {
    frameDone = mark === "X" || S.ballN === 1;
    reset = frameDone;
  } else {
    const r = rolls.slice(rolls.length - (inTenth + 1));
    frameDone = tenthDone(r);
    reset = standing(S) === 0; // the tenth: a fresh rack after a strike or a spare
  }
  S.rel = null;
  if (frameDone) {
    S.ballN = 0;
    rack(S);
    S.turn = (S.turn + 1) % S.order.length;
    if (S.turn === 0) S.frame++;
    if (S.frame >= 10) return finish(S);
  } else {
    S.ballN++;
    if (reset) rack(S);
    // sweep the fallen pins away, keep the standing ones
    else S.pins.forEach((p) => p.st !== 0 && ((p.st = 2), (p.lie = true), (p.gone = true)));
  }
  S.aim = { x: 0, ang: 0 };
  S.ph = "aim";
  S.timer = 1.4;
  seat(S);
}
const PINS_AT = (k) => ({ x: PINS[k][0], z: PINS[k][1] });

// --- the card -------------------------------------------------------------------------------------------------------
/** Each ball's mark: X a strike (a full rack all down), / a spare, - none, F a foul, else the count. */
export function marksOf(rolls, fl = []) {
  const out = [];
  let i = 0;
  for (let f = 0; f < 10 && i < rolls.length; f++) {
    // a rack's first ball, then its second (the tenth racks again after a strike or a spare)
    let fresh = true, prev = 0;
    for (let b = 0; b < (f === 9 ? 3 : 2) && i < rolls.length; b++, i++) {
      const v = rolls[i], foul = (fl[i] ?? 0) & FOUL, one = foul ? "F" : v === 0 ? "-" : String(v);
      if (fresh) {
        out.push(v === 10 && !foul ? "X" : one);
        if (v === 10 && !foul) {
          if (f < 9) break;
          continue;
        }
        (fresh = false), (prev = v);
      } else {
        const spare = !foul && prev + v === 10;
        out.push(spare ? "/" : one);
        if (f < 9 || !spare) {
          i++;
          break;
        }
        fresh = true;
      }
    }
    if (f < 9 && out.at(-1) === "X") i++;
  }
  return out;
}
/**
 * The scorecard: ten frames of boxes (two, three in the tenth; a strike's X in the second box as on a real card) and
 * the running total under each (null until its bonus balls are bowled), and the total so far.
 */
export function scorecard(rolls, fl = []) {
  const marks = marksOf(rolls, fl), sums = frameTotals(rolls), frames = [];
  let i = 0;
  for (let f = 0; f < 10; f++) {
    const n = f === 9 ? 3 : 2, box = [];
    if (f < 9 && marks[i] === "X") box.push({ t: "" }, { t: "X" }), i++;
    else
      for (let b = 0; b < n && i < marks.length; b++) {
        box.push({ t: marks[i], split: Boolean((fl[i] ?? 0) & SPLIT) });
        i++;
        if (f < 9 && b === 1) break;
        if (f === 9 && b === 1 && marks[i - 1] !== "/" && marks[i - 2] !== "X") break;
      }
    while (box.length < n) box.push({ t: "" });
    frames.push({ box, total: sums[f] ?? null });
  }
  return { frames, total: gameTotal(rolls) };
}
function totals(S) {
  const sc = [0, 0];
  for (const a of S.ath) sc[a.side] += gameTotal(S.rolls[a.i]);
  return sc;
}
function finish(S) {
  S.score = totals(S);
  S.over = true;
  S.ph = "over";
  S.winner = S.score[0] > S.score[1] ? 0 : S.score[1] > S.score[0] ? 1 : -1;
  S.events.push({ e: "over", winner: S.winner });
}

// --- people -------------------------------------------------------------------------------------------------------
function npcAim(S, a) {
  const lv = a.lvl, up = S.pins.filter((p) => p.st === 0);
  // the first ball: the pocket (just right of the head pin) with a hook in; a spare: at what's left
  if (up.length === 10) {
    // into the 1–3 pocket from the right, hooking in: the line that the hook bends onto it
    const spin = -(0.5 + 0.4 * lv.smart), power = 0.72 + 0.15 * lv.smart, speed = speedOf(power), tDry = (LANE.head - LANE.foul - LANE.oil) / speed;
    S.aim.x = 0.25;
    S.aim.ang = Math.atan((0.07 - S.aim.x - 0.5 * 1.5 * spin * tDry * tDry) / (LANE.head - LANE.foul));
    return { power, spin };
  }
  const cx = up.reduce((s, p) => s + p.x, 0) / Math.max(1, up.length), cz = up.reduce((s, p) => s + p.z, 0) / Math.max(1, up.length);
  S.aim.x = clamp(-cx * 0.8, -0.4, 0.4);
  S.aim.ang = Math.atan2(cx - S.aim.x, cz - LANE.foul);
  return { power: 0.8, spin: 0 };
}
function humanStep(S, h, raw, dt) {
  const a = S.ath[h.ath], inp = readInput(h, raw, dt), stood = a.hv;
  a.hv = raw?.hv ?? 0;
  if (a.hv !== (stood ?? 0) && S.ph === "aim" && bowler(S) === a) a.z = a.hv ? AT_LINE : STANCE;
  // (the meter starts when it's your ball: a press held before then counts from now)
  if (S.ph !== "aim" || bowler(S) !== a || S.timer > 0) return void (h.hold[A] = 0);
  S.waitT = (S.waitT ?? 0) + dt;
  if (raw?.m) return byHand(S, a, raw.m);
  const held = inp.k & A ? inp.held[A] + dt : inp.up & A ? inp.held[A] : 0;
  // held on past full: you run out of approach and slide over the line
  if (inp.k & A && meterOf(held).zone === "foul") return release(S, a, 1, a.spinIn ?? 0, true), (a.spinIn = 0);
  if (inp.k & A) {
    a.spinIn = (a.spinIn ?? 0) + (inp.x - (a.spinIn ?? 0)) * Math.min(1, dt * 4);
    return;
  }
  if (inp.up & A) {
    // only a real release bowls: a tap (a stray press) leaves the ball in your hands
    const spin = a.spinIn ?? 0;
    a.spinIn = 0;
    // (let go once the meter says over the line, as the page measured it: that's the foul it showed)
    if (meterOf(held).zone === "foul") release(S, a, 1, spin, true);
    else if (held >= METER.min) release(S, a, meterOf(held).v, spin);
    return;
  }
  // the stick lines you up across the approach (left and right: its up and down do nothing here)
  S.aim.x = clamp(S.aim.x + inp.x * dt * 0.9, -0.45, 0.45);
  // Q (C) turns your aim left, E (B) right, as you see it down the lane (+ang rolls it to +x: the bowler's left):
  // a tap a fine step, held it keeps turning
  for (const [bit, dir] of [[C, 1], [B, -1]]) {
    if (inp.down & bit) S.aim.ang += dir * AIM.step;
    else if (inp.k & bit && inp.held[bit] > AIM.hold) S.aim.ang += dir * AIM.rate * dt;
  }
  S.aim.ang = clamp(S.aim.ang, -AIM.max, AIM.max);
  a.x = S.aim.x;
  if (S.waitT > CLOCK) release(S, a, CLOCK_POWER, 0), S.events.push({ e: "clock", by: a.i }); // the shot clock ran out
}
export function step(S, inputs = {}, dt) {
  S.events = [];
  if (S.over) return S.events;
  S.t += dt;
  const cur = bowler(S);
  if (S.ph === "aim") {
    S.timer -= dt;
    for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
    if (S.ph === "aim" && !cur.human && S.timer <= -cur.lvl.react * 2) {
      const { power, spin } = npcAim(S, cur);
      release(S, cur, power, spin, S.rnd() < 0.04 * (1 - cur.lvl.smart)); // (a rookie oversteps now and then)
    }
    if (S.ph === "aim") S.ball.x = S.aim.x + 0.22;
    if (S.ph === "step") S.waitT = 0;
  } else if (S.ph === "step") {
    // the steps to the line, the ball swung back and through; a foul's slide ends past the line
    S.timer -= dt;
    const k = 1 - Math.max(0, S.timer) / STEP_S, end = S.rel.foul ? LANE.foul + 0.25 : SLIDE;
    cur.z = STANCE + (end - STANCE) * (k * k * (3 - 2 * k));
    cur.anim = k > 0.55 ? 7 : 0;
    const sw = Math.cos(k * Math.PI * 1.5);
    Object.assign(S.ball, { x: cur.x + 0.22, y: 0.45 + 0.3 * Math.abs(sw), z: cur.z - 0.5 * sw });
    if (S.timer <= 0) bowl(S, cur);
  } else if (S.ph === "roll") {
    S.timer += dt;
    physics(S, dt);
    const moving = S.pins.some((p) => p.st === 1);
    if ((S.ball.z >= LANE.pit && !moving) || S.timer > 7) {
      S.pins.forEach((p) => p.st === 1 && ((p.st = 2), (p.lie = true)));
      S.ph = "count";
      S.timer = 1.3;
    }
  } else if (S.ph === "count") {
    S.timer -= dt;
    if (S.timer <= 0) afterRoll(S);
  }
  for (const a of S.ath) if (a.act > 0) a.act -= dt;
  if (cur.act <= 0 && S.ph === "aim") cur.anim = 0;
  return S.events;
}

export function snap(S) {
  const a = [];
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, 0);
  const pins = [];
  for (const p of S.pins) pins.push(r2(p.x), r2(p.z), p.gone ? 3 : p.st, r2(p.tilt));
  return { ph: S.ph, sc: totals(S), a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], pins, turn: S.order[S.turn], go: S.ph === "aim" && S.timer <= 0 ? 1 : 0, clk: S.ph === "aim" && S.timer <= 0 && bowler(S).human ? Math.round(Math.max(0, CLOCK - (S.waitT ?? 0)) * 10) / 10 : null, fr: S.frame, n: S.ballN, aim: [r2(S.aim.x), Math.round(S.aim.ang * 10000) / 10000], rolls: S.rolls, fl: S.fl, h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])) };
}
export function result(S) {
  const sc = S.over ? S.score : totals(S);
  // (each bowler's own game too, for the boards: `i` the athlete, `key` a human's, `total` their game's pins, `frames` the card's)
  const players = S.ath.map((a) => {
    const c = scorecard(S.rolls[a.i], S.fl[a.i]);
    return { i: a.i, side: a.side, key: a.human ? a.key : null, name: a.name, total: c.total, frames: c.frames };
  });
  return { over: S.over, winner: S.winner, score: sc, line: `${sc[0]}–${sc[1]}`, card: S.ath.map((a) => ({ rolls: S.rolls[a.i], fl: S.fl[a.i] })), players };
}
/** The pins to come: each bowler's level's mean a frame, about 9 pins of spread a frame. */
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, S.winner === -1 ? 1 : 0];
  const sc = totals(S), left = Math.max(0, 10 - S.frame - 0.5) * S.size;
  const meanOf = (side) => S.ath.filter((a) => a.side === side).reduce((s, a) => s + (a.human ? MEAN.human : MEAN[a.lvl.id] ?? 150), 0) / S.size / 10;
  const edge = meanOf(0) - meanOf(1) + (pre - 0.5) * 4;
  return [shown(marginP(sc[0] - sc[1], edge, 12, left)), 0.01];
}
