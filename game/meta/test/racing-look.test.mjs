// Send Racing's look (UNIVERSE.md §4 "Send Racing"), the parts that are maths: every course builds whole at each quality,
// nothing on it is a number that isn't one or a thing far bigger than it should be, rocks drawn a shape at a time are the
// same rocks, a car's tail and wheels are sound, and no light on screen can burn a hole in the picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
// (a page's few things a course asks for as it is built: pictures come out blank)
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : () => ({ addColorStop() {} }), set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.requestAnimationFrame ??= () => 0;
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { courseOf, COURSE_IDS } = await import("../../public/js/racing/courses.js");
const { buildCourseScene } = await import("../../public/js/racing/scene.js");
const { byForm } = await import("../../public/js/racing/build.js");
const { turn, buildWheel } = await import("../../public/js/meta/circuit/wheel.js");

const stage = () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#ffffff", 1, 100);
  const E = { scene, camera: new THREE.PerspectiveCamera(), renderer: { capabilities: { getMaxAnisotropy: () => 4 }, info: { render: {} }, initTexture() {}, getPixelRatio: () => 1 } };
  return { E, light: { dir: new THREE.Vector3(0.4, 0.7, 0.3).normalize(), setMood() {}, key: new THREE.DirectionalLight(), hemi: new THREE.HemisphereLight(), mood: { sun: [40, 30, "#fff1d8", 3.2], sky: ["#cfe4ff", "#6b7a58", 1] } } };
};
const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };

for (const id of COURSE_IDS) test(`racing look: ${id} builds at low and high quality, every piece a sound size`, () => {
  for (const tier of [1, 3]) {
    const { E, light } = stage(), m = new THREE.Matrix4(), s = new THREE.Vector3();
    buildCourseScene({ E, light, K: courseOf(id), tier });
    let meshes = 0;
    E.scene.traverse((o) => {
      if (!o.geometry) return;
      meshes++;
      assert.ok(finite(o.geometry.attributes.position?.array ?? []), `${o.name || o.type}: a corner that is no number (quality ${tier})`);
      // (an instance's s is its size: a distance along the track left in it draws a post a kilometer tall)
      if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) o.getMatrixAt(i, m), s.setFromMatrixScale(m), assert.ok(finite(m.elements) && Math.max(s.x, s.y, s.z) < 60, `${o.name || o.material?.name}: scaled ${s.toArray().map((v) => v.toFixed(1))} (quality ${tier})`);
    });
    assert.ok(meshes > 20, `${meshes} meshes`);
  }
});

test("racing look: rocks drawn a shape at a time are the same rocks, each in one place", () => {
  const box = (f) => { const g = new THREE.BoxGeometry(); g.setAttribute("aForm", new THREE.BufferAttribute(new Float32Array(24).fill(f), 1)); return g; };
  const two = new THREE.BufferGeometry(), a = box(0), b = box(1), join = (n, k) => new THREE.BufferAttribute(new Float32Array([...a.attributes[n].array, ...b.attributes[n].array]), k);
  for (const [n, k] of [["position", 3], ["normal", 3], ["aForm", 1]]) two.setAttribute(n, join(n, k));
  two.setIndex([...a.index.array, ...[...b.index.array].map((i) => i + 24)]);
  const N = 40, im = new THREE.InstancedMesh(two, new THREE.MeshBasicMaterial(), N), far = new THREE.InstancedMesh(two, im.material, N), at = new Map();
  for (let i = 0; i < N; i++) im.setMatrixAt(i, new THREE.Matrix4().setPosition(i * 25, 0, i % 7)), im.setColorAt(i, new THREE.Color((i % 2) / 8 + 0.01, 0, 0));
  im.userData.far = far;
  const root = new THREE.Group(), R = byForm(root, im, { cell: 160, near: 70, far: 5000 }), m = new THREE.Matrix4(), p = new THREE.Vector3();
  R.cull(new THREE.Vector3(0, 0, 0));
  for (const o of root.children) if (o.visible) for (let i = 0; i < o.count; i++) o.getMatrixAt(i, m), p.setFromMatrixPosition(m), at.set(p.x, (at.get(p.x) ?? 0) + 1), assert.equal(o.geometry.index.count, 36, "its own shape only");
  assert.equal(at.size, N);
  assert.ok([...at.values()].every((n) => n === 1), "none drawn twice");
});

test("racing look: a wheel is as wide and as tall as the car says", () => {
  const g = turn([[0.3, -0.1], [0.34, 0], [0.3, 0.1]], 24);
  g.computeBoundingBox();
  const d = g.boundingBox.getSize(new THREE.Vector3()).toArray().sort((x, y) => x - y);
  assert.ok(Math.abs(d[0] - 0.2) < 0.01 && Math.abs(d[2] - 0.68) < 0.02, d.map((v) => v.toFixed(3)).join());
  assert.equal(typeof buildWheel, "function");
});

test("racing look: no highlight can turn a pixel infinite (the bloom spreads one into a black block)", () => {
  const read = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), "utf8");
  assert.match(read("meta/engine.js"), /clamp\( texture2D\( tDiffuse, vUv \), 0\.0, 60\.0 \)/);
  assert.equal(read("engine/cinema.js").match(/clamp\(texture2D\(tDiffuse, (vUv\)|uv\)\.rgb), 0\.0, 400\.0\)/g)?.length, 2);
  assert.match(read("engine/land.js"), /#endif\s*[^`]*roughnessFactor = max\(0\.16, roughnessFactor\)/, "the wet road's floor is after its puddles");
});
