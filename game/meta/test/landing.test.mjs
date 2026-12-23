// A warp beside someone (public/js/meta/social/landing.js): beside them on what they stand on, and beside someone in
// the air on the ground below them, under the sky race's ground line, so a warp to a flyer never lands in mid-air
// (where it would sit out a nearby ring: game/meta/rings.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createColliders } from "../../public/js/meta/collide.js";
import { GROUND_Y as CLIENT_GROUND_Y, landingBeside, landingNote } from "../../public/js/meta/social/landing.js";
import { GROUND_Y } from "../rings.mjs";

// one island 100 m square round the origin (ground at y 0), the sea round it (surface at y -2.2)
const layout = {
  islandAt: (x, z) => (Math.abs(x) < 50 && Math.abs(z) < 50 ? "town" : null),
  regionAt: () => "town",
  arrivals: { town: { x: 0, z: 10, ry: 1 } },
  launchpad: { spawn: { x: 0, z: 0, ry: 0 } },
};
const ocean = { surfaceAt: () => -2.2 };
function world() {
  const colliders = createColliders(layout);
  colliders.box({ x: 20, z: 0, hw: 6, hd: 6, y0: 0, y1: 12, tag: "place:hall" }); // a landmark you can stand on top of
  colliders.box({ x: -20, z: 0, hw: 40, hd: 40, y0: 0, y1: 0.3, walk: true, wall: false, tag: "plaza" }); // a low plaza
  return colliders;
}
const P = (x, y, z) => ({ x, y, z });

test("the sky race's ground line is the server's", () => {
  assert.equal(CLIENT_GROUND_Y, GROUND_Y);
});

test("beside someone standing: in front of them, facing them, on what they stand on (a roof too)", () => {
  const colliders = world();
  const s = landingBeside(P(40, 0, 30), 0, { colliders, layout, ocean });
  assert.equal(s.how, "beside");
  assert.ok(Math.abs(s.x - 40) < 1e-9 && Math.abs(s.z - 32.4) < 1e-9, "2.4 m in front");
  assert.ok(Math.abs(s.y - 0.1) < 1e-9);
  assert.ok(Math.abs(s.ry - Math.PI) < 1e-9, "turned to face them");
  // on the hall's roof: beside them up there, as before
  const r = landingBeside(P(20, 12, 0), 0, { colliders, layout, ocean });
  assert.equal(r.how, "beside");
  assert.ok(Math.abs(r.y - 12.1) < 1e-9);
});

test("beside a flyer: on the ground right below them, never in mid-air", () => {
  const colliders = world();
  for (const y of [8, 60, 400]) {
    const s = landingBeside(P(5, y, 30), 0.5, { colliders, layout, ocean });
    assert.equal(s.how, "below", `at ${y} m`);
    assert.ok(s.y < GROUND_Y, `under the ground line (${s.y})`);
    assert.ok(Math.hypot(s.x - 5, s.z - 30) < 3, "right under them");
  }
  const note = landingNote("below");
  assert.match(note, /ground below/);
});

test("over a tall roof: the ground nearby, not the roof (the roof only when no ground is near)", () => {
  const colliders = world();
  const s = landingBeside(P(20, 30, 0), 0, { colliders, layout, ocean });
  assert.equal(s.how, "below");
  assert.ok(s.y < GROUND_Y);
  assert.ok(Math.hypot(s.x - 20, s.z) < 12, `next to the hall (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
  assert.ok(Math.abs(s.ry - Math.atan2(20 - s.x, 0 - s.z)) < 1e-9, "facing the spot under them");
  // a roof wider than the search: you land on it
  const big = createColliders(layout);
  big.box({ x: 0, z: 0, hw: 49, hd: 49, y0: 0, y1: 9, tag: "place:dome" });
  const r = landingBeside(P(0, 30, 0), 0, { colliders: big, layout, ocean });
  assert.equal(r.how, "roof");
  assert.ok(Math.abs(r.y - 9.1) < 1e-9);
});

test("over the sea: the island's shore when it's near, else the water under them, else (no sea) the nearest island", () => {
  const colliders = world();
  const shore = landingBeside(P(60, 40, 0), 0, { colliders, layout, ocean });
  assert.equal(shore.how, "below", "10 m off the shore: the shore");
  assert.ok(layout.islandAt(shore.x, shore.z));
  const far = landingBeside(P(200, 40, 0), 0, { colliders, layout, ocean });
  assert.equal(far.how, "sea");
  assert.ok(Math.abs(far.y - -2.1) < 1e-9, "at the surface");
  assert.ok(far.y < GROUND_Y);
  const noSea = landingBeside(P(200, 40, 0), 0, { colliders, layout, ocean: null });
  assert.equal(noSea.how, "island");
  assert.deepEqual([noSea.x, noSea.z, noSea.ry], [0, 10, 1], "the island's arrival spot");
  assert.ok(Math.abs(noSea.y - 0.3 - 0.1) < 1e-9, "on what's there (the plaza)");
  assert.match(landingNote("island"), /nearest island/);
});

test("beside a swimmer: in the water beside them", () => {
  const colliders = world();
  const s = landingBeside(P(200, -2.4, 0), 0, { colliders, layout, ocean });
  assert.equal(s.how, "water");
  assert.ok(Math.abs(s.z - 2.4) < 1e-9);
  assert.equal(landingNote("water"), null, "nothing to explain");
  const diver = landingBeside(P(200, -9, 0), 0, { colliders, layout, ocean });
  assert.equal(diver.how, "water", "a diver too: at the surface over them");
});
