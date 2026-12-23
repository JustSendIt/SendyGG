// The Sendlands' ground height (layout 2), pure maths shared by the client (the streamed ground, the player's feet) and
// the server and tests: heightAt(x, y) in metres above the sea's datum, at geo.js's metres (x east, y south).
//
// Each region has its own country, from the Universe's own noise (js/meta/terrain.js ridged and eroded):
// Genesis Meadows rolls, Whisperwood is hills, Hashrock and the Spires are broken rock, the Ruins and the Void stand
// in mesas, the Dunes ripple, the Mire lies flat and wet, Greed Peaks are real mountains, the Reef slopes to the sea.
// Borders blend over a few hundred metres, along the same wandering lines geo.js's regionAt draws. Then the land is
// carved: the sea all round (and the Reef's bay), the lakes in their basins, the rivers in valleys running downhill
// to the sea, Bridgewater Gorge's chasm, the Void's rifts (no ground at all), and flattened where people built: the
// Citadel's plateau, the roads and the paths between the villages, villages, camps (a lair's wider), sites, the ruins
// and watchtowers, and the farm plots.
//
// Speed: a coarse index (INDEX_CELL metres) lists the carves that reach each cell, so a call only weighs what's near.
import * as G from './geo.js';
import { eroded, noised, ridged, smooth } from '../../js/meta/terrain.js';
import { lerp } from '../../js/helpers.js';

const { LAND, K, REGIONS, REGION, LAKES, RIVERS, RIFTS, ROADS, GORGE, SITES } = G;
const [CX, CY] = LAND.center;
/** The sea's surface (the Universe's own water level, so its water material fits). */
export const SEA_Y = -2.2;
/** The Citadel's plateau. */
export const TOWN_Y = 14;
/** Below this there's no ground (the rifts, past the edge). */
export const VOID_Y = -400;

/* ---------- each region's country ---------- */
// base: the ground's mean height; amp: its relief; f: features per metre; kind: how it's shaped
const BIOME = {
  citadel: { base: TOWN_Y, amp: 4, f: 1 / 300, kind: 'rolling' },
  meadows: { base: 12, amp: 14, f: 1 / 520, kind: 'rolling' },
  whisperwood: { base: 18, amp: 34, f: 1 / 380, kind: 'hills' },
  lakes: { base: 10, amp: 16, f: 1 / 560, kind: 'rolling' },
  hashrock: { base: 22, amp: 60, f: 1 / 300, kind: 'rocky' },
  gorge: { base: 34, amp: 46, f: 1 / 360, kind: 'hills' },
  ruins: { base: 26, amp: 30, f: 1 / 420, kind: 'mesa' },
  dunes: { base: 16, amp: 24, f: 1 / 170, kind: 'dunes' },
  spires: { base: 36, amp: 80, f: 1 / 260, kind: 'rocky' },
  peaks: { base: 70, amp: 320, f: 1 / 760, kind: 'mountain' },
  mire: { base: 4, amp: 3, f: 1 / 260, kind: 'flat' },
  reef: { base: 8, amp: 10, f: 1 / 380, kind: 'rolling' },
  void: { base: 30, amp: 44, f: 1 / 340, kind: 'mesa' },
};
const SEEDS = Object.fromEntries(REGIONS.map((r, i) => [r.id, 401 + i * 13]));

function country(id, x, y) {
  const B = BIOME[id], s = SEEDS[id], px = x * B.f, py = y * B.f;
  switch (B.kind) {
    case 'rolling': return B.base + B.amp * (eroded(px, py, s, 4) * 2 - 0.55);
    case 'hills': return B.base + B.amp * Math.pow(Math.max(0, eroded(px, py, s, 5) * 1.6 - 0.15), 1.25);
    case 'rocky': return B.base + B.amp * Math.pow(Math.max(0, 0.75 * ridged(px, py, s, 4) + 0.35 * eroded(px * 1.7, py * 1.7, s, 3) - 0.2), 1.3);
    case 'mesa': { // terraces: flat tops, steep steps
      const v = Math.max(0, eroded(px, py, s, 4) * 1.5 - 0.1) * 4, step = Math.floor(v), t = v - step;
      return B.base + (B.amp / 4) * (step + smooth(0.7, 0.95, t));
    }
    case 'dunes': { // long ripples across the wind (from the west), bending with a slow field
      const bend = noised(px * 0.21, py * 0.21, s)[0] * 6, wave = 0.5 + 0.5 * Math.sin(px * 2.2 + bend + py * 0.35);
      return B.base + B.amp * (0.25 + 0.55 * wave * wave + 0.3 * (eroded(px * 0.4, py * 0.4, s, 3) - 0.5));
    }
    case 'mountain': { // the higher, the further out: foothills at the ring's inner edge, real peaks at the rim
      const out = smooth(LAND.ring2, LAND.rimR - 200, G.dist(x, y)), massif = smooth(0.15, 0.85, noised(px * 0.35 + 17.3, py * 0.35 - 4.1, s + 90)[0]);
      return B.base + B.amp * (0.15 + 0.85 * out) * (0.3 + 0.7 * massif) * Math.pow(Math.max(0, 0.78 * ridged(px, py, s) + 0.42 * eroded(px * 1.7, py * 1.7, s)), 1.18);
    }
    default: return B.base + B.amp * (noised(px, py, s)[0] - 0.5); // flat
  }
}

/* ---------- blending: the same wandering lines as geo.js's ringAt / regionAt ---------- */
const RING_EDGE = [LAND.ring1, LAND.ring2], RING_BLEND = 260, ANG_BLEND = 11; // metres across a ring's edge, degrees across a sector's
const angIn = (a, from, to) => (from <= to ? a >= from && a < to : a >= from || a < to);
/** How far (degrees, ≥ 0) `a` is inside the sector [from, to) (negative: outside). */
function inside(a, from, to) {
  const span = ((to - from + 360) % 360) || 360, d = (a - from + 360) % 360;
  return d < span ? Math.min(d, span - d) : -Math.min(d - span, 360 - d);
}
const BY_RING = [1, 2, 3].map((ring) => REGIONS.filter((R) => R.ring === ring));
/** The raw country at (x, y): the regions near it, each weighed by how far inside it the point is. */
export function countryAt(x, y) {
  const r = G.dist(x, y) + G.noise(x, y, 23 * K, 7) * 6 * K, a = (G.bearing(x, y) + G.noise(x, y, 31 * K, 11) * 9 + 360) % 360;
  let h = 0, wsum = 0;
  for (let ring = 1; ring <= 3; ring++) {
    const lo = RING_EDGE[ring - 2], hi = RING_EDGE[ring - 1]; // (ring 1 has no inner edge, ring 3 no outer)
    const wr = (ring === 1 ? 1 : smooth(lo - RING_BLEND / 2, lo + RING_BLEND / 2, r)) * (ring === 3 ? 1 : 1 - smooth(hi - RING_BLEND / 2, hi + RING_BLEND / 2, r));
    if (wr < 1e-3) continue;
    for (const R of BY_RING[ring - 1]) {
      const wa = smooth(-ANG_BLEND, ANG_BLEND, inside(a, R.from, R.to % 360));
      if (wa < 1e-3) continue;
      const w = wr * wa;
      h += w * country(R.id, x, y);
      wsum += w;
    }
  }
  return wsum > 0 ? h / wsum : BIOME.meadows.base;
}

/* ---------- the carves ---------- */
const segParam = (px, py, ax, ay, bx, by) => {
  const vx = bx - ax, vy = by - ay;
  return Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
};
/** Nearest point on a polyline: { d, i, t } (segment i, along it t). */
function nearestOn(px, py, pts) {
  let best = { d: Infinity, i: 0, t: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], t = segParam(px, py, ax, ay, bx, by), d = Math.hypot(px - ax - (bx - ax) * t, py - ay - (by - ay) * t);
    if (d < best.d) best = { d, i, t };
  }
  return best;
}
// lakes sit a little under the lowest of their shore; rivers run downhill from source to mouth
const LAKE_LEVEL = new Map(), LAKE_DEPTH = { lake: 9, pond: 3, oasis: 3, bog: 0.8, lava: 2 };
for (const L of LAKES) {
  let low = Infinity;
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; low = Math.min(low, countryAt(L.cx + Math.cos(a) * L.rx * 1.2, L.cy + Math.sin(a) * L.ry * 1.2)); }
  LAKE_LEVEL.set(L.id, Math.max(SEA_Y + 1.5, low - 1.6));
}
const RIVER_LEVEL = new Map();
for (const R of RIVERS) {
  // from its source down to its mouth (the gorge into the Deep Pool, the outflow to the sea, the brook between two
  // pools): a steady fall, never above the country it runs through, never uphill
  const into = { gorge: LAKE_LEVEL.get('deep'), outflow: SEA_Y, brook: LAKE_LEVEL.get('stable') }[R.id];
  const from = R.id === 'outflow' ? LAKE_LEVEL.get('deep') : R.id === 'brook' ? LAKE_LEVEL.get('shallow') : countryAt(...R.pts[0]) - 3;
  let run = 0; const len = R.pts.map((p, i) => (i ? (run += Math.hypot(p[0] - R.pts[i - 1][0], p[1] - R.pts[i - 1][1])) : 0));
  const lv = R.pts.map(([x, y], i) => Math.min(countryAt(x, y) - 3, lerp(from, into, len[i] / run)));
  lv[0] = Math.min(lv[0], from); lv[lv.length - 1] = into;
  for (let i = 1; i < lv.length; i++) lv[i] = Math.min(lv[i], lv[i - 1] - 0.2);
  RIVER_LEVEL.set(R.id, lv);
}
/** The river's surface at its nearest point. */
const riverLevel = (R, n) => { const lv = RIVER_LEVEL.get(R.id); return lerp(lv[n.i], lv[n.i + 1], n.t); };
const inGorge = (R, n) => R.id === GORGE.river && n.i >= GORGE.from && n.i < GORGE.to;

/* ---------- the index: which carves reach each cell ---------- */
const INDEX_CELL = 256, IW = Math.ceil(LAND.size[0] / INDEX_CELL) + 1;
const index = new Map();
const addBox = (x0, y0, x1, y1, item) => {
  for (let j = Math.floor(y0 / INDEX_CELL); j <= Math.floor(y1 / INDEX_CELL); j++) for (let i = Math.floor(x0 / INDEX_CELL); i <= Math.floor(x1 / INDEX_CELL); i++) {
    const k = j * IW + i;
    (index.get(k) ?? index.set(k, []).get(k)).push(item);
  }
};
const RIVER_VALLEY = 90, ROAD_BLEND = 16, PATH_BLEND = 10, LAKE_BLEND = 1.7;
for (const L of LAKES) addBox(L.cx - L.rx * LAKE_BLEND, L.cy - L.ry * LAKE_BLEND, L.cx + L.rx * LAKE_BLEND, L.cy + L.ry * LAKE_BLEND, { lake: L });
for (const R of RIVERS) for (let i = 0; i < R.pts.length - 1; i++) {
  const pad = (R.id === GORGE.river ? GORGE.half + 60 : 0) + R.w / 2 + RIVER_VALLEY, [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1];
  addBox(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { river: R });
}
for (const f of RIFTS) addBox(f.cx - f.rx - 40, f.cy - f.ry - 40, f.cx + f.rx + 40, f.cy + f.ry + 40, { rift: f });
for (const R of ROADS) if (R.pts && !R.path) for (let i = 0; i < R.pts.length - 1; i++) {
  const pad = R.w / 2 + ROAD_BLEND, [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1];
  addBox(Math.min(ax, bx) - pad, Math.min(ay, by) - pad, Math.max(ax, bx) + pad, Math.max(ay, by) + pad, { road: R });
}
// the paths (geo.js PATHS, in ROADS): one item a path a cell, naming the segments that reach it (a path is long: never
// all of it looked at for one point)
for (const R of ROADS) if (R.path) {
  const cells = new Map(), pad = R.w / 2 + PATH_BLEND;
  for (let i = 0; i < R.pts.length - 1; i++) {
    const [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1];
    for (let j = Math.floor((Math.min(ay, by) - pad) / INDEX_CELL); j <= Math.floor((Math.max(ay, by) + pad) / INDEX_CELL); j++) for (let k = Math.floor((Math.min(ax, bx) - pad) / INDEX_CELL); k <= Math.floor((Math.max(ax, bx) + pad) / INDEX_CELL); k++) {
      const key = j * IW + k;
      (cells.get(key) ?? cells.set(key, []).get(key)).push(i);
    }
  }
  for (const [key, segs] of cells) (index.get(key) ?? index.set(key, []).get(key)).push({ path: R, segs });
}
// flats: where people built (radius, then the blend out); the town's own sites stand on its plateau already
const FLAT = { villages: [G.VILLAGE_R, 50], camps: [14, 20], beacons: [6, 10], shrines: [7, 10], waystones: [6, 10], posts: [16, 18], merchants: [10, 14], ruins: [20, 16], towers: [9, 12], nodes: [0, 0] };
const LAIR_FLAT = [26, 20]; // (a lair: its camp's ground and the ring of its boss's art round it, js/meta/land/landmarks.js)
const LAIR_IDS = new Set(Object.values(G.LAIRS));
// the later sites' flats and the lairs' are laid again after the beaches (a Reef village's ground stands above the sand,
// level; geo.js keeps them off every other carve)
const LATE = (s) => G.LATER_IDS.has(s.id) || LAIR_IDS.has(s.id);
for (const [kind, [r0, b0]] of Object.entries(FLAT)) if (r0) for (const s of SITES[kind] ?? []) {
  if (s.region === 'citadel' || s.village) continue; // (a village's waystone stands on its village's flat)
  const [r, b] = kind === 'camps' && LAIR_IDS.has(s.id) ? LAIR_FLAT : [r0, b0];
  addBox(s.x - r - b, s.y - r - b, s.x + r + b, s.y + r + b, { flat: s, r, b, late: LATE(s) });
}
{ const P = SITES.plots, x0 = Math.min(...P.map((p) => p.x)), y0 = Math.min(...P.map((p) => p.y)), x1 = Math.max(...P.map((p) => p.x + p.w)), y1 = Math.max(...P.map((p) => p.y + p.h));
  const farm = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  addBox(x0 - 40, y0 - 40, x1 + 40, y1 + 40, { flat: farm, r: Math.hypot(x1 - x0, y1 - y0) / 2 + 6, b: 24 }); }
{ const A = G.ASCENDANT; addBox(A.at[0] - 60, A.at[1] - 60, A.at[0] + 60, A.at[1] + 60, { flat: { x: A.at[0], y: A.at[1] }, r: 24, b: 30 }); }
const NONE = [], RING_ROADS = ROADS.filter((R) => !R.pts);
const near = (x, y) => index.get(Math.floor(y / INDEX_CELL) * IW + Math.floor(x / INDEX_CELL)) ?? NONE;
// a flat's level: its middle's own country (memoised per flat)
const flatLevel = new Map();
const levelOf = (o) => { let v = flatLevel.get(o); if (v === undefined) flatLevel.set(o, (v = countryAt(o.x, o.y))); return v; };

/* ---------- the shore: the sea all round past the rim, and the Reef's bay ---------- */
const SHORE_RIM = LAND.rimR + 2 * K;
/** Metres past the shoreline (positive: out to sea), along geo.js seaAt's own line. */
function pastShore(x, y) {
  if (y < CY + 40 * K) return -Infinity; // (geo.js seaAt: no sea north of this line; the north ends at the edge)
  const a = G.bearing(x, y), r = G.dist(x, y) + G.noise(x, y, 17 * K, 3) * 5 * K;
  let s = r - SHORE_RIM;
  if (angIn(a, 128, 232)) s = Math.max(s, r - (141 - 6 * Math.cos(((a - 180) * Math.PI) / 52)) * K);
  return s;
}

/** The ground's height at (x, y), metres. */
export function heightAt(x, y) {
  let h = countryAt(x, y);
  // the Citadel stands on its plateau; its fields ease up to it
  const dc = G.dist(x, y), town = 1 - smooth(LAND.wallR + 30, LAND.wallR + 320, dc);
  if (town > 0) h = lerp(h, TOWN_Y, town);
  for (const it of near(x, y)) {
    if (it.flat) {
      const d = Math.hypot(x - it.flat.x, y - it.flat.y);
      if (d < it.r + it.b) h = lerp(levelOf(it.flat), h, smooth(it.r, it.r + it.b, d));
    } else if (it.path) { // a path: level across, following the country along its line
      const P = it.path.pts, hw = it.path.w / 2;
      let bd = Infinity, bx = 0, by = 0;
      for (const i of it.segs) {
        const [ax, ay] = P[i], [cx, cy] = P[i + 1], t = segParam(x, y, ax, ay, cx, cy), px = ax + (cx - ax) * t, py = ay + (cy - ay) * t, d = Math.hypot(x - px, y - py);
        if (d < bd) (bd = d), (bx = px), (by = py);
      }
      if (bd < hw + PATH_BLEND) h = lerp(countryAt(bx, by), h, smooth(hw + 0.6, hw + PATH_BLEND, bd));
    } else if (it.road) {
      const n = nearestOn(x, y, it.road.pts), hw = it.road.w / 2;
      if (n.d < hw + ROAD_BLEND) {
        const [ax, ay] = it.road.pts[n.i], [bx, by] = it.road.pts[n.i + 1], px = ax + (bx - ax) * n.t, py = ay + (by - ay) * n.t;
        const lvl = G.dist(px, py) < LAND.wallR + 320 ? lerp(countryAt(px, py), TOWN_Y, 1 - smooth(LAND.wallR + 30, LAND.wallR + 320, G.dist(px, py))) : countryAt(px, py);
        h = lerp(lvl, h, smooth(hw + 1, hw + ROAD_BLEND, n.d));
      }
    }
  }
  // the ring roads: flattened across, following the country along them
  for (const R of RING_ROADS) {
    const d = Math.abs(dc - R.ring), hw = R.w / 2;
    if (d < hw + ROAD_BLEND) { const s = R.ring / (dc || 1), lvl = countryAt(CX + (x - CX) * s, CY + (y - CY) * s); h = lerp(lvl, h, smooth(hw + 1, hw + ROAD_BLEND, d)); }
  }
  // water: valleys and channels, basins, the gorge, the rifts
  for (const it of near(x, y)) {
    if (it.river) {
      const R = it.river, n = nearestOn(x, y, R.pts), lv = riverLevel(R, n), hw = R.w / 2;
      if (inGorge(R, n)) { // the chasm: sheer walls from its rims (raised to GORGE.depth over the water) down to it
        const wall = GORGE.half, rim = Math.max(h, lv + GORGE.depth);
        if (n.d < wall) h = n.d < hw ? lv - 3 * (1 - (n.d / hw) ** 2) : lv + 0.6 + (n.d - hw) * 0.35 + 0.1 * smooth(wall - 3, wall, n.d) * (rim - lv);
        else h = lerp(rim, h, smooth(wall + 8, wall + 60, n.d));
        continue;
      }
      if (n.d < hw) h = Math.min(h, lv - 2.6 * (1 - (n.d / hw) ** 2));
      else if (n.d < hw + RIVER_VALLEY) h = Math.min(h, lerp(lv + 0.7 + (n.d - hw) * 0.12, h, smooth(hw, hw + RIVER_VALLEY, n.d)));
    } else if (it.lake) {
      const L = it.lake, q = Math.sqrt(((x - L.cx) / L.rx) ** 2 + ((y - L.cy) / L.ry) ** 2), lv = LAKE_LEVEL.get(L.id);
      if (q < 1) h = Math.min(h, lv - LAKE_DEPTH[L.kind] * (1 - q * q));
      else if (q < LAKE_BLEND) h = Math.min(h, lerp(lv + 0.9, h, smooth(1, LAKE_BLEND, q)));
    } else if (it.rift) {
      const f = it.rift, q = Math.sqrt(((x - f.cx) / f.rx) ** 2 + ((y - f.cy) / f.ry) ** 2);
      if (q < 1) h = VOID_Y;
    }
  }
  // the sea: beaches down to the water, then the sea floor
  const s = pastShore(x, y);
  if (s >= 0) h = Math.min(h, Math.max(SEA_Y - 30, SEA_Y + 1.2 - s * 0.12)); // down under the waterline, 10 m out
  else if (s > -140) { // the beach (and over it, a later site's flat again: never below the sand's top)
    h = lerp(h, Math.min(h, SEA_Y + 1.2 - s * 0.06), smooth(-140, -20, s));
    if (h > VOID_Y + 1) for (const it of near(x, y)) if (it.late) { const d = Math.hypot(x - it.flat.x, y - it.flat.y); if (d < it.r + it.b) h = lerp(Math.max(levelOf(it.flat), SEA_Y + 1.8), h, smooth(it.r, it.r + it.b, d)); }
  }
  // the land's edge: mountains where the ground ends (geo.js blockedAt 'edge'), fading into the sea in the south
  const out = smooth(LAND.rimR + G.EDGE_PAST - 160, LAND.rimR + G.EDGE_PAST + 260, dc), north = 1 - smooth(CY + 40 * K - 200, CY + 40 * K + 700, y);
  if (out > 0 && north > 0) h = Math.max(h, lerp(h, 260 + 520 * Math.pow(Math.max(0, 0.8 * ridged(x / 900, y / 900, 977) + 0.3 * eroded(x / 500, y / 500, 979, 4)), 1.15), out * north));
  for (const e of G.ISLES) { // the Reef's isles rise out of the bay
    const q = Math.sqrt(((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2);
    if (q < 1) h = Math.max(h, SEA_Y + 1.6 + 7 * (1 - q * q)); // a beach all round, a hump in the middle
    else if (q < 1.3) h = Math.max(h, lerp(SEA_Y + 1.6, h, smooth(1, 1.3, q)));
  }
  return h;
}
/** The water's surface at (x, y) if there's water there (geo.js waterAt), else null. */
export function waterLevelAt(x, y) {
  const w = G.waterAt(x, y);
  if (!w) return null;
  if (w === 'sea') return SEA_Y;
  for (const L of LAKES) if (((x - L.cx) / L.rx) ** 2 + ((y - L.cy) / L.ry) ** 2 <= 1) return LAKE_LEVEL.get(L.id);
  for (const R of RIVERS) { const n = nearestOn(x, y, R.pts); if (n.d < R.w / 2) return riverLevel(R, n); }
  return SEA_Y;
}
export { LAKE_LEVEL, RIVER_LEVEL };
