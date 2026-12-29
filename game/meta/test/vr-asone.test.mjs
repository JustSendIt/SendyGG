// Many small things drawn as one (public/js/vr/asone.js), and your hands made so (hands.js): the same points, colors and
// lights as the things themselves have, wherever they move, in two draws a picture instead of twenty-six.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { asOne } from "../../public/js/vr/asone.js";
import { createHands } from "../../public/js/vr/hands.js";

const map = new THREE.Texture();
/** How far the one mesh's points of a thing are from where the thing itself has them, at most; and the same of its normals. */
function off(one, group) {
  group.updateMatrixWorld(true);
  const { position, normal } = one.mesh.geometry.attributes, back = new THREE.Matrix4().copy(group.matrixWorld).invert(), M = new THREE.Matrix4(), N = new THREE.Matrix3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  let at = 0, far = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.attributes;
    M.multiplyMatrices(back, o.matrixWorld), N.getNormalMatrix(M);
    for (let i = 0; i < g.position.count; i++, at++) {
      far = Math.max(far, a.fromBufferAttribute(g.position, i).applyMatrix4(M).distanceTo(b.fromBufferAttribute(position, at)));
      far = Math.max(far, a.fromBufferAttribute(g.normal, i).applyMatrix3(N).normalize().distanceTo(b.fromBufferAttribute(normal, at)));
    }
  });
  assert.equal(at, position.count);
  return far;
}
const some = () => {
  const group = new THREE.Group(), arm = new THREE.Group(), red = new THREE.MeshStandardMaterial({ color: "#ff0000", emissive: "#00ff00", emissiveIntensity: 0.5, roughness: 0.3 }), blue = new THREE.MeshStandardMaterial({ color: "#0000ff", roughness: 0.9 });
  const a = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), red), b = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), blue);
  arm.position.set(1, 2, 3), (arm.rotation.x = 0.4), b.scale.set(1, 0.5, 2);
  return group.add(a, arm.add(b)), { group, arm, a, b, red, blue };
};

test("as one: every point is where its own thing has it, turned and stretched too, and stays so as one of them moves", () => {
  const { group, a, b, red, blue } = some(), one = asOne(group, map), { geometry: g } = one.mesh, { position, color, own } = g.attributes, n = a.geometry.attributes.position.count;
  assert.ok(off(one, group) < 1e-6);
  assert.deepEqual([...color.array.slice(0, 3)], [1, 0, 0]), assert.deepEqual([...color.array.slice(n * 3, n * 3 + 3)], [0, 0, 1]);
  assert.deepEqual([...own.array.slice(0, 4)].map((v) => Math.round(v * 100) / 100), [0, 0.5, 0, 0.3], "its own light, and how rough it is");
  const was = position.array.slice(0, n * 3);
  b.position.set(0.2, -0.4, 0.1), (b.rotation.z = 0.7);
  one.moved(b);
  assert.ok(off(one, group) < 1e-6);
  assert.deepEqual(position.updateRanges, [{ start: n * 3, count: b.geometry.attributes.position.count * 3 }], "nothing but its own points goes to the chip");
  assert.ok(was.every((v, i) => v === position.array[i]));
  b.material = red;
  one.painted(b), assert.deepEqual([...color.array.slice(n * 3, n * 3 + 3)], [1, 0, 0]);
  b.material = blue;
  // (out of view for an hour: what the chip has to hear when it's back doesn't grow with it)
  for (let i = 0; i < 5000; i++) (b.position.x = i / 5000), one.moved(b), one.painted(b);
  assert.ok(position.updateRanges.length <= 25 && color.updateRanges.length <= 25);
  assert.equal(position.updateRanges.reduce((k, r) => Math.max(k, r.count), 0), position.array.length, "all of it, once");
  assert.ok(position.usage === THREE.DynamicDrawUsage, "vr/thin.js leaves such a one alone");
});

test("as one: only the first of them, when the rest aren't there", () => {
  const { group, a, b } = some(), one = asOne(group, map), { geometry: g } = one.mesh, of = (o) => o.geometry.index.count;
  assert.equal(g.index.count, of(a) + of(b));
  one.only(1), assert.deepEqual(g.drawRange, { start: 0, count: of(a) });
  one.only(), assert.deepEqual(g.drawRange, { start: 0, count: of(a) + of(b) });
  assert.ok(g.boundingSphere.radius > 3);
});

test("vr: a hand with its controller's buttons is one draw, whatever's pressed on it", () => {
  const was = globalThis.document, ink = new Proxy({}, { get: () => () => {}, set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => ink }) };
  try {
    const H = createHands(), still = { on: true, hand: false, trigger: 0, grip: 0, pull: 0, squeeze: 0, x: 0, y: 0, a: false, b: false, click: false, menu: false, p: new THREE.Vector3(0.1, 1.2, -0.3), q: new THREE.Quaternion() };
    const drawn = () => {
      let n = 0;
      H.root.traverseVisible((o) => o.isMesh && n++);
      return n;
    };
    const place = (h, dt = 1 / 72) => (H.place("left", { ...still, ...h }, dt), H.place("right", { ...still, ...h }, dt));
    place({});
    assert.equal(drawn(), 2, "one each");
    const { one } = H.pair.right, g = one.mesh.geometry, ranges = () => Object.values(g.attributes).reduce((k, a) => k + a.updateRanges.length, 0), clear = () => Object.values(g.attributes).forEach((a) => a.clearUpdateRanges());
    clear(), place({});
    assert.equal(ranges(), 0, "at rest nothing's written");
    place({ x: 0.004, y: -0.003, pull: 0.004 }), assert.equal(ranges(), 0, "nor for a thumb that trembles");
    for (let i = 0; i < 40; i++) place({ a: true, trigger: 1, pull: 1 });
    assert.ok(ranges() > 0), clear();
    for (let i = 0; i < 9; i++) place({ a: true, trigger: 1, pull: 1 });
    assert.equal(ranges(), 0, "and once it's all the way in, that's that");
    const all = g.drawRange.count;
    place({ hand: true }), assert.ok(g.drawRange.count < all * 0.6 && g.drawRange.count > 1000, "bare hands have no buttons");
    place({}), assert.equal(g.drawRange.count, all);
    // the mark of your aim, and what it says of a shot that landed
    H.aimAt(new THREE.Vector3(0, 0, -5), new THREE.Vector3());
    const c = H.mark.geometry.attributes.color, last = () => new THREE.Color().fromArray(c.array, c.array.length - 4).getHexString();
    assert.equal(last(), "c6f000");
    H.struck(true), H.aimAt(new THREE.Vector3(0, 0, -5), new THREE.Vector3()), assert.equal(last(), "ffd24a");
    H.struck(false), H.aimAt(new THREE.Vector3(0, 0, -5), new THREE.Vector3()), assert.equal(last(), "ffffff");
    H.paint("#ff0000");
    assert.equal(new THREE.Color().fromArray(g.attributes.color.array).getHexString(), "ff0000");
  } finally {
    globalThis.document = was;
  }
});
