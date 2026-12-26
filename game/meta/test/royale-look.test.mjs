// Send Royale's look (UNIVERSE.md §4 "Send Royale"), the parts that are maths: each of the thirty places builds whole on a
// computer and on a phone, with nothing in it that isn't a number and nothing far outside it; the streets' picture says
// road where a road is and never under a house; the lamps stand clear of every door; the sea's bed lies under the sea.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
const { POIS, poiDef } = await import("../../public/js/meta/royale/pois.js");
const { catalogueOf, createIsland, SEA_Y } = await import("../../public/js/meta/royale/map.js");
const { royaleTerrain } = await import("../../public/js/meta/royale/ground.js");
const { solidParts, postParts, rockBox, softBox } = await import("../../public/js/meta/royale/solids.js");
const { trimOf } = await import("../../public/js/meta/royale/trim.js");
const { DRESS, dresser } = await import("../../public/js/meta/royale/poi-dress.js");
const { planOf, lampsOf } = await import("../../public/js/meta/royale/streets.js");
const read = (f) => JSON.parse(readFileSync(new URL(`../../public/models/meta/${f}`, import.meta.url), "utf8")), CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));

/** A geometry is sound: every number one, normals of length one, inside `reach` of the middle. → its triangles */
function sound(g, reach, what) {
  const p = g.attributes.position.array, n = g.attributes.normal?.array, f = g.attributes.aFace?.array;
  for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) assert.fail(`${what}: position ${i} is ${p[i]}`);
  for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i], p[i + 2]) > reach || p[i + 1] < -12 || p[i + 1] > 320) assert.fail(`${what}: a point at ${p[i]}, ${p[i + 1]}, ${p[i + 2]}`);
  if (n) for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (!(l > 0.9 && l < 1.1) && !(l === 0)) assert.fail(`${what}: a normal ${l} long`); }
  if (f) for (let i = 0; i < f.length; i++) if (!Number.isFinite(f[i])) assert.fail(`${what}: aFace ${i} is ${f[i]}`);
  return (g.index?.count ?? p.length / 3) / 3;
}
const geosOf = (v) => (v?.isBufferGeometry ? [v] : v instanceof Map ? [...v.values()].flatMap(geosOf) : Array.isArray(v) ? v.flatMap(geosOf) : v && typeof v === "object" ? Object.values(v).flatMap((x) => (x?.isBufferGeometry || Array.isArray(x) || x instanceof Map ? geosOf(x) : [])) : []);

for (const { id } of POIS) test(`royale look: ${id} builds whole, on a computer and a phone`, () => {
  assert.equal(typeof DRESS[id], "function", "it has its own drawing");
  let most = Infinity;
  for (const phone of [false, true]) {
    const def = poiDef(id), was = JSON.stringify([def.boxes, def.posts]), D = dresser(def, { phone });
    DRESS[id](D);
    const T = trimOf(def, { phone, hidden: D.hidden.box }), S = solidParts(def.boxes, { skip: (b, i) => T.skip(b, i) || D.hidden.box(b) }), P = postParts(def.posts, { phone, skip: D.hidden.post });
    let tris = 0;
    for (const [what, v] of [["solids", S], ["posts", P], ["trim", T.parts], ["dress", D.parts]]) for (const g of geosOf(v)) tris += sound(g, 420, `${id} ${what}`);
    assert.ok(tris > 300 && tris < (phone ? 160_000 : 340_000), `${tris} triangles`);
    assert.ok(tris <= most, "a phone never draws more");
    most = tris;
    assert.equal(JSON.stringify([def.boxes, def.posts]), was, "what stops you and what bullets hit is untouched");
  }
});

test("royale look: rocks and eased boxes stay sound at odd sizes", () => {
  for (const [w, h, d] of [[0.2, 0.2, 0.2], [30, 0.4, 2], [3, 12, 3], [24, 6, 24]]) {
    sound(rockBox([-w / 2, -d / 2, w / 2, d / 2, 0, h], { seed: 7 }), 40, "rock"), sound(rockBox([-w / 2, -d / 2, w / 2, d / 2, 0, h], { seed: 8, lean: 0.9, rough: 1 }), 40, "rock leaning");
    for (const seg of [1, 2, 3, 5]) { const g = softBox(w, h, d, 0.05, seg); sound(g, 40, "box"), g.computeBoundingBox(); const s = g.boundingBox.getSize(new THREE.Vector3()); assert.ok(Math.abs(s.x - w) < 1e-3 && Math.abs(s.y - h) < 1e-3 && Math.abs(s.z - d) < 1e-3, "its full size"); }
  }
});

for (const seed of [7, 4242]) test(`royale look: seed ${seed}'s streets`, () => {
  const map = createIsland(seed, CAT), { data, n } = planOf(map, 1024), S = map.size[0], at = (x, z) => { const k = (Math.min(n - 1, Math.floor((z / S) * n)) * n + Math.min(n - 1, Math.floor((x / S) * n))) * 4; return { road: (data[k] / 255 - 0.5) * 16, laid: (data[k + 1] / 255 - 0.5) * 32, body: (data[k + 2] / 255) * 16 }; };
  let on = 0, all = 0;
  for (const R of map.roads) for (const [x, z] of R.pts) { const c = map.places.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 12); if (c) continue; all++; if (at(x, z).road < 1) on++; }
  assert.ok(all > 50 && on / all > 0.98, `${on} of ${all} road points are road`);
  for (const b of map.buildings) assert.ok(at(b.x, b.z).road > 1.5, `${b.id}: no road under it`);
  const lamps = lampsOf(map);
  assert.ok(lamps.length > 60 && lamps.length < 900, `${lamps.length} lamps`);
  for (const [x, z, a] of lamps) { assert.ok(Number.isFinite(x + z + a)); assert.ok(!map.solidAt(x, map.heightAt(x, z) + 1, z), `a lamp in the open (${x}, ${z})`); }
});

test("royale look: the far sea's bed lies under the sea, never level with it", () => {
  const T = royaleTerrain(createIsland(7, CAT));
  assert.ok(T.VOID_Y + 60 < SEA_Y - 20, "stream-land.js keeps the far land 60 m over VOID_Y");
});

/* ---------- the drop and the loot ---------- */
const { buildFlock, buildGlider, buildRocket } = await import("../../public/js/meta/royale/craft3d.js");
const { chestParts, gearModel, GEAR } = await import("../../public/js/meta/royale/gear3d.js");
const { AMMO, ITEMS } = await import("../../public/js/meta/royale/arsenal.js");
const { DROP } = await import("../../public/js/meta/royale/rules.js");
/** Every mesh in it is sound. → [triangles, meshes, its box] */
const model = (o, reach, what) => { let tris = 0, n = 0; o.updateMatrixWorld(true), o.traverse((m) => { if (m.isMesh) (tris += sound(m.geometry, reach, what)), n++; }); return [tris, n, new THREE.Box3().setFromObject(o)]; };

test("royale look: the ship, on a computer and a phone: its glass floor where the server has you, its hatch open over nothing", async () => {
  const { G, rim, wide } = await import("../../public/js/meta/royale/gondola.js"), { inHall } = await import("../../public/js/meta/royale/cabin.js");
  const [big, n, box] = model(buildRocket(), 60, "rocket"), [small, m] = model(buildRocket({ low: true }), 60, "rocket on a phone");
  assert.ok(n <= 20 && m <= 20 && small < big && big < 130000 && small < 80000, `${n} meshes, ${big} triangles; a phone ${m}, ${small}`);
  assert.ok(box.max.z > 28 && box.max.z < 33 && box.max.x < 13, "its size");
  for (const low of [false, true]) {
    const r = buildRocket({ low });
    r.updateMatrixWorld(true);
    const under = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, DROP.deckY + 1.5, z), new THREE.Vector3(0, -1, 0)).intersectObject(r, true).filter((h) => h.object.visible && h.object.parent.visible);
    // under you, and under everyone aboard: the glass, where the server has your feet; and nothing solid under the middle
    for (const [x, z] of [[G.you.x, G.you.z], ...G.crew]) { const h = under(x, z); assert.ok(h.length && Math.abs(h[0].point.y - DROP.deckY) < 0.05, `a floor at ${x}, ${z}: ${h[0]?.point.y}`); }
    for (const [x, z] of [[0, 1], [-1.5, 3], [2.4, 6.6], [0, 8.4], [0.4, 11.5]]) assert.deepEqual(under(x, z).filter((h) => h.object.material.name !== "royale-pane"), [], `only glass between you and the island at ${x}, ${z}`);
    // the hatch: glass while it's shut, nothing at all once it's open
    r.userData.hatch(0, 0), r.updateMatrixWorld(true);
    assert.ok(under(G.hatch.x + 0.4, G.hatch.z).length > 0, "shut");
    r.userData.hatch(1, 0), r.updateMatrixWorld(true);
    assert.equal(under(G.hatch.x + 0.4, G.hatch.z).length, 0, "open");
  }
  // everyone aboard stands inside its glass; and wherever a lens is asked for, it hangs inside too
  for (const [x, z] of G.crew) assert.ok(Math.abs(x) < wide(1) && z > G.back + 1 && (z <= G.nose || Math.hypot(x / G.half[0], (z - G.nose) / (G.tip[0] - G.nose)) < 0.93), `${x}, ${z}`);
  for (let i = 0; i < 400; i++) { const v = inHall(new THREE.Vector3((i % 20) - 10, G.floor + (i % 7), (i % 41) - 15)); assert.ok(Math.abs(v.x) < G.half[1] && v.z > G.back && v.z < G.tip[1] && v.y < G.top, `a lens at ${v.toArray()}`); }
  assert.deepEqual(rim(0, 4, 14).map(Math.round), [-4, G.back]);
});

test("royale look: space: the sea bends away past the island, never under it, and its edge lies lower the higher you are", async () => {
  const { BEND, bendAt, edgeAt } = await import("../../public/js/meta/royale/orbit.js"), M = createIsland(7, CAT);
  let far = 0;
  for (let a = 0; a < 360; a += 3) far = Math.max(far, M.coastR((a * Math.PI) / 180));
  assert.ok(far < BEND.from + 60 && bendAt(far) < 0.5, `the shore (${far.toFixed(0)} m) stays level`);
  assert.ok(bendAt(6000) > 800 && edgeAt(1490) > edgeAt(700) && edgeAt(1490) > 0.35 && edgeAt(1490) < 0.7, `the edge ${edgeAt(1490).toFixed(2)} rad down`);
});

test("royale look: the wing, yours and everyone's", () => {
  const [tris, n, box] = model(buildGlider(), 4, "glider");
  assert.ok(n <= 6 && tris < 12000 && box.max.x > 2.5 && box.min.y > 0.8, `${n} meshes, ${tris} triangles, from ${box.min.y} m up`);
  assert.ok(sound(buildFlock(48).geometry, 4, "flock") < 6000);
});

test("royale look: a chest, its lid on its hinge, and a model for every item and round", () => {
  const c = chestParts();
  for (const [k, g] of Object.entries(c)) sound(g, 1.4, `chest ${k}`);
  c.lid.computeBoundingBox();
  assert.ok(c.lid.boundingBox.min.z > -0.02 && c.lid.boundingBox.min.y > -0.02, "the lid hangs forward of its hinge");
  for (const key of [...Object.keys(AMMO).map((k) => `ammo:${k}`), ...Object.keys(ITEMS).map((k) => `item:${k}`)]) {
    assert.ok(GEAR.includes(key), `${key} has a model`);
    const [tris, n, box] = model(gearModel(...key.split(":")), 1, key), s = box.getSize(new THREE.Vector3());
    assert.ok(tris < 9000 && n <= 7 && s.y > 0.1 && s.y < 0.9, `${key}: ${tris} triangles, ${n} meshes, ${s.y} m tall`);
  }
});

test("royale look: the pavilion, the lantern and the obelisk stay inside the posts that stop you, and light on a phone", async () => {
  const { grace } = await import("../../public/js/meta/royale/grace.js"), { PAVILION } = await import("../../public/js/meta/royale/map.js");
  for (const [kind, r] of [["pavilion", 0], ["lantern", 0.62], ["obelisk", 1.15]]) {
    const all = grace(kind), tris = all.reduce((n, [, g]) => n + sound(g, 9, kind), 0), few = grace(kind, { phone: true }).reduce((n, [, g]) => n + sound(g, 9, kind), 0);
    assert.ok(tris < 60000 && few <= tris && few < 32000, `${kind}: ${tris} triangles, ${few} on a phone`);
    for (const [fin, g] of all) { const P = g.attributes.position.array; for (let i = 0; i < P.length; i += 3) if (P[i + 1] > 0.05 && P[i + 1] < 1.9) { const d = Math.hypot(P[i], P[i + 2]); if (kind === "pavilion" ? d < PAVILION.r - 0.5 || d > PAVILION.r + 0.5 : d > r) assert.fail(`${kind}: ${fin} at ${d} m, ${P[i + 1]} m up, where nothing stops you`); } }
  }
});

test("royale look: a body falling turns about its middle, lets go of everything on landing, and holds the bar under the wing", async () => {
  const { createAirPose, about } = await import("../../public/js/meta/royale/airpose.js");
  for (const a of [0, 0.4, 1.28, 2.05]) { const [y, z] = about(a), at = new THREE.Vector3(0, 0.85 + y, z).applyEuler(new THREE.Euler(a, 0, 0)); assert.ok(at.distanceTo(new THREE.Vector3(0, 0.85, 0)) < 1e-9, `${a}: its middle stays put`); }
  const air = createAirPose(), who = { root: new THREE.Group(), motion: {} };
  for (let i = 0; i < 60; i++) air.pose(who, "fall", 1 / 30, i / 30);
  assert.ok(who.root.rotation.x > 1.2 && who.motion.touch.Leg_L && who.motion.hips);
  for (const l of Object.values(who.motion.touch)) assert.ok(Number.isFinite(l.at.lengthSq()));
  for (let i = 0; i < 60; i++) air.pose(who, "glide", 1 / 30, i / 30);
  assert.ok(Math.abs(who.root.rotation.x) < 0.01 && who.motion.touch.Shoulder_L.at.x < 0 && who.motion.touch.Shoulder_R.at.x > 0 && !who.motion.touch.Leg_L);
  for (let i = 0; i < 60; i++) air.pose(who, null, 1 / 30, i / 30);
  assert.deepEqual([who.root.rotation.x, who.root.rotation.order, who.motion.touch, who.motion.hips, air.size()], [0, "XYZ", null, null, 0]);
  air.pose(who, "fall", 1 / 30, 0), air.keep(new Set());
  assert.equal(air.size(), 0, "someone gone is let go of");
});

test("royale look: the zone's wall keeps its cells 10 to 23 m wide as it closes, a whole number round", async () => {
  const { cellsRound } = await import("../../public/js/meta/royale/zonewall.js");
  for (let r = 40; r < 2600; r *= 1.07) { const n = cellsRound(r), w = (r * Math.PI * 2) / n; assert.ok(Number.isInteger(n) && w > 10 && w < 23, `${r} m: ${n} cells, ${w} m`); }
  assert.ok(cellsRound(1) >= 12);
});
