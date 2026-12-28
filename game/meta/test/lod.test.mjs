// Distant players at lower detail (public/js/meta/lod.js): the switch distances and their gap, the far stand-in's
// pose, the bake of the real Sendling (low-poly, its tints, its mouth, the full model left exactly as it was) and
// the crowd that draws every far player in two instanced draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { LOD, bakeSendling, cluster, createCrowd, farPose, lodLevel, poseState } from "../../public/js/meta/lod.js";

const here = path.dirname(fileURLToPath(import.meta.url));
async function sendling() {
  const buf = fs.readFileSync(path.join(here, "../../public/models/meta/sendling.glb"));
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
}
const motion = (o = {}) => ({ speed: 0, grounded: true, vy: 0, turn: 0, fly: false, float: false, climb: 0, boost: false, sink: false, nitro: false, swim: 0, swimPitch: 0, ...o });

test("level of detail: past LOD.far the stand-in, back to full only under LOD.near (no flicker in between)", () => {
  assert.ok(LOD.near < LOD.far, "a gap between the two");
  assert.equal(lodLevel(0, LOD.far - 0.1), 0);
  assert.equal(lodLevel(0, LOD.far + 0.1), 1);
  assert.equal(lodLevel(1, LOD.near + 0.1), 1, "still far until it's well inside");
  assert.equal(lodLevel(1, LOD.near - 0.1), 0);
  // someone pacing back and forth across the far line (±2 m) switches once, not every step
  let lvl = 0, flips = 0;
  for (let i = 0; i < 400; i++) {
    const next = lodLevel(lvl, LOD.far + 0.5 + Math.sin(i * 0.3) * 2);
    if (next !== lvl) flips++;
    lvl = next;
  }
  assert.equal(flips, 1);
});

test("a far stand-in's pose: a walk bobs, flight leans in and burns the flame long, the reduced-motion setting keeps it still", () => {
  const walk = poseState();
  let maxBob = 0;
  for (let i = 0; i < 120; i++) maxBob = Math.max(maxBob, farPose(walk, motion({ speed: 3 }), 1 / 60, i / 60).bob);
  assert.ok(maxBob > 0.03 && maxBob <= 0.12, `walking bobs (${maxBob})`);
  assert.ok(walk.lean > 0.05, "leans into the walk");
  const fly = poseState();
  for (let i = 0; i < 120; i++) farPose(fly, motion({ speed: 14, grounded: false, fly: true, climb: 1, vy: 3 }), 1 / 60, i / 60);
  assert.ok(fly.lean > 0.3, `leans into the flight (${fly.lean})`);
  assert.ok(fly.thrust > 2, `a long flame (${fly.thrust})`);
  const still = poseState();
  for (let i = 0; i < 60; i++) farPose(still, motion({ speed: 3 }), 1 / 60, i / 60, true);
  assert.equal(still.bob, 0);
  const swim = poseState();
  for (let i = 0; i < 120; i++) farPose(swim, motion({ speed: 3, grounded: false, swim: 2 }), 1 / 60, i / 60);
  assert.ok(swim.swimK > 0.9 && swim.lean > 1, "flat along the surface");
});

test("vertex clustering keeps a part's shape in fewer triangles", () => {
  const g = new THREE.SphereGeometry(0.5, 48, 32);
  const full = g.index.count / 3;
  const c = cluster(g, 0.08);
  assert.ok(c.index.length / 3 < full * 0.4, `${c.index.length / 3} of ${full}`);
  for (let i = 0; i < c.pos.length; i += 3) {
    const r = Math.hypot(c.pos[i], c.pos[i + 1], c.pos[i + 2]);
    assert.ok(r > 0.4 && r < 0.51, "still a sphere");
  }
  for (const v of c.nor) assert.ok(Number.isFinite(v));
  assert.equal(c.col, undefined, "no colours of its own");
});

test("clustering keeps a part's own colours, and so does what stands in for it far off", async () => {
  const g = new THREE.SphereGeometry(0.5, 48, 32), P = g.attributes.position, col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) col[i * 3 + (P.getY(i) > 0 ? 0 : 2)] = 1; // (red above, blue below)
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const split = (pos, c) => { for (let i = 0; i < pos.length / 3; i++) if (Math.abs(pos[i * 3 + 1]) > 0.1) assert.ok(pos[i * 3 + 1] > 0 ? c[i * 3] > 0.99 && c[i * 3 + 2] < 0.01 : c[i * 3] < 0.01 && c[i * 3 + 2] > 0.99, "its colour where it was"); };
  const c = cluster(g, 0.08);
  assert.equal(c.col.length, c.pos.length);
  split(c.pos, c.col);
  const { liteOf } = await import("../../public/js/meta/stream.js"), root = new THREE.Group();
  root.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true })));
  const far = liteOf(root, { cell: 0.08 }).children[0].geometry;
  assert.ok(far.index.count < g.index.count * 0.5);
  split(far.attributes.position.array, far.attributes.color.array);
  assert.equal(g.attributes.color.array, col, "the part itself is untouched");
});

test("the bake: the real Sendling at a quarter of its triangles, 1.8 m tall, in its tint slots (and its mouth), the full model untouched", async () => {
  const gltf = await sendling();
  const before = [];
  gltf.scene.traverse((o) => before.push([o.name, o.position.toArray().join(), o.quaternion.toArray().join(), o.scale.toArray().join(), o.isMesh ? o.geometry.attributes.position.array.slice(0, 9).join() : "", o.isMesh ? o.material.color.getHexString() : ""]));
  const b = bakeSendling(gltf, 1.8);
  assert.ok(b.tris.body < b.tris.full * 0.35, `${b.tris.body} of ${b.tris.full} triangles`);
  assert.ok(b.tris.flame > 0, "a flame");
  b.body.computeBoundingBox();
  const bb = b.body.boundingBox;
  assert.ok(Math.abs(bb.min.y) < 0.06 && Math.abs(bb.max.y - 1.8) < 0.08, `feet at 0, 1.8 m tall (${bb.min.y.toFixed(3)} to ${bb.max.y.toFixed(3)})`);
  const slots = new Set(b.body.attributes.lodSlot.array);
  for (const s of [0, 1, 2, 3, 4]) assert.ok(slots.has(s), `slot ${s} (own colour, primary, secondary, accent, the mouth's dent)`);
  for (const v of b.body.attributes.normal.array) assert.ok(Number.isFinite(v));
  assert.deepEqual(Object.keys(b.tints).sort(), ["accent", "primary", "secondary"]);
  // the flame sits at the back, low down, where the full model has it
  const at = new THREE.Vector3().setFromMatrixPosition(b.flameAt);
  assert.ok(at.y > 0.2 && at.y < 0.9 && at.z < 0, `the flame point (${at.toArray().map((v) => v.toFixed(2))})`);
  const after = [];
  gltf.scene.traverse((o) => after.push([o.name, o.position.toArray().join(), o.quaternion.toArray().join(), o.scale.toArray().join(), o.isMesh ? o.geometry.attributes.position.array.slice(0, 9).join() : "", o.isMesh ? o.material.color.getHexString() : ""]));
  assert.deepEqual(after, before, "the loaded Sendling (what every full-detail player clones) is exactly as it was");
});

test("the crowd: every far player in two instanced draws, only those in view, in their own tints, growing past its size", async () => {
  const gltf = await sendling();
  const scene = new THREE.Scene();
  const crowd = createCrowd(scene, { gltf, cap: 4 });
  assert.equal(await crowd.ready, true);
  const { bodies, flames } = crowd.meshes;
  assert.ok(bodies.isInstancedMesh && flames.isInstancedMesh);
  const camera = new THREE.PerspectiveCamera(55, 1.6, 0.25, 2400);
  camera.position.set(0, 2, 0);
  camera.lookAt(0, 2, -10);
  camera.updateMatrixWorld(true);
  const root = (x, z) => {
    const r = new THREE.Object3D();
    r.position.set(x, 0, z);
    return r;
  };
  const tint = crowd.tint({ primary: "#ff0000", secondary: "#00ff00", accent: "#0000ff" });
  crowd.begin(camera);
  crowd.put(root(0, -40), tint, poseState());
  crowd.put(root(3, -50), crowd.tint(null), poseState());
  crowd.put(root(0, 40), tint, poseState()); // behind the camera
  crowd.end();
  assert.equal(crowd.stats.far, 3);
  assert.equal(crowd.stats.drawn, 2, "the one behind the camera isn't drawn");
  assert.equal(bodies.count, 2);
  assert.equal(flames.count, 2);
  assert.ok(bodies.visible);
  const tP = bodies.geometry.attributes.lodTintP;
  assert.deepEqual([tP.getX(0), tP.getY(0), tP.getZ(0)], [1, 0, 0], "its own primary");
  const def = new THREE.Color("#9ee81f");
  assert.ok(Math.abs(tP.getX(1) - def.r) < 1e-6, "no colours: the model's own");
  const m = new THREE.Matrix4();
  bodies.getMatrixAt(0, m);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(new THREE.Vector3(0, 0, -40)) < 1e-6);
  // more than its size in view: it grows, and keeps what was put before
  crowd.begin(camera);
  for (let i = 0; i < 9; i++) crowd.put(root(i - 4, -60 - i), tint, poseState());
  crowd.end();
  const grown = crowd.meshes.bodies;
  assert.equal(grown.count, 9);
  grown.getMatrixAt(0, m);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(new THREE.Vector3(-4, 0, -60)) < 1e-6, "the first one put survived the growth");
  assert.equal(scene.children.filter((o) => o.isInstancedMesh).length, 2, "the old meshes are gone");
  // nobody far: nothing drawn
  for (let i = 0; i < 4; i++) {
    crowd.begin(camera);
    crowd.end();
  }
  assert.equal(crowd.meshes.bodies.visible, false);
});
