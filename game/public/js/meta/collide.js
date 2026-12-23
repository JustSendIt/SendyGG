// What you can stand on and what stops you, as simple shapes (no meshes): the
// islands' ground (from layout.js), boxes for landmarks, circles for trunks and
// posts, decks for bridges (with rails), discs for plazas. A spatial hash keeps
// every query to a few shapes. Queries allocate nothing.
//
//   colliders.ground(x, z, footY, step)    highest walkable top at (x, z) not above footY + step (roofs: walls' tops too)
//   colliders.push(pos, r, footY, headY)   moves pos (a Vector3) out of walls; returns true if it hit
//   colliders.ray(o, d, maxT)              first hit along a ray (the camera's collision)

const CELL = 16;
// the ray's slab test keeps its interval here (no closures or arrays per query)
const S = { t0: 0, t1: 0 };
function slab(oo, dd, lo, hi) {
  if (Math.abs(dd) < 1e-8) return oo >= lo && oo <= hi;
  let a = (lo - oo) / dd, b = (hi - oo) / dd;
  if (a > b) {
    const t = a;
    a = b;
    b = t;
  }
  S.t0 = Math.max(S.t0, a);
  S.t1 = Math.min(S.t1, b);
  return S.t0 <= S.t1;
}
const key = (i, j) => ((i + 4096) << 13) | (j + 4096);
// what the last ground() query stood on
const G = { roof: false };

export function createColliders(layout) {
  const grid = new Map();
  const all = new Set();

  function insert(c) {
    const i0 = Math.floor(c.minX / CELL), i1 = Math.floor(c.maxX / CELL);
    const j0 = Math.floor(c.minZ / CELL), j1 = Math.floor(c.maxZ / CELL);
    c.cells = [];
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(c);
        c.cells.push(k);
      }
    all.add(c);
    return c;
  }
  function remove(c) {
    if (!c || !all.has(c)) return;
    for (const k of c.cells) {
      const arr = grid.get(k);
      const at = arr.indexOf(c);
      if (at >= 0) arr.splice(at, 1);
    }
    all.delete(c);
  }

  /** An oriented box: centre (x, z), yaw ry, half extents hw (x) and hd (z), from y0 to y1. */
  /** roof: false = its top never holds anyone, rocket or not (a land's blocked tiles: land/sendlands.js). cam: false =
   *  the camera looks through it (a thin rail: palace-stair.js). */
  function box({ x, z, ry = 0, hw, hd, y0 = 0, y1, walk = true, wall = true, roof = true, cam = true, tag = null }) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const ex = Math.abs(c) * hw + Math.abs(s) * hd, ez = Math.abs(s) * hw + Math.abs(c) * hd;
    return insert({ kind: 0, x, z, c, s, hw, hd, y0, y1, walk, wall, roof, cam, tag, minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez });
  }
  /** An upright cylinder. */
  function circle({ x, z, r, y0 = 0, y1, walk = false, wall = true, tag = null }) {
    return insert({ kind: 1, x, z, r, y0, y1, walk, wall, tag, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
  }
  /** A walkable disc whose top is at y (a plaza, a pad): a step up from the ground around it. */
  function disc({ x, z, r, y, tag = null }) {
    return insert({ kind: 1, x, z, r, y0: y - 1.5, y1: y, walk: true, wall: false, tag, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
  }
  /** A bridge deck from a to b, `width` wide, arched `arch` m at the middle, with rails along both sides; `dy`: it rises
   *  that much from a to b (a land's causeway from a low shore up onto an isle). rails: false = none (the palace's
   *  stair, a ramp chord by chord, has rails of its own where it wants them). */
  function deck({ ax, az, bx, bz, width, arch = 0.9, y = 0, dy = 0, rails = true, tag = null }) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const pad = width / 2 + 1;
    return insert({ kind: 2, ax, az, ux, uz, len, hw: width / 2, arch, y, dy, tag, walk: true, wall: rails !== false, minX: Math.min(ax, bx) - pad, maxX: Math.max(ax, bx) + pad, minZ: Math.min(az, bz) - pad, maxZ: Math.max(az, bz) + pad });
  }
  const deckY = (c, t) => {
    const k = Math.max(0, Math.min(1, t / c.len));
    return c.y + (c.dy || 0) * k + c.arch * Math.sin(Math.PI * k);
  };

  /**
   * The highest walkable surface at (x, z) that is at or below footY + step; -Infinity over the void.
   * roofs: the tops of walls count too (a rocket coming down onto a landmark or a pillar perches on it),
   * and colliders.roof then says whether the answer is one.
   */
  function ground(x, z, footY, step = 0.55, roofs = false) {
    // (a land with its own terrain hooks its heightfield in over this: land/ground-core.js hookColliders; a layout with
    // beaches has its ground's height, layout-spiral.js groundAt)
    let best = layout.terrain ? -Infinity : layout.groundAt ? layout.groundAt(x, z) : layout.islandAt(x, z) ? 0 : -Infinity;
    if (best > footY + step) best = -Infinity;
    G.roof = false;
    const arr = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!arr) return best;
    for (let n = 0; n < arr.length; n++) {
      const c = arr[n];
      if (!c.walk && !(roofs && c.wall && c.kind !== 2 && c.roof !== false)) continue;
      let top = -Infinity;
      if (c.kind === 0) {
        const lx = (x - c.x) * c.c - (z - c.z) * c.s, lz = (x - c.x) * c.s + (z - c.z) * c.c;
        if (Math.abs(lx) <= c.hw && Math.abs(lz) <= c.hd) top = c.y1;
      } else if (c.kind === 1) {
        if ((x - c.x) ** 2 + (z - c.z) ** 2 <= c.r * c.r) top = c.y1;
      } else {
        const t = (x - c.ax) * c.ux + (z - c.az) * c.uz;
        const side = -(x - c.ax) * c.uz + (z - c.az) * c.ux;
        if (t >= 0 && t <= c.len && Math.abs(side) <= c.hw) top = deckY(c, t);
      }
      if (top <= footY + step && top > best) {
        best = top;
        G.roof = !c.walk;
      }
    }
    return best;
  }

  /** Pushes pos (x, z) out of every wall the body [footY + step, headY] overlaps. */
  function push(pos, r, footY, headY, step = 0.55) {
    const arr = grid.get(key(Math.floor(pos.x / CELL), Math.floor(pos.z / CELL)));
    if (!arr) return false;
    let hit = false;
    for (let n = 0; n < arr.length; n++) {
      const c = arr[n];
      if (!c.wall) continue;
      if (c.kind === 2) {
        // a bridge's rails: stay between them while on the deck's length
        const t = (pos.x - c.ax) * c.ux + (pos.z - c.az) * c.uz;
        if (t < 0.6 || t > c.len - 0.6) continue;
        const dy = footY - deckY(c, t);
        if (dy < -0.6 || dy > 1.4) continue; // under it, or jumping clear over the rail
        const side = -(pos.x - c.ax) * c.uz + (pos.z - c.az) * c.ux;
        const lim = c.hw - r;
        if (Math.abs(side) > lim && Math.abs(side) < c.hw + r + 0.4) {
          const fix = (Math.sign(side) * lim - side);
          pos.x += -c.uz * fix;
          pos.z += c.ux * fix;
          hit = true;
        }
        continue;
      }
      if (c.y1 <= footY + step || c.y0 >= headY) continue;
      if (c.kind === 0) {
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
        const qx = Math.max(-c.hw, Math.min(c.hw, lx)), qz = Math.max(-c.hd, Math.min(c.hd, lz));
        let ox = lx - qx, oz = lz - qz;
        const d2 = ox * ox + oz * oz;
        if (d2 >= r * r) continue;
        let nlx, nlz;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nlx = qx + (ox / d) * r;
          nlz = qz + (oz / d) * r;
        } else {
          // the centre is inside: out through the nearest face
          const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
          if (px < pz) (nlx = Math.sign(lx || 1) * (c.hw + r)), (nlz = lz);
          else (nlx = lx), (nlz = Math.sign(lz || 1) * (c.hd + r));
        }
        pos.x = c.x + nlx * c.c + nlz * c.s;
        pos.z = c.z - nlx * c.s + nlz * c.c;
        hit = true;
      } else {
        const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), m = c.r + r;
        if (d >= m) continue;
        const k = d > 1e-6 ? m / d : 0;
        pos.x = c.x + (d > 1e-6 ? dx * k : m);
        pos.z = c.z + (d > 1e-6 ? dz * k : 0);
        hit = true;
      }
    }
    return hit;
  }

  /** The box whose underside the head (rising from headPrev to headNow) meets at (x, z), or null. */
  function ceiling(x, z, headPrev, headNow) {
    const arr = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!arr) return null;
    let best = null;
    for (let n = 0; n < arr.length; n++) {
      const c = arr[n];
      if (c.kind !== 0 || c.y0 <= 0.05 || c.y0 < headPrev - 0.01 || c.y0 > headNow) continue;
      const lx = (x - c.x) * c.c - (z - c.z) * c.s, lz = (x - c.x) * c.s + (z - c.z) * c.c;
      if (Math.abs(lx) <= c.hw && Math.abs(lz) <= c.hd && (!best || c.y0 < best.y0)) best = c;
    }
    return best;
  }

  /** First hit of the ray o + t·d (d unit) against boxes and the island ground, or maxT. For the camera. */
  function ray(o, d, maxT) {
    let best = maxT;
    // the ground (y = 0) when the ray dips under it over an island
    if (d.y < -1e-4 && !layout.terrain) {
      const t = (0.25 - o.y) / d.y;
      if (t > 0 && t < best && layout.islandAt(o.x + d.x * t, o.z + d.z * t)) best = t;
    }
    const steps = Math.ceil(maxT / CELL) + 1;
    const seen = scratchSeen;
    seen.length = 0;
    for (let s = 0; s <= steps; s++) {
      const t = Math.min(maxT, s * CELL);
      const arr = grid.get(key(Math.floor((o.x + d.x * t) / CELL), Math.floor((o.z + d.z * t) / CELL)));
      if (!arr) continue;
      for (let n = 0; n < arr.length; n++) {
        const c = arr[n];
        if (c.kind !== 0 || !c.wall || c.cam === false || seen.includes(c)) continue;
        seen.push(c);
        // slab test in the box's frame
        const ox = o.x - c.x, oz = o.z - c.z;
        const lox = ox * c.c - oz * c.s, loz = ox * c.s + oz * c.c;
        const ldx = d.x * c.c - d.z * c.s, ldz = d.x * c.s + d.z * c.c;
        S.t0 = 0;
        S.t1 = best;
        if (slab(lox, ldx, -c.hw, c.hw) && slab(loz, ldz, -c.hd, c.hd) && slab(o.y, d.y, c.y0, c.y1) && S.t0 > 0 && S.t0 < best) best = S.t0;
      }
    }
    return best;
  }
  const scratchSeen = [];

  return { box, circle, disc, deck, remove, ground, push, ceiling, ray, get count() { return all.size; }, get roof() { return G.roof; }, deckY };
}
