// The Send Sky Circuit (public/js/meta/circuit/: track.js, cars.js, physics.js; game/meta/circuit.mjs): the track
// clear of everything it passes (the islands, Send Sports' stadium islands, the mountains' shore, the clouds, the Sky
// Gondolas' ropes), the ten cars (original names, codes the world knows), their physics against real cars' numbers
// (off the line, flat out, braking, cornering, a drift, nitro, the barriers, a lap of the track for every car), and the
// server's half: laps timed from kept moves (a flying lap, the sectors, too fast, off the track, out of the car, a warp),
// a car's speed allowed only on the circuit, the car on the card, a race (the grid, the lights, a jump start, results)
// and the board.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CIRCUIT, CIRCUIT_REGION, ITEM_IDS, KIT, POINTS, TRACK, bearingOf, crossAt } from "../../public/js/meta/circuit/track.js";
import { CARS, CAR_ANIM, CAR_VMAX, MODS, PAINTS, carById, carCode, cleanCar, cleanMods } from "../../public/js/meta/circuit/cars.js";
import { NPC_LEVEL_IDS, createDriver, npcInput, npcLineup, refLap } from "../../public/js/meta/circuit/npc.js";
import * as THREE from "three";
import { carModel, carSkin } from "../../public/js/meta/circuit/model.js";
import { liteOf } from "../../public/js/meta/stream.js";
import { DRIFT, PHYS, autopilot, createCar, dragOf, lockOf, placeCar, speeds, steerKeys, stepCar } from "../../public/js/meta/circuit/physics.js";
import { mountainsOf } from "../../public/js/meta/ski/resort.js";
import { STADIUMS as SPORTS } from "../../public/js/meta/sports/stadiums.js";
import { loadSky } from "../rings.mjs";
import { LAP, RACE, createCircuit } from "../circuit.mjs";
import { ANIMS, createWorld } from "../world.mjs";
import { clockAt, fakeFacts, fakeSessions, fakeSocket, reqAs, store } from "./helpers.mjs";
import { CAST } from "../cast.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const T = TRACK;
const STEP = 1000 / 15;

// --- the track --------------------------------------------------------------------------------------------------------
test("track: a closed loop of about 3.5 km all the way round the world, in the sea between the stadiums and the shore, its corners and banks a real circuit's", () => {
  assert.ok(T.length > 3200 && T.length < 3900, `${T.length.toFixed(0)} m`);
  assert.ok(Math.hypot(T.X[0] - T.X[T.N - 1], T.Z[0] - T.Z[T.N - 1]) < T.step * 1.5, "closed");
  // all the way round: every bearing passed
  const seen = new Set();
  for (let i = 0; i < T.N; i++) seen.add(Math.floor(bearingOf(T.X[i], T.Z[i])[0] / 10));
  assert.equal(seen.size, 36);
  assert.deepEqual(CIRCUIT.center, [(SKY.doc.bounds[0] + SKY.doc.bounds[2]) / 2, (SKY.doc.bounds[1] + SKY.doc.bounds[3]) / 2]);
  let minR = Infinity;
  for (let i = 0; i < T.N; i++) {
    const [, r] = bearingOf(T.X[i], T.Z[i]);
    assert.ok(r > 480 && r < 600, `sample ${i} at ${r.toFixed(0)} m from the middle`);
    minR = Math.min(minR, 1 / Math.max(1e-6, Math.abs(T.K[i])));
    assert.ok(Math.abs(T.bank[i]) <= CIRCUIT.bankMax + 1e-9);
  }
  assert.ok(minR > 65 && minR < 90, `the tightest corner: ${minR.toFixed(0)} m`);
  assert.equal(CIRCUIT.width, 34, "room for eight cars side by side, a mistake, the crates and pads");
  assert.ok(POINTS.every(([b, r]) => b >= 0 && b < 360 && r > 480 && r < 600));
});

test("track: clear of the islands, Send Sports' stadium islands and the mountains' shore; under the low clouds; well up where the Sky Gondolas cross high over it", () => {
  const [bx0, bz0, bx1, bz1] = SKY.doc.bounds;
  // (Send Sports' stadium islands: centre and radius, sports/stadiums.js)
  const STADIUMS = SPORTS.map((st) => [st.at[0], st.at[1], st.R]);
  assert.equal(STADIUMS.length, 9);
  for (let i = 0; i < T.N; i += 2) {
    const x = T.X[i], z = T.Z[i];
    const dx = Math.max(bx0 - x, 0, x - bx1), dz = Math.max(bz0 - z, 0, z - bz1);
    assert.ok(Math.hypot(dx, dz) > 150, "well clear of the islands' bounds");
    for (const [sx, sz, R] of STADIUMS) assert.ok(Math.hypot(x - sx, z - sz) - R - T.half > 40, `40 m clear of the stadium at ${sx},${sz}`);
    // the sea under the deck and the barriers' feet, both sides: no mountain comes up through it
    const f = T.at(i * T.step, {});
    for (const o of [-T.half - 8, 0, T.half + 8]) assert.ok(M.heightAt(f.x + f.rx * o, f.z + f.rz * o) < -2, `land under the deck at ${i}`);
    // under the low clouds' base (sky.json clouds.layers[0].y[0]) with a car and a gantry on it
    assert.ok(T.Y[i] > 25 && T.Y[i] + 11 < SKY.doc.clouds.layers[0].y[0], `deck at ${T.Y[i].toFixed(1)} m`);
  }
  // each Sky Gondola line crosses the track on its way down to its dock 660 m out, its cabins high over the deck
  // (ski.test.mjs holds them 8 m and more over it: ski/resort.js TRACK_CLEAR, overTrack); here the deck is well up there
  for (const A of M.areas) {
    const g = A.spots.gondola, [b] = bearingOf(g.x, g.z);
    let best = null;
    for (let i = 0; i < T.N; i++) {
      const d = Math.abs(((bearingOf(T.X[i], T.Z[i])[0] - b + 540) % 360) - 180);
      if (!best || d < best.d) best = { d, y: T.Y[i] };
    }
    assert.ok(best.y >= 28, `${A.id}'s line crosses the deck at ${best.y.toFixed(1)} m`);
  }
});

test("track: 16 gates evenly round it, the start on the main straight, eight grid boxes behind the line, the garage's apron off the straight with its exit on it", () => {
  assert.equal(T.gates.length, CIRCUIT.gates);
  T.gates.forEach((g, k) => assert.ok(Math.abs(g.s - (k * T.length) / CIRCUIT.gates) < 1e-6));
  assert.ok(Math.abs(bearingOf(T.X[0], T.Z[0])[0] - CIRCUIT.start) < 1.5);
  assert.equal(T.bank[0], 0, "flat on the straight");
  assert.equal(T.grid.length, 8);
  for (const g of T.grid) {
    assert.ok(g.s > T.length - 80, "behind the line");
    assert.equal(T.deckAt(g.x, g.z, -1, {}).on, "deck");
  }
  const ap = T.apron;
  assert.ok(ap.s0 < ap.gap[0] && ap.gap[1] < ap.s1);
  assert.equal(T.deckAt(T.exit.x, T.exit.z, -1, {}).on, "apron");
  assert.equal(T.wallAt((ap.gap[0] + ap.gap[1]) / 2, ap.side * T.half), null, "the apron's gap is open");
  assert.notEqual(T.wallAt(ap.s0 - 50, ap.side * T.half), null);
  // a gate crossed: a line across the deck, past both barriers
  const g = T.gates[5], f = T.at(g.s, {});
  assert.ok(crossAt([f.x - f.fx * 2, f.z - f.fz * 2], [f.x + f.fx * 2, f.z + f.fz * 2], g.a, g.b) > 0);
  assert.ok(crossAt([f.x + f.rx * (T.half + 2) - f.fx * 2, f.z + f.rz * (T.half + 2) - f.fz * 2], [f.x + f.rx * (T.half + 2) + f.fx * 2, f.z + f.rz * (T.half + 2) + f.fz * 2], g.a, g.b) > 0);
});

// --- the cars ---------------------------------------------------------------------------------------------------------
test("cars: seventeen originals (the Send Driftline first: the default; the first eleven where they always were, for the saves), Send names and no maker's, a class each; a choice is cleaned; their codes are the world's last", () => {
  assert.equal(CARS.length, 17);
  assert.deepEqual(CARS.slice(0, 11).map((c) => c.id), ["driftline", "nightfall", "razor", "quadrocket", "voltage", "longsend", "sendster", "sector", "pulse", "ember", "orbit"]);
  assert.equal(new Set(CARS.map((c) => c.id)).size, 17);
  const marks = /lambo|lamborghini|bugatti|ferrari|mclaren|porsche|koenigsegg|pagani|aston|rimac|chiron|veyron|huracan|aventador|countach|senna|laferrari|enzo|zonda|jesko|nevera|corvette|viper|mustang|gt-?r\b|nissan|240\s?sx|silvia|s1[345]\b|toyota|supra|mazda|rx-?7|honda|subaru|audi|bmw|mercedes|amg|maserati|lotus|tesla|ford|chevrolet|dodge|rolls|bentley|jaguar/i;
  for (const c of CARS) {
    assert.match(c.name, /Send/);
    assert.doesNotMatch(`${c.name} ${c.blurb} ${c.cls}`, marks, c.name);
    assert.ok(c.cls && c.blurb && c.look && c.engine);
    assert.ok(c.paint >= 0 && c.paint < PAINTS.length);
  }
  const v = CARS.find((c) => c.id === "voltage");
  assert.deepEqual(cleanCar({ id: "voltage", paint: 3 }), { id: "voltage", paint: 3, mods: cleanMods(null, v) });
  assert.deepEqual(cleanCar({ id: "nope", paint: 99 }), { id: CARS[0].id, paint: CARS[0].paint, mods: cleanMods(null, CARS[0]) });
  assert.deepEqual(cleanCar(null), cleanCar({ id: "driftline" }));
  assert.deepEqual([CAR_ANIM.drive, CAR_ANIM.nitro, CAR_ANIM.air, CAR_ANIM.drift].map((a) => ANIMS[a]), ["car", "carNitro", "carAir", "carDrift"]);
  assert.equal(ANIMS[CAR_ANIM.drift + 1], "swing", "the last vehicle codes in the server's list: the fight's follow them (js/meta/combat/core.js FIGHT_ANIM)");
  assert.ok(carCode(66) && carCode(69) && !carCode(65) && !carCode(70));
});

test("the Pit Stop's mods: every one checked (an index in its list, a flag, a race number 0–99), every car fully kitted from the factory, and every option of every mod builds", () => {
  const d = cleanMods({ wheels: 0, kit: 2, wing: 4, glow: 3, livery: 3, number: 42, canards: true, scoop: 0, flames: 1, finish: 3, tint: 2, rimColor: 2 }, CARS[1]);
  assert.deepEqual(d, { finish: 3, wheels: 0, rimColor: 2, kit: 2, wing: 4, glow: 3, tint: 2, livery: 3, number: 42, canards: 1, scoop: 0, flames: 1 });
  const bad = cleanMods({ wheels: 99, kit: -1, wing: 1.5, glow: "x", livery: null, number: 100, canards: "yes", finish: {} }, CARS[1]);
  const fresh = cleanMods(null, CARS[1]);
  for (const k of ["wheels", "kit", "wing", "glow", "livery", "number", "finish"]) assert.equal(bad[k], fresh[k], k);
  assert.equal(bad.canards, 0);
  for (const c of CARS) {
    const f = cleanMods(null, c);
    assert.ok(f.kit >= 1 && f.glow > 0 && f.livery > 0 && f.canards === 1 && f.flames === 1, `${c.id} fully kitted out of the factory`);
  }
  const dl = cleanMods(null, CARS[0]);
  assert.equal(dl.kit, 2, "the Driftline: widebody");
  assert.equal(MODS.wheels[dl.wheels], "Deep dish");
  // every option builds, on two cars (a front-engined coupé, a mid-engined hypercar); a car's flames come with the mod
  for (const id of ["driftline", "nightfall"]) {
    for (const k of ["finish", "wheels", "rimColor", "kit", "wing", "glow", "tint", "livery"])
      for (let i = 0; i < MODS[k].length; i++) assert.ok(carModel(id, 2, { [k]: i }).userData.body, `${id} ${k} ${i}`);
    assert.equal(carModel(id, 0, { flames: 0 }).userData.flames.length, 0);
    assert.ok(carModel(id, 0, { flames: 1 }).userData.flames.length > 0);
  }
});

test("a car's shape is built once for all its paints: only the paint is another, and a black one with a black roof stays what it was", () => {
  const meshes = (root) => { const out = []; root.traverse((o) => o.isMesh && out.push(o)); return out; };
  const [a, b, own] = [carModel("nightfall", 1), carModel("nightfall", 4), carModel("nightfall", "#123456")].map(meshes);
  assert.ok(a.length > 8 && a.length === b.length && a.length === own.length);
  let painted = 0;
  a.forEach((o, i) => {
    assert.equal(o.geometry === b[i].geometry && o.geometry === own[i].geometry, true, `${o.name}: one shape for all`);
    if (o.material.name !== "CarPaint") return assert.equal(o.material === b[i].material, true, `${o.name}: as it was`);
    painted++;
    assert.deepEqual([o, b[i], own[i]].map((x) => `#${x.material.color.getHexString()}`), [PAINTS[1].c, PAINTS[4].c, "#123456"]);
  });
  assert.ok(painted > 0);
  assert.deepEqual([carModel("nightfall", 1).userData.color, carModel("nightfall", "#123456").userData.color], [PAINTS[1].c, "#123456"]);
  // two-tone, in the very black of its roof: that one's all paint, and the next color's roof is black all the same
  const roofs = (paint) => meshes(carModel("nightfall", paint, { livery: 4, finish: 0 })).filter((o) => o.material.name === "CarPaint").map((o) => o.geometry.attributes.position.count).join();
  const black = roofs("#0d0d12"), red = roofs("#ff0000");
  assert.notEqual(black, red), assert.equal(roofs("#00ff00"), red);
});

test("fronts: every car's nose ahead of its front wheels is skin facing out all round (no fold, no trench along a corner, no face inside out); a stand-in of the car is drawn from the same front", () => {
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), c = new THREE.Vector3();
  const key = (v) => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
  for (const S of CARS) {
    const skin = carSkin(S.id), zArch = S.a + S.look.rimR[0] + 0.075, zNose = S.a + S.look.fo; // (the front arch's leading edge, the nose's tip)
    // a point inside the nose under each triangle's own section (low on the middle line, never in the face's last 35 cm):
    // the skin round it all faces away from it (the wings' tops sloping in to the bonnet's valley too)
    const inside = new THREE.Vector3();
    let count = 0;
    for (const name of ["shell", "face"]) {
      const g = skin.getObjectByName(name).geometry, p = g.attributes.position, ix = g.index;
      for (let k = 0; k < ix.count; k += 3) {
        A.fromBufferAttribute(p, ix.getX(k)), B.fromBufferAttribute(p, ix.getX(k + 1)), C.fromBufferAttribute(p, ix.getX(k + 2));
        if (name === "shell" && Math.min(A.z, B.z, C.z) < zArch) continue;
        n.subVectors(B, A).cross(e.subVectors(C, A));
        if (n.lengthSq() < 1e-14) continue;
        c.copy(A).add(B).add(C).divideScalar(3);
        inside.set(0, 0.2, Math.min(c.z, zNose - 0.35));
        assert.ok(n.dot(e.subVectors(c, inside)) > 0, `${S.id}: the ${name} faces in at ${key(c)}`);
        count++;
      }
    }
    assert.ok(count > 1000, `${S.id}: its nose checked (${count} triangles)`);
    // a stand-in of the car as it's drawn (stream.js liteOf: the garage's, past 110 m) has every point of that face
    const lite = liteOf(carModel(S.id)), have = new Set(), v = new THREE.Vector3();
    lite.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) have.add(key(v.fromBufferAttribute(p, i)));
    });
    skin.updateMatrixWorld(true);
    const face = skin.getObjectByName("face"), fp = face.geometry.attributes.position;
    for (let i = 0; i < fp.count; i++) assert.ok(have.has(key(v.fromBufferAttribute(fp, i).applyMatrix4(face.matrixWorld))), `${S.id}: the stand-in's face is the car's`);
  }
});

test("fronts: every car's front is a normal one, neither concave nor domed: ahead of the windscreen every section is flat across (its middle the highest, its corners level with it within 2.5 cm, its top turning only one way) and the bonnet's middle line only bends down to the nose", () => {
  for (const S of CARS) {
    const L = S.look, c1 = L.cab + L.cabL / 2, zArch = S.a + L.rimR[0] + 0.075;
    const p = carSkin(S.id).getObjectByName("shell").geometry.attributes.position, n = 97, M = Math.floor(p.count / n), NH = (M + 2) / 2;
    const mid = [];
    for (let i = 0; i < n; i++) {
      if (i / 96 < c1 + 0.01) continue;
      const P = [];
      for (let j = 0; j < NH; j++) P.push([p.getX(i * M + j), p.getY(i * M + j), p.getZ(i * M + j)]);
      const top = P[NH - 1];
      for (const q of P) assert.ok(q[1] <= top[1] + 0.001, `${S.id}: at t ${(i / 96).toFixed(2)} the body stands ${((q[1] - top[1]) * 100).toFixed(1)} cm over the bonnet's middle (a valley)`);
      const xw = Math.max(...P.map((q) => q[0])), corner = Math.max(...P.filter((q) => q[0] > 0.85 * xw).map((q) => q[1]));
      assert.ok(top[1] - corner < 0.025, `${S.id}: at t ${(i / 96).toFixed(2)} its corners sit ${((top[1] - corner) * 100).toFixed(1)} cm under its middle (a dome)`);
      mid.push(top);
      if (P[0][2] < zArch) continue; // (over the wheel the arch's opening is cut into the side)
      // from the widest point over the top to the middle (x falling) it turns only left
      let iw = 0;
      P.forEach((q, j) => q[0] > P[iw][0] + 1e-6 && (iw = j));
      const U = P.slice(iw).filter((q, j, A) => j === 0 || Math.hypot(q[0] - A[j - 1][0], q[1] - A[j - 1][1]) > 1e-5);
      for (let j = 1; j < U.length - 1; j++) {
        const [a, b, c] = [U[j - 1], U[j], U[j + 1]];
        const turn = Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
        assert.ok(turn > -0.01, `${S.id}: at t ${(i / 96).toFixed(2)} its top dips ${((-turn * 180) / Math.PI).toFixed(1)}° at (${b[0].toFixed(2)}, ${b[1].toFixed(3)})`);
      }
    }
    assert.ok(mid.length > 10, `${S.id}: its bonnet checked`);
    for (let k = 1; k < mid.length - 1; k++) {
      const [a, b, c] = [mid[k - 1], mid[k], mid[k + 1]];
      const bend = ((c[1] - b[1]) / (c[2] - b[2]) - (b[1] - a[1]) / (b[2] - a[2])) / ((c[2] - a[2]) / 2);
      assert.ok(bend < 0.02, `${S.id}: its bonnet scoops (${bend.toFixed(2)}/m) at z ${b[2].toFixed(2)}`);
    }
  }
});

// --- the physics ------------------------------------------------------------------------------------------------------
const FLAT = { half: 1e6, apron: { side: 1, s0: -1, s1: -1, gap: [-1, -1], depth: 0 }, deckAt(x, z, hint, o) { Object.assign(o, { i: 0, on: "deck", y: 0, s: z, off: -x, bank: 0, grade: 0, yaw: 0, fx: 0, fz: 1, rx: -1, rz: 0 }); return o; }, wallAt: () => null };
const run = (c, secs, inp, env = FLAT) => {
  const ev = [];
  for (let t = 0; t < secs; t += 1 / 60) ev.push(...stepCar(c, 1 / 60, typeof inp === "function" ? inp(c) : inp, env));
  return ev;
};

test("physics: every car off the line, flat out and on the brakes as its class does (0–100 km/h in 2–5 s, its top speed, 100–0 in 25–45 m)", () => {
  for (const S of CARS) {
    const c = createCar(S, {});
    let t100 = 0;
    for (let t = 0; t < 8 && !t100; t += 1 / 60) (stepCar(c, 1 / 60, { thr: 1 }, FLAT), speeds(c).kmh >= 100 && (t100 = t));
    assert.ok(t100 > 2 && t100 < 5, `${S.id}: 0–100 in ${t100.toFixed(2)} s`);
    run(c, 70, { thr: 1 });
    const top = speeds(c).kmh;
    assert.ok(Math.abs(top - S.top) / S.top < 0.06, `${S.id}: ${top.toFixed(0)} km/h flat out (${S.top})`);
    const b = createCar(S, {});
    b.vz = 100 / 3.6;
    let d = 0;
    for (let i = 0; i < 1200 && speeds(b).u > 0.1; i++) {
      const z0 = b.z;
      stepCar(b, 1 / 60, { brake: 1 }, FLAT);
      d += b.z - z0;
    }
    assert.ok(d > 25 && d < 45, `${S.id}: 100–0 in ${d.toFixed(1)} m`);
    assert.ok(dragOf(S) > 0.3 && (S.cda ?? dragOf(S)) < 1.4);
  }
});

test("physics: a corner at the limit holds over 1 g with the car straight-ish; full lock pushes wide, never spins; the handbrake throws it sideways; nitro shoves it past what the tyres could", () => {
  const S = CARS.find((c) => c.id === "nightfall");
  // a steady corner at 25 m/s, a third of the lock
  const c = createCar(S, {});
  c.vz = 25;
  run(c, 6, (k) => ({ thr: speeds(k).u < 25 ? 0.6 : 0, steer: 0.3 }));
  const sp = speeds(c);
  assert.ok((Math.abs(c.r) * sp.u) / PHYS.g > 1.0, `${((Math.abs(c.r) * sp.u) / PHYS.g).toFixed(2)} g`);
  assert.ok(Math.abs(Math.atan2(sp.v, sp.u)) < 0.07, "the body barely slipping");
  // full lock at speed: it runs wide (under its grip) but stays pointing the way it goes
  for (const v0 of [25, 45, 70]) {
    const k = createCar(S, {});
    k.vz = v0;
    run(k, 6, (q) => ({ thr: speeds(q).u < v0 ? 0.6 : 0, steer: 1 }));
    const s2 = speeds(k);
    assert.ok(Math.abs(Math.atan2(s2.v, s2.u)) < 0.2 && s2.u > v0 * 0.6, `${v0} m/s at full lock: ${s2.u.toFixed(1)} along, ${s2.v.toFixed(1)} across`);
  }
  // the handbrake mid-corner: the rear lets go
  const d = createCar(CARS.find((x) => x.id === "ember"), {});
  d.vz = 22;
  run(d, 0.6, { thr: 0.3, steer: 0.6 });
  run(d, 0.7, { steer: 0.6, handbrake: true });
  const s3 = speeds(d);
  assert.ok(Math.abs(Math.atan2(s3.v, Math.abs(s3.u))) > 0.26, `a drift: ${((Math.atan2(s3.v, Math.abs(s3.u)) * 180) / Math.PI).toFixed(0)}°`);
  // nitro: three seconds from 150 km/h, flat out either way
  const lit = createCar(S, {}), plain = createCar(S, {});
  lit.vz = plain.vz = 150 / 3.6;
  run(lit, 3, { thr: 1, boost: true });
  run(plain, 3, { thr: 1 });
  assert.ok(speeds(lit).kmh - speeds(plain).kmh > 25, `nitro: ${speeds(plain).kmh.toFixed(0)} → ${speeds(lit).kmh.toFixed(0)} km/h`);
  const q = createCar(CARS.find((x) => x.id === "quadrocket"), {});
  q.vz = 110;
  run(q, 4, { thr: 1, boost: true });
  assert.ok(Math.hypot(q.vx, q.vz) <= CAR_VMAX + 1e-6, "never past the cap the server allows");
  // full keys at speed: the tightest corner the grip holds, near its limit and no scrubbing slide past it
  for (const v0 of [30, 50, 70]) {
    const k = createCar(S, {});
    k.vz = v0;
    run(k, 5, (q) => ({ thr: speeds(q).u < v0 ? 0.7 : 0, steer: 1 }));
    const s2 = speeds(k), g = (Math.abs(k.r) * s2.u) / PHYS.g;
    assert.ok(g > 1.2 && Math.abs(Math.atan2(s2.v, s2.u)) < 0.12, `${v0} m/s, full keys: ${g.toFixed(2)} g`);
  }
  assert.ok(lockOf(S, 0) > 0.55 && lockOf(S, 60) < 0.2 && lockOf(S, 60) > 0.1, "all the lock at a crawl, the limit's at speed");
  // keys ease the steering in (a tap is a small correction), a stick goes straight through
  let st = 0;
  st = steerKeys(st, 1, 1 / 60, 50);
  assert.ok(st > 0 && st < 0.1, `a tap at speed: ${st.toFixed(3)}`);
  for (let i = 0; i < 60; i++) st = steerKeys(st, 1, 1 / 60, 50);
  assert.equal(st, 1);
  assert.equal(steerKeys(0.2, 0.6, 1 / 60, 50), 0.6);
  // backing up: S held at a stop
  const r = createCar(S, {});
  run(r, 2, { brake: 1 });
  assert.ok(speeds(r).u < -1 && r.gear === -1, "reverse");
});

test("physics: a drift (physics.js DRIFT; no key feeds it since 2026-12-02) — every car swings its nose into a turn that way, the fronts countersteered, held at 20–40° and slower than the grip; let go it straightens, the other way catches it; never from a crawl, never past the brakes, never a spin", () => {
  const flat = { deckAt: (x, z, h, o) => Object.assign(o, { on: true, i: -1, y: 0, bank: 0, grade: 0, fx: 0, fz: 1, rx: -1, rz: 0 }), apron: {}, half: 1e9 };
  const dt = 1 / 60, deg = (r) => (r * 180) / Math.PI, beta = (c) => deg(Math.atan2(speeds(c).v, Math.abs(speeds(c).u)));
  const at = (S, u) => {
    const c = createCar(S, {});
    for (let t = 0; speeds(c).u < u && t < 20; t += dt) stepCar(c, dt, { thr: 1, steer: 0 }, flat);
    return c;
  };
  for (const S of CARS) {
    for (const dir of [1, -1]) {
      const c = at(S, 30), y0 = c.yaw, grip = at(S, 30);
      let most = 0, spun = false, wheels = 0;
      for (let i = 0; i < 150; i++) {
        stepCar(c, dt, { thr: 0.6, steer: dir, drift: i === 0 ? dir : 0 }, flat);
        stepCar(grip, dt, { thr: 0.6, steer: 0 }, flat); // (the same car on the same throttle, straight on its grip)
        most = Math.max(most, -dir * beta(c)); // (+: the nose into the turn, the tail out the other way)
        if (i > 60) wheels = Math.min(wheels, dir * c.steer); // (countersteered: the fronts pointed out of the turn)
        if (speeds(c).u < 0) spun = true;
      }
      const held = -dir * beta(c), turned = -dir * deg(c.yaw - y0) * 1; // (yaw falls turning right)
      assert.equal(c.drift, dir, `${S.id} ${dir}: still drifting`);
      assert.ok(held > 20 && held < 40 && most < 45, `${S.id} ${dir}: held at ${held.toFixed(0)}° (most ${most.toFixed(0)}°)`);
      assert.ok(turned > 30, `${S.id} ${dir}: turned ${turned.toFixed(0)}° that way`);
      assert.ok(wheels < -0.05, `${S.id} ${dir}: countersteered ${deg(wheels).toFixed(0)}°`);
      const vd = Math.hypot(c.vx, c.vz), vg = Math.hypot(grip.vx, grip.vz);
      assert.ok(vd < vg * 0.95, `${S.id} ${dir}: slower than on the grip (${vd.toFixed(1)} against ${vg.toFixed(1)} m/s)`);
      // let go: straight again within a second and a half
      for (let i = 0; i < 90; i++) stepCar(c, dt, { thr: 0.5, steer: 0 }, flat), speeds(c).u < 0 && (spun = true);
      assert.equal(c.drift, 0);
      assert.ok(Math.abs(beta(c)) < 2 && !spun, `${S.id} ${dir}: straight after (${beta(c).toFixed(1)}°), never spun`);
      // the catch: the other way ends it at once
      const k = at(S, 30);
      stepCar(k, dt, { thr: 0.6, steer: dir, drift: dir }, flat);
      for (let i = 0; i < 40; i++) stepCar(k, dt, { thr: 0.6, steer: dir }, flat);
      stepCar(k, dt, { thr: 0.6, steer: -dir }, flat);
      assert.equal(k.drift, 0, `${S.id} ${dir}: caught`);
    }
    // never from a crawl (under DRIFT.minU), and the brakes end one
    const slow = at(S, DRIFT.minU - 3);
    stepCar(slow, dt, { thr: 0.5, steer: 1, drift: 1 }, flat);
    assert.equal(slow.drift, 0, `${S.id}: no drift at ${speeds(slow).u.toFixed(1)} m/s`);
    const b = at(S, 30);
    stepCar(b, dt, { thr: 0.6, steer: 1, drift: 1 }, flat);
    assert.equal(b.drift, 1);
    stepCar(b, dt, { thr: 0, brake: 1, steer: 1 }, flat);
    assert.equal(b.drift, 0, `${S.id}: the brakes end it`);
  }
  // a drift on the circuit itself, off the autopilot's line into the way it turns: on the deck, round, no spin
  const f = T.at(T.length - 30, {});
  const c = createCar(CARS[0], { x: f.x, y: f.y, z: f.z, yaw: f.yaw });
  for (let i = 0; i < 60 * 12; i++) stepCar(c, dt, autopilot(c, T), T);
  const u0 = speeds(c).u, side = Math.sign(autopilot(c, T).steer) || 1;
  let spun = false, drifted = 0, respawn = 0;
  for (let i = 0; i < 60 * 3; i++) {
    const inp = autopilot(c, T); // (its throttle, at least half of it: the drift's key held all the way)
    const ev = stepCar(c, dt, { thr: Math.max(inp.thr, 0.5), steer: side, drift: i === 0 ? side : 0 }, T);
    respawn += ev.filter((e) => e.type === "respawn").length;
    if (c.drift) drifted += dt;
    if (speeds(c).u < 0) spun = true;
  }
  assert.ok(u0 > DRIFT.minU && drifted > 1 && !spun && !respawn && !c.air, `the circuit: drifted ${drifted.toFixed(1)} s from ${u0.toFixed(0)} m/s, spun ${spun}, respawned ${respawn}`);
});

test("physics: the barriers keep a car on the deck, bouncing it off and scraping it along, the hit told", () => {
  const S = CARS[1], f = T.at(600, {});
  const c = createCar(S, { x: f.x, y: f.y, z: f.z, yaw: f.yaw + 0.5 });
  c.vx = Math.sin(f.yaw + 0.5) * 40;
  c.vz = Math.cos(f.yaw + 0.5) * 40;
  const ev = run(c, 3, { thr: 0.5 }, T);
  assert.ok(ev.some((e) => e.type === "wall" && e.impact > 5), "it hit");
  assert.ok(Math.abs(c.off) < T.half, `still on the deck (${c.off.toFixed(2)})`);
  assert.ok(speeds(c).kmh < 140, "and slower for it");
  assert.equal(c.on, "deck");
});

test("physics: every car laps the circuit on the autopilot, on the deck all the way (never thrown up off it), barely a barrier touched, and over the server's floor", { timeout: 120_000 }, () => {
  for (const S of CARS) {
    const f = T.at(T.length - 30, {});
    const c = createCar(S, { x: f.x, y: f.y, z: f.z, yaw: f.yaw });
    let t = 0, start = null, laps = [], respawn = 0, prev = c.s, air = 0, walls = 0;
    while (t < 400 && laps.length < 1) {
      const ev = stepCar(c, 1 / 60, autopilot(c, T), T);
      t += 1 / 60;
      respawn += ev.filter((e) => e.type === "respawn").length;
      walls += ev.filter((e) => e.type === "wall" && e.impact > 6).length;
      air += c.air ? 1 : 0;
      if (prev > T.length - 60 && c.s < 60) start == null ? (start = t) : (laps.push(t - start), (start = t));
      prev = c.s;
    }
    assert.equal(respawn, 0, `${S.id} stayed on the track`);
    assert.equal(air, 0, `${S.id} never left the deck (its grip with it)`);
    assert.ok(walls <= ((S.lock ?? 1) > 1.2 ? 4 : 2), `${S.id}: ${walls} hard barrier hits`); // (a drift car's loose rear)
    assert.equal(laps.length, 1, `${S.id} lapped`);
    assert.ok(laps[0] * 1000 > LAP.minMs * 1.25 && laps[0] < 100, `${S.id}: ${laps[0].toFixed(1)} s`);
  }
});

test("NPC racers: every level drives the line round on the car physics (on the deck all the way, quicker the harder), and goes round a car in its way", () => {
  const T = TRACK, L = T.length, dt = 1 / 30;
  let r = 7;
  const random = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  /** One lap from the line: its time (s), the furthest off the middle it went (m). */
  const lap = (S, level, cars = () => [], ref = null) => {
    const f = T.at(5, {}), c = createCar(S, { x: f.x, y: f.y, z: f.z, yaw: f.yaw }), d = createDriver(S, level, random, ref, T);
    let t = 0, ran = 0, last = 5, wide = 0, near = Infinity;
    c.s = 5;
    while (ran < L && t < 400) {
      const others = cars(t);
      stepCar(c, dt, npcInput(d, c, T, { t, cars: others, lead: 0 }, dt), T);
      t += dt;
      ran += ((c.s - last + L * 1.5) % L) - L / 2;
      last = c.s;
      wide = Math.max(wide, Math.abs(c.off));
      for (const q of others) near = Math.min(near, Math.hypot(c.x - q.x, c.z - q.z));
      assert.equal(c.on, "deck", `${S.id} on ${level} left the deck at ${Math.round(c.s)} m`);
    }
    return { t, wide, near };
  };
  for (const id of ["nightfall", "sector", "orbit"]) {
    const S = carById(id), times = NPC_LEVEL_IDS.map((lv) => lap(S, lv));
    for (const x of times) assert.ok(x.t > LAP.minMs / 1000 && x.t < 200 && x.wide < T.half, `${id}: ${JSON.stringify(times)}`);
    assert.ok(times[0].t > times[1].t && times[1].t > times[2].t, `${id}: easy, normal, hard ${times.map((x) => x.t.toFixed(1)).join(" > ")}`);
  }
  // racing someone in the slowest car: an easy NPC in the quickest laps well behind that car's best, a hard one close
  const ref = carById("driftline"), best = refLap(ref, T);
  const easy = lap(carById("sector"), "easy", () => [], ref).t, hard = lap(carById("nightfall"), "hard", () => [], ref).t;
  assert.ok(easy > best * 1.08, `easy in the Sector ${easy.toFixed(1)} s against the Driftline's ${best.toFixed(1)} s`);
  assert.ok(hard > best * 0.9 && hard < best * 1.06, `hard in the Nightfall ${hard.toFixed(1)} s against ${best.toFixed(1)} s`);
  // in a box on the grid, brakes held: it stays there (a brake held at a stop is reverse, but not a hold)
  for (const id of ["driftline", "sector"]) {
    const b = T.grid[2], c = createCar(carById(id), { x: b.x, y: b.y, z: b.z, yaw: b.yaw });
    for (let i = 0; i < 30 * 5; i++) stepCar(c, dt, { thr: 0, brake: 1, steer: 0, hold: true }, T);
    assert.ok(Math.hypot(c.x - b.x, c.z - b.z) < 0.3 && c.gear > 0, `${id} held in its box: ${Math.hypot(c.x - b.x, c.z - b.z).toFixed(2)} m, gear ${c.gear}`);
    for (let i = 0; i < 30 * 2; i++) stepCar(c, dt, { thr: 0, brake: 1, steer: 0 }, T);
    assert.ok(c.gear < 0, "(without the hold, the brake at a stop backs it up)");
  }
  // a car stopped in the middle of the line ahead: round it, never into it
  const S = carById("pulse"), at = T.at(KIT.pads[0].s - 120, {});
  const parked = { id: 9, s: at.s, off: 0, u: 0, x: at.x, z: at.z };
  const { near } = lap(S, "hard", () => [parked]);
  assert.ok(near > 2.2, `passed it ${near.toFixed(2)} m off (cars are ~2 m wide)`);
  // a grid's worth: each its own car (not yours), name and race number
  const six = npcLineup(6, random, "driftline");
  assert.equal(new Set(six.map((x) => x.car.id)).size, 6);
  assert.ok(six.every((x) => x.car.id !== "driftline" && x.name && cleanCar(x.car).id === x.car.id));
  assert.equal(new Set(six.map((x) => x.car.mods.number)).size, 6);
});

// --- the server's half --------------------------------------------------------------------------------------------
function setup() {
  const clock = clockAt();
  const s = store(clock);
  const rnd = { v: 0 }; // (the item a crate gives: ITEM_IDS[floor(v × their number)])
  const circuit = createCircuit({ db: s.db, clock, random: () => rnd.v });
  const world = createWorld({ net: "local", sessions: fakeSessions(), facts: fakeFacts(), progress: s.progress, clock, limits: { helloMs: 60_000 }, random: () => 0.5, circuit });
  async function join(account, sAt = T.length - 40, region = CIRCUIT_REGION) {
    const ws = fakeSocket();
    const pl = await world.connect(ws, reqAs(account));
    const f = T.at(sAt, {});
    const p = [f.x, f.y + 0.5, f.z];
    ws.msg({ t: "hello", v: 1, region, p, ry: f.yaw });
    return { ws, pl, at: p, s: sAt };
  }
  /** Drives `who` round the track's line from where it is, `dist` m at `speed` m/s (moves 15 a second), code `a`. */
  function drive(who, dist, speed = 50, a = CAR_ANIM.drive, off = 0) {
    const step = (speed * STEP) / 1000;
    for (let d = 0; d < dist; d += step) {
      who.s = (who.s + step) % T.length;
      const f = T.at(who.s, {});
      who.at = [Math.round((f.x + f.rx * off) * 100) / 100, Math.round((f.y + 0.5) * 100) / 100, Math.round((f.z + f.rz * off) * 100) / 100];
      clock.advance(STEP);
      who.ws.msg({ t: "mv", p: who.at, ry: f.yaw, a });
    }
  }
  return { clock, circuit, world, join, drive, rnd, done: () => (world.stop(), s.close()) };
}
const sentOf = (ws, t) => ws.sent.filter((m) => m.t === t);

test("server: a flying lap is timed from the kept moves, its 16 sectors with it, the next straight after; it goes on the board", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    a.ws.msg({ t: "circuit", k: "car", car: { id: "razor", paint: 2 } });
    w.drive(a, 60); // over the line: the clock starts
    w.drive(a, T.length);
    const lap = sentOf(a.ws, "circuitLap").at(-1);
    assert.ok(lap?.ok, JSON.stringify(lap));
    assert.equal(lap.car, "razor");
    assert.equal(lap.sectors.length, CIRCUIT.gates);
    assert.ok(Math.abs(lap.ms - (T.length / 50) * 1000) < 400, `${lap.ms} ms at 50 m/s`);
    assert.ok(Math.abs(lap.sectors.reduce((x, y) => x + y, 0) - lap.ms) < 16, "the sectors add up to the lap");
    assert.ok(lap.pb && lap.rank === 1);
    // straight into the next: a quicker one
    w.drive(a, T.length, 60);
    const two = sentOf(a.ws, "circuitLap").at(-1);
    assert.ok(two.ok && two.ms < lap.ms && two.pb);
    const b = w.circuit.board();
    assert.equal(b.all[0].account, 7);
    assert.equal(b.all[0].ms, two.ms);
    assert.equal(b.all[0].car, "razor");
    assert.equal(b.cars.razor[0].ms, two.ms);
    assert.equal(b.today[0].ms, two.ms);
    const me = w.circuit.mine(7);
    assert.equal(me.best, two.ms);
    assert.equal(me.laps, 2);
    assert.equal(me.cars.razor, two.ms);
  } finally {
    w.done();
  }
});

test("server: off the track, over a border and back onto it somewhere else: the next lap counts", async () => {
  const w = setup();
  try {
    const a = await w.join(7);
    w.drive(a, 400); // on the track, the lap's clock started
    a.ws.msg({ t: "region", region: "town" }); // a warp off it…
    a.at = [a.at[0], a.at[1] + 30, a.at[2]];
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: 9 });
    const s = T.length * 0.6, f = T.at(s, {}), [x, y, z] = [f.x, f.y + 0.5, f.z]; // …flown round to its far side
    for (let i = 1, n = Math.ceil(Math.hypot(x - a.at[0], z - a.at[2]) / 2), [x0, y0, z0] = a.at; i <= n; i++) {
      w.clock.advance(STEP);
      a.ws.msg({ t: "mv", p: [x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n, z0 + ((z - z0) * i) / n], ry: 0, a: 9 });
    }
    a.s = s;
    a.ws.msg({ t: "region", region: CIRCUIT_REGION }); // onto it: a step
    w.drive(a, T.length * 0.4 + 60);
    w.drive(a, T.length);
    assert.equal(sentOf(a.ws, "err").length, 0);
    const lap = sentOf(a.ws, "circuitLap").at(-1);
    assert.ok(lap?.ok, JSON.stringify(lap));
  } finally {
    w.done();
  }
});

test("server: laps thrown out — too fast for any car, off the deck, out of the car, a warp; a guest's are never timed", async () => {
  const w = setup();
  try {
    const a = await w.join(8);
    a.ws.msg({ t: "circuit", k: "car", car: { id: "voltage" } });
    // a lap at 105 m/s is quicker than LAP.minMs: no time (the world lets the moves through: a car's speed here)
    w.drive(a, 60, 105);
    w.drive(a, T.length, 105);
    let lap = sentOf(a.ws, "circuitLap").at(-1);
    assert.equal(lap.ok, false);
    assert.equal(lap.why, "too fast");
    assert.equal(sentOf(a.ws, "err").filter((e) => e.code === "clamped").length, 0, "never clamped: a car on the circuit may go that fast");
    // off the deck (out past the barrier) mid-lap
    w.drive(a, T.length);
    w.drive(a, 300);
    w.drive(a, 40, 50, CAR_ANIM.drive, T.half + 9);
    lap = sentOf(a.ws, "circuitLap").at(-1);
    assert.equal(lap.why, "off the track");
    // out of the car mid-lap
    w.drive(a, T.length);
    w.drive(a, 200);
    w.drive(a, 10, 4, 1);
    lap = sentOf(a.ws, "circuitLap").at(-1);
    assert.equal(lap.why, "out of the car");
    // a warp mid-lap
    w.drive(a, T.length);
    w.drive(a, 300);
    a.ws.msg({ t: "region", region: CIRCUIT_REGION });
    w.drive(a, 20);
    lap = sentOf(a.ws, "circuitLap").at(-1);
    assert.equal(lap.why, "warped");
    assert.equal(w.circuit.board().all.length, 0);
    // a guest: no laps at all
    const g = await w.join(0);
    w.drive(g, T.length + 120);
    assert.equal(sentOf(g.ws, "circuitLap").length, 0);
  } finally {
    w.done();
  }
});

test("server: a car's moves the network bunched (pairs, a late one, three at once) aren't clamped back; a car past the cap still is; each move's own time goes out", async () => {
  const w = setup();
  try {
    const a = await w.join(11), b = await w.join(12, 200);
    a.ws.msg({ t: "circuit", k: "car", car: { id: "voltage" } });
    w.drive(a, 400, 100); // (at speed: a little time banked)
    // 100 m/s, sent every 1/15 s, landing in twos and threes (a gap, then the rest at once)
    const step = (100 * STEP) / 1000;
    for (let k = 0; k < 90; k++) {
      a.s = (a.s + step) % T.length;
      const f = T.at(a.s, {});
      w.clock.advance(k % 3 === 0 ? STEP * 3 : 0);
      a.ws.msg({ t: "mv", p: [f.x, f.y + 0.5, f.z], ry: f.yaw, a: CAR_ANIM.drive });
    }
    assert.equal(sentOf(a.ws, "err").filter((e) => e.code === "clamped").length, 0, "bunched moves at 100 m/s: never clamped");
    // the cap is still the cap: 150 m/s for a few seconds
    w.drive(a, 600, 150);
    assert.ok(sentOf(a.ws, "err").some((e) => e.code === "clamped"), "150 m/s: clamped");
    // the move's own time (its sender's, on the server's clock) rides in the snapshot: ms before the snapshot's n
    const f = T.at(a.s + 2, {});
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [f.x, f.y + 0.5, f.z], ry: f.yaw, a: CAR_ANIM.drive, at: w.clock() - 40 });
    w.world.tick();
    const st = sentOf(b.ws, "st").at(-1), row = st.s.find((r) => r[0] === a.pl.id);
    assert.ok(Math.abs(st.n + row[6] - (w.clock() - 40)) < 1, JSON.stringify(row));
    // a time that can't be right (an hour off) is the move's arrival
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: [f.x, f.y + 0.5, f.z + 0.5], ry: f.yaw, a: CAR_ANIM.drive, at: w.clock() - 3_600_000 });
    w.world.tick();
    assert.equal(sentOf(b.ws, "st").at(-1).s.find((r) => r[0] === a.pl.id)[6], 0);
  } finally {
    w.done();
  }
});

test("server: a car's speed only on the circuit's shard, only with a car's code; the car rides on the card and its change shows", async () => {
  const w = setup();
  try {
    const a = await w.join(9), b = await w.join(10, 100);
    a.ws.msg({ t: "circuit", k: "car", car: { id: "sector", paint: 10, mods: { kit: 2, glow: 4, number: 99, wing: 77 } } });
    const look = sentOf(b.ws, "look").at(-1);
    assert.deepEqual(look.car, cleanCar({ id: "sector", paint: 10, mods: { kit: 2, glow: 4, number: 99 } }), "the mods ride on the card, cleaned");
    assert.equal(look.car.mods.number, 99);
    const c = await w.join(11, 200);
    assert.deepEqual(sentOf(c.ws, "welcome")[0].players.find((p) => p.account === 9).car, look.car);
    // a change of mods alone shows too
    w.clock.advance(3000);
    a.ws.msg({ t: "circuit", k: "car", car: { id: "sector", paint: 10, mods: { kit: 2, glow: 5, number: 99 } } });
    assert.equal(sentOf(b.ws, "look").at(-1).car.mods.glow, 5);
    // 80 m/s on foot here: clamped; in a car: kept
    w.drive(a, 60, 80, 2);
    assert.ok(sentOf(a.ws, "err").some((e) => e.code === "clamped"), "a runner at 80 m/s is clamped");
    a.ws.clear();
    w.drive(a, 60, 80, CAR_ANIM.drive);
    assert.equal(sentOf(a.ws, "err").filter((e) => e.code === "clamped").length, 0);
    // off the track (out over the sea, in the circuit's shard) a car's code buys nothing either
    const f = T.at(a.s, {}), out = [f.x + f.rx * 60, f.y, f.z + f.rz * 60];
    a.ws.clear();
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: out, ry: 0, a: CAR_ANIM.drive });
    assert.ok(sentOf(a.ws, "err").some((e) => e.code === "clamped"), "60 m off the deck in one move: clamped");
    // in another shard a car's code buys nothing
    const t = await w.join(12, 0, "town");
    w.drive(t, 60, 80, CAR_ANIM.drive);
    assert.ok(sentOf(t.ws, "err").some((e) => e.code === "clamped"));
    // codes relayed as they came
    w.world.tick();
    const st = b.ws.sent.filter((m) => m.t === "st").at(-1);
    assert.equal(st.s.find((r) => r[0] === a.pl.id)?.[5], CAR_ANIM.drive);
  } finally {
    w.done();
  }
});

test("server: a race — E at the start line takes a box (the next move lands in it), everyone's Go, 3 2 1, three laps from the grid, a jump start costs 5 s, the first home wins", async () => {
  const w = setup();
  try {
    // far from the line: no box
    const far = await w.join(20, 500);
    w.drive(far, 2, 5);
    far.ws.msg({ t: "circuit", k: "race" });
    assert.match(sentOf(far.ws, "err").at(-1).msg, /start line/);
    const a = await w.join(21, T.length - 40), b = await w.join(22, T.length - 30);
    for (const p of [a, b]) w.drive(p, 2, 5);
    a.ws.msg({ t: "circuit", k: "race" });
    b.ws.msg({ t: "circuit", k: "race" });
    let r = sentOf(b.ws, "circuitRace").at(-1);
    assert.equal(r.state, "grid");
    assert.equal(r.racers.length, 2);
    assert.ok(r.racers.every((x) => x.slot != null && !x.go));
    const slotOf = (p) => T.grid[r.racers.find((x) => x.id === p.pl.id).slot];
    assert.notEqual(slotOf(a).n, slotOf(b).n);
    // a move a's screen sent before it heard of its box arrives first (it lands where it is: no leap spent on it)
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: a.at, ry: 0, a: CAR_ANIM.drive });
    // into the boxes: their moves land there, whenever they come while the grid's on
    for (const p of [a, b]) {
      const g = slotOf(p);
      p.at = [g.x, g.y + 0.5, g.z];
      p.s = g.s;
      w.clock.advance(STEP);
      p.ws.msg({ t: "mv", p: p.at, ry: g.yaw, a: CAR_ANIM.drive });
    }
    assert.equal(sentOf(a.ws, "err").filter((e) => e.code === "clamped").length, 0, "the grid's leap kept");
    // Go from one is not enough
    a.ws.msg({ t: "circuit", k: "go" });
    r = sentOf(b.ws, "circuitRace").at(-1);
    assert.equal(r.state, "grid");
    assert.ok(r.racers.find((x) => x.id === a.pl.id).go);
    w.clock.advance(30_000);
    w.circuit.tick();
    assert.equal(sentOf(b.ws, "circuitRace").at(-1).state, "grid", "no count till everyone's said Go");
    b.ws.msg({ t: "circuit", k: "go" });
    r = sentOf(a.ws, "circuitRace").at(-1);
    assert.equal(r.state, "count");
    assert.equal(r.goAt - r.now, RACE.countMs, "3, 2, 1");
    // a car can't join a count
    const late = await w.join(23, T.length - 45);
    w.drive(late, 2, 5);
    late.ws.msg({ t: "circuit", k: "race" });
    assert.match(sentOf(late.ws, "err").at(-1).msg, /race is on/);
    // b creeps out of its box before GO: a jump start
    w.drive(b, 6, 3);
    w.clock.advance(RACE.countMs);
    w.circuit.tick();
    r = sentOf(a.ws, "circuitRace").at(-1);
    assert.equal(r.state, "go");
    assert.ok(r.racers.find((x) => x.id === b.pl.id).jump);
    // three laps each, a quicker than b: a wins the moment it's home, b finishes after
    w.drive(a, T.length - a.s + 3 * T.length + 5, 70);
    r = sentOf(b.ws, "circuitRace").at(-1);
    assert.equal(r.winner, a.pl.id, "first home wins");
    assert.equal(r.state, "go", "the rest still racing");
    w.drive(b, T.length - b.s + 3 * T.length + 5, 60);
    w.circuit.tick();
    const done = sentOf(b.ws, "circuitRace").find((m) => m.state === "done");
    assert.ok(done, "the race finished");
    assert.equal(done.results[0].id, a.pl.id);
    assert.equal(done.results[1].id, b.pl.id);
    assert.ok(done.results[1].jump);
    assert.ok(done.results[0].ms > 0 && done.results[0].best > 0);
    // the race's laps are on the board too (laps 2 and 3: under their floor never)
    assert.ok(w.circuit.mine(21).laps >= 3);
  } finally {
    w.done();
  }
});

test("server: a racer whose page drops keeps their place a minute: back near where they were, the lap and the race go on; past it they have left", async () => {
  const w = setup();
  try {
    const a = await w.join(21, T.length - 40);
    let b = await w.join(22, T.length - 30);
    for (const p of [a, b]) w.drive(p, 2, 5);
    for (const p of [a, b]) p.ws.msg({ t: "circuit", k: "race" });
    const r = sentOf(b.ws, "circuitRace").at(-1);
    for (const p of [a, b]) {
      const g = T.grid[r.racers.find((x) => x.id === p.pl.id).slot];
      (p.at = [g.x, g.y + 0.5, g.z]), (p.s = g.s);
      w.clock.advance(STEP);
      p.ws.msg({ t: "mv", p: p.at, ry: g.yaw, a: CAR_ANIM.drive });
    }
    for (const p of [a, b]) p.ws.msg({ t: "circuit", k: "go" });
    w.clock.advance(RACE.countMs);
    w.circuit.tick();
    w.drive(b, 900, 60);
    const at = b.s;
    b.ws.emit("close");
    w.clock.advance(20_000);
    w.circuit.tick();
    const gone = sentOf(a.ws, "circuitRace").at(-1).racers.find((x) => x.name === b.pl.name);
    assert.equal(gone.result ?? null, null, "still in it");
    const was = b.pl.id;
    b = await w.join(22, at + 4);
    const mine = sentOf(b.ws, "circuitRace").at(-1);
    assert.ok(mine.racers.some((x) => x.id === b.pl.id), "the race knows the new page");
    assert.ok(!mine.racers.some((x) => x.id === was));
    w.drive(b, T.length - b.s + 3 * T.length + 5, 60);
    const res = sentOf(a.ws, "circuitRace").at(-1).racers.find((x) => x.id === b.pl.id).result;
    assert.ok(res?.ms > 0, `home, its time with the wait in it: ${JSON.stringify(res)}`);
    // a drops and stays away
    a.ws.emit("close");
    w.clock.advance(61_000);
    w.circuit.tick();
    assert.equal(sentOf(b.ws, "circuitRace").findLast((m) => m.results)?.results.find((x) => x.name === a.pl.name)?.dnf, "left");
  } finally {
    w.done();
  }
});

test("server: a race against NPCs — 1–7 fill the grid (ready at once), someone arriving before the start takes one's place; the server drives them three laps on the car physics, counts their laps, they take crates and spend items; their laps never go on the board, the results say vs NPCs", async () => {
  const w = setup();
  try {
    const a = await w.join(41, T.length - 40);
    w.drive(a, 2, 5);
    a.ws.msg({ t: "circuit", k: "car", car: { id: "nightfall", paint: 1 } });
    a.ws.msg({ t: "circuit", k: "npcs", n: 9, level: "hard" }); // (seven at most)
    let r = sentOf(a.ws, "circuitRace").at(-1);
    assert.equal(r.state, "grid");
    assert.ok(r.vsNpcs && r.level === "hard");
    let npcs = r.racers.filter((x) => x.npc);
    assert.equal(npcs.length, 7);
    assert.equal(new Set(npcs.map((x) => x.name)).size, 7, "seven Sendy Universe NPCs, none twice");
    assert.ok(npcs.every((x) => CAST.some((c) => c.name === x.name)));
    assert.ok(npcs.every((x) => x.go && x.id < 0 && carById(x.car.id) && x.car.id !== "nightfall"), "ready, in Send cars (not yours)");
    assert.equal(new Set(r.racers.map((x) => x.slot)).size, 8, "a box each");
    assert.equal(sentOf(a.ws, "circuitNpc").at(-1).npcs.length, 7);
    // three, normal: the rest go home
    a.ws.msg({ t: "circuit", k: "npcs", n: 3, level: "normal" });
    assert.equal(sentOf(a.ws, "circuitNpc").at(-2).ids.length, 7);
    // someone drives up before the start: they take an NPC's place (and then leave again)
    const b = await w.join(42, T.length - 30);
    w.drive(b, 2, 5);
    b.ws.msg({ t: "circuit", k: "race" });
    r = sentOf(a.ws, "circuitRace").at(-1);
    assert.equal(r.racers.filter((x) => x.npc).length, 2);
    assert.ok(r.racers.some((x) => x.id === b.pl.id && x.slot != null));
    assert.deepEqual(sentOf(b.ws, "circuitNpc").at(-1).k, "gone");
    b.ws.msg({ t: "circuit", k: "leave" });
    // a in its box, Go: the count at once (the NPCs are ready)
    const g = T.grid[sentOf(a.ws, "circuitRace").at(-1).racers.find((x) => x.id === a.pl.id).slot];
    a.at = [g.x, g.y + 0.5, g.z];
    w.clock.advance(STEP);
    a.ws.msg({ t: "mv", p: a.at, ry: g.yaw, a: CAR_ANIM.drive });
    a.ws.msg({ t: "circuit", k: "go" });
    assert.equal(sentOf(a.ws, "circuitRace").at(-1).state, "count");
    w.clock.advance(RACE.countMs);
    w.circuit.tick();
    assert.equal(sentOf(a.ws, "circuitRace").at(-1).state, "go");
    // a sits in its box; the NPCs drive (30 Hz) to the flag
    const t0 = w.clock();
    for (let i = 0; i < 30 * 450 && !sentOf(a.ws, "circuitRace").some((m) => m.state === "done"); i++) {
      w.clock.advance(1000 / 30);
      w.circuit.drive();
      if (i % 8 === 0) w.circuit.tick();
    }
    const done = sentOf(a.ws, "circuitRace").find((m) => m.state === "done");
    assert.ok(done, "the race finished");
    assert.ok(done.vsNpcs);
    const rows = done.results.filter((x) => x.npc);
    assert.equal(rows.length, 2);
    for (const x of rows) assert.ok(x.ms > 3 * LAP.minMs && x.ms < 3 * 120_000 && x.best > LAP.minMs * 0.9 && !x.est, `three laps timed: ${JSON.stringify(x)}`);
    assert.ok(done.results[0].npc && done.winner === done.results[0].id, "an NPC home first won");
    assert.equal(done.results.find((x) => x.id === a.pl.id).dnf, "did not finish");
    assert.ok(!done.racers.find((x) => x.id === a.pl.id).jump, "sat in its box through the count: no jump start");
    assert.ok(w.clock() - t0 < RACE.maxMs + 2000 && w.clock() - t0 > RACE.maxMs - 2000, "an NPC's win cuts nobody off: the race runs its time for a person still out");
    // where they drove: on the deck all the way, 10 times a second
    const st = sentOf(a.ws, "circuitNpcSt");
    assert.ok(st.length > 3 * 40 * 10, `${st.length} updates`);
    for (const m of st.filter((_, i) => i % 25 === 0))
      for (const [id, x, y, z] of m.s) {
        const d = T.deckAt(x, z, -1, {});
        assert.ok(id < 0 && d.i >= 0 && Math.abs(d.off) < T.half + 1 && Math.abs(y - 0.5 - d.y) < 3, `NPC ${id} on the deck: ${JSON.stringify(d)}`);
      }
    // the crates and items
    assert.ok(sentOf(a.ws, "circuitCrate").length > 0, "they took crates");
    assert.ok(sentOf(a.ws, "circuitFx").some((f) => f.by < 0), "and spent what was in them");
    // never on the board
    assert.equal(w.circuit.board().all.length, 0);
    assert.equal(w.circuit.mine(41).laps, 0);
    // the race closes: they go home
    w.clock.advance(RACE.keepMs + 1000);
    w.circuit.tick();
    assert.equal(sentOf(a.ws, "circuitNpc").at(-1).k, "gone");
  } finally {
    w.done();
  }
});

test("server: the grid — one who hasn't said Go 45 s after the first is out, and the count starts; driving off the grid takes you out; a grid nobody starts closes", async () => {
  const w = setup();
  try {
    const ps = [];
    for (const [k, s0] of [[31, T.length - 40], [32, T.length - 30], [33, T.length - 50]]) {
      const p = await w.join(k, s0);
      w.drive(p, 2, 5);
      p.ws.msg({ t: "circuit", k: "race" });
      ps.push(p);
    }
    const [a, b, c] = ps;
    let r = sentOf(a.ws, "circuitRace").at(-1);
    assert.equal(r.racers.length, 3);
    // b into its box, then off the grid: out of the race
    const g = T.grid[r.racers.find((x) => x.id === b.pl.id).slot];
    b.at = [g.x, g.y + 0.5, g.z];
    b.s = g.s;
    w.clock.advance(STEP);
    b.ws.msg({ t: "mv", p: b.at, ry: g.yaw, a: CAR_ANIM.drive });
    w.drive(b, 40, 20);
    assert.equal(sentOf(a.ws, "circuitRace").at(-1).racers.length, 2, "b drove off the grid");
    a.ws.msg({ t: "circuit", k: "go" });
    w.clock.advance(RACE.goWaitMs);
    w.circuit.tick();
    r = sentOf(a.ws, "circuitRace").at(-1);
    assert.equal(r.state, "count", "c never said Go: out of it, and a's count starts");
    assert.deepEqual(r.racers.map((x) => x.id), [a.pl.id]);
    assert.ok(sentOf(c.ws, "circuitRace").at(-1).racers.every((x) => x.id !== c.pl.id));
  } finally {
    w.done();
  }
  const w2 = setup();
  try {
    const a = await w2.join(34, T.length - 40);
    w2.drive(a, 2, 5);
    a.ws.msg({ t: "circuit", k: "race" });
    w2.clock.advance(RACE.idleMs);
    w2.circuit.tick();
    assert.equal(sentOf(a.ws, "circuitRace").at(-1).state, "gone", "nobody said Go: the grid closes");
  } finally {
    w2.done();
  }
});

test("server: Send crates — a car through one gets an item (one at a time) and it's gone for everyone a while; a rocket goes at the car ahead; a slick stays on the deck and newcomers hear of it", async () => {
  const w = setup();
  try {
    const crate = KIT.crates.find((c) => c.off === 0);
    const a = await w.join(41, crate.s - 60), b = await w.join(42, crate.s + 120), behind = await w.join(43, crate.s - 150);
    for (const p of [b, behind]) w.drive(p, 2, 5);
    w.rnd.v = 0; // (a rocket)
    w.drive(a, 80, 40);
    assert.deepEqual(sentOf(a.ws, "circuitItem").map((m) => m.item), ["rocket"], "one item, through the crate");
    assert.ok(sentOf(b.ws, "circuitCrate").some((m) => m.i === crate.i), "everyone sees the crate go");
    a.ws.msg({ t: "circuit", k: "use" });
    const fx = sentOf(b.ws, "circuitFx").at(-1);
    assert.equal(fx.kind, "rocket");
    assert.equal(fx.by, a.pl.id);
    assert.equal(fx.to, b.pl.id, "the car ahead, not the one behind");
    a.ws.msg({ t: "circuit", k: "use" });
    assert.equal(sentOf(b.ws, "circuitFx").length, 1, "spent: nothing to use");
    // the crate's back after a while: a slick this time, left behind its car
    w.clock.advance(KIT.crateMs);
    const c = await w.join(44, crate.s - 30);
    w.rnd.v = ITEM_IDS.indexOf("slick") / ITEM_IDS.length + 0.01;
    w.drive(c, 50, 30);
    assert.equal(sentOf(c.ws, "circuitItem").at(-1).item, "slick");
    c.ws.msg({ t: "circuit", k: "use" });
    const sl = sentOf(b.ws, "circuitFx").at(-1);
    assert.equal(sl.kind, "slick");
    assert.ok(Math.hypot(sl.p[0] - c.at[0], sl.p[2] - c.at[2]) > 6, "behind the car");
    const d = await w.join(45, crate.s + 300);
    const kit = sentOf(d.ws, "circuitKit").at(-1);
    assert.ok(kit?.slicks.some((x) => x.id === sl.id), "a newcomer hears of the slick");
  } finally {
    w.done();
  }
});
