// Send Royale's island (public/js/meta/royale/map.js): one seed, one island, the same on the page and the match server;
// every place, chest and loot spot on dry land, clear of every wall; every room walkable into from its door; and the
// buildings' boxes (models/meta/royale-shells.json) are what their models measure (tools/royale-shells.mjs).
import { test } from "node:test";
import { POIS } from "../../public/js/meta/royale/pois.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueOf, createIsland, SIZE, CENTER } from "../../public/js/meta/royale/map.js";
import { royaleTerrain } from "../../public/js/meta/royale/ground.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));
const SEEDS = [1, 2, 3, 777, 12345, 4242424242];

test("royale map: one seed is one island, to the centimetre (the page and the server build it alike)", () => {
  const a = createIsland(12345, CAT), b = createIsland(12345, CAT);
  const strip = (m) => JSON.stringify({ places: m.places, roads: m.roads.map((r) => [r.pts.length, r.ys[3]]), buildings: m.buildings, chests: m.chests, loot: m.loot, features: m.features });
  assert.equal(strip(a), strip(b));
  for (let k = 0; k < 200; k++) { const x = (k * 977) % SIZE, z = (k * 1931) % SIZE; assert.equal(a.heightAt(x, z), b.heightAt(x, z)); }
  assert.notEqual(strip(createIsland(12346, CAT)), strip(a), "another seed, another island");
});

test("royale map: every island has its towns and cities (towns a short run apart), the 30 places to fight over, on dry flat ground and joined by roads", () => {
  for (const seed of SEEDS) {
    const m = createIsland(seed, CAT), n = (k) => m.places.filter((p) => p.kind === k).length;
    assert.equal(n("city"), 2, `seed ${seed}: two cities`);
    assert.ok(n("town") >= 5 && n("town") <= 8, `seed ${seed}: ${n("town")} towns`);
    assert.ok(n("landmark") >= 3 && n("landmark") <= 6, `seed ${seed}: ${n("landmark")} landmarks`);
    assert.ok(n("hamlet") >= 4 && n("hamlet") <= 9, `seed ${seed}: ${n("hamlet")} hamlets`);
    assert.equal(n("poi"), POIS.length, `seed ${seed}: all ${POIS.length} places to fight over`);
    assert.equal(new Set(m.pois.map((p) => p.poi)).size, POIS.length, "each of them once");
    // towns close: each one a short run from its nearest town or city
    const tc = m.places.filter((p) => p.kind === "town" || p.kind === "city");
    for (const p of tc) if (p.kind === "town") assert.ok(Math.min(...tc.filter((q) => q !== p).map((q) => Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r)) < 320, `seed ${seed}: ${p.name} near another town`);
    assert.equal(new Set(m.places.map((p) => p.name)).size, m.places.length, "every place its own name");
    for (const p of m.places) {
      assert.ok(m.heightAt(p.x, p.z) > 2, `seed ${seed}: ${p.name} is on land`);
      // (apart by more than the widest levelling, so no place's reaches into another's flat ground)
      for (const q of m.places) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > p.r + q.r + 55, `seed ${seed}: ${p.name} and ${q.name} apart`);
      for (const [dx, dz] of p.kind === "poi" ? [[0.95, 0], [0, 0.95], [-0.95, 0], [0, -0.95], [0.67, 0.67], [-0.67, -0.67]] : [[0.5, 0], [0, 0.5], [-0.5, 0], [0, -0.5]]) assert.ok(Math.abs(m.heightAt(p.x + dx * p.r, p.z + dz * p.r) - p.y) < 0.05, `seed ${seed}: ${p.name} is flat`);
    }
    // the roads join every place (a tree over them)
    const seen = new Set([m.places[0].id]);
    for (let grew = true; grew; ) { grew = false; for (const r of m.roads) if (seen.has(r.a) !== seen.has(r.b)) (seen.add(r.a), seen.add(r.b), (grew = true)); }
    assert.equal(seen.size, m.places.length, `seed ${seed}: every place on the roads`);
    // an island about 3 km across, the sea all round it
    for (const [x, z] of [[40, 40], [SIZE - 40, 40], [40, SIZE - 40], [SIZE - 40, SIZE - 40], [CENTER, 60]]) assert.ok(m.heightAt(x, z) < 0, `seed ${seed}: sea at the edge`);
    let land = 0;
    for (let z = 0; z < SIZE; z += 32) for (let x = 0; x < SIZE; x += 32) if (m.heightAt(x, z) > 0) land++;
    assert.ok(land * 32 * 32 > 4e6 && land * 32 * 32 < 9e6, `seed ${seed}: ${((land * 1024) / 1e6).toFixed(1)} km² of land`);
  }
});

test("royale map: every chest and loot spot is on land and out of every wall; every room can be walked into", () => {
  for (const seed of SEEDS) {
    const m = createIsland(seed, CAT);
    assert.ok(m.chests.length >= 90 && m.chests.length <= 200, `seed ${seed}: ${m.chests.length} chests`);
    assert.ok(m.loot.length >= 300, `seed ${seed}: ${m.loot.length} loot spots`);
    assert.ok(m.chests.filter((c) => c.hub).length === 2, "a chest under each city's pavilion");
    for (const s of [...m.chests, ...m.loot]) {
      assert.ok(m.heightAt(s.x, s.z) > 0.2, `seed ${seed}: ${s.id} on land`);
      assert.equal(m.solidAt(s.x, s.y + 1, s.z, 0.2), null, `seed ${seed}: ${s.id} out of the walls`);
      assert.equal(m.postAt(s.x, s.y + 1, s.z, 0.3), null, `seed ${seed}: ${s.id} clear of the crystal posts`);
    }
    for (const b of m.buildings) {
      if (!b.room) continue;
      const [rx0, rx1, rz0, rz1] = b.room.box, V = b.room.vest ?? [rx0, rx1, rz1, b.body[3]];
      const lx = (Math.max(V[0], rx0) + Math.min(V[1], rx1)) / 2, c = Math.cos(b.ry), s = Math.sin(b.ry);
      for (let lz = V[3] + 0.6; lz > (rz0 + rz1) / 2; lz -= 0.1)
        assert.equal(m.solidAt(b.x + lx * c + lz * s, b.y + 1, b.z - lx * s + lz * c, 0.25), null, `seed ${seed}: ${b.key}'s room from its door`);
    }
    // no two buildings overlap (their bodies, a metre apart)
    for (let i = 0; i < m.buildings.length; i++) for (let j = i + 1; j < m.buildings.length; j++) {
      const A = m.buildings[i], B = m.buildings[j];
      if (Math.hypot(A.x - B.x, A.z - B.z) < 12) assert.fail(`seed ${seed}: ${A.id} and ${B.id} too close`);
    }
  }
});

test("royale map: the streamed ground's chunk facts: no grid inland, the sea not walkable, trees off the roads and places", () => {
  const m = createIsland(777, CAT), T = royaleTerrain(m);
  const run = (i, j) => { const g = T.chunkJob(i, j); let r; while (!(r = g.next()).done); return r.value; };
  const inland = run(Math.floor(CENTER / 128), Math.floor(CENTER / 128));
  assert.equal(inland.walk, null);
  const sea = run(0, 0);
  assert.ok(sea.walk && sea.walk.every((v) => v === 0), "the corner of the square is all sea");
  for (const t of inland.props) {
    assert.equal(m.placeAt(t.x, t.z, 8), null);
    assert.equal(m.roadAt(t.x, t.z, 2.5), false);
  }
  const out = [0, 0, 0];
  T.groundColor(CENTER, CENTER, m.heightAt(CENTER, CENTER), 0, 0, null, T.pieceContext(CENTER - 64, CENTER - 64, 128), out);
  assert.ok(out.every((v) => v >= 0 && v <= 1));
});

test("royale map: royale-shells.json is what the models measure (node game/tools/royale-shells.mjs)", () => {
  execFileSync(process.execPath, [path.join(GAME, "tools/royale-shells.mjs"), "--check"], { stdio: "pipe" });
});
