// A kit world's layout (game/KIT.md): its document's islands as the same smooth floating islands Sendy Universe has
// (layout.js's fields: discs joined with a smooth minimum, a gentle wobble, no inner lakes), bridged where the world
// says, its spawn on a pad, its portals. The object world.js, the player, the colliders, islands.js and props.js read
// (land mode: world.js setLand). Pure, so the tests build it too.
//
// Islands that touch (closer than TOUCH m) are one island: one region, one ground, the first one's name and plants.
import { RES, fillHoles, hash01, smin } from "../meta/layout.js";

const SMOOTH = 9;
const MARGIN = 14;
const TOUCH = 3; // islands nearer than this are one
const PAD_R = 7; // the spawn's pad
const SPAN = 95; // the longest bridge
/** A region's id for an island (never one of the Universe's own: their looks and plants are keyed by region). */
export const regionOf = (islandId) => `kit-${islandId}`;

/**
 * The layout of a kit world, from its (normalised: format.js) document.
 * @returns layout.js's shape (places empty: the kit draws its own pieces) plus { kit: true, groups, regionOfIsland }
 */
export function kitLayout(doc) {
  const isl = doc.islands;
  // --- which islands are one (touching ones join) -------------------------------------------------------------------
  const parent = isl.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let i = 0; i < isl.length; i++)
    for (let j = i + 1; j < isl.length; j++) if (Math.hypot(isl[i].x - isl[j].x, isl[i].z - isl[j].z) < isl[i].r + isl[j].r + TOUCH) parent[root(j)] = root(i);
  const groups = new Map(); // first island's index → its islands
  isl.forEach((_, i) => {
    const r = root(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(isl[i]);
  });
  const regionOfIsland = new Map();
  const regionIds = [];
  const islands = {};
  const regions = {};
  const hearts = {};
  const accent = doc.theme?.accent ?? "#c6f000";
  const sp = doc.spawn;
  for (const members of groups.values()) {
    const first = members[0];
    const r = regionOf(first.id);
    regionIds.push(r);
    for (const m of members) regionOfIsland.set(m.id, r);
    regions[r] = { id: r, name: first.name, color: accent, music: doc.theme?.music ?? "title", biome: first.biome, plants: first.plants };
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const m of members) (x0 = Math.min(x0, m.x - m.r)), (x1 = Math.max(x1, m.x + m.r)), (z0 = Math.min(z0, m.z - m.r)), (z1 = Math.max(z1, m.z + m.r));
    x0 = Math.floor(x0 - MARGIN);
    z0 = Math.floor(z0 - MARGIN);
    x1 = Math.ceil(x1 + MARGIN);
    z1 = Math.ceil(z1 + MARGIN);
    const w = Math.round((x1 - x0) / RES) + 1, h = Math.round((z1 - z0) / RES) + 1;
    const f = new Float32Array(w * h);
    const seed = hash01(r) * 100;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = x0 + i * RES, z = z0 + j * RES;
        let d = 1e9;
        for (const m of members) d = smin(d, Math.hypot(x - m.x, z - m.z) - m.r, SMOOTH);
        // a small wobble on the shore (smaller on small islands, so a 10 m isle stays round)
        const k = Math.min(1, Math.min(...members.map((m) => m.r)) / 30);
        d += k * (1.4 * Math.sin(0.093 * x + seed + 1.4 * Math.sin(0.061 * z)) * Math.cos(0.081 * z - seed * 0.7) + 0.6 * Math.sin(0.23 * z + 0.17 * x + seed));
        f[j * w + i] = d;
      }
    fillHoles(f, w, h);
    islands[r] = { region: r, x0, z0, w, h, res: RES, f };
    const n = members.length;
    hearts[r] = [members.reduce((s, m) => s + m.x, 0) / n, members.reduce((s, m) => s + m.z, 0) / n];
  }

  const field = (r, x, z) => {
    const g = islands[r];
    if (!g) return 1e9;
    const fx = (x - g.x0) / g.res, fz = (z - g.z0) / g.res;
    if (fx < 0 || fz < 0 || fx >= g.w - 1 || fz >= g.h - 1) return 99;
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * g.w + i;
    const a = g.f[k] + (g.f[k + 1] - g.f[k]) * tx;
    const b = g.f[k + g.w] + (g.f[k + g.w + 1] - g.f[k + g.w]) * tx;
    return a + (b - a) * tz;
  };
  const islandAt = (x, z) => {
    for (const r of regionIds) if (field(r, x, z) < 0) return r;
    return null;
  };
  const regionAt = (x, z) => {
    let best = null, bv = Infinity;
    for (const r of regionIds) {
      const v = field(r, x, z);
      if (v < bv) (bv = v), (best = r);
    }
    return best;
  };

  // --- bridges: across the narrowest water between the two islands' grounds ----------------------------------------
  const edgeOf = (r) => {
    const g = islands[r], out = [];
    for (let j = 1; j < g.h - 1; j += 2)
      for (let i = 1; i < g.w - 1; i += 2) {
        const v = g.f[j * g.w + i];
        if (v < 0 && v > -2.2) out.push([g.x0 + i * g.res, g.z0 + j * g.res]);
      }
    return out;
  };
  const edges = new Map();
  const bridges = [];
  const done = new Set();
  for (const [ia, ib] of doc.bridges ?? []) {
    const a = regionOfIsland.get(ia), b = regionOfIsland.get(ib);
    if (!a || !b || a === b || done.has([a, b].sort().join("|"))) continue;
    done.add([a, b].sort().join("|"));
    if (!edges.has(a)) edges.set(a, edgeOf(a));
    if (!edges.has(b)) edges.set(b, edgeOf(b));
    let best = null, bd = Infinity;
    for (const pa of edges.get(a))
      for (const pb of edges.get(b)) {
        const d = (pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2;
        if (d < bd) (bd = d), (best = [pa, pb]);
      }
    if (!best || Math.sqrt(bd) > SPAN) continue;
    const [pa, pb] = best;
    const len = Math.sqrt(bd), ux = (pb[0] - pa[0]) / len, uz = (pb[1] - pa[1]) / len;
    const over = 4.5;
    bridges.push({ from: a, to: b, ax: pa[0] - ux * over, az: pa[1] - uz * over, bx: pb[0] + ux * over, bz: pb[1] + uz * over, width: 5.2, span: len });
  }

  // --- the spawn's pad, the portals --------------------------------------------------------------------------------
  // (a spawn over the water stands on the first island's middle)
  const spawnOk = islandAt(sp.x, sp.z) !== null;
  const sx = spawnOk ? sp.x : isl[0].x, sz = spawnOk ? sp.z : isl[0].z;
  const ry = (sp.ry * Math.PI) / 180;
  const launchpad = { region: islandAt(sx, sz) ?? regionIds[0], x: sx, z: sz, r: PAD_R, rings: [], spawn: { x: sx, z: sz, ry } };
  const portals = [];
  for (const o of doc.objects) {
    if (o.kind !== "portal" || o.act?.type !== "portal") continue;
    portals.push({ id: o.id, x: o.x, z: o.z, ry: (o.ry * Math.PI) / 180, href: `/${o.act.to}`, label: o.label || o.act.title || o.act.to, region: islandAt(o.x, o.z) });
  }

  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (const r of regionIds) {
    const g = islands[r];
    bx0 = Math.min(bx0, g.x0);
    bz0 = Math.min(bz0, g.z0);
    bx1 = Math.max(bx1, g.x0 + g.w * g.res);
    bz1 = Math.max(bz1, g.z0 + g.h * g.res);
  }
  return {
    kind: "kit",
    kit: true,
    contained: doc.theme?.land === "contained",
    places: new Map(),
    roads: {},
    islands,
    bridges,
    launchpad,
    arrivals: {},
    portals: [], // (world.js draws a land's portals once, at the start; a kit world's change as it's edited: install.js draws them)
    kitPortals: portals,
    hearts,
    regionIds,
    regions,
    regionOfIsland,
    bounds: [bx0, bz0, bx1, bz1],
    field,
    islandAt,
    regionAt,
  };
}

/** The world's edge for player.js: nobody goes further than `extra` m past its islands (as they are now: an island
 *  the editor adds moves the edge out with it). */
export function kitEdge(layout, extra = 70) {
  let last = null;
  const ring = () => {
    const [x0, z0, x1, z1] = layout.bounds;
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, R: Math.hypot(x1 - x0, z1 - z0) / 2 + extra };
  };
  return {
    get center() {
      const g = ring();
      return [g.cx, g.cz];
    },
    get r() {
      return ring().R;
    },
    holdLine(p, v) {
      // a contained land: nobody walks or flies off its ground (install.js gives the edge its colliders' ground)
      if (layout.contained && layout.edgeGround) {
        if (layout.edgeGround(p.x, p.z, p.y)) {
          (last ??= { x: 0, z: 0 }), (last.x = p.x), (last.z = p.z);
          return false;
        }
        if (last) {
          p.x = last.x;
          p.z = last.z;
          v.x = v.z = 0;
          return true;
        }
      }
      const { cx, cz, R } = ring();
      const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
      if (d <= R) return false;
      const ux = dx / d, uz = dz / d;
      p.x = cx + ux * R;
      p.z = cz + uz * R;
      const out = v.x * ux + v.z * uz;
      if (out > 0) (v.x -= ux * out), (v.z -= uz * out);
      return true;
    },
    holdTop: () => false,
  };
}
