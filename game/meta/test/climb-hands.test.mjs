// Send Climbing by hand, in VR (public/js/engine/handholds.js): a pair of made-up arms climbs its walls. A hold stays in the
// hand that has it, a hard pull carries further, letting go is a fall the rope ends, and by hand every wall can be climbed.
import test from "node:test";
import assert from "node:assert/strict";
import { HAND, createHandholds, holdBy } from "../../public/js/engine/handholds.js";
import { FLOW } from "../../public/js/engine/climbflow.js";
import { WALL_IDS, wallOf } from "../../public/js/climbing/walls.js";
import { FOOTING, createClimber, createHazards, soonest } from "../../public/js/climbing/climber.js";
import { wayUp } from "../../public/js/climbing/npc.js";
import { createMotion } from "../../public/js/vr/motion.js";
import * as THREE from "three";
import { CLIMBING, createClimbing } from "../climbing.mjs";
import { clockAt, fakeSocket, store } from "./helpers.mjs";

const DT = 1 / 72, TALL = 1.6, REACH = 0.68, OUT = 0.16; // (OUT: m a hold stands out of the wall, about: what a palm lands on)
const CALM = { falls: () => [], jets: () => [], wind: () => ({ k: 0, warn: 0, left: 9 }), hits: () => null };

/** Somebody in a headset at the foot of a wall: their arms are moved in the room, and the wall sees them where the room is. */
function person(id = "arena", { hazards = CALM, slot = 0, tall = TALL } = {}) {
  const wall = wallOf(id), c = createClimber(wall, hazards, { slot }), H = createHandholds(), f = c.f;
  H.put(f, wall);
  // (in the room, from its middle: across, up from the floor, out from the rock)
  const arm = () => ({ p: { x: 0, y: 1.1, z: -0.3 }, was: { x: 0, y: 1.1, z: -0.3 }, squeeze: false, on: true });
  const P = { wall, c, f, H, L: arm(), R: arm(), head: { x: 0, y: tall, z: 0 }, T: 1, evs: [], lowest: 9, wasn: null };
  (P.L.p.x = P.L.was.x = -0.25), (P.R.p.x = P.R.was.x = 0.25);
  const seen = (h) => ({ on: h.on, squeeze: h.squeeze, ui: false, a: H.at.a + h.p.x, y: H.at.y + h.p.y, w: H.at.w + h.p.z, da: h.p.x - h.was.x, dy: h.p.y - h.was.y, dw: h.p.z - h.was.z });
  P.eyes = () => ({ a: H.at.a + P.head.x, y: H.at.y + P.head.y, w: H.at.w + P.head.z });
  P.at = (h) => ({ a: H.at.a + h.p.x, y: H.at.y + h.p.y, w: H.at.w + h.p.z });
  /** One picture, as the page has it: the race's own step, then your hands. */
  P.tick = (input = {}, dt = DT) => {
    const ev = c.step(dt, (P.T += dt), { x: 0, y: 0, leap: false, hands: H, ...input });
    const by = { ...H.step(dt, [seen(P.R), seen(P.L)], P.eyes(), f, wall, { can: P.T >= 0, wind: c.wind }) };
    for (const h of [P.L, P.R]) Object.assign(h.was, h.p);
    const e = P.eyes();
    if (f.phase !== "mantle" && f.phase !== "top") P.lowest = Math.min(P.lowest, e.w - wall.out(e.a, Math.min(wall.H, e.y)));
    P.evs.push(...ev);
    return { ev, by };
  };
  /** An arm goes to a place in the room, at v m/s; true once it's there. */
  P.move = (h, x, y, z, v = 2.5) => {
    const dx = x - h.p.x, dy = y - h.p.y, dz = z - h.p.z, d = Math.hypot(dx, dy, dz), k = d ? Math.min(1, (v * DT) / d) : 0;
    (h.p.x += dx * k), (h.p.y += dy * k), (h.p.z += dz * k);
    return k >= 1 || d < 1e-6;
  };
  /** …to a hold of the wall's. */
  P.toHold = (h, p, v = 2.5) => P.move(h, p.a - H.at.a, p.y - H.at.y, p.w + OUT - H.at.w, v);
  /** s of climbing left from hanging at (a, y), by the wall's own quickest way (npc.js). */
  const W = wayUp(wall);
  P.left = (a, y) => {
    if (y > wall.H - 1.3) return (wall.H - y) * 0.4;
    let t = Infinity;
    for (const d of [0, 0.3, -0.3]) for (const e of [0, 0.3]) t = Math.min(t, W.t[W.at(a + d, y + e)] + (Math.abs(d) + e) * 0.6);
    return t;
  };
  /** The hold a hand would go for next: the one its arm reaches with the least left from there (any: whatever's near). */
  P.next = (h, any = false, not = null) => {
    const s = h === P.R ? 1 : -1, e = P.eyes(), sh = { a: e.a + s * 0.2, y: e.y - 0.22, w: e.w }, o = H.hands[h === P.R ? 1 : 0].hold;
    let best = null, bs = Infinity;
    for (const q of wall.holds(sh.y - 0.4, sh.y + REACH)) {
      const w = wall.out(q.a, q.y);
      if (Math.hypot(q.a - sh.a, q.y - sh.y, w + OUT - sh.w) > REACH || (o && Math.hypot(q.a - o.a, q.y - o.y) < 0.2)) continue;
      if (not?.some((b) => Math.hypot(q.a - b.a, q.y - b.y) < 0.05)) continue;
      const t = any ? Math.hypot(q.a - sh.a, q.y - sh.y) : P.left(q.a, q.y - 0.6);
      if (t < bs) (bs = t), (best = { a: q.a, y: q.y, w, t });
    }
    return best;
  };
  /** The way on from where you hang: { x, y } (a unit), and leap: there's a gap to fly over first. */
  P.way = () => {
    let p = W.at(f.a, f.y), bt = Infinity;
    if (!(W.t[p] < Infinity)) for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const o = W.at(f.a + di * W.M, f.y + dj * W.M); if (W.t[o] < bt) (bt = W.t[o]), (p = o); }
    let leap = false;
    for (let k = 0; k < 3 && W.to[p] >= 0 && !leap; k++) (leap = Boolean(W.leap[p])), (p = W.to[p]);
    const x = W.A(p % W.nx) - f.a, y = Math.max(W.Y((p / W.nx) | 0), W.to[p] < 0 ? f.y + 1 : -9) - f.y, d = Math.hypot(x, y) || 1;
    return { x: x / d, y: y / d, leap };
  };
  return P;
}
/** One hand on a hold near the ground, ready to pull. */
function hanging(id = "arena", o) {
  const P = person(id, o), p = P.next(P.R);
  for (let i = 0; i < 200 && !P.H.hands[0].hold; i++) if (P.toHold(P.R, p)) P.R.squeeze = true, P.tick(); else P.tick();
  assert.ok(P.H.hands[0].hold, "it has the hold");
  return P;
}
/**
 * Climbs, hand over hand, for at most `most` s: pulls on the hand that holds, the way the wall goes, while the other reaches for
 * the next hold; where there's none, it hangs down on a straight arm, pulls hard, lets go, and takes the first thing that
 * comes by. Spent arms rest on both hands.
 */
function climb(P, { most = 240, pull = 1.4, reach = 2.6, fly = 2.5 } = {}) {
  const { H, f, wall, c } = P, hands = [P.R, P.L], low = P.head.y - 0.5, high = P.head.y + 0.36, end = P.T + most;
  const had = []; // (the last few holds: it doesn't go back and forth between two)
  let resting = false, fling = null;
  while (P.T < end && c.done == null) {
    const held = [0, 1].map((i) => Boolean(H.hands[i].hold)), n = held[0] + held[1];
    if (f.phase === "mantle" || f.phase === "top") { P.tick(); continue; }
    (resting = resting ? f.grip < 0.8 : f.grip < 0.2);
    if (!n) {
      fling = null;
      const air = f.phase === "leap" || f.phase === "fall";
      for (const [i, h] of hands.entries()) {
        const p = P.next(h, air);
        if (air && !p) P.move(h, i ? -0.2 : 0.2, high, -0.45, 4);
        const at = p && P.toHold(h, p, air ? 4 : reach);
        h.squeeze = !H.hands[i].spent && (air ? f.t > 0.12 : Boolean(at));
      }
      P.tick();
      continue;
    }
    const i = n === 2 ? H.lead : held[0] ? 0 : 1, o = 1 - i, h = hands[i], g = hands[o];
    if (n === 2) {
      if (!resting) g.squeeze = false;
      P.tick();
      continue;
    }
    if (H.hands[i].hold !== had[0]) had.unshift(H.hands[i].hold), (had.length = Math.min(had.length, 5));
    const w = P.way(), p = P.next(g, resting, resting ? null : had), on = p && (resting || p.t < P.left(f.a, f.y) - 0.04);
    if (fling) {
      // down on a straight arm first, then the pull, and off
      had.length = 1;
      if (fling.down) (fling.down = !P.move(h, h.p.x, high, h.p.z, 1.2));
      else if (h.p.y > low + 0.1) (h.p.x -= w.x * fly * DT), (h.p.y -= Math.max(0.5, w.y) * fly * DT);
      else (h.squeeze = false), (fling = null);
      P.move(g, o ? -0.2 : 0.2, high, -0.45, 4), (g.squeeze = false);
      P.tick();
      continue;
    }
    // your hand goes the other way than you do, as far as an arm goes
    const v = resting ? 0 : pull, x = Math.max(-0.5, Math.min(0.5, h.p.x - w.x * v * DT)), y = Math.max(low, Math.min(high, h.p.y - w.y * v * DT)), stuck = Math.hypot(x - h.p.x, y - h.p.y) < 0.4 * v * DT;
    (h.p.x = x), (h.p.y = y);
    if (on) g.squeeze = P.toHold(g, p, reach);
    else {
      g.squeeze = false;
      P.move(g, o ? -0.2 : 0.2, high, -0.35, 3);
      if (!resting && (w.leap || stuck)) fling = { down: true };
    }
    P.tick();
  }
  return c.done;
}

test("a hold stays in the hand that has it: you go up by just as much as your hand comes down", () => {
  const P = hanging(), { hold } = P.H.hands[0], from = P.at(P.R), y0 = P.H.at.y, eyes = P.eyes();
  let down = 0;
  for (let i = 0; i < 60; i++) (P.R.p.y -= 0.4 * DT), (down += 0.4 * DT), P.tick();
  assert.ok(Math.abs(P.H.at.y - y0 - down) < 1e-9, `up ${(P.H.at.y - y0).toFixed(3)} m for ${down.toFixed(3)} m of arm`);
  assert.ok(Math.abs(P.at(P.R).y - from.y) < 1e-9, "the hand's still at its hold");
  assert.equal(P.H.hands[0].hold, hold);
  assert.ok(P.eyes().y > eyes.y + 0.3);
  // and to the side, and back down again
  const a0 = P.H.at.a, y1 = P.H.at.y;
  for (let i = 0; i < 40; i++) (P.R.p.x += 0.3 * DT), (P.R.p.y += 0.3 * DT), P.tick();
  assert.ok(Math.abs(a0 - P.H.at.a - (40 * 0.3) / 72) < 1e-9 && Math.abs(y1 - P.H.at.y - (40 * 0.3) / 72) < 1e-9);
});

test("a hard pull takes you twice as far as your arm went", () => {
  const P = hanging(), y0 = P.H.at.y;
  let down = 0;
  for (let i = 0; i < 24; i++) (P.R.p.y -= 2 * DT), (down += 2 * DT), P.tick();
  const k = (P.H.at.y - y0) / down;
  assert.ok(k > 1.9 && k < 2.1, `${k.toFixed(2)} times`);
});

test("nothing smooth can be held, and nothing out of reach", () => {
  const wall = wallOf("arena");
  let blank = 0, got = 0;
  for (let y = 3; y < 60; y += 0.37) for (let a = -11; a < 11; a += 0.41) {
    const h = holdBy({ a, y, w: wall.out(a, y) + 0.1 }, wall);
    if (!h) { blank++; continue; }
    got++;
    assert.ok(wall.grab(h.a, h.y) > 0 && Math.hypot(h.a - a, h.y - y) <= HAND.reach + 1e-9);
    assert.equal(holdBy({ a, y, w: wall.out(a, y) + 1.2 }, wall), null, "a hand well off the rock has nothing");
  }
  assert.ok(got > 1.5 * blank && blank > 500, `${got} places with something to hold, ${blank} without`);
});

test("letting go slowly is a fall, and the rope ends it; then your hands find the rock again", () => {
  const P = hanging();
  climb(P, { most: 8 });
  const high = P.f.y;
  assert.ok(high > 5, `up at ${high.toFixed(1)} m`);
  P.evs.length = 0;
  (P.L.squeeze = P.R.squeeze = false);
  P.H.drop(), P.tick();
  let least = 99;
  for (let i = 0; i < 160; i++) P.tick(), (least = Math.min(least, P.f.y));
  assert.ok(P.evs.includes("caught"), P.evs.join(" "));
  assert.equal(P.f.phase, "hang");
  assert.ok(high - least > HAND.rope - 0.1 && high - least < HAND.rope + 3.2, `fell ${(high - least).toFixed(2)} m`);
  const y = P.f.y;
  for (let i = 0; i < 200; i++) P.tick();
  assert.ok(Math.abs(P.f.y - y) < 0.4, "it hangs there, and waits");
  assert.ok(P.wall.grab(P.f.a, P.f.y + 0.5) > 0, "with rock before it");
  climb(P, { most: 6 });
  assert.ok(P.f.y > y + 1.5, "and on up");
});

test("let go at the end of a hard pull and you fly, further on the Moon", () => {
  const up = {};
  for (const id of ["arena", "moon"]) {
    const P = hanging(id);
    climb(P, { most: 6 });
    for (let k = 0; k < 200 && !P.H.held; k++) climb(P, { most: DT });
    // both off but one, straight up on it, and off
    const i = P.H.lead, h = i ? P.L : P.R, o = i ? P.R : P.L;
    o.squeeze = false;
    while (h.p.y < 1.9) (h.p.y += 0.4 * DT), P.tick();
    P.f.grip = 1;
    while (h.p.y > 1.15) (h.p.y -= 2.4 * DT), P.tick();
    const y = P.f.y;
    (h.squeeze = false), P.tick();
    assert.equal(P.f.phase, "leap");
    let most = 0;
    for (let k = 0; k < 400 && P.f.phase === "leap"; k++) P.tick(), (most = Math.max(most, P.f.y - y));
    up[id] = most;
  }
  assert.ok(up.arena > 1.2 && up.arena < 2.4, `${up.arena.toFixed(2)} m`);
  assert.ok(up.moon > 2.8 * up.arena, `${up.moon.toFixed(2)} m on the Moon`);
});

test("one hand alone wears your arms out and at last lets go; two hands bring them back", () => {
  const P = hanging("arena");
  climb(P, { most: 5 });
  const i = P.H.lead;
  (i ? P.R : P.L).squeeze = false, P.tick();
  (P.evs.length = 0), (P.f.grip = 1);
  let t = 0;
  while (P.H.held && t < 90) P.tick(), (t += DT);
  P.tick();
  assert.ok(t > 15 && t < 70, `it held for ${t.toFixed(0)} s`);
  assert.deepEqual(P.evs.filter((e) => e === "tired" || e === "slip"), ["tired", "slip"]);
  const Q = hanging("arena");
  climb(Q, { most: 5 });
  Q.f.grip = 0.05;
  // (both hands on)
  const j = 1 - Q.H.lead, h = j ? Q.L : Q.R;
  for (let k = 0; k < 200 && Q.H.held < 2; k++) { const p = Q.next(h); if (p && Q.toHold(h, p)) h.squeeze = true; Q.tick(); }
  assert.equal(Q.H.held, 2);
  for (let k = 0; k < 72 * 3; k++) Q.tick();
  assert.ok(Q.f.grip > 0.7, `back to ${Q.f.grip.toFixed(2)}`);
});

test("a hand that closed on nothing has to open first, but one only a little early still gets its hold", () => {
  const P = person(), p = P.next(P.R);
  // closed a tenth of a second before it's there
  while (Math.hypot(P.at(P.R).a - p.a, P.at(P.R).y - p.y) > HAND.reach + 0.2) P.toHold(P.R, p), P.tick();
  P.R.squeeze = true;
  for (let i = 0; i < 20; i++) P.toHold(P.R, p), P.tick();
  assert.ok(P.H.hands[0].hold, "a little early");
  const Q = person(), q = Q.next(Q.R);
  for (let i = 0; i < 40; i++) Q.move(Q.R, 0.3, 1.2, 0.3), Q.tick();
  Q.R.squeeze = true;
  for (let i = 0; i < 60; i++) Q.tick();
  for (let i = 0; i < 60; i++) Q.toHold(Q.R, q), Q.tick();
  assert.equal(Q.H.hands[0].hold, null, "a fist that comes to a hold hasn't got it");
  (Q.R.squeeze = false), Q.tick(), (Q.R.squeeze = true), Q.tick();
  assert.ok(Q.H.hands[0].hold, "open, and closed on it");
});

test("a hand the headset loses for a moment keeps its hold; lost for good, it lets go", () => {
  const P = hanging();
  climb(P, { most: 4 });
  const i = P.H.lead, h = i ? P.L : P.R;
  (i ? P.R : P.L).squeeze = false, P.tick();
  h.on = false;
  for (let k = 0; k < 72 * 0.3; k++) P.tick();
  assert.equal(P.H.held, 1);
  h.on = true, P.tick();
  assert.equal(P.H.held, 1);
  h.on = false;
  for (let k = 0; k < 72; k++) P.tick();
  assert.equal(P.H.held, 0);
});

test("the stick or a leap by button takes you up as it always did, and a hand takes over again", () => {
  const P = hanging();
  climb(P, { most: 4 });
  const y = P.f.y;
  P.tick({ y: 1 });
  assert.equal(P.H.own, false);
  for (let i = 0; i < 72; i++) P.tick({ y: 1 });
  assert.ok(P.f.y > y + 1.2, "the stick climbs");
  assert.ok(Math.abs(P.H.at.y - (P.f.y - FOOTING)) < 0.25, "and your room goes with it");
  const before = P.f.y;
  P.tick({ leap: true });
  assert.equal(P.f.phase, "leap");
  for (let i = 0; i < 60; i++) P.tick();
  assert.ok(P.f.y > before + 0.8 && P.f.phase === "on", "it lands, and holds on by itself");
  const rest = P.f.y;
  for (let i = 0; i < 100; i++) P.tick();
  assert.ok(Math.abs(P.f.y - rest) < 0.05);
  (P.L.squeeze = P.R.squeeze = false), P.tick();
  climb(P, { most: 4 });
  assert.ok(P.H.own && P.f.y > rest + 1.5);
});

test("what comes down the wall knocks both hands off, and they have to open before they hold again", () => {
  let hit = false;
  const P = hanging("canyon", { hazards: { ...CALM, hits: () => (hit ? ((hit = false), { id: "f1", va: 1.6, vy: -1.5, what: "rock" }) : null) } });
  climb(P, { most: 6 });
  P.evs.length = 0;
  P.R.squeeze = P.L.squeeze = true;
  hit = true;
  P.tick();
  assert.ok(P.evs.includes("hit") && P.H.held === 0 && P.f.phase === "fall");
  for (let i = 0; i < 90; i++) P.tick();
  assert.equal(P.H.held, 0, "a fist held all the way down catches nothing");
  assert.equal(P.f.phase, "hang");
});

test("a pull as the horn goes is a flying start; before it nobody leaves the ground", () => {
  const P = person("arena");
  P.T = -2;
  P.c.T = -9;
  const p = P.next(P.R);
  while (P.T < -0.12) { if (P.toHold(P.R, p)) P.R.squeeze = true; P.tick(); }
  assert.ok(P.H.hands[0].hold && P.H.at.y === 0);
  while (P.T < 0.3) (P.R.p.y -= 1.6 * DT), P.tick();
  assert.ok(P.evs.includes("start"), P.evs.join(" "));
  assert.ok(P.f.flow >= 0.5 && P.H.at.y > 0.3);
  const Q = person("arena");
  Q.T = -2;
  while (Q.T < -1) { if (Q.toHold(Q.R, p)) Q.R.squeeze = true; Q.tick(); }
  while (Q.T < -0.6) (Q.R.p.y -= 1.2 * DT), Q.tick();
  assert.equal(Q.H.at.y, 0, "pulling early gets you nowhere");
  while (Q.T < 0.5) Q.tick();
  assert.ok(!Q.evs.includes("start"));
});

test("your arm's own step is what pulls: whole, whichever way the room stands, and none of it when the headset loses the hand", () => {
  const M = createMotion("left"), room = new THREE.Object3D(), from = { on: true, p: new THREE.Vector3(0, 1.4, -0.4), q: new THREE.Quaternion(), trigger: 1, grip: 0, ui: false }, d = new THREE.Vector3();
  room.rotation.y = Math.PI / 2, room.updateMatrixWorld(true);
  assert.equal(M.step(DT, from, room).d.length(), 0, "the first it's seen of it");
  for (let k = 0; k < 30; k++) {
    room.position.y += 0.02, room.updateMatrixWorld(true);
    (from.p.z -= 0.01), (from.p.y -= 0.005);
    d.add(M.step(DT, from, room).d);
  }
  assert.ok(Math.abs(d.x + 0.3) < 1e-9 && Math.abs(d.y + 0.15) < 1e-9 && Math.abs(d.z) < 1e-9, `${d.toArray()}`);
  // found again half a meter off: that was no pull
  from.p.x += 0.5;
  assert.equal(M.step(DT, from, room).d.length(), 0);
  from.p.x += 0.01;
  assert.ok(Math.abs(M.step(DT, from, room).d.length() - 0.01) < 1e-9);
  M.step(DT, { on: false }, room), (from.p.y += 0.3);
  assert.equal(M.step(DT, from, room).d.length(), 0, "nor what it did out of sight");
});

test("your Sendling goes over the top by itself, and your eyes with it", () => {
  const P = person("arena"), H = P.wall.H;
  P.c.put({ a: 0, y: H - 2.4 }), P.H.put(P.f, P.wall), (P.T = 40), (P.c.T = 40);
  let y = 0;
  const tick = P.tick;
  P.tick = (...a) => { const r = tick(...a); if (P.f.phase === "mantle") y = P.eyes().y; return r; };
  climb(P, { most: 20 });
  assert.equal(P.f.phase, "top");
  assert.ok(y > H + 1, `${(y - H).toFixed(2)} m over the edge`);
  assert.ok(P.evs.includes("lip") && P.evs.includes("bell"));
});

// the race itself, on the server: what your page tells it ten times a second, and the top
const PH = ["on", "leap", "fall", "hang", "mantle", "top", "off"], GO = CLIMBING.placeMs + CLIMBING.countMs;
async function race(id) {
  const clock = clockAt(), st = store(clock), ws = fakeSocket();
  let seed = 11;
  const cl = createClimbing({ db: st.db, clock, random: () => ((seed = (seed * 16807) % 2147483647) / 2147483647) });
  await cl.connect(ws, null, async () => ({ account: 1, name: "@hands" }));
  const wait = (ms) => { for (let k = 0; k < ms; k += 100) clock.advance(100), cl.driveAll(), cl.tick(); }, last = (op) => ws.sent.filter((m) => m.op === op).at(-1);
  ws.msg({ op: "new", wall: id }), ws.msg({ op: "ready", ready: true }), wait(GO);
  const v = last("race").race;
  return { v, me: v.climbers[0], clock, wait, last, say: (m) => ws.msg(m), seen: () => cl.rooms.values().next().value.race.climbers.values().next().value };
}

test("by hand you can climb every wall there is, with all it throws at you; your eyes never go into the rock, and the server counts it", async () => {
  const said = [];
  for (const id of WALL_IDS) {
    const wall = wallOf(id), R = await race(id), P = person(id, { hazards: createHazards(wall, R.v.seed), slot: R.me.slot }), tick = P.tick;
    P.T = (R.clock() - R.v.goAt) / 1000;
    let told = P.T;
    P.tick = (...a) => {
      const r = tick(...a), f = P.f;
      if (P.T - told >= 0.1) (told += 0.1), R.wait(100), P.c.done == null && R.say({ op: "mv", p: [PH.indexOf(f.phase), f.a, f.y, f.va, f.vy, f.flow, f.grip].map((x) => Math.round(x * 100) / 100) });
      return r;
    };
    const T = climb(P);
    said.push(`${id} ${T == null ? `only ${P.f.y.toFixed(0)} of ${wall.H} m` : `${T.toFixed(0)} s`} (caught ${P.evs.filter((e) => e === "caught").length}, flew ${P.f.leaps}, eyes ${P.lowest.toFixed(2)} m off; the server saw ${R.seen().best.toFixed(1)} m)`);
    assert.ok(T != null && T > soonest(wall), said.at(-1));
    assert.ok(P.lowest > 0.35, said.at(-1));
    R.say({ op: "top", T });
    assert.ok(Math.abs(R.seen().done - T) < CLIMBING.trustS, `${said.at(-1)}: ${R.last("back")?.text}`);
  }
  if (process.env.SAY) console.log(said.join("\n"));
});
