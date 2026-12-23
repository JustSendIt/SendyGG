// Send Putt (pure): golf's putting on one big rolling green (a real green's speed: stimp 10, about 0.55 m/s² of roll
// resistance; slopes of up to a few per cent that bend every putt), a round of 9 holes (6 for 3 or 4 a side), two
// sides of 1 to 4 players, stroke play: whoever is furthest from the cup putts next, a ball dropping in at under about
// 1.3 m/s is holed (faster it lips out), six is the most a hole counts. The side with fewer strokes wins; level, a halve.
//
// Humans: the stick turns your line, B and C nudge it, hold A for the stroke's length (the meter) and let go. NPCs
// read the break by rolling the putt in their head (a few tries at the line and pace), then miss by their level.
import { A, B, C, G, athlete, clamp, gauss, len, levelOf, marginP, r2, readInput, roster, shown } from "../core.js";
import { mulberry } from "./goalgame.js";

export const SPORT = {
  id: "putt", name: "Send Putt", emoji: "⛳", sizes: [1, 4], real: 4, minutes: 10, draws: true, turns: true,
  blurb: "Nine holes on one rolling green, stroke play, 1 to 4 a side",
  help: { A: "Hold for the stroke, let go to putt", B: "Nudge left", C: "Nudge right", RUN: "—" },
};
export const GREEN = { R: 28.5, cupR: 0.054, ballR: 0.0214, roll: 0.55, holeMax: 6, capture: 1.3 };
export const HOLES = [
  [[-6, -21], [-3, -15.5]], [[6, -20], [15, -12]], [[21, -5], [14, 3]], [[22, 11], [11, 15]], [[9, 23], [1, 10]],
  [[-8, 21], [-15, 12]], [[-22, 8], [-15, -1]], [[-21, -9], [-8, -6]], [[-4, -1], [7, 5]],
];
const BUMPS = [[8, -6, 6, 0.18], [-10, 4, 7, -0.17], [2, 12, 5, 0.13], [-6, -14, 6, 0.15], [14, 8, 6, -0.13], [-15, -6, 5, 0.11], [18, -10, 5, 0.12]];
/** The green's height (m) at (x, z): a gentle tilt and some soft mounds. */
export function heightAt(x, z) {
  let h = 0.08 * Math.sin(0.11 * x + 0.7) * Math.cos(0.09 * z) + 0.003 * x;
  for (const [bx, bz, r, k] of BUMPS) h += k * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (r * r));
  return h;
}
const slope = (x, z, e = 0.05) => [(heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e)];
const MEAN = { rookie: 2.7, pro: 2.15, legend: 1.85, human: 2.4 };

export function create({ size = 1, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 1, 4);
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "putt", size, level, seed, rnd: mulberry(seed), t: 0, ph: "aim", timer: 1.2, holes: size <= 2 ? 9 : 6, hole: 0, ath: [], humans: [], balls: [], strokes: [], cur: 0, aim: 0, events: [], over: false, winner: -1, score: [0, 0], ball: { x: 0, y: 0, z: 0 } };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      S.ath.push(a);
      S.strokes.push([]);
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0 });
    }
  startHole(S);
  return S;
}
const cupOf = (S) => HOLES[S.hole][1];
function startHole(S) {
  const [tee] = HOLES[S.hole];
  S.balls = S.ath.map((a, k) => ({ x: tee[0] + ((k % 4) - 1.5) * 0.35, z: tee[1] + Math.floor(k / 4) * 0.35, vx: 0, vz: 0, n: 0, in: false }));
  next(S);
}
/** The next to putt: the furthest from the cup still out. */
function next(S) {
  const [cx, cz] = cupOf(S);
  let best = -1, bd = -1;
  S.balls.forEach((b, k) => {
    if (b.in) return;
    const d = len(b.x - cx, b.z - cz);
    if (d > bd) (bd = d), (best = k);
  });
  if (best < 0) return holeDone(S);
  S.cur = best;
  const b = S.balls[best];
  S.aim = Math.atan2(cx - b.x, cz - b.z);
  S.ph = "aim";
  S.timer = 1.0;
  S.waitT = 0;
  place(S);
}
function place(S) {
  const b = S.balls[S.cur];
  S.ath.forEach((a, k) => {
    if (k === S.cur) (a.x = b.x - Math.cos(S.aim) * 0.45), (a.z = b.z + Math.sin(S.aim) * 0.45), (a.ry = S.aim + Math.PI / 2);
    else {
      // the others stand off to the side of the line, out of the putter's way
      const ux = Math.sin(S.aim), uz = Math.cos(S.aim), side = k % 2 ? 1 : -1;
      a.x = b.x + uz * side * (3.2 + (k % 3) * 0.8) - ux * 1.5;
      a.z = b.z - ux * side * (3.2 + (k % 3) * 0.8) - uz * 1.5;
      a.ry = Math.atan2(cupOf(S)[0] - a.x, cupOf(S)[1] - a.z);
    }
  });
}
function holeDone(S) {
  S.balls.forEach((b, k) => S.strokes[k].push(Math.min(GREEN.holeMax, b.n)));
  S.events.push({ e: "hole", n: S.hole + 1 });
  S.hole++;
  if (S.hole >= S.holes) return finish(S);
  S.ph = "walk";
  S.timer = 2.2;
}
function finish(S) {
  S.score = totals(S);
  S.over = true;
  S.ph = "over";
  S.winner = S.score[0] < S.score[1] ? 0 : S.score[1] < S.score[0] ? 1 : -1;
  S.events.push({ e: "over", winner: S.winner });
}
function totals(S) {
  const sc = [0, 0];
  S.ath.forEach((a, k) => (sc[a.side] += S.strokes[k].reduce((s, v) => s + v, 0) + (S.ph !== "over" && S.balls[k] ? S.balls[k].n : 0)));
  return sc;
}

// --- the roll -----------------------------------------------------------------------------------------------------
/** Rolls a ball one step on the green: the slope pulls it (5/7 g for a rolling ball), the grass slows it. True while it moves. */
function roll(b, dt, cup) {
  const [sx, sz] = slope(b.x, b.z), k = (5 / 7) * G;
  b.vx -= k * sx * dt;
  b.vz -= k * sz * dt;
  const s = len(b.vx, b.vz), dec = GREEN.roll * dt;
  if (s <= dec && len(sx, sz) * k < GREEN.roll * 1.05) return (b.vx = b.vz = 0), false;
  if (s > 0) (b.vx -= (b.vx / s) * Math.min(s, dec)), (b.vz -= (b.vz / s) * Math.min(s, dec));
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  if (cup) {
    const d = len(b.x - cup[0], b.z - cup[1]);
    if (d < GREEN.cupR) {
      if (len(b.vx, b.vz) < GREEN.capture) return (b.in = true), (b.x = cup[0]), (b.z = cup[1]), (b.vx = b.vz = 0), false;
      // too fast: it lips out, turned a little off the cup's middle
      const ux = (b.x - cup[0]) / (d || 1), uz = (b.z - cup[1]) / (d || 1), vn = b.vx * ux + b.vz * uz;
      b.vx = (b.vx - 1.4 * vn * ux) * 0.7;
      b.vz = (b.vz - 1.4 * vn * uz) * 0.7;
    }
  }
  const r = len(b.x, b.z);
  if (r > GREEN.R) (b.x *= GREEN.R / r), (b.z *= GREEN.R / r), (b.vx = b.vz = 0);
  return true;
}
/** Where a putt from b at (speed, aim) stops (or holed), rolled in the head (the NPCs' read). */
function rollOut(b, speed, aim, cup) {
  const p = { x: b.x, z: b.z, vx: Math.sin(aim) * speed, vz: Math.cos(aim) * speed, in: false };
  for (let i = 0; i < 2400 && roll(p, 1 / 120, cup); i++);
  return p;
}
function putt(S, speed, aim) {
  const b = S.balls[S.cur];
  b.vx = Math.sin(aim) * speed;
  b.vz = Math.cos(aim) * speed;
  b.n++;
  S.ph = "roll";
  S.timer = 0;
  const a = S.ath[S.cur];
  a.anim = 8;
  a.act = 0.6;
  S.events.push({ e: "putt", by: a.i, n: b.n });
}
function npcRead(S, a) {
  const b = S.balls[S.cur], cup = cupOf(S), lv = a.lvl;
  let aim = Math.atan2(cup[0] - b.x, cup[1] - b.z), d = len(cup[0] - b.x, cup[1] - b.z), speed = Math.sqrt(2 * GREEN.roll * (d + 0.4));
  // a few tries in the head: the line corrected by where it misses across, the pace by how far past or short
  for (let k = 0; k < 6 + Math.round(lv.smart * 6); k++) {
    const p = rollOut(b, speed, aim, cup);
    if (p.in) break;
    const ux = Math.sin(aim), uz = Math.cos(aim), ex = p.x - cup[0], ez = p.z - cup[1];
    const across = ex * uz - ez * ux, along = ex * ux + ez * uz;
    aim -= clamp(across / Math.max(1, d), -0.2, 0.2) * 0.8; // (across: the miss the way a larger aim turns it)
    speed *= clamp(1 - (along - 0.35) / Math.max(2, d * 2.2), 0.75, 1.3);
  }
  return { speed: speed * (1 + gauss(S.rnd) * lv.power * 0.35), aim: aim + gauss(S.rnd) * lv.aim * 0.09 };
}
function humanStep(S, h, raw, dt) {
  const a = S.ath[h.ath], inp = readInput(h, raw, dt);
  if (S.ph !== "aim" || S.cur !== a.i || S.timer > 0) return;
  S.waitT += dt;
  if (inp.k & A) return void (a.charge = inp.held[A] + dt);
  if (inp.up & A) {
    const t = a.charge ?? 0, k = t <= 1.5 ? t / 1.5 : Math.max(0.5, 1 - (t - 1.5) * 0.5);
    a.charge = 0;
    return putt(S, 0.3 + 4.4 * k * k, S.aim); // the meter's square: fine touch on short putts
  }
  S.aim += inp.x * dt * 0.9 + (inp.down & B ? -0.01 : 0) + (inp.down & C ? 0.01 : 0);
  place(S);
  if (S.waitT > 30) putt(S, 1.5, S.aim);
}
export function step(S, inputs = {}, dt) {
  S.events = [];
  if (S.over) return S.events;
  S.t += dt;
  if (S.ph === "walk") {
    S.timer -= dt;
    if (S.timer <= 0) startHole(S);
  } else if (S.ph === "aim") {
    S.timer -= dt;
    for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
    const a = S.ath[S.cur];
    if (S.ph === "aim" && !a.human && S.timer <= -a.lvl.react * 3) {
      const r = npcRead(S, a);
      S.aim = r.aim;
      place(S);
      putt(S, r.speed, r.aim);
    }
  } else if (S.ph === "roll") {
    const b = S.balls[S.cur], cup = cupOf(S);
    let moving = false;
    for (let i = 0; i < 4; i++) moving = roll(b, dt / 4, cup) || moving;
    S.timer += dt;
    if (!moving || S.timer > 14) {
      b.vx = b.vz = 0;
      if (b.in) S.events.push({ e: "holed", by: S.cur, n: b.n });
      else if (b.n >= GREEN.holeMax) (b.in = true), S.events.push({ e: "pickup", by: S.cur });
      S.ph = "settle";
      S.timer = 0.9;
    }
  } else if (S.ph === "settle") {
    S.timer -= dt;
    if (S.timer <= 0) next(S);
  }
  for (const a of S.ath) if (a.act > 0) (a.act -= dt), a.act <= 0 && (a.anim = 0);
  const b = S.balls[S.cur];
  if (b) Object.assign(S.ball, { x: b.x, y: heightAt(b.x, b.z) + GREEN.ballR, z: b.z });
  return S.events;
}

export function snap(S) {
  const a = [];
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, 0);
  const balls = [];
  for (const b of S.balls) balls.push(r2(b.x), r2(b.z), b.in ? 1 : 0);
  return { ph: S.ph, sc: totals(S), a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], balls, hole: S.hole, holes: S.holes, cur: S.cur, aim: Math.round(S.aim * 1000) / 1000, strokes: S.strokes, h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])) };
}
export function result(S) {
  const sc = S.over ? S.score : totals(S);
  return { over: S.over, winner: S.winner, score: sc, line: `${sc[0]}–${sc[1]} strokes` };
}
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, S.winner === -1 ? 1 : 0];
  const sc = totals(S), left = Math.max(0, S.holes - S.hole - 0.5);
  const meanOf = (side) => S.ath.filter((a) => a.side === side).reduce((s, a) => s + (a.human ? MEAN.human : MEAN[a.lvl.id] ?? 2.2), 0);
  const edge = meanOf(1) - meanOf(0) + (pre - 0.5) * 0.6; // strokes a hole side 0 saves
  return [shown(marginP(sc[1] - sc[0], edge, 0.95 * Math.sqrt(S.size), left)), 0.02];
}
