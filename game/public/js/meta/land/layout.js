// Land mode's layout (world.js `setLand`): the shape a land gives the Universe's world in place of the islands'
// (layout.js). The same fields the world, the player, the colliders and the HUD read, from a land's tile grid: one
// tile is one metre (a realm tile and a Universe metre walk alike: 4.6 m/s, 8.8 running), x east, z south, (0, 0) a
// corner. No places, no islands to outline, no roads or bridges the minimap draws: the land draws its own (its
// install's minimap layer). Pure (node tests import it).
//
//   landLayout({ size, regionAt(x, z) → id | null, ground(x, z) → bool, regions: { id: { name, color, music } },
//                spawn: { x, z, ry }, portals: [{ id, x, z, ry, href, label }] })

/** A land's layout for world.js / player.js / collide.js / hud3d.js. */
export function landLayout({ size: [W, H], regionAt, ground, regions, spawn, portals = [] }) {
  const inside = (x, z) => x >= 0 && z >= 0 && x < W && z < H;
  return {
    land: true,
    bounds: [0, 0, W, H],
    regions,
    regionIds: [], // (the minimap outlines no islands: the land draws its own ground)
    islands: {},
    roads: {},
    bridges: [],
    places: new Map(),
    arrivals: {},
    portals,
    launchpad: { x: spawn.x, z: spawn.z, r: 4, spawn },
    /** The region under (x, z) where there is ground to stand on (collide.js: ground at 0), else null (water, a drop). */
    islandAt: (x, z) => (inside(x, z) && ground(x, z) ? regionAt(x, z) : null),
    /** The region (x, z) is in, ground or not (the server's shards, the music). */
    regionAt: (x, z) => (inside(x, z) ? regionAt(x, z) : null),
    /** The height of the ground's own field under a region (the islands' slabs dip at their rims; a land is flat). */
    field: () => -10, // (player.js: a spot is a safe one to come back to where the field is under -2.5)
  };
}

/**
 * A land's edge for player.js (`edge`): nobody walks or flies out past its square (sliding along it); there's no
 * "top" to hold (the islands' ski ridges have one).
 */
export function landEdge([W, H], margin = 1, circle = null) {
  return {
    holdLine(p, v) {
      let hit = false;
      // a round land (the Sendlands): nobody past its rim's circle, unless `open` there (its sea)
      if (circle) {
        const dx = p.x - circle.center[0], dz = p.z - circle.center[1], d = Math.hypot(dx, dz);
        if (d > circle.r && !circle.open?.(p.x, p.z)) {
          const ux = dx / d, uz = dz / d;
          p.x = circle.center[0] + ux * circle.r;
          p.z = circle.center[1] + uz * circle.r;
          const out = v.x * ux + v.z * uz;
          if (out > 0) (v.x -= ux * out), (v.z -= uz * out);
          hit = true;
        }
      }
      if (p.x < margin) (p.x = margin), (v.x = Math.max(0, v.x)), (hit = true);
      if (p.z < margin) (p.z = margin), (v.z = Math.max(0, v.z)), (hit = true);
      if (p.x > W - margin) (p.x = W - margin), (v.x = Math.min(0, v.x)), (hit = true);
      if (p.z > H - margin) (p.z = H - margin), (v.z = Math.min(0, v.z)), (hit = true);
      return hit;
    },
    holdTop: () => false,
  };
}

/**
 * The blocked tiles of a walk grid (1 = walkable) as few rectangles: each row's runs, then runs stacked down while
 * they line up (a greedy merge). → [[x0, z0, x1, z1]] in tiles, x1 and z1 exclusive.
 */
export function blockedRects(walk, W, H, solidAt = (i) => !walk[i]) {
  const out = [], open = new Map(); // "x0,x1" → the rectangle still growing down
  for (let z = 0; z < H; z++) {
    const runs = [];
    for (let x = 0; x < W; ) {
      if (!solidAt(z * W + x)) { x++; continue; }
      const x0 = x;
      while (x < W && solidAt(z * W + x)) x++;
      runs.push(`${x0},${x}`);
    }
    const next = new Map();
    for (const k of runs) {
      const r = open.get(k);
      if (r) (r[3] = z + 1), next.set(k, r), open.delete(k);
      else {
        const [x0, x1] = k.split(",").map(Number);
        const nr = [x0, z, x1, z + 1];
        out.push(nr);
        next.set(k, nr);
      }
    }
    open.clear();
    for (const [k, r] of next) open.set(k, r);
  }
  return out;
}
