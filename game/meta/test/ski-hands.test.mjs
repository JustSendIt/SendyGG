// Send Skiing by hand in VR (public/js/skiing/hands.js): a curling stone taken, aimed, pushed and let go, the broom, a snow machine's bars and a biathlon's rifle.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { barsOf, createRifle, createRub, createSkiHands, createStoneHand, steadied, weightOf } from "../../public/js/skiing/hands.js";
import { SHEET, TEE_WEIGHT } from "../../public/js/skiing/curling.js";
import { RANGE } from "../../public/js/skiing/nordic.js";

const DT = 1 / 72, turned = (pitch, yaw, roll = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
/** A hand (vr/motion.js): yaw π points it down the sheet, down +z. */
const hand = (side, p, o = {}) => ({ side, on: true, p: new THREE.Vector3(...p), q: turned(-0.4, Math.PI), v: new THREE.Vector3(), to: new THREE.Vector3(0, 0, 1), trigger: 0, grip: 0, squeeze: false, felt: [], buzz(n) { this.felt.push(n); }, ...o });

test("curling by hand: the harder the push, the heavier the stone, from a guard to a hit", () => {
  let last = 0;
  for (let v = 0; v <= 5; v += 0.05) {
    const w = weightOf(v);
    assert.ok(w >= last - 1e-9 && w >= SHEET.v[0] && w <= SHEET.v[1], `${v} m/s: ${w}`), (last = w);
  }
  assert.equal(weightOf(1.3), Math.min(SHEET.v[1], TEE_WEIGHT), "a plain push dies on the button");
  assert.ok(weightOf(0.4) < TEE_WEIGHT * 0.9 && weightOf(3.4) > weightOf(1.7));
});
test("curling by hand: you take the stone with a new squeeze, look for its line, twist for its curl, push and let go", () => {
  const S = createStoneHand(), z0 = 10, off = hand("left", [-0.3, 1, z0 + 0.3]), main = hand("right", [0.2, 0.9, z0 + 0.4], { squeeze: true }), head = { p: new THREE.Vector3(0, 1.5, z0), q: turned(0, Math.PI) };
  const step = (s) => { for (let t = 0; t < s; t += DT) (main.p.z += main.v.z * DT), S.step(DT, [main, off], head, z0, 0.3); };
  // (a hand that was closed already takes nothing)
  step(0.2), assert.equal(S.on, false);
  (main.squeeze = false), step(0.1), (main.squeeze = true), step(0.1);
  assert.ok(S.on && main.felt.includes("grab"));
  // the line: where you look down the sheet
  const far = SHEET.tee, look = Math.atan2(0.6, far);
  head.q = turned(0, Math.PI + look), step(1.5);
  assert.ok(Math.abs(S.aim - 0.6) < 0.05, `looking 0.6 m to the side: ${S.aim}`);
  head.q = turned(-0.6, Math.PI), step(0.5);
  assert.ok(Math.abs(S.aim - 0.6) < 0.05, "down at the stone it stays");
  assert.equal(S.turn, null);
  main.q = turned(-0.4, Math.PI - 0.5), step(0.1);
  const one = S.turn;
  main.q = turned(-0.4, Math.PI + 0.5), step(0.1);
  assert.ok(Math.abs(one) === 1 && S.turn === -one, "the wrist picks the way it curls");
  // opened without a push it's put down; pushed, it goes with the push's best, though the hand opens a moment later
  (main.squeeze = false), step(0.1);
  assert.ok(!S.on && !S.thrown);
  (main.squeeze = true), step(0.1), (main.v.z = 1.3), step(0.2), (main.v.z = 0.9), step(0.05), (main.squeeze = false), step(DT / 2);
  assert.ok(S.thrown && main.felt.includes("throw"));
  assert.equal(S.v, weightOf(1.3));
  S.reset();
  assert.ok(!S.thrown && S.v === null && !S.on);
});
test("curling by hand: rubbing sweeps, a hand that rests or drifts doesn't", () => {
  const rub = createRub(), h = hand("right", [0, 1, 0]);
  const at = (v, s) => { let on; for (let t = 0; t < s; t += DT) h.v.set(v, 0, 0), (on = rub(DT, [h, null])); return on; };
  assert.equal(at(0.3, 1), false), assert.equal(at(1.6, 0.5), true), assert.equal(at(0.7, 0.3), true, "a slower rub goes on"), assert.equal(at(0.1, 0.6), false);
});
test("a snow machine's bars: both hands on them, turned the way you turn them, whichever way it goes", () => {
  for (const yaw of [0, 1, Math.PI, -2.2]) {
    const f = [Math.sin(yaw), Math.cos(yaw)], r = [-f[1], f[0]];
    // by: how far the right hand is pulled back and the left pushed on (a turn to the right)
    const held = (by, grip = 1) => [1, -1].map((s) => hand(s > 0 ? "right" : "left", [r[0] * 0.3 * s * Math.cos(by) - f[0] * 0.3 * s * Math.sin(by), 1, r[1] * 0.3 * s * Math.cos(by) - f[1] * 0.3 * s * Math.sin(by)], { grip }));
    assert.ok(Math.abs(barsOf(held(0), yaw)) < 1e-6, `straight at ${yaw}`);
    assert.ok(barsOf(held(0.3), yaw) > 0.4 && barsOf(held(-0.3), yaw) < -0.4, `right is right at ${yaw}`);
    assert.equal(barsOf(held(1.2), yaw), 1);
    assert.equal(barsOf(held(0.3, 0), yaw), null, "open hands leave it to your lean");
  }
  assert.equal(barsOf([hand("right", [0, 1, 0], { grip: 1 }), null], 0), null);
});
test("a rifle by hand: it shoots where it points, once a pull, and the other hand steadies it", () => {
  const R = createRifle(), you = { x: 3, y: 2, z: 50, yaw: 0, still: true }, main = hand("right", [2.8, 3.4, 50.3], { trigger: 1 }), off = hand("left", [2.8, 3.4, 50.7]);
  const step = (s = DT) => { let n = 0; for (let t = 0; t < s; t += DT) R.step(DT, main, off, you), (n += R.fired ? 1 : 0), (R.fired = false); return n; };
  assert.equal(step(0.2), 0, "a trigger held since before is no shot");
  assert.ok(R.on && R.both && steadied(main, off));
  // at each plate in turn (main.js: aim 0 is the middle one, 1 the next to the right)
  for (const k of [-2, -1, 0, 1, 2]) {
    const plate = R.at.clone().add(new THREE.Vector3(-1, 0, 0).multiplyScalar(k * 0.42));
    main.to.copy(plate).sub(main.p).normalize(), off.p.copy(main.p).addScaledVector(main.to, 0.4);
    step(0.8);
    assert.ok(Math.abs(R.aim[0] - k) < 0.02 && Math.abs(R.aim[1]) < 0.02, `plate ${k}: ${R.aim}`);
    main.trigger = 0, step(0.1), (main.trigger = 1);
    assert.equal(step(0.3), 1, "one shot a pull");
  }
  // pointed at the sky it stops at the range's edge; no hand, no rifle
  main.to.set(0, 0.8, 0.6), step(1);
  assert.ok(R.aim[1] <= RANGE.reach[1] + 1e-9);
  off.p.set(2.4, 2.9, 50.2), step();
  assert.equal(R.both, false);
  main.on = false, step();
  assert.equal(R.on, false);
});
test("what your hands are at in Send Skiing: each shows its own thing, two hands on one keep your wrist's ☰ shut, and nothing is left behind", () => {
  const scene = new THREE.Scene(), H = createSkiHands(scene), root = scene.children[0], main = hand("right", [0.2, 1.1, 0.4]), off = hand("left", [-0.1, 1.4, 0.2]), head = { p: new THREE.Vector3(0, 1.6, 0), q: turned(0, Math.PI) };
  const seen = () => root.children.filter((o) => o.visible).length;
  H.step(DT, main, off, head, {});
  assert.equal(seen(), 0), assert.equal(H.both, false);
  H.step(DT, main, off, head, { broom: { y: 0 } });
  assert.equal(seen(), 2, "the stick and its brush"), assert.equal(H.both, true);
  H.step(DT, main, off, head, { range: { i: 0, kind: Object.keys(RANGE.kinds)[0], down: 0, sway: [0, 0], you: { x: 0, y: 0, z: 0, yaw: 0, still: true } } });
  assert.equal(seen(), 2, "the rifle and its plates"), assert.equal(H.both, true);
  // the bars: your mittens go where the machine's are
  const bars = new THREE.Object3D();
  bars.position.set(5, 1, 7), scene.add(bars);
  (main.grip = off.grip = 1), main.p.set(-0.3, 1, 0.4), off.p.set(0.3, 1, 0.4);
  H.step(DT, main, off, head, { bars: { yaw: 0, grips: { on: bars, at: [0.4, 0.3, 0] } } });
  assert.ok(H.bars === 0 && seen() === 0 && H.both === false);
  assert.deepEqual([off.at.x, main.at.x].map((v) => +v.toFixed(3)), [5.4, 4.6]);
  H.away();
  assert.ok(H.bars === null && !H.rubs && seen() === 0);
});
