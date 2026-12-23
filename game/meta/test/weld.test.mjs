// A creature's parts welded into one mesh (public/js/meta/weld.js): every part stands where it stood, in any pose.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { weld } from "../../public/js/meta/weld.js";

const part = (name, color, o = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 0.3), new THREE.MeshStandardMaterial({ color, roughness: 0.3, ...o })); m.name = name; m.castShadow = true; return m; };
function creature() {
  const root = new THREE.Group(), body = part("Body", "#4f7a44"), arm = new THREE.Object3D(), hand = part("Hand", "#ff9ab8"), eye = part("Eye", "#ffffff", { emissive: "#ffffff" }), brow = part("Brow", "#111111");
  arm.name = "Shoulder_L", arm.position.set(0.5, 0.3, 0), hand.position.set(0.3, -0.2, 0.1), hand.rotation.z = 0.4, eye.position.set(0, 0.5, 0.3), brow.position.set(0, 0.2, 0.05), eye.scale.set(1, 1.3, 1);
  root.add(body), body.add(arm, eye), arm.add(hand), eye.add(brow);
  return root;
}
const clips = [new THREE.AnimationClip("Hop", 1, [new THREE.VectorKeyframeTrack("Body.scale", [0, 1], [1, 1, 1, 1.2, 0.7, 1.2]), new THREE.QuaternionKeyframeTrack("Shoulder_L.quaternion", [0, 1], [0, 0, 0, 1, 0.6, 0, 0, 0.8])])];
const pose = (root, t) => { const mix = new THREE.AnimationMixer(root); mix.clipAction(clips[0]).play(); mix.setTime(t); root.position.set(4, 1, -2), root.rotation.y = 0.7; root.updateMatrixWorld(true); };

test("one mesh, one material, and every vertex where its part would be", () => {
  const key = {}, a = creature(), b = creature(), parts = [];
  a.traverse((o) => o.isMesh && parts.push(o));
  const W = weld(b, clips, { key, joints: /Shoulder_/ });
  let meshes = 0;
  b.traverse((o) => o.isMesh && meshes++);
  assert.equal(meshes, 1);
  for (const t of [0, 0.4, 0.9]) {
    pose(a, t), pose(b, t);
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    let i = 0;
    for (const o of parts) for (let k = 0; k < o.geometry.attributes.position.count; k++, i++) {
      o.localToWorld(p.fromBufferAttribute(o.geometry.attributes.position, k)), W.mesh.localToWorld(W.mesh.getVertexPosition(i, q));
      assert.ok(p.distanceTo(q) < 1e-5, `${o.name} vertex ${k} at ${t}: ${p.distanceTo(q)}`);
    }
    assert.equal(i, W.mesh.geometry.attributes.position.count);
  }
});

test("the joints keep their names; a second creature shares the shape, with a material of its own", () => {
  const key = {}, b = creature(), c = creature(), B = weld(b, clips, { key, joints: /Shoulder_/ }), C = weld(c, clips, { key, joints: /Shoulder_/ });
  for (const n of ["Body", "Shoulder_L", "Hand", "Eye", "Brow"]) assert.ok(b.getObjectByName(n), n);
  assert.equal(B.mesh.geometry, C.mesh.geometry);
  assert.notEqual(B.material, C.material);
  assert.ok(B.mesh.castShadow);
});

test("a see-through part stays a part, with a material of its own; nothing to weld is left alone", () => {
  const a = creature(), eye = a.getObjectByName("Eye"), glass = eye.material;
  glass.transparent = true;
  const W = weld(a, clips, { key: {} }), left = [];
  a.traverse((o) => o.isMesh && left.push(o));
  assert.deepEqual(new Set(left), new Set([W.mesh, eye]));
  assert.ok(eye.material !== glass && eye.material.transparent);
  const one = new THREE.Group();
  one.add(part("Body", "#4f7a44"));
  assert.equal(weld(one, clips, {}), null);
});
