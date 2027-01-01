// Send Slugger (pure): baseball on its real field (diamond.js), with a real bat and a real ball (batball.js). Nine in the
// field, the batter, any runners and one on deck; the rest of the side at bat sits in its dugout. Three innings (extra
// innings to the fifth, then a draw), three outs a half, four balls walk, three strikes out (a foul is a strike but never
// the third, unless it's bunted), a fly caught is out, a ball that beats a runner to the base they must go to puts them
// out, a runner with a choice has to be tagged, and the home side wins the moment it leads in its last half.
//
// You play for your whole side: its players take turns at the plate for every one of its batters (each for their own when
// it comes up) and on the mound by the inning. At bat, the stick or the mouse moves the bat over the plate; A swings, C
// swings for the fences, B bunts. The page says when you swung by its own picture (`go`: { n, s, at, x, y }), so what you
// saw is what you hit, however long the word took to get here. On the mound, the stick aims and a button picks the pitch
// (A fastball, B curveball, C changeup, RUN slider): its hold is the wind-up and fills the power meter, let go in the
// green (`go`: { n, s, h, x, y }, h the hold in seconds). Fielding and running are the NPCs', by level: they read the ball,
// run it down, dive, cover the bags, back each other up, throw where a runner can be beaten, tag up, slide.
//
// By hand (VR, hand.js): the bat is where your arms have it, and a pitch is thrown. What the ball does off the wood is
// where it was met along the bat, how fast that was going and which way (offBat); a hard swing that meets nothing is a
// strike. Pitches to a bat in the hand take a third longer to get there: a headset shows them that much later.
import { A, B, C, RUN as FAST, athlete, clamp, gauss, goalOdds, len, levelOf, moveAthlete, r2, readInput, roster, seek, separate, shown, wrapPi } from "../core.js";
import { mulberry } from "./goalgame.js";
import { near, sent, size as speedOf } from "./hand.js";
import { BAGS, BASES, DECK, DUGOUT, FENCE, FENCE_H, HOME, MOUND, benchSpot, fair, upNow } from "./diamond.js";
import { BALL_R, HELP, METER, MPH, PITCHES, SWING, SWINGS, ZONE, flyOn, inZone, landing, meet, meterOf, pitchAt, stance } from "./batball.js";

export const SPORT = {
  id: "slugger", name: "Send Slugger", emoji: "⚾", sizes: [9, 9], real: 9, minutes: 14, draws: true, turns: true,
  blurb: "Real baseball: nine a side on a full-size field, three innings, a power meter on the mound",
  help: { A: "Swing · Fastball (hold, let go in the green)", B: "Bunt · Curveball", C: "Power swing · Changeup", RUN: "Slider" },
  move: "Move the bat over the plate · aim the pitch",
};
export const FIELD = { home: HOME, bases: BASES, mound: MOUND, fence: FENCE, fenceH: FENCE_H, zone: ZONE };
/** Where the nine stand as the pitch is thrown (the depths big leaguers play at), and the order a side's places fill them. */
export const POS = { P: MOUND, C: [0, HOME[1] - 1.35], "1B": [-18.9, HOME[1] + 28], "2B": [-10.2, HOME[1] + 44.2], SS: [9.4, HOME[1] + 44], "3B": [17.7, HOME[1] + 31.9], LF: [40.9, HOME[1] + 80.2], CF: [0, HOME[1] + 97.5], RF: [-40.4, HOME[1] + 79.3] };
const ORDER = ["P", "C", "1B", "SS", "2B", "3B", "CF", "LF", "RF"], OUTFIELD = new Set(["LF", "CF", "RF"]);
const COVER = { 1: ["1B", "P", "2B"], 2: ["2B", "SS", "CF"], 3: ["3B", "SS", "P"], 0: ["C", "P", "1B"] };
const RUN = { walk: 4.4, run: 8.4, accel: 3, decel: 8, turn: 13 }, THROW = 35.5, LEAD = [0, 2.6, 3.4, 2.2], LEG = len(BAGS[1][0] - HOME[0], BAGS[1][1] - HOME[1]);
const REACH = 1.05, GAP = 0.92, LEAP = 2.6, INNINGS = 3, MAX_INN = 5;
// s: the pitcher's wait, an NPC's wind-up, the arm coming round, how late a swing's word may be, the pauses after a pitch and a play, the card between halves
const READY = 0.85, WIND = 0.95, DELIVER = 0.34, LATE = 0.42, DEAD = 1.1, AFTER = 2.2, PLAN_S = 9, LOB = 0.74; // (LOB: the ball's way back to the pitcher)
/** A full fastball's way to the plate, s, by level (a real one's is 0.4). */
export const PACE = { rookie: 0.64, pro: 0.55, legend: 0.47 };
const HOLDS = [[A, "fast"], [B, "curve"], [C, "change"], [FAST, "slide"]];
const r3 = (v) => Math.round(v * 1e3) / 1e3, r4 = (v) => Math.round(v * 1e4) / 1e4;

export function create({ size = 9, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 4, 9); // (always nine since 2027: a match kept from before may have fewer)
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "slugger", size, level, seed, rnd: mulberry(seed), t: 0, ph: "switch", timer: 2, inning: 1, top: true, outs: 0, balls: 0, strikes: 0, score: [0, 0], ath: [], humans: [], ball: { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, up: 0, side: 0 }, runners: [], up: [0, 0], turn: [0, 0], slow: [1, 1], bh: null, mh: null, pn: 0, pitch: null, wind: null, play: null, swung: null, hit: null, npc: null, bunted: false, count: null, waitT: 0, events: [], over: false, winner: null, done: false };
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
  posts(S);
  settle(S);
  return S;
}
// A team's plan (the call card before each half-inning, changeable any time; game/meta/sports.mjs sends each side its
// own): its batters' stance, and what its pitcher throws (an NPC's; a human picks each pitch).
const STANCES = {
  balanced: { name: "Balanced", tip: "A normal swing: good timing, good pop", win: 1, pop: 0 },
  power: { name: "Power", tip: "Swing for the fences: more distance, a smaller window to time it", win: 0.85, pop: 1.8 },
  contact: { name: "Contact", tip: "Choke up and put it in play: a bigger window, less distance", win: 1.25, pop: -2.4 },
  small: { name: "Small ball", tip: "Bunt and run: NPC batters lay one down to move the runners", win: 1.15, pop: -1.8, bunt: 0.35 },
};
// (mix: the odds of each pitch, added up: fastball, curveball, changeup, slider)
const PITCH_PLANS = {
  mix: { name: "Mix it up", tip: "Fastballs, curves, changeups and sliders, kept guessing", mix: [0.54, 0.7, 0.84] },
  heat: { name: "Heat", tip: "Mostly fastballs, hard and in the zone", mix: [0.82, 0.87, 0.92], zone: 0.08 },
  junk: { name: "Off-speed", tip: "Curves, changeups and sliders: slow it down and make them chase", mix: [0.2, 0.48, 0.76], zone: -0.04 },
  corners: { name: "Paint the corners", tip: "On the edges of the zone: fewer hittable pitches, more walks", mix: [0.5, 0.67, 0.83], edge: true },
};
const batting = upNow;
const fielding = (S) => 1 - batting(S);
const team = (S, s) => S.ath.filter((a) => a.side === s);
const fielders = (S) => team(S, fielding(S));
const batterOf = (S) => team(S, batting(S))[S.up[batting(S)] % S.size];
const pitcherOf = (S) => fielders(S).find((a) => a.pos === "P");
/** The side of the plate the batter stands on: +1 the third-base side (right-handed); a bat held in the left hand, the other. */
const handed = (a) => (a.hv === 2 ? -1 : 1);
const humanOf = (S, key) => (key == null ? null : S.humans.find((h) => h.key === key) ?? null);
const live = (S) => S.ph === "play";

// --- who stands where --------------------------------------------------------------------------------------------------
/** The side in the field takes its posts; its players pitch in turn, an inning each (whoever had the mound takes their post). */
function posts(S) {
  const f = fielders(S), hs = S.humans.filter((h) => h.side === fielding(S)), on = hs.length ? hs[(S.inning - 1) % hs.length].key : null;
  f.forEach((a, k) => (a.pos = ORDER[k]));
  const p = on != null && f.find((a) => a.key === on), was = f[0];
  if (p && p !== was) (was.pos = p.pos), (p.pos = "P");
  S.mh = on;
}
/** Who plays whom: a side's players bat in turn for all of its batters, each for their own when it comes up. */
function seats(S) {
  const s = batting(S), hs = S.humans.filter((h) => h.side === s), bat = batterOf(S);
  for (const a of S.ath) a.hv = 0;
  for (const h of S.humans) h.ath = S.ath.find((a) => a.key === h.key)?.i ?? h.ath;
  const at = hs.find((h) => h.key === bat.key) ?? hs[S.turn[s] % Math.max(1, hs.length)];
  S.bh = at?.key ?? null;
  if (at) at.ath = bat.i;
  const on = humanOf(S, S.mh);
  if (on) on.ath = pitcherOf(S).i;
  for (const h of S.humans) S.ath[h.ath].hv = h.hv ?? 0;
}
/** A few steps off base b toward the next one. */
const offBase = (b) => [0, 1].map((k) => BAGS[b][k] + ((BAGS[(b + 1) % 4][k] - BAGS[b][k]) / LEG) * LEAD[b]);
/** Everyone's place while the ball's dead: [x, z, ry, how they are there (0 standing, 12 seated)] by athlete. */
function places(S) {
  const s = batting(S), side = team(S, s), bat = batterOf(S), deck = side[(S.up[s] + 1) % S.size], on = new Map(S.runners.map((r) => [r.ath, r.base])), out = [];
  let k = 0;
  for (const a of S.ath) {
    if (a.side !== s) {
      const [x, z] = POS[a.pos];
      out.push([x, z, a.pos === "C" ? 0 : Math.atan2(HOME[0] - x, HOME[1] - z), 0]);
    } else if (a === bat) {
      const p = stance(handed(a));
      out.push([p.x, p.z, p.ry, 0]);
    } else if (on.has(a.i)) {
      const [x, z] = offBase(on.get(a.i));
      out.push([x, z, Math.atan2(HOME[0] - x, HOME[1] - z), 0]);
    } else if (a === deck) out.push([(s ? 1 : -1) * DECK.x, DECK.z, Math.atan2((s ? -1 : 1) * DECK.x, MOUND[1] - DECK.z), 0]);
    else {
      const [x, z] = benchSpot(s, k++);
      out.push([x, z, DUGOUT[s].ry, 12]);
    }
  }
  return out;
}
const halt = (a) => ((a.vx = a.vz = 0), a);
/** Everyone to their place at once (the picture cuts away as it's done). */
function settle(S) {
  places(S).forEach(([x, z, ry, how], i) => Object.assign(halt(S.ath[i]), { x, z, ry, y: 0, act: 0, way: 0, rest: how, anim: how, cool: 0 }));
}
/** The ball's dead: everyone walks (far off, jogs) back to their place. */
function stroll(S, dt) {
  places(S).forEach(([x, z, ry, how], i) => {
    const a = S.ath[i], d = len(x - a.x, z - a.z);
    if (d < 0.3) return Object.assign(halt(a), { x, z, rest: how }), void (a.ry += wrapPi(ry - a.ry) * Math.min(1, 8 * dt));
    const w = seek(a, x, z, 1.2);
    a.rest = 0;
    moveAthlete(a, w[0], w[1], d > 9, dt, RUN);
  });
}
export function setPitch(S) {
  seats(S);
  settle(S);
  Object.assign(S, { ph: "pitch", timer: READY, waitT: 0, pitch: null, wind: null, play: null, swung: null, hit: null, npc: null, bunted: false, back: null });
  inGlove(S);
}
/** A match kept from before these rules (a smaller field, another kind of pitch): it goes on from its next pitch. */
export function wake(S) {
  if (!("spin" in S.ball)) return;
  delete S.ball.spin;
  S.runners = S.runners.filter((r) => r.base > 0 && r.base < 4).map((r) => ({ ath: r.ath, base: r.base, to: r.base }));
  posts(S);
  if (S.ph === "switch" || S.over) settle(S);
  else setPitch(S);
}
/** The ball in the pitcher's glove. */
function inGlove(S) {
  const p = pitcherOf(S), c = Math.cos(p.ry), s = Math.sin(p.ry);
  Object.assign(S.ball, { x: p.x + 0.22 * c + 0.3 * s, y: 1.3, z: p.z - 0.22 * s + 0.3 * c, vx: 0, vy: 0, vz: 0, up: 0, side: 0 });
}

// --- counts, outs and innings ----------------------------------------------------------------------------------------------
function halfOver(S) {
  const last = S.inning >= INNINGS, [x, y] = S.score;
  S.events.push({ e: "side", inning: S.inning, top: S.top });
  Object.assign(S, { runners: [], outs: 0, balls: 0, strikes: 0, pitch: null, wind: null, play: null, swung: null, hit: null, npc: null });
  if (S.top ? last && x > y : last && x !== y) return finish(S); // (the home side leads already: no need for its last half)
  if (!S.top && S.inning >= MAX_INN) return finish(S);
  if (!S.top) S.inning++;
  S.top = !S.top;
  S.ph = "switch";
  S.timer = S.humans.length ? PLAN_S : 3;
  if (S.humans.length) (S.plan = true), (S.ready = [false, false]);
  posts(S);
}
function finish(S) {
  S.over = true;
  S.ph = "over";
  S.winner = S.score[0] > S.score[1] ? 0 : S.score[1] > S.score[0] ? 1 : -1;
  S.events.push({ e: "over", winner: S.winner });
}
/** One more out. Answers true when it's the third (the half is over once the ball's dead). */
function out(S, why, who) {
  S.outs++;
  S.events.push({ e: "out", why, by: who, outs: S.outs });
  return S.outs >= 3;
}
/** A run: and the home side needs no more once it leads in its last half. */
function run(S, i) {
  S.score[batting(S)]++;
  S.events.push({ e: "run", by: i });
  if (!S.top && S.inning >= INNINGS && S.score[0] > S.score[1]) S.done = true;
}
/** The runs that came home in this play count, once nobody has to run any more: none comes in on a third out made by force, or before the batter gets to first. */
function countHome(S) {
  const came = S.play.home;
  S.play.home = [];
  for (const i of came) run(S, i);
}
function nextBatter(S) {
  const s = batting(S);
  S.up[s]++;
  S.turn[s]++;
  S.balls = S.strikes = 0;
}
function takeBase(S) {
  // the batter's given first: whoever's in the way moves up one
  const taken = new Set(S.runners.map((r) => r.base)), up = new Set();
  for (let b = 1; b <= 3 && taken.has(b); b++) up.add(b);
  for (const r of S.runners) if (up.has(r.base)) r.base = r.to = r.base + 1;
  for (const r of S.runners) if (r.base >= 4) run(S, r.ath);
  S.runners = S.runners.filter((r) => r.base < 4);
  S.runners.push({ ath: batterOf(S).i, base: 1, to: 1 });
  nextBatter(S);
}
function strike(S, foul) {
  const two = S.strikes >= 2;
  if (foul && two) S.events.push({ e: "foul" });
  else {
    S.strikes++;
    S.events.push({ e: foul ? "foul" : "strike", n: S.strikes });
    if (S.strikes >= 3) nextBatter(S), out(S, "strikeout");
  }
  endPitch(S, two && !foul ? AFTER : DEAD);
}
/** The ball's dead for a moment. */
function endPitch(S, wait = DEAD) {
  if (S.over) return;
  S.ph = "dead";
  S.back = null;
  S.timer = S.outs >= 3 || S.done ? AFTER : wait;
}

// --- the pitch --------------------------------------------------------------------------------------------------------------
/** The pitcher lets their wind-up go: the arm comes round, and the ball leaves it. `held`: s on the meter. */
function release(S, k, held, aim) {
  const p = pitcherOf(S), m = meterOf(held);
  S.wind = { k, v: m.v, zone: m.zone, power: m.power, wild: m.wild, aim, go: S.t + DELIVER };
  p.anim = 11;
  p.act = DELIVER + 0.55;
}
function throwPitch(S, W, hand = null) {
  const p = pitcherOf(S), bat = batterOf(S), K = PITCHES[W.k], lv = p.lvl, arm = handed(p), st = STANCES[S.gp[bat.side].bat] ?? STANCES.balanced, half = 0.55 + 0.45 * W.power;
  const x = W.aim[0] + gauss(S.rnd) * W.wild, y = W.aim[1] + gauss(S.rnd) * W.wild * 0.85, mph = K.mph[0] + (K.mph[1] - K.mph[0]) * W.power + (S.rnd() - 0.5) * 1.6;
  const T = (PACE[S.level] ?? PACE.pro) * K.slow * (K.mph[1] / mph) * (bat.hv ? 1.33 : 1), dice = () => r3(clamp(gauss(S.rnd), -2.4, 2.4));
  // (everything in it rounded as the pages get it: they work the swing out with the same sums)
  S.pitch = { n: ++S.pn, k: W.k, f: (hand?.b ?? [0.5 * arm, 1.86, MOUND[1] - 1.8]).map(r3), p: [r4(clamp(x, -1.3, 1.3)), r4(clamp(y, 0.16, 2.3))], T: r4(T), t0: r4(S.t), b: [r4(K.side * arm * half), r4(K.drop * (W.k === "fast" ? 1 : half))], mph: Math.round(mph * 10) / 10, l: [dice(), dice(), dice()], o: [st.win, st.pop, humanOf(S, S.bh) ? HELP[S.level] ?? HELP.pro : 0.5] };
  Object.assign(S, { ph: "flight", wind: null, swung: null, hit: null, npc: null });
  if (hand) (p.anim = 8), (p.act = 0.5);
  S.events.push({ e: "pitch", kind: W.k, speed: Math.round(mph), by: p.i, ...(hand ? { hand: true } : {}) });
  if (!humanOf(S, S.bh)) mind(S);
  const s = batting(S);
  S.slow[s] += (K.slow - S.slow[s]) * 0.45;
}
/** An NPC at the plate makes up its mind: what to swing at (strikes, by its eye; with two of them it protects the plate), when, and where. */
function mind(S) {
  const P = S.pitch, bat = batterOf(S), sm = bat.lvl.smart, [x, y] = P.p, two = S.strikes === 2, small = STANCES[S.gp[bat.side].bat]?.bunt ?? 0;
  const off = Math.hypot(Math.max(0, Math.abs(x) - ZONE.x), Math.max(0, ZONE.y0 - y, y - ZONE.y1)), heart = 1 - Math.min(1, Math.hypot(x / ZONE.x, (y - ZONE.mid) / 0.3) / 1.3);
  const go = off > 0 ? (two ? 0.66 : 0.48) * Math.exp(-off / (0.2 - 0.1 * sm)) : (two ? 0.88 : 0.6) + 0.16 * heart + 0.08 * sm;
  if (S.rnd() >= go) return;
  // (a pitch slower than the ones before it has them early; a faster one, late)
  const fooled = (PITCHES[P.k].slow - S.slow[bat.side]) * P.T * 0.4 * (1.2 - sm), sd = 0.07 - 0.037 * sm;
  const s = small && S.runners.length && !two && S.rnd() < small ? "bunt" : S.rnd() < 0.02 ? "bunt" : S.balls > S.strikes && S.rnd() < 0.25 ? "power" : "swing";
  S.npc = { s, at: P.t0 + P.T - SWING.front - SWING.lead - fooled + gauss(S.rnd) * sd, x: x + gauss(S.rnd) * (0.22 - 0.1 * sm), y: y + gauss(S.rnd) * (0.235 - 0.105 * sm) };
}
/** A swing at the pitch on its way: w { s, at, x, y } (batball.js meet). Met, the ball leaves the bat at its moment; missed, the mitt has it. */
function swing(S, w, by = null) {
  if (S.swung || S.ph !== "flight") return;
  const bat = batterOf(S), P = S.pitch, r = meet(P, w, handed(bat), { win: P.o[0], pop: P.o[1], help: P.o[2] });
  S.swung = { s: w.s, why: r.hit ? null : r.why, tau: r3(r.tau), by };
  S.bunted = w.s === "bunt";
  bat.anim = S.bunted ? 9 : 7;
  bat.act = 0.6;
  if (r.hit) S.hit = r;
}
/** The ball's off the bat: in play from the moment it was met (a little ago, when the word took its time). */
function offWood(S) {
  const r = S.hit, bat = batterOf(S);
  Object.assign(S.ball, r.b);
  S.hit = null;
  flyOn(S.ball, Math.max(0, S.t - r.at));
  met(S, bat, { q: r.q, bunt: S.bunted, mph: r.mph, lift: r.lift, way: r.way });
}
/** The pitch is in the mitt: a swing that missed, a strike, a ball, or the batter's. */
function inMitt(S) {
  const [x, y] = S.pitch.p, bat = batterOf(S);
  if (S.swung) return S.events.push({ e: "swingMiss", why: S.swung.why, by: bat.i }), strike(S, false);
  if (x * handed(bat) > 0.62 && y > 0.25 && y < 1.75) return S.events.push({ e: "hbp" }), takeBase(S), endPitch(S, AFTER);
  if (inZone(S.pitch.p)) return strike(S, false);
  S.balls++;
  S.events.push({ e: "ball", n: S.balls });
  if (S.balls < 4) return endPitch(S);
  S.events.push({ e: "walk" });
  takeBase(S);
  endPitch(S, AFTER);
}

// --- by hand ----------------------------------------------------------------------------------------------------------------
/** The bat as it's held, m from the middle of the hand: where its barrel starts, its sweetest spot, its end; how fast a ball ever leaves it. */
export const BAT = { from: 0.18, sweet: 0.58, end: 0.76, hot: 49 };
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
  const exit = Math.min(BAT.hot, q * speedOf(v) + (1 + q) * fast * 1.7), flat = Math.hypot(r[0], r[2]) || 1;
  const way = Math.atan2(r[0], r[2]), lift = clamp(Math.atan2(r[1], flat) * 0.6 + clamp(over / 0.13, -1, 1) * 0.55 + 0.14, -0.7, 1.25);
  // (a swing that comes round the plate the right way; one a little early or late is pulled or pushed, as it would be)
  const spray = Math.abs(way) < 1.9 ? way * 0.72 : way, h = Math.cos(lift) * exit;
  return { v: [Math.sin(spray) * h, Math.sin(lift) * exit, Math.cos(spray) * h], q: good, bunt: false };
}
/** The spin a ball leaving at `v` has (flyOn's): under it, back; over it, over the top. */
export const spinOf = (v) => ({ up: clamp(0.3 + Math.atan2(v[1], Math.hypot(v[0], v[2])) * 1.2, -0.5, 1), side: clamp(Math.atan2(v[0], Math.abs(v[2]) + 1e-6) * 1.1, -1, 1) });
/** A pitch as it left the hand, at `v` (m/s) from b, its wrist turning at `w` (rad/s): { kind, power, aim }. A straight throw is a strike. */
export function offHand(b, v, w) {
  const fast = speedOf(v), flat = Math.hypot(v[0], v[2]) || 1, kind = Math.abs(w) > 9 ? "curve" : Math.abs(w) > 6 ? "slide" : fast < 4.2 ? "change" : "fast";
  const off = Math.atan2(v[0], -v[2]) - Math.atan2(-b[0], b[2] - HOME[1]), up = Math.atan2(v[1], flat);
  return { kind, power: clamp((fast - 3) / 5, 0, 1), aim: [clamp(off * 1.15, -0.75, 0.75), clamp(0.82 + (up - 0.05) * 1.1, 0.15, 1.9)] };
}
function byHand(S, h, a, m) {
  if (m.s === "pitch") {
    if (S.ph !== "pitch" || S.timer > 0.2 || h.key !== S.mh || Math.hypot(m.b[0] - a.x, m.b[2] - a.z) > 3) return;
    const { kind, power, aim } = offHand(m.b, m.v, m.w);
    return throwPitch(S, { k: kind, power, aim, wild: 0.035 }, m);
  }
  if (S.ph !== "flight" || S.swung || h.key !== S.bh) return;
  if (m.s === "miss") {
    if (Math.abs(S.t - S.pitch.t0 - S.pitch.T) < 0.5) (S.swung = { s: "swing", why: "over", tau: 0, by: h.key }), (a.anim = 7), (a.act = 0.6);
    return;
  }
  if ((m.s !== "hit" && m.s !== "bunt") || Math.abs(S.ball.z - HOME[1]) > 2.4 || !near(a, S.ball, m.b, 2.4)) return;
  S.bunted = m.s === "bunt";
  S.swung = { s: S.bunted ? "bunt" : "swing", why: null, tau: 0, by: h.key };
  a.anim = S.bunted ? 9 : 7;
  a.act = 0.6;
  sent(S.ball, m, BAT.hot);
  Object.assign(S.ball, spinOf([S.ball.vx, S.ball.vy, S.ball.vz]));
  const flat = Math.hypot(S.ball.vx, S.ball.vz);
  met(S, a, { q: clamp(m.w, 0, 1), bunt: S.bunted, mph: speedOf(m.v) * MPH, lift: (Math.atan2(S.ball.vy, flat) * 180) / Math.PI, way: (Math.atan2(S.ball.vx, S.ball.vz) * 180) / Math.PI, hand: true });
}

// --- the ball in play ------------------------------------------------------------------------------------------------------
function met(S, bat, { q, bunt, mph, lift, way, hand }) {
  const L = landing(S.ball);
  S.ph = "play";
  S.play = { t0: S.t, air: true, check: true, through: false, holder: -1, thrown: null, chase: -1, eta: 0, held: 0, need: 0, idle: 0, high: r2(L.high), at: [r2(L.x), r2(L.z)], dived: [], gone: 0, home: [], was: S.runners.map((r) => [r.ath, r.base]) };
  S.events.push({ e: "contact", q: r2(q), bunt, by: bat.i, mph: Math.round(mph), lift: Math.round(lift), way: Math.round(way), ft: Math.round(L.ft), ...(hand ? { hand } : {}) });
  // (everyone in the field sees it off the bat, by level, before they move)
  for (const f of fielders(S)) f.think = 0.08 + f.lvl.react * 0.55 + S.rnd() * 0.1 + (OUTFIELD.has(f.pos) ? 0.2 : 0);
  for (const r of S.runners) Object.assign(r, { from: r.base, to: r.base, batter: false, tag: false, off: false, past: 0, wait: 0.12 });
  S.runners.push({ ath: bat.i, from: 0, base: 0, to: 1, batter: true, wait: bunt ? 0.16 : 0.4 });
  S.count = [S.balls, S.strikes];
  nextBatter(S);
}
/** Must r run? The batter must; so must anyone whose base at the pitch the ones behind them need, while those are all still in it. */
function forced(S, r) {
  const from = r.from ?? r.base;
  if (r.base !== from) return false;
  for (let b = 0; b < from; b++) if (!S.runners.some((x) => x !== r && (x.from ?? x.base) === b)) return false;
  return true;
}
/** The ball in play moved on by dt: "gone" (over the wall), "wall" (off it), "land", or null. */
function travel(b, dt) {
  const hit = flyOn(b, dt), r = len(b.x, b.z);
  if (r <= FENCE - BALL_R) return hit ? "land" : null;
  if (b.y > FENCE_H) return "gone";
  const ux = b.x / r, uz = b.z / r, vn = b.vx * ux + b.vz * uz;
  if (vn > 0) Object.assign(b, { vx: (b.vx - 1.55 * vn * ux) * 0.6, vz: (b.vz - 1.55 * vn * uz) * 0.6, vy: b.vy * 0.6, up: 0, side: 0 });
  Object.assign(b, { x: ux * (FENCE - 0.1), z: uz * (FENCE - 0.1) });
  return "wall";
}
// (where the ball will be, 30 times a second, worked out once and kept until something touches it)
const PATHS = new WeakMap(), HZ = 30, AHEAD = 7.5;
function pathOf(S) {
  const b = S.ball, was = PATHS.get(S.play), i = was ? Math.round((S.t - was.t0) * HZ) : -1;
  if (was && i < was.at.length && Math.abs(was.at[i][0] - b.x) + Math.abs(was.at[i][1] - b.y) + Math.abs(was.at[i][2] - b.z) < 0.02) return was;
  const q = { ...b }, p = { t0: S.t, at: [[q.x, q.y, q.z]], land: S.play.air ? -1 : 0 };
  for (let k = 1; k <= AHEAD * HZ; k++) {
    const e = travel(q, 1 / HZ);
    p.at.push([q.x, q.y, q.z]);
    if (e === "land" && p.land < 0) p.land = k;
    if (e === "gone") break;
  }
  if (p.land < 0) p.land = p.at.length;
  PATHS.set(S.play, p);
  return p;
}
/** How far someone at `sp` m/s gets in `t` s from standing (their legs take a third of a second to get going). */
const ground = (sp, t) => (t <= 0 ? 0 : sp * (t - (1 - Math.exp(-t * RUN.accel)) / RUN.accel));
/** The first moment f can have the ball: { x, z, t (s from now), air } (the end of its way if never). */
function meets(S, path, f) {
  const now = Math.round((S.t - path.t0) * HZ), sp = RUN.run * f.lvl.speed * 0.94, going = len(f.vx, f.vz) / RUN.run > 0.5 ? 0.25 : 0, wait = Math.max(0, f.think) - going, n = path.at.length;
  for (let i = Math.max(0, now); i < n; i++) {
    const [x, y, z] = path.at[i], t = (i - now) / HZ;
    if (y < LEAP - 0.25 && len(x, z) < FENCE - 0.5 && len(x - f.x, z - f.z) - REACH * 0.7 <= ground(sp, t - wait)) return { x, z, t, air: i < path.land };
  }
  const [x, , z] = path.at[n - 1], r = Math.max(1, len(x, z) / (FENCE - 1)), d = len(x / r - f.x, z / r - f.z);
  return { x: x / r, z: z / r, t: Math.max((n - 1 - now) / HZ, 0) + d / sp + 0.5, air: false, far: true };
}
/** Who takes each base while `busy` is after the ball: { base: athlete }. */
function covers(S, busy) {
  const fs = fielders(S).filter((f) => f.i !== busy), used = new Set(), on = {};
  for (const b of [1, 2, 3, 0]) {
    const want = b === 2 && S.play.at[0] < 0 ? ["SS", "2B", "CF"] : COVER[b], f = want.map((p) => fs.find((q) => q.pos === p && !used.has(q.i))).find(Boolean);
    if (f) (on[b] = f), used.add(f.i);
  }
  return on;
}
/** s a throw of `d` m is in the air: a flick when it's near, and a long one slowing on its way. */
const throwTime = (d) => (d < 9 ? d / 15 : d / (THROW + 1.5 - 0.05 * d)) + 0.05;
/** s till the ball could be at `p`, the way the play stands. */
function ballTo(S, p) {
  const pl = S.play, b = S.ball, from = pl.thrown ? pl.thrown.to : pl.holder >= 0 ? [S.ath[pl.holder].x, 0, S.ath[pl.holder].z] : pl.spot ?? [b.x, 0, b.z], d = len(p[0] - from[0], p[1] - from[2]);
  const wait = pl.thrown ? Math.max(0, pl.thrown.t0 + pl.thrown.T - S.t) + 0.5 : pl.holder >= 0 ? Math.max(0, pl.need - pl.held) : Math.max(0, pl.eta - S.t) + 0.87;
  return wait + (d < 1 ? 0 : throwTime(d) + (d > 30 ? 0.2 * Math.min(1, d / 85) : 0));
}
/** The ball with the fielder who has it. */
function inHand(b, h) {
  const c = Math.cos(h.ry), s = Math.sin(h.ry);
  Object.assign(b, { x: h.x + 0.2 * c + 0.32 * s, y: h.anim === 4 ? 0.3 : 1.1, z: h.z - 0.2 * s + 0.32 * c, vx: 0, vy: 0, vz: 0 });
}
function playStep(S, dt) {
  const b = S.ball, pl = S.play;
  if (pl.gone) return trot(S, dt);
  if (pl.holder >= 0) inHand(b, S.ath[pl.holder]);
  else if (pl.thrown) {
    const th = pl.thrown, k = clamp((S.t - th.t0) / th.T, 0, 1);
    Object.assign(b, { x: th.from[0] + (th.to[0] - th.from[0]) * k, y: th.from[1] + (th.to[1] - th.from[1]) * k + 4 * th.arc * k * (1 - k), z: th.from[2] + (th.to[2] - th.from[2]) * k });
    if (k >= 1) caught(S, th);
  } else {
    const e = travel(b, dt), d = len(b.x - HOME[0], b.z - HOME[1]), ok = fair(b.x, b.z);
    if (e === "gone") return ok && pl.air ? homeRun(S) : ok ? groundRule(S) : foulBall(S);
    if (e === "land" && pl.air) {
      // its first landing past the bases decides fair or foul; a shorter one, where it stops or goes by the bag
      pl.air = false;
      if (d > 27.43) {
        if (!ok) return foulBall(S);
        pl.check = false;
      }
      S.events.push({ e: "hit" });
    } else if (e === "wall" && pl.air) {
      if (!ok) return foulBall(S);
      (pl.air = pl.check = false), S.events.push({ e: "hit" });
    }
    if (!pl.air && pl.check && (d > 27.43 || len(b.vx, b.vz) < 0.4)) {
      if (!ok) return foulBall(S);
      if (d > 27.43) pl.check = false;
    }
    if (!pl.air && d > 48) pl.through = true;
  }
  fieldStep(S, dt);
  if (!live(S) || pl.gone) return;
  runStep(S, dt);
  if (!live(S)) return;
  beaten(S);
  if (!live(S)) return;
  // it's over when nobody's running any more and a fielder has it in (or the clock's out)
  const still = S.runners.every((r) => r.to === r.base && !r.off), h = pl.holder >= 0 ? S.ath[pl.holder] : null;
  pl.idle = still && h && !pl.thrown ? pl.idle + dt : 0;
  if (pl.idle <= 0.55 && S.t - pl.t0 <= 16 && S.outs < 3 && !S.done) return;
  if (S.outs < 3) countHome(S);
  endPitch(S, AFTER);
}
export function foulBall(S) {
  // undo the batter's run: they're back up with the count, and everyone else is back on the base they had
  const s = batting(S);
  S.runners = S.play?.was ? S.play.was.map(([ath, base]) => ({ ath, base, to: base })) : S.runners.filter((r) => !r.batter).map((r) => ({ ...r, to: r.base }));
  if (S.play) S.play.home = [];
  S.up[s]--;
  S.turn[s]--;
  if (S.count) [S.balls, S.strikes] = S.count;
  S.count = null;
  strike(S, !S.bunted); // a foul bunt with two strikes is strike three
}
function homeRun(S) {
  const pl = S.play;
  pl.gone = S.t;
  S.events.push({ e: "homer", runs: S.runners.length + pl.home.length });
  countHome(S);
  for (const r of S.runners) run(S, r.ath), Object.assign(r, { to: 4, wait: 0, trot: true });
}
/** Bounced over the wall: two bases for everyone, from where they were as it was pitched. */
function groundRule(S) {
  countHome(S);
  for (const r of [...S.runners].sort((a, b) => b.base - a.base)) {
    r.base = r.to = Math.min(4, (r.from ?? r.base) + 2);
    if (r.base >= 4) run(S, r.ath);
  }
  S.runners = S.runners.filter((r) => r.base < 4);
  for (const r of S.runners) r.batter = false;
  endPitch(S, AFTER);
}
/** Gone: the ball flies on into the seats, and everybody trots round. */
function trot(S, dt) {
  const b = S.ball, pl = S.play, r = len(b.x, b.z);
  if (!pl.down) {
    flyOn(b, dt);
    if (b.y < (r - FENCE) * 0.55 + 1.2 && b.vy < 0) (pl.down = true), Object.assign(b, { vx: 0, vy: 0, vz: 0 });
  }
  for (const q of S.runners) {
    const a = S.ath[q.ath], g = BAGS[(q.base + 1) % 4];
    if (q.base >= 4) continue;
    const w = seek(a, g[0], g[1], 0.2);
    moveAthlete(a, w[0] * 0.8, w[1] * 0.8, true, dt, RUN);
    if (len(g[0] - a.x, g[1] - a.z) < 0.7) q.base++;
  }
  for (const f of fielders(S)) moveAthlete(f, 0, 0, false, dt, RUN);
  if (S.t - pl.gone > 4.6) (S.runners = []), endPitch(S, 0.6);
}

// --- the nine in the field -------------------------------------------------------------------------------------------------------
const go = (f, x, z, dt, run = true, ease = 0.8) => {
  const w = seek(f, x, z, ease);
  moveAthlete(f, w[0], w[1], run, dt, RUN);
  if (len(f.vx, f.vz) < 0.8) f.ry += wrapPi(Math.atan2(f.look[0] - f.x, f.look[1] - f.z) - f.ry) * Math.min(1, 10 * dt);
};
function fieldStep(S, dt) {
  const b = S.ball, pl = S.play, fs = fielders(S), loose = pl.holder < 0 && !pl.thrown;
  for (const f of fs) Object.assign(f, { think: Math.max(0, f.think - dt), cool: Math.max(0, f.cool - dt), look: [b.x, b.z], stam: 1 });
  let busy = loose ? -1 : pl.thrown ? pl.thrown.who : pl.holder, spot = null;
  if (loose) {
    // who has it first; a fly that several could get to is the nearest one's (an outfielder's, coming in)
    const path = pathOf(S);
    let best = null;
    for (const f of fs) {
      if (f.cool > 0) continue;
      const m = meets(S, path, f), d = len(m.x - f.x, m.z - f.z);
      const s = m.t + (m.air ? d * 0.03 - (OUTFIELD.has(f.pos) ? 0.12 : 0) : 0) - (f.i === pl.chase ? 0.22 : 0);
      if (!best || s < best.s) best = { f, s, m };
    }
    if (best) (busy = pl.chase = best.f.i), (spot = best.m), (pl.eta = S.t + spot.t), (pl.spot = [spot.x, 0, spot.z]), (pl.drop ||= !spot.air && S.t - pl.t0 > 0.35 && len(spot.x - HOME[0], spot.z - HOME[1]) > 47), (pl.deep = spot.air && len(spot.x - HOME[0], spot.z - HOME[1]) > 62);
  }
  const on = covers(S, busy), at = new Map(Object.entries(on).map(([k, f]) => [f.i, +k]));
  // (the plate is the batter's till they're off: the catcher comes up, and steps out in front of it behind them)
  const gone = S.runners.find((r) => r.batter && !r.base), full = gone && len(S.ath[gone.ath].x - HOME[0], S.ath[gone.ath].z - HOME[1]) < 2.4;
  for (const f of fs) {
    if (f.cool > 0) halt(f);
    else if (loose && f.i === busy) chase(S, f, spot, dt);
    else if (f.think > 0 || f.i === pl.holder) continue;
    else if (at.get(f.i) === 0 && full && f.pos === "C") go(f, f.x, f.z, dt);
    else if (at.has(f.i)) go(f, ...bag(at.get(f.i)), dt, true, 1);
    else if (OUTFIELD.has(f.pos) && loose) {
      // behind whoever's going for it, in case it gets by
      const [hx, hz] = HOME, d = len(spot.x - hx, spot.z - hz) || 1, k = Math.min(FENCE - 2, d + 9) / d;
      const x = hx + (spot.x - hx) * k, z = hz + (spot.z - hz) * k, r = Math.max(1, len(x, z) / (FENCE - 2));
      if (len(x / r - f.x, z / r - f.z) < 34) go(f, x / r, z / r, dt, true, 3);
    } else moveAthlete(f, 0, 0, false, dt, RUN);
    if (!live(S)) return;
  }
  if (pl.holder >= 0 && !pl.thrown) carry(S, dt);
}
/** Where a fielder stands to take a throw at base b: a foot on its inner side, clear of the runner's way to it. */
const INSIDE = [0, 1, 2, 3].map((b) => {
  const [x, z] = BAGS[b], [px, pz] = BAGS[(b + 3) % 4], d = len(x - px, z - pz);
  return [r2(x + ((z - pz) / d) * GAP), r2(z - ((x - px) / d) * GAP)];
});
const bag = (b) => INSIDE[b];
/** Nobody is ever inside anybody: whoever is on the bases or after the ball keeps their way, and the others make room. */
function room(S) {
  const on = new Set(S.runners.map((r) => r.ath)), pl = S.ph === "play" ? S.play : null;
  separate(S.ath.filter((a) => a.rest !== 12), GAP, 0, (a) => (on.has(a.i) ? 1e3 : pl && (a.i === pl.holder || a.i === pl.chase || a.i === pl.thrown?.who) ? 20 : 1));
}
function chase(S, f, spot, dt) {
  const b = S.ball, pl = S.play;
  if (f.think <= 0) go(f, spot.x, spot.z, dt, true, spot.air ? 1.1 : 0.5);
  const d = len(b.x - f.x, b.z - f.z), v = Math.hypot(b.vx, b.vy, b.vz), sm = f.lvl.smart;
  if (d < REACH && b.y < LEAP && f.think < 0.12) {
    // (hit hard at you, or on the run, it's harder to hold)
    const p = pl.air ? 0.985 - 0.02 * (1 - sm) - Math.max(0, v - 27) * 0.022 * (1.3 - sm) : 0.995 - 0.05 * (1 - sm) - Math.max(0, v - 22) * 0.014 * (1.35 - sm);
    return S.rnd() < p ? gloved(S, f) : bobble(S, f);
  }
  // going by just out of reach: laid out for it, once
  const past = b.vx * (f.x - b.x) + b.vz * (f.z - b.z);
  if (d < 2.3 && d >= REACH && b.y < 1.35 && v > 8 && f.think <= 0 && past <= v * 0.5 && !pl.dived.includes(f.i) && (!OUTFIELD.has(f.pos) || (pl.air && d < 2.1))) {
    pl.dived.push(f.i);
    const side = Math.sign((b.x - f.x) * Math.cos(f.ry) - (b.z - f.z) * Math.sin(f.ry)) || 1;
    (f.anim = 4), (f.act = 0.95), (f.way = side);
    if (S.rnd() < 0.28 + 0.34 * sm) return halt(f), Object.assign(f, { x: f.x + (b.x - f.x) * 0.6, z: f.z + (b.z - f.z) * 0.6 }), gloved(S, f, 0.75);
    f.cool = 0.95;
  }
}
function bobble(S, f) {
  const b = S.ball;
  f.cool = 0.55;
  Object.assign(b, { vx: b.vx * 0.14 + (S.rnd() - 0.5) * 2, vz: b.vz * 0.14 + (S.rnd() - 0.5) * 2, vy: 1.6, up: 0, side: 0 });
  S.events.push({ e: "bobble", by: f.i });
}
function gloved(S, f, slow = 0) {
  const pl = S.play, was = pl.air, b = S.ball;
  Object.assign(pl, { holder: f.i, held: 0, need: (OUTFIELD.has(f.pos) ? 1.05 : 0.98) - 0.2 * f.lvl.smart + slow, chase: -1 });
  if (!was) {
    if (pl.check && !fair(b.x, b.z)) return foulBall(S);
    return S.events.push({ e: "fielded", by: f.i });
  }
  // caught on the fly: the batter's out, and everyone goes back to touch their base
  pl.air = pl.check = false;
  pl.fly = true;
  S.events.push({ e: "catch", by: f.i });
  S.runners = S.runners.filter((r) => !r.batter);
  for (const r of S.runners) (r.to = r.base), (r.tag = true), (r.off = len(S.ath[r.ath].x - BAGS[r.base][0], S.ath[r.ath].z - BAGS[r.base][1]) > 0.5);
  if (out(S, "flyout", f.i)) pl.home = [];
}
/** The one with the ball: throws where a runner can be beaten (the lead one, while there's time for it), steps on the bag alone when it's nearer, or sends it in. */
function carry(S, dt) {
  const pl = S.play, h = S.ath[pl.holder], sp = RUN.run * h.lvl.speed;
  pl.held += dt;
  if (pl.held < pl.need * 0.55 || h.anim === 4) return void moveAthlete(h, 0, 0, false, dt, RUN);
  const on = covers(S, h.i), plays = [];
  for (const r of S.runners) {
    const a = S.ath[r.ath], back = r.to === r.base;
    if (back && !(r.off && r.tag)) continue;
    let d = 0, x = a.x, z = a.z;
    for (let b = back ? r.base : r.base + 1; b <= Math.max(r.to, back ? r.base : r.base + 1); b++) {
      const g = BAGS[b % 4], k = b % 4, must = back || (b === r.base + 1 && forced(S, r)), mine = len(g[0] - h.x, g[1] - h.z);
      d += len(g[0] - x, g[1] - z), ([x, z] = g);
      const v = RUN.run * a.lvl.speed, run = d / v + 0.33 * (1 - Math.min(1, len(a.vx, a.vz) / v)) + Math.max(0, r.wait ?? 0), f = on[k], left = Math.max(0, pl.need - pl.held), toss = throwTime(mine) + 0.03;
      const thrown = f ? left + Math.max(toss, (len(g[0] - f.x, g[1] - f.z) - 0.8) / (RUN.run * f.lvl.speed)) : 99, alone = mine / sp, t = Math.min(thrown, alone) + (must ? 0 : 0.16);
      plays.push({ b: k, n: b, f, t, room: run - t, alone: alone < thrown + 0.1 && mine < 11, wait: left + toss });
    }
  }
  const can = plays.filter((p) => p.room > (S.outs === 2 ? 0 : 0.06)).sort((p, q) => q.room - p.room);
  const lead = S.outs < 2 ? can.filter((p) => p.room > 0.22).sort((p, q) => q.n - p.n)[0] : null, want = lead ?? can[0];
  if (want?.alone) {
    // (the bag's right there)
    return go(h, ...bag(want.b), dt, true, 0.3);
  }
  if (pl.held < pl.need) return void moveAthlete(h, 0, 0, false, dt, RUN);
  if (want?.f) return toss(S, h, want.b, want.f);
  // nobody to beat: in to the base ahead of the lead runner, unless it's in already
  const ahead = Math.max(0, ...S.runners.map((r) => r.to)), b = ahead ? Math.min(4, ahead + 1) % 4 : 2, f = on[b];
  if (len(h.x - MOUND[0], h.z - MOUND[1]) > 30 && f) toss(S, h, b, f);
  else moveAthlete(h, 0, 0, false, dt, RUN);
}
function toss(S, h, b, f) {
  const pl = S.play, [x, z] = bag(b), d = len(x - h.x, z - h.z), T = throwTime(d) * (1.06 - 0.08 * h.lvl.smart) + (d > 30 ? S.rnd() ** 2 * 0.6 * Math.min(1, d / 85) : 0); // (a long one's seldom right on the bag)
  pl.thrown = { by: h.i, who: f.i, base: b, from: [r2(h.x), 1.75, r2(h.z)], to: [r2(x), 1.15, r2(z)], t0: S.t, T, arc: Math.min(9, (9.81 * T * T) / 8) };
  pl.holder = -1;
  h.anim = 8;
  h.act = 0.5;
  h.ry = Math.atan2(x - h.x, z - h.z);
  S.events.push({ e: "throw", by: h.i, base: b });
}
function caught(S, th) {
  const pl = S.play, f = S.ath[th.who];
  pl.thrown = null;
  const d = len(f.x - th.to[0], f.z - th.to[2]);
  if (d > 3) return void Object.assign(S.ball, { vx: (th.to[0] - th.from[0]) * 0.15, vz: (th.to[2] - th.from[2]) * 0.15, vy: 0 }); // (nobody there: it gets away)
  Object.assign(pl, { holder: f.i, held: 0, need: 0.5 - 0.12 * f.lvl.smart, at: pl.at });
  f.x += (th.to[0] - f.x) * Math.min(1, 0.6 / Math.max(d, 0.01)), (f.z += (th.to[2] - f.z) * Math.min(1, 0.6 / Math.max(d, 0.01)));
  S.events.push({ e: "mitt", by: f.i });
}
/** The ball and a runner at the same bag: out if they had to be there, tagged if they're in reach. */
function beaten(S) {
  const pl = S.play, h = pl.holder >= 0 ? S.ath[pl.holder] : null;
  if (!h) return;
  for (const r of [...S.runners]) {
    const a = S.ath[r.ath], back = r.to === r.base, on = !r.off && back;
    if (on || r.base >= 4) continue;
    const b = back ? r.base : r.base + 1, g = BAGS[b % 4], there = len(h.x - g[0], h.z - g[1]) < 1.3, must = back ? r.tag : forced(S, r), near = len(a.x - h.x, a.z - h.z) < 1.15;
    if (!(there && must) && !near) continue;
    S.runners = S.runners.filter((x) => x !== r);
    S.events.push({ e: "thrownOut", base: b % 4, by: h.i, on: a.i });
    if (out(S, "thrown", h.i)) return must && !back ? void (pl.home = []) : countHome(S);
  }
}

// --- the runners ------------------------------------------------------------------------------------------------------------------
/** Can r make it to base n before the ball? */
function safe(S, r, n, extra = 0) {
  const a = S.ath[r.ath], sm = a.lvl.smart;
  if (S.runners.some((o) => o !== r && o.base < 4 && (o.base === n || o.to === n) && o.base >= r.base)) return false;
  let d = 0, x = a.x, z = a.z;
  for (let b = r.base + 1; b <= n; b++) (d += len(BAGS[b % 4][0] - x, BAGS[b % 4][1] - z)), ([x, z] = BAGS[b % 4]);
  // (the legs need a moment to get going, and every bag rounded on the way costs a little)
  const v = RUN.run * a.lvl.speed;
  return d / v + 0.33 * (1 - Math.min(1, len(a.vx, a.vz) / v)) + 0.18 * (n - r.base - 1) + 0.06 + 0.35 * (1 - sm) + extra < ballTo(S, BAGS[n % 4]);
}
/** What each runner means to do, as the play goes. */
function minds(S) {
  const pl = S.play, two = S.outs === 2;
  for (const r of [...S.runners].sort((a, b) => b.base - a.base)) {
    if (r.base >= 4) continue;
    const must = forced(S, r);
    if (r.batter && r.base === 0) r.to = Math.max(r.to, 1);
    else if (pl.air && !pl.drop) r.to = two ? Math.min(4, r.base + 1) : r.base; // (two out, they run on anything; else it may be caught)
    else if (!pl.fly && must) r.to = Math.max(r.to, r.base + 1);
    else if (!pl.fly && r.to === r.base && S.t - pl.t0 > 0.3 && safe(S, r, r.base + 1, pl.through || pl.drop ? -0.3 : 0.1)) r.to = r.base + 1;
    if ((pl.air && !pl.drop) || r.to > r.base + 1) continue;
    // tagged up, or coming to the base they're going for: one more, when it's there to be had
    const a = S.ath[r.ath];
    if (r.tag) {
      if (!r.off && r.to === r.base && safe(S, r, r.base + 1, r.base === 3 ? -0.05 : 0.15)) (r.to = r.base + 1), (r.tag = false);
    } else if ((pl.through || pl.drop || pl.thrown) && r.to > r.base && r.to < 4) {
      // (home's worth a chance, and with two out there's less to lose)
      const g = BAGS[r.to % 4], bold = (r.to === 3 ? -0.3 : -0.1) - (two ? 0.2 : 0);
      if (len(g[0] - a.x, g[1] - a.z) < 9 && safe(S, r, r.to + 1, bold)) r.to++;
    }
  }
}
function runStep(S, dt) {
  const pl = S.play;
  minds(S);
  for (const r of S.runners) {
    const a = S.ath[r.ath];
    a.stam = 1;
    if (r.base >= 4) continue;
    if ((r.wait ?? 0) > 0) {
      r.wait -= dt;
      continue;
    }
    if (r.to <= r.base) {
      // back to (or on) their base; past first, they turn and walk back to it
      const g = BAGS[r.base], d = len(g[0] - a.x, g[1] - a.z);
      if (r.past > 0) (r.past -= dt), moveAthlete(a, r.dir[0] * 0.25, r.dir[1] * 0.25, false, dt, RUN);
      else if (pl.air && !r.tag && !pl.deep && d < 6.5) moveAthlete(a, 0, 0, false, dt, RUN); // (some way off it, watching; a deep one sends them back to tag up)
      else if (d > 0.35) {
        const w = seek(a, g[0], g[1], r.tag ? 0.3 : 1.4);
        moveAthlete(a, w[0], w[1], r.tag || d > 3, dt, RUN);
      } else halt(a), (a.x = g[0]), (a.z = g[1]), (r.off = false);
      continue;
    }
    r.off = true;
    r.past = 0;
    const n = r.base + 1, g = BAGS[n % 4], on = r.to > n, dx = g[0] - a.x, dz = g[1] - a.z, d = len(dx, dz) || 1e-3, close = pl.thrown?.base === n % 4 || (pl.holder >= 0 && len(S.ath[pl.holder].x - g[0], S.ath[pl.holder].z - g[1]) < 4);
    // (going on past it: out wide, and round the inside of the bag)
    const wide = on ? Math.min(3.2, d * 0.2) : 0, ox = n === 1 ? -1 : n === 3 ? 1 : 0, oz = n === 2 ? 1 : n === 4 ? -1 : 0, through = n === 1 && !on, slide = !on && !through && d < 3.3 && (close || n !== 4) && len(a.vx, a.vz) > 5;
    if (slide && a.anim !== 3) (a.anim = 3), (a.act = 0.75);
    if (a.anim === 3) {
      // down on the ground, feet first, and the bag stops them
      const v = Math.max(2.4, 8 * Math.sqrt(Math.min(1, d / 3.3)));
      (a.vx = (dx / d) * v), (a.vz = (dz / d) * v), (a.x += a.vx * dt), (a.z += a.vz * dt), (a.ry = Math.atan2(dx, dz));
    } else {
      const tx = g[0] + ox * wide - a.x, tz = g[1] + oz * wide - a.z, t = len(tx, tz) || 1;
      moveAthlete(a, tx / t, tz / t, true, dt, RUN);
    }
    if (len(g[0] - a.x, g[1] - a.z) > 0.5) continue;
    r.base = n;
    if (n >= 4) {
      pl.home.push(r.ath);
      continue;
    }
    if (r.to > r.base) continue;
    if (through) {
      // through the bag at full tilt, and turned to the right of it
      const v = len(a.vx, a.vz) || 1;
      (r.past = 0.55), (r.dir = [r2(a.vx / v), r2(a.vz / v)]), (r.off = false);
    } else halt(a), (a.x = g[0]), (a.z = g[1]), (r.off = false);
  }
  S.runners = S.runners.filter((r) => r.base < 4);
  if (pl.home.length && !pl.air && !pl.check && !S.runners.some((r) => forced(S, r))) countHome(S);
}
// --- people -------------------------------------------------------------------------------------------------------------------------
function humanStep(S, h, raw, dt) {
  const inp = readInput(h, raw, dt), go = raw?.go && raw.go.n !== h.gn ? raw.go : null, a = S.ath[h.ath];
  h.hv = a.hv = raw?.hv ?? 0;
  if (go) h.gn = go.n;
  if (raw?.m) byHand(S, h, a, raw.m);
  if (h.key === S.mh && S.ph === "pitch") onMound(S, h, a, inp, go, dt);
  else if (h.key === S.bh && S.ph === "flight" && !S.swung) {
    const s = inp.down & A ? "swing" : inp.down & C ? "power" : inp.down & B ? "bunt" : null;
    if (go && Object.hasOwn(SWINGS, go.s) && Number.isFinite(go.at)) swing(S, { s: go.s, at: clamp(go.at, S.t - 0.65, S.t + 0.05), x: clamp(go.x || 0, -0.6, 0.6), y: clamp(go.y || ZONE.mid, 0.2, 1.6) }, h.key);
    else if (s && !h.goes) swing(S, { s, at: S.t - SWING.lead - SWING.front, x: inp.x * 0.24, y: ZONE.mid + inp.z * 0.3 }, h.key);
  }
  if (go) h.goes = true; // (a page that says when it swung: its buttons alone are nothing more)
}
function onMound(S, h, a, inp, go, dt) {
  if (S.timer > 0) return;
  const W = S.wind;
  S.waitT += dt;
  if (W?.go) return;
  const aim = [clamp(inp.x, -1, 1) * 0.42, ZONE.mid + clamp(inp.z, -1, 1) * 0.46];
  if (go && Object.hasOwn(PITCHES, go.s)) return release(S, go.s, clamp(go.h || 0, 0, 2), [clamp(go.x || 0, -0.8, 0.8), clamp(go.y || ZONE.mid, 0.2, 1.7)]);
  if (!W) {
    const hold = HOLDS.find(([bit]) => inp.down & bit);
    if (hold) S.wind = { k: hold[1], bit: hold[0], t0: S.t };
    else if (S.waitT > (a.hv ? 25 : 15)) release(S, "fast", METER.fill * 0.7, [(S.rnd() - 0.5) * 0.3, ZONE.mid]);
    return;
  }
  const held = S.t - W.t0, most = METER.fill + METER.over;
  if (inp.up & W.bit && !h.goes) release(S, W.k, W.bit === A ? inp.held[A] : held, aim);
  else if (held > most + (h.goes ? 0.5 : 0)) release(S, W.k, most, aim);
}
/** An NPC on the mound: what it throws and where, by its side's plan, its level and the count. */
function npcPitch(S) {
  const p = pitcherOf(S), W = S.wind;
  if (!W) {
    if (S.timer > -0.3 - p.lvl.react) return;
    const pl = PITCH_PLANS[S.gp[fielding(S)].pitch] ?? PITCH_PLANS.mix, sm = p.lvl.smart, x = S.rnd(), k = x < pl.mix[0] ? "fast" : x < pl.mix[1] ? "curve" : x < pl.mix[2] ? "change" : "slide", side = () => (S.rnd() < 0.5 ? -1 : 1);
    const zone = S.rnd() < 0.5 + 0.12 * sm + (pl.zone ?? 0) + (S.balls === 3 ? 0.18 : 0) - (S.strikes === 2 && S.balls < 2 ? 0.14 : 0) - (pl.edge ? 0.06 : 0);
    const aim = zone ? (pl.edge || S.rnd() < 0.3 + 0.4 * sm ? [side() * (0.16 + 0.07 * S.rnd()), 0.55 + 0.5 * S.rnd()] : [(S.rnd() - 0.5) * 0.3, 0.6 + 0.4 * S.rnd()]) : S.rnd() < 0.5 ? [side() * (0.3 + 0.16 * S.rnd()), 0.5 + 0.6 * S.rnd()] : [(S.rnd() - 0.5) * 0.4, S.rnd() < 0.65 ? 0.28 + 0.12 * S.rnd() : 1.22 + 0.16 * S.rnd()];
    S.wind = { k, t0: S.t, npc: S.t + WIND, aim };
  } else if (W.npc && S.t >= W.npc) {
    release(S, W.k, METER.fill * (0.72 + 0.14 * S.rnd()), W.aim);
    S.wind.wild = 0.05 + 0.12 * (1 - p.lvl.smart);
  }
}
/** The plan card for one side: open before each half-inning (changeable any time). */
export function calls(S, side) {
  if (S.over) return null;
  const mine = S.humans.some((h) => h.side === side);
  return {
    open: S.plan, any: true, clock: S.plan ? Math.max(0, Math.ceil(S.timer)) : null, go: "Play ball", ready: Boolean(S.ready[side]), msg: `${S.top ? "Top" : "Bottom"} of the ${S.inning}${["st", "nd", "rd"][S.inning - 1] ?? "th"}: you're ${batting(S) === side ? "at bat" : "in the field"}`,
    kinds: [
      { kind: "bat", label: "Batting stance", pick: S.gp[side].bat, options: Object.entries(STANCES).map(([id, o]) => ({ id, name: o.name, tip: o.tip })) },
      { kind: "pitch", label: "Pitch plan", pick: S.gp[side].pitch, options: Object.entries(PITCH_PLANS).map(([id, o]) => ({ id, name: o.name, tip: `${o.tip}${mine ? " (an NPC pitcher's: you pick your own pitches)" : ""}` })) },
    ],
  };
}
export function call(S, side, kind, id) {
  if (S.over) return false;
  if (kind === "bat" && Object.hasOwn(STANCES, id)) return (S.gp[side].bat = id), true;
  if (kind === "pitch" && Object.hasOwn(PITCH_PLANS, id)) return (S.gp[side].pitch = id), true;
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
    stroll(S, dt);
    inGlove(S);
    if (S.timer <= 0) (S.plan = false), setPitch(S);
  } else if (S.ph === "dead") {
    S.timer -= dt;
    dead(S, dt);
    if (S.timer <= 0) S.done ? finish(S) : S.outs >= 3 ? halfOver(S) : setPitch(S);
  }
  for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
  if (S.ph === "pitch") {
    S.timer -= dt;
    if (!humanOf(S, S.mh)) npcPitch(S);
    const W = S.wind, p = pitcherOf(S);
    if (W && !W.go) (p.anim = 10), (p.act = 0.2);
    if (W?.go && S.t >= W.go) throwPitch(S, W);
    else inGlove(S);
  } else if (S.ph === "flight") {
    const P = S.pitch, over = P.t0 + P.T, bat = batterOf(S);
    if (S.npc && S.t >= S.npc.at) swing(S, S.npc), (S.npc = null);
    // (a step or two more off the bases as it's thrown)
    for (const r of S.runners) {
      const a = S.ath[r.ath], g = BAGS[(r.base + 1) % 4], k = len(g[0] - a.x, g[1] - a.z) > LEG - LEAD[r.base] - 2.2 ? 0.55 / LEG : 0;
      moveAthlete(a, (g[0] - BAGS[r.base][0]) * k, (g[1] - BAGS[r.base][1]) * k, false, dt, RUN);
    }
    // (a pitch stops in the mitt, a meter behind the plate)
    const [x, y, z] = pitchAt(P, Math.min(S.t, over + P.T * 0.068));
    Object.assign(S.ball, { x, y, z });
    if (S.hit && S.t >= S.hit.at) offWood(S);
    else if (!S.hit && S.t > over + (humanOf(S, S.bh) && !S.swung ? (bat.hv ? 0.34 : LATE) : 0.1)) inMitt(S);
  } else if (S.ph === "play") playStep(S, dt);
  if (S.ph === "play" || S.ph === "dead" || S.ph === "switch") room(S);
  for (const a of S.ath) {
    if (a.act > 0) a.act -= dt;
    if (a.act <= 0) a.anim = len(a.vx, a.vz) > 0.6 ? 1 : S.ph === "play" && !a.rest ? 0 : a.rest ?? 0;
  }
  return S.events;
}
/** Nothing's in play: a ball still in the air comes down, then it's tossed back to the pitcher, and everyone goes to their places. */
function dead(S, dt) {
  const b = S.ball, h = S.play?.holder >= 0 ? S.ath[S.play.holder] : null;
  if (!S.back && S.timer <= LOB && S.outs < 3 && !S.done) toPitcher(S, h);
  if (S.back) lob(S);
  else if (h) inHand(b, h);
  else if (Math.hypot(b.vx, b.vy, b.vz) > 0.5 && S.play) travel(b, dt) === "gone" && Object.assign(b, { vx: 0, vy: 0, vz: 0 });
  if (S.play && S.timer > AFTER - 0.7) for (const a of S.ath) moveAthlete(a, 0, 0, false, dt, RUN);
  else stroll(S, dt);
}
/** Whoever in the infield has it tosses it back to the pitcher; or the catcher does, out of the mitt (a new ball, when the last one's in the seats). */
function toPitcher(S, h) {
  const p = pitcherOf(S), by = h && len(h.x - p.x, h.z - p.z) < 45 ? h : fielders(S).find((f) => f.pos === "C");
  S.back = { by: by.i, from: [r2(by.x), 1.7, r2(by.z)], t0: S.t, T: Math.max(0.2, S.timer) };
  if (by !== p) (by.anim = 8), (by.act = 0.5);
}
function lob(S) {
  const { by, from, t0, T } = S.back, k = clamp((S.t - t0) / T, 0, 1), b = S.ball;
  inGlove(S);
  if (by === pitcherOf(S).i) return;
  Object.assign(b, { x: from[0] + (b.x - from[0]) * k, y: from[1] + (b.y - from[1]) * k + ((9.81 * T * T) / 2) * k * (1 - k), z: from[2] + (b.z - from[2]) * k });
}

export function snap(S) {
  const a = [], W = S.wind, P = S.ph === "flight" ? S.pitch : null, bat = batterOf(S), side = team(S, batting(S));
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, p.anim === 4 ? p.way || 1 : 0);
  const bases = [1, 2, 3].map((k) => (S.runners.some((r) => r.base === k && r.to === k) ? 1 : 0)), up = S.ph === "pitch" || S.ph === "flight" || S.ph === "dead";
  return {
    ph: S.ph, t: r3(S.t), sc: S.score, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], inn: S.inning, top: S.top, outs: S.outs, cnt: [S.balls, S.strikes], bases,
    bat: up ? bat.i : -1, dk: side[(S.up[batting(S)] + (up ? 1 : 0)) % S.size].i, pt: pitcherOf(S)?.i ?? -1,
    // (the wind-up: -1 not ready yet, else how far it is; the pitch on its way, all of it: the page works a swing out with it)
    w: S.ph !== "pitch" ? 0 : S.timer > 0 ? -1 : W ? (W.go ? r2(W.v) : r2(Math.max(0.01, Math.min(1, (S.t - W.t0) / (W.npc ? WIND : METER.fill))))) : 0,
    ...(P ? { p: P, sw: S.swung ? 1 : 0 } : {}), h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])),
  };
}
export function result(S) {
  return { over: S.over, winner: S.winner, score: [...S.score], line: `${S.score[0]}–${S.score[1]}${S.inning > INNINGS ? ` (${S.inning} inn)` : ""}` };
}
/** Runs still to come (about 0.6 a half inning each, tilted by strength): a Poisson race on the lead. */
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, S.winner === -1 ? 1 : 0];
  const halvesLeft = (side) => Math.max(0, INNINGS - S.inning + (side === 1 ? (S.top ? 1 - S.outs / 3 : 0) : S.top ? 1 : 1 - S.outs / 3));
  const w = 0.5 + (pre - 0.5) * 0.8, rate = 0.65;
  const [win, draw] = goalOdds(rate * 2 * w * halvesLeft(0), rate * 2 * (1 - w) * halvesLeft(1), S.score[0] - S.score[1]);
  return [shown(win + draw * pre * 0.8), draw * 0.2];
}
