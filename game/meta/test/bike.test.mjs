// Sendy's Shredlands (the bike park) and its mountain bikes (UNIVERSE.md §4): the bike's physics against a real one's (pedalling,
// coasting, braking, leaning into turns, berms), its air (spins, flips, BMX tricks, landings), the park's trails ridden
// down by a rider who brakes for the bends, the summer mountain (no snow, no skis, no snowmobiles), and the codes
// others see a rider by.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BIKE, bikeScore, bikeSpeeds, createBike, stepBike } from "../../public/js/meta/bike/physics.js";
import { AIR_SHOWN } from "../../public/js/meta/air.js";
import { BIKE_ANIM, BIKES, bikeAnimOf, bikeSpots } from "../../public/js/meta/bike/index.js";
import { OWN, ownState, ownStep } from "../../public/js/meta/bike/own.js";
import { BUMP, contact } from "../../public/js/meta/bump.js";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { sledSpots } from "../../public/js/meta/sled/index.js";
import { loadSky } from "../rings.mjs";
import { ANIMS } from "../world.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const env = (heightAt = () => 0, extra = {}) => ({ heightAt, surfaceAt: () => "trail", blocked: () => false, ...extra });
const run = (h, secs, inp, e = env()) => {
  const ev = [];
  for (let t = 0; t < secs; t += 1 / 60) ev.push(...stepBike(h, 1 / 60, typeof inp === "function" ? inp(h) : inp, e));
  return ev;
};
const slope = (deg) => (x, z) => z * Math.tan((deg * Math.PI) / 180); // uphill facing +z

test("a mountain bike: pedalled up to where the cranks spin out (a sprint gets there sooner), coasting downhill fast, braking to a stop, rolling off on any slope", () => {
  let h = createBike(), t = 0;
  while (bikeSpeeds(h).u < 8 && t < 20) (stepBike(h, 1 / 60, { thr: 1 }, env()), (t += 1 / 60));
  const sprint = createBike();
  let ts = 0;
  while (bikeSpeeds(sprint).u < 8 && ts < 20) (stepBike(sprint, 1 / 60, { thr: 1, sprint: true }, env()), (ts += 1 / 60));
  assert.ok(t > 3 && t < 9 && ts < t * 0.75, `0 to 8 m/s pedalling in ${t.toFixed(1)} s, sprinting in ${ts.toFixed(1)} s`);
  run(h, 30, { thr: 1 });
  const top = bikeSpeeds(h).u;
  assert.ok(top > 9 && top < BIKE.spinOut + 0.2, `flat out on the flat ${top.toFixed(1)} m/s`);
  // down a 20% slope, coasting: fast (the air holds it under 30 m/s)
  const down = createBike({ yaw: Math.PI });
  run(down, 20, { thr: 0 }, env(slope(11.3)));
  assert.ok(bikeSpeeds(down).u > 15 && bikeSpeeds(down).u < BIKE.vMax, `coasting down 20%: ${bikeSpeeds(down).u.toFixed(1)} m/s`);
  // the brakes: from that, stopped well inside its length
  const x0 = down.z;
  run(down, 6, { thr: -1 }, env(slope(11.3)));
  assert.ok(Math.abs(bikeSpeeds(down).u) < 1 && Math.abs(down.z - x0) < 60, `braked to a stop in ${Math.abs(down.z - x0).toFixed(0)} m`);
  // stood on a 3% slope, it rolls off by itself; on the flat it stays
  const roll = createBike({ yaw: Math.PI }), flat = createBike();
  run(roll, 4, { thr: 0 }, env(slope(1.7)));
  run(flat, 4, { thr: 0 });
  assert.ok(bikeSpeeds(roll).u > 0.5 && bikeSpeeds(flat).u === 0, "it rolls on a slope, not on the flat");
});

test("a mountain bike steers as a bike does: the bars at a crawl, a lean at speed (as hard as the tyres grip); a berm banked into a turn holds a tighter one", () => {
  const h = createBike();
  h.vz = 2;
  run(h, 1.5, { thr: 0.3, steer: 1 });
  assert.ok(h.r < 0 && Math.abs(bikeSpeeds(h).u / h.r) < 4, `a tight turn at a crawl (${Math.abs(bikeSpeeds(h).u / h.r).toFixed(1)} m)`);
  const fast = createBike();
  fast.vz = 12;
  run(fast, 1.5, { thr: 0.5, steer: 1 });
  const u = bikeSpeeds(fast).u, lat = Math.abs(u * fast.r) / BIKE.g;
  assert.ok(fast.lean > 0.6 && lat > 0.7 && lat < 1.2, `leant in (${fast.lean.toFixed(2)} rad), ${lat.toFixed(2)} g round it`);
  // (as it's drawn: a right turn, the yaw falling, has its left side up; a left turn its right side)
  const left = createBike();
  left.vz = 12;
  run(left, 1.5, { thr: 0.5, steer: -1 });
  assert.ok(fast.r < 0 && fast.bank > 0.5 && left.r > 0 && left.bank < -0.5, `over to the inside: ${fast.bank.toFixed(2)}, ${left.bank.toFixed(2)}`);
  // the same turn on a berm (the ground banked 30° into it): round it harder
  const bermed = createBike();
  bermed.vz = 12;
  const bank = (x, z) => x * Math.tan(Math.PI / 6); // (turning right: the ground rises to the left, +x, the outside)
  run(bermed, 1.5, { thr: 0.5, steer: 1 }, env(bank));
  const lb = Math.abs(bikeSpeeds(bermed).u * bermed.r) / BIKE.g;
  assert.ok(lb > lat * 1.15, `a berm holds ${lb.toFixed(2)} g against the flat's ${lat.toFixed(2)}`);
});

test("in the air a mountain bike turns only as you turn it (air.test.mjs: the same on every vehicle); sideways (a half spin, leant far over) it swings straight and rides on, sketchy; W held on from the ground never flips it forward", () => {
  // a launch: off a hop at speed, high enough for a turn
  const launch = (vy = 9) => Object.assign(createBike({ y: 0.5 }), { vz: 8, vy, air: true, airT: 0 });
  const fly = (h, inp) => {
    const ev = [];
    for (let t = 0; t < 5 && h.air; t += 1 / 120) ev.push(...stepBike(h, 1 / 120, typeof inp === "function" ? inp(h) : inp, env()));
    return ev.find((e) => e.type === "land" || e.type === "crash");
  };
  const lead = BIKE.free.spin / BIKE.free.take;
  // a 360: A held until it's nearly round, then let go (it stops where it is: nothing brings it square for you)
  let h = launch();
  let end = fly(h, (b) => ({ steer: Math.abs(b.spin) < Math.PI * 2 - lead ? -1 : 0 }));
  assert.ok(end.type === "land" && end.clean && end.label === "360", `a 360: ${JSON.stringify(end)}`);
  // a half turn round, or three-quarters: down sideways or backwards, swung into line with where it's going, slower
  for (const part of [0.8, 1.3]) {
    h = launch();
    end = fly(h, (b) => ({ steer: Math.abs(b.spin) < Math.PI * part - lead ? -1 : 0 }));
    const sp = Math.hypot(h.vx, h.vz);
    assert.ok(end.type === "land" && end.sketchy && !end.clean && end.spins === 0, `${part / 2} of a spin rides on: ${JSON.stringify(end)}`);
    assert.ok(Math.abs(Math.atan2(Math.sin(h.yaw - Math.atan2(h.vx, h.vz)), Math.cos(h.yaw - Math.atan2(h.vx, h.vz)))) < 0.01 && sp < 8 * 0.8 && sp > 8 * 0.3, `swung straight, ${sp.toFixed(1)} m/s`);
    run(h, 1, { thr: 0.5 });
    assert.ok(!h.crashed && bikeSpeeds(h).u > 1, "and rides on");
  }
  // rolled a little short of level at the landing: upright again, sketchy; a sketchy landing is half the points
  h = launch();
  end = fly(h, (b) => ({ roll: b.twist < 0.3 ? 1 : 0 }));
  assert.ok(end.type === "land" && end.sketchy && Math.abs(h.roll) < 0.05 && h.twist === 0, `a leant landing rides on: ${JSON.stringify(end)}`);
  assert.equal(bikeScore({ air: 1.5, clean: false }).pts, Math.round(bikeScore({ air: 1.5 }).pts / 2));
  // W held on from the ground (pedalling off the lip) through the whole air: the nose comes up a little, no flip, down on
  // its wheels; and a hop pedalling all the way
  h = Object.assign(launch(), { gasHeld: true });
  end = fly(h, { thr: 1 });
  assert.ok(end.type === "land" && !end.flips, `W held through the air: ${JSON.stringify(end)}`);
  const pedal = createBike();
  pedal.vz = 9;
  const hopEv = run(pedal, 0.2, { thr: 1 }).concat(run(pedal, 2.5, (b) => ({ thr: 1, hop: !b.air && b.airT === 0 })));
  assert.ok(hopEv.some((e) => e.type === "air") && !hopEv.some((e) => e.type === "crash"), `a hop pedalling the whole way: ${hopEv.filter((e) => e.type === "land" || e.type === "crash").map((e) => e.type + (e.why ? `:${e.why}` : ""))}`);
  // too hard into the flat: off (its suspension takes BIKE.land.hard)
  h = Object.assign(createBike({ y: 0.3 }), { vz: 8, vy: -17, air: true });
  assert.equal(fly(h, {}).why, "flat");
});

// down a trail as a rider would: following it, braking for its bends (the tightest in the next 30 m sets the speed)
function rideDown(id, { coast = true } = {}) {
  const T = M.byId.get(id), p0 = M.along(id, 2);
  const e = env(M.heightAt, { surfaceAt: (x, z) => (M.trailAt(x, z).trail ? (T.rough ? "rough" : "trail") : "grass") });
  const h = createBike({ x: p0.x, y: M.heightAt(p0.x, p0.z), z: p0.z, yaw: Math.atan2(p0.dx, p0.dz) });
  const out = { t: 0, lands: [], crashes: [], off: 0, top: 0 };
  let s = 2;
  for (; out.t < 300; out.t += 1 / 60) {
    const info = M.trailAt(h.x, h.z);
    if (info.trail?.id === id) s = info.s;
    else out.off++;
    if (s > T.len - 4) break;
    const tgt = M.along(id, Math.min(T.len, s + 10)), dy = Math.atan2(Math.sin(Math.atan2(tgt.x - h.x, tgt.z - h.z) - h.yaw), Math.cos(Math.atan2(tgt.x - h.x, tgt.z - h.z) - h.yaw));
    let minR = 1e9;
    for (let d = 2; d <= 30; d += 4) {
      const a = M.along(id, Math.min(T.len, s + d - 2)), b = M.along(id, Math.min(T.len, s + d + 2));
      const tw = Math.abs(Math.atan2(Math.sin(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz)), Math.cos(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz))));
      minR = Math.min(minR, 4 / Math.max(tw, 1e-6));
    }
    const sp = Math.hypot(h.vx, h.vz), want = Math.min(Math.sqrt(1.0 * BIKE.g * minR), coast ? 99 : 12); // (about 1 g round a bend)
    // (in the air a steer is a spin: only a touch of it toward the trail, never far enough round to land sideways)
    const want0 = Math.max(-1, Math.min(1, -dy * 2.5)), steer = !h.air ? want0 : Math.abs(h.spin) < 0.35 || want0 * h.spin > 0 ? Math.max(-0.15, Math.min(0.15, want0)) : 0;
    for (const ev of stepBike(h, 1 / 60, { thr: h.air ? 0 : sp > want ? -0.7 : coast ? 0 : 0.6, steer }, e)) {
      if (ev.type === "land" && ev.air > 0.4) out.lands.push(ev);
      if (ev.type === "crash") out.crashes.push(`${ev.why}@${s.toFixed(0)}`);
    }
    out.top = Math.max(out.top, Math.hypot(h.vx, h.vz));
  }
  out.end = s;
  return out;
}

test("Sendy's Shredlands: a summer mountain (dirt trails through grass, no snow, no skis, no snowmobiles); its flow trail, jump line and downhill ridden top to bottom", () => {
  const A = M.areas.find((a) => a.spec.summer);
  assert.equal(A.id, "thunder-wall");
  assert.deepEqual(A.trails.map((T) => T.kind).sort(), ["dh", "flow", "jumps"]);
  for (const T of A.trails) {
    const p = M.along(T.id, T.len / 2);
    assert.ok(M.summerAt(p.x, p.z), `${T.id}: summer ground`);
  }
  for (const B of M.areas.filter((a) => a !== A)) assert.ok(!M.summerAt(B.spots.arrive.x, B.spots.arrive.z), `${B.id}: snow`);
  assert.ok(!sledSpots(M, { groundAt: M.heightAt }).some((s) => s.area === A.id), "no snowmobiles parked on it");
  const racks = bikeSpots(M, { groundAt: M.heightAt });
  assert.ok(racks.length === BIKES.perRack && racks.every((s) => s.area === A.id && Math.abs(s.y - A.spec.base) < 0.6), "a rack of bikes on its plaza");
  // the flow trail: down all the way (over its rollers: never a climb from one 30 m to the next), banked through its bends
  const flow = M.byId.get("thunder-flow");
  let prev = null;
  for (let s = 0; s <= flow.len; s += 30) {
    const p = M.along(flow.id, s), y = M.heightAt(p.x, p.z);
    if (prev != null) assert.ok(y < prev, `the flow trail climbs at ${s} m`);
    prev = y;
  }
  const bend = flow.curv.reduce((b, k, i) => (Math.abs(k) > Math.abs(flow.curv[b]) ? i : b), 0), sb = flow.s[bend];
  const inner = M.along(flow.id, sb, 3 * Math.sign(flow.curv[bend])), outer = M.along(flow.id, sb, -3 * Math.sign(flow.curv[bend]));
  assert.ok(M.heightAt(outer.x, outer.z) - M.heightAt(inner.x, inner.z) > 1.5, "a berm: its outside up");
  // ridden: the flow trail and the downhill coasting (braking for the bends), the jump line pedalled
  for (const [id, opts, minAirs] of [["thunder-flow", {}, 0], ["lightning-jumps", { coast: false }, 8], ["storm-dh", {}, 4]]) {
    const r = rideDown(id, opts);
    assert.ok(r.crashes.length === 0 && r.off < 60 && r.end > M.byId.get(id).len - 6, `${id}: down clean (${r.crashes}, ${r.off} steps off, to ${r.end.toFixed(0)} m)`);
    assert.ok(r.lands.filter((l) => l.air > 0.9 && l.clean).length >= minAirs, `${id}: ${r.lands.length} airs`);
  }
});

test("nitro on a mountain bike: the small rocket behind the saddle pushes it on (on the dirt and in the air) up to its top speed; a pop with it lit lands on; nobody on it, no push", () => {
  const on = createBike(), off = createBike();
  on.vz = off.vz = 8;
  run(on, 1, { thr: 1, rocket: true });
  run(off, 1, { thr: 1 });
  assert.ok(on.vz - off.vz > 4, `a second of nitro: ${off.vz.toFixed(1)} → ${on.vz.toFixed(1)} m/s`);
  const top = createBike();
  top.vz = 20;
  run(top, 8, { thr: 1, rocket: true });
  assert.ok(Math.hypot(top.vx, top.vz) <= BIKE.vMax + 1e-9, `never past vMax (${top.vz.toFixed(1)})`);
  const fly = createBike({ y: 1 }), drop = createBike({ y: 1 });
  for (const b of [fly, drop]) Object.assign(b, { vz: 10, vy: 4, air: true });
  run(fly, 0.6, { rocket: true });
  run(drop, 0.6, {});
  assert.ok(fly.vz - drop.vz > 2, "in the air");
  const hop = createBike();
  hop.vz = 9;
  const ev = run(hop, 0.2, { thr: 1, rocket: true }).concat(run(hop, 2.5, (b) => ({ thr: 1, rocket: true, hop: !b.air && b.airT === 0 })));
  assert.ok(ev.some((e) => e.type === "air") && ev.some((e) => e.type === "land") && !ev.some((e) => e.type === "crash"), `a nitro hop: ${ev.filter((e) => e.type === "land" || e.type === "crash").map((e) => e.type + (e.why ? `:${e.why}` : ""))}`);
  const empty = createBike();
  Object.assign(empty, { vz: 8, rider: false });
  run(empty, 1, { rocket: true });
  assert.ok(empty.vz < 8);
});

test("bike riders: the codes others see (40 riding, 41 air, 42 crash, 43 + n what it's turning in the air), the motorbikes' after them in the server's list; a bike is a narrow vehicle to bump", () => {
  assert.deepEqual([ANIMS[BIKE_ANIM.ride], ANIMS[BIKE_ANIM.air], ANIMS[BIKE_ANIM.crash], ANIMS[BIKE_ANIM.flip]], ["bike", "bikeAir", "bikeCrash", "bikeFlip"]);
  assert.ok(AIR_SHOWN.length <= 6 && ANIMS.slice(BIKE_ANIM.trick, BIKE_ANIM.trick + 6).every((n) => n.startsWith("bike")), "the air's shows (air.js airShow) fit the bike's six codes");
  assert.equal(ANIMS[BIKE_ANIM.flip + 1], "moto");
  assert.equal(ANIMS[BIKE_ANIM.nitro], "bikeNitro");
  assert.equal(ANIMS[BIKE_ANIM.nitro + 1], "car", "the circuit's cars after it in the server's list");
  assert.equal(bikeAnimOf(createBike(), true), BIKE_ANIM.nitro);
  assert.ok(BUMP.shapes.bike.mass < BUMP.shapes.sled.mass && contact({ kind: "bike", x: 0, y: 0, z: 0, yaw: 0 }, { kind: "bike", x: 0.6, y: 0, z: 0, yaw: 0 }));
});

test("your own bike goes on by itself anywhere on the hill (its start by the lifts, the trails, the lifts' tops, the slopes), however you got there; never on the plaza, the flat grass round it or any snow; stepped off, you walk till you've left the hill", () => {
  const A = M.areas.find((a) => a.spec.summer), w = [0, 0];
  const at = (a, d) => (A.toWorld(a, d, w), { x: w[0], z: w[1] });
  const start = (p) => M.bikeStartAt(p.x, p.z), hill = (p) => M.bikeHillAt(p.x, p.z);
  // the start: every lift's loading spot, and the foot of the hill across the face, where the ground has begun to climb
  const lifts = M.lifts.filter((L) => L.area === A.id);
  assert.ok(lifts.length >= 2 && lifts.every((L) => start(L.board)), "the lifts' loading spots");
  const baseD = A.toLocal(lifts[0].board.x, lifts[0].board.z, [0, 0])[1];
  for (const a of [-150, -60, 8, 100, 170]) {
    const p = at(a, baseD), up = at(a, baseD + 1);
    assert.ok(start(p), `the foot of the hill at a ${a}`);
    assert.ok(M.heightAt(up.x, up.z) - M.heightAt(p.x, p.z) > 0.1 && M.heightAt(p.x, p.z) > A.spec.base + 2, `it climbs there (a ${a})`);
  }
  // not the plaza (where you arrive, the Sky Dock, the hut, the rack), nor the flat grass off it on any side
  for (const k of ["arrive", "gondola", "hut", "board"]) assert.ok(!start(A.spots[k]) && M.inPlaza(A.spots[k].x, A.spots[k].z), `the plaza's ${k}`);
  for (const s of bikeSpots(M, { groundAt: M.heightAt })) assert.ok(!start(s), "the rack");
  for (const [a, d] of [[0, 66], [0, 72], [0, 80], [-170, 30], [170, 30], [0, -30], [-190, 70]]) {
    const p = at(a, d);
    assert.ok(M.summerAt(p.x, p.z) && !M.inPlaza(p.x, p.z) && !start(p), `off the plaza at (${a}, ${d}): its grass, on foot`);
    if (d > A.spec.plaza[0]) assert.ok(Math.abs(M.heightAt(p.x, p.z) - A.spec.base) < 1.6, `flat there (${a}, ${d})`); // (under the plaza it falls to the sea)
  }
  // the hill: the start, and up it the trails (top, middle, 30 m from the bottom) and the lifts' tops; not the plaza or
  // the flat grass round it (above), nor any snow mountain
  for (const L of lifts) assert.ok(hill(L.board) && hill(L.drop), `${L.id}: its loading spot and its top`);
  for (const T of A.trails) for (const s of [22, T.len / 2, T.len - 30]) assert.ok(hill(M.along(T.id, s)), `${T.id} at ${Math.round(s)} m`);
  for (const k of ["arrive", "gondola", "hut", "board"]) assert.ok(!hill(A.spots[k]), `the plaza's ${k}`);
  for (const [a, d] of [[0, 66], [0, 72], [0, 80], [-170, 30], [170, 30], [0, -30], [-190, 70]]) assert.ok(!hill(at(a, d)), `the flat grass at (${a}, ${d})`);
  for (const L of M.lifts.filter((l) => l.area !== A.id)) assert.ok(!hill(L.board) && !hill(L.drop), `${L.id}: snow`);
  for (const T of M.trails.filter((t) => t.area !== A.id).slice(0, 12)) assert.ok(!hill(M.along(T.id, T.len / 2)), `${T.id}: snow`);

  // the rule (own.js), a frame at a time
  const dt = 1 / 60, FOOT = { hill: false, summer: true, plaza: false, foot: true, ride: false }, HILL = { ...FOOT, hill: true };
  const run = (st, a, s = 1) => {
    let got = null;
    for (let t = 0; t < s; t += dt) got = ownStep(st, a, dt) ?? got;
    return got;
  };
  // on foot: the plaza and the flat grass round it on foot; on the hill on it at once, wherever on it, however you came
  assert.equal(run(ownState(), { ...FOOT, plaza: true }), null, "the plaza");
  assert.equal(run(ownState(), FOOT), null, "the flat grass round the plaza");
  assert.equal(ownStep(ownState(), HILL, dt), "mount", "on the hill (walked up, a warp to a trail's or a lift's top, a reload, the first load): on it the first frame");
  assert.equal(run(ownState(), { ...HILL, foot: false }), null, "on the hill on a deck, a lift or in the air: not yet");
  assert.equal(run(ownState(), { ...FOOT, summer: false }), null, "snow");
  let st = ownState();
  assert.equal(run(st, { ...HILL, foot: false }, 3), null, "flying over the hill");
  assert.equal(ownStep(st, HILL, dt), "mount", "landed on it: on it");
  // stepped off on the hill (yours, a rack's, a motorbike): you walk till you've left it and come back
  st = Object.assign(ownState(), { walk: true });
  assert.equal(run(st, HILL, 3), null, "stepped off on the hill: on foot");
  assert.equal(run(st, FOOT), null, "walked off it");
  assert.equal(run(st, HILL), "mount", "back on the hill");
  st = ownState();
  assert.equal(run(st, { ...HILL, foot: false, ride: true }), null, "on a motorbike on the hill");
  assert.equal(run(st, HILL), null, "off it there: on foot");
  // thrown off yours (a crash): back on it a moment later, anywhere on the dirt; not once you've reached the plaza
  st = Object.assign(ownState(), { down: OWN.up, back: true });
  assert.equal(run(st, HILL, OWN.up - 0.2), null, "a moment on the ground");
  assert.equal(run(st, HILL, 0.4), "mount", "back on it");
  st = Object.assign(ownState(), { down: OWN.up, back: true });
  assert.equal(run(st, FOOT, OWN.up + 0.4), "mount", "thrown onto the flat grass: back on it too");
  st = Object.assign(ownState(), { down: OWN.up, back: true });
  assert.equal(run(st, { ...FOOT, plaza: true }, 2), null);
  assert.equal(run(st, FOOT), null, "walked onto the plaza and off: on foot");
});
