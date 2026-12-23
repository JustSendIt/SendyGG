// The Sendlands' map (layout 2: 8.8 km square, SPEC.md "C. The land and art"), built from geo.js, the land's one
// shape, and terrain.js, its ground. Pure JS, no DOM and no three.js: the land test runs it in Node, the Universe's land
// mode (js/meta/land/stream-land.js) streams it in chunks and art.js draws what it lays out.
//
//   landArea()          the land as one object: title, size, sites, crossings (in metres, with deck heights), the
//                       Citadel's plan at true size, the villages' plans, start / wake / portal, regionAt, levelAt
//   chunkFacts(i, j)    one CHUNK-metre square's facts, on demand: its walk grid (1 m cells, null where nothing in it
//                       is blocked or wet) and its props (what grows and stands there, with heights)
//   chunkJob(i, j)      the same as a generator, so a page can spread the work over frames (it yields every ~2 ms)
//   treesJob(x0, z0, s) the trees of a square, without the rest (the far forest's cones: the same trees, sparser)
//   npcPost(home)       where one of the land's Universe NPCs stands and what it walks (game/meta/npcs.json home.land:
//                       js/meta/social/npcs.js draws and walks them; the keepers, wardens and named folk are theirs now)
//
// Every position comes from geo.js (regions, water, roads, sites, anchors) or is laid out here by a seeded hash of
// whole cells, the same on every machine. Nothing here moves a site: props keep clear of roads, sites, anchors,
// villages and crossings. There is no whole-land grid any more (the land is 77 million square metres): a chunk's
// facts are worked out when someone comes near it, and dropped again.
import * as G from './geo.js';
import { ROOM_BY_ID, STATIONS, toWorld } from './rooms.js';
import { heightAt, waterLevelAt, SEA_Y, TOWN_Y } from './terrain.js';
import { clamp } from '../../js/helpers.js';

const { LAND, SITES, ANCHORS, GATES, TUTOR_AT, TOWN } = G;
const [W, H] = LAND.size, [CX, CY] = LAND.center;
/** A chunk is CHUNK metres square; the land is CHUNKS[0] × CHUNKS[1] of them. */
export const CHUNK = 128;
export const CHUNKS = [Math.ceil(W / CHUNK), Math.ceil(H / CHUNK)];
export const chunkOf = (x, z) => Math.max(0, Math.min(CHUNKS[1] - 1, Math.floor(z / CHUNK))) * CHUNKS[0] + Math.max(0, Math.min(CHUNKS[0] - 1, Math.floor(x / CHUNK)));
export const REGION_IDS = G.REGIONS.map((r) => r.id);
export const WATER_KINDS = [null, 'lake', 'river', 'sea', 'bog', 'lava', 'oasis', 'pond'];
export const BLOCK_KINDS = [null, 'wall', 'chasm', 'void', 'edge'];
const WI = Object.fromEntries(WATER_KINDS.map((k, i) => [k, i])), BI = Object.fromEntries(BLOCK_KINDS.map((k, i) => [k, i]));
const h01 = (x, y, s) => G.hash(Math.floor(x), Math.floor(y), s);
const segDist = (px, py, ax, ay, bx, by) => {
  const vx = bx - ax, vy = by - ay, t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
};
// a chunk's cell byte: bit 0 walkable, bits 1-3 the water kind, bits 4-6 geo's block kind
export const cellWalk = (c) => c & 1;

/* ---------- crossings: where water (or the gorge's chasm) can be walked over ---------- */
// bridges (geo's sites, by their spans), the ford, the gate roads where they meet a river, a pier into each pool of
// Liquidity Lakes, and a causeway of reef rocks out to each of the Reef's isles. Each has its deck's height at both
// ends (y0 at seg's a, y1 at b) and an arch: the colliders' decks (js/meta/collide.js) and the art read them.
function deckAt(c, rise = 0.25) {
  const [ax, ay, bx, by] = c.seg;
  return { ...c, y0: heightAt(ax, ay) + rise, y1: heightAt(bx, by) + rise };
}
function buildCrossings() {
  const out = [];
  for (const b of SITES.bridges) {
    if (!b.span) continue;
    const c = deckAt({ kind: b.gorge ? 'gorge' : 'bridge', id: b.id, seg: b.span, half: G.SPAN_HALF, tier: b.tier, arch: b.gorge ? 0.6 : 1.4 });
    if (b.gorge) c.y0 = c.y1 = Math.max(c.y0, c.y1); // rim to rim, level
    out.push(c);
  }
  { // the ford: geo opens a strip rim to rim; the gorge's walls stand 70 m over the water there, so it is a natural
    // span of fallen rock, level with the rims (terrain.js carves no way down to the water)
    const c = deckAt({ kind: 'ford', id: 'ford', seg: G.SPANS[G.SPANS.length - 1].map((v) => Math.round(v * 10) / 10), half: G.SPAN_HALF, arch: 1.8 });
    c.y0 = c.y1 = Math.max(c.y0, c.y1);
    out.push(c);
  }
  for (const R of G.ROADS) { // road bridges: a run of water under a gate road (a river, the Mire's bog, a lava pool; the sea ends it), or a path's ford
    if (!R.pts) continue;
    let run = null; // (a run of water may go on past a bend in the road: a span to the bend, another on from it)
    const span = (x0, y0, x1, y1) => {
      const l = Math.hypot(x1 - x0, y1 - y0) || 1, vx = (x1 - x0) / l, vy = (y1 - y0) / l;
      const c = deckAt({ kind: 'road', id: `${R.id}-bridge-${out.length}`, seg: [x0 - vx * 4, y0 - vy * 4, x1 + vx * 4, y1 + vy * 4].map((v) => Math.round(v * 10) / 10), half: R.w / 2 + 0.5, arch: 1.2 });
      c.y0 = c.y1 = Math.max(c.y0, c.y1);
      out.push(c);
    };
    for (let i = 0; i < R.pts.length - 1; i++) {
      if (R.path && !R.wet.includes(i) && !run) continue; // (a path knows the stretches it crosses a river on: geo.js PATHS wet)
      const [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1], len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
      for (let d = 0; d <= len; d += 0.5) {
        const x = ax + ux * d, y = ay + uy * d, w = G.waterAt(x, y), wet = !!w && w !== 'sea';
        if (wet && !run) run = [x, y];
        if (!wet && run) (span(run[0], run[1], x, y), (run = null));
      }
      if (run) (span(run[0], run[1], bx, by), (run = [bx, by]));
    }
  }
  for (const L of G.LAKES.filter((l) => l.kind === 'lake')) { // piers: from the shore facing the Citadel, out over the water
    const a = Math.atan2(CY - L.cy, CX - L.cx) + 0.5, ex = L.cx + Math.cos(a) * L.rx, ey = L.cy + Math.sin(a) * L.ry, ux = -Math.cos(a), uy = -Math.sin(a);
    const seg = [ex - ux * 5, ey - uy * 5, ex + ux * 24, ey + uy * 24].map((v) => Math.round(v * 10) / 10);
    const lv = waterLevelAt(L.cx, L.cy) ?? heightAt(L.cx, L.cy);
    out.push({ kind: 'pier', id: `${L.id}-pier`, seg, half: 1.5, arch: 0, y0: Math.max(heightAt(seg[0], seg[1]) + 0.2, lv + 0.8), y1: lv + 0.8 });
  }
  G.ISLES.forEach((e, n) => { // causeways: stepping stones from the nearest shore of the Reef to each isle
    let best = null;
    for (let deg = 200; deg <= 340; deg += 2) {
      const ux = Math.cos((deg * Math.PI) / 180), uy = Math.sin((deg * Math.PI) / 180);
      const x0 = e.cx + ux * e.rx * 0.8, y0 = e.cy + uy * e.ry * 0.8;
      for (let d = 0; d < 1600; d += 4) {
        const x = e.cx + ux * (e.rx + d), y = e.cy + uy * (e.ry + d);
        if (G.ISLES.some((f) => ((x - f.cx) / (f.rx + 4)) ** 2 + ((y - f.cy) / (f.ry + 4)) ** 2 <= 1)) continue; // (an isle's own beach)
        if (G.waterAt(x, y) || G.blockedAt(x, y)) continue;
        const len = Math.hypot(x - x0, y - y0);
        if (G.regionAt(x, y) === 'reef' && (!best || len < best.len)) best = { len, seg: [x + ux * 3, y + uy * 3, x0, y0] };
        break;
      }
    }
    if (best) out.push(deckAt({ kind: 'causeway', id: `isle-${n + 1}`, seg: best.seg.map((v) => Math.round(v * 10) / 10), half: 1.4, arch: 0 }, 0.15));
  });
  return out;
}
export const CROSSINGS = buildCrossings();
const crossBox = (c, pad) => [Math.min(c.seg[0], c.seg[2]) - c.half - pad, Math.min(c.seg[1], c.seg[3]) - c.half - pad, Math.max(c.seg[0], c.seg[2]) + c.half + pad, Math.max(c.seg[1], c.seg[3]) + c.half + pad];
const onCrossingIn = (list, x, y) => { for (const c of list) if (segDist(x, y, ...c.seg) < c.half) return c; return null; };
/** The crossing at (x, y), or null. */
export const crossingAt = (x, y) => onCrossingIn(CROSSINGS, x, y);
/** The deck's height along a crossing at (x, y) (its arch included). */
export function deckY(c, x, y) {
  const [ax, ay, bx, by] = c.seg, len = Math.hypot(bx - ax, by - ay) || 1, t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (len * len), 0, 1);
  return c.y0 + (c.y1 - c.y0) * t + (c.arch || 0) * Math.sin(Math.PI * t);
}
const WALK_WATER = new Set(['river', 'lake', 'sea', 'bog', 'lava']); // (on a crossing; a pond and the oasis have none)
/** Can a hero stand at (x, y)? geo's ground: not blocked, and dry or on a crossing (no swimming in the Sendlands); and
 *  not on a drop's lip (two metres from the gorge's chasm or a rift, the metres its drawn edge already slopes away). */
export function walkAt(x, y) {
  if (G.blockedAt(x, y)) return false;
  const w = G.waterAt(x, y);
  if (w && !(WALK_WATER.has(w) && !!crossingAt(x, y))) return false;
  if (nearDrop(x, y) && !crossingAt(x, y)) {
    const cx = Math.floor(x) + 0.5, cy = Math.floor(y) + 0.5;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const b = (dx || dy) && G.blockedAt(cx + dx, cy + dy); if (b === 'chasm' || b === 'void') return false; }
  }
  return true;
}
/** Could (x, y) be within a few metres of the gorge's chasm or a rift? (a cheap look before the real one) */
function nearDrop(x, y) {
  for (const f of G.RIFTS) if (Math.abs(x - f.cx) < f.rx + 6 && Math.abs(y - f.cy) < f.ry + 6) return true;
  const g = G.RIVERS.find((R) => R.id === G.GORGE.river);
  return G.lineDist(x, y, g.pts, G.GORGE.from, G.GORGE.to) < G.GORGE.half + 6;
}

/* ---------- what keeps props off: every site, anchor, village and crossing ---------- */
// (metres round each kind of site where nothing grows: a camp's tents and a village's houses stand inside theirs)
const SITE_CLEAR = { nodes: 3, beacons: 8, shrines: 9, waystones: 6, camps: 16, posts: 9, merchants: 9, bridges: 7, villages: G.VILLAGE_R + 6, ruins: 24, towers: 11 };
const LAIR_CLEAR = 28; // (a lair: its boss's art stands round the camp, js/meta/land/landmarks.js)
const LAIR_IDS = new Set(Object.values(G.LAIRS));
let clearGrid = null;
function sitesGrid() {
  if (clearGrid) return clearGrid;
  const cell = 64, m = new Map(), key = (i, j) => i * 100003 + j;
  const add = (x, y, r) => {
    for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++) for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++) {
      const k = key(i, j);
      (m.get(k) ?? m.set(k, []).get(k)).push([x, y, r]);
    }
  };
  for (const [kind, list] of Object.entries(SITES)) for (const s of list) if (kind !== 'plots') add(s.x, s.y, kind === 'camps' && LAIR_IDS.has(s.id) ? LAIR_CLEAR : SITE_CLEAR[kind] ?? 4);
  { const P = SITES.plots, x0 = Math.min(...P.map((p) => p.x)), y0 = Math.min(...P.map((p) => p.y)), x1 = Math.max(...P.map((p) => p.x + p.w)), y1 = Math.max(...P.map((p) => p.y + p.h));
    add((x0 + x1) / 2, (y0 + y1) / 2, Math.hypot(x1 - x0, y1 - y0) / 2 + 8); }
  add(...G.ASCENDANT.at, G.ASCENDANT.r + 14);
  for (const c of CROSSINGS) { const L = Math.hypot(c.seg[2] - c.seg[0], c.seg[3] - c.seg[1]); for (let t = 0; t <= 1; t += Math.min(1, 6 / L)) add(c.seg[0] + (c.seg[2] - c.seg[0]) * t, c.seg[1] + (c.seg[3] - c.seg[1]) * t, c.half + 4); }
  return (clearGrid = {
    /** Is (x, y) more than `pad` metres clear of every site's own ground? */
    clear(x, y, pad = 0) {
      for (const [sx, sy, r] of m.get(key(Math.floor(x / cell), Math.floor(y / cell))) ?? []) if (Math.hypot(x - sx, y - sy) < r + pad) return false;
      return true;
    },
  });
}

/* ---------- props by region: what grows and stands where ---------- */
// Laid out on a grid per recipe: one candidate per g-metre cell (jittered inside it), kept with chance p.
//   k        the prop (art: kit.js BUILD, a Universe tree `tree:<species>` or a Universe prop `glb:<name>`)
//   s        [min, max] scale;  b  blocking radius (m, at scale 1: a collider); none = walk through
//   on       'land' (default), 'water' (in water by a shore), 'deep' (open water), 'sea' (shallow sea by the shore),
//            'rim' (a chasm's edge), 'rift' (a rift's edge)
//   clump    [noise scale m, threshold]: only where the noise is over it (woods with clearings, orchards)
//   near     metres: only within this of water (palms round the oasis, willows on the banks)
//   alt      [lo, hi]: only between these heights (the peaks' pines below the snow)
//   far      the far forest draws it as a cone past the near chunks (trees)
export const RECIPES = {
  whisperwood: [
    { k: 'tree:oak', g: 9, p: 0.5, b: 0.4, s: [0.9, 1.35], clump: [260, -0.3], far: true }, { k: 'tree:pine', g: 10, p: 0.42, b: 0.35, s: [0.95, 1.4], clump: [260, -0.3], far: true },
    { k: 'tree:birch', g: 16, p: 0.25, b: 0.3, s: [0.9, 1.25], far: true }, { k: 'glowtree', g: 34, p: 0.3, b: 0.5, s: [1.6, 2.2] },
    { k: 'tree:shrub', g: 9, p: 0.22, s: [0.8, 1.2] }, { k: 'fern', g: 3.5, p: 0.22, s: [1.1, 1.8] }, { k: 'mushroom', g: 7, p: 0.12, s: [1.1, 1.8] },
    { k: 'log', g: 28, p: 0.2, b: 0.5, s: [1.4, 1.9] }, { k: 'glb:rock', g: 26, p: 0.25, b: 0.6, s: [0.9, 1.8] },
  ],
  lakes: [
    { k: 'willow', g: 14, p: 0.4, b: 0.5, s: [1.5, 2.1], near: 34 }, { k: 'tree:birch', g: 22, p: 0.3, b: 0.3, s: [0.9, 1.25], far: true },
    { k: 'tree:oak', g: 30, p: 0.2, b: 0.4, s: [0.9, 1.2], far: true }, { k: 'reeds', g: 2.2, p: 0.45, on: 'water', s: [1.1, 1.7] },
    { k: 'lily', g: 4, p: 0.12, on: 'deep', s: [1.2, 2] }, { k: 'flowers', g: 6, p: 0.2, s: [1.1, 1.6] }, { k: 'tree:azalea', g: 18, p: 0.25, s: [0.9, 1.2] },
    { k: 'glb:rock', g: 30, p: 0.2, b: 0.6, s: [0.8, 1.5] },
  ],
  meadows: [
    { k: 'tree:apple', g: 12, p: 0.6, b: 0.35, s: [0.9, 1.15], clump: [220, 0.3], far: true }, { k: 'tree:oak', g: 32, p: 0.28, b: 0.4, s: [1, 1.4], far: true },
    { k: 'tree:maple', g: 44, p: 0.22, b: 0.4, s: [0.9, 1.25], far: true },
    { k: 'flowers', g: 5, p: 0.25, s: [1.1, 1.7] }, { k: 'hay', g: 44, p: 0.2, b: 0.8, s: [1.6, 2] }, { k: 'scarecrow', g: 90, p: 0.2, s: [1.3, 1.3] },
    { k: 'tree:cherry', g: 60, p: 0.2, b: 0.35, s: [0.9, 1.2], far: true }, { k: 'windmill', g: 260, p: 0.35, b: 2.6, s: [2.4, 2.8] }, { k: 'tree:shrub', g: 24, p: 0.2, s: [0.8, 1.1] },
  ],
  hashrock: [
    { k: 'crystal', g: 13, p: 0.35, b: 0.7, s: [1.2, 2.6], clump: [140, 0] }, { k: 'boulder', g: 12, p: 0.3, b: 0.8, s: [1.3, 2.4] },
    { k: 'rockspire', g: 50, p: 0.35, b: 1.3, s: [1.4, 2.4] }, { k: 'pebbles', g: 6, p: 0.25, s: [1.2, 2] }, { k: 'minecart', g: 140, p: 0.25, b: 0.7, s: [1.3, 1.3] },
    { k: 'glb:rock', g: 18, p: 0.3, b: 0.7, s: [1, 2.2] }, { k: 'tree:pine', g: 40, p: 0.2, b: 0.35, s: [0.8, 1.1], far: true },
  ],
  gorge: [
    { k: 'mesa', g: 70, p: 0.3, b: 3, s: [1.6, 2.6] }, { k: 'redrock', g: 10, p: 0.3, b: 0.7, s: [1.2, 2.4] }, { k: 'drybush', g: 7, p: 0.25, s: [1.1, 1.7] },
    { k: 'cliff', g: 4, p: 0.55, on: 'rim', s: [1.4, 2.4] }, { k: 'tree:pine', g: 46, p: 0.2, b: 0.35, s: [0.8, 1.1], far: true },
  ],
  ruins: [
    { k: 'column', g: 16, p: 0.32, b: 0.6, s: [1.6, 2.4], clump: [180, 0] }, { k: 'brokencolumn', g: 14, p: 0.3, b: 0.6, s: [1.5, 2.2], clump: [180, -0.1] },
    { k: 'ruinwall', g: 22, p: 0.3, b: 1.4, s: [1.5, 2.2], clump: [180, 0.1] }, { k: 'ruintower', g: 80, p: 0.3, b: 3, s: [1.8, 2.4] },
    { k: 'rubble', g: 6, p: 0.25, s: [1.2, 2] }, { k: 'deadtree', g: 18, p: 0.25, b: 0.5, s: [1.4, 2] },
  ],
  dunes: [
    { k: 'dune', g: 30, p: 0.25, s: [1.6, 3] }, { k: 'glb:neonPalm', g: 12, p: 0.55, b: 0.4, s: [0.9, 1.25], near: 40 }, { k: 'glb:neonPalm', g: 70, p: 0.2, b: 0.4, s: [0.9, 1.2] },
    { k: 'succulent', g: 9, p: 0.2, s: [1.2, 2] }, { k: 'sandarch', g: 170, p: 0.3, s: [2.4, 3] }, { k: 'bones', g: 40, p: 0.2, s: [1.3, 2] },
    { k: 'dunerock', g: 16, p: 0.25, b: 0.8, s: [1.2, 2.4] },
  ],
  spires: [
    { k: 'spire', g: 30, p: 0.3, b: 1, s: [1.6, 2.6] }, { k: 'glb:dataPillar', g: 60, p: 0.3, b: 0.6, s: [1, 1.6] }, { k: 'glb:crystalTree', g: 15, p: 0.3, b: 0.5, s: [1, 1.5] },
    { k: 'shard', g: 8, p: 0.25, s: [1.2, 2] }, { k: 'tree:pine', g: 34, p: 0.2, b: 0.35, s: [0.8, 1.1], far: true },
  ],
  peaks: [
    { k: 'tree:pine', g: 8, p: 0.5, b: 0.35, s: [0.9, 1.35], alt: [40, 260], clump: [300, -0.25], far: true },
    { k: 'obsidian', g: 13, p: 0.25, b: 0.6, s: [1.3, 2.4] }, { k: 'darkrock', g: 10, p: 0.3, b: 0.7, s: [1.2, 2.4] }, { k: 'vent', g: 50, p: 0.25, s: [1.4, 2] },
    { k: 'glb:rock', g: 20, p: 0.3, b: 0.8, s: [1.2, 2.6] },
  ],
  mire: [
    { k: 'bogtree', g: 10, p: 0.45, b: 0.6, s: [1.4, 2.1], clump: [180, -0.3], far: true }, { k: 'reeds', g: 4, p: 0.35, s: [1.1, 1.6] }, { k: 'reeds', g: 2.2, p: 0.5, on: 'water', s: [1.1, 1.6] },
    { k: 'glowshroom', g: 7, p: 0.25, s: [1.3, 2.2] }, { k: 'stump', g: 15, p: 0.25, b: 0.5, s: [1.3, 1.8] }, { k: 'tree:shrub', g: 14, p: 0.2, s: [0.8, 1.1] },
  ],
  reef: [
    { k: 'glb:neonPalm', g: 16, p: 0.35, b: 0.4, s: [0.9, 1.3] }, { k: 'coral', g: 4, p: 0.3, on: 'sea', s: [1.2, 2.2] }, { k: 'reefrock', g: 7, p: 0.3, on: 'sea', s: [1.2, 2.4] },
    { k: 'shell', g: 6, p: 0.15, s: [1.2, 1.8] }, { k: 'drybush', g: 14, p: 0.12, s: [1.1, 1.5] }, { k: 'tree:azalea', g: 30, p: 0.2, s: [0.9, 1.2] },
  ],
  void: [
    { k: 'voidrock', g: 18, p: 0.3, s: [1.2, 2.4] }, { k: 'obelisk', g: 44, p: 0.25, b: 1, s: [1.6, 2.4] }, { k: 'riftshard', g: 2.5, p: 0.4, on: 'rift', s: [1.4, 2.4] },
    { k: 'darkcrystal', g: 14, p: 0.3, b: 0.7, s: [1.2, 2.2] },
  ],
};
const RECIPE_SEED = Object.fromEntries(Object.entries(RECIPES).map(([r, list]) => [r, list.map((_, n) => 900 + REGION_IDS.indexOf(r) * 37 + n * 7)]));

/* ---------- the Citadel at true size (SPEC.md "The Citadel") ---------- */
// Positions are geo's anchors (the first town × TOWN); the buildings are the Universe's own size (its landmarks are
// 14–20 m across and 8–22 m tall, a door about 4 m). A building stands just behind its anchor (the spot its keeper
// serves from: its door), facing the Send Flame: w runs along the facade, d away from the plaza, h its height. `model`
// is the Universe landmark art.js fits to it. Heights here are over the town's ground (terrain.js TOWN_Y).
const BUILDINGS = {
  vault: { model: 'lockVault', w: 16, d: 16, h: 12, color: '#6a5acd' },
  exchange: { model: 'exchange', w: 17, d: 16, h: 15, color: '#ffb340' },
  council: { model: 'halls', w: 18, d: 16, h: 10, color: '#9fe0ff' },
  tavern: { model: 'lodge', w: 17, d: 16, h: 14, color: '#ff8a3d' },
  forge: { model: 'forge', w: 15, d: 15, h: 13, color: '#ff5a3a' },
};
const STALLS = { provisioner: '#8ad43a', toolwright: '#ffd23a', armourer: '#9aa6ff', curio: '#f4f6f0' }; // Barter Row, either side of the east avenue
/** Each guild's colour and emblem (art.js puts the emblem on its booth's roof). */
export const GUILD = {
  attack: ['#ff4a4a', 'sword'], defence: ['#5a8aff', 'shield'], magic: ['#b45aff', 'orb'], vitality: ['#ff6a9a', 'heart'],
  hashing: ['#7ac8ff', 'gem'], farming: ['#8ad43a', 'leaf'], fishing: ['#2ad0ff', 'fish'], forging: ['#ff8a3d', 'anvil'],
  trading: ['#ffd23a', 'coin'], warding: ['#c8ff2e', 'eye'], validating: ['#5affc8', 'cube'], bridging: ['#e0a060', 'arch'], spirit: ['#fff4dc', 'flame'],
};
/** The town's streets (0 none, 1 a street, 2 the plaza): four avenues, the Flame's plaza, the ring street. */
export const AVENUE_HALF = 2.3 * TOWN, PLAZA_R = 7.6 * TOWN, RING_STREET = [17.2 * TOWN, 1.25 * TOWN];
export function streetAt(x, y) {
  const dx = x - CX, dy = y - CY, r = Math.hypot(dx, dy);
  if (r < PLAZA_R) return 2;
  if (r < LAND.wallR + 2 && (Math.abs(dx) < AVENUE_HALF || Math.abs(dy) < AVENUE_HALF)) return 1;
  if (Math.abs(r - RING_STREET[0]) < RING_STREET[1]) return 1;
  return 0;
}
export const WALL_H = 8; // the walls' walkway, over the town's ground
/** The town and village folk who are the Universe's NPCs (game/meta/npcs.json: `walk` rounds in the town, a named
 *  villager in every village): the plan's simple walking figures leave room for them. */
export const NAMED_FOLK = { town: 3, villages: SITES.villages.map((v) => v.id) };
const outward = (x, y) => { const d = Math.hypot(x - CX, y - CY) || 1; return [(x - CX) / d, (y - CY) / d]; };
const faceIn = (ux, uy) => Math.atan2(-ux, -uy); // a turn whose front (+z) looks back at the Flame
function citadelPlan() {
  // posts: where the keepers who serve outdoors and the gate wardens stand (anchor id -> { x, y, ry }): they are the
  // Universe's NPCs now (npcPost), drawn and walked by js/meta/social/npcs.js; the buildings' keepers and the guilds'
  // masters serve from inside, in the rooms (rooms.js), so they have no post out here
  const P = { buildings: [], booths: [], stalls: [], market: [], signs: [], lamps: [], benches: [], trees: [], beds: [], posts: {}, folk: [], solids: [], walls: [] };
  const sign = (text, x, y, ry, z, w = 6.4, posts = false) => P.signs.push({ text, x, y, ry, z, w, posts });
  const rect = (x, y, w, d, ry, h, tag) => P.solids.push({ rect: [x, y, w, d, ry], h, tag });
  const disc = (x, y, r, h, tag) => P.solids.push({ disc: [x, y, r], h, tag });
  for (const [id, b] of Object.entries(BUILDINGS)) {
    const A = ANCHORS[id], [ux, uy] = outward(...A.at), back = b.d / 2 + 1.2, x = A.at[0] + ux * back, y = A.at[1] + uy * back, ry = faceIn(ux, uy);
    P.buildings.push({ id, ...b, x, y, ry, name: A.name });
    rect(x, y, b.w, b.d, ry, b.h, `land:${id}`);
    sign(A.name, A.at[0] + ux * 1.05, A.at[1] + uy * 1.05, ry, 6.4); // (against its front, over the door)
  }
  // Barter Row: a covered market street down the east avenue, two stalls each side behind their anchors
  for (const [id, color] of Object.entries(STALLS)) {
    const A = ANCHORS[id], north = A.at[1] < CY, s = north ? -1 : 1, y = A.at[1] + s * 6.2, ry = north ? 0 : Math.PI;
    P.stalls.push({ id, x: A.at[0], y, w: 13, d: 8, h: 6, ry, color, name: A.name });
    rect(A.at[0], y + s * 1.2, 13, 6, ry, 6, `land:${id}`); // (behind the counter: its front stays open)
    P.posts[id] = { x: A.at[0], y: A.at[1] + s * 4, ry }; // behind the counter
    sign(A.name, A.at[0], A.at[1] + s * 2.2, ry, 5.4, 5.2); // (on the canopy's front)
  }
  { // the market's roof: posts down both sides of the avenue, striped awnings over it
    const x0 = CX + 7 * TOWN, x1 = CX + 17 * TOWN;
    for (let k = 0; k <= 5; k++) for (const s of [-1, 1]) {
      const x = x0 + ((x1 - x0) * k) / 5, y = CY + s * (AVENUE_HALF + 0.8);
      P.market.push({ post: [x, y] });
      disc(x, y, 0.35, 7.2, 'land:market');
    }
    P.market.push({ roof: [x0, x1, AVENUE_HALF + 1.6, 7.2] });
  }
  for (const [skill, deg] of Object.entries(TUTOR_AT)) {
    if (deg == null || skill === 'forging') continue; // the Sage teaches Spirit in the garden; the Forge is the forgers' guild
    const A = ANCHORS[`tutor_${skill}`], [ux, uy] = outward(...A.at), x = A.at[0] + ux * 4.6, y = A.at[1] + uy * 4.6, ry = faceIn(ux, uy);
    P.booths.push({ id: skill, x, y, ry, w: 10, d: 6, h: 6.5, color: GUILD[skill][0], emblem: GUILD[skill][1], name: A.name });
    rect(A.at[0] + ux * 5.8, A.at[1] + uy * 5.8, 10, 4.6, ry, 6.5, 'land:booth');
    sign(A.name, A.at[0] + ux * 1.6, A.at[1] + uy * 1.6, ry, 5.2, 5.6); // (on the awning's front)
  }
  // the Hall of Legends spans the north avenue: two wings and an arch the street runs under
  const L = ANCHORS.legends.at;
  for (const s of [-1, 1]) rect(L[0] + s * (AVENUE_HALF + 7.5), L[1] - 3, 14, 16, 0, 13, 'land:legends');
  P.legends = { x: L[0], y: L[1], wing: AVENUE_HALF + 7.5, w: 14, d: 16, h: 13 };
  P.solids.push({ rect: [L[0], L[1] - 3, (AVENUE_HALF + 0.5) * 2, 14, 0], h: 16, y0: 11.5, tag: 'land:legends' }); // the arch's span (a roof)
  sign(ANCHORS.legends.name, L[0], L[1] + 4.2, 0, 10.4, 9);
  // the Shrine of Return: six pillars round the spot where the fallen wake
  const S = ANCHORS.shrine.at;
  P.shrine = { x: S[0], y: S[1], r: 11, h: 11 };
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; disc(S[0] + Math.cos(a) * 11, S[1] + Math.sin(a) * 11, 0.9, 11.5, 'land:shrine'); }
  P.posts.shrine = { x: S[0] - 1, y: S[1] + 0.6, ry: 0 }; // (by the stone, facing where the fallen wake: within its keeper's ear)
  sign(ANCHORS.shrine.name, S[0], S[1] - 11.5, 0, 9.5, 8); // high on the halo, over the heads of those walking in
  // the Sage's Garden: a hedge ring with four ways in, crystal trees outside its corners, the Sage's pavilion over the anchor
  const Gd = ANCHORS.garden.at;
  P.garden = { x: Gd[0], y: Gd[1], r: 20, pavilion: 7 };
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2, off = Math.min(...[0, 0.5, 1, 1.5, 2].map((q) => Math.abs(a / Math.PI - q)));
    if (off < 0.07) continue;
    P.solids.push({ disc: [Gd[0] + Math.cos(a) * 20, Gd[1] + Math.sin(a) * 20, 1.1], h: 2.2, hedge: a, tag: 'land:hedge' });
  }
  for (const [dx, dy] of [[-21, -21], [21, -21], [-21, 21], [21, 21]]) { P.trees.push({ x: Gd[0] + dx, y: Gd[1] + dy, s: 1.6 }); disc(Gd[0] + dx, Gd[1] + dy, 0.8, 7, 'land:tree'); }
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + 0.26; disc(Gd[0] + Math.cos(a) * 6.4, Gd[1] + Math.sin(a) * 6.4, 0.3, 7, 'land:garden'); }
  P.posts.garden = { x: Gd[0], y: Gd[1] + 1.6, ry: 0 };
  sign(ANCHORS.garden.name, Gd[0] + 21, Gd[1] - 4.5, Math.PI / 2, 3.6, 6, true); // on its own posts by the east way in
  // the Send Flame: four columns carry the crown the Flame burns in; you stand under it
  P.flame = { x: CX, y: CY, r: 13, col: 8, h: 26 };
  for (const deg of [45, 135, 225, 315]) { const [x, y] = G.polar(deg, 8); disc(x, y, 0.9, 25, 'land:flame'); }
  for (const g of GATES) { // the gate wardens stand beside their anchors
    const A = ANCHORS[`warden_${g.id}`].at, a = (g.dir * Math.PI) / 180, tx = Math.cos(a), ty = Math.sin(a);
    P.posts[`warden_${g.id}`] = { x: A[0] + tx * 1.2, y: A[1] + ty * 1.2, ry: (-g.dir * Math.PI) / 180 + Math.PI }; // (a step aside: whoever faces them stands at the anchor)
  }
  const blocked = (x, y, pad) => P.solids.some((o) => (o.rect ? Math.abs(x - o.rect[0]) < Math.max(o.rect[2], o.rect[3]) / 2 + pad && Math.abs(y - o.rect[1]) < Math.max(o.rect[2], o.rect[3]) / 2 + pad : Math.hypot(x - o.disc[0], y - o.disc[1]) < o.disc[2] + pad));
  for (const g of GATES) for (let r = PLAZA_R + 4; r < LAND.wallR - 6; r += 13) for (const s of [-1, 1]) { // lamps down both sides of each avenue
    const a = (g.dir * Math.PI) / 180, [x0, y0] = G.polar(g.dir, r), x = x0 + Math.cos(a) * s * (AVENUE_HALF + 1.4), y = y0 + Math.sin(a) * s * (AVENUE_HALF + 1.4);
    if (Math.hypot(x - Gd[0], y - Gd[1]) < 24 || blocked(x, y, 1.5)) continue;
    P.lamps.push({ x, y });
  }
  for (let k = 0; k < 12; k++) { const [x, y] = G.polar(15 + k * 30, PLAZA_R - 3); if (!blocked(x, y, 1)) P.lamps.push({ x, y }); } // the plaza's ring
  for (const deg of [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5]) { const [x, y] = G.polar(deg, PLAZA_R - 9); P.benches.push({ x, y, ry: (-deg * Math.PI) / 180 }); }
  for (const deg of [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5]) { const [x, y] = G.polar(deg, PLAZA_R + 6); if (!blocked(x, y, 3)) P.beds.push({ x, y, r: 3.2 }); } // flower beds round the plaza
  // walls: each face of the octagon from corner to corner, the gate gaps cut out; towers at the corners and either
  // side of each gate (the blocked line itself is geo's)
  G.WALL.forEach((p, i) => {
    const q = G.WALL[(i + 1) % 8], len = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    const gaps = [];
    for (const g of GATES) {
      const t = (g.at[0] - p[0]) * ux + (g.at[1] - p[1]) * uy, d = Math.abs((g.at[0] - p[0]) * uy - (g.at[1] - p[1]) * ux);
      if (d < 1 && t > 0 && t < len) gaps.push([t - G.GATE_HALF - 0.2, t + G.GATE_HALF + 0.2]);
    }
    let t0 = 0;
    for (const [g0, g1] of [...gaps, [len, len]]) {
      if (g0 - t0 > 0.5) {
        const m = (t0 + g0) / 2, x = p[0] + ux * m, y = p[1] + uy * m;
        P.walls.push({ a: [p[0] + ux * t0, p[1] + uy * t0], b: [p[0] + ux * g0, p[1] + uy * g0] });
        P.solids.push({ rect: [x, y, g0 - t0, G.WALL_THICK, -Math.atan2(uy, ux)], h: WALL_H, y0: -8, wall: true, tag: 'land:wall' });
      }
      t0 = g1;
    }
  });
  P.towers = G.WALL.map(([x, y]) => ({ x, y, r: 4, h: 14 }));
  P.gatehouses = GATES.map((g) => {
    const a = (g.dir * Math.PI) / 180, tx = Math.cos(a), ty = Math.sin(a);
    return { id: g.id, x: g.at[0], y: g.at[1], dir: g.dir, towers: [-1, 1].map((s) => [g.at[0] + tx * s * (G.GATE_HALF + 3.4), g.at[1] + ty * s * (G.GATE_HALF + 3.4)]) };
  });
  for (const t of P.towers) disc(t.x, t.y, t.r, t.h, 'land:tower');
  for (const gh of P.gatehouses) {
    for (const [x, y] of gh.towers) disc(x, y, 3.2, 12.5, 'land:tower');
    P.solids.push({ rect: [gh.x, gh.y, G.GATE_HALF * 2 + 2, G.WALL_THICK + 1, (-gh.dir * Math.PI) / 180], h: 11, y0: 7.6, tag: 'land:gate' }); // the arch over the way in
  }
  // townsfolk walk the avenues and the ring street (simple figures: the named ones, NAMED_FOLK, are the Universe's NPCs)
  for (let k = NAMED_FOLK.town; k < 16; k++) {
    const onRing = k % 3 === 0, deg = (k * 47) % 360, r = onRing ? RING_STREET[0] : PLAZA_R + 8 + ((k * 13) % 60);
    const [x, y] = onRing ? G.polar(deg, r) : G.polar(Math.round(deg / 90) * 90 + (k % 2 ? 4 : -4), r);
    P.folk.push({ x, y, r: onRing ? 18 : 10, color: ['#ff8a3d', '#5ab4ff', '#ffd23a', '#c06aff', '#8ad43a', '#ff6ad5'][k % 6] });
  }
  return P;
}

/* ---------- villages and camps at true size ---------- */
// A village (geo's SITES.villages, VILLAGE_R of flattened ground) is a hamlet round a square: a well in the middle, the
// village's waystone at the square's edge (toward the Citadel), lamps round it, two benches and a market stall or two;
// round the square its buildings, each facing it with a flagstone walk to its door: a hall (one of the Universe's
// landmarks, small), two more of the Universe's places at cottage size (each region builds with its own: VILLAGE_PLACES)
// and the cottages; fenced gardens and a paddock rail or two on its outer edge, barrels and crates by the doors, and a
// few villagers going about their rounds (the well, a door, the stall, a garden gate). The paths (geo.js PATHS) come in
// to the square's edge: nothing is built on them. Laid out by its own seed, the same on every machine.
const HALL = { whisperwood: 'lodge', lakes: 'harvest', meadows: 'farm', hashrock: 'workshop', gorge: 'watchtower', ruins: 'chronicle', dunes: 'bazaar', spires: 'ledger', peaks: 'forge', mire: 'craft', reef: 'kiosk', void: 'codex' };
/** The Universe's places (models/meta/manifest.json landmarks) each region's villages build with, beside the hall. */
export const VILLAGE_PLACES = {
  whisperwood: ['quest', 'crier', 'ghosts'], lakes: ['stream', 'amm', 'pol'], meadows: ['harvest', 'grant', 'kiosk'],
  hashrock: ['craft', 'power', 'sequencer'], gorge: ['bounty', 'ladder', 'rental'], ruins: ['treasure', 'monster', 'rugEscrow'],
  dunes: ['shop', 'auction', 'offers'], spires: ['stats', 'uri', 'lab'], peaks: ['crown', 'lockVault', 'premium'],
  mire: ['bnpl', 'lending', 'drop'], reef: ['nftPool', 'rocket', 'curve'], void: ['heroDrop', 'idoffice', 'wall'],
};
/** The square's radius (paved), and where its lamps stand. */
export const SQUARE_R = 11;
const FOLK_COLOURS = ['#ff8a3d', '#5ab4ff', '#ffd23a', '#c06aff', '#8ad43a', '#ff6ad5'];
export function villagePlan(v) {
  const TAU = Math.PI * 2, next = G.rng((v.x * 7 + v.y * 13) | 0), at = (a, r) => [v.x + Math.cos(a) * r, v.y + Math.sin(a) * r];
  const way = SITES.waystones.find((w) => w.village === v.id) ?? null;
  const out = { id: v.id, name: v.name ?? null, x: v.x, y: v.y, region: v.region, square: { x: v.x, y: v.y, r: SQUARE_R }, way, houses: [], lamps: [], fences: [], walks: [], stalls: [], benches: [], props: [], folk: [], well: { x: v.x, y: v.y, r: 1.8 } };
  const clearOfWay = (x, y, r) => !way || Math.hypot(x - way.x, y - way.y) > r + 2.5;
  const okAt = (x, y, r) => walkAt(x, y) && G.roadGap(x, y) > r + 2 && clearOfWay(x, y, r) && [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dy]) => walkAt(x + dx, y + dy) && !crossingAt(x + dx, y + dy));
  const clearOf = (x, y, r, list) => !list.some((o) => Math.hypot(o.x - x, o.y - y) < (o.rad ?? 1.5) + r + 3);
  const places = VILLAGE_PLACES[v.region] ?? [], k0 = Math.max(0, SITES.villages.indexOf(v));
  // the buildings, round the square, each facing it: the hall first, two places, the rest cottages
  const n = 8 + Math.floor(next() * 3), a0 = next() * TAU;
  for (let k = 0; k < n; k++) {
    const kind = k === 0 ? 'hall' : k === 3 || k === 6 ? 'place' : 'cottage', a = a0 + (k / n) * TAU + (next() - 0.5) * 0.25;
    const r0 = kind === 'hall' ? 30 : kind === 'place' ? 27 + next() * 6 : 22 + next() * 18;
    const w = kind === 'hall' ? 12 : kind === 'place' ? 9.5 : 7.5 + next() * 3.5, d = kind === 'hall' ? 11 : kind === 'place' ? 9.5 : 6.5 + next() * 2.5;
    const h = kind === 'hall' ? 9 : kind === 'place' ? 8 : 4.6 + next() * 2.4, rad = Math.hypot(w, d) / 2, roof = next() < 0.5 ? 'gable' : 'hip', tint = next();
    let spot = null;
    const turns = kind === 'hall' ? Array.from({ length: 24 }, (_, j) => (j % 2 ? 1 : -1) * Math.ceil(j / 2) * (TAU / 24)) : [0, 0.12, -0.12, 0.24, -0.24];
    for (const da of turns) {
      for (const r of [r0, r0 + 6, r0 - 5]) { const [x, y] = at(a + da, r); if (Math.hypot(x - v.x, y - v.y) + rad < G.VILLAGE_R && okAt(x, y, rad) && clearOf(x, y, rad, out.houses)) { spot = [x, y]; break; } }
      if (spot) break;
    }
    if (!spot) continue;
    const model = kind === 'hall' ? HALL[v.region] || 'lodge' : kind === 'place' && places.length ? places[(k0 + (k === 3 ? 0 : 1)) % places.length] : null;
    const ry = Math.atan2(v.x - spot[0], v.y - spot[1]); // (its front, +z, looks at the well)
    out.houses.push({ x: spot[0], y: spot[1], w, d, h, rad, ry, roof, tint, kind, hall: kind === 'hall' ? model : null, model });
  }
  for (let j = 0; j < 36 && out.houses.length < 6; j++) { // (a small village: cottages wherever there's room)
    const a = a0 + j * 2.4, r = 24 + (j % 4) * 5, w = 7 + next() * 2, d = 6.5 + next() * 1.5, rad = Math.hypot(w, d) / 2, [x, y] = at(a, r);
    if (r + rad < G.VILLAGE_R && okAt(x, y, rad) && clearOf(x, y, rad, out.houses)) out.houses.push({ x, y, w, d, h: 4.6 + next() * 2, rad, ry: Math.atan2(v.x - x, v.y - y), roof: next() < 0.5 ? 'gable' : 'hip', tint: next(), kind: 'cottage', hall: null, model: null });
  }
  // a flagstone walk from the square's edge to every door
  for (const o of out.houses) {
    const dx = Math.sin(o.ry) * (o.d / 2 + 0.6), dy = Math.cos(o.ry) * (o.d / 2 + 0.6), door = [o.x + dx, o.y + dy], l = Math.hypot(door[0] - v.x, door[1] - v.y) || 1;
    o.door = door.map((q) => Math.round(q * 10) / 10);
    if (l > SQUARE_R + 1) out.walks.push([v.x + ((door[0] - v.x) / l) * SQUARE_R, v.y + ((door[1] - v.y) / l) * SQUARE_R, door[0], door[1]].map((q) => Math.round(q * 10) / 10));
  }
  const offWalks = (x, y, r) => !out.walks.some((w) => segDist(x, y, ...w) < r + 1.2);
  for (let k = 0; k < 6; k++) { const [x, y] = at(a0 + ((k + 0.5) / 6) * TAU, SQUARE_R + 2); if (walkAt(x, y) && clearOfWay(x, y, 0.5) && offWalks(x, y, 0.3)) out.lamps.push({ x, y }); }
  // the square: two benches looking at the well, a market stall or two at its edge
  for (let k = 0; k < 2; k++) { const a = a0 + Math.PI * (0.35 + k), [x, y] = at(a, 7.5); if (walkAt(x, y) && clearOfWay(x, y, 1)) out.benches.push({ x, y, ry: Math.atan2(v.x - x, v.y - y) }); }
  for (let k = 0; k < 3 && out.stalls.length < 2; k++) {
    const a = a0 + ((k * 2 + 1) / 6) * TAU + 0.5, [x, y] = at(a, SQUARE_R + 5.5);
    if (okAt(x, y, 2.6) && offWalks(x, y, 2.6) && clearOf(x, y, 2.6, out.houses)) out.stalls.push({ x, y, ry: Math.atan2(v.x - x, v.y - y), rad: 2.6, tint: next() });
  }
  // gardens in the gaps between buildings, and a paddock rail or two on the outer edge
  for (let k = 0; k < 12 && out.fences.length < 2; k++) {
    const a = a0 + ((k * 2 + 1) / Math.max(n, 6)) * TAU + 0.35, [x, y] = at(a, k < 6 ? 44 : 40);
    if (okAt(x, y, 6) && clearOf(x, y, 6, out.houses) && clearOf(x, y, 6, out.fences.filter((f) => f.w)) && offWalks(x, y, 6)) out.fences.push({ x, y, w: 10, d: 7, ry: a });
  }
  for (let k = 0, rails = 0; k < 12 && rails < 3; k++) {
    const a = a0 + ((k + 0.5) / 12) * TAU, r = 50 - (k % 2) * 3, p = at(a - 0.13, r), q = at(a + 0.13, r), m = at(a, r);
    if ([p, q, m].every(([x, y]) => okAt(x, y, 1) && clearOf(x, y, 1, out.houses) && clearOf(x, y, 5, out.fences.filter((f) => f.w))) && G.roadGap(...m) > 4) (out.fences.push({ run: [...p, ...q].map((c) => Math.round(c * 10) / 10) }), rails++);
  }
  // barrels and crates beside the cottages' doors
  for (const o of out.houses) {
    if (o.kind === 'hall') continue;
    const sx = Math.cos(o.ry), sy = -Math.sin(o.ry), side = next() < 0.5 ? -1 : 1, x = o.door[0] + sx * side * (o.w / 2 - 0.6), y = o.door[1] + sy * side * (o.w / 2 - 0.6);
    if (walkAt(x, y) && offWalks(x, y, 0.2)) out.props.push({ k: next() < 0.55 ? 'barrel' : 'crate', x, y, r: next() * TAU });
  }
  // a few villagers (simple figures: the village's named one, the Universe's NPC, stands for one more) and their rounds
  const stops = [...out.houses.filter((o) => o.kind === 'cottage').map((o) => o.door), ...out.stalls.map((o) => [o.x + Math.sin(o.ry) * 2.2, o.y + Math.cos(o.ry) * 2.2]), ...out.fences.filter((f) => f.w).map((f) => [f.x, f.y])].filter(([x, y]) => walkAt(x, y));
  for (let k = 0; k < 3; k++) { // (by way of the square between stops: every door, stall and gate faces it)
    const a = next() * TAU, [x, y] = at(a, 3.4), mine = [[x, y]];
    for (let j = 0; j < 3 && stops.length; j++) mine.push(stops[Math.floor(next() * stops.length)], at(a + (j + 1) * 2.1, 3.4 + next() * 4));
    out.folk.push({ x, y, r: 10, color: FOLK_COLOURS[(k + k0) % FOLK_COLOURS.length], stops: mine.map(([px, py]) => [Math.round(px * 10) / 10, Math.round(py * 10) / 10]) });
  }
  return out;
}
/** A camp's tents round its fire (the fire is the camp's own spot, kept open). */
export function campPlan(c) {
  const out = [];
  for (let k = 0; k < 3; k++) {
    const a = G.hash(k, c.x, 47) * 0.6 + (k / 3) * Math.PI * 2, x = c.x + Math.cos(a) * 8, y = c.y + Math.sin(a) * 8;
    if (walkAt(x, y)) out.push({ k: 'tent', x, y, r: Math.atan2(c.x - x, c.y - y), s: 2.4, b: 2.1, region: c.region });
  }
  return out;
}

/* ---------- a chunk's facts ---------- */
/** Could anything in the square [x0, x0+s) × [y0, y0+s) be blocked or wet? (false: every metre of it is plain ground) */
export function featuresNear(x0, y0, s) {
  const x1 = x0 + s, y1 = y0 + s, pad = 4;
  const cx = clamp(CX, x0, x1), cy = clamp(CY, y0, y1), dMin = Math.hypot(cx - CX, cy - CY);
  const dMax = Math.max(...[[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => Math.hypot(x - CX, y - CY)));
  const boxNear = (bx0, by0, bx1, by1) => bx1 >= x0 - pad && bx0 <= x1 + pad && by1 >= y0 - pad && by0 <= y1 + pad;
  if (dMin < LAND.wallR / Math.cos(Math.PI / 8) + 4 && dMax > LAND.wallR - 4) return true; // the walls
  if (dMax > LAND.rimR + G.EDGE_PAST - 2 || x0 < 34 || y0 < 34 || x1 > W - 34 || y1 > H - 34) return true; // the edge
  if (y1 >= CY + 40 * G.K && dMax > 129 * G.K) return true; // the sea and the Reef's bay
  for (const L of G.LAKES) if (boxNear(L.cx - L.rx, L.cy - L.ry, L.cx + L.rx, L.cy + L.ry)) return true;
  for (const f of G.RIFTS) if (boxNear(f.cx - f.rx, f.cy - f.ry, f.cx + f.rx, f.cy + f.ry)) return true;
  for (const R of G.RIVERS) {
    const reach = R.w / 2 + (R.id === G.GORGE.river ? G.GORGE.half : 0) + pad;
    for (let i = 0; i < R.pts.length - 1; i++) {
      const [ax, ay] = R.pts[i], [bx, by] = R.pts[i + 1];
      if (boxNear(Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach) && segDist((x0 + x1) / 2, (y0 + y1) / 2, ax, ay, bx, by) < reach + s * 0.71) return true;
    }
  }
  return false;
}
/** The regions a square touches (a 5 × 5 look over it). */
function regionsIn(x0, y0, s) {
  const out = new Set();
  for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) out.add(G.regionAt(x0 + (i / 4) * s, y0 + (j / 4) * s));
  return out;
}
// a prop's ground: clear of roads, sites and the town
const inTown = (x, y) => G.insideWall(x, y) > -40;
function propFree(x, y, b) {
  if (inTown(x, y) || G.roadGap(x, y) < 2.5 + b) return false;
  return sitesGrid().clear(x, y, b + 1);
}
/** A tree's ground, point by point (the far forest asks the same, without a chunk's grid). */
function treeGround(x, y, b) {
  if (G.waterAt(x, y) || G.blockedAt(x, y)) return false;
  for (const [dx, dy] of [[b + 1.6, 0], [-b - 1.6, 0], [0, b + 1.6], [0, -b - 1.6]]) if (G.waterAt(x + dx, y + dy) || G.blockedAt(x + dx, y + dy)) return false;
  return true;
}
const slopeAt = (x, y, h) => Math.max(Math.abs(heightAt(x + 2, y) - h), Math.abs(heightAt(x, y + 2) - h)) / 2;
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * One chunk's facts, worked out a slice at a time (a generator: it yields every ~2 ms of work, and returns the facts).
 *   walk       Uint8Array(CHUNK²) of cell bytes (laid out as at cellWalk), or null: all plain ground
 *   props      [{ k, x, y (its ground), z, r (turn), s (scale), b? (blocking radius), far? }] (z is geo's y)
 *   crossings  the crossings that touch it
 */
export function* chunkJob(i, j) {
  const x0 = i * CHUNK, z0 = j * CHUNK, N = CHUNK, out = { i, j, x0, z0, walk: null, props: [], crossings: [] };
  let t0 = clock();
  const tick = () => clock() - t0 > 2;
  out.crossings = CROSSINGS.filter((c) => { const [a, b, cc, d] = crossBox(c, 2); return cc >= x0 && a <= x0 + N && d >= z0 && b <= z0 + N; });
  // 1. the walk grid, where anything in the chunk is blocked or wet
  if (featuresNear(x0, z0, N)) {
    const walk = new Uint8Array(N * N);
    let blocked = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = x0 + x + 0.5, py = z0 + y + 0.5, b = G.blockedAt(px, py), w = G.waterAt(px, py);
        const ok = !b && (!w || (WALK_WATER.has(w) && !!onCrossingIn(out.crossings, px, py)));
        walk[y * N + x] = (ok ? 1 : 0) | (WI[w] << 1) | (BI[b] << 4);
        if (!ok) blocked++;
      }
      if (tick()) { yield; t0 = clock(); }
    }
    // a drop's lip: the ground is drawn at 2 m a step (stream-land.js), so the last two metres before a sheer edge (the
    // gorge's chasm, a rift) already slope away in what's drawn. Nobody stands there: the drop's cells reach two metres
    // further onto the rim (never over a crossing: its deck is the way on)
    let drops = false;
    for (let k = 0; k < N * N && !drops; k++) { const b = (walk[k] >> 4) & 7; drops = b === BI.chasm || b === BI.void; }
    if (drops) {
      const isDrop = (x, y) => {
        if (x >= 0 && y >= 0 && x < N && y < N) { const b = (walk[y * N + x] >> 4) & 7; return b === BI.chasm || b === BI.void; }
        const b = G.blockedAt(x0 + x + 0.5, z0 + y + 0.5);
        return b === 'chasm' || b === 'void';
      };
      const lip = [];
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          if (!(walk[y * N + x] & 1) || onCrossingIn(out.crossings, x0 + x + 0.5, z0 + y + 0.5)) continue;
          let near = false;
          for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) near = (dx || dy) && isDrop(x + dx, y + dy);
          if (near) lip.push(y * N + x);
        }
        if (tick()) { yield; t0 = clock(); }
      }
      for (const k of lip) walk[k] &= ~1;
      blocked += lip.length;
    }
    if (blocked) out.walk = walk;
  }
  const W8 = out.walk;
  const cell = (x, y) => { const cx = Math.floor(x - x0), cy = Math.floor(y - z0); return cx >= 0 && cy >= 0 && cx < N && cy < N ? (W8 ? W8[cy * N + cx] : 1) : -1; };
  const walkable = (x, y) => { const c = cell(x, y); return c < 0 ? walkAt(x, y) : !!(c & 1); };
  const wetAt = (x, y) => { const c = cell(x, y); return c < 0 ? G.waterAt(x, y) : WATER_KINDS[(c >> 1) & 7]; };
  const dryNear = (x, y, d) => [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]].some(([dx, dy]) => { const c = cell(x + dx, y + dy); return c < 0 ? walkAt(x + dx, y + dy) && !G.waterAt(x + dx, y + dy) : (c & 1) && !((c >> 1) & 7); });
  const waterNear = (x, y, d) => [[d, 0], [-d, 0], [0, d], [0, -d], [d * 0.7, d * 0.7], [-d * 0.7, -d * 0.7], [d * 0.7, -d * 0.7], [-d * 0.7, d * 0.7]].some(([dx, dy]) => { const w = G.waterAt(x + dx, y + dy); return w && w !== 'lava'; });
  // 2. props, region by region, recipe by recipe
  for (const region of regionsIn(x0, z0, N)) {
    const recipe = RECIPES[region];
    if (!recipe) continue;
    for (let n = 0; n < recipe.length; n++) {
      const rc = recipe[n], seed = RECIPE_SEED[region][n], on = rc.on || 'land', g = rc.g;
      if (on !== 'land' && !W8) continue; // (water, rims and rifts: only where the chunk has some)
      for (let cj = Math.floor(z0 / g); cj * g < z0 + N; cj++) {
        for (let ci = Math.floor(x0 / g); ci * g < x0 + N; ci++) {
          if (h01(ci, cj, seed) >= rc.p) continue;
          const x = Math.round((ci + 0.15 + h01(ci, cj, seed + 1) * 0.7) * g * 100) / 100, y = Math.round((cj + 0.15 + h01(ci, cj, seed + 2) * 0.7) * g * 100) / 100;
          if (x < x0 || y < z0 || x >= x0 + N || y >= z0 + N) continue; // (each candidate belongs to the one chunk it falls in)
          if (rc.clump && G.noise(x, y, rc.clump[0], seed) < rc.clump[1]) continue;
          if (G.regionAt(x, y) !== region) continue;
          const s = rc.s[0] + (rc.s[1] - rc.s[0]) * h01(ci, cj, seed + 4), b = (rc.b || 0) * s, rot = h01(ci, cj, seed + 3) * Math.PI * 2;
          let y3;
          if (on === 'land') {
            if (!propFree(x, y, b)) continue;
            if (rc.k.startsWith('tree:') && rc.b) { if (!treeGround(x, y, b)) continue; }
            else if (!walkable(x, y) || wetAt(x, y) || (b && [[b, 0], [-b, 0], [0, b], [0, -b]].some(([dx, dy]) => !walkable(x + dx, y + dy) || wetAt(x + dx, y + dy)))) continue;
            if (rc.near && !waterNear(x, y, rc.near)) continue;
            y3 = heightAt(x, y);
            if (rc.alt && (y3 < rc.alt[0] || y3 > rc.alt[1] + G.noise(x, y, 120, seed) * 40)) continue;
            if (b && slopeAt(x, y, y3) > 0.9) continue; // (nothing big stands on a cliff)
          } else {
            const c = cell(x, y);
            if (c < 0) continue;
            const w = WATER_KINDS[(c >> 1) & 7], bk = BLOCK_KINDS[(c >> 4) & 7];
            if (on === 'water') { if (!w || w === 'lava' || (c & 1) || !dryNear(x, y, 2)) continue; }
            else if (on === 'deep') { if ((w !== 'lake' && w !== 'pond') || (c & 1) || dryNear(x, y, 6)) continue; }
            else if (on === 'sea') { if (w !== 'sea' || (c & 1) || !dryNear(x, y, 14)) continue; }
            else if (on === 'rim') { if (bk !== 'chasm' || !dryNear(x, y, 1.5)) continue; }
            else if (on === 'rift') { if (bk !== 'void' || !dryNear(x, y, 1.5)) continue; }
            if (onCrossingIn(out.crossings, x, y)) continue;
            y3 = on === 'deep' ? waterLevelAt(x, y) ?? heightAt(x, y) : heightAt(x, y);
            if (on === 'rim' || on === 'rift') { // stand on the edge, not down in the drop
              let best = -Infinity;
              for (const [dx, dy] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (walkable(x + dx, y + dy)) best = Math.max(best, heightAt(x + dx, y + dy));
              y3 = best > -Infinity ? best : y3;
            }
          }
          const p = { k: rc.k, x: Math.round(x * 100) / 100, y: Math.round(y3 * 100) / 100, z: Math.round(y * 100) / 100, r: Math.round(rot * 100) / 100, s: Math.round(s * 100) / 100 };
          if (b && on === 'land') p.b = Math.round(b * 100) / 100;
          if (rc.far) p.far = 1;
          out.props.push(p);
        }
        if (tick()) { yield; t0 = clock(); }
      }
    }
  }
  return out;
}
/** chunkJob, run to the end at once (the tests, and the chunk under a hero who just arrived). */
export function chunkFacts(i, j) {
  const g = chunkJob(i, j);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
/** The trees of the square [x0, x0+s) × [z0, z0+s), each kept with chance `keep` (the far forest: cones, from afar). */
export function* treesJob(x0, z0, s, keep = 1) {
  const out = [];
  let t0 = clock();
  for (const region of regionsIn(x0, z0, s)) {
    const recipe = RECIPES[region];
    if (!recipe) continue;
    for (let n = 0; n < recipe.length; n++) {
      const rc = recipe[n];
      if (!rc.far) continue;
      const seed = RECIPE_SEED[region][n], g = rc.g;
      for (let cj = Math.floor(z0 / g); cj * g < z0 + s; cj++) {
        for (let ci = Math.floor(x0 / g); ci * g < x0 + s; ci++) {
          if (h01(ci, cj, seed) >= rc.p || h01(ci, cj, seed + 9) >= keep) continue;
          const x = (ci + 0.15 + h01(ci, cj, seed + 1) * 0.7) * g, y = (cj + 0.15 + h01(ci, cj, seed + 2) * 0.7) * g;
          if (x < x0 || y < z0 || x >= x0 + s || y >= z0 + s) continue;
          if (rc.clump && G.noise(x, y, rc.clump[0], seed) < rc.clump[1]) continue;
          if (G.regionAt(x, y) !== region) continue;
          const sc = rc.s[0] + (rc.s[1] - rc.s[0]) * h01(ci, cj, seed + 4), b = (rc.b || 0) * sc;
          if (!propFree(x, y, b) || !treeGround(x, y, b)) continue;
          const h = heightAt(x, y);
          if (rc.alt && (h < rc.alt[0] || h > rc.alt[1] + G.noise(x, y, 120, seed) * 40)) continue;
          if (b && slopeAt(x, y, h) > 0.9) continue;
          out.push({ k: rc.k, x, y: h, z: y, s: sc });
        }
        if (clock() - t0 > 2) { yield; t0 = clock(); }
      }
    }
  }
  return out;
}

/* ---------- the Universe NPCs' posts (game/meta/npcs.json, home.land "citadel": js/meta/social/npcs.js) ---------- */
// A post is where an NPC stands when someone comes to it (facing out, toward whoever walks up), and `path` the round it
// walks while nobody needs it: a room's keeper visits the stations of its room's daily loop (standing behind each, as
// if working it); a keeper outdoors works its open room's stations or paces its counter; a warden paces along its
// gate; the town folk walk their rounds (the plaza's lamps, the avenues, the flower beds); a villager the well; a
// merchant beside its cart; a camp's scout round its tents; a traveller up and down its path between two villages. Coordinates are the land's metres (y south); `floor` is a room's floor height (its NPC
// stands on it, and only shows while you're in that room), null outdoors, where the ground is the land's.
const sideOf = (x, y, ry, d) => [x + Math.cos(ry) * d, y - Math.sin(ry) * d]; // (d metres to the right of a turn ry)
/** A spot `d` metres from (x, y) toward (tx, ty). */
const toward = (x, y, tx, ty, d) => { const l = Math.hypot(tx - x, ty - y) || 1; return [x + ((tx - x) / l) * d, y + ((ty - y) / l) * d]; };
/**
 * Where a Sendlands NPC stands and what it walks: { x, y, ry, room, floor, path: [[x, y], …], pace, wait: [min, max] }
 * (`pace` m/s on its round), or null when its home names nothing in the land. `home` is npcs.json's: { anchor, room } a
 * keeper inside its room ({ room } alone: a trading post's keeper in its cellar), { anchor } outdoors (a plan post),
 * { walk } a town round, { village }, { site } a merchant (its cart) or a camp's scout (its fire), { path } a traveller
 * (geo.js PATHS: there and back, a waypoint every 30 m or so).
 */
export function npcPost(home, A = landArea()) {
  if (!home || home.land !== 'citadel') return null;
  const R = (x, y) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  if (home.room) {
    const room = ROOM_BY_ID.get(home.room);
    if (!room || room.open || !room.keeper) return null;
    const [x, y] = room.keeper.at, keep = (lx, ld) => R(...toWorld(room, Math.max(-room.w / 2 + 1.2, Math.min(room.w / 2 - 1.2, lx)), Math.max(2.5, Math.min(room.d - 1.2, ld))));
    const path = STATIONS.filter((st) => st.room === room.id).map((st) => keep(st.lx + (st.lx > 0 ? -1.7 : 1.7), st.ld - 0.4)); // (beside each station, on the room's middle side: its prop stands in front of it)
    return { x, y, ry: room.ry + Math.PI, room: room.id, floor: room.floor, path: [[x, y], ...path], pace: 0.9, wait: [4, 8] };
  }
  const plan = A.plan;
  if (home.anchor && plan.posts[home.anchor]) {
    const p = plan.posts[home.anchor], open = ROOM_BY_ID.get(home.anchor);
    let path;
    if (open?.open) path = STATIONS.filter((st) => st.room === open.id).map((st) => R(...toward(st.x, st.y, p.x, p.y, 1.3))); // (the garden's beds, the shrine's candles)
    else if (/^warden_/.test(home.anchor)) path = [-3, 3].map((d) => R(...sideOf(p.x, p.y, p.ry, d))); // (along the gate)
    else path = [-2.4, 2.4].map((d) => R(p.x + d, p.y)); // (a stall's keeper, along its counter)
    return { x: p.x, y: p.y, ry: p.ry, room: null, floor: null, path: [[p.x, p.y], ...path], pace: 0.8, wait: [3, 7] };
  }
  if (home.walk) {
    const round = home.walk === 'lamps' ? Array.from({ length: 12 }, (_, k) => G.polar(15 + k * 30, PLAZA_R - 4.2))
      : home.walk === 'beds' ? plan.beds.map((b) => toward(b.x, b.y, CX, CY, b.r + 1.2))
      : home.walk === 'avenues' ? GATES.flatMap((g) => [G.polar(g.dir, PLAZA_R + 3), G.polar(g.dir, LAND.wallR - 24), G.polar(g.dir, PLAZA_R + 3)])
      : null;
    if (!round?.length) return null;
    const [x, y] = R(...round[0]);
    return { x, y, ry: Math.atan2(CX - x, CY - y), room: null, floor: null, path: round.map((p) => R(...p)), pace: home.walk === 'avenues' ? 2.6 : 0.9, wait: home.walk === 'avenues' ? [1, 3] : [4, 9], loop: true };
  }
  if (home.village) {
    const v = A.villages.find((k) => k.id === home.village);
    if (!v) return null;
    const ring = Array.from({ length: 6 }, (_, k) => [v.x + Math.cos((k / 6) * Math.PI * 2) * 6, v.y + Math.sin((k / 6) * Math.PI * 2) * 6]).filter(([x, y]) => walkAt(x, y));
    const [x, y] = R(...(ring[0] ?? [v.x + 4, v.y]));
    return { x, y, ry: Math.atan2(v.x - x, v.y - y), room: null, floor: null, path: ring.map((p) => R(...p)), pace: 0.7, wait: [4, 10] };
  }
  if (home.site && !A.sites.merchants.some((m) => m.id === home.site)) {
    const c = A.sites.camps.find((m) => m.id === home.site);
    if (!c) return null;
    // a camp's scout: three metres out from its fire on the side toward the Citadel, turned a little toward the fire
    // (whoever walks up to it stands at the fire's edge: within the camp's reach), walking round between its tents
    const toC = Math.atan2(CX - c.x, CY - c.y), spot = (a, r) => [c.x + Math.sin(a) * r, c.y + Math.cos(a) * r];
    let x = null, y = null, a = toC;
    for (const da of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, Math.PI]) { const [px, py] = spot(toC + da, 3); if (walkAt(px, py)) { [x, y] = R(px, py); a = toC + da; break; } }
    if (x == null) return null;
    const tents = (A.camps.find((k) => k.id === c.id)?.props ?? []).map((t) => Math.atan2(t.x - c.x, t.y - c.y));
    const round = [...tents.map((ta) => ta + Math.PI / 3), a + 0.9].map((ra) => spot(ra, 4.4)).filter(([px, py]) => walkAt(px, py)).map((p) => R(...p));
    return { x, y, ry: a + Math.PI - 1.15, room: null, floor: null, path: [[x, y], ...round], pace: 0.8, wait: [3, 8] };
  }
  if (home.path) {
    const P = G.PATHS.find((q) => q.id === home.path);
    if (!P) return null;
    // a traveller: along its path from end to end and back again, unhurried, a waypoint every 30 m or so (no long
    // stops; a short rest at either end)
    const pts = [];
    for (let i = 0; i < P.pts.length - 1; i++) {
      const [ax, ay] = P.pts[i], [bx, by] = P.pts[i + 1], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 30));
      for (let k = 0; k < n; k++) pts.push(R(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n));
    }
    pts.push(R(...P.pts[P.pts.length - 1]));
    const walk = pts.filter(([px, py]) => walkAt(px, py) && !crossingAt(px, py)), there = [...walk, walk[walk.length - 1], ...walk.slice(1, -1).reverse()];
    if (walk.length < 2) return null;
    const [x, y] = walk[0];
    return { x, y, ry: Math.atan2(walk[1][0] - x, walk[1][1] - y), room: null, floor: null, path: there, pace: 1.35, wait: [0.1, 0.6], loop: true, travels: true };
  }
  if (home.site) {
    const s = A.sites.merchants.find((m) => m.id === home.site);
    if (!s) return null;
    // behind its cart, facing the way the cart does (whoever comes to it stands at the cart's front: within the land's
    // reach of the cart), pacing along it
    const ry = Math.atan2(CX - s.x, CY - s.y), bx = s.x - Math.sin(ry) * 1.8, by = s.y - Math.cos(ry) * 1.8, [x, y] = R(bx, by);
    return { x, y, ry, room: null, floor: null, path: [[x, y], R(...sideOf(bx, by, ry, 1.3)), R(...sideOf(bx, by, ry, -1.3))], pace: 0.7, wait: [5, 10] };
  }
  return null;
}

/* ---------- landArea ---------- */
let memo = null;
/** The Sendlands as one object (built once; land mode and the tests share it). Cheap: no whole-land grids. */
export function landArea() {
  if (memo) return memo;
  const plan = citadelPlan(), shrineAt = ANCHORS.shrine.at;
  memo = {
    title: 'The Sendlands', land: true, size: [W, H], sky: 'day', town: false, layout: G.LAYOUT,
    sites: SITES, crossings: CROSSINGS, plan, villages: SITES.villages.map(villagePlan), camps: SITES.camps.map((c) => ({ id: c.id, x: c.x, y: c.y, region: c.region, props: campPlan(c) })),
    paths: G.PATHS, lairs: G.LAIRS,
    sea: (x, y) => !!G.waterAt(x, y), beach: () => false,
    start: { x: CX, y: CY + PLAZA_R - 8 }, arrive: {}, wake: { x: shrineAt[0], y: shrineAt[1] + 4 }, // you start on the south side of the plaza; the fallen wake at the Shrine of Return
    portal: { x: CX - 4 * TOWN, y: CY + 4 * TOWN, href: '/world', name: 'Sendy Universe' }, // the way home, beside the Flame (clear of its columns)
    signs: plan.signs.map((s) => ({ x: s.x, z: s.y, y: s.z + 1, name: s.text, near: 30 })),
    CHUNK, CHUNKS, chunkOf, chunkFacts, chunkJob, treesJob, walkAt, crossingAt, deckY,
    regionAt: G.regionAt, levelAt: G.levelAt, groundY: TOWN_Y, seaY: SEA_Y,
  };
  return memo;
}
