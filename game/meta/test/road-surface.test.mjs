// The roads are one surface in each world (meta/road-surface.js; islands.js draws it): never two road faces at the
// same height (they flicker: z-fighting), no dash on another road, every road on its world's flat ground. The owner,
// 2026-12-08: "Fix the roads so none overlap and glitch out".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLayout } from "../../public/js/meta/layout.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { MAP } from "../../public/js/engine/art/layout.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { DASH_Y, ROAD_W, ROAD_Y, coverAt, roadDashes, roadSurface, segDist } from "../../public/js/meta/road-surface.js";

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const { LOCATIONS, REGIONS } = locationsOf();
const WORLDS = {
  "Sendy Universe": buildSpiral(rd("../../public/meta/universe3d.json"), LOCATIONS),
  Playground: buildLayout(rd("../../public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS),
};
const R = ROAD_W / 2;
const half = (s) => (s[6] ?? ROAD_W) / 2; // (a road's own half width: Sendy Universe's lanes on the Flower of Life's arcs are narrower)

test("roads: each a height of its own, over the ground and under the dashes, clear at the distances you see them from", () => {
  assert.ok(ROAD_Y >= 0.04 && DASH_Y - ROAD_Y >= 0.02, "ground < road < dashes, a step between each");
  // the depth buffer's step at d m (camera near 0.25, 24 bits): a road 250 m off (the Ascension Deck over the city) still
  // stands clear of the ground by more than two steps
  const step = (d) => (d * d) / (0.25 * 2 ** 24);
  assert.ok(ROAD_Y > 2 * step(250) && DASH_Y - ROAD_Y > step(250), `${ROAD_Y} m over the ground, ${step(250).toFixed(4)} m a depth step at 250 m`);
});

for (const [name, L] of Object.entries(WORLDS)) {
  const segs = Object.values(L.roads).flat();
  const shapes = roadSurface(segs);

  test(`roads (${name}): one face wherever roads cross, join or run on into the next district`, () => {
    assert.ok(segs.length > 20 && shapes.length >= 1, `${segs.length} roads, ${shapes.length} surfaces`);
    // every point of every road: covered by exactly one face (two would z-fight), its middle and both edges
    let pts = 0;
    for (const sg of segs) {
      const [ax, az, bx, bz, from, to] = sg, R = half(sg);
      const len = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let d = 0; d <= len; d += 1.5)
        for (const o of [0, R - 0.6, -(R - 0.6)]) { // (the traced outline is within a few cm of the true edge)
          const x = ax + ((bx - ax) * d) / len + nx * o, z = az + ((bz - az) * d) / len + nz * o;
          const n = coverAt(shapes, x, z);
          assert.equal(n, 1, `${name}: ${from}→${to} at (${x.toFixed(1)}, ${z.toFixed(1)}): ${n} road faces`);
          pts++;
        }
    }
    // and off the roads, none (no stray face): just past each road's edge where no other road is
    for (const sg of segs) {
      const [ax, az, bx, bz] = sg, R = half(sg);
      const len = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let d = 0; d <= len; d += 3)
        for (const o of [R + 0.6, -(R + 0.6)]) {
          const x = ax + ((bx - ax) * d) / len + nx * o, z = az + ((bz - az) * d) / len + nz * o;
          if (segs.some((t) => segDist(x, z, t[0], t[1], t[2], t[3]) < half(t) + 0.3)) continue;
          // (a sliver between roads that run together is paved over: road-surface.js HOLE)
          if (new Set(segs.filter((t) => segDist(x, z, t[0], t[1], t[2], t[3]) < half(t) + 3.2).map((t) => t[4])).size > 1) continue;
          assert.equal(coverAt(shapes, x, z), 0, `${name}: a road face at (${x.toFixed(1)}, ${z.toFixed(1)}), off every road`);
        }
    }
    assert.ok(pts > 500);
  });

  test(`roads (${name}): no dash on another road, none on another dash`, () => {
    const dashes = roadDashes(segs);
    assert.ok(dashes.length > (segs.some((t) => t[6]) ? 20 : 50)); // (Sendy Universe: on its gate roads only, none on the lanes)
    for (const d of dashes) assert.ok(!(segs[d.seg][6] < 3), `${name}: a dash on a lane`);
    for (const d of dashes) for (const [ti, t] of segs.entries()) if (ti !== d.seg) assert.ok(segDist(d.x, d.z, t[0], t[1], t[2], t[3]) >= half(t) + 0.5 - 1e-6, `${name}: a dash of road ${d.seg} on road ${ti}`);
    for (let i = 0; i < dashes.length; i++)
      for (let j = i + 1; j < dashes.length; j++) if (dashes[i].seg !== dashes[j].seg) assert.ok(Math.hypot(dashes[i].x - dashes[j].x, dashes[i].z - dashes[j].z) > 1.9, `${name}: dashes of roads ${dashes[i].seg} and ${dashes[j].seg} overlap`);
  });

  test(`roads (${name}): every road lies on its world's flat ground (never over a beach's slope or the water)`, () => {
    const flat = -(L.beach?.in ?? 0); // (a beach world's flat ends `in` m inside the field's edge: layout-spiral.js)
    for (const sg of segs) {
      const [ax, az, bx, bz, from, to] = sg, R = half(sg);
      const len = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / len, nz = (bx - ax) / len;
      for (let d = 0; d <= len; d += 2)
        for (const o of [0, R, -R]) {
          const x = ax + ((bx - ax) * d) / len + nx * o, z = az + ((bz - az) * d) / len + nz * o;
          // (on the flat of the district it's in, or of the next one: two districts' flats meet on the line between them)
          const on = L.regionIds.some((r) => L.field(r, x, z) <= flat + 0.05);
          assert.ok(on, `${name}: ${from}→${to} at (${x.toFixed(1)}, ${z.toFixed(1)}) is off the flat ground`);
        }
    }
  });
}
