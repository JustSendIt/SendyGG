// Send Slugger (pure): a bat-and-ball game on baseball's rules, on a diamond of 22 m bases (a little under baseball's
// 27.4), the mound 14.8 m out, the fence 86 m down the lines and 106 m to centre. 4 to 9 a side (NPCs fill the rest), three innings (extra
// innings to the fifth, then a draw), three outs a half, four balls walk, three strikes out (a foul is a strike but
// never the third), fly balls caught are out, grounders thrown to a base before the runner are out (forces, and the
// lead runner where the throw beats him), over the fence fair is a home run.
//
// Humans: at bat, A swings (time it as the pitch reaches the plate; the stick pulls it or pushes it the other way),
// B bunts. Pitching (the fielding side's first human), the stick picks the spot, then A throws a fastball (hold for
// pace), B a curve, C a changeup. Fielding and running are the NPCs' (Wii-style): they read the ball, chase it, catch
// it by level, throw to where they can beat the runner, and run as far as is safe.
//
// By hand (VR, hand.js): the bat is where your arms have it, and a pitch is thrown. What the ball does off the wood is
// where it was met along the bat, how fast that was going and which way (offBat); a hard swing that meets nothing is a
// strike. Pitches to a bat in the hand take a third longer to get there: a headset shows them that much later.
import { A, B, C, G, athlete, clamp, gauss, goalOdds, len, levelOf, r2, readInput, roster, seek, moveAthlete, shown } from "../core.js";
import { mulberry } from "./goalgame.js";
import { near, sent, size as speedOf } from "./hand.js";

export const SPORT = {
  id: "slugger", name: "Send Slugger", emoji: "⚾", sizes: [4, 9], real: 9, minutes: 14, draws: true, turns: true,
  blurb: "Bat-and-ball on a full diamond: nine a side, three innings, real counts and outs",
  help: { A: "Swing (time it) · Fastball (hold for pace)", B: "Bunt · Curveball", C: "Changeup", RUN: "—" },
};
// The diamond as baseball's: first base on the batter's right as they face the pitcher, so the runners go round it
// counter-clockwise seen from above (home, first, second, third: the owner, 2026-12-15). The field's frame is the world's
// (x, y up, z): a batter at home facing +z has -x on their right, so first base, right field and the right-side
// infielders are on -x, and third, left field and the shortstop on +x.
const HOME = [0, -44], BASES = [HOME, [-15.56, -28.44], [0, -12.89], [15.56, -28.44]], MOUND = [0, -29.2];
export const FIELD = { home: HOME, bases: BASES, mound: MOUND, fence: 62, fenceH: 3, zone: { x: 0.28, y0: 0.45, y1: 1.15 } };
const POS = { P: MOUND, SS: [6.5, -14], CF: [0, 26], "1B": [-12.5, -25.5], "2B": [-6.5, -14], "3B": [12.5, -25.5], LF: [25, 13], RF: [-25, 13], C: [-0.5, -46.8] }; // (the catcher a step back and to the first-base side: the batter and the swing stay in view from behind the plate)
const ORDER = ["P", "SS", "CF", "1B", "2B", "3B", "LF", "RF", "C"];
const COVER = { 1: "1B", 2: "2B", 3: "3B", 0: "C" };
const BALL = { r: 0.037, g: G, drag: 0.0032, rest: 0.42, grip: 0.7, roll: 0.55, stick: 1 };
const RUN = { walk: 4, run: 7.6, accel: 9, decel: 10, turn: 14 }, THROW = 27, INNINGS = 3, MAX_INN = 5;

export function create({ size = 9, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 4, 9); // four at least: with the bases loaded the batter is still a fourth
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "slugger", size, level, seed, rnd: mulberry(seed), t: 0, ph: "switch", timer: 2, inning: 1, top: true, outs: 0, balls: 0, strikes: 0, score: [0, 0], ath: [], humans: [], ball: { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 }, runners: [], up: [0, 0], pitch: null, play: null, events: [], over: false, winner: -1 };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      a.pos = ORDER[i];
      S.ath.push(a);
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0 });
    }
  S.gp = [0, 1].map(() => ({ bat: "balanced", pitch: "mix" }));
  S.ready = [false, false];
  S.plan = S.humans.length > 0;
  if (S.plan) S.timer = PLAN_S;
  return S;
}
// A team's plan (the call card before each half-inning, changeable any time; game/meta/sports.mjs sends each side its
// own): its batters' stance, and what its pitcher throws (an NPC's; a human picks each pitch with A, B and C).
const STANCES = {
  balanced: { name: "Balanced", tip: "A normal swing: good timing, good pop", win: 1, pop: 0 },
  power: { name: "Power", tip: "Swing for the fences: more distance, a smaller window to time it", win: 0.8, pop: 5 },
  contact: { name: "Contact", tip: "Choke up and put it in play: a bigger window, less distance", win: 1.3, pop: -4 },
  small: { name: "Small ball", tip: "Bunt and run: NPC batters lay one down to move the runners", win: 1.15, pop: -3, bunt: 0.35 },
};
const PITCH_PLANS = {
  mix: { name: "Mix it up", tip: "Fastballs, curves and changeups, kept guessing", mix: [0.6, 0.82] },
  heat: { name: "Heat", tip: "Mostly fastballs, hard and in the zone", mix: [0.85, 0.95], zone: 0.1 },
  junk: { name: "Off-speed", tip: "Curves and changeups: slow it down and make them chase", mix: [0.25, 0.65] },
  corners: { name: "Paint the corners", tip: "On the edges of the zone: fewer hittable pitches, more walks", mix: [0.6, 0.82], edge: true },
};
const PLAN_S = 9; // s: the wait before a half-inning while a team with a human in it picks its plan
const batting = (S) => (S.top ? 0 : 1);
const fielding = (S) => 1 - batting(S);
const fielders = (S) => S.ath.filter((a) => a.side === fielding(S));
const batterOf = (S) => S.ath.filter((a) => a.side === batting(S))[S.up[batting(S)] % S.size];
const pitcherOf = (S) => fielders(S).find((a) => a.pos === "P");
const at = (a, p) => ((a.x = p[0]), (a.z = p[1]));
const fair = (x, z) => z - HOME[1] >= Math.abs(x) - 0.01;

export function setPitch(S) {
  // everyone to their places: the fielders at their positions, the batter at the plate, runners on their bases
  for (const a of fielders(S)) at(a, POS[a.pos]), (a.ry = Math.atan2(HOME[0] - a.x, HOME[1] - a.z)), (a.anim = 0), (a.y = 0), (a.vx = a.vz = 0);
  const onBase = new Set(S.runners.map((r) => r.ath));
  const bench = S.ath.filter((a) => a.side === batting(S) && !onBase.has(a.i));
  bench.forEach((a, k) => at(a, [(a.side ? 1 : -1) * (20 + k * 0.9), -48]));
  const bat = batterOf(S);
  // (a right-handed batter: in the box on the third-base side, facing the plate; one with a bat in their left hand, across it)
  const box = bat.hv === 2 ? -1 : 1;
  at(bat, [box * (bat.hv ? 0.86 : 0.7), HOME[1]]);
  bat.ry = (-box * Math.PI) / 2;
  for (const r of S.runners) at(S.ath[r.ath], BASES[r.base]);
  S.ph = "pitch";
  S.timer = 1.2;
  S.waitT = 0;
  S.pitch = null;
  S.play = null;
  S.swung = false;
  S.bunted = false;
  const p = pitcherOf(S);
  Object.assign(S.ball, { x: p.x + 0.3, y: 1.4, z: p.z, vx: 0, vy: 0, vz: 0 });
}
function halfOver(S) {
  S.events.push({ e: "side", inning: S.inning, top: S.top });
  S.runners = [];
  S.outs = 0;
  S.balls = S.strikes = 0;
  if (!S.top) {
    if (S.inning >= INNINGS && S.score[0] !== S.score[1]) return finish(S);
    if (S.inning >= MAX_INN) return finish(S);
    S.inning++;
  } else if (S.inning >= INNINGS && S.score[1] > S.score[0]) return finish(S); // the home side leads: no need for its last half
  S.top = !S.top;
  S.ph = "switch";
  S.timer = S.humans.length ? PLAN_S : 3;
  if (S.humans.length) (S.plan = true), (S.ready = [false, false]);
}
function finish(S) {
  S.over = true;
  S.ph = "over";
  S.winner = S.score[0] > S.score[1] ? 0 : S.score[1] > S.score[0] ? 1 : -1;
  S.events.push({ e: "over", winner: S.winner });
}
function out(S, why, who) {
  S.outs++;
  S.events.push({ e: "out", why, by: who, outs: S.outs });
  if (S.outs >= 3) return halfOver(S), true;
  return false;
}
function nextBatter(S) {
  S.up[batting(S)]++;
  S.balls = S.strikes = 0;
}
function walk(S) {
  // a walk: forced runners move up one
  const taken = new Set(S.runners.map((r) => r.base));
  for (const b of [3, 2, 1]) {
    const r = S.runners.find((x) => x.base === b);
    if (!r) continue;
    let forced = true;
    for (let k = 1; k < b; k++) if (!taken.has(k)) forced = false;
    if (forced) r.base++;
  }
  S.runners = S.runners.filter((r) => (r.base >= 4 ? (S.score[batting(S)]++, S.events.push({ e: "run", by: r.ath }), false) : true));
  S.runners.push({ ath: batterOf(S).i, base: 1 });
  S.events.push({ e: "walk" });
  nextBatter(S);
}

// --- the pitch ----------------------------------------------------------------------------------------------------
function throwPitch(S, kind, power, aim, hand = null) {
  const lv = pitcherOf(S).lvl, v = kind === "fast" ? 21 + 7 * clamp(power, 0, 1.1) : kind === "curve" ? 19 : 16.5;
  const strikeWant = aim ?? [(S.rnd() - 0.5) * 0.5, 0.55 + S.rnd() * 0.5];
  const x = strikeWant[0] + gauss(S.rnd) * (lv.aim * 0.9 + 0.03), y = strikeWant[1] + gauss(S.rnd) * (lv.aim * 0.7 + 0.03);
  const from = hand?.b ?? [MOUND[0] + 0.2, 1.8, MOUND[1] - 0.8], to = [x, y, HOME[1]], d = from[2] - to[2], T = (Math.abs(d) / v) * (batterOf(S).hv ? 1.33 : 1);
  S.pitch = { kind, from, to, T, t0: S.t, brk: kind === "curve" ? (hand ? Math.sign(hand.w) || 1 : S.rnd() < 0.5 ? -1 : 1) * 0.45 : 0, drop: kind === "change" ? 0.15 : 0, strike: Math.abs(x) <= FIELD.zone.x && y >= FIELD.zone.y0 && y <= FIELD.zone.y1 };
  S.ph = "flight";
  pitcherOf(S).anim = 8;
  pitcherOf(S).act = 0.5;
  S.events.push({ e: "pitch", kind, speed: Math.round(v * 3.6), ...(hand ? { hand: true, by: pitcherOf(S).i } : {}) });
  // an NPC at the plate makes up its mind now: swing at strikes (by level), chase some balls
  const bat = batterOf(S);
  if (!bat.human) {
    const lb = bat.lvl, go = S.pitch.strike ? S.rnd() < 0.72 + 0.22 * lb.smart : S.rnd() < 0.4 * (1 - lb.smart);
    S.npcSwing = go ? S.pitch.t0 + T + gauss(S.rnd) * (0.075 - 0.045 * lb.smart) * (kind === "fast" ? 1 : 1.4) : null;
  } else S.npcSwing = null;
}
function pitchAt(S, t) {
  // from the hand to the target: under gravity's arc, a curve's break coming late (it ends where it was aimed)
  const p = S.pitch, k = clamp((t - p.t0) / p.T, 0, 1.4);
  const x = p.from[0] + (p.to[0] - p.brk - p.from[0]) * k + p.brk * k * k;
  const y = p.from[1] + (p.to[1] - p.from[1]) * k + 0.5 * G * p.T * p.T * k * (1 - k) * (1 - p.drop);
  const z = p.from[2] + (p.to[2] - p.from[2]) * k;
  return [x, y, z];
}
function swing(S, bunt, aimX) {
  if (S.swung || S.ph !== "flight") return;
  S.swung = true;
  S.bunted = bunt;
  const bat = batterOf(S), p = S.pitch, err = S.t - (p.t0 + p.T), win = bunt ? 0.2 : 0.11 * (STANCES[S.gp[bat.side].bat]?.win ?? 1);
  bat.anim = bunt ? 9 : 7;
  bat.act = 0.5;
  const reach = Math.abs(p.to[0]) < 0.55 && p.to[1] > 0.25 && p.to[1] < 1.45;
  if (Math.abs(err) > win || !reach) {
    S.events.push({ e: "swingMiss" });
    return strike(S, false);
  }
  const q = (1 - Math.abs(err) / win) * (p.strike ? 1 : 0.7) * (bat.human ? 1 : 0.8 + 0.25 * bat.lvl.smart);
  contact(S, bat, q, err, bunt, aimX);
}
function strike(S, foul) {
  if (foul && S.strikes >= 2) return S.events.push({ e: "foul" }), endPitch(S);
  S.strikes++;
  S.events.push({ e: foul ? "foul" : "strike", n: S.strikes });
  if (S.strikes >= 3) {
    nextBatter(S);
    if (out(S, "strikeout")) return;
  }
  endPitch(S);
}
function endPitch(S) {
  if (S.ph === "switch" || S.over) return;
  S.ph = "dead";
  S.timer = 1.2;
}

// --- by hand ------------------------------------------------------------------------------------------------------
/** The bat as it's held, m from the middle of the hand: where its barrel starts, its sweetest spot, its end; how fast a ball ever leaves it. */
export const BAT = { from: 0.18, sweet: 0.58, end: 0.76, hot: 46 };
/**
 * A pitch at `v` met by a bat: at `along` m from the hand, that part of it going at `r`, the ball `over` m above the wood's
 * middle. A bat gives back about a fifth of the pitch at its sweet spot and takes some away at its ends; the swing gives
 * the rest. Under the ball sends it up, over it drives it into the ground.
 */
export function offBat(v, r, along, over) {
  const fast = speedOf(r), q = clamp(0.22 - 1.5 * Math.abs(along - BAT.sweet) ** 1.3, -0.12, 0.22), good = clamp((q + 0.12) / 0.34, 0, 1);
  if (fast < 3) {
    // (barely moving: a bunt)
    const s = 5 + fast, side = clamp((r[0] / 3) * 0.5, -0.6, 0.6);
    return { v: [Math.sin(side) * s, -0.6, Math.cos(side) * s], q: 0.3, bunt: true };
  }
  const exit = Math.min(BAT.hot, q * speedOf(v) + (1 + q) * fast * 1.55), flat = Math.hypot(r[0], r[2]) || 1;
  const way = Math.atan2(r[0], r[2]), lift = clamp(Math.atan2(r[1], flat) * 0.6 + clamp(over / 0.13, -1, 1) * 0.55 + 0.14, -0.7, 1.25);
  // (a swing that comes round the plate the right way; one a little early or late is pulled or pushed, as it would be)
  const spray = Math.abs(way) < 1.9 ? way * 0.72 : way, h = Math.cos(lift) * exit;
  return { v: [Math.sin(spray) * h, Math.sin(lift) * exit, Math.cos(spray) * h], q: good, bunt: false };
}
/** A pitch as it left the hand, at `v` (m/s) from b, its wrist turning at `w` (rad/s): { kind, power, aim }. A straight throw is a strike. */
export function offHand(b, v, w) {
  const fast = speedOf(v), flat = Math.hypot(v[0], v[2]) || 1, kind = Math.abs(w) > 9 ? "curve" : fast < 4.2 ? "change" : "fast";
  const off = Math.atan2(v[0], -v[2]) - Math.atan2(-b[0], b[2] - HOME[1]), up = Math.atan2(v[1], flat);
  return { kind, power: clamp((fast - 3) / 5, 0, 1.1), aim: [clamp(off * 1.15, -0.75, 0.75), clamp(0.82 + (up - 0.05) * 1.1, 0.15, 1.9)] };
}
function byHand(S, a, m) {
  if (m.s === "pitch") {
    if (S.ph !== "pitch" || S.timer > 0.2 || pitcherOf(S) !== a || Math.hypot(m.b[0] - a.x, m.b[2] - a.z) > 3) return;
    const { kind, power, aim } = offHand(m.b, m.v, m.w);
    return throwPitch(S, kind, power, aim, m);
  }
  if (S.ph !== "flight" || S.swung || batterOf(S) !== a) return;
  if (m.s === "miss") {
    if (Math.abs(S.t - S.pitch.t0 - S.pitch.T) < 0.5) (S.swung = true), (a.anim = 7), (a.act = 0.5), S.events.push({ e: "swingMiss", hand: true }), strike(S, false);
    return;
  }
  if ((m.s !== "hit" && m.s !== "bunt") || Math.abs(S.ball.z - HOME[1]) > 2.4 || !near(a, S.ball, m.b, 2.4)) return;
  S.swung = true;
  S.bunted = m.s === "bunt";
  a.anim = S.bunted ? 9 : 7;
  a.act = 0.5;
  sent(S.ball, m, BAT.hot);
  met(S, a, clamp(m.w, 0, 1), S.bunted, true);
}

// --- the batted ball ----------------------------------------------------------------------------------------------
function contact(S, bat, q, err, bunt, aimX) {
  const exit = bunt ? 6 + S.rnd() * 3 : 17 + 25 * q + S.rnd() * 3 + (STANCES[S.gp[bat.side].bat]?.pop ?? 0) * q;
  // poor contact: on the ground or straight up; good: line drives and fly balls
  const launch = bunt ? -0.15 : q > 0.75 ? 0.18 + S.rnd() * 0.42 : q > 0.45 ? -0.1 + S.rnd() * 0.5 : S.rnd() < 0.5 ? -0.3 + S.rnd() * 0.25 : 0.9 + S.rnd() * 0.35;
  // early (err < 0) pulls it to left field (+x), late pushes it to right field (-x); the stick (already in the field's
  // frame: sports/main.js turns it from the camera's view) adds its own
  const spray = clamp(-err * 6 + (aimX ?? 0) * 0.35 + gauss(S.rnd) * 0.22, -1.2, 1.2) * 0.75;
  const h = Math.cos(launch) * exit;
  Object.assign(S.ball, { x: 0, y: 0.9, z: HOME[1] + 0.6, vx: Math.sin(spray) * h, vy: Math.sin(launch) * exit, vz: Math.cos(spray) * h });
  met(S, bat, q, bunt);
}
/** The ball's off the bat: it's in play. */
function met(S, bat, q, bunt, hand) {
  S.ph = "play";
  S.play = { air: true, landed: false, holder: -1, thrown: null, t0: S.t, foulCheck: true, hit: true };
  S.events.push({ e: "contact", q: r2(q), bunt, ...(hand ? { hand, by: bat.i } : {}) });
  // runners: the batter runs to first; forced runners run; others hold on a fly, go on a grounder past the infield
  S.runners.push({ ath: bat.i, base: 0, to: 1, batter: true });
  orderRunners(S);
  for (const r of S.runners) r.to = forced(S, r) ? r.base + 1 : r.base;
  nextBatter(S);
}
function orderRunners(S) {
  S.runners.sort((a, b) => b.base - a.base);
}
function forced(S, r) {
  if (r.batter) return true;
  for (let b = 1; b <= r.base; b++) if (!S.runners.some((x) => x !== r && (x.base === b - 1 || (x.batter && b === 1)))) return false;
  return true;
}
function playStep(S, dt) {
  const b = S.ball, pl = S.play;
  // the ball: held, thrown, or loose
  if (pl.holder >= 0) {
    const h = S.ath[pl.holder];
    Object.assign(b, { x: h.x + 0.3, y: 1.2, z: h.z, vx: 0, vy: 0, vz: 0 });
  } else if (pl.thrown) {
    const th = pl.thrown, k = clamp((S.t - th.t0) / th.T, 0, 1);
    b.x = th.from[0] + (th.to[0] - th.from[0]) * k;
    b.z = th.from[1] + (th.to[1] - th.from[1]) * k;
    b.y = 1.5 + Math.sin(k * Math.PI) * th.arc;
    if (k >= 1) arrive(S, th);
  } else {
    const wasY = b.y, wasR = len(b.x, b.z);
    b.vy -= G * dt;
    const sp = Math.hypot(b.vx, b.vy, b.vz), dk = Math.max(0, 1 - BALL.drag * sp * dt);
    (b.vx *= dk), (b.vy *= dk), (b.vz *= dk);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    const r = len(b.x, b.z);
    if (r > FIELD.fence && wasR <= FIELD.fence) {
      if (b.y > FIELD.fenceH && pl.air && fair(b.x, b.z)) return homeRun(S);
      // off the wall
      const ux = b.x / r, uz = b.z / r, vn = b.vx * ux + b.vz * uz;
      b.vx = (b.vx - 1.6 * vn * ux) * 0.5;
      b.vz = (b.vz - 1.6 * vn * uz) * 0.5;
      b.x = ux * (FIELD.fence - 0.1);
      b.z = uz * (FIELD.fence - 0.1);
    }
    if (b.y <= BALL.r) {
      b.y = BALL.r;
      if (pl.air) {
        pl.air = false;
        // its first landing (or passing first or third) decides fair or foul
        if (!fair(b.x, b.z) && len(b.x - HOME[0], b.z - HOME[1]) < 30) return foulBall(S);
        if (!fair(b.x, b.z)) return foulBall(S);
        pl.landed = true;
        S.events.push({ e: "hit" });
        for (const rr of S.runners) rr.to = Math.max(rr.to, Math.min(4, rr.base + 1));
      }
      if (b.vy < -1) (b.vy = -b.vy * BALL.rest), (b.vx *= BALL.grip), (b.vz *= BALL.grip);
      else {
        b.vy = 0;
        const k = Math.max(0, 1 - BALL.roll * dt * 1.5);
        (b.vx *= k), (b.vz *= k);
      }
    }
    // a grounder past the bags: fair or foul as it goes by
    if (!pl.air && pl.foulCheck && len(b.x - HOME[0], b.z - HOME[1]) > 22) {
      pl.foulCheck = false;
      if (!fair(b.x, b.z)) return foulBall(S);
      for (const rr of S.runners) rr.to = Math.max(rr.to, Math.min(4, rr.base + 1));
    }
    if (!pl.air && pl.foulCheck && !fair(b.x, b.z) && len(b.vx, b.vz) < 0.5) return foulBall(S);
  }
  if (S.ph !== "play") return;
  fieldStep(S, dt);
  runStep(S, dt);
  // over when every runner stands on a base and a fielder holds the ball in the infield (or it's back at the mound)
  const settled = S.runners.every((r) => r.base === r.to && !r.moving);
  if (pl.holder >= 0 && settled && !pl.thrown) {
    pl.idle = (pl.idle ?? 0) + dt;
    if (pl.idle > 0.6) endPitch(S);
  }
  if (S.t - pl.t0 > 30) endPitch(S);
}
export function foulBall(S) {
  // undo the batter's run: he's back up with the count
  S.runners = S.runners.filter((r) => !r.batter);
  for (const r of S.runners) r.to = r.base;
  S.up[batting(S)]--;
  strike(S, !S.bunted); // a foul bunt with two strikes is strike three
}
function homeRun(S) {
  const n = S.runners.length;
  S.score[batting(S)] += n;
  S.events.push({ e: "homer", runs: n });
  S.runners = [];
  endPitch(S);
}
function fieldStep(S, dt) {
  const b = S.ball, pl = S.play, fs = fielders(S);
  // who chases: the one who gets there first (a fly's landing spot, else along the grounder's path)
  if (pl.holder < 0 && !pl.thrown) {
    let best = null, bt = Infinity, spot = null;
    for (const f of fs) {
      const it = reach(S, f);
      if (it.t < bt) (bt = it.t), (best = f), (spot = it);
    }
    for (const f of fs) {
      if (f === best) {
        f.wish = seek(f, spot.x, spot.z, 0.6);
        f.run = true;
      } else {
        const cover = Object.entries(COVER).find(([, p]) => p === f.pos);
        f.wish = seek(f, ...(cover ? BASES[+cover[0]] : POS[f.pos]), 1);
        f.run = Boolean(cover);
      }
      moveAthlete(f, f.wish[0], f.wish[1], f.run, dt, RUN);
      // the catch (or the pick-up)
      if (len(b.x - f.x, b.z - f.z) < 1.1 && b.y < 2.7 && f.cool <= 0) {
        const p = pl.air ? 0.84 + 0.14 * f.lvl.smart : 0.9 + 0.09 * f.lvl.smart;
        if (S.rnd() < p * (1 - Math.max(0, len(b.vx, b.vz) - 25) * 0.02)) {
          pl.holder = f.i;
          f.hold = 0;
          if (pl.air) {
            S.events.push({ e: "catch", by: f.i });
            // a fly ball caught: the batter is out, the runners go back
            S.runners = S.runners.filter((r) => !r.batter);
            for (const r of S.runners) r.to = r.base;
            if (out(S, "flyout", f.i)) return;
          } else S.events.push({ e: "fielded", by: f.i });
        } else (f.cool = 0.6), (b.vx *= 0.3), (b.vz *= 0.3), (b.vy = 1.5), S.events.push({ e: "bobble", by: f.i });
      }
    }
    return;
  }
  for (const f of fs) {
    if (f.i === pl.holder) continue;
    const cover = Object.entries(COVER).find(([, p]) => p === f.pos);
    f.wish = seek(f, ...(cover ? BASES[+cover[0]] : POS[f.pos]), 1);
    moveAthlete(f, f.wish[0], f.wish[1], true, dt, RUN);
  }
  if (pl.holder >= 0 && !pl.thrown) {
    const h = S.ath[pl.holder];
    h.hold = (h.hold ?? 0) + dt;
    if (h.hold < 0.35 + 0.3 * (1 - h.lvl.smart)) return;
    // throw where a runner can be beaten (the lead one first), else back to the mound
    let target = null;
    for (const r of [...S.runners].sort((p, q) => q.to - p.to)) {
      if (r.base === r.to && !r.moving) continue;
      const base = BASES[r.to % 4], ra = S.ath[r.ath], runT = len(base[0] - ra.x, base[1] - ra.z) / (RUN.run * ra.lvl.speed);
      const thT = len(base[0] - h.x, base[1] - h.z) / THROW + 0.1;
      if (thT + 0.15 < runT || (r.to === 1 && r.batter && thT < runT + 0.05)) {
        target = { base: r.to % 4, to: base };
        break;
      }
    }
    if (!target && len(h.x - MOUND[0], h.z - MOUND[1]) > 25) target = { base: -1, to: [MOUND[0], MOUND[1]] };
    if (!target) return;
    const d = len(target.to[0] - h.x, target.to[1] - h.z);
    pl.thrown = { from: [h.x, h.z], to: target.to, base: target.base, t0: S.t, T: d / THROW + 0.12, arc: Math.min(6, d * 0.06) };
    pl.holder = -1;
    h.anim = 8;
    h.act = 0.4;
    S.events.push({ e: "throw", by: h.i, base: target.base });
  }
}
function arrive(S, th) {
  const pl = S.play;
  pl.thrown = null;
  const fs = fielders(S), catcher = th.base >= 0 ? fs.find((f) => f.pos === COVER[th.base]) ?? fs[0] : pitcherOf(S);
  pl.holder = catcher.i;
  catcher.hold = 0;
  at(catcher, th.to);
  if (th.base < 0) return;
  // a runner headed there who isn't there yet is out
  const r = S.runners.find((x) => x.to % 4 === th.base && x.moving);
  if (r) {
    S.runners = S.runners.filter((x) => x !== r);
    S.events.push({ e: "thrownOut", base: th.base });
    out(S, "thrown", catcher.i);
  }
}
function reach(S, f) {
  // the first moment (s) f can be where the ball will be, flying as it does (a fly) or rolling on
  const b = S.ball, p = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz }, sp = RUN.run * f.lvl.speed, dt = 0.08;
  for (let t = 0; t < 6; t += dt) {
    p.vy -= G * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.y < 0) (p.y = 0), (p.vy = Math.abs(p.vy) * BALL.rest), (p.vx *= 0.85), (p.vz *= 0.85);
    if (p.y < 2.5 && len(p.x - f.x, p.z - f.z) <= sp * t + 0.8) return { x: p.x, z: p.z, t };
  }
  return { x: p.x, z: p.z, t: 6 + len(p.x - f.x, p.z - f.z) / sp };
}
function runStep(S, dt) {
  const pl = S.play, b = S.ball;
  for (const r of S.runners) {
    const a = S.ath[r.ath];
    if (r.base >= 4) continue;
    // a fly still up: hold (a forced runner still runs)
    if (pl.air && !r.batter && !forced(S, r)) r.to = r.base;
    if (r.to > r.base) {
      const goal = BASES[(r.base + 1) % 4];
      a.wish = seek(a, goal[0], goal[1], 0.3);
      r.moving = true;
      moveAthlete(a, a.wish[0], a.wish[1], true, dt, RUN);
      if (len(goal[0] - a.x, goal[1] - a.z) < 0.4) {
        r.base++;
        at(a, goal);
        if (r.base >= 4) {
          S.score[batting(S)]++;
          S.events.push({ e: "run", by: a.i });
          continue;
        }
        r.moving = false;
        // one more? when the ball is far from that base and nobody can beat him there
        if (r.base === r.to && !pl.air && pl.landed && r.base < 4) {
          const next = BASES[(r.base + 1) % 4], runT = len(next[0] - a.x, next[1] - a.z) / (RUN.run * a.lvl.speed);
          const ballT = len(next[0] - b.x, next[1] - b.z) / THROW + (pl.holder < 0 && !pl.thrown ? 1.2 : 0.35);
          if (ballT > runT + 0.5 * (1.3 - a.lvl.smart) && !S.runners.some((o) => o !== r && o.base === r.base + 1 && o.to === o.base)) r.to = r.base + 1;
        }
      }
    } else r.moving = false;
  }
  S.runners = S.runners.filter((r) => r.base < 4);
}

// --- people -------------------------------------------------------------------------------------------------------
function humanStep(S, h, raw, dt) {
  const a = S.ath[h.ath], inp = readInput(h, raw, dt);
  a.hv = raw?.hv ?? 0;
  if (raw?.m) byHand(S, a, raw.m);
  if (S.ph === "pitch" && a.side === fielding(S) && S.humans.find((x) => x.side === fielding(S)) === h && S.timer <= 0) {
    S.waitT += dt;
    const aim = [clamp(inp.x, -1, 1) * 0.45, clamp(0.8 + inp.z * 0.45, 0.3, 1.35)];
    if (inp.up & A) return throwPitch(S, "fast", inp.held[A] / 0.8, aim);
    if (inp.down & B) return throwPitch(S, "curve", 0, aim);
    if (inp.down & C) return throwPitch(S, "change", 0, aim);
    if (S.waitT > (a.hv ? 25 : 12)) return throwPitch(S, "fast", 0.6, null);
  }
  if (S.ph === "flight" && batterOf(S) === a) {
    if (inp.down & A) swing(S, false, inp.x);
    else if (inp.down & B) swing(S, true, inp.x);
  }
}
/** The plan card for one side: open before each half-inning (changeable any time). */
export function calls(S, side) {
  if (S.over) return null;
  return {
    open: S.plan, any: true, clock: S.plan ? Math.max(0, Math.ceil(S.timer)) : null, go: "Play ball", ready: Boolean(S.ready[side]), msg: `${S.top ? "Top" : "Bottom"} of the ${S.inning}${["st", "nd", "rd"][S.inning - 1] ?? "th"}: you're ${batting(S) === side ? "batting" : "in the field"}`,
    kinds: [
      { kind: "bat", label: "Batting stance", pick: S.gp[side].bat, options: Object.entries(STANCES).map(([id, o]) => ({ id, name: o.name, tip: o.tip })) },
      { kind: "pitch", label: "Pitch plan", pick: S.gp[side].pitch, options: Object.entries(PITCH_PLANS).map(([id, o]) => ({ id, name: o.name, tip: `${o.tip}${S.humans.some((h) => h.side === side) ? " (an NPC pitcher's: yours are A, B and C)" : ""}` })) },
    ],
  };
}
export function call(S, side, kind, id) {
  if (S.over) return false;
  if (kind === "bat" && STANCES[id]) return (S.gp[side].bat = id), true;
  if (kind === "pitch" && PITCH_PLANS[id]) return (S.gp[side].pitch = id), true;
  if (kind !== "go" || !S.plan) return false;
  S.ready[side] = true;
  if ([0, 1].every((s) => S.ready[s] || !S.humans.some((h) => h.side === s))) S.timer = Math.min(S.timer, 0.5);
  return true;
}
export function step(S, inputs = {}, dt) {
  S.events = [];
  if (S.over) return S.events;
  S.t += dt;
  if (S.ph === "switch") {
    S.timer -= dt;
    if (S.timer <= 0) (S.plan = false), setPitch(S);
    return S.events;
  }
  if (S.ph === "dead") {
    S.timer -= dt;
    if (S.timer <= 0) setPitch(S);
  }
  for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
  if (S.ph === "pitch") {
    S.timer -= dt;
    const p = pitcherOf(S), humanPitcher = S.humans.some((h) => h.side === fielding(S));
    if (!humanPitcher && S.timer <= -0.4 - p.lvl.react) {
      const pl = PITCH_PLANS[S.gp[fielding(S)].pitch] ?? PITCH_PLANS.mix, lv = p.lvl, r = S.rnd(), kind = r < pl.mix[0] ? "fast" : r < pl.mix[1] ? "curve" : "change";
      const inZone = S.rnd() < 0.55 + 0.35 * lv.smart + (pl.zone ?? 0) - (pl.edge ? 0.2 : 0);
      const aim = inZone ? [(S.rnd() - 0.5) * (pl.edge ? 0.6 : 0.44), 0.55 + S.rnd() * 0.5] : [(S.rnd() < 0.5 ? -1 : 1) * (0.32 + S.rnd() * 0.2), 0.4 + S.rnd() * 0.9];
      throwPitch(S, kind, 0.7 + 0.3 * lv.smart, aim);
    }
  } else if (S.ph === "flight") {
    const [x, y, z] = pitchAt(S, S.t);
    Object.assign(S.ball, { x, y, z });
    if (S.npcSwing != null && S.t >= S.npcSwing) {
      const bat = batterOf(S), aimX = (S.rnd() - 0.5) * bat.lvl.smart;
      S.npcSwing = null;
      // small ball: with a runner on and fewer than two strikes, an NPC batter squares to bunt
      const small = STANCES[S.gp[batting(S)].bat]?.bunt ?? 0;
      swing(S, S.rnd() < 0.03 || (S.runners.length > 0 && S.strikes < 2 && S.rnd() < small), aimX);
    }
    if (S.ph === "flight" && S.t > S.pitch.t0 + S.pitch.T + (batterOf(S).hv ? 0.3 : 0.15)) {
      // past the plate untouched: a ball or a strike, called; one into the batter (he stands at x +0.7) puts him on first
      const [hx, hy] = S.pitch.to;
      if (!S.swung && hx > 0.6 && hy > 0.3 && hy < 1.6) S.events.push({ e: "hbp" }), walk(S), endPitch(S);
      else if (S.pitch.strike) strike(S, false);
      else {
        S.balls++;
        S.events.push({ e: "ball", n: S.balls });
        if (S.balls >= 4) walk(S);
        endPitch(S);
      }
    }
  } else if (S.ph === "play") playStep(S, dt);
  for (const a of S.ath) if (a.act > 0) (a.act -= dt), a.act <= 0 && (a.anim = 0);
  for (const a of S.ath) if (a.act <= 0) a.anim = len(a.vx, a.vz) > 0.6 ? 1 : 0;
  return S.events;
}

export function snap(S) {
  const a = [];
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, 0);
  const bases = [1, 2, 3].map((k) => (S.runners.some((r) => r.base === k && !r.moving) ? 1 : 0));
  return { ph: S.ph, sc: S.score, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], inn: S.inning, top: S.top, outs: S.outs, cnt: [S.balls, S.strikes], bases, bat: batterOf(S)?.i ?? -1, h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])) };
}
export function result(S) {
  return { over: S.over, winner: S.winner, score: [...S.score], line: `${S.score[0]}–${S.score[1]}${S.inning > INNINGS ? ` (${S.inning} inn)` : ""}` };
}
/** Runs still to come (about 0.55 a half inning each, tilted by strength): a Poisson race on the lead. */
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, S.winner === -1 ? 1 : 0];
  const halvesLeft = (side) => Math.max(0, INNINGS - S.inning + (side === 0 ? (S.top ? 1 - S.outs / 3 : 0) : S.top ? 1 : 1 - S.outs / 3));
  const w = 0.5 + (pre - 0.5) * 0.8, rate = 0.6;
  const [win, draw] = goalOdds(rate * 2 * w * halvesLeft(0), rate * 2 * (1 - w) * halvesLeft(1), S.score[0] - S.score[1]);
  return [shown(win + draw * pre * 0.8), draw * 0.2];
}
