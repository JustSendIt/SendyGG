// Send Royale Arenas' look (UNIVERSE.md §4 "Send Royale Arenas"), the parts that are maths: each of the ten maps dresses
// whole on a computer and on a phone, with nothing in it that isn't a number; and dressing one never touches the layout the
// match server plays on (the walls you hit are the ones it was laid out with).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
// (a page's few things a place asks for as it is built: pictures come out blank)
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k === "measureText" ? () => ({ width: 50 }) : k === "getImageData" || k === "createImageData" ? (...a) => { const [w, h] = a.slice(-2); return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } : k.toString().startsWith("create") ? () => ({ addColorStop() {} }) : () => {}, set: (t, k, v) => ((t[k] = v), true) });
const el = () => ({ getContext: () => ctx, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, append() {}, width: 1, height: 1 });
globalThis.document ??= { addEventListener() {}, createElement: el, createElementNS: el, hidden: false, fonts: { ready: Promise.resolve(), load: async () => [] } };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.requestAnimationFrame ??= () => 0;
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.location ??= { search: "", href: "http://localhost/" };
const IDS = ["market", "quarter", "port", "station", "tower", "subway", "hangar", "temple", "railyard", "suburb"], DEFS = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, (await import(`../../public/js/meta/royale/arenas/${id}.js`)).default])));
const { ARENA_DRESS, dressed } = await import("../../public/js/meta/royale/arena-dress.js");
const { atOnce } = await import("../../public/js/engine/breath.js");
const { arenaKit } = await import("../../public/js/meta/royale/arena-parts.js");
const { raise, surfaces } = await import("../../public/js/meta/royale/placed.js");

/** A geometry is sound: every number one, normals of length one, inside `reach` of the middle. → its triangles */
function sound(g, reach, what) {
  const p = g.attributes.position.array, n = g.attributes.normal?.array, f = g.attributes.aFace?.array;
  for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) assert.fail(`${what}: position ${i} is ${p[i]}`);
  for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i], p[i + 2]) > reach || p[i + 1] < -12 || p[i + 1] > 320) assert.fail(`${what}: a point at ${p[i]}, ${p[i + 1]}, ${p[i + 2]}`);
  if (n) for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (!(l > 0.9 && l < 1.1) && !(l === 0)) assert.fail(`${what}: a normal ${l} long`); }
  if (f) for (let i = 0; i < f.length; i++) if (!Number.isFinite(f[i])) assert.fail(`${what}: aFace ${i} is ${f[i]}`);
  return (g.index?.count ?? p.length / 3) / 3;
}


for (const id of IDS) for (const phone of [false, true]) test(`${id} dresses whole${phone ? " on a phone" : ""}, its layout untouched`, () => {
  const def = DEFS[id], before = JSON.stringify([def.boxes, def.posts, def.marks]), own = dressed(def), D = arenaKit(own, { phone });
  assert.ok(ARENA_DRESS[id], `${id} has no dressing`);
  atOnce(ARENA_DRESS[id](D, { night: 0.7, low: phone, tier: phone ? 1 : 3 }));
  const S = surfaces({ low: phone }), g = new THREE.Group(), it = raise({ def: own, D, S, g, phone, lid: def.look.indoor ?? 1e9 });
  let r = it.next();
  while (!r.done) r = it.next();
  let tris = 0;
  g.traverse((o) => { if (o.isMesh) tris += sound(o.geometry, 420, `${id} ${o.material.name}`) * (o.isInstancedMesh ? o.count : 1); });
  assert.ok(tris > 3000, `${id}: ${tris} triangles`);
  assert.ok(tris < (phone ? 480000 : 1500000), `${id}: ${Math.round(tris)} triangles is too many`);
  if (process.env.SHOW) console.log(id, phone ? "phone" : "computer", Math.round(tris), "triangles,", g.children.length, "meshes");
  assert.equal(JSON.stringify([def.boxes, def.posts, def.marks]), before, `${id}: dressing changed the layout`);
});
