// Christmas on everything (public/js/meta/xmasdeco.js; the owner, 2026-12-07: "add christmas decoration around the crystal
// palace and all the trees and buildings that also go away after dec 25th with the other decorations"): up through
// 31 December (the owner, 2026-12-25: "until the end of the year") and down after it with the rest (one switch, the server's dates); and every piece on what it decorates,
// nothing floating: the palace's garlands on its handrails, festoons from its capitals and its rim, wreaths on its door
// and gate; each tree's lights tucked among its own leaves; each building's lights on its roof edge, its wreath on the
// wall over its door, its garlands on the doorway and the lamp posts (read off the model's own voxels).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";

// just enough of a browser for trees.js to load (the textures are drawn only in the world)
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { classList: { contains: () => false } }, hidden: false, querySelector: () => null };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { DECO, decorUp, palaceParts, treeWearGeo, buildingParts } = await import("../../public/js/meta/xmasdeco.js");
const { speciesGeometry } = await import("../../public/js/meta/trees.js");
const { buildSpiral } = await import("../../public/js/meta/layout-spiral.js");
const { createColliders } = await import("../../public/js/meta/collide.js");
const { buildPalace } = await import("../../public/js/meta/palace.js");
const { locationsOf } = await import("../../tools/universe-twins.mjs");
const { dressAll } = await import("../../tools/xmas-dress.mjs");

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (f) => readFileSync(path.join(GAME, f), "utf8");

test("xmas deco: up from 1 December to the end of the year (Eastern), down after it, on the server's dates and the same switch as the rest", () => {
  const server = JSON.parse(read("meta/presents.json")).decor;
  assert.deepEqual([Date.parse(server.from), Date.parse(server.to)], [DECO.season.from, DECO.season.to], "the client's own dates are the server's");
  const at = (...a) => decorUp(Date.UTC(...a), DECO.season);
  assert.equal(at(2026, 10, 30, 23, 59, 59), false, "not before December");
  assert.equal(at(2026, 11, 1), true, "up on the 1st");
  assert.equal(at(2026, 11, 25, 12), true, "up on Christmas Day");
  assert.equal(at(2026, 11, 26), true, "still up once the 25th is over");
  assert.equal(at(2027, 0, 1, 4, 59, 59), true, "up to the last second of the 31st in Eastern time");
  assert.equal(at(2027, 0, 1, 5), false, "down once the year is over there");
  assert.equal(at(2027, 0, 2), false, "and stays down");
  assert.equal(decorUp(Date.UTC(2027, 0, 15), DECO.season, "1"), true, "?xmas=1 puts them up any day");
  assert.equal(decorUp(Date.UTC(2026, 11, 10), DECO.season, "0"), false, "?xmas=0 never");
  // everything new hangs under the decorations' own group (xmas.js hides it, and updates it, only while they're up)
  const x = read("public/js/meta/xmas.js");
  assert.match(x, /createDeco\(\{ meta, parent: decorG/, "built under the decorations' group");
  assert.match(x, /decorG\.visible = on;/, "which the one switch shows and hides");
  assert.match(x, /if \(on && deco\) deco\.update\(/, "and moves only while they're up");
  assert.match(x, /decorOn = \(\) => decorUp\(now\(\), decor, force\)/, "the same rule as the trees, canes and lights");
});

// --- the palace --------------------------------------------------------------------------------------------------------
const L = buildSpiral(JSON.parse(read("public/meta/universe3d.json")), locationsOf().LOCATIONS);
const C = createColliders(L);
const root = new THREE.Group();
const palace = buildPalace(root, L, C, {});
root.updateMatrixWorld(true);
// its surfaces (stone, gold, crystal: the merged meshes) in 1 m cells, for "how far is this from the palace"
const cells = new Map(), key = (i, j, k) => `${i},${j},${k}`;
root.traverse((o) => {
  if (!o.isMesh || o.isInstancedMesh || !/palace-(crystal|stone|gold|neon)/.test(o.name)) return;
  const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count;
  for (let t = 0; t < n; t += 3) {
    const tri = [0, 1, 2].map((q) => new THREE.Vector3().fromBufferAttribute(P, I ? I.getX(t + q) : t + q).applyMatrix4(o.matrixWorld));
    const lo = tri.reduce((a, v) => a.min(v), tri[0].clone()).floor(), hi = tri.reduce((a, v) => a.max(v), tri[0].clone()).floor();
    if ((hi.x - lo.x + 1) * (hi.y - lo.y + 1) * (hi.z - lo.z + 1) > 4000) continue; // (none that big touches a decoration)
    const T = new THREE.Triangle(...tri);
    for (let i = lo.x; i <= hi.x; i++) for (let j = lo.y; j <= hi.y; j++) for (let k = lo.z; k <= hi.z; k++) (cells.get(key(i, j, k)) ?? cells.set(key(i, j, k), []).get(key(i, j, k))).push(T);
  }
});
const cp = new THREE.Vector3(), q = new THREE.Vector3();
function nearPalace(p, reach) {
  let best = Infinity;
  q.set(...p);
  const r = Math.ceil(reach);
  for (let i = Math.floor(p[0]) - r; i <= Math.floor(p[0]) + r; i++)
    for (let j = Math.floor(p[1]) - r; j <= Math.floor(p[1]) + r; j++)
      for (let k = Math.floor(p[2]) - r; k <= Math.floor(p[2]) + r; k++) for (const T of cells.get(key(i, j, k)) ?? []) best = Math.min(best, T.closestPointToPoint(q, cp).distanceTo(q));
  return best;
}
const blocked = (x, y, z) => C.ground(x, z, y + 0.3, 0) > y - 2.3; // (xmasdeco.js createDeco's: a floor just under it)

test("xmas deco: the Crystal Palace dressed all over, every piece on the palace, nothing floating", () => {
  const P = palaceParts(palace.deco, { blocked });
  const kinds = new Map();
  for (const a of P.anchors) kinds.set(a.what, (kinds.get(a.what) ?? 0) + 1);
  const D = palace.deco, runs = D.rails.filter((r) => r.posts.length > 1).length;
  assert.ok((kinds.get("rail garland") ?? 0) > D.rails.reduce((s, r) => s + r.posts.length - 1, 0) * 0.9, "a garland along every balustrade, pedestal to pedestal");
  assert.ok(runs >= 10, `the terraces, the Deck and both sides of the Grand Stair (${runs} runs)`);
  assert.ok((kinds.get("tier festoon") ?? 0) >= 2 * 40, `festoons on the tiers' walls (${(kinds.get("tier festoon") ?? 0) / 2})`);
  assert.ok((kinds.get("deck festoon") ?? 0) >= 18, `festoons round the Ascension Deck's rim (${kinds.get("deck festoon")})`);
  assert.ok((kinds.get("deck bauble's ribbon") ?? 0) >= 6, "big baubles hung under it");
  for (const w of ["front door's wreath", "gate wreath's ribbon", "spire's crown"]) assert.ok(kinds.get(w), `${w}`);
  assert.ok(P.bulbs.length > 2000, `string lights along it all (${P.bulbs.length})`);
  const bad = [];
  for (const a of P.anchors) {
    const d = nearPalace(a.at, a.tol + 1);
    if (d > a.tol) bad.push(`${a.what} ${d.toFixed(2)} m off at ${a.at.map((v) => v.toFixed(1))}`);
  }
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} of ${P.anchors.length} pieces float clear of the palace`);
  // no festoon through a walkway (the stair hugging a tier): none hung where someone stands
  // (the festoons' bulbs: what's hung only where nobody walks. A rail's garland lies on its handrail, over the floor)
  const fixed = new Set(palaceParts(palace.deco, { blocked: () => true }).bulbs.map((p) => p.join()));
  for (const p of P.bulbs) if (!fixed.has(p.join()) && blocked(...p)) assert.fail(`a festoon's bulb where people walk, at ${p.slice(0, 3).map((v) => v.toFixed(1))}`);
  // and within its budget (the palace itself is held under 140k: palace-stair.test.mjs)
  const tri = (g) => g.index.count / 3;
  assert.ok(tri(P.green) + tri(P.trim) < 70000, `the garlands and trim: ${tri(P.green) + tri(P.trim)} triangles`);
  const lo = palaceParts(palace.deco, { blocked, phone: true });
  assert.ok(tri(lo.green) + tri(lo.trim) < 45000 && lo.bulbs.length < P.bulbs.length * 0.75, "fewer on a phone");
});

// --- the trees -----------------------------------------------------------------------------------------------------------
test("xmas deco: every dressed tree's lights tucked among its own leaves, baubles on the evergreens, within budget", () => {
  for (const [sp, o] of Object.entries(DECO.dressed)) {
    const g = speciesGeometry(sp)[1], wear = treeWearGeo(g, o);
    assert.ok(wear, `${sp} wears something`);
    const spots = wear.userData.spots, lit = spots.filter((s) => s[3]).length, balls = spots.length - lit;
    assert.ok(lit >= (sp === "boxwood" ? 6 : 30), `${sp}: a string of lights round its crown (${lit})`);
    assert.equal(balls > 0, Boolean(o.baubles), `${sp}: baubles only on the evergreens (${balls})`);
    assert.ok(wear.attributes.position.count < 1200, `${sp}: ${wear.attributes.position.count} vertices a tree`);
    const P = g.attributes.position, Lf = g.attributes.aLeaf;
    for (const [x, y, z] of spots) {
      let d = Infinity;
      for (let i = 0; i < P.count; i++) if (Lf.getX(i) > 0.5) d = Math.min(d, Math.hypot(P.getX(i) - x, P.getY(i) - y, P.getZ(i) - z));
      assert.ok(d < 0.4, `${sp}: a light ${d.toFixed(2)} m from its nearest leaf, at ${[x, y, z].map((v) => v.toFixed(2))}`);
    }
    // a bulb bends as the leaves round it do (the trunk's bend), never flutters on its own
    const W = wear.attributes.aWind;
    for (let i = 0; i < W.count; i++) assert.ok(W.getX(i) >= 0 && W.getX(i) <= 1.5 && W.getY(i) === 0, `${sp}: a bulb's bend`);
  }
});

// --- the buildings -------------------------------------------------------------------------------------------------------
test("xmas deco: each landmark's dressing read off its own model, current, and on it (eaves, wreath, doorway, lamp posts)", () => {
  const file = JSON.parse(read("public/meta/xmas-dress.json"));
  const bad = [];
  let eaves = 0, wreaths = 0, swags = 0, posts = 0;
  const out = dressAll({
    log: (f, d, V) => {
      const { lo, cell } = V, solid = (x, y, z) => V.solidAt(Math.floor((x - lo[0]) / cell), Math.floor((y - lo[1]) / cell), Math.floor((z - lo[2]) / cell));
      const under = (x, y, z, reach) => {
        for (let dy = 0; dy <= reach; dy += cell / 2) if (solid(x, y - dy, z)) return true;
        return false;
      };
      for (const run of d.eaves) for (const [x, y, z] of run) (eaves++, under(x, y, z, 0.35) || bad.push(`${f}: an eave light over nothing at ${[x, y, z]}`));
      for (const [x, y, z, r] of d.wreaths) {
        wreaths++;
        if (!solid(x, y, z - 0.3) && !solid(x, y + r * 0.5, z - 0.3)) bad.push(`${f}: a wreath off its wall at ${[x, y, z]}`);
        if (solid(x, y, z) || solid(x, y + r * 0.6, z + 0.1)) bad.push(`${f}: a wreath in a wall at ${[x, y, z]}`);
      }
      if (d.swag) {
        swags++;
        for (const [x, y, z] of d.swag) if (solid(x, y, z) || ![0.2, 0.35, 0.5, 0.65, 0.8].some((dz) => solid(x, y, z - dz) || solid(x, y + 0.3, z - dz) || solid(x, y - 0.3, z - dz))) bad.push(`${f}: the doorway's garland off the wall at ${[x, y, z]}`);
      }
      const post = (x, y, z) => [-0.15, 0, 0.15].some((dx) => [-0.15, 0, 0.15].some((dz) => [0, 0.25, 0.5].some((dy) => solid(x + dx, y + dy, z + dz))));
      for (const [x, z, top] of d.posts) (posts++, post(x, 1.2, z) && post(x, top - 1.3, z) ? 0 : bad.push(`${f}: a lamp post that isn't at ${[x, z]}`));
    },
  });
  assert.equal(JSON.stringify(out) + "\n", JSON.stringify(file) + "\n", "xmas-dress.json is what the models make: run node game/tools/xmas-dress.mjs");
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} pieces off their building`);
  const n = Object.keys(out).length;
  assert.ok(n >= 140, `every landmark of both worlds (${n})`);
  assert.ok(Object.values(out).filter((d) => d.eaves.length).length >= n - 4, "lights along nearly every one's eaves");
  assert.ok(Object.values(out).filter((d) => d.wreaths.length).length >= n - 6, `a wreath over nearly every front door (${wreaths})`);
  assert.ok(swags >= n * 0.8 && posts >= 60, `garlands round the doorways (${swags}) and up the lamp posts (${posts})`);
  // placed in the world by its model's own transform: a building turned and scaled, its wreath facing out of its front
  const M = new THREE.Matrix4().compose(new THREE.Vector3(100, 2, -50), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), new THREE.Vector3(1.4, 1.4, 1.4));
  const B = buildingParts(out["place-forge.glb"], M, 1.4);
  assert.ok(B.bulbs.length > 40 && B.wreaths.length === 1 && B.green.I.length > 0, "the forge's lights, wreath and garlands");
  const turn = new THREE.Quaternion();
  B.wreaths[0].decompose(new THREE.Vector3(), turn, new THREE.Vector3());
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
  assert.ok(front.x > 0.99, "its wreath faces the way the building does");
  assert.ok(B.bulbs.every((b) => b[4] !== "#ff2bd6" && !/^#ff[0-9a-f]{2}[c-f][0-9a-f]$/i.test(b[4]) && b[1] > 2), "warm white, red and green; none pink; none at the ground");
});
