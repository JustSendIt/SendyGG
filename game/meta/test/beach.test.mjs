// Sendy Beach (public/js/meta/terrain.js BEACH, beach/layout.js): one sandy beach round the foot of the whole ring of
// mountains, its waterline a perfect circle (no gaps, no coves of sea, no mountain dropping straight into the water), sand
// you walk on (the mountains' own ground, drawn as it's worked out), and the fun on it: umbrellas, towels, loungers,
// castles, huts, palms, courts, towers, racks, games and the Mega Beach Balls, all on dry, level sand, clear of each other,
// the plazas and the surf beaches.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AREAS, mountainsOf } from "../../public/js/meta/ski/resort.js";
import { reliefGrid } from "../../public/js/meta/ski/minimap.js";
import { BEACH, beachAt, sandOf, shoreWith } from "../../public/js/meta/terrain.js";
import { WATER_Y } from "../../public/js/meta/waves.js";
import { beachLayout, KINDS, SANDS, SURF_DEGS } from "../../public/js/meta/beach/layout.js";
import { SPOTS } from "../../public/js/meta/surf/spots.js";
import { BALL, checkQuirk, QUIRK_REGIONS } from "../quirks.mjs";
import { loadSky } from "../rings.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKY = loadSky(path.join(HERE, "..", "..", "public", "meta", "sky.json"));
const M = mountainsOf(SKY.doc);
const [cx, cz] = M.center;
const at = (deg, r) => [cx + Math.cos((deg * Math.PI) / 180) * r, cz + Math.sin((deg * Math.PI) / 180) * r];
const W = WATER_Y, R = BEACH.r;

test("beach: the sand's profile meets the sea's rest level at its circle; dry sand rises gently, the shelf under the water too", () => {
  assert.equal(BEACH.water, WATER_Y, "the beach's water is the sea's (waves.js)");
  assert.equal(beachAt(R), W);
  for (let r = R - BEACH.shelf; r < R + 60; r += 0.5) {
    const k = Math.abs(beachAt(r + 0.5) - beachAt(r)) / 0.5;
    assert.ok(k <= 1 / 12, `gentle at ${r} m (${k.toFixed(3)})`);
  }
  // whatever stood there, at the circle it's the sand: under the water just inside, out of it just outside
  for (const h of [-48, -20, -3, 0, 6, 40, 300]) {
    assert.ok(shoreWith(R - 0.25, h) < W && shoreWith(R + 0.25, h) > W, `the waterline holds over ground at ${h} m`);
    assert.ok(shoreWith(R + 5, h) <= beachAt(R + 5) + 1e-9, `the sand by the water, over ground at ${h} m`);
  }
  assert.equal(shoreWith(R + BEACH.reach[1] + 1, 123), 123, "past its reach the mountains are as they were");
});

test("beach: its waterline is a perfect circle all the way round the mountains (no gaps, no coves, no cliffs into the sea)", () => {
  for (let deg = 0; deg < 360; deg += 0.25) {
    assert.ok(M.heightAt(...at(deg, R - 0.3)) < W, `sea just inside the circle at ${deg}°`);
    assert.ok(M.heightAt(...at(deg, R + 0.3)) > W, `sand just outside it at ${deg}°`);
    // land all the way from there up into the mountains (no pools behind the sand)
    for (let r = R + 1; r < R + 300; r += 3) assert.ok(M.heightAt(...at(deg, r)) > W + 0.05, `land at ${r} m, ${deg}°`);
    // sand from the water up the beach, under the water too
    for (let r = R - 30; r <= R + 12; r += 2) assert.ok(M.sandAt(...at(deg, r)) > 0.95, `sand at ${r} m, ${deg}°`);
  }
  // as drawn: the field's mesh (its triangles, every tier) crosses the water at the same circle where it's the ground
  for (const tier of [1, 2, 3])
    for (let deg = 0; deg < 360; deg += 1) {
      const [xi, zi] = at(deg, R - 1.5), [xo, zo] = at(deg, R + 1.5);
      // (by an area the field's mesh sinks under its snow, which is the ground there)
      if ([-1.5, 0, 1.5].some((o) => [R - 15, R + 15].some((r) => M.mask(...at(deg + o, r)) > 0))) continue;
      assert.ok(M.field.meshAt(xi, zi, tier) < W && M.field.meshAt(xo, zo, tier) > W, `the drawn shore at ${deg}°, tier ${tier}`);
    }
});

test("beach: the plazas stand above it (their spots off the sand), skis stay off it, and the mountains are as they were past it", () => {
  for (const A of M.areas)
    for (const [name, s] of Object.entries(A.spots)) {
      assert.ok(M.sandAt(s.x, s.z) < 0.1, `${A.id} ${name} is off the sand`);
      assert.ok(s.y > 4, `${A.id} ${name} up on its plaza (${s.y.toFixed(1)} m)`);
    }
  for (const L of M.lifts) {
    const b = M.liftAt(L, 0);
    assert.ok(M.sandAt(b.x, b.z) < 0.1, `${L.id}'s bottom is off the sand`);
  }
  assert.equal(AREAS.length, 6);
  assert.equal(sandOf(R + BEACH.reach[1] + 1, 0.6), 0, "nothing far up a valley is beach");
  assert.ok(M.onMountains(...at(47, R + 3)), "the sand is the mountains' (their shard, their ground)");
});

test("beach: the umbrellas, towels, loungers, castles, huts, palms, courts, towers, racks, games and balls stand on dry, level sand, clear of each other", () => {
  const L = beachLayout(M);
  const by = {};
  for (const it of L.items) by[it.kind] = (by[it.kind] ?? 0) + 1;
  for (const k of Object.keys(KINDS)) assert.ok(by[k] > 0, `some ${k}s (${by[k] ?? 0})`);
  assert.ok(L.items.length > 350, `${L.items.length} things round the beach`);
  assert.ok(by.tower >= 10 && by.volley >= 2, "lifeguard towers all round, a few courts");
  const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  for (const it of L.items) {
    const r = Math.hypot(it.x - cx, it.z - cz), deg = (Math.atan2(it.z - cz, it.x - cx) * 180) / Math.PI;
    assert.ok(M.sandAt(it.x, it.z) > 0.9, `${it.kind} on the sand`);
    assert.ok(it.y > W + (it.kind === "castle" || it.kind === "bucket" ? 0.1 : 0.3) && Math.abs(it.y - M.heightAt(it.x, it.z)) < 1e-9, `${it.kind} on dry ground`);
    assert.ok(r > R + SANDS.wet, `${it.kind} up out of the water`);
    for (const A of M.areas) for (const s of Object.values(A.spots)) assert.ok(Math.hypot(s.x - it.x, s.z - it.z) > 6, `${it.kind} clear of the plazas`);
    for (const d of SURF_DEGS) assert.ok(Math.abs(((deg - d + 540) % 360) - 180) * (Math.PI / 180) * R > SANDS.surf - 1, `${it.kind} clear of the surf beach at ${d}°`);
    assert.ok(KINDS[it.kind].colors.includes(it.c), `${it.kind} in one of its colours`);
  }
  // nothing stands in anything else (towels and coolers lie under their umbrella's canopy)
  const solid = L.items.filter((i) => !["towel", "lounger", "cooler", "bucket"].includes(i.kind));
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) assert.ok(near(solid[i], solid[j]) >= solid[i].r + solid[j].r - 1e-6, `${solid[i].kind} and ${solid[j].kind} apart`);
  // every screen lays it out the same
  const M2 = mountainsOf(JSON.parse(JSON.stringify(SKY.doc)));
  assert.deepEqual(beachLayout(M2).items, L.items);
  assert.deepEqual(beachLayout(M2).balls, L.balls);
});

test("beach: Mega Beach Balls all round it, on open sand; the server knows them (quirk ids, kept per instance)", () => {
  const L = beachLayout(M);
  assert.equal(L.balls.length, SANDS.balls);
  assert.ok(QUIRK_REGIONS.includes("beach"));
  const degs = L.balls.map((b) => ((Math.atan2(b.z - cz, b.x - cx) * 180) / Math.PI + 360) % 360).sort((a, b) => a - b);
  for (let i = 0; i < degs.length; i++) assert.ok((degs[(i + 1) % degs.length] - degs[i] + 360) % 360 < 40, "one about every 20° round");
  for (const b of L.balls) {
    assert.ok(M.sandAt(b.x, b.z) > 0.9 && b.y > W + 0.3, `${b.id} on dry sand`);
    for (const it of L.items) assert.ok(Math.hypot(it.x - b.x, it.z - b.z) > it.r + 2.5, `${b.id} clear of a ${it.kind}`);
    const p = [b.x, b.y, b.z];
    const ok = checkQuirk({ q: b.id, k: BALL.kick, at: [b.x, b.z], p: [b.x, b.y + 1, b.z], v: [3, 4, 0] }, p);
    assert.ok(ok.out && ok.ball === "frame", `${b.id}: the server keeps its kicks`);
  }
});

test("beach: the surf breaks it keeps clear of are surfing's own; the minimap draws the ring of sand", () => {
  assert.deepEqual(SURF_DEGS, SPOTS.map((s) => s.deg));
  // (surfing reads its breaks from the same list)
  assert.match(fs.readFileSync(path.join(HERE, "..", "..", "public", "js", "meta", "surf", "index.js"), "utf8"), /import \{ SPOTS \} from "\.\/spots\.js";/);
  const g = reliefGrid(M);
  g.fill();
  let ring = 0, sand = 0;
  for (let j = 0; j < g.N; j++)
    for (let i = 0; i < g.N; i++) {
      const r = Math.hypot(g.x0 + i * g.step - cx, g.z0 + j * g.step - cz);
      if (r < R + 2 || r > R + 12) continue;
      ring++;
      if (g.IN[j * g.N + i] === 3) sand++;
    }
  assert.ok(ring > 200 && sand / ring > 0.97, `the minimap's beach: ${sand} of ${ring} cells round the ring are sand`);
});
