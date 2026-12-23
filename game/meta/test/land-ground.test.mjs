// The Sendlands' streamed ground as the physics sees it (js/meta/land/ground-core.js): feet stand on the triangles
// the mesh draws, a finer piece's edge lies exactly on a coarser one's line (no cracks), skirts face out, the pieces
// kept round you come nearest first and stay within the memory bound, and the colliders' hook: the heightfield under
// everything, decks over it, blocked ground a wall to a walker and air to a flyer, the camera kept out of the hills.
import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../../public/realm/citadel/geo.js";
import { heightAt, waterLevelAt } from "../../public/realm/citadel/terrain.js";
import { landArea } from "../../public/realm/citadel/land.js";
import { LEVELS, coreAt, createLandGround, edgeHeights, edgeVertex, gridIndex, gridJob, heightIn, hookColliders, pieceBytes, ringOf, vertsOf } from "../../public/js/meta/land/ground-core.js";
import { createColliders } from "../../public/js/meta/collide.js";
import { moveOldSpot } from "../../public/js/meta/land/sendlands-spot.js";

const A = landArea();
const run = (job) => { let r = job.next(); while (!r.done) r = job.next(); return r.value; };
const grid = (L, i, j) => run(gridJob(i * L.size, j * L.size, L.step, vertsOf(L), heightAt, 1e9, () => 0));

test("feet stand on the very triangles a piece draws", () => {
  const L = LEVELS.near, n = vertsOf(L), i = Math.floor(5300 / 128), j = Math.floor(3300 / 128), g = grid(L, i, j), x0 = i * 128, z0 = j * 128;
  for (let v = 0; v < n; v += 7) for (let u = 0; u < n; u += 5) assert.equal(heightIn(g, n, L.step, x0, z0, x0 + u * L.step, z0 + v * L.step), coreAt(g, n, u, v), `vertex ${u},${v}`);
  // inside a quad: on the plane of one of its two triangles (the diagonal from (i, j) to (i+1, j+1))
  for (let k = 0; k < 200; k++) {
    const u = (k * 13) % (n - 1), v = (k * 7) % (n - 1), fu = ((k * 0.37) % 1), fv = ((k * 0.61) % 1), x = x0 + (u + fu) * L.step, z = z0 + (v + fv) * L.step;
    const a = coreAt(g, n, u, v), b = coreAt(g, n, u + 1, v), c = coreAt(g, n, u, v + 1), d = coreAt(g, n, u + 1, v + 1);
    const want = fv > fu ? a + (d - c) * fu + (c - a) * fv : a + (b - a) * fu + (d - b) * fv;
    assert.ok(Math.abs(heightIn(g, n, L.step, x0, z0, x, z) - want) < 1e-4);
    assert.ok(Math.abs(want - heightAt(x, z)) < 25, "the drawn ground stays near the land's own");
  }
});

test("a finer piece's edge laid on a coarser line meets it exactly (no cracks)", () => {
  // a near chunk inside a 512 m tile: its north edge, laid on the tile's 8 m line, is the tile's own line there
  const N = LEVELS.near, M = LEVELS.mid, F = LEVELS.far, nn = vertsOf(N), nm = vertsOf(M);
  const ti = 9, tj = 6, ci = ti * 4 + 1, cj = tj * 4 + 2, tile = grid(M, ti, tj), chunk = grid(N, ci, cj), out = new Float32Array(nn);
  edgeHeights(chunk, nn, 0, M.step / N.step, out);
  for (let k = 0; k < nn; k++) {
    const x = ci * 128 + k * N.step, z = cj * 128, want = heightIn(tile, nm, M.step, ti * 512, tj * 512, x, z);
    assert.ok(Math.abs(out[k] - want) < 1e-3, `near→mid at ${k}: ${out[k]} vs ${want}`);
  }
  // and a tile's west edge laid on the far land's 32 m line
  const farLine = (z) => { const z0 = Math.floor(z / F.step) * F.step, t = (z - z0) / F.step; return heightAt(ti * 512, z0) * (1 - t) + heightAt(ti * 512, z0 + F.step) * t; };
  const out2 = new Float32Array(nm);
  edgeHeights(tile, nm, 3, F.step / M.step, out2);
  for (let k = 0; k < nm; k++) assert.ok(Math.abs(out2[k] - farLine(tj * 512 + k * M.step)) < 1e-2, `mid→far at ${k}`);
  // a side laid on its own line (ratio 1) is its own heights
  edgeHeights(chunk, nn, 1, 1, out);
  for (let k = 0; k < nn; k++) { const v = edgeVertex(nn, 1, k); assert.equal(out[k], coreAt(chunk, nn, v % nn, Math.floor(v / nn))); }
});

test("a piece's triangles face up and its skirts face out", () => {
  const n = 5, idx = gridIndex(n), S = n * n, pos = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.push([i, 0, j]);
  for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) { const v = edgeVertex(n, side, k); pos.push([pos[v][0], -1, pos[v][2]]); }
  const mid = [(n - 1) / 2, 0, (n - 1) / 2];
  let top = 0, skirt = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [pos[idx[t]], pos[idx[t + 1]], pos[idx[t + 2]]], u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
    const nrm = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (idx[t] < S && idx[t + 1] < S && idx[t + 2] < S) { assert.ok(nrm[1] > 0, "the ground faces up"); top++; continue; }
    const cx = (a[0] + b[0] + c[0]) / 3 - mid[0], cz = (a[2] + b[2] + c[2]) / 3 - mid[2];
    assert.ok(nrm[0] * cx + nrm[2] * cz > 0, "a skirt faces out");
    skirt++;
  }
  assert.equal(top, (n - 1) * (n - 1) * 2);
  assert.equal(skirt, 4 * (n - 1) * 2);
});

test("the pieces round you: nearest first, inside the land, and their memory bounded", () => {
  const ring = ringOf(4400, 4400, 128, 2, [69, 69]);
  assert.equal(ring.length, 25);
  for (let k = 1; k < ring.length; k++) assert.ok(ring[k][2] >= ring[k - 1][2], "nearest first");
  assert.equal(ring[0][2], 0, "the chunk you're in first");
  assert.equal(ringOf(10, 10, 128, 2, [69, 69]).length, 9, "none past the land's corner");
  // the most a desktop keeps (its rings and one ring of slack), the far land, and the scenery's pools: under 150 MB
  const near = (2 * 3 + 1) ** 2 * pieceBytes(LEVELS.near, { walk: true }), mid = (2 * 3 + 1) ** 2 * pieceBytes(LEVELS.mid), far = pieceBytes(LEVELS.far);
  const mb = (near + mid + far) / 1048576;
  assert.ok(mb < 60, `the ground: ${mb.toFixed(1)} MB`);
});

test("the land's ground: drawn grids where they're in, the land's own heights elsewhere, water a surface", () => {
  const g = createLandGround({ heightAt, walkAt: A.walkAt, waterLevelAt, size: G.LAND.size });
  const L = g.chunk, x = 5301.3, z = 3317.9, i = Math.floor(x / 128), j = Math.floor(z / 128);
  assert.equal(g.groundAt(x, z), heightAt(x, z), "no chunk yet: the land's own height");
  const gr = grid(L, i, j);
  g.put(i, j, gr, null);
  assert.equal(g.groundAt(x, z), heightIn(gr, g.n, L.step, i * 128, j * 128, x, z), "a chunk in: its triangles");
  assert.ok(g.walkable(x, z));
  g.drop(i, j);
  assert.equal(g.groundAt(x, z), heightAt(x, z));
  // over a lake: the water's surface (nobody sinks), not walkable, and the nearest ground is the shore
  const lake = G.LAKES.find((l) => l.kind === "lake");
  assert.equal(g.surfaceAt(lake.cx, lake.cy), waterLevelAt(lake.cx, lake.cy));
  assert.equal(g.walkable(lake.cx + lake.rx * 0.9, lake.cy), false);
  const shore = g.nearestWalkable(lake.cx + lake.rx * 0.96, lake.cy, 48);
  assert.ok(shore && A.walkAt(...shore) && Math.hypot(shore[0] - (lake.cx + lake.rx * 0.96), shore[1] - lake.cy) < 48, "back to the shore");
});

test("the colliders' hook: heightfield under, decks over, blocked ground a wall to walkers only", () => {
  const g = createLandGround({ heightAt, walkAt: A.walkAt, waterLevelAt, size: G.LAND.size });
  const layout = { terrain: true, islandAt: () => "meadows" };
  const c = hookColliders(createColliders(layout), g);
  // the heightfield: above your feet it's still the ground
  const [hx, hz] = [5305, 3310];
  assert.equal(c.ground(hx, hz, -100, 0.55), g.surfaceAt(hx, hz));
  assert.equal(c.onField(), true);
  // a bridge's deck over the gorge stands over the chasm's floor
  const br = A.crossings.find((b) => b.kind === "gorge"), [ax, az, bx, bz] = br.seg;
  c.deck({ ax, az, bx, bz, width: br.half * 2, arch: br.arch, y: br.y0, dy: br.y1 - br.y0 });
  const mx = (ax + bx) / 2, mz = (az + bz) / 2;
  assert.ok(Math.abs(c.ground(mx, mz, br.y0 + 1, 0.55) - (br.y0 + br.arch)) < 0.05, "on the deck");
  assert.equal(c.onField(), false);
  assert.ok(c.ground(mx, mz, heightAt(mx, mz) + 0.5, 0.55) < br.y0 - 20, "under it: the chasm's floor (or the river)");
  // a walker on a lake's shore is held out of the water; a flyer over it passes
  const lake = G.LAKES.find((l) => l.kind === "lake"), wx = lake.cx + lake.rx + 0.5, wz = lake.cy;
  let [sx] = [wx];
  for (let k = 0; k < 40 && !A.walkAt(sx, wz); k++) sx += 1;
  const cells = new Uint8Array(128 * 128), ci = Math.floor(sx / 128), cj = Math.floor(wz / 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) cells[y * 128 + x] = A.walkAt(ci * 128 + x + 0.5, cj * 128 + y + 0.5) ? 1 : 0;
  g.put(ci, cj, grid(g.chunk, ci, cj), cells);
  const foot = g.groundAt(sx, wz), body = { x: sx, z: wz };
  for (let k = 0; k < 30; k++) { body.x -= 0.3; c.push(body, 0.42, foot, foot + 1.75); }
  assert.ok(g.walkable(body.x, body.z), `the walker stays ashore (${body.x.toFixed(2)})`);
  const flyer = { x: sx, z: wz };
  for (let k = 0; k < 30; k++) { flyer.x -= 0.3; c.push(flyer, 0.42, foot + 12, foot + 13.75); }
  assert.ok(flyer.x < sx - 8, "a flyer goes on out over the water");
  // the camera's ray meets the hills
  const o = { x: hx, y: heightAt(hx, hz) + 2, z: hz }, d = { x: 0, y: -1, z: 0 };
  assert.ok(c.ray(o, d, 10) < 3, "the camera stops at the ground");
});

test("a spot saved in the first land moves once into layout 2", () => {
  const old = { p: [155, 0.6, 165], ry: 1, at: 1 }, moved = moveOldSpot(old);
  const [x, z] = G.fromLayout1(155, 165);
  assert.deepEqual(moved.p, [x, 0.6, z]);
  assert.equal(moved.layout, 2);
  assert.equal(moveOldSpot(moved), moved, "never twice");
  const now = { p: [4400, 14, 4430], at: 2 };
  assert.deepEqual(moveOldSpot(now).p, now.p, "a layout-2 spot stays");
});
