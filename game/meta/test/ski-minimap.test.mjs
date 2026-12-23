// The mountains on the minimap (public/js/meta/ski/minimap.js): the relief's grid and every peak inside the edge.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AREAS, mountainsOf } from "../../public/js/meta/ski/resort.js";
import { findPeaks, PEAK, reliefGrid } from "../../public/js/meta/ski/minimap.js";
import { edgeOf } from "../../public/js/meta/edge.js";
import { loadSky } from "../rings.mjs";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const E = edgeOf(...M.center);
const grid = reliefGrid(M, E);
while (!grid.fill(50));
const peaks = findPeaks(grid, M);

test("minimap: the relief covers every mountain out to past the edge's farthest corner", () => {
  const [cx, cz] = M.center;
  for (const [x, z] of E.pts) assert.ok(Math.hypot(x - cx, z - cz) < grid.R, "the edge is inside the grid");
  assert.ok(grid.done);
  // the islands' sea is left out; the mountains are in, and so is what's past the edge (drawn dim)
  const at = (x, z) => grid.H[Math.round((z - grid.z0) / grid.step) * grid.N + Math.round((x - grid.x0) / grid.step)];
  assert.ok(Number.isNaN(at(cx, cz)));
  for (const A of M.areas) {
    const [x, z] = A.toWorld(0, A.spec.ridge - 40);
    assert.ok(at(x, z) > 100, `${A.name} high up its face`);
  }
});

test("minimap: every mountain's summit is a named peak, and every peak is inside the edge", () => {
  for (const A of AREAS) {
    const named = peaks.filter((p) => p.area === A.id);
    assert.equal(named.length, 1, `${A.name} once`);
    assert.equal(named[0].name, A.name);
    // its summit: the area's own highest ground there is
    const top = Math.max(...peaks.filter((p) => M.areaAt(p.x, p.z)?.id === A.id).map((p) => p.h));
    assert.equal(named[0].h, top);
  }
  assert.equal(peaks.find((p) => p.name === "Send Summit").h, peaks[0].h, "Send Summit is the world's highest");
  assert.ok(peaks.length >= 10, `${peaks.length} peaks`);
  for (const p of peaks) {
    assert.ok(E.inside(p.x, p.z), `${p.x},${p.z} inside the edge`);
    assert.ok(p.h > PEAK.min);
  }
  // no two peaks closer than the window they top
  for (let i = 0; i < peaks.length; i++)
    for (let j = i + 1; j < peaks.length; j++) assert.ok(Math.hypot(peaks[i].x - peaks[j].x, peaks[i].z - peaks[j].z) > PEAK.window * 0.9);
});
