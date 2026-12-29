// A Kingdom Realm area's tile grid (moved out of world3d/main.js, the same rules exactly): where nobody may stand
// (`blocked`, the old engine's collision grid: water, rock, buildings, trees, bushes, fences, the pit's wall, the
// Colosseum's footprint; doors and gates open), every object placed on the map (`placed`: trees, bushes, stumps,
// rocks round the ponds, the buildings), and the world queries the ground is painted from (in the old 2D page's pixel
// space, 16 px a tile). Pure: no three.js, no DOM.
//
//   const g = areaGrid(realmAreas({ plot }), 'cave', { caveRows })   (caveRows: the old cave map's rows, for 1F)
//   g.A, g.W, g.H, g.blocked[y][x], g.walk (Uint8Array, 1 = walkable), g.placed, g.ladders, g.hatches, g.flags, g.q
import { T, hash, distSeg } from './data.js';
import { FLOORS, floorMap, BELOW, ABOVE } from '../world3d/mine.js';
import { ARENA_CENTER, ARENA_RADIUS, standBlocked } from '../world3d/arena.js';

/** Smooth value noise (the ground painter's and the tall grass's). */
export function vnoise(x, y, s) {
  const gx = x / s, gy = y / s, x0 = Math.floor(gx), y0 = Math.floor(gy);
  const u = (gx - x0) ** 2 * (3 - 2 * (gx - x0)), v = (gy - y0) ** 2 * (3 - 2 * (gy - y0));
  const a = hash(x0, y0, 7), b = hash(x0 + 1, y0, 7), c = hash(x0, y0 + 1, 7), d = hash(x0 + 1, y0 + 1, 7);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** How a shore and a path's edge wander. What stands where goes by a step for every four pixels (so it stays where it
 *  has always been); the ground is painted with the same wander drawn smooth (`soft`), without a corner in it. */
export const wander = (x, y, s, soft = false) => (soft ? (vnoise(x + s * 613, y + s * 271, 5) - 0.5) * 1.3 : hash(x >> 2, y >> 2, s) - 0.5);

export function areaGrid(AREAS, AREA, { caveRows = null } = {}) {
  const A = AREAS[AREA] || AREAS.fields;
  // a floor of the Mine: its map is generated (mine.js); 1F builds on the old cave map
  const MINE = FLOORS[AREA] ? floorMap(AREA, A.map ? caveRows : null) : null;
  if (MINE) A.size = [MINE.rows[0].length, MINE.rows.length];
  const [MAP_W, MAP_H] = A.size || (AREA === 'workshop' ? [14, 10] : [48, 36]);
  const DAY = A.sky === 'day'; // blue sky, clouds and real mountains instead of the neon backdrop
  const TOWN = !!A.town;
  const INDOOR = !!A.indoor; // a room: plank floor, walls, warm lamps, no sky     // city areas use the Phaser town look: timber cottages, cobbles, no neon
  const UNDER = !!MINE;       // underground: no sky, dark fog, torches and a lantern
  const COLO = A.colosseum;   // the landmark ring in the overworld, if this map has one
  const ARENA = !!A.arena;    // PvP: player hits do damage here
  const STANDS = !!A.stands;  // the spectators' side of the same pit: no damage either way
  const PIT = ARENA || STANDS;
  const [ARENA_X, ARENA_Z] = ARENA_CENTER, ARENA_R = ARENA_RADIUS; // pit centre and radius, in tiles
  const ARENA_PADS = [0, Math.PI / 2, Math.PI, -Math.PI / 2 + 0.6].map((a) => [ARENA_X + Math.cos(a) * 10.5, ARENA_Z + Math.sin(a) * 10.5]);
  const ARENA_COLS = [1, 3, 5, 7].map((k) => [ARENA_X + Math.cos(k * Math.PI / 4) * 6.5, ARENA_Z + Math.sin(k * Math.PI / 4) * 6.5]);
  const CAVE = MINE ? MINE.rows : null;
  /* Ladders between the Mine's floors, Pokémon style: the way down is a framed hole in the floor,
     the way up a ladder into an opening in the ceiling. You climb from the tile beside it (y + 1),
     which is also where you arrive when you come the other way. */
  const LADDERS = !MINE ? [] : [['down', MINE.down, BELOW[AREA]], ['up', MINE.up, ABOVE[AREA]]]
    .filter(([, at, to]) => at && to).map(([dir, at, to]) => ({ dir, x: at.x, y: at.y, to, floor: FLOORS[to] }));
  LADDERS.forEach((l) => { A.arrive[l.to] = { x: l.x, y: l.y + 1 }; });
  const { paths: PATHS, ponds: PONDS, tall: TALL, start: START, bushes: BUSHES, stumps: STUMPS, flowers: FLOWERS,
    trees: TREES, fences: FENCES = [], spawn: SPAWN_LIST } = A;
  const PLANKS = A.planks || [];
  for (let i = TREES.length - 1; i >= 0; i--) {
    const [tx, ty] = TREES[i];
    const open = A.exits.some(({ edge, range: [a, b] }) =>
      edge === 'n' ? ty <= 2 && tx >= a - 2 && tx <= b + 1 : edge === 's' ? ty >= MAP_H - 3 && tx >= a - 2 && tx <= b + 1
        : (edge === 'w' ? tx <= 2 : tx >= MAP_W - 4) && ty >= a - 2 && ty <= b + 1);
    if (open) TREES.splice(i, 1);
  }
  /* ---------- world queries (2D pixel space: 16 px per tile) ---------- */
  function pathEdge(x, y) {
    const tx = x / T, ty = y / T;
    let best = 1e9;
    for (const s of PATHS) best = Math.min(best, distSeg(tx, ty, s) - s[4]);
    return best + wander(x, y, 3) * 0.35 + (hash(x, y, 9) - 0.5) * 0.08;
  }
  function plankAt(x, y) {
    const tx = x / T, ty = y / T;
    for (let i = PLANKS.length - 1; i >= 0; i--) {
      const [x1, y1, x2, y2] = PLANKS[i];
      if (tx >= x1 && tx < x2 + 1 && ty >= y1 && ty < y2 + 1) return i;
    }
    return -1;
  }
  function waterAt(x, y, soft = false) {
    if (PLANKS.length && plankAt(x, y) >= 0) return -1;
    const tx = x / T, ty = y / T;
    for (let i = 0; i < PONDS.length; i++) {
      const p = PONDS[i], m = soft ? 1 : 0.3;
      if (Math.abs(tx - p.cx) > p.rx + m || Math.abs(ty - p.cy) > p.ry + m) continue;
      const d = ((tx - p.cx) / p.rx) ** 2 + ((ty - p.cy) / p.ry) ** 2 + wander(x, y, 5, soft) * 0.16;
      if (d < 1) return i;
    }
    if (A.sea && A.sea(tx + wander(x, y, 6, soft) * 0.2, ty)) return PONDS.length;
    return -1;
  }
  // tile coords -> 'road' | 'line' | 'zebra' | 'cross' | 'curb' | 'walk' on a city-block grid, else null
  function gridKind(tx, ty) {
    const g = A.grid;
    if (!g || (g.box && (tx < g.box[0] || ty < g.box[1] || tx >= g.box[2] || ty >= g.box[3])) || plotAt(tx, ty)) return null;
    let dv = 1e9, dh = 1e9;
    for (const x of g.xs) if (Math.abs(tx - x) < Math.abs(dv)) dv = tx - x;
    for (const y of g.ys) if (Math.abs(ty - y) < Math.abs(dh)) dh = ty - y;
    const av = Math.abs(dv), ah = Math.abs(dh), R = g.road, Wk = R + g.walk;
    if (av < R && ah < R) return 'cross';
    if (av < R) {
      if (ah > R + 0.25 && ah < R + 1.3) return Math.floor(tx * 3) % 2 ? 'zebra' : 'road';
      return av < 0.07 && ty % 1.6 < 0.8 && ah > R + 1.5 ? 'line' : 'road';
    }
    if (ah < R) {
      if (av > R + 0.25 && av < R + 1.3) return Math.floor(ty * 3) % 2 ? 'zebra' : 'road';
      return ah < 0.07 && tx % 1.6 < 0.8 && av > R + 1.5 ? 'line' : 'road';
    }
    if (av < R + 0.12 || ah < R + 0.12) return 'curb';
    if (av < Wk || ah < Wk) return 'walk';
    return null;
  }
  const plotAt = (tx, ty) => (A.plots || []).find(([x1, y1, x2, y2]) => tx >= x1 && tx < x2 + 1 && ty >= y1 && ty < y2 + 1);
  const SAMPLES = [[2, 2], [8, 2], [14, 2], [2, 8], [8, 8], [14, 8], [2, 14], [8, 14], [14, 14]];
  const touchesPath = (cx, cy, m) => SAMPLES.some(([ox, oy]) => pathEdge(cx * T + ox, cy * T + oy) < m);
  const isWaterCell = (cx, cy) => SAMPLES.filter(([ox, oy]) => waterAt(cx * T + ox, cy * T + oy) >= 0).length >= 3;

  /* ---------- layout: the same blocked grid and placement rules as the 2D page ---------- */
  const blocked = Array.from({ length: MAP_H }, () => Array(MAP_W).fill(false));
  const placed = []; // { key, tx, ty, w, h }
  const block = (tx, ty, w, h) => { for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) if (blocked[y]) blocked[y][x] = true; };
  function isFree(tx, ty, w, h, m = 0.1) {
    for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H || blocked[y][x] || touchesPath(x, y, m)) return false;
      if (A.grid && x > 1 && y > 1 && x < MAP_W - 3 && y < MAP_H - 3 && (SAMPLES.some(([ox, oy]) => gridKind(x + ox / T, y + oy / T)) || plotAt(x + 0.5, y + 0.5))) return false;
    }
    return true;
  }
  const addObject = (key, tx, ty, w, h, name, ry) => { block(tx, ty, w, h); placed.push({ key, tx, ty, w, h, name, ry }); };

  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (isWaterCell(x, y)) blocked[y][x] = true;
  if (CAVE) CAVE.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') blocked[y][x] = true; }));
  LADDERS.forEach((l) => { blocked[l.y][l.x] = true; });
  const HATCHES = A.hatch ? [{ x: A.hatch.x, y: A.hatch.y, dir: 'down' }] : []; // a hole in a room's floor that opens the Fossil Dig
  HATCHES.forEach((l) => { blocked[l.y][l.x] = true; });
  PLANKS.forEach(([x1, , x2, y2, kind]) => {
    if (kind !== 'quay') return;
    for (let x = x1; x <= x2; x++) if (!PLANKS.some(([a, b, c, d, k]) => k === 'dock' && x >= a && x <= c && y2 >= b && y2 <= d)) blocked[y2][x] = true;
  });
  A.objects.forEach(([key, x, y, w, h, name, ry]) => addObject(key, x, y, w, h, name, ry));
  (A.npcs || []).forEach(([, , x, z]) => { blocked[Math.floor(z)][Math.floor(x)] = true; });
  if (INDOOR) {
    const [g0, g1] = A.exits[0].range;
    for (let x = 0; x < MAP_W; x++) { blocked[0][x] = true; if (x < g0 || x > g1) blocked[MAP_H - 1][x] = true; }
    for (let y = 0; y < MAP_H; y++) blocked[y][0] = blocked[y][MAP_W - 1] = true;
  }
  if (ARENA) { // everything outside the pit wall, except the gate passage south to the exit
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const out = Math.hypot(x + 0.5 - ARENA_X, y + 0.5 - ARENA_Z) > ARENA_R - 0.6, gate = x >= 18 && x <= 25 && y >= ARENA_Z + 9;
      blocked[y][x] = out && !gate;
    }
  }
  if (STANDS) { // the tiers and the gate wedge are walkable; the pit and the back are not
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) blocked[y][x] = standBlocked(x + 0.5, y + 0.5);
  }
  if (COLO) { // a round footprint, so the ground south-east of it stays walkable
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (Math.hypot(x + 0.5 - COLO.x, y + 0.5 - COLO.z) <= COLO.r + 1) blocked[y][x] = true;
    }
  }
  (A.doors || []).forEach((d) => { for (let y = d.y; y < d.y + d.h; y++) for (let x = d.x; x < d.x + d.w; x++) blocked[y][x] = false; });
  FENCES.forEach(([x1, x2, row]) => { block(x1, row, x2 - x1 + 1, 1); placed.push({ key: 'fence', tx: x1, ty: row, w: x2 - x1 + 1, h: 1 }); });
  const gateAt = (x1, x2) => Math.floor((x1 + x2) / 2) - 1; // first of the three open gate tiles
  (A.fenceRects || []).forEach(([x1, y1, x2, y2, side]) => {
    const g0 = gateAt(x1, x2), gate = (x) => x >= g0 && x <= g0 + 2;
    for (let x = x1; x <= x2; x++) { if (!(side === 'n' && gate(x))) blocked[y1][x] = true; if (!(side === 's' && gate(x))) blocked[y2][x] = true; }
    for (let y = y1; y <= y2; y++) blocked[y][x1] = blocked[y][x2] = true;
  });
  {
    const cleared = (x, y) => (A.clearings || []).some(([cx, cy, r]) => Math.hypot(x + 1 - cx, y + 1 - cy) < r)
      || TALL.some(([x1, y1, x2, y2]) => x + 1 >= x1 && x <= x2 && y + 1 >= y1 && y <= y2)
      || Math.hypot(x + 1 - START.x, y + 1 - START.y) < 3;
    TREES.forEach(([x, y, kind]) => {
      if (isFree(x, y, 2, 2) && (x <= 1 || y <= 1 || x >= MAP_W - 3 || y >= MAP_H - 3 || !cleared(x, y))) addObject(kind || A.treeKind(x, y), x, y, 2, 2);
    });
    BUSHES.forEach(([x, y]) => { if (isFree(x, y, 1, 1, 0.3)) addObject('bush', x, y, 1, 1); });
    STUMPS.forEach(([x, y, k]) => { if (isFree(x, y, 1, 1, 0.3)) addObject(k === 'tall' ? 'stump_tall' : 'stump_short', x, y, 1, 1); });
    const seen = new Set();
    PONDS.forEach((p) => {
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        const x = Math.round(p.cx + (p.rx + 0.9) * Math.cos(a) - 0.5), y = Math.round(p.cy + (p.ry + 0.9) * Math.sin(a) - 0.5);
        const id = `${x},${y}`;
        if (seen.has(id) || hash(x, y, 21) > 0.8) continue;
        seen.add(id);
        // every third rock becomes a glowing crystal cluster
        if (isFree(x, y, 1, 1, 0.3)) addObject(!TOWN && hash(x, y, 22) > 0.66 ? 'crystal' : 'boulder', x, y, 1, 1);
      }
    });
  }
  const walk = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) walk[y * MAP_W + x] = blocked[y][x] ? 0 : 1;
  return {
    id: AREA, A, W: MAP_W, H: MAP_H, MINE, CAVE, LADDERS, HATCHES, blocked, walk, placed, START, SPAWN_LIST,
    PATHS, PONDS, TALL, BUSHES, STUMPS, FLOWERS, TREES, FENCES, PLANKS,
    flags: { DAY, TOWN, INDOOR, UNDER, COLO, ARENA, STANDS, PIT },
    arena: { x: ARENA_X, z: ARENA_Z, r: ARENA_R, pads: ARENA_PADS, cols: ARENA_COLS },
    q: { pathEdge, plankAt, waterAt, gridKind, plotAt, touchesPath, isWaterCell, isFree, SAMPLES },
  };
}
