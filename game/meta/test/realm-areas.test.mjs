// The Kingdom Realm's areas as pure data (public/realm/areas/: moved out of realm/world3d/main.js for the Universe's
// land mode): every area's walk grid and every placed object exactly as the old engine computed them (the fixture is
// tools/realm-walk-fixture.mjs's, run against main.js before the move), and the land specs' tables.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { realmAreas } from "../../public/realm/areas/data.js";
import { areaGrid } from "../../public/realm/areas/grid.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIX = JSON.parse(readFileSync(path.join(GAME, "meta/test/fixtures/realm-walk.json"), "utf8")).areas;
const caveRows = JSON.parse(readFileSync(path.join(GAME, "public/realm/world/assets/cave/cave_map.json"), "utf8")).rows;
const gridOf = (id) => areaGrid(realmAreas({ plot: "1" }), id, { caveRows });

test("realm areas: every walk grid is the old engine's `blocked`, tile for tile", () => {
  for (const [key, want] of Object.entries(FIX)) {
    const g = gridOf(key === "world" ? "fields" : key);
    assert.deepEqual([g.W, g.H], want.size, `${key}: size`);
    const rows = g.blocked.map((r) => r.map((b) => (b ? "#" : ".")).join(""));
    for (let y = 0; y < g.H; y++) assert.equal(rows[y], want.rows[y], `${key}: row ${y}`);
    for (let i = 0; i < g.W * g.H; i++) assert.equal(g.walk[i], want.rows[Math.floor(i / g.W)][i % g.W] === "." ? 1 : 0);
  }
});

test("realm areas: every object stands where the old engine placed it", () => {
  for (const [key, want] of Object.entries(FIX)) {
    const g = gridOf(key === "world" ? "fields" : key);
    assert.deepEqual(g.placed.map((o) => [o.key, o.tx, o.ty, o.w, o.h, o.name ?? null]), want.placed, key);
  }
});

test("realm areas: the overworld's five are one stitched map, each part a region of it", () => {
  const A = realmAreas();
  for (const k of ["fields", "woods", "docks", "city", "avenues"]) assert.equal(A[k], A.fields, k);
  assert.deepEqual(A.fields.size, [160, 124]);
  assert.deepEqual(A.fields.regions.map((r) => r.title), ["Kingdom Fields", "Kingdom City", "Kingdom Avenues", "Kingdom Woods", "Kingdom Docks", "Kingdom Wilds", "Kingdom Wilds", "Kingdom Shore"]);
  // fresh every call: the Mine's 1F and the overworld adjust theirs in place
  assert.notEqual(realmAreas().cave, realmAreas().cave);
  assert.equal(realmAreas().cave.start.y, A.cave.start.y);
  // a clubhouse's way out leads back to its own plot's gate
  assert.match(realmAreas({ plot: "4" }).clubhouse.exits[0].href, /from=plot4$/);
});

test("realm foes: the server's monsters, the old engine's numbers, each district keeping its own", async () => {
  const { REALM_FOES, realmCatalogue, realmMonsters, spawnSlots, spawnSpot } = await import("../../public/realm/areas/foes.js");
  const server = JSON.parse(readFileSync(path.join(GAME, "public/meta/realm-catalogue.json"), "utf8")).monsters.map((m) => m.key);
  assert.deepEqual(Object.keys(REALM_FOES).sort(), [...server].sort(), "every foe is one the server pays for (realm.mjs /kill)");
  const M = realmMonsters("fields"), tough = realmMonsters("cave_b1");
  assert.equal(M.slime.hp, 30);
  assert.equal(tough.goblin.hp, Math.round(60 * 1.6), "a deeper floor is tougher");
  assert.ok(M.golem_crystal.giant && M.spider_queen.giant);
  assert.equal(M.golem_crystal.ai, "slam");
  assert.equal(M.spider_queen.ai, "lunge");
  for (const m of realmCatalogue("cave").monsters) assert.ok(["melee", "lunge", "slam", "spit", "charge"].includes(m.ai), m.key);
  // who lives where: the overworld's districts, the Hollow's two giants on their own spots
  const world = gridOf("fields"), hollow = gridOf("cave_b2");
  const ws = spawnSlots(world), hs = spawnSlots(hollow);
  assert.equal(ws.length, world.SPAWN_LIST.length);
  assert.ok(ws.every((s) => s.box.length === 4));
  assert.deepEqual(hs.map((s) => [s.type, s.spot]), [["golem_crystal", [22, 22]], ["spider_queen", [35, 30]]]);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const s of ws) {
    const at = spawnSpot(world, s, 0, 0, rnd);
    if (!at) continue;
    assert.ok(!world.blocked[at[1]][at[0]], `${s.type} on an open tile`);
    assert.ok(at[0] >= s.box[0] && at[1] >= s.box[1] && at[0] < s.box[2] && at[1] < s.box[3], `${s.type} in its district`);
  }
});

test("realm lands: every area's room is one the realm socket opens (realm.mjs ROOM)", () => {
  const src = readFileSync(path.join(GAME, "meta/realm.mjs"), "utf8");
  const ROOM = new Function(`return ${/const ROOM = (\/.*\/);/.exec(src)[1]}`)();
  const land = readFileSync(path.join(GAME, "public/js/meta/land/realm.js"), "utf8");
  for (const room of ["world", "arena", "cave", "cave_b1", "cave_b2", "workshop", "clubhouse-1", "clubhouse-6"]) assert.ok(ROOM.test(room), room);
  // (the land picks those: the overworld's, the pit's, the floor's own, a plot's clubhouse)
  for (const s of ['room: "world"', 'room: "arena"', "room: `clubhouse-${", "room: area"]) assert.ok(land.includes(s), s);
});

test("realm features: every shop has its building, the Blacksmith its table and hatch, the Avenues six plots", async () => {
  const { SHOPS } = await import("../../public/realm/world3d/shops.js");
  const AREAS = realmAreas();
  const world = areaGrid(AREAS, "fields");
  const named = new Set(world.placed.filter((o) => o.name).map((o) => o.name));
  for (const name of Object.keys(SHOPS)) assert.ok(named.has(name), `${name} stands in the overworld`);
  const smith = areaGrid(realmAreas(), "workshop");
  assert.ok(smith.placed.some((o) => o.key === "craft_table"), "the crafting table");
  assert.equal(smith.HATCHES.length, 1, "the dig's hatch");
  const plots = (world.A.plots || []).filter((p) => p[4] === "player");
  assert.deepEqual(plots.map((p) => p[5]).sort(), [1, 2, 3, 4, 5, 6]);
  for (const p of plots) assert.ok(world.A.arrive[`plot${p[5]}`], `the way back from plot ${p[5]}'s clubhouse`);
});

test("realm features: every frame the land sends is one the realm socket passes on (realm.mjs REALM_EVENTS)", async () => {
  const { REALM_EVENTS } = await import("../realm.mjs");
  const sent = new Set();
  for (const f of ["land/realm-farm.js", "land/realm-player.js", "land/realm-shops.js", "colosseum/install.js", "colosseum/hazards.js"]) {
    const src = readFileSync(path.join(GAME, "public/js/meta", f), "utf8");
    for (const m of src.matchAll(/send\(\{ event: "([a-z]+)"/g)) sent.add(m[1]);
  }
  assert.deepEqual([...sent].sort(), ["claim", "farm", "hit", "ko", "ouch", "smash", "tomato"]);
  for (const e of sent) assert.ok(REALM_EVENTS.has(e), e);
});
