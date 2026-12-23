// The Sendlands' ground as the Universe's physics sees it, and the streaming's bookkeeping: pure maths (no three.js, no
// DOM), so node tests run it. stream-land.js draws what this keeps; sendlands.js hooks it into the colliders at mount.
//
// Three levels of ground (LEVELS): the whole land at 32 m a step (always there: the horizon is the real land), 512 m
// tiles at 8 m round you, and 128 m chunks at 2 m nearest you. A finer piece covers a coarser one (the coarser one's
// fragments are left out under it: a mask, one texel per chunk), and where two meet, the finer one's edge is laid
// exactly on the coarser one's line (stitched), so there are no cracks; skirts hide what a moment's mismatch leaves.
// Every level's grid is aligned to the coarser one's (2 | 8 | 32 | 128 | 512), so a line along a chunk's edge is a line
// of the coarser mesh too.
//
//   const g = createLandGround({ heightAt, walkAt, waterLevelAt, size, chunk })
//   g.groundAt(x, z)      the ground as drawn: the nearest chunk's grid (the same triangles as its mesh), else heightAt
//   g.walkable(x, z)      can a hero stand there (the chunk's walk grid, else the land's own walkAt)
//   g.put(i, j, grid, walk), g.drop(i, j)    a near chunk's heights (Float32Array (n+2)², a 1-sample border) and walk grid
//   hookColliders(colliders, g, o)          the land's ground and blocked ground in the Universe's colliders
//   g.room = { inside(x, z) } | null        in a room (rooms-3d.js): its own colliders are the world, the land's aren't
import { pin as clamp } from "../../helpers.js";

/** The levels: a piece's size (m) and its grid's step (m). */
export const LEVELS = {
  near: { level: 2, size: 128, step: 2 },
  mid: { level: 1, size: 512, step: 8 },
  far: { level: 0, size: 8800, step: 32 },
};
/** Vertices along a piece's side. */
export const vertsOf = (L) => Math.round(L.size / L.step) + 1;

/**
 * Samples heights over a piece's grid and one sample past each edge (for its normals): Float32Array((n + 2)²), row by
 * row from (x0 - step, z0 - step). A generator: it yields every `sliceMs` of work, and returns the grid.
 */
export function* gridJob(x0, z0, step, n, heightAt, sliceMs = 2, clock = () => performance.now()) {
  const m = n + 2, out = new Float32Array(m * m);
  let t0 = clock();
  for (let j = 0; j < m; j++) {
    const z = z0 + (j - 1) * step;
    for (let i = 0; i < m; i++) out[j * m + i] = heightAt(x0 + (i - 1) * step, z);
    if (clock() - t0 > sliceMs) { yield j; t0 = clock(); }
  }
  return out;
}
/** A bordered grid's core height at vertex (i, j). */
export const coreAt = (grid, n, i, j) => grid[(j + 1) * (n + 2) + i + 1];

/**
 * The height inside a grid at (x, z), by the same two triangles per quad its mesh draws (the diagonal from (i, j) to
 * (i+1, j+1)), so feet stand exactly on what's drawn. `grid` is bordered; (x0, z0) its first core vertex.
 */
export function heightIn(grid, n, step, x0, z0, x, z) {
  const fx = clamp((x - x0) / step, 0, n - 1.000001), fz = clamp((z - z0) / step, 0, n - 1.000001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, m = n + 2, k = (j + 1) * m + i + 1;
  const a = grid[k], b = grid[k + 1], c = grid[k + m], d = grid[k + m + 1];
  return v > u ? a + (d - c) * u + (c - a) * v : a + (b - a) * u + (d - b) * v;
}
/** The triangles of an n × n grid (the diagonal from (i, j) to (i+1, j+1)) and its skirt (4 × n vertices after the core). */
export function gridIndex(n) {
  const tris = (n - 1) * (n - 1) * 2 + 4 * (n - 1) * 2, idx = new (n * n + 4 * n > 65535 ? Uint32Array : Uint16Array)(tris * 3);
  let o = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx[o++] = a; idx[o++] = c; idx[o++] = d;
    idx[o++] = a; idx[o++] = d; idx[o++] = b;
  }
  // the skirt: each side's edge vertices and a copy of them hung below (wound to face out)
  const S = n * n;
  for (let side = 0; side < 4; side++) for (let k = 0; k < n - 1; k++) {
    const e0 = edgeVertex(n, side, k), e1 = edgeVertex(n, side, k + 1), s0 = S + side * n + k, s1 = s0 + 1;
    if (side === 2 || side === 3) { idx[o++] = e0; idx[o++] = s0; idx[o++] = e1; idx[o++] = e1; idx[o++] = s0; idx[o++] = s1; }
    else { idx[o++] = e0; idx[o++] = e1; idx[o++] = s0; idx[o++] = e1; idx[o++] = s1; idx[o++] = s0; }
  }
  return idx;
}
/** The k-th vertex along a side (0 north: z0, 1 east: x1, 2 south: z1, 3 west: x0), west→east or north→south. */
export function edgeVertex(n, side, k) {
  return side === 0 ? k : side === 1 ? k * n + n - 1 : side === 2 ? (n - 1) * n + k : k * n;
}
/**
 * The height of each vertex along a side as drawn: its own (ratio 1), or laid on the coarser line every `ratio`
 * vertices (a neighbour drawn coarser). Writes n heights into `out`.
 */
export function edgeHeights(grid, n, side, ratio, out) {
  for (let k = 0; k < n; k++) {
    if (ratio <= 1 || k % ratio === 0) { const v = edgeVertex(n, side, k); out[k] = coreAt(grid, n, v % n, Math.floor(v / n)); continue; }
    const k0 = k - (k % ratio), k1 = Math.min(n - 1, k0 + ratio), t = (k - k0) / (k1 - k0);
    const v0 = edgeVertex(n, side, k0), v1 = edgeVertex(n, side, k1);
    out[k] = coreAt(grid, n, v0 % n, Math.floor(v0 / n)) * (1 - t) + coreAt(grid, n, v1 % n, Math.floor(v1 / n)) * t;
  }
  return out;
}

/**
 * Which pieces of size `size` to keep round (px, pz): every one within `radius` pieces (Chebyshev) of the one you're
 * in, nearest first: [[i, j, d]] with d the metres from you to the piece's nearest point.
 */
export function ringOf(px, pz, size, radius, count) {
  const ci = Math.floor(px / size), cj = Math.floor(pz / size), out = [];
  for (let j = cj - radius; j <= cj + radius; j++) for (let i = ci - radius; i <= ci + radius; i++) {
    if (i < 0 || j < 0 || i >= count[0] || j >= count[1]) continue;
    const dx = Math.max(i * size - px, 0, px - (i + 1) * size), dz = Math.max(j * size - pz, 0, pz - (j + 1) * size);
    out.push([i, j, Math.hypot(dx, dz)]);
  }
  return out.sort((a, b) => a[2] - b[2]);
}

/** Bytes a piece of a level holds (its mesh's attributes and its grid): the memory bound's arithmetic. */
export function pieceBytes(L, { walk = false } = {}) {
  const n = vertsOf(L), verts = n * n + 4 * n;
  return verts * (12 + 12 + 4) + (n + 2) * (n + 2) * 4 + (walk ? L.size * L.size : 0);
}

/**
 * The land's ground for the physics: near chunks' height grids (what's drawn) and walk grids, the land's own
 * heightAt and walkAt behind them.
 */
export function createLandGround({ heightAt, walkAt, waterLevelAt = () => null, size = [8800, 8800], chunk = LEVELS.near }) {
  const n = vertsOf(chunk), CW = Math.ceil(size[0] / chunk.size), CH = Math.ceil(size[1] / chunk.size);
  const chunks = new Map(); // i + j * CW → { i, j, x0, z0, grid, walk }
  let last = null; // (the last chunk asked: most asks are for the same one)
  const find = (x, z) => {
    const i = Math.floor(x / chunk.size), j = Math.floor(z / chunk.size);
    if (last && last.i === i && last.j === j) return last;
    const c = chunks.get(i + j * CW) ?? null;
    if (c) last = c;
    return c;
  };
  const api = {
    n,
    chunk,
    /** The room you're in (rooms-3d.js), or null: inside one, only its footprint is ground (its floor is a collider). */
    room: null,
    count: [CW, CH],
    chunks,
    /** A near chunk's heights (bordered grid) and walk grid (Uint8Array of chunk.size² cell bytes, or null: all ground). */
    put(i, j, grid, walk = null) {
      const c = { i, j, x0: i * chunk.size, z0: j * chunk.size, grid, walk };
      chunks.set(i + j * CW, c);
      if (last && last.i === i && last.j === j) last = c;
      return c;
    },
    drop(i, j) {
      chunks.delete(i + j * CW);
      if (last && last.i === i && last.j === j) last = null;
    },
    has: (i, j) => chunks.has(i + j * CW),
    /** The ground as drawn under (x, z). */
    groundAt(x, z) {
      const c = find(x, z);
      return c ? heightIn(c.grid, n, chunk.step, c.x0, c.z0, x, z) : heightAt(x, z);
    },
    /** Where a body stands over (x, z): the ground, or the water's surface over it (nobody sinks: they're put back ashore). */
    surfaceAt(x, z) {
      const g = api.groundAt(x, z), w = waterLevelAt(x, z);
      return w != null && w > g ? w : g;
    },
    /** Can a hero stand at (x, z)? */
    walkable(x, z) {
      if (api.room) return api.room.inside(x, z);
      const c = find(x, z);
      if (!c) return walkAt(x, z);
      if (!c.walk) return true;
      const cx = Math.floor(x - c.x0), cz = Math.floor(z - c.z0);
      return Boolean(c.walk[cz * chunk.size + cx] & 1);
    },
    /** Is the 1 m cell under (x, z) blocked? (only where a near chunk's grid knows: elsewhere nobody walks yet) */
    blockedCell(x, z) {
      if (api.room) return false;
      const c = find(x, z);
      if (!c || !c.walk) return false;
      const cx = Math.floor(x - c.x0), cz = Math.floor(z - c.z0);
      return !(c.walk[cz * chunk.size + cx] & 1);
    },
    /** The nearest walkable spot to (x, z) within `reach` m (rings of cells outward), or null. */
    nearestWalkable(x, z, reach = 48) {
      if (api.walkable(x, z)) return [x, z];
      for (let r = 1; r <= reach; r++) {
        const steps = Math.max(8, Math.round(r * 6.3));
        let best = null, bd = Infinity;
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2, px = Math.floor(x + Math.cos(a) * r) + 0.5, pz = Math.floor(z + Math.sin(a) * r) + 0.5;
          if (!api.walkable(px, pz) || !api.walkable(px + 0.6, pz) || !api.walkable(px - 0.6, pz) || !api.walkable(px, pz + 0.6) || !api.walkable(px, pz - 0.6)) continue;
          const d = Math.hypot(px - x, pz - z);
          if (d < bd) (bd = d), (best = [px, pz]);
        }
        if (best) return best;
      }
      return null;
    },
    /** Bytes held: the near chunks' grids and walk grids. */
    bytes() {
      let b = 0;
      for (const c of chunks.values()) b += c.grid.byteLength + (c.walk?.byteLength ?? 0);
      return b;
    },
  };
  return api;
}

/**
 * The land in the Universe's colliders (js/meta/collide.js): the ground is a heightfield under everything (above your
 * feet it's still the ground: a steep face lifts you onto it, as the ski mountains' do), boxes and decks (bridges,
 * buildings, walls' walkways) over it; blocked ground (water, a chasm, a rift, the edge) stops a body walking (or
 * hopping) as a wall would, while one flying over it passes; and the camera stays out of the hills.
 *   o.wall   m: how far over the ground at your feet a blocked cell still stops you (3.2: a hop can't clear it)
 */
const RING = [1.5, 0, -1.5, 0, 0, 1.5, 0, -1.5, 1.06, 1.06, -1.06, -1.06, 1.06, -1.06, -1.06, 1.06]; // (round a body, 1.5 m out)
export function hookColliders(c, g, { wall = 3.2 } = {}) {
  const ground0 = c.ground, push0 = c.push, ray0 = c.ray;
  let fromField = false;
  const roofOf = Object.getOwnPropertyDescriptor(c, 'roof')?.get;
  c.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const b = ground0(x, z, footY, step, roofs);
    if (g.room) return (fromField = false), b; // (in a room under the land: its floor and furniture only)
    const h = g.surfaceAt(x, z);
    fromField = h >= b;
    return fromField ? h : b;
  };
  Object.defineProperty(c, 'roof', { configurable: true, get: () => (fromField ? false : roofOf ? roofOf() : false) });
  /** Did the last ground() answer come from the land itself (not a deck, a roof or a wall's walkway)? */
  c.onField = () => fromField;
  c.push = (pos, r, footY, headY, step = 0.55) => {
    let hit = push0(pos, r, footY, headY, step);
    if (g.room) return hit;
    // blocked cells round you act as walls as high as the ground beside them and `wall` more (a body already inside
    // blocked ground is left to the land's own rescue: pushing it about would only trap it). The wall stands on the
    // highest ground round you, so one who steps off a cliff's lip is held there, not let over because the ground
    // under him has fallen away; a flyer over it passes.
    if (g.blockedCell(pos.x, pos.z)) return hit;
    let top = g.groundAt(pos.x, pos.z);
    for (let k = 0; k < 8; k++) top = Math.max(top, g.groundAt(pos.x + RING[k * 2], pos.z + RING[k * 2 + 1]));
    if (footY > top + wall) return hit;
    const x0 = Math.floor(pos.x - r), x1 = Math.floor(pos.x + r), z0 = Math.floor(pos.z - r), z1 = Math.floor(pos.z + r);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      if (!g.blockedCell(cx + 0.5, cz + 0.5)) continue;
      // the circle against the cell's square
      const qx = clamp(pos.x, cx, cx + 1), qz = clamp(pos.z, cz, cz + 1), dx = pos.x - qx, dz = pos.z - qz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2);
      if (d > 1e-6) (pos.x = qx + (dx / d) * r), (pos.z = qz + (dz / d) * r);
      hit = true;
    }
    return hit;
  };
  c.ray = (o, d, maxT) => {
    const best = ray0(o, d, maxT), end = Math.min(best, maxT);
    if (g.room) return best;
    for (let t = 0.5; t < end; t += 0.5) if (o.y + d.y * t < g.groundAt(o.x + d.x * t, o.z + d.z * t) + 0.4) return Math.max(0.3, t - 0.5);
    return best;
  };
  return c;
}
