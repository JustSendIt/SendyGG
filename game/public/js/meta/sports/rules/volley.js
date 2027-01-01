// Send Volley (pure): volleyball on a real court (18 × 9 m, the net 2.43 m, attack lines 3 m off it), 6 a side as the professionals play it,
// one set to 15 won by 2 (rally scoring: every rally is a point). A serve from behind the end line; three touches a
// side at most (no one twice running), pass → set → spike; blocks at the net; a ball landing in is a point to the
// other side, one landing out is a point against whoever touched it last. The side that wins back the serve rotates.
//
// Humans: you play whoever is to touch the ball next (an only human on the side; with friends, each keeps their own).
// B passes or sets (to the setter, to a hitter), A jumps and spikes (or serves: hold for a jump serve), C jumps to
// block at the net; let it come to you and you bump it up by yourself, not as well. NPCs read the ball, dig by level,
// set the hitter the block isn't on, and spike away from the defence.
import { A, B, C, G, aimLaunch, athlete, ball, ballStep, clamp, gauss, len, levelOf, lobTo, moveAthlete, pointP, r2, raceP, readInput, roster, seek, shown } from "../core.js";
import { mulberry } from "./goalgame.js";
import { near, size as speedOf } from "./hand.js";

export const SPORT = {
  id: "volley", name: "Send Volley", emoji: "🏐", sizes: [6, 6], real: 6, minutes: 10, draws: false,
  blurb: "Six a side, one set to 15 (win by 2), rally scoring, three touches",
  help: { A: "Spike (jump) · Serve (hold for a jump serve)", B: "Pass · Set", C: "Block", RUN: "Run" },
};
export const COURT = { L: 18, W: 9, net: 2.43, attack: 3, half: 9 };
export const BALL = { r: 0.105, g: G, drag: 0.025, rest: 0.6, grip: 0.6, roll: 2, stick: 1.5 }; // drag: 0.5 ρ Cd A / m for a 0.27 kg ball (it floats)
const SPEC = { walk: 3.8, run: 6.6, accel: 10, decel: 12, turn: 14 };
const TO = 15, REACH = 1.25, JUMP = 3.9;
// rotation spots 1–6 as (across, deep) in a side's own frame: across +1 its left, deep from the net
const ROT = [[-3, 6.8], [-3, 1.8], [0, 1.8], [3, 1.8], [3, 6.8], [0, 6.8]];

export function create({ size = 6, level = "pro", sides = [[], []], seed = 1 } = {}) {
  size = clamp(size | 0, 1, 6);
  const lvl = levelOf(level), places = roster(sides, size, level);
  const S = { sport: "volley", size, level, seed, rnd: mulberry(seed), t: 0, ph: "serve", timer: 1.6, score: [0, 0], srv: 0, rot: [0, 0], touches: 0, touchSide: -1, lastBy: -1, ath: [], humans: [], ball: ball(0, 1, 0), plan: null, events: [], over: false, winner: -1 };
  for (let s = 0; s < 2; s++)
    for (let i = 0; i < size; i++) {
      const a = athlete(S.ath.length, s, places[s][i], lvl, 0, 0);
      a.slot = i;
      S.ath.push(a);
      if (a.human) S.humans.push({ key: a.key, side: s, ath: a.i, pk: 0, own: false });
    }
  for (const h of S.humans) h.own = h.mates = S.humans.filter((x) => x.side === h.side).length > 1;
  setUp(S);
  return S;
}
const facing = (side) => (side === 0 ? 1 : -1); // side 0 plays from -z toward +z
/** A side's player's rotation spot (its index into ROT, turned by the side's rotations), in the field frame. */
function spotOf(S, a) {
  const n = S.size, k = n >= 6 ? (a.slot + S.rot[a.side]) % 6 : -1, f = facing(a.side);
  if (k >= 0) return [ROT[k][0] * f, -f * ROT[k][1]]; // a side's left is +x facing +z
  // fewer than six: a row across the middle of the half, the server's place turning through them
  const across = n === 1 ? 0 : ((((a.slot + S.rot[a.side]) % n) + 0.5) / n - 0.5) * 7;
  return [across, -f * (n <= 3 ? 4.5 : ((a.slot + S.rot[a.side]) % n) % 2 ? 2.2 : 6.2)];
}
const serverOf = (S) => S.ath.filter((a) => a.side === S.srv).find((a) => (S.size >= 6 ? (a.slot + S.rot[a.side]) % 6 === 0 : (a.slot + S.rot[a.side]) % S.size === 0));
function setUp(S) {
  for (const a of S.ath) {
    [a.x, a.z] = spotOf(S, a);
    (a.vx = a.vz = 0), (a.y = a.vy = 0), (a.anim = 0), (a.act = 0);
    a.ry = facing(a.side) > 0 ? 0 : Math.PI;
  }
  const s = serverOf(S);
  s.x = clamp(s.x, -3.5, 3.5);
  s.z = -facing(s.side) * (COURT.half + 1.2);
  Object.assign(S.ball, { x: s.x, y: 1.1, z: s.z + facing(s.side) * 0.3, vx: 0, vy: 0, vz: 0 });
  S.ph = "serve";
  S.touches = 0;
  S.touchSide = S.srv;
  S.lastBy = -1;
  S.plan = null;
  S.waitT = 0;
}

// --- touches ------------------------------------------------------------------------------------------------------
/** From b to there in T s, through the air as it really slows. Over the net: slower (a higher arc) until it clears the tape. */
function arc(b, tx, ty, tz, T, over = true) {
  if (b.z * tz < 0 && over)
    for (let k = 0; k < 30; k++) {
      const [, vy0, vz0] = lobTo(b.x, b.y, b.z, tx, ty, tz, T, G), tn = -b.z / vz0;
      if (b.y + vy0 * tn - 0.5 * G * tn * tn > COURT.net + 0.3) break;
      T += 0.05;
    }
  return aimLaunch(b, tx, ty, tz, T, BALL);
}
const send = (S, a, tx, ty, tz, T, kind) => gone(S, a, arc(S.ball, tx, ty, tz, T, kind !== "shank"), kind);
/** Touched: it leaves `a` at v. */
function gone(S, a, [vx, vy, vz], kind, hand = false) {
  Object.assign(S.ball, { vx, vy, vz });
  if (S.touchSide !== a.side) (S.touchSide = a.side), (S.touches = 0);
  S.touches++;
  S.lastBy = a.i;
  a.act = 0.4;
  a.anim = kind === "spike" || kind === "jumpserve" ? 7 : kind === "set" ? 9 : 2;
  S.plan = null;
  S.events.push({ e: kind, by: a.i, n: S.touches, ...(hand ? { hand } : {}) });
}
function serve(S, a, power, aimX) {
  const f = facing(a.side), lv = a.lvl, jump = power > 0.75;
  const tx = clamp(aimX, -1, 1) * 3.6 + gauss(S.rnd) * lv.aim * 3, tz = f * (3 + S.rnd() * 4.5) + gauss(S.rnd) * lv.aim * 3;
  S.ball.y = jump ? 3.1 : 2.2;
  send(S, a, tx, BALL.r, tz, jump ? 0.85 + S.rnd() * 0.1 : 1.35, jump ? "jumpserve" : "serve");
  served(S, a);
}
function served(S, a) {
  S.ph = "rally";
  S.touchSide = a.side;
  S.touches = 0; // a serve isn't one of the three
  S.served = true;
}
/** The best touch for the side's count: a pass to the setter, a set to a hitter, or over (a spike if high, else a free ball). */
function play(S, a, want, aimX = null, quality = 1) {
  const f = facing(a.side), b = S.ball, lv = a.lvl, n = S.size === 1 ? 2 : S.touchSide === a.side ? S.touches : 0, err = lv.aim * (2 - quality); // alone, every touch goes over
  const high = b.y > 2.5 && Math.abs(b.z) < COURT.attack + 0.5 && a.y > 0.3;
  if (want === "spike" || (n >= 2 && want !== "set") || (want === "auto" && n >= 2)) {
    // over the net: hard and down if up high near it, else a lob into the open court
    const defenders = S.ath.filter((o) => o.side !== a.side);
    const ax = aimX ?? (S.rnd() < lv.smart ? openX(defenders) : (S.rnd() - 0.5) * 7);
    const wild = high ? 2.5 : 3.6;
    const tx = clamp(ax, -4.2, 4.2) + gauss(S.rnd) * err * wild, tz = f * (high ? 3 + S.rnd() * 4.5 : 4 + S.rnd() * 3.5) + gauss(S.rnd) * err * wild;
    return send(S, a, tx, BALL.r, tz, high ? 0.45 + 0.1 * S.rnd() : 1.2, high ? "spike" : "over");
  }
  if (n === 1 || want === "set") {
    // the set: to the front-row hitter on the side away from the other side's blockers
    const hit = hitterFor(S, a);
    return send(S, a, hit.x + gauss(S.rnd) * err, 2.3, hit.z + gauss(S.rnd) * err * 0.6, 1.15, "set");
  }
  // the pass (dig): up to the setter's spot, near the net a little right of the middle
  return send(S, a, -f * 0.8 + gauss(S.rnd) * err * 1.6, 2.6, -f * 1.6 + gauss(S.rnd) * err * 1.2, 1.25, "pass");
}
function openX(defenders) {
  // the widest gap across the court among the defenders
  const xs = [-4.4, ...defenders.map((d) => clamp(d.x, -4.4, 4.4)).sort((p, q) => p - q), 4.4];
  let best = 0, gap = -1;
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > gap) (gap = xs[i] - xs[i - 1]), (best = (xs[i] + xs[i - 1]) / 2);
  return best;
}
function hitterFor(S, a) {
  const f = facing(a.side), blockers = S.ath.filter((o) => o.side !== a.side && Math.abs(o.z) < 3);
  const left = blockers.filter((o) => o.x > 0).length, right = blockers.length - left;
  const x = (left > right ? -1 : left < right ? 1 : S.rnd() < 0.5 ? -1 : 1) * 3;
  return { x, z: -f * 1.1 };
}

// --- by hand (VR: sports/hands.js) --------------------------------------------------------------------------------------
const across = (b, v, z) => clamp(b[0] + (v[0] / Math.max(1.5, Math.abs(v[2]))) * Math.abs(z - b[2]) * 0.6, -6.5, 6.5);
/**
 * The ball at `b` met by your hands going `v`, your side having touched it `n` times: the first is a pass up to the setter,
 * the second a set to the hitter on the side you push it to, the third (or any hard swing forward) goes over: spiked if it's
 * up high, as deep as the swing was flat; else lobbed as deep as it was pushed. { v, kind }.
 */
export function offHands(b, v, side, n, players) {
  const f = facing(side), at = { x: b[0], y: b[1], z: b[2] }, fwd = v[2] * f, high = b[1] > 2.25 && Math.abs(b[2]) < 5, hard = fwd > 3.2;
  if (n >= 2 || players === 1 || hard) {
    if (high && hard) {
      const down = Math.atan2(-v[1], fwd), z = f * clamp(8.4 - 6.4 * clamp(down / 0.95, -0.5, 1), 2, 11.6), x = across(b, v, z);
      return { v: arc(at, x, BALL.r, z, clamp(Math.hypot(x - b[0], z - b[2]) / (7 + fwd * 1.7), 0.4, 0.9)), kind: "spike" };
    }
    const z = f * clamp(2.6 + speedOf(v) * 0.95, 3, 10.6);
    return { v: arc(at, across(b, v, z), BALL.r, z, 1.2), kind: "over" };
  }
  if (n === 1) return { v: arc(at, (Math.abs(v[0]) > 0.5 ? Math.sign(v[0]) : b[0] > 0 ? -1 : 1) * 3, 2.5, -f * 1.2, 1.2), kind: "set" };
  return { v: arc(at, clamp(-f * 0.8 + v[0] * 0.5, -4, 4), 2.6, -f * clamp(1.7 - fwd * 0.4, 0.8, 5), 1.25 + clamp((v[1] - 1.5) * 0.08, 0, 0.3)), kind: "pass" };
}
/** A serve struck out of the air at `b` by a hand going `v`: the harder the flatter, the faster and the deeper (past 11 m/s it's long). */
export function offServe(b, v, side) {
  const f = facing(side), fwd = v[2] * f, z = f * clamp(1.6 + fwd * 0.72, 2.4, 11.5);
  if (fwd < 1.2) return null;
  return { v: arc({ x: b[0], y: b[1], z: b[2] }, across(b, v, z), BALL.r, z, clamp(1.65 - fwd * 0.075, 0.85, 1.5)), kind: b[1] > 2.6 && fwd > 7 ? "jumpserve" : "serve" };
}
function byHand(S, a, m) {
  const put = () => Object.assign(S.ball, { x: m.b[0], y: m.b[1], z: m.b[2] });
  if (m.s === "serve") {
    const out = S.ph === "serve" && serverOf(S) === a && Math.hypot(m.b[0] - a.x, m.b[2] - a.z) < 3 ? offServe(m.b, m.v, a.side) : null;
    if (out) put(), gone(S, a, out.v, out.kind, true), served(S, a);
    return;
  }
  if (m.s !== "touch" || S.ph !== "rally" || (a.i === S.lastBy && S.touchSide === a.side && S.touches > 0) || m.b[2] * facing(a.side) > 0.35 || (S.served && S.touchSide === a.side) || !near(a, S.ball, m.b, 1.9, 2.8)) return;
  const n = S.touchSide === a.side ? S.touches : 0, out = offHands(m.b, m.v, a.side, n, S.size);
  put(), gone(S, a, out.v, out.kind, true);
  a.press = null;
}
const handy = (S, a) => S.humans.some((h) => h.hv && h.ath === a.i);

// --- people -------------------------------------------------------------------------------------------------------
/** Who on `side` goes for the coming ball: nearest to where it'll be at reach, never the last toucher twice. */
function toucher(S, side) {
  const p = landingAt(S.ball, 1.6);
  if (!p || p.z * facing(side) > 0.2) return null;
  let best = null, bd = Infinity;
  for (const a of S.ath) {
    if (a.side !== side || (a.i === S.lastBy && S.touchSide === side)) continue;
    const d = len(a.x - p.x, a.z - p.z) * (handy(S, a) ? 0.5 : 1); // (who plays by hand gets more of them)
    if (d < bd) (bd = d), (best = a);
  }
  return best ? { a: best, p } : null;
}
function landingAt(b, y) {
  const q = -0.5 * G, disc = b.vy * b.vy - 4 * q * (b.y - y);
  if (disc < 0) return null;
  const t = (-b.vy - Math.sqrt(disc)) / (2 * q);
  return t >= 0 ? { x: b.x + b.vx * t, z: b.z + b.vz * t, t } : null;
}
const canTouch = (S, a) => S.ph === "rally" && !(a.i === S.lastBy && S.touchSide === a.side && S.touches > 0) && len(S.ball.x - a.x, S.ball.z - a.z) < REACH && S.ball.y < 2.5 + a.y && S.ball.y > 0.2 && S.ball.z * facing(a.side) < 0.3 && !(S.served && S.touchSide === a.side);
function humanStep(S, h, raw, dt) {
  h.hv = raw?.hv ?? 0;
  h.own = h.mates || h.hv > 0; // (by hand you're one player, never whoever is next to touch it)
  // an only human plays whoever touches next
  if (!h.own && S.ph === "rally") {
    const t = toucher(S, h.side);
    if (t) h.ath = t.a.i;
  }
  const a = S.ath[h.ath], inp = readInput(h, raw, dt);
  a.wish = [inp.x, inp.z];
  a.run = inp.run;
  if (raw?.m) byHand(S, a, raw.m);
  if (S.ph === "serve") {
    if (serverOf(S) !== a) return;
    a.wish = [inp.x * 0.4, 0];
    S.waitT += dt;
    if (inp.up & A || S.waitT > (h.hv ? 25 : 9)) serve(S, a, inp.up & A ? inp.held[A] / 0.9 : 0.4, inp.x);
    return;
  }
  if (S.ph !== "rally") return;
  if (inp.down & (A | C) && a.y <= 0.01) (a.vy = JUMP), (a.anim = inp.down & C ? 8 : 7), (a.act = 0.7), (a.press = inp.down & A ? "spike" : "block"), (a.aim = inp.x);
  if (inp.down & B) (a.press = "set"), (a.pressT = 0.4);
  a.pressT = Math.max(0, (a.pressT ?? 0) - dt);
  if (h.hv) return handStep(S, h, a, inp, Boolean(raw.c));
  if (canTouch(S, a)) {
    if (a.press === "spike" && a.y > 0.2) play(S, a, "spike", a.aim * 4, 1);
    else if (a.press === "set" && a.pressT > 0) play(S, a, "auto", inp.x !== 0 ? inp.x * 4 : null, 1);
    else if (S.ball.y < 1.2) play(S, a, "auto", null, 0.5); // let it come: a bump by itself
    a.press = null;
  }
  // stand under it if you're the one: a gentle drift while you don't steer
  if (len(inp.x, inp.z) < 0.1 && !h.own) {
    const t = toucher(S, a.side);
    if (t && t.a === a) a.wish = seek(a, t.p.x, t.p.z, 1.2);
  }
}
/** By hand: your feet take you behind the ball (or back to your spot) while you don't steer, and off the floor for a set with your arm up. */
function handStep(S, h, a, inp, up) {
  const t = toucher(S, a.side), f = facing(a.side), b = S.ball, n = S.touchSide === a.side ? S.touches : 0;
  if (t?.a !== a) return void (len(inp.x, inp.z) < 0.1 && (a.wish = seek(a, ...spotOf(S, a), 1.2)));
  const third = n >= 2 && Math.abs(t.p.z) < COURT.attack + 0.8, p = (third && landingAt(b, 2.5)) || t.p;
  if (up && third && a.y <= 0.01 && b.vy < 0 && b.y < 3.9 && b.y > 2.5 && len(b.x - a.x, b.z - a.z) < 2) (a.vy = JUMP), (a.anim = 7), (a.act = 0.7);
  if (len(inp.x, inp.z) > 0.1) return;
  a.wish = seek(a, p.x - f * 0.12 * (h.hv === 2 ? -1 : 1), p.z - f * (third ? 0.55 : 0.4), 0.8);
  a.run = len(p.x - a.x, p.z - a.z) > 1.2;
}
function npcStep(S, a, dt) {
  const lv = a.lvl, b = S.ball;
  a.run = false;
  if (S.ph === "serve") {
    a.wish = [0, 0];
    if (serverOf(S) === a && S.timer <= 0) serve(S, a, S.rnd() < lv.smart * 0.6 ? 0.9 : 0.5, (S.rnd() - 0.5) * 2);
    return;
  }
  if (S.ph !== "rally") return (a.wish = [0, 0]);
  const t = toucher(S, a.side);
  if (t && t.a === a && S.t - (S.lastT ?? 0) > lv.react * 0.6) {
    a.wish = seek(a, t.p.x, t.p.z, 0.8);
    a.run = len(t.p.x - a.x, t.p.z - a.z) > 1.5;
    const n = S.touchSide === a.side ? S.touches : 0;
    // the hitter jumps to meet a set near the net
    if (n >= 2 && Math.abs(a.z) < 3.5 && a.y <= 0.01 && b.vy < 0 && b.y < 4.2 && b.y > 2.4 && len(b.x - a.x, b.z - a.z) < 2.2) (a.vy = JUMP), (a.anim = 7), (a.act = 0.7);
    if (canTouch(S, a)) {
      const fast = len(b.vx, b.vz) > 12;
      if (S.rnd() > 0.93 + 0.065 * lv.smart) return send(S, a, b.x + (S.rnd() - 0.5) * 9, BALL.r, b.z + (S.rnd() - 0.5) * 7, 0.8, "shank"); // an easy one fluffed
      // a hard one is dug by level, or it skids off
      if (fast && S.rnd() > 0.55 + 0.35 * lv.smart) {
        send(S, a, b.x + (S.rnd() - 0.5) * 8, BALL.r, b.z + (S.rnd() - 0.5) * 6, 0.9, "shank");
        return;
      }
      play(S, a, n >= 2 ? "spike" : "auto", null, fast ? 0.6 : 1);
    }
    return;
  }
  // blockers: a front-row player under the other side's hitter jumps as the spike comes
  const f = facing(a.side), hitterSide = S.touchSide !== a.side && S.touches >= 1;
  if (hitterSide && Math.abs(a.z) < 2.2) {
    const hitter = S.ath[S.lastBy] ?? null, hx = b.vy < 0 && Math.abs(b.z) < 3 ? b.x : hitter?.x ?? 0;
    a.wish = seek(a, clamp(hx, -4, 4), -f * 0.6, 0.5);
    if (b.y > 2.6 && Math.abs(b.z) < 1.6 && len(b.x - a.x, 0) < 1.2 && a.y <= 0.01 && S.rnd() < lv.smart) (a.vy = JUMP), (a.anim = 8), (a.act = 0.7), (a.press = "block");
    return;
  }
  a.wish = seek(a, ...spotOf(S, a), 1);
}

// --- a step -------------------------------------------------------------------------------------------------------
export function step(S, inputs = {}, dt) {
  S.events = [];
  if (S.over) return S.events;
  S.t += dt;
  if (S.ph === "point") {
    S.timer -= dt;
    if (S.timer <= 0) setUp(S), (S.timer = 1.1);
  } else if (S.ph === "serve") S.timer -= dt;
  for (const h of S.humans) humanStep(S, h, inputs[h.key], dt);
  const taken = new Set(S.humans.map((h) => h.ath));
  for (const a of S.ath) {
    if (a.act > 0) a.act -= dt;
    if (!taken.has(a.i)) npcStep(S, a, dt);
    if (S.ph === "point") a.wish = [0, 0];
    moveAthlete(a, a.wish?.[0] ?? 0, a.wish?.[1] ?? 0, a.run, dt, SPEC);
    if (a.y > 0 || a.vy > 0) {
      a.vy -= G * dt;
      a.y = Math.max(0, a.y + a.vy * dt);
      if (a.y === 0) (a.vy = 0), (a.press = a.press === "set" ? "set" : null);
    }
    if (len(a.vx, a.vz) < 0.3) a.ry += (Math.atan2(0, facing(a.side)) - a.ry) * Math.min(1, dt * 6);
    if (a.act <= 0) a.anim = a.y > 0.05 ? 7 : len(a.vx, a.vz) > 0.6 ? 1 : 0;
    const f = facing(a.side);
    a.z = f > 0 ? clamp(a.z, -COURT.half - 4, -0.35) : clamp(a.z, 0.35, COURT.half + 4);
    a.x = clamp(a.x, -COURT.W / 2 - 3, COURT.W / 2 + 3);
  }
  if (S.ph === "serve") {
    const s = serverOf(S);
    Object.assign(S.ball, { x: s.x + 0.25, y: 1.1, z: s.z + facing(s.side) * 0.3, vx: 0, vy: 0, vz: 0 });
  } else if (S.ph === "rally") rally(S, dt);
  return S.events;
}
function rally(S, dt) {
  const b = S.ball, was = { ...b };
  ballStep(b, dt, BALL);
  // the net (and a block on it)
  if (was.z * b.z <= 0 && was.z !== 0) {
    S.lastT = S.t;
    S.served = false;
    // outside the antennae (or round the posts) is out, on whoever sent it
    const xc = was.x + (b.x - was.x) * (was.z / (was.z - b.z));
    if (Math.abs(xc) > COURT.W / 2 + BALL.r) return pointTo(S, 1 - (S.lastBy >= 0 ? S.ath[S.lastBy].side : S.srv), "antenna");
    const blocker = S.ath.find((a) => a.side !== S.touchSide && a.press === "block" && a.y > 0.3 && Math.abs(a.z) < 1.2 && Math.abs(a.x - b.x) < 1.1 && b.y < COURT.net + 1.0 + a.y * 0.4);
    if (blocker && S.rnd() < (blocker.human ? 0.45 : 0.25 + 0.3 * blocker.lvl.smart)) {
      b.z = was.z;
      b.vz = -b.vz * 0.45;
      b.vy = -Math.abs(b.vy) * 0.3 - 1;
      blocker.press = null;
      S.events.push({ e: "block", by: blocker.i });
      // a block doesn't count as a touch; the attackers may play it again
      S.lastBy = blocker.i;
      S.touchSide = blocker.side;
      S.touches = 0;
    } else if (was.y + (b.y - was.y) * (was.z / (was.z - b.z)) < COURT.net + BALL.r) {
      b.z = was.z;
      b.vz *= -0.2;
      b.vx *= 0.4;
      S.events.push({ e: "net" });
    } else S.touches = 0;
  }
  // down: a point
  if (b.y <= BALL.r + 0.01 && was.y > BALL.r + 0.01) {
    const inCourt = Math.abs(b.x) <= COURT.W / 2 + BALL.r && Math.abs(b.z) <= COURT.half + BALL.r;
    const half = b.z < 0 ? 0 : 1, lastSide = S.lastBy >= 0 ? S.ath[S.lastBy].side : S.srv;
    pointTo(S, inCourt ? 1 - half : 1 - lastSide, inCourt ? "in" : "out");
    return;
  }
  if (S.touchSide >= 0 && S.touches > 3) pointTo(S, 1 - S.touchSide, "four");
}
function pointTo(S, w, why) {
  S.score[w]++;
  S.events.push({ e: "point", side: w, why });
  if (w !== S.srv) (S.rot[w] = (S.rot[w] + 1) % Math.max(1, S.size)), (S.srv = w); // a side-out: they rotate and serve
  if (S.score[w] >= TO && S.score[w] - S.score[1 - w] >= 2) {
    S.over = true;
    S.ph = "over";
    S.winner = w;
    S.events.push({ e: "over", winner: w });
    return;
  }
  S.ph = "point";
  S.timer = 1.8;
}

export function snap(S) {
  const a = [];
  for (const p of S.ath) a.push(r2(p.x), r2(p.z), r2(p.ry), p.anim | 0, r2(p.y));
  return { ph: S.ph, sc: S.score, srv: S.srv, n: S.touches, ts: S.touchSide, lb: S.lastBy, a, b: [r2(S.ball.x), r2(S.ball.y), r2(S.ball.z)], h: Object.fromEntries(S.humans.map((h) => [h.key, h.ath])) };
}
export function result(S) {
  return { over: S.over, winner: S.winner, score: [...S.score], line: `${S.score[0]}–${S.score[1]}` };
}
export function liveP(S, pre) {
  if (S.over) return [S.winner === 0 ? 1 : 0, 0];
  return [shown(raceP(S.score[0], S.score[1], TO, 2, pointP(pre, TO))), 0];
}
