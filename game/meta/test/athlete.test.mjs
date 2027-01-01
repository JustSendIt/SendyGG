// The athletes of Send Sports: how they move (meta/athlete/motion.js), how their bodies meet (sports/core.js separate),
// and what they play with (sports/goalnet.js, gatehouse.js, balls.js, athlete/parts.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { cadence, createMotion, duty, RIG, stepMotion, stepSpring } from "../../public/js/meta/athlete/motion.js";
import { brimGeometry, cageGeometry, gearGeometry, limbGeometry, shoeGeometry, studsGeometry } from "../../public/js/meta/athlete/parts.js";
import { separate } from "../../public/js/meta/sports/core.js";
import { createGoal, netCloth, stepCloth } from "../../public/js/meta/sports/goalnet.js";
import { gapsOf } from "../../public/js/meta/sports/gatehouse.js";
import { RADIUS, createGlide, rollBall, soccerFaces } from "../../public/js/meta/sports/balls.js";
import { letGo } from "../../public/js/meta/sports/let-go.js";

const SPORTS = ["soccer", "hockey", "hoops", "tennis", "volley", "slugger", "football", "bowling", "putt"];
const still = (o = {}) => ({ x: 0, y: 0, z: 0, ry: 0, air: 0, sport: "soccer", anim: 0, act: 0, pre: null, wind: 0, power: 0.6, ball: null, bv: null, own: false, over: false, held: false, guard: false, gear: null, gk: false, joy: false, dive: 0, plate: 0, crouch: false, ...o });
const finite = (v, what) => assert.ok([v.x, v.y, v.z].every(Number.isFinite), `${what} is a number`);
const sound = (M, what) => {
  assert.ok(M.body.m.elements.every(Number.isFinite), `${what}: the body`);
  for (const L of M.limb) for (const k of ["a", "b", "c"]) finite(L[k], `${what}: a limb`);
  for (const p of [...M.shoe, ...M.mitt]) finite(p.pos, `${what}: a hand or a foot`);
};

test("a runner's planted foot stays where it landed while the body goes over it", () => {
  for (const v of [1.5, 4, 7]) {
    const M = createMotion(3);
    let worst = 0, planted = 0, z = 0;
    const was = [null, null];
    for (let k = 0; k < 240; k++) {
      z += v / 60;
      stepMotion(M, still({ z }), 1 / 60);
      M.foot.forEach((f, i) => {
        if (k > 60 && !f.swing && was[i]) (planted += 1), (worst = Math.max(worst, Math.hypot(f.p.x - was[i][0], f.p.z - was[i][1])));
        was[i] = f.swing ? null : [f.p.x, f.p.z];
      });
      sound(M, `running at ${v} m/s`);
    }
    assert.ok(planted > 40, `feet are on the ground part of the time at ${v} m/s (${planted})`);
    assert.ok(worst < 0.01, `a planted foot slides ${(worst * 100).toFixed(1)} cm a frame at ${v} m/s`);
  }
});

test("a faster runner takes quicker steps and spends less time on the ground", () => {
  let last = [0, 1];
  for (const v of [0.5, 2, 4, 6, 8]) {
    const now = [cadence(v), duty(v)];
    assert.ok(now[0] > last[0] && now[1] <= last[1], `at ${v} m/s`);
    last = now;
  }
  assert.ok(cadence(20) < 3 && duty(20) >= 0.29, "and never a blur");
});

test("every sport's every action keeps the whole athlete sound, on the ground, limbs their own length", () => {
  for (const sport of SPORTS)
    for (let anim = 0; anim <= 10; anim++)
      for (const own of [false, true]) {
        const M = createMotion(anim), ball = new THREE.Vector3(0.1, 0.2, 0.7), bv = new THREE.Vector3(0, 0, 6);
        for (let k = 0; k < 50; k++) {
          const act = k / 60, x = own ? k * 0.05 : 0;
          stepMotion(M, still({ x, sport, anim, act, own, ball: ball.clone().setX(0.1 + x), bv, wind: own ? act : 0, held: own && anim === 0, guard: !own }), 1 / 60);
          sound(M, `${sport}, action ${anim}`);
        }
        for (const p of [...M.shoe, ...M.mitt]) assert.ok(p.pos.y > -0.12 && p.pos.y < 4, `${sport}, action ${anim}: at ${p.pos.y.toFixed(2)} m`);
        M.limb.forEach((L, i) => assert.ok(L.a.distanceTo(L.c) < (i < 2 ? RIG.leg : RIG.arm) * 2.6, `${sport}, action ${anim}: limb ${i} is ${L.a.distanceTo(L.c).toFixed(2)} m`));
      }
});

test("a long frame, a jump across the pitch and a stop leave no trace", () => {
  const M = createMotion(1);
  for (const [x, dt] of [[0, 1 / 60], [1, 0.5], [60, 1 / 60], [60, 2], [60, 1 / 240]]) stepMotion(M, still({ x }), dt), sound(M, `at ${x} m after ${dt} s`);
  for (let k = 0; k < 120; k++) stepMotion(M, still({ x: 60 }), 1 / 60);
  for (const s of M.shoe) assert.ok(Math.hypot(s.pos.x - 60, s.pos.z) < 0.6, "both feet under it");
  const s = { x: 0, v: 0 };
  for (let k = 0; k < 40; k++) stepSpring(s, 1, 30, 0.8, 0.1);
  assert.ok(Math.abs(s.x - 1) < 0.01, "and the springs hold at ten frames a second");
});

test("bodies that meet stand apart, pass on their speed, and make none", () => {
  const body = (x, z, vx, vz, o = {}) => ({ x, z, vx, vz, anim: 0, act: 0, role: "mf", ...o });
  const a = body(0, 0, 6, 0), b = body(0.8, 0, 0, 0);
  separate([a, b], 1);
  assert.ok(b.x - a.x >= 0.999, "apart");
  assert.ok(Math.abs(a.vx + b.vx - 6) < 1e-9, "the same momentum between them");
  assert.ok(b.vx > a.vx && a.vx < 3.1, "the runner is stopped, the other knocked on");
  assert.ok(a.vx ** 2 + b.vx ** 2 <= 36, "no speed from nothing");
  const keeper = body(0, 0, 0, 0, { role: "gk" }), man = body(0.8, 0, -6, 0);
  separate([keeper, man], 1);
  assert.ok(Math.abs(keeper.x) < Math.abs(man.x - 0.8), "a keeper gives less ground");
  const p = body(0, 0, -2, 0), q = body(0.8, 0, 2, 0);
  separate([p, q], 1);
  assert.ok(p.vx === -2 && q.vx === 2, "two already parting are left alone");
  const crowd = Array.from({ length: 8 }, (_, i) => body(Math.cos(i) * 0.3, Math.sin(i) * 0.3, 0, 0));
  for (let k = 0; k < 40; k++) separate(crowd, 1);
  for (const [i, m] of crowd.entries()) for (const n of crowd.slice(i + 1)) assert.ok(Math.hypot(m.x - n.x, m.z - n.z) > 0.93, "a crowd round the ball opens out");
});

test("a goal's net bulges when the ball hits it, then hangs still again", () => {
  const G = { w: 7.32, h: 2.44, d: 2 }, N = netCloth(G);
  const reach = () => { let m = 0; for (const v of N.P) (assert.ok(Number.isFinite(v)), (m = Math.max(m, Math.abs(v)))); return m; };
  for (let k = 0; k < 120; k++) stepCloth(N, 1 / 60);
  const rest = Float32Array.from(N.P), off = () => N.P.reduce((m, v, i) => Math.max(m, Math.abs(v - rest[i])), 0);
  const ball = new THREE.Vector3(0, 1.2, 1);
  for (let k = 0; k < 30; k++) (ball.z = Math.min(2.4, 1 + k * 0.12)), stepCloth(N, 1 / 60, ball);
  assert.ok(off() > 0.1, `it gives (${off().toFixed(2)} m)`);
  assert.ok(reach() < 6, "and holds");
  for (let k = 0; k < 400; k++) stepCloth(N, 1 / 60);
  assert.ok(off() < 0.12, `it settles (${off().toFixed(2)} m)`);
  createGoal({ ...G, r: 0.06 }).dispose();
});

test("a rolling ball turns as far as it travels", () => {
  const mesh = new THREE.Object3D(), r = RADIUS.soccer;
  for (let k = 0; k < 60; k++) rollBall(mesh, new THREE.Vector3(0, 0, (Math.PI * r) / 1), r, 1 / 60, true);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);
  assert.ok(up.y < -0.98, `half a turn after half its girth (${up.y.toFixed(2)})`);
  const F = soccerFaces();
  assert.deepEqual([F.pent.length, F.hex.length], [12, 20], "twelve pentagons and twenty hexagons");
});

test("the boots, the helmets' cages, the bats and the sticks are whole", () => {
  const parts = { limb: limbGeometry(), shoe: shoeGeometry(), studs: studsGeometry(), brim: brimGeometry(), cage: cageGeometry(), ...Object.fromEntries(["bat", "racket", "stick", "putter"].map((k) => [k, gearGeometry(k)])) };
  for (const [name, g] of Object.entries(parts)) {
    assert.ok(g?.attributes?.position?.count > 60, `${name} is modeled`);
    for (const k of ["position", "normal"]) assert.ok(g.attributes[k].array.every(Number.isFinite), `${name}: ${k}`);
  }
});

test("every gap in the stands gets its gate, once, and only a gap a gate fits", () => {
  // forty bays round a ring; shut at 38 … 1 (across the seam), at 10 and 11, and all of one long side
  const shut = new Set([38, 39, 0, 1, 10, 11, 20, 21, 22, 23, 24, 25, 26, 27, 28]), n = 40;
  const R = { b: { depth: 10 }, n, open: (i) => !shut.has(Math.floor(i) % n), at: (i) => [Math.cos((i / n) * Math.PI * 2) * 13, Math.sin((i / n) * Math.PI * 2) * 13] };
  const got = gapsOf(R);
  assert.deepEqual(got.map((g) => [g.from, g.to]), [[10, 12], [38, 42]]);
  for (const g of got) assert.ok(g.w > 1.5 && g.w <= 14);
});

test("a ball goes from the field to somebody's hands and back without a leap, and a restart is simply there", () => {
  const dt = 1 / 72, at = new THREE.Vector3(), glide = createGlide(), path = [];
  // 9 m/s along the ground, then in hands 0.9 m off to the side and up, then thrown on from there
  const go = (n, way, f) => { for (let i = 0; i < n; i++) path.push(glide(f(i * dt), way, dt).clone()); };
  go(30, -1, (t) => at.set(9 * t, 0.1, 0)), go(40, 304, () => at.set(3.9, 0.85, 0.6)), go(30, -1, (t) => at.set(4.4 + 12 * t, 1.5, 0.6));
  const steps = path.slice(1).map((p, i) => p.distanceTo(path[i]));
  assert.ok(Math.max(...steps) < 0.36, `at most ${Math.max(...steps).toFixed(2)} m from one picture to the next`);
  assert.ok(path[30 + 14].distanceTo(new THREE.Vector3(3.9, 0.85, 0.6)) < 0.02, "in the hands within a fifth of a second");
  assert.ok(path.at(-1).distanceTo(new THREE.Vector3(4.4 + 12 * 29 * dt, 1.5, 0.6)) < 0.02, "and where it really is again");
  // somebody has the say, then not, then again: it never shakes further than the two are apart
  const g = createGlide(), shake = [];
  for (let i = 0; i < 40; i++) shake.push(g(at.set(0, i % 2 ? 0.8 : 0, 0), i % 2 ? 1 : -1, dt).y);
  assert.ok(shake.every((y) => y > -0.4 && y < 1.2), shake.map((y) => y.toFixed(2)).join(" "));
  // a football's snap, 4 m back to the passer: it flies, no faster than a throw
  const f = createGlide(), way = [f(at.set(0, 0.2, 0), -1, dt).clone()];
  for (let i = 0; i < 50; i++) way.push(f(at.set(-4, 1, 0), 300, dt).clone());
  const fastest = Math.max(...way.slice(1).map((p, i) => p.distanceTo(way[i]) / dt));
  assert.ok(fastest < 30 && way.at(-1).distanceTo(at) < 0.06, `${fastest.toFixed(0)} m/s, ${way.at(-1).distanceTo(at).toFixed(2)} m off at the end`);
  // put back in the middle: there at once
  const r = createGlide();
  r(at.set(20, 0, 0), -1, dt), assert.equal(r(at.set(0, 0, 0), 5, dt).x, 0);
  // (no time gone by: a picture drawn again is the same picture)
  assert.equal(r(at.set(0, 0, 0), 5, 0).x, 0);
});

test("a batter's swing keeps its finish till they run, and the bat they let go of falls and lies there", () => {
  const M = createMotion(4), was = new THREE.Vector3();
  let turned = 0;
  for (let k = 0; k <= 42; k++) {
    stepMotion(M, still({ sport: "slugger", anim: 7, act: k / 60, gear: true, plate: 1 }), 1 / 60);
    if (k > 24) turned = Math.max(turned, was.angleTo(M.gear.dir));
    was.copy(M.gear.dir);
  }
  assert.ok(turned < 0.12, `it doesn't snap back into the stance (${turned.toFixed(2)} in a picture)`);
  const ground = 0.3, B = letGo(M.gear, [0.6, -0.7], ground), from = M.gear.pos.clone(), last = from.clone(), end = new THREE.Vector3();
  for (let t = 0; t < 2.5; t += 1 / 60) {
    const { pos, dir } = B.at(t);
    finite(pos, "the bat");
    assert.ok(Math.abs(dir.length() - 1) < 1e-6);
    assert.ok(pos.distanceTo(last) < 0.14, `it falls, it doesn't leap (${pos.distanceTo(last).toFixed(2)} at ${t.toFixed(2)} s)`);
    end.copy(pos).addScaledVector(dir, 0.85);
    assert.ok(Math.min(pos.y, end.y) > ground - 0.06, `never in the dirt (${Math.min(pos.y, end.y).toFixed(2)} at ${t.toFixed(2)} s)`);
    last.copy(pos);
  }
  assert.ok(pos0(B, 2).distanceTo(pos0(B, 3)) < 1e-3, "then it lies still");
  const { pos, dir } = B.at(3);
  assert.ok(Math.abs(dir.y) < 0.02 && pos.y - ground > 0.02 && pos.y - ground < 0.04, "flat on the ground");
  assert.ok(Math.hypot(pos.x - from.x, pos.z - from.z) < 1.6, "beside where they stood");
});
const pos0 = (B, t) => B.at(t).pos.clone();
