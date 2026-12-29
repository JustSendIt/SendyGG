// Your car from its driver's seat (public/js/meta/circuit/cockpit.js), the parts that need no screen: every car has an
// inside of its own, your eyes sit in it and see the road over its wheel and dash, its gauges are where you can read
// them, the wheel turns the way the road wheels do with your hands on it, and the outside comes back just as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
// (a page's few things a car asks for as it is built: pictures come out blank)
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : () => ({ addColorStop() {} }), set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.Image ??= class { addEventListener() {} };
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { CARS } = await import("../../public/js/meta/circuit/cars.js");
const { CABINS } = await import("../../public/js/meta/circuit/cabins.js");
const { carModel } = await import("../../public/js/meta/circuit/model.js");
const { COWL } = await import("../../public/js/meta/circuit/cabin.js");
const { createCockpit, createGrip, turnOf } = await import("../../public/js/meta/circuit/cockpit.js");

const seat = (S, o = {}) => { const car = carModel(S.id, S.paint), c = createCockpit(S.id, { paint: S.paint, ...o }); return car.add(c.root), car.updateMatrixWorld(true), { car, c }; };
const finite = (a) => a.every(Number.isFinite);

test("cockpit: each of the seventeen has an inside of its own, never another's in a new color", () => {
  assert.equal(CARS.length, 17);
  const looks = new Set(), colorless = (v) => JSON.stringify(v, (k, x) => (typeof x === "string" && /^#/.test(x) ? "#" : typeof x === "function" ? String(x) : x));
  for (const S of CARS) {
    const C = CABINS[S.id]?.("#123456", "#abcdef");
    assert.ok(C, `${S.id} has one`);
    looks.add(colorless([C.dash, C.wheel, C.panels.map((p) => [p.at, p.w, p.h, p.hood, p.house])]));
    assert.ok(JSON.stringify(C).includes("#123456") || JSON.stringify(C).includes("#abcdef"), `${S.id}'s wears the car's own paint or accent`);
  }
  assert.equal(looks.size, 17);
});

for (const S of CARS) test(`cockpit: ${S.id}: eyes inside it that see the road, gauges in view, the budget kept`, () => {
  const { car, c } = seat(S), F = c.frame, e = c.eye;
  // in the seat: under the roof, between the doors, behind the windshield, on the left
  assert.ok(e.x > 0.25 && e.x < F.hw(e.z) - 0.12, "between the door and the middle");
  if (!F.B.open) assert.ok(e.y < F.ring(F.uOf(e.z)).y1 - 0.08, "room over your head");
  // over the dash and the wheel's rim: the road from 11 m ahead of you on (your eyes are ~1 m up)
  const over = (y, z) => (e.y - y) / (z - e.z);
  assert.ok(e.y / over(F.cy, F.cz) < 11.5, `the road from ${(e.y / over(F.cy, F.cz)).toFixed(1)} m`);
  c.root.updateMatrixWorld(true);
  const top = new THREE.Vector3(0, c.wheelR, 0).applyMatrix4(c.column.matrixWorld);
  assert.ok(e.y - top.y > 0.06, "the wheel's rim is under your eyes");
  assert.ok(Math.atan2(e.y - top.y, top.z - e.z) > 0.12, "…well under your look");
  // the gauges: before you, facing you, none behind the roof's edge
  c.show(true);
  let panels = 0;
  c.panels.forEach((q) => {
    const m = q.m ?? c.column.matrixWorld, p = new THREE.Vector3().setFromMatrixPosition(m).sub(e), n = new THREE.Vector3(0, 0, 1).transformDirection(m);
    panels++;
    assert.ok(p.z > 0.3 && p.z < 1.1 && p.y < 0 && p.length() < 1.3, "within reach of your eyes");
    assert.ok(n.dot(p.clone().normalize()) < -0.5, "turned to you");
  });
  assert.ok(panels >= 1);
  c.root.traverse((o) => { if (o.isMesh) assert.ok(finite([...o.geometry.attributes.position.array]), `${o.name} is sound`); });
  const full = c.info();
  assert.ok(full.draws <= 25 && full.triangles <= 60000, `${full.draws} draws, ${full.triangles} triangles`);
  c.dispose();
  const light = seat(S, { low: true }).c;
  light.show(true);
  const less = light.info();
  assert.ok(less.triangles <= 20000 && less.draws <= 12, `low: ${less.draws} draws, ${less.triangles} triangles`);
  light.dispose(), car.clear();
});

test("cockpit: the wheel turns right for a right-hand bend, your hands stay on its rim", () => {
  const { c } = seat(CARS[0]);
  c.show(true);
  const rim = new THREE.Vector3(), at = (x, y) => (c.root.updateMatrixWorld(true), rim.set(x, y, 0).applyMatrix4(c.wheel.matrixWorld).clone());
  c.update(0.016, { steer: 0 });
  const top0 = at(0, c.wheelR);
  c.update(0.016, { steer: 0.3 }); // (physics.js: + is right; the driver's right is −x)
  assert.ok(c.turn > 0 && at(0, c.wheelR).x < top0.x - 0.03, "its top goes to your right");
  c.update(0.016, { steer: -0.3 });
  assert.ok(c.turn < 0 && at(0, c.wheelR).x > top0.x + 0.03, "and to your left");
  for (const steer of [-0.6, -0.2, 0, 0.1, 0.6]) {
    c.update(0.016, { steer });
    c.root.updateMatrixWorld(true);
    c.hands.forEach((h) => { const p = c.wheel.worldToLocal(h.getWorldPosition(new THREE.Vector3())); assert.ok(Math.abs(Math.hypot(p.x, p.y) - c.wheelR) < 0.02 && Math.abs(p.z) < 0.02, "a hand is on the rim"); });
    const [L, R] = c.hands.map((h) => c.column.worldToLocal(h.getWorldPosition(new THREE.Vector3())));
    assert.ok(L.x < -0.04 && R.x > 0.04, `each on its own side, no arm before the gauges: ${L.x} ${R.x}`);
  }
  assert.ok(turnOf(0.1) > 0.8 && Math.abs(turnOf(9)) < 2.4);
});

test("cockpit: your window opens on the driver's side; leaning out puts your eyes past the door, over its sill", () => {
  for (const S of CARS) {
    const { c } = seat(S), w = c.window;
    assert.equal(w.side, -1);
    assert.ok(w.out.x > w.sill.x + 0.1 && w.out.y > w.sill.y + 0.12, S.id);
    assert.ok(c.eyesAt(1).distanceTo(w.out) < 0.06);
    c.dispose();
  }
});

test("cockpit: the outside is hidden while you're in it, and comes back just as it was", () => {
  const { car, c } = seat(CARS[0]), look = () => { const v = []; car.traverse((o) => { let p = o, in_ = false; for (; p; p = p.parent) in_ ||= p === c.root; if (!in_) v.push(`${o.name}:${o.visible}`); }); return v.join(); }, was = look();
  c.show(true);
  assert.equal(car.userData.body.visible, false);
  c.show(true), c.show(false);
  assert.equal(look(), was);
  c.show(true), c.dispose();
  assert.equal(look(), was);
});

test("cockpit: what the car does moves your head a little, and with reduced motion not at all", () => {
  const { c } = seat(CARS[0]), rest = c.eyesAt(0).clone();
  for (let i = 0; i < 240; i++) c.head(1 / 60, { side: i % 40 < 20 ? 14 : -14, ahead: -20, up: 12, steer: 0.4, nitro: 1 }), assert.ok(c.eyesAt(0).distanceTo(rest) < 0.16);
  assert.ok(c.eyesAt(0).distanceTo(rest) > 0.01);
  for (let i = 0; i < 240; i++) c.head(1 / 60, { side: 14, ahead: -20, up: 12, steer: 0.4, nitro: 1, reduced: true });
  assert.ok(c.eyesAt(0).distanceTo(rest) < 0.002);
});

test("cockpit: in VR a squeeze by the rim takes the wheel, turning it steers that way, letting go gives it back", () => {
  for (const S of CARS) {
    const { c } = seat(S), g = createGrip(c), felt = [], hand = (deg, squeeze, r = c.wheelR) => { const a = (deg * Math.PI) / 180; return { on: true, ui: false, trigger: 1, squeeze: true, grip: squeeze, p: new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0).applyMatrix4(c.column.matrixWorld), at: null, buzz: (n) => felt.push(n) }; };
    c.root.updateMatrixWorld(true);
    g.step([hand(20, 0), hand(160, 0)]);
    assert.equal(g.steer, null, "an open hand has nothing");
    g.step([hand(20, 1, c.wheelR + 0.3), hand(160, 0)]);
    assert.equal(g.steer, null, "nor one that squeezes the air");
    let R = hand(20, 1), L = hand(160, 1);
    g.step([R, L]);
    assert.ok(Math.abs(g.steer) < 0.02 && R.at.distanceTo(R.p) < 0.09 && felt.filter((n) => n === "grab").length === 2, S.id);
    // both round to the right (clockwise as you see it)
    for (let d = 0; d <= 60; d += 5) (R = hand(20 - d, 1)), (L = hand(160 - d, 1)), g.step([R, L]);
    assert.ok(g.steer > 0.5 && c.turn >= 0, `right: ${g.steer}`);
    c.update(0.016, { steer: 0 });
    assert.ok(Math.abs(c.turn - Math.PI / 3) < 0.05, "the wheel is where your hands are");
    // one hand, past straight down and on: no jump
    for (let d = 60; d >= -80; d -= 5) g.step([hand(20 - d, 1), hand(0, 0)]);
    assert.ok(g.steer < -0.5, `left: ${g.steer}`);
    g.step([hand(100, 0), hand(0, 0)]);
    assert.equal(g.steer, null);
    c.dispose();
  }
});

test("cockpit: the nose begins in one clean line at the black strip under the windshield", () => {
  let seen = 0;
  for (const S of CARS) {
    const { c } = seat(S), F = c.frame, edge = F.cz + COWL, wide = F.ring(1).wb + 0.03, v = new THREE.Vector3();
    c.show(true);
    let on = 0;
    c.root.traverse((o) => {
      if (!/^nose-/.test(o.name) || !o.userData.own || !o.visible) return;
      const p = o.geometry.attributes.position;
      assert.ok(finite([...p.array.slice(0, 300)]), S.id);
      for (let i = 0; i < p.count; i += 3) {
        const q = [0, 1, 2].map((k) => v.clone().fromBufferAttribute(p, i + k).applyMatrix4(o.matrix));
        if (q.some((w) => Math.abs(w.x) > wide || w.y < F.cy - 0.3)) continue; // (further out: under the doors' own strips)
        const z = Math.min(...q.map((w) => w.z));
        assert.ok(z >= edge - 1e-4 || z < F.cz - 0.09, `${S.id}: ${o.name} ${z - F.cz}`);
        on += q.filter((w) => Math.abs(w.z - edge) < 1e-4).length;
      }
    });
    if (on > 4) seen++;
    c.dispose();
  }
  assert.ok(seen >= 12, `${seen} of them show their nose from the seat`); // (the lowest noses drop out of sight)
});
