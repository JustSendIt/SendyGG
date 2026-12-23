// The Send Colosseum's look (UNIVERSE.md §4 "The Send Colosseum"), the parts that are maths: the stadium and its grounds
// build whole on a computer and on a phone, by day and by night, with nothing in them that isn't a number; the hills never
// rise through the plaza or the sand; every hazard's view can be made, played and put away; the training dummy too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
// (a page's few things a place asks for as it is built: pictures come out blank)
const grad = { addColorStop() {} };
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h }; } : /Gradient$|Pattern$/.test(k) ? () => grad : () => {}, set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, classList: { contains: () => false }, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, documentElement: el(), hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.requestAnimationFrame ??= () => 0;
globalThis.Image ??= class {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const { buildStadium } = await import("../../public/js/meta/colosseum/stadium.js");
const { createGrounds, hillAt } = await import("../../public/js/meta/colosseum/grounds.js");
const { createPerils } = await import("../../public/js/meta/colosseum/perils.js");
const { makeDummy } = await import("../../public/js/meta/combat/dummy.js");
const { CENTER, OUTER, SAND } = await import("../../public/js/meta/colosseum/rules.js");
const src = (f) => readFileSync(new URL(`../../public/js/${f}`, import.meta.url), "utf8");

/** Every mesh under `root` is sound: its positions numbers, its normals of length one. → its triangles */
function sound(root, what) {
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position.array, n = o.geometry.attributes.normal?.array;
    for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) assert.fail(`${what} ${o.material.name}: position ${i} is ${p[i]}`);
    if (n) for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (!(l > 0.7 && l < 1.3) && l !== 0) assert.fail(`${what} ${o.material.name}: a normal ${l} long`); }
    if (o.isInstancedMesh) for (let i = 0; i < o.count * 16; i++) if (!Number.isFinite(o.instanceMatrix.array[i])) assert.fail(`${what} ${o.material.name}: an instance that isn't a number`);
    tris += ((o.geometry.index?.count ?? p.length / 3) / 3) * (o.isInstancedMesh ? o.count : 1);
  });
  return tris;
}

for (const [name, phone, night] of [["a computer by day", false, 0], ["a computer by night", false, 1], ["a phone", true, 0]]) test(`the stadium and its grounds build whole on ${name}`, () => {
  const scene = new THREE.Scene(), eye = new THREE.Vector3(CENTER.x, 1.6, CENTER.z);
  const stadium = buildStadium({ scene, phone, night }), grounds = createGrounds({ scene, phone, night, tier: phone ? 1 : 3 });
  for (const at of [eye, new THREE.Vector3(CENTER.x + 70, 2, CENTER.z + 10)]) stadium.update(0.016, 1, night, at), grounds.update(0.016, 1, at, true);
  const tris = sound(scene, name);
  if (process.env.SHOW) console.log(name, Math.round(tris), "triangles");
  assert.ok(tris > 100_000, `${Math.round(tris)} triangles`);
  stadium.lift([[CENTER.x, CENTER.z, 0]]);
  stadium.lift(null);
  stadium.cheer(1);
  stadium.trail.step(CENTER.x, CENTER.z, 0);
  grounds.dispose();
  stadium.dispose();
});

test("the hills stay out of the plaza and the sand", () => {
  for (let k = 0; k < 400; k++) {
    const a = k * 2.399963, r = Math.sqrt(k / 400), h = hillAt(Math.cos(a) * (SAND.a + OUTER.off + 6) * r, Math.sin(a) * (SAND.b + OUTER.off + 6) * r);
    assert.ok(Number.isFinite(h) && h <= 0.05, `${h} m up under the stadium`);
  }
});

test("every hazard has its look, and leaves nothing behind", () => {
  const scene = new THREE.Scene(), before = scene.children.length;
  const perils = createPerils({ scene, puffs: { puff() {}, spark() {} } }), at = { x: CENTER.x, z: CENTER.z };
  for (const kind of ["fireball", "quicksand", "boulder", "spikes", "crate"]) {
    const v = perils.make({ kind, ...at, n: 1, seed: 5, r: 3, angle: 0.4, lane: [-12, 12], at: 0, until: 9000 });
    assert.ok(v, kind);
    for (const step of ["tell", "commit", "live"]) v[step]?.(0.5, 0.016);
    perils.update(0.016);
    sound(scene, kind);
    v.dispose?.();
  }
  perils.dispose?.();
  assert.ok(scene.children.length <= before + 2);
});

test("the training dummy is whole, and drawn in code", () => {
  const d = makeDummy({ tint: "#9ee81f", h: 1.85 });
  assert.ok(sound(d.g, "dummy") > 1500);
  assert.doesNotMatch(src("meta/combat/dummy.js"), /GLTFLoader|\.glb/);
});

test("the page's shaders: smoothstep's edges run upward, and the sand, stone and sails say their own version", () => {
  for (const f of ["surfaces.js", "stadium.js", "grounds.js", "perils.js"]) {
    const s = src(`meta/colosseum/${f}`);
    for (const m of s.matchAll(/smoothstep\((-?[\d.]+), (-?[\d.]+), /g)) assert.ok(Number(m[1]) < Number(m[2]), `${f}: ${m[0]}`);
    assert.doesNotMatch(s, /three\/addons\/geometries/, `${f} asks for a file the site doesn't have`);
    const patched = (s.match(/onBeforeCompile = /g) ?? []).length, keyed = (s.match(/customProgramCacheKey = /g) ?? []).length;
    assert.ok(keyed >= patched, `${f}: ${patched} shaders patched, ${keyed} named`);
  }
});
