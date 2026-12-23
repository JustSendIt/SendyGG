// Send Golf's look (UNIVERSE.md §4 "Send Golf"), the parts that are maths: the swing (the club at the ball when it says it
// is, never a jump on the way), the lies painted into the ground's picture, where the gallery stands, and the rounding
// every figure close to a camera gets (engine/figure.js: no crack between its triangles, no change to its outline).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { ADDRESS, CLUB_LENGTH, FINISH, HIT, STAND, TOP, newPose, swingAt, swingPose } from "../../public/js/golf/swing.js";
import { GRASS } from "../../public/js/golf/physics.js";
import { rng } from "../../public/js/meta/layout.js";
globalThis.document ??= { addEventListener() {}, createElement: () => ({ getContext: () => null, style: {} }), hidden: false };
globalThis.window ??= globalThis;
const { buildCourse } = await import("../../public/js/golf/course.js");
const { LIE4, paintLies } = await import("../../public/js/golf/turf.js");
const { gallerySpots } = await import("../../public/js/golf/props.js");
const { rounded } = await import("../../public/js/engine/figure.js");

const C = buildCourse();
const headOf = (theta, putt) => { const p = swingPose(theta, putt, newPose()); return new THREE.Vector3(0, -CLUB_LENGTH, 0).applyQuaternion(p.club).add(p.grip); };

test("golf swing: at the ball the head is behind it on the grass, the club as it was at address", () => {
  for (const putt of [false, true]) {
    const h = headOf(0, putt), p = swingPose(0, putt, newPose());
    assert.ok(Math.abs(h.z - STAND) < 0.06 && Math.abs(h.x) < 0.1 && h.y > 0 && h.y < 0.09, `the head at ${h.toArray().map((v) => v.toFixed(3))}`);
    assert.ok(p.club.angleTo(ADDRESS) < 1e-6 && Math.abs(p.turn) < 1e-9);
  }
});

test("golf swing: it starts where the backswing stopped, meets the ball at HIT, and ends in the finish", () => {
  for (const [putt, k] of [[false, "full"], [true, "putt"]]) {
    assert.equal(swingAt(0, TOP[k], putt), TOP[k]);
    assert.ok(Math.abs(swingAt(HIT, TOP[k], putt)) < 1e-9);
    assert.ok(Math.abs(swingAt(3, TOP[k], putt) + FINISH[k]) < 1e-9);
    for (let t = 0, was = Infinity; t < 1.2; t += 0.01) { const a = swingAt(t, TOP[k], putt); assert.ok(a <= was + 1e-9, "never back the other way"); was = a; }
  }
});

test("golf swing: the head moves in one sweep: no jump anywhere on its way, never under the grass, highest at the ends", () => {
  let was = headOf(TOP.full, false);
  const top = was.y;
  for (let a = TOP.full; a >= -FINISH.full; a -= 0.02) {
    const h = headOf(a, false);
    assert.ok(h.distanceTo(was) < 0.09, `a jump of ${h.distanceTo(was).toFixed(3)} m at ${a.toFixed(2)}`);
    assert.ok(h.y > -0.02, `under the grass at ${a.toFixed(2)} (${h.y.toFixed(3)})`);
    was = h;
  }
  assert.ok(top > 1.2 && was.y > 1.2, `wound up over the shoulder (${top.toFixed(2)}) and finished high (${was.y.toFixed(2)})`);
  assert.ok(headOf(0.4, false).x < -0.2 && headOf(-0.4, false).x > 0.2, "back away from the target, on toward it");
});

test("golf ground: every lie the ball can have has its look, and a hole's picture says what the course says", () => {
  for (const k of Object.keys(GRASS)) assert.ok(LIE4[k], `the lie "${k}" has no look`);
  const h = C.holes[0], b = h.bunkers.find((q) => q.green), box = [h.green.x - 60, h.green.z - 60, h.green.x + 60, h.green.z + 60];
  const P = paintLies(C, ...box, 0.5);
  assert.deepEqual([P.w, P.h, P.data.length], [240, 240, 240 * 240 * 4]);
  const at = (x, z) => { const i = Math.floor((x - box[0]) / 0.5), j = Math.floor((z - box[1]) / 0.5); return [...P.data.subarray((j * P.w + i) * 4, (j * P.w + i) * 4 + 4)]; };
  assert.deepEqual(at(h.green.x, h.green.z), LIE4.green.map((v) => (v * 255) | 0));
  assert.deepEqual(at(b.x, b.z), LIE4.bunker.map((v) => (v * 255) | 0));
});

test("golf gallery: a crowd at every hole, on the rough, facing the pin or the tee, never on the grass you play or in a hazard", () => {
  for (const h of C.holes) {
    const S = gallerySpots(C, h, 260, rng(h.n));
    assert.ok(S.length > 40, `hole ${h.n}: ${S.length} watching`);
    for (const [x, y, z, f] of S) {
      assert.ok(["rough", "deep", "first"].includes(C.lieAt(x, z)), `hole ${h.n}: someone stands on the ${C.lieAt(x, z)}`);
      assert.ok(Math.abs(y - C.heightAt(x, z)) < 1e-6 && Number.isFinite(f));
    }
  }
});

test("rounded figures: the outline's corners stay put, the sides swell round, and no edge opens", () => {
  const box = new THREE.CylinderGeometry(1, 1, 2, 6, 1, true), r = rounded(box, 5), P = r.attributes.position;
  assert.ok(r.index.count / 3 === (box.index.count / 3) * 25);
  let widest = 0, key = new Map();
  for (let i = 0; i < P.count; i++) widest = Math.max(widest, Math.hypot(P.getX(i), P.getZ(i)));
  assert.ok(widest < 1.03, `no wider than it was (${widest.toFixed(3)})`);
  // between two corners it's out near the circle, not on the flat (cos 30° = 0.866)
  const mids = Array.from({ length: P.count }, (_, i) => Math.hypot(P.getX(i), P.getZ(i))).filter((d) => d < 0.93);
  assert.equal(mids.length, 0, "a side is still flat");
  // every edge inside the tube has two triangles; only the two open rims have one
  const r4 = (x) => Math.round(x * 1e4) / 1e4, id = (i) => `${r4(P.getX(i))},${r4(P.getY(i))},${r4(P.getZ(i))}`;
  for (let t = 0; t < r.index.count; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [id(r.index.getX(t + a)), id(r.index.getX(t + b))].sort().join("|"); key.set(k, (key.get(k) ?? 0) + 1); }
  for (const [k, n] of key) if (n === 1) assert.ok(k.split("|").every((q) => Math.abs(Math.abs(Number(q.split(",")[1])) - 1) < 1e-3), `an open edge at ${k}`);
});
