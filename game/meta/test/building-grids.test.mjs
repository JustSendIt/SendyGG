// The glowing Send tile round every building stays clear (the owner, 2026-12-13: "don't have grass over the building
// grids"): in both worlds no blade of the ground's grass and no flower grows on one or leans over it (flora.js plots,
// world.js tileOf). And Frens Plaza's fountain glows ("make the fountain glow"): no stone lies over its water.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { buildLayout } from "../../public/js/meta/layout.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { MAP } from "../../public/js/engine/art/layout.js";
import { scaleAt } from "../../tools/room-fit.mjs";
import { locationsOf } from "../../tools/universe-twins.mjs";

globalThis.document ??= { addEventListener() {}, hidden: false }; // (flora.js reads the page's settings through the engine's loop)
const { createFlora, inPlot, PLOT_GAP, plotBoxes } = await import("../../public/js/meta/flora.js");

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, f), "utf8"));
const { LOCATIONS, REGIONS } = locationsOf();
const WORLDS = {
  "Sendy Universe": [buildSpiral(read("public/meta/universe3d.json"), LOCATIONS), read("public/models/meta/manifest.json").landmarks],
  "the Playground": [buildLayout(read("public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS), read("public/models/meta/manifest.classic.json").landmarks],
};
const tileOf = (man) => (p) => {
  const e = man[p.id] ?? { footprint: [14, 14] }, k = scaleAt(p, e); // (a place with no model keeps its stand-in's tile)
  return { hw: (e.footprint[0] / 2) * k, hd: (e.footprint[1] / 2) * k };
};

test("a Send tile is the building's own box, turned with it, with a blade's lean round it", () => {
  const [t] = plotBoxes([{ x: 10, z: -4, ry: Math.PI / 4 }], () => ({ hw: 6, hd: 3 }));
  assert.equal(t.hw, 6 + PLOT_GAP);
  const at = (lx, lz) => [10 + (lx + lz) * Math.SQRT1_2, -4 + (lz - lx) * Math.SQRT1_2];
  assert.ok(inPlot(t, ...at(5.9, 2.9)) && inPlot(t, ...at(-6.3, -3.3)));
  assert.ok(!inPlot(t, ...at(2.9, 5.9)) && !inPlot(t, ...at(6.6, 0)));
  assert.deepEqual(plotBoxes([{ x: 0, z: 0, ry: 0 }], null), []);
});

for (const [name, [L, man]] of Object.entries(WORLDS))
  test(`building grids (${name}): no grass and no flower on any building's glowing grid, and the lawn still comes up to it`, () => {
    const flora = (plots) => {
      const f = createFlora({ root: new THREE.Group(), layout: L, avoid: () => false, plots });
      for (const r of L.regionIds) f.region(r, {});
      return f;
    };
    const now = flora(tileOf(man)), old = flora(null);
    const boxes = plotBoxes(L.places.values(), tileOf(man));
    let points = 0, was = 0, lawn = 0;
    const bad = [];
    [...L.places.values()].forEach((p, i) => {
      const t = boxes[i], at = (lx, lz) => [p.x + lx * t.c + lz * t.s, p.z - lx * t.s + lz * t.c];
      for (let u = -1; u <= 1.001; u += 0.1)
        for (let v = -1; v <= 1.001; v += 0.1) {
          const [x, z] = at(u * (t.hw - 0.01), v * (t.hd - 0.01));
          for (const r of L.regionIds) {
            const g = now.growsAt(r, x, z);
            if (!g) continue;
            points++;
            if (old.growsAt(r, x, z).grass) was++;
            if (g.grass || g.flower) bad.push(`${p.id} (${r}) at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          }
        }
      // just outside the tile's sides the lawn grows on (where it did before)
      for (const [lx, lz] of [[t.hw + 0.3, 0], [-t.hw - 0.3, 0], [0, -t.hd - 0.3]]) if (now.growsAt(p.region, ...at(lx, lz))?.grass) lawn++;
    });
    assert.deepEqual(bad.slice(0, 8), []);
    assert.ok(points > 10_000, `${points} points looked at`);
    assert.ok(was > points * 0.1, `(it did grow there before: ${was})`);
    assert.ok(lawn > L.places.size * 0.4, `the lawn comes right up to the grids (${lawn})`);
  });

test("Frens Plaza's fountain: its water lies over the stone in both worlds' models, so it glows", () => {
  for (const file of ["place-plaza.glb", "classic/place-plaza.glb"]) {
    const buf = readFileSync(path.join(GAME, "public/models/meta", file)), n = buf.readUInt32LE(12);
    const doc = JSON.parse(buf.subarray(20, 20 + n).toString()), bin = buf.subarray(28 + n);
    const tops = (mat) => {
      // the highest vertex of `mat` within the basin, 1.4 to 3 m from its middle, under 2 m up
      let top = -Infinity;
      for (const prim of doc.meshes[doc.nodes.find((x) => /_Body$/.test(x.name)).mesh].primitives) {
        if (doc.materials[prim.material].name !== mat) continue;
        const a = doc.accessors[prim.attributes.POSITION], v = doc.bufferViews[a.bufferView], st = v.byteStride ?? 12, o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
        for (let k = 0; k < a.count; k++) {
          const [x, y, z] = [0, 4, 8].map((c) => bin.readFloatLE(o + k * st + c));
          const d = Math.hypot(x, z + 0.7);
          if (d > 2.9 && d < 3.45 && y < 2) top = Math.max(top, y);
        }
      }
      return top;
    };
    const water = tops("Neon_GlowWater"), stone = tops("Toy_StoneL");
    assert.ok(water > stone + 0.03, `${file}: water at ${water.toFixed(2)}, stone at ${stone.toFixed(2)}`);
    assert.ok(water < stone + 0.1, `${file}: brimming, not floating`);
  }
});
