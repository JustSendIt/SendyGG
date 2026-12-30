// Where everything stands in the 3D world, in metres (y up, -z north, every
// island's ground at y = 0). Pure maths, no DOM and no three.js, so tools
// and tests can import it too.
//
// A place's landmark centre comes from the islands drawn flat (art/layout.js MAP.locations,
// else LOCATIONS[id].pos) through public/meta/layout3d.json:
//   x = (pos.x - origin.x) * scale + offset.x,  z = (pos.y - origin.y) * scale + offset.z
// with the region's own origin, offset and scale. Send Town is the hub at the
// centre; the other islands sit round it the way they lie there (the
// Kingdom west, Forge Peak north, the Valley east, the Frontier south).
//
// Each island is the zero level of a smooth field: discs round its places and
// capsules along its roads, joined with a smooth minimum and given an organic
// wobble, its inner holes filled. The meshes (islands.js) are drawn from the
// same grid the player walks on, so what you see is exactly what holds you up.
import { wrapAngle as wrap } from "../helpers.js";
export { mulberry as rng } from "../helpers.js";

export const RES = 1; // field grid: metres per cell
const PLACE_R = 17; // island reach round a place
const ROAD_R = 6.5; // and along a road
const SMOOTH = 9; // smooth-minimum blend (m)
const MARGIN = 30; // grid margin round a region's places
const FIT_MAX = 9; // a landmark's half-extent never exceeds this
const BRIDGES = [
  ["town", "forge"],
  ["town", "kingdom"],
  ["town", "valley"],
  ["town", "frontier"],
  ["kingdom", "frontier"],
  ["valley", "frontier"],
  ["forge", "kingdom"],
  ["forge", "valley"],
  // Sendling Isle, north-east of Send Town between Forge Peak and Send Valley: a bridge from each
  ["town", "sendlings"],
  ["forge", "sendlings"],
  ["valley", "sendlings"],
];

export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
/** A stable 0..1 hash of a string (deterministic props and proportions). */
export function hash01(s, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Builds the layout.
 * @param json      public/meta/layout3d.json
 * @param locations LOCATIONS (engine/locations.js)
 * @param map       MAP (engine/art/layout.js), or null
 * @param regions   REGIONS (engine/locations.js)
 */
export function buildLayout(json, locations, map, regions) {
  const R = json.regions ?? {};
  const scaleOf = (r) => R[r]?.scale ?? json.scale ?? 0.1;
  const to3 = (r, x, y) => {
    const g = R[r] ?? { origin: [2100, 1400], offset: [0, 0] };
    return [(x - g.origin[0]) * scaleOf(r) + g.offset[0], (y - g.origin[1]) * scaleOf(r) + g.offset[1]];
  };

  // --- places -------------------------------------------------------------------------
  const places = new Map();
  for (const [id, L] of Object.entries(locations)) {
    const over = json.places?.[id];
    const art = map?.locations?.[id];
    const region = over?.region ?? L.region;
    const src = over?.pos ?? (art ? [art.x, art.y] : L.pos);
    if (!src || !R[region]) continue;
    const [x, z] = to3(region, src[0], src[1]);
    places.set(id, { id, name: L.name, region, x, z, ry: 0, fit: FIT_MAX, scale2d: art?.scale ?? 1, face: over?.face });
  }
  // spread anything closer than minSpacing (within a region), a few gentle passes
  const minS = json.minSpacing ?? 24;
  const list = [...places.values()];
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.region !== b.region) continue;
        let dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= minS) continue;
        if (d < 1e-3) (dx = 1), (dz = 0);
        const push = (minS - d) / 2 + 0.01;
        const ux = dx / (d || 1), uz = dz / (d || 1);
        a.x -= ux * push;
        a.z -= uz * push;
        b.x += ux * push;
        b.z += uz * push;
        moved = true;
      }
    if (!moved) break;
  }
  for (const p of list) {
    let near = Infinity;
    for (const q of list) if (q !== p && q.region === p.region) near = Math.min(near, Math.hypot(q.x - p.x, q.z - p.z));
    p.fit = Math.max(5, Math.min(FIT_MAX, near / 2 - 3.5));
  }

  // --- roads (the 2D map's paths inside one region) ---------------------------------------
  const roads = {};
  for (const [a, b] of map?.paths ?? []) {
    const pa = places.get(a), pb = places.get(b);
    if (!pa || !pb || pa.region !== pb.region) continue;
    (roads[pa.region] ??= []).push([pa.x, pa.z, pb.x, pb.z, a, b]);
  }

  // --- the Launchpad -------------------------------------------------------------------
  const lpj = json.launchpad ?? { region: "town", at: [3580, 1030], radius: 11 };
  const [lpx, lpz] = to3(lpj.region, lpj.at[0], lpj.at[1]);
  const launchpad = { region: lpj.region, x: lpx, z: lpz, r: lpj.radius ?? 11, rings: [] };

  // --- the islands' fields --------------------------------------------------------------
  const regionIds = Object.keys(R).filter((r) => list.some((p) => p.region === r));
  const islands = {};
  for (const r of regionIds) {
    const ps = list.filter((p) => p.region === r);
    const segs = roads[r] ?? [];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of ps) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
    if (launchpad.region === r) (x0 = Math.min(x0, lpx)), (x1 = Math.max(x1, lpx)), (z0 = Math.min(z0, lpz)), (z1 = Math.max(z1, lpz));
    x0 = Math.floor(x0 - MARGIN);
    z0 = Math.floor(z0 - MARGIN);
    x1 = Math.ceil(x1 + MARGIN);
    z1 = Math.ceil(z1 + MARGIN);
    const w = Math.round((x1 - x0) / RES) + 1, hgt = Math.round((z1 - z0) / RES) + 1;
    const f = new Float32Array(w * hgt);
    const seed = hash01(r) * 100;
    for (let j = 0; j < hgt; j++)
      for (let i = 0; i < w; i++) {
        const x = x0 + i * RES, z = z0 + j * RES;
        let d = 1e9;
        for (const p of ps) d = smin(d, Math.hypot(x - p.x, z - p.z) - PLACE_R, SMOOTH);
        for (const s of segs) d = smin(d, segDist(x, z, s[0], s[1], s[2], s[3]) - ROAD_R, SMOOTH);
        if (launchpad.region === r) d = smin(d, Math.hypot(x - lpx, z - lpz) - (launchpad.r + 8), SMOOTH);
        d += 1.7 * Math.sin(0.093 * x + seed + 1.4 * Math.sin(0.061 * z)) * Math.cos(0.081 * z - seed * 0.7) + 0.8 * Math.sin(0.23 * z + 0.17 * x + seed);
        f[j * w + i] = d;
      }
    fillHoles(f, w, hgt);
    islands[r] = { region: r, x0, z0, w, h: hgt, res: RES, f };
  }

  /** The field of region r at (x, z): < 0 on its island (bilinear, so edges are smooth). */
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
  /** The region whose island is under (x, z), or null over the sea. */
  const islandAt = (x, z) => {
    for (const r of regionIds) if (field(r, x, z) < 0) return r;
    return null;
  };
  /** The nearest island's region (for music and banners on a bridge or in the air). */
  const regionAt = (x, z) => {
    let best = null, bv = Infinity;
    for (const r of regionIds) {
      const v = field(r, x, z);
      if (v < bv) (bv = v), (best = r);
    }
    return best;
  };

  // --- which way each landmark faces ------------------------------------------------------
  const hearts = {};
  for (const r of regionIds) {
    const ps = list.filter((p) => p.region === r);
    hearts[r] = r === launchpad.region ? [lpx, lpz] : [ps.reduce((s, p) => s + p.x, 0) / ps.length, ps.reduce((s, p) => s + p.z, 0) / ps.length];
  }
  for (const p of list) {
    let vx = 0, vz = 0;
    for (const s of roads[p.region] ?? []) {
      const other = s[4] === p.id ? places.get(s[5]) : s[5] === p.id ? places.get(s[4]) : null;
      if (!other) continue;
      const d = Math.hypot(other.x - p.x, other.z - p.z) || 1;
      vx += (other.x - p.x) / d;
      vz += (other.z - p.z) / d;
    }
    const [hx, hz] = hearts[p.region];
    const toHeart = Math.atan2(hx - p.x, hz - p.z);
    let ang = Math.hypot(vx, vz) > 0.45 ? Math.atan2(vx, vz) : toHeart;
    // never turn its back on the heart of its island
    if (Math.abs(wrap(ang - toHeart)) > Math.PI * 0.6) ang = toHeart;
    if (Math.hypot(hx - p.x, hz - p.z) < 4) ang = 0;
    if (typeof p.face === "number") ang = (p.face * Math.PI) / 180;
    p.ry = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    const depth = p.fit; // the door sits on the front face
    p.door = { x: p.x + Math.sin(p.ry) * depth, z: p.z + Math.cos(p.ry) * depth };
    p.front = { x: p.x + Math.sin(p.ry) * (depth + 2.6), z: p.z + Math.cos(p.ry) * (depth + 2.6), ry: p.ry };
  }

  // --- bridges across the narrowest water between two islands ------------------------------
  const edgeOf = (r) => {
    const g = islands[r], out = [];
    for (let j = 1; j < g.h - 1; j += 2)
      for (let i = 1; i < g.w - 1; i += 2) {
        const v = g.f[j * g.w + i];
        if (v < 0 && v > -2.2) out.push([g.x0 + i * g.res, g.z0 + j * g.res]);
      }
    return out;
  };
  const edges = Object.fromEntries(regionIds.map((r) => [r, edgeOf(r)]));
  const bridges = [];
  for (const [a, b] of BRIDGES) {
    if (!islands[a] || !islands[b]) continue;
    let best = null, bd = Infinity;
    for (const pa of edges[a])
      for (const pb of edges[b]) {
        const d = (pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2;
        if (d < bd) (bd = d), (best = [pa, pb]);
      }
    if (!best || Math.sqrt(bd) > 70) continue;
    const [pa, pb] = best;
    const len = Math.sqrt(bd), ux = (pb[0] - pa[0]) / len, uz = (pb[1] - pa[1]) / len;
    const over = 4.5;
    bridges.push({ from: a, to: b, ax: pa[0] - ux * over, az: pa[1] - uz * over, bx: pb[0] + ux * over, bz: pb[1] + uz * over, width: 5.2, span: len });
  }

  // --- arrival spots and warp rings ------------------------------------------------------
  const clear = (x, z, r) => {
    for (const p of list) if (Math.hypot(p.x - x, p.z - z) < p.fit + r) return false;
    return islandAt(x, z) !== null && field(islandAt(x, z), x, z) < -3;
  };
  const clearNear = (x, z, r, away = null) => {
    for (let k = 0; k < 600; k++) {
      const a = k * 2.399963, d = Math.sqrt(k) * 1.6;
      const cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
      if (away && Math.hypot(cx - away[0], cz - away[1]) < 5) continue;
      if (clear(cx, cz, r)) return [cx, cz];
    }
    return [x, z];
  };
  const arrivals = {};
  for (const r of regionIds) {
    if (r === launchpad.region) {
      arrivals[r] = { x: lpx, z: lpz + 3, ry: Math.PI };
      continue;
    }
    // where the hub's bridge lands on this island, a few steps in
    const br = bridges.find((b) => (b.from === launchpad.region && b.to === r) || (b.to === launchpad.region && b.from === r));
    const [hx, hz] = hearts[r];
    let sx = hx, sz = hz;
    if (br) {
      const land = br.to === r ? [br.bx, br.bz] : [br.ax, br.az];
      const d = Math.hypot(hx - land[0], hz - land[1]) || 1;
      sx = land[0] + ((hx - land[0]) / d) * 7;
      sz = land[1] + ((hz - land[1]) / d) * 7;
    }
    const [ax, az] = clearNear(sx, sz, 3.5);
    const ry = Math.atan2(hx - ax, hz - az);
    // the ring home stands ahead and to the side of the arrival spot: in view, and never behind you where the camera is
    const [rx, rz] = clearNear(ax + Math.sin(ry) * 5 + Math.cos(ry) * 6, az + Math.cos(ry) * 5 - Math.sin(ry) * 6, 3, [ax, az]);
    arrivals[r] = { x: ax, z: az, ry, ring: { x: rx, z: rz } };
  }
  // the Launchpad's rings, one per other region, round its edge in that region's direction
  for (const r of regionIds) {
    if (r === launchpad.region) continue;
    const [hx, hz] = hearts[r];
    const a = Math.atan2(hx - lpx, hz - lpz);
    launchpad.rings.push({ region: r, x: lpx + Math.sin(a) * (launchpad.r - 2.6), z: lpz + Math.cos(a) * (launchpad.r - 2.6), ry: a });
  }
  launchpad.spawn = { x: lpx, z: lpz, ry: Math.PI };
  // the way into the Sendlands (realm/citadel): a portal of its own on the Kingdom's island, beside the Realm Gate
  const portals = [];
  const realmGate = places.get("realm");
  if (realmGate) {
    const [px, pz] = clearNear(realmGate.x + realmGate.fit + 7, realmGate.z + 3, 3.4, [realmGate.x, realmGate.z]);
    portals.push({ id: "sendlands", x: px, z: pz, ry: Math.atan2(realmGate.x - px, realmGate.z - pz), href: "/citadel", label: "The Sendlands", region: realmGate.region });
  }

  // the whole world's bounds (for the minimap and the fog)
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (const r of regionIds) {
    const g = islands[r];
    bx0 = Math.min(bx0, g.x0);
    bz0 = Math.min(bz0, g.z0);
    bx1 = Math.max(bx1, g.x0 + g.w * g.res);
    bz1 = Math.max(bz1, g.z0 + g.h * g.res);
  }

  return {
    places,
    roads,
    islands,
    bridges,
    launchpad,
    arrivals,
    portals,
    hearts,
    regionIds,
    regions: Object.fromEntries(regionIds.map((r) => [r, { id: r, name: regions?.[r]?.name ?? r, color: regions?.[r]?.color ?? "#c6f000", music: regions?.[r]?.music ?? "title" }])),
    bounds: [bx0, bz0, bx1, bz1],
    field,
    islandAt,
    regionAt,
    to3,
  };
}

/** Fills the field's holes (inside cells not connected to the border's outside): an island has no inner lakes. */
export function fillHoles(f, w, h) {
  const seen = new Uint8Array(w * h);
  const stack = [];
  for (let i = 0; i < w; i++) stack.push(i, (h - 1) * w + i);
  for (let j = 0; j < h; j++) stack.push(j * w, j * w + w - 1);
  while (stack.length) {
    const k = stack.pop();
    if (seen[k] || f[k] < 0) continue;
    seen[k] = 1;
    const i = k % w, j = (k / w) | 0;
    if (i > 0) stack.push(k - 1);
    if (i < w - 1) stack.push(k + 1);
    if (j > 0) stack.push(k - w);
    if (j < h - 1) stack.push(k + w);
  }
  for (let k = 0; k < f.length; k++) if (!seen[k] && f[k] >= 0) f[k] = -0.5;
}

/**
 * Closed contours of the field at `level` (marching squares), as arrays of [x, z],
 * outer loops only (holes are filled), smoothed and simplified. `steep`: the field changes by no more than this from one point to
 * the next (a distance: by their spacing), so where it's far from `level` the points up to there needn't be looked at.
 */
export function contours(g, level = 0, { smooth = 2, tol = 0.25, steep = Infinity } = {}) {
  const { w, h, f, x0, z0, res } = g;
  // the points, each on a side two squares share: its number (+ 1; 0: none yet) kept by that side while the other square can still
  // ask, on the row above, the row below and the sides between them; `next`: which it leads to; `starts`: in the order they lead on
  const pts = [], next = [], starts = [];
  let above = new Int32Array(w), below = new Int32Array(w);
  const side = new Int32Array(w);
  const put = (x, z) => (pts.push([x, z]), next.push(-1), pts.length);
  const across = (row, i, j) => {
    if (row[i]) return row[i] - 1;
    const a = f[j * w + i] - level, b = f[j * w + i + 1] - level, t = a / (a - b);
    return (row[i] = put(x0 + (i + t) * res, z0 + j * res)) - 1;
  };
  const down = (i, j) => {
    if (side[i]) return side[i] - 1;
    const a = f[j * w + i] - level, b = f[(j + 1) * w + i] - level, t = a / (a - b);
    return (side[i] = put(x0 + i * res, z0 + (j + t) * res)) - 1;
  };
  const add = (p, q) => {
    if (next[p] < 0) starts.push(p);
    next[p] = q;
  };
  // a row's turns: whether its first point is inside (1), then each point where the row changes sides, then w
  const look = (at, turns) => {
    let was = (turns[0] = f[at] - level < 0 ? 1 : 0), n = 1;
    for (let i = 0; i < w; ) {
      const v = f[at + i] - level, is = v < 0 ? 1 : 0;
      if (is !== was) (turns[n++] = i), (was = is);
      const sure = Math.round((v < 0 ? -v : v) / steep);
      i += sure > 1 ? sure : 1;
    }
    turns[n] = w;
  };
  let up = new Int32Array(w + 2), low = new Int32Array(w + 2);
  look(0, up);
  for (let j = 0; j < h - 1; j++) {
    let some = false;
    look((j + 1) * w, low);
    for (let i = 0, u = 1, l = 1; i < w - 1; i++) {
      while (up[u] <= i) u++;
      while (low[l] <= i) l++;
      const a = up[0] ^ ((u - 1) & 1), d = low[0] ^ ((l - 1) & 1);
      if (a === d) {
        // (on to the next square that isn't all on one side)
        const t = up[u] < low[l] ? up[u] : low[l];
        if (t >= w) break;
        i = t - 1;
      }
      const code = a | ((up[u] === i + 1 ? a ^ 1 : a) << 1) | ((low[l] === i + 1 ? d ^ 1 : d) << 2) | (d << 3);
      some = true;
      // segments oriented so the inside is on the left
      const T = () => across(above, i, j), B = () => across(below, i, j + 1), L = () => down(i, j), Rr = () => down(i + 1, j);
      switch (code) {
        case 1: add(L(), T()); break;
        case 2: add(T(), Rr()); break;
        case 3: add(L(), Rr()); break;
        case 4: add(Rr(), B()); break;
        case 5: add(L(), T()); add(Rr(), B()); break;
        case 6: add(T(), B()); break;
        case 7: add(L(), B()); break;
        case 8: add(B(), L()); break;
        case 9: add(B(), T()); break;
        case 10: add(T(), Rr()); add(B(), L()); break;
        case 11: add(B(), Rr()); break;
        case 12: add(Rr(), L()); break;
        case 13: add(Rr(), T()); break;
        case 14: add(T(), L()); break;
      }
    }
    [up, low, above, below] = [low, up, below, above];
    below.fill(0);
    if (some) side.fill(0);
  }
  const loops = [];
  const used = new Uint8Array(pts.length);
  for (const start of starts) {
    if (used[start]) continue;
    const loop = [];
    for (let n = 0, cur = start; n < 200000 && cur >= 0 && !used[cur]; n++) {
      used[cur] = 1;
      loop.push(pts[cur]);
      cur = next[cur];
    }
    if (loop.length < 8) continue;
    let out = loop;
    for (let s = 0; s < smooth; s++) out = chaikin(out);
    out = simplify(out, tol);
    if (Math.abs(area(out)) > 30) loops.push(out);
  }
  return loops;
}

const area = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
};
function chaikin(p) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  return out;
}
/** Radial-distance then Douglas-Peucker-lite: drops points that sit within tol of the line through their neighbours. */
function simplify(p, tol) {
  let out = p;
  for (let pass = 0; pass < 3; pass++) {
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const a = next.length ? next[next.length - 1] : out[out.length - 1], b = out[i], c = out[(i + 1) % out.length];
      const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz) || 1;
      const off = Math.abs((b[0] - a[0]) * dz - (b[1] - a[1]) * dx) / L;
      if (off > tol || L > 6) next.push(b);
    }
    if (next.length === out.length || next.length < 8) break;
    out = next;
  }
  return out;
}
export { area as loopArea };
