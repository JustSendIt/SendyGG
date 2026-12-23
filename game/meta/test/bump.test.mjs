// Vehicles bumping into each other (public/js/meta/bump.js): every Send Jet Ski and Send Snowmobile is solid to every
// other; two that meet are pushed apart and trade momentum by their masses, a blow off the middle turns one, one in
// the air passes over another, another rider's vehicle is moved by their own screen, a head-on at speed throws you off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUMP, bump, capsuleOf, contact, createBumps } from "../../public/js/meta/bump.js";
import { createSled, stepSled } from "../../public/js/meta/sled/physics.js";

const body = (kind, o = {}) => ({ kind, moves: true, h: { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, r: 0, ...o } });
const mass = (kind) => BUMP.shapes[kind].mass;

test("bump: a vehicle is a capsule as long and wide as it's drawn; apart, or one well over another, they don't touch", () => {
  const c = capsuleOf("jet", 0, 0, 0);
  assert.ok(Math.abs(c.bz - c.az + 2 * c.r - 3.67) < 0.05 && Math.abs(2 * c.r - 1.36) < 0.01, "a jet ski: 3.7 m by 1.4 m");
  const s = capsuleOf("sled", 0, 0, Math.PI / 2);
  assert.ok(Math.abs(s.bx - s.ax + 2 * s.r - 3.31) < 0.05 && Math.abs(s.az - s.bz) < 1e-9, "a sled, turned: along x");
  const a = { kind: "sled", x: 0, y: 0, z: 0, yaw: 0 };
  assert.equal(contact(a, { kind: "sled", x: 1.3, y: 0, z: 0, yaw: 0 }), null, "side by side, a hand apart");
  assert.ok(contact(a, { kind: "sled", x: 1.1, y: 0, z: 0, yaw: 0 }), "side by side, touching");
  assert.ok(contact(a, { kind: "jet", x: 0, y: 0, z: 3.5, yaw: 0 }), "nose to tail, touching");
  assert.equal(contact(a, { kind: "sled", x: 0, y: BUMP.high + 0.1, z: 0, yaw: 0 }), null, "one in the air over the other passes");
  assert.equal(contact(a, { kind: "sled", x: 40, y: 0, z: 0, yaw: 0 }), null);
  // a mountain bike: its own narrow capsule; unknown kinds (vehicles yet to come) are solid too
  assert.ok(contact(a, { kind: "bike", x: 0.9, y: 0, z: 0, yaw: 0 }) && !contact(a, { kind: "bike", x: 1.0, y: 0, z: 0, yaw: 0 }), "a bike beside a sled");
  assert.ok(contact(a, { kind: "kart", x: 1, y: 0, z: 0, yaw: 0 }));
});

test("bump: a head-on between two on this screen pushes them apart and keeps their momentum; a bounce, not a stick", () => {
  const a = body("sled", { z: -1.6, vz: 12 }), b = body("jet", { z: 1.6, yaw: Math.PI, vz: -6 });
  const p0 = mass("sled") * 12 + mass("jet") * -6;
  const r = bump(a, b);
  assert.ok(r && Math.abs(r.hit - 18) < 1e-9, `closing at ${r?.hit} m/s`);
  const p1 = mass("sled") * a.h.vz + mass("jet") * b.h.vz;
  assert.ok(Math.abs(p1 - p0) < 1e-6, "momentum kept");
  assert.ok(b.h.vz - a.h.vz > 0 && Math.abs((b.h.vz - a.h.vz) / 18 - BUMP.restitution) < 1e-9, "they part at the bounce's share of the closing speed");
  assert.equal(contact({ kind: "sled", ...a.h }, { kind: "jet", ...b.h }), null, "no longer overlapping");
  // parting already: pushed apart, no blow
  const c = body("sled", { z: -1.6, vz: -2 }), d = body("sled", { z: 1.6 });
  assert.equal(bump(c, d).hit, 0);
  assert.equal(c.h.vz, -2);
});

test("bump: another rider's vehicle is moved by their own screen; here only yours gives way, by the blow both would feel", () => {
  const me = body("sled", { z: -1.6, vz: 10 }), them = { ...body("sled", { z: 1.6 }), moves: false };
  bump(me, them);
  assert.deepEqual([them.h.x, them.h.z, them.h.vx, them.h.vz], [0, 1.6, 0, 0], "theirs untouched");
  // (equal masses: yours keeps what the blow between the two leaves it; theirs gets the rest on their own screen)
  assert.ok(Math.abs(me.h.vz - (10 - ((1 + BUMP.restitution) * 10) / 2)) < 1e-9, `yours slowed to ${me.h.vz.toFixed(2)} m/s`);
  assert.equal(contact({ kind: "sled", ...me.h }, { kind: "sled", ...them.h }), null, "and out of it");
  // their speed counts: they drive into you as you sit still
  const still = body("jet", { z: -1.6 }), into = { ...body("jet", { z: 1.6, yaw: Math.PI, vz: -9 }), moves: false };
  assert.ok(bump(still, into).hit > 8 && still.h.vz < -4, "knocked back by them");
});

test("bump: a blow off the middle turns it the way it was hit; dead centre it doesn't", () => {
  // a sled running into the front right corner of a parked one (+x is its right as it faces +z... a right turn lowers yaw)
  const parked = body("sled", { x: 0, z: 0 }), hitter = body("sled", { x: 1.1, z: -0.2, yaw: Math.PI / 2, vx: -8 });
  hitter.h.x = 1.15;
  hitter.h.z = 0.9; // hits its nose from its +x side
  bump(hitter, parked);
  assert.ok(parked.h.vx < 0 && parked.h.r < 0, `shoved toward -x, its nose swung toward -x (r ${parked.h.r.toFixed(2)})`);
  const a = body("sled", { z: -1.6, vz: 10 }), b = body("sled", { z: 1.6 });
  bump(a, b);
  assert.ok(Math.abs(a.h.r) < 1e-9 && Math.abs(b.h.r) < 1e-9, "head on, no turn");
});

test("bump: the registry has every vehicle; a sled run into a parked one knocks it sliding on, a head-on at speed is a crash", () => {
  const env = { heightAt: () => 0, blocked: () => false, powderAt: () => 0, rng: () => 0.5 };
  const bumps = createBumps();
  const mine = createSled({ z: 0 }), parked = createSled({ z: 9 });
  parked.rider = false;
  bumps.add(() => [{ kind: "sled", h: mine, moves: true }, { kind: "sled", h: parked, moves: true }]);
  assert.equal(bumps.all().length, 2);
  let hits = [];
  for (let t = 0; t < 4 && !hits.length; t += 1 / 60) {
    stepSled(mine, 1 / 60, { thr: 0.25 }, env);
    hits = bumps.hit({ kind: "sled", h: mine });
  }
  assert.ok(hits.length && hits[0].hit > 3 && hits[0].hit < BUMP.crash, `into it at ${hits[0]?.hit.toFixed(1)} m/s`);
  assert.ok(parked.vz > 3, `knocked on at ${parked.vz.toFixed(1)} m/s`);
  const z0 = parked.z;
  for (let t = 0; t < 1; t += 1 / 60) stepSled(parked, 1 / 60, { thr: 0 }, env);
  assert.ok(parked.z > z0 + 1, "it slides on");
  for (let t = 0; t < 25; t += 1 / 60) stepSled(parked, 1 / 60, { thr: 0 }, env); // (coasting on packed snow)
  assert.ok(Math.hypot(parked.vx, parked.vz) < 0.05, "and stops");
  // head on, both flat out: hard enough to throw you
  const a = body("sled", { z: -1.6, vz: 25 }), b = body("sled", { z: 1.6, yaw: Math.PI, vz: -25 });
  assert.ok(bump(a, b).hit > BUMP.crash);
});
