// The stadium bridges (public/js/meta/sports/bridges.js): in both worlds every stadium island standing in its sea (the
// Playground's all, Sendy Universe's only the Send Colosseum's since 2026-12-09: stadiums.js stadiumsOf) is a walk from where you arrive, over no water and with no jump, and in through the Colosseum's gate; the
// bridges join the whole ring and the ring to the land; they keep the jet skis' water open (a jet ski goes under the
// deck wherever it can go, a pier pair at most every 44 m, nothing on the Jet Ski Course, its moorings at the shore,
// the lily pads or a sunken chest) and cross no stadium they don't join. The islands' own placement checks are sports.test.mjs's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { buildLayout, segDist } from "../../public/js/meta/layout.js";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { MAP } from "../../public/js/engine/art/layout.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { createColliders } from "../../public/js/meta/collide.js";
import { buildPalace } from "../../public/js/meta/palace.js";
import { STADIUMS, arrival, byId, inWall, islandIn, stadiumAt, stadiumsOf, standsAt, toLocal, toWorld } from "../../public/js/meta/sports/stadiums.js";
import { BRIDGE, CHAIN, LANDWARD, WATER_Y, abutments, bridgesOf, deckPieces, groundOf, pierPair } from "../../public/js/meta/sports/bridges.js";
import { COURSE } from "../../public/js/meta/jetski/course.js";
import { shoreMoorings } from "../../public/js/meta/jetski.js";
import { BEACH } from "../../public/js/meta/terrain.js";
import { keepOutsOf, planLilies } from "../../public/js/meta/sea/lilyplan.js";

const rd = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const { LOCATIONS, REGIONS } = locationsOf();
const WORLDS = {
  "Sendy Universe": buildSpiral(rd("../../public/meta/universe3d.json"), LOCATIONS),
  Playground: buildLayout(rd("../../public/meta/layout3d.json"), LOCATIONS, MAP, REGIONS),
};
const CHESTS = rd("../sunken.json").spots;
const keepOut = keepOutsOf({ stadiums: STADIUMS, course: COURSE, beach: BEACH });

/** The world's walkable things as the client has them: its ground, its island bridges (islands.js), its buildings (as
 *  solid round their footprints), the palace (its terraces and Grand Stair), and the stadium bridges' decks. */
function worldColliders(L, B) {
  const C = createColliders(L);
  for (const b of L.bridges) C.deck({ ax: b.ax, az: b.az, bx: b.bx, bz: b.bz, width: b.width, arch: 0.9 });
  for (const p of L.places.values()) if (!p.palace) C.circle({ x: p.x, z: p.z, r: p.fit * 0.7, y0: -1, y1: 40 });
  if (L.palace) buildPalace(new THREE.Group(), L, C, {});
  for (const b of B) for (const d of deckPieces(b)) C.deck({ ...d, width: b.width, arch: 0 });
  return C;
}
/** The floor under you at (x, z) from your feet at `foot` (sports/index.js's stadium ground over the world's), or null. */
function floorAt(C, x, z, foot, here = STADIUMS) {
  let g = C.ground(x, z, foot, 0.55);
  const st = stadiumAt(x, z, 0, here);
  if (st && islandIn(st, x, z) >= 0) {
    const [lx, lz] = toLocal(st, x, z);
    if (inWall(st, lx, lz)) return null;
    const h = standsAt(st, lx, lz);
    if (h <= foot + 0.55) g = Math.max(g, h);
  }
  return g > -1e6 ? g : null;
}
/** Walks a straight line from (x0, z0), feet at `foot`: a floor every 0.35 m within a step up (0.55) or a small step
 *  down (0.65), no wall in the way. → the feet's height at the end, or null. */
function walkLine(C, x0, z0, foot, x1, z1, here = STADIUMS) {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.35));
  for (let k = 1; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n, z = z0 + ((z1 - z0) * k) / n, g = floorAt(C, x, z, foot, here);
    if (g == null || g - foot > 0.55 || g - foot < -0.65) return null;
    const pos = { x, z };
    C.push(pos, 0.3, g, g + 1.6);
    if (Math.hypot(pos.x - x, pos.z - z) > 0.05) return null;
    foot = g;
  }
  return foot;
}
/** Everywhere you can walk to from (x, z, y), on a 1.5 m grid (stopping once every target is reached). */
function reach(C, from, targets, here = STADIUMS) {
  const CELL = 1.5, seen = new Set(), got = new Set(), q = [];
  const key = (i, j, y) => `${i},${j},${Math.round(y * 2)}`;
  const i0 = Math.round(from.x / CELL), j0 = Math.round(from.z / CELL), y0 = walkLine(C, from.x, from.z, from.y, i0 * CELL, j0 * CELL, here);
  assert.ok(y0 != null, "the spawn stands on a floor");
  q.push([i0, j0, y0]);
  seen.add(key(i0, j0, y0));
  for (let h = 0; h < q.length && got.size < targets.length; h++) {
    const [i, j, y] = q[h], x = i * CELL, z = j * CELL;
    targets.forEach((t, k) => !got.has(k) && Math.hypot(t.x - x, t.z - z) < CELL * 1.5 && got.add(k));
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const ni = i + di, nj = j + dj, nx = ni * CELL, nz = nj * CELL;
      if (Math.hypot(nx - 12, nz + 4) > 560) continue;
      const ny = walkLine(C, x, z, y, nx, nz, here);
      if (ny == null) continue;
      const k = key(ni, nj, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      q.push([ni, nj, ny]);
    }
  }
  return targets.map((_, k) => got.has(k));
}

for (const [name, L] of Object.entries(WORLDS)) {
  const B = bridgesOf(groundOf(L), L.stadiums), here = stadiumsOf(L), ids = here.map((s) => s.id);
  const chain = CHAIN.filter(([a, b]) => ids.includes(a) && ids.includes(b));
  const alone = ids.filter((id) => !chain.some((c) => c.includes(id)));

  test(`stadium bridges (${name}): the islands standing in its sea joined round the ring, and to the land (from LANDWARD's, and from one standing alone)`, () => {
    assert.deepEqual(B.filter((b) => b.to !== "land").map((b) => [b.from, b.to]), chain);
    if (name === "Playground") assert.deepEqual([...new Set(CHAIN.flat())].sort(), STADIUMS.map((s) => s.id).sort(), "every stadium in the chain");
    else assert.deepEqual(ids, ["colosseum"], "Sendy Universe's sea: only the Send Colosseum's island (its sports' stadiums stand round the Flower of Life)");
    assert.deepEqual(B.filter((b) => b.to === "land").map((b) => b.from), [...LANDWARD.filter((id) => ids.includes(id)), ...alone.filter((id) => !LANDWARD.includes(id))], "a bridge to the land from each");
    for (const b of B) {
      // each end on its own ground: the stadiums' islands, or the world's land
      const ends = [[b.ax, b.az, b.from], [b.bx, b.bz, b.to]];
      for (const [x, z, id] of ends) {
        if (id === "land") assert.ok(groundOf(L)(x, z) >= BRIDGE.level, `${b.id} lands on ${name}'s land`);
        else assert.ok(islandIn(byId.get(id), x, z) > 2, `${b.id} stands on ${id}'s island`);
      }
      assert.ok(b.len > 8 && b.len < 260, `${b.id}: ${b.len.toFixed(0)} m`);
      // a ramp no steeper than 1 in 7, and the deck level over the open water
      for (let t = 0; t < b.len - 0.5; t += 0.5) assert.ok(Math.abs(b.p.y(t + 0.5) - b.p.y(t)) <= 0.5 * BRIDGE.slope + 1e-6, `${b.id} at ${t}`);
      // over nobody else's island
      for (let t = 0; t <= b.len; t += 1) {
        const st = stadiumAt(b.ax + b.ux * t, b.az + b.uz * t, 2, here);
        assert.ok(!st || st.id === b.from || st.id === b.to, `${b.id} crosses ${st?.id} at ${t} m`);
      }
    }
  });

  test(`stadium bridges (${name}): the jet skis' water stays open: room under the deck wherever one can go, piers apart, nothing on the course, a lily pad or a chest`, () => {
    const lilies = planLilies(L, { keepOut: keepOutsOf({ stadiums: here, course: COURSE, beach: BEACH }) }).pads, moorings = L.land ? shoreMoorings(L, COURSE.moorings ?? []) : [];
    for (const b of B) {
      const ab = abutments(b), solid = (t) => ab.some(([t0, t1]) => t >= t0 && t <= t1);
      // a jet ski's room under the deck: everywhere off the abutments
      for (let t = 0; t <= b.len; t += 0.5) if (!solid(t)) assert.ok(b.p.y(t) - BRIDGE.thick - WATER_Y >= BRIDGE.clear - 1e-6, `${b.id}: ${(b.p.y(t) - BRIDGE.thick - WATER_Y).toFixed(2)} m under it at ${t}`);
      // an opening at least 20 m wide between its piers (or abutments) under every bridge across open water (30 m
      // of sea or more between its shores: a short one across a narrow bay is a causeway)
      let water = 0;
      for (let t = 0; t <= b.len; t += 0.5) if (groundOf(L)(b.ax + b.ux * t, b.az + b.uz * t) < BRIDGE.level && !stadiumAt(b.ax + b.ux * t, b.az + b.uz * t, 0, here)) water += 0.5;
      const posts = [...ab.flat(), ...b.piers.map((q) => q.t)].sort((p, q) => p - q);
      let gap = 0;
      for (let k = 0; k < posts.length - 1; k++) if (!solid((posts[k] + posts[k + 1]) / 2)) gap = Math.max(gap, posts[k + 1] - posts[k] - 2 * BRIDGE.pierR);
      if (water >= 30) assert.ok(gap >= 20, `${b.id}: its widest opening ${gap.toFixed(1)} m`);
      // the jet skis' moorings at the shore (jetski.js shoreMoorings): 15 m off every bridge
      for (const m of moorings) for (let t = 0; t <= b.len; t += 1) assert.ok(Math.hypot(m.x - b.ax - b.ux * t, m.z - b.az - b.uz * t) > 15, `${b.id} by the mooring at ${m.x.toFixed(0)},${m.z.toFixed(0)}`);
      for (let k = 0; k < b.piers.length - 1; k++) assert.ok(b.piers[k + 1].t - b.piers[k].t <= BRIDGE.pierEvery + 1e-6);
      // what stands in the water: the piers and the abutments' length
      const feet = [...b.piers.flatMap((q) => pierPair(b, q)), ...ab.flatMap(([t0, t1]) => Array.from({ length: Math.ceil((t1 - t0) / 2) + 1 }, (_, k) => [b.ax + b.ux * Math.min(t1, t0 + 2 * k), b.az + b.uz * Math.min(t1, t0 + 2 * k)]))];
      for (const [x, z] of feet) {
        for (const g of [...COURSE.gates, ...COURSE.ramps]) assert.ok(Math.hypot(x - g.x, z - g.z) > 60, `${b.id} by the Jet Ski Course`);
        for (const p of lilies) assert.ok(Math.hypot(x - p.x, z - p.z) > p.r + BRIDGE.pierR + 2, `${b.id} on lily pad ${p.i}`);
        for (const s of CHESTS) assert.ok(Math.hypot(x - s.x, z - s.z) > 5, `${b.id} on a sunken chest`);
      }
      // the course's gates and its line between them: no deck over them
      const G = COURSE.gates;
      for (let k = 0; k < G.length; k++) {
        const g = G[k], h = G[(k + 1) % G.length];
        for (let t = 0; t <= b.len; t += 2) assert.ok(segDist(b.ax + b.ux * t, b.az + b.uz * t, g.x, g.z, h.x, h.z) > 40, `${b.id} over the Jet Ski Course`);
      }
    }
  });

  test(`stadium bridges (${name}): on foot from where you arrive to every stadium (no water, no jump), then in through the Send Colosseum's gate`, () => {
    const C = worldColliders(L, B), sp = L.launchpad.spawn;
    const from = { x: sp.x, z: sp.z, y: sp.y ?? 0 };
    const targets = here.map((st) => arrival(st));
    const got = reach(C, from, targets, here);
    here.forEach((st, k) => assert.ok(got[k], `${st.name} can't be walked to from ${name}'s spawn`));
    // from outside its main gate, in through the gate to the middle of its sand
    const co = byId.get("colosseum"), a = arrival(co), [gx, gz] = toWorld(co, 0, -(co.bowl.az - 1));
    const y1 = walkLine(C, a.x, a.z, 0, gx, gz, here);
    assert.ok(y1 != null && walkLine(C, gx, gz, y1, co.at[0], co.at[1], here) === 0, "in through the Colosseum's main gate onto its sand");
  });
}
