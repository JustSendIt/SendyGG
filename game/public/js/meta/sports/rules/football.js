// Send Football (pure): American football on a real field (120 × 53⅓ yards, 10-yard end zones), 5 to 11 a side
// (backyard to the real thing), four 2-minute quarters (ends changed at the half), one overtime quarter, then a tie.
// Downs and distance: four downs to gain ten yards; a touchdown (6) and the extra point (an automatic kick, made most of
// the time), field goals (3: the longer, the less likely), a safety (2), punts on fourth down, turnovers on downs,
// interceptions and fumbles. A play: the call (a small playbook: Slants, Deep shot, Outs, HB dive, Screen; Punt and Field
// goal on fourth down), the snap, the routes, the line's blocks and rush, the throw (led to where the receiver will be,
// as a spiral flies), the catch (won by being there first: a defender close by makes it harder, a ball-hawk picks it
// off), the run after it, the tackle (closing speed against the carrier's momentum; a juke or a stiff arm breaks it), out
// of bounds, the spot of forward progress. NPCs play every place nobody plays, at their level; the humans quarterback
// and carry on offense (the ball carrier is yours after the catch, Madden-style) and fly to the ball on defense.
import { G, clamp, len, roster, athlete, moveAthlete, face, separate, seek, nearest, levelOf, gauss, shown, marginP, readInput, A, B, C, r2 } from "../core.js";
import { mulberry } from "./goalgame.js";
import { size as speedOf, toward } from "./hand.js";

export const SPORT = {
  id: "football", name: "Send Football", emoji: "🏈", sizes: [5, 11], real: 11, minutes: 12, draws: true,
  blurb: "Backyard to the pros: 5 to 11 a side, real downs and distance, four 2-minute quarters",
  help: { A: "Snap · Throw · Juke · Dive tackle", B: "Change the play · Next receiver · Switch player", C: "Stiff arm", RUN: "Sprint" },
};
const YD = 0.9144;
export const FIELD = { L: 120 * YD, W: (160 / 3) * YD, goal: 50 * YD, hash: 6.2 * YD };
const SPEC = { walk: 5, run: 8.6, accel: 8, decel: 9, turn: 12 }; // m/s: a back at full tilt ~ 4.6 s 40
const LINE = { walk: 3.8, run: 6.4, accel: 7, decel: 8, turn: 9 };
const QUARTER = 120, OT = 120, PRE = 6, DEAD = 2.2;
// the places, the playmakers first (humans take the first places on their side): offense, and defense
const OFF = { 5: ["QB", "WR", "WR", "WR", "C"], 6: ["QB", "RB", "WR", "WR", "WR", "C"], 7: ["QB", "RB", "WR", "WR", "WR", "C", "G"], 8: ["QB", "RB", "WR", "WR", "TE", "C", "G", "G"], 9: ["QB", "RB", "WR", "WR", "WR", "TE", "C", "G", "G"], 10: ["QB", "RB", "WR", "WR", "WR", "TE", "C", "G", "G", "T"], 11: ["QB", "RB", "WR", "WR", "WR", "TE", "C", "G", "G", "T", "T"] };
const DEF = { 5: ["LB", "CB", "CB", "S", "DL"], 6: ["LB", "CB", "CB", "S", "DL", "DL"], 7: ["LB", "CB", "CB", "S", "LB", "DL", "DL"], 8: ["LB", "CB", "CB", "S", "LB", "DL", "DL", "DL"], 9: ["LB", "CB", "CB", "S", "S", "LB", "DL", "DL", "DL"], 10: ["LB", "CB", "CB", "S", "S", "LB", "DL", "DL", "DL", "DL"], 11: ["LB", "CB", "CB", "S", "S", "LB", "LB", "DL", "DL", "DL", "DL"] };
const LINEMEN = new Set(["C", "G", "T", "DL"]);
// the playbook: a pass play's routes ([across toward the middle, up the field] waypoints from each receiver's start)
const ROUTES = {
  slant: [[0, 4], [7, 12]], go: [[0, 40]], post: [[0, 12], [9, 30]], out: [[0, 8], [-12, 9]], curl: [[0, 11], [1, 9]], flat: [[-6, 1], [-14, 3]], seam: [[0, 25]],
};
export const PLAYS = {
  slants: { name: "Slants", form: "gun", pass: true, tip: "Quick slants over the middle: the ball's out fast", routes: { WR: ["slant", "slant", "curl"], TE: "seam", RB: "flat" } },
  outs: { name: "Outs", form: "gun", pass: true, tip: "Out routes to the sideline: safe yards, and out of bounds stops the clock", routes: { WR: ["out", "out", "slant"], TE: "curl", RB: "flat" } },
  deep: { name: "Deep shot", form: "gun", pass: true, tip: "A go and a post: big yards if the line holds", routes: { WR: ["go", "post", "curl"], TE: "seam", RB: "flat" } },
  screen: { name: "Screen", form: "gun", pass: true, screen: true, tip: "Let the rush come, then dump it to the back with blockers ahead", routes: { WR: ["go", "go", "go"], TE: "seam", RB: "flat" } },
  dive: { name: "HB dive", form: "i", run: true, tip: "Hand off straight up the middle: the short-yardage call" },
  sweep: { name: "HB sweep", form: "i", run: true, wide: true, tip: "Hand off running wide: outrun the edge to the sideline" },
  pa: { name: "Play action", form: "i", pass: true, fake: true, tip: "Fake the handoff, then throw deep: the linebackers bite on the run", routes: { WR: ["post", "go", "curl"], TE: "seam", RB: "flat" } },
  punt: { name: "Punt", form: "kick", kick: "punt", tip: "Kick it away on fourth down: they start deep in their own end" },
  fg: { name: "Field goal", form: "kick", kick: "fg", tip: "Three points if it's good: the longer the kick, the harder" },
};
const BOOK = ["slants", "outs", "deep", "screen", "dive", "sweep", "pa"];
/** The formations a play lines up in (the call card groups the playbook by them). */
export const FORMS = { gun: "Shotgun", i: "I-formation", kick: "Special teams" };
/** The defense's calls: the coverage behind and who rushes the passer. */
export const DEFS = {
  man: { name: "Man coverage", tip: "Each corner sticks to a receiver, the linebackers sit underneath, a safety plays deep" },
  zone: { name: "Zone", tip: "Drop into areas and break on the ball: hard to throw deep against" },
  blitz: { name: "LB blitz", tip: "The linebackers rush the passer at the snap: pressure, with gaps behind them" },
  allout: { name: "All-out blitz", tip: "Everyone but the corners comes: a sack, or a big play for them" },
  prevent: { name: "Prevent", tip: "Everyone deep: gives up the short stuff, never the long one" },
};
const PLAYCLOCK = 20, DEF_WAIT = 9; // s: the huddle when a human calls a side's play; how long an NPC offense waits on a human defense's call

export function create({ size = 11, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 5, 11);
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "football", size, level, seed, rnd: mulberry(seed), period: 1, clock: QUARTER, ph: "pre", timer: PRE, score: [0, 0], ath: [], humans: [], ball: { x: 0, y: 0.11, z: 0, vx: 0, vy: 0, vz: 0 }, held: -1, air: null, poss: 0, los: 0, first: 0, down: 1, call: ["slants", "slants"], dcall: ["man", "man"], ready: [false, false], huddle: 0, play: null, msg: "", over: false, winner: -1, ot: false, t: 0 };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      S.ath.push(a);
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, home: a.i, pk: 0, target: -1 });
    }
  // the kickoff: side 1 kicks, side 0 takes it at its own 25 (a touchback, as most are)
  newSeries(S, 0, own(S, 0, 25));
  return S;
}
/** Which way a side attacks: side 0 toward +z in the first half (and overtime), the other way in the second. */
export const dirOf = (S, side) => (side === 0 ? 1 : -1) * (S.period === 3 || S.period === 4 ? -1 : 1);
/** The z of a side's own `yd` yard line (its own goal line at 0, midfield 50). */
const own = (S, side, yd) => -dirOf(S, side) * FIELD.goal + dirOf(S, side) * yd * YD;
/** The yards to the opponent's goal line from z, for a side. */
const toGo = (S, side, z) => (FIELD.goal - dirOf(S, side) * z) / YD;
const roleOf = (S, a) => (a.side === S.poss ? OFF : DEF)[S.size][a.slot];
const ofSide = (S, s) => S.ath.filter((a) => a.side === s);
const carrier = (S) => (S.held >= 0 ? S.ath[S.held] : null);

function newSeries(S, side, z) {
  S.poss = side;
  S.down = 1;
  S.los = clamp(z, -FIELD.goal + YD, FIELD.goal - YD);
  S.first = S.los + dirOf(S, side) * 10 * YD;
  setup(S);
}
/** The huddle and the line-up for the next play (the ball on the nearer hash). */
function setup(S) {
  const d = dirOf(S, S.poss), bx = clamp(S.ball.x, -FIELD.hash, FIELD.hash);
  S.ph = "pre";
  S.timer = S.humans.length ? PLAYCLOCK : PRE;
  S.huddle = 0;
  S.ready = [false, false];
  S.play = null;
  S.air = null;
  S.held = -1;
  S.snapT = 0;
  S.thrown = false;
  // the NPC coach's call (a human QB changes it with B)
  for (const s of [0, 1]) S.call[s] = coachCall(S, s);
  S.dcall[1 - S.poss] = defCall(S, 1 - S.poss);
  const off = ofSide(S, S.poss), def = ofSide(S, 1 - S.poss);
  let wr = 0, lineL = 0, lineR = 0, dl = 0, lb = 0, cb = 0, sf = 0;
  const wrX = [-FIELD.W / 2 + 4, FIELD.W / 2 - 4, -FIELD.W / 4];
  for (const a of off) {
    const r = roleOf(S, a);
    let x = bx, z = S.los - d * 0.5;
    if (r === "QB" || r === "RB") [x, z] = backfield(S, r, bx);
    else if (r === "TE") (x = bx + 4.2), (z = S.los - d * 0.8);
    else if (r === "WR") (x = wrX[wr++ % 3]), (z = S.los - d * 1);
    else if (r !== "C") {
      const k = r === "G" ? 1 : 2, left = lineL <= lineR;
      left ? lineL++ : lineR++;
      x = bx + (left ? -1 : 1) * k * 1.35;
      z = S.los - d * 0.7;
    }
    Object.assign(a, { x, z, vx: 0, vz: 0, y: 0, ry: d > 0 ? 0 : Math.PI, start: [x, z], route: null, rp: 0, anim: 0, cool: 0, slow: 1, down: 0 });
  }
  const wrs = off.filter((a) => roleOf(S, a) === "WR");
  for (const a of def) {
    const r = roleOf(S, a);
    let x = bx, z = S.los + d * 1;
    if (r === "DL") (x = bx + (dl % 2 ? 1 : -1) * (1 + Math.floor(dl / 2) * 2.2)), (z = S.los + d * 1), dl++;
    else if (r === "LB") (x = bx + (lb === 0 ? 0 : lb % 2 ? -4 : 4)), (z = S.los + d * 5), lb++;
    else if (r === "CB") (a.mark = wrs[cb]?.i ?? -1), (x = wrs[cb]?.x ?? (cb ? 12 : -12)), (z = S.los + d * 6), cb++;
    else if (r === "S") (x = sf % 2 ? 9 : -9), (z = S.los + d * 14), sf++;
    Object.assign(a, { x, z, vx: 0, vz: 0, y: 0, ry: d > 0 ? Math.PI : 0, start: [x, z], anim: 0, cool: 0, slow: 1, down: 0 });
  }
  Object.assign(S.ball, { x: bx, y: 0.11, z: S.los, vx: 0, vy: 0, vz: 0 });
  // the humans back on their own places (the QB's controller is the QB again)
  for (const h of S.humans) (h.ath = h.home), (h.target = -1);
  S.msg = `${ord(S.down)} & ${toGo(S, S.poss, S.first) <= 0 || S.first * dirOf(S, S.poss) >= FIELD.goal ? "goal" : Math.max(1, Math.round((S.first - S.los) * dirOf(S, S.poss) / YD))} at ${spotName(S, S.poss, S.los)}`;
}
/** Where the quarterback and the back line up for the call: in the shotgun side by side, in the I under centre and behind. */
function backfield(S, r, bx = S.ball.x) {
  const d = dirOf(S, S.poss), i = PLAYS[S.call[S.poss]]?.form === "i";
  if (r === "QB") return [bx, S.los - d * (i ? 1.1 : 4.6)];
  return i ? [bx, S.los - d * 6.4] : [bx + 1.6, S.los - d * 4.6];
}
/** A new call in the huddle: the backfield walks to the new formation. */
function align(S) {
  for (const a of ofSide(S, S.poss)) {
    const r = roleOf(S, a);
    if (r === "QB" || r === "RB") a.start = backfield(S, r);
  }
}
/** The NPC coach's defense: the down and distance (long: sit back; short: bring them), and a little surprise. */
function defCall(S, side) {
  const left = (S.first - S.los) * dirOf(S, S.poss) / YD, r = S.rnd();
  if (left >= 8 && S.down >= 3) return r < 0.45 ? "prevent" : r < 0.8 ? "zone" : "man";
  if (left <= 2) return r < 0.5 ? "blitz" : r < 0.65 ? "allout" : "man";
  return r < 0.45 ? "man" : r < 0.75 ? "zone" : r < 0.93 ? "blitz" : "allout";
}
/** The human who calls a side's plays: its first (the quarterback on offense); -1 when NPCs call them. */
const callerOf = (S, side) => S.humans.find((h) => h.side === side) ?? null;
const ord = (n) => ["1st", "2nd", "3rd", "4th"][n - 1] ?? `${n}th`;
const spotName = (S, side, z) => {
  const yd = Math.round(100 - toGo(S, side, z));
  return yd === 50 ? "midfield" : yd < 50 ? `own ${yd}` : `their ${100 - yd}`;
};
/** The NPC coach's call for a side on offense: fourth down kicks or goes, short yardage runs, else a mix. */
function coachCall(S, side) {
  if (side !== S.poss) return S.call[side];
  const left = (S.first - S.los) * dirOf(S, side) / YD, goal = toGo(S, side, S.los);
  if (S.down === 4) {
    const fgYd = goal + 17;
    if (fgYd <= 50 && !(left <= 1 && goal > 3)) return "fg";
    if (goal > 55 || (left > 3 && goal > 40)) return "punt";
  }
  if (left <= 2) return S.rnd() < 0.7 ? "dive" : "slants";
  const r = S.rnd();
  return r < 0.3 ? "dive" : r < 0.55 ? "slants" : r < 0.75 ? "outs" : r < 0.9 ? "deep" : "screen";
}
/** The calls a human may cycle through (the kicks on fourth down only). */
const callsFor = (S) => (S.down === 4 ? [...BOOK, "punt", "fg"] : BOOK);

// --- a play ----------------------------------------------------------------------------------------------------------
function snapBall(S) {
  S.ph = "play";
  S.timer = 0;
  S.play = S.call[S.poss];
  S.snapT = 0;
  const P = PLAYS[S.play], off = ofSide(S, S.poss), qb = off.find((a) => roleOf(S, a) === "QB");
  S.held = qb.i;
  S.ev.push({ e: "snap", play: P.name });
  if (P.kick) return kick(S, P.kick);
  // routes for the receivers
  let w = 0;
  for (const a of off) {
    const r = roleOf(S, a);
    const name = r === "WR" ? P.routes?.WR[w++ % 3] : r === "TE" ? P.routes?.TE : r === "RB" && P.pass ? P.routes?.RB : null;
    if (P.pass && name) {
      const inSign = a.start[0] > 0 ? -1 : 1;
      a.route = ROUTES[name].map(([ax, az]) => [a.start[0] + ax * inSign, a.start[1] + az * dirOf(S, S.poss)]);
      a.rp = 0;
    }
  }
  for (const h of S.humans) if (h.side === S.poss) h.target = bestTarget(S, qb);
}
/** A punt or a field goal: the kick flies on its own; the result is the play's. */
function kick(S, kind) {
  const d = dirOf(S, S.poss), lvl = ofSide(S, S.poss).find((a) => roleOf(S, a) === "QB").lvl;
  S.held = -1;
  if (kind === "punt") {
    const yd = 38 + S.rnd() * 12 - lvl.power * 20, land = S.los - d * 7 * YD + d * yd * YD;
    S.ev.push({ e: "punt", yd: Math.round(yd) });
    const into = land * d >= FIELD.goal; // into the end zone: a touchback at the 20
    return endPlay(S, { kind: "punt", z: into ? own(S, 1 - S.poss, 20) : land });
  }
  const yd = toGo(S, S.poss, S.los) + 17, p = clamp(1.04 - Math.max(0, yd - 22) * 0.019 - lvl.aim * 0.6, 0.04, 0.98);
  const good = S.rnd() < p;
  S.ev.push({ e: "fg", good, yd: Math.round(yd) });
  if (good) return score(S, S.poss, 3, "fg");
  endPlay(S, { kind: "turnover", z: S.los });
}
/** The receiver most worth throwing to: open (no defender close), and on the stick's side if a human points one. */
function bestTarget(S, qb, wish = null) {
  const rec = ofSide(S, S.poss).filter((a) => a !== qb && ["WR", "TE", "RB"].includes(roleOf(S, a)));
  let best = -1, bs = -Infinity;
  for (const r of rec) {
    const cover = nearest(ofSide(S, 1 - S.poss), r.x, r.z), sep = cover ? len(cover.x - r.x, cover.z - r.z) : 9;
    const up = (r.z - S.los) * dirOf(S, S.poss), need = (S.first - S.los) * dirOf(S, S.poss);
    // open, past the line, and past the sticks if it can be (a screen wants the back behind the line)
    let sc = Math.min(6, sep) * 1.1 + clamp(up, -6, 25) * 0.25 + (up >= need ? 2.5 : 0) - (up < 0 && !PLAYS[S.play]?.screen ? 3 : 0) - len(r.x - qb.x, r.z - qb.z) * 0.02;
    if (wish) {
      const dx = r.x - qb.x, dz = r.z - qb.z, l = len(dx, dz) || 1;
      sc += ((dx * wish[0] + dz * wish[1]) / l) * 6;
    }
    if (sc > bs) (bs = sc), (best = r.i);
  }
  return best;
}
/** The throw: led to where the receiver will be, a flatter line short and a lob long; off by the passer's aim. */
function throwTo(S, qb, ri) {
  const r = S.ath[ri];
  if (!r) return;
  const d0 = len(r.x - qb.x, r.z - qb.z), t = clamp(0.35 + d0 / 21, 0.45, 2.3);
  let tx = r.x + r.vx * t, tz = r.z + r.vz * t;
  const err = qb.lvl.aim * d0 * 0.6;
  tx += gauss(S.rnd) * err;
  tz += gauss(S.rnd) * err;
  tx = clamp(tx, -FIELD.W / 2 - 1, FIELD.W / 2 + 1);
  const v = [(tx - qb.x) / t, (1.35 - 1.9 + 0.5 * G * t * t) / t, (tz - qb.z) / t];
  Object.assign(S.ball, { x: qb.x, y: 1.9, z: qb.z, vx: v[0], vy: v[1], vz: v[2] });
  thrown(S, qb, ri);
}
function thrown(S, qb, ri) {
  S.held = -1;
  S.air = { from: [qb.x, qb.z], t: 0, to: ri, reach: [qb.i] }; // (a passer never catches his own throw)
  S.thrown = true;
  qb.anim = 2;
  S.ev.push({ e: "pass", ...(ri >= 0 ? { to: ri } : {}), by: qb.i });
}
function flight(S, dt) {
  const b = S.ball, f = S.air;
  f.t += dt;
  b.vy -= G * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  // who gets there: the nearest body the ball comes within reach of, once each
  let best = null, bd = 1.15;
  for (const a of S.ath) {
    if (f.reach.includes(a.i) || a.down > 0 || f.t < 0.15) continue;
    // the offensive line are ineligible receivers; a rusher only gets a hand to a ball still low at the line
    if (LINEMEN.has(roleOf(S, a)) && (a.side === S.poss || b.y > 2.4)) continue;
    const dy = b.y - 1.25, d = Math.hypot(a.x - b.x, a.z - b.z, Math.max(0, Math.abs(dy) - 0.5));
    if (d < bd && b.y < 2.9) (bd = d), (best = a);
  }
  if (best) {
    f.reach.push(best.i);
    const crowd = ofSide(S, 1 - best.side).filter((o) => len(o.x - best.x, o.z - best.z) < 1.4).length;
    if (best.side === S.poss) {
      const cov = nearest(ofSide(S, 1 - best.side), best.x, best.z), sep = cov ? len(cov.x - best.x, cov.z - best.z) : 9;
      const p = clamp((best.human ? 0.88 : 0.7 + best.lvl.smart * 0.2) - crowd * 0.14 - (sep < 2 ? (2 - sep) * 0.07 : 0) - bd * 0.15, 0.1, 0.95);
      if (S.rnd() < p) return caught(S, best);
      S.ev.push({ e: "drop", by: best.i });
      (b.vx *= 0.3), (b.vz *= 0.3), (b.vy = Math.abs(b.vy) * 0.3);
    } else {
      const ball_hawk = roleOf(S, best) === "CB" || roleOf(S, best) === "S", lineman = LINEMEN.has(roleOf(S, best));
      // most balls a defender gets to are knocked away; a ball-hawk picks some off; some get by him (a rusher's hand
      // at the line bats one down now and then)
      const pi = lineman ? 0.02 : clamp((ball_hawk ? 0.16 : 0.06) * (0.6 + best.lvl.smart * 0.6) - bd * 0.05, 0.02, 0.25), pb = lineman ? 0.2 : 0.45 + best.lvl.smart * 0.15, x = S.rnd();
      if (x < pi) {
        S.ev.push({ e: "int", by: best.i });
        return endPlay(S, { kind: "turnover", z: best.z, x: best.x, int: true });
      }
      if (x < pi + pb) S.ev.push({ e: "block", by: best.i }), (b.vx *= -0.2), (b.vz *= -0.2), (b.vy = Math.abs(b.vy) * 0.4);
    }
  }
  if (b.y <= 0.11) return endPlay(S, { kind: "incomplete" });
  if (Math.abs(b.x) > FIELD.W / 2 + 2 || Math.abs(b.z) > FIELD.L / 2 + 2) endPlay(S, { kind: "incomplete" });
}
function caught(S, a) {
  S.held = a.i;
  S.air = null;
  S.ev.push({ e: "catch", by: a.i });
  // the human QB carries on as the catcher (unless another human plays the catcher, or he throws by hand: he stays himself)
  if (!S.humans.some((h) => h.ath === a.i)) for (const h of S.humans) if (h.side === S.poss && !h.hv && S.ath[h.ath] && roleOf(S, S.ath[h.ath]) === "QB") h.ath = a.i;
}

// --- by hand (VR: sports/hands.js) ------------------------------------------------------------------------------------
const canCatch = (S, a) => ["WR", "TE", "RB"].includes(roleOf(S, a));
/** Can the offense's player `i` (of `size` a side) be thrown to? */
export const catches = (i, size) => ["WR", "TE", "RB"].includes(OFF[size]?.[i % size]);
/**
 * A pass out of your hand at `b`, going `v`: at the receiver ({ x, z, vx, vz }) it's thrown nearest to, led to where they'll
 * be when it comes down. The harder your arm, the flatter and the sooner; a soft one hangs, and falls short of a long one. What's
 * off in its way stays off, a third of it. At nobody, it goes where it's thrown. { v, t (s), to }; null: no throw at all.
 */
export function offThrow(b, v, list) {
  const flat = Math.hypot(v[0], v[2]), fast = clamp(speedOf(v) * 2.4, 9, 28), at = toward(b, v, list, 0.5);
  if (flat < 1.6) return null;
  if (!at) return { v: [(v[0] / flat) * fast * 0.9, clamp(v[1] * 1.6, 0, 9), (v[2] / flat) * fast * 0.9], t: 0, to: null };
  const { to, off } = at, t = clamp(at.d / fast + 0.18, 0.35, 2.3), x = to.x + (to.vx ?? 0) * t, z = to.z + (to.vz ?? 0) * t;
  const dx = x - b[0], dz = z - b[2], d = Math.hypot(dx, dz) || 1, k = Math.min(1, (fast * 2.5) / d), a = Math.atan2(dx, dz) + off * 0.32;
  return { v: [(Math.sin(a) * d * k) / t, (1.35 - b[1] + 0.5 * G * t * t) / t, (Math.cos(a) * d * k) / t], t, to };
}
const canThrow = (S, a) => S.held === a.i && roleOf(S, a) === "QB" && !S.thrown && Boolean(PLAYS[S.play]?.pass) && (a.z - S.los) * dirOf(S, S.poss) < 0.5;
/** A move of your own hands: the throw, a grab at a ball in the air, a tackle, a straight arm. */
function byHand(S, a, m) {
  if (S.ph !== "play" || a.down > 0 || Math.hypot(m.b[0] - a.x, m.b[2] - a.z) > 2.6 || m.b[1] > 3.4) return;
  const car = carrier(S);
  if (m.s === "throw") {
    const p = canThrow(S, a) ? offThrow(m.b, m.v, ofSide(S, S.poss).filter((o) => o !== a && canCatch(S, o))) : null;
    if (!p) return;
    Object.assign(S.ball, { x: m.b[0], y: m.b[1], z: m.b[2], vx: p.v[0], vy: p.v[1], vz: p.v[2] });
    return thrown(S, a, p.to?.i ?? -1);
  }
  if (m.s === "grab") {
    const f = S.air, b = S.ball;
    if (!f || f.t < 0.12 || (a.side === S.poss && (LINEMEN.has(roleOf(S, a)) || roleOf(S, a) === "QB")) || Math.hypot(b.x - m.b[0], b.y - m.b[1], b.z - m.b[2]) > 1.8) return;
    if (a.side === S.poss) return caught(S, a);
    S.ev.push({ e: "int", by: a.i });
    return endPlay(S, { kind: "turnover", z: a.z, x: a.x, int: true });
  }
  if (m.s === "tackle" && car && car.side !== a.side && a.cool <= 0 && len(car.x - m.b[0], car.z - m.b[2]) < 1.3) return void tackle(S, car, a, 0.18);
  if (m.s === "stiff" && car === a && a.cool <= 0) (a.stiff = 0.6), (a.cool = 0.9), (a.anim = 2);
}
/** The play's end: the spot, the down, the series, the score. */
function endPlay(S, o) {
  if (S.ph !== "play") return;
  const d = dirOf(S, S.poss);
  S.ph = "dead";
  S.timer = DEAD;
  S.air = null;
  S.held = -1;
  S.result = o;
  if (o.kind === "incomplete") (S.ball.x = S.ball.x), (S.next = { z: S.los, down: S.down + 1 }), S.ev.push({ e: "incomplete" });
  else if (o.kind === "turnover" || o.kind === "punt") {
    S.next = { flip: true, z: clamp(o.z, -FIELD.goal + YD, FIELD.goal - YD) };
    if (o.kind === "turnover") S.ev.push({ e: "turnover", int: Boolean(o.int) });
  } else {
    // a tackle, out of bounds, a sack: the spot of forward progress
    const z = o.z;
    if (z * d <= -FIELD.goal) return score(S, 1 - S.poss, 2, "safety");
    if (o.fumble) return (S.next = { flip: true, z }), S.ev.push({ e: "fumble" });
    if ((z - S.first) * d >= 0) S.next = { z, down: 1, first: true };
    else S.next = { z, down: S.down + 1 };
    S.ev.push({ e: o.sack ? "sack" : "tackle", yd: Math.round(((z - S.los) * d) / YD) });
    if (S.next.first) S.ev.push({ e: "first" });
  }
  if (S.next?.down > 4) (S.next = { flip: true, z: S.next.z }), S.ev.push({ e: "downs" });
}
/** Points: a touchdown (then the extra point), a field goal, a safety; then the kickoff (a touchback at the 25). */
function score(S, side, pts, kind) {
  S.score[side] += pts;
  if (kind === "td") {
    const xp = S.rnd() < 0.94;
    if (xp) S.score[side] += 1;
    S.ev.push({ e: "td", side }, { e: "xp", good: xp });
  } else S.ev.push({ e: kind === "fg" ? "score" : "safety", side, pts });
  S.ph = "dead";
  S.timer = DEAD + 1.2;
  S.air = null;
  S.held = -1;
  // the team scored on gets the ball (a safety: the team that scored it)
  const gets = kind === "safety" ? side : 1 - side;
  S.next = { kickoff: gets };
  if (S.ot) S.next.end = true; // overtime: the first score wins it
}

// --- the bodies ------------------------------------------------------------------------------------------------------
function npcStep(S, a, dt) {
  const d = dirOf(S, S.poss), car = carrier(S), off = a.side === S.poss, r = roleOf(S, a), spec = LINEMEN.has(r) ? LINE : SPEC;
  let wish = [0, 0], run = false;
  if (S.ph !== "play") {
    wish = seek(a, a.start[0], a.start[1], 1.5);
    moveAthlete(a, wish[0], wish[1], false, dt, spec);
    return;
  }
  if (a.down > 0) return void moveAthlete(a, 0, 0, false, dt, spec);
  const P = PLAYS[S.play] ?? {};
  if (off && P.run && r === "RB" && car && roleOf(S, car) === "QB") {
    // the handoff: the back runs to the mesh point behind the line and takes it
    const mx = car.x + (P.wide ? (car.x > 0 ? -1.2 : 1.2) : 0.4), mz = S.los - d * (P.wide ? 2.6 : 3.2);
    if (len(a.x - car.x, a.z - car.z) < 1.1 && S.snapT > 0.45) (S.held = a.i), (S.handT = S.snapT), S.ev.push({ e: "handoff" });
    wish = seek(a, mx, mz, 0.5);
    run = true;
  } else if (off && P.run && car === a && r === "QB") {
    wish = seek(a, a.start[0] + 0.3, S.los - d * 3.4, 0.6);
  } else if (off) {
    if (car === a) {
      // the carrier: up the field, away from the nearest tacklers, toward the sideline's room
      const ds = ofSide(S, 1 - a.side).filter((o) => o.down <= 0);
      let ax = 0;
      for (const o of ds) {
        const dx = a.x - o.x, dz = (a.z - o.z) * d, dd = len(dx, dz);
        if (dd < 7 && dz < 3) ax += (dx / (dd || 1)) * (7 - dd) * 0.25;
      }
      if (r === "QB" && !S.thrown && P.pass) {
        // the pocket: hold, read, throw (a scramble when it collapses)
        const pressure = ds.some((o) => len(o.x - a.x, o.z - a.z) < 2.2);
        const ready = S.snapT > 1.3 + a.lvl.react * 1.5 + (P.fake ? 0.6 : 0) || (P.screen && S.snapT > 0.9);
        if (ready || pressure || S.snapT > 3.4) {
          const ti = bestTarget(S, a), t = S.ath[ti], cov = t && nearest(ofSide(S, 1 - a.side), t.x, t.z), sep = cov ? len(cov.x - t.x, cov.z - t.z) : 9;
          const read = sep > 2.2 - a.lvl.smart * 0.6 || S.snapT > (S.size <= 7 ? 2.4 : 3.8) || (pressure && S.rnd() < dt * 2);
          if (ti >= 0 && read) return throwTo(S, a, ti);
        }
        wish = seek(a, a.start[0] + ax * 2, a.start[1] - d * 1, 1);
      } else if (P.wide && r === "RB" && S.snapT - (S.handT ?? 0) < 1.3 && Math.abs(a.x) < FIELD.W / 2 - 6) {
        // the sweep: wide first, toward the open side, then turn it up the field
        (wish = [a.x > 0 ? 1 : -1, d * 0.35]), (run = true);
      } else (wish = [clamp(ax, -1, 1), d]), (run = true), (a.slow = Math.min(a.slow ?? 1, 0.95));
    } else if (car && car.side === a.side && car !== a && !(roleOf(S, car) === "QB" && (P.pass || P.run) && !S.thrown) && !LINEMEN.has(r)) {
      // block for the carrier (after the catch or the handoff): get between them and the nearest defender
      const o = nearest(ofSide(S, 1 - a.side), car.x, car.z, (x) => x.down <= 0);
      if (o) wish = seek(a, (o.x + car.x) / 2, (o.z + car.z) / 2, 1);
      run = true;
    } else if (LINEMEN.has(r) || (r === "TE" && !P.pass) || (r === "RB" && P.run)) {
      // the line holds its spot in front of the ball; a run's back takes the handoff
      wish = seek(a, a.start[0], S.los - d * 1.2, 0.6);
    } else if (a.route) {
      // the route, waypoint by waypoint; then come back toward the passer
      const p = a.route[Math.min(a.rp, a.route.length - 1)];
      if (len(p[0] - a.x, p[1] - a.z) < 1.1 && a.rp < a.route.length - 1) a.rp++;
      wish = seek(a, p[0], p[1], 0.8);
      run = true;
      if (S.air && S.air.to === a.i) {
        const l = landSpot(S);
        if (l) wish = seek(a, l[0], l[1], 0.5);
      }
    }
  } else {
    // defense
    const cov = DEFS[S.dcall[a.side]] ? S.dcall[a.side] : "man", qbHas = car && car.side !== a.side && roleOf(S, car) === "QB" && !S.thrown;
    const drop = qbHas ? dropBack(S, a, r, cov, P, d) : null;
    if (drop) return void moveAthlete(a, drop[0], drop[1], true, dt, spec);
    if (car && (car.side !== a.side)) {
      // the pursuit angle: to where the carrier will be by the time you get there (a level reads it sooner)
      const lead = clamp(len(car.x - a.x, car.z - a.z) / SPEC.run, 0, 1.4) * (0.5 + a.lvl.smart * 0.6), tx = car.x + car.vx * lead, tz = car.z + car.vz * lead;
      if (!(r === "CB" && S.held >= 0 && roleOf(S, car) === "QB" && !S.thrown && S.snapT < 2.5 && P.pass)) wish = seek(a, tx, tz, 0.4), (run = true);
      if (r === "CB" || (r === "S" && cov !== "allout" && P.pass && !S.thrown && car && roleOf(S, car) === "QB")) {
        // in coverage until the ball's out: the man (cornerbacks), deep (safeties)
        const m = S.ath[a.mark];
        if (m && !S.thrown && P.pass && roleOf(S, car) === "QB") wish = seek(a, m.x + m.vx * a.lvl.react, m.z + d * 1.5 + m.vz * a.lvl.react, 0.6);
        else if (r === "S" && !S.thrown && P.pass) {
          const deep = Math.max(...ofSide(S, S.poss).map((o) => o.z * d));
          wish = seek(a, a.start[0] * 0.7 + S.ball.x * 0.3, Math.max(deep + 4, S.los * d + 12) * d, 1);
        }
      }
      // backyard rules for small sides: the rush counts five Mississippi (2.5 s) before it comes
      if ((LINEMEN.has(r) || r === "LB") && S.size <= 7 && !S.thrown && roleOf(S, car) === "QB" && S.snapT < 2.5) wish = seek(a, a.start[0], a.start[1], 1);
      const gap = len(car.x - a.x, car.z - a.z);
      if (gap < 2 && gap > 1 && a.cool <= 0 && !(roleOf(S, car) === "QB" && !S.thrown && S.snapT < 2.5 && S.size <= 7) && S.rnd() < dt * (1.5 + a.lvl.smart * 2)) {
        const ux = (car.x + car.vx * 0.25 - a.x) / gap, uz = (car.z + car.vz * 0.25 - a.z) / gap;
        (a.vx = ux * 7.8), (a.vz = uz * 7.8), (a.dive = 0.4), (a.cool = 1.4), (a.anim = 4);
      }
      if (LINEMEN.has(r)) {
        // the rush: shed the block in front (a level's beat), then on to the ball
        const blocker = ofSide(S, S.poss).find((o) => LINEMEN.has(roleOf(S, o)) && len(o.x - a.x, o.z - a.z) < 1.25);
        a.slow = blocker && a.cool <= 0 ? (S.rnd() < dt * (0.35 + (1 - a.lvl.react) * 0.6) ? ((a.cool = 1.2), 1) : 0.15) : 1;
      }
    } else if (S.air) {
      // the ball's in the air: a defender near where it comes down breaks on it, a beat after the throw (a level's read);
      // the rest stay with their man
      const l = landSpot(S), m = S.ath[a.mark];
      if (l && ["CB", "S", "LB"].includes(r) && S.air.t > 0.25 + a.lvl.react * 1.3 && len(l[0] - a.x, l[1] - a.z) < 6) wish = seek(a, l[0], l[1], 0.5), (run = true);
      else if (r === "CB" && m) wish = seek(a, m.x, m.z + d * 1.2, 0.6), (run = true);
      else if (l && S.air.t > 0.2 + a.lvl.react && !LINEMEN.has(r) && len(l[0] - a.x, l[1] - a.z) < 16) (wish = seek(a, l[0], l[1], 3)), (wish = [wish[0] * 0.7, wish[1] * 0.7]); // the rest flow toward the ball
    }
  }
  moveAthlete(a, wish[0], wish[1], run, dt, spec);
}
/**
 * The defense's call while the quarterback still has the ball: who drops into coverage (and where) instead of coming
 * after him. Man: the linebackers sit underneath; zone: the corners take deep thirds and break on a receiver in theirs;
 * prevent: everyone back; the blitzes send the linebackers (and all-out, the safeties too). Play action freezes a
 * linebacker for a beat. False: this one rushes (the line always does).
 */
function dropBack(S, a, r, cov, P, d) {
  if (LINEMEN.has(r)) return null;
  if (r === "LB") {
    if (cov === "blitz" || cov === "allout") return null;
    if (P.fake && S.snapT < 0.9) return seek(a, a.x, S.los + d * 1.5, 0.5); // biting on the fake
    const deep = cov === "prevent" ? 10 : 6, rb = nearest(ofSide(S, S.poss), a.x, S.los + d * deep, (o) => ["RB", "TE"].includes(roleOf(S, o)));
    return seek(a, rb && len(rb.x - a.x, rb.z - a.z) < 6 ? rb.x : a.start[0], S.los + d * deep, 0.8);
  }
  if (r === "S") return cov === "prevent" ? seek(a, a.start[0] * 0.8, S.los + d * 24, 1) : null; // man and zone: the safety's own deep read below
  if (r === "CB" && (cov === "zone" || cov === "prevent")) {
    const deep = cov === "prevent" ? 17 : 11, zx = a.start[0], zz = S.los + d * deep;
    const m = nearest(ofSide(S, S.poss), zx, zz, (o) => ["WR", "TE", "RB"].includes(roleOf(S, o)));
    return m && len(m.x - zx, m.z - zz) < (cov === "prevent" ? 8 : 6) ? seek(a, m.x, m.z + d * 1.2, 0.5) : seek(a, zx, zz, 1);
  }
  return null;
}
/** Where a ball in the air comes down to catching height. */
function landSpot(S) {
  const b = S.ball, a = -0.5 * G, disc = b.vy * b.vy - 4 * a * (b.y - 1.25);
  if (disc < 0) return null;
  const t = (-b.vy - Math.sqrt(disc)) / (2 * a);
  return t >= 0 ? [b.x + b.vx * t, b.z + b.vz * t] : null;
}
function humanStep(S, h, raw, dt) {
  const a = S.ath[h.ath];
  if (!a) return;
  const i = readInput(h, raw, dt), off = a.side === S.poss, r = roleOf(S, a), spec = LINEMEN.has(r) ? LINE : SPEC;
  h.hv = raw?.hv ?? 0;
  if (raw?.m) byHand(S, a, raw.m);
  if (S.ph === "pre") {
    // the huddle: the side's caller changes the call with B (or on the call card), the offense's QB snaps it with A
    if (i.down & B && callerOf(S, a.side) === h) {
      const list = off ? callsFor(S) : Object.keys(DEFS), k = list.indexOf(off ? S.call[S.poss] : S.dcall[a.side]);
      call(S, a.side, off ? "off" : "def", list[(k + 1) % list.length]);
    }
    if (off && r === "QB" && i.down & A && S.huddle > 0.8) snapBall(S);
    moveAthlete(a, ...seek(a, a.start[0], a.start[1], 1.5), false, dt, spec);
    return;
  }
  if (S.ph !== "play" || a.down > 0) return void moveAthlete(a, 0, 0, false, dt, spec);
  const car = carrier(S);
  if (car === a) {
    if (r === "QB" && !S.thrown && PLAYS[S.play]?.pass && (a.z - S.los) * dirOf(S, S.poss) < 0) {
      // in the pocket: the stick picks the side, B the next receiver, A throws to the one marked
      if (i.down & B) {
        const rec = ofSide(S, S.poss).filter((o) => ["WR", "TE", "RB"].includes(roleOf(S, o)));
        const k = rec.findIndex((o) => o.i === h.target);
        h.target = rec[(k + 1) % rec.length]?.i ?? -1;
      } else if (Math.hypot(i.x, i.z) > 0.6 && S.snapT > 0.25) h.target = bestTarget(S, a, [i.x, i.z]);
      if (i.down & A && h.target >= 0) return throwTo(S, a, h.target);
    } else {
      // the carrier: A a juke (a cut that leaves a tackler grabbing air), C a stiff arm
      if (i.down & A && a.cool <= 0) (a.juke = 0.4), (a.cool = 1.1), (a.vx += (i.x || 1) * 3), (a.anim = 6), S.ev.push({ e: "juke" });
      if (i.down & C && a.cool <= 0) (a.stiff = 0.5), (a.cool = 1), (a.anim = 2);
    }
  } else if (!off) {
    // defense: B takes the defender nearest the ball, A a diving tackle
    if (i.down & B) {
      const taken = new Set(S.humans.map((x) => x.ath)), n = nearest(ofSide(S, a.side), S.ball.x, S.ball.z, (o) => !taken.has(o.i) || o === a);
      if (n) h.ath = n.i;
    }
    if (i.down & A && car && a.cool <= 0 && len(car.x - a.x, car.z - a.z) < 2.6) {
      const dx = car.x - a.x, dz = car.z - a.z, l = len(dx, dz) || 1;
      (a.vx = (dx / l) * 7.5), (a.vz = (dz / l) * 7.5), (a.dive = 0.45), (a.cool = 1.4), (a.anim = 4);
    }
  }
  moveAthlete(a, i.x, i.z, i.run, dt, spec);
}
/** Contact: a defender on the carrier tries the tackle (closing speed and level against momentum, a juke, a stiff arm). */
function tackles(S, dt) {
  const car = carrier(S);
  if (!car) return;
  for (const o of ofSide(S, 1 - car.side)) {
    if (o.down > 0 || o.cool > 0 && !o.dive) continue;
    const d = len(o.x - car.x, o.z - car.z);
    if (d > (o.dive > 0 ? 1.3 : 0.95)) continue;
    if (tackle(S, car, o)) return;
  }
}
/** One try at it, `more` likely by so much (hands on the carrier). True: down he goes. */
function tackle(S, car, o, more = 0) {
  const d = len(o.x - car.x, o.z - car.z), close = Math.max(0, ((o.vx - car.vx) * (car.x - o.x) + (o.vz - car.vz) * (car.z - o.z)) / (d || 1));
  const mom = len(car.vx, car.vz) / SPEC.run;
  let p = 0.7 + close * 0.03 + (o.dive > 0 ? 0.12 : 0) + (1 - o.lvl.react) * 0.14 - mom * 0.12 + more;
  if (car.juke > 0) p *= 0.35;
  if (car.stiff > 0 && (o.z - car.z) * dirOf(S, car.side) > 0) p *= 0.55;
  if (roleOf(S, car) === "QB" && !S.thrown) p += 0.12;
  p = clamp(p, 0.12, 0.97);
  if (S.rnd() < p) {
    const sack = roleOf(S, car) === "QB" && !S.thrown && (car.z - S.los) * dirOf(S, S.poss) < 0;
    const fumble = S.rnd() < 0.018 + (o.dive > 0 ? 0.01 : 0);
    car.anim = 3;
    car.down = 1;
    o.anim = o.dive > 0 ? 4 : 3;
    endPlay(S, { kind: "tackle", z: car.z, x: car.x, sack, fumble });
    return true;
  }
  // a missed tackle: the defender stumbles, the carrier is slowed a beat
  o.cool = 1.6;
  o.slow = 0.4;
  car.slow = 0.82;
  if (o.dive > 0) (o.down = 0.8), (o.anim = 4);
  S.ev.push({ e: "broken" });
  return false;
}

// --- the step ----------------------------------------------------------------------------------------------------------
export function step(S, inputs = {}, dt) {
  S.ev = [];
  if (S.over) return S.ev;
  S.t += dt;
  // the game clock runs through the huddle's first few seconds only: a long look at the call card costs no game time
  if (S.ph !== "pre" || S.huddle < PRE) S.clock -= dt;
  S.timer -= dt;
  if (S.ph === "pre") S.huddle += dt;
  if (S.ph === "play") S.snapT += dt;
  for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
  const taken = new Set(S.humans.map((h) => h.ath));
  for (const a of S.ath) {
    if (!taken.has(a.i)) npcStep(S, a, dt);
    a.cool = Math.max(0, a.cool - dt);
    a.juke = Math.max(0, (a.juke ?? 0) - dt);
    a.stiff = Math.max(0, (a.stiff ?? 0) - dt);
    a.dive = Math.max(0, (a.dive ?? 0) - dt);
    if (a.down > 0) a.down = Math.max(0, a.down - dt * (S.ph === "play" ? 0.6 : 2));
    a.slow = Math.min(1, (a.slow ?? 1) + dt * 1.5);
    if (a.anim && a.cool <= 0 && a.down <= 0 && !a.dive) a.anim = 0;
  }
  separate(S.ath.filter((a) => a.down <= 0), 0.92);
  if (S.ph === "pre") {
    // the play clock: an NPC offense snaps in its time; a human one by A (or it's snapped for them at the whistle)
    // (with a human calling the defense, an NPC offense waits for its call: Set on the card, or the wait runs out)
    const humanQB = S.humans.some((h) => h.side === S.poss && roleOf(S, S.ath[h.ath]) === "QB");
    const defSet = !callerOf(S, 1 - S.poss) || S.ready[1 - S.poss] || S.huddle > DEF_WAIT;
    if ((!humanQB && S.huddle > 3.4 && defSet) || S.timer <= 0) snapBall(S);
  } else if (S.ph === "play") {
    const car = carrier(S);
    if (car) {
      Object.assign(S.ball, { x: car.x, y: 1.1, z: car.z });
      const d = dirOf(S, car.side);
      if (car.side === S.poss && car.z * d >= FIELD.goal) return finishStep(S, score(S, S.poss, 6, "td"));
      if (Math.abs(car.x) > FIELD.W / 2) endPlay(S, { kind: "oob", z: car.z });
      else tackles(S, dt);
    } else if (S.air) flight(S, dt);
    if (S.ph === "play" && S.snapT > 14) endPlay(S, { kind: "tackle", z: S.ball.z });
  } else if (S.ph === "dead" && S.timer <= 0) nextPlay(S);
  return finishStep(S);
}
function finishStep(S) {
  // the quarters: the half changes ends (and a kickoff to the side that kicked first); the fourth ends it, or overtime
  if (S.clock <= 0 && S.ph !== "play" && !S.over) {
    if (S.period === 2) {
      S.period = 3;
      S.clock = QUARTER;
      S.ev.push({ e: "period", p: 3 });
      newSeries(S, 1, own(S, 1, 25));
    } else if (S.period < 4) (S.period++, (S.clock = QUARTER)), S.ev.push({ e: "period", p: S.period });
    else if (S.period === 4 && S.score[0] === S.score[1]) {
      S.period = 5;
      S.ot = true;
      S.clock = OT;
      S.ev.push({ e: "overtime" });
      newSeries(S, S.rnd() < 0.5 ? 0 : 1, 0);
      S.los = own(S, S.poss, 25);
      setup(S);
    } else end(S);
  }
  return S.ev;
}
function nextPlay(S) {
  const n = S.next ?? { z: S.los, down: S.down + 1 };
  S.next = null;
  if (n.end) return end(S);
  if (n.kickoff !== undefined) return newSeries(S, n.kickoff, own(S, n.kickoff, 25));
  if (n.flip) return newSeries(S, 1 - S.poss, n.z);
  S.ball.x = clamp(S.result?.x ?? S.ball.x, -FIELD.hash, FIELD.hash);
  if (n.first) return newSeries(S, S.poss, n.z);
  S.down = n.down;
  S.los = n.z;
  setup(S);
}
function end(S) {
  S.over = true;
  S.ph = "over";
  S.winner = S.score[0] === S.score[1] ? -1 : S.score[0] > S.score[1] ? 0 : 1;
  S.ev.push({ e: "over", winner: S.winner });
}

export function snap(S) {
  const a = [];
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, r2(p.y));
  return {
    ph: S.ph, c: Math.max(0, Math.ceil(S.clock)), p: S.period, sc: S.score, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], o: S.poss,
    h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])), los: r2(S.los), fz: r2(S.first), dn: S.down, dir: dirOf(S, S.poss), call: S.ph === "pre" ? "" : PLAYS[S.play]?.name ?? "", dc: S.ph === "pre" ? "" : DEFS[S.dcall[1 - S.poss]]?.name ?? "", msg: S.msg,
    tg: Object.fromEntries(S.humans.filter((h) => h.target >= 0).map((h) => [h.key, h.target])), held: S.held,
  };
}
/**
 * The call card for one side (game/meta/sports.mjs sends each side its own, never the other's): in the huddle the
 * offense picks its play (the playbook by formation; the kicks on fourth down) and the defense its coverage, with the
 * play clock; Snap (the offense) or Set (the defense) says it's ready. Null when there's nothing to call.
 */
export function calls(S, side) {
  if (S.over) return null;
  const off = side === S.poss;
  const kinds = off
    ? [{ kind: "off", label: "Your play", pick: S.call[side], options: callsFor(S).map((id) => ({ id, name: PLAYS[id].name, tip: PLAYS[id].tip, group: FORMS[PLAYS[id].form] })) }]
    : [{ kind: "def", label: "Your defense", pick: S.dcall[side], options: Object.entries(DEFS).map(([id, d]) => ({ id, name: d.name, tip: d.tip })) }];
  return { open: S.ph === "pre", clock: S.ph === "pre" ? Math.max(0, Math.ceil(S.timer)) : null, go: off ? "Snap" : "Set", ready: Boolean(S.ready[side]), kinds, msg: S.msg };
}
/** A side's caller picks (`kind` "off" or "def", the play's id) or says go ("go": the offense snaps, the defense is set). */
export function call(S, side, kind, id) {
  if (S.ph !== "pre" || S.over) return false;
  const off = side === S.poss;
  if (kind === "off" && off && callsFor(S).includes(id)) return (S.call[side] = id), align(S), true;
  if (kind === "def" && !off && DEFS[id]) return (S.dcall[side] = id), true;
  if (kind !== "go") return false;
  S.ready[side] = true;
  if (off && S.huddle > 0.8) snapBall(S);
  return true;
}
export function result(S) {
  const q = S.period > 4 ? "OT" : `Q${S.period}`, m = Math.max(0, Math.ceil(S.clock)), clock = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
  return { over: S.over, winner: S.winner, score: [...S.score], line: S.over ? `${S.score[0]}–${S.score[1]}${S.period > 4 ? " (OT)" : ""}` : `${S.score[0]}–${S.score[1]} · ${q} ${clock} · ${S.msg}` };
}
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, S.winner === -1 ? 1 : 0];
  // what's left: about a possession a side every 45 s of clock, ~2.2 points a possession
  const left = (Math.max(0, 4 - Math.min(4, S.period)) * QUARTER + Math.max(0, S.clock)) / 45;
  return [shown(marginP(S.score[0] - S.score[1] + (S.poss === 0 ? 0.6 : -0.6), (pre - 0.5) * 1.5, 4.2, left + 0.3)), 0];
}
