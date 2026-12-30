// A world's roads as one surface (islands.js draws it). The owner, 2026-12-08: "Fix the roads so none overlap and
// glitch out". Every road used to be its own ribbon with round ends, laid at one height in its own district's ground
// mesh: where two roads crossed or joined, and where a district's road ran on into the palace's or the next
// district's, two faces lay at the same height and flickered (z-fighting), worst where the two grounds had different
// patterns. Now the roads are the union of all their ribbons, traced round its outline: one face wherever roads
// meet, at a height of its own over the ground (ROAD_Y), the centre dashes at a height over that (DASH_Y), and no
// dash where another road crosses. Pure: the tests build it in Node (meta/test/road-surface.test.mjs).
import { contours, segDist } from "./layout.js";
import { atOnce } from "../engine/breath.js";

/** A road's width (m), the road's top over the ground, and the centre dashes' over the road: never two at one height. */
export const ROAD_W = 4.6;
export const ROAD_Y = 0.06;
export const DASH_Y = 0.085;
/** The smallest island between roads left unpaved (m²): a sliver where lanes run together is road. */
export const HOLE = 3;

export { segDist };

/**
 * A quick look-up of the nearest road: segs → (x, z) → m to the nearest one's middle line (exact up to `reach` m, 99
 * past it). For what's asked of every cell of a world (flora.js, fun/grass.js): the roads of every district, so nothing
 * grows on the next one's where they meet.
 */
export function roadNear(segs, reach = 8) {
  const cells = new Map();
  for (const s of segs) {
    const n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / (reach / 2)));
    for (let k = 0; k <= n; k++) {
      const i = Math.floor((s[0] + ((s[2] - s[0]) * k) / n) / reach), j = Math.floor((s[1] + ((s[3] - s[1]) * k) / n) / reach), key = i * 65536 + j;
      const c = cells.get(key);
      if (!c) cells.set(key, [s]);
      else if (c[c.length - 1] !== s) c.push(s);
    }
  }
  // (the nine cells round a place, each of their roads once, kept: it's asked a million times while a world is planted)
  const rounds = new Map();
  const round = (i, j) => {
    const some = new Set();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of cells.get((i + a) * 65536 + j + b) ?? []) some.add(s);
    return [...some];
  };
  return (x, z) => {
    let d = 99;
    const i = Math.floor(x / reach), j = Math.floor(z / reach), key = i * 65536 + j;
    let some = rounds.get(key);
    if (!some) rounds.set(key, (some = round(i, j)));
    for (let n = 0; n < some.length; n++) {
      const s = some[n];
      d = Math.min(d, segDist(x, z, s[0], s[1], s[2], s[3]));
    }
    return d;
  };
}

/**
 * Whether one of the lines passes within `d` m of a place, whatever d: segs → (x, z, d) → yes or no, as going through them all
 * would say (Sendy Universe has 5,000 of them, and every tree and flower asks).
 */
export function linesWithin(segs, cell = 8) {
  const cells = new Map(), E = 1e-6, key = (i, j) => (i + 32768) * 65536 + j + 32768;
  for (const s of segs) {
    const i1 = Math.floor((Math.max(s[0], s[2]) + E) / cell), j1 = Math.floor((Math.max(s[1], s[3]) + E) / cell);
    for (let i = Math.floor((Math.min(s[0], s[2]) - E) / cell); i <= i1; i++)
      for (let j = Math.floor((Math.min(s[1], s[3]) - E) / cell); j <= j1; j++) {
        const k = key(i, j), c = cells.get(k);
        c ? c.push(s) : cells.set(k, [s]);
      }
  }
  return (x, z, d) => {
    const i1 = Math.floor((x + d) / cell), j0 = Math.floor((z - d) / cell), j1 = Math.floor((z + d) / cell);
    for (let i = Math.floor((x - d) / cell); i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const some = cells.get(key(i, j));
        if (some) for (let n = 0; n < some.length; n++) if (segDist(x, z, some[n][0], some[n][1], some[n][2], some[n][3]) < d) return true;
      }
    return false;
  };
}

/** Whether (x, z) is inside the loop (even-odd). */
export function inLoop(loop, x, z) {
  let c = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, zi] = loop[i], [xj, zj] = loop[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const area = (loop) => {
  let a = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) a += loop[j][0] * loop[i][1] - loop[i][0] * loop[j][1];
  return Math.abs(a) / 2;
};

/**
 * segs: [[ax, az, bx, bz, , , width?], …] → the union of their ribbons (each its own width, else w; round ends) as shapes: [{ outer: [[x, z], …],
 * holes: [[[x, z], …], …] }], each outer outline with the holes inside it (a block ringed by streets). Traced on a
 * `res` m grid from the exact distance to the nearest road, so a junction is one smooth face.
 */
export const roadSurface = (segs, o) => atOnce(roadSteps(segs, o));
/** The same a step at a time (engine/breath.js inSteps()). */
export function* roadSteps(segs, { w = ROAD_W, res = 0.35 } = {}) {
  if (!segs.length) return [];
  const half = (s) => (typeof s[6] === "number" ? s[6] : w) / 2; // (Sendy Universe's lanes on the Flower of Life's arcs are narrower)
  const pad = Math.max(...segs.map(half)) + 3 * res;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [ax, az, bx, bz] of segs) (x0 = Math.min(x0, ax, bx)), (z0 = Math.min(z0, az, bz)), (x1 = Math.max(x1, ax, bx)), (z1 = Math.max(z1, az, bz));
  (x0 -= pad), (z0 -= pad), (x1 += pad), (z1 += pad);
  const gw = Math.ceil((x1 - x0) / res) + 1, gh = Math.ceil((z1 - z0) / res) + 1;
  const f = new Float32Array(gw * gh).fill(3 * res); // (as far off as every piece is measured, below)
  for (const [n, sg] of segs.entries()) {
    if (n % 400 === 0) yield;
    const [ax, az, bx, bz] = sg, r = half(sg), dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad - x0) / res)), i1 = Math.min(gw - 1, Math.ceil((Math.max(ax, bx) + pad - x0) / res));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad - z0) / res)), j1 = Math.min(gh - 1, Math.ceil((Math.max(az, bz) + pad - z0) / res));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        // (most of it is nearer another piece of the road: seen by the squares, the exact distance only where it may count)
        const k = j * gw + i, x = x0 + i * res, z = z0 + j * res, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), ex = x - (ax + dx * t), ez = z - (az + dz * t), most = f[k] + r;
        if (ex * ex + ez * ez > most * most * 1.000001) continue;
        const d = segDist(x, z, ax, az, bx, bz) - r;
        if (d < f[k]) f[k] = d;
      }
  }
  // (traced raw, then thinned with a hard bound on how far the outline may move: layout.js's own smoothing and thinning
  // suit a coast, but along a road they let a 10 m chord cut a junction's corner off)
  yield;
  const raw = contours({ w: gw, h: gh, f, x0, z0, res }, 0, { smooth: 0, tol: 0, steep: res });
  yield;
  const loops = raw.map((l) => thin(l, 0.04)).filter((l) => l.length >= 3 && area(l) > 0.5);
  yield;
  // nesting: a loop inside an even number of others is an outline, inside an odd number a hole (of the smallest outline round it)
  const depth = loops.map((l, a) => loops.reduce((n, o, b) => n + (a !== b && inLoop(o, l[0][0], l[0][1]) ? 1 : 0), 0));
  yield;
  const shapes = loops.map((l, a) => (depth[a] % 2 ? null : { outer: l, holes: [], area: area(l) }));
  loops.forEach((l, a) => {
    if (!(depth[a] % 2) || area(l) < HOLE) return;
    const parent = shapes.filter((s) => s && inLoop(s.outer, l[0][0], l[0][1])).sort((p, q) => p.area - q.area)[0];
    parent?.holes.push(l);
  });
  return shapes.filter(Boolean).map(({ outer, holes }) => ({ outer, holes }));
}

/** A closed loop thinned (Douglas–Peucker): no point of it moves more than `tol` m off the outline it had. */
export function thin(loop, tol) {
  const n = loop.length;
  if (n < 8) return loop;
  let far = 0, fd = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > fd) (fd = d), (far = i);
  }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const A = loop[a], B = loop[b % n];
    let m = -1, md = tol;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(loop[i][0], loop[i][1], A[0], A[1], B[0], B[1]);
      if (d > md) (md = d), (m = i);
    }
    if (m >= 0) (keep[m] = 1), stack.push([a, m], [m, b]);
  }
  return loop.filter((_, i) => keep[i]);
}

/** How many of the shapes cover (x, z): 0 off the roads, 1 on them (never more: one face). */
export function coverAt(shapes, x, z) {
  let n = 0;
  for (const s of shapes) if (inLoop(s.outer, x, z) && !s.holes.some((h) => inLoop(h, x, z))) n++;
  return n;
}

/**
 * The centre dashes: [{ x, z, a, seg }] (a: the road's bearing, atan2(dx, dz); seg: its index), every `step` m down each
 * road from `end` m in from its ends, and none within a road's half width (+ a margin) of another road: where roads
 * cross or join there are no dashes, so no two lie on each other. A lane narrower than `minW` has none.
 */
export function roadDashes(segs, { w = ROAD_W, step = 4, end = 3, margin = 0.5, minW = 3 } = {}) {
  const out = [], width = (s) => (typeof s[6] === "number" ? s[6] : w);
  segs.forEach((sg, si) => {
    const [ax, az, bx, bz] = sg;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    if (len < 2 * end || width(sg) < minW) return;
    const ux = dx / len, uz = dz / len, a = Math.atan2(dx, dz);
    for (let d = end; d < len - end; d += step) {
      const x = ax + ux * d, z = az + uz * d;
      if (segs.some((t, ti) => ti !== si && x > Math.min(t[0], t[2]) - 8 && x < Math.max(t[0], t[2]) + 8 && z > Math.min(t[1], t[3]) - 8 && z < Math.max(t[1], t[3]) + 8 && segDist(x, z, t[0], t[1], t[2], t[3]) < width(t) / 2 + margin)) continue;
      out.push({ x, z, a, seg: si });
    }
  });
  return out;
}
