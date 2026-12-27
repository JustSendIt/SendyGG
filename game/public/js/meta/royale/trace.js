// Send Royale's bullets and sight lines, shared by the match server (every hit is its call) and the page (sparks where a
// shot it fired meets a wall, before the server's word comes back). Pure; allocates nothing per ray but its answer.
//
//   const W = worldOf(map)                 the island's solids in 32 m cells, for rays
//   W.ray(o, d, far)                       { t, what: "ground" | "wall" | null } the first thing a ray meets within far
//   W.clear(a, b)                          can a see b (nothing between)?
//   hullHit(o, d, far, p, yaw, hull)       a ridden vehicle's body at p: m to it | null
//   bodyHit(o, d, far, p)                  a body standing at p ({ x, y, z }, its feet): { t, head } | null
export const BODY = { r: 0.42, h: 1.75, headR: 0.3, headY: 1.42 }; // the Universe's player (player.js TUNE): its head's ball

const CELL = 32;

const FAR_MAX = 6000; // m: no ray goes further (the island and its sky fit inside)

export function worldOf(map) {
  const N = Math.ceil(map.size[0] / CELL), cells = new Map();
  // (each in every cell its footprint reaches: a turned box's corners, a post's whole round)
  const file = (o, ex) => {
    for (let j = Math.floor((o.z - ex) / CELL); j <= Math.floor((o.z + ex) / CELL); j++)
      for (let i = Math.floor((o.x - ex) / CELL); i <= Math.floor((o.x + ex) / CELL); i++) {
        const k = j * N + i;
        (cells.get(k) ?? cells.set(k, []).get(k)).push(o);
      }
  };
  for (const o of map.solids) file(o, Math.hypot(Math.max(Math.abs(o.x0), Math.abs(o.x1)), Math.max(Math.abs(o.z0), Math.abs(o.z1))) + 0.1);
  for (const p of map.posts) file({ post: true, x: p.x, z: p.z, r: p.r, y0: p.y0, y1: p.y1, mat: p.mat }, p.r + 0.1);
  let stamp = 0, hitO = null; // (hitO: the solid the last ray stopped at)
  /** A ray against one box solid (in its own frame: a slab test), or a post (an upright cylinder). */
  function hitSolid(o, ox, oy, oz, dx, dy, dz, far) {
    if (o.post) {
      const fx = ox - o.x, fz = oz - o.z, a = dx * dx + dz * dz;
      if (a < 1e-9) return Infinity;
      const b = fx * dx + fz * dz, c = fx * fx + fz * fz - o.r * o.r, disc = b * b - a * c;
      if (disc < 0) return Infinity;
      const t = (-b - Math.sqrt(disc)) / a;
      if (t < 0 || t > far) return Infinity;
      const y = oy + dy * t;
      return y >= o.y0 && y <= o.y1 ? t : Infinity;
    }
    const rx = ox - o.x, rz = oz - o.z;
    const lox = rx * o.c - rz * o.s, loz = rx * o.s + rz * o.c, ldx = dx * o.c - dz * o.s, ldz = dx * o.s + dz * o.c;
    let t0 = 0, t1 = far;
    for (const [p, d, lo, hi] of [[lox, ldx, o.x0, o.x1], [oy, dy, o.y0, o.y1], [loz, ldz, o.z0, o.z1]]) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return Infinity; continue; }
      let a = (lo - p) / d, b = (hi - p) / d;
      if (a > b) [a, b] = [b, a];
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return Infinity;
    }
    return t0;
  }
  /** The nearest solid a ray meets within far (its cells walked in steps of half a cell). */
  function raySolids(ox, oy, oz, dx, dy, dz, far) {
    stamp++;
    let best = Infinity;
    hitO = null;
    far = Math.min(far, FAR_MAX);
    const lo = Math.min(oy, oy + dy * far), hi = Math.max(oy, oy + dy * far);
    // (the cells are walked across the ground: a steep ray covers few of them, a straight-up one only its own)
    const h = Math.hypot(dx, dz), step = h > 1e-6 ? Math.min(far + CELL, CELL / 2 / h) : far + CELL;
    for (let s = 0; s <= far + step && s < best + CELL / Math.max(h, 1e-6); s += step) {
      const x = ox + dx * s, z = oz + dz * s;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const list = cells.get((Math.floor(z / CELL) + dj) * N + Math.floor(x / CELL) + di);
        if (!list) continue;
        for (const o of list) {
          if (o._s === stamp) continue;
          o._s = stamp;
          if (o.y0 > hi || o.y1 < lo) continue; // (a roof over a street fight: nothing to meet)
          const t = hitSolid(o, ox, oy, oz, dx, dy, dz, Math.min(far, best));
          if (t < best) (best = t), (hitO = o);
        }
      }
    }
    return best;
  }
  /** The ground a ray first dips under within far (marched, then narrowed down). */
  function rayGround(ox, oy, oz, dx, dy, dz, far) {
    let prev = 0, step = 1.5;
    far = Math.min(far, FAR_MAX);
    for (let t = step; t <= far + step; t += step) {
      const tt = Math.min(t, far), y = oy + dy * tt;
      if (y < map.heightAt(ox + dx * tt, oz + dz * tt)) {
        let a = prev, b = tt;
        for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (oy + dy * m < map.heightAt(ox + dx * m, oz + dz * m)) b = m; else a = m; }
        return b;
      }
      prev = tt;
      if (y > 260 && dy >= 0) break; // (over every peak, going up: nothing more to meet)
      if (tt > 60) step = 3;
    }
    return Infinity;
  }
  return {
    ray(o, d, far) {
      const g = rayGround(o.x, o.y, o.z, d.x, d.y, d.z, far), w = raySolids(o.x, o.y, o.z, d.x, d.y, d.z, Math.min(far, g));
      if (w < g) return { t: w, what: "wall", o: hitO };
      if (g < Infinity) return { t: g, what: "ground" };
      return { t: far, what: null };
    },
    /** Can a see b: nothing solid between (eye to eye, or to whatever points are given). */
    clear(a, b) {
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = Math.hypot(dx, dy, dz);
      if (L < 0.01) return true;
      const ux = dx / L, uy = dy / L, uz = dz / L;
      return rayGround(a.x, a.y, a.z, ux, uy, uz, L - 0.2) === Infinity && raySolids(a.x, a.y, a.z, ux, uy, uz, L - 0.2) === Infinity;
    },
  };
}

/** A ray against a ridden vehicle's body (its hull [half width, half length, height] at { x, y, z }, turned yaw): m to it, or null. */
export function hullHit(o, d, far, p, yaw, [w, l, tall]) {
  const c = Math.cos(yaw), s = Math.sin(yaw), rx = o.x - p.x, rz = o.z - p.z;
  let t0 = 0, t1 = far;
  for (const [q, v, lo, hi] of [[rx * c - rz * s, d.x * c - d.z * s, -w, w], [o.y - p.y, d.y, 0.1, tall], [rx * s + rz * c, d.x * s + d.z * c, -l, l]]) {
    if (Math.abs(v) < 1e-9) { if (q < lo || q > hi) return null; continue; }
    const a = (lo - q) / v, b = (hi - q) / v;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1) return null;
  }
  return t0;
}

/** A ray against a body standing at p: its head's ball first (a headshot), else its upright capsule. */
export function bodyHit(o, d, far, p) {
  // the head
  const hx = o.x - p.x, hy = o.y - (p.y + BODY.headY), hz = o.z - p.z;
  const b = hx * d.x + hy * d.y + hz * d.z, c = hx * hx + hy * hy + hz * hz - BODY.headR * BODY.headR, disc = b * b - c;
  let head = Infinity;
  if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t >= 0 && t <= far) head = t; }
  // the body: an upright cylinder from the feet to under the head
  const fx = o.x - p.x, fz = o.z - p.z, a = d.x * d.x + d.z * d.z;
  let body = Infinity;
  if (a > 1e-9) {
    const bb = fx * d.x + fz * d.z, cc = fx * fx + fz * fz - BODY.r * BODY.r, dd = bb * bb - a * cc;
    if (dd >= 0) {
      for (const t of [(-bb - Math.sqrt(dd)) / a, (-bb + Math.sqrt(dd)) / a]) {
        const y = o.y + d.y * t - p.y;
        if (t >= 0 && t <= far && y >= 0 && y <= BODY.headY - BODY.headR * 0.5) { body = Math.min(body, t); }
      }
    }
  }
  if (head <= body && head < Infinity) return { t: head, head: true };
  if (body < Infinity) return { t: body, head: false };
  return null;
}

/**
 * The face a ray's point p sits on, for a solid the ray returned (`o`): its outward normal { x, y, z } (a post's:
 * from its axis). For bullet holes and the way a hit's dust flies (the page only).
 */
export function normalAt(o, p) {
  if (!o) return { x: 0, y: 1, z: 0 };
  if (o.post) { const dx = p.x - o.x, dz = p.z - o.z, L = Math.hypot(dx, dz) || 1; return { x: dx / L, y: 0, z: dz / L }; }
  const rx = p.x - o.x, rz = p.z - o.z, lx = rx * o.c - rz * o.s, lz = rx * o.s + rz * o.c;
  const faces = [[lx - o.x0, -1, 0, 0], [o.x1 - lx, 1, 0, 0], [p.y - o.y0, 0, -1, 0], [o.y1 - p.y, 0, 1, 0], [lz - o.z0, 0, 0, -1], [o.z1 - lz, 0, 0, 1]];
  let f = faces[0];
  for (const x of faces) if (Math.abs(x[0]) < Math.abs(f[0])) f = x;
  const [, nx, ny, nz] = f;
  return { x: nx * o.c + nz * o.s, y: ny, z: -nx * o.s + nz * o.c };
}
