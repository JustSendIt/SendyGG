// The Crystal Palace's districts (the owner, 2026-12-05: "each district is a different biome with different natural
// elements ... like the natural grass and flowers and trees and bushes etc from the sendy universe ... Also fix the
// drop off into the water so it's more like a beach with a gradual incline than a straight drop off"): every district
// has a biome of its own, built only from plants and props the islands have; and the land's edge is a beach, flat
// where things stand, sloping gently into the sea. (Since 2026-12-06 it's one land, "no water in between": the only
// shore is the outer one, every district's stretch of it a beach.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { BIOMES } from "../../public/js/meta/biomes.js";
import { DISTRICTS } from "../../public/js/meta/worlds.js";
import { locationsOf } from "../../tools/universe-twins.mjs";

// (the plants' modules are the browser's: as trees.test.mjs, a stand-in page for them)
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, documentElement: { classList: { contains: () => false } }, hidden: false, querySelector: () => null };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
const { SPECIES: TREE_SPECIES } = await import("../../public/js/meta/trees.js");
const { SPECIES_IDS: FLOWERS } = await import("../../public/js/meta/flora.js");
const { SHAPES } = await import("../../public/js/meta/props.js");

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const JSON3 = JSON.parse(readFileSync(path.join(GAME, "public/meta/universe3d.json"), "utf8"));
const L = buildSpiral(JSON3, locationsOf().LOCATIONS);

test("biomes: every district its own, from the islands' plants and props", () => {
  assert.deepEqual(Object.keys(BIOMES).sort(), DISTRICTS.map((d) => d.id).sort());
  const names = new Set();
  for (const [id, b] of Object.entries(BIOMES)) {
    assert.ok(!names.has(b.name), `${id}: a biome of its own`), names.add(b.name);
    for (const k of ["top", "lip", "rock", "rock2", "road", "sand"]) assert.match(b.ground[k], /^#[0-9a-f]{6}$/, `${id} ${k}`);
    for (const [kind, n] of b.plan) {
      assert.ok(["tree", "pine", "bush", "flower"].includes(kind) || SHAPES[kind], `${id}: ${kind} is something the islands grow`);
      assert.ok(n > 0);
    }
    for (const [kind, list] of Object.entries(b.trees)) for (const [sp] of list) assert.ok(TREE_SPECIES[sp], `${id} ${kind}: ${sp}`);
    for (const sp of Object.keys(b.flowers)) assert.ok(FLOWERS.includes(sp), `${id}: ${sp}`);
    // anything it plants as a tree, pine or bush has species to become
    for (const [kind] of b.plan) if (["tree", "pine", "bush"].includes(kind)) assert.ok(b.trees[kind]?.length, `${id}: which ${kind}s`);
  }
  assert.ok(Object.values(BIOMES).filter((b) => b.grass).length >= 6, "most districts are grassy");
});

test("beaches: flat where things stand, a gentle slope into the sea, every district's shore a beach and nothing inland", () => {
  const B = L.beach;
  assert.ok(B && B.in > 0 && B.out > 0);
  // every building's footprint and every doorstep stands level
  for (const p of L.places.values())
    for (let a = 0; a < 24; a++) {
      const x = p.x + Math.cos((a / 24) * Math.PI * 2) * (p.fit + 1.2), z = p.z + Math.sin((a / 24) * Math.PI * 2) * (p.fit + 1.2);
      assert.ok(L.groundAt(x, z) > -0.05, `${p.id}'s footprint at ${a}`);
    }
  for (const b of L.paths) for (const [x, z] of [[b.ax, b.az], [b.bx, b.bz]]) assert.ok(L.groundAt(x, z) > -0.05, "a gate path's end");
  // the slope where the sand meets the water, all round the land: gentle along most of the shore, never a wall
  const slopes = [], shores = new Set();
  const [x0, z0, x1, z1] = L.bounds;
  for (let x = x0 - 20; x < x1 + 20; x += 1.3)
    for (let z = z0 - 20; z < z1 + 20; z += 1.3) {
      const y = L.groundAt(x, z);
      if (y > -2.1 || y < -2.3) continue;
      const gx = L.groundAt(x + 0.5, z) - L.groundAt(x - 0.5, z), gz = L.groundAt(x, z + 0.5) - L.groundAt(x, z - 0.5);
      if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
      shores.add(L.regionAt(x, z));
      assert.ok(L.landAt(x, z) > 0, `the waterline at ${x.toFixed(1)},${z.toFixed(1)} is on the land's one shore`);
      slopes.push(Math.hypot(gx, gz));
    }
  const q = (a, p) => [...a].sort((m, n) => m - n)[Math.floor(p * (a.length - 1))];
  assert.ok(slopes.length > 600, `the waterline found all round (${slopes.length})`);
  for (const d of L.districts) assert.ok(shores.has(d.id), `${d.id} has a beach`);
  assert.ok(!shores.has("palace"), "the palace stands inland");
  assert.ok(q(slopes, 0.5) < 0.36, `the beaches slope gently (median ${q(slopes, 0.5).toFixed(2)} m per m)`);
  assert.ok(q(slopes, 0.95) < 0.6, `and none steeply (95th percentile ${q(slopes, 0.95).toFixed(2)})`);
});
