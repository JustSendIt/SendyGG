// The Sendlands' land (realm/citadel/land.js, layout 2: 8.8 km, chunked): a chunk's facts never block a road, a site
// or an anchor, a hero can stand within reach of every site, the crossings span real water (or the gorge's chasm) at
// the right heights, every site's ground joins a Citadel gate (ring 1 without the bridges), a chunk's facts are the
// same every time, and what a chunk holds stays small.
import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../../public/realm/citadel/geo.js";
import { heightAt, waterLevelAt } from "../../public/realm/citadel/terrain.js";
import { CHUNK, CHUNKS, chunkFacts, cellWalk, crossingAt, deckY, landArea, walkAt } from "../../public/realm/citadel/land.js";

const A = landArea();
const [W, H] = A.size;
const facts = new Map(); // chunk index → facts (each chunk worked out once for every test)
const factsAt = (x, y) => {
  const i = Math.floor(x / CHUNK), j = Math.floor(y / CHUNK), k = j * CHUNKS[0] + i;
  if (!facts.has(k)) facts.set(k, chunkFacts(i, j));
  return facts.get(k);
};
/** Is the metre under (x, y) walkable in its chunk's facts? */
const walkCell = (x, y) => {
  const F = factsAt(x, y);
  return F.walk ? Boolean(cellWalk(F.walk[Math.floor(y - F.z0) * CHUNK + Math.floor(x - F.x0)])) : true;
};
/** The props (with a blocking radius) whose foot covers (x, y), widened by `pad`. */
const blockingProps = (x, y, pad = 0) => {
  const out = [];
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const cx = x + di * 20, cy = y + dj * 20;
    if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
    for (const p of factsAt(cx, cy).props) if (p.b && Math.hypot(p.x - x, p.z - y) < p.b + pad && !out.includes(p)) out.push(p);
  }
  return out;
};
// the town's solids (rects turned, discs: land.js's plan, the colliders art.js makes of them)
const solids = A.plan.solids;
const inSolid = (x, y, pad = 0.42) => solids.some((o) => {
  if (o.disc) return Math.hypot(x - o.disc[0], y - o.disc[1]) < o.disc[2] + pad;
  const [cx, cy, w, d, ry] = o.rect, c = Math.cos(ry), s = Math.sin(ry), dx = x - cx, dy = y - cy, lx = dx * c - dy * s, lz = dx * s + dy * c;
  return (o.y0 ?? -2) < 1.8 && Math.abs(lx) < w / 2 + pad && Math.abs(lz) < d / 2 + pad;
});
// the server's reach for each kind of site (game/meta/citadel.mjs LIM)
const REACH = { nodes: 3, beacons: 4, shrines: 3, waystones: 3, camps: 4, posts: 4, merchants: 4, bridges: 3, plots: 3, villages: 8 };
const sites = Object.entries(A.sites).flatMap(([kind, list]) => list.map((s) => ({ kind, ...s, x: s.w ? s.x + s.w / 2 : s.x, y: s.h ? s.y + s.h / 2 : s.y })));

test("the land is 8.8 km, in chunks, with no whole-land grid", () => {
  assert.deepEqual(A.size, [8800, 8800]);
  assert.ok(CHUNKS[0] * CHUNK >= W && CHUNKS[1] * CHUNK >= H);
  assert.equal(A.walk, undefined, "no whole-land walk grid");
  assert.equal(A.tiles, undefined, "no whole-land tile facts");
  assert.ok(walkAt(A.start.x, A.start.y), "the start is walkable");
  assert.ok(walkAt(A.wake.x, A.wake.y), "the Shrine of Return's waking spot is walkable");
});

test("a chunk's facts are the same every time, and its walk grid agrees with geo", () => {
  const spots = [[G.LAND.center[0] + 140, G.LAND.center[1]], G.SITES.bridges.find((b) => b.id === "gorge-1").span.slice(0, 2), [G.LAKES[0].cx, G.LAKES[0].cy + G.LAKES[0].ry], A.crossings.find((c) => c.kind === "causeway").seg.slice(2)];
  for (const [x, y] of spots) {
    const i = Math.floor(x / CHUNK), j = Math.floor(y / CHUNK), a = chunkFacts(i, j), b = chunkFacts(i, j);
    assert.equal(JSON.stringify(a.props), JSON.stringify(b.props), `chunk ${i},${j}: the same props`);
    assert.equal(a.walk && Buffer.from(a.walk).toString("base64"), b.walk && Buffer.from(b.walk).toString("base64"), `chunk ${i},${j}: the same walk grid`);
    assert.ok(a.walk, `chunk ${i},${j} has blocked or wet ground`);
    for (let k = 0; k < 600; k++) {
      const cx = (k * 37) % CHUNK, cy = (k * 91) % CHUNK, px = a.x0 + cx + 0.5, py = a.z0 + cy + 0.5;
      assert.equal(Boolean(cellWalk(a.walk[cy * CHUNK + cx])), walkAt(px, py), `chunk ${i},${j} cell ${cx},${cy}`);
    }
    // and every cell geo blocks or leaves wet (off a crossing) is blocked
    for (let k = 0; k < 600; k++) {
      const cx = (k * 53) % CHUNK, cy = (k * 29) % CHUNK, px = a.x0 + cx + 0.5, py = a.z0 + cy + 0.5;
      if (G.blockedAt(px, py) || (G.waterAt(px, py) && !crossingAt(px, py))) assert.equal(cellWalk(a.walk[cy * CHUNK + cx]), 0, `chunk ${i},${j} cell ${cx},${cy} is open`);
    }
  }
});

test("no blocked metre and no prop on a road (or a path)", () => {
  let n = 0;
  for (const R of G.ROADS.filter((r) => r.pts)) for (let s = 0; s < R.pts.length - 1; s++) {
    const [ax, ay] = R.pts[s], [bx, by] = R.pts[s + 1], len = Math.hypot(bx - ax, by - ay);
    for (let d = 0; d <= len; d += R.path ? 7 : 3) { // (the paths are long: every 7 m of them)
      const x = ax + ((bx - ax) * d) / len, y = ay + ((by - ay) * d) / len;
      if (G.isSafe(x, y) || G.blockedAt(x, y)) continue; // (inside the town: the gates are geo's own)
      const w = G.waterAt(x, y);
      if (w === "sea") continue; // (the south road runs on into the sea)
      if (w) { assert.ok(crossingAt(x, y), `${R.id}: ${w} at ${x.toFixed(0)},${y.toFixed(0)} has a bridge`); continue; }
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => G.waterAt(x + dx, y + dy) === "sea")) continue; // (the shore: a metre's cell may be the sea's)
      assert.ok(walkCell(x, y), `${R.id}: ${x.toFixed(0)},${y.toFixed(0)} is blocked`);
      assert.equal(blockingProps(x, y).length, 0, `${R.id}: a prop stands on the road at ${x.toFixed(0)},${y.toFixed(0)}`);
      n++;
    }
  }
  for (const R of G.ROADS.filter((r) => !r.pts)) for (let a = 0; a < 360; a += 0.6) {
    const [x, y] = G.polar(a, R.ring);
    if (!G.roadAt(x, y) || G.waterAt(x, y) || G.blockedAt(x, y)) continue;
    assert.ok(walkCell(x, y), `${R.id}: ${x.toFixed(0)},${y.toFixed(0)} is blocked`);
    assert.equal(blockingProps(x, y).length, 0, `${R.id}: a prop stands on the road at ${x.toFixed(0)},${y.toFixed(0)}`);
    n++;
  }
  assert.ok(n > 2000, `roads checked (${n})`);
});

test("every anchor stands open, clear of the town's buildings", () => {
  for (const [id, a] of Object.entries(G.ANCHORS)) {
    assert.ok(walkAt(...a.at), `anchor ${id} is walkable`);
    let ok = false;
    for (let r = 0; r <= a.r + 1.5 && !ok; r += 0.5) for (let k = 0; k < 16 && !ok; k++) { const x = a.at[0] + Math.cos(k * 0.39) * r, y = a.at[1] + Math.sin(k * 0.39) * r; ok = walkAt(x, y) && !inSolid(x, y); }
    assert.ok(ok, `anchor ${id}: somewhere to stand within its reach`);
  }
  assert.ok(!inSolid(A.start.x, A.start.y), "the start is clear");
  assert.ok(!inSolid(A.portal.x, A.portal.y + 4.5), "the way out of the portal is clear");
});

test("no prop on a site, and a hero can stand within reach of every site", () => {
  for (const [n, s] of sites.entries()) {
    if (s.kind === "nodes" && n % 4) continue; // (every fourth node: they're laid out alike)
    const near = blockingProps(s.x, s.y, 1.2);
    assert.equal(near.length, 0, `${s.id} (${s.kind}): ${near.map((p) => p.k).join(", ")} on it`);
    const reach = REACH[s.kind] ?? 3;
    let ok = false;
    for (let r = 0; r <= reach && !ok; r += 0.5) for (let k = 0; k < 24 && !ok; k++) {
      const x = s.x + Math.cos(k * 0.2618) * r, y = s.y + Math.sin(k * 0.2618) * r;
      ok = walkCell(x, y) && (!G.waterAt(x, y) || crossingAt(x, y)) && !blockingProps(x, y, 0.42).length && !(s.kind === "beacons" && Math.hypot(x - s.x, y - s.y) < 1.7);
    }
    assert.ok(ok, `${s.id} (${s.kind}) at ${s.x},${s.y}: nowhere to stand within ${reach} m`);
  }
  assert.ok(walkAt(...G.ASCENDANT.at), "the Ascendant Gate");
});

test("the crossings span water or the chasm, their decks over it, their ends on ground", () => {
  const kinds = new Set();
  for (const c of A.crossings) {
    kinds.add(c.kind);
    const [ax, ay, bx, by] = c.seg;
    let over = 0;
    for (const t of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, w = waterLevelAt(x, y), deck = deckY(c, x, y);
      if (w != null || G.blockedAt(x, y) === "chasm") over++;
      if (w != null) assert.ok(deck > w + 0.3, `${c.id}: its deck (${deck.toFixed(1)}) stands over the water (${w.toFixed(1)})`);
      assert.ok(deck >= heightAt(x, y) - 0.6, `${c.id}: its deck (${deck.toFixed(1)}) is not under the ground (${heightAt(x, y).toFixed(1)}) at ${t}`);
      assert.ok(walkAt(x, y), `${c.id}: walkable across at ${t}`);
    }
    assert.ok(over, `${c.id}: it spans water or the chasm`);
    for (const [x, y] of [[ax, ay], [bx, by]]) assert.ok(walkAt(x, y), `${c.id}: its end ${x},${y} is on ground`);
  }
  for (const k of ["gorge", "bridge", "ford", "road", "pier", "causeway"]) assert.ok(kinds.has(k), `a ${k}`);
});

/** Walkable 8 m cells joined (4-way) from the gates; a crossing's cells are walkable (its deck), unless left out. */
function reach({ without = () => false } = {}) {
  const S = 8, N = Math.ceil(W / S), ok = new Uint8Array(N * N), seen = new Uint8Array(N * N), q = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) ok[j * N + i] = walkAt(i * S + S / 2, j * S + S / 2) ? 1 : 0;
  for (const c of A.crossings) {
    const [ax, ay, bx, by] = c.seg, L = Math.hypot(bx - ax, by - ay), open = without(c) ? 0 : 1;
    for (let d = 0; d <= L; d += 2) for (const [ox, oy] of [[0, 0], [4, 0], [0, 4], [-4, 0], [0, -4]]) { // (a band: joined edge to edge however it runs)
      const x = ax + ((bx - ax) * d) / L + ox, y = ay + ((by - ay) * d) / L + oy;
      if (open || walkAt(x, y) === false) ok[Math.floor(y / S) * N + Math.floor(x / S)] = open;
    }
  }
  for (const g of G.GATES) { const [x, y] = G.polar(g.dir, G.LAND.wallR + 12), k = Math.floor(y / S) * N + Math.floor(x / S); if (ok[k]) (seen[k] = 1), q.push(k); }
  for (let n = 0; n < q.length; n++) {
    const k = q[n], i = k % N;
    for (const m of [k - 1, k + 1, k - N, k + N]) if (m >= 0 && m < N * N && ok[m] && !seen[m] && Math.abs((m % N) - i) <= 1) (seen[m] = 1), q.push(m);
  }
  const near = (x, y, r = 12) => { for (let dy = -r; dy <= r; dy += S) for (let dx = -r; dx <= r; dx += S) { const k = Math.floor((y + dy) / S) * N + Math.floor((x + dx) / S); if (k >= 0 && k < N * N && seen[k]) return true; } return false; };
  return { near };
}

test("every site's ground joins a Citadel gate; ring 1 without the bridges", () => {
  const all = reach();
  const lost = sites.filter((s) => s.region !== "citadel" && !all.near(s.x, s.y));
  assert.equal(lost.length, 0, `cut off from the gates: ${lost.slice(0, 8).map((s) => s.id).join(", ")}`);
  // ring 1 with every bridge and the ford taken away: still joined to the gates
  const ring1 = reach({ without: (c) => c.kind === "gorge" || c.kind === "bridge" || c.kind === "ford" });
  const lost1 = sites.filter((s) => G.REGION[s.region]?.ring === 1 && !ring1.near(s.x, s.y));
  assert.equal(lost1.length, 0, `ring 1 cut off without the bridges: ${lost1.slice(0, 8).map((s) => s.id).join(", ")}`);
});

test("what a chunk holds stays small, and props stay in their chunk, outside the walls", () => {
  let most = 0, bytes = 0;
  for (const F of facts.values()) {
    most = Math.max(most, F.props.length);
    bytes = Math.max(bytes, (F.walk?.byteLength ?? 0) + F.props.length * 64);
    for (const p of F.props) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${p.k} has a place`);
      assert.ok(p.x >= F.x0 && p.z >= F.z0 && p.x < F.x0 + CHUNK && p.z < F.z0 + CHUNK, `${p.k} is in its own chunk`);
      assert.ok(G.insideWall(p.x, p.z) < -2, `${p.k} at ${p.x},${p.z} stands inside the walls`);
    }
  }
  assert.ok(facts.size > 200, `chunks looked at (${facts.size})`);
  assert.ok(most < 3000, `props in the busiest chunk (${most})`);
  assert.ok(bytes < 256 * 1024, `the biggest chunk's facts (${bytes} bytes)`);
});

test("the villages stand on their own flattened ground, clear of roads, paths and water: hamlets round a square", () => {
  assert.equal(A.villages.length, G.SITES.villages.length);
  for (const v of A.villages) {
    assert.ok(v.houses.length >= 6, `${v.id}: ${v.houses.length} houses`);
    assert.equal(v.houses.filter((h) => h.kind === "hall" && h.model).length, 1, `${v.id} has a hall, one of the Universe's places`);
    assert.ok(v.houses.some((h) => h.kind === "place" && h.model), `${v.id} builds with another of the Universe's places`);
    assert.ok(v.way && v.square.r > 8 && v.walks.length >= v.houses.length - 1 && v.lamps.length >= 3 && v.fences.length >= 1, `${v.id}: a square, its waystone, walks, lamps, fences`);
    for (const h of v.houses) {
      assert.ok(walkAt(h.x, h.y) && G.roadGap(h.x, h.y) > h.rad, `${v.id}: a house on open ground, off the paths`);
      assert.ok(Math.hypot(h.x - v.x, h.y - v.y) + h.rad < G.VILLAGE_R, `${v.id}: a house inside the village`);
      assert.ok(Math.hypot(h.x - v.way.x, h.y - v.way.y) > h.rad + 2, `${v.id}: a house clear of the waystone`);
      assert.ok(Math.hypot(h.door[0] - v.x, h.door[1] - v.y) < Math.hypot(h.x - v.x, h.y - v.y), `${v.id}: a door facing the square`);
    }
    for (const f of v.folk) assert.ok(f.stops.length >= 3 && f.stops.every(([x, y]) => walkAt(x, y)), `${v.id}: a villager's round on open ground`);
    // a later village (geo.js laterSites: kept out of reach of the banks, beaches and rims) is level: its square and its
    // houses stand on one flat (the first twenty were laid out before, some by water's edge)
    if (G.SITES.villages.findIndex((s) => s.id === v.id) < 20) continue;
    const h0 = heightAt(v.x, v.y);
    for (const h of v.houses) assert.ok(Math.abs(heightAt(h.x, h.y) - h0) < 0.05, `${v.id}: level under its houses`);
  }
});
