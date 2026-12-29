// The helm of the realm's sea, by hand in VR (public/realm/sea3d/helm.js): the wheel goes round with your hands and the boat
// the way it's turned, a halyard hauled down is more sail and one eased up less, and what a hand has it keeps.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { createHelm, HELM, ROPE, WHEEL, ropeAt } from "../../public/realm/sea3d/helm.js";

const none = (o = {}) => ({ on: false, ui: false, bare: false, grip: 0, squeeze: false, x: 0, y: 1.2, z: HELM.z, ...o });
/** A hand on the wheel's rim, `a` round it as you see it from behind: 0 to your right, + anticlockwise. (Your right is -x.) */
const onRim = (a, o = {}) => ({ on: true, ui: false, bare: false, grip: 1, squeeze: true, x: -Math.cos(a) * WHEEL.r, y: WHEEL.y + Math.sin(a) * WHEEL.r, z: WHEEL.z, ...o });
const onRope = (y, side, o = {}) => ({ on: true, ui: false, bare: false, grip: 1, squeeze: true, ...ropeAt(y, side), ...o });

test("sea helm: turned to the right, by one hand or both, it steers to the right, and no further than hard over", () => {
  for (const hands of [1, 2]) {
    const S = createHelm();
    // (from your right hand's three o'clock, clockwise: down)
    for (let k = 0; k <= 20; k++) S.step([onRim(-k * 0.05), hands > 1 ? onRim(Math.PI - k * 0.05) : none()]);
    assert.ok(Math.abs(S.turn - 1) < 0.02, `${hands}: ${S.turn}`);
    assert.ok(Math.abs(S.steer + 1 / WHEEL.hard) < 0.02, "to the right is less than 0, as the D key is");
    for (let k = 20; k <= 200; k++) S.step([onRim(-k * 0.05), none()]);
    assert.equal(S.steer, -1), assert.equal(S.turn, WHEEL.most);
  }
});

test("sea helm: hand over hand it goes on from where it is, and let go it follows the rudder", () => {
  const S = createHelm(), said = [], buzz = (n) => said.push(n);
  for (let k = 0; k <= 12; k++) S.step([onRim(0.6 - k * 0.1, { buzz }), none()]);
  assert.ok(Math.abs(S.turn - 1.2) < 0.02);
  // (the other hand takes it at its top while the first still has it, and the first lets go)
  S.step([onRim(-0.6, { buzz }), onRim(1.4, { buzz })]), S.step([none({ buzz }), onRim(1.4, { buzz })]);
  for (let k = 0; k <= 6; k++) S.step([none({ buzz }), onRim(1.4 - k * 0.1, { buzz })]);
  assert.ok(Math.abs(S.turn - 1.8) < 0.02, String(S.turn));
  S.step([none({ buzz }), none({ buzz })]);
  assert.equal(S.steer, null), assert.deepEqual(said.filter((n) => n !== "slide"), ["grab", "grab", "loose", "loose"]);
  for (let k = 0; k < 120; k++) S.ease(1 / 60, 0);
  assert.ok(Math.abs(S.turn) < 0.02, "straight again");
  for (let k = 0; k < 120; k++) S.ease(1 / 60, 1);
  assert.ok(Math.abs(S.turn + WHEEL.hard) < 0.02, "steered left by a key, the wheel stands to the left");
});

test("sea helm: a halyard hauled down is a step of sail for each pull, eased up it's one less; both sides do it", () => {
  for (const side of [1, -1]) {
    const S = createHelm();
    let sail = 0;
    const pull = (from, to, n = 20) => { for (let k = 0; k <= n; k++) S.step([onRope(from + ((to - from) * k) / n, side), none()]), (sail += S.sail); };
    pull(2.05, 2.05 - ROPE.pull * 2.1);
    assert.equal(sail, 2), assert.equal(S.has(0), side > 0 ? "left" : "right");
    // let go, reach up, take it again: that's no easing up
    S.step([onRope(1.55, side, { grip: 0, squeeze: false }), none()]);
    for (let y = 1.55; y < 2.1; y += 0.05) S.step([onRope(y, side, { grip: 0, squeeze: false }), none()]), (sail += S.sail);
    assert.equal(sail, 2);
    pull(2.05, 2.05 - ROPE.pull * 1.1);
    assert.equal(sail, 3);
    S.step([none(), none()]), pull(1.7, 1.7 + ROPE.pull * 1.1);
    assert.equal(sail, 2);
  }
});

test("sea helm: what a hand feels: the spokes going by, hard over, and each step of a halyard; and how fast it runs", () => {
  const S = createHelm(), said = [], buzz = (n) => said.push(n);
  for (let k = 0; k <= 60; k++) S.step([onRim(-k * 0.05, { buzz }), none({ buzz })]);
  assert.deepEqual([said[0], said.filter((n) => n === "slide").length, said.filter((n) => n === "hold").length], ["grab", 3, 1], said.join());
  S.step([none({ buzz }), none({ buzz })]), (said.length = 0);
  for (let k = 0; k <= 10; k++) S.step([none({ buzz }), onRope(2 - k * 0.05, -1, { buzz })]), k && assert.ok(Math.abs(S.run(1) - 0.05) < 1e-9 && !S.run(0));
  assert.deepEqual(said, ["grab", "clip", "clip"]);
});

test("sea helm: only a squeeze near it takes hold, what's held stays held a little way off, and a bare hand's pinch is no button meanwhile", () => {
  const S = createHelm();
  S.step([onRim(0, { grip: 0.2, squeeze: false }), onRim(0, { z: WHEEL.z - 0.4 })]);
  assert.deepEqual([S.has(0), S.has(1), S.steer], [null, null, null]);
  S.step([{ ...none(), on: true, grip: 1, squeeze: true, x: -0.4, y: 1.3, z: -1.2 }, none()]);
  assert.equal(S.has(0), null, "a fist at your side holds nothing");
  S.step([onRim(0), none()]), S.step([onRim(0, { z: WHEEL.z - 0.3 }), none()]);
  assert.equal(S.has(0), "wheel");
  S.step([onRim(0, { ui: true }), none()]);
  assert.equal(S.has(0), null, "pointing at the page it's the page's");
  assert.equal(S.pinched, false);
  S.step([onRim(0, { bare: true, grip: 0 }), none()]);
  assert.equal(S.has(0), "wheel"), assert.equal(S.pinched, true);
  S.drop();
  assert.deepEqual([S.has(0), S.steer, S.pinched], [null, null, false]);
});

test("sea helm: all of it is within reach of who stands there, and the sail's boom swings clear of it", () => {
  const eye = [0, HELM.deck + 1.6, HELM.z], reach = (p) => Math.hypot(p.x - 0.18 * Math.sign(p.x), p.y - (eye[1] - 0.25), p.z - eye[2]);
  for (const side of [1, -1]) assert.ok(reach(ropeAt(ROPE.rest, side)) < 0.75, `the band is ${reach(ropeAt(ROPE.rest, side)).toFixed(2)} m from your shoulder`);
  assert.ok(Math.hypot(WHEEL.z - eye[2], WHEEL.y - (eye[1] - 0.25)) < 0.8);
  const src = fs.readFileSync(new URL("../../public/realm/sea3d/sea.js", import.meta.url), "utf8"), swing = Number(src.match(/clamp\(B\.yawRate \* 0\.9, -([\d.]+), \1\)/)[1]);
  const world = fs.readFileSync(new URL("../../public/realm/sea3d/world.js", import.meta.url), "utf8"), boom = Number(world.match(/const SAIL = \{ y: ([\d.]+)/)[1]);
  const p = ropeAt(boom, 1), out = Math.tan(swing) * (ROPE.top[2] - p.z);
  assert.ok(out + 0.06 < p.x, `the boom swings ${out.toFixed(2)} m out where the halyard is ${p.x.toFixed(2)}`);
  assert.ok(boom - 0.1 > HELM.deck + 2, "and over a tall one's head");
});
