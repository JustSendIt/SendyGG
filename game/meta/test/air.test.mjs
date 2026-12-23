// A vehicle in the air and on the ground under it (UNIVERSE.md §4 "In the air on a vehicle"; air.js and every ride's
// physics): nothing turns by itself, the turning is only what's asked (spins, flips, rolls, a grab), a landing is named
// and scored by what it really turned and goes by how it's lined up; the same on a snowmobile, a jet ski, a mountain
// bike, a motorbike and an ATV. And each stays planted: down a steep, uneven face it keeps to the ground, a landing on a
// slope rides on down it, and only a real lip (or a pop) puts it in the air.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AIR_SHOWN, FREE, airKeys, airLanding, airReset, airScore, airShow, airTally, airTurn } from "../../public/js/meta/air.js";
import { SLED, createSled, stepSled } from "../../public/js/meta/sled/physics.js";
import { JET, createHull, stepHull } from "../../public/js/meta/jetski/physics.js";
import { BIKE, createBike, stepBike } from "../../public/js/meta/bike/physics.js";
import { MOTO } from "../../public/js/meta/moto/physics.js";
import { ATV, createAtv, stepAtv } from "../../public/js/meta/atv/physics.js";
import { SLED_ANIM, sledAnimOf } from "../../public/js/meta/sled/index.js";
import { BIKE_ANIM, bikeAnimOf } from "../../public/js/meta/bike/index.js";

const TAU = Math.PI * 2;
const hull = () => airReset({});
const turn = (h, secs, inp, R = FREE) => {
  let yaw = 0;
  for (let t = 0; t < secs; t += 1 / 120) yaw += airTurn(h, 1 / 120, typeof inp === "function" ? inp(h) : inp, R);
  return yaw;
};

test("in the air nothing turns by itself: no input, no turn; an input turns it at its rate, and letting go stops it where it is", () => {
  const still = hull();
  assert.equal(turn(still, 2, {}), 0);
  assert.deepEqual([still.spin, still.flip, still.twist, still.grab], [0, 0, 0, 0]);
  // each axis on its own key, at its own rate
  const h = hull();
  const yaw = turn(h, 1, { spin: 1 });
  assert.ok(Math.abs(h.spin - yaw) < 1e-9 && h.spin > FREE.spin * 0.8 && h.spin <= FREE.spin && h.flip === 0 && h.twist === 0, `a second of spin: ${h.spin.toFixed(2)} rad`);
  const f = hull();
  turn(f, 1, { flip: 1 });
  assert.ok(f.flip > FREE.flip * 0.8 && f.spin === 0 && f.twist === 0);
  const r = hull();
  turn(r, 1, { roll: -1 });
  assert.ok(r.twist < -FREE.roll * 0.8 && r.spin === 0 && r.flip === 0);
  // let go: it stops within a moment and stays there (no easing back, no carrying on)
  turn(h, 0.6, {});
  const at = h.spin;
  turn(h, 2, {});
  assert.ok(Math.abs(h.spinV) < 1e-3 && Math.abs(h.spin - at) < 0.02 && h.spin - yaw < FREE.spin / FREE.take + 0.05, "it stops where you leave it");
  // all three at once
  const all = hull();
  turn(all, 0.5, { spin: 1, flip: -1, roll: 1 });
  assert.ok(all.spin > 1 && all.flip < -1 && all.twist > 1);
});

test("the throttle held on from the ground is no flip: it only eases the nose a little; let go and press it again and it flips", () => {
  const h = airReset({}, true);
  turn(h, 2, { flip: 1 });
  assert.ok(h.flip > 0.15 && h.flip <= FREE.hold[1] + 0.1, `held on: ${h.flip.toFixed(2)} rad of nose, no more`);
  turn(h, 0.1, {});
  assert.equal(h.gasHeld, false);
  turn(h, 1, { flip: 1 });
  assert.ok(h.flip > 3, "pressed again: a flip");
  const brake = airReset({}, true);
  turn(brake, 2, { flip: -1 });
  assert.ok(brake.flip < -0.15 && brake.flip >= -FREE.hold[1] - 0.1);
});

test("a landing is what it really turned: whole flips, spins and rolls (and which way), the grab; a turn landed short doesn't count", () => {
  const t = (o) => airTally(Object.assign(hull(), o));
  assert.deepEqual([t({ flip: TAU }).flips, t({ flip: TAU }).flipDir, t({ flip: -TAU }).flipDir, t({ flip: 2 * TAU - 0.2 }).flips], [1, -1, 1, 2]);
  assert.deepEqual([t({ spin: -TAU }).spins, t({ spin: 3 * Math.PI }).spins, t({ twist: TAU + 0.3 }).rolls, t({ twist: TAU * 0.8 }).rolls], [1, 1, 1, 0]);
  assert.ok(Math.abs(t({ spin: 3 * Math.PI }).spinOff - Math.PI) < 1e-9 && t({ flip: 0.3 }).flipOff > 0.29);
  assert.deepEqual([t({ grab: 0.1 }).grab, t({ grab: 1.2 }).grab], [0, 1.2]);
  // the names and the points
  assert.equal(airScore({ flips: 1, air: 2 }).label, "Backflip");
  assert.equal(airScore({ flips: 2, flipDir: 1, air: 3 }).label, "Double Frontflip");
  assert.equal(airScore({ spins: 2, air: 2 }).label, "720");
  assert.equal(airScore({ rolls: 1, air: 2 }).label, "Barrel Roll");
  assert.equal(airScore({ flips: 1, rolls: 1, spins: 1, grab: 1, air: 3 }).label, "Backflip Barrel Roll 360 Seat Grab");
  assert.equal(airScore({ air: 0.3 }).label, "Air");
  assert.equal(airScore({ air: 1.6 }).label, "Huge air");
  const one = airScore({ flips: 1, air: 2 }), two = airScore({ flips: 1, spins: 1, air: 2 });
  assert.ok(two.pts > one.pts + 320 && airScore({ flips: 2, air: 2 }).pts > 2 * 600 && airScore({ grab: 2, air: 2 }).pts > airScore({ grab: 0.5, air: 2 }).pts, "more turned, more points; a combo more than its parts");
  assert.equal(airScore({ flips: 1, air: 2, clean: false }).pts, Math.round(one.pts / 2));
  assert.ok(one.send && !airScore({ air: 0.5 }).send);
});

test("how it comes down is how it's lined up: square is clean, a little off or sideways is sketchy, on its nose, its back or its side is a crash", () => {
  const L = FREE.land;
  assert.deepEqual([airLanding(hull(), 0.1, 0.1).clean, airLanding(hull(), 0.1, 0.1).why], [true, null]);
  assert.deepEqual([airLanding(hull(), L.clean[0] + 0.1, 0).clean, airLanding(hull(), L.clean[0] + 0.1, 0).sketchy, airLanding(hull(), 0, L.clean[1] + 0.1).sketchy], [false, true, true]);
  const half = airLanding(Object.assign(hull(), { spin: Math.PI }), 0, 0);
  assert.ok(half.sideways && half.sketchy && !half.why && half.spins === 0, "half a spin: sideways, swung straight, no 360");
  assert.equal(airLanding(hull(), L.ok[0] + 0.05, 0).why, "nose");
  assert.equal(airLanding(hull(), 0, L.ok[1] + 0.05).why, "side");
  const round = airLanding(Object.assign(hull(), { spin: TAU + 0.2, flip: TAU - 0.1 }), 0.1, 0.05);
  assert.ok(round.clean && round.spins === 1 && round.flips === 1);
});

test("the keys: Z / X roll it; the grab (C, ⤓, B) held with a steer rolls it too (then that steer isn't a spin); what others see it turning", () => {
  assert.deepEqual(airKeys({ roll: -1 }, 0.4), { steer: 0.4, roll: -1, grab: false });
  assert.deepEqual(airKeys({ descendHeld: true }, 0), { steer: 0, roll: 0, grab: true });
  assert.deepEqual(airKeys({ descendHeld: true }, -1), { steer: 0, roll: -1, grab: true });
  assert.deepEqual(airKeys({ descendHeld: true, roll: 1 }, -1), { steer: -1, roll: 1, grab: true }, "the roll keys leave the steer a spin");
  assert.deepEqual(airKeys({}, 1), { steer: 1, roll: 0, grab: false });
  // the show: the faster of a roll and a flip, each way; a held grab; nothing while it's only spinning (its heading shows that)
  const show = (o) => airShow(Object.assign(hull(), o));
  assert.deepEqual([show({ twistV: 3 }), show({ flipV: 3 }), show({ twistV: -3 }), show({ flipV: -3 }), show({ grabbing: true }), show({ spinV: 5 }), show({})], [0, 1, 2, 3, 4, -1, -1]);
  assert.deepEqual(AIR_SHOWN.map((s) => Object.keys(s)[0]), ["roll", "flip", "roll", "flip", "grab"]);
  const sled = Object.assign(createSled(), { air: true, flipV: 4 });
  assert.equal(sledAnimOf(sled), SLED_ANIM.trick + 1);
  assert.equal(sledAnimOf(Object.assign(createSled(), { air: true })), SLED_ANIM.air);
  assert.equal(bikeAnimOf(Object.assign(createBike(), { air: true, twistV: -4 })), BIKE_ANIM.trick + 2);
  assert.equal(bikeAnimOf(Object.assign(createBike(), { flipV: 4 })), BIKE_ANIM.ride, "only in the air");
});

// --- every vehicle, the same ------------------------------------------------------------------------------------------
const flat = { heightAt: () => 0, surfaceAt: () => "trail", blocked: () => false, powderAt: () => 0 };
const sea = { surfaceAt: () => 0, blocked: () => false, ramps: [], buoys: [] };
const RIDES = [
  { name: "snowmobile", make: () => createSled(), step: stepSled, env: flat, R: SLED.free },
  { name: "jet ski", make: () => createHull(), step: stepHull, env: sea, R: JET.free },
  { name: "mountain bike", make: () => createBike(), step: stepBike, env: flat, R: BIKE.free },
  { name: "motorbike", make: () => createBike({ spec: MOTO }), step: stepBike, env: flat, R: MOTO.free },
  { name: "ATV", make: () => createAtv(), step: stepAtv, env: flat, R: ATV.free },
];
/** Off a big jump (about 2.4 s of air), with inp(h) each step; how it came down. */
function jump(V, inp) {
  const h = Object.assign(V.make(), { y: 0.6, vz: 13, vy: 12, air: true, airT: 0 });
  airReset(h);
  let most = 0;
  for (let t = 0; t < 6 && h.air; t += 1 / 120) {
    const ev = V.step(h, 1 / 120, inp(h), V.env);
    most = Math.max(most, Math.abs(h.spin) + Math.abs(h.flip) + Math.abs(h.twist));
    const end = ev.find((e) => e.type === "land" || e.type === "crash");
    if (end) return { ...end, most, h };
  }
  return { type: "none", most, h };
}

test("on every vehicle (snowmobile, jet ski, mountain bike, motorbike, ATV): hands off it flies straight and lands clean; W is a backflip, S a front flip, A/D a 360, Z/X a barrel roll, C a grab, each only as far as you turn it", () => {
  for (const V of RIDES) {
    const lead = (rate) => rate / V.R.take; // (what it still turns as it stops)
    const none = jump(V, () => ({}));
    assert.ok(none.type === "land" && none.clean && none.most === 0 && none.label === "Huge air", `${V.name}: hands off: ${JSON.stringify({ ...none, h: 0 })}`);
    const back = jump(V, (h) => ({ thr: h.flip < TAU - lead(V.R.flip) ? 1 : 0 }));
    assert.ok(back.type === "land" && back.clean && back.label === "Backflip" && back.flips === 1 && back.flipDir === -1, `${V.name}: W: ${back.type} ${back.why ?? back.label}`);
    const front = jump(V, (h) => ({ thr: h.flip > -TAU + lead(V.R.flip) ? -1 : 0 }));
    assert.ok(front.type === "land" && front.label === "Frontflip", `${V.name}: S: ${front.type} ${front.why ?? front.label}`);
    const spin = jump(V, (h) => ({ steer: Math.abs(h.spin) < TAU - lead(V.R.spin) ? -1 : 0 }));
    assert.ok(spin.type === "land" && spin.clean && spin.label === "360", `${V.name}: A: ${spin.type} ${spin.why ?? spin.label}`);
    const roll = jump(V, (h) => ({ roll: Math.abs(h.twist) < TAU - lead(V.R.roll) ? 1 : 0 }));
    assert.ok(roll.type === "land" && roll.clean && roll.label === "Barrel Roll", `${V.name}: X: ${roll.type} ${roll.why ?? roll.label}`);
    const grab = jump(V, (h) => ({ grab: h.airT > 0.3 && h.airT < 1.6 }));
    assert.ok(grab.type === "land" && grab.clean && grab.label === "Seat Grab" && grab.pts > none.pts, `${V.name}: C: ${grab.type} ${grab.why ?? grab.label}`);
    // a flip and a spin together, and both count
    const both = jump(V, (h) => ({ thr: h.flip < TAU - lead(V.R.flip) ? 1 : 0, steer: Math.abs(h.spin) < TAU - lead(V.R.spin) ? 1 : 0 }));
    assert.ok(both.type === "land" && both.label === "Backflip 360" && both.pts > back.pts + spin.pts - none.pts, `${V.name}: W + D: ${both.type} ${both.why ?? both.label}`);
    // left half done: on its back or its side you're off; half a spin swings straight (sketchy)
    assert.equal(jump(V, (h) => ({ thr: h.flip < Math.PI - lead(V.R.flip) ? 1 : 0 })).why, "nose", `${V.name}: half a flip`);
    assert.equal(jump(V, (h) => ({ roll: h.twist < Math.PI - lead(V.R.roll) ? 1 : 0 })).why, "side", `${V.name}: half a roll`);
    const half = jump(V, (h) => ({ steer: Math.abs(h.spin) < Math.PI - lead(V.R.spin) ? -1 : 0 }));
    assert.ok(half.type === "land" && half.sketchy && !half.clean && half.spins === 0, `${V.name}: half a spin: ${half.type} ${half.why ?? ""}`);
  }
});

// --- planted ----------------------------------------------------------------------------------------------------------
// a steep face (33°) drawn the way the mountains are: 10 m triangles over a bumpy slope, so its pitch breaks every few
// metres; and a real lip in it: a 2.5 m kicker
const CELL = 10, bumpy = (x, z) => -z * 0.65 + 0.4 * Math.sin(x * 0.11) * Math.cos(z * 0.13);
const faceted = (x, z) => {
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL), fx = x / CELL - i, fz = z / CELL - j, H = (a, b) => bumpy(a * CELL, b * CELL);
  return fx + fz < 1 ? H(i, j) + (H(i + 1, j) - H(i, j)) * fx + (H(i, j + 1) - H(i, j)) * fz : H(i + 1, j + 1) + (H(i, j + 1) - H(i + 1, j + 1)) * (1 - fx) + (H(i + 1, j) - H(i + 1, j + 1)) * (1 - fz);
};
const kicker = (x, z) => -z * 0.25 + (z > 60 && z < 70 ? 2.5 * ((z - 60) / 10) ** 1.8 : 0);
const LAND = [
  { name: "snowmobile", make: (o) => createSled(o), step: stepSled, thr: 1 },
  { name: "mountain bike", make: (o) => createBike(o), step: stepBike, thr: 0 },
  { name: "motorbike", make: (o) => createBike({ ...o, spec: MOTO }), step: stepBike, thr: 0.5 },
  { name: "ATV", make: (o) => createAtv(o), step: stepAtv, thr: 0.5 },
];
const ground = (heightAt) => ({ heightAt, surfaceAt: () => "trail", blocked: () => false, powderAt: () => 0 });

test("planted: down a steep, uneven face every vehicle keeps to the ground (no air, its height the ground's), and still flies off a real kicker", () => {
  for (const V of LAND) {
    const env = ground(faceted), h = V.make({ x: 3, z: 0, y: faceted(3, 0), yaw: 0 });
    (h.vz = 8), (h.vy = -8 * 0.65); // (already going down it)
    let airs = 0, airT = 0, off = 0, top = 0;
    for (let t = 0; t < 12; t += 1 / 60) {
      for (const e of V.step(h, 1 / 60, { thr: V.thr, steer: 0 }, env)) if (e.type === "air") airs++;
      if (h.air) airT += 1 / 60;
      off = Math.max(off, h.y - faceted(h.x, h.z));
      top = Math.max(top, Math.hypot(h.vx, h.vz));
    }
    assert.ok(top > 15, `${V.name}: it got going (${top.toFixed(0)} m/s)`);
    assert.deepEqual([airs, airT], [0, 0], `${V.name}: ${airs} airs, ${airT.toFixed(1)} s off the ground down the face`);
    assert.ok(off < 0.05, `${V.name}: never more than ${off.toFixed(2)} m over the ground`);
    // off a kicker at speed: a real jump
    const k = V.make({ x: 0, z: 0, y: 0, yaw: 0 });
    k.vz = 16;
    const ev = [];
    for (let t = 0; t < 8 && !ev.some((e) => e.type === "land" || e.type === "crash"); t += 1 / 60) ev.push(...V.step(k, 1 / 60, { thr: 0, steer: 0 }, ground(kicker)));
    const land = ev.find((e) => e.type === "land");
    assert.ok(ev.some((e) => e.type === "air") && land?.air > 0.6, `${V.name}: off the kicker: ${land?.air?.toFixed(2)} s of air`);
  }
});

test("planted: a landing on a slope rides on down it (no bounce back off), and a pop is still a pop", () => {
  const slope = (x, z) => -z * 0.8; // (39°)
  for (const V of LAND) {
    const h = V.make({ x: 0, z: 0, y: 3, yaw: 0 });
    Object.assign(h, { vz: 14, vy: -6, air: true, airT: 0.5 });
    airReset(h);
    const ev = [];
    let after = 0;
    for (let t = 0; t < 4; t += 1 / 60) {
      ev.push(...V.step(h, 1 / 60, { thr: 0, steer: 0 }, ground(slope)));
      if (ev.some((e) => e.type === "land") && h.air) after += 1 / 60;
    }
    assert.equal(ev.filter((e) => e.type === "land").length, 1, `${V.name}: one landing`);
    assert.ok(!ev.some((e) => e.type === "crash") && ev.filter((e) => e.type === "air").length === 0 && after === 0, `${V.name}: down, and it stays down`);
    // a pop off the flat: up, and down again
    const p = V.make({});
    p.vz = 9;
    const hop = [];
    for (let t = 0; t < 3; t += 1 / 60) hop.push(...V.step(p, 1 / 60, { thr: 0, steer: 0, hop: t > 0.2 && t < 0.25 }, ground(() => 0)));
    assert.deepEqual(hop.filter((e) => e.type === "air" || e.type === "land").map((e) => e.type), ["air", "land"], `${V.name}: a pop`);
  }
});

test("a jet ski rides the waves on its float: over chop at speed it stays on the water; a real crest or a ramp still throws it", () => {
  const chop = { surfaceAt: (x, z) => 0.25 * Math.sin(z * 0.9) + 0.15 * Math.sin(x * 0.7 + z * 0.4), blocked: () => false, ramps: [], buoys: [] };
  const h = createHull({ y: 0 });
  let airs = 0;
  for (let t = 0; t < 14; t += 1 / 60) for (const e of stepHull(h, 1 / 60, { thr: 1, steer: 0, sport: true }, chop)) if (e.type === "air") airs++;
  assert.ok(Math.hypot(h.vx, h.vz) > 20 && airs === 0, `${airs} airs over the chop at ${Math.hypot(h.vx, h.vz).toFixed(0)} m/s`);
  const swell = { ...chop, surfaceAt: (x, z) => 1.6 * Math.sin(z * 0.22) };
  const s = createHull({ y: 0 });
  let big = 0;
  for (let t = 0; t < 14; t += 1 / 60) for (const e of stepHull(s, 1 / 60, { thr: 1, steer: 0, sport: true }, swell)) if (e.type === "air") big++;
  assert.ok(big > 0, "a big swell at speed still launches it");
});
