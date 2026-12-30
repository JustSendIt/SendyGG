// Every building's neon in one colour of its own, no two neighbours alike, none pink (public/js/meta/building-neon.js),
// in both worlds: Sendy Universe's islands (layout3d.json) and the Crystal Palace (universe3d.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { real, clientUrl } from "./client-harness.mjs";

real("engine/locations.js", "engine/art/layout.js", "meta/layout.js", "meta/layout-spiral.js", "meta/palace-stair.js", "meta/worlds.js", "meta/building-neon.js", "engine/breath.js", "vr/see.js");
const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const { buildLayout } = await import(clientUrl("meta/layout.js"));
const { buildSpiral } = await import(clientUrl("meta/layout-spiral.js"));
const { LOCATIONS, REGIONS } = await import(clientUrl("engine/locations.js"));
const { MAP } = await import(clientUrl("engine/art/layout.js"));
const { BUILDING_NEON, buildingNeighbours, buildingNeon } = await import(clientUrl("meta/building-neon.js"));

const WORLDS = {
  "Sendy Universe": buildLayout(rd("../../public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS),
  "Crystal Palace": buildSpiral(rd("../../public/meta/universe3d.json"), LOCATIONS),
};
// linear r, g, b of a hex colour, and the worlds' pink test (mats.js isPink: by hue)
const lin = (h) => [1, 3, 5].map((i) => ((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))(parseInt(h.slice(i, i + 2), 16) / 255));
const pink = ([r, g, b]) => { const p = Math.max(r, g, b); return p > 0 && r / p > 0.55 && b / p > 0.35 && g < Math.min(r, b) * 0.75; };

test("building neon: the colours are apart from one another and none is pink", () => {
  assert.ok(BUILDING_NEON.length >= 8);
  assert.equal(new Set(BUILDING_NEON).size, BUILDING_NEON.length);
  for (const c of BUILDING_NEON) assert.ok(!pink(lin(c)), `${c} reads as pink`);
});

for (const [name, L] of Object.entries(WORLDS)) {
  const places = [...L.places.values()];
  test(`building neon (${name}): no two neighbouring buildings share a neon colour`, () => {
    assert.ok(places.length > 50);
    const nb = buildingNeighbours(places), col = buildingNeon(places);
    for (const p of places) {
      assert.ok(BUILDING_NEON.includes(col.get(p.id)), `${p.id} has no colour`);
      for (const n of nb.get(p.id)) assert.notEqual(col.get(n), col.get(p.id), `${p.id} and ${n} are next door, both ${col.get(p.id)}`);
    }
    // next door: anything within 50 m, and the three nearest on the same island
    for (const a of places)
      for (const b of places) if (a !== b && Math.hypot(a.x - b.x, a.z - b.z) < 50) assert.ok(nb.get(a.id).has(b.id), `${a.id} and ${b.id} are neighbours`);
  });
  test(`building neon (${name}): the same layout always gets the same colours, spread over the palette`, () => {
    assert.deepEqual([...buildingNeon(places)], [...buildingNeon(places)]);
    const counts = new Map();
    for (const c of buildingNeon(places).values()) counts.set(c, (counts.get(c) ?? 0) + 1);
    assert.equal(counts.size, BUILDING_NEON.length, "every colour in use");
  });
}
