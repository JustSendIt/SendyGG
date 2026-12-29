// A reload in Sendy Universe puts you back where you were (the owner, 2026-12-04): the newest saved spot (this browser's,
// the practice save's, the world server's for a Send ID), settled onto ground you can stand on (lastspot.js), with every
// explicit route (a place's page, a door, a warp link, the launch pad's warp) still winning (world.js begin, settleSaved).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DRY, newestSpot, relaidSpot, settleSpot } from "../../public/js/meta/lastspot.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { WATER_Y } from "../../public/js/meta/waves.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");

// a small world: an island (ground 0) out to 100 m, the sea, the mountains' shore under the water from 600 m and their
// ground rising out of it from 640 m, a 6 m roof at (20, 0)
function groundAt(x, z, footY) {
  const r = Math.hypot(x, z);
  if (Math.abs(x - 20) < 3 && Math.abs(z) < 3 && footY + 2 >= 6) return 6;
  if (r <= 100) return 0;
  if (r >= 600) return (r - 640) / 4; // (a heightfield: there whatever your height)
  return -Infinity;
}

test("lastspot: the newest saved spot wins; records without a spot don't count", () => {
  const a = { p: [1, 0, 1], at: 100 }, b = { p: [5, 0, 5], at: 300 }, c = { p: [9, 0, 9], at: 200 };
  assert.equal(newestSpot(a, b, c), b);
  assert.equal(newestSpot(null, { seen: 1 }, { p: [1, NaN, 2], at: 999 }, a), a);
  assert.equal(newestSpot({ p: [1, 2], at: 5 }), null);
  assert.equal(newestSpot(), null);
});

test("lastspot: on the ground you stand where you were; mid-air, on the ground under it", () => {
  assert.deepEqual(settleSpot(30, 0, -40, groundAt), { x: 30, y: 0, z: -40 });
  assert.deepEqual(settleSpot(30, 55, -40, groundAt), { x: 30, y: 0, z: -40 }, "flying over the island");
  assert.deepEqual(settleSpot(20, 6, 0, groundAt), { x: 20, y: 6, z: 0 }, "on a roof");
  assert.deepEqual(settleSpot(0, 700, 700, groundAt), { x: 0, y: (700 - 640) / 4, z: 700 }, "over the mountains (a chair lift, a gondola)");
});

test("lastspot: in the sea, over it, or on its floor: the nearest dry ground", () => {
  for (const [x, y, z] of [
    [130, 0, 0], // swimming off the island
    [130, 45, 0], // flying over the sea
    [0, 0, -300], // well out at sea (a jet ski)
    [0, 0, 615], // diving over the mountains' shore under the water
  ]) {
    const s = settleSpot(x, y, z, groundAt);
    assert.ok(s, `${x},${z}: somewhere`);
    const g = groundAt(s.x, s.z, 8);
    assert.ok(g > DRY, `${x},${z}: dry (${g})`);
    // nearest: no dry ground closer than the ring it was found on, give or take a ring's step
    const d = Math.hypot(s.x - x, s.z - z);
    const best = Math.min(Math.abs(Math.hypot(x, z) - 100), Math.abs(Math.hypot(x, z) - 640 - 4 * DRY));
    assert.ok(d <= best + 16, `${x},${z}: ${d.toFixed(1)} m away, the nearest is ${best.toFixed(1)} m`);
  }
  assert.ok(DRY > WATER_Y && DRY < 0, "the islands' ground (0) is dry; the mountains' sea-floor shore isn't");
});

test("lastspot: nothing dry within reach (or reach 0, before the mountains and the sea are in): null, the pad", () => {
  assert.equal(settleSpot(0, 0, -350, groundAt, { reach: 100 }), null);
  assert.equal(settleSpot(130, 0, 0, groundAt, { reach: 0 }), null);
  assert.equal(settleSpot(5000, 0, 0, () => -Infinity), null);
});

test("lastspot: world.js restores the spot after the mountains and the sea, and explicit routes still win", () => {
  const w = src("public/js/meta/world.js");
  const begin = w.slice(w.indexOf("  function begin(at) {"), w.indexOf("\n  }\n", w.indexOf("  function begin(at) {")));
  // a place's page (or a route to it) stands you at its door, never the saved spot; the Holo Moon keeps its own way back
  assert.ok(begin.indexOf("if (at && places.has(at)) standAt(at") < begin.indexOf("else if (spot)"), "a place first");
  assert.match(begin, /if \(!LAND && !spot\?\.moon && !\(at && places\.has\(at\)\)\) S\.settled = settleSaved\(rec\)/);
  // the lands keep their rules (spotOf's safeAt / nearestSafe), only the Universe waits for its mountains and sea
  assert.match(begin, /const s = LAND \? spot : settleSpot\(/);
  const settle = w.slice(w.indexOf("  async function settleSaved(rec) {"), w.indexOf("\n  }\n", w.indexOf("  async function settleSaved(rec) {")));
  assert.match(settle, /Promise\.all\(\[api\.seaReady, api\.skiReady\]\)/, "the mountains' ground and the sea first");
  assert.match(settle, /\["warp", "teleport"\]\.map\(\(e\) => bus\.on\(e,/, "a warp, a door, a respawn meanwhile wins");
  assert.match(settle, /if \(moved \|\| S\.warping \|\| player\.pos\.distanceTo\(from\) > 3\) return;/);
  assert.match(settle, /rhSignedIn\(\) \? \(\(await rh\.rhApi\("meta\/last"\)\)/, "a Send ID's spot from the world server");
  assert.match(settle, /S\.settling = false/);
  // nothing overwrites the saved spot with the pad while it waits
  assert.match(w, /function rememberPos\(force, at = null(, \{ leaving = null \} = \{\})?\) \{\n    if \(!S\.started \|\| S\.settling\) return;/); // (leaving: a portal's card's back record, portal-dest.js)
  const spotOf = w.slice(w.indexOf("  function spotOf(rec) {"), w.indexOf("\n  }\n", w.indexOf("  function spotOf(rec) {")));
  assert.ok(spotOf.indexOf("if (!LAND) return") < spotOf.indexOf("layout.safeAt"), "a land's safe ground is its own");
  assert.ok(spotOf.indexOf("moonPath?.near") < spotOf.indexOf("if (!LAND) return"), "a spot by the moon's path is stale everywhere");
});

test("lastspot: the world server keeps a Send ID's spot and answers it on its own", () => {
  const r = src("meta/routes.mjs");
  assert.match(r, /p === "\/api\/rh\/meta\/last"\) \{\n    needAccount\(who\);\n    return ok\(\{ last: lastOf\(progress\.position\(who\.account\)\) \}\);/);
  const wm = src("meta/world.mjs");
  assert.match(wm, /if \(pl\.account && pl\.hello && pl\.region && pl\.left\) save\(pl\);/, "saved when you leave (a reload)");
  assert.match(wm, /for \(const pl of all\) if \(pl\.account && pl\.dirty && pl\.region\) save\(pl\);/, "and as you go");
  // only once you've moved off where your page said hello: a page waiting at the pad never writes the pad over it
  assert.match(wm, /pl\.from = pl\.p;/);
  assert.match(wm, /pl\.left \|\|= Math\.hypot\(pl\.p\[0\] - pl\.from\[0\], pl\.p\[1\] - pl\.from\[1\], pl\.p\[2\] - pl\.from\[2\]\) > 0\.5;\n    pl\.dirty = pl\.left;/);
  assert.match(wm, /if \(pl\.account && pl\.region && pl\.left\) save\(pl\);/, "a warp saves only a spot you moved to");
});

test("lastspot: a spot saved on the island before it was laid out anew (the Flower of Life) that a building stands on now goes to its district's gateway; one on clear ground, a newer one, or one off the island, stays", () => {
  const L = buildSpiral(JSON.parse(src("public/meta/universe3d.json")), locationsOf().LOCATIONS);
  assert.ok(L.version >= 3);
  const old = { p: [0, 0, 0], at: Date.UTC(2026, 11, 8) };
  // where the forge stood under the sunflower, and every building's spot now: never inside one, never in the sea
  for (const p of [...L.places.values()].filter((p) => !p.palace)) {
    const s = relaidSpot(old, L, p.x, p.z);
    assert.ok(s, `${p.id}: an old spot on it goes somewhere`);
    const a = L.arrivals[L.regionAt(p.x, p.z)];
    assert.deepEqual([s.x, s.z], [a.x, a.z], `${p.id}: its district's arrival`);
    assert.equal(L.islandAt(s.x, s.z), L.regionAt(p.x, p.z), `${p.id}: on that district's ground`);
    for (const q of L.places.values()) assert.ok(Math.hypot(q.x - s.x, q.z - s.z) > q.fit, `${p.id}: not inside ${q.id}`);
  }
  assert.equal(relaidSpot({ ...old, lv: L.version }, L, 150, 0), null, "saved on this layout: as it was");
  for (const a of Object.values(L.arrivals)) assert.equal(relaidSpot(old, L, a.x, a.z), null, "on clear ground (a gateway's arrival): as it was");
  assert.equal(relaidSpot(old, L, 900, 900), null, "off the island (the mountains, the sea): as it was");
  assert.equal(relaidSpot(old, { kind: "islands" }, 150, 0), null, "the Playground: as it was");
  // world.js: records carry the layout's version, and an old one is relaid before it's settled
  const w = src("public/js/meta/world.js");
  assert.match(w, /lv: layout\.version/);
  assert.match(w, /if \(!LAND\) return relaidSpot\(rec, layout, x, z\) \?\?/);
});
