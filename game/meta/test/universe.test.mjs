// Sendy Universe's base world (the owner, 2026-12-04: "Restructure the islands and the buildings into a full crystal
// palace of high ascension … Make the spawn area of new users be the top of the palace overlooking the entire world
// with similar access portals to everything district in the world."; 2026-12-08: "Reposition everything on the core
// crystal palace island based on the sacred geometry of the flower of life"): every place on a point of the Flower of
// Life, in its district, every road round its arcs and up to every door, room round each, nothing past the land built on, every district
// reachable, the Ascension Deck where you arrive with a portal to each, and the spots twinned for this world.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSpiral, flowerFigure } from "../../public/js/meta/layout-spiral.js";
import { DISTRICTS, WORLDS } from "../../public/js/meta/worlds.js";
import { locationsOf, twins } from "../../tools/universe-twins.mjs";
import { createLaunchPads } from "../pads.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => JSON.parse(readFileSync(path.join(GAME, rel), "utf8"));
const JSON3 = read("public/meta/universe3d.json");
const { LOCATIONS } = locationsOf();
const L = buildSpiral(JSON3, LOCATIONS);
const [CX, CZ] = JSON3.center;
const rOf = (x, z) => Math.hypot(x - CX, z - CZ);

test("universe: Sendy Universe is /world, the Crystal Palace's spiral world with its own saved spot and regions; the Playground the islands", () => {
  assert.equal(WORLDS.universe.layout, "spiral");
  assert.equal(WORLDS.universe.json, "/meta/universe3d.json");
  assert.equal(WORLDS.universe.pos, "u", "an island spot is never where you wake in Sendy Universe");
  assert.equal(WORLDS.playground.layout, "islands");
  const pad = readFileSync(path.join(GAME, "public/js/meta/sendlings/launch.js"), "utf8");
  // the launch pad lists the worlds under your Sendling: both of them, the Sendlands and the World Kit, where it's headed lit
  assert.match(pad, /word: "world", icon: "🌌", name: "Sendy Universe"/, "the launch pad names Sendy Universe");
  assert.match(pad, /word: "playground", icon: "🛝", name: "Playground"/, "and the Playground");
  assert.match(pad, /word: "citadel", icon: "🏰", name: "The Sendlands"/, "and the Sendlands");
  assert.match(pad, /word: "worlds", icon: "🛠️", name: "World Kit"/, "and the World Kit's hub");
  for (const w of ["robinhoodworld", "arbitrumworld"]) assert.match(pad, new RegExp(`word: "${w}", icon: "[^"]+", name: "[^"]+ \\(unofficial\\)"`), `${w}: a fan world, named unofficial on the pad`);
  assert.doesNotMatch(readFileSync(path.join(GAME, "meta/index.mjs"), "utf8"), /SPIRAL_LIVE/, "the server always takes the twin spots: the Crystal Palace is a world people play");
  assert.deepEqual(L.regionIds, DISTRICTS.map((d) => d.id));
  assert.equal(L.kind, "spiral");
});

// (the owner, 2026-12-10: "Make all of the buildings at intersections of the flower of life and make the road go around
// the buildings so all roads are continuous around the map and make sure the roads are lead the front of each building
// and make the front of each building facing the crystal palace center point. Any extra buildings that do not fill
// intersection on the flower of life put at the center of empty spaces starting with the spaces closest to the crystal
// palace.")
test("universe: the Flower of Life: a building on every crossing, the rest in the middles of the spaces nearest the palace, every one facing its centre, on its own district's ground", () => {
  const listed = [...Object.keys(JSON3.palace.places), ...JSON3.districts.flatMap((d) => d.places)];
  assert.equal(new Set(listed).size, listed.length, "a place in two districts");
  assert.deepEqual([...listed].sort(), Object.keys(LOCATIONS).sort(), "every place, and only places");
  assert.equal(L.places.size, Object.keys(LOCATIONS).length);
  // the figure, worked out here on its own: 19 circles of radius R, their centres on a triangular lattice R apart
  const { R, turn = 0 } = JSON3.flower, T = (turn * Math.PI) / 180;
  const pts = [];
  for (let j = -4; j <= 4; j++)
    for (let i = -5; i <= 5; i++) {
      const u = i + j / 2, v = (j * Math.sqrt(3)) / 2, d = Math.hypot(u, v);
      if (d <= 3.01) pts.push({ x: CX + R * (u * Math.cos(T) - v * Math.sin(T)), z: CZ + R * (u * Math.sin(T) + v * Math.cos(T)), d });
    }
  const circles = pts.filter((p) => p.d < 2.01);
  assert.equal(circles.length, 19, "1 + 6 + 12 circles");
  assert.deepEqual(L.flower.circles.map((c) => [c.x, c.z].map((v) => +v.toFixed(6))).sort(), circles.map((c) => [c.x, c.z].map((v) => +v.toFixed(6))).sort());
  // its crossings (where two circles or more meet; the middle one is the palace's), and its spaces: the petals between
  // two neighbouring points, the hollows between three
  const on = (p) => circles.filter((c) => Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - R) < 1e-6).length;
  const crossings = pts.filter((p) => on(p) >= 2 && p.d > 0.5);
  assert.equal(crossings.length, 30);
  const near = (p, q) => p !== q && Math.abs(Math.hypot(p.x - q.x, p.z - q.z) - R) < 1e-6;
  const spaces = [];
  for (const [i, p] of pts.entries())
    for (const [j, q] of pts.entries()) {
      if (j <= i || !near(p, q)) continue;
      if (p.d > 0.5 && q.d > 0.5) spaces.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, kind: "petal" }); // (the palace's own petals are its promenade)
      for (const [k, r] of pts.entries()) if (k > j && near(p, r) && near(q, r)) spaces.push({ x: (p.x + q.x + r.x) / 3, z: (p.z + q.z + r.z) / 3, kind: "hollow" });
    }
  const ps = [...L.places.values()], at = (s) => ps.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) < 0.01);
  for (const c of crossings) assert.equal(at(c).length, 1, `one building on the crossing at ${c.x.toFixed(0)},${c.z.toFixed(0)}`);
  assert.equal(spaces.filter((s) => at(s).length === 1).length, ps.length - crossings.length, "every other building in the middle of a space");
  // the spaces nearest the palace first (all but the one you walk out of the palace's foot into: L.launchpad.spawn's way)
  const rs = spaces.map((s) => ({ r: rOf(s.x, s.z), used: at(s).length === 1 }));
  const last = Math.max(...rs.filter((s) => s.used).map((s) => s.r));
  assert.ok(rs.filter((s) => !s.used && s.r < last - 1e-6).length <= 1, "the spaces filled from the palace out");
  for (const p of ps) {
    assert.equal(L.islandAt(p.x, p.z), p.region, `${p.id} on its own ground`);
    assert.equal(L.islandAt(p.front.x, p.front.z), p.region, `${p.id}'s doorstep on its own ground`);
    const cos = (Math.sin(p.ry) * (CX - p.x) + Math.cos(p.ry) * (CZ - p.z)) / rOf(p.x, p.z);
    assert.ok(cos > 0.99999, `${p.id}: its front faces the palace's centre`);
  }
});

test("universe: the roads: along every circle, a ring round every crossing's building, all one network that never stops short, a path up to every front door", () => {
  const segs = Object.values(L.roads).flat(), ps = [...L.places.values()];
  const distTo = (x, z, s) => {
    const dx = s[2] - s[0], dz = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t);
  };
  // all one: every piece reached from any other along the roads (an end on another piece's line is a way on)
  const B = 12, bucket = new Map(), key = (x, z) => `${Math.floor(x / B)},${Math.floor(z / B)}`;
  for (const [i, s] of segs.entries()) {
    const n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / 4)), seen = new Set();
    for (let k = 0; k <= n; k++) seen.add(key(s[0] + ((s[2] - s[0]) * k) / n, s[1] + ((s[3] - s[1]) * k) / n));
    for (const c of seen) (bucket.get(c) ?? bucket.set(c, []).get(c)).push(i);
  }
  const about = (x, z) => [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => bucket.get(`${Math.floor(x / B) + a},${Math.floor(z / B) + b}`) ?? []));
  const par = segs.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  const loose = [];
  for (const [i, s] of segs.entries())
    for (const [x, z] of [[s[0], s[1]], [s[2], s[3]]]) {
      const on = about(x, z).filter((j) => j !== i && distTo(x, z, segs[j]) < 1);
      for (const j of on) par[find(i)] = find(j);
      if (!on.length) loose.push([s[4], x, z]);
    }
  assert.equal(new Set(segs.map((_, i) => find(i))).size, 1, "one network of roads");
  // nothing stops short but at a door
  for (const [name, x, z] of loose) {
    const id = /^door:(.+)$/.exec(name)?.[1], p = L.places.get(id), a = L.arenas.find((q) => (q.id ?? q.sport) === id);
    assert.ok(p ? Math.hypot(p.front.x - x, p.front.z - z) < 0.01 : a && Math.hypot(a.x - x, a.z - z) < a.r + 6, `${name}: a dead end at ${x.toFixed(1)},${z.toFixed(1)}`);
  }
  for (const p of ps) {
    // a road at every front, straight ahead of its door
    assert.ok(segs.some((s) => distTo(p.front.x, p.front.z, s) < 2.4), `${p.id}: no road at its front`);
    const path = segs.filter((s) => s[4] === `door:${p.id}`);
    for (const s of path) assert.ok(Math.abs((s[2] - s[0]) * Math.cos(p.ry) - (s[3] - s[1]) * Math.sin(p.ry)) < 1e-6, `${p.id}: its path straight out of its door`);
    // and none through a building
    const s = Math.sin(p.ry), c = Math.cos(p.ry), h = p.fit + 0.9;
    for (const g of segs) {
      if (g[4] === `door:${p.id}` || Math.hypot(g[0] - p.x, g[1] - p.z) > 45) continue;
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const dx = g[0] + (g[2] - g[0]) * t - p.x, dz = g[1] + (g[3] - g[1]) * t - p.z;
        const off = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - h), Math.max(0, Math.abs(dx * s + dz * c) - h));
        assert.ok(off >= g[6] / 2, `${g[4]} through ${p.id}`);
      }
    }
  }
  // the ring round each crossing's building, the palace's two, and every circle's arcs
  for (const p of ps.filter((q) => q.spot === "crossing")) assert.equal(segs.filter((s) => s[4] === `ring:${p.id}`).length, 32, `${p.id}: a road all round it`);
  for (const id of ["palace", "promenade"]) assert.ok(segs.filter((s) => s[4] === `ring:${id}`).length >= 60, `ring:${id}`);
  for (const c of L.flower.circles) if (Math.hypot(c.x - CX, c.z - CZ) > 1) assert.ok(segs.filter((s) => s[4] === `arc:${c.name}`).length > 40, `circle ${c.name}: no road along it`);
  for (const s of segs.filter((q) => String(q[4]).startsWith("gate:"))) {
    const cross = ((s[0] - CX) * (s[3] - CZ) - (s[1] - CZ) * (s[2] - CX)) / Math.hypot(s[2] - s[0], s[3] - s[1]);
    assert.ok(Math.abs(cross) < 1e-6, `${s[4]}: straight in to the palace`);
  }
});

// (the owner, 2026-12-10: "make sure the roads complete the full flower of life around the whole map")
test("universe: the roads are the whole Flower of Life: both sides of every petal, all 90 of them, and the great circle round it all", () => {
  const segs = Object.values(L.roads).flat(), R = JSON3.flower.R;
  const fig = flowerFigure({ cx: CX, cz: CZ, R, turn: JSON3.flower.turn });
  const near = (x, z) => Math.min(...segs.map((s) => {
    const dx = s[2] - s[0], dz = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t);
  }));
  assert.equal(fig.petals.length, 90);
  for (const q of fig.petals)
    for (const side of [1, -1]) {
      // the arc's centre: the third corner of the triangle on that side
      const ex = q.b.x - q.a.x, ez = q.b.z - q.a.z, h = (side * Math.sqrt(3)) / 2;
      const ox = q.x - ez * h, oz = q.z + ex * h;
      for (const t of [0.3, 0.4, 0.5, 0.6, 0.7]) {
        // (a point on it: its chord's, out to R from the centre)
        const px = q.a.x + ex * t - ox, pz = q.a.z + ez * t - oz, k = R / Math.hypot(px, pz), x = ox + px * k, z = oz + pz * k;
        if (rOf(x, z) < JSON3.palace.promenade + 2) continue; // (the palace itself stands there)
        assert.ok(near(x, z) < 7.5, `the petal ${q.name}: no road along its ${side > 0 ? "left" : "right"} side (${near(x, z).toFixed(1)} m off)`);
      }
    }
  // the great circle: one road all the way round, just inside the shore
  const shore = segs.filter((s) => s[4] === "ring:shore");
  const r0 = rOf(shore[0][0], shore[0][1]);
  assert.ok(shore.length >= 300 && r0 > 3 * R - 9 && shore.every((s) => Math.abs(rOf(s[0], s[1]) - r0) < 0.01), `the great circle, ${r0.toFixed(1)} m out`);
  assert.ok(Math.abs(shore.reduce((n, s) => n + Math.hypot(s[2] - s[0], s[3] - s[1]), 0) - 2 * Math.PI * r0) < 1, "all the way round");
  for (const s of shore) assert.ok(L.groundAt(s[0] + ((s[0] - CX) / r0) * 2.3, s[1] + ((s[1] - CZ) / r0) * 2.3) > -0.01, "level ground to its outer edge");
});

test("universe: room round every building, and nothing built past the islands (stadiums, the jet ski course)", () => {
  const ps = [...L.places.values()];
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++) {
      const d = Math.hypot(ps[i].x - ps[j].x, ps[i].z - ps[j].z);
      assert.ok(d >= 30, `${ps[i].id}–${ps[j].id} ${d.toFixed(1)} m`);
    }
  for (const p of ps) assert.ok(p.fit >= 7.5, `${p.id} fit ${p.fit}`);
  const K = JSON3.keepOut;
  for (const g of Object.values(L.islands))
    for (let j = 0; j < g.h; j += 3)
      for (let i = 0; i < g.w; i += 3) {
        if (g.f[j * g.w + i] >= 0) continue;
        const x = g.x0 + i * g.res, z = g.z0 + j * g.res;
        assert.ok(rOf(x, z) < 3 * JSON3.flower.R + 3, `${g.region} reaches ${rOf(x, z).toFixed(0)} m out`); // (the Flower of Life's great circle, 3R; the Sky Circuit is past 470)
        for (const [kx, kz, R] of K.circles) assert.ok(Math.hypot(x - kx, z - kz) > R + 4, `${g.region} into a stadium at ${x},${z}`);
        for (const [x0, z0, x1, z1] of K.boxes) assert.ok(!(x > x0 && x < x1 && z > z0 && z < z1), `${g.region} into the jet ski course at ${x},${z}`);
        for (const [ax, az, bx, bz, r] of K.lines ?? []) {
          const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
          assert.ok(Math.hypot(x - ax - dx * t, z - az - dz * t) > r, `${g.region} under a stadium bridge at ${x},${z}`);
        }
      }
});

test("universe: eight districts round the palace, all one land (the owner, 2026-12-06: \"Make all the lands around the crystal palace be one land no water in between\"): no water between any two, a path from the palace to every gateway", () => {
  assert.equal(L.districts.length, 8);
  const total = L.districts.reduce((s, d) => s + d.w, 0);
  assert.ok(Math.abs(total - 360) < 1e-6, "the wedges go all the way round");
  assert.deepEqual(L.bridges, [], "nothing to bridge");
  for (const d of L.districts) {
    assert.ok(L.paths.some((b) => b.from === "palace" && b.to === d.id), `${d.id}: no path from the palace`);
    assert.ok(L.arrivals[d.id] && L.islandAt(L.arrivals[d.id].x, L.arrivals[d.id].z) === d.id, `${d.id}: its arrival on its ground`);
  }
  // out from the palace's middle every way round: level ground, in one part after the next, until the one shore
  let shoreMin = Infinity;
  for (let b = 0; b < 360; b += 0.25) {
    const s = Math.sin((b * Math.PI) / 180), c = -Math.cos((b * Math.PI) / 180);
    let r = 0;
    for (; r < 400; r += 0.5) {
      const x = CX + s * r, z = CZ + c * r;
      if (L.landAt(x, z) > -L.beach.in) break;
      assert.ok(L.groundAt(x, z) > -0.01 && L.islandAt(x, z), `water or a dip at ${x.toFixed(1)},${z.toFixed(1)} (bearing ${b}°, ${r} m out)`);
    }
    shoreMin = Math.min(shoreMin, r);
  }
  assert.ok(shoreMin > 200, `the shore at least 200 m out every way (${shoreMin} m)`);
  // and one piece: every bit of ground joined to the palace's (no island of its own out at sea)
  const G = L.land, seen = new Uint8Array(G.w * G.h), at0 = Math.round((CZ - G.z0) / G.res) * G.w + Math.round((CX - G.x0) / G.res);
  for (const stack = [at0]; stack.length; ) {
    const k = stack.pop();
    if (seen[k] || G.f[k] >= 0) continue;
    seen[k] = 1;
    stack.push(k - 1, k + 1, k - G.w, k + G.w);
  }
  let apart = 0;
  for (let k = 0; k < G.f.length; k++) if (G.f[k] < 0 && !seen[k]) apart++;
  assert.equal(apart, 0, `${apart} m² of ground not joined to the rest`);
  // across every line between two parts (each district and its neighbours, the palace's rim): level ground both sides
  const seam = new Set();
  for (let z = CZ - 330; z < CZ + 330; z += 2)
    for (let x = CX - 330; x < CX + 330; x += 2) {
      if (L.landAt(x, z) > -L.beach.in - 1) continue;
      const a = L.islandAt(x, z);
      assert.ok(a, `no part's ground at ${x},${z}`);
      for (const [dx, dz] of [[2, 0], [0, 2]]) {
        const b = L.islandAt(x + dx, z + dz);
        if (!b || b === a || L.landAt(x + dx, z + dz) > -L.beach.in - 1) continue;
        seam.add([a, b].sort().join("|"));
        for (const k of [0, 0.5, 1]) assert.ok(L.groundAt(x + dx * k, z + dz * k) > -0.01, `${a}–${b}: a seam at ${x},${z}`);
      }
    }
  for (const d of L.districts) assert.ok([...seam].some((s) => s.split("|").includes(d.id) && s.includes("palace")) || [...seam].some((s) => s.split("|").includes(d.id)), `${d.id}: joined to its neighbours`);
  // the gate paths: dry the whole way from the palace's foot to the gateway
  for (const p of L.paths.filter((p) => !p.lanes)) {
    const len = Math.hypot(p.bx - p.ax, p.bz - p.az);
    for (let t = 0; t <= len; t += 0.5) assert.ok(L.groundAt(p.ax + ((p.bx - p.ax) * t) / len, p.az + ((p.bz - p.az) * t) / len) > -0.01, `${p.to}: its path from the palace dry at ${t} m`);
  }
  assert.equal(L.paths.filter((p) => !p.lanes).length, 6, "a straight path in to each of the six inner crossings");
});

test("universe: you arrive on the Ascension Deck, high over it all, a portal to every district and the showcase worlds (none to the Playground)", () => {
  const D = L.palace.deck, s = L.launchpad.spawn;
  assert.equal(D.y, 144);
  assert.ok(s.y > D.y && Math.hypot(s.x - D.x, s.z - D.z) < D.r - 2, "on the Deck");
  assert.ok(L.palace.spire > 250, "its tallest spire through the clouds, past space's line (palace-stair.test.mjs: nothing up there to stand on)");
  const deck = L.portals.filter((p) => p.deck);
  assert.deepEqual(deck.map((p) => p.id).sort(), [...L.districts.map((d) => d.id), "robinhood", "arbitrum"].sort());
  for (const p of deck) {
    assert.equal(p.y, D.y);
    assert.ok(Math.hypot(p.x - D.x, p.z - D.z) < D.r - 4, `${p.id} on the Deck`);
    assert.ok(Math.hypot(p.x - s.x, p.z - s.z) > 3, `${p.id} clear of where you arrive`);
  }
  assert.ok(!deck.some((p) => p.href === "/playground"), "no gate to the Playground (the owner, 2026-12-07: \"take out any portals to the playground world from the main Sendy universe\")");
  // (the owner: "Create portals to RobinHood and Arbitrum Worlds from the top of the crystal palace where the other
  // portals are."): the World Kit's showcase worlds, by their words (routes.js), each world there to go to
  for (const [id, word] of [["robinhood", "robinhoodworld"], ["arbitrum", "arbitrumworld"]]) {
    assert.equal(deck.find((p) => p.id === id).href, `/${word}`);
    assert.equal(read(`public/meta/kit/${id}.json`).slug, id, `${id}: its world is in the game`);
  }
  // (the owner, 2026-12-06: "make the portals at the top of the crystal palace all different colors based on what they
  // are at the main crystal palace warp and remove that warp and portals and have new new spawn warp spawn spot be the
  // top of the tower. Also make sure all the portals are evenly spaced from each other.")
  // evenly spaced round the spire, each no further than half a step from its own district's bearing
  const bearing = (x, z) => ((Math.atan2(x - D.x, -(z - D.z)) * 180) / Math.PI + 360) % 360;
  const bs = deck.map((p) => bearing(p.x, p.z)).sort((a, b) => a - b), step = 360 / deck.length;
  for (let i = 0; i < bs.length; i++) assert.ok(Math.abs(((bs[(i + 1) % bs.length] - bs[i] + 360) % 360) - step) < 1e-6, `${bs[i].toFixed(1)}° to the next: every portal ${step}° from the next`);
  for (const p of deck) assert.ok(Math.abs(Math.hypot(p.x - D.x, p.z - D.z) - D.r / 2) < 1e-6, `${p.id} on the ring round the spire`);
  for (const d of L.districts) {
    const off = Math.abs(((bearing(...["x", "z"].map((k) => deck.find((p) => p.id === d.id)[k])) - d.mid + 540) % 360) - 180);
    assert.ok(off < step / 2, `${d.id}'s portal ${off.toFixed(1)}° off its district`);
  }
  // each its own colour: a district's, as its warp ring on the old Launchpad burned (white for a pink one: mats.js), the
  // Playground's lilac; no two alike (OKLab, as the eye sees them)
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lab = (hex) => {
    let [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
    const m = Math.max(r, g, b);
    if (r / m > 0.55 && b / m > 0.35 && g < 0.75 * Math.min(r, b)) [r, g, b] = [1, 1, 1]; // (mats.js glowColor: pink burns white)
    const [l, mm, s] = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]].map(([a, b2, c]) => Math.cbrt(a * r + b2 * g + c * b));
    return [0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s];
  };
  for (const d of L.districts) assert.equal(deck.find((p) => p.id === d.id).color, DISTRICTS.find((x) => x.id === d.id).color, `${d.id}: its district's colour`);
  for (let i = 0; i < deck.length; i++)
    for (let j = i + 1; j < deck.length; j++) {
      const a = lab(deck[i].color), b = lab(deck[j].color), dE = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      assert.ok(dE > 0.06, `${deck[i].id} and ${deck[j].id} look alike (ΔE ${dE.toFixed(3)})`);
    }
  // the Launchpad at the palace's foot is gone: no pad, no rings; home is the Deck
  assert.equal(L.launchpad.pad, false);
  assert.equal(L.launchpad.rings.length, 0);
  // where you arrive: halfway between two portals, on the rim, clear of the Descend beacon (palace.js: the north rim) and
  // the Grand Stair's gate (ski.test.mjs: clear of the Sky Gondolas' lines)
  const sb = bearing(s.x, s.z), near = Math.min(...bs.map((b) => Math.abs(((sb - b + 540) % 360) - 180)));
  assert.ok(Math.abs(near - step / 2) < 1e-6, `where you arrive ${near.toFixed(1)}° from the nearest portal`);
  assert.ok(Math.hypot(s.x - D.x, s.z - (D.z - (D.r - 5))) > 6, "where you arrive clear of Descend's E");
  const [g0, g1] = L.palace.stair.deckGap;
  assert.ok(Math.min(...[g0, g1].map((g) => Math.abs(((sb - g + 540) % 360) - 180))) > 15 && !(sb > g0 && sb < g1), `where you arrive (${sb.toFixed(0)}°) clear of the Grand Stair's gate`);
  for (const id of ["golf", "colosseum", "sendlands"]) assert.ok(L.portals.some((p) => p.id === id && !p.deck), `a portal to ${id}`);
  assert.ok(!L.portals.some((p) => p.id === "playground"), "and none to the Playground, the Fun Fair's included");
});

test("universe: the Playground's spots on its islands have twins here, on the ground, out of buildings; the file is current", () => {
  const T = twins();
  assert.deepEqual(read("public/meta/universe-twins.json"), JSON.parse(JSON.stringify(T)), "run node game/tools/universe-twins.mjs");
  const all = [...Object.values(T.presents), ...Object.values(T.finds), ...Object.values(T.pads)].filter(([, y]) => y > -25); // (the deep floor's: their own test)
  assert.ok(Object.keys(T.presents).length >= 10 && Object.keys(T.pads).length === 3);
  for (const [x, , z] of all) {
    assert.ok(L.islandAt(x, z), `${x},${z} on the ground (a Playground bridge's: on the path where the Universe's was)`);
    for (const p of L.places.values()) assert.ok(Math.hypot(p.x - x, p.z - z) >= p.fit + 1, `${x},${z} inside ${p.id}`);
  }
  assert.ok(L.islandAt(T.plaza.c[0], T.plaza.c[2]) === "palace");
  // a pad's twin launches as the pad does (pads.mjs)
  // a launch pad (and its sign over it) well clear of every building, as big as they are in Sendy Universe
  for (const [id, [x, , z]] of Object.entries(T.pads)) for (const p of L.places.values()) assert.ok(Math.hypot(p.x - x, p.z - z) - p.fit - 1.2 - (read("public/meta/sky.json").pads.r ?? 3.2) >= 2, `pad ${id} against ${p.id}`);
  const sky = { doc: read("public/meta/sky.json") };
  const pads = createLaunchPads({ sky, twins: T.pads });
  for (const [id, p] of Object.entries(T.pads)) assert.equal(pads.padAt(p)?.id, `u:${id}`);
  for (const q of sky.doc.pads.list) assert.equal(pads.padAt(q.p)?.id, q.id);
});

test("universe: the Quirk Hunt's quirks and Quackers' hops stand at their twins here, clear by quirk-place.js's own rules; a find counts at either", async () => {
  const { real, clientUrl } = await import("./client-harness.mjs");
  real("meta/fun/quirk-place.js", "meta/fun/front-words.js", "meta/fun/quirk-hunt.js", "meta/fun/quirk-words.js", "meta/layout.js", "meta/layout-spiral.js", "meta/palace-stair.js", "meta/worlds.js");
  const QP = await import(clientUrl("meta/fun/quirk-place.js"));
  const QH = await import(clientUrl("meta/fun/quirk-hunt.js"));
  const T = read("public/meta/universe-twins.json");
  const kinds = QH.HUNT.filter((h) => h.region).map((h) => h.kind);
  assert.deepEqual(Object.keys(T.hunt).sort(), [...kinds].sort(), "every hunt quirk has a twin");
  assert.equal(T.duck.length, QH.DUCK_HOPS.length);
  for (const h of [...Object.values(T.hunt), ...T.duck]) assert.equal(L.islandAt(h.x, h.z), h.region, `${h.x},${h.z} on its district`);
  const plan = QP.planQuirks(L, [], null, QH.huntPlan(L, T));
  assert.deepEqual(plan.huntClash, [], "quirk-place.js finds nothing in a twin's way");
  for (const k of kinds) assert.ok(plan.quirks.some((q) => q.kind === k && q.hunt && q.x === T.hunt[k].x && q.z === T.hunt[k].z), `${k} stands at its twin`);
  // the server judges a find at either world's spot
  QH.setHuntTwins(T);
  for (const k of kinds) {
    const p = QH.HUNT.find((h) => h.kind === k), t = T.hunt[k];
    assert.ok(QH.huntNear(k, p.x, p.z) && QH.huntNear(k, t.x, t.z), k);
  }
  assert.ok(QH.huntNear("duck", T.duck[0].x, T.duck[0].z));
  QH.setHuntTwins(null);
  assert.equal(QH.huntNear("hodl", T.hunt.hodl.x, T.hunt.hodl.z), false, "without the twins, only the Playground's spot");
});

test("rooms: every place has a room of its kind to walk into, behind a real doorway (rooms-in.js)", async () => {
  const { real, clientUrl } = await import("./client-harness.mjs");
  real("meta/rooms-kinds.js");
  const R = await import(clientUrl("meta/rooms-kinds.js"));
  const man = read("public/models/meta/manifest.json").landmarks;
  const kinds = new Set();
  for (const [id, e] of Object.entries(man)) {
    const k = R.archetypeOf(id, e.category);
    assert.ok(R.ARCHETYPES.includes(k), `${id}: ${k}`);
    kinds.add(k);
  }
  assert.equal(R.ARCHETYPES.length, 9);
  assert.ok(kinds.size >= 8, `only ${[...kinds]}`);
  const w = readFileSync(path.join(GAME, "public/js/meta/world.js"), "utf8");
  assert.match(w, /rooms\?\.attach\(pl, \{ k, door, mid, entry, baked \}\)/, "each landmark offers its room as it arrives");
  assert.match(w, /for \(const w of pl\.walls \?\? \[\]\) colliders\.remove\(w\)/, "and lets its walls go if it comes again");
});

test("universe: every NPC of the islands is at home in a district here, to bark to the players there", async () => {
  const { spiralRegions } = await import("../../public/js/meta/worlds.js");
  const R = spiralRegions(JSON3);
  const npcs = read("meta/npcs.json").npcs.filter((n) => !n.home.land);
  assert.ok(npcs.length >= 20);
  for (const n of npcs) {
    const r = n.home.near === "launchpad" ? "palace" : R.regionOf(n.home.near);
    assert.ok(L.regionIds.includes(r), `${n.id} (near ${n.home.near}) has no district`);
  }
  assert.match(readFileSync(path.join(GAME, "meta/index.mjs"), "utf8"), /brain\.barks\(r, worldOfRegion\(r\) === "universe" \? universeHome : undefined\)/);
});

test("buildings per world: the islands keep the landmarks as they were, the Crystal Palace's world has the new ones", () => {
  const D = path.join(GAME, "public/models/meta");
  const now = JSON.parse(readFileSync(path.join(D, "manifest.json"), "utf8")).landmarks;
  const old = JSON.parse(readFileSync(path.join(D, "manifest.classic.json"), "utf8")).landmarks;
  assert.deepEqual(Object.keys(old).sort(), Object.keys(now).sort(), "a classic building for every landmark (the Marketplace's too)");
  for (const [id, e] of Object.entries(old)) {
    assert.match(e.file, /^classic\//, id);
    assert.ok(readFileSync(path.join(D, e.file)).length > 1000, `${id}: its model is there`);
    assert.equal(e.doorway, undefined, `${id}: no walk-in doorway on the islands`);
    assert.ok(!e.clips?.includes("DoorOpen"), id);
    for (const k of ["footprint", "door", "emblem", "region", "category"]) assert.deepEqual(e[k], now[id][k], `${id}.${k}: same spot and door as the new one`);
  }
  // world.js: the classic table on the islands' layout (the Playground, and Sendy Universe until the switch), the manifest's on the spiral
  const src = readFileSync(path.join(GAME, "public/js/meta/world.js"), "utf8");
  assert.match(src, /LAND \|\| WORLD\.layout === "spiral" \? null : loadClassicLandmarks\(\)/);
  assert.doesNotMatch(src, /getManifest\(\)\.landmarks\?\.\[|man\.landmarks\[/, "every landmark read goes through LANDMARKS");
});

test("the Crystal Palace's wild side and kept spots: Glitchlings by island, the kept trees, hints in its own words", async () => {
  const { islandOf, ISLANDS } = await import("../../public/js/meta/worlds.js");
  const KEPT = Function(`return ${/export const KEPT = (\[.*\]);/.exec(readFileSync(path.join(GAME, "public/js/meta/trees.js"), "utf8"))[1]}`)(); // (trees.js needs three.js: its table read from the source)
  const tw = read("public/meta/universe-twins.json");
  // every district's Glitchlings are an island's, and every island's live in a district (grass and encounters)
  for (const d of DISTRICTS) assert.ok(ISLANDS.includes(islandOf(d.id)), `${d.id}: its island`);
  const homes = new Set(read("public/meta/world-items.json").glitchlings.flatMap((g) => g.regions));
  for (const i of homes) assert.ok(DISTRICTS.some((d) => islandOf(d.id) === i), `${i}'s Glitchlings live in a district`);
  assert.match(readFileSync(path.join(GAME, "meta/routes.mjs"), "utf8"), /const region = islandOf\(\(await body\(\)\)\.region\)/, "the encounter route takes a district");
  // a kept tree (a map find's) stands on its find's twin, in that district
  for (const k of KEPT.filter((k) => k.find)) {
    const t = tw.trees[k.find];
    assert.ok(t && k.u, `${k.find}: a twin`);
    assert.deepEqual([k.u.x, k.u.z, k.u.region], [t.x, t.z, t.region], `${k.find}: trees.js KEPT u matches universe-twins.json`);
    assert.equal(L.regionAt(t.x, t.z), t.region);
  }
  // and no tree with a spot of its own on a road
  for (const [id, t] of Object.entries(tw.trees))
    for (const g of Object.values(L.roads).flat()) {
      const dx = g[2] - g[0], dz = g[3] - g[1], k = Math.max(0, Math.min(1, ((t.x - g[0]) * dx + (t.z - g[1]) * dz) / (dx * dx + dz * dz || 1)));
      assert.ok(Math.hypot(t.x - g[0] - dx * k, t.z - g[1] - dz * k) > 3.5, `the ${id} tree stands on a road`);
    }
  assert.ok(tw.trees.xmas && L.regionAt(tw.trees.xmas.x, tw.trees.xmas.z) === tw.trees.xmas.region, "Send Town's big tree has a twin");
  // every present on the islands (a bridge's too) has a spot here, and a hint naming an island has its own words
  const isle = /Send Town|Send Valley|Sendling Isle|Forge Peak|[Tt]he Kingdom|[Tt]he Frontier/;
  for (const s of read("meta/presents.json").spots) {
    if (rOf(s.x, s.z) < 240) assert.ok(tw.presents[s.day], `present ${s.day}: a twin`);
    if (tw.presents[s.day] && isle.test(`${s.where} ${s.hint}`)) {
      const w = tw.words[`present:${s.day}`];
      assert.ok(w && !isle.test(`${w.where} ${w.hint}`), `present ${s.day}: its words name no island`);
    }
  }
});

test("universe: Sendy stands right beside where people arrive on the Ascension Deck: in view, out of the way, clear of the portals and the rail", () => {
  const { spawn, host } = L.launchpad, deck = L.palace.deck, off = Math.hypot(host.x - spawn.x, host.z - spawn.z);
  assert.ok(off > 1.8 && off < 3.3, `${off.toFixed(1)} m away (near enough to talk to at once)`);
  assert.equal(host.y, deck.y, "on the Deck");
  assert.ok(Math.hypot(host.x - deck.x, host.z - deck.z) < deck.r - 1.5, "inside the rail");
  // not on the line you look along as you arrive, and turned to you
  const side = Math.abs((host.x - spawn.x) * Math.cos(spawn.ry) - (host.z - spawn.z) * Math.sin(spawn.ry));
  assert.ok(side > 1.8, `${side.toFixed(1)} m to the side`);
  assert.ok(Math.cos(host.ry - Math.atan2(spawn.x - host.x, spawn.z - host.z)) > 0.99, "facing you");
  for (const p of L.portals.filter((q) => q.deck)) assert.ok(Math.hypot(p.x - host.x, p.z - host.z) > 6, `${p.label}'s portal`);
  const code = readFileSync(path.join(GAME, "public/js/meta/social/npcs.js"), "utf8");
  assert.match(code, /n\.home\.near === "launchpad" && L\.launchpad\.host/);
  assert.match(code, /n\.stays/);
});

test("universe: every island NPC has a post in its home's district, beside its home (never the fallback by the door)", async () => {
  const { npcPosts } = await import("../../public/js/meta/fun/quirk-place.js");
  const npcs = JSON.parse(readFileSync(path.join(GAME, "meta/npcs.json"), "utf8")).npcs.filter((n) => n.home && !n.home.sea);
  const posts = npcPosts(L, npcs);
  assert.ok(npcs.length > 5);
  for (const n of npcs) {
    const post = posts.find((q) => q.id === n.id), home = n.home.near === "launchpad" ? null : L.places.get(n.home.near);
    const want = home?.region ?? L.launchpad.region;
    assert.ok(post, `${n.id}: no post`);
    assert.equal(L.islandAt(post.x, post.z), want, `${n.id}: its post (${post.x.toFixed(1)}, ${post.z.toFixed(1)}) isn't in ${want}`);
    if (!home) continue;
    const f = { x: home.x + Math.sin(home.ry) * (home.fit + 2.6), z: home.z + Math.cos(home.ry) * (home.fit + 2.6) };
    const fb = { x: f.x + Math.cos(home.ry) * 3.5, z: f.z - Math.sin(home.ry) * 3.5 };
    assert.ok(Math.hypot(post.x - fb.x, post.z - fb.z) > 0.5, `${n.id}: the fallback post by the door (no clear spot found in ${want})`);
  }
});

test("universe: the deep floor's spots on Sendy Universe's own floor (its bigger islands lift it): every chest opens at its twin, the galleon's find is there", async () => {
  const { createSunken } = await import("../sunken.mjs");
  const doc = JSON.parse(readFileSync(path.join(GAME, "meta/sunken.json"), "utf8"));
  const T = JSON.parse(readFileSync(path.join(GAME, "public/meta/universe-twins.json"), "utf8"));
  const sent = [];
  const chain = {
    has: () => true,
    deployed: async () => true,
    view: async (fn) => (fn === "sunkenInfo" ? { chests: BigInt(doc.spots.length), pool: [1n], opened: 0n, finders: 0n } : { mask: 0n, got: doc.spots.map(() => 0n) }),
    send: async (fn, a) => (sent.push(a), "0x"),
  };
  let at = null;
  const S = createSunken({ chain, where: () => at, doc, pieces: new Map([[1, { name: "p", tier: 0 }]]), twins: T.sunken, random: () => 0 });
  assert.ok(Object.keys(T.sunken).length >= 15, "the chests whose floor is another depth there");
  const listed = S.spots(await S.info());
  for (const [i, u] of Object.entries(T.sunken)) {
    const s = doc.spots[i];
    assert.deepEqual(listed[i].u, u, `chest ${i}: its twin served`);
    // (on the sea floor, never up on the land: chest 7 lies 17 m off the Flower of Life's shore since its great circle
    // filled with land, 2026-12-09, on the shelf 21 m down)
    assert.ok(u[1] < -15 && u[1] > -140 && u[0] === s.x && u[2] === s.z, `chest ${i}: on the sea floor, straight above or below its spot`);
    assert.match(T.words[`sunken:${i}`].hint, /\d+ m down/);
    if (Math.abs(u[1] - s.y) > doc.reachY) {
      at = { region: "x", p: [s.x, u[1] + 1, s.z] };
      const r = await S.open(Number(i) + 1000, Number(i)); // (at its twin: opens; a fresh Send ID each)
      assert.equal(r.chest, Number(i));
    }
  }
  // (halfway between its spot's floor and its twin's: the Universe's floor moves as its land grows)
  at = { region: "x", p: [doc.spots[0].x, (doc.spots[0].y + T.sunken[0][1]) / 2, doc.spots[0].z] };
  await assert.rejects(S.open(1, 0), /swim right down/, "between the two floors: neither");
  assert.ok(T.finds.wrecks && T.finds.wrecks[1] > -100, "the galleon's find on Sendy Universe's floor");
});

test("Sendy Universe: the page and the server's item spots build each world's layout with one function (world-layout.js), from the same file", () => {
  const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
  for (const rel of ["public/js/meta/world.js", "meta/itemspots-worker.mjs"]) {
    const s = src(rel);
    assert.match(s, /import \{ (worldLayout|layoutSteps) \} from "[./]*(public\/js\/meta\/)?world-layout\.js";/, `${rel}: through world-layout.js`);
    assert.doesNotMatch(s, /\bbuild(Spiral|Layout)\(/, `${rel}: no builder of its own`);
  }
  assert.match(src("meta/itemspots-worker.mjs"), /worldLayout\(WORLDS\.universe\.layout, read\(`public\$\{WORLDS\.universe\.json\}`\)/);
});
