// Settings → Graphics (public/js/meta/view.js): the quality level goes to the engine (auto, or a pinned one), and the
// render distance is one scale on the draw distances and the fog, other players' detail range with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DIST, LEVELS, VIEW, applyGraphics, setDistance } from "../../public/js/meta/view.js";

test("graphics settings: Auto, Low, Medium, High and Ultra go to the engine; the render distance scales every draw distance", () => {
  const asked = [];
  const engine = { setQuality: (n) => asked.push(n) };
  const LOD = { far: 30, near: 24 };
  assert.deepEqual(LEVELS, ["auto", "low", "medium", "high", "ultra"]);
  for (const gfx of LEVELS) applyGraphics(engine, { gfx, dist: "high" }, LOD);
  assert.deepEqual(asked, LEVELS);
  applyGraphics(engine, { gfx: "potato" }, LOD);
  assert.equal(asked.at(-1), "auto", "an unknown level is auto");
  // low is the shortest, ultra the furthest, high the game's own (1)
  assert.ok(DIST.low < DIST.medium && DIST.medium < DIST.high && DIST.high === 1 && DIST.ultra > 1);
  setDistance("low", LOD);
  assert.equal(VIEW.k, DIST.low);
  assert.ok(LOD.far < 30 && LOD.far >= 12 && LOD.near < LOD.far, `players in full detail to ${LOD.far} m`);
  setDistance("ultra", LOD);
  assert.ok(LOD.far > 30, "further on ultra");
  setDistance("nonsense", LOD);
  assert.equal(VIEW.dist, "high");
  assert.deepEqual([LOD.far, LOD.near], [30, 24], "back to the game's own");
});
