// The world's edge: the tops of the ski mountains (UNIVERSE.md §4 "The mountains and the ski resort"). Every ski area's
// crest (ski/resort.js AREAS: `ridge`, a straight line across its face) a few metres past its top, joined area to area
// by straight lines (resort.js edgeCorners): twelve corners round the islands, 980–1190 m out. Pure maths: player.js, ski/index.js,
// ski/boundary.js (its rope and signs) and the server (game/meta/world.mjs) all hold the same line.
//
// Under `top` nobody goes past it (on foot, on skis, swimming or flying low): you're held at the line and slide along
// it, so the back sides of the mountains are never reached. `top` stands over every bit of ground out there, so higher
// up a flyer may go on past it to the ring's border (terrain.js RING), round the moon and its stars, but can't come
// down out there: you're held up at `top`, flying, until you come back in over the line.
//
//   const E = edgeOf(cx, cz); E.inside(x, z); E.nearest(x, z) -> { x, z, nx, nz, d }
//   holdLine(p, v, cx, cz)        after a step across: true when it held you at the line (or the ring's border)
//   holdTop(p, v, prevY, cx, cz)  after a step down: true when it held you up at `top`
import { edgeCorners } from "./ski/resort.js";
import { clampToRing } from "./terrain.js";

/** `past`: metres past each crest (its top is yours to stand on); `top`: the height under which nobody crosses it. */
export const EDGE = { past: 6, top: 840 }; // (top: over the tallest ground out to the border, terrain.js RING.cap)

const cache = new Map();
/** The edge round the islands' centre (cx, cz): its corners [[x, z], …] (by bearing) and its lookups. */
export function edgeOf(cx, cz) {
  const key = `${cx},${cz}`;
  if (cache.has(key)) return cache.get(key);
  const pts = edgeCorners(cx, cz, EDGE.past);
  // the nearest the line comes to the centre: anything closer is inside without asking
  let rMin = Infinity;
  for (let i = 0; i < pts.length; i++) rMin = Math.min(rMin, segDist(cx, cz, pts[i], pts[(i + 1) % pts.length]).d);
  function inside(x, z) {
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < rMin * rMin) return true;
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, zi] = pts[i], [xj, zj] = pts[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  }
  /** The nearest point on the line to (x, z), the way out from it there (nx, nz) and how far (d). */
  function nearest(x, z) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const s = segDist(x, z, pts[i], pts[(i + 1) % pts.length]);
      if (!best || s.d < best.d) (best = s), (best.i = i);
    }
    // the way out: from the line to the point (a corner's too); on the line itself, the segment's own outward normal
    // (the corners run round by bearing, so out is to its right)
    if (best.d > 1e-9) return { x: best.x, z: best.z, nx: (x - best.x) / best.d, nz: (z - best.z) / best.d, d: best.d };
    const [ax, az] = pts[best.i], [bx, bz] = pts[(best.i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
    return { x: best.x, z: best.z, nx: (bz - az) / L, nz: -(bx - ax) / L, d: 0 };
  }
  const E = { pts, rMin, inside, nearest, center: [cx, cz] };
  cache.set(key, E);
  return E;
}
function segDist(x, z, [ax, az], [bx, bz]) {
  const ex = bx - ax, ez = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
  const px = ax + ex * k, pz = az + ez * k;
  return { x: px, z: pz, d: Math.hypot(x - px, z - pz), i: 0 };
}

/**
 * After a step across: past the line under `top`, back onto it (any outward part off `v`, no bounce); over `top`, the
 * ring's border as before. True when either held you.
 */
export function holdLine(p, v, cx, cz) {
  const E = edgeOf(cx, cz);
  if (p.y < EDGE.top && !E.inside(p.x, p.z)) {
    const q = E.nearest(p.x, p.z);
    p.x = q.x - q.nx * 1e-6;
    p.z = q.z - q.nz * 1e-6;
    if (v) {
      const out = v.x * q.nx + v.z * q.nz;
      if (out > 0) (v.x -= out * q.nx), (v.z -= out * q.nz);
    }
    return true;
  }
  return clampToRing(p, v, cx, cz);
}

/** After a step down from `prevY`: coming down past the line through `top`, held up on it (true: start flying). */
export function holdTop(p, v, prevY, cx, cz) {
  if (p.y >= EDGE.top || prevY < EDGE.top - 1e-6 || edgeOf(cx, cz).inside(p.x, p.z)) return false;
  p.y = EDGE.top;
  if (v) v.y = Math.max(0, v.y);
  return true;
}

/**
 * The server's check of a move to `p` [x, y, z] from `from` (or none, a hello): a point out of bounds (past the line by
 * more than `slack` and under `top` by more than it) comes back onto the line, or up onto `top` when it came down from
 * over it out there. Returns p itself when it's fine, else the place it's held at.
 */
export function inBoundsAt(p, from, cx, cz, slack = 0.5) {
  const E = edgeOf(cx, cz);
  if (p[1] >= EDGE.top - slack || E.inside(p[0], p[2])) return p;
  const q = E.nearest(p[0], p[2]);
  if (q.d <= slack) return p;
  if (from && from[1] >= EDGE.top - slack && !E.inside(from[0], from[2])) return [p[0], EDGE.top, p[2]];
  return [q.x, p[1], q.z];
}
