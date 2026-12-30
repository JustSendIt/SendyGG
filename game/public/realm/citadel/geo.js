// The Sendlands' shape (SPEC.md "The land"): the one source of truth for where everything is, shared by the client
// (land.js paints it, the systems use it) and the server (game/meta/citadel.mjs checks every Proof of Play act
// against it). Pure maths, no DOM, no three.js: Node imports it as it is.
//
// Coordinates are metres: x east, y south (a map row); 3D puts x on x and y on z (one metre is one unit, the Universe's
// own scale: a Sendling is 1.8 m). The land is LAND.size metres square (8.8 km, ten times the Universe's walkable
// ground) with the Citadel in the middle. Layout 2 (2026-12-02): the first land was 320 m square; everything outside
// the walls was authored on that map and is placed here by O() (×K about the centre), the town by T (×TOWN), and
// widths (rivers, roads, gates, spans) are their own real sizes. fromLayout1() moves a layout-1 position. Where a tile is (its region, ring, safety, PvP) comes from its distance and bearing
// from the centre, both nudged by a smooth noise so borders wander like real country. Bearings are degrees clockwise
// from north (up the map, -y).
//
//   regionAt(x, y) → region id      isSafe(x, y)  inside the Citadel's walls     isPvp(x, y)  in the outer rim
//   waterAt(x, y) → null | 'lake' | 'river' | 'sea' | 'bog' | 'lava' | 'oasis' | 'pond'
//   blockedAt(x, y) → null | 'wall' | 'chasm' | 'void' | 'edge'   (water is separate: lakes are fished from the shore)
//   roadAt(x, y) → road width there, or 0          SITES: every node, beacon, shrine… with a stable id
//   ANCHORS: the Citadel's buildings and NPC spots  levelAt(x, y): the monster level there
import { smoothT as fade } from "../../js/helpers.js";

/** Layout 2's scales: K for the land outside the walls (the first map's tiles), TOWN for inside them. */
export const K = 27.5, TOWN = 5.4, LAYOUT = 2;
export const LAND = { size: [8800, 8800], center: [4400, 4400], wallR: 24 * TOWN, ring1: 84 * K, ring2: 128 * K, rimR: 156 * K };
const [CX, CY] = LAND.center;
/** A point authored on the first (320-tile) map, placed in metres: ×K about the centre. */
export const O = (x, y) => [CX + (x - 160) * K, CY + (y - 160) * K];
const OE = (e) => { const [cx, cy] = O(e.cx, e.cy); return { ...e, cx, cy, rx: e.rx * K, ry: e.ry * K }; };
/** A layout-1 position (the 320 m land) in layout 2: inside the old walls (the same octagon, 24 m to a face) by TOWN
 *  about the centre, outside by K. */
export function fromLayout1(x, y) {
  const dx = x - 160, dy = y - 160;
  let inside = true;
  for (let i = 0; i < 8 && inside; i++) { const a = (i * Math.PI) / 4; inside = dx * Math.sin(a) - dy * Math.cos(a) <= 24; }
  const s = inside ? TOWN : K;
  return [Math.round((CX + dx * s) * 10) / 10, Math.round((CY + dy * s) * 10) / 10];
}
/** Is (x, y) a layout-1 position? (the first land's 320 m square: in layout 2 that corner is far past the edge, where
 *  nobody can stand, so a position there can only be an old one) */
export const isLayout1 = (x, y) => x <= 330 && y <= 330;

/* ---------- noise (deterministic: the same on every machine) ---------- */
export function hash(x, y, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1013904223)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise in [-1, 1] with features `scale` metres across. */
export function noise(x, y, scale, s = 0) {
  const fx = x / scale, fy = y / scale, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fade(fx - x0), ty = fade(fy - y0);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty) * 2 - 1;
}
/** A seeded random stream (for laying out sites). */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/* ---------- polar helpers ---------- */
export const dist = (x, y) => Math.hypot(x - CX, y - CY);
/** Bearing in degrees, 0 = north (up the map), clockwise, in [0, 360). */
export function bearing(x, y) {
  const a = (Math.atan2(x - CX, -(y - CY)) * 180) / Math.PI;
  return (a + 360) % 360;
}
/** The point at bearing `deg` and `r` metres from the centre. */
export function polar(deg, r) {
  const a = (deg * Math.PI) / 180;
  return [CX + Math.sin(a) * r, CY - Math.cos(a) * r];
}
const angIn = (a, from, to) => (from <= to ? a >= from && a < to : a >= from || a < to);

/* ---------- the Citadel's walls: an octagon, a gate in each of the four straight sides facing N, E, S, W ---------- */
const OCT = Array.from({ length: 8 }, (_, i) => polar(22.5 + i * 45, LAND.wallR / Math.cos(Math.PI / 8)));
/** The octagon's corners (metres), clockwise from north-north-east. */
export const WALL = OCT;
/** How far inside the walls (metres; negative = outside): the octagon's inradius minus the tile's distance along the
 *  nearest face normal. */
export function insideWall(x, y) {
  const dx = x - CX, dy = y - CY;
  let worst = Infinity;
  for (let i = 0; i < 8; i++) worst = Math.min(worst, LAND.wallR - (dx * FACE_X[i] - dy * FACE_Y[i]));
  return worst;
}
const FACE_X = Array.from({ length: 8 }, (_, i) => Math.sin((i * Math.PI) / 4)), FACE_Y = Array.from({ length: 8 }, (_, i) => Math.cos((i * Math.PI) / 4)); // face normals point N, NE, E, … (0 = north)
export const GATES = [
  { id: 'north', at: [CX, CY - LAND.wallR], dir: 0 },
  { id: 'east', at: [CX + LAND.wallR, CY], dir: 90 },
  { id: 'south', at: [CX, CY + LAND.wallR], dir: 180 },
  { id: 'west', at: [CX - LAND.wallR, CY], dir: 270 },
];
export const GATE_HALF = 6; // a gate's opening is 12 m wide
export const WALL_THICK = 3;
/** Inside the walls = safe. The gate's own tiles count as inside. */
export const isSafe = (x, y) => insideWall(x, y) > 0;

/* ---------- regions ---------- */
// ring 1: four quarters facing N/E/S/W; ring 2: four quarters facing the diagonals; the rim: N/E/S/W again
export const REGIONS = [
  { id: 'citadel', ring: 0 },
  { id: 'whisperwood', ring: 1, from: 315, to: 45 },
  { id: 'lakes', ring: 1, from: 45, to: 135 },
  { id: 'meadows', ring: 1, from: 135, to: 225 },
  { id: 'hashrock', ring: 1, from: 225, to: 315 },
  { id: 'gorge', ring: 2, from: 0, to: 90 },
  { id: 'ruins', ring: 2, from: 90, to: 180 },
  { id: 'dunes', ring: 2, from: 180, to: 270 },
  { id: 'spires', ring: 2, from: 270, to: 360 },
  { id: 'peaks', ring: 3, from: 315, to: 45 },
  { id: 'mire', ring: 3, from: 45, to: 135 },
  { id: 'reef', ring: 3, from: 135, to: 225 },
  { id: 'void', ring: 3, from: 225, to: 315 },
];
export const REGION = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
/** The ring a point is in: 0 the Citadel (inside the walls), 1, 2, or 3 (the rim). Borders wander ±165 m. */
export function ringAt(x, y) {
  if (isSafe(x, y)) return 0;
  const r = dist(x, y) + noise(x, y, 23 * K, 7) * 6 * K;
  return r < LAND.ring1 ? 1 : r < LAND.ring2 ? 2 : 3;
}
/** The region a tile is in. Sector borders wander ±9°. */
export function regionAt(x, y) {
  const ring = ringAt(x, y);
  if (!ring) return 'citadel';
  const a = (bearing(x, y) + noise(x, y, 31 * K, 11) * 9 + 360) % 360;
  for (const R of REGIONS) if (R.ring === ring && angIn(a, R.from, R.to % 360)) return R.id;
  return REGIONS.find((R) => R.ring === ring).id;
}
/** The outer rim is where players can fight each other (owner, 2026-11-29). */
export const isPvp = (x, y) => ringAt(x, y) === 3;

/** Each region's monster levels, lowest at its inner edge, highest at its outer (catalogue regions[].levels). */
export const LEVELS = {
  citadel: [1, 1], whisperwood: [10, 35], lakes: [1, 30], meadows: [1, 20], hashrock: [1, 30],
  gorge: [20, 50], ruins: [40, 65], dunes: [25, 55], spires: [30, 60],
  peaks: [70, 90], mire: [60, 80], reef: [70, 95], void: [85, 99],
};
const RING_BAND = [[0, LAND.wallR], [LAND.wallR, LAND.ring1], [LAND.ring1, LAND.ring2], [LAND.ring2, LAND.rimR]];
/** The monster level at a tile: the region's band, by how far out the tile is within its ring. */
export function levelAt(x, y) {
  const id = regionAt(x, y), [lo, hi] = LEVELS[id], [r0, r1] = RING_BAND[REGION[id].ring];
  const t = Math.max(0, Math.min(1, (dist(x, y) - r0) / (r1 - r0)));
  return Math.round(lo + (hi - lo) * t);
}

/* ---------- water, chasms, the edge ---------- */
// Lakes, ponds and lava are ellipses; rivers are polylines with a width (metres; authored on the first map, O()).
export const LAKES = [
  // Liquidity Lakes: three pools, each deeper than the last (the fishing tiers there)
  { id: 'shallow', kind: 'lake', cx: 206, cy: 148, rx: 7, ry: 5, depth: 1, name: 'The Shallow Pool' },
  { id: 'stable', kind: 'lake', cx: 222, cy: 172, rx: 9, ry: 6, depth: 2, name: 'The Stable Pool' },
  { id: 'deep', kind: 'lake', cx: 236, cy: 147, rx: 8, ry: 8, depth: 3, name: 'The Deep Pool' },
  // Genesis Meadows' irrigation pond, the Dunes' oasis, the Mire's bogs, Greed Peaks' lava
  { id: 'millpond', kind: 'pond', cx: 146, cy: 214, rx: 4, ry: 3 },
  { id: 'oasis', kind: 'oasis', cx: 88, cy: 236, rx: 6, ry: 4, name: 'The Last Oasis' },
  { id: 'bog1', kind: 'bog', cx: 292, cy: 128, rx: 7, ry: 5 }, { id: 'bog2', kind: 'bog', cx: 300, cy: 162, rx: 6, ry: 8 },
  { id: 'bog3', kind: 'bog', cx: 288, cy: 196, rx: 8, ry: 5 },
  { id: 'lava1', kind: 'lava', cx: 150, cy: 18, rx: 6, ry: 4 }, { id: 'lava2', kind: 'lava', cx: 184, cy: 24, rx: 5, ry: 3 },
  { id: 'lava3', kind: 'lava', cx: 120, cy: 30, rx: 4, ry: 3 },
].map(OE);
export const RIVERS = [
  // from the snows of Greed Peaks down Bridgewater Gorge into the Deep Pool, then out past the Ruins to the sea
  { id: 'gorge', w: 22, pts: [[214, 14], [218, 40], [226, 64], [240, 88], [250, 110], [246, 130], [238, 140]] },
  { id: 'outflow', w: 18, pts: [[242, 154], [252, 168], [262, 190], [266, 214], [258, 240], [244, 262], [226, 282], [204, 296]] },
  { id: 'brook', w: 8, pts: [[208, 154], [214, 164], [220, 166]] }, // Shallow to Stable
].map((R) => ({ ...R, pts: R.pts.map(([x, y]) => O(x, y)) }));
// Bridgewater Gorge: the river runs in a chasm there; you cross at the bridge sites or the ford
export const GORGE = { river: 'gorge', from: 1, to: 5, half: 34, depth: 70 }; // pts[1..5] of the gorge river, chasm half-width and depth (m)
// The Void Edge's rifts: no ground at all
export const RIFTS = [
  { cx: 26, cy: 120, rx: 8, ry: 14 }, { cx: 18, cy: 196, rx: 10, ry: 9 }, { cx: 44, cy: 160, rx: 4, ry: 6 }, { cx: 36, cy: 92, rx: 6, ry: 5 },
].map(OE);

function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}
export function lineDist(px, py, pts, from = 0, to = pts.length - 1) {
  let d = Infinity;
  for (let i = from; i < to; i++) d = Math.min(d, segDist(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return d;
}
/** A line's box, `reach` metres round it and one more: whoever is outside is farther from the line than that, unmeasured. */
function boxRound(pts, reach) {
  const b = [Infinity, Infinity, -Infinity, -Infinity], r = reach + 1;
  for (const [x, y] of pts) (b[0] = Math.min(b[0], x - r)), (b[1] = Math.min(b[1], y - r)), (b[2] = Math.max(b[2], x + r)), (b[3] = Math.max(b[3], y + r));
  return b;
}
const inBox = (x, y, b) => x > b[0] && x < b[2] && y > b[1] && y < b[3];
const RIVER_BOX = RIVERS.map((R) => boxRound(R.pts, R.w / 2)), CHASM = RIVERS.find((R) => R.id === GORGE.river), CHASM_BOX = boxRound(CHASM.pts.slice(GORGE.from, GORGE.to + 1), GORGE.half);
const inEllipse = (x, y, e, grow = 0) => ((x - e.cx) / (e.rx + grow)) ** 2 + ((y - e.cy) / (e.ry + grow)) ** 2 <= 1;

/** The sea: the south rim beyond the Reef's shore, and every tile past the land's edge in the south. */
export function seaAt(x, y) {
  if (y < CY + 40 * K) return false;
  const a = bearing(x, y), r = dist(x, y) + noise(x, y, 17 * K, 3) * 5 * K;
  return (angIn(a, 128, 232) && r > (141 - 6 * Math.cos(((a - 180) * Math.PI) / 52)) * K) || r > LAND.rimR + 2 * K;
}
// Reef islands rise out of the sea
export const ISLES = [{ cx: 160, cy: 304, rx: 7, ry: 4 }, { cx: 128, cy: 296, rx: 4, ry: 3 }, { cx: 196, cy: 300, rx: 5, ry: 3 }].map(OE);

/** What water a tile is, if any. */
export function waterAt(x, y) {
  for (const L of LAKES) if (inEllipse(x, y, L)) return L.kind;
  for (let i = 0; i < RIVERS.length; i++) if (inBox(x, y, RIVER_BOX[i]) && lineDist(x, y, RIVERS[i].pts) < RIVERS[i].w / 2) return 'river';
  if (seaAt(x, y) && !ISLES.some((e) => inEllipse(x, y, e))) return 'sea';
  return null;
}
/** Can't stand here: the Citadel's wall (gates excepted), a chasm, a rift, past the land's edge. */
export function blockedAt(x, y) {
  const d = insideWall(x, y);
  if (d > -WALL_THICK / 2 && d < WALL_THICK / 2 && !GATES.some((g) => Math.hypot(x - g.at[0], y - g.at[1]) < GATE_HALF)) return 'wall';
  const r = dist(x, y);
  if (r > LAND.rimR + EDGE_PAST && !seaAt(x, y)) return 'edge';
  if (x < 30 || y < 30 || x > LAND.size[0] - 30 || y > LAND.size[1] - 30) return 'edge';
  for (const f of RIFTS) if (inEllipse(x, y, f)) return 'void';
  if (inBox(x, y, CHASM_BOX) && lineDist(x, y, CHASM.pts, GORGE.from, GORGE.to) < GORGE.half && !waterAt(x, y)) {
    const open = SPANS.some(([ax, ay, bx, by]) => segDist(x, y, ax, ay, bx, by) < SPAN_HALF) || Math.hypot(x - FORD[0], y - FORD[1]) < FORD_R;
    if (!open) return 'chasm';
  }
  return null;
}
export const FORD = O(250, 110); // the gorge's one crossing nobody has to build: far upstream, through monster country
export const FORD_R = 12; // the ford's open ground round its spot (its span crosses the chasm)
/** How far past the rim the ground goes on before the land's edge (the mountains). */
export const EDGE_PAST = 6 * K;
/** The way across the chasm at each gorge bridge and at the ford: a strip SPAN_HALF metres either side of a line
 *  from rim to rim, square to the river ([ax, ay, bx, by]). Filled once the sites are laid out (laying them out
 *  sees none, so the sites are where they always were). */
export const SPANS = [];
export const SPAN_HALF = 3.5;

/* ---------- roads ---------- */
// Four gate roads run straight out (gently wandering) to the rim; the Circuit rings the land at ring 1's edge
export const ROADS = [
  ...GATES.map((g) => ({ id: `${g.id}road`, w: 8, pts: Array.from({ length: 15 }, (_, i) => {
    const r = i ? LAND.wallR + (i / 14) * (153 * K - LAND.wallR) : LAND.wallR - 2, [x, y] = polar(g.dir + Math.sin(i * 0.9 + g.dir) * (i > 1 ? 3 : 0), r);
    return [x, y];
  }) })),
  { id: 'circuit', w: 7, ring: LAND.ring1 - 4 * K },
  { id: 'rimroad', w: 6, ring: LAND.ring2 + 6 * K, broken: true },
];
/** The gate roads, the Circuit and the rim road (ROADS before the paths joined it). */
export const MAIN_ROADS = [...ROADS];
const ROAD_BOX = MAIN_ROADS.map((R) => R.pts && boxRound(R.pts, R.w / 2));
/** The road width at a tile (0 = none). The rim road is broken: gaps where the Noise ate it. The paths (PATHS, below:
 *  laid out after every site) are roads too. */
export function roadAt(x, y) {
  let best = pathAt(x, y); // (the paths: from their grid)
  for (let i = 0; i < MAIN_ROADS.length; i++) {
    const R = MAIN_ROADS[i];
    if (R.pts) { if (inBox(x, y, ROAD_BOX[i]) && lineDist(x, y, R.pts) < R.w / 2) best = Math.max(best, R.w); continue; }
    if (Math.abs(dist(x, y) - R.ring) < R.w / 2 && !(R.broken && noise(x, y, 14 * K, 21) > 0.35)) best = Math.max(best, R.w);
  }
  return best && !waterAt(x, y) ? best : 0;
}

/* ---------- the paths: tracks joining every village to the roads and to its neighbours ---------- */
// Laid out last (laterSites, below), after every site, so no site was ever placed round them; then they join ROADS
// (terrain.js flattens them, ground.js draws them, land.js bridges their fords, props keep off them). A grid of their
// segments answers "how far to the nearest path?" without looking at all of them: exactly within PATH_PAD metres.
/** A path's width (metres): narrower than the gate roads' 8. */
export const PATH_W = 4.5;
/** Every path: { id, w, pts, path: true, from (a village id), to (a village id or a road id), wet: [segment index…] }. */
export const PATHS = [];
const PATH_CELL = 32, PATH_PAD = 32, pathCells = new Map();
const pathKey = (i, j) => i * 100003 + j;
function indexPath(R) {
  for (let s = 0; s < R.pts.length - 1; s++) {
    const [ax, ay] = R.pts[s], [bx, by] = R.pts[s + 1], seg = [ax, ay, bx, by, R.w / 2];
    for (let j = Math.floor((Math.min(ay, by) - PATH_PAD) / PATH_CELL); j <= Math.floor((Math.max(ay, by) + PATH_PAD) / PATH_CELL); j++) {
      for (let i = Math.floor((Math.min(ax, bx) - PATH_PAD) / PATH_CELL); i <= Math.floor((Math.max(ax, bx) + PATH_PAD) / PATH_CELL); i++) {
        const k = pathKey(i, j);
        (pathCells.get(k) ?? pathCells.set(k, []).get(k)).push(seg);
      }
    }
  }
}
/** Metres from the nearest path's edge (≤ 0: on it); exact within PATH_PAD of one, else at least that far. */
export function pathGap(x, y) {
  const list = pathCells.get(pathKey(Math.floor(x / PATH_CELL), Math.floor(y / PATH_CELL)));
  if (!list) return PATH_PAD;
  let best = PATH_PAD;
  for (const [ax, ay, bx, by, hw] of list) { const d = segDist(x, y, ax, ay, bx, by) - hw; if (d < best) best = d; }
  return best;
}
/** The path width at (x, y), or 0. */
function pathAt(x, y) {
  const list = pathCells.get(pathKey(Math.floor(x / PATH_CELL), Math.floor(y / PATH_CELL)));
  if (!list) return 0;
  for (const [ax, ay, bx, by, hw] of list) if (segDist(x, y, ax, ay, bx, by) < hw) return hw * 2;
  return 0;
}

/* ---------- the Citadel's anchors (SPEC.md "The Citadel") ---------- */
const at = (deg, r) => polar(deg, r * TOWN).map((v) => Math.round(v * 2) / 2); // r in the first map's tiles, ×TOWN
const T = (dx, dy) => [CX + dx * TOWN, CY + dy * TOWN];
export const ANCHORS = {
  flame: { at: [CX, CY], r: 5, name: 'The Send Flame' },
  vault: { at: at(45, 11), r: 3.5, name: 'The Vault', npc: 'Vault Keeper' },
  exchange: { at: at(315, 11), r: 3.5, name: 'The Exchange', npc: 'Exchange Clerk' },
  council: { at: at(225, 11), r: 3.5, name: 'The Council Hall', npc: 'Council Herald' },
  tavern: { at: at(135, 11), r: 3.5, name: 'The Lantern Tavern', npc: 'Tavern Keeper' },
  legends: { at: T(0, -15), r: 3, name: 'The Hall of Legends', npc: 'Steward of Legends' },
  garden: { at: T(-15, 0), r: 4, name: "The Sage's Garden", npc: 'The Sage' },
  shrine: { at: T(0, 15), r: 2.5, name: 'The Shrine of Return', npc: 'Shrine Keeper' }, // where you wake after a fall
  // Barter Row: four stalls along the east avenue, two each side
  provisioner: { at: T(9, -3), r: 2, name: 'Provisioner', npc: 'Provisioner', shop: 'provisioner' },
  toolwright: { at: T(15, -3), r: 2, name: 'Toolwright', npc: 'Toolwright', shop: 'toolwright' },
  armourer: { at: T(9, 3), r: 2, name: 'Armorer', npc: 'Armorer', shop: 'armourer' },
  curio: { at: T(15, 3), r: 2, name: 'Curio Trader', npc: 'Curio Trader', shop: 'curio' },
  forge: { at: at(340, 19), r: 3, name: 'The Forge', station: 'forge' },
};
// The twelve tutors' booths on a ring 19 × TOWN metres out, each near the side of the Citadel facing its skill's country
export const TUTOR_AT = {
  warding: 20, bridging: 42, fishing: 68, attack: 112, defence: 138, farming: 160,
  trading: 200, magic: 222, hashing: 248, vitality: 292, validating: 318, forging: 340, spirit: null, // the Sage teaches Spirit in the garden
};
for (const [skill, deg] of Object.entries(TUTOR_AT)) {
  ANCHORS[`tutor_${skill}`] = deg == null ? { ...ANCHORS.garden, tutor: skill } : { at: at(deg, 19), r: 2, name: `${skill === 'defence' ? 'Defense' : skill[0].toUpperCase() + skill.slice(1)} Guild`, tutor: skill }; // (the skill's id keeps its first spelling)
}
// gate wardens stand just inside each gate
for (const g of GATES) ANCHORS[`warden_${g.id}`] = { at: polar(g.dir, LAND.wallR - 9).map((v) => Math.round(v)), r: 2, name: `${g.id[0].toUpperCase()}${g.id.slice(1)} Gate`, npc: 'Gate Warden' };
/** Is (x, y) within reach of an anchor (its radius plus `pad`)? */
export const nearAnchor = (id, x, y, pad = 1.5) => Math.hypot(x - ANCHORS[id].at[0], y - ANCHORS[id].at[1]) <= ANCHORS[id].r + pad;

/* ---------- sites: every fixed spot in the land, each with a stable id ---------- */
// Gathering nodes, per skill and tier, live in the region the catalogue names for that tier (catalogue
// skills[].tiers). They are laid out here, by a seeded stream, so client and server agree to the metre.
// A node's id is `${skill}-${tier}-${region}-${n}`. Fishing spots sit on a shore (water within 3 m, the spot itself
// dry). The counts are the first map's; the land is 756× its area, so each is NODE_MULT× (the rest is wilderness).
export const NODE_PLAN = {
  // skill: [[tier, region, count], …]  (a tier may have spots in two regions)
  hashing: [[1, 'hashrock', 14], [2, 'hashrock', 12], [3, 'hashrock', 10], [4, 'ruins', 9], [5, 'ruins', 8], [6, 'spires', 7], [7, 'peaks', 6], [8, 'peaks', 5], [9, 'peaks', 5], [10, 'peaks', 4]],
  farming: [[1, 'meadows', 14], [2, 'meadows', 12], [3, 'meadows', 10], [4, 'dunes', 9], [5, 'dunes', 8], [6, 'dunes', 7], [7, 'mire', 6], [8, 'mire', 5], [9, 'mire', 5], [10, 'mire', 4]],
  fishing: [[1, 'lakes', 12], [2, 'lakes', 11], [3, 'lakes', 10], [4, 'gorge', 2], [4, 'ruins', 7], [5, 'ruins', 8], [6, 'ruins', 7], [7, 'reef', 7], [8, 'reef', 6], [9, 'reef', 5], [10, 'reef', 4]],
  validating: [[1, 'whisperwood', 12], [2, 'whisperwood', 10], [3, 'spires', 10], [4, 'spires', 9], [5, 'spires', 8], [6, 'spires', 7], [7, 'void', 6], [8, 'void', 5], [9, 'void', 5], [10, 'void', 4]],
  bridging: [[1, 'lakes', 10], [2, 'lakes', 9], [3, 'gorge', 9], [4, 'gorge', 8], [5, 'gorge', 8], [6, 'gorge', 7], [7, 'mire', 6], [8, 'mire', 5], [9, 'mire', 5], [10, 'mire', 4]],
  warding: [[1, 'whisperwood', 12], [2, 'whisperwood', 11], [3, 'whisperwood', 10], [4, 'ruins', 9], [5, 'ruins', 8], [6, 'ruins', 7], [7, 'void', 6], [8, 'void', 5], [9, 'void', 5], [10, 'void', 4]],
  trading: [[1, 'meadows', 6], [2, 'meadows', 5], [3, 'dunes', 6], [4, 'dunes', 6], [5, 'dunes', 5], [6, 'dunes', 5], [7, 'peaks', 4], [8, 'peaks', 4], [9, 'peaks', 3], [10, 'peaks', 3]],
  spirit: [[1, 'meadows', 4], [1, 'whisperwood', 4], [2, 'lakes', 4], [2, 'hashrock', 4], [3, 'gorge', 4], [4, 'spires', 4], [5, 'dunes', 4], [6, 'ruins', 4], [7, 'mire', 3], [8, 'reef', 3], [9, 'peaks', 3], [10, 'void', 3]],
};
export const NODE_MULT = 5;
/** A village's ground (metres round its spot): kept clear for its houses, wells and folk. */
export const VILLAGE_R = 55;
const SKILL_SEED = { hashing: 1, farming: 2, fishing: 3, validating: 4, bridging: 5, warding: 6, trading: 7, spirit: 8 };
/** Placed spots in a grid of `cell`-metre cells, so "is any within d?" never scans them all. */
function spotGrid(cell = 128) {
  const m = new Map(), key = (i, j) => i * 100003 + j;
  return {
    add(p) { const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell)); (m.get(k) ?? m.set(k, []).get(k)).push(p); return p; },
    near(x, y, d) {
      const r = Math.ceil(d / cell), i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
      for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) for (const s of m.get(key(i, j)) ?? []) if (Math.hypot(s.x - x, s.y - y) < d) return true;
      return false;
    },
  };
}
/** How far (metres) from the nearest road's edge; 0 or less is on it. (The paths count from when they're laid, after
 *  every site: buildSites saw none.) */
export function roadGap(x, y) {
  let best = PATHS.length ? pathGap(x, y) : Infinity;
  for (const R of MAIN_ROADS) best = Math.min(best, (R.pts ? lineDist(x, y, R.pts) : Math.abs(dist(x, y) - R.ring)) - R.w / 2);
  return best;
}
/** The same for the gate roads, the Circuit and the rim road only (the paths left out). */
export function mainRoadGap(x, y) {
  let best = Infinity;
  for (const R of MAIN_ROADS) best = Math.min(best, (R.pts ? lineDist(x, y, R.pts) : Math.abs(dist(x, y) - R.ring)) - R.w / 2);
  return best;
}
/** Within `pad` metres of a main road's edge? (quick: the gate roads wander at most ~230 m off their axes) */
function nearMainRoad(x, y, pad) {
  const r = dist(x, y);
  for (const R of MAIN_ROADS) if (!R.pts && Math.abs(r - R.ring) - R.w / 2 < pad) return true;
  if (Math.min(Math.abs(x - CX), Math.abs(y - CY)) > 260 + pad) return false;
  for (const R of MAIN_ROADS) if (R.pts && lineDist(x, y, R.pts) - R.w / 2 < pad) return true;
  return false;
}
function freeTile(x, y) {
  return insideWall(x, y) < -40 && roadGap(x, y) > 6 && !waterAt(x, y) && !blockedAt(x, y);
}
const fishable = (w) => w && w !== 'lava' && w !== 'bog';
function shoreTile(x, y) {
  if (!freeTile(x, y)) return false;
  for (let dy = -6; dy <= 6; dy += 3) for (let dx = -6; dx <= 6; dx += 3) if (fishable(waterAt(x + dx, y + dy))) return true;
  return false;
}
/** Every few metres along every fishable shore, a step back from the water: the lakes, the rivers' banks, the sea's
 *  edge and the isles'. Fishing spots are chosen from these (a random throw rarely lands on a shore 8 km wide). */
const shoreSpots = (() => {
  let memo = null;
  return () => {
    if (memo) return memo;
    const out = [], put = (x, y) => out.push({ x: Math.round(x), y: Math.round(y) });
    for (const L of LAKES) if (fishable(L.kind)) {
      const n = Math.ceil((Math.PI * (L.rx + L.ry)) / 10);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; put(L.cx + Math.cos(a) * (L.rx + 4), L.cy + Math.sin(a) * (L.ry + 4)); }
    }
    for (const R of RIVERS) for (let i = 0; i < R.pts.length - 1; i++) {
      const [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1], l = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / l, ny = (bx - ax) / l, off = R.w / 2 + 4;
      for (let d = 0; d < l; d += 12) { const x = ax + ((bx - ax) * d) / l, y = ay + ((by - ay) * d) / l; put(x + nx * off, y + ny * off); put(x - nx * off, y - ny * off); }
    }
    for (let a = 126; a <= 234; a += 0.12) { // the sea's edge: walk out along each bearing to the first wet metre
      for (let r = 118 * K; r < LAND.rimR + 2 * K; r += 4) {
        const [x, y] = polar(a, r);
        if (seaAt(x, y)) { put(...polar(a, r - 5)); break; }
      }
    }
    for (const e of ISLES) { const n = Math.ceil((Math.PI * (e.rx + e.ry)) / 10); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; put(e.cx + Math.cos(a) * (e.rx - 4), e.cy + Math.sin(a) * (e.ry - 4)); } }
    return (memo = out);
  };
})();
/** `count` spots in `region` (whole metres), at least `gap` metres from each other and `keepOff` from what's taken,
 *  within the ring band [t0, t1] of the region (0 its inner edge, 1 its outer), each passing `ok`. */
function scatter(region, count, seed, taken, { gap = 5, keepOff = gap, ok = freeTile, t0 = 0, t1 = 1 } = {}) {
  const R = REGION[region], [r0, r1] = RING_BAND[R.ring], out = [], mine = spotGrid(Math.max(32, gap)), next = rng(seed);
  const span = ((R.to - R.from + 360) % 360) || 360;
  for (let tries = 0; out.length < count && tries < count * 400; tries++) {
    const a = R.from + 6 + next() * (span - 12), r = r0 + 6 * K + (r1 - r0 - 12 * K) * (t0 + (t1 - t0) * next());
    const [fx, fy] = polar(a, r), x = Math.round(fx), y = Math.round(fy);
    if (mine.near(x, y, gap) || taken.near(x, y, keepOff) || regionAt(x, y) !== region || !ok(x, y)) continue;
    out.push(mine.add({ x, y }));
  }
  return out;
}
/** The same from a list of candidate spots (shuffled by `seed`) instead of random throws. */
function scatterFrom(cands, region, count, seed, taken, { gap = 5, ok = freeTile } = {}) {
  const next = rng(seed), list = cands.filter((c) => regionAt(c.x, c.y) === region), out = [], mine = spotGrid(Math.max(32, gap));
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  for (const c of list) {
    if (out.length >= count) break;
    if (mine.near(c.x, c.y, gap) || taken.near(c.x, c.y, gap) || !ok(c.x, c.y)) continue;
    out.push(mine.add({ x: c.x, y: c.y }));
  }
  return out;
}
function buildSites() {
  const S = { nodes: [], beacons: [], shrines: [], bridges: [], waystones: [], plots: [], posts: [], merchants: [], camps: [], villages: [] };
  const taken = spotGrid();
  const keep = (list, extra) => list.map((p) => { taken.add(p); return { ...p, ...extra }; });
  const xy = ([x, y]) => ({ x: Math.round(x), y: Math.round(y) });
  // the fixed ones first: bridges over the gorge and the outflow, the Mire's boardwalks
  const g = RIVERS.find((R) => R.id === 'gorge');
  const bridgeAt = (pts, i, t) => [Math.round(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t), Math.round(pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t)];
  // a bridge's span runs square to the river through its spot, rim to rim (the chasm's half-width, or the river's, plus 2)
  const spanAt = (pts, i, x, y, half) => {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    return [x - nx * half, y - ny * half, x + nx * half, y + ny * half].map((v) => Math.round(v * 10) / 10);
  };
  [[1, 0.5], [2, 0.55], [3, 0.4], [4, 0.6]].forEach(([i, t], n) => { const [x, y] = bridgeAt(g.pts, i, t); S.bridges.push({ id: `gorge-${n + 1}`, x, y, gorge: true, tier: 3 + n, region: 'gorge', span: spanAt(g.pts, i, x, y, GORGE.half + 2) }); });
  const o = RIVERS.find((R) => R.id === 'outflow');
  [[1, 0.5], [3, 0.5], [5, 0.5]].forEach(([i, t], n) => { const [x, y] = bridgeAt(o.pts, i, t); S.bridges.push({ id: `river-${n + 1}`, x, y, tier: 1 + n * 2, region: regionAt(x, y), span: spanAt(o.pts, i, x, y, o.w / 2 + 2) }); });
  [[292, 140], [296, 180], [284, 208]].forEach(([x, y], n) => S.bridges.push({ id: `boardwalk-${n + 1}`, ...xy(O(x, y)), tier: 7 + n, region: 'mire', bog: true }));
  S.bridges.forEach((b) => taken.add(b));
  // per region: two beacons (three on the rim), a shrine, a waystone, a camp
  for (const R of REGIONS) {
    if (!R.ring) continue;
    const base = R.ring * 1000 + REGIONS.indexOf(R) * 17;
    S.beacons.push(...keep(scatter(R.id, R.ring === 3 ? 3 : 2, base + 1, taken, { gap: 500, t0: 0.3, t1: 0.9 }), { region: R.id }).map((p, n) => ({ id: `${R.id}-beacon-${n + 1}`, ...p })));
    S.shrines.push(...keep(scatter(R.id, 1, base + 2, taken, { gap: 280, t0: 0.2, t1: 0.7 }), { region: R.id }).map((p) => ({ id: `${R.id}-shrine`, ...p })));
    S.waystones.push(...keep(scatter(R.id, 1, base + 3, taken, { gap: 280, t0: 0.1, t1: 0.5 }), { region: R.id }).map((p) => ({ id: `${R.id}-waystone`, ...p })));
    S.villages.push(...keep(scatter(R.id, R.ring === 3 ? 1 : 2, base + 5, taken, { gap: 900, keepOff: 220, t0: 0.15, t1: 0.75 }), { region: R.id }).map((p, n) => ({ id: `${R.id}-village-${n + 1}`, r: VILLAGE_R, ...p })));
    S.camps.push(...keep(scatter(R.id, R.ring === 1 ? 6 : 8, base + 4, taken, { gap: 320, keepOff: 200, t0: 0.15, t1: 0.95 }), { region: R.id }).map((p, n) => ({ id: `${R.id}-camp-${n + 1}`, ...p })));
  }
  S.waystones.unshift({ id: 'citadel-waystone', x: CX + 5 * TOWN, y: CY + 5 * TOWN, region: 'citadel' });
  S.shrines.unshift({ id: 'citadel-shrine', x: ANCHORS.garden.at[0], y: ANCHORS.garden.at[1], region: 'citadel' });
  // Genesis Meadows' farm plots: a 6 × 4 grid of 4 m squares east of the south road, out past the town's fields
  for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) {
    const p = { id: `plot-${j * 6 + i + 1}`, x: CX + 14 + i * 6, y: CY + 300 + j * 6, w: 4, h: 4, region: 'meadows' };
    S.plots.push(p); taken.add({ x: p.x + 2, y: p.y + 2 });
  }
  // trading posts (the Trading skill's market stalls) and travelling merchants (NPC shops outside the walls: not safe)
  for (const [, tier, region] of [[0, 1, 'meadows'], [0, 3, 'dunes'], [0, 5, 'dunes'], [0, 7, 'peaks']]) {
    S.posts.push(...keep(scatter(region, 1, 7000 + tier, taken, { gap: 320, t0: 0.2, t1: 0.8 }), { region }).map((p) => ({ id: `post-${tier}`, tier, ...p })));
  }
  for (const [id, region] of [['caravan', 'dunes'], ['ferryman', 'gorge'], ['bogtrader', 'mire'], ['riftmonger', 'void'], ['reefhand', 'reef']]) {
    S.merchants.push(...keep(scatter(region, 1, 8000 + id.length * 31, taken, { gap: 320, keepOff: 120, t0: region === 'reef' ? 0 : 0.3, t1: region === 'reef' ? 0.45 : 0.7 }), { region }).map((p) => ({ id, shop: id, ...p })));
  }
  // gathering nodes last, round everything else
  for (const [skill, plan] of Object.entries(NODE_PLAN)) {
    plan.forEach(([tier, region, count], k) => {
      const band = skill === 'spirit' ? [0.2, 0.9] : [Math.max(0, (tier - 1) % 3) / 3, Math.min(1, ((tier - 1) % 3 + 1.4) / 3)];
      const seed = SKILL_SEED[skill] * 10007 + tier * 101 + k;
      const spots = skill === 'fishing' ? scatterFrom(shoreSpots(), region, count * NODE_MULT, seed, taken, { gap: 14, ok: shoreTile }) : scatter(region, count * NODE_MULT, seed, taken, { gap: 36, t0: band[0], t1: band[1] });
      spots.forEach((p, n) => { taken.add(p); S.nodes.push({ id: `${skill}-${tier}-${region}-${n + 1}`, skill, tier, region, ...p }); });
    });
  }
  return S;
}
// blockedAt needs SITES.bridges while SITES is built (scatter → freeTile → blockedAt): start with no bridges open
export let SITES = { bridges: [] };
SITES = buildSites();
{ // the gorge bridges' spans, and the ford's (square to the river where its two reaches meet)
  const g = RIVERS.find((R) => R.id === GORGE.river).pts, k = g.findIndex(([x, y]) => x === FORD[0] && y === FORD[1]);
  const dx = g[k + 1][0] - g[k - 1][0], dy = g[k + 1][1] - g[k - 1][1], l = Math.hypot(dx, dy), h = GORGE.half + 2;
  SPANS.push(...SITES.bridges.filter((b) => b.gorge).map((b) => b.span), [FORD[0] + (dy / l) * h, FORD[1] - (dx / l) * h, FORD[0] - (dy / l) * h, FORD[1] + (dx / l) * h]);
}
/** The Ascendant Gate: the far west of the Void Edge, past the rifts. */
export const ASCENDANT = { at: O(14, 160), r: 8, name: 'The Ascendant Gate' };

/* ---------- what came after (2026-12-04): a village more in every region, a waystone in every village, the paths, a
   ruin and a watchtower in every region, the lairs ---------- */
// All laid out after every site above (the gathering nodes too), round them, with grids of their own: nothing above moves
// (meta/test/citadel-sites.test.mjs pins every earlier site byte for byte). New ids only, each stable:
//   villages   `${region}-village-3` in rings 1 and 2, `${region}-village-2` on the rim (three a region, two on the rim)
//   waystones  `${village}-waystone` in every village's square (after the 13 there were)
//   ruins      `${region}-ruin`;  towers  `${region}-tower`
//   PATHS      `path:${village}:${road}` to its nearest road, `path:${a}:${b}` between neighbouring villages
/** Every village's name (the map, its NPCs' words), by id. */
export const VILLAGE_NAMES = Object.fromEntries(Object.entries({
  whisperwood: ['Glimmerhollow', 'Mossgate', 'Fernwatch'], lakes: ['Reedwater', 'Eddyford', 'Stillbank'],
  meadows: ['Thistledown', 'Sowfield', 'Haymoor'], hashrock: ['Flintmark', 'Anvilrest', 'Chiselby'],
  gorge: ['Ropewalk', 'Spanholt', 'Ledgecross'], ruins: ['Mendstone', 'Kindlewall', 'Bellrest'],
  dunes: ['Glasswell', 'Dunerest', 'Truewater'], spires: ['Inkspire', 'Tallyford', 'Sealholm'],
  peaks: ['Highhearth', 'Enoughfold'], mire: ['Stillmarsh', 'Hushfen'], reef: ['Saltquay', 'Brightshoal'], void: ['Lastlight', 'Mirrorstead'],
}).flatMap(([r, names]) => names.map((n, k) => [`${r}-village-${k + 1}`, n])));
/** Each region's ruin and watchtower: their names. */
export const RUIN_NAMES = {
  whisperwood: 'The Hushed Chapel', lakes: 'The Drowned Mill', meadows: 'The Empty Granary', hashrock: 'The Old Pithead',
  gorge: 'The Broken Tollhouse', ruins: 'The Promise Gate', dunes: 'The Sunken Bazaar', spires: 'The Burnt Archive',
  peaks: 'The Hoard Hall', mire: 'The Sinking Manor', reef: 'The Wreck of the Brightwake', void: 'The Unfinished Throne',
};
export const TOWER_NAMES = {
  whisperwood: 'Owlwatch', lakes: 'Tidemark Tower', meadows: 'Harvest Watch', hashrock: 'Flint Tower', gorge: 'Ropewatch',
  ruins: 'The Last Lookout', dunes: 'Mirage Watch', spires: 'Blockwatch', peaks: 'Summit Watch', mire: 'Stilt Tower',
  reef: 'The Shoal Light', void: 'Edgewatch',
};
/** Each region's lair: the id of the camp its boss walks from (the farthest camp from the Citadel: monsters.js lairOf). */
export const LAIRS = {};
/** The ids laid out here, after every earlier site (the villages after the first twenty, the ruins, the towers). */
export const LATER_IDS = new Set();
/** A grid of points (like spotGrid) that can also list the ones near a spot. */
function pointGrid(list = [], cell = 128) {
  const m = new Map(), key = (i, j) => i * 100003 + j;
  const g = {
    add(p) { const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell)); (m.get(k) ?? m.set(k, []).get(k)).push(p); return p; },
    nearest(x, y, d) {
      const r = Math.ceil(d / cell), i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
      let best = null, bd = d;
      for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) for (const s of m.get(key(i, j)) ?? []) { const e = Math.hypot(s.x - x, s.y - y); if (e < bd) (bd = e), (best = s); }
      return best;
    },
    near: (x, y, d) => !!g.nearest(x, y, d),
  };
  for (const p of list) g.add(p);
  return g;
}
const VILLAGES_BEFORE = 20; // (buildSites lays out twenty)
function laterSites(S) {
  const nodes = pointGrid(S.nodes, 64), camps = pointGrid(S.camps, 256), vills = pointGrid(S.villages, 512);
  const small = pointGrid([...S.beacons, ...S.shrines, ...S.waystones, ...S.bridges, ...S.plots.map((p) => ({ x: p.x + 2, y: p.y + 2 }))]);
  const big = pointGrid([...S.posts, ...S.merchants, { x: ASCENDANT.at[0], y: ASCENDANT.at[1] }], 256);
  const gorge = RIVERS.find((R) => R.id === GORGE.river).pts;
  /** Near the gorge's chasm or a rift (with a margin), where nothing is built. */
  const nearDrop = (x, y, pad) => lineDist(x, y, gorge, GORGE.from, GORGE.to) < GORGE.half + pad || RIFTS.some((f) => inEllipse(x, y, f, pad));
  /** Good ground all round a disc: dry, open, outside the town and its fields, and out of reach of what terrain.js
   *  carves round water and drops (a river's valley, a lake's basin, the beaches, the gorge's raised rims, the edge's
   *  mountains), so the flat it's given stays level. */
  const ground = (x, y, r) => {
    for (const q of [r, r / 2]) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, px = x + Math.cos(a) * q, py = y + Math.sin(a) * q;
      if (waterAt(px, py) || blockedAt(px, py) || insideWall(px, py) > -60) return false;
    }
    if (nearDrop(x, y, r + 12) || lineDist(x, y, gorge) < GORGE.half + 66 + r || dist(x, y) > LAND.rimR + EDGE_PAST - 170 - r) return false;
    if (RIVERS.some((R) => lineDist(x, y, R.pts) < R.w / 2 + 96 + r) || LAKES.some((L) => inEllipse(x, y, { cx: L.cx, cy: L.cy, rx: L.rx * 1.75, ry: L.ry * 1.75 }, r + 4))) return false;
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (seaAt(x + Math.cos(a) * (r + 40), y + Math.sin(a) * (r + 40))) return false; } // (terrain.js lifts its flat over the beach)
    return true;
  };
  const none = spotGrid();

  // a village more in every region, round everything there is, far from every other village
  for (const R of REGIONS) {
    if (!R.ring) continue;
    const base = R.ring * 1000 + REGIONS.indexOf(R) * 17, n = S.villages.filter((v) => v.region === R.id).length;
    const ok = (x, y) => !vills.near(x, y, 700) && !camps.near(x, y, 170) && !small.near(x, y, 110) && !big.near(x, y, 160) && !nodes.near(x, y, VILLAGE_R + 8) && freeTile(x, y) && roadGap(x, y) > VILLAGE_R + 14 && ground(x, y, VILLAGE_R);
    for (const p of scatter(R.id, 1, base + 61, none, { gap: 1, t0: 0.12, t1: 0.85, ok })) S.villages.push(vills.add({ id: `${R.id}-village-${n + 1}`, r: VILLAGE_R, x: p.x, y: p.y, region: R.id }));
  }
  for (const v of S.villages) v.name = VILLAGE_NAMES[v.id];

  // a waystone in every village's square, on its side toward the Citadel (9 m from the well)
  for (const v of S.villages) {
    const toC = Math.atan2(CY - v.y, CX - v.x);
    for (let k = 0; k < 8; k++) {
      const a = toC + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 4), x = Math.round(v.x + Math.cos(a) * 9), y = Math.round(v.y + Math.sin(a) * 9);
      if (waterAt(x, y) || blockedAt(x, y)) continue;
      S.waystones.push(small.add({ id: `${v.id}-waystone`, x, y, region: v.region, village: v.id }));
      break;
    }
  }

  // the paths: every village to its nearest road, and to its two nearest neighbours (where good ground joins them)
  const hw = PATH_W / 2, SQUARE = 12; // (a path starts at its village square's edge)
  // what a path keeps clear of, as discs in one grid: other villages, camps, sites; and (soft) the gathering spots
  const DC = 32, discs = new Map(), dkey = (i, j) => i * 100003 + j;
  const disc = (x, y, r, soft = false) => {
    for (let j = Math.floor((y - r) / DC); j <= Math.floor((y + r) / DC); j++) for (let i = Math.floor((x - r) / DC); i <= Math.floor((x + r) / DC); i++) {
      const k = dkey(i, j);
      (discs.get(k) ?? discs.set(k, []).get(k)).push([x, y, r, soft]);
    }
  };
  for (const v of S.villages) disc(v.x, v.y, VILLAGE_R + 10);
  for (const c of S.camps) disc(c.x, c.y, 34);
  for (const q of [...S.beacons, ...S.shrines, ...S.waystones, ...S.bridges, ...S.plots.map((p) => ({ x: p.x + 2, y: p.y + 2 }))]) disc(q.x, q.y, 14);
  for (const q of [...S.posts, ...S.merchants, { x: ASCENDANT.at[0], y: ASCENDANT.at[1] }]) disc(q.x, q.y, 40);
  for (const q of S.nodes) disc(q.x, q.y, hw + 2.5, true);
  const NONE = [], discsAt = (x, y) => discs.get(dkey(Math.floor(x / DC), Math.floor(y / DC))) ?? NONE;
  const [W, H] = LAND.size;
  // what might be near a stretch of path (its box, with a margin): water, a drop, the town, the edge, a main road;
  // most stretches have none of them, and their points need only the discs looked at
  const WET = [...LAKES.map((L) => [L.cx - L.rx - 2, L.cy - L.ry - 2, L.cx + L.rx + 2, L.cy + L.ry + 2]),
    ...RIVERS.flatMap((R) => R.pts.slice(1).map(([bx, by], i) => { const [ax, ay] = R.pts[i], p = R.w / 2 + 2; return [Math.min(ax, bx) - p, Math.min(ay, by) - p, Math.max(ax, bx) + p, Math.max(ay, by) + p]; }))];
  const DROPS = [...gorge.slice(GORGE.from + 1, GORGE.to + 1).map(([bx, by], i) => { const [ax, ay] = gorge[GORGE.from + i], p = GORGE.half + 12; return [Math.min(ax, bx) - p, Math.min(ay, by) - p, Math.max(ax, bx) + p, Math.max(ay, by) + p]; }),
    ...RIFTS.map((f) => [f.cx - f.rx - 12, f.cy - f.ry - 12, f.cx + f.rx + 12, f.cy + f.ry + 12])];
  const RINGS = MAIN_ROADS.filter((R) => !R.pts);
  const HZ = { wet: false, drop: false, town: false, edge: false, road: false }; // (one, reused: a stretch at a time)
  const anyBox = (list, x0, y0, x1, y1) => { for (const b of list) if (x1 >= b[0] && x0 <= b[2] && y1 >= b[1] && y0 <= b[3]) return true; return false; };
  function hazards(ax, ay, bx, by) {
    const x0 = Math.min(ax, bx), y0 = Math.min(ay, by), x1 = Math.max(ax, bx), y1 = Math.max(ay, by);
    const rIn = Math.hypot(Math.max(x0 - CX, 0, CX - x1), Math.max(y0 - CY, 0, CY - y1)), rOut = Math.max(Math.hypot(ax - CX, ay - CY), Math.hypot(bx - CX, by - CY)) + 1;
    HZ.wet = y1 >= CY + 40 * K - 2 || anyBox(WET, x0, y0, x1, y1);
    HZ.drop = anyBox(DROPS, x0, y0, x1, y1);
    HZ.town = rIn < 300;
    HZ.edge = x0 < 40 || y0 < 40 || x1 > W - 40 || y1 > H - 40 || rOut > LAND.rimR + EDGE_PAST - 10;
    HZ.road = (x0 - 264 <= CX && x1 + 264 >= CX) || (y0 - 264 <= CY && y1 + 264 >= CY);
    for (const R of RINGS) if (rIn < R.ring + R.w / 2 + 3 && rOut > R.ring - R.w / 2 - 3) HZ.road = true;
    return HZ;
  }
  /** A polyline's ground for a path: null where it can't go (blocked, standing water, a camp, a site, another village,
   *  a long run along a road), else { hits: how many metres of it pass over a gathering spot, wet: segments over a river }. */
  function walkLine(pts, ends) {
    let hits = 0, wetRun = 0, roadRun = 0;
    const wet = new Set();
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, ay] = pts[s], [bx, by] = pts[s + 1], L = Math.hypot(bx - ax, by - ay), hz = hazards(ax, ay, bx, by), n = Math.max(1, Math.ceil(L / (hz.wet ? 2.5 : 6))), step = L / n;
      for (let k = s ? 1 : 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n, w = hz.wet ? waterAt(x, y) : null;
        const home = ends.some((v) => Math.hypot(x - v.x, y - v.y) < v.r + 12); // (its own villages' ground)
        if (w) {
          if (w !== 'river' || home) return null; // (a river is bridged; nothing else is)
          wet.add(s);
          if ((wetRun += step) > 40) return null; // (across it, not along it)
        } else wetRun = 0;
        // (blockedAt's own causes, quicker: the town, the chasm and the rifts with a margin, the land's edge)
        if ((hz.town && insideWall(x, y) > -60) || (hz.drop && nearDrop(x, y, 10))) return null;
        if (hz.edge && (x < 40 || y < 40 || x > W - 40 || y > H - 40 || (dist(x, y) > LAND.rimR + EDGE_PAST - 10 && !w))) return null;
        if (home) continue;
        let soft = false;
        for (const [dx, dy, dr, sf] of discsAt(x, y)) if ((x - dx) * (x - dx) + (y - dy) * (y - dy) < dr * dr) { if (!sf) return null; soft = true; }
        if (soft) hits += step;
        if (hz.road && nearMainRoad(x, y, 2)) { if ((roadRun += step) > 40) return null; } else roadRun = 0;
      }
    }
    return { hits, wet: [...wet].sort((a, b) => a - b) };
  }
  const lengthOf = (pts) => pts.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
  /** From a to b with a gentle meander (a noise field, pinned at both ends), a vertex every 40 m or so. */
  function bend(a, b, seed) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = Math.max(1, Math.round(L / 40)), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, amp = Math.min(26, L * 0.05);
    const out = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, off = amp * Math.sin(Math.PI * t) * noise(x, y, 260, seed);
      out.push([x - uy * off, y + ux * off]);
    }
    return out;
  }
  /** The best way from a to b: straight (meandering), else round by a bend to one side or the other; the first that
   *  crosses no gathering spot, else the one that crosses the fewest. null: no way. */
  function route(a, b, ends, seed) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    let best = null;
    for (const [via, s] of [[0, 0], [0, 1], [0.2, 0], [-0.2, 0], [0.4, 0], [-0.4, 0], [0.65, 0], [-0.65, 0]]) {
      const m = [mx + nx * via * L, my + ny * via * L], pts = via ? [...bend(a, m, seed + s), ...bend(m, b, seed + s + 7).slice(1)] : bend(a, b, seed + s);
      const r = walkLine(pts, ends);
      if (!r) continue;
      const cost = lengthOf(pts) + r.hits * 80;
      if (!best || cost < best.cost) best = { pts, ...r, cost };
      if (r.hits < 10) break; // (a node or none: nudge steps round it)
    }
    return best;
  }
  /** Steps a path aside round the gathering spots on it (a vertex pushed out beside each); kept only if still good. */
  function nudge(P, ends) {
    let pts = P.pts.map((p) => [...p]);
    for (let s = 0; s < pts.length - 1 && pts.length < 400; s++) {
      const [ax, ay] = pts[s], [bx, by] = pts[s + 1], L = Math.hypot(bx - ax, by - ay);
      for (let d = 2; d < L - 2; d += 4) {
        const x = ax + ((bx - ax) * d) / L, y = ay + ((by - ay) * d) / L, q = nodes.nearest(x, y, hw + 2.5);
        if (!q || ends.some((v) => Math.hypot(q.x - v.x, q.y - v.y) < v.r + 12)) continue;
        const t = Math.max(0.05, Math.min(0.95, ((q.x - ax) * (bx - ax) + (q.y - ay) * (by - ay)) / (L * L))), px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
        const side = (bx - ax) * (q.y - ay) - (by - ay) * (q.x - ax) > 0 ? -1 : 1, off = hw + 4 - Math.hypot(q.x - px, q.y - py);
        pts.splice(s + 1, 0, [px + (-(by - ay) / L) * off * side, py + ((bx - ax) / L) * off * side]);
        break;
      }
    }
    const r = walkLine(pts, ends);
    return r && r.hits < P.hits ? { ...P, pts, ...r } : P;
  }
  const at12 = (v, tx, ty) => { const d = Math.hypot(tx - v.x, ty - v.y) || 1; return [v.x + ((tx - v.x) / d) * SQUARE, v.y + ((ty - v.y) / d) * SQUARE]; };
  const addPath = (id, from, to, P) => {
    const R = { id, w: PATH_W, pts: P.pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]), path: true, from, to, wet: P.wet };
    PATHS.push(R);
    return R;
  };
  /** The nearest points on the main roads to a village: each gate road's, and the rings' (out of the rim road's gaps). */
  function roadTargets(v) {
    const out = [];
    for (const R of MAIN_ROADS) {
      if (R.pts) {
        let best = null;
        for (let s = 0; s < R.pts.length - 1; s++) {
          const [ax, ay] = R.pts[s], [bx, by] = R.pts[s + 1], vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((v.x - ax) * vx + (v.y - ay) * vy) / (vx * vx + vy * vy)));
          const p = [ax + vx * t, ay + vy * t], d = Math.hypot(p[0] - v.x, p[1] - v.y);
          if (!best || d < best.d) best = { road: R.id, at: p, d };
        }
        out.push(best);
      } else {
        for (let k = 0; k < 40; k++) { // (from the village's own bearing, along the ring both ways, to the first stretch that's there)
          const p = polar(bearing(v.x, v.y) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.7, R.ring);
          if (!roadAt(p[0], p[1])) continue;
          out.push({ road: R.id, at: p, d: Math.hypot(p[0] - v.x, p[1] - v.y) });
          break;
        }
      }
    }
    // (never onto a bridge: a road's end of a path stands on dry ground, clear of water)
    return out.filter((t) => t.d < 2600 && ![[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]].some(([dx, dy]) => waterAt(t.at[0] + dx, t.at[1] + dy))).sort((a, b) => a.d - b.d);
  }
  S.villages.forEach((v, n) => {
    for (const t of roadTargets(v).slice(0, 4)) {
      const P = route(at12(v, ...t.at), t.at, [v], 3100 + n * 7);
      if (P) { addPath(`path:${v.id}:${t.road}`, v.id, t.road, P.hits ? nudge(P, [v]) : P); break; }
    }
  });
  const pairs = new Map();
  for (const v of S.villages) {
    const near = S.villages.filter((u) => u !== v).map((u) => [u, Math.hypot(u.x - v.x, u.y - v.y)]).filter(([, d]) => d < 2600).sort((a, b) => a[1] - b[1]).slice(0, 2);
    for (const [u] of near) { const [a, b] = [v, u].sort((p, q) => S.villages.indexOf(p) - S.villages.indexOf(q)); pairs.set(`${a.id}|${b.id}`, [a, b]); }
  }
  [...pairs.values()].forEach(([a, b], n) => {
    // (a cheap look first: straight across the gorge's chasm or a rift, there's no way worth bending round)
    for (let t = 0.05; t < 1; t += 0.05) if (nearDrop(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0)) return;
    const P = route(at12(a, b.x, b.y), at12(b, a.x, a.y), [a, b], 5200 + n * 7);
    if (P) addPath(`path:${a.id}:${b.id}`, a.id, b.id, P.hits ? nudge(P, [a, b]) : P);
  });
  for (const R of PATHS) indexPath(R);

  // a ruin and a watchtower in every region, clear of the paths too
  S.ruins = [];
  S.towers = [];
  for (const R of REGIONS) {
    if (!R.ring) continue;
    const base = R.ring * 1000 + REGIONS.indexOf(R) * 17;
    const clear = (rad) => (x, y) => !vills.near(x, y, VILLAGE_R + 90) && !camps.near(x, y, 110) && !small.near(x, y, rad + 40) && !big.near(x, y, 120) && !nodes.near(x, y, rad + 6) && freeTile(x, y) && roadGap(x, y) > rad + 10 && ground(x, y, rad + 4);
    const ruin = scatter(R.id, 1, base + 71, none, { gap: 1, t0: 0.2, t1: 0.9, ok: clear(16) })[0];
    if (ruin) S.ruins.push(small.add({ id: `${R.id}-ruin`, x: ruin.x, y: ruin.y, region: R.id, name: RUIN_NAMES[R.id] }));
    const tower = scatter(R.id, 1, base + 73, none, { gap: 1, t0: 0.25, t1: 0.95, ok: (x, y) => clear(7)(x, y) && (!ruin || Math.hypot(x - ruin.x, y - ruin.y) > 500) })[0];
    if (tower) S.towers.push(small.add({ id: `${R.id}-tower`, x: tower.x, y: tower.y, region: R.id, name: TOWER_NAMES[R.id] }));
  }
  // the lairs: each region's farthest camp (as monsters.js lairOf finds it)
  for (const R of REGIONS) if (R.ring) LAIRS[R.id] = S.camps.filter((c) => c.region === R.id).sort((a, b) => dist(b.x, b.y) - dist(a.x, a.y))[0]?.id ?? null;
  for (const s of [...S.villages.slice(VILLAGES_BEFORE), ...S.ruins, ...S.towers]) LATER_IDS.add(s.id);
  ROADS.push(...PATHS);
}
laterSites(SITES);
export const SITE_BY_ID = new Map(Object.values(SITES).flat().map((s) => [s.id, s]));
