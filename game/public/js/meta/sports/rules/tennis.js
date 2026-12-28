// Send Tennis (pure): tennis on a real court (23.77 m long, 8.23 m singles and 10.97 m doubles, the net 0.914 m at
// the middle, service boxes 6.40 m deep), singles or doubles, one Fast4 set (first to 4 games, no-ad scoring: at
// deuce the next point wins, a tiebreak to 5 at 3–3). Serves go diagonally into the box (two goes, a double fault loses
// the point); a rally's ball must clear the net and land in before the second bounce.
//
// Humans: A swings (a drive), B lobs, C slices it short; the swing's timing steers it (early pulls it across, late
// pushes it down the line) and the stick aims. Standing still, you drift toward the ball (a Wii-style help: steering
// takes over). Serving: hold A for pace, the stick aims wide or down the T. NPCs track the ball after their reaction
// time, hit away from you, lob a net rusher, and miss by their level.
//
// By hand (VR, hand.js): your racket is where your arm has it. You run to where the ball comes past your racket's side by
// yourself; what you do to it there is yours. A serve is tossed with the other hand.
import { A, B, C, G, athlete, ball, ballStep, clamp, gauss, len, levelOf, moveAthlete, r2, raceP, readInput, roster, seek, shown } from "../core.js";
import { mulberry } from "./goalgame.js";
import { near, sent } from "./hand.js";

export const SPORT = {
  id: "tennis", name: "Send Tennis", emoji: "🎾", sizes: [1, 2], real: 2, minutes: 12, draws: false,
  blurb: "Singles or doubles, one Fast4 set: first to 4 games, no-ad, a tiebreak at 3–3",
  help: { A: "Swing (time it) · Serve (hold for pace)", B: "Lob", C: "Slice / drop", RUN: "Run" },
};
export const COURT = { L: 23.77, base: 11.885, single: 4.115, double: 5.485, service: 6.4, net: 0.914, postNet: 1.07 };
export const BALL = { r: 0.033, g: G, drag: 0.012, rest: 0.74, grip: 0.82, roll: 1.2, stick: 0.4 }; // drag: a felt ball loses about a third of its pace across the court
const SPEC = { walk: 4, run: 7, accel: 9, decel: 10, turn: 14 };
const REACH = 1.9, SWING = 0.3;

export function create({ size = 1, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 1, 2);
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "tennis", size, level, seed, rnd: mulberry(seed), t: 0, ph: "serve", timer: 1.2, games: [0, 0], pts: [0, 0], tb: false, tbN: 0, srv: 0, srvIdx: [0, 0], fault: 0, ath: [], humans: [], ball: ball(0, 1, 0), rally: null, events: [], over: false, winner: -1, score: [0, 0] };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      S.ath.push(a);
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0 });
    }
  setUp(S);
  return S;
}
const facing = (side) => (side === 0 ? 1 : -1); // side 0 plays from -z toward +z
const halfW = (S) => (S.size > 1 ? COURT.double : COURT.single);
const serverOf = (S) => S.ath.find((a) => a.side === S.srv && a.slot === S.srvIdx[S.srv] % S.size);
const deuceCourt = (S) => (S.tb ? S.tbN : S.pts[0] + S.pts[1]) % 2 === 0;

function setUp(S) {
  // the server on the deuce court (their right) or the ad court, the receiver diagonally across, partners on the other halves
  const srv = serverOf(S), f = facing(S.srv), sx = (deuceCourt(S) ? -1 : 1) * f * 0.9, rcv = (S.pts[0] + S.pts[1] + S.tbN) % S.size;
  for (const a of S.ath) {
    const serving = a.side === S.srv;
    if (a === srv) (a.x = sx), (a.z = -f * (COURT.base + 0.3));
    else if (serving) (a.x = -Math.sign(sx) * 2.4), (a.z = -f * 3.2);
    else if (a.slot === rcv) (a.x = -Math.sign(sx) * 3.1), (a.z = f * (COURT.base + 1.6));
    else (a.x = Math.sign(sx) * 2.4), (a.z = f * 4.2);
    a.vx = a.vz = 0;
    a.ry = facing(a.side) > 0 ? 0 : Math.PI;
    a.swing = 0;
    a.anim = 0;
    a.tried = false;
  }
  S.ph = "serve";
  S.waitT = 0;
  S.rally = null;
}

// --- hitting ------------------------------------------------------------------------------------------------------
/** Where a ball launched at v from p comes down (drag and all, as ballStep flies it): { d (m along the way), net (its height over the net) }. */
function fly(p, v, ux, uz) {
  const b = { ...p, vx: v[0], vy: v[1], vz: v[2] }, dt = 1 / 60;
  let net = 9;
  for (let k = 0; k < 400; k++) {
    const z0 = b.z, y0 = b.y, vy0 = b.vy, sp = Math.hypot(b.vx, b.vy, b.vz), dk = Math.max(0, 1 - BALL.drag * sp * dt);
    b.vy -= G * dt;
    (b.vx *= dk), (b.vy *= dk), (b.vz *= dk);
    b.x += b.vx * dt;
    b.y += (vy0 * dk + b.vy) * 0.5 * dt;
    b.z += b.vz * dt;
    if (z0 * b.z <= 0 && z0 !== 0) net = y0 + (b.y - y0) * (z0 / (z0 - b.z));
    if (b.y <= BALL.r) return { d: (b.x - p.x) * ux + (b.z - p.z) * uz, net };
  }
  return { d: 99, net };
}
/** The launch from ball b that lands it at (tx, tz) at horizontal speed `vh`, over the net by `clear` m. */
function launchOf(b, tx, tz, vh, clear = 0.15) {
  const dx = tx - b.x, dz = tz - b.z, D = len(dx, dz) || 1, ux = dx / D, uz = dz / D;
  let v = [ux * vh, 0, uz * vh];
  for (let k = 0; k < 8; k++) {
    // the launch's lift that lands it D away (a longer flight goes further at these angles)
    let lo = -12, hi = 16;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (fly(b, [ux * vh, mid, uz * vh], ux, uz).d < D) lo = mid;
      else hi = mid;
    }
    v = [ux * vh, (lo + hi) / 2, uz * vh];
    if (Math.sign(b.z) === Math.sign(tz) || fly(b, v, ux, uz).net > COURT.net + BALL.r + clear) break;
    vh *= 0.9; // not over the net at that pace: slower, so it can go higher
  }
  return v;
}
function launch(S, tx, tz, vh, clear) {
  const [vx, vy, vz] = launchOf(S.ball, tx, tz, vh, clear);
  Object.assign(S.ball, { vx, vy, vz });
}
function hit(S, a, kind, timing, aimX) {
  const lv = a.lvl, f = facing(a.side), hw = halfW(S) - 0.5, noise = (k) => gauss(S.rnd) * lv.aim * k;
  let tz, vh, clear = 0.2;
  if (kind === "lob") (tz = f * (COURT.base - 1.8)), (vh = 11), (clear = 3);
  else if (kind === "slice") (tz = f * (2.6 + S.rnd() * 1.5)), (vh = 10), (clear = 0.12);
  else (tz = f * (COURT.base - 1.3 - S.rnd() * 2.2)), (vh = (a.human ? 28 : 22 + 10 * lv.smart) * (0.9 + 0.2 * S.rnd()));
  // timing: early pulls it across the body, late pushes it down the line
  let tx = clamp(aimX, -1, 1) * hw + timing * 2.6 * Math.sign(S.ball.x || 1);
  tx += noise(10);
  tz += noise(7);
  launch(S, tx, tz, vh, clear);
  struck(S, a, kind);
}
/** The ball's off their racket. `hand`: their own arm's (its page has heard it already). */
function struck(S, a, kind, hand) {
  a.anim = S.ball.x > a.x === facing(a.side) > 0 ? 2 : 3;
  a.act = 0.35;
  S.rally.last = a.side;
  S.rally.bounces = 0;
  S.rally.hits++;
  S.rally.at = S.t;
  S.events.push({ e: "hit", by: a.i, kind, ...(hand ? { hand } : {}) });
}
function serve(S, a, power, aimX) {
  const f = facing(a.side), lv = a.lvl;
  // the box diagonally across (x on the other side of the centre line from you): the stick toward its outside goes wide, away from it down the T
  const boxSide = -Math.sign(a.x || 1);
  const along = clamp(0.55 + aimX * boxSide * 0.4, 0.12, 0.92);
  let tx = boxSide * along * COURT.single, tz = f * (COURT.service - 0.9 - S.rnd() * 1.2);
  // (past full pace holding on adds no speed, so it costs no more either)
  const err = a.human ? 0.03 + Math.max(0, Math.min(power, 1.1) - 0.85) * 0.5 : lv.aim * (S.fault ? 0.6 : 1);
  tx += gauss(S.rnd) * err * 5;
  tz += gauss(S.rnd) * err * 4;
  Object.assign(S.ball, { x: a.x, y: 2.75, z: a.z + f * 0.3 });
  launch(S, tx, tz, (a.human ? 17 + 15 * clamp(power, 0, 1.1) : 17 + 9 * lv.smart) * (S.fault ? 0.82 : 1), 0.08);
  served(S, a, boxSide);
}
function served(S, a, boxSide, hand) {
  a.anim = 8;
  a.act = 0.5;
  S.ph = "rally";
  S.rally = { serve: true, last: a.side, bounces: 0, hits: 0, at: S.t, box: { x: boxSide, zMax: COURT.service } };
  S.events.push({ e: "serve", by: a.i, second: Boolean(S.fault), ...(hand ? { hand } : {}) });
}

// --- by hand ------------------------------------------------------------------------------------------------------
/** What a ball gives back off the strings, and the fastest it leaves them (m/s). */
export const STRINGS = 0.45, FASTEST = 42;
/**
 * A ball off a racket swung by hand at `v`, from ball b, by `side` (hw: half the court's width). It goes where the swing
 * sent it, as hard: only its lift is helped, so a swing that was nearly right is in (nobody feels a ball's weight in a
 * headset). One hit well long, well wide, down into the net or the wrong way does just that.
 */
export function offRacket(b, v, side, hw) {
  const f = facing(side), flat = Math.hypot(v[0], v[2]);
  if (v[2] * f < 0.35 * flat || flat < 1) return v; // (across the court or back)
  const ux = v[0] / flat, uz = v[2] / flat, up = Math.atan2(v[1], flat), vh = clamp(flat * 1.15, up > 0.7 ? 7 : 10, 34);
  const net = Math.max(0, -b.z * f) / (uz * f), far = net + (COURT.base - 0.7) / (uz * f), D0 = fly(b, v, ux, uz).d;
  if (D0 < net && up < -0.32) return v;
  let D = D0 < net + 2 ? net + 2 + 2 * clamp((D0 / (net + 2)), 0, 1) : D0;
  if (D > far) D = D - far < 10 ? far - Math.min(1.5, (D - far) * 0.2) : far + (D - far - 10) * 0.5 + 0.8;
  let tx = b.x + ux * D;
  if (Math.abs(tx) > hw && Math.abs(tx) < hw + 1.5) tx = Math.sign(tx) * (hw - 0.25);
  return launchOf(b, tx, b.z + uz * D, vh, 0.12);
}
/** A serve off the racket, struck at `v` from b by a server at x: helped two thirds of the way to the middle of its box. */
export function offServe(b, v, side, x) {
  const f = facing(side), flat = Math.hypot(v[0], v[2]);
  if (v[2] * f < 0.5 * flat || flat < 3) return v;
  const box = -Math.sign(x || 1), D = fly(b, v, v[0] / flat, v[2] / flat).d, mx = box * COURT.single * 0.52, mz = f * (COURT.service - 1.5);
  const pull = (n, to, room) => to + clamp((n - to) * 0.34, -room, room);
  return launchOf(b, pull(b.x + (v[0] / flat) * D, mx, 3.4), pull(b.z + (v[2] / flat) * D, mz, 3.2), clamp(flat * 1.3, 15, 36), 0.08);
}
/** A move of somebody's own arm: the serve they struck, or the ball they met. */
function byHand(S, a, m) {
  if (m.s === "serve") {
    if (S.ph !== "serve" || serverOf(S) !== a || Math.hypot(m.b[0] - a.x, m.b[2] - a.z) > 3) return;
    sent(S.ball, m, FASTEST);
    return served(S, a, -Math.sign(a.x || 1), true);
  }
  if (m.s !== "hit" || S.ph !== "rally" || S.rally.last === a.side || (S.rally.serve && !S.rally.bounces) || S.ball.z * facing(a.side) > 0.6 || !near(a, S.ball, m.b)) return;
  sent(S.ball, m, FASTEST);
  struck(S, a, m.v[1] > 0.9 * Math.hypot(m.v[0], m.v[2]) ? "lob" : "drive", true);
}

// --- the point ----------------------------------------------------------------------------------------------------
function pointTo(S, w, why) {
  S.events.push({ e: "point", side: w, why });
  S.fault = 0;
  const l = 1 - w;
  if (S.tb) {
    S.pts[w]++;
    S.tbN++;
    if (S.pts[w] >= 5) return gameTo(S, w);
    if (S.tbN % 2 === 1) S.srv = 1 - S.srv; // in a tiebreak the serve changes after the first point, then every two
  } else {
    S.pts[w]++;
    if (S.pts[w] >= 4 && (S.pts[w] - S.pts[l] >= 2 || S.pts[l] === 3)) return gameTo(S, w); // no-ad: at 40–40 the next point wins
  }
  S.ph = "point";
  S.timer = 1.6;
}
function gameTo(S, w) {
  S.games[w]++;
  S.pts = [0, 0];
  S.events.push({ e: "game", side: w, games: [...S.games] });
  if (S.games[w] >= 4 || S.tb) return finish(S, w);
  S.srvIdx[S.srv]++;
  S.srv = 1 - S.srv;
  if (S.games[0] === 3 && S.games[1] === 3) (S.tb = true), (S.tbN = 0), S.events.push({ e: "tiebreak" });
  S.ph = "point";
  S.timer = 2.4;
}
function finish(S, w) {
  S.over = true;
  S.ph = "over";
  S.winner = w;
  S.score = [...S.games];
  S.events.push({ e: "over", winner: w });
}
const inCourt = (S, x, z, side) => Math.abs(x) <= halfW(S) + BALL.r && z * facing(side) < 0 && Math.abs(z) <= COURT.base + BALL.r; // `side`'s own half

function ballRules(S, was) {
  const b = S.ball, r = S.rally;
  // the net
  const yc = was.z * b.z <= 0 && was.z !== 0 ? was.y + (b.y - was.y) * (was.z / (was.z - b.z)) : 9;
  if (yc < COURT.net - 0.04 && Math.abs(b.x) < COURT.double + 0.9) {
    // into the net: it drops back on the hitter's side
    b.z = -Math.sign(b.vz) * 0.05;
    b.vz *= -0.15;
    b.vx *= 0.3;
    S.events.push({ e: "net" });
  } else if (yc < COURT.net + BALL.r && Math.abs(b.x) < COURT.double + 0.9) {
    // off the tape: over, slowed and popped up (a serve that lands in the box after it is a let)
    b.vz *= 0.5;
    b.vx *= 0.6;
    b.vy = Math.max(b.vy, 0) + 0.9;
    r.tape = true;
    S.events.push({ e: "tape" });
  }
  if (!(was.vy < 0 && b.vy >= 0 && b.y <= BALL.r + 0.01)) return; // it came down this tick
  // a bounce: where?
  const side = b.z > 0 ? 1 : 0; // the half it bounced in
  if (r.bounces === 0) {
    if (side === r.last) {
      // it didn't cross the net
      if (r.serve) return serveFault(S, "net");
      return pointTo(S, 1 - r.last, "net");
    }
    if (r.serve) {
      const ok = Math.abs(b.z) <= COURT.service + BALL.r && Math.sign(b.x) === r.box.x && Math.abs(b.x) <= COURT.single + BALL.r;
      r.serve = false;
      if (!ok) return serveFault(S, "fault");
      if (r.tape) {
        // a let: the serve again, as if it never happened
        S.events.push({ e: "let" });
        S.again = S.fault === 1;
        S.ph = "point";
        S.timer = 0.9;
        return;
      }
    } else if (!inCourt(S, b.x, b.z, 1 - r.last)) return pointTo(S, 1 - r.last, "out");
    r.bounces = 1;
    S.events.push({ e: "bounce" });
  } else return pointTo(S, r.last, "twice"); // a second bounce: the hitter wins it
}
function serveFault(S, why) {
  S.events.push({ e: "fault", why, double: S.fault === 1 });
  if (S.fault === 1) return pointTo(S, 1 - S.srv, "double");
  S.fault = 1;
  S.ph = "point";
  S.timer = 1.1;
  S.again = true;
}

// --- people -------------------------------------------------------------------------------------------------------
function predictHit(S, a) {
  // where the coming ball will be good to hit on this side: after its bounce, coming down through hip height (the net
  // man: a volley before it bounces)
  const b = S.ball, p = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz }, f = facing(a.side), dt = 0.04;
  let bounced = S.rally?.bounces > 0;
  for (let t = 0; t < 3; t += dt) {
    p.vy -= G * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    if (p.y < BALL.r) {
      if (bounced) break;
      (p.y = BALL.r), (p.vy = -p.vy * BALL.rest), (bounced = true);
    }
    const mine = p.z * f < 0;
    if (mine && bounced && p.y > 0.4 && p.y < 1.7 && p.vy < 0.6) return { x: p.x, z: p.z, t };
    if (mine && !bounced && a.net && Math.abs(p.z) < 5 && p.y > 0.6 && p.y < 2.2) return { x: p.x, z: p.z, t };
  }
  return { x: p.x, z: clamp(p.z, -COURT.base - 3, COURT.base + 3), t: 3 };
}
function inReach(S, a) {
  const b = S.ball, f = facing(a.side);
  if (!S.rally || S.rally.last === a.side || S.ph !== "rally" || b.z * f > 0.3) return false;
  if (S.rally.serve && S.rally.bounces === 0) return false; // a serve must bounce first
  return len(b.x - a.x, b.z - a.z) < REACH && b.y > 0.1 && b.y < 2.9;
}
function humanStep(S, h, raw, dt) {
  const a = S.ath[h.ath], inp = readInput(h, raw, dt);
  a.wish = [inp.x, inp.z];
  a.run = inp.run;
  if (raw?.m) byHand(S, a, raw.m);
  if (S.ph === "serve" && serverOf(S) === a) {
    a.wish = [inp.x * 0.3, 0];
    S.waitT += dt;
    if (inp.up & A || S.waitT > (raw?.hv ? 25 : 9)) serve(S, a, inp.up & A ? inp.held[A] / 0.8 : 0.6, inp.x); // (nobody waits forever)
    return;
  }
  if (S.ph !== "rally") return;
  // the help: standing still, drift to the ball's spot
  if (raw?.hv) return len(inp.x, inp.z) < 0.1 && S.rally.last !== a.side && S.t - S.rally.at > 0.15 ? besideIt(S, a, raw.hv === 2 ? -1 : 1) : undefined;
  if (len(inp.x, inp.z) < 0.1 && S.rally.last !== a.side && S.t - S.rally.at > 0.15 && closest(S, a)) {
    const p = predictHit(S, a);
    a.wish = seek(a, p.x - facing(a.side) * 0.0 + 0.6, p.z - facing(a.side) * 0.4, 1.5).map((v) => v * 0.8);
    a.run = len(p.x - a.x, p.z - a.z) > 3;
  }
  if (inp.down & (A | B | C)) (a.swing = SWING), (a.kind = inp.down & B ? "lob" : inp.down & C ? "slice" : "drive"), (a.aim = inp.x);
  if (a.swing > 0 && inReach(S, a)) {
    const timing = clamp((SWING - a.swing - 0.12) / 0.14, -1, 1); // early: negative
    hit(S, a, a.kind, -timing, a.aim);
    a.swing = 0;
  }
}
/** By hand: to where the ball comes past at your racket's reach, on your forehand unless your backhand is much nearer. */
function besideIt(S, a, hand) {
  const p = predictHit(S, a), far = (o) => len(o.x - p.x, o.z - p.z);
  if (S.ath.some((o) => o.side === a.side && o !== a && closest(S, o) && far(o) < far(a) - 1.5)) return; // (your partner's ball)
  const right = -facing(a.side) * hand, fore = p.x - right * 0.72, back = p.x + right * 0.62;
  if (a.shot !== S.rally.at) (a.shot = S.rally.at), (a.fore = Math.abs(fore - a.x) < Math.abs(back - a.x) + 1.4);
  const x = a.fore ? fore : back, z = p.z - facing(a.side) * 0.42;
  a.wish = seek(a, x, z, 0.9);
  a.run = len(x - a.x, z - a.z) > 1.2;
}
const closest = (S, a) => S.ath.filter((o) => o.side === a.side).sort((p, q) => len(p.x - S.ball.x, p.z - S.ball.z) - len(q.x - S.ball.x, q.z - S.ball.z))[0] === a;
function npcStep(S, a, dt) {
  const lv = a.lvl, f = facing(a.side), b = S.ball;
  a.run = false;
  if (S.ph === "serve") {
    a.wish = [0, 0];
    if (serverOf(S) === a && S.timer <= 0) serve(S, a, 0.8, (S.rnd() - 0.5) * 2);
    return;
  }
  if (S.ph !== "rally") return (a.wish = [0, 0]);
  const coming = S.rally.last !== a.side;
  a.net = S.size > 1 && a.slot === 1;
  if (coming && S.t - S.rally.at > lv.react && closest(S, a)) {
    const p = predictHit(S, a);
    a.wish = seek(a, p.x + (b.x > a.x ? -0.5 : 0.5), p.z - f * 0.3, 1);
    a.run = true;
    if (inReach(S, a) && !a.tried) {
      a.tried = true;
      // miss now and then (by level), else away from the nearest opponent; lob one at the net
      if (S.rnd() > 0.78 + 0.2 * lv.smart) return S.events.push({ e: "whiff", by: a.i });
      const opp = S.ath.filter((o) => o.side !== a.side).sort((p2, q) => len(p2.x - a.x, p2.z - a.z) - len(q.x - a.x, q.z - a.z))[0];
      const atNet = opp && Math.abs(opp.z) < 4;
      const kind = atNet && S.rnd() < lv.smart ? "lob" : S.rnd() < 0.08 * lv.smart ? "slice" : "drive";
      const away = opp ? -Math.sign(opp.x || 1) : S.rnd() < 0.5 ? -1 : 1;
      hit(S, a, kind, 0, (S.rnd() < lv.smart ? away : (S.rnd() - 0.5) * 2) * (0.35 + 0.5 * S.rnd()));
    }
  } else {
    a.tried = false;
    // recover: the baseline's middle (the net man, the net)
    const home = a.net ? [(a.slot ? 1 : -1) * 1.8, -f * 3.2] : [S.size > 1 ? (a.slot ? 1 : -1) * 2.2 : clamp(b.x * 0.3, -2, 2), -f * (COURT.base + 0.6)];
    a.wish = seek(a, ...home, 2);
  }
}

// --- a step -------------------------------------------------------------------------------------------------------
export function step(S, inputs = {}, dt) {
  S.events = [];
  if (S.over) return S.events;
  S.t += dt;
  if (S.ph === "point") {
    S.timer -= dt;
    if (S.timer <= 0) {
      const again = S.again;
      S.again = false;
      setUp(S);
      if (again) S.fault = 1;
      S.timer = 1.0;
    }
  } else if (S.ph === "serve") S.timer -= dt;
  for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
  const taken = new Set(S.humans.map((h) => h.ath));
  for (const a of S.ath) {
    a.swing = Math.max(0, (a.swing ?? 0) - dt);
    if (a.act > 0) a.act -= dt;
    if (!taken.has(a.i)) npcStep(S, a, dt);
    if (S.ph === "point") a.wish = [0, 0];
    moveAthlete(a, a.wish?.[0] ?? 0, a.wish?.[1] ?? 0, a.run, dt, SPEC);
    if (S.ph === "serve" || len(a.vx, a.vz) < 0.3) a.ry += (Math.atan2(0, facing(a.side)) - a.ry) * Math.min(1, dt * 6);
    if (a.act <= 0) a.anim = len(a.vx, a.vz) > 0.6 ? 1 : 0;
    // your own half (and a little room round it)
    const f = facing(a.side);
    a.z = f > 0 ? clamp(a.z, -COURT.base - 6, -0.6) : clamp(a.z, 0.6, COURT.base + 6);
    a.x = clamp(a.x, -COURT.double - 4, COURT.double + 4);
  }
  if (S.ph === "serve") {
    const s = serverOf(S);
    Object.assign(S.ball, { x: s.x + 0.3, y: 1.0 + Math.abs(Math.sin(S.t * 3)) * 0.2, z: s.z + facing(s.side) * 0.2, vx: 0, vy: 0, vz: 0 });
  } else if (S.ph === "rally") {
    const b = S.ball, was = { ...b };
    ballStep(b, dt, BALL);
    ballRules(S, was);
    // gone well past everything without a second bounce called: whoever hit it last loses it if it never landed in
    if (S.ph === "rally" && (Math.abs(b.z) > COURT.base + 10 || Math.abs(b.x) > COURT.double + 9)) pointTo(S, S.rally.bounces ? S.rally.last : 1 - S.rally.last, "out");
  }
  return S.events;
}

export function snap(S) {
  const a = [];
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, 0);
  return { ph: S.ph, sc: S.games, pt: S.pts, ry: S.rally ? [S.rally.last, S.rally.serve && !S.rally.bounces ? 0 : 1] : null, tb: S.tb, srv: S.srv, f: S.fault, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])) };
}
export function result(S) {
  return { over: S.over, winner: S.winner, score: [...S.games], line: `${S.games[0]}–${S.games[1]}${S.tb || S.games.includes(4) && Math.min(...S.games) === 3 ? " (tiebreak)" : ""}` };
}
/** The set from here: each point's chance on serve from the pre-match chance, games no-ad, a tiebreak to 5. */
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, 0];
  const p0 = clamp(0.6 + (pre - 0.5) * 0.3, 0.3, 0.9), p1 = clamp(0.6 + (0.5 - pre) * 0.3, 0.3, 0.9);
  const game = gameNoAd;
  const tbPoint = (p0 + (1 - p1)) / 2;
  const tb = (a, b) => raceP(a, b, 5, 1, tbPoint);
  const memo = new Map();
  const set = (g0, g1, srv) => {
    if (g0 >= 4) return 1;
    if (g1 >= 4) return 0;
    if (g0 === 3 && g1 === 3) return tb(0, 0);
    const k = g0 * 100 + g1 * 10 + srv;
    if (memo.has(k)) return memo.get(k);
    const w = srv === 0 ? game(0, 0, p0) : 1 - game(0, 0, p1);
    const v = w * set(g0 + 1, g1, 1 - srv) + (1 - w) * set(g0, g1 + 1, 1 - srv);
    memo.set(k, v);
    return v;
  };
  if (S.tb) return [shown(tb(S.pts[0], S.pts[1])), 0];
  const cur = S.srv === 0 ? gameNoAd(S.pts[0], S.pts[1], p0) : 1 - gameNoAd(S.pts[1], S.pts[0], p1);
  return [shown(cur * set(S.games[0] + 1, S.games[1], 1 - S.srv) + (1 - cur) * set(S.games[0], S.games[1] + 1, 1 - S.srv)), 0];
}
/** The server's chance to hold from points (a, b) with no-ad scoring (the 4th point at 3–3 decides). */
function gameNoAd(a, b, p) {
  if (a >= 4) return 1;
  if (b >= 4) return 0;
  return p * gameNoAd(a + 1, b, p) + (1 - p) * gameNoAd(a, b + 1, p);
}
