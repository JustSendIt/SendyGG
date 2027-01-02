// Sendy Universe's two worlds (the owner, 2026-12-06: "make the crystal palace world the main world at /world and rename
// is Sendy Universe not Crystal Palace and accessible to all users and make the main world and put it at /playground
// and rename it Playground"): which page opens which world, which region is whose, and that each keeps its own saved
// spot where it always kept it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_WORLD_REGIONS, BASE_WORLD, DISTRICTS, ISLANDS, SHARED_REGIONS, WORLDS, worldOfRegion, worldOfWord } from "../../public/js/meta/worlds.js";
import { PAGES, routeOf, pathOf } from "../../public/js/routes.js";
import { destinationOf, goLabel } from "../../public/js/meta/sendlings/launchplan.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

test("worlds: /world is Sendy Universe, the Crystal Palace's spiral, where everyone arrives; /playground the Playground, the islands", () => {
  assert.equal(BASE_WORLD, "universe");
  assert.equal(worldOfWord("playground"), "playground");
  for (const w of ["world", null, "", "forge", "map"]) assert.equal(worldOfWord(w), "universe", String(w));
  assert.ok(PAGES.includes("playground"));
  assert.equal(routeOf("/playground"), "playground");
  assert.equal(pathOf("playground").path, "/playground");
  for (const [id, W] of Object.entries(WORLDS)) assert.equal(W.id, id);
  assert.equal(WORLDS.universe.json, "/meta/universe3d.json", "Sendy Universe is the Crystal Palace's world");
  assert.equal(WORLDS.universe.layout, "spiral");
  assert.equal(WORLDS.universe.name, "Sendy Universe", "named so everywhere a player sees it, never Crystal Palace");
  assert.equal(WORLDS.universe.pos, "u", "and keeps the spiral world's saved spot (P.meta3d.u), where it always was");
  assert.equal(WORLDS.playground.json, "/meta/layout3d.json", "/playground is the islands");
  assert.equal(WORLDS.playground.layout, "islands");
  assert.equal(WORLDS.playground.name, "Playground", "named so on the launch pad and the loading screen");
  assert.equal(WORLDS.playground.pos, null, "the islands' own saved spot (P.meta3d's own): nobody's spot moves with the swap");
  // open to all: nothing in the world's way in asks who you are
  assert.doesNotMatch(src("public/js/meta/worlds.js").replace(/\/\/[^\n]*/g, ""), /G\.owner|signedIn\(|rhReady\(|walletless\(/);
});

test("worlds: region ids never overlap, and the shared shards belong to neither world", () => {
  const ids = DISTRICTS.map((d) => d.id);
  assert.equal(new Set(ALL_WORLD_REGIONS).size, ALL_WORLD_REGIONS.length);
  for (const r of SHARED_REGIONS) assert.ok(!ALL_WORLD_REGIONS.includes(r), r);
  for (const r of SHARED_REGIONS) assert.equal(worldOfRegion(r), null, r);
  for (const r of ISLANDS) assert.equal(worldOfRegion(r), "playground", r);
  for (const r of ids) assert.equal(worldOfRegion(r), "universe", r);
  assert.equal(worldOfRegion("nowhere"), null);
  assert.equal(DISTRICTS.length, 9, "the palace and eight districts");
  for (const d of DISTRICTS) assert.match(d.id, /^[a-z]+$/, d.id); // (a quirk id is kind.region.n: no dots)
  // the server's shards and quirk regions know them all
  assert.match(src("meta/world.mjs"), /ALL_WORLD_REGIONS/);
  assert.match(src("meta/quirks.mjs"), /ALL_WORLD_REGIONS/);
});

test("worlds: the launch pad plays on in the Playground, and says so", () => {
  const d = destinationOf("/playground");
  assert.equal(d.kind, "universe");
  assert.equal(d.path, "/playground");
  assert.equal(goLabel(d), "🛝 Play in the Playground");
  assert.equal(goLabel(destinationOf("/world")), "🌌 Play in Sendy Universe");
});

test("worlds: switching worlds is a page load, without the launch pad again", () => {
  const main = src("public/js/main.js");
  assert.match(main, /want !== worldId/);
  assert.match(main, /SendyPad\?\.hop\(\);[^\n]*\n\s*location\.reload\(\)/);
  assert.match(src("public/js/nav.js"), /if \(route === "world" && !exact\) route = worldWord;/);
});

test("worlds: a friend in the other world is warped to by going there; districts read by name in the friends, social and Quirk Hunt cards; the party's plaza on the ground", async () => {
  const W = await import("../../public/js/meta/worlds.js");
  assert.equal(W.districtName("heights"), "Forge Heights");
  assert.equal(W.districtName("forge"), null, "an island: engine/locations.js REGIONS names it");
  const s = (f) => readFileSync(new URL(`../../public/js/meta/${f}`, import.meta.url), "utf8");
  assert.match(s("social/index.js"), /const theirs = worldOfRegion\(region\);\s*if \(theirs && meta\.world && theirs !== meta\.world\) return \(location\.assign\(`\/\$\{WORLDS\[theirs\]\.word\}`\)/);
  assert.match(s("social/friends.js"), /const away = otherWorld\(o\);/);
  assert.match(s("social/where.js"), /REGIONS\[r\]\?\.name \?\? districtName\(r\)/);
  for (const f of ["social/friends.js", "social/index.js", "social/panels.js"]) assert.match(s(f), /from "\.\/where\.js";/, f);
  assert.match(s("fun/quirk-panel.js"), /huntPlan\(window\.meta\?\.layout\)\.spots/);
  assert.match(s("party/panel.js"), /spiral\(\) \? \{ at: \{ x: window\.meta\.layout\.launchpad\.x, z: window\.meta\.layout\.launchpad\.z \} \} : \{ launchpad: true \}/);
  assert.match(s("world.js"), /\} else if \(to\.at\) \{\s*\(\{ x, z \} = to\.at\);/);
});
