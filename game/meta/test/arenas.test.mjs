// The sports' stadiums on the Flower of Life (sports/arenas.js what each is, arenas-draw.js drawn, layout-spiral.js
// json.arenas where): owner 2026-12-09 "add the sports stadium's into remaining outer open sections of the flower of
// like, make them small enough to fix like the other buildings, and design them like the new Colosseum design but
// unique for each sport, with a touch of crystal palace."
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSpiral } from "../../public/js/meta/layout-spiral.js";
import { locationsOf } from "../../tools/universe-twins.mjs";
import { ARENA, ARENA_IDS, GATE_W, footDist, inGate, outline, standsTop, toLocal, toWorld, wallTop } from "../../public/js/meta/sports/arenas.js";
import { buildArenas, collide, diamondOf, playSpot } from "../../public/js/meta/sports/arenas-draw.js";
import { FT } from "../../public/js/meta/sports/rules/diamond.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { destOf, ringTarget } from "../../public/js/meta/portal-dest.js";
import { SPORT_PAGES } from "../../public/js/routes.js";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const json = JSON.parse(read("public/meta/universe3d.json"));
const LOC = locationsOf().LOCATIONS;
const L = buildSpiral(json, LOC);
const twins = JSON.parse(read("public/meta/universe-twins.json"));
const segD = (x, z, a, b, c, d) => {
  const vx = c - a, vz = d - b, t = Math.max(0, Math.min(1, ((x - a) * vx + (z - b) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - a - vx * t, z - b - vz * t);
};
/** How far (x, z) is outside a stadium's footprint (negative: inside). */
const outside = (a, x, z) => footDist(ARENA[a.sport], ...toLocal(a, x, z), 0);
const edge = (a, per = 0.5) => outline(ARENA[a.sport], 0, per).map(([lx, lz]) => toWorld(a, lx, lz));

test("arenas: nine stadiums, one for each sport's page, each in a hollow of the Flower of Life's outer ring", () => {
  assert.equal(L.arenas.length, 9);
  assert.deepEqual(L.arenas.map((a) => a.sport).sort(), [...ARENA_IDS].sort());
  const pages = new Set([...Object.values(SPORT_PAGES), "golf"]);
  for (const id of ARENA_IDS) assert.ok(pages.has(id), `${id}: a page of its own`);
  const [cx, cz] = L.center;
  for (const a of L.arenas) {
    const S = ARENA[a.sport];
    assert.ok(Math.hypot(a.x - cx, a.z - cz) > 2 * json.flower.R, `${a.sport}: out on the outer ring`);
    // the size of the other buildings: no wider than 24 m, as tall as a landmark (its crown included)
    assert.ok(2 * Math.max(S.ax, S.az) <= 24, `${a.sport}: ${2 * Math.max(S.ax, S.az)} m across`);
    assert.ok(wallTop(S) <= 13.5, `${a.sport}: walls ${wallTop(S)} m`);
    assert.ok(S.storeys.length >= 1 && S.attic > 0 && S.seats.length === 2 && S.gem && S.crown, `${a.sport}: a Colosseum's storeys, its sport's colours, a crown`);
  }
  // each its own: no two alike in shape, stone, seats or crown
  const look = L.arenas.map((a) => ARENA[a.sport]).map((S) => JSON.stringify([S.ax, S.az, S.rc, S.stone, S.seats, S.crown]));
  assert.equal(new Set(look).size, 9);
  assert.equal(new Set(L.arenas.map((a) => ARENA[a.sport].crown)).size, 9, "a crown of its own each");
});

test("arenas: each on its own land, clear of the roads, the buildings, the portals and the arrivals", () => {
  const roads = L.regionIds.flatMap((r) => L.roads[r] ?? []);
  for (const a of L.arenas) {
    const pts = edge(a);
    for (const [x, z] of pts) assert.ok(-L.landAt(x, z) > 1.5, `${a.sport}: (${x.toFixed(1)}, ${z.toFixed(1)}) on land`);
    let road = Infinity;
    for (const [x, z] of pts) for (const s of roads) if (s[4] !== `door:${a.id}`) road = Math.min(road, segD(x, z, s[0], s[1], s[2], s[3]) - (s[6] ?? json.flower.lane) / 2);
    assert.ok(road >= 0.9, `${a.sport}: ${road.toFixed(2)} m off the road`);
    for (const p of L.places.values()) {
      const gap = Math.min(...pts.map(([x, z]) => Math.hypot(p.x - x, p.z - z) - p.fit));
      assert.ok(gap >= 3 && outside(a, p.x, p.z) > 3, `${a.sport}: ${gap.toFixed(1)} m from ${p.id}`);
      if (p.front) assert.ok(outside(a, p.front.x, p.front.z) > 3, `${a.sport}: ${p.id}'s door`);
    }
    for (const q of L.portals) assert.ok(outside(a, q.x, q.z) > 5, `${a.sport}: the portal to ${q.to ?? q.id}`);
    for (const r of Object.values(L.arrivals)) assert.ok(outside(a, r.x, r.z) > 3, `${a.sport}: an arrival`);
    for (const b of L.arenas) if (b !== a) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2 * a.r + 10, `${a.sport} / ${b.sport}`);
    // its main gate faces the lattice (its way in from the lanes) and is clear to walk up to
    const [gx, gz] = toWorld(a, 0, ARENA[a.sport].az + 2);
    assert.ok(-L.landAt(gx, gz) > 1, `${a.sport}: its gate on land`);
    for (const p of L.places.values()) assert.ok(Math.hypot(p.x - gx, p.z - gz) > p.fit + 2, `${a.sport}: its gate clear of ${p.id}`);
  }
});

test("arenas: seating them moves nothing else (buildings, roads, portals, pads, arrivals, the palace)", () => {
  const { arenas, ...rest } = json;
  const L0 = buildSpiral(rest, LOC);
  assert.equal(L0.arenas.length, 0);
  const placesOf = (M) => [...M.places.values()].map((p) => [p.id, p.x, p.z, p.ry, p.fit]);
  assert.deepEqual(placesOf(L), placesOf(L0));
  // (but a path up to each one's gate)
  const rest0 = (M) => Object.fromEntries(Object.entries(M.roads).map(([r, g]) => [r, g.filter((s) => !ARENA_IDS.some((id) => s[4] === `door:${id}`))]));
  assert.deepEqual(rest0(L), rest0(L0));
  for (const a of L.arenas) assert.ok(Object.values(L.roads).flat().some((s) => s[4] === `door:${a.id ?? a.sport}`), `${a.sport}: a path up to its gate`);
  assert.deepEqual(L.portals.map((q) => [q.x, q.z]), L0.portals.map((q) => [q.x, q.z]));
  assert.deepEqual(L.arrivals, L0.arrivals);
  assert.deepEqual(L.launchpad, L0.launchpad);
  // only the hollows they took are gone from the open ground
  const parks = (M) => M.districts?.flatMap?.((D) => D.parks.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`)) ?? null;
  if (parks(L0)) assert.equal(parks(L0).length - parks(L).length, 9);
});

test("arenas: the twins' spots (presents, finds, pads, hunts, trees, ducks) stand clear of every stadium", () => {
  const spots = [
    ...Object.entries(twins.presents).map(([k, p]) => [`present ${k}`, p[0], p[2]]),
    ...Object.entries(twins.finds).map(([k, p]) => [`find ${k}`, p[0], p[2]]),
    ...Object.entries(twins.pads).map(([k, p]) => [`pad ${k}`, p[0], p[2]]),
    ...Object.entries(twins.launch).map(([k, q]) => [`launch ${k}`, q.p[0], q.p[2]]),
    ...Object.entries(twins.trees).map(([k, t]) => [`tree ${k}`, t.x, t.z]),
    ...Object.entries(twins.hunt).map(([k, t]) => [`hunt ${k}`, t.x, t.z]),
    ...twins.duck.map((t, i) => [`duck ${i}`, t.x, t.z]),
  ];
  for (const a of L.arenas) for (const [what, x, z] of spots) assert.ok(outside(a, x, z) > 2, `${what} at (${x}, ${z}) in ${a.sport}`);
});

test("arenas: walk in through the main gate; the walls stop you everywhere else; climb the stands; stand on the attic", () => {
  for (const a of L.arenas) {
    const S = ARENA[a.sport], C = createColliders(L);
    collide(a, S, C);
    const r = 0.4, at = (lx, lz) => {
      const [x, z] = toWorld(a, lx, lz);
      return { x, z };
    };
    // up the gate's middle from outside to the field's middle: nothing in the way at foot height
    for (let lz = S.az + 2; lz > 0; lz -= 0.25) {
      const p = at(0, lz);
      assert.equal(C.push(p, r, 0, 1.8), false, `${a.sport}: the gate's way blocked at ${lz.toFixed(2)} m`);
    }
    // a Sendling a little off the gate's middle still fits through
    for (const lx of [-(GATE_W - 0.6), GATE_W - 0.6]) for (let lz = S.az + 1; lz > 0; lz -= 0.5) assert.equal(C.push(at(lx, lz), r, 0, 1.8), false, `${a.sport}: ${lx} m off the middle`);
    // anywhere else round it, walking in from outside is stopped at the wall
    for (const b of [Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI * 0.75, -Math.PI * 0.25]) {
      let hit = false;
      for (let k = 1.5; k > -1.5; k -= 0.2) {
        const [ex, ez] = [Math.sin(b), Math.cos(b)], R = Math.hypot(S.ax * ex, S.az * ez);
        const p = at(ex * (R + k), ez * (R + k));
        if (C.push(p, r, 0, 1.8)) hit = true;
      }
      assert.ok(hit, `${a.sport}: walked through its wall at bearing ${b.toFixed(2)}`);
    }
    // the stands from the field's edge (far side) up to the back: each step one a Sendling can climb
    const F = S.wall + S.tiers.depth, far = (d) => at(0, -(S.az - d));
    let y = 0;
    for (let d = F - 0.05; d > S.wall + 0.05; d -= 0.1) {
      const p = far(d), g = C.ground(p.x, p.z, y, 0.55);
      assert.ok(g >= y - 1e-6, `${a.sport}: dropped at ${d.toFixed(2)}`);
      assert.ok(g - y <= 0.55 + 1e-6, `${a.sport}: a step of ${(g - y).toFixed(2)} m`);
      y = g;
    }
    assert.ok(Math.abs(y - standsTop(S)) < 1e-6, `${a.sport}: the top row at ${y} (${standsTop(S)})`);
    // the attic's walk is ground for a Sendling that lands on it
    const w = far(S.wall / 2);
    assert.ok(Math.abs(C.ground(w.x, w.z, wallTop(S) + 0.2) - wallTop(S)) < 1e-6, `${a.sport}: the attic`);
  }
});

test("arenas: drawn as one set of merged meshes (a handful of draws for all nine), clean geometry, a portal on each field", () => {
  const noop = () => {};
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : String(k).endsWith("Gradient") ? () => ({ addColorStop: noop }) : noop), set: (o, k, v) => ((o[k] = v), true) });
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  const added = [];
  const root = { add: (g) => added.push(g) };
  const C = createColliders(L);
  const A = buildArenas(root, L, C);
  const meshes = A.group.children.filter((o) => o.isMesh);
  assert.ok(meshes.length <= 7, `${meshes.length} meshes`);
  let tris = 0;
  for (const m of meshes) {
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.array.length; i++) assert.ok(Number.isFinite(p.array[i]), `${m.name}: a NaN`);
    m.geometry.computeBoundingBox();
    assert.ok(m.geometry.boundingBox.min.y > -0.5 && m.geometry.boundingBox.max.y < 30, `${m.name}: ${JSON.stringify(m.geometry.boundingBox)}`);
    tris += (m.geometry.index?.count ?? p.count) / 3;
  }
  assert.ok(tris < 400_000, `${tris} triangles`);
  // each main gate a portal to its sport's page, its card telling what's there (portal-dest.js)
  assert.equal(A.rings.length, 9);
  for (const ring of A.rings) {
    const page = ring.href.slice(1), d = destOf(ringTarget(ring), {});
    assert.ok(ARENA_IDS.includes(page), ring.href);
    assert.ok(d?.name && d.about && d.arrive && d.img === `/img/portals/page-${page}.webp`, `${page}: ${JSON.stringify(d)}`);
    assert.ok(ring.label.includes(ARENA[page].label) && ring.sub === ARENA[page].name, ring.label);
    // on its field (the gate's way stays a walk in, never asking), and home from the page (4.5 m on) still on it
    const a = L.arenas.find((q) => q.sport === page), S = ARENA[page], F = S.wall + S.tiers.depth;
    const [lx, lz] = toLocal(a, ring.x, ring.z), [hx, hz] = toLocal(a, ring.x + Math.sin(ring.ry) * 4.5, ring.z + Math.cos(ring.ry) * 4.5);
    const spot = playSpot(S);
    assert.ok(Math.hypot(lx - spot[0], lz - spot[1]) < 1e-6, `${page}: its portal at its spot`);
    assert.ok(footDist(S, lx, lz, F) < -1.2 && footDist(S, hx, hz, F) < -0.5, `${page}: its portal (${lx.toFixed(1)}, ${lz.toFixed(1)}) and home (${hx.toFixed(1)}, ${hz.toFixed(1)}) on its field`);
    assert.ok(!inGate(lx, lz) || lz < S.az - F, `${page}: not in the gate's way`);
  }
});

test("arenas: world.js builds them in the Universe, their gates join its portals, flora and decorations keep off them", () => {
  const world = read("public/js/meta/world.js");
  assert.match(world, /if \(!LAND && layout\.arenas\?\.length\) isl\.rings\.push\(\.\.\.\(await inSteps\(arenasInSteps\(land, layout, colliders\)\)\)\.rings\)/);
  assert.match(world, /for \(const a of layout\.arenas \?\? \[\]\) if \(\(a\.x - x\) \*\* 2/);
  assert.match(read("public/js/meta/xmas.js"), /layout\.arenas/);
  assert.match(read("public/js/meta/fun/world.js"), /layout\.arenas/);
});

test("arenas: Diamond Park's diamond is the real one to scale: bases, mound and boxes where the ball park's rules have them", () => {
  const D = diamondOf(11, 11), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), ft = (d) => d / D.k / FT;
  // (bag to bag from their middles: a hair under the 90 feet between the lines)
  for (const [a, b] of [["home", "first"], ["first", "second"], ["second", "third"], ["third", "home"]]) assert.ok(Math.abs(ft(far(D[a], D[b])) - 90) < 1.5, `${a} to ${b}: ${ft(far(D[a], D[b])).toFixed(1)} ft`);
  assert.ok(D.first[0] < 0 && D.third[0] > 0, "first base on the right, seen from home");
  assert.ok(ft(far(D.home, D.mound)) > 59 && ft(far(D.home, D.mound)) < 62, `${ft(far(D.home, D.mound)).toFixed(1)} ft to the rubber`);
});
