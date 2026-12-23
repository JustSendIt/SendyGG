// Send Royale's island as the streamed ground reads a land (stream-land.js `terrain`, SENDLANDS_TERRAIN's shape):
// its heights from royale/map.js, the sea round it, and its colours: the Universe's lush greens, drier on the high
// ground, sand down to the sea, rock on the steep faces and snow on the peaks, dark roads with a pale edge, each
// place paved its own way (a city's pale stone, a town's warm setts, a landmark's gravel). Pure (node tests import it).
//
//   const T = royaleTerrain(map)   (map: createIsland's)
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
const GRASS = rgb("#7fd24c"), GRASS2 = rgb("#5fb63e"), DRY = rgb("#b8c46a"), SAND = rgb("#eed39a"), WETSAND = rgb("#c8a86a");
const ROCK = rgb("#8a8a7e"), ROCK2 = rgb("#6c6f66"), SNOW = rgb("#f4f2ff"), BED = rgb("#4a6a6a"), ROAD = rgb("#3b3f45"), ROAD_EDGE = rgb("#c9c3b2");
const PAVE = { city: rgb("#d9d6cc"), town: rgb("#c4a988"), landmark: rgb("#a89a84"), poi: rgb("#b49f7c"), hamlet: rgb("#a89a84") };
const mixTo = (out, c, k) => { out[0] += (c[0] - out[0]) * k; out[1] += (c[1] - out[1]) * k; out[2] += (c[2] - out[2]) * k; };
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x, z) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const vn = (x, z, s) => { const ix = Math.floor(x / s), iz = Math.floor(z / s), fx = x / s - ix, fz = z / s - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };

export function royaleTerrain(map) {
  const { places, roads, SEA_Y } = map;
  /** What a piece of ground needs to know: the roads and places near it (the far land at 32 m: none). */
  function pieceContext(x0, z0, size) {
    const pad = 40, x1 = x0 + size, z1 = z0 + size;
    const near = places.filter((p) => p.x + p.r + pad > x0 && p.x - p.r - pad < x1 && p.z + p.r + pad > z0 && p.z - p.r - pad < z1);
    const segs = [];
    for (const R of roads) for (let i = 0; i < R.pts.length - 1; i++) {
      const [ax, az] = R.pts[i], [bx, bz] = R.pts[i + 1];
      if (Math.max(ax, bx) > x0 - 12 && Math.min(ax, bx) < x1 + 12 && Math.max(az, bz) > z0 - 12 && Math.min(az, bz) < z1 + 12) segs.push([ax, az, bx, bz, R.w / 2]);
    }
    return { far: false, places: near, segs };
  }
  const FAR = { far: true, places: [], segs: [] };
  function roadDist(ctx, x, z) {
    let bd = Infinity, hw = 0;
    for (const [ax, az, bx, bz, w] of ctx.segs) {
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (d - w < bd) (bd = d - w), (hw = w);
    }
    return bd;
  }
  function groundColor(x, z, h, slope, bank, wet, ctx, out) {
    const ctxx = ctx?.segs ? ctx : FAR;
    const n1 = vn(x, z, 38), n2 = vn(x + 913, z - 177, 140);
    out[0] = GRASS[0] + (GRASS2[0] - GRASS[0]) * n1; out[1] = GRASS[1] + (GRASS2[1] - GRASS[1]) * n1; out[2] = GRASS[2] + (GRASS2[2] - GRASS[2]) * n1;
    mixTo(out, DRY, smooth(35, 95, h + (n2 - 0.5) * 40) * 0.8); // (drier up high)
    if (wet) return mixTo(out, BED, 0.85), out;
    const beach = smooth(2.6, 1.0, h + (vn(x, z, 23) - 0.5) * 1.2);
    if (beach > 0) mixTo(out, h < 0.6 ? WETSAND : SAND, beach);
    const rock = smooth(0.5, 0.9, slope);
    if (rock > 0) mixTo(out, n1 < 0.5 ? ROCK : ROCK2, rock);
    const snow = smooth(118, 140, h + (vn(x, z, 60) - 0.5) * 30) * (1 - smooth(0.75, 0.95, slope));
    if (snow > 0) mixTo(out, SNOW, snow);
    if (bank > 0) mixTo(out, SAND, Math.min(1, bank) * 0.7);
    for (const p of ctxx.places) {
      const d = Math.hypot(x - p.x, z - p.z) - p.r * (p.kind === "landmark" || p.kind === "hamlet" || p.kind === "poi" ? 0.95 : 0.98);
      if (d < 4) mixTo(out, PAVE[p.kind], smooth(4, -2, d) * (0.85 + (hash(Math.floor(x / 1.5), Math.floor(z / 1.5)) - 0.5) * 0.12));
    }
    if (ctxx.segs.length) {
      const d = roadDist(ctxx, x, z);
      if (d < 1.2) mixTo(out, d > -0.7 ? ROAD_EDGE : ROAD, smooth(1.2, 0, d));
    }
    return out;
  }
  const waterAt = (x, z) => (map.heightAt(x, z) < SEA_Y - 0.15 ? "sea" : null);
  const EMPTY = { pos: new Float32Array(0), shallow: new Float32Array(0), deep: new Float32Array(0), shore: new Float32Array(0), flow: new Float32Array(0), index: new Uint32Array(0) };
  return {
    id: `royale${map.seed}`,
    size: map.size,
    center: map.center,
    rimR: map.minCoast,
    town: null,
    heightAt: map.heightAt,
    waterLevelAt: (x, z) => (map.heightAt(x, z) < SEA_Y ? SEA_Y : null),
    waterAt,
    seaAt: map.seaAt,
    dist: (x, z) => Math.hypot(x - map.center[0], z - map.center[1]),
    SEA_Y,
    VOID_Y: -200, // (stream-land.js keeps the far land 60 m over this: well under the sea, not level with it)
    groundColor,
    pieceContext,
    waterShapes: () => ({ water: EMPTY, bog: EMPTY, lava: EMPTY }),
    nearWater: () => SEA_Y,
    /** A near chunk's walk grid (ground-core.js put): 1 where a body may stand, 0 in the sea. */
    *chunkJob(i, j, cell = 128) {
      const x0 = i * cell, z0 = j * cell, props = map.scatter(x0, z0, cell);
      // all of it well inland (the coast's least radius, less a margin): no grid at all, every cell ground
      const far = Math.max(...[[x0, z0], [x0 + cell, z0], [x0, z0 + cell], [x0 + cell, z0 + cell]].map(([x, z]) => Math.hypot(x - map.center[0], z - map.center[1])));
      if (far < map.minCoast - 60) return { walk: null, props };
      const walk = new Uint8Array(cell * cell);
      let wet = 0;
      for (let zz = 0; zz < cell; zz++) {
        for (let xx = 0; xx < cell; xx++) { const ok = map.heightAt(x0 + xx + 0.5, z0 + zz + 0.5) > SEA_Y - 1.2; walk[zz * cell + xx] = ok ? 1 : 0; if (!ok) wet++; }
        if ((zz & 15) === 15) yield;
      }
      return { walk: wet ? walk : null, props };
    },
  };
}
