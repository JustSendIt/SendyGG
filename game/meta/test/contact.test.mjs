// A Sendling's hands and feet on what they hold (contact.js): the mitten on the grip and the sole flat on the pedal,
// wherever the body leans, the limb whole between them, and back as it was once it lets go.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { STRETCH, createContact, slide } from "../../public/js/meta/contact.js";

const box = (w, h, d, y = 0) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, y, 0));
/** A Sendling's limbs at their own sizes (the body GLB's: hips 0.41 m up, shoulders 0.88 m). */
function sendling() {
  const root = new THREE.Group(), body = new THREE.Group(), rig = {}, base = {};
  root.add(body);
  for (const [key, side] of [["Leg_L", -1], ["Leg_R", 1]]) {
    const n = new THREE.Group();
    n.position.set(side * 0.2, 0.41, 0);
    const tube = box(0.16, 0.37, 0.16, -0.105), shoe = box(0.3, 0.19, 0.4, -0.315);
    tube.name = "tube"; shoe.name = "shoe";
    n.add(tube, shoe);
    rig[key] = n;
  }
  for (const [key, side] of [["Shoulder_L", -1], ["Shoulder_R", 1]]) {
    const n = new THREE.Group(), arm = box(0.16, 0.36, 0.14), hand = box(0.26, 0.28, 0.26);
    n.position.set(side * 0.44, 0.88, 0);
    arm.name = "Arm"; hand.name = "Hand";
    arm.rotation.z = Math.PI / 2;
    arm.position.x = side * 0.21;
    hand.position.x = side * 0.42;
    n.add(arm, hand);
    rig[key] = n;
  }
  for (const [k, n] of Object.entries(rig)) body.add(n), (base[k] = { pos: n.position.clone(), quat: n.quaternion.clone() });
  return { root, body, rig, base };
}
const at = (o, v = new THREE.Vector3()) => (o.updateWorldMatrix(true, false), v.applyMatrix4(o.matrixWorld));
const gap = (m, axis) => { m.updateWorldMatrix(true, false); return new THREE.Box3().setFromObject(m); };

test("hands on the grips and soles flat on the pedals, however you lean", () => {
  for (const [lean, yaw] of [[0, 0], [0.4, 1.2], [-0.3, -2]]) {
    const S = sendling(), bike = new THREE.Group();
    S.root.position.set(3, 1, -2);
    S.root.rotation.y = bike.rotation.y = yaw;
    bike.position.copy(S.root.position);
    S.body.rotation.x = lean;
    const spots = { Shoulder_L: [-0.4, 1.0, 0.45], Shoulder_R: [0.4, 1.0, 0.45], Leg_L: [-0.18, -0.12, 0.1], Leg_R: [0.18, 0.02, -0.12] };
    const touch = Object.fromEntries(Object.entries(spots).map(([k, p]) => [k, { on: bike, at: new THREE.Vector3(...p) }]));
    const C = createContact(S.rig, S.base);
    for (let i = 0; i < 90; i++) C.reach(touch, 1 / 60);
    for (const [k, p] of Object.entries(spots)) {
      const want = at(bike, new THREE.Vector3(...p));
      const got = k.startsWith("Leg") ? at(S.rig[k], new THREE.Vector3(0, -0.41, 0)) : at(S.rig[k].children[1]);
      assert.ok(got.distanceTo(want) < 0.01, `${k} ${got.distanceTo(want).toFixed(3)} m off at lean ${lean}`);
      if (k.startsWith("Leg")) {
        const up = at(S.rig[k], new THREE.Vector3(0, 1, 0)).sub(at(S.rig[k]));
        assert.ok(up.normalize().y > 0.9999, "the shoe is flat");
        // the leg runs from the hip down into the shoe
        const b = gap(S.rig[k].children[0]), hip = at(S.body, S.base[k].pos.clone());
        assert.ok(b.clone().expandByScalar(0.02).containsPoint(hip), `${k}: no gap at the hip`);
      }
    }
  }
});

test("a spot out of reach is as far as the limb goes; letting go puts it all back", () => {
  assert.equal(slide(5, 0.42, STRETCH.Shoulder), STRETCH.Shoulder[1]);
  assert.equal(slide(0.42, 0.42, STRETCH.Shoulder), 0);
  assert.equal(slide(0, 0.42, STRETCH.Shoulder), STRETCH.Shoulder[0]);
  const S = sendling(), o = new THREE.Group(), C = createContact(S.rig, S.base);
  const before = Object.values(S.rig).map((n) => (n.updateMatrix(), [n.matrix.clone(), ...n.children.map((c) => (c.updateMatrix(), c.matrix.clone()))])).flat();
  for (let i = 0; i < 60; i++) C.reach({ Shoulder_L: { on: o, at: new THREE.Vector3(-0.3, 4, 0) }, Leg_L: { on: o, at: new THREE.Vector3(-0.2, -3, 0) } }, 1 / 60);
  assert.ok(C.on);
  for (let i = 0; i < 120; i++) C.reach(null, 1 / 60);
  assert.equal(C.on, false);
  const after = Object.values(S.rig).map((n) => (n.updateMatrix(), [n.matrix, ...n.children.map((c) => (c.updateMatrix(), c.matrix))])).flat();
  before.forEach((m, i) => m.elements.forEach((v, j) => assert.ok(Math.abs(v - after[i].elements[j]) < 1e-9)));
});
